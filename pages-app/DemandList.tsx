// Informe de una lista de palabras clave (hasta 1.000 en una sola consulta a DataForSEO).
import {useMemo, useState} from 'react';
import {AlertCircle, ArrowDown, ArrowUp, Download, GitCompare, ListChecks, Search, Sparkles, TrendingUp, Trophy, CalendarRange} from 'lucide-react';
import {CACHE_DAYS, listStats, monthLabel, summarize, type DemandItem, type DemandSummary, type Rejected} from '../lib/demand';
import {Spark, HBars, IntentChart, OpportunityMatrix, SeasonHeatmap, fmt} from './DemandCharts';

export type ListMeta = {rejected: Rejected[]; duplicates: number; cost: number | null; fromCache: number; spentToday: number | null; budget: number | null};
type Item = DemandItem & {cached?: boolean};
type Row = {item: Item; s: DemandSummary};
type SortKey = 'keyword' | 'volume' | 'trend' | 'best' | 'cpc';

const PAGE = 50;
const LEVEL_LABEL: Record<DemandSummary['level'], string> = {alta: 'Alta', media: 'Media', baja: 'Baja', sin_datos: 'Sin datos'};
const LEVEL_TONE: Record<DemandSummary['level'], string> = {alta: 'mint', media: 'amber', baja: 'muted', sin_datos: 'muted'};
const LEVEL_COLOR: Record<DemandSummary['level'], string> = {alta: '#6be2bc', media: '#e8bf79', baja: '#85baff', sin_datos: '#4b5b6c'};
const usd = (n: number | null) => (n === null ? '—' : n === 0 ? '0 USD' : fmt(n, n < 0.1 ? 3 : 2) + ' USD');

