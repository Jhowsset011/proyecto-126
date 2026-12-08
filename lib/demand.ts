// Lógica compartida del buscador de demanda (servidor, página y tests).
// Fuente: DataForSEO · Google Ads Search Volume, ubicación República Dominicana.
export const DO_LOCATION_CODE = 2214;
export const MAX_KEYWORDS = 1000; // DataForSEO admite hasta 1.000 palabras por consulta y cobra por consulta, no por palabra
export const MAX_COMPARE = 5;
export const CACHE_DAYS = 30; // Google Ads actualiza los volúmenes una vez al mes

export type MonthPoint = {year: number; month: number; volume: number | null};
export type DemandItem = {keyword: string; searchVolume: number | null; competition: string | null; cpc: number | null; monthly: MonthPoint[]};
export type DemandLevel = 'alta' | 'media' | 'baja' | 'sin_datos';
export type TrendDirection = 'subiendo' | 'bajando' | 'estable' | 'sin_datos';
export type DemandSummary = {
  last: number | null;
  average: number | null;
  trendPct: number | null;
  trend: TrendDirection;
  bestMonth: MonthPoint | null;
  level: DemandLevel;
};

export const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export const monthLabel = (p: {year: number; month: number}, withYear = true) => MONTHS[p.month - 1] + (withYear ? ' ' + String(p.year).slice(2) : '');

