import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { authCookieAttributes, createAppleClientSecret, createPkceChallenge, getSessionFromRequest, isAllowedGoogleAccount, isAllowedProviderAccount, makeProviderAuthorizationUrl, providerConfigured, requestUrlForAuth, safeRelativeRedirect, sha256Hex, signCookie, verifyAppleIdentityToken, verifyCookie, verifySessionToken } from '../lib/webAuth.mjs';
import middleware, { config, isExcludedByMatcher, isPublicPath } from '../middleware.js';
import authDispatcher from '../api/auth.js';
import userDispatcher from '../api/user.js';

const login = (req, res) => authDispatcher({ ...req, url: req.url || '/api/auth/login' }, res);
const callback = (req, res) => authDispatcher({ ...req, url: req.url || '/api/auth/callback' }, res);
const providersHandler = (req, res) => authDispatcher({ ...req, url: req.url || '/api/auth/providers' }, res);
const callbackApple = (req, res) => authDispatcher({ ...req, url: req.url || '/api/auth/callback/apple' }, res);
const callbackMicrosoft = (req, res) => authDispatcher({ ...req, url: req.url || '/api/auth/callback/microsoft' }, res);
const iosExchange = (req, res) => authDispatcher({ ...req, url: req.url || '/api/auth/ios-exchange' }, res);
const appleNative = (req, res) => authDispatcher({ ...req, url: req.url || '/api/auth/apple-native' }, res);
const sessionHandler = (req, res) => authDispatcher({ ...req, url: req.url || '/api/auth/session' }, res);
const logoutHandler = (req, res) => authDispatcher({ ...req, url: req.url || '/api/auth/logout' }, res);
const profileHandler = (req, res) => userDispatcher({ ...req, url: req.url || '/api/user/profile' }, res);

const secret = 'unit-test-secret-that-is-longer-than-thirty-two-characters';