export function download(text: string, file: string) {
  const url = URL.createObjectURL(new Blob(['﻿' + text], {type: 'text/csv;charset=utf-8'})), a = document.createElement('a');
  a.href = url;
  a.download = file;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
// Celda CSV segura: evita que Excel ejecute fórmulas (=, +, -, @).
export const csvCell = (v: unknown) => {
  const t = String(v ?? '');
  return '"' + (/^[=+\-@\t\r]/.test(t) ? "'" + t : t).replaceAll('"', '""') + '"';
};

function exportCsv(rows: Row[]) {
  const months = rows.find(r => r.item.monthly.length)?.item.monthly ?? [];
  const head = ['Búsqueda', 'Búsquedas/mes', 'Media 12 meses', 'Tendencia %', 'Nivel', 'Mejor mes', 'CPC USD', 'Competencia', ...months.map(m => monthLabel(m))];
  const body = rows.map(({item, s}) => [item.keyword, item.searchVolume ?? '', s.average ?? '', s.trendPct ?? '', LEVEL_LABEL[s.level], s.bestMonth ? monthLabel(s.bestMonth) : '', item.cpc ?? '', item.competition ?? '',
    ...months.map(m => item.monthly.find(x => x.year === m.year && x.month === m.month)?.volume ?? '')]);
  download([head, ...body].map(r => r.map(csvCell).join(',')).join('\r\n'), `kodex-radar-lista-${new Date().toISOString().slice(0, 10)}.csv`);
}

function Th({k, sort, onSort, children}: {k: SortKey; sort: {key: SortKey; desc: boolean}; onSort: (k: SortKey) => void; children: string}) {
  return <th><button className="th-sort" aria-label={'Ordenar por ' + children} onClick={() => onSort(k)}>{children}{sort.key === k && (sort.desc ? <ArrowDown size={12} /> : <ArrowUp size={12} />)}</button></th>;
}

function Trend({s}: {s: DemandSummary}) {
  if (s.trendPct === null) return <span className="no-data">—</span>;
  return <span className={'trend ' + s.trend}>{s.trendPct > 0 ? '+' : ''}{fmt(s.trendPct)}%</span>;
}

export function ListReport({items, meta, demo, onAnalyze, onCompare, onDays}: {items: Item[]; meta: ListMeta; demo?: boolean; onAnalyze: (it: Item) => void; onCompare: (k: string) => void; onDays?: (k: string) => void}) {
  const rows = useMemo<Row[]>(() => items.map(item => ({item, s: summarize(item)})), [items]);
  const stats = useMemo(() => listStats(items), [items]);
  const [filter, setFilter] = useState(''), [level, setLevel] = useState<'todas' | DemandSummary['level']>('todas');
  const [sort, setSort] = useState<{key: SortKey; desc: boolean}>({key: 'volume', desc: true}), [page, setPage] = useState(0);

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const val = (r: Row): number | string => sort.key === 'keyword' ? r.item.keyword : sort.key === 'volume' ? r.item.searchVolume ?? -1 : sort.key === 'trend' ? r.s.trendPct ?? -1e9 : sort.key === 'cpc' ? r.item.cpc ?? -1 : r.s.bestMonth ? r.s.bestMonth.month : 99;
    return rows.filter(r => (!q || r.item.keyword.includes(q)) && (level === 'todas' || r.s.level === level))
      .sort((a, b) => {
        const x = val(a), y = val(b), c = typeof x === 'string' ? x.localeCompare(String(y), 'es') : x - (y as number);
        return sort.desc ? -c : c;
      });
  }, [rows, filter, level, sort]);
  const pages = Math.max(1, Math.ceil(shown.length / PAGE)), current = Math.min(page, pages - 1);

  // Mismo criterio en la tarjeta y en el gráfico: subiendo ≥ 15 % y al menos 50 búsquedas al mes.
  const risingAll = rows.filter(r => r.s.trend === 'subiendo' && (r.item.searchVolume ?? 0) >= 50).sort((a, b) => (b.s.trendPct ?? 0) - (a.s.trendPct ?? 0));
  const rising = risingAll.slice(0, 10);
  const top = [...rows].filter(r => (r.item.searchVolume ?? 0) > 0).sort((a, b) => (b.item.searchVolume ?? 0) - (a.item.searchVolume ?? 0)).slice(0, 20);

  const onSort = (k: SortKey) => {setSort(st => ({key: k, desc: st.key === k ? !st.desc : k !== 'keyword'})); setPage(0);};

  return <section className="product-report">
    <div className="report-heading"><div><span className="section-eyebrow">LISTA DE PALABRAS · RD{demo ? ' · EJEMPLO' : ''}</span><h2>{fmt(stats.total)} palabras analizadas</h2>
      <p>{demo ? 'Datos de la prueba de DataForSEO' : <>{meta.fromCache >= stats.total ? <><strong>Sin costo</strong>: todas estaban guardadas de los últimos {CACHE_DAYS} días</> : <>1 consulta a DataForSEO{meta.cost !== null && <> · costó <strong>{usd(meta.cost)}</strong></>}{meta.fromCache > 0 && <> · {fmt(meta.fromCache)} ya guardadas (sin costo)</>}</>}{meta.spentToday !== null && meta.budget !== null && <> · gastado hoy {usd(meta.spentToday)} de {usd(meta.budget)}</>}</>}</p></div>
      <div className="heading-actions"><button className="btn" onClick={() => exportCsv(shown)}><Download size={16} />Descargar CSV</button></div></div>

    {(meta.rejected.length > 0 || meta.duplicates > 0) && <div className="notice list-notice"><AlertCircle size={17} /><span>
      {meta.duplicates > 0 && <>{fmt(meta.duplicates)} repetida{meta.duplicates === 1 ? '' : 's'} se contó una sola vez. </>}
      {meta.rejected.length > 0 && <details><summary>{fmt(meta.rejected.length)} descartada{meta.rejected.length === 1 ? '' : 's'} por las reglas de Google (no se cobraron)</summary><ul>{meta.rejected.slice(0, 50).map((r, i) => <li key={i}><code>{r.keyword}</code> · {r.reason}</li>)}</ul></details>}
    </span></div>}

    <div className="demand-cards list-cards">
      <article className="metric"><div className="metric-top"><span>Con datos en Google RD</span><ListChecks size={18} /></div><strong>{fmt(stats.withData)}<small> / {fmt(stats.total)}</small></strong><p>palabras con búsquedas registradas</p></article>
      <article className="metric"><div className="metric-top"><span>Demanda alta</span><Sparkles size={18} /></div><strong>{fmt(stats.levels.alta)}</strong><p>1,000 búsquedas al mes o más</p></article>
      <article className="metric"><div className="metric-top"><span>Subiendo</span><TrendingUp size={18} /></div><strong className="trend subiendo">{fmt(risingAll.length)}</strong><p>crecen 15 % o más en 3 meses (con 50+ búsquedas al mes)</p></article>
      <article className="metric"><div className="metric-top"><span>La más buscada</span><Trophy size={18} /></div><strong className="metric-word">{stats.top?.searchVolume ? stats.top.keyword : '—'}</strong><p>{stats.top?.searchVolume ? fmt(stats.top.searchVolume) + ' búsquedas al mes' : 'Sin datos'}</p></article>
    </div>

    <div className="dm-grid">
      <article className="panel"><div className="panel-header"><div><span className="section-eyebrow">RANKING</span><h2>Las {Math.min(20, top.length) || ''} más buscadas</h2></div></div><HBars rows={top.map(r => ({label: r.item.keyword, value: r.item.searchVolume ?? 0}))} unit="búsquedas/mes" /></article>
      <div className="dm-stack">
        <article className="panel"><div className="panel-header"><div><span className="section-eyebrow">NIVEL DE DEMANDA</span><h2>¿Cuántas valen la pena?</h2></div></div>
          <HBars rows={(['alta', 'media', 'baja', 'sin_datos'] as const).map(l => ({label: LEVEL_LABEL[l] + (l === 'alta' ? ' (≥ 1,000)' : l === 'media' ? ' (100–999)' : l === 'baja' ? ' (< 100)' : ''), value: stats.levels[l], color: LEVEL_COLOR[l]}))} unit="palabras" />
          <p className="dm-foot">Pulsa un nivel en el filtro de la tabla para ver solo esas palabras.</p></article>
        <article className="panel"><div className="panel-header"><div><span className="section-eyebrow">OPORTUNIDADES</span><h2>{risingAll.length > rising.length ? `Las ${rising.length} que más suben (de ${fmt(risingAll.length)})` : 'Las que más están subiendo'}</h2></div></div>
          {rising.length ? <HBars rows={rising.map(r => ({label: r.item.keyword, value: r.s.trendPct ?? 0, color: '#6be2bc'}))} unit="% de subida" /> : <p className="helper padded">Ninguna palabra con 50 búsquedas al mes o más está subiendo un 15 % o más.</p>}
          <p className="dm-foot">Solo palabras con al menos 50 búsquedas al mes: últimos 3 meses frente a los 3 anteriores.</p></article>
      </div>
      <article className="panel span-2"><div className="panel-header"><div><span className="section-eyebrow">MATRIZ DE OPORTUNIDAD</span><h2>¿Dónde está la oportunidad?</h2></div></div><OpportunityMatrix items={items} /></article>
      <article className="panel span-2"><div className="panel-header"><div><span className="section-eyebrow">MAPA DE CALOR</span><h2>¿Qué se busca en cada época del año?</h2></div></div><SeasonHeatmap items={items} /></article>
      <article className="panel span-2"><div className="panel-header"><div><span className="section-eyebrow">INTENCIÓN</span><h2>¿Buscan para comprar o para informarse?</h2></div></div><IntentChart items={items} noun="palabras" /></article>
    </div>

    <article className="panel">
      <div className="panel-header"><div><span className="section-eyebrow">TODAS LAS PALABRAS</span><h2>Tabla completa <span className="count-tag">{fmt(shown.length)}</span></h2></div></div>
      <div className="table-filters wrap">
        <label className="search-input"><Search size={16} /><input value={filter} onChange={e => {setFilter(e.target.value); setPage(0);}} placeholder="Filtrar, p. ej. epson" aria-label="Filtrar palabras" /></label>
        <div className="level-filter" role="group" aria-label="Filtrar por nivel">{(['todas', 'alta', 'media', 'baja', 'sin_datos'] as const).map(l => <button key={l} className={level === l ? 'active' : ''} onClick={() => {setLevel(l); setPage(0);}}>{l === 'todas' ? 'Todas' : LEVEL_LABEL[l]} <span>{l === 'todas' ? stats.total : stats.levels[l]}</span></button>)}</div>
      </div>
      {shown.length ? <div className="table-wrap"><table className="demand-table list-table"><thead><tr><Th k="keyword" sort={sort} onSort={onSort}>Búsqueda</Th><Th k="volume" sort={sort} onSort={onSort}>Búsquedas/mes</Th><Th k="trend" sort={sort} onSort={onSort}>Tendencia</Th><th>Nivel</th><Th k="best" sort={sort} onSort={onSort}>Mejor mes</Th><Th k="cpc" sort={sort} onSort={onSort}>CPC</Th><th>12 meses</th><th /></tr></thead><tbody>
        {shown.slice(current * PAGE, current * PAGE + PAGE).map(({item, s}) => <tr key={item.keyword}>
          <td><strong>{item.keyword}</strong></td>
          <td className="num">{fmt(item.searchVolume)}</td>
          <td><Trend s={s} /></td>
          <td><span className={'badge ' + LEVEL_TONE[s.level]}>{LEVEL_LABEL[s.level]}</span></td>
          <td>{s.bestMonth ? monthLabel(s.bestMonth, false) : '—'}</td>
          <td className="num">{item.cpc === null ? '—' : fmt(item.cpc, 2)}</td>
          <td><Spark item={item} /></td>
          <td className="row-actions"><button className="btn subtle" onClick={() => onAnalyze(item)}>Ver informe</button><button className="btn subtle" onClick={() => onCompare(item.keyword)}><GitCompare size={14} />Comparar</button>{onDays && <button className="btn subtle" onClick={() => onDays(item.keyword)}><CalendarRange size={14} />Por días</button>}</td>
        </tr>)}
      </tbody></table></div> : <div className="empty"><h3>Ninguna palabra coincide</h3><p>Cambia el filtro o el nivel.</p></div>}
      {pages > 1 && <div className="pagination"><span>{fmt(current * PAGE + 1)}–{fmt(Math.min(shown.length, current * PAGE + PAGE))} de {fmt(shown.length)}</span><button className="btn" disabled={!current} onClick={() => setPage(current - 1)}>Anterior</button><button className="btn" disabled={current + 1 >= pages} onClick={() => setPage(current + 1)}>Siguiente</button></div>}
      <p className="helper padded">«Ver informe» y «Comparar» usan los datos ya guardados: no se vuelve a cobrar.</p>
    </article>
  </section>;
}
