// KODEX Radar en Cloudflare: sirve la página, gestiona el login y consulta DataForSEO de forma segura.
import {ADS_COST_USD, DAILY_MAX_KEYWORDS, TRENDS_COST_USD, parseMonthKey, isEmptySeries, parseTrends, seriesOf, todayRD, trendWindow, ymKeyOf, type WordSeries} from '../../lib/daily';
import {DO_LOCATION_CODE, MAX_COMPARE, MAX_KEYWORDS, normalizeKeyword, parseDataForSeo, prepareKeywords, type DemandItem, type SearchMode} from '../../lib/demand';
import {clearFailures, createSession, hashPassword, recordFailure, sessionCookie, sessionUser, tooManyAttempts, sameSecret, validateName, validatePassword, validateUsername, verifyPassword} from './auth';
import {addSpend, cacheGet, cacheGetMany, cachePut, ensureSchema, getSearch, listDailySearches, listSearches, publicUser, saveDailySearch, saveSearch, spentToday, type DailyKind, type UserRow} from './db';

export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
  DATAFORSEO_LOGIN?: string;
  DATAFORSEO_PASSWORD?: string;
  SETUP_CODE?: string;
  DAILY_BUDGET_USD?: string;
}

const API = 'https://api.dataforseo.com/v3/keywords_data';
const MAX_BODY = 160 * 1024; // 1.000 palabras de hasta 80 caracteres
const RELATED_LIMIT = 30;

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const SECURITY_HEADERS = {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin'};
const json = (data: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), {status, headers: {'Content-Type': 'application/json; charset=utf-8', ...SECURITY_HEADERS, ...extra}});

async function readBody(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (text.length > MAX_BODY) throw new HttpError(413, 'Solicitud demasiado grande.');
  try {
    const body = JSON.parse(text || '{}');
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw new HttpError(400, 'JSON inválido.');
  }
}

// ---------- DataForSEO ----------
async function ensureBudget(env: Env) {
  const budget = budgetOf(env);
  if ((await spentToday(env.DB)) >= budget) throw new HttpError(429, `Se alcanzó el límite de gasto diario (${budget} USD). Vuelve a intentarlo mañana o sube el límite en Cloudflare.`);
}

