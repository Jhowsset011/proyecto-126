// «Demanda por días»: buscador propio (hasta 5 productos), un mes, y varios gráficos por día.
// Google Trends da la forma de cada día; Google Ads, el total del mes. Las búsquedas por día son ESTIMADAS.
import {useEffect, useState} from 'react';
import {Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis} from 'recharts';
import {AlertCircle, CalendarDays, CalendarRange, Download, History, Loader2, Plus, Repeat, TrendingUp, X} from 'lucide-react';
import {MONTHS, normalizeKeyword, type DemandItem} from '../lib/demand';
import {DAILY_MAX_KEYWORDS, WEEKDAYS, WEEKDAYS_LONG, addMonths, currentYm, dailyMonths, dailyStats, daysInMonth, estimateDaily, isQuincena, mergeSeries, sameYm, todayRD, ymKeyOf, type DailySeries, type WordSeries, type YearMonth} from '../lib/daily';
import {apiFetch, serverMode} from './auth';
import {COLORS, Empty, axis, fmt, tooltip} from './DemandCharts';
import {csvCell, download} from './DemandList';

export type DailyResp = {keywords: string[]; items: DemandItem[]; windows: Record<string, {from: string; to: string; series: Record<string, WordSeries>}>; cost: number; fromCache: boolean; spentToday: number; budget: number};
export type DailyPreview = {trendsNew: number; adsNew: number; estimatedCost: number};

export const ymName = (p: YearMonth) => MONTHS[p.month - 1] + ' ' + p.year;
export const ymParse = (k: string): YearMonth => ({year: Number(k.slice(0, 4)), month: Number(k.slice(5, 7))});
const MON_FIRST = [1, 2, 3, 4, 5, 6, 0];
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const color = (i: number) => COLORS[i % COLORS.length];

// ---------- Piezas compartidas con el Calendario de pronóstico ----------

export function KeywordPicker({keywords, onChange, onError}: {keywords: string[]; onChange: (k: string[]) => void; onError: (m: string) => void}) {
  const [text, setText] = useState('');
  const add = (raw: string) => {
    const parts = raw.split(/[\n,;]+/).map(normalizeKeyword).filter(k => k.length >= 2 && k.length <= 80);
    const next = [...new Set([...keywords, ...parts])];
    if (next.length > DAILY_MAX_KEYWORDS) onError(`Máximo ${DAILY_MAX_KEYWORDS} productos a la vez.`);
    onChange(next.slice(0, DAILY_MAX_KEYWORDS));
    setText('');
  };
  return <>
    <form className="discover-form" onSubmit={e => {e.preventDefault(); if (text.trim()) add(text);}}>
      <CalendarDays size={20} />
      <input aria-label="Producto" placeholder={keywords.length ? 'Añade otro producto (hasta 5)…' : 'Escribe un producto: ps5, impresora epson… (hasta 5, separados por comas)'} value={text} maxLength={400} onChange={e => setText(e.target.value)} />
      <button type="submit" className="btn" disabled={!text.trim() || keywords.length >= DAILY_MAX_KEYWORDS}><Plus size={16} />Añadir</button>
    </form>
    <div className="compare-chips">{keywords.length ? keywords.map((k, i) => <span key={k}><i style={{background: color(i)}} />{k}<button aria-label={'Quitar ' + k} onClick={() => onChange(keywords.filter(x => x !== k))}><X size={13} /></button></span>) : <small>Añade de 1 a {DAILY_MAX_KEYWORDS} productos.</small>}</div>
  </>;
}

// Aviso de costo antes de consultar (la consulta de aviso es gratis: solo mira la caché).
export function usePreview(keywords: string[], months: string[], enabled: boolean) {
  const [preview, setPreview] = useState<DailyPreview | null>(null);
  const key = keywords.join('|') + '#' + months.join('|');
  useEffect(() => {
    if (!enabled || !keywords.length) return;
    let live = true;
    const t = setTimeout(() => {
      apiFetch<DailyPreview>('/api/daily/preview', {keywords, months}).then(p => {if (live) setPreview(p);}, () => {if (live) setPreview(null);});
    }, 250);
    return () => {live = false; clearTimeout(t);};
  }, [key, enabled]); // eslint-disable-line react-hooks/exhaustive-deps
  return keywords.length ? preview : null;
}

