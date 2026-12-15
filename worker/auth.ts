// Password hashing (PBKDF2-SHA256) and KV-backed sessions.

const ITERATIONS = 100_000; // Workers' maximum for PBKDF2
const SESSION_TTL = 60 * 60 * 24 * 7; // 7 days
export const SESSION_COOKIE = 'hm_session';

const enc = new TextEncoder();

const b64 = (buf: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(buf instanceof Uint8Array ? buf : new Uint8Array(buf))));
const unb64 = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

async function derive(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const bits = await derive(password, salt, ITERATIONS);
  return `pbkdf2$${ITERATIONS}$${b64(salt)}$${b64(bits)}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, iter, salt, hash] = stored.split('$');
  if (scheme !== 'pbkdf2' || !iter || !salt || !hash) return false;
  const bits = new Uint8Array(await derive(password, unb64(salt), Number(iter)));
  const expected = unb64(hash);
  if (bits.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < bits.length; i++) diff |= bits[i] ^ expected[i];
  return diff === 0;
}

export async function sha256(s: string) {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
}

export function randomToken() {
  return b64(crypto.getRandomValues(new Uint8Array(32))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function tempPassword(len = 12) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return [...bytes].map((b) => alphabet[b % alphabet.length]).join('');
}

export function passwordProblem(pw: unknown): string | null {
  if (typeof pw !== 'string' || pw.length < 10) return 'Password must be at least 10 characters.';
  if (pw.length > 200) return 'Password is too long.';
  return null;
}

export interface Session {
  userId: number;
  // Fingerprint of the password hash at login: a password change or reset ends old sessions.
  pwf: string;
}

export async function createSession(kv: KVNamespace, userId: number, passwordHash: string) {
  const token = randomToken();
  const session: Session = { userId, pwf: (await sha256(passwordHash)).slice(0, 16) };
  await kv.put(`s:${await sha256(token)}`, JSON.stringify(session), { expirationTtl: SESSION_TTL });
  return token;
}

export async function readSession(kv: KVNamespace, token: string) {
  return kv.get<Session>(`s:${await sha256(token)}`, 'json');
}

export async function deleteSession(kv: KVNamespace, token: string) {
  await kv.delete(`s:${await sha256(token)}`);
}

export async function sessionMatches(s: Session, passwordHash: string) {
  return s.pwf === (await sha256(passwordHash)).slice(0, 16);
}

export const cookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: 'Lax' as const,
  path: '/',
  maxAge: SESSION_TTL,
};
