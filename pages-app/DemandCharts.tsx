// Gráficos del buscador de demanda: cada uno responde a una pregunta distinta sobre las palabras clave.
import {useState} from 'react';
import {Bar, BarChart, CartesianGrid, Cell, LabelList, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis} from 'recharts';
import {BarChart3, LineChart as LineIcon} from 'lucide-react';
import {MONTHS, monthLabel, type DemandItem} from '../lib/demand';
import {intentFor} from '../lib/radar';

export const COLORS = ['#6be2bc', '#85baff', '#e8bf79', '#ae9bfa', '#f2949b'];
export const fmt = (n: number | null | undefined, digits = 0) => (n === null || n === undefined ? '—' : new Intl.NumberFormat('es-DO', {maximumFractionDigits: digits, minimumFractionDigits: digits}).format(n));
const axis = {stroke: '#8b9aab', tick: {fontSize: 12}, tickLine: false, axisLine: false} as const;
const tooltip = {contentStyle: {background: '#17212d', border: '1px solid #344c5d', borderRadius: 8}, labelStyle: {color: '#e9eff5'}, itemStyle: {color: '#e9eff5'}, cursor: {fill: 'rgba(133,186,255,.08)'}} as const;

function Empty({title, text}: {title: string; text: string}) {
  return <div className="empty dm-empty"><h3>{title}</h3><p>{text}</p></div>;
}

// 1) Evolución mensual: línea o barras.
export function TrendChart({items}: {items: DemandItem[]}) {
  const [kind, setKind] = useState<'linea' | 'barras'>('linea');
  const base = items.find(i => i.monthly.length)?.monthly ?? [];
  const rows = base.map(p => {
    const row: Record<string, string | number | null> = {label: monthLabel(p)};
    for (const it of items) row[it.keyword] = it.monthly.find(m => m.year === p.year && m.month === p.month)?.volume ?? null;
    return row;
  });
  if (!rows.length) return <Empty title="Sin historial mensual" text="Google no tiene suficientes búsquedas en RD para mostrar la evolución de este producto." />;
  const common = {data: rows, margin: {top: 10, right: 18, bottom: 0, left: 0}};
  const parts = [
    <CartesianGrid key="g" stroke="#23303e" vertical={false} />,
    <XAxis key="x" dataKey="label" {...axis} />,
    <YAxis key="y" {...axis} width={48} tickFormatter={v => fmt(Number(v))} />,
    <Tooltip key="t" {...tooltip} formatter={(v, name) => [fmt(Number(v)) + ' búsquedas', String(name)]} />,
  ];
  return <div className="demand-chart">
    <div className="dm-toggle" role="group" aria-label="Tipo de gráfico">
      <button className={kind === 'linea' ? 'active' : ''} aria-pressed={kind === 'linea'} onClick={() => setKind('linea')}><LineIcon size={15} />Línea</button>
      <button className={kind === 'barras' ? 'active' : ''} aria-pressed={kind === 'barras'} onClick={() => setKind('barras')}><BarChart3 size={15} />Barras</button>
    </div>
    <div role="img" aria-label={'Búsquedas mensuales en RD de ' + items.map(i => i.keyword).join(', ')}>
      <ResponsiveContainer width="100%" height={300}>
        {kind === 'linea'
          ? <LineChart {...common}>{parts}{items.map((it, i) => <Line key={it.keyword} type="monotone" dataKey={it.keyword} stroke={COLORS[i % COLORS.length]} strokeWidth={2.5} dot={{r: 3}} activeDot={{r: 5}} connectNulls isAnimationActive={false} />)}</LineChart>
          : <BarChart {...common}>{parts}{items.map((it, i) => <Bar key={it.keyword} dataKey={it.keyword} fill={COLORS[i % COLORS.length]} radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />)}</BarChart>}
      </ResponsiveContainer>
    </div>
    {items.length > 1 && <div className="dm-legend">{items.map((it, i) => <span key={it.keyword}><i style={{background: COLORS[i % COLORS.length]}} />{it.keyword}</span>)}</div>}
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