function responseStub() {
  const headers = {};
  return {
    headers,
    statusCode: 200,
    setHeader(name, value) { headers[name] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    send(body) { this.body = body; return this; },
    json(body) { this.body = body; return this; },
    end() { return this; },
    redirect(status, location) { this.statusCode = status; this.location = location; return this; },
  };
}

function setEnvironment(values) {
  const keys = ['AUTH_SESSION_SECRET', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'MICROSOFT_CLIENT_ID', 'MICROSOFT_CLIENT_SECRET', 'APPLE_CLIENT_ID', 'APPLE_BUNDLE_ID', 'APPLE_TEAM_ID', 'APPLE_KEY_ID', 'APPLE_PRIVATE_KEY', 'AUTH_ALLOWED_EMAILS', 'AUTH_ALLOWED_DOMAINS', 'AUTH_ALLOWED_TENANT_IDS'];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  for (const key of keys) {
    if (Object.hasOwn(values, key) && values[key] !== undefined) process.env[key] = values[key];
    else delete process.env[key];
  }
  return () => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
}

async function signedStateCookie(next = '/library', extra = {}) {
  return signCookie({ typ: 'oauth_state', provider: 'google', state: 'expected-state', verifier: 'pkce-verifier', nonce: 'oauth-nonce', next, ...extra, exp: Math.floor(Date.now() / 1000) + 600 }, secret);
}

function callbackRequest(stateCookie, state = 'expected-state', host = 'example.test') {
  return {
    method: 'GET',
    url: `/api/auth/callback?code=oauth-code&state=${encodeURIComponent(state)}`,
    headers: { host, cookie: `ms_oauth_state=${stateCookie}` },
  };
}

test('HMAC cookie signs, verifies, rejects tampering, and expires', async () => {
  const now = 1_900_000_000_000;
  const token = await signCookie({ typ: 'session', email_verified: true, exp: now / 1000 + 60 }, secret);
  assert.equal((await verifyCookie(token, secret, now))?.email_verified, true);
  assert.equal(await verifyCookie(`${token.slice(0, -1)}x`, secret, now), null);
  assert.equal(await verifyCookie(token, secret, now + 61_000), null);
});

test('PKCE S256 matches the SHA-256 base64url challenge', async () => {
  const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
  const expected = createHash('sha256').update(verifier).digest('base64url');
  assert.equal(await createPkceChallenge(verifier), expected);
});

test('safe redirect permits local routes and blocks open redirects and auth destinations', () => {
  assert.equal(safeRelativeRedirect('/library?sort=recent'), '/library?sort=recent');
  for (const candidate of ['//evil.com', 'https://evil.com', '/\\evil.com', '\\\\evil.com', '/api/auth/logout', '/login', '/x/..//api/private']) {
    assert.equal(safeRelativeRedirect(candidate), '/');
  }
  assert.equal(safeRelativeRedirect(`/${'ا'.repeat(300)}`), '/');
});

test('Vercel matcher excludes safety-critical public routes and direct calls pass through', async () => {
  assert.equal(config.matcher.length, 1);
  const middlewareSource = await readFile(new URL('../middleware.js', import.meta.url), 'utf8');
  assert.match(middlewareSource, /matcher:\s*\[\s*["'][^"']+["']\s*\]/);
  assert.doesNotMatch(middlewareSource, /matcher:\s*\[\s*[A-Za-z_$][\w$]*\s*\]/);
  for (const pathname of ['/api/r2-audio', '/api/r2-audio/', '/privacy', '/privacy/policy', '/support', '/support/contact', '/api/auth/login', '/api/auth/callback', '/splash-logo.png', '/icon-512.png', '/apple-touch-icon.png', '/manifest.webmanifest', '/favicon.ico']) {
    assert.equal(isExcludedByMatcher(pathname), true, pathname);
    assert.equal(isPublicPath(pathname), true, pathname);
    const response = await middleware(new Request(`https://example.test${pathname}`));
    assert.equal(response.headers.get('x-middleware-next'), '1', pathname);
  }
  for (const pathname of ['/api/r2-audio', '/privacy', '/support']) {
    assert.equal(isExcludedByMatcher(pathname), true, pathname);
  }
  for (const pathname of ['/login', '/login/', '/']) assert.equal(isExcludedByMatcher(pathname), false, pathname);
  for (const pathname of ['/api/user/profile', '/api/user/account']) assert.equal(isExcludedByMatcher(pathname), false, pathname);
});

test('signed-out /login passes through; signed-in /login redirects to a safe next route', async () => {
  const restore = setEnvironment({ AUTH_SESSION_SECRET: secret });
  try {
    const signedOut = await middleware(new Request('https://example.test/login'));
    assert.equal(signedOut.headers.get('x-middleware-next'), '1');
    const token = await signCookie({ typ: 'session', email_verified: true, exp: Math.floor(Date.now() / 1000) + 60 }, secret);
    const signedIn = await middleware(new Request('https://example.test/login?next=%2Flibrary', { headers: { cookie: `ms_session=${token}` } }));
    assert.equal(signedIn.status, 302);
    assert.equal(signedIn.headers.get('location'), 'https://example.test/library');
    const unsafe = await middleware(new Request('https://example.test/login?next=%2Fapi%2Fauth%2Flogout', { headers: { cookie: `ms_session=${token}` } }));
    assert.equal(unsafe.headers.get('location'), 'https://example.test/');
  } finally { restore(); }
});

test('middleware redirects page requests and returns JSON 401 for protected data', async () => {
  const page = await middleware(new Request('https://example.test/', { headers: { accept: 'text/html' } }));
  assert.equal(page.status, 302);
  assert.match(page.headers.get('location'), /\/login\?next=%2F$/);
  const data = await middleware(new Request('https://example.test/data/tafsir/001.json', { headers: { accept: 'text/html' } }));
  assert.equal(data.status, 401);
  assert.deepEqual(await data.json(), { error: 'Authentication required' });
  assert.equal(data.headers.get('cache-control'), 'no-store');
});

test('middleware allows only a valid signed session cookie', async () => {
  const restore = setEnvironment({ AUTH_SESSION_SECRET: secret });
  try {
    const token = await signCookie({ typ: 'session', email_verified: true, exp: Math.floor(Date.now() / 1000) + 60 }, secret);
    const response = await middleware(new Request('https://example.test/', { headers: { cookie: `ms_session=${token}` } }));
    assert.equal(response.headers.get('x-middleware-next'), '1');
    const bearer = await middleware(new Request('https://example.test/api/user/profile', { headers: { authorization: `Bearer ${token}` } }));
    assert.equal(bearer.headers.get('x-middleware-next'), '1');
    const preflight = await middleware(new Request('https://example.test/api/user/profile', { method: 'OPTIONS', headers: { origin: 'capacitor://localhost' } }));
    assert.equal(preflight.headers.get('x-middleware-next'), '1');
    const blockedPreflight = await middleware(new Request('https://example.test/api/user/profile', { method: 'OPTIONS', headers: { origin: 'https://evil.test' } }));
    assert.equal(blockedPreflight.status, 401);
    const wrongType = await signCookie({ typ: 'oauth_state', email_verified: true, exp: Math.floor(Date.now() / 1000) + 60 }, secret);
    assert.equal((await middleware(new Request('https://example.test/', { headers: { cookie: `ms_session=${wrongType}` } }))).status, 302);
  } finally { restore(); }
});

test('login returns no-store 503 for missing or short signing secrets', async () => {
  for (const value of [undefined, 'too-short']) {
    const restore = setEnvironment({ AUTH_SESSION_SECRET: value, GOOGLE_CLIENT_ID: 'client-id', GOOGLE_CLIENT_SECRET: 'client-secret' });
    try {
      const response = responseStub();
      await login({ method: 'GET', url: '/api/auth/login', headers: { host: 'example.test' } }, response);
      assert.equal(response.statusCode, 503);
      assert.equal(response.headers['Cache-Control'], 'no-store');
    } finally { restore(); }
  }
});

test('callback returns no-store 503 for missing or short signing secrets', async () => {
  for (const value of [undefined, 'too-short']) {
    const restore = setEnvironment({ AUTH_SESSION_SECRET: value, GOOGLE_CLIENT_ID: 'client-id', GOOGLE_CLIENT_SECRET: 'client-secret' });
    try {
      const response = responseStub();
      await callback({ method: 'GET', url: '/api/auth/callback', headers: { host: 'example.test' } }, response);
      assert.equal(response.statusCode, 503);
      assert.equal(response.headers['Cache-Control'], 'no-store');
    } finally { restore(); }
  }
});

test('allowlist accepts configured email or domain and rejects other accounts', () => {
  assert.equal(isAllowedGoogleAccount('reader@example.com', { AUTH_ALLOWED_EMAILS: 'reader@example.com' }), true);
  assert.equal(isAllowedGoogleAccount('reader@example.com', { AUTH_ALLOWED_DOMAINS: 'example.com' }), true);
  assert.equal(isAllowedGoogleAccount('other@elsewhere.test', { AUTH_ALLOWED_EMAILS: 'reader@example.com', AUTH_ALLOWED_DOMAINS: 'example.com' }), false);
  assert.equal(isAllowedGoogleAccount('reader@example.com', {}), true);
});

test('provider allowlists require verified email and Microsoft tenant ID under restrictions', () => {
  const env = { AUTH_ALLOWED_DOMAINS: 'allowed.org', AUTH_ALLOWED_TENANT_IDS: 'tenant-a' };
  assert.equal(isAllowedProviderAccount('google', { email: 'reader@allowed.org', email_verified: true }, env), true);
  assert.equal(isAllowedProviderAccount('apple', { email: 'reader@allowed.org', email_verified: 'true' }, env), true);
  assert.equal(isAllowedProviderAccount('apple', { email: 'reader@allowed.org', email_verified: false }, env), false);
  assert.equal(isAllowedProviderAccount('microsoft', { email: 'reader@allowed.org', email_verified: true, tid: 'tenant-a' }, env), true);
  assert.equal(isAllowedProviderAccount('microsoft', { email: 'reader@allowed.org', email_verified: true, tid: 'tenant-b' }, env), false);
  assert.equal(isAllowedProviderAccount('microsoft', { email: 'reader@allowed.org', tid: 'tenant-a' }, env), false);
  assert.equal(isAllowedProviderAccount('microsoft', { tid: 'tenant-a' }, env), false);
});

test('callback rejects a mismatched OAuth state without exchanging the code', async () => {
  const restore = setEnvironment({ AUTH_SESSION_SECRET: secret, GOOGLE_CLIENT_ID: 'client-id', GOOGLE_CLIENT_SECRET: 'client-secret' });
  try {
    const response = responseStub();
    await callback(callbackRequest(await signedStateCookie(), 'wrong-state'), response);
    assert.equal(response.statusCode, 302);
    assert.equal(response.location, '/login?error=state');
    assert.match(response.headers['Set-Cookie'], /Max-Age=0/);
  } finally { restore(); }
});

test('callback rejects email_verified values other than boolean true', async () => {
  const restore = setEnvironment({ AUTH_SESSION_SECRET: secret, GOOGLE_CLIENT_ID: 'client-id', GOOGLE_CLIENT_SECRET: 'client-secret' });
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return calls === 1 ? Response.json({ access_token: 'access-token' }) : Response.json({ sub: 'reader-sub', email: 'reader@example.com', email_verified: 'true' });
  };
  try {
    const response = responseStub();
    await callback(callbackRequest(await signedStateCookie()), response);
    assert.equal(response.location, '/login?error=account');
    assert.equal(calls, 2);
  } finally { globalThis.fetch = originalFetch; restore(); }
});

