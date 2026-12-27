import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearAdminLoginFailures,
  hashAdminPassword,
  isAdminLoginRateLimited,
  parseStoredAdminCredential,
  recordAdminLoginFailure,
  serializeStoredAdminCredential,
  signAdminSessionToken,
  timingSafeStringEqual,
  validateAdminPassword,
  validateAdminUsername,
  verifyAdminPassword,
  verifyAdminSessionToken,
  verifyEnvAdminCredentials,
} from './adminAuth.js';

test('hashAdminPassword and verifyAdminPassword succeed only for matching password', () => {
  const { salt, hash } = hashAdminPassword('SangatRahasia#123');
  assert.equal(verifyAdminPassword('SangatRahasia#123', salt, hash), true);
  assert.equal(verifyAdminPassword('sangatRahasia#123', salt, hash), false);
  assert.equal(verifyAdminPassword('WrongPassword', salt, hash), false);
  assert.equal(verifyAdminPassword('', salt, hash), false);
});

test('serializeStoredAdminCredential and parseStoredAdminCredential round-trip safely', () => {
  const { salt, hash } = hashAdminPassword('AdminHmpgsd2026!');
  const serialized = serializeStoredAdminCredential('admin_hmpgsd', salt, hash);
  const parsed = parseStoredAdminCredential(serialized);
  assert.ok(parsed);
  assert.equal(parsed.username, 'admin_hmpgsd');
  assert.equal(parsed.salt, salt);
  assert.equal(parsed.hash, hash);

  assert.equal(parseStoredAdminCredential('Nurmala Rahma'), null);
  assert.equal(parseStoredAdminCredential('{}'), null);
  assert.equal(parseStoredAdminCredential(null), null);
});

test('signAdminSessionToken and verifyAdminSessionToken enforce signature and expiry', () => {
  const now = 1_700_000_000_000;
  const token = signAdminSessionToken('admin_hmpgsd', now, 60_000);
  const valid = verifyAdminSessionToken(token, now + 1_000);
  assert.ok(valid);
  assert.equal(valid.u, 'admin_hmpgsd');

  // Expired
  assert.equal(verifyAdminSessionToken(token, now + 60_001), null);

  // Tampered payload
  const [payload, sig] = token.split('.');
  const fakePayload = Buffer.from(
    JSON.stringify({ typ: 'pantaurubrik-admin', u: 'hacker', exp: now + 60_000 }),
  ).toString('base64url');
  assert.equal(verifyAdminSessionToken(`${fakePayload}.${sig}`, now + 1_000), null);

  // Tampered signature
  assert.equal(verifyAdminSessionToken(`${payload}.AAAA`, now + 1_000), null);
  assert.equal(verifyAdminSessionToken('not-a-valid-token', now + 1_000), null);
});

test('verifyEnvAdminCredentials matches username case-insensitively and password exactly', () => {
  const creds = { username: 'AdminHMPGSD', password: 'PasswordKuat#99' };
  assert.equal(verifyEnvAdminCredentials('adminhmpgsd', 'PasswordKuat#99', creds), true);
  assert.equal(verifyEnvAdminCredentials('AdminHMPGSD', 'passwordkuat#99', creds), false);
  assert.equal(verifyEnvAdminCredentials('other_user', 'PasswordKuat#99', creds), false);
});

test('validateAdminUsername and validateAdminPassword enforce safe bounds', () => {
  assert.equal(validateAdminUsername('admin_hmpgsd'), null);
  assert.equal(validateAdminUsername('admin.13'), null);
  assert.ok(validateAdminUsername('ab'));
  assert.ok(validateAdminUsername('admin space'));

  assert.equal(validateAdminPassword('12345678'), null);
  assert.ok(validateAdminPassword('1234567'));
});

test('timingSafeStringEqual handles equal, unequal, and different-length strings', () => {
  assert.equal(timingSafeStringEqual('abc', 'abc'), true);
  assert.equal(timingSafeStringEqual('abc', 'abd'), false);
  assert.equal(timingSafeStringEqual('abc', 'abcd'), false);
});

test('login rate limiter locks after 10 failures and clears on success or window reset', () => {
  const key = 'test-ip-admin-login';
  const t0 = 1_700_000_000_000;
  clearAdminLoginFailures(key);

  for (let i = 0; i < 9; i++) {
    recordAdminLoginFailure(key, t0);
    assert.equal(isAdminLoginRateLimited(key, t0 + 1000), false);
  }
  recordAdminLoginFailure(key, t0);
  assert.equal(isAdminLoginRateLimited(key, t0 + 1000), true);

  // Resets after 10 minutes
  assert.equal(isAdminLoginRateLimited(key, t0 + 10 * 60 * 1000 + 1), false);

  // Manual clear on login success
  recordAdminLoginFailure(key, t0);
  clearAdminLoginFailures(key);
  assert.equal(isAdminLoginRateLimited(key, t0 + 1000), false);
});
