// Vista por días: el usuario elige un mes y, al pulsar «Ver días», se consulta Google Trends.
// Las búsquedas por día son una ESTIMACIÓN: forma diaria de Trends × total mensual de Google Ads.
import {useState} from 'react';
import {Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis} from 'recharts';
import {CalendarDays, CalendarRange, Info, Loader2, Repeat, TrendingUp} from 'lucide-react';
import {MONTHS, type DemandItem} from '../lib/demand';
import {DAILY_MAX_KEYWORDS, todayRD, WEEKDAYS, WEEKDAYS_LONG, dailyMonths, dailyStats, dailyWindow, daysInMonth, estimateDaily, isQuincena, type DayPoint, type YearMonth} from '../lib/daily';
import {apiFetch} from './auth';
import {COLORS, Empty, axis, fmt, tooltip} from './DemandCharts';

type DailyResponse = {keywords: string[]; from: string; to: string; days: DayPoint[]; cost: number; cached: boolean; spentToday: number; budget: number};

const ymKey = (p: YearMonth) => `${p.year}-${p.month}`;
const ymParse = (k: string): YearMonth => ({year: Number(k.split('-')[0]), month: Number(k.split('-')[1])});
const ymName = (p: YearMonth) => MONTHS[p.month - 1] + ' ' + p.year;
const MON_FIRST = [1, 2, 3, 4, 5, 6, 0];

