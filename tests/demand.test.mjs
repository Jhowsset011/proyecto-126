import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {build} from 'esbuild';
import {DatabaseSync} from 'node:sqlite';

async function load(entry) {
  const out = await build({entryPoints: [new URL(entry, import.meta.url).pathname], bundle: true, format: 'esm', platform: 'neutral', write: false, logLevel: 'silent'});
  return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
}
const D = await load('../lib/demand.ts');
const {intentFor} = await load('../lib/intent.ts');
const Daily = await load('../lib/daily.ts');
const F = await load('../lib/forecast.ts');
const worker = (await load('../demand-api/src/index.ts')).default;
const fixture = JSON.parse(readFileSync(new URL('./fixtures/search_volume_do.json', import.meta.url), 'utf8'));
const byKeyword = k => D.parseDataForSeo(fixture).items.find(i => i.keyword === k);

test('lee la respuesta real de DataForSEO y elimina duplicados', () => {
  const {items, cost} = D.parseDataForSeo(fixture);
  assert.equal(cost, 0.09);
  assert.equal(items.length, 28); // «ps5» venía repetido
  const ps5 = byKeyword('ps5');
  assert.equal(ps5.searchVolume, 3600);
  assert.deepEqual(ps5.monthly[0], {year: 2025, month: 11, volume: 2900}); // ordenado del más antiguo al más reciente
  assert.deepEqual(ps5.monthly.at(-1), {year: 2026, month: 10, volume: 3600});
});

test('resumen: tendencia, mejor mes y nivel de demanda', () => {
  const l3350 = D.summarize(byKeyword('l3350'));
  assert.equal(l3350.trend, 'subiendo');
  assert.equal(l3350.trendPct, 1300);
  assert.deepEqual(l3350.bestMonth, {year: 2026, month: 10, volume: 210});
  assert.equal(l3350.level, 'baja');
  const ps5 = D.summarize(byKeyword('ps5'));
  assert.equal(ps5.level, 'alta');
  assert.equal(ps5.bestMonth.month, 7); // junio y julio empatan con 5.400: gana el más reciente
  assert.equal(D.summarize(byKeyword('laptop gamer')).trend, 'estable');
  assert.equal(D.summarize(byKeyword('impresora hp')).level, 'media');
  assert.equal(D.summarize({keyword: 'x', searchVolume: null, competition: null, cpc: null, monthly: []}).level, 'sin_datos');
});

test('normaliza y valida la lista de productos', () => {
  assert.deepEqual(D.cleanKeywords(['  Impresora   EPSON ', 'impresora epson', 'PS5!']), ['impresora epson', 'ps5']);
  assert.throws(() => D.cleanKeywords([]), /al menos/);
  assert.throws(() => D.cleanKeywords(['a']), /entre 2 y 80/);
  assert.throws(() => D.cleanKeywords(Array.from({length: 6}, (_, i) => 'producto ' + i), 5), /Máximo 5/);
});

test('listas: se separan por líneas, comas o tabuladores y se descartan las inválidas con motivo', () => {
  assert.deepEqual(D.splitKeywordText('ps5\nxbox, nintendo switch;\tmonitor msi\r\n\n'), ['ps5', 'xbox', 'nintendo switch', 'monitor msi']);
  const r = D.prepareKeywords(['PS5', 'ps5', 'x', '!!!', 'a'.repeat(81), 'uno dos tres cuatro cinco seis siete ocho nueve diez once', 'impresora epson']);
  assert.deepEqual(r.keywords, ['ps5', 'impresora epson']);
  assert.equal(r.duplicates, 1);
  assert.deepEqual(r.rejected.map(x => x.reason), ['muy corta o solo símbolos', 'muy corta o solo símbolos', 'más de 80 caracteres', 'más de 10 palabras']);
  assert.throws(() => D.prepareKeywords(Array.from({length: 1001}, (_, i) => 'producto ' + i)), /Máximo 1,000/);
  assert.equal(D.prepareKeywords(Array.from({length: 1000}, (_, i) => 'producto ' + i)).keywords.length, 1000);
  const st = D.listStats(D.parseDataForSeo(fixture).items);
  assert.equal(st.total, 28);
  assert.equal(st.top.keyword, 'ps5');
  assert.equal(st.levels.alta + st.levels.media + st.levels.baja + st.levels.sin_datos, 28);
});

