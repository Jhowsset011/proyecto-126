import {useEffect, useState} from 'react';
import {AlertCircle, CalendarClock, CalendarRange, History, ArrowDownRight, ArrowRight, ArrowUpRight, CalendarDays, GitCompare, List, Loader2, Plus, Search, Sparkles, TrendingUp, X} from 'lucide-react';
import {CACHE_DAYS, MAX_COMPARE, MAX_KEYWORDS, monthLabel, normalizeKeyword, parseDataForSeo, prepareKeywords, splitKeywordText, summarize, type DemandItem, type DemandSummary, type Rejected, type SearchMode} from '../lib/demand';
import sample from '../tests/fixtures/search_volume_do.json';
import {apiFetch, serverMode} from './auth';
import {COLORS, CpcChart, HBars, IntentChart, SeasonChart, SeasonHeatmap, Spark, TrendChart, fmt} from './DemandCharts';
import {ListReport, type ListMeta} from './DemandList';

const LEVEL: Record<DemandSummary['level'], {label: string; tone: string}> = {alta: {label: 'Demanda alta', tone: 'mint'}, media: {label: 'Demanda media', tone: 'amber'}, baja: {label: 'Demanda baja', tone: 'muted'}, sin_datos: {label: 'Sin datos', tone: 'muted'}};

type Item = DemandItem & {cached?: boolean};
type Result = {items: Item[]; compare: boolean; demo?: boolean; list?: ListMeta};
type VolumeResponse = {items: Item[]; rejected: Rejected[]; duplicates: number; cost: number; fromCache: number; spentToday: number; budget: number};
type Related = {keyword: string; items: Item[]};

const demoItems = parseDataForSeo(sample).items;
const demo = (keywords: string[]): Item[] => keywords.map(k => demoItems.find(i => i.keyword === normalizeKeyword(k)) ?? {keyword: normalizeKeyword(k), searchVolume: null, competition: null, cpc: null, monthly: []});

function TrendText({s}: {s: DemandSummary}) {
  if (s.trendPct === null) return <span className="no-data">Sin datos suficientes</span>;
  const Icon = s.trend === 'subiendo' ? ArrowUpRight : s.trend === 'bajando' ? ArrowDownRight : ArrowRight;
  return <span className={'trend ' + s.trend}><Icon size={15} />{s.trendPct > 0 ? '+' : ''}{fmt(s.trendPct)}%</span>;
}

