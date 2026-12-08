// «Calendario de pronóstico»: qué días de un mes próximo es más probable que se busque más cada producto.
// Aprende de ~9 meses de datos diarios (Google Trends) y del total mensual (Google Ads). Es una especulación.
import {useState} from 'react';
import {Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis} from 'recharts';
import {AlertCircle, CalendarClock, CalendarDays, Gauge, Loader2, Sparkles, Target, TrendingUp, X} from 'lucide-react';
import {MONTHS, summarize} from '../lib/demand';
import {DAILY_MAX_KEYWORDS, WEEKDAYS, WEEKDAYS_LONG, currentYm, sameYm, todayRD, ymKeyOf, type WordSeries, type YearMonth} from '../lib/daily';
import {LEVELS, MONTH_NOTES, SPIKE, forecastHistoryMonths, forecastMonth, forecastMonths, type Forecast} from '../lib/forecast';
import {apiFetch, serverMode} from './auth';
import {COLORS, Empty, axis, fmt, tooltip} from './DemandCharts';
import {CostLine, DailyHistory, KeywordPicker, MonthCalendar, usePreview, ymName, ymParse, type CalCell, type DailyResp} from './DemandDaily';

const MON_FIRST = [1, 2, 3, 4, 5, 6, 0];
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const CONF = {alta: {label: 'Alta', tone: 'mint'}, media: {label: 'Media', tone: 'amber'}, baja: {label: 'Baja', tone: 'red'}} as const;