test('intención: no confunde consultas informativas con compra', () => {
  assert.equal(intentFor('cómo reparar monitor precio').level, 'exploratoria');
  assert.equal(intentFor('dónde comprar monitor').level, 'alta');
  assert.equal(intentFor('monitor precio RD').level, 'media');
  assert.equal(intentFor('monitor gamer 144hz').level, 'exploratoria');
  assert.equal(intentFor('qué es una impresora láser').level, 'exploratoria');
});

test('errores de DataForSEO se informan en español', () => {
  assert.throws(() => D.parseDataForSeo({status_code: 40100, status_message: 'Unauthorized'}), /DataForSEO respondió con error/);
  assert.throws(() => D.parseDataForSeo({status_code: 20000, tasks: [{status_code: 40501, status_message: 'Invalid Field', cost: 0}]}), /no pudo completar/);
});

// ---- Vista por días (Google Trends) ----
// Respuesta con la forma de Google Trends Explore: un punto por día con el índice de cada palabra.
function trendsResponse(keywords, from, to, value = (d, i) => 40 + ((d * 7 + i * 13) % 61)) {
  const data = [];
  for (let t = Date.parse(from + 'T00:00:00Z'); t <= Date.parse(to + 'T00:00:00Z'); t += 86400000) {
    const date = new Date(t).toISOString().slice(0, 10), d = new Date(t).getUTCDate();
    data.push({date_from: date, date_to: date, timestamp: t / 1000, missing_data: false, values: keywords.map((_, i) => value(d, i, date))});
  }
  return {status_code: 20000, tasks: [{status_code: 20000, cost: 0.009, result: [{keywords, items: [{type: 'google_trends_graph', keywords, data}]}]}]};
}
const item = (keyword, monthly) => ({keyword, searchVolume: null, competition: null, cpc: null, monthly: monthly.map(([year, month, volume]) => ({year, month, volume}))});

test('por días: lee Google Trends, días sin datos y rechaza datos semanales', () => {
  const r = Daily.parseTrends(trendsResponse(['ps5', 'xbox'], '2026-10-30', '2026-11-02'), ['ps5', 'xbox']);
  assert.equal(r.cost, 0.009);
  assert.deepEqual(r.days.map(d => d.date), ['2026-10-30', '2026-10-31', '2026-11-01', '2026-11-02']);
  assert.equal(r.days[0].values.length, 2);
  const gap = trendsResponse(['ps5'], '2026-11-01', '2026-11-02');
  gap.tasks[0].result[0].items[0].data[1].missing_data = true;
  assert.deepEqual(Daily.parseTrends(gap, ['ps5']).days[1].values, [null]);
  const weekly = trendsResponse(['ps5'], '2026-11-01', '2026-11-01');
  weekly.tasks[0].result[0].items[0].data[0].date_to = '2026-11-07';
  assert.throws(() => Daily.parseTrends(weekly, ['ps5']), e => /por día/.test(e.message) && e.cost === 0.009);
  assert.deepEqual(Daily.parseTrends({status_code: 20000, tasks: [{status_code: 20000, cost: 0.009, result: [{items: []}]}]}, ['x']).days, []);
});

test('por días: meses elegibles, ventana de 3 meses y validación', () => {
  const months = Daily.dailyMonths('2026-12-08');
  assert.equal(months.length, 16);
  assert.deepEqual(months[0], {year: 2026, month: 12}, 'el mes en curso aparece');
  assert.deepEqual(Daily.dailyMonths('2026-12-01')[0], {year: 2026, month: 11}, 'el día 1 aún no hay un día completo');
  assert.deepEqual(Daily.trendWindow({year: 2026, month: 10}, '2026-12-08'), {from: '2026-08-01', to: '2026-10-31'});
  assert.deepEqual(Daily.trendWindow({year: 2026, month: 12}, '2026-12-08'), {from: '2026-10-01', to: '2026-12-07'}, 'mes en curso: hasta ayer');
  assert.deepEqual(Daily.trendWindow({year: 2026, month: 2}, '2026-12-08'), {from: '2025-12-01', to: '2026-02-28'});
  assert.deepEqual(Daily.parseMonthKey('2026-11', '2026-12-08'), {year: 2026, month: 11});
  assert.throws(() => Daily.parseMonthKey('2027-01', '2026-12-08'), /aún no/);
  assert.throws(() => Daily.parseMonthKey('2024-01', '2026-12-08'), /antiguo/);
  assert.throws(() => Daily.parseMonthKey('2026-13', '2026-12-08'), /inválido/);
  const merged = Daily.mergeSeries([[['2026-10-01', 5], ['2026-10-02', 7]], [['2026-10-02', 50]]]);
  assert.deepEqual(merged, [{date: '2026-10-01', values: [5, null]}, {date: '2026-10-02', values: [7, 50]}]);
});

