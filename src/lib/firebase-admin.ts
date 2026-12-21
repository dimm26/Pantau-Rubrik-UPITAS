import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface VerifiedFirebaseToken {
  uid: string;
  email?: string;
  name?: string;
  picture?: string;
  email_verified?: boolean;
  iss: string;
  aud: string;
  sub: string;
  iat: number;
  exp: number;
  auth_time?: number;
}

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: Record<string, string> | null = null;
let cachedCertsExpiresAt = 0;

function readAppletProjectId(): string | undefined {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return undefined;
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: string };
    return raw.projectId;
  } catch {
    return undefined;
  }
}

export function getFirebaseProjectId(): string {
  const fromServiceAccount = process.env['FIREBASE_SERVICE_ACCOUNT_JSON'];
  if (fromServiceAccount) {
    try {
      const parsed = JSON.parse(fromServiceAccount) as { project_id?: string };
      if (parsed.project_id) return parsed.project_id;
    } catch {
      // Ignore malformed JSON and fall back below
    }
  }
  const projectId =
    process.env['FIREBASE_PROJECT_ID'] ||
    process.env['VITE_FIREBASE_PROJECT_ID'] ||
    readAppletProjectId();
  if (!projectId) {
    throw new Error('Firebase projectId tidak ditemukan. Atur FIREBASE_PROJECT_ID di Environment Variables.');
  }
  return projectId;
}

function parseMaxAgeSeconds(cacheControl: string | null): number {
  if (!cacheControl) return 3600;
  const match = cacheControl.match(/max-age=(\d+)/i);
  const seconds = match ? Number(match[1]) : 3600;
  return Number.isFinite(seconds) && seconds > 60 ? seconds : 3600;
}

async function fetchGooglePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && cachedCerts && now < cachedCertsExpiresAt) {
    return cachedCerts;
  }

  const res = await fetch(GOOGLE_CERTS_URL);
  if (!res.ok) {
    throw new Error(`Gagal memuat sertifikat publik Google (HTTP ${res.status}).`);
  }
  const certs = (await res.json()) as Record<string, string>;
  const maxAgeSec = parseMaxAgeSeconds(res.headers.get('cache-control'));
  cachedCerts = certs;
  cachedCertsExpiresAt = now + maxAgeSec * 1000;
  return certs;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const json = Buffer.from(padded + '='.repeat(padLen), 'base64').toString('utf8');
  return JSON.parse(json) as T;
}

function decodeBase64UrlBuffer(segment: string): Buffer {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

/**
 * Verifies a Firebase ID token strictly per Google's public JWT verification spec
 * using Node's built-in node:crypto and Google's rotating X.509 certificates.
 * Avoids firebase-admin -> jwks-rsa -> jose ERR_REQUIRE_ESM crash on Vercel Node.js runtimes.
 */
export async function verifyFirebaseIdToken(
  token: string,
  options?: {
    projectId?: string;
    certsOverride?: Record<string, string>;
    nowSeconds?: number;
  },
): Promise<VerifiedFirebaseToken> {
  if (!token || typeof token !== 'string') {
    throw new Error('Token autentikasi tidak valid.');
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Format token autentikasi tidak valid.');
  }
  const [headerB64, payloadB64, signatureB64] = parts;

  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
  if (header.alg !== 'RS256') {
    throw new Error('Algoritma token tidak didukung.');
  }
  if (!header.kid || typeof header.kid !== 'string') {
    throw new Error('Header kid pada token tidak ditemukan.');
  }

  const payload = decodeBase64UrlJson<Record<string, unknown>>(payloadB64);
  const projectId = options?.projectId || getFirebaseProjectId();
  const nowSec = options?.nowSeconds ?? Math.floor(Date.now() / 1000);
  const clockSkewSec = 300;

  const exp = typeof payload['exp'] === 'number' ? payload['exp'] : NaN;
  const iat = typeof payload['iat'] === 'number' ? payload['iat'] : NaN;
  const authTime = typeof payload['auth_time'] === 'number' ? payload['auth_time'] : undefined;
  const aud = typeof payload['aud'] === 'string' ? payload['aud'] : '';
  const iss = typeof payload['iss'] === 'string' ? payload['iss'] : '';
  const sub = typeof payload['sub'] === 'string' ? payload['sub'] : '';

  if (!Number.isFinite(exp) || exp + clockSkewSec <= nowSec) {
    throw new Error('Sesi token telah kedaluwarsa.');
  }
  if (!Number.isFinite(iat) || iat - clockSkewSec > nowSec) {
    throw new Error('Waktu penerbitan token tidak valid.');
  }
  if (authTime !== undefined && authTime - clockSkewSec > nowSec) {
    throw new Error('Waktu autentikasi token tidak valid.');
  }
  if (aud !== projectId) {
    throw new Error('Audience token tidak cocok dengan proyek Firebase.');
  }
  if (iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Issuer token tidak valid.');
  }
  if (!sub || sub.length > 128) {
    throw new Error('Subject (UID) token tidak valid.');
  }

  let certPem: string | undefined;
  if (options?.certsOverride) {
    certPem = options.certsOverride[header.kid];
  } else {
    let certs = await fetchGooglePublicCerts(false);
    certPem = certs[header.kid];
    if (!certPem) {
      certs = await fetchGooglePublicCerts(true);
      certPem = certs[header.kid];
    }
  }

  if (!certPem) {
    throw new Error('Kunci publik Google untuk token ini tidak ditemukan.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signature = decodeBase64UrlBuffer(signatureB64);
  if (!verifier.verify(certPem, signature)) {
    throw new Error('Tanda tangan kriptografi token tidak valid.');
  }

  return {
    uid: sub,
    sub,
    aud,
    iss,
    iat,
    exp,
    auth_time: authTime,
    email: typeof payload['email'] === 'string' ? payload['email'] : undefined,
    name: typeof payload['name'] === 'string' ? payload['name'] : undefined,
    picture: typeof payload['picture'] === 'string' ? payload['picture'] : undefined,
    email_verified:
      typeof payload['email_verified'] === 'boolean' ? payload['email_verified'] : undefined,
  };
}
