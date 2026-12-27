/**
 * Client-side admin session store kept strictly in JavaScript memory.
 * Tokens are never persisted to localStorage or sessionStorage.
 */

let adminToken: string | null = null;

export function getAdminToken(): string | null {
  return adminToken;
}

export function setAdminToken(token: string | null): void {
  adminToken = token && token.trim() ? token.trim() : null;
}

export function clearAdminToken(): void {
  adminToken = null;
}

export async function adminFetch(
  input: string,
  init: RequestInit = {},
): Promise<Response> {
  if (!adminToken) {
    throw new Error('Sesi admin belum aktif. Silakan masuk sebagai admin terlebih dahulu.');
  }
  const headers = new Headers(init.headers || {});
  headers.set('Authorization', `Bearer ${adminToken}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}