test('por días: reparte el total de Google Ads según la forma de Trends', () => {
  const ads = [item('ps5', [[2026, 10, 3100]]), item('nada', [])];
  const days = Daily.parseTrends(trendsResponse(['ps5', 'nada'], '2026-10-01', '2026-12-07', (d, i) => (i ? 0 : d === 15 ? 100 : 50)), ['ps5', 'nada']).days;
  const oct = Daily.estimateDaily(days, ads, {year: 2026, month: 10});
  assert.equal(oct.rows.length, 31);
  const total = oct.rows.reduce((s, r) => s + r.estimate[0], 0);
  assert.ok(Math.abs(total - 3100) <= 31, 'la suma de los días ≈ total del mes');
  assert.deepEqual(oct.calibration[0], {month: {year: 2026, month: 10}, volume: 3100, direct: true});
  assert.equal(oct.calibration[1], null);
  assert.deepEqual(oct.noData, [false, true]);
  const st = Daily.dailyStats(oct, 0, {year: 2026, month: 10});
  assert.equal(st.peak.day, 15);
  assert.ok(st.quincenaPct > 0, 'el día 15 sube la media de la quincena');
  const dec = Daily.estimateDaily(days, ads, {year: 2026, month: 12});
  assert.equal(dec.rows.length, 7);
  assert.equal(dec.calibration[0].direct, false, 'diciembre usa la escala de octubre');
  assert.equal(dec.rows[0].estimate[0], oct.rows[0].estimate[0]);
  assert.equal(Daily.dailyStats(dec, 1, {year: 2026, month: 12}).total, null, 'sin total de Google Ads solo hay índice');
});

test('por días: producto sin días propios en Trends usa el patrón de otro (aproximado) y no inventa ceros', () => {
  const ads = [item('monitor', [[2026, 11, 3000]]), item('monitor curvo', [[2026, 9, 300]]), item('mag 321cqf e18', []), item('monitor 2k', [])];
  const kws = ads.map(a => a.keyword);
  const days = Daily.parseTrends(trendsResponse(kws, '2026-09-01', '2026-11-30', (d, i, date) => (i === 0 ? (d === 5 ? 100 : 40) : i === 1 ? (date.startsWith('2026-09') ? 20 : 0) : i === 3 ? (d === 12 && date.startsWith('2026-11') ? 100 : 0) : 0)), kws).days;
  const nov = Daily.estimateDaily(days, ads, {year: 2026, month: 11});
  assert.deepEqual(nov.noData, [false, true, true, false]);
  assert.equal(nov.daysWithData[3], 1);
  assert.equal(nov.calibration[1].proxy, 0, '«monitor curvo» se reparte con el patrón de «monitor»');
  assert.deepEqual(nov.calibration[1].month, {year: 2026, month: 9});
  assert.equal(nov.calibration[2], null, 'sin total de Google Ads no hay estimación');
  assert.equal(nov.calibration[3], null);
  const peak = nov.rows.find(r => r.day === 5);
  assert.ok(peak.estimate[1] > nov.rows.find(r => r.day === 6).estimate[1], 'sigue la forma de «monitor»');
  assert.ok(nov.rows.every(r => r.estimate[2] === null));
  const none = Daily.dailyStats(nov, 2, {year: 2026, month: 11});
  assert.equal(none.total, null, 'sin datos: nada de «~0»');
  assert.equal(none.peak, null);
  assert.ok(Daily.dailyStats(nov, 1, {year: 2026, month: 11}).total > 0);
  assert.equal(Daily.isEmptySeries([['2026-11-01', 0], ['2026-11-02', null]]), true);
  assert.equal(Daily.isEmptySeries([['2026-11-01', 3]]), false);
});

