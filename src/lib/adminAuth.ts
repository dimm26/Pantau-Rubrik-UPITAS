import crypto from 'node:crypto';

export const SYSTEM_ADMIN_UID = 'system:admin-credential';
export const SYSTEM_ADMIN_ENV_UID = 'system:admin-env';
export const SYSTEM_ADMIN_EMAIL = 'admin@pantaurubrik.local';
export const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 jam

const SCRYPT_KEY_LEN = 64;
const RATE_LIMIT_MAX_FAILS = 10;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000; // 10 menit
const USERNAME_PATTERN = /^[a-zA-Z0-9._-]{3,40}$/;

const fallbackSessionSecret = crypto.randomBytes(32);

function getSessionSecret(): Buffer {
  const raw = process.env.ADMIN_SESSION_SECRET?.trim();
  if (raw && raw.length >= 16) {
    return crypto.createHash('sha256').update(raw, 'utf8').digest();
  }
  return fallbackSessionSecret;
}

export interface StoredAdminCredential {
  v: 1;
  username: string;
  salt: string;
  hash: string;
}

export interface EnvAdminCredentials {
  username: string;
  password: string;
}

export interface AdminSessionPayload {
  typ: 'pantaurubrik-admin';
  u: string;
  exp: number;
}

export function getEnvAdminCredentials(): EnvAdminCredentials | null {
  const username = process.env.ADMIN_USERNAME?.trim() ?? '';
  const password = process.env.ADMIN_PASSWORD ?? '';
  if (!username || !password) return null;
  return { username, password };
}

export function validateAdminUsername(raw: string): string | null {
  const trimmed = raw.trim();
  if (!USERNAME_PATTERN.test(trimmed)) {
    return 'Username harus 3–40 karakter dan hanya boleh berisi huruf, angka, titik (.), garis bawah (_), atau tanda hubung (-).';
  }
  return null;
}

export function validateAdminPassword(raw: string): string | null {
  if (raw.length < 8) {
    return 'Password admin minimal 8 karakter.';
  }
  if (raw.length > 128) {
    return 'Password admin maksimal 128 karakter.';
  }
  return null;
}

export function hashAdminPassword(password: string, existingSalt?: string): { salt: string; hash: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, SCRYPT_KEY_LEN).toString('hex');
  return { salt, hash };
}

export function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    // Perform dummy comparison to reduce length-timing leakage
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyAdminPassword(password: string, salt: string, expectedHash: string): boolean {
  if (!password || !salt || !expectedHash) return false;
  try {
    const derived = crypto.scryptSync(password, salt, SCRYPT_KEY_LEN);
    const expected = Buffer.from(expectedHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function verifyEnvAdminCredentials(
  usernameInput: string,
  passwordInput: string,
  envCreds: EnvAdminCredentials,
): boolean {
  const uMatch = timingSafeStringEqual(
    usernameInput.trim().toLowerCase(),
    envCreds.username.trim().toLowerCase(),
  );
  // Compare scrypt hashes of both inputs using a deterministic per-call salt so password check is constant-time
  const callSalt = crypto.randomBytes(16).toString('hex');
  const derivedInput = crypto.scryptSync(passwordInput || '', callSalt, SCRYPT_KEY_LEN);
  const derivedExpected = crypto.scryptSync(envCreds.password, callSalt, SCRYPT_KEY_LEN);
  const pMatch = crypto.timingSafeEqual(derivedInput, derivedExpected);
  return uMatch && pMatch;
}

export function serializeStoredAdminCredential(
  username: string,
  salt: string,
  hash: string,
): string {
  const payload: StoredAdminCredential = {
    v: 1,
    username: username.trim(),
    salt,
    hash,
  };
  return JSON.stringify(payload);
}

export function parseStoredAdminCredential(raw: string | null | undefined): StoredAdminCredential | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredAdminCredential>;
    if (
      parsed.v === 1 &&
      typeof parsed.username === 'string' &&
      parsed.username.trim().length >= 3 &&
      typeof parsed.salt === 'string' &&
      /^[0-9a-f]{32,}$/i.test(parsed.salt) &&
      typeof parsed.hash === 'string' &&
      /^[0-9a-f]{128}$/i.test(parsed.hash)
    ) {
      return {
        v: 1,
        username: parsed.username.trim(),
        salt: parsed.salt,
        hash: parsed.hash,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function toBase64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function fromBase64Url(input: string): Buffer | null {
  if (!/^[A-Za-z0-9_-]+$/.test(input)) return null;
  const padLen = (4 - (input.length % 4)) % 4;
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  return Buffer.from(padded, 'base64');
}

function signPayload(payloadB64: string): string {
  return toBase64Url(
    crypto.createHmac('sha256', getSessionSecret()).update(payloadB64, 'utf8').digest(),
  );
}

export function signAdminSessionToken(
  username: string,
  nowMs: number = Date.now(),
  ttlMs: number = ADMIN_SESSION_TTL_MS,
): string {
  const payload: AdminSessionPayload = {
    typ: 'pantaurubrik-admin',
    u: username.trim(),
    exp: nowMs + ttlMs,
  };
  const payloadB64 = toBase64Url(JSON.stringify(payload));
  const sigB64 = signPayload(payloadB64);
  return `${payloadB64}.${sigB64}`;
}

export function verifyAdminSessionToken(
  token: string,
  nowMs: number = Date.now(),
): AdminSessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = signPayload(payloadB64);
  if (!timingSafeStringEqual(sigB64, expectedSig)) return null;

  const rawBuf = fromBase64Url(payloadB64);
  if (!rawBuf) return null;
  try {
    const payload = JSON.parse(rawBuf.toString('utf8')) as Partial<AdminSessionPayload>;
    if (
      payload.typ !== 'pantaurubrik-admin' ||
      typeof payload.u !== 'string' ||
      payload.u.trim().length < 1 ||
      typeof payload.exp !== 'number' ||
      !Number.isFinite(payload.exp) ||
      payload.exp <= nowMs
    ) {
      return null;
    }
    return {
      typ: 'pantaurubrik-admin',
      u: payload.u.trim(),
      exp: payload.exp,
    };
  } catch {
    return null;
  }
}

interface FailureBucket {
  count: number;
  resetAt: number;
}

const failureBuckets = new Map<string, FailureBucket>();

export function isAdminLoginRateLimited(key: string, nowMs: number = Date.now()): boolean {
  const bucket = failureBuckets.get(key);
  if (!bucket) return false;
  if (nowMs >= bucket.resetAt) {
    failureBuckets.delete(key);
    return false;
  }
  return bucket.count >= RATE_LIMIT_MAX_FAILS;
}

export function recordAdminLoginFailure(key: string, nowMs: number = Date.now()): void {
  const existing = failureBuckets.get(key);
  if (!existing || nowMs >= existing.resetAt) {
    failureBuckets.set(key, { count: 1, resetAt: nowMs + RATE_LIMIT_WINDOW_MS });
  } else {
    existing.count += 1;
  }
  // Keep map bounded in long-lived servers
  if (failureBuckets.size > 500) {
    for (const [k, v] of failureBuckets.entries()) {
      if (nowMs >= v.resetAt) failureBuckets.delete(k);
    }
  }
}

export function clearAdminLoginFailures(key: string): void {
  failureBuckets.delete(key);
}