export function CostLine({preview, count}: {preview: DailyPreview | null; count: number}) {
  if (!count) return null;
  if (!preview) return <p className="helper daily-cost">Calculando el costo…</p>;
  if (!preview.trendsNew && !preview.adsNew) return <p className="helper daily-cost"><strong className="mint-text">Sin costo:</strong> todo está guardado.</p>;
  return <p className="helper daily-cost">{preview.trendsNew > 0 && <>{preview.trendsNew} consulta{preview.trendsNew === 1 ? '' : 's'} nueva{preview.trendsNew === 1 ? '' : 's'} a Google Trends</>}{preview.trendsNew > 0 && preview.adsNew > 0 && ' + '}{preview.adsNew > 0 && <>total mensual de {preview.adsNew} producto{preview.adsNew === 1 ? '' : 's'} (1 consulta a Google Ads)</>} · <strong>unos {fmt(preview.estimatedCost, 3)} USD</strong>. Lo ya guardado no se cobra.</p>;
}

export type CalCell = {day: number; bg: string; fg?: string; value?: string; title: string; badge?: string; muted?: boolean};
export function MonthCalendar({month, cells}: {month: YearMonth; cells: CalCell[]}) {
  const first = (new Date(Date.UTC(month.year, month.month - 1, 1)).getUTCDay() + 6) % 7; // lunes = 0
  const byDay = new Map(cells.map(c => [c.day, c]));
  const slots = [...Array.from({length: first}, () => null), ...Array.from({length: daysInMonth(month.year, month.month)}, (_, i) => byDay.get(i + 1) ?? {day: i + 1, bg: 'transparent', title: 'sin datos', muted: true})];
  return <div className="calendar" role="grid" aria-label={'Calendario de ' + ymName(month)}>
    {['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'].map(d => <div key={d} className="cal-head" role="columnheader">{d}</div>)}
    {slots.map((c, i) => c === null ? <div key={'e' + i} className="cal-empty" /> :
      <div key={c.day} role="gridcell" className={'cal-day' + (c.muted ? ' muted' : '')} style={{background: c.bg, color: c.fg}} title={c.title}>
        <span className="cal-num">{c.day}</span>{c.value && <span className="cal-val">{c.value}</span>}{c.badge && <span className="cal-badge">{c.badge}</span>}
      </div>)}
  </div>;
}