// ---- Servidor (Cloudflare Worker) con D1 simulado sobre SQLite real ----
function fakeD1() {
  const db = new DatabaseSync(':memory:');
  const counter = {queries: 0};
  const stmt = (sql, params = []) => ({
    bind: (...p) => stmt(sql, p),
    first: async () => (counter.queries++, db.prepare(sql).get(...params) ?? null),
    all: async () => (counter.queries++, {results: db.prepare(sql).all(...params)}),
    run: async () => (counter.queries++, db.prepare(sql).run(...params), {success: true}),
  });
  return {counter, prepare: sql => stmt(sql), batch: async list => {db.exec('BEGIN'); try {for (const st of list) await st.run(); db.exec('COMMIT');} catch (e) {db.exec('ROLLBACK'); throw e;}}};
}

const HOST = 'https://radar.kodex.test';
function setup({budget = '1'} = {}) {
  const env = {DB: fakeD1(), DATAFORSEO_LOGIN: 'login', DATAFORSEO_PASSWORD: 'secret', SETUP_CODE: 'instalar-123', DAILY_BUDGET_USD: budget, ASSETS: {fetch: async () => new Response('<html>app</html>')}};
  const calls = [];
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({url, body, auth: init.headers.Authorization});
    if (url.includes('/google_trends/')) return new Response(JSON.stringify(trendsResponse(body[0].keywords, body[0].date_from, body[0].date_to, ...(body[0].keywords[0].startsWith('raro') ? [() => 0] : []))), {status: 200});
    return new Response(JSON.stringify(fixture), {status: 200});
  };
  // Cliente con su propia cookie de sesión.
  const client = () => {
    let cookie = '';
    const send = async (path, body, {origin = HOST, method} = {}) => {
      const headers = {Cookie: cookie};
      if (body !== undefined) Object.assign(headers, {'Content-Type': 'application/json', ...(origin ? {Origin: origin} : {})});
      const res = await worker.fetch(new Request(HOST + path, {method: method ?? (body === undefined ? 'GET' : 'POST'), headers, body: body === undefined ? undefined : JSON.stringify(body)}), env);
      const set = res.headers.get('Set-Cookie');
      if (set) cookie = set.split(';')[0];
      return {status: res.status, data: await res.json().catch(() => null), setCookie: set};
    };
    return {send, get cookie() {return cookie;}};
  };
  return {env, calls, client};
}

async function withAdmin(opts) {
  const ctx = setup(opts), admin = ctx.client();
  const r = await admin.send('/api/setup', {setupCode: 'instalar-123', name: 'Jhowsse', username: 'jhowsse', password: 'clave segura 2026'});
  assert.equal(r.status, 200);
  return {...ctx, admin};
}

test('instalación: el primer administrador exige el código y solo se crea una vez', async () => {
  const {client} = setup(), c = client();
  assert.deepEqual((await c.send('/api/session')).data, {needsSetup: true, user: null});
  assert.equal((await c.send('/api/setup', {setupCode: 'mal', name: 'X', username: 'xx1', password: 'clave segura 2026'})).status, 401);
  assert.equal((await c.send('/api/setup', {setupCode: 'instalar-123', name: 'Jhowsse', username: 'jhowsse', password: 'corta1'})).status, 400);
  const ok = await c.send('/api/setup', {setupCode: 'instalar-123', name: 'Jhowsse', username: 'Jhowsse', password: 'clave segura 2026'});
  assert.equal(ok.status, 200);
  assert.match(ok.setCookie, /HttpOnly; Secure; SameSite=Strict/);
  assert.equal(ok.data.user.role, 'admin');
  assert.equal(ok.data.user.username, 'jhowsse');
  assert.equal((await c.send('/api/session')).data.user.name, 'Jhowsse');
  assert.equal((await client().send('/api/setup', {setupCode: 'instalar-123', name: 'Otro', username: 'otro', password: 'clave segura 2026'})).status, 409);
});