export function DailyPanel({items, connected}: {items: DemandItem[]; connected: boolean}) {
  const list = items.slice(0, DAILY_MAX_KEYWORDS);
  const months = dailyMonths(list);
  // Por defecto, el último mes completo (el anterior al actual).
  const [sel, setSel] = useState(() => ymKey(months[1] ?? months[0]));
  const [loaded, setLoaded] = useState<Record<string, DailyResponse>>({});
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [view, setView] = useState<'est' | 'idx'>('est');
  if (!months.length) return null;
  const month = ymParse(sel);
  const win = dailyWindow(list, month);
  const reqKey = `${win.from}|${win.to}|${list.map(i => i.keyword).join('|')}`;
  const data = loaded[reqKey];
  const thisMonth = todayRD().slice(0, 7).split('-').map(Number).join('-'); // «2026-12»
  const current = ymKey(month) === thisMonth;

  async function load() {
    setBusy(true);
    setError('');
    try {
      const r = await apiFetch<DailyResponse>('/api/daily', {keywords: list.map(i => i.keyword), from: win.from, to: win.to});
      setLoaded(prev => ({...prev, [reqKey]: r}));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="daily">
    <div className="daily-controls">
      <label className="daily-select"><CalendarDays size={16} /><span>Mes</span>
        <select value={sel} onChange={e => {setSel(e.target.value); setError('');}} aria-label="Elegir mes">
          {months.map((m, i) => <option key={ymKey(m)} value={ymKey(m)}>{ymName(m)}{i === 0 && ymKey(m) === thisMonth ? ' (en curso)' : ''}</option>)}
        </select>
      </label>
      {!data && <button className="btn primary" disabled={!connected || busy} onClick={() => void load()}>{busy ? <Loader2 size={16} className="spin" /> : <CalendarRange size={16} />}{busy ? 'Consultando…' : 'Ver días de ' + ymName(month)}</button>}
      {data && <span className="helper">{data.cached ? 'Guardado: sin costo.' : `Consulta a Google Trends: ${fmt(data.cost, 4)} USD · gastado hoy ${fmt(data.spentToday, 2)} de ${fmt(data.budget, 2)} USD.`}</span>}
    </div>
    {!connected && <p className="helper padded-x">La vista por días consulta Google Trends desde el servidor, así que no está disponible en la versión de ejemplo.</p>}
    {connected && !data && !error && <p className="helper padded-x">Elige el mes y pulsa el botón. Es 1 consulta a Google Trends (unos centavos); si ese mes ya se consultó, sale gratis.{current ? ' En el mes en curso se muestran los días hasta ayer.' : ''}</p>}
    {error && <div className="notice error demand-error" role="alert"><Info size={17} /><span>{error}</span></div>}
    {data && <DailyResult data={data} items={list} month={month} view={view} setView={setView} current={current} />}
  </div>;
}

function DailyResult({data, items, month, view, setView, current}: {data: DailyResponse; items: DemandItem[]; month: YearMonth; view: 'est' | 'idx'; setView: (v: 'est' | 'idx') => void; current: boolean}) {
  const series = estimateDaily(data.days, items, month);
  if (!series.rows.length || series.noData.every(Boolean)) return <Empty title="Sin datos por día" text={`Google Trends no tiene suficientes búsquedas de ${items.map(i => '«' + i.keyword + '»').join(', ')} en RD para mostrarlas por día en ${ymName(month)}. Suele pasar con productos de menos de ~100 búsquedas al mes.`} />;
  const canEst = series.calibration.some(Boolean), est = canEst && view === 'est';
  const last = daysInMonth(month.year, month.month), multi = items.length > 1;
  const valueOf = (r: (typeof series.rows)[number], i: number) => (est ? r.estimate[i] : r.index[i]);
  const rows = series.rows.map(r => {
    const row: Record<string, number | string | null> = {day: String(r.day), label: `${WEEKDAYS_LONG[r.weekday]} ${r.day} ${MONTHS[month.month - 1]}`, weekday: r.weekday};
    items.forEach((it, i) => {row[it.keyword] = valueOf(r, i);});
    return row;
  });
  const unit = est ? ' búsquedas (estimado)' : ' (índice 0–100)';
  const stats = items.map((_, i) => dailyStats(series, i, month));
  const areas = [[1, 1], [14, 16], [last - 1, last]].filter(([a]) => series.rows.some(r => r.day === a));
  const common = {data: rows, margin: {top: 12, right: 14, bottom: 0, left: 0}};
  const grid = [
    ...areas.map(([a, b]) => <ReferenceArea key={'q' + a} x1={String(a)} x2={String(Math.min(b, series.rows.at(-1)!.day))} fill="#e8bf79" fillOpacity={0.08} />),
    <CartesianGrid key="g" stroke="#23303e" vertical={false} />,
    <XAxis key="x" dataKey="day" {...axis} interval="preserveStartEnd" minTickGap={6} tick={{fontSize: 11}} />,
    <YAxis key="y" {...axis} width={44} tickFormatter={v => fmt(Number(v))} />,
    <Tooltip key="t" {...tooltip} labelFormatter={(_, p) => String(p?.[0]?.payload?.label ?? '')} formatter={(v, name) => [v === null || v === undefined ? 'sin datos' : (est ? '~' : '') + fmt(Number(v)) + unit, String(name)]} />,
  ];

  const s0 = stats[0], cal0 = series.calibration[0];
  return <div className="daily-result">
    <div className="dm-toolbar">
      <div className="dm-toggle" role="group" aria-label="Unidad">
        <button className={est ? 'active' : ''} aria-pressed={est} disabled={!canEst} onClick={() => setView('est')} title={canEst ? '' : 'Google Ads no tiene el total de este mes ni de los dos anteriores'}>Búsquedas estimadas</button>
        <button className={!est ? 'active' : ''} aria-pressed={!est} onClick={() => setView('idx')} title="Escala de Google Trends: 100 = el día con más búsquedas del periodo">Índice Trends</button>
      </div>
      <span className="daily-legend"><i /> Quincena (días 14–16 y fin de mes)</span>
    </div>

    {!multi && <div className="daily-cards">
      <article className="metric"><div className="metric-top"><span>{current ? 'En lo que va de mes' : 'Total del mes'}</span><TrendingUp size={17} /></div><strong>{s0.total !== null ? (cal0?.direct && !current ? '' : '~') + fmt(s0.total) : '—'}</strong><p>{s0.total === null ? 'solo índice: falta el total de Google Ads' : cal0?.direct && !current ? 'búsquedas (total real de Google Ads)' : `búsquedas estimadas · escala de ${ymName(cal0!.month)}`}</p></article>
      <article className="metric"><div className="metric-top"><span>Día pico</span><CalendarDays size={17} /></div><strong>{s0.peak ? `${WEEKDAYS[s0.peak.weekday]} ${s0.peak.day}` : '—'}</strong><p>{s0.peak ? (s0.useEstimate ? '~' + fmt(s0.peak.v) + ' búsquedas' : 'índice ' + fmt(s0.peak.v)) : 'sin datos'}</p></article>
      <article className="metric"><div className="metric-top"><span>Mejor día de la semana</span><Repeat size={17} /></div><strong>{s0.bestWeekday !== null ? WEEKDAYS_LONG[s0.bestWeekday] : '—'}</strong><p>{s0.bestWeekday !== null ? (s0.useEstimate ? '~' + fmt(s0.byWeekday[s0.bestWeekday]) + ' búsquedas de media' : 'índice medio ' + fmt(s0.byWeekday[s0.bestWeekday])) : 'hacen falta 2 semanas de datos'}</p></article>
      <article className="metric"><div className="metric-top"><span>Quincena</span><CalendarRange size={17} /></div><strong className={s0.quincenaPct === null ? '' : s0.quincenaPct >= 10 ? 'mint-text' : s0.quincenaPct <= -10 ? 'red-text' : ''}>{s0.quincenaPct === null ? '—' : (s0.quincenaPct > 0 ? '+' : '') + fmt(s0.quincenaPct) + ' %'}</strong><p>días de cobro frente al resto del mes</p></article>
    </div>}

    <div role="img" aria-label={`Búsquedas por día en ${ymName(month)} de ${items.map(i => i.keyword).join(', ')}`}>
      <ResponsiveContainer width="100%" height={300}>
        {multi
          ? <LineChart {...common}>{grid}{items.map((it, i) => <Line key={it.keyword} type="monotone" dataKey={it.keyword} stroke={COLORS[i % COLORS.length]} strokeWidth={2.2} dot={false} activeDot={{r: 4}} connectNulls isAnimationActive={false} />)}</LineChart>
          : <BarChart {...common}>{grid}<Bar dataKey={items[0].keyword} radius={[3, 3, 0, 0]} maxBarSize={22} isAnimationActive={false}>{series.rows.map(r => <Cell key={r.date} fill={isQuincena(r.day, last) ? '#e8bf79' : COLORS[0]} />)}</Bar></BarChart>}
      </ResponsiveContainer>
    </div>

    {multi ? <div className="table-wrap"><table className="demand-table"><thead><tr><th>Búsqueda</th><th>{current ? 'En lo que va de mes' : 'Total del mes'}</th><th>Día pico</th><th>Mejor día de la semana</th><th>Quincena</th></tr></thead><tbody>
      {items.map((it, i) => {
        const st = stats[i];
        return <tr key={it.keyword}><td><strong><i className="dot" style={{background: COLORS[i % COLORS.length]}} />{it.keyword}</strong></td>
          <td>{series.noData[i] ? <span className="no-data">Sin datos en Trends</span> : st.total !== null ? '~' + fmt(st.total) : <span className="no-data">solo índice</span>}</td>
          <td>{st.peak ? `${WEEKDAYS[st.peak.weekday]} ${st.peak.day}` : '—'}</td>
          <td>{st.bestWeekday !== null ? WEEKDAYS_LONG[st.bestWeekday] : '—'}</td>
          <td>{st.quincenaPct === null ? '—' : (st.quincenaPct > 0 ? '+' : '') + fmt(st.quincenaPct) + ' %'}</td></tr>;
      })}
    </tbody></table></div>
      : <div className="daily-weekday">
        <h3 className="dm-title">Media por día de la semana</h3>
        <ResponsiveContainer width="100%" height={190}>
          <BarChart data={MON_FIRST.map(w => ({label: WEEKDAYS[w], v: s0.byWeekday[w] === null ? null : Math.round(s0.byWeekday[w]!), best: w === s0.bestWeekday}))} margin={{top: 18, right: 10, bottom: 0, left: 0}}>
            <CartesianGrid stroke="#23303e" vertical={false} />
            <XAxis dataKey="label" {...axis} />
            <YAxis {...axis} width={44} tickFormatter={v => fmt(Number(v))} />
            <Tooltip {...tooltip} formatter={v => [(s0.useEstimate ? '~' : '') + fmt(Number(v)) + (s0.useEstimate ? ' búsquedas de media' : ' (índice medio)'), '']} />
            <Bar dataKey="v" radius={[4, 4, 0, 0]} maxBarSize={44} isAnimationActive={false}>{MON_FIRST.map(w => <Cell key={w} fill={w === s0.bestWeekday ? COLORS[0] : '#4a6a86'} />)}</Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>}

    <p className="dm-foot">
      <strong>Cómo se calcula:</strong> Google Trends da la forma de cada día (0–100) y Google Ads el total del mes; las búsquedas por día se reparten según esa forma, así que son <strong>aproximadas</strong>.
      {series.calibration.some(c => c && !c.direct) && <> Google Ads aún no publica el total de {ymName(month)}: la escala sale de {ymName(series.calibration.find(c => c && !c.direct)!.month)}.</>}
      {series.noData.some(Boolean) && multi && <> Las palabras con muy pocas búsquedas no tienen datos diarios en Trends.</>}
      {current && <> Mes en curso: hasta ayer.</>}
    </p>
  </div>;
}
