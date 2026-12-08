// Vista por días: Google Trends (vía DataForSEO) da la FORMA de cada día (índice 0–100) y
// Google Ads da el TOTAL del mes. Las búsquedas por día se estiman repartiendo ese total.
import {MAX_COMPARE, dataForSeoTask, type DemandItem} from './demand';

export const DAILY_MAX_KEYWORDS = MAX_COMPARE; // hasta 5 productos por búsqueda (cada uno se consulta y guarda por separado)

export type DayPoint = {date: string; values: (number | null)[]};
export type YearMonth = {year: number; month: number};

const DAY_MS = 86400000;
const pad = (n: number) => String(n).padStart(2, '0');
export const isoDate = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
export const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
export const parseIso = (s: string) => Date.parse(s + 'T00:00:00Z');
const ymIndex = (p: YearMonth) => p.year * 12 + p.month - 1;
const fromIndex = (i: number): YearMonth => ({year: Math.floor(i / 12), month: (i % 12) + 1});

// Fecha de hoy en República Dominicana (UTC-4, sin horario de verano).
export const todayRD = (now = Date.now()) => new Date(now - 4 * 3600000).toISOString().slice(0, 10);

// Lee la respuesta de Google Trends Explore. Cada punto trae el índice de cada palabra en el orden pedido.
export function parseTrends(json: unknown, keywords: string[]): {days: DayPoint[]; cost: number} {
  const {task, cost} = dataForSeoTask(json);
  const result = (Array.isArray(task.result) ? task.result[0] : null) as {items?: unknown[]} | null;
  const graph = (result?.items ?? []).find(i => (i as {type?: string})?.type === 'google_trends_graph') as {keywords?: string[]; data?: unknown[]} | undefined;
  if (!graph || !Array.isArray(graph.data)) return {days: [], cost};
  const n = keywords.length;
  const days: DayPoint[] = [];
  for (const raw of graph.data) {
    const p = raw as {date_from?: string; date_to?: string; missing_data?: boolean; values?: unknown[]};
    if (typeof p.date_from !== 'string') continue;
    const span = typeof p.date_to === 'string' ? (parseIso(p.date_to) - parseIso(p.date_from)) / DAY_MS : 0;
    if (span > 1) throw Object.assign(new Error('Google Trends no devolvió datos por día para ese rango.'), {cost});
    const vals = Array.isArray(p.values) ? p.values : [];
    days.push({date: p.date_from, values: Array.from({length: n}, (_, i) => (p.missing_data ? null : typeof vals[i] === 'number' && Number.isFinite(vals[i]) ? Math.max(0, Math.min(100, vals[i] as number)) : null))});
  }
  days.sort((a, b) => a.date.localeCompare(b.date));
  return {days, cost};
}

const volumeIn = (item: DemandItem, p: YearMonth) => item.monthly.find(m => m.year === p.year && m.month === p.month)?.volume ?? null;
export const ymKeyOf = (p: YearMonth) => `${p.year}-${pad(p.month)}`;
export const addMonths = (p: YearMonth, n: number) => fromIndex(ymIndex(p) + n);
export const sameYm = (a: YearMonth, b: YearMonth) => ymIndex(a) === ymIndex(b);
const yesterdayOf = (today: string) => new Date(parseIso(today) - DAY_MS).toISOString().slice(0, 10);
export const currentYm = (today = todayRD()): YearMonth => ({year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7))});

// Coste aproximado por consulta (para avisar antes de consultar; el real lo informa DataForSEO).
export const TRENDS_COST_USD = 0.011;
export const ADS_COST_USD = 0.09;

// Meses con datos diarios que se pueden elegir: ~16 meses hasta el actual (el actual desde el día 2).
export function dailyMonths(today = todayRD()): YearMonth[] {
  const last = ymIndex(currentYm(today)) - (Number(today.slice(8, 10)) < 2 ? 1 : 0);
  return Array.from({length: 16}, (_, i) => fromIndex(last - i));
}

// Ventana que se pide a Google Trends para un mes: ese mes y los dos anteriores (~92 días, un dato por día).
// Así el mes anterior sirve para comparar y, si Google Ads aún no publica el total, para calibrar la escala.
export function trendWindow(month: YearMonth, today = todayRD()): {from: string; to: string} {
  const start = addMonths(month, -2), y = yesterdayOf(today);
  const end = isoDate(month.year, month.month, daysInMonth(month.year, month.month));
  return {from: isoDate(start.year, start.month, 1), to: end < y ? end : y};
}

// Valida un mes «AAAA-MM» pedido al servidor.
export function parseMonthKey(raw: unknown, today = todayRD()): YearMonth {
  const m = typeof raw === 'string' ? /^(\d{4})-(\d{2})$/.exec(raw) : null;
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) throw new Error('Mes inválido.');
  const p = {year: Number(m[1]), month: Number(m[2])};
  if (!dailyMonths(today).some(x => sameYm(x, p))) throw new Error(ymIndex(p) >= ymIndex(currentYm(today)) ? 'Ese mes aún no tiene días completos.' : 'Ese mes es demasiado antiguo para la vista por días.');
  return p;
}

