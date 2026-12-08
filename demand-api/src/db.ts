// Base de datos D1: usuarios, sesiones, historial, caché de DataForSEO y gasto diario.
// El esquema se crea solo (CREATE TABLE IF NOT EXISTS), sin comandos de migración.
import {CACHE_DAYS, type DemandItem, type SearchMode} from '../../lib/demand';

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE, name TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('admin','member')), password_hash TEXT NOT NULL, salt TEXT NOT NULL, iterations INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1, must_change INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, last_login TEXT)`,
  `CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id)`,
  `CREATE TABLE IF NOT EXISTS login_attempts (key TEXT PRIMARY KEY, count INTEGER NOT NULL, window_start INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS demand_cache (kind TEXT NOT NULL, keyword TEXT NOT NULL, data TEXT NOT NULL, expires_at INTEGER NOT NULL, PRIMARY KEY (kind, keyword))`,
  `CREATE TABLE IF NOT EXISTS spend (day TEXT PRIMARY KEY, amount REAL NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS searches (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id), keywords TEXT NOT NULL, compare INTEGER NOT NULL, items TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS searches_created ON searches(created_at)`,
  `CREATE TABLE IF NOT EXISTS daily_searches (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id), kind TEXT NOT NULL, keywords TEXT NOT NULL, month TEXT NOT NULL, created_at TEXT NOT NULL)`,
];

const ready = new WeakSet<D1Database>();
export async function ensureSchema(db: D1Database) {
  if (ready.has(db)) return;
  await db.batch(SCHEMA.map(sql => db.prepare(sql)));
  ready.add(db);
}

export type UserRow = {id: number; username: string; name: string; role: 'admin' | 'member'; password_hash: string; salt: string; iterations: number; active: number; must_change: number; created_at: string; last_login: string | null};
export type PublicUser = {id: number; username: string; name: string; role: 'admin' | 'member'; active: boolean; mustChange: boolean; createdAt: string; lastLogin: string | null};
export const publicUser = (u: UserRow): PublicUser => ({id: u.id, username: u.username, name: u.name, role: u.role, active: !!u.active, mustChange: !!u.must_change, createdAt: u.created_at, lastLogin: u.last_login});

const CACHE_TTL_MS = CACHE_DAYS * 24 * 3600 * 1000;

// Caché en bloque: una sola consulta SQL para toda la lista (el plan gratuito de D1 limita
// las consultas por petición, así que no se hace una por palabra).
export async function cacheGetMany<T>(db: D1Database, kind: string, keywords: string[]): Promise<Map<string, T>> {
  const out = new Map<string, T>();
  if (!keywords.length) return out;
  const {results} = await db.prepare('SELECT keyword, data FROM demand_cache WHERE kind = ?1 AND expires_at > ?2 AND keyword IN (SELECT value FROM json_each(?3))')
    .bind(kind, Date.now(), JSON.stringify(keywords)).all<{keyword: string; data: string}>();
  for (const r of results) out.set(r.keyword, JSON.parse(r.data) as T);
  return out;
}

export async function cacheGet<T>(db: D1Database, kind: string, keyword: string): Promise<T | null> {
  return (await cacheGetMany<T>(db, kind, [keyword])).get(keyword) ?? null;
}

export async function cachePut(db: D1Database, kind: string, entries: [string, unknown][], ttlMs = CACHE_TTL_MS) {
  if (!entries.length) return;
  const payload = JSON.stringify(entries.map(([k, v]) => ({k, d: JSON.stringify(v)})));
  await db.prepare(`INSERT INTO demand_cache (kind, keyword, data, expires_at)
    SELECT ?1, json_extract(value, '$.k'), json_extract(value, '$.d'), ?2 FROM json_each(?3) WHERE true
    ON CONFLICT (kind, keyword) DO UPDATE SET data = excluded.data, expires_at = excluded.expires_at`).bind(kind, Date.now() + ttlMs, payload).run();
}

const today = () => new Date().toISOString().slice(0, 10);
export async function spentToday(db: D1Database): Promise<number> {
  return (await db.prepare('SELECT amount FROM spend WHERE day = ?').bind(today()).first<{amount: number}>())?.amount ?? 0;
}
export async function addSpend(db: D1Database, cost: number) {
  if (cost > 0) await db.prepare('INSERT INTO spend (day, amount) VALUES (?, ?) ON CONFLICT (day) DO UPDATE SET amount = amount + excluded.amount').bind(today(), cost).run();
}

// Columna compare: 0 = un producto, 1 = comparar, 2 = lista.
const MODE_CODE: Record<SearchMode, number> = {uno: 0, comparar: 1, lista: 2};
const CODE_MODE: SearchMode[] = ['uno', 'comparar', 'lista'];

export async function saveSearch(db: D1Database, userId: number, keywords: string[], mode: SearchMode, items: DemandItem[]) {
  await db.prepare('INSERT INTO searches (user_id, keywords, compare, items, created_at) VALUES (?, ?, ?, ?, ?)').bind(userId, JSON.stringify(keywords), MODE_CODE[mode], JSON.stringify(items), new Date().toISOString()).run();
}

// Historial ligero: las listas grandes no se envían enteras; se abren con getSearch.
export async function listSearches(db: D1Database, offset: number, limit = 20) {
  const {results} = await db.prepare(`SELECT s.id, s.compare, s.created_at, u.name AS user_name, json_array_length(s.keywords) AS n,
      (SELECT json_group_array(value) FROM (SELECT value FROM json_each(s.keywords) LIMIT 5)) AS preview,
      CASE WHEN json_array_length(s.keywords) <= 5 THEN s.items END AS items
    FROM searches s JOIN users u ON u.id = s.user_id ORDER BY s.id DESC LIMIT ? OFFSET ?`).bind(limit, offset)
    .all<{id: number; compare: number; created_at: string; user_name: string; n: number; preview: string; items: string | null}>();
  const total = (await db.prepare('SELECT COUNT(*) AS n FROM searches').first<{n: number}>())?.n ?? 0;
  return {total, items: results.map(r => ({id: r.id, mode: CODE_MODE[r.compare] ?? 'uno', count: r.n, keywords: JSON.parse(r.preview) as string[], items: r.items ? (JSON.parse(r.items) as DemandItem[]) : null, createdAt: r.created_at, userName: r.user_name}))};
}

export async function getSearch(db: D1Database, id: number) {
  const r = await db.prepare('SELECT compare, items FROM searches WHERE id = ?').bind(id).first<{compare: number; items: string}>();
  return r ? {mode: CODE_MODE[r.compare] ?? 'uno', items: JSON.parse(r.items) as DemandItem[]} : null;
}

// Historial de «Demanda por días» y «Calendario de pronóstico» (se reabre gratis: los datos están en caché).
export type DailyKind = 'dias' | 'pronostico';
export async function saveDailySearch(db: D1Database, userId: number, kind: DailyKind, keywords: string[], month: string) {
  await db.prepare('INSERT INTO daily_searches (user_id, kind, keywords, month, created_at) VALUES (?, ?, ?, ?, ?)').bind(userId, kind, JSON.stringify(keywords), month, new Date().toISOString()).run();
}
export async function listDailySearches(db: D1Database, kind: DailyKind, limit = 15) {
  const {results} = await db.prepare('SELECT d.id, d.keywords, d.month, d.created_at, u.name AS user_name FROM daily_searches d JOIN users u ON u.id = d.user_id WHERE d.kind = ? ORDER BY d.id DESC LIMIT ?')
    .bind(kind, limit).all<{id: number; keywords: string; month: string; created_at: string; user_name: string}>();
  return {items: results.map(r => ({id: r.id, keywords: JSON.parse(r.keywords) as string[], month: r.month, createdAt: r.created_at, userName: r.user_name}))};
}
