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
    data.push({date_from: date, date_to: date, timestamp: t / 1000, missing_data: false, values: keywords.map((_, i) => value(d, i))});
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

test('por días: meses elegibles y rango a consultar (con calibración si falta el total del mes)', () => {
  const ads = [item('ps5', [[2025, 11, 2900], [2026, 9, 3600], [2026, 10, 3600]])];
  const months = Daily.dailyMonths(ads, '2026-12-08');
  assert.deepEqual(months[0], {year: 2026, month: 12}, 'el mes en curso aparece');
  assert.deepEqual(months.at(-1), {year: 2025, month: 11});
  assert.deepEqual(Daily.dailyMonths(ads, '2026-12-01')[0], {year: 2026, month: 11}, 'el día 1 aún no hay un día completo');
  assert.deepEqual(Daily.dailyWindow(ads, {year: 2026, month: 10}, '2026-12-08'), {from: '2026-10-01', to: '2026-10-31', calibration: {year: 2026, month: 10}});
  assert.deepEqual(Daily.dailyWindow(ads, {year: 2026, month: 12}, '2026-12-08'), {from: '2026-10-01', to: '2026-12-07', calibration: {year: 2026, month: 10}}, 'mes en curso: hasta ayer y calibrado con octubre');
  assert.equal(Daily.dailyWindow([item('x', [])], {year: 2026, month: 12}, '2026-12-08').calibration, null);
  assert.equal(Daily.validDailyRange('2026-10-01', '2026-12-07', '2026-12-08').from, '2026-10-01');
  assert.throws(() => Daily.validDailyRange('2026-12-01', '2026-12-09', '2026-12-08'), /futuros/);
  assert.throws(() => Daily.validDailyRange('2026-02-30', '2026-03-01', '2026-12-08'), /inválidas/);
  assert.throws(() => Daily.validDailyRange('2026-01-01', '2026-12-01', '2026-12-08'), /100 días/);
  assert.throws(() => Daily.validDailyRange('2024-01-01', '2024-02-01', '2026-12-08'), /antiguo/);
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
    if (url.includes('/google_trends/')) return new Response(JSON.stringify(trendsResponse(body[0].keywords, body[0].date_from, body[0].date_to)), {status: 200});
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

test('por días: el servidor consulta Google Trends una vez y guarda los días cerrados un año', async () => {
  const {admin, calls, env, client} = await withAdmin();
  assert.equal((await client().send('/api/daily', {keywords: ['ps5'], from: '2026-10-01', to: '2026-10-31'})).status, 401);
  const today = Daily.todayRD(), past = new Date(Date.parse(today) - 60 * 86400000).toISOString().slice(0, 10);
  const from = past.slice(0, 8) + '01';
  let r = await admin.send('/api/daily', {keywords: ['PS5', 'xbox'], from, to: past});
  assert.equal(r.status, 200);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].url.endsWith('/keywords_data/google_trends/explore/live'));
  assert.deepEqual(calls[0].body, [{location_code: 2214, keywords: ['ps5', 'xbox'], date_from: from, date_to: past, type: 'web', item_types: ['google_trends_graph']}]);
  assert.equal(r.data.days[0].date, from);
  assert.equal(r.data.cost, 0.009);
  assert.equal(r.data.spentToday, 0.009);
  r = await admin.send('/api/daily', {keywords: ['ps5', 'xbox'], from, to: past});
  assert.equal(calls.length, 1, 'repetida: sale de la caché');
  assert.equal(r.data.cached, true);
  const ttl = async kw => ((await env.DB.prepare("SELECT expires_at FROM demand_cache WHERE kind = 'day' AND keyword LIKE ?").bind('%' + kw).first()).expires_at - Date.now()) / 86400000;
  assert.ok((await ttl('ps5|xbox')) > 364, 'días cerrados: un año');
  const yesterday = new Date(Date.parse(today) - 86400000).toISOString().slice(0, 10);
  await admin.send('/api/daily', {keywords: ['monitor'], from: new Date(Date.parse(today) - 20 * 86400000).toISOString().slice(0, 10), to: yesterday});
  assert.ok((await ttl('monitor')) <= 1, 'días recientes: se refrescan cada día');
  assert.equal((await admin.send('/api/daily', {keywords: Array.from({length: 6}, (_, i) => 'p ' + i), from, to: past})).status, 400);
  assert.equal((await admin.send('/api/daily', {keywords: ['ps5'], from: today, to: '2999-01-01'})).status, 400);
  assert.equal((await admin.send('/api/daily', {keywords: ['ps5'], from: 'ayer', to: past})).status, 400);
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
