// Servidor del buscador de demanda: guarda las credenciales de DataForSEO, protege el gasto y cachea resultados.
import {DO_LOCATION_CODE, MAX_KEYWORDS, cleanKeywords, normalizeKeyword, parseDataForSeo, type DemandItem} from '../../lib/demand';

export interface Env {
  DEMAND_CACHE: KVNamespace;
  DATAFORSEO_LOGIN?: string;
  DATAFORSEO_PASSWORD?: string;
  ACCESS_CODE?: string;
  DAILY_BUDGET_USD?: string;
  ALLOWED_ORIGINS?: string;
}

const API = 'https://api.dataforseo.com/v3/keywords_data/google_ads';
const CACHE_TTL = 7 * 24 * 3600;
const CACHE_VERSION = 'v1';
const MAX_BODY = 8 * 1024;
const RELATED_LIMIT = 30;

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function corsHeaders(origin: string | null, env: Env): Record<string, string> {
  const allowed = (env.ALLOWED_ORIGINS ?? '').split(',').map(s => s.trim()).filter(Boolean);
  if (!origin || !allowed.includes(origin)) return {};
  return {'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, X-Access-Code', 'Access-Control-Max-Age': '86400', Vary: 'Origin'};
}

const json = (data: unknown, status: number, cors: Record<string, string>) =>
  new Response(JSON.stringify(data), {status, headers: {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors}});