export function normalizeKeyword(raw: unknown): string {
  return String(raw ?? '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s.\-+&/]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Limpia la lista de palabras: normaliza, quita duplicados y valida longitud.
export function cleanKeywords(input: unknown, max = MAX_KEYWORDS): string[] {
  if (!Array.isArray(input)) throw new Error('Envía una lista de productos.');
  const out: string[] = [];
  for (const raw of input) {
    const k = normalizeKeyword(raw);
    if (k.length < 2 || k.length > 80) throw new Error('Cada producto debe tener entre 2 y 80 caracteres.');
    if (k.split(' ').length > 10) throw new Error('Cada producto puede tener como máximo 10 palabras.');
    if (!out.includes(k)) out.push(k);
  }
  if (!out.length) throw new Error('Escribe al menos un producto.');
  if (out.length > max) throw new Error(`Máximo ${max} productos por consulta.`);
  return out;
}

export type SearchMode = 'uno' | 'comparar' | 'lista';
export type Rejected = {keyword: string; reason: string};

// Divide un texto pegado (líneas, comas, punto y coma o tabuladores de Excel) en palabras.
export function splitKeywordText(text: string): string[] {
  return text.split(/[\n\r,;\t]+/).map(s => s.trim()).filter(Boolean);
}

// Versión tolerante para listas: separa las palabras válidas de las descartadas (con el motivo).
export function prepareKeywords(input: unknown, max = MAX_KEYWORDS): {keywords: string[]; rejected: Rejected[]; duplicates: number} {
  if (!Array.isArray(input)) throw new Error('Envía una lista de productos.');
  const keywords: string[] = [], rejected: Rejected[] = [], seen = new Set<string>();
  let duplicates = 0;
  for (const raw of input) {
    const original = String(raw ?? '').trim().slice(0, 120), k = normalizeKeyword(raw);
    if (!original) continue;
    if (k.length < 2) rejected.push({keyword: original, reason: 'muy corta o solo símbolos'});
    else if (k.length > 80) rejected.push({keyword: original, reason: 'más de 80 caracteres'});
    else if (k.split(' ').length > 10) rejected.push({keyword: original, reason: 'más de 10 palabras'});
    else if (seen.has(k)) duplicates++;
    else {
      seen.add(k);
      keywords.push(k);
    }
  }
  if (keywords.length > max) throw new Error(`Máximo ${fmtInt(max)} palabras por consulta (tienes ${fmtInt(keywords.length)}).`);
  return {keywords, rejected, duplicates};
}

const fmtInt = (n: number) => n.toLocaleString('en-US');

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);

function toItem(raw: Record<string, unknown>): DemandItem | null {
  const keyword = normalizeKeyword(raw.keyword);
  if (!keyword) return null;
  const monthly = (Array.isArray(raw.monthly_searches) ? raw.monthly_searches : [])
    .map((m: Record<string, unknown>) => ({year: Number(m.year), month: Number(m.month), volume: num(m.search_volume)}))
    .filter(m => Number.isInteger(m.year) && m.month >= 1 && m.month <= 12)
    .sort((a, b) => a.year - b.year || a.month - b.month);
  return {keyword, searchVolume: num(raw.search_volume), competition: typeof raw.competition === 'string' ? raw.competition : null, cpc: num(raw.cpc), monthly};
}

// Lee la respuesta de DataForSEO (formato de la API: {status_code, tasks:[{status_code, cost, result}]}).
// keywords_for_keywords y search_volume comparten la forma de cada elemento.
// Primera tarea de una respuesta de DataForSEO, con su coste. Lanza un error en español si falló.
export function dataForSeoTask(json: unknown): {task: {result?: unknown}; cost: number} {
  const body = json as {status_code?: number; status_message?: string; tasks?: {status_code?: number; status_message?: string; cost?: number; result?: unknown}[]};
  if (body?.status_code !== 20000) throw new Error('DataForSEO respondió con error: ' + (body?.status_message ?? 'respuesta no reconocida'));
  const task = body.tasks?.[0];
  if (!task) throw new Error('DataForSEO no devolvió resultados.');
  const cost = num(task.cost) ?? 0;
  if (task.status_code !== 20000) throw Object.assign(new Error('DataForSEO no pudo completar la consulta: ' + (task.status_message ?? 'error desconocido')), {cost});
  return {task, cost};
}

export function parseDataForSeo(json: unknown): {items: DemandItem[]; cost: number} {
  const {task, cost} = dataForSeoTask(json);
  const seen = new Set<string>();
  const items: DemandItem[] = [];
  for (const raw of Array.isArray(task.result) ? task.result : []) {
    const item = raw && typeof raw === 'object' ? toItem(raw as Record<string, unknown>) : null;
    if (item && !seen.has(item.keyword)) {
      seen.add(item.keyword);
      items.push(item);
    }
  }
  return {items, cost};
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

export function levelFor(volume: number | null): DemandLevel {
  if (volume === null) return 'sin_datos';
  if (volume >= 1000) return 'alta';
  if (volume >= 100) return 'media';
  return 'baja';
}

// Tendencia: media de los últimos 3 meses frente a los 3 anteriores.
export function summarize(item: DemandItem): DemandSummary {
  const known = item.monthly.filter((m): m is MonthPoint & {volume: number} => m.volume !== null);
  const values = known.map(m => m.volume);
  const average = values.length ? Math.round(avg(values)!) : null;
  const last = known.at(-1)?.volume ?? null;
  let trendPct: number | null = null;
  if (values.length >= 6) {
    const recent = avg(values.slice(-3))!, previous = avg(values.slice(-6, -3))!;
    if (previous > 0) trendPct = Math.round(((recent - previous) / previous) * 100);
  }
  const trend: TrendDirection = trendPct === null ? 'sin_datos' : trendPct >= 15 ? 'subiendo' : trendPct <= -15 ? 'bajando' : 'estable';
  let bestMonth: MonthPoint | null = null;
  for (const m of known) if (m.volume > 0 && (!bestMonth || m.volume >= (bestMonth.volume ?? 0))) bestMonth = m;
  return {last, average, trendPct, trend, bestMonth, level: levelFor(item.searchVolume ?? average)};
}

// Resumen de una lista: cuántas palabras hay en cada nivel y cuántas suben o bajan.
export function listStats(items: DemandItem[]) {
  const levels: Record<DemandLevel, number> = {alta: 0, media: 0, baja: 0, sin_datos: 0};
  const trends: Record<TrendDirection, number> = {subiendo: 0, bajando: 0, estable: 0, sin_datos: 0};
  let top: DemandItem | null = null;
  for (const it of items) {
    const s = summarize(it);
    levels[s.level]++;
    trends[s.trend]++;
    if ((it.searchVolume ?? -1) > (top?.searchVolume ?? -1)) top = it;
  }
  return {total: items.length, withData: items.length - levels.sin_datos, levels, trends, top};
}
