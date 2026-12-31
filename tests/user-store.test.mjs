import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { signCookie } from '../lib/webAuth.mjs';
import { DEFAULT_SETTINGS, emptyProfile, readUserProfile, saveAppleRefreshToken, writeUserProfile, validateProfileInput, SURAH_VERSE_COUNTS } from '../lib/userStore.mjs';
import { clearFirestoreTokenCache, consumeIosTicket, deleteUserProfile, firestoreDocumentId } from '../lib/userStore.mjs';
import authDispatcher from '../api/auth.js';
import userDispatcher from '../api/user.js';

const profileHandler = (req, res) => userDispatcher({ ...req, url: req.url || '/api/user/profile' }, res);
const accountHandler = (req, res) => userDispatcher({ ...req, url: req.url || '/api/user/account' }, res);
const iosExchange = (req, res) => authDispatcher({ ...req, url: req.url || '/api/auth/ios-exchange' }, res);

const secret = 'user-store-test-secret-with-at-least-thirty-two-characters';
function responseStub() {
  const headers = {};
  return { headers, statusCode: 200, setHeader(name, value) { headers[name] = value; return this; }, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; }, send(body) { this.body = body; return this; }, end() { return this; } };
}
async function authenticatedRequest(method, url, body, extra = {}) {
  const token = await signCookie({ typ: 'session', provider: 'google', sub: 'user-1', userId: 'google:user-1', iat: Math.floor(Date.now() / 1000), email_verified: true, user: { email: 'reader@example.com', name: 'Reader' }, exp: Math.floor(Date.now() / 1000) + 600 }, secret);
  return { method, url, body, headers: { ...(extra.bearer ? { authorization: `Bearer ${token}` } : { cookie: `ms_session=${token}` }), ...(extra.origin ? { origin: extra.origin } : {}), ...(extra.csrf ? { 'x-requested-with': 'fetch' } : {}) } };
}

test('profile validation enforces catalog verse bounds and schema limits', () => {
  assert.deepEqual(validateProfileInput({ completedVerses: ['1:1', '114:6'], favorites: ['001-al-fatihah'], settings: { dailyGoalVerses: 20 } }).completedVerses, ['1:1', '114:6']);
  assert.throws(() => validateProfileInput({ completedVerses: ['1:8'] }), /completedVerses/);
  assert.throws(() => validateProfileInput({ settings: { dailyGoalVerses: 201 } }), /setting/);
  assert.throws(() => validateProfileInput({ recentChapters: Array.from({ length: 21 }, (_, i) => `chapter-${i}`) }), /recentChapters/);
  assert.equal(validateProfileInput({ verseNotes: { '1:1': { text: '  note  ', updatedAt: '2026-01-01T00:00:00.000Z' } } }).verseNotes['1:1'].tag, 'reflection');
  assert.equal(validateProfileInput({ settings: { arabicPlaybackRate: 2.5 } }).settings.arabicPlaybackRate, 2.5);
  assert.equal(DEFAULT_SETTINGS.dailyGoalVerses, 10);
  assert.equal(DEFAULT_SETTINGS.autoMarkCompleted, true);
  assert.throws(() => validateProfileInput({ verseNotes: { '1:8': { text: 'bad', updatedAt: '2026-01-01' } } }), /verseNotes/);
  assert.throws(() => validateProfileInput({ verseNotes: { '1:1': { text: 'x'.repeat(2001), tag: 'reflection', updatedAt: '2026-01-01' } } }), /verseNotes/);
});

