// Calendario de pronóstico: qué días de un mes es más probable que se busque más un producto.
// Se aprende de los datos diarios reales (Google Trends) y del total mensual (Google Ads):
//   1) efecto del día de la semana, 2) efecto quincena, 3) fechas comerciales de RD,
//   4) nivel del mes (mismo mes del año pasado). Los picos únicos (> 2,2× lo normal) se excluyen.
// Es una ESPECULACIÓN basada en patrones: no puede prever eventos que nadie conocía.
import {daysInMonth, isQuincena, isoDate, parseIso, WEEKDAYS_LONG, type WordSeries, type YearMonth} from './daily';
import type {DemandItem} from './demand';

export type RdEvent = {day: number; name: string; kind: 'comercial' | 'feriado'};

const nthWeekday = (y: number, m: number, weekday: number, n: number) => {
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  return 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
};
const lastWeekday = (y: number, m: number, weekday: number) => {
  const last = daysInMonth(y, m), wd = new Date(Date.UTC(y, m - 1, last)).getUTCDay();
  return last - ((wd - weekday + 7) % 7);
};
// Domingo de Pascua (algoritmo gregoriano anónimo).
export function easter(y: number): {month: number; day: number} {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return {month, day};
}
const shift = (y: number, m: number, d: number, n: number) => {
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return {year: t.getUTCFullYear(), month: t.getUTCMonth() + 1, day: t.getUTCDate()};
};

// Fechas comerciales y feriados de República Dominicana en un mes.
export function rdEvents(year: number, month: number): RdEvent[] {
  const ev: RdEvent[] = [];
  const add = (day: number, name: string, kind: RdEvent['kind'] = 'comercial') => ev.push({day, name, kind});
  const fixed: [number, number, string, RdEvent['kind']][] = [
    [1, 1, 'Año Nuevo', 'feriado'], [1, 5, 'Víspera de Reyes', 'comercial'], [1, 6, 'Día de Reyes', 'comercial'], [1, 21, 'Día de la Altagracia', 'feriado'], [1, 26, 'Día de Duarte', 'feriado'],
    [2, 14, 'San Valentín', 'comercial'], [2, 27, 'Independencia', 'feriado'], [5, 1, 'Día del Trabajo', 'feriado'], [8, 16, 'Restauración', 'feriado'],
    [9, 24, 'Las Mercedes', 'feriado'], [11, 6, 'Día de la Constitución', 'feriado'], [12, 24, 'Nochebuena', 'comercial'], [12, 25, 'Navidad', 'comercial'], [12, 31, 'Nochevieja', 'comercial'],
  ];
  for (const [m, d, name, kind] of fixed) if (m === month) add(d, name, kind);
  if (month === 12) for (let d = 15; d <= 20; d++) add(d, 'Doble sueldo', 'comercial'); // se paga a más tardar el 20 de diciembre
  if (month === 11) {
    const bf = nthWeekday(year, 11, 4, 4) + 1;
    add(bf, 'Black Friday');
    const cm = shift(year, 11, bf, 3);
    if (cm.month === 11) add(cm.day, 'Cyber Monday');
  }
  if (month === 12) {
    const bf = nthWeekday(year, 11, 4, 4) + 1, cm = shift(year, 11, bf, 3);
    if (cm.month === 12) add(cm.day, 'Cyber Monday');
  }
  const motherOrFather = (m: number, name: string) => {
    if (month !== m) return;
    const sun = lastWeekday(year, m, 0);
    add(sun - 2, 'Compras ' + name);
    add(sun - 1, 'Compras ' + name);
    add(sun, name);
  };
  motherOrFather(5, 'Día de las Madres'); // último domingo de mayo
  motherOrFather(7, 'Día de los Padres'); // último domingo de julio
  const e = easter(year);
  for (const [n, name] of [[-3, 'Jueves Santo'], [-2, 'Viernes Santo'], [60, 'Corpus Christi']] as [number, string][]) {
    const d = shift(year, e.month, e.day, n);
    if (d.month === month) add(d.day, name, 'feriado');
  }
  return ev.sort((a, b) => a.day - b.day);
}

export const MONTH_NOTES: Record<number, string> = {
  1: 'Enero: Reyes (5 y 6) suele mover regalos de juegos y consolas.',
  8: 'Agosto: temporada de regreso a clases (laptops, impresoras, mochilas).',
  11: 'Noviembre: Black Friday y Cyber Monday.',
  12: 'Diciembre: doble sueldo (hasta el 20) y Navidad.',
};

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

export const SPIKE = 2.2; // un día con más de 2,2× la media de su mes se trata como pico único
type HistDay = {date: string; ym: string; day: number; weekday: number; lastDay: number; r: number; events: string[]; spike: boolean; quincena: boolean};