// Petición HTTP a un endpoint «live» de DataForSEO (sin tocar la base de datos).
async function requestDataForSeo(env: Env, path: string, task: Record<string, unknown>): Promise<unknown> {
  if (!env.DATAFORSEO_LOGIN || !env.DATAFORSEO_PASSWORD) throw new HttpError(500, 'Faltan las credenciales de DataForSEO en Cloudflare (DATAFORSEO_LOGIN y DATAFORSEO_PASSWORD).');
  let res: Response;
  try {
    res = await fetch(`${API}/${path}/live`, {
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
  return res.json();
}

// Consulta con control del límite diario y registro del gasto.
async function callDataForSeo<T extends {cost: number}>(env: Env, path: string, task: Record<string, unknown>, parse: (json: unknown) => T): Promise<T> {
  await ensureBudget(env);
  const json = await requestDataForSeo(env, path, task);
  try {
    const parsed = parse(json);
    await addSpend(env.DB, parsed.cost);
    return parsed;
  } catch (e) {
    await addSpend(env.DB, Number((e as {cost?: number}).cost) || 0);
    throw new HttpError(502, (e as Error).message);
  }
}

const emptyItem = (keyword: string): DemandItem => ({keyword, searchVolume: null, competition: null, cpc: null, monthly: []});

const budgetOf = (env: Env) => Number(env.DAILY_BUDGET_USD ?? '1');

async function volume(env: Env, user: UserRow, body: Record<string, unknown>) {
  const mode: SearchMode = body.mode === 'lista' || body.mode === 'comparar' || body.mode === 'uno' ? body.mode : body.compare === true ? 'comparar' : 'uno';
  const {keywords, rejected, duplicates} = prepareKeywords(body.keywords, mode === 'comparar' ? MAX_COMPARE : MAX_KEYWORDS);
  if (!keywords.length) throw new HttpError(400, rejected.length ? `Ninguna palabra es válida (${rejected[0].keyword}: ${rejected[0].reason}).` : 'Escribe al menos un producto.');
  const cached = await cacheGetMany<DemandItem>(env.DB, 'vol', keywords);
  const missing = keywords.filter(k => !cached.has(k));
  const fresh = new Map<string, DemandItem>();
  let cost = 0;
  if (missing.length) {
    // Todas las palabras nuevas van en UNA sola consulta (DataForSEO cobra por consulta).
    const parsed = await callDataForSeo(env, 'google_ads/search_volume', {keywords: missing}, parseDataForSeo);
    cost = parsed.cost;
    for (const item of parsed.items) fresh.set(item.keyword, item);
    // También se guardan las palabras sin datos, para no pagar otra vez por ellas.
    await cachePut(env.DB, 'vol', missing.map(k => [k, fresh.get(k) ?? emptyItem(k)]));
  }
  const items = keywords.map(k => ({...(cached.get(k) ?? fresh.get(k) ?? emptyItem(k)), cached: cached.has(k)}));
  await saveSearch(env.DB, user.id, keywords, mode, items);
  return {items, rejected, duplicates, cost, fromCache: cached.size};
}

async function related(env: Env, body: Record<string, unknown>) {
  const keyword = normalizeKeyword(body.keyword);
  if (keyword.length < 2 || keyword.length > 80) throw new HttpError(400, 'Escribe un producto de entre 2 y 80 caracteres.');
  const hit = await cacheGet<DemandItem[]>(env.DB, 'rel', keyword);
  if (hit) return {keyword, items: hit, cached: true};
  const items = (await callDataForSeo(env, 'google_ads/keywords_for_keywords', {keywords: [keyword], sort_by: 'search_volume'}, parseDataForSeo)).items
    .sort((a, b) => (b.searchVolume ?? -1) - (a.searchVolume ?? -1))
    .slice(0, RELATED_LIMIT);
  await cachePut(env.DB, 'rel', [[keyword, items]]);
  return {keyword, items, cached: false};
}

// Volumen mensual de Google Ads para varias palabras: de la caché o en UNA consulta para las que falten.
async function adsItems(env: Env, keywords: string[]): Promise<{items: DemandItem[]; cost: number}> {
  const cached = await cacheGetMany<DemandItem>(env.DB, 'vol', keywords);
  const missing = keywords.filter(k => !cached.has(k));
  let cost = 0;
  const fresh = new Map<string, DemandItem>();
  if (missing.length) {
    const parsed = await callDataForSeo(env, 'google_ads/search_volume', {keywords: missing}, parseDataForSeo);
    cost = parsed.cost;
    for (const it of parsed.items) fresh.set(it.keyword, it);
    await cachePut(env.DB, 'vol', missing.map(k => [k, fresh.get(k) ?? emptyItem(k)]));
  }
  return {items: keywords.map(k => cached.get(k) ?? fresh.get(k) ?? emptyItem(k)), cost};
}

// «Demanda por días» y «Calendario de pronóstico»: series diarias de Google Trends por palabra y mes.
// Cada palabra se consulta SOLA (mejor precisión) y se guarda por separado: lo ya buscado sale gratis
// en cualquier combinación. Ventanas cerradas: 1 año en caché; con días recientes: 1 día.
async function daily(env: Env, user: UserRow, body: Record<string, unknown>, preview: boolean) {
  const {keywords} = prepareKeywords(body.keywords, DAILY_MAX_KEYWORDS);
  if (!keywords.length) throw new HttpError(400, 'Escribe al menos un producto.');
  const today = todayRD();
  const rawMonths = Array.isArray(body.months) ? body.months : [];
  if (!rawMonths.length || rawMonths.length > 3) throw new HttpError(400, 'Elige de 1 a 3 meses.');
  const months = [...new Set(rawMonths.map(m => ymKeyOf(parseMonthKey(m, today))))];
  const wins = months.map(m => ({key: m, ...trendWindow(parseMonthKey(m, today), today)}));
  const pairs = wins.flatMap(w => keywords.map(k => ({w, k, id: `${k}|${w.from}|${w.to}`})));
  // Una respuesta vacía de Trends (producto con muy pocas búsquedas) no se guarda un año: se guarda aparte
  // solo hasta el día siguiente, para volver a consultarla después.
  const cached = await cacheGetMany<WordSeries>(env.DB, 'trend', pairs.map(p => p.id));
  const empties = await cacheGetMany<WordSeries>(env.DB, 'trend0', pairs.map(p => p.id));
  for (const [id, v] of [...cached]) if (isEmptySeries(v)) cached.delete(id);
  for (const [id, v] of empties) if (!cached.has(id)) cached.set(id, v);
  const missing = pairs.filter(p => !cached.has(p.id));
  const adsCached = await cacheGetMany<DemandItem>(env.DB, 'vol', keywords);
  const adsMissing = keywords.filter(k => !adsCached.has(k));
  if (preview) return {keywords, trendsNew: missing.length, adsNew: adsMissing.length, estimatedCost: Math.round((missing.length * TRENDS_COST_USD + (adsMissing.length ? ADS_COST_USD : 0)) * 1000) / 1000};

  const ads = await adsItems(env, keywords);
  let cost = ads.cost;
  const fresh = new Map<string, WordSeries>();
  if (missing.length) {
    await ensureBudget(env);
    const results = await Promise.allSettled(missing.map(p => requestDataForSeo(env, 'google_trends/explore', {keywords: [p.k], date_from: p.w.from, date_to: p.w.to, type: 'web', item_types: ['google_trends_graph']})
      .then(json => parseTrends(json, [p.k]))));
    const failures: Error[] = [];
    results.forEach((r, i) => {
      if (r.status === 'fulfilled') {
        cost += r.value.cost;
        fresh.set(missing[i].id, seriesOf(r.value.days));
      } else {
        cost += Number((r.reason as {cost?: number}).cost) || 0;
        failures.push(r.reason as Error);
      }
    });
    await addSpend(env.DB, cost - ads.cost);
    const recent = (to: string) => Date.parse(today) - Date.parse(to) < 4 * 86400000;
    const entries = [...fresh.entries()].map(([id, v]) => ({id, v, recent: recent(missing.find(p => p.id === id)!.w.to), empty: isEmptySeries(v)}));
    await cachePut(env.DB, 'trend', entries.filter(e => !e.empty && !e.recent).map(e => [e.id, e.v]), 365 * 86400000);
    await cachePut(env.DB, 'trend', entries.filter(e => !e.empty && e.recent).map(e => [e.id, e.v]), 86400000);
    await cachePut(env.DB, 'trend0', entries.filter(e => e.empty).map(e => [e.id, e.v]), 86400000);
    if (failures.length) throw failures[0] instanceof HttpError ? failures[0] : new HttpError(502, failures[0].message);
  }
  const kind: DailyKind = body.kind === 'pronostico' ? 'pronostico' : 'dias';
  await saveDailySearch(env.DB, user.id, kind, keywords, typeof body.label === 'string' && /^\d{4}-\d{2}$/.test(body.label) ? body.label : months[0]);
  const windows = Object.fromEntries(wins.map(w => [w.key, {from: w.from, to: w.to, series: Object.fromEntries(keywords.map(k => [k, cached.get(`${k}|${w.from}|${w.to}`) ?? fresh.get(`${k}|${w.from}|${w.to}`) ?? []]))}]));
  return {keywords, items: ads.items, windows, cost: Math.round(cost * 10000) / 10000, fromCache: !missing.length && !adsMissing.length};
}

// ---------- Usuarios ----------
const countUsers = async (db: D1Database) => (await db.prepare('SELECT COUNT(*) AS n FROM users').first<{n: number}>())?.n ?? 0;

async function insertUser(db: D1Database, body: Record<string, unknown>, role: 'admin' | 'member', mustChange: boolean) {
  const username = validateUsername(body.username), name = validateName(body.name), password = validatePassword(body.password);
  if (await db.prepare('SELECT 1 FROM users WHERE username = ?').bind(username).first()) throw new HttpError(409, 'Ese usuario ya existe.');
  const {hash, salt, iterations} = await hashPassword(password);
  const row = await db.prepare('INSERT INTO users (username, name, role, password_hash, salt, iterations, active, must_change, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?) RETURNING *')
    .bind(username, name, role, hash, salt, iterations, mustChange ? 1 : 0, new Date().toISOString()).first<UserRow>();
  return row!;
}

const DUMMY = {password_hash: '0'.repeat(64), salt: '00'.repeat(16), iterations: 60000};

async function login(env: Env, request: Request, body: Record<string, unknown>) {
  const username = String(body.username ?? '').trim().toLowerCase().slice(0, 32), password = String(body.password ?? '').slice(0, 128);
  const keys = ['u:' + username, 'ip:' + (request.headers.get('CF-Connecting-IP') ?? 'local')];
  if (await tooManyAttempts(env.DB, keys)) throw new HttpError(429, 'Demasiados intentos fallidos. Espera 15 minutos e inténtalo de nuevo.');
  const user = username ? await env.DB.prepare('SELECT * FROM users WHERE username = ?').bind(username).first<UserRow>() : null;
  const ok = await verifyPassword(password, user ?? DUMMY); // se calcula igual aunque el usuario no exista
  if (!user || !ok || !user.active) {
    await recordFailure(env.DB, keys);
    throw new HttpError(401, 'Usuario o contraseña incorrectos.');
  }
  await clearFailures(env.DB, keys);
  await env.DB.prepare('UPDATE users SET last_login = ? WHERE id = ?').bind(new Date().toISOString(), user.id).run();
  const token = await createSession(env.DB, user.id);
  return json({user: publicUser(user)}, 200, {'Set-Cookie': sessionCookie(token)});
}

async function changePassword(env: Env, user: UserRow, tokenHash: string, body: Record<string, unknown>) {
  if (!(await verifyPassword(String(body.current ?? ''), user))) throw new HttpError(400, 'La contraseña actual no es correcta.');
  const next = validatePassword(body.next);
  if (next === body.current) throw new HttpError(400, 'La nueva contraseña debe ser distinta de la actual.');
  const {hash, salt, iterations} = await hashPassword(next);
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET password_hash = ?, salt = ?, iterations = ?, must_change = 0 WHERE id = ?').bind(hash, salt, iterations, user.id),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').bind(user.id, tokenHash),
  ]);
  return {ok: true};
}