test('login: contraseña incorrecta, bloqueo tras 5 intentos y cierre de sesión', async () => {
  const {client} = await withAdmin(), c = client();
  assert.equal((await c.send('/api/login', {username: 'jhowsse', password: 'mala'})).status, 401);
  assert.equal((await c.send('/api/login', {username: 'nadie', password: 'mala'})).data.error, 'Usuario o contraseña incorrectos.');
  const good = await c.send('/api/login', {username: 'jhowsse', password: 'clave segura 2026'});
  assert.equal(good.status, 200);
  assert.equal((await c.send('/api/logout', {})).status, 200);
  assert.equal((await c.send('/api/session')).data.user, null, 'la sesión se borró en el servidor');
  const d = client();
  for (let i = 0; i < 5; i++) await d.send('/api/login', {username: 'jhowsse', password: 'mala' + i});
  assert.equal((await d.send('/api/login', {username: 'jhowsse', password: 'clave segura 2026'})).status, 429);
});

test('protección: sin sesión no hay datos y se rechazan peticiones de otros sitios', async () => {
  const {client, admin, calls} = await withAdmin();
  assert.equal((await client().send('/api/volume', {keywords: ['ps5']})).status, 401);
  assert.equal((await client().send('/api/history')).status, 401);
  assert.equal((await admin.send('/api/volume', {keywords: ['ps5']}, {origin: 'https://otro-sitio.com'})).status, 403);
  assert.equal((await admin.send('/api/volume', {keywords: ['ps5']}, {origin: null})).status, 403);
  assert.equal(calls.length, 0);
  const page = await worker.fetch(new Request(HOST + '/'), {...setup().env});
  assert.equal(await page.text(), '<html>app</html>');
});

test('demanda: consulta, caché en D1, historial del equipo y límite diario', async () => {
  const {admin, calls} = await withAdmin({budget: '0.1'});
  let r = await admin.send('/api/volume', {keywords: ['PS5', 'impresora epson', 'producto inexistente'], compare: true});
  assert.equal(r.status, 200);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].body, [{location_code: 2214, keywords: ['ps5', 'impresora epson', 'producto inexistente']}]);
  assert.equal(calls[0].auth, 'Basic ' + btoa('login:secret'));
  assert.equal(r.data.items[0].searchVolume, 3600);
  assert.equal(r.data.items[2].searchVolume, null);
  assert.equal(r.data.spentToday, 0.09);
  r = await admin.send('/api/volume', {keywords: ['ps5', 'producto inexistente']});
  assert.equal(calls.length, 1, 'la segunda consulta sale de la caché');
  assert.ok(r.data.items.every(i => i.cached));
  const hist = (await admin.send('/api/history')).data;
  assert.equal(hist.total, 2);
  assert.equal(hist.items[1].userName, 'Jhowsse');
  assert.equal(hist.items[1].mode, 'comparar');
  assert.equal(hist.items[0].mode, 'uno');
  r = await admin.send('/api/related', {keyword: 'impresora'});
  assert.equal(r.status, 200, 'aún bajo el límite (0,09 < 0,1)');
  assert.ok(calls[1].url.endsWith('/keywords_for_keywords/live'));
  assert.ok(r.data.items.every((x, i, a) => i === 0 || (a[i - 1].searchVolume ?? -1) >= (x.searchVolume ?? -1)));
  const blocked = await admin.send('/api/volume', {keywords: ['monitor aoc']});
  assert.equal(blocked.status, 429);
  assert.match(blocked.data.error, /límite de gasto diario/);
  assert.equal((await admin.send('/api/volume', {keywords: []})).status, 400);
});