test('local profile storage merges progress idempotently and replace resets progress', async () => {
  const oldCwd = process.cwd();
  const temp = await mkdtemp(join(tmpdir(), 'quran-user-store-'));
  process.chdir(temp);
  const previousVercel = process.env.VERCEL;
  const previousDatabase = process.env.DATABASE_URL;
  delete process.env.VERCEL; delete process.env.DATABASE_URL;
  const user = { userId: 'google:user-1', provider: 'google', email: 'reader@example.com', name: 'Reader' };
  try {
    await writeUserProfile(user, { completedVerses: ['1:1'], favorites: ['001-al-fatihah'], dailyActivity: { '2026-01-01': 1 } });
    await writeUserProfile(user, { verseNotes: { '1:1': { text: 'older note', tag: 'reflection', updatedAt: '2026-01-01T00:00:00Z' } } });
    await writeUserProfile(user, { completedVerses: ['1:2'], favorites: ['002-al-baqarah'], dailyActivity: { '2026-01-01': 3 } });
    await writeUserProfile(user, { verseNotes: { '1:1': { text: 'newer note', tag: 'tafseer', updatedAt: '2026-01-02T00:00:00Z' }, '1:2': { text: 'memorize', tag: 'memorization', updatedAt: '2026-01-02T00:00:00Z' } } });
    let stored = await readUserProfile(user);
    assert.deepEqual(stored.profile.completedVerses.sort(), ['1:1', '1:2']);
    assert.deepEqual(stored.profile.favorites.sort(), ['001-al-fatihah', '002-al-baqarah']);
    assert.equal(stored.profile.dailyActivity['2026-01-01'], 3);
    assert.equal(stored.profile.verseNotes['1:1'].text, 'newer note');
    assert.equal(stored.profile.verseNotes['1:2'].tag, 'memorization');
    await writeUserProfile(user, { settings: { dailyGoalVerses: 50 }, likedVerses: [{ albumSlug: '001-al-fatihah', albumTitle: 'Al-Fatihah', ayah: 1, arabicText: 'text', likedAt: '2026-01-01T00:00:00.000Z' }], lastPlayed: { albumSlug: '001-al-fatihah', ayah: 4, updatedAt: '2026-01-04T00:00:00.000Z' } });
    await writeUserProfile(user, { settings: { theme: 'light' }, likedVerses: [{ albumSlug: '001-al-fatihah', albumTitle: 'Al-Fatihah', ayah: 1, arabicText: 'text', likedAt: '2026-01-02T00:00:00.000Z' }], lastPlayed: { albumSlug: '001-al-fatihah', ayah: 2, updatedAt: '2026-01-02T00:00:00.000Z' } });
    stored = await readUserProfile(user);
    assert.equal(stored.profile.settings.dailyGoalVerses, 50);
    assert.equal(stored.profile.settings.theme, 'light');
    assert.equal(stored.profile.likedVerses.length, 1);
    assert.equal(stored.profile.likedVerses[0].likedAt, '2026-01-02T00:00:00.000Z');
    assert.equal(stored.profile.lastPlayed.ayah, 4);
    assert.equal(stored.storage, 'local_json');
    await writeUserProfile(user, { completedVerses: ['3:1'], favorites: ['003-ali-imran'] }, true);
    stored = await readUserProfile(user);
    assert.deepEqual(stored.profile.completedVerses, ['3:1']);
    assert.deepEqual(stored.profile.favorites, ['003-ali-imran']);
    assert.deepEqual(stored.profile.verseNotes, {});
  } finally {
    process.chdir(oldCwd);
    if (previousVercel === undefined) delete process.env.VERCEL; else process.env.VERCEL = previousVercel;
    if (previousDatabase === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = previousDatabase;
    await rm(temp, { recursive: true, force: true });
  }
});

test('merged verse notes are capped at the 500 most recently updated entries', async () => {
  const oldCwd = process.cwd();
  const temp = await mkdtemp(join(tmpdir(), 'quran-note-cap-'));
  process.chdir(temp);
  const previousVercel = process.env.VERCEL; const previousDatabase = process.env.DATABASE_URL;
  delete process.env.VERCEL; delete process.env.DATABASE_URL;
  const user = { userId: 'google:note-cap', provider: 'google' };
  const keys = [];
  for (let surah = 1; surah <= SURAH_VERSE_COUNTS.length; surah += 1) for (let ayah = 1; ayah <= SURAH_VERSE_COUNTS[surah - 1]; ayah += 1) keys.push(`${surah}:${ayah}`);
  try {
    const older = Object.fromEntries(keys.slice(0, 400).map((key, index) => [key, { text: `old-${index}`, tag: 'reflection', updatedAt: new Date(Date.UTC(2026, 0, 1) + index * 1000).toISOString() }]));
    const newer = Object.fromEntries(keys.slice(400, 700).map((key, index) => [key, { text: `new-${index}`, tag: 'reflection', updatedAt: new Date(Date.UTC(2026, 1, 1) + index * 1000).toISOString() }]));
    await writeUserProfile(user, { verseNotes: older });
    await writeUserProfile(user, { verseNotes: newer });
    const notes = (await readUserProfile(user)).profile.verseNotes;
    assert.equal(Object.keys(notes).length, 500);
    assert.equal(Object.keys(notes).some((key) => keys.indexOf(key) < 200), false, 'the 200 oldest notes are evicted');
    assert.equal(Object.keys(notes).some((key) => keys.indexOf(key) >= 400), true);
  } finally {
    process.chdir(oldCwd);
    if (previousVercel === undefined) delete process.env.VERCEL; else process.env.VERCEL = previousVercel;
    if (previousDatabase === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = previousDatabase;
    await rm(temp, { recursive: true, force: true });
  }
});

test('Apple refresh tokens stay private and are revoked before account deletion', async () => {
  const { generateKeyPairSync } = await import('node:crypto');
  const oldCwd = process.cwd();
  const temp = await mkdtemp(join(tmpdir(), 'quran-apple-revoke-'));
  process.chdir(temp);
  const keys = ['VERCEL', 'DATABASE_URL', 'AUTH_SESSION_SECRET', 'APPLE_CLIENT_ID', 'APPLE_TEAM_ID', 'APPLE_KEY_ID', 'APPLE_PRIVATE_KEY'];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  delete process.env.VERCEL; delete process.env.DATABASE_URL;
  process.env.AUTH_SESSION_SECRET = secret;
  const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  process.env.APPLE_CLIENT_ID = 'com.minnatussamee.app';
  process.env.APPLE_TEAM_ID = 'TESTTEAM';
  process.env.APPLE_KEY_ID = 'TESTKEY';
  process.env.APPLE_PRIVATE_KEY = pair.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
  const user = { userId: 'apple:revoke-test', provider: 'apple', email: 'apple@example.com', name: 'Apple User' };
  const refreshToken = 'apple-refresh-secret-test-value';
  const originalFetch = globalThis.fetch;
  const revokeRequests = [];
  globalThis.fetch = async (url, options) => {
    revokeRequests.push({ url: String(url), body: options.body });
    return new Response(null, { status: 200 });
  };
  try {
    await writeUserProfile(user, { completedVerses: ['1:1'], verseNotes: { '1:1': { text: 'private note', tag: 'reflection', updatedAt: '2026-01-01T00:00:00Z' } } });
    await saveAppleRefreshToken(user, refreshToken);
    const session = await signCookie({ typ: 'session', provider: 'apple', sub: 'revoke-test', userId: user.userId, iat: Math.floor(Date.now() / 1000), iatMs: Date.now(), email_verified: true, user: { email: user.email, name: user.name }, exp: Math.floor(Date.now() / 1000) + 3600 }, secret);
    const profile = responseStub();
    await profileHandler({ method: 'GET', headers: { authorization: `Bearer ${session}` } }, profile);
    assert.equal(profile.statusCode, 200);
    assert.equal(JSON.stringify(profile.body).includes(refreshToken), false);
    const deleted = responseStub();
    await accountHandler({ method: 'DELETE', body: { confirm: 'DELETE' }, headers: { authorization: `Bearer ${session}`, 'x-requested-with': 'fetch' } }, deleted);
    assert.equal(deleted.statusCode, 200);
    assert.equal(revokeRequests.length, 1);
    assert.equal(revokeRequests[0].url, 'https://appleid.apple.com/auth/revoke');
    const form = new URLSearchParams(revokeRequests[0].body);
    assert.equal(form.get('token'), refreshToken);
    assert.equal(form.get('token_type_hint'), 'refresh_token');
    assert.equal(form.has('client_secret'), true);
    const afterDelete = responseStub();
    await profileHandler({ method: 'GET', headers: { authorization: `Bearer ${session}` } }, afterDelete);
    assert.equal(afterDelete.statusCode, 401);
  } finally {
    globalThis.fetch = originalFetch;
    process.chdir(oldCwd);
    for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    await rm(temp, { recursive: true, force: true });
  }
});

test('account deletion proceeds on permanent Apple revoke 400 and still retries on 500', async () => {
  const { generateKeyPairSync } = await import('node:crypto');
  const oldCwd = process.cwd();
  const temp = await mkdtemp(join(tmpdir(), 'quran-apple-revoke-400-'));
  process.chdir(temp);
  const keys = ['VERCEL', 'DATABASE_URL', 'AUTH_SESSION_SECRET', 'APPLE_CLIENT_ID', 'APPLE_TEAM_ID', 'APPLE_KEY_ID', 'APPLE_PRIVATE_KEY'];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  delete process.env.VERCEL; delete process.env.DATABASE_URL;
  process.env.AUTH_SESSION_SECRET = secret;
  const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  process.env.APPLE_CLIENT_ID = 'com.minnatussamee.app';
  process.env.APPLE_TEAM_ID = 'TESTTEAM';
  process.env.APPLE_KEY_ID = 'TESTKEY';
  process.env.APPLE_PRIVATE_KEY = pair.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
  const user = { userId: 'apple:revoke-400', provider: 'apple', email: 'apple400@example.com', name: 'Apple User' };
  const originalFetch = globalThis.fetch;
  let mockStatus = 500;
  globalThis.fetch = async () => new Response(null, { status: mockStatus });
  try {
    await writeUserProfile(user, { completedVerses: ['1:1'] });
    await saveAppleRefreshToken(user, 'stale-refresh-token');
    const session = await signCookie({ typ: 'session', provider: 'apple', sub: 'revoke-400', userId: user.userId, iat: Math.floor(Date.now() / 1000), iatMs: Date.now(), email_verified: true, user: { email: user.email, name: user.name }, exp: Math.floor(Date.now() / 1000) + 3600 }, secret);
    const transient = responseStub();
    await accountHandler({ method: 'DELETE', body: { confirm: 'DELETE' }, headers: { authorization: `Bearer ${session}`, 'x-requested-with': 'fetch' } }, transient);
    assert.equal(transient.statusCode, 503);
    mockStatus = 429;
    const rateLimited = responseStub();
    await accountHandler({ method: 'DELETE', body: { confirm: 'DELETE' }, headers: { authorization: `Bearer ${session}`, 'x-requested-with': 'fetch' } }, rateLimited);
    assert.equal(rateLimited.statusCode, 503);
    globalThis.fetch = async () => { throw new Error('network down'); };
    const networkFail = responseStub();
    await accountHandler({ method: 'DELETE', body: { confirm: 'DELETE' }, headers: { authorization: `Bearer ${session}`, 'x-requested-with': 'fetch' } }, networkFail);
    assert.equal(networkFail.statusCode, 503);
    mockStatus = 400;
    globalThis.fetch = async () => new Response(null, { status: mockStatus });
    const deleted = responseStub();
    await accountHandler({ method: 'DELETE', body: { confirm: 'DELETE' }, headers: { authorization: `Bearer ${session}`, 'x-requested-with': 'fetch' } }, deleted);
    assert.equal(deleted.statusCode, 200);
    assert.equal(deleted.body.deleted, true);
    assert.equal(deleted.body.appleRevokeWarning, true);
    const afterDelete = responseStub();
    await profileHandler({ method: 'GET', headers: { authorization: `Bearer ${session}` } }, afterDelete);
    assert.equal(afterDelete.statusCode, 401);

    // Malformed APPLE_PRIVATE_KEY must also allow account deletion rather than trapping user on 503 forever
    const badKeyUser = { userId: 'apple:bad-key', provider: 'apple', email: 'badkey@example.com', name: 'Bad Key User' };
    await writeUserProfile(badKeyUser, { completedVerses: ['1:1'] });
    await saveAppleRefreshToken(badKeyUser, 'stale-token-2');
    process.env.APPLE_PRIVATE_KEY = 'NOT_A_VALID_PEM_KEY';
    const badKeySession = await signCookie({ typ: 'session', provider: 'apple', sub: 'bad-key', userId: badKeyUser.userId, iat: Math.floor(Date.now() / 1000), iatMs: Date.now(), email_verified: true, user: { email: badKeyUser.email, name: badKeyUser.name }, exp: Math.floor(Date.now() / 1000) + 3600 }, secret);
    const badKeyDeleted = responseStub();
    await accountHandler({ method: 'DELETE', body: { confirm: 'DELETE' }, headers: { authorization: `Bearer ${badKeySession}`, 'x-requested-with': 'fetch' } }, badKeyDeleted);
    assert.equal(badKeyDeleted.statusCode, 200);
    assert.equal(badKeyDeleted.body.deleted, true);
    assert.equal(badKeyDeleted.body.appleRevokeWarning, true);
  } finally {
    globalThis.fetch = originalFetch;
    process.chdir(oldCwd);
    for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    await rm(temp, { recursive: true, force: true });
  }
});

test('Firestore service outages return 503 during profile, account, and ticket store checks', async () => {
  const { generateKeyPairSync } = await import('node:crypto');
  const { clearFirestoreTokenCache } = await import('../lib/userStore.mjs');
  const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const envKeys = ['AUTH_SESSION_SECRET', 'FIRESTORE_PROJECT_ID', 'FIRESTORE_CLIENT_EMAIL', 'FIRESTORE_PRIVATE_KEY', 'DATABASE_URL', 'VERCEL'];
  const previous = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
  process.env.AUTH_SESSION_SECRET = secret;
  process.env.FIRESTORE_PROJECT_ID = 'outage-project';
  process.env.FIRESTORE_CLIENT_EMAIL = 'outage@example.iam.gserviceaccount.com';
  process.env.FIRESTORE_PRIVATE_KEY = pair.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
  delete process.env.DATABASE_URL; process.env.VERCEL = '1';
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ error: { status: 'UNAVAILABLE' } }, { status: 503 });
  clearFirestoreTokenCache();
  try {
    const profile = responseStub();
    await profileHandler(await authenticatedRequest('GET', '/api/user/profile'), profile);
    assert.equal(profile.statusCode, 503);
    const account = responseStub();
    await accountHandler(await authenticatedRequest('DELETE', '/api/user/account', { confirm: 'DELETE' }, { csrf: true }), account);
    assert.equal(account.statusCode, 503);
    const now = Math.floor(Date.now() / 1000);
    const ticket = await signCookie({ typ: 'ios_ticket', jti: 'outage-jti', provider: 'google', sub: 'outage-user', userId: 'google:outage-user', email: 'reader@example.com', email_verified: true, iat: now, iatMs: Date.now(), exp: now + 60 }, secret);
    const exchange = responseStub();
    await iosExchange({ method: 'POST', body: { ticket }, headers: {} }, exchange);
    assert.equal(exchange.statusCode, 503);
  } finally {
    globalThis.fetch = originalFetch;
    clearFirestoreTokenCache();
    for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
});

test('profile API enforces signed session and CSRF on writes, merges, then resets', async () => {
  const oldCwd = process.cwd();
  const temp = await mkdtemp(join(tmpdir(), 'quran-profile-api-'));
  process.chdir(temp);
  const previousVercel = process.env.VERCEL; delete process.env.VERCEL;
  process.env.AUTH_SESSION_SECRET = secret;
  try {
    const unauthenticated = responseStub();
    await profileHandler({ method: 'GET', headers: {} }, unauthenticated);
    assert.equal(unauthenticated.statusCode, 401);
    assert.equal(unauthenticated.headers['Cache-Control'], 'no-store');
    const denied = responseStub();
    await profileHandler(await authenticatedRequest('PUT', '/api/user/profile', { profile: { completedVerses: ['1:1'] } }), denied);
    assert.equal(denied.statusCode, 403);
    const first = responseStub();
    await profileHandler(await authenticatedRequest('PUT', '/api/user/profile', { profile: { completedVerses: ['1:1'] } }, { csrf: true }), first);
    assert.equal(first.statusCode, 200);
    const second = responseStub();
    await profileHandler(await authenticatedRequest('PUT', '/api/user/profile', { profile: { completedVerses: ['1:2'] } }, { csrf: true }), second);
    assert.deepEqual(second.body.profile.completedVerses.sort(), ['1:1', '1:2']);
    const note = responseStub();
    await profileHandler(await authenticatedRequest('PUT', '/api/user/profile', { profile: { verseNotes: { '2:1': { text: 'study', tag: 'tafseer', updatedAt: '2026-01-01T00:00:00Z' } } } }, { csrf: true, bearer: true }), note);
    assert.equal(note.statusCode, 200);
    assert.equal(note.body.profile.verseNotes['2:1'].text, 'study');
    const reset = responseStub();
    await profileHandler(await authenticatedRequest('PUT', '/api/user/profile', { replace: true, profile: { completedVerses: ['2:1'] } }, { csrf: true }), reset);
    assert.deepEqual(reset.body.profile.completedVerses, ['2:1']);
    assert.deepEqual(reset.body.profile.verseNotes, {});
    for (const path of ['/api/user/profile', '/api/user/account']) {
      const handler = path.endsWith('profile') ? profileHandler : accountHandler;
      const preflight = responseStub();
      await handler({ method: 'OPTIONS', url: path, headers: { origin: 'capacitor://localhost' } }, preflight);
      assert.equal(preflight.statusCode, 204);
      assert.equal(preflight.headers['Access-Control-Allow-Origin'], 'capacitor://localhost');
      assert.match(preflight.headers['Access-Control-Allow-Headers'], /Authorization/);
      assert.match(preflight.headers['Access-Control-Allow-Methods'], /DELETE/);
    }
  } finally {
    process.chdir(oldCwd);
    if (previousVercel === undefined) delete process.env.VERCEL; else process.env.VERCEL = previousVercel;
    await rm(temp, { recursive: true, force: true });
  }
});

test('account deletion requires CSRF and DELETE confirmation, deletes data, and clears cookie', async () => {
  const oldCwd = process.cwd();
  const temp = await mkdtemp(join(tmpdir(), 'quran-account-api-'));
  process.chdir(temp);
  const previousVercel = process.env.VERCEL; delete process.env.VERCEL;
  process.env.AUTH_SESSION_SECRET = secret;
  const user = { userId: 'google:user-1', provider: 'google', email: 'reader@example.com' };
  try {
    await writeUserProfile(user, { completedVerses: ['1:1'], verseNotes: { '1:1': { text: 'personal note', tag: 'reflection', updatedAt: '2026-01-01T00:00:00Z' } } });
    const noCsrf = responseStub();
    await accountHandler(await authenticatedRequest('DELETE', '/api/user/account', { confirm: 'DELETE' }), noCsrf);
    assert.equal(noCsrf.statusCode, 403);
    const notConfirmed = responseStub();
    await accountHandler(await authenticatedRequest('DELETE', '/api/user/account', { confirm: 'no' }, { csrf: true }), notConfirmed);
    assert.equal(notConfirmed.statusCode, 400);
    const deleted = responseStub();
    await accountHandler(await authenticatedRequest('DELETE', '/api/user/account', { confirm: 'DELETE' }, { csrf: true, bearer: true, origin: 'capacitor://localhost' }), deleted);
    assert.deepEqual(deleted.body, { deleted: true });
    assert.match(deleted.headers['Set-Cookie'], /Max-Age=0/);
    assert.deepEqual((await readUserProfile(user)).profile.completedVerses, []);
    assert.deepEqual((await readUserProfile(user)).profile.verseNotes, {});
    assert.equal(deleted.headers['Access-Control-Allow-Origin'], 'capacitor://localhost');
    const oldSession = responseStub();
    await profileHandler(await authenticatedRequest('GET', '/api/user/profile'), oldSession);
    assert.equal(oldSession.statusCode, 401);
    const freshToken = await signCookie({ typ: 'session', provider: 'google', sub: 'user-1', userId: user.userId, iat: Math.floor(Date.now() / 1000) + 5, email_verified: true, user: { email: 'reader@example.com' }, exp: Math.floor(Date.now() / 1000) + 600 }, secret);
    const freshSession = responseStub();
    await profileHandler({ method: 'GET', headers: { cookie: `ms_session=${freshToken}` } }, freshSession);
    assert.equal(freshSession.statusCode, 200);
  } finally {
    process.chdir(oldCwd);
    if (previousVercel === undefined) delete process.env.VERCEL; else process.env.VERCEL = previousVercel;
    await rm(temp, { recursive: true, force: true });
  }
});

test('Vercel without DATABASE_URL reports local-only and avoids filesystem writes', async () => {
  const previousVercel = process.env.VERCEL; const previousDatabase = process.env.DATABASE_URL;
  process.env.VERCEL = '1'; delete process.env.DATABASE_URL;
  try {
    const stored = await writeUserProfile({ userId: 'apple:x', provider: 'apple' }, { favorites: ['001-al-fatihah'] });
    assert.equal(stored.persisted, false);
    assert.equal(stored.storage, 'local_only');
    assert.deepEqual(stored.profile.favorites, ['001-al-fatihah']);
  } finally {
    if (previousVercel === undefined) delete process.env.VERCEL; else process.env.VERCEL = previousVercel;
    if (previousDatabase === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = previousDatabase;
  }
});

test('Firestore REST storage signs and caches service JWT, merges, reads, and deletes a safe document', async () => {
  const { generateKeyPairSync, webcrypto } = await import('node:crypto');
  const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const privateKey = pair.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
  const publicKey = await webcrypto.subtle.importKey('jwk', pair.publicKey.export({ format: 'jwk' }), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const envKeys = ['FIRESTORE_PROJECT_ID', 'FIRESTORE_CLIENT_EMAIL', 'FIRESTORE_PRIVATE_KEY', 'DATABASE_URL', 'VERCEL'];
  const previous = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
  process.env.FIRESTORE_PROJECT_ID = 'test-project';
  process.env.FIRESTORE_CLIENT_EMAIL = 'test-service@test-project.iam.gserviceaccount.com';
  process.env.FIRESTORE_PRIVATE_KEY = privateKey.replace(/\n/g, '\\n');
  delete process.env.DATABASE_URL; process.env.VERCEL = '1';
  clearFirestoreTokenCache();
  const docs = new Map();
  let tokenCalls = 0;
  let documentVersion = 0;
  let conflictNextProfilePatch = false;
  let conflictNextCreate = false;
  const calls = [];
  const fakeFetch = async (url, options = {}) => {
    const parsed = new URL(url);
    calls.push({ url: parsed, options });
    if (parsed.hostname === 'oauth2.googleapis.com') {
      tokenCalls += 1;
      const form = new URLSearchParams(options.body);
      assert.equal(form.get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer');
      const jwt = form.get('assertion').split('.');
      const claims = JSON.parse(Buffer.from(jwt[1], 'base64url').toString());
      assert.equal(JSON.parse(Buffer.from(jwt[0], 'base64url').toString()).alg, 'RS256');
      assert.equal(claims.iss, process.env.FIRESTORE_CLIENT_EMAIL);
      assert.equal(claims.scope, 'https://www.googleapis.com/auth/datastore');
      assert.equal(claims.aud, 'https://oauth2.googleapis.com/token');
      assert.equal(await webcrypto.subtle.verify('RSASSA-PKCS1-v1_5', publicKey, Buffer.from(jwt[2], 'base64url'), Buffer.from(`${jwt[0]}.${jwt[1]}`)), true);
      return Response.json({ access_token: 'mock-firestore-token', expires_in: 3600 });
    }
    assert.equal(options.headers.Authorization, 'Bearer mock-firestore-token');
    const id = parsed.pathname.split('/').at(-1);
    const collection = parsed.pathname.includes('/user_account_deletions/') ? 'deleted' : 'profile';
    const key = `${collection}/${id}`;
    if (options.method === 'GET') return docs.has(key) ? Response.json(docs.get(key)) : new Response('', { status: 404 });
    if (options.method === 'PATCH') {
      const exists = parsed.searchParams.get('currentDocument.exists');
      const updateTime = parsed.searchParams.get('currentDocument.updateTime');
      if (exists === 'false' && docs.has(key)) return new Response('', { status: 409 });
      if (exists === 'true' && !docs.has(key)) return new Response(JSON.stringify({ error: { code: 400, status: 'FAILED_PRECONDITION', message: 'Document does not exist.' } }), { status: 400, headers: { 'Content-Type': 'application/json' } });
      if (updateTime && docs.get(key)?.updateTime !== updateTime) return new Response(JSON.stringify({ error: { code: 400, status: 'FAILED_PRECONDITION', message: 'Document updateTime is stale.' } }), { status: 400, headers: { 'Content-Type': 'application/json' } });
      if (exists === 'false' && collection === 'profile' && conflictNextCreate) {
        conflictNextCreate = false;
        const profile = { ...emptyProfile(), completedVerses: ['1:5'] };
        docs.set(key, { name: `projects/test-project/databases/(default)/documents/profile/${id}`, fields: { profileJson: { stringValue: JSON.stringify(profile) } }, updateTime: 'create-race-v1' });
        return new Response('', { status: 409 });
      }
      if (collection === 'profile' && conflictNextProfilePatch) {
        conflictNextProfilePatch = false;
        const existing = docs.get(key);
        const profile = JSON.parse(existing.fields.profileJson.stringValue);
        profile.completedVerses.push('1:3');
        docs.set(key, { ...existing, updateTime: 'concurrent-v2', fields: { ...existing.fields, profileJson: { stringValue: JSON.stringify(profile) } } });
        return new Response(JSON.stringify({ error: { code: 400, status: 'FAILED_PRECONDITION', message: 'Document updateTime is stale.' } }), { status: 400, headers: { 'Content-Type': 'application/json' } });
      }
      const body = JSON.parse(options.body);
      const doc = { ...docs.get(key), name: `projects/test-project/databases/(default)/documents/${collection}/${id}`, fields: { ...(docs.get(key)?.fields || {}), ...body.fields }, updateTime: `v${++documentVersion}` };
      docs.set(key, doc);
      return Response.json(doc);
    }
    if (options.method === 'DELETE') { const updateTime = parsed.searchParams.get('currentDocument.updateTime'); if (updateTime && docs.get(key)?.updateTime !== updateTime) return new Response(JSON.stringify({ error: { code: 400, status: 'FAILED_PRECONDITION', message: 'Document updateTime is stale.' } }), { status: 400, headers: { 'Content-Type': 'application/json' } }); docs.delete(key); return new Response('', { status: 200 }); }
    throw new Error(`Unexpected method ${options.method}`);
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = fakeFetch;
  const user = { userId: 'test:mls107a-smoke', provider: 'test', email: 'smoke@example.test', name: 'Smoke Test' };
  try {
    const docId = firestoreDocumentId(user.userId);
    assert.match(docId, /^[A-Za-z0-9_-]+$/);
    assert.equal(docId.includes(':'), false);
    let written = await writeUserProfile(user, { completedVerses: ['1:1'], favorites: ['001-al-fatihah'] });
    assert.equal(written.storage, 'firestore');
    assert.equal(written.persisted, true);
    let read = await readUserProfile(user);
    assert.deepEqual(read.profile.completedVerses, ['1:1']);
    assert.equal(read.storage, 'firestore');
    written = await writeUserProfile(user, { completedVerses: ['1:2'], favorites: ['002-al-baqarah'] });
    assert.deepEqual(written.profile.completedVerses.sort(), ['1:1', '1:2']);
    assert.deepEqual(written.profile.favorites.sort(), ['001-al-fatihah', '002-al-baqarah']);
    assert.equal(tokenCalls, 1, 'service access token should be cached across REST calls');
    assert.equal(await consumeIosTicket(user, 'single-use-ticket', Math.floor(Date.now() / 1000) + 60), true);
    assert.equal(await consumeIosTicket(user, 'single-use-ticket', Math.floor(Date.now() / 1000) + 60), false);
    conflictNextProfilePatch = true;
    written = await writeUserProfile(user, { completedVerses: ['1:4'] });
    assert.deepEqual(written.profile.completedVerses.sort(), ['1:1', '1:2', '1:3', '1:4']);
    read = await readUserProfile(user);
    assert.deepEqual(read.profile.completedVerses.sort(), ['1:1', '1:2', '1:3', '1:4']);
    const racingUser = { ...user, userId: 'test:create-race' };
    conflictNextCreate = true;
    const afterCreateRace = await writeUserProfile(racingUser, { completedVerses: ['1:6'] });
    assert.deepEqual(afterCreateRace.profile.completedVerses.sort(), ['1:5', '1:6']);
    await deleteUserProfile(racingUser.userId);
    await deleteUserProfile(user.userId);
    read = await readUserProfile(user);
    assert.deepEqual(read.profile.completedVerses, []);
    assert.equal(docs.size, 2, 'profile documents are deleted and only deletion tombstones remain');
    assert.equal([...docs.keys()].every((key) => key.startsWith('deleted/')), true);
    assert.ok(calls.some(({ options }) => options.method === 'PATCH'));
    assert.ok(calls.some(({ options }) => options.method === 'DELETE'));
  } finally {
    globalThis.fetch = originalFetch;
    clearFirestoreTokenCache();
    for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
});