export function DemandView({onDays, onForecast}: {onDays?: (keywords: string[]) => void; onForecast?: (keywords: string[]) => void} = {}) {
  const [query, setQuery] = useState(''), [compare, setCompare] = useState<string[]>([]), [mode, setMode] = useState<SearchMode>('uno'), [listText, setListText] = useState('');
  const [result, setResult] = useState<Result | null>(null), [related, setRelated] = useState<Related | null>(null);
  const [busy, setBusy] = useState(false), [relatedBusy, setRelatedBusy] = useState(false), [error, setError] = useState('');
  const connected = serverMode, [historyKey, setHistoryKey] = useState(0);

  async function analyze(keywords: string[], m: SearchMode) {
    let prepared: ReturnType<typeof prepareKeywords>;
    try {
      prepared = prepareKeywords(keywords, m === 'comparar' ? MAX_COMPARE : MAX_KEYWORDS);
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    if (!prepared.keywords.length) {
      setError(m === 'lista' ? 'La lista no tiene ninguna palabra válida.' : 'Escribe un producto, marca o modelo.');
      return;
    }
    setBusy(true);
    setError('');
    setRelated(null);
    try {
      const r: VolumeResponse = connected ? await apiFetch<VolumeResponse>('/api/volume', {keywords: prepared.keywords, mode: m})
        : {items: demo(prepared.keywords), rejected: prepared.rejected, duplicates: prepared.duplicates, cost: 0, fromCache: 0, spentToday: 0, budget: 0};
      setResult({items: r.items, compare: m === 'comparar', demo: !connected, list: m === 'lista' ? {rejected: r.rejected, duplicates: r.duplicates, cost: connected ? r.cost : null, fromCache: r.fromCache, spentToday: connected ? r.spentToday : null, budget: connected ? r.budget : null} : undefined});
      if (connected) setHistoryKey(k => k + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  // Varias palabras separadas por comas en «Un producto»: se analizan como lista en una sola consulta.
  const runList = (text: string) => {
    setListText(text);
    setMode('lista');
    void analyze(splitKeywordText(text), 'lista');
  };

  async function loadRelated(keyword: string) {
    setRelatedBusy(true);
    setError('');
    try {
      if (connected) setRelated(await apiFetch<Related>('/api/related', {keyword}));
      else setRelated({keyword, items: [...demoItems].filter(i => i.keyword !== keyword).sort((a, b) => (b.searchVolume ?? 0) - (a.searchVolume ?? 0)).slice(0, 12)});
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRelatedBusy(false);
    }
  }

  // Muestra el informe con datos que ya están en pantalla: no consulta ni cobra.
  const showItem = (item: Item) => {
    setMode('uno');
    setQuery(item.keyword);
    setRelated(null);
    setError('');
    setResult({items: [{...item, cached: true}], compare: false, demo: !connected});
    window.scrollTo({top: 0, behavior: 'smooth'});
  };

  const addCompare = (k: string) => {
    const key = normalizeKeyword(k);
    if (key.length < 2 || compare.includes(key)) return;
    if (compare.length >= MAX_COMPARE) {
      setError(`Puedes comparar hasta ${MAX_COMPARE} productos.`);
      return;
    }
    setCompare([...compare, key]);
    setMode('comparar');
    setQuery('');
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'lista') void analyze(splitKeywordText(listText), 'lista');
    else if (mode === 'uno') {
      if (splitKeywordText(query).length > 1) runList(splitKeywordText(query).join('\n'));
      else void analyze([query], 'uno');
    } else {
      const list = query.trim() ? [...compare, query] : compare;
      if (query.trim() && compare.length < MAX_COMPARE) addCompare(query);
      void analyze(list.slice(0, MAX_COMPARE), 'comparar');
    }
  };

  const single = result && !result.compare && !result.list ? result.items[0] : null;
  const preview = (() => {
    try {
      return {...prepareKeywords(splitKeywordText(listText)), error: ''};
    } catch (e) {
      return {keywords: [], rejected: [], duplicates: 0, error: (e as Error).message};
    }
  })();
  const s = single ? summarize(single) : null;
  const lastPoint = single?.monthly.filter(m => m.volume !== null).at(-1);

  return <div className="demand">
    <section className="panel demand-search">
      <div className="panel-header"><div><span className="section-eyebrow">GOOGLE · REPÚBLICA DOMINICANA</span><h2>¿Cuánta gente busca tu producto?</h2></div><TrendingUp size={23} className="mint-text" /></div>
      <div className="demand-tabs" role="tablist">
        <button role="tab" aria-selected={mode === 'uno'} className={mode === 'uno' ? 'active' : ''} onClick={() => setMode('uno')}><Search size={15} />Un producto</button>
        <button role="tab" aria-selected={mode === 'comparar'} className={mode === 'comparar' ? 'active' : ''} onClick={() => setMode('comparar')}><GitCompare size={15} />Comparar (hasta {MAX_COMPARE})</button>
        <button role="tab" aria-selected={mode === 'lista'} className={mode === 'lista' ? 'active' : ''} onClick={() => setMode('lista')}><List size={15} />Lista (hasta {fmt(MAX_KEYWORDS)})</button>
      </div>
      {mode === 'lista' ? <form className="list-form" onSubmit={submit}>
        <textarea aria-label="Lista de palabras clave" value={listText} onChange={e => setListText(e.target.value)} rows={8} spellCheck={false} placeholder={'Pega tu lista: una palabra por línea, o separadas por comas.\nTambién puedes copiar una columna de Excel.\n\nimpresora epson\nmonitor msi\nps5'} />
        <div className="list-bar">
          <p className={preview.error ? 'red-text' : ''}>{preview.error || (preview.keywords.length ? <><strong>{fmt(preview.keywords.length)}</strong> palabra{preview.keywords.length === 1 ? '' : 's'} única{preview.keywords.length === 1 ? '' : 's'} · <strong>1 consulta</strong>{connected ? ' · unos 0.09 USD (las ya guardadas no se cobran)' : ''}{preview.duplicates > 0 && <> · {fmt(preview.duplicates)} repetida{preview.duplicates === 1 ? '' : 's'}</>}{preview.rejected.length > 0 && <> · <span className="amber-text">{fmt(preview.rejected.length)} no válida{preview.rejected.length === 1 ? '' : 's'}</span></>}</> : 'Hasta 1,000 palabras en una sola consulta: DataForSEO cobra por consulta, no por palabra.')}</p>
          {listText && <button type="button" className="btn subtle" onClick={() => setListText('')}><X size={15} />Vaciar</button>}
          <button className="btn primary" disabled={busy || !preview.keywords.length || !!preview.error}>{busy ? <Loader2 size={17} className="spin" /> : <TrendingUp size={17} />}{busy ? 'Consultando…' : 'Analizar lista'}</button>
        </div>
      </form> : <form className="discover-form" onSubmit={submit}>
        <Search size={20} />
        <input aria-label="Producto, marca o modelo" placeholder={mode === 'uno' ? 'Escribe un producto: impresora epson, ps5, laptop gamer…' : 'Añade productos para comparar…'} value={query} maxLength={mode === 'uno' ? 600 : 80} onChange={e => setQuery(e.target.value)} />
        {mode === 'comparar' && <button type="button" className="btn" disabled={!query.trim() || compare.length >= MAX_COMPARE} onClick={() => addCompare(query)}><Plus size={16} />Añadir</button>}
        <button className="btn primary" disabled={busy || (mode === 'comparar' ? !compare.length && !query.trim() : !query.trim())}>{busy ? <Loader2 size={17} className="spin" /> : <TrendingUp size={17} />}{mode === 'uno' ? 'Analizar' : 'Comparar'}</button>
      </form>}
      {mode === 'uno' && splitKeywordText(query).length > 1 && <p className="helper list-hint">Escribiste {splitKeywordText(query).length} productos: se analizarán juntos como lista, en una sola consulta.</p>}
      {mode === 'comparar' && <div className="compare-chips">{compare.length ? compare.map((k, i) => <span key={k}><i style={{background: COLORS[i]}} />{k}<button aria-label={'Quitar ' + k} onClick={() => setCompare(compare.filter(x => x !== k))}><X size={13} /></button></span>) : <small>Añade de 2 a {MAX_COMPARE} productos. Se consultan juntos en una sola petición.</small>}</div>}
      {mode !== 'lista' ? <div className="search-examples"><span>{mode === 'uno' ? 'Ejemplos (se escriben en la casilla):' : 'Ejemplos (se añaden a la lista):'}</span>{(mode === 'uno' ? ['impresora epson', 'ps5', 'l3350'] : ['impresora epson', 'impresora hp', 'impresora']).map(t => <button key={t} type="button" onClick={() => {
          // Solo escribe la sugerencia: la consulta (y el cobro) empieza al pulsar «Analizar» o «Comparar».
          if (mode === 'uno') {
            setQuery(t);
            document.querySelector<HTMLInputElement>('input[aria-label="Producto, marca o modelo"]')?.focus();
          } else addCompare(t);
        }}>{t}</button>)}</div>
        : !listText && <div className="search-examples"><span>Ejemplo:</span><button type="button" onClick={() => setListText(['ps5', 'xbox series x', 'nintendo switch', 'impresora epson', 'impresora hp', 'laptop gamer', 'monitor msi', 'memoria ram', 'disco ssd', 'l3350'].join('\n'))}>10 productos de gaming y oficina</button></div>}
      {!connected && <div className="report-note"><Sparkles size={18} /><p><strong>Modo ejemplo.</strong> Esta versión pública no consulta DataForSEO. Se muestran los datos reales de la prueba en DataForSEO (nov 2025 – oct 2026) solo para los productos de esa prueba: ps5, impresora epson, impresora hp, l3350, laptop gamer, memoria ram…</p></div>}
      {error && <div className="notice error demand-error" role="alert"><AlertCircle size={18} /><span>{error}</span><button aria-label="Cerrar error" onClick={() => setError('')}><X size={16} /></button></div>}
    </section>

    {single && s && <section className="product-report">
      <div className="report-heading"><div><span className="section-eyebrow">INFORME DE DEMANDA · RD{result?.demo ? ' · EJEMPLO' : ''}</span><h2>«{single.keyword}»</h2><p>Búsquedas mensuales en Google desde República Dominicana{single.cached ? ' · resultado guardado (sin costo)' : ''}</p></div>
        <div className="heading-actions">{connected && !result?.demo && onDays && <button className="btn" onClick={() => onDays([single.keyword])}><CalendarRange size={16} />Ver por días</button>}{connected && !result?.demo && onForecast && <button className="btn" onClick={() => onForecast([single.keyword])}><CalendarClock size={16} />Pronóstico</button>}<button className="btn" onClick={() => {setCompare([single.keyword]); setMode('comparar');}}><GitCompare size={16} />Comparar con…</button></div></div>
      <div className="demand-cards">
        <article className="metric"><div className="metric-top"><span>Último mes{lastPoint ? ' (' + monthLabel(lastPoint) + ')' : ''}</span><Search size={18} /></div><strong>{fmt(s.last)}</strong><p>búsquedas en Google RD</p></article>
        <article className="metric"><div className="metric-top"><span>Media de 12 meses</span><CalendarDays size={18} /></div><strong>{fmt(s.average)}</strong><p>búsquedas al mes</p></article>
        <article className="metric"><div className="metric-top"><span>Tendencia</span><TrendingUp size={18} /></div><strong><TrendText s={s} /></strong><p>últimos 3 meses frente a los 3 anteriores</p></article>
        <article className="metric"><div className="metric-top"><span>Mejor mes</span><CalendarDays size={18} /></div><strong>{s.bestMonth ? monthLabel(s.bestMonth) : '—'}</strong><p>{s.bestMonth ? fmt(s.bestMonth.volume) + ' búsquedas' : 'Sin datos'}</p></article>
        <article className="metric"><div className="metric-top"><span>Nivel</span><Sparkles size={18} /></div><strong><span className={'badge big ' + LEVEL[s.level].tone}>{LEVEL[s.level].label}</span></strong><p>alta ≥ 1,000 · media 100–999 · baja &lt; 100</p></article>
      </div>
      <article className="panel"><div className="panel-header"><div><span className="section-eyebrow">ÚLTIMOS 12 MESES</span><h2>Evolución de las búsquedas</h2></div></div><TrendChart items={[single]} /></article>
      <div className="dm-grid">
        <article className="panel"><div className="panel-header"><div><span className="section-eyebrow">TEMPORADA</span><h2>¿En qué meses se busca más?</h2></div></div><SeasonChart item={single} /></article>
        <article className="panel"><div className="panel-header"><div><span className="section-eyebrow">VALOR COMERCIAL</span><h2>Coste por clic en Google Ads</h2></div></div>
          <div className="cpc-summary"><strong>{single.cpc === null ? '—' : fmt(single.cpc, 2) + ' USD'}</strong><span>por clic · competencia {single.competition === 'HIGH' ? 'alta' : single.competition === 'MEDIUM' ? 'media' : single.competition === 'LOW' ? 'baja' : 'sin datos'}</span></div>
          <p className="dm-foot">Lo que pagan los anunciantes por cada clic en esta búsqueda en RD. Un coste alto suele indicar intención de compra; una competencia baja, que anunciarse es barato. Al buscar variantes verás cuáles tienen más valor.</p></article>
      </div>
      <article className="panel">
        <div className="panel-header"><div><span className="section-eyebrow">FORMAS DE BUSCARLO</span><h2>Variantes y productos relacionados</h2></div>
          {!related && <button className="btn" disabled={relatedBusy} onClick={() => void loadRelated(single.keyword)}>{relatedBusy ? <Loader2 size={16} className="spin" /> : <Sparkles size={16} />}Buscar variantes</button>}</div>
        {related && result?.demo && <p className="helper padded">Modo ejemplo: se muestran los demás productos de la prueba. Con el servidor conectado aparecerán las variantes reales de esta búsqueda.</p>}
        {related && <div className="dm-grid inner">
          <div><h3 className="dm-title">Variantes con más búsquedas</h3><HBars rows={related.items.filter(i => (i.searchVolume ?? 0) > 0).slice(0, 10).map(i => ({label: i.keyword, value: i.searchVolume ?? 0}))} unit="búsquedas/mes" /></div>
          <div><h3 className="dm-title">Intención de búsqueda</h3><IntentChart items={related.items} /></div>
          <div className="span-2"><h3 className="dm-title">Valor comercial de las variantes</h3><CpcChart items={related.items} /></div>
        </div>}
        {related ? <VariantsTable items={related.items} onAnalyze={showItem} onCompare={k => {setCompare(c => [...new Set([single.keyword, ...c, k])].slice(0, MAX_COMPARE)); setMode('comparar');}} /> : <p className="helper padded">Muestra hasta 30 búsquedas relacionadas con su volumen. Cada consulta nueva cuesta unos centavos; las repetidas salen de la caché.</p>}
      </article>
      <Notes />
    </section>}

    {result?.compare && <section className="product-report">
      <div className="report-heading"><div><span className="section-eyebrow">COMPARACIÓN · RD{result.demo ? ' · EJEMPLO' : ''}</span><h2>{result.items.map(i => i.keyword).join(' vs ')}</h2><p>Búsquedas mensuales en Google desde República Dominicana</p></div>
        {connected && !result.demo && <div className="heading-actions">{onDays && <button className="btn" onClick={() => onDays(result.items.map(i => i.keyword))}><CalendarRange size={16} />Ver por días</button>}{onForecast && <button className="btn" onClick={() => onForecast(result.items.map(i => i.keyword))}><CalendarClock size={16} />Pronóstico</button>}</div>}</div>
      <article className="panel"><div className="panel-header"><div><span className="section-eyebrow">ÚLTIMOS 12 MESES</span><h2>¿Cuál se busca más?</h2></div></div><TrendChart items={result.items} /></article>
      <div className="dm-grid">
        <article className="panel"><div className="panel-header"><div><span className="section-eyebrow">RANKING</span><h2>Búsquedas al mes</h2></div></div><HBars rows={[...result.items].sort((a, b) => (b.searchVolume ?? -1) - (a.searchVolume ?? -1)).map(i => ({label: i.keyword, value: i.searchVolume ?? 0, color: COLORS[result.items.indexOf(i) % COLORS.length]}))} unit="búsquedas/mes" /></article>
        <article className="panel"><div className="panel-header"><div><span className="section-eyebrow">VALOR COMERCIAL</span><h2>Coste por clic</h2></div></div><CpcChart items={result.items} colors={result.items.map(i => i.keyword)} /></article>
      </div>
      <article className="panel"><div className="panel-header"><div><span className="section-eyebrow">MAPA DE CALOR</span><h2>Temporada de cada producto</h2></div></div><SeasonHeatmap items={result.items} /></article>
      <article className="panel"><div className="panel-header"><div><span className="section-eyebrow">DETALLE</span><h2>Resumen por producto</h2></div></div><VariantsTable items={[...result.items].sort((a, b) => (b.searchVolume ?? -1) - (a.searchVolume ?? -1))} colors={result.items.map(i => i.keyword)} onAnalyze={showItem} /></article>
      <Notes />
    </section>}

    {result?.list && <ListReport items={result.items} meta={result.list} demo={result.demo}
      onAnalyze={showItem}
      onCompare={k => {addCompare(k); window.scrollTo({top: 0, behavior: 'smooth'});}}
      onDays={connected && !result.demo && onDays ? k => onDays([k]) : undefined} />}

    {connected && <TeamHistory key={historyKey} onError={setError} onOpen={(items, m) => {setRelated(null); setResult({items, compare: m === 'comparar', list: m === 'lista' ? {rejected: [], duplicates: 0, cost: 0, fromCache: items.length, spentToday: null, budget: null} : undefined}); setMode(m); window.scrollTo({top: 0, behavior: 'smooth'});}} />}
    {!result && <section className="panel demand-empty"><div className="empty"><div className="empty-icon"><TrendingUp size={24} /></div><h3>Escribe un producto para ver su demanda</h3><p>Verás cuántas veces se busca al mes en Google desde RD, si sube o baja, su mejor mes y sus variantes. Con «Comparar» enfrentas hasta {MAX_COMPARE} productos en la misma gráfica, y con «Lista» analizas hasta {fmt(MAX_KEYWORDS)} palabras en una sola consulta.</p></div></section>}
  </div>;
}

function VariantsTable({items, onAnalyze, onCompare, colors}: {items: Item[]; onAnalyze: (it: Item) => void; onCompare?: (k: string) => void; colors?: string[]}) {
  if (!items.length) return <div className="empty"><h3>Sin variantes</h3><p>Google no devolvió búsquedas relacionadas para RD.</p></div>;
  const top = Math.max(1, ...items.map(i => i.searchVolume ?? 0));
  return <div className="table-wrap"><table className="demand-table"><thead><tr><th>Búsqueda</th><th>Búsquedas / mes</th><th>Tendencia</th><th>Nivel</th><th>12 meses</th><th /></tr></thead><tbody>
    {items.map(it => {
      const s = summarize(it), color = colors ? COLORS[colors.indexOf(it.keyword) % COLORS.length] : COLORS[0];
      return <tr key={it.keyword}><td><strong>{colors && <i className="dot" style={{background: color}} />}{it.keyword}</strong></td><td><div className="vcell"><span>{fmt(it.searchVolume)}</span><div className="vbar"><i style={{width: ((it.searchVolume ?? 0) / top) * 100 + '%', background: color}} /></div></div></td><td><TrendText s={s} /></td><td><span className={'badge ' + LEVEL[s.level].tone}>{LEVEL[s.level].label}</span></td><td><Spark item={it} color={color} /></td>
        <td className="row-actions"><button className="btn subtle" onClick={() => onAnalyze(it)}>Ver informe</button>{onCompare && <button className="btn subtle" onClick={() => onCompare(it.keyword)}><GitCompare size={14} />Comparar</button>}</td></tr>;
    })}
  </tbody></table></div>;
}

function Notes() {
  return <div className="report-note"><AlertCircle size={18} /><p>Búsquedas mensuales en Google desde RD, <strong>redondeadas por Google</strong> (10, 20, 30… 1,000, 1,300…). No son personas ni ventas. Las variantes casi idénticas («pc gamer» y «pc gaming») comparten el mismo dato: <strong>no se suman</strong>. Fuente: DataForSEO · Google Ads.</p></div>;
}

type SavedSearch = {id: number; mode: SearchMode; count: number; keywords: string[]; items: Item[] | null; createdAt: string; userName: string};
function TeamHistory({onOpen, onError}: {onOpen: (items: Item[], mode: SearchMode) => void; onError: (msg: string) => void}) {
  const [data, setData] = useState<{total: number; items: SavedSearch[]} | null>(null), [offset, setOffset] = useState(0), [error, setError] = useState(''), [opening, setOpening] = useState(0);
  useEffect(() => {
    let live = true;
    apiFetch<{total: number; items: SavedSearch[]}>('/api/history?offset=' + offset).then(d => {if (live) setData(d);}, e => {if (live) setError((e as Error).message);});
    return () => {live = false;};
  }, [offset]);
  const open = async (h: SavedSearch) => {
    if (h.items) return onOpen(h.items, h.mode);
    setOpening(h.id);
    try {
      const full = await apiFetch<{mode: SearchMode; items: Item[]}>('/api/history/item?id=' + h.id);
      onOpen(full.items, full.mode);
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setOpening(0);
    }
  };
  if (error) return <section className="panel"><div className="notice error demand-error" role="alert"><AlertCircle size={17} /><span>{error}</span></div></section>;
  if (!data?.items.length) return null;
  const Icon = (m: SearchMode) => (m === 'comparar' ? <GitCompare size={14} /> : m === 'lista' ? <List size={14} /> : <Search size={14} />);
  return <section className="panel">
    <div className="panel-header"><div><span className="section-eyebrow">HISTORIAL DEL EQUIPO</span><h2>Búsquedas recientes <span className="count-tag">{data.total}</span></h2></div><History size={21} className="mint-text" /></div>
    <div className="table-wrap"><table className="demand-table"><thead><tr><th>Búsqueda</th><th>Búsquedas / mes</th><th>Quién</th><th>Cuándo</th><th /></tr></thead><tbody>
      {data.items.map(h => <tr key={h.id}><td><strong>{Icon(h.mode)}{h.mode === 'lista' ? `Lista de ${fmt(h.count)}: ${h.keywords.join(', ')}${h.count > h.keywords.length ? '…' : ''}` : h.keywords.join(' vs ')}</strong></td><td>{h.items ? h.items.map(i => fmt(i.searchVolume)).join(' · ') : fmt(h.count) + ' palabras'}</td><td>{h.userName}</td><td>{new Date(h.createdAt).toLocaleString('es-DO', {timeZone: 'America/Santo_Domingo', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit'})}</td><td className="row-actions"><button className="btn subtle" disabled={opening === h.id} onClick={() => void open(h)}>{opening === h.id ? <Loader2 size={14} className="spin" /> : null}Ver de nuevo</button></td></tr>)}
    </tbody></table></div>
    {data.total > 20 && <div className="pagination"><span>{offset + 1}–{offset + data.items.length} de {data.total}</span><button className="btn" disabled={!offset} onClick={() => setOffset(Math.max(0, offset - 20))}>Anterior</button><button className="btn" disabled={offset + 20 >= data.total} onClick={() => setOffset(offset + 20)}>Siguiente</button></div>}
    <p className="helper padded">«Ver de nuevo» muestra el resultado guardado sin coste. Los datos de cada palabra se guardan {CACHE_DAYS} días: si la buscas otra vez dentro de ese plazo, no se cobra.</p>
  </section>;
}