test('callback exchanges PKCE code and creates a typed session for an allowed verified account', async () => {
  const restore = setEnvironment({ AUTH_SESSION_SECRET: secret, GOOGLE_CLIENT_ID: 'client-id', GOOGLE_CLIENT_SECRET: 'client-secret', AUTH_ALLOWED_DOMAINS: 'example.com' });
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url: String(url), options });
    if (requests.length === 1) return Response.json({ access_token: 'access-token' });
    return Response.json({ sub: 'reader-sub', email: 'reader@example.com', email_verified: true, name: 'Reader' });
  };
  try {
    const response = responseStub();
    await callback(callbackRequest(await signedStateCookie('/library?tab=saved'), 'expected-state', 'localhost:4173'), response);
    assert.equal(response.statusCode, 302);
    assert.equal(response.location, '/library?tab=saved');
    assert.equal(response.headers['Cache-Control'], 'no-store');
    assert.equal(requests.length, 2);
    assert.equal(new URLSearchParams(requests[0].options.body).get('code_verifier'), 'pkce-verifier');
    const cookies = response.headers['Set-Cookie'];
    assert.ok(Array.isArray(cookies));
    assert.doesNotMatch(cookies[1], /Secure/);
    assert.match(requests[0].options.body.toString(), /redirect_uri=http%3A%2F%2Flocalhost%3A4173%2Fapi%2Fauth%2Fcallback/);
    const sessionValue = cookies.find((value) => value.startsWith('ms_session=')).split(';')[0].slice('ms_session='.length);
    const session = await verifyCookie(sessionValue, secret);
    assert.equal(session.typ, 'session');
    assert.equal(session.email_verified, true);
    assert.equal(session.user.email, 'reader@example.com');
  } finally { globalThis.fetch = originalFetch; restore(); }
});

test('provider authorization URLs preserve Google callback shape and set OIDC/PKCE scopes', () => {
  const common = { clientId: 'client', redirectUri: 'https://site.test/cb', state: 'state', challenge: 'challenge', nonce: 'nonce' };
  const google = new URL(makeProviderAuthorizationUrl('google', common));
  assert.equal(google.origin + google.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(google.searchParams.get('code_challenge_method'), 'S256');
  const microsoft = new URL(makeProviderAuthorizationUrl('microsoft', common));
  assert.equal(microsoft.origin + microsoft.pathname, 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize');
  assert.equal(microsoft.searchParams.get('scope'), 'openid profile email');
  const apple = new URL(makeProviderAuthorizationUrl('apple', common));
  assert.equal(apple.origin + apple.pathname, 'https://appleid.apple.com/auth/authorize');
  assert.equal(apple.searchParams.get('response_mode'), 'form_post');
  assert.equal(apple.searchParams.get('scope'), 'name email');
});

test('Apple client-secret JWT signs with ephemeral P-256 PKCS8 and identity token verifier checks Apple claims', async () => {
  const { generateKeyPairSync, webcrypto, sign } = await import('node:crypto');
  const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const privateKey = pair.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
  const appleSecret = await createAppleClientSecret({ APPLE_TEAM_ID: 'TEAM', APPLE_KEY_ID: 'KEY', APPLE_CLIENT_ID: 'service.test', APPLE_PRIVATE_KEY: privateKey.replace(/\n/g, '\\n') });
  const [headerPart, payloadPart, signaturePart] = appleSecret.split('.');
  assert.equal(JSON.parse(Buffer.from(headerPart, 'base64url').toString()).kid, 'KEY');
  const tokenPayload = JSON.parse(Buffer.from(payloadPart, 'base64url').toString());
  assert.equal(tokenPayload.sub, 'service.test');
  const clientSecretPublicKey = await webcrypto.subtle.importKey('jwk', pair.publicKey.export({ format: 'jwk' }), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  assert.equal(await webcrypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, clientSecretPublicKey, Buffer.from(signaturePart, 'base64url'), Buffer.from(`${headerPart}.${payloadPart}`)), true);
  const appleKey = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...appleKey.publicKey.export({ format: 'jwk' }), kid: 'apple-key', kty: 'RSA', use: 'sig', alg: 'RS256' };
  const head = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'apple-key' })).toString('base64url');
  const claims = Buffer.from(JSON.stringify({ iss: 'https://appleid.apple.com', aud: 'service.test', exp: Math.floor(Date.now() / 1000) + 60, sub: 'apple-sub', nonce: 'n' })).toString('base64url');
  const data = `${head}.${claims}`;
  const signed = `${data}.${sign('RSA-SHA256', Buffer.from(data), appleKey.privateKey).toString('base64url')}`;
  const verified = await verifyAppleIdentityToken(signed, 'service.test', async () => Response.json({ keys: [jwk] }));
  assert.equal(verified.sub, 'apple-sub');
  const tampered = `${head}.${Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(claims, 'base64url').toString()), sub: 'other-sub' })).toString('base64url')}.${signaturePart}`;
  assert.equal(await verifyAppleIdentityToken(tampered, 'service.test', async () => Response.json({ keys: [jwk] })).then(() => true, () => false), false);
});