async function updateUser(env: Env, admin: UserRow, id: number, body: Record<string, unknown>) {
  const target = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<UserRow>();
  if (!target) throw new HttpError(404, 'Usuario no encontrado.');
  const stmts: D1PreparedStatement[] = [];
  let revoke = false;
  if (body.active !== undefined) {
    if (target.id === admin.id) throw new HttpError(400, 'No puedes desactivar tu propia cuenta.');
    stmts.push(env.DB.prepare('UPDATE users SET active = ? WHERE id = ?').bind(body.active ? 1 : 0, id));
    revoke ||= !body.active;
  }
  if (body.role !== undefined) {
    if (!['admin', 'member'].includes(String(body.role))) throw new HttpError(400, 'Rol inválido.');
    if (target.id === admin.id && body.role !== 'admin') throw new HttpError(400, 'No puedes quitarte el rol de administrador.');
    stmts.push(env.DB.prepare('UPDATE users SET role = ? WHERE id = ?').bind(body.role, id));
  }
  if (body.password !== undefined) {
    const {hash, salt, iterations} = await hashPassword(validatePassword(body.password));
    stmts.push(env.DB.prepare('UPDATE users SET password_hash = ?, salt = ?, iterations = ?, must_change = 1 WHERE id = ?').bind(hash, salt, iterations, id));
    revoke = true;
  }
  if (!stmts.length) throw new HttpError(400, 'No hay cambios.');
  if (revoke) stmts.push(env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id));
  await env.DB.batch(stmts);
  return {user: publicUser((await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<UserRow>())!)};
}

