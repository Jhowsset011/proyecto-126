import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {build} from 'esbuild';

async function load(entry) {
  const out = await build({entryPoints: [new URL(entry, import.meta.url).pathname], bundle: true, format: 'esm', platform: 'neutral', write: false, logLevel: 'silent'});
  return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
}
const D = await load('../lib/demand.ts');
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

test('errores de DataForSEO se informan en español', () => {
  assert.throws(() => D.parseDataForSeo({status_code: 40100, status_message: 'Unauthorized'}), /DataForSEO respondió con error/);
  assert.throws(() => D.parseDataForSeo({status_code: 20000, tasks: [{status_code: 40501, status_message: 'Invalid Field', cost: 0}]}), /no pudo completar/);
});

// ---- Servidor (Cloudflare Worker) con KV y fetch simulados ----
const ORIGIN = 'https://jhowsset011.github.io';
function setup({budget = '1'} = {}) {
  const store = new Map();
  const kv = {
    get: async (k, type) => (store.has(k) ? (type === 'json' ? JSON.parse(store.get(k)) : store.get(k)) : null),
    put: async (k, v) => void store.set(k, v),
  };
  const env = {DEMAND_CACHE: kv, DATAFORSEO_LOGIN: 'login', DATAFORSEO_PASSWORD: 'secret', ACCESS_CODE: 'clave-123', DAILY_BUDGET_USD: budget, ALLOWED_ORIGINS: ORIGIN};
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({url, body: JSON.parse(init.body), auth: init.headers.Authorization});
    return new Response(JSON.stringify(fixture), {status: 200});
  };
  const send = (path, body, {code = 'clave-123', origin = ORIGIN} = {}) =>
    worker.fetch(new Request('https://api.example' + path, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-Access-Code': code, Origin: origin}, body: JSON.stringify(body)}), env);
  return {env, store, calls, send};
}

test('servidor: consulta, cachea y no vuelve a pagar', async () => {
  const {calls, send, store} = setup();
  let res = await send('/api/volume', {keywords: ['PS5', 'impresora epson', 'producto inexistente']});
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  let data = await res.json();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].body, [{location_code: 2214, keywords: ['ps5', 'impresora epson', 'producto inexistente']}]);
  assert.equal(calls[0].auth, 'Basic ' + btoa('login:secret'));
  assert.equal(data.items[0].searchVolume, 3600);
  assert.equal(data.items[2].searchVolume, null);
  assert.equal(data.spentToday, 0.09);
  res = await send('/api/volume', {keywords: ['ps5', 'producto inexistente']});
  data = await res.json();
  assert.equal(calls.length, 1, 'la segunda consulta sale de la caché');
  assert.ok(data.items.every(i => i.cached));
  assert.ok([...store.keys()].some(k => k.startsWith('spend:')));
});

test('servidor: código de acceso, origen y límite diario', async () => {
  const {send, calls} = setup({budget: '0.05'});
  assert.equal((await send('/api/volume', {keywords: ['ps5']}, {code: 'mal'})).status, 401);
  assert.equal((await send('/api/volume', {keywords: ['ps5']}, {origin: 'https://otro.com'})).status, 403);
  assert.equal((await send('/api/volume', {keywords: ['ps5']})).status, 200); // gasta 0,09 y supera el límite de 0,05
  const blocked = await send('/api/volume', {keywords: ['monitor aoc']});
  assert.equal(blocked.status, 429);
  assert.match((await blocked.json()).error, /límite de gasto diario/);
  assert.equal(calls.length, 1);
  assert.equal((await send('/api/volume', {keywords: []})).status, 400);
});

test('servidor: variantes ordenadas por volumen y limitadas', async () => {
  const {send, calls} = setup();
  const data = await (await send('/api/related', {keyword: 'Impresora'})).json();
  assert.equal(calls[0].url.endsWith('/keywords_for_keywords/live'), true);
  assert.equal(data.items[0].keyword, 'ps5');
  assert.ok(data.items.length <= 30);
  assert.ok(data.items.every((x, i, a) => i === 0 || (a[i - 1].searchVolume ?? -1) >= (x.searchVolume ?? -1)));
});
