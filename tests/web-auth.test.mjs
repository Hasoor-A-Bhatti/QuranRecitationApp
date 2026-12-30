import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createPkceChallenge, isAllowedGoogleAccount, safeRelativeRedirect, signCookie, verifyCookie } from '../lib/webAuth.mjs';
import middleware, { config, isExcludedByMatcher, isPublicPath } from '../middleware.js';
import login from '../api/auth/login.js';
import callback from '../api/auth/callback.js';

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
  const keys = ['AUTH_SESSION_SECRET', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'AUTH_ALLOWED_EMAILS', 'AUTH_ALLOWED_DOMAINS'];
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

async function signedStateCookie(next = '/library') {
  return signCookie({ typ: 'oauth_state', state: 'expected-state', verifier: 'pkce-verifier', next, exp: Math.floor(Date.now() / 1000) + 600 }, secret);
}

function callbackRequest(stateCookie, state = 'expected-state') {
  return {
    method: 'GET',
    url: `/api/auth/callback?code=oauth-code&state=${encodeURIComponent(state)}`,
    headers: { host: 'example.test', cookie: `ms_oauth_state=${stateCookie}` },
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
    const wrongType = await signCookie({ typ: 'oauth_state', email_verified: true, exp: Math.floor(Date.now() / 1000) + 60 }, secret);
    assert.equal((await middleware(new Request('https://example.test/', { headers: { cookie: `ms_session=${wrongType}` } }))).status, 302);
  } finally { restore(); }
});

test('login returns no-store 503 for missing or short signing secrets', async () => {
  for (const value of [undefined, 'too-short']) {
    const restore = setEnvironment({ AUTH_SESSION_SECRET: value, GOOGLE_CLIENT_ID: 'client-id' });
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
    return calls === 1 ? Response.json({ access_token: 'access-token' }) : Response.json({ email: 'reader@example.com', email_verified: 'true' });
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
    return Response.json({ email: 'reader@example.com', email_verified: true, name: 'Reader' });
  };
  try {
    const response = responseStub();
    await callback(callbackRequest(await signedStateCookie('/library?tab=saved')), response);
    assert.equal(response.statusCode, 302);
    assert.equal(response.location, '/library?tab=saved');
    assert.equal(response.headers['Cache-Control'], 'no-store');
    assert.equal(requests.length, 2);
    assert.equal(new URLSearchParams(requests[0].options.body).get('code_verifier'), 'pkce-verifier');
    const cookies = response.headers['Set-Cookie'];
    assert.ok(Array.isArray(cookies));
    const sessionValue = cookies.find((value) => value.startsWith('ms_session=')).split(';')[0].slice('ms_session='.length);
    const session = await verifyCookie(sessionValue, secret);
    assert.equal(session.typ, 'session');
    assert.equal(session.email_verified, true);
    assert.equal(session.user.email, 'reader@example.com');
  } finally { globalThis.fetch = originalFetch; restore(); }
});