test('providers endpoint reports configured booleans without exposing credentials', async () => {
  const restore = setEnvironment({ AUTH_SESSION_SECRET: secret, GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsecret', MICROSOFT_CLIENT_ID: undefined, MICROSOFT_CLIENT_SECRET: undefined, APPLE_CLIENT_ID: undefined, APPLE_TEAM_ID: undefined, APPLE_KEY_ID: undefined, APPLE_PRIVATE_KEY: undefined });
  try {
    const response = responseStub();
    await providersHandler({ method: 'GET' }, response);
    assert.deepEqual(response.body, { providers: { apple: false, google: true, microsoft: false } });
    assert.equal(response.headers['Cache-Control'], 'no-store');
    assert.equal(JSON.stringify(response.body).includes('gsecret'), false);
    assert.equal(providerConfigured('google', { AUTH_SESSION_SECRET: secret, GOOGLE_CLIENT_ID: 'x', GOOGLE_CLIENT_SECRET: 'y' }), true);
  } finally { restore(); }
});

test('login endpoint builds all three provider redirects and returns a pending setup redirect', async () => {
  const restore = setEnvironment({ AUTH_SESSION_SECRET: secret, GOOGLE_CLIENT_ID: 'google-id', GOOGLE_CLIENT_SECRET: 'google-secret', MICROSOFT_CLIENT_ID: 'ms-id', MICROSOFT_CLIENT_SECRET: 'ms-secret', APPLE_CLIENT_ID: 'apple.service', APPLE_TEAM_ID: 'team', APPLE_KEY_ID: 'key', APPLE_PRIVATE_KEY: 'invalid-until-signing' });
  try {
    for (const provider of ['google', 'microsoft', 'apple']) {
      const response = responseStub();
      await login({ method: 'GET', url: `/api/auth/login?provider=${provider}&next=%2Flibrary`, headers: { host: 'quran.test' } }, response);
      const destination = new URL(response.location);
      assert.equal(response.statusCode, 302);
      assert.match(destination.href, provider === 'apple' ? /appleid\.apple\.com/ : provider === 'microsoft' ? /login\.microsoftonline\.com/ : /accounts\.google\.com/);
      assert.match(response.headers['Set-Cookie'], /ms_oauth_state=/);
      if (provider === 'apple') assert.match(response.headers['Set-Cookie'], /SameSite=None/);
    }
    const localhost = responseStub();
    await login({ method: 'GET', url: '/api/auth/login?provider=microsoft', headers: { host: 'localhost:4173' } }, localhost);
    assert.equal(new URL(localhost.location).searchParams.get('redirect_uri'), 'http://localhost:4173/api/auth/callback/microsoft');
    assert.match(localhost.headers['Set-Cookie'], /SameSite=Lax/);
    assert.doesNotMatch(localhost.headers['Set-Cookie'], /Secure/);
    const unavailable = responseStub();
    const restoreMicrosoft = setEnvironment({ AUTH_SESSION_SECRET: secret, MICROSOFT_CLIENT_ID: undefined, MICROSOFT_CLIENT_SECRET: undefined });
    await login({ method: 'GET', url: '/api/auth/login?provider=microsoft', headers: { host: 'quran.test' } }, unavailable);
    assert.equal(unavailable.location, '/login?error=provider_unavailable&provider=microsoft');
    restoreMicrosoft();
  } finally { restore(); }
});

test('native OAuth login stores the iOS client in signed state and callback returns a 60-second custom-scheme ticket', async () => {
  const restore = setEnvironment({ AUTH_SESSION_SECRET: secret, GOOGLE_CLIENT_ID: 'google-id', GOOGLE_CLIENT_SECRET: 'google-secret' });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => String(url).includes('/token')
    ? Response.json({ access_token: 'access-token' })
    : Response.json({ sub: 'native-sub', email: 'native@example.com', email_verified: true, name: 'Native User', picture: 'https://example.test/avatar.png' });
  try {
    const loginResponse = responseStub();
    await login({ method: 'GET', url: '/api/auth/login?provider=google&client=ios', headers: { host: 'example.test' } }, loginResponse);
    const stateToken = loginResponse.headers['Set-Cookie'].split(';')[0].split('=').slice(1).join('=');
    const state = await verifyCookie(stateToken, secret);
    assert.equal(state.client, 'ios');
    const callbackResponse = responseStub();
    const req = callbackRequest(await signedStateCookie('/ignored', { client: 'ios', nonce: 'native-nonce' }));
    await callback(req, callbackResponse);
    assert.match(callbackResponse.location, /^minnatussamee:\/\/auth\/callback\?ticket=/);
    assert.match(callbackResponse.headers['Set-Cookie'], /ms_oauth_state=;/);
    assert.doesNotMatch(String(callbackResponse.headers['Set-Cookie']), /ms_session=/);
    const ticket = new URL(callbackResponse.location).searchParams.get('ticket');
    const ticketPayload = await verifyCookie(ticket, secret);
    assert.equal(ticketPayload.typ, 'ios_ticket');
    assert.equal(ticketPayload.userId, 'google:native-sub');
    assert.ok(ticketPayload.exp - Math.floor(Date.now() / 1000) <= 60);
    const exchangeResponse = responseStub();
    await iosExchange({ method: 'POST', body: { ticket }, headers: { origin: 'capacitor://localhost' } }, exchangeResponse);
    assert.equal(exchangeResponse.statusCode, 200);
    assert.equal(exchangeResponse.headers['Access-Control-Allow-Origin'], 'capacitor://localhost');
    const session = await verifySessionToken(exchangeResponse.body.token, secret);
    assert.equal(session.typ, 'session');
    assert.equal(session.userId, 'google:native-sub');
    assert.ok(session.exp - Math.floor(Date.now() / 1000) >= 29 * 24 * 60 * 60);
    const replay = responseStub();
    await iosExchange({ method: 'POST', body: { ticket }, headers: {} }, replay);
    assert.equal(replay.statusCode, 401);
    const unavailableRestore = setEnvironment({ AUTH_SESSION_SECRET: secret, GOOGLE_CLIENT_ID: undefined, GOOGLE_CLIENT_SECRET: undefined });
    const unavailable = responseStub();
    await login({ method: 'GET', url: '/api/auth/login?provider=google&client=ios', headers: { host: 'example.test' } }, unavailable);
    assert.equal(unavailable.location, 'minnatussamee://auth/callback?error=provider_unavailable');
    unavailableRestore();
  } finally { globalThis.fetch = originalFetch; restore(); }
});

test('Apple native sign-in verifies RSA identity, audience, hashed nonce, refresh-token exchange, and deletion cutoff', async () => {
  const { generateKeyPairSync, sign } = await import('node:crypto');
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { deleteUserProfile } = await import('../lib/userStore.mjs');
  const signingPair = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const restore = setEnvironment({ AUTH_SESSION_SECRET: secret, APPLE_BUNDLE_ID: 'com.minnatussamee.app', APPLE_CLIENT_ID: 'com.minnatussamee.app', APPLE_TEAM_ID: 'TEAM', APPLE_KEY_ID: 'KEY', APPLE_PRIVATE_KEY: signingPair.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString() });
  const originalFetch = globalThis.fetch;
  const oldCwd = process.cwd();
  const temp = await mkdtemp(join(tmpdir(), 'quran-apple-native-'));
  process.chdir(temp);
  const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...pair.publicKey.export({ format: 'jwk' }), kid: 'native-apple-key', kty: 'RSA', use: 'sig', alg: 'RS256' };
  const appleRequests = [];
  globalThis.fetch = async (url, options = {}) => {
    appleRequests.push({ url: String(url), body: options.body });
    if (String(url).endsWith('/auth/keys')) return Response.json({ keys: [jwk] });
    if (String(url).endsWith('/auth/token')) return Response.json({ refresh_token: 'native-apple-refresh-token' });
    throw new Error('Unexpected Apple request');
  };
  const nonce = 'native-random-nonce';
  function appleToken(aud, tokenNonce = createHash('sha256').update(nonce).digest('hex')) {
    const head = Buffer.from(JSON.stringify({ alg: 'RS256', kid: jwk.kid })).toString('base64url');
    const claims = Buffer.from(JSON.stringify({ iss: 'https://appleid.apple.com', aud, exp: Math.floor(Date.now() / 1000) + 120, sub: 'native-apple-user', email: 'apple@example.com', email_verified: true, nonce: tokenNonce })).toString('base64url');
    const data = `${head}.${claims}`;
    return `${data}.${sign('RSA-SHA256', Buffer.from(data), pair.privateKey).toString('base64url')}`;
  }
  try {
    await deleteUserProfile('apple:native-apple-user');
    const response = responseStub();
    await appleNative({ method: 'POST', headers: { origin: 'ionic://localhost' }, body: { identityToken: appleToken('com.minnatussamee.app'), nonce, authorizationCode: 'apple-native-code', fullName: { givenName: 'Amina', familyName: 'Reader' } } }, response);
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.user.name, 'Amina Reader');
    assert.equal(response.headers['Access-Control-Allow-Origin'], 'ionic://localhost');
    assert.equal(appleRequests.filter((request) => request.url.endsWith('/auth/token')).length, 1);
    assert.equal(new URLSearchParams(appleRequests.find((request) => request.url.endsWith('/auth/token')).body).get('client_id'), 'com.minnatussamee.app');
    const bearerRead = responseStub();
    await profileHandler({ method: 'GET', headers: { authorization: `Bearer ${response.body.token}` } }, bearerRead);
    assert.equal(bearerRead.statusCode, 200, 'fresh native sign-in is allowed after the deletion cutoff');
    assert.equal(JSON.stringify(bearerRead.body).includes('native-apple-refresh-token'), false);
    const staleToken = await signCookie({ typ: 'session', provider: 'apple', sub: 'native-apple-user', userId: 'apple:native-apple-user', iat: Math.floor(Date.now() / 1000) - 60, user: { email: 'apple@example.com' }, exp: Math.floor(Date.now() / 1000) + 60 }, secret);
    const staleRead = responseStub();
    await profileHandler({ method: 'GET', headers: { authorization: `Bearer ${staleToken}` } }, staleRead);
    assert.equal(staleRead.statusCode, 401, 'pre-deletion sessions remain revoked after fresh sign-in');
    const wrongAud = responseStub();
    await appleNative({ method: 'POST', headers: {}, body: { identityToken: appleToken('wrong.bundle.id'), nonce } }, wrongAud);
    assert.equal(wrongAud.statusCode, 401);
    const wrongNonce = responseStub();
    await appleNative({ method: 'POST', headers: {}, body: { identityToken: appleToken('com.minnatussamee.app', 'wrong-hash'), nonce } }, wrongNonce);
    assert.equal(wrongNonce.statusCode, 401);
  } finally {
    globalThis.fetch = originalFetch;
    process.chdir(oldCwd);
    await rm(temp, { recursive: true, force: true });
    restore();
  }
});