test('lista de 1.000 palabras: una sola consulta, caché de 30 días y pocas operaciones en D1', async () => {
  const {admin, calls, env} = await withAdmin();
  await admin.send('/api/volume', {keywords: ['ps5', 'impresora epson'], mode: 'comparar'});
  assert.equal(calls.length, 1);
  const list = ['PS5', 'impresora epson', '!!!', 'ps5', ...Array.from({length: 997}, (_, i) => 'producto ' + i)];
  const before = env.DB.counter.queries;
  const r = await admin.send('/api/volume', {keywords: list, mode: 'lista'});
  assert.equal(r.status, 200);
  assert.equal(env.DB.counter.queries - before < 20, true, 'el plan gratuito de D1 admite 50 consultas por petición');
  assert.equal(calls.length, 2, 'toda la lista en una sola consulta a DataForSEO');
  assert.equal(calls[1].body[0].keywords.length, 997, 'solo se pagan las palabras que no estaban guardadas');
  assert.equal(r.data.items.length, 999);
  assert.equal(r.data.fromCache, 2);
  assert.equal(r.data.duplicates, 1);
  assert.deepEqual(r.data.rejected, [{keyword: '!!!', reason: 'muy corta o solo símbolos'}]);
  assert.equal(r.data.cost, 0.09);
  assert.equal(r.data.budget, 1);
  const again = await admin.send('/api/volume', {keywords: list, mode: 'lista'});
  assert.equal(calls.length, 2, 'repetida: sale gratis de la caché');
  assert.equal(again.data.cost, 0);
  const row = env.DB.prepare("SELECT expires_at FROM demand_cache WHERE keyword = 'producto 5'");
  const days = ((await row.first()).expires_at - Date.now()) / 86400000;
  assert.ok(days > 29.9 && days <= 30, 'la caché dura 30 días');
  const hist = (await admin.send('/api/history')).data;
  assert.equal(hist.items[0].mode, 'lista');
  assert.equal(hist.items[0].count, 999);
  assert.equal(hist.items[0].keywords.length, 5, 'el historial solo envía una muestra');
  assert.equal(hist.items[0].items, null);
  const full = (await admin.send('/api/history/item?id=' + hist.items[0].id)).data;
  assert.equal(full.items.length, 999);
  assert.equal((await admin.send('/api/history/item?id=99999')).status, 404);
  assert.equal((await admin.send('/api/volume', {keywords: ['!!!', 'x'], mode: 'lista'})).status, 400);
  assert.equal((await admin.send('/api/volume', {keywords: Array.from({length: 6}, (_, i) => 'p ' + i), mode: 'comparar'})).status, 400);
});

test('por días: una respuesta vacía de Trends no se guarda un año y se vuelve a consultar', async () => {
  const {admin, calls, env} = await withAdmin();
  const months = Daily.dailyMonths(), m = Daily.ymKeyOf(months[3]), w = Daily.trendWindow(months[3]);
  const trendCalls = () => calls.filter(c => c.url.includes('/google_trends/')).length;
  await admin.send('/api/daily', {keywords: ['raro uno'], months: [m]});
  assert.equal(trendCalls(), 1);
  const row = kind => env.DB.prepare('SELECT expires_at FROM demand_cache WHERE kind = ? AND keyword = ?').bind(kind, `raro uno|${w.from}|${w.to}`).first();
  assert.equal(await row('trend'), null, 'no se guarda como dato de un año');
  assert.ok(((await row('trend0')).expires_at - Date.now()) / 86400000 <= 1, 'vacío: solo hasta el día siguiente');
  const r = await admin.send('/api/daily', {keywords: ['raro uno'], months: [m]});
  assert.equal(trendCalls(), 1, 'el mismo día sale gratis');
  assert.equal(r.data.cost, 0);
  // Un vacío guardado antes por un año (versión anterior) se vuelve a consultar.
  await env.DB.prepare("INSERT INTO demand_cache (kind, keyword, data, expires_at) VALUES ('trend', ?, ?, ?)").bind(`raro dos|${w.from}|${w.to}`, JSON.stringify([[w.from, 0]]), Date.now() + 365 * 86400000).run();
  assert.equal((await admin.send('/api/daily/preview', {keywords: ['raro dos'], months: [m]})).data.trendsNew, 1);
  await admin.send('/api/daily', {keywords: ['raro dos'], months: [m]});
  assert.equal(trendCalls(), 2);
});

