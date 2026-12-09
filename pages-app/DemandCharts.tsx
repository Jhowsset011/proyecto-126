// Gráficos del buscador de demanda: cada uno responde a una pregunta distinta sobre las palabras clave.
import {useState, type ReactNode} from 'react';
import {Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, LabelList, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis} from 'recharts';
import {AreaChart as AreaIcon, BarChart3, LineChart as LineIcon} from 'lucide-react';
import {MONTHS, monthLabel, summarize, type DemandItem} from '../lib/demand';
import {intentFor} from '../lib/intent';

export const COLORS = ['#6be2bc', '#85baff', '#e8bf79', '#ae9bfa', '#f2949b'];
// «|| 0» evita mostrar «-0» cuando un valor negativo pequeño se redondea a cero.
export const fmt = (n: number | null | undefined, digits = 0) => (n === null || n === undefined ? '—' : new Intl.NumberFormat('es-DO', {maximumFractionDigits: digits, minimumFractionDigits: digits}).format(Number(n.toFixed(digits)) || 0));
export const axis = {stroke: '#8b9aab', tick: {fontSize: 12}, tickLine: false, axisLine: false} as const;
export const tooltip = {contentStyle: {background: '#17212d', border: '1px solid #344c5d', borderRadius: 8}, labelStyle: {color: '#e9eff5'}, itemStyle: {color: '#e9eff5'}, cursor: {fill: 'rgba(133,186,255,.08)'}} as const;

export function Empty({title, text}: {title: string; text: ReactNode}) {
  return <div className="empty dm-empty"><h3>{title}</h3><p>{text}</p></div>;
}

// 1) Evolución mensual: línea, área o barras; en comparaciones, también en índice 100.
type TrendKind = 'linea' | 'area' | 'barras';
export function TrendChart({items}: {items: DemandItem[]}) {
  const [kind, setKind] = useState<TrendKind>('linea'), [indexed, setIndexed] = useState(false);
  const multi = items.length > 1, useIndex = multi && indexed;
  const base = items.find(i => i.monthly.length)?.monthly ?? [];
  // Índice 100: cada serie se divide por su primer mes con búsquedas (> 0).
  const firsts = new Map(items.map(it => [it.keyword, it.monthly.find(m => (m.volume ?? 0) > 0)?.volume ?? null]));
  const rows = base.map(p => {
    const row: Record<string, string | number | null> = {label: monthLabel(p)};
    for (const it of items) {
      const v = it.monthly.find(m => m.year === p.year && m.month === p.month)?.volume ?? null, f = firsts.get(it.keyword);
      row[it.keyword] = useIndex ? (v === null || !f ? null : Math.round((v / f) * 1000) / 10) : v;
    }
    return row;
  });
  if (!rows.length) return <Empty title="Sin historial mensual" text="Google no tiene suficientes búsquedas en RD para mostrar la evolución de este producto." />;
  const unit = useIndex ? '' : ' búsquedas';
  const common = {data: rows, margin: {top: 10, right: 18, bottom: 0, left: 0}};
  const parts = [
    <CartesianGrid key="g" stroke="#23303e" vertical={false} />,
    <XAxis key="x" dataKey="label" {...axis} />,
    <YAxis key="y" {...axis} width={48} tickFormatter={v => fmt(Number(v))} domain={useIndex ? ['auto', 'auto'] : [0, 'auto']} />,
    <Tooltip key="t" {...tooltip} formatter={(v, name) => [fmt(Number(v), useIndex ? 1 : 0) + unit, String(name)]} />,
    ...(useIndex ? [<ReferenceLine key="r" y={100} stroke="#8b9aab" strokeDasharray="4 4" />] : []),
  ];
  const color = (i: number) => COLORS[i % COLORS.length];
  const views: [TrendKind, string, typeof LineIcon][] = [['linea', 'Línea', LineIcon], ['area', 'Área', AreaIcon], ['barras', 'Barras', BarChart3]];
  return <div className="demand-chart">
    <div className="dm-toolbar">
      <div className="dm-toggle" role="group" aria-label="Tipo de gráfico">{views.map(([k, label, Icon]) => <button key={k} className={kind === k ? 'active' : ''} aria-pressed={kind === k} onClick={() => setKind(k)}><Icon size={15} />{label}</button>)}</div>
      {multi && <div className="dm-toggle" role="group" aria-label="Escala">
        <button className={!indexed ? 'active' : ''} aria-pressed={!indexed} onClick={() => setIndexed(false)}>Búsquedas</button>
        <button className={indexed ? 'active' : ''} aria-pressed={indexed} onClick={() => setIndexed(true)} title="Cada producto empieza en 100: compara si suben o bajan aunque tengan tamaños distintos">Índice 100</button>
      </div>}
    </div>
    <div role="img" aria-label={(useIndex ? 'Índice 100 de búsquedas' : 'Búsquedas mensuales') + ' en RD de ' + items.map(i => i.keyword).join(', ')}>
      <ResponsiveContainer width="100%" height={300}>
        {kind === 'barras'
          ? <BarChart {...common}>{parts}{items.map((it, i) => <Bar key={it.keyword} dataKey={it.keyword} fill={color(i)} radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />)}</BarChart>
          : kind === 'area'
            ? <AreaChart {...common}><defs>{items.map((it, i) => <linearGradient key={it.keyword} id={'dm-grad-' + i} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={color(i)} stopOpacity={multi ? 0.25 : 0.4} /><stop offset="100%" stopColor={color(i)} stopOpacity={0} /></linearGradient>)}</defs>{parts}{items.map((it, i) => <Area key={it.keyword} type="monotone" dataKey={it.keyword} stroke={color(i)} strokeWidth={2.5} fill={'url(#dm-grad-' + i + ')'} connectNulls isAnimationActive={false} />)}</AreaChart>
            : <LineChart {...common}>{parts}{items.map((it, i) => <Line key={it.keyword} type="monotone" dataKey={it.keyword} stroke={color(i)} strokeWidth={2.5} dot={{r: 3}} activeDot={{r: 5}} connectNulls isAnimationActive={false} />)}</LineChart>}
      </ResponsiveContainer>
    </div>
    {multi && <div className="dm-legend">{items.map((it, i) => <span key={it.keyword}><i style={{background: color(i)}} />{it.keyword}</span>)}</div>}
    {useIndex && <p className="dm-foot">Índice 100: cada producto empieza en 100 en su primer mes con datos. 150 = 50 % más búsquedas que al inicio; 80 = 20 % menos.</p>}
  </div>;
}