test('two devices signed in after deletion stay valid while the pre-deletion session remains revoked', async () => {
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { deleteUserProfile } = await import('../lib/userStore.mjs');
  const restore = setEnvironment({ AUTH_SESSION_SECRET: secret });
  const oldCwd = process.cwd();
  const temp = await mkdtemp(join(tmpdir(), 'quran-two-device-auth-'));
  process.chdir(temp);
  const userId = 'google:two-device-user';
  try {
    const device0IatMs = Date.now() - 2000;
    const device0 = await signCookie({ typ: 'session', provider: 'google', sub: 'two-device-user', userId, iat: Math.floor(device0IatMs / 1000), iatMs: device0IatMs, email_verified: true, user: { email: 'reader@example.com' }, exp: Math.floor(Date.now() / 1000) + 3600 }, secret);
    await deleteUserProfile(userId);
    await new Promise((resolve) => setTimeout(resolve, 3));
    async function signInOnDevice(jti) {
      const nowMs = Date.now();
      const ticket = await signCookie({ typ: 'ios_ticket', jti, provider: 'google', sub: 'two-device-user', userId, email: 'reader@example.com', email_verified: true, iat: Math.floor(nowMs / 1000), iatMs: nowMs, exp: Math.floor(nowMs / 1000) + 60 }, secret);
      const response = responseStub();
      await iosExchange({ method: 'POST', body: { ticket }, headers: {} }, response);
      assert.equal(response.statusCode, 200, JSON.stringify(response.body));
      return response.body.token;
    }
    const deviceA = await signInOnDevice('device-a-once');
    const deviceB = await signInOnDevice('device-b-once');
    for (const token of [deviceA, deviceB]) {
      const response = responseStub();
      await profileHandler({ method: 'GET', headers: { authorization: `Bearer ${token}` } }, response);
      assert.equal(response.statusCode, 200);
    }
    const oldResponse = responseStub();
    await profileHandler({ method: 'GET', headers: { authorization: `Bearer ${device0}` } }, oldResponse);
    assert.equal(oldResponse.statusCode, 401);
  } finally {
    process.chdir(oldCwd);
    await rm(temp, { recursive: true, force: true });
    restore();
  }
});

