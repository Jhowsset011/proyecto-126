// Base de datos D1: usuarios, sesiones, historial, caché de DataForSEO y gasto diario.
// El esquema se crea solo (CREATE TABLE IF NOT EXISTS), sin comandos de migración.
import type {DemandItem} from '../../lib/demand';

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE, name TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('admin','member')), password_hash TEXT NOT NULL, salt TEXT NOT NULL, iterations INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1, must_change INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, last_login TEXT)`,
  `CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id)`,
  `CREATE TABLE IF NOT EXISTS login_attempts (key TEXT PRIMARY KEY, count INTEGER NOT NULL, window_start INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS demand_cache (kind TEXT NOT NULL, keyword TEXT NOT NULL, data TEXT NOT NULL, expires_at INTEGER NOT NULL, PRIMARY KEY (kind, keyword))`,
  `CREATE TABLE IF NOT EXISTS spend (day TEXT PRIMARY KEY, amount REAL NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS searches (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id), keywords TEXT NOT NULL, compare INTEGER NOT NULL, items TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS searches_created ON searches(created_at)`,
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

const CACHE_TTL_MS = 7 * 24 * 3600 * 1000;

export async function cacheGet<T>(db: D1Database, kind: string, keyword: string): Promise<T | null> {
  const row = await db.prepare('SELECT data FROM demand_cache WHERE kind = ? AND keyword = ? AND expires_at > ?').bind(kind, keyword, Date.now()).first<{data: string}>();
  return row ? (JSON.parse(row.data) as T) : null;
}

export async function cachePut(db: D1Database, kind: string, entries: [string, unknown][]) {
  if (!entries.length) return;
  const exp = Date.now() + CACHE_TTL_MS;
  await db.batch(entries.map(([k, v]) => db.prepare('INSERT INTO demand_cache (kind, keyword, data, expires_at) VALUES (?, ?, ?, ?) ON CONFLICT (kind, keyword) DO UPDATE SET data = excluded.data, expires_at = excluded.expires_at').bind(kind, k, JSON.stringify(v), exp)));
}

const today = () => new Date().toISOString().slice(0, 10);
export async function spentToday(db: D1Database): Promise<number> {
  return (await db.prepare('SELECT amount FROM spend WHERE day = ?').bind(today()).first<{amount: number}>())?.amount ?? 0;
}
export async function addSpend(db: D1Database, cost: number) {
  if (cost > 0) await db.prepare('INSERT INTO spend (day, amount) VALUES (?, ?) ON CONFLICT (day) DO UPDATE SET amount = amount + excluded.amount').bind(today(), cost).run();
}

export async function saveSearch(db: D1Database, userId: number, keywords: string[], compare: boolean, items: DemandItem[]) {
  await db.prepare('INSERT INTO searches (user_id, keywords, compare, items, created_at) VALUES (?, ?, ?, ?, ?)').bind(userId, JSON.stringify(keywords), compare ? 1 : 0, JSON.stringify(items), new Date().toISOString()).run();
}

export async function listSearches(db: D1Database, offset: number, limit = 20) {
  const {results} = await db.prepare('SELECT s.id, s.keywords, s.compare, s.items, s.created_at, u.name AS user_name FROM searches s JOIN users u ON u.id = s.user_id ORDER BY s.id DESC LIMIT ? OFFSET ?').bind(limit, offset).all<{id: number; keywords: string; compare: number; items: string; created_at: string; user_name: string}>();
  const total = (await db.prepare('SELECT COUNT(*) AS n FROM searches').first<{n: number}>())?.n ?? 0;
  return {total, items: results.map(r => ({id: r.id, keywords: JSON.parse(r.keywords) as string[], compare: !!r.compare, items: JSON.parse(r.items) as DemandItem[], createdAt: r.created_at, userName: r.user_name}))};
}