// Comparación en tiempo constante para el código de acceso.
function sameSecret(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

const today = () => new Date().toISOString().slice(0, 10);
const spendKey = () => `spend:${today()}`;

async function spentToday(env: Env): Promise<number> {
  return Number(await env.DEMAND_CACHE.get(spendKey())) || 0;
}

async function addSpend(env: Env, cost: number) {
  if (!cost) return;
  const total = (await spentToday(env)) + cost;
  await env.DEMAND_CACHE.put(spendKey(), String(Math.round(total * 10000) / 10000), {expirationTtl: 3 * 24 * 3600});
}

async function ensureBudget(env: Env) {
  const budget = Number(env.DAILY_BUDGET_USD ?? '1');
  if ((await spentToday(env)) >= budget) throw new HttpError(429, `Se alcanzó el límite de gasto diario (${budget} USD). Vuelve a intentarlo mañana o sube el límite en Cloudflare.`);
}

async function callDataForSeo(env: Env, endpoint: 'search_volume' | 'keywords_for_keywords', task: Record<string, unknown>) {
  await ensureBudget(env);
  let res: Response;
  try {
    res = await fetch(`${API}/${endpoint}/live`, {
      method: 'POST',
      headers: {Authorization: 'Basic ' + btoa(`${env.DATAFORSEO_LOGIN}:${env.DATAFORSEO_PASSWORD}`), 'Content-Type': 'application/json'},
      body: JSON.stringify([{location_code: DO_LOCATION_CODE, ...task}]),
      signal: AbortSignal.timeout(45000),
    });
  } catch {
    throw new HttpError(502, 'DataForSEO no respondió a tiempo. Inténtalo de nuevo.');
  }
  if (res.status === 401) throw new HttpError(502, 'DataForSEO rechazó las credenciales. Revisa DATAFORSEO_LOGIN y DATAFORSEO_PASSWORD en Cloudflare.');
  if (res.status === 402) throw new HttpError(502, 'Saldo insuficiente en DataForSEO. Recarga la cuenta.');
  if (!res.ok) throw new HttpError(502, `DataForSEO respondió con error HTTP ${res.status}.`);
  try {
    const parsed = parseDataForSeo(await res.json());
    await addSpend(env, parsed.cost);
    return parsed.items;
  } catch (e) {
    await addSpend(env, Number((e as {cost?: number}).cost) || 0);
    throw new HttpError(502, (e as Error).message);
  }
}

const emptyItem = (keyword: string): DemandItem => ({keyword, searchVolume: null, competition: null, cpc: null, monthly: []});

async function volume(env: Env, body: Record<string, unknown>) {
  const keywords = cleanKeywords(body.keywords, MAX_KEYWORDS);
  const cached = await Promise.all(keywords.map(k => env.DEMAND_CACHE.get<DemandItem>(`${CACHE_VERSION}:vol:${k}`, 'json')));
  const missing = keywords.filter((_, i) => !cached[i]);
  const fresh = new Map<string, DemandItem>();
  if (missing.length) {
    for (const item of await callDataForSeo(env, 'search_volume', {keywords: missing})) fresh.set(item.keyword, item);
    // También se cachean las palabras sin datos, para no pagar otra vez por ellas.
    await Promise.all(missing.map(k => env.DEMAND_CACHE.put(`${CACHE_VERSION}:vol:${k}`, JSON.stringify(fresh.get(k) ?? emptyItem(k)), {expirationTtl: CACHE_TTL})));
  }
  return {items: keywords.map((k, i) => ({...(cached[i] ?? fresh.get(k) ?? emptyItem(k)), cached: !!cached[i]}))};
}

async function related(env: Env, body: Record<string, unknown>) {
  const keyword = normalizeKeyword(body.keyword);
  if (keyword.length < 2 || keyword.length > 80) throw new HttpError(400, 'Escribe un producto de entre 2 y 80 caracteres.');
  const key = `${CACHE_VERSION}:rel:${keyword}`;
  const hit = await env.DEMAND_CACHE.get<DemandItem[]>(key, 'json');
  if (hit) return {keyword, items: hit, cached: true};
  const items = (await callDataForSeo(env, 'keywords_for_keywords', {keywords: [keyword], sort_by: 'search_volume'}))
    .sort((a, b) => (b.searchVolume ?? -1) - (a.searchVolume ?? -1))
    .slice(0, RELATED_LIMIT);
  await env.DEMAND_CACHE.put(key, JSON.stringify(items), {expirationTtl: CACHE_TTL});
  return {keyword, items, cached: false};
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get('Origin');
    const cors = corsHeaders(origin, env);
    if (request.method === 'OPTIONS') return new Response(null, {status: cors['Access-Control-Allow-Origin'] ? 204 : 403, headers: cors});
    try {
      const {pathname} = new URL(request.url);
      if (pathname === '/' && request.method === 'GET') return json({ok: true, service: 'kodex-demand-api'}, 200, cors);
      if (!['/api/volume', '/api/related'].includes(pathname)) throw new HttpError(404, 'Ruta no encontrada.');
      if (request.method !== 'POST') throw new HttpError(405, 'Método no permitido.');
      if (origin && !cors['Access-Control-Allow-Origin']) throw new HttpError(403, 'Origen no permitido.');
      if (!env.DATAFORSEO_LOGIN || !env.DATAFORSEO_PASSWORD || !env.ACCESS_CODE) throw new HttpError(500, 'El servidor no está configurado: faltan secretos en Cloudflare.');
      if (!sameSecret(request.headers.get('X-Access-Code') ?? '', env.ACCESS_CODE)) throw new HttpError(401, 'Código de acceso incorrecto.');
      const text = await request.text();
      if (text.length > MAX_BODY) throw new HttpError(413, 'Solicitud demasiado grande.');
      let body: Record<string, unknown>;
      try {
        body = JSON.parse(text || '{}');
      } catch {
        throw new HttpError(400, 'JSON inválido.');
      }
      const data = pathname === '/api/volume' ? await volume(env, body) : await related(env, body);
      return json({...data, spentToday: await spentToday(env)}, 200, cors);
    } catch (e) {
      const status = e instanceof HttpError ? e.status : e instanceof Error && !(e instanceof TypeError) ? 400 : 500;
      const message = status === 500 && !(e instanceof HttpError) ? 'Error interno del servidor.' : (e as Error).message;
      return json({error: message}, status, cors);
    }
  },
} satisfies ExportedHandler<Env>;