test('Capacitor auth endpoints return exact-origin preflight headers and bearer session/logout work', async () => {
  const restore = setEnvironment({ AUTH_SESSION_SECRET: secret });
  try {
    for (const [handler, path] of [[providersHandler, '/api/auth/providers'], [sessionHandler, '/api/auth/session'], [logoutHandler, '/api/auth/logout'], [iosExchange, '/api/auth/ios-exchange'], [appleNative, '/api/auth/apple-native']]) {
      const response = responseStub();
      await handler({ method: 'OPTIONS', url: path, headers: { origin: 'https://localhost' } }, response);
      assert.equal(response.statusCode, 204, path);
      assert.equal(response.headers['Access-Control-Allow-Origin'], 'https://localhost');
      assert.equal(response.headers['Access-Control-Allow-Headers'], 'Authorization, Content-Type, X-Requested-With');
      assert.equal(response.headers['Access-Control-Allow-Methods'], 'GET, PUT, POST, DELETE, OPTIONS');
    }
    const token = await signCookie({ typ: 'session', provider: 'google', sub: 'bearer-user', userId: 'google:bearer-user', iat: Math.floor(Date.now() / 1000), email_verified: true, user: { email: 'bearer@example.test' }, exp: Math.floor(Date.now() / 1000) + 60 }, secret);
    assert.equal((await getSessionFromRequest({ headers: { authorization: `Bearer ${token}` } }))?.userId, 'google:bearer-user');
    const session = responseStub();
    await sessionHandler({ method: 'GET', headers: { authorization: `Bearer ${token}` } }, session);
    assert.equal(session.body.authenticated, true);
    const logout = responseStub();
    await logoutHandler({ method: 'POST', headers: { authorization: `Bearer ${token}`, origin: 'capacitor://localhost' } }, logout);
    assert.deepEqual(logout.body, { ok: true });
    assert.equal(logout.headers['Access-Control-Allow-Origin'], 'capacitor://localhost');
    assert.equal(await sha256Hex('nonce'), createHash('sha256').update('nonce').digest('hex'));
  } finally { restore(); }
});

