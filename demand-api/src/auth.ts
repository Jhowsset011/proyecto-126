// Contraseñas (PBKDF2-SHA256 con sal), sesiones con cookie HttpOnly y límite de intentos de login.
import type {UserRow} from './db';

export const SESSION_COOKIE = 'kr_session';
export const SESSION_DAYS = 7;
// Workers admite como máximo 100.000 iteraciones de PBKDF2. Se usan menos para no superar el
// límite de CPU del plan gratuito; el límite de intentos compensa el ataque por fuerza bruta.
export const PBKDF2_ITERATIONS = 60000;
const MAX_ATTEMPTS = 5;
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;

const enc = new TextEncoder();
const hex = (buf: ArrayBuffer | Uint8Array) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const fromHex = (s: string) => new Uint8Array((s.match(/../g) ?? []).map(h => parseInt(h, 16)));
export const randomHex = (bytes: number) => hex(crypto.getRandomValues(new Uint8Array(bytes)));
export const sha256 = async (s: string) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));

export function sameSecret(a: string, b: string): boolean {
  const x = enc.encode(a), y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export async function hashPassword(password: string, salt = randomHex(16), iterations = PBKDF2_ITERATIONS) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(salt), iterations}, key, 256);
  return {hash: hex(bits), salt, iterations};
}

export async function verifyPassword(password: string, user: Pick<UserRow, 'password_hash' | 'salt' | 'iterations'>) {
  const {hash} = await hashPassword(password, user.salt, user.iterations);
  return sameSecret(hash, user.password_hash);
}

export function validatePassword(p: unknown): string {
  if (typeof p !== 'string' || p.length < 10) throw new Error('La contraseña debe tener al menos 10 caracteres.');
  if (p.length > 128) throw new Error('La contraseña es demasiado larga.');
  if (!/[A-Za-zÁÉÍÓÚÑáéíóúñ]/.test(p) || !/\d/.test(p)) throw new Error('La contraseña debe combinar letras y números.');
  return p;
}

export function validateUsername(u: unknown): string {
  const s = String(u ?? '').trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,32}$/.test(s)) throw new Error('El usuario debe tener de 3 a 32 caracteres: letras, números, punto, guion o guion bajo.');
  return s;
}

export function validateName(n: unknown): string {
  const s = String(n ?? '').trim().replace(/\s+/g, ' ');
  if (s.length < 2 || s.length > 60) throw new Error('El nombre debe tener entre 2 y 60 caracteres.');
  return s;
}

export function readCookie(request: Request, name: string): string | null {
  for (const part of (request.headers.get('Cookie') ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=') || null;
  }
  return null;
}

export const sessionCookie = (token: string, maxAge = SESSION_DAYS * 86400) => `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;

export async function createSession(db: D1Database, userId: number) {
  const token = randomHex(32), now = Date.now();
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now),
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)').bind(await sha256(token), userId, now + SESSION_DAYS * 86400 * 1000, now),
  ]);
  return token;
}

export async function sessionUser(db: D1Database, request: Request): Promise<{user: UserRow; tokenHash: string} | null> {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const tokenHash = await sha256(token);
  const user = await db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1').bind(tokenHash, Date.now()).first<UserRow>();
  return user ? {user, tokenHash} : null;
}

// Devuelve true si la clave (usuario o IP) superó los intentos permitidos en la ventana actual.
export async function tooManyAttempts(db: D1Database, keys: string[]): Promise<boolean> {
  const now = Date.now();
  for (const key of keys) {
    const row = await db.prepare('SELECT count, window_start FROM login_attempts WHERE key = ?').bind(key).first<{count: number; window_start: number}>();
    if (row && now - row.window_start < ATTEMPT_WINDOW_MS && row.count >= MAX_ATTEMPTS) return true;
  }
  return false;
}

export async function recordFailure(db: D1Database, keys: string[]) {
  const now = Date.now();
  await db.batch(keys.map(key => db.prepare(`INSERT INTO login_attempts (key, count, window_start) VALUES (?1, 1, ?2)
    ON CONFLICT (key) DO UPDATE SET count = CASE WHEN ?2 - window_start >= ?3 THEN 1 ELSE count + 1 END,
    window_start = CASE WHEN ?2 - window_start >= ?3 THEN ?2 ELSE window_start END`).bind(key, now, ATTEMPT_WINDOW_MS)));
}

export async function clearFailures(db: D1Database, keys: string[]) {
  await db.batch(keys.map(key => db.prepare('DELETE FROM login_attempts WHERE key = ?').bind(key)));
}