// ---------- Router ----------
async function api(request: Request, env: Env, url: URL): Promise<Response> {
  const {pathname} = url, method = request.method;
  if (method !== 'GET') {
    // Protección CSRF: solo peticiones JSON desde la propia página.
    const origin = request.headers.get('Origin');
    if (origin !== url.origin) throw new HttpError(403, 'Origen no permitido.');
    if (!(request.headers.get('Content-Type') ?? '').startsWith('application/json')) throw new HttpError(415, 'Se esperaba JSON.');
  }
  await ensureSchema(env.DB);

  if (pathname === '/api/session' && method === 'GET') {
    const session = await sessionUser(env.DB, request);
    return json({needsSetup: (await countUsers(env.DB)) === 0, user: session ? publicUser(session.user) : null});
  }
  if (pathname === '/api/setup' && method === 'POST') {
    const body = await readBody(request);
    if (!env.SETUP_CODE) throw new HttpError(500, 'Falta el secreto SETUP_CODE en Cloudflare.');
    if ((await countUsers(env.DB)) > 0) throw new HttpError(409, 'El administrador ya fue creado.');
    if (!sameSecret(String(body.setupCode ?? ''), env.SETUP_CODE)) throw new HttpError(401, 'Código de instalación incorrecto.');
    const user = await insertUser(env.DB, body, 'admin', false);
    return json({user: publicUser(user)}, 200, {'Set-Cookie': sessionCookie(await createSession(env.DB, user.id))});
  }
  if (pathname === '/api/login' && method === 'POST') return login(env, request, await readBody(request));

  const session = await sessionUser(env.DB, request);
  if (pathname === '/api/logout' && method === 'POST') {
    if (session) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(session.tokenHash).run();
    return json({ok: true}, 200, {'Set-Cookie': sessionCookie('', 0)});
  }
  if (!session) throw new HttpError(401, 'Inicia sesión para continuar.');
  const {user} = session;
  if (pathname === '/api/password' && method === 'POST') return json(await changePassword(env, user, session.tokenHash, await readBody(request)));
  if (user.must_change) throw new HttpError(403, 'Debes cambiar tu contraseña temporal antes de continuar.');

  if (pathname === '/api/volume' && method === 'POST') return json({...(await volume(env, user, await readBody(request))), spentToday: await spentToday(env.DB), budget: budgetOf(env)});
  if (pathname === '/api/related' && method === 'POST') return json({...(await related(env, await readBody(request))), spentToday: await spentToday(env.DB), budget: budgetOf(env)});
  if (pathname === '/api/daily' && method === 'POST') return json({...(await daily(env, user, await readBody(request), false)), spentToday: await spentToday(env.DB), budget: budgetOf(env)});
  if (pathname === '/api/daily/preview' && method === 'POST') return json(await daily(env, user, await readBody(request), true));
  if (pathname === '/api/daily/history' && method === 'GET') return json(await listDailySearches(env.DB, url.searchParams.get('kind') === 'pronostico' ? 'pronostico' : 'dias'));
  if (pathname === '/api/history' && method === 'GET') return json(await listSearches(env.DB, Math.max(0, Number(url.searchParams.get('offset')) || 0)));
  if (pathname === '/api/history/item' && method === 'GET') {
    const found = await getSearch(env.DB, Number(url.searchParams.get('id')) || 0);
    if (!found) throw new HttpError(404, 'Búsqueda no encontrada.');
    return json(found);
  }

  if (pathname.startsWith('/api/users')) {
    if (user.role !== 'admin') throw new HttpError(403, 'Solo un administrador puede gestionar usuarios.');
    if (pathname === '/api/users' && method === 'GET') {
      const {results} = await env.DB.prepare('SELECT * FROM users ORDER BY created_at').all<UserRow>();
      return json({users: results.map(publicUser)});
    }
    if (pathname === '/api/users' && method === 'POST') {
      const body = await readBody(request);
      return json({user: publicUser(await insertUser(env.DB, body, body.role === 'admin' ? 'admin' : 'member', true))});
    }
    const m = /^\/api\/users\/(\d+)$/.exec(pathname);
    if (m && method === 'POST') return json(await updateUser(env, user, Number(m[1]), await readBody(request)));
  }
  throw new HttpError(404, 'Ruta no encontrada.');
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS ? env.ASSETS.fetch(request) : new Response('No encontrado', {status: 404});
    try {
      return await api(request, env, url);
    } catch (e) {
      if (e instanceof HttpError) return json({error: e.message}, e.status);
      // Errores de validación (mensajes en español de las funciones validate*/cleanKeywords) → 400.
      if (e instanceof Error && !(e instanceof TypeError) && !/D1|SQL/i.test(e.message)) return json({error: e.message}, 400);
      console.error(e);
      return json({error: 'Error interno del servidor.'}, 500);
    }
  },
} satisfies ExportedHandler<Env>;