test('Secure is omitted only on local HTTP and stays enabled on Vercel localhost or remote HTTPS', () => {
  const previous = process.env.VERCEL;
  delete process.env.VERCEL;
  try {
    const request = { headers: { host: 'localhost:4173' }, url: '/api/auth/login' };
    const localUrl = requestUrlForAuth(request);
    assert.equal(localUrl.origin, 'http://localhost:4173');
    assert.doesNotMatch(authCookieAttributes(request, localUrl), /Secure/);
    process.env.VERCEL = '1';
    assert.match(authCookieAttributes(request, localUrl), /Secure/);
    assert.match(authCookieAttributes({ headers: { host: 'quran.test', 'x-forwarded-proto': 'https' }, url: '/' }, new URL('https://quran.test/')), /Secure/);
  } finally { if (previous === undefined) delete process.env.VERCEL; else process.env.VERCEL = previous; }
});

test('Apple form_post callback verifies state, identity, first-login name, and sets session', async () => {
  const { generateKeyPairSync, sign } = await import('node:crypto');
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { getAppleRefreshToken } = await import('../lib/userStore.mjs');
  const oldCwd = process.cwd();
  const temp = await mkdtemp(join(tmpdir(), 'quran-apple-web-refresh-'));
  process.chdir(temp);
  const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const clientKey = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
  const jwk = { ...keys.publicKey.export({ format: 'jwk' }), kid: 'apple-key', kty: 'RSA', use: 'sig', alg: 'RS256' };
  const restore = setEnvironment({ AUTH_SESSION_SECRET: secret, APPLE_CLIENT_ID: 'apple.service', APPLE_TEAM_ID: 'team', APPLE_KEY_ID: 'apple-key', APPLE_PRIVATE_KEY: clientKey });
  const originalFetch = globalThis.fetch;
  const cookie = await signCookie({ typ: 'oauth_state', provider: 'apple', state: 'apple-state', verifier: 'verifier', nonce: 'nonce', next: '/library', exp: Math.floor(Date.now() / 1000) + 600 }, secret);
  const head = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'apple-key' })).toString('base64url');
  const claims = Buffer.from(JSON.stringify({ iss: 'https://appleid.apple.com', aud: 'apple.service', exp: Math.floor(Date.now() / 1000) + 60, sub: 'apple-sub', nonce: 'nonce', email: 'reader@example.com' })).toString('base64url');
  const data = `${head}.${claims}`;
  const idToken = `${data}.${sign('RSA-SHA256', Buffer.from(data), keys.privateKey).toString('base64url')}`;
  let fetchCall = 0;
  globalThis.fetch = async () => ++fetchCall === 1 ? Response.json({ id_token: idToken, refresh_token: 'apple-web-refresh-token' }) : Response.json({ keys: [jwk] });
  try {
    const response = responseStub();
    await callbackApple({ method: 'POST', url: '/api/auth/callback/apple', headers: { host: 'quran.test', cookie: `ms_oauth_state=${cookie}` }, body: { code: 'apple-code', state: 'apple-state', user: JSON.stringify({ name: { firstName: 'Amina', lastName: 'Reader' } }) } }, response);
    assert.equal(response.location, '/library');
    const sessionCookie = response.headers['Set-Cookie'].find((value) => value.startsWith('ms_session=')).split(';')[0].slice('ms_session='.length);
    const session = await verifyCookie(sessionCookie, secret);
    assert.equal(session.provider, 'apple');
    assert.equal(session.user.name, 'Amina Reader');
    assert.equal(session.userId, 'apple:apple-sub');
    assert.equal((await getAppleRefreshToken('apple:apple-sub'))?.token, 'apple-web-refresh-token');
  } finally { globalThis.fetch = originalFetch; process.chdir(oldCwd); await rm(temp, { recursive: true, force: true }); restore(); }
});

test('Microsoft callback requires exact tenant issuer and keys the profile by tenant plus object ID', async () => {
  const { generateKeyPairSync, sign } = await import('node:crypto');
  const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...pair.publicKey.export({ format: 'jwk' }), kid: 'ms-key', kty: 'RSA', issuer: 'https://login.microsoftonline.com/{tenantid}/v2.0' };
  const tenantId = '11111111-1111-4111-8111-111111111111';
  const restore = setEnvironment({ AUTH_SESSION_SECRET: secret, MICROSOFT_CLIENT_ID: 'ms-client', MICROSOFT_CLIENT_SECRET: 'ms-secret', AUTH_ALLOWED_DOMAINS: 'allowed.org', AUTH_ALLOWED_TENANT_IDS: tenantId });
  const originalFetch = globalThis.fetch;
  async function run(issuerTenant) {
    const head = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'ms-key' })).toString('base64url');
    const claims = Buffer.from(JSON.stringify({ iss: `https://login.microsoftonline.com/${issuerTenant}/v2.0`, aud: 'ms-client', tid: tenantId, oid: 'object-42', sub: 'subject-42', email: 'reader@allowed.org', email_verified: true, name: 'Reader', nonce: 'nonce', exp: Math.floor(Date.now() / 1000) + 60 })).toString('base64url');
    const data = `${head}.${claims}`;
    const token = `${data}.${sign('RSA-SHA256', Buffer.from(data), pair.privateKey).toString('base64url')}`;
    let fetchCount = 0;
    globalThis.fetch = async () => ++fetchCount === 1 ? Response.json({ id_token: token }) : Response.json({ keys: [jwk] });
    const response = responseStub();
    const state = await signCookie({ typ: 'oauth_state', provider: 'microsoft', state: 'ms-state', verifier: 'verifier', nonce: 'nonce', next: '/', exp: Math.floor(Date.now() / 1000) + 600 }, secret);
    await callbackMicrosoft({ method: 'GET', url: '/api/auth/callback/microsoft?code=code&state=ms-state', headers: { host: 'quran.test', cookie: `ms_oauth_state=${state}` } }, response);
    return response;
  }
  try {
    const accepted = await run(tenantId);
    assert.equal(accepted.location, '/');
    const sessionToken = accepted.headers['Set-Cookie'].find((value) => value.startsWith('ms_session=')).split(';')[0].slice('ms_session='.length);
    const session = await verifyCookie(sessionToken, secret);
    assert.equal(session.userId, `microsoft:${tenantId}:object-42`);
    const mismatchedIssuer = await run('22222222-2222-4222-8222-222222222222');
    assert.equal(mismatchedIssuer.location, '/login?error=microsoft&provider=microsoft');
  } finally { globalThis.fetch = originalFetch; restore(); }
});