test('por días: cada producto y mes se consulta solo y se guarda; lo ya buscado sale gratis', async () => {
  const {admin, calls, env, client} = await withAdmin();
  const months = Daily.dailyMonths(), m = Daily.ymKeyOf(months[3]), w = Daily.trendWindow(months[3]);
  assert.equal((await client().send('/api/daily', {keywords: ['ps5'], months: [m]})).status, 401);
  let p = (await admin.send('/api/daily/preview', {keywords: ['ps5', 'impresora epson'], months: [m]})).data;
  assert.deepEqual(p, {keywords: ['ps5', 'impresora epson'], trendsNew: 2, adsNew: 2, estimatedCost: 0.112});
  assert.equal(calls.length, 0, 'el aviso de costo no consulta nada');
  let r = await admin.send('/api/daily', {keywords: ['PS5', 'impresora epson'], months: [m]});
  assert.equal(r.status, 200);
  const trends = calls.filter(c => c.url.includes('/google_trends/explore/live'));
  assert.equal(trends.length, 2, 'una consulta por producto');
  assert.deepEqual(trends[0].body, [{location_code: 2214, keywords: ['ps5'], date_from: w.from, date_to: w.to, type: 'web', item_types: ['google_trends_graph']}]);
  assert.equal(calls.filter(c => c.url.includes('/search_volume/')).length, 1, 'el total mensual en una sola consulta');
  assert.equal(r.data.items[0].searchVolume, 3600);
  assert.equal(r.data.windows[m].series.ps5[0][0], w.from);
  assert.equal(r.data.cost, 0.108);
  assert.ok(Math.abs(r.data.spentToday - 0.108) < 1e-9);
  // Otra combinación con ps5: solo se paga el producto nuevo.
  p = (await admin.send('/api/daily/preview', {keywords: ['ps5', 'l3350'], months: [m]})).data;
  assert.equal(p.trendsNew, 1);
  const before = calls.length;
  r = await admin.send('/api/daily', {keywords: ['ps5', 'l3350'], months: [m]});
  assert.equal(calls.length - before, 2, 'Trends de l3350 + su total mensual');
  r = await admin.send('/api/daily', {keywords: ['l3350', 'ps5'], months: [m], kind: 'pronostico', label: m});
  assert.equal(r.data.fromCache, true);
  assert.equal(r.data.cost, 0);
  const ttl = async kw => ((await env.DB.prepare("SELECT expires_at FROM demand_cache WHERE kind = 'trend' AND keyword LIKE ?").bind(kw + '|%').first()).expires_at - Date.now()) / 86400000;
  assert.ok((await ttl('ps5')) > 364, 'meses cerrados: un año');
  await admin.send('/api/daily', {keywords: ['monitor'], months: [Daily.ymKeyOf(months[0])]});
  assert.ok((await ttl('monitor')) <= 1, 'mes en curso: se refresca cada día');
  const hist = (await admin.send('/api/daily/history?kind=dias')).data.items;
  assert.equal(hist[0].keywords[0], 'monitor');
  assert.equal((await admin.send('/api/daily/history?kind=pronostico')).data.items.length, 1);
  assert.equal((await admin.send('/api/daily', {keywords: Array.from({length: 6}, (_, i) => 'p ' + i), months: [m]})).status, 400);
  assert.equal((await admin.send('/api/daily', {keywords: ['ps5'], months: ['2999-01']})).status, 400);
  assert.equal((await admin.send('/api/daily', {keywords: ['ps5'], months: []})).status, 400);
  assert.equal((await admin.send('/api/daily', {keywords: ['ps5'], months: [m, m, m, m]})).status, 400);
});

