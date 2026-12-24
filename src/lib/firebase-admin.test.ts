import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { verifyFirebaseIdToken } from './firebase-admin.ts';

function toBase64Url(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
});
const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
const kid = 'test-key-1';
const projectId = 'pantau-test-proj';
const now = 1_700_000_000;

function signJwt(header: Record<string, unknown>, payload: Record<string, unknown>, key = privateKey) {
  const h = toBase64Url(JSON.stringify(header));
  const p = toBase64Url(JSON.stringify(payload));
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${h}.${p}`);
  signer.end();
  const sig = toBase64Url(signer.sign(key));
  return `${h}.${p}.${sig}`;
}

test('accepts a valid RS256 Firebase ID token', async () => {
  const token = signJwt(
    { alg: 'RS256', kid },
    {
      aud: projectId,
      iss: `https://securetoken.google.com/${projectId}`,
      sub: 'user-uid-123',
      email: 'n17131989@gmail.com',
      name: 'Admin UPI',
      email_verified: true,
      iat: now - 10,
      exp: now + 3600,
      auth_time: now - 10,
    },
  );
  const decoded = await verifyFirebaseIdToken(token, {
    projectId,
    certsOverride: { [kid]: publicPem },
    nowSeconds: now,
  });
  assert.equal(decoded.uid, 'user-uid-123');
  assert.equal(decoded.email, 'n17131989@gmail.com');
  assert.equal(decoded.name, 'Admin UPI');
});

test('rejects expired token', async () => {
  const token = signJwt(
    { alg: 'RS256', kid },
    {
      aud: projectId,
      iss: `https://securetoken.google.com/${projectId}`,
      sub: 'user-uid-123',
      iat: now - 7200,
      exp: now - 1000,
    },
  );
  await assert.rejects(() =>
    verifyFirebaseIdToken(token, {
      projectId,
      certsOverride: { [kid]: publicPem },
      nowSeconds: now,
    }),
  );
});

test('rejects wrong audience and issuer', async () => {
  const token = signJwt(
    { alg: 'RS256', kid },
    {
      aud: 'other-project',
      iss: 'https://securetoken.google.com/other-project',
      sub: 'user-uid-123',
      iat: now - 10,
      exp: now + 3600,
    },
  );
  await assert.rejects(() =>
    verifyFirebaseIdToken(token, {
      projectId,
      certsOverride: { [kid]: publicPem },
      nowSeconds: now,
    }),
  );
});

test('rejects tampered signature', async () => {
  const token = signJwt(
    { alg: 'RS256', kid },
    {
      aud: projectId,
      iss: `https://securetoken.google.com/${projectId}`,
      sub: 'user-uid-123',
      iat: now - 10,
      exp: now + 3600,
    },
  );
  const [h, , sig] = token.split('.');
  const fakePayload = toBase64Url(
    JSON.stringify({
      aud: projectId,
      iss: `https://securetoken.google.com/${projectId}`,
      sub: 'admin-uid-evil',
      iat: now - 10,
      exp: now + 3600,
    }),
  );
  await assert.rejects(() =>
    verifyFirebaseIdToken(`${h}.${fakePayload}.${sig}`, {
      projectId,
      certsOverride: { [kid]: publicPem },
      nowSeconds: now,
    }),
  );
});

test('rejects non-RS256 alg', async () => {
  const h = toBase64Url(JSON.stringify({ alg: 'none', kid }));
  const p = toBase64Url(
    JSON.stringify({
      aud: projectId,
      iss: `https://securetoken.google.com/${projectId}`,
      sub: 'user-uid-123',
      iat: now - 10,
      exp: now + 3600,
    }),
  );
  await assert.rejects(() =>
    verifyFirebaseIdToken(`${h}.${p}.`, {
      projectId,
      certsOverride: { [kid]: publicPem },
      nowSeconds: now,
    }),
  );
});