export function ForecastPage({preset}: {preset?: {keywords: string[]; n: number}}) {
  const today = todayRD(), targets = forecastMonths(today);
  const [keywords, setKeywords] = useState<string[]>(preset?.keywords.slice(0, DAILY_MAX_KEYWORDS) ?? []);
  const [sel, setSel] = useState(ymKeyOf(targets[1]));
  const [data, setData] = useState<{resp: DailyResp; target: string} | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [refresh, setRefresh] = useState(0);
  const histMonths = (t: string) => forecastHistoryMonths(ymParse(t), today).map(ymKeyOf);
  const preview = usePreview(keywords, histMonths(sel), serverMode && !busy);

  async function run(kw = keywords, target = sel) {
    if (!kw.length) return setError('Añade al menos un producto.');
    setBusy(true);
    setError('');
    try {
      const resp = await apiFetch<DailyResp>('/api/daily', {keywords: kw, months: histMonths(target), kind: 'pronostico', label: target});
      setData({resp, target});
      setRefresh(r => r + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="demand">
    <section className="panel demand-search">
      <div className="panel-header"><div><span className="section-eyebrow">PRONÓSTICO · RD</span><h2>¿Qué días serán fuertes?</h2></div><CalendarClock size={23} className="mint-text" /></div>
      <KeywordPicker keywords={keywords} onChange={k => {setKeywords(k); setError('');}} onError={setError} />
      <div className="daily-controls padded-row">
        <label className="daily-select"><CalendarDays size={16} /><span>Mes a pronosticar</span>
          <select value={sel} onChange={e => setSel(e.target.value)} aria-label="Mes a pronosticar">{targets.map((m, i) => <option key={ymKeyOf(m)} value={ymKeyOf(m)}>{ymName(m)}{i === 0 ? ' (en curso)' : ''}</option>)}</select>
        </label>
        <button className="btn primary" disabled={!serverMode || busy || !keywords.length} onClick={() => void run()}>{busy ? <Loader2 size={16} className="spin" /> : <Sparkles size={16} />}{busy ? 'Calculando…' : 'Calcular pronóstico'}</button>
      </div>
      {serverMode ? <CostLine preview={preview} count={keywords.length} /> : <p className="helper daily-cost">Esta sección usa Google Trends desde el servidor: no está disponible en la versión de ejemplo.</p>}
      <p className="helper daily-cost">Usa los últimos 6 meses por día y el mismo mes del año pasado. Una vez guardados, los pronósticos de esos productos salen gratis.</p>
      {error && <div className="notice error demand-error" role="alert"><AlertCircle size={18} /><span>{error}</span><button aria-label="Cerrar error" onClick={() => setError('')}><X size={16} /></button></div>}
    </section>
    {data && <ForecastReport key={data.target + data.resp.keywords.join('|')} resp={data.resp} target={ymParse(data.target)} />}
    {!data && <section className="panel demand-empty"><div className="empty"><div className="empty-icon"><CalendarClock size={24} /></div><h3>Elige productos y el mes a pronosticar</h3><p>El calendario marca qué días es más probable que se busque más, según el día de la semana, la quincena y las fechas comerciales de RD (Reyes, Madres, Black Friday, doble sueldo…), aprendido de cómo se movió cada producto. También verás cuánto habría acertado con un mes que ya pasó.</p></div></section>}
    {serverMode && <DailyHistory kind="pronostico" refresh={refresh} onOpen={(k, m) => {setKeywords(k); setSel(targets.some(t => ymKeyOf(t) === m) ? m : ymKeyOf(targets[1])); void run(k, targets.some(t => ymKeyOf(t) === m) ? m : ymKeyOf(targets[1])); window.scrollTo({top: 0, behavior: 'smooth'});}} />}
  </div>;
}

function ForecastReport({resp, target}: {resp: DailyResp; target: YearMonth}) {
  const [focus, setFocus] = useState(0);
  const kw = resp.keywords;
  const forecasts: Forecast[] = kw.map(k => {
    const series: WordSeries = Object.values(resp.windows).flatMap(w => w.series[k] ?? []);
    const item = resp.items.find(i => i.keyword === k) ?? {keyword: k, searchVolume: null, competition: null, cpc: null, monthly: []};
    return forecastMonth(series, item, target);
  });
  const f = Math.min(focus, kw.length - 1), fc = forecasts[f];
  const today = todayRD(), isCurrent = sameYm(target, currentYm(today)), todayDay = Number(today.slice(8, 10));
  const strong = fc.days.filter(d => d.level === 'muy_fuerte' || d.level === 'fuerte');
  const top = [...fc.days].filter(d => !isCurrent || d.day >= todayDay).sort((a, b) => b.score - a.score).slice(0, 5);
  const trend = summarize(resp.items.find(i => i.keyword === kw[f]) ?? {keyword: kw[f], searchVolume: null, competition: null, cpc: null, monthly: []});

  const header = <div className="report-heading"><div><span className="section-eyebrow">CALENDARIO DE PRONÓSTICO · RD</span><h2>{kw.join(' vs ')} · {ymName(target)}</h2><p>{resp.fromCache ? 'Datos guardados: sin costo.' : `Costo de esta consulta: ${fmt(resp.cost, 3)} USD · gastado hoy ${fmt(resp.spentToday, 2)} de ${fmt(resp.budget, 2)} USD.`}</p></div></div>;
  if (fc.noData && forecasts.every(x => x.noData)) return <section className="product-report">{header}<article className="panel"><Empty title="Sin datos suficientes" text={`Google Trends no tiene suficientes búsquedas diarias de ${kw.map(k => '«' + k + '»').join(', ')} en RD para aprender un patrón. Suele pasar con productos de menos de ~100 búsquedas al mes.`} /></article></section>;

  const cells: CalCell[] = fc.days.map(d => {
    const past = isCurrent && d.day < todayDay, L = LEVELS[d.level];
    return {day: d.day, bg: past ? 'transparent' : L.color, fg: d.level === 'muy_fuerte' ? '#0c1f19' : undefined, muted: past,
      value: past ? 'ya pasó' : d.expected !== null ? '~' + fmt(d.expected) : Math.round(d.score * 100) + '%',
      badge: d.events.length ? '★' : undefined,
      title: `${WEEKDAYS_LONG[d.weekday]} ${d.day}: ${L.label}${d.expected !== null ? ` · ~${fmt(d.expected)} búsquedas` : ''}${d.reasons.length ? '\n' + d.reasons.join('\n') : ''}`};
  });
  const bt = fc.backtest;

  return <section className="product-report forecast-page">
    {header}
    {kw.length > 1 && <div className="dm-toolbar wide"><div className="dm-toggle" role="group" aria-label="Producto">{kw.map((k, i) => <button key={k} className={f === i ? 'active' : ''} aria-pressed={f === i} onClick={() => setFocus(i)}><i className="dot" style={{background: COLORS[i % COLORS.length]}} />{k}</button>)}</div></div>}

    <div className="demand-cards daily-cards forecast-cards">
      <article className="metric"><div className="metric-top"><span>Total esperado</span><TrendingUp size={17} /></div><strong>{fc.total === null ? '—' : '~' + fmt(fc.total)}</strong><p>{fc.total === null ? 'sin total de Google Ads' : 'búsquedas · ' + fc.basis}{trend.trendPct !== null ? ` · tendencia actual ${trend.trendPct > 0 ? '+' : ''}${trend.trendPct} %` : ''}</p></article>
      <article className="metric"><div className="metric-top"><span>Días fuertes previstos</span><CalendarDays size={17} /></div><strong>{strong.length}</strong><p>de {fc.days.length} días ({fc.days.filter(d => d.level === 'muy_fuerte').length} muy probables)</p></article>
      <article className="metric"><div className="metric-top"><span>Confianza</span><Gauge size={17} /></div><strong><span className={'badge big ' + CONF[fc.confidence].tone}>{CONF[fc.confidence].label}</span></strong><p>{fc.model.baseDays} días normales aprendidos · {fc.model.months.length} meses</p></article>
      <article className="metric"><div className="metric-top"><span>Prueba de acierto</span><Target size={17} /></div><strong>{bt ? `${bt.hits} de ${bt.strongDays}` : '—'}</strong><p>{bt ? `días fuertes de ${ymName(ymParse(bt.month))} (al azar: ~${fmt(bt.randomHits, 1)})` : 'faltan meses para probarlo'}</p></article>
    </div>

    <div className="dm-grid forecast-grid">
      <article className="panel"><div className="panel-header"><div><span className="section-eyebrow">CALENDARIO · {kw[f].toUpperCase()}</span><h2>{ymName(target)}</h2></div></div>
        <div className="demand-chart"><MonthCalendar month={target} cells={cells} />
          <div className="forecast-legend">{(Object.keys(LEVELS) as (keyof typeof LEVELS)[]).map(l => <span key={l}><i style={{background: LEVELS[l].color}} />{LEVELS[l].label}</span>)}<span><b>★</b> Fecha comercial o feriado</span></div>
          <p className="dm-foot">Pasa el cursor (o toca) un día para ver por qué. Las cifras son búsquedas estimadas.</p></div></article>
      <article className="panel"><div className="panel-header"><div><span className="section-eyebrow">LOS MEJORES DÍAS</span><h2>Días más fuertes previstos</h2></div></div>
        <ol className="forecast-top">{top.map(d => <li key={d.day}><div><strong>{cap(WEEKDAYS_LONG[d.weekday])} {d.day} {MONTHS[target.month - 1]}</strong><span className="badge" style={{borderColor: LEVELS[d.level].color, color: d.level === 'normal' ? undefined : LEVELS[d.level].color}}>{LEVELS[d.level].label}</span></div>
          <p>{d.expected !== null ? `~${fmt(d.expected)} búsquedas · ` : ''}{Math.round((d.score - 1) * 100) >= 0 ? '+' : ''}{Math.round((d.score - 1) * 100)} % sobre un día normal{d.reasons.length ? ' · ' + d.reasons.join(' · ') : ''}</p></li>)}</ol>
        {fc.events.length > 0 && <div className="forecast-events"><h3 className="dm-title">Fechas de {MONTHS[target.month - 1]} en RD</h3>
          <ul>{[...new Map(fc.events.map(e => [e.name, e])).values()].map(e => {
            const m = fc.model.events[e.name];
            return <li key={e.name}><span>{e.name} <small>({fc.events.filter(x => x.name === e.name).map(x => x.day).join(', ')})</small></span><span className={m ? (m.lift >= 1.05 ? 'mint-text' : m.lift <= 0.95 ? 'red-text' : '') : 'no-data'}>{m ? `${m.lift >= 1 ? '+' : '−'}${Math.round(Math.abs(m.lift - 1) * 100)} % visto antes` : 'sin datos previos'}</span></li>;
          })}</ul></div>}
      </article>
    </div>

    <div className="dm-grid">
      <article className="panel"><div className="panel-header"><div><span className="section-eyebrow">PATRÓN APRENDIDO</span><h2>Efecto del día de la semana</h2></div></div>
        <div className="demand-chart"><ResponsiveContainer width="100%" height={240}><BarChart data={MON_FIRST.map(w => ({label: WEEKDAYS[w], v: Math.round((fc.model.weekday[w] - 1) * 100)}))} margin={{top: 16, right: 10, bottom: 0, left: 0}}>
          <CartesianGrid stroke="#23303e" vertical={false} /><XAxis dataKey="label" {...axis} /><YAxis {...axis} width={44} tickFormatter={v => v + '%'} />
          <Tooltip {...tooltip} formatter={v => [(Number(v) > 0 ? '+' : '') + v + ' % frente a un día medio', '']} />
          <Bar dataKey="v" radius={[4, 4, 0, 0]} maxBarSize={44} isAnimationActive={false}>{MON_FIRST.map(w => <Cell key={w} fill={fc.model.weekday[w] >= 1 ? COLORS[0] : '#f2949b'} />)}</Bar>
        </BarChart></ResponsiveContainer></div></article>
      <article className="panel method-card forecast-factors"><span className="section-eyebrow">CÓMO SE CALCULA</span><h2>Factores de «{kw[f]}»</h2>
        <ul>
          <li><strong>Quincena:</strong> {fc.model.quincena === 1 ? 'sin efecto claro' : `${fc.model.quincena > 1 ? '+' : '−'}${Math.round(Math.abs(fc.model.quincena - 1) * 100)} % en los días 14–16 y fin de mes`}.</li>
          <li><strong>Día de la semana:</strong> el mejor es el {WEEKDAYS_LONG[fc.model.weekday.indexOf(Math.max(...fc.model.weekday))]} ({Math.round((Math.max(...fc.model.weekday) - 1) * 100) >= 0 ? '+' : ''}{Math.round((Math.max(...fc.model.weekday) - 1) * 100)} %).</li>
          <li><strong>Total del mes:</strong> {fc.basis}{fc.total !== null ? ` (~${fmt(fc.total)})` : ''}.</li>
          <li><strong>Picos únicos excluidos:</strong> {fc.model.spikes.length ? fc.model.spikes.slice(0, 4).map(s => `${Number(s.date.slice(8, 10))} ${MONTHS[Number(s.date.slice(5, 7)) - 1]} ${s.date.slice(0, 4)} (×${fmt(s.r, 1)})`).join(', ') + (fc.model.spikes.length > 4 ? '…' : '') : 'ninguno'}. Días con más de {fmt(SPIKE, 1)}× lo normal no se usan para el patrón.</li>
          <li><strong>Datos usados:</strong> {fc.model.months.map(m => MONTHS[Number(m.slice(5, 7)) - 1] + ' ' + m.slice(2, 4)).join(', ')}.</li>
        </ul>
        {MONTH_NOTES[target.month] && <p className="helper">{MONTH_NOTES[target.month]}</p>}
      </article>
    </div>

    {kw.length > 1 && <article className="panel"><div className="panel-header"><div><span className="section-eyebrow">RESUMEN</span><h2>Todos los productos</h2></div></div>
      <div className="table-wrap"><table className="demand-table"><thead><tr><th>Producto</th><th>Total esperado</th><th>Días fuertes</th><th>Mejores días</th><th>Confianza</th></tr></thead><tbody>
        {forecasts.map((x, i) => <tr key={kw[i]}><td><strong><i className="dot" style={{background: COLORS[i % COLORS.length]}} />{kw[i]}</strong></td><td>{x.total === null ? '—' : '~' + fmt(x.total)}</td>
          <td>{x.noData ? <span className="no-data">sin datos diarios</span> : x.days.filter(d => d.level === 'muy_fuerte' || d.level === 'fuerte').length}</td>
          <td>{x.noData ? '—' : [...x.days].sort((a, b) => b.score - a.score).slice(0, 3).map(d => `${WEEKDAYS[d.weekday]} ${d.day}`).join(', ')}</td>
          <td><span className={'badge ' + CONF[x.confidence].tone}>{CONF[x.confidence].label}</span></td></tr>)}
      </tbody></table></div></article>}

    <div className="report-note"><AlertCircle size={18} /><p><strong>Es un pronóstico, no una garantía.</strong> Repite los patrones que ya se vieron (día de la semana, quincena, fechas comerciales) y no puede prever eventos nuevos, como un lanzamiento o una noticia. Úsalo para planificar inventario y anuncios, y compáralo después con «Demanda por días».</p></div>
  </section>;
}