test('login hides unavailable providers and shows the all-provider fallback only when all are unavailable', async () => {
  const html = await readFile(new URL('../public/login/index.html', import.meta.url), 'utf8');
  assert.match(html, /id="apple-link"[^>]*hidden/);
  assert.match(html, /id="google-link"[^>]*hidden/);
  assert.match(html, /id="microsoft-link"[^>]*hidden/);
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);
  async function render(providers) {
    const ids = ['apple-link', 'google-link', 'microsoft-link', 'notice', 'provider-fallback'];
    const elements = new Map(ids.map((id) => [id, { hidden: false, textContent: '', href: '', dataset: {}, querySelector: () => ({ textContent: id.replace('-link', ''), hidden: false }), addEventListener() {}, setAttribute() {} }]));
    const document = { getElementById: (id) => elements.get(id) };
    runInNewContext(script, { document, window: { location: { search: '?next=%2Flibrary' } }, URLSearchParams, encodeURIComponent, fetch: async () => ({ ok: true, json: async () => ({ providers }) }) });
    await new Promise((resolve) => setImmediate(resolve));
    return elements;
  }
  const partial = await render({ apple: false, google: true, microsoft: true });
  assert.equal(partial.get('apple-link').hidden, true);
  assert.equal(partial.get('google-link').hidden, false);
  assert.equal(partial.get('microsoft-link').hidden, false);
  assert.match(partial.get('google-link').href, /provider=google&next=%2Flibrary/);
  assert.equal(partial.get('provider-fallback').hidden, true);
  const none = await render({ apple: false, google: false, microsoft: false });
  assert.equal(none.get('apple-link').hidden, true);
  assert.equal(none.get('google-link').hidden, true);
  assert.equal(none.get('microsoft-link').hidden, true);
  assert.equal(none.get('provider-fallback').hidden, false);
  assert.equal(none.get('provider-fallback').dataset.show, 'true');
});

test('api/auth.js and api/user.js dispatch all rewritten __route paths cleanly and return 404 no-store for unknown routes', async () => {
  const restore = setEnvironment({ AUTH_SESSION_SECRET: secret, GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsec' });
  try {
    const authRoutes = [
      ['GET', 'login', 302],
      ['GET', 'callback', 302],
      ['GET', 'callback/google', 302],
      ['GET', 'callback/microsoft', 302],
      ['POST', 'callback/apple', 302],
      ['GET', 'providers', 200],
      ['GET', 'session', 200],
      ['GET', 'logout', 302],
      ['POST', 'ios-exchange', 401],
      ['POST', 'apple-native', 400],
    ];
    for (const [method, route, expectedStatus] of authRoutes) {
      const req = {
        method,
        url: `/api/auth?__route=${encodeURIComponent(route)}&provider=google&extra=1`,
        query: { __route: route, provider: 'google', extra: '1' },
        headers: { host: 'quran.test' },
        body: {},
      };
      const res = responseStub();
      await authDispatcher(req, res);
      assert.equal(res.statusCode, expectedStatus, `auth route ${route}`);
      assert.equal(res.headers['Cache-Control'], 'no-store', `auth route ${route} no-store`);
      assert.ok(!req.url.includes('__route'), `auth route ${route} stripped __route from req.url`);
      assert.ok(req.url.startsWith(`/api/auth/${route}`), `auth route ${route} restored pathname: ${req.url}`);
      assert.ok(req.url.includes('extra=1'), `auth route ${route} preserved query params`);
    }

    for (const [method, route] of [['GET', 'profile'], ['DELETE', 'account']]) {
      const req = {
        method,
        url: `/api/user?__route=${encodeURIComponent(route)}`,
        query: { __route: route },
        headers: { host: 'quran.test' },
      };
      const res = responseStub();
      await userDispatcher(req, res);
      assert.equal(res.statusCode, 401, `user route ${route}`);
      assert.equal(res.headers['Cache-Control'], 'no-store', `user route ${route} no-store`);
      assert.equal(req.url, `/api/user/${route}`);
    }

    // Array __route shape (Vercel catch-all safety)
    const arrayReq = {
      method: 'GET',
      url: '/api/auth?__route=callback&__route=google',
      query: { __route: ['callback', 'google'] },
      headers: { host: 'quran.test' },
    };
    const arrayRes = responseStub();
    await authDispatcher(arrayReq, arrayRes);
    assert.equal(arrayRes.statusCode, 302);
    assert.equal(arrayReq.url, '/api/auth/callback/google');

    // Unknown routes return 404 JSON + Cache-Control: no-store
    for (const [dispatcher, path] of [[authDispatcher, '/api/auth?__route=does-not-exist'], [userDispatcher, '/api/user?__route=does-not-exist']]) {
      const res = responseStub();
      await dispatcher({ method: 'GET', url: path, query: { __route: 'does-not-exist' }, headers: {} }, res);
      assert.equal(res.statusCode, 404);
      assert.equal(res.headers['Cache-Control'], 'no-store');
      assert.deepEqual(res.body, { error: 'Not found' });
    }
  } finally {
    restore();
  }
});