// Cada día como proporción de la media de SU mes (así no importa la escala de cada consulta).
export function historyDays(series: WordSeries): HistDay[] {
  const seen = new Set<string>(), byMonth = new Map<string, [string, number][]>();
  for (const [date, v] of series) {
    if (seen.has(date) || v === null) continue;
    seen.add(date);
    const ym = date.slice(0, 7);
    if (!byMonth.has(ym)) byMonth.set(ym, []);
    byMonth.get(ym)!.push([date, v]);
  }
  const out: HistDay[] = [];
  for (const [ym, pts] of byMonth) {
    const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7)), lastDay = daysInMonth(y, m);
    const avg = mean(pts.map(p => p[1]));
    if (pts.length < 20 || avg <= 0) continue; // meses incompletos o sin búsquedas no enseñan el patrón
    const evs = rdEvents(y, m);
    for (const [date, v] of pts) {
      const day = Number(date.slice(8, 10)), r = v / avg;
      out.push({date, ym, day, weekday: new Date(parseIso(date)).getUTCDay(), lastDay, r, events: evs.filter(e => e.day === day).map(e => e.name), spike: r > SPIKE, quincena: isQuincena(day, lastDay)});
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export type Model = {weekday: number[]; quincena: number; events: Record<string, {lift: number; samples: number}>; baseDays: number; spikes: {date: string; r: number}[]; months: string[]};

export function fitModel(days: HistDay[]): Model {
  const base = days.filter(d => !d.spike && !d.events.length);
  const wdRaw = Array.from({length: 7}, (_, k) => {
    const xs = base.filter(d => d.weekday === k && !d.quincena).map(d => d.r);
    return xs.length >= 3 ? median(xs)! : 1;
  });
  const wdMean = mean(wdRaw) || 1;
  const weekday = wdRaw.map(v => v / wdMean);
  const qs = base.filter(d => d.quincena).map(d => d.r / weekday[d.weekday]);
  const quincena = qs.length >= 4 ? Math.max(0.6, Math.min(1.6, median(qs)!)) : 1;
  const events: Model['events'] = {};
  for (const d of days.filter(x => x.events.length && !x.spike)) {
    const lift = d.r / (weekday[d.weekday] * (d.quincena ? quincena : 1));
    for (const name of d.events) {
      const e = (events[name] ??= {lift: 0, samples: 0});
      e.lift = (e.lift * e.samples + lift) / (e.samples + 1);
      e.samples++;
    }
  }
  return {weekday, quincena, events, baseDays: base.length, spikes: days.filter(d => d.spike).map(d => ({date: d.date, r: d.r})), months: [...new Set(days.map(d => d.ym))]};
}

export type Level = 'muy_fuerte' | 'fuerte' | 'normal' | 'flojo';
export const LEVELS: Record<Level, {label: string; color: string}> = {
  muy_fuerte: {label: 'Muy probable fuerte', color: '#6be2bc'},
  fuerte: {label: 'Probable fuerte', color: '#3f9f84'},
  normal: {label: 'Normal', color: '#2a3a49'},
  flojo: {label: 'Flojo', color: '#5a3940'},
};
export const levelOf = (score: number): Level => (score >= 1.15 ? 'muy_fuerte' : score >= 1.05 ? 'fuerte' : score > 0.92 ? 'normal' : 'flojo');
const pctTxt = (x: number) => (x >= 1 ? '+' : '−') + Math.round(Math.abs(x - 1) * 100) + ' %';

export type ForecastDay = {date: string; day: number; weekday: number; score: number; level: Level; expected: number | null; reasons: string[]; events: RdEvent[]};

// Pesos de cada día del mes según el modelo (para el pronóstico y para la prueba de acierto).
export function dayWeights(model: Model, month: YearMonth) {
  const last = daysInMonth(month.year, month.month), evs = rdEvents(month.year, month.month);
  return Array.from({length: last}, (_, i) => {
    const day = i + 1, weekday = new Date(Date.UTC(month.year, month.month - 1, day)).getUTCDay(), q = isQuincena(day, last);
    const events = evs.filter(e => e.day === day);
    const lifts = events.map(e => model.events[e.name]?.lift).filter((x): x is number => x !== undefined);
    const ev = lifts.length ? Math.max(...lifts) : 1;
    const reasons: string[] = [];
    if (Math.abs(model.weekday[weekday] - 1) >= 0.03) reasons.push(`${WEEKDAYS_LONG[weekday]} ${pctTxt(model.weekday[weekday])}`);
    if (q && Math.abs(model.quincena - 1) >= 0.03) reasons.push(`quincena ${pctTxt(model.quincena)}`);
    for (const e of events) {
      const m = model.events[e.name];
      reasons.push(m ? `${e.name} ${pctTxt(m.lift)} (visto ${m.samples} ${m.samples === 1 ? 'vez' : 'veces'})` : `${e.name} (sin datos previos)`);
    }
    return {date: isoDate(month.year, month.month, day), day, weekday, w: model.weekday[weekday] * (q ? model.quincena : 1) * ev, reasons, events};
  });
}

// Total esperado del mes: el mismo mes del año pasado (Google Ads); si no existe, la media de 12 meses.
export function expectedTotal(item: DemandItem, month: YearMonth): {total: number | null; basis: string} {
  const ly = item.monthly.find(m => m.year === month.year - 1 && m.month === month.month)?.volume ?? null;
  if (ly !== null && ly > 0) return {total: ly, basis: 'mismo mes del año pasado'};
  if (item.searchVolume) return {total: item.searchVolume, basis: 'media de los últimos 12 meses'};
  return {total: null, basis: 'sin total de Google Ads'};
}

export type Backtest = {month: string; hits: number; strongDays: number; randomHits: number};

// Prueba de acierto: se aprende SIN el último mes completo y se predice ese mes.
export function backtest(days: HistDay[]): Backtest | null {
  const months = [...new Set(days.map(d => d.ym))].sort();
  if (months.length < 3) return null;
  const target = months.at(-1)!, train = days.filter(d => d.ym !== target), actual = days.filter(d => d.ym === target);
  const model = fitModel(train);
  if (model.baseDays < 40) return null;
  const ym = {year: Number(target.slice(0, 4)), month: Number(target.slice(5, 7))};
  const pred = new Map(dayWeights(model, ym).map(d => [d.date, d.w]));
  const k = Math.max(3, Math.round(actual.length * 0.3));
  const topActual = new Set([...actual].sort((a, b) => b.r - a.r).slice(0, k).map(d => d.date));
  const topPred = [...actual].sort((a, b) => (pred.get(b.date) ?? 1) - (pred.get(a.date) ?? 1)).slice(0, k).map(d => d.date);
  return {month: target, hits: topPred.filter(d => topActual.has(d)).length, strongDays: k, randomHits: Math.round(((k * k) / actual.length) * 10) / 10};
}

export type Forecast = {
  days: ForecastDay[];
  model: Model;
  total: number | null;
  basis: string;
  confidence: 'alta' | 'media' | 'baja';
  backtest: Backtest | null;
  events: RdEvent[];
  noData: boolean;
};

export function forecastMonth(series: WordSeries, item: DemandItem, month: YearMonth): Forecast {
  const hist = historyDays(series);
  const model = fitModel(hist);
  const weights = dayWeights(model, month);
  // Se compara con un día TÍPICO (mediana), para que los días corrientes salgan «normal».
  const avgW = median(weights.map(w => w.w)) || 1, sumW = weights.reduce((s, w) => s + w.w, 0) || 1;
  const {total, basis} = expectedTotal(item, month);
  const bt = backtest(hist);
  const beats = bt ? bt.hits - bt.randomHits : 0;
  const confidence: Forecast['confidence'] = model.baseDays < 45 || (bt !== null && beats <= 0) ? 'baja' : model.baseDays >= 100 && bt !== null && beats >= bt.strongDays * 0.2 ? 'alta' : 'media';
  return {
    days: weights.map(w => ({date: w.date, day: w.day, weekday: w.weekday, score: w.w / avgW, level: levelOf(w.w / avgW), expected: total === null ? null : Math.round((total * w.w) / sumW), reasons: w.reasons, events: w.events})),
    model, total, basis, confidence, backtest: bt, events: rdEvents(month.year, month.month), noData: hist.length < 20,
  };
}

// Meses que se pueden pronosticar: el actual y los 3 siguientes.
export function forecastMonths(today: string): YearMonth[] {
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
  return Array.from({length: 4}, (_, i) => {
    const t = new Date(Date.UTC(y, m - 1 + i, 1));
    return {year: t.getUTCFullYear(), month: t.getUTCMonth() + 1};
  });
}

// Meses de historial a pedir para pronosticar `target`: los 6 meses completos más recientes
// (2 ventanas de 3 meses) y la ventana que termina en el mismo mes del año pasado.
export function forecastHistoryMonths(target: YearMonth, today: string): YearMonth[] {
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
  const at = (n: number) => {
    const t = new Date(Date.UTC(y, m - 1 + n, 1));
    return {year: t.getUTCFullYear(), month: t.getUTCMonth() + 1};
  };
  return [at(-1), at(-4), {year: target.year - 1, month: target.month}];
}