// 2) Temporada: meses del año ordenados de enero a diciembre, destacando el más fuerte y el más flojo.
export function SeasonChart({item}: {item: DemandItem}) {
  const byMonth = new Map<number, number>();
  for (const m of item.monthly) if (m.volume !== null) byMonth.set(m.month, m.volume); // el dato más reciente de cada mes
  if (byMonth.size < 6) return <Empty title="Temporada sin datos" text="Hacen falta al menos 6 meses con búsquedas para ver la temporada." />;
  const values = [...byMonth.values()], max = Math.max(...values), min = Math.min(...values);
  const rows = MONTHS.map((label, i) => ({label, volume: byMonth.get(i + 1) ?? null}));
  const strong = rows.filter(r => r.volume === max).map(r => r.label), weak = rows.filter(r => r.volume === min).map(r => r.label);
  return <div className="demand-chart">
    <div role="img" aria-label={'Búsquedas por mes del año de ' + item.keyword}>
      <ResponsiveContainer width="100%" height={240}>
        <BarChart data={rows} margin={{top: 10, right: 12, bottom: 0, left: 0}}>
          <CartesianGrid stroke="#23303e" vertical={false} />
          <XAxis dataKey="label" {...axis} />
          <YAxis {...axis} width={48} tickFormatter={v => fmt(Number(v))} />
          <Tooltip {...tooltip} formatter={v => [fmt(Number(v)) + ' búsquedas', 'Búsquedas']} />
          <Bar dataKey="volume" radius={[4, 4, 0, 0]} maxBarSize={34} isAnimationActive={false}>
            {rows.map(r => <Cell key={r.label} fill={max !== min && r.volume === max ? '#6be2bc' : max !== min && r.volume === min ? '#f2949b' : '#4a6a86'} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
    <p className="dm-foot"><span className="mint-text">■</span> Meses fuertes: {strong.join(', ')} · <span className="red-text">■</span> Meses flojos: {max === min ? '—' : weak.join(', ')}</p>
  </div>;
}

// 3) Barras horizontales reutilizables (ranking, variantes, valor comercial).
type HRow = {label: string; value: number; color?: string};
export function HBars({rows, unit, digits = 0, color = '#6be2bc'}: {rows: HRow[]; unit: string; digits?: number; color?: string}) {
  if (!rows.length) return <Empty title="Sin datos" text="No hay valores suficientes para este gráfico." />;
  const height = Math.max(120, rows.length * 38 + 20);
  return <div className="demand-chart hbars" role="img" aria-label={rows.map(r => `${r.label}: ${fmt(r.value, digits)} ${unit}`).join('; ')}>
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={rows} layout="vertical" margin={{top: 4, right: 70, bottom: 4, left: 0}}>
        <XAxis type="number" hide />
        <YAxis type="category" dataKey="label" {...axis} width={170} tick={{fontSize: 13, fill: '#c9d6e1'}} />
        <Tooltip {...tooltip} formatter={v => [fmt(Number(v), digits) + ' ' + unit, '']} separator="" />
        <Bar dataKey="value" radius={[0, 5, 5, 0]} maxBarSize={24} minPointSize={2} isAnimationActive={false}>
          {rows.map(r => <Cell key={r.label} fill={r.color ?? color} />)}
          <LabelList dataKey="value" position="right" formatter={(v: unknown) => fmt(Number(v), digits)} fill="#e9eff5" fontSize={13} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  </div>;
}

// 4) Intención de búsqueda de las variantes: compra explícita, evaluación de precio o exploración.
const INTENTS = [
  {level: 'alta', label: 'Compra explícita', color: '#6be2bc', hint: 'comprar, dónde comprar, disponible…'},
  {level: 'media', label: 'Precio u oferta', color: '#e8bf79', hint: 'precio, barato, oferta, tienda…'},
  {level: 'exploratoria', label: 'Exploración', color: '#85baff', hint: 'modelo, características, información…'},
] as const;
export function IntentChart({items, noun = 'variantes'}: {items: DemandItem[]; noun?: string}) {
  const rows = INTENTS.map(t => {
    const group = items.filter(i => intentFor(i.keyword).level === t.level);
    return {...t, count: group.length, volume: group.reduce((s, i) => s + (i.searchVolume ?? 0), 0)};
  });
  if (!items.length) return <Empty title="Sin variantes" text="Busca variantes para ver la intención." />;
  return <div className="demand-chart">
    <HBars rows={rows.map(r => ({label: r.label, value: r.volume, color: r.color}))} unit="búsquedas/mes" />
    <ul className="intent-legend">{rows.map(r => <li key={r.level}><i style={{background: r.color}} /><strong>{r.label}</strong> · {r.count} {noun} · <small>{r.hint}</small></li>)}</ul>
    <p className="dm-foot">Suma aproximada: algunas variantes se solapan. La intención se deduce de las palabras (comprar, precio…), no es una probabilidad de compra.</p>
  </div>;
}

// 5) Valor comercial: coste por clic (CPC) que pagan los anunciantes en Google Ads. Más alto = más competencia comercial.
export function CpcChart({items, colors}: {items: DemandItem[]; colors?: string[]}) {
  const rows = items.filter(i => i.cpc !== null && i.cpc > 0).sort((a, b) => (b.cpc ?? 0) - (a.cpc ?? 0)).slice(0, 10)
    .map(i => ({label: i.keyword, value: i.cpc ?? 0, color: colors ? COLORS[colors.indexOf(i.keyword) % COLORS.length] : '#ae9bfa'}));
  if (!rows.length) return <Empty title="Sin datos de anuncios" text="Google no tiene coste por clic para estas búsquedas en RD." />;
  return <div className="demand-chart">
    <HBars rows={rows} unit="USD por clic" digits={2} />
    <p className="dm-foot">Lo que pagan los anunciantes por clic en Google Ads (USD). Un valor alto suele indicar búsquedas con intención de compra y más competencia.</p>
  </div>;
}

export function Spark({item, color = COLORS[0]}: {item: DemandItem; color?: string}) {
  if (!item.monthly.length) return <span className="no-data">—</span>;
  return <div className="spark" aria-hidden="true"><ResponsiveContainer width="100%" height={34}><LineChart data={item.monthly}><Line type="monotone" dataKey="volume" stroke={color} strokeWidth={2} dot={false} isAnimationActive={false} /></LineChart></ResponsiveContainer></div>;
}

// 6) Matriz de oportunidad: volumen (eje X, logarítmico) frente a tendencia (eje Y). El tamaño es el CPC.
const QUADRANTS = {
  estrella: {label: 'Estrellas', hint: 'mucha demanda y subiendo', color: '#6be2bc'},
  emergente: {label: 'Emergentes', hint: 'poca demanda pero subiendo', color: '#85baff'},
  madura: {label: 'Consolidadas', hint: 'mucha demanda, estables o bajando', color: '#e8bf79'},
  debil: {label: 'Débiles', hint: 'poca demanda y sin crecer', color: '#6f8296'},
} as const;
type Quadrant = keyof typeof QUADRANTS;
type Point = {keyword: string; volume: number; trend: number; cpc: number; z: number; quadrant: Quadrant};

function MatrixTip({active, payload}: {active?: boolean; payload?: {payload: Point}[]}) {
  const p = active ? payload?.[0]?.payload : null;
  if (!p) return null;
  return <div className="dm-tip"><strong>{p.keyword}</strong><span>{fmt(p.volume)} búsquedas/mes</span><span>Tendencia {p.trend > 0 ? '+' : ''}{fmt(p.trend)} %</span><span>CPC {p.cpc ? fmt(p.cpc, 2) + ' USD' : '—'}</span><em style={{color: QUADRANTS[p.quadrant].color}}>{QUADRANTS[p.quadrant].label}</em></div>;
}

export function OpportunityMatrix({items}: {items: DemandItem[]}) {
  const raw = items.map(it => ({it, s: summarize(it)})).filter(r => (r.it.searchVolume ?? 0) > 0 && r.s.trendPct !== null);
  if (raw.length < 3) return <Empty title="Faltan datos" text="Hacen falta al menos 3 palabras con búsquedas y tendencia para dibujar la matriz." />;
  const vols = raw.map(r => r.it.searchVolume!).sort((a, b) => a - b), median = vols[Math.floor(vols.length / 2)];
  const cut = Math.max(median, 100); // por debajo de 100 búsquedas al mes nunca es «mucha demanda»
  const points: Point[] = raw.map(({it, s}) => {
    const high = it.searchVolume! >= cut, up = s.trendPct! >= 15;
    return {keyword: it.keyword, volume: it.searchVolume!, trend: Math.max(-100, Math.min(200, s.trendPct!)), cpc: it.cpc ?? 0, z: it.cpc ?? 0, quadrant: high ? (up ? 'estrella' : 'madura') : up ? 'emergente' : 'debil'};
  });
  const xMin = Math.max(5, vols[0] / 1.6), xMax = vols.at(-1)! * 1.6;
  const step = Math.max(40, ...points.map(p => p.trend)) > 100 ? 50 : 25;
  const yMin = Math.floor((Math.min(-20, ...points.map(p => p.trend)) - 5) / step) * step, yMax = Math.ceil((Math.max(40, ...points.map(p => p.trend)) + 5) / step) * step;
  const yTicks = Array.from({length: Math.round((yMax - yMin) / step) + 1}, (_, i) => yMin + i * step);
  const groups = (Object.keys(QUADRANTS) as Quadrant[]).map(q => ({q, pts: points.filter(p => p.quadrant === q).sort((a, b) => b.volume - a.volume)}));
  return <div className="demand-chart">
    <div role="img" aria-label={'Matriz de oportunidad: ' + groups.map(g => QUADRANTS[g.q].label + ' ' + g.pts.length).join(', ')}>
      <ResponsiveContainer width="100%" height={380}>
        <ScatterChart margin={{top: 16, right: 24, bottom: 18, left: 0}}>
          <ReferenceArea x1={cut} x2={xMax} y1={15} y2={yMax} fill="#6be2bc" fillOpacity={0.06} />
          <CartesianGrid stroke="#23303e" />
          <XAxis type="number" dataKey="volume" name="Búsquedas/mes" scale="log" domain={[xMin, xMax]} {...axis} tickFormatter={v => fmt(Number(v))} label={{value: 'Búsquedas al mes (escala logarítmica) →', position: 'insideBottom', offset: -12, fill: '#8b9aab', fontSize: 12}} />
          <YAxis type="number" dataKey="trend" name="Tendencia" domain={[yMin, yMax]} ticks={yTicks} {...axis} width={52} tickFormatter={v => fmt(Number(v)) + '%'} />
          <ZAxis type="number" dataKey="z" range={[40, 340]} />
          <ReferenceLine y={15} stroke="#6be2bc" strokeDasharray="4 4" strokeOpacity={0.5} />
          <ReferenceLine y={0} stroke="#8b9aab" strokeOpacity={0.4} />
          <ReferenceLine x={cut} stroke="#8b9aab" strokeDasharray="4 4" strokeOpacity={0.6} />
          <Tooltip content={<MatrixTip />} cursor={{strokeDasharray: '3 3', stroke: '#8b9aab'}} />
          {groups.map(g => <Scatter key={g.q} data={g.pts} fill={QUADRANTS[g.q].color} fillOpacity={0.8} isAnimationActive={false} />)}
        </ScatterChart>
      </ResponsiveContainer>
    </div>
    <div className="dm-quadrants">{(['estrella', 'emergente', 'madura', 'debil'] as Quadrant[]).map(q => {
      const g = groups.find(x => x.q === q)!;
      return <div key={q}><strong style={{color: QUADRANTS[q].color}}><i style={{background: QUADRANTS[q].color}} />{QUADRANTS[q].label} · {g.pts.length}</strong><small>{QUADRANTS[q].hint}</small><p>{g.pts.slice(0, 4).map(p => p.keyword).join(', ') || '—'}</p></div>;
    })}</div>
    <p className="dm-foot">Línea vertical: {fmt(cut)} búsquedas al mes (mediana de la lista, mínimo 100). Línea verde: +15 % de tendencia. El tamaño del punto es el coste por clic: más grande, más valor comercial.</p>
  </div>;
}

// 7) Mapa de calor de temporada: una fila por palabra y una columna por mes.
export function SeasonHeatmap({items, max = 25}: {items: DemandItem[]; max?: number}) {
  const [scale, setScale] = useState<'fila' | 'global'>('fila');
  const rows = items.filter(i => i.monthly.some(m => (m.volume ?? 0) > 0)).sort((a, b) => (b.searchVolume ?? 0) - (a.searchVolume ?? 0)).slice(0, max);
  const months = rows.find(r => r.monthly.length >= 12)?.monthly ?? rows[0]?.monthly ?? [];
  if (!rows.length || months.length < 3) return <Empty title="Sin historial mensual" text="Estas palabras no tienen suficientes meses con datos." />;
  const globalMax = Math.max(...rows.flatMap(r => r.monthly.map(m => m.volume ?? 0)));
  return <div className="demand-chart">
    <div className="dm-toolbar"><div className="dm-toggle" role="group" aria-label="Escala del color">
      <button className={scale === 'fila' ? 'active' : ''} aria-pressed={scale === 'fila'} onClick={() => setScale('fila')} title="Cada palabra con su propia escala: muestra su temporada">Temporada de cada palabra</button>
      <button className={scale === 'global' ? 'active' : ''} aria-pressed={scale === 'global'} onClick={() => setScale('global')} title="Misma escala para todas: muestra cuáles se buscan más">Volumen comparado</button>
    </div></div>
    <div className="heatmap-wrap"><table className="heatmap">
      <thead><tr><th>Búsqueda</th>{months.map(m => <th key={m.year + '-' + m.month}>{monthLabel(m, false)}<small>{String(m.year).slice(2)}</small></th>)}</tr></thead>
      <tbody>{rows.map(r => {
        const vals = r.monthly.map(m => m.volume ?? 0), rowMin = Math.min(...vals), rowMax = Math.max(...vals);
        return <tr key={r.keyword}><th scope="row">{r.keyword}</th>{months.map(mm => {
          const v = r.monthly.find(m => m.year === mm.year && m.month === mm.month)?.volume ?? null, t = v === null ? 0 : scale === 'fila' ? (rowMax > rowMin ? (v - rowMin) / (rowMax - rowMin) : 0.5) : Math.sqrt(v / Math.max(1, globalMax));
          return <td key={mm.year + '-' + mm.month} title={`${r.keyword} · ${monthLabel(mm)}: ${v === null ? 'sin datos' : fmt(v) + ' búsquedas'}`} style={{background: v === null ? 'transparent' : `rgba(107,226,188,${(0.08 + 0.84 * t).toFixed(3)})`, color: t > 0.55 ? '#0c1f19' : '#c9d6e1'}}>{v === null ? '·' : v >= 1000 ? fmt(v / 1000, 1) + 'k' : fmt(v)}</td>;
        })}</tr>;
      })}</tbody>
    </table></div>
    <p className="dm-foot">{scale === 'fila' ? 'Cada fila tiene su propia escala: el verde más intenso es el mejor mes de esa palabra y el más oscuro, el peor.' : 'Misma escala para todas: el verde más intenso es el volumen más alto de la lista.'}{items.length > rows.length ? ` Se muestran las ${rows.length} palabras con más búsquedas.` : ''}</p>
  </div>;
}