// Serie diaria de UNA palabra: [fecha, índice 0–100 o null].
export type WordSeries = [string, number | null][];
export const seriesOf = (days: DayPoint[]): WordSeries => days.map(d => [d.date, d.values[0] ?? null]);

// Junta series de varias palabras (cada una en su propia escala) en puntos por fecha.
export function mergeSeries(list: (WordSeries | undefined)[]): DayPoint[] {
  const by = new Map<string, (number | null)[]>();
  list.forEach((s, i) => (s ?? []).forEach(([d, v]) => {
    if (!by.has(d)) by.set(d, list.map(() => null));
    by.get(d)![i] = v;
  }));
  return [...by.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([date, values]) => ({date, values}));
}

export type DailyRow = {date: string; day: number; weekday: number; index: (number | null)[]; estimate: (number | null)[]};
export type DailySeries = {
  rows: DailyRow[];
  // Por palabra: de dónde sale la escala (mes de Google Ads) o null si solo hay índice.
  calibration: ({month: YearMonth; volume: number; direct: boolean} | null)[];
  noData: boolean[]; // Google Trends sin datos suficientes para esa palabra
};

// Reparte el total mensual de Google Ads según la forma diaria de Google Trends.
export function estimateDaily(days: DayPoint[], items: DemandItem[], month: YearMonth): DailySeries {
  const inMonth = (d: string, p: YearMonth) => d.startsWith(`${p.year}-${pad(p.month)}-`);
  const sumIn = (i: number, p: YearMonth) => days.filter(d => inMonth(d.date, p)).reduce((s, d) => s + (d.values[i] ?? 0), 0);
  const calibration = items.map((it, i) => {
    for (let k = ymIndex(month); k >= ymIndex(month) - 2; k--) {
      const p = fromIndex(k), vol = volumeIn(it, p), sum = sumIn(i, p);
      if (vol !== null && vol > 0 && sum > 0) return {month: p, volume: vol, direct: k === ymIndex(month), factor: vol / sum};
    }
    return null;
  });
  const rows = days.filter(d => inMonth(d.date, month)).map(d => {
    const dt = new Date(parseIso(d.date));
    return {date: d.date, day: dt.getUTCDate(), weekday: dt.getUTCDay(), index: d.values,
      estimate: d.values.map((v, i) => (v === null || !calibration[i] ? null : Math.round(v * calibration[i]!.factor)))};
  });
  const noData = items.map((_, i) => !rows.some(r => (r.index[i] ?? 0) > 0));
  return {rows, calibration: calibration.map(c => (c ? {month: c.month, volume: c.volume, direct: c.direct} : null)), noData};
}

export const WEEKDAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
export const WEEKDAYS_LONG = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

// Días de quincena en RD: alrededor del 15 y del fin de mes (cuando se cobra).
export const isQuincena = (day: number, lastDay: number) => (day >= 14 && day <= 16) || day >= lastDay - 1 || day === 1;

const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

// Resumen de una palabra en el mes: pico, media, mejor día de la semana y efecto quincena.
export function dailyStats(series: DailySeries, i: number, month: YearMonth) {
  const useEst = series.calibration[i] !== null;
  const pts = series.rows.map(r => ({...r, v: useEst ? r.estimate[i] : r.index[i]})).filter((r): r is typeof r & {v: number} => r.v !== null);
  const peak = pts.reduce<(typeof pts)[number] | null>((best, r) => (!best || r.v > best.v ? r : best), null);
  const byWeekday = WEEKDAYS.map((_, w) => mean(pts.filter(r => r.weekday === w).map(r => r.v)));
  let bestWeekday: number | null = null;
  // Con menos de 2 semanas, cada día de la semana sale una sola vez: no es un patrón.
  if (pts.length >= 14) byWeekday.forEach((v, w) => {
    if (v !== null && (bestWeekday === null || v > byWeekday[bestWeekday]!)) bestWeekday = w;
  });
  const last = daysInMonth(month.year, month.month);
  const q = mean(pts.filter(r => isQuincena(r.day, last)).map(r => r.v)), rest = mean(pts.filter(r => !isQuincena(r.day, last)).map(r => r.v));
  return {
    useEstimate: useEst,
    total: useEst ? pts.reduce((s, r) => s + r.v, 0) : null,
    average: mean(pts.map(r => r.v)),
    peak,
    byWeekday,
    bestWeekday,
    quincenaPct: q !== null && rest !== null && rest > 0 && pts.length >= 10 ? Math.round((q / rest - 1) * 100) : null,
    days: pts.length,
  };
}