test('pronóstico: fechas de RD, patrón aprendido, picos excluidos y prueba de acierto', () => {
  assert.deepEqual(F.easter(2026), {month: 4, day: 5});
  assert.deepEqual(F.easter(2027), {month: 3, day: 28});
  const nov = F.rdEvents(2026, 11).map(e => e.day + ' ' + e.name);
  assert.ok(nov.includes('27 Black Friday') && nov.includes('30 Cyber Monday'));
  assert.ok(F.rdEvents(2026, 5).some(e => e.day === 31 && e.name === 'Día de las Madres'));
  assert.ok(F.rdEvents(2026, 7).some(e => e.day === 26 && e.name === 'Día de los Padres'));
  assert.equal(F.rdEvents(2026, 12).filter(e => e.name === 'Doble sueldo').length, 6);
  assert.ok(F.rdEvents(2027, 1).some(e => e.day === 6 && e.name === 'Día de Reyes'));
  // Historia sintética: sábados +40 %, quincena +20 %, y un pico único el 18 de noviembre.
  const series = [];
  for (let t = Date.parse('2026-06-01T00:00:00Z'); t <= Date.parse('2026-11-30T00:00:00Z'); t += 86400000) {
    const d = new Date(t), day = d.getUTCDate(), last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    let v = 50 * (d.getUTCDay() === 6 ? 1.4 : 1) * (Daily.isQuincena(day, last) ? 1.2 : 1) * (1 + ((day * 7) % 5) / 100);
    if (d.toISOString().startsWith('2026-11-18')) v = 300;
    series.push([d.toISOString().slice(0, 10), Math.round(v)]);
  }
  const item = {keyword: 'ps5', searchVolume: 3600, competition: null, cpc: null, monthly: [{year: 2025, month: 12, volume: 4400}]};
  const fc = F.forecastMonth(series, item, {year: 2026, month: 12});
  assert.ok(fc.model.weekday[6] > 1.25, 'aprende que el sábado es fuerte');
  assert.ok(fc.model.quincena > 1.1 && fc.model.quincena < 1.3, 'aprende el efecto quincena');
  assert.deepEqual(fc.model.spikes.map(s => s.date), ['2026-11-18'], 'el pico único se excluye');
  assert.equal(fc.total, 4400, 'total: mismo mes del año pasado');
  assert.equal(fc.basis, 'mismo mes del año pasado');
  assert.equal(fc.days.length, 31);
  const sum = fc.days.reduce((s, d) => s + d.expected, 0);
  assert.ok(Math.abs(sum - 4400) <= 31);
  const sat = fc.days.find(d => d.day === 12), tue = fc.days.find(d => d.day === 8); // sábado 12 / martes 8 de diciembre de 2026
  assert.ok(sat.score > tue.score);
  assert.ok(['muy_fuerte', 'fuerte'].includes(sat.level));
  assert.ok(fc.days.find(d => d.day === 15).reasons.some(r => r.startsWith('Doble sueldo')));
  assert.ok(fc.backtest && fc.backtest.hits > fc.backtest.randomHits, 'la prueba de acierto supera al azar');
  assert.ok(['alta', 'media'].includes(fc.confidence));
  assert.deepEqual(F.forecastHistoryMonths({year: 2027, month: 1}, '2026-12-08').map(Daily.ymKeyOf), ['2026-11', '2026-08', '2026-01']);
  assert.equal(F.forecastMonths('2026-12-08').length, 4);
  assert.equal(F.forecastMonth([], item, {year: 2026, month: 12}).noData, true);
});

test('usuarios: el admin crea empleados con contraseña temporal; el empleado no gestiona usuarios', async () => {
  const {admin, client} = await withAdmin();
  const created = await admin.send('/api/users', {name: 'María Pérez', username: 'maria', role: 'member', password: 'temp-1234-abcd'});
  assert.equal(created.status, 200);
  assert.equal(created.data.user.mustChange, true);
  assert.equal((await admin.send('/api/users', {name: 'Otra', username: 'maria', password: 'temp-1234-abcd'})).status, 409);
  const maria = client();
  assert.equal((await maria.send('/api/login', {username: 'maria', password: 'temp-1234-abcd'})).status, 200);
  assert.equal((await maria.send('/api/volume', {keywords: ['ps5']})).status, 403, 'debe cambiar la contraseña temporal');
  assert.equal((await maria.send('/api/password', {current: 'mal', next: 'nueva clave 2026'})).status, 400);
  assert.equal((await maria.send('/api/password', {current: 'temp-1234-abcd', next: 'nueva clave 2026'})).status, 200);
  assert.equal((await maria.send('/api/volume', {keywords: ['ps5']})).status, 200);
  assert.equal((await maria.send('/api/users')).status, 403);
  assert.equal((await maria.send('/api/users', {name: 'Hack', username: 'hack', role: 'admin', password: 'clave segura 2026'})).status, 403);
  const id = created.data.user.id;
  assert.equal((await admin.send('/api/users/' + id, {active: false})).status, 200);
  assert.equal((await maria.send('/api/session')).data.user, null, 'al desactivarla se cierran sus sesiones');
  assert.equal((await maria.send('/api/login', {username: 'maria', password: 'nueva clave 2026'})).status, 401);
  const me = (await admin.send('/api/session')).data.user.id;
  assert.equal((await admin.send('/api/users/' + me, {active: false})).status, 400, 'el admin no puede desactivarse a sí mismo');
  assert.equal((await admin.send('/api/users/' + me, {role: 'member'})).status, 400);
});
