import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {NextFunction, Request, Response} from 'express';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const AUTH_FILE = path.join(DATA_DIR, 'admin-auth.json');
const SECRET_FILE = path.join(DATA_DIR, 'admin-session-secret.key');
export const ADMIN_COOKIE_NAME = 'eilin_admin_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

interface StoredAdminCredential {
  username: string;
  salt: string;
  hash: string;
  updatedAt: number;
}

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, {recursive: true, mode: 0o700});
  }
}

function getSessionSecret(): string {
  const envSecret = (process.env.EILIN_SESSION_SECRET || '').trim();
  if (envSecret.length >= 16) return envSecret;

  ensureDataDir();
  if (fs.existsSync(SECRET_FILE)) {
    const existing = fs.readFileSync(SECRET_FILE, 'utf8').trim();
    if (existing.length >= 32) return existing;
  }
  const generated = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(SECRET_FILE, generated, {encoding: 'utf8', mode: 0o600});
  return generated;
}

function readStoredCredential(): StoredAdminCredential | null {
  try {
    if (!fs.existsSync(AUTH_FILE)) return null;
    const raw = fs.readFileSync(AUTH_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredAdminCredential>;
    if (parsed.username && parsed.salt && parsed.hash) {
      return parsed as StoredAdminCredential;
    }
    return null;
  } catch {
    return null;
  }
}

function saveStoredCredential(username: string, password: string) {
  ensureDataDir();
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  const record: StoredAdminCredential = {
    username: username.trim(),
    salt,
    hash,
    updatedAt: Date.now(),
  };
  const tmpPath = `${AUTH_FILE}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(record, null, 2), {encoding: 'utf8', mode: 0o600});
  fs.renameSync(tmpPath, AUTH_FILE);
}

function hasEnvCredentials(): boolean {
  return Boolean((process.env.EILIN_ADMIN_USER || '').trim() && (process.env.EILIN_ADMIN_PASS || '').trim());
}

export function isAdminSetupNeeded(): boolean {
  if (hasEnvCredentials()) return false;
  return readStoredCredential() === null;
}

function safeEqualStrings(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hb = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(ha, hb);
}

export function verifyAdminCredentials(username: string, password: string): boolean {
  const cleanUser = username.trim();
  const cleanPass = password;
  if (!cleanUser || !cleanPass) return false;

  const envUser = (process.env.EILIN_ADMIN_USER || '').trim();
  const envPass = process.env.EILIN_ADMIN_PASS || '';
  if (envUser && envPass) {
    return safeEqualStrings(cleanUser, envUser) && safeEqualStrings(cleanPass, envPass);
  }

  const stored = readStoredCredential();
  if (!stored) return false;
  if (!safeEqualStrings(cleanUser, stored.username)) return false;
  const derived = crypto.scryptSync(cleanPass, stored.salt, 64);
  const storedBuf = Buffer.from(stored.hash, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function setupInitialAdmin(username: string, password: string): {ok: boolean; error?: string} {
  if (!isAdminSetupNeeded()) {
    return {ok: false, error: 'تم إعداد حساب الإدارة مسبقاً'};
  }
  const cleanUser = username.trim();
  if (cleanUser.length < 3 || password.length < 4) {
    return {ok: false, error: 'اسم المستخدم وكلمة المرور قصيران جداً'};
  }
  saveStoredCredential(cleanUser, password);
  return {ok: true};
}

export function updateAdminCredentials(
  currentPassword: string,
  newUsername: string,
  newPassword: string,
  activeUsername: string,
): {ok: boolean; error?: string} {
  if (hasEnvCredentials()) {
    return {ok: false, error: 'بيانات الدخول مضبوطة عبر متغيرات البيئة (Secrets)'};
  }
  if (!verifyAdminCredentials(activeUsername, currentPassword)) {
    return {ok: false, error: 'كلمة المرور الحالية غير صحيحة'};
  }
  const cleanUser = newUsername.trim();
  if (cleanUser.length < 3 || newPassword.length < 4) {
    return {ok: false, error: 'يرجى إدخال اسم مستخدم وكلمة مرور صالحة'};
  }
  saveStoredCredential(cleanUser, newPassword);
  return {ok: true};
}

export interface AdminSessionPayload {
  username: string;
  exp: number;
  nonce: string;
}

export function createSessionToken(username: string): string {
  const payload: AdminSessionPayload = {
    username,
    exp: Date.now() + SESSION_TTL_MS,
    nonce: crypto.randomBytes(12).toString('hex'),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token?: string | null): AdminSessionPayload | null {
  if (!token || !token.includes('.')) return null;
  const [encoded, providedSig] = token.split('.');
  if (!encoded || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  if (!safeEqualStrings(providedSig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as AdminSessionPayload;
    if (!parsed.username || typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookies(req: Request): Record<string, string> {
  const raw = req.headers.cookie || '';
  const out: Record<string, string> = {};
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) {
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
  }
  return out;
}

export function setAdminSessionCookie(res: Response, token: string, req: Request) {
  const isHttps = req.secure || req.get('x-forwarded-proto') === 'https';
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  const attrs = [
    `${ADMIN_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAge}`,
  ];
  if (isHttps) {
    attrs.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

export function clearAdminSessionCookie(res: Response, req: Request) {
  const isHttps = req.secure || req.get('x-forwarded-proto') === 'https';
  const attrs = [
    `${ADMIN_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (isHttps) {
    attrs.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

export function getAuthenticatedAdmin(req: Request): AdminSessionPayload | null {
  const cookies = parseCookies(req);
  return verifySessionToken(cookies[ADMIN_COOKIE_NAME]);
}

export function requireAdminAuth(req: Request, res: Response, next: NextFunction) {
  const session = getAuthenticatedAdmin(req);
  if (!session) {
    return res.status(401).json({ok: false, error: 'يلزم تسجيل الدخول كمدير أولاً'});
  }
  (req as Request & {adminSession?: AdminSessionPayload}).adminSession = session;
  next();
}