type SavedDaily = {id: number; keywords: string[]; month: string; createdAt: string; userName: string};
export function DailyHistory({kind, refresh, onOpen}: {kind: 'dias' | 'pronostico'; refresh: number; onOpen: (keywords: string[], month: string) => void}) {
  const [items, setItems] = useState<SavedDaily[] | null>(null);
  useEffect(() => {
    let live = true;
    apiFetch<{items: SavedDaily[]}>('/api/daily/history?kind=' + kind).then(d => {if (live) setItems(d.items);}, () => {});
    return () => {live = false;};
  }, [kind, refresh]);
  if (!items?.length) return null;
  return <section className="panel">
    <div className="panel-header"><div><span className="section-eyebrow">HISTORIAL DEL EQUIPO</span><h2>{kind === 'dias' ? 'Búsquedas por días recientes' : 'Pronósticos recientes'}</h2></div><History size={21} className="mint-text" /></div>
    <div className="table-wrap"><table className="demand-table"><thead><tr><th>Productos</th><th>Mes</th><th>Quién</th><th>Cuándo</th><th /></tr></thead><tbody>
      {items.map(h => <tr key={h.id}><td><strong>{h.keywords.join(' · ')}</strong></td><td>{ymName(ymParse(h.month))}</td><td>{h.userName}</td><td>{new Date(h.createdAt).toLocaleString('es-DO', {timeZone: 'America/Santo_Domingo', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit'})}</td><td className="row-actions"><button className="btn subtle" onClick={() => onOpen(h.keywords, h.month)}>Ver de nuevo</button></td></tr>)}
    </tbody></table></div>
    <p className="helper padded">«Ver de nuevo» usa los datos guardados: no se cobra.</p>
  </section>;
}

// ---------- Página «Demanda por días» ----------

export function DailyPage({preset, onDemand}: {preset?: {keywords: string[]; n: number}; onDemand?: () => void}) {
  const months = dailyMonths();
  const [keywords, setKeywords] = useState<string[]>(preset?.keywords.slice(0, DAILY_MAX_KEYWORDS) ?? []);
  const [sel, setSel] = useState(ymKeyOf(months[1] ?? months[0]));
  const [data, setData] = useState<{resp: DailyResp; month: string} | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [refresh, setRefresh] = useState(0);
  const preview = usePreview(keywords, [sel], serverMode && !busy);
  const thisMonth = ymKeyOf(currentYm());

  async function run(kw = keywords, month = sel) {
    if (!kw.length) return setError('Añade al menos un producto.');
    setBusy(true);
    setError('');
    try {
      const resp = await apiFetch<DailyResp>('/api/daily', {keywords: kw, months: [month], kind: 'dias'});
      setData({resp, month});
      setRefresh(r => r + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="demand">
    <section className="panel demand-search">
      <div className="panel-header"><div><span className="section-eyebrow">GOOGLE TRENDS + GOOGLE ADS · RD</span><h2>¿Qué días se busca más?</h2></div><CalendarRange size={23} className="mint-text" /></div>
      <KeywordPicker keywords={keywords} onChange={k => {setKeywords(k); setError('');}} onError={setError} />
      <div className="daily-controls padded-row">
        <label className="daily-select"><CalendarDays size={16} /><span>Mes</span>
          <select value={sel} onChange={e => setSel(e.target.value)} aria-label="Elegir mes">{months.map(m => <option key={ymKeyOf(m)} value={ymKeyOf(m)}>{ymName(m)}{ymKeyOf(m) === thisMonth ? ' (en curso)' : ''}</option>)}</select>
        </label>
        <button className="btn primary" disabled={!serverMode || busy || !keywords.length} onClick={() => void run()}>{busy ? <Loader2 size={16} className="spin" /> : <CalendarRange size={16} />}{busy ? 'Consultando…' : 'Ver días'}</button>
      </div>
      {serverMode ? <CostLine preview={preview} count={keywords.length} /> : <p className="helper daily-cost">Esta sección consulta Google Trends desde el servidor: no está disponible en la versión de ejemplo.</p>}
      {error && <div className="notice error demand-error" role="alert"><AlertCircle size={18} /><span>{error}</span><button aria-label="Cerrar error" onClick={() => setError('')}><X size={16} /></button></div>}
    </section>
    {data && <DailyReport key={data.month + data.resp.keywords.join('|')} resp={data.resp} month={ymParse(data.month)} onDemand={onDemand} />}
    {!data && <section className="panel demand-empty"><div className="empty"><div className="empty-icon"><CalendarRange size={24} /></div><h3>Elige productos y un mes</h3><p>Verás las búsquedas de cada día, el calendario del mes, la comparación con el mes anterior, qué día de la semana se busca más, el efecto de la quincena y el acumulado. Cada producto y mes se guarda: lo ya buscado sale gratis en cualquier combinación.</p></div></section>}
    {serverMode && <DailyHistory kind="dias" refresh={refresh} onOpen={(k, m) => {setKeywords(k); setSel(m); void run(k, m); window.scrollTo({top: 0, behavior: 'smooth'});}} />}
  </div>;
}

function DailyReport({resp, month, onDemand}: {resp: DailyResp; month: YearMonth; onDemand?: () => void}) {
  const [view, setView] = useState<'est' | 'idx'>('est'), [focus, setFocus] = useState(0);
  const win = resp.windows[ymKeyOf(month)];
  const kw = resp.keywords, items = kw.map(k => resp.items.find(i => i.keyword === k) ?? {keyword: k, searchVolume: null, competition: null, cpc: null, monthly: []});
  const days = mergeSeries(kw.map(k => win?.series[k]));
  const series = estimateDaily(days, items, month), prevMonth = addMonths(month, -1), prev = estimateDaily(days, items, prevMonth);
  const current = sameYm(month, currentYm(todayRD()));
  const header = <div className="report-heading"><div><span className="section-eyebrow">POR DÍAS · RD</span><h2>{kw.join(' vs ')} · {ymName(month)}</h2><p>{resp.fromCache ? 'Datos guardados: sin costo.' : `Costo de esta consulta: ${fmt(resp.cost, 3)} USD · gastado hoy ${fmt(resp.spentToday, 2)} de ${fmt(resp.budget, 2)} USD.`}{current ? ' Mes en curso: hasta ayer.' : ''}</p></div>
    <div className="heading-actions"><button className="btn" onClick={() => exportDays(series, kw, month)}><Download size={16} />Descargar CSV</button></div></div>;
  if (!series.rows.length || series.noData.every(Boolean)) return <section className="product-report">{header}<article className="panel"><Empty title="Sin datos por día" text={`Google Trends no tiene suficientes búsquedas de ${kw.map(k => '«' + k + '»').join(', ')} en RD para mostrarlas por día en ${ymName(month)}. Suele pasar con productos de menos de ~100 búsquedas al mes.`} /></article></section>;

  const canEst = series.calibration.some(Boolean), est = canEst && view === 'est', multi = kw.length > 1;
  const f = Math.min(focus, kw.length - 1);
  const last = daysInMonth(month.year, month.month);
  const val = (s: DailySeries, r: DailySeries['rows'][number], i: number) => (est ? r.estimate[i] : r.index[i]) ?? null;
  const unit = est ? ' búsquedas (estimado)' : ' (índice)';
  const stats = kw.map((_, i) => dailyStats(series, i, month)), prevStats = kw.map((_, i) => dailyStats(prev, i, prevMonth));
  const vsPrev = (i: number) => {
    const a = stats[i], b = prevStats[i];
    if (!est || a.average === null || b.average === null || !b.average) return null;
    return Math.round((a.average / b.average - 1) * 100);
  };
  const rows = series.rows.map(r => ({day: String(r.day), label: `${WEEKDAYS_LONG[r.weekday]} ${r.day} ${MONTHS[month.month - 1]}`, ...Object.fromEntries(kw.map((k, i) => [k, val(series, r, i)]))}));
  const areas = [[1, 1], [14, 16], [last - 1, last]].filter(([a]) => series.rows.some(r => r.day === a));
  const lastShown = series.rows.at(-1)!.day;
  const qAreas = areas.map(([a, b]) => <ReferenceArea key={'q' + a} x1={String(a)} x2={String(Math.min(b, lastShown))} fill="#e8bf79" fillOpacity={0.08} />);
  const tip = <Tooltip {...tooltip} labelFormatter={(_, p) => String(p?.[0]?.payload?.label ?? '')} formatter={(v, name) => [v === null || v === undefined ? 'sin datos' : (est ? '~' : '') + fmt(Number(v)) + unit, String(name)]} />;
  const xDays = <XAxis dataKey="day" {...axis} interval="preserveStartEnd" minTickGap={6} tick={{fontSize: 11}} />;
  const yAxis = <YAxis {...axis} width={46} tickFormatter={v => fmt(Number(v))} />;
  const grid = <CartesianGrid stroke="#23303e" vertical={false} />;
  const s = stats[f], cal = series.calibration[f];
  // Qué datos hay de cada producto: nunca dejar un producto en blanco sin explicar por qué.
  const status = kw.map((k, i) => {
    const c = series.calibration[i], n = series.daysWithData[i], q = '«' + k + '»';
    if (c?.proxy !== undefined) return {kind: 'proxy' as const, text: <>{q}: Google no tiene búsquedas por día en RD este mes. Se reparte su total de Google Ads (~{fmt(c.volume)} en {ymName(c.month)}) con el patrón diario de «{kw[c.proxy]}». <strong>Aproximado.</strong></>};
    if (series.noData[i]) return {kind: 'none' as const, text: <>{q}: Google no tiene búsquedas suficientes por día en RD en {ymName(month)}{items[i].monthly.some(m => (m.volume ?? 0) > 0) ? '. Su total por mes sí está en Demanda en Google.' : ', ni total mensual en Google Ads.'}</>};
    if (!c) return {kind: 'index' as const, text: <>{q}: Google Ads no publica su total mensual, así que no se puede pasar a búsquedas. Se ve solo en <strong>Índice Trends</strong>{n < 14 ? ` (solo ${n} día${n === 1 ? '' : 's'} con búsquedas en el mes)` : ''}.</>};
    if (n < 14) return {kind: 'thin' as const, text: <>{q}: solo {n} día{n === 1 ? '' : 's'} con búsquedas en el mes; tómalo como referencia.</>};
    return {kind: 'ok' as const, text: null};
  });
  const shown = (i: number) => status[i].kind !== 'none' && (est ? series.calibration[i] !== null : !series.noData[i]);
  const focusShown = shown(f);
  const focusMsg = status[f].text ?? (est ? <>«{kw[f]}» no tiene búsquedas estimadas en {ymName(month)}.</> : <>«{kw[f]}» no tiene índice diario en {ymName(month)}.</>);

  // Calendario de calor del producto elegido.
  const fvals = series.rows.map(r => val(series, r, f)).filter((v): v is number => v !== null);
  const lo = Math.min(...fvals), hi = Math.max(...fvals);
  const cells: CalCell[] = series.rows.map(r => {
    const v = val(series, r, f), t = v === null || hi === lo ? 0.5 : (v - lo) / (hi - lo);
    return {day: r.day, bg: v === null ? 'transparent' : `rgba(107,226,188,${(0.08 + 0.84 * t).toFixed(3)})`, fg: t > 0.55 ? '#0c1f19' : undefined, value: v === null ? '·' : (est ? '~' : '') + fmt(v), title: `${WEEKDAYS_LONG[r.weekday]} ${r.day}: ${v === null ? 'sin datos' : (est ? '~' : '') + fmt(v) + unit}`, badge: isQuincena(r.day, last) ? 'Q' : undefined};
  });
  // Mes elegido frente al anterior (por día del mes).
  const cmp = Array.from({length: Math.max(series.rows.at(-1)?.day ?? 0, prev.rows.at(-1)?.day ?? 0)}, (_, i) => {
    const a = series.rows.find(r => r.day === i + 1), b = prev.rows.find(r => r.day === i + 1);
    return {day: String(i + 1), label: 'Día ' + (i + 1), [ymName(month)]: a ? val(series, a, f) : null, [ymName(prevMonth)]: b ? val(prev, b, f) : null};
  });
  // Acumulado del mes.
  const acc = kw.map(() => 0);
  const cum = series.rows.map(r => ({day: String(r.day), label: `Hasta el ${r.day} ${MONTHS[month.month - 1]}`, ...Object.fromEntries(kw.map((k, i) => {acc[i] += val(series, r, i) ?? 0; return [k, Math.round(acc[i])];}))}));

  return <section className="product-report daily-page">
    {header}
    <div className="dm-toolbar wide">
      <div className="dm-toggle" role="group" aria-label="Unidad">
        <button className={est ? 'active' : ''} aria-pressed={est} disabled={!canEst} onClick={() => setView('est')}>Búsquedas estimadas</button>
        <button className={!est ? 'active' : ''} aria-pressed={!est} onClick={() => setView('idx')} title="Escala de Google Trends: 100 = el día con más búsquedas de ese producto en los 3 meses">Índice Trends</button>
      </div>
      {multi && <div className="dm-toggle" role="group" aria-label="Producto en detalle">{kw.map((k, i) => <button key={k} className={f === i ? 'active' : ''} aria-pressed={f === i} onClick={() => setFocus(i)}><i className="dot" style={{background: color(i)}} />{k}</button>)}</div>}
    </div>

    {status.some(x => x.kind !== 'ok') && <div className="notice daily-notice"><AlertCircle size={17} /><div>
      <strong>Datos de cada producto</strong>
      <ul>{status.map((x, i) => x.text && <li key={kw[i]}><i className="dot" style={{background: color(i)}} /> {x.text}</li>)}</ul>
      {status.some(x => x.kind === 'none') && <p>Los productos con pocas búsquedas no tienen datos por día en Google, pero sí por mes.{onDemand && <> <button className="link-button" onClick={onDemand}>Ver en Demanda en Google</button></>}</p>}
    </div></div>}

    {!focusShown ? <article className="panel daily-empty"><Empty title={'Sin datos por día de «' + kw[f] + '»'} text={focusMsg} /></article> : <div className="demand-cards daily-cards">
      <article className="metric"><div className="metric-top"><span>{current ? 'En lo que va de mes' : 'Total del mes'}</span><TrendingUp size={17} /></div><strong>{s.total !== null ? (cal?.direct && !current ? '' : '~') + fmt(s.total) : '—'}</strong><p>{s.total === null ? 'solo índice: falta el total de Google Ads' : cal?.direct && !current ? 'búsquedas (total real de Google Ads)' : `estimado · escala de ${ymName(cal!.month)}`}</p></article>
      <article className="metric"><div className="metric-top"><span>Día pico</span><CalendarDays size={17} /></div><strong>{s.peak ? cap(`${WEEKDAYS[s.peak.weekday]} ${s.peak.day}`) : '—'}</strong><p>{s.peak ? (s.useEstimate ? '~' + fmt(s.peak.v) + ' búsquedas' : 'índice ' + fmt(s.peak.v)) : 'sin datos'}</p></article>
      <article className="metric"><div className="metric-top"><span>Mejor día de la semana</span><Repeat size={17} /></div><strong>{s.bestWeekday !== null ? cap(WEEKDAYS_LONG[s.bestWeekday]) : '—'}</strong><p>{s.bestWeekday !== null ? (s.useEstimate ? '~' : 'índice ') + fmt(s.byWeekday[s.bestWeekday]) + (s.useEstimate ? ' de media' : '') : 'hacen falta 2 semanas de datos'}</p></article>
      <article className="metric"><div className="metric-top"><span>Quincena</span><CalendarRange size={17} /></div><strong className={s.quincenaPct === null ? '' : s.quincenaPct >= 10 ? 'mint-text' : s.quincenaPct <= -10 ? 'red-text' : ''}>{s.quincenaPct === null ? '—' : (s.quincenaPct > 0 ? '+' : '') + fmt(s.quincenaPct) + ' %'}</strong><p>días de cobro frente al resto</p></article>
      <article className="metric"><div className="metric-top"><span>Frente a {MONTHS[prevMonth.month - 1]}</span><TrendingUp size={17} /></div><strong className={(vsPrev(f) ?? 0) >= 10 ? 'mint-text' : (vsPrev(f) ?? 0) <= -10 ? 'red-text' : ''}>{vsPrev(f) === null ? '—' : (vsPrev(f)! > 0 ? '+' : '') + fmt(vsPrev(f)) + ' %'}</strong><p>media diaria frente al mes anterior</p></article>
    </div>}

    <article className="panel"><div className="panel-header"><div><span className="section-eyebrow">DÍA A DÍA</span><h2>Búsquedas de cada día</h2></div><span className="daily-legend"><i /> Quincena</span></div>
      <div className="demand-chart" role="img" aria-label={`Búsquedas por día en ${ymName(month)}`}><ResponsiveContainer width="100%" height={300}>
        {multi ? <LineChart data={rows} margin={{top: 12, right: 14, bottom: 0, left: 0}}>{qAreas}{grid}{xDays}{yAxis}{tip}<Legend />{kw.map((k, i) => shown(i) && <Line key={k} type="monotone" dataKey={k} name={series.calibration[i]?.proxy !== undefined && est ? k + ' (aprox.)' : k} stroke={color(i)} strokeWidth={2.2} strokeDasharray={series.calibration[i]?.proxy !== undefined && est ? '6 4' : undefined} dot={false} connectNulls isAnimationActive={false} />)}</LineChart>
          : <BarChart data={rows} margin={{top: 12, right: 14, bottom: 0, left: 0}}>{qAreas}{grid}{xDays}{yAxis}{tip}<Bar dataKey={kw[0]} radius={[3, 3, 0, 0]} maxBarSize={22} isAnimationActive={false}>{series.rows.map(r => <Cell key={r.date} fill={isQuincena(r.day, last) ? '#e8bf79' : COLORS[0]} />)}</Bar></BarChart>}
      </ResponsiveContainer></div></article>

    <div className="dm-grid">
      <article className="panel"><div className="panel-header"><div><span className="section-eyebrow">CALENDARIO DE CALOR · {kw[f].toUpperCase()}</span><h2>El mes de un vistazo</h2></div></div>
        {!focusShown ? <Empty title="Sin datos por día" text={focusMsg} /> : <div className="demand-chart"><MonthCalendar month={month} cells={cells} /><p className="dm-foot">Verde más intenso = más búsquedas ese día. «Q» = día de quincena.</p></div>}</article>
      <article className="panel"><div className="panel-header"><div><span className="section-eyebrow">MES ANTERIOR · {kw[f].toUpperCase()}</span><h2>{ymName(month)} frente a {ymName(prevMonth)}</h2></div></div>
        {!focusShown ? <Empty title="Sin datos por día" text={focusMsg} /> : <div className="demand-chart"><ResponsiveContainer width="100%" height={270}><LineChart data={cmp} margin={{top: 12, right: 14, bottom: 0, left: 0}}>{grid}{xDays}{yAxis}<Tooltip {...tooltip} labelFormatter={(_, p) => String(p?.[0]?.payload?.label ?? '')} formatter={(v, name) => [v === null || v === undefined ? 'sin datos' : (est ? '~' : '') + fmt(Number(v)) + unit, String(name)]} /><Legend />
          <Line type="monotone" dataKey={ymName(month)} stroke={color(f)} strokeWidth={2.4} dot={false} connectNulls isAnimationActive={false} />
          <Line type="monotone" dataKey={ymName(prevMonth)} stroke="#8b9aab" strokeWidth={1.8} strokeDasharray="5 4" dot={false} connectNulls isAnimationActive={false} />
        </LineChart></ResponsiveContainer><p className="dm-foot">Sin costo extra: el mes anterior viene en la misma consulta.</p></div>}</article>
    </div>

    <div className="dm-grid">
      <article className="panel"><div className="panel-header"><div><span className="section-eyebrow">DÍA DE LA SEMANA</span><h2>Media de lunes a domingo</h2></div></div>
        <div className="demand-chart"><ResponsiveContainer width="100%" height={250}><BarChart data={MON_FIRST.map(w => ({label: WEEKDAYS[w], ...Object.fromEntries(kw.map((k, i) => [k, stats[i].byWeekday[w] === null ? null : Math.round(stats[i].byWeekday[w]!)]))}))} margin={{top: 12, right: 10, bottom: 0, left: 0}}>
          {grid}<XAxis dataKey="label" {...axis} />{yAxis}<Tooltip {...tooltip} formatter={(v, name) => [(est ? '~' : '') + fmt(Number(v)) + (est ? ' de media' : ' (índice medio)'), String(name)]} />{multi && <Legend />}
          {kw.map((k, i) => shown(i) && <Bar key={k} dataKey={k} fill={color(i)} radius={[4, 4, 0, 0]} maxBarSize={multi ? 16 : 44} isAnimationActive={false} />)}
        </BarChart></ResponsiveContainer></div></article>
      <article className="panel"><div className="panel-header"><div><span className="section-eyebrow">QUINCENA</span><h2>Días de cobro frente al resto</h2></div></div>
        <div className="demand-chart"><ResponsiveContainer width="100%" height={250}><BarChart data={kw.map((k, i) => ({label: k, v: shown(i) ? stats[i].quincenaPct : null}))} margin={{top: 18, right: 10, bottom: 0, left: 0}}>
          {grid}<XAxis dataKey="label" {...axis} />{yAxis}<Tooltip {...tooltip} formatter={v => [(Number(v) > 0 ? '+' : '') + fmt(Number(v)) + ' %', 'Quincena frente al resto']} />
          <Bar dataKey="v" radius={[4, 4, 0, 0]} maxBarSize={56} isAnimationActive={false}>{kw.map((k, i) => <Cell key={k} fill={(stats[i].quincenaPct ?? 0) >= 0 ? color(i) : '#f2949b'} />)}</Bar>
        </BarChart></ResponsiveContainer><p className="dm-foot">Quincena: días 14–16 y fin de mes. Positivo = se busca más cuando se cobra.</p></div></article>
    </div>

    <article className="panel"><div className="panel-header"><div><span className="section-eyebrow">ACUMULADO</span><h2>Cómo se suman las búsquedas del mes</h2></div></div>
      <div className="demand-chart"><ResponsiveContainer width="100%" height={260}><LineChart data={cum} margin={{top: 12, right: 14, bottom: 0, left: 0}}>{grid}{xDays}{yAxis}{tip}{multi && <Legend />}
        {kw.map((k, i) => shown(i) && <Line key={k} type="monotone" dataKey={k} stroke={color(i)} strokeWidth={2.2} strokeDasharray={series.calibration[i]?.proxy !== undefined && est ? '6 4' : undefined} dot={false} isAnimationActive={false} />)}</LineChart></ResponsiveContainer>
        <p className="dm-foot">Una subida empinada marca los días que más aportan al total del mes.</p></div></article>

    <article className="panel"><div className="panel-header"><div><span className="section-eyebrow">DETALLE</span><h2>Todos los días</h2></div><button className="btn" onClick={() => exportDays(series, kw, month)}><Download size={16} />CSV</button></div>
      <div className="table-wrap daily-table"><table className="demand-table"><thead><tr><th>Fecha</th><th>Día</th>{kw.map((k, i) => <th key={k}><i className="dot" style={{background: color(i)}} /> {k}</th>)}</tr></thead><tbody>
        {series.rows.map(r => <tr key={r.date} className={isQuincena(r.day, last) ? 'q-row' : ''}><td>{r.day} {MONTHS[month.month - 1]}</td><td>{WEEKDAYS_LONG[r.weekday]}</td>{kw.map((k, i) => <td key={k}>{val(series, r, i) === null ? '—' : (est ? '~' : '') + fmt(val(series, r, i))}</td>)}</tr>)}
      </tbody></table></div></article>

    <div className="report-note"><AlertCircle size={18} /><p><strong>Cómo se calcula:</strong> Google Trends da la forma de cada día (0–100, cada producto en su propia escala) y Google Ads el total del mes; las búsquedas por día se reparten según esa forma, así que son <strong>aproximadas</strong>.
      {series.calibration.some(c => c && !c.direct) && <> Google Ads aún no publica el total de {ymName(month)}: la escala sale de {ymName(series.calibration.find(c => c && !c.direct)!.month)}.</>}
      {series.calibration.some(c => c?.proxy !== undefined) && <> Las líneas punteadas son aproximadas: usan el patrón diario de otro producto de la búsqueda.</>}</p></div>
  </section>;
}

function exportDays(series: DailySeries, kw: string[], month: YearMonth) {
  const head = ['Fecha', 'Día', 'Quincena', ...kw.flatMap(k => [k + ' (estimado)', k + ' (índice Trends)'])];
  const last = daysInMonth(month.year, month.month);
  const body = series.rows.map(r => [r.date, WEEKDAYS_LONG[r.weekday], isQuincena(r.day, last) ? 'sí' : '', ...kw.flatMap((_, i) => [r.estimate[i] ?? '', r.index[i] ?? ''])]);
  download([head, ...body].map(r => r.map(csvCell).join(',')).join('\r\n'), `kodex-radar-dias-${ymKeyOf(month)}.csv`);
}
