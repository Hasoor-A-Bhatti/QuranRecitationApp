import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const SESSION_COOKIE_NAME = 'qiraah_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days
const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const VALID_ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);

const localEnvCache = new Map();
let jwksCache = { keys: new Map(), expiresAt: 0 };

function loadLocalEnv(rootDir = process.cwd()) {
  const resolvedRoot = path.resolve(rootDir);
  if (localEnvCache.has(resolvedRoot)) {
    return localEnvCache.get(resolvedRoot);
  }
  const parsed = {};
  const envPath = path.resolve(resolvedRoot, '.env.local');
  try {
    if (fs.existsSync(envPath)) {
      const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eqIdx = line.indexOf('=');
        if (eqIdx === -1) continue;
        const key = line.slice(0, eqIdx).trim();
        let val = line.slice(eqIdx + 1).trim();
        if (
          (val.startsWith('"') && val.endsWith('"')) ||
          (val.startsWith("'") && val.endsWith("'"))
        ) {
          val = val.slice(1, -1);
        }
        parsed[key] = val;
      }
    }
  } catch {
    // Ignore unreadable local env file
  }
  localEnvCache.set(resolvedRoot, parsed);
  return parsed;
}

export function loadAuthConfig(rootDir = process.cwd()) {
  const local = loadLocalEnv(rootDir);
  const clientId = (
    process.env.GOOGLE_CLIENT_ID ||
    process.env.VITE_GOOGLE_CLIENT_ID ||
    local.GOOGLE_CLIENT_ID ||
    local.VITE_GOOGLE_CLIENT_ID ||
    ''
  ).trim();

  const explicitSecret = (
    process.env.AUTH_SESSION_SECRET ||
    local.AUTH_SESSION_SECRET ||
    ''
  ).trim();

  let sessionSecret = explicitSecret;
  if (!sessionSecret && clientId) {
    // Deterministic server-only fallback secret derived from server env vars
    const seed =
      (process.env.R2_SECRET_ACCESS_KEY || local.R2_SECRET_ACCESS_KEY || '') +
      ':' +
      clientId +
      ':qiraah-sso-v1';
    sessionSecret = crypto.createHash('sha256').update(seed, 'utf8').digest('hex');
  }

  return {
    clientId: clientId || null,
    sessionSecret: sessionSecret || null,
  };
}

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input, 'utf8');
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecodeToBuffer(str) {
  const normalized = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64');
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = v;
  }
  return out;
}

function isSecureRequest(req) {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  if (proto === 'https') return true;
  return Boolean(req.socket && req.socket.encrypted);
}

export function createSessionToken(user, sessionSecret) {
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = {
    sub: String(user.sub),
    email: String(user.email),
    name: String(user.name || user.email.split('@')[0]),
    picture: typeof user.picture === 'string' ? user.picture : '',
    iat: nowSec,
    exp: nowSec + SESSION_TTL_SECONDS,
  };
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto
    .createHmac('sha256', sessionSecret)
    .update(encodedPayload, 'utf8')
    .digest();
  return `${encodedPayload}.${base64UrlEncode(sig)}`;
}

export function verifySessionToken(token, sessionSecret) {
  if (!token || !sessionSecret || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, encodedSig] = parts;
  if (!encodedPayload || !encodedSig) return null;

  try {
    const expectedSig = crypto
      .createHmac('sha256', sessionSecret)
      .update(encodedPayload, 'utf8')
      .digest();
    const providedSig = base64UrlDecodeToBuffer(encodedSig);
    if (expectedSig.length !== providedSig.length) return null;
    if (!crypto.timingSafeEqual(expectedSig, providedSig)) return null;

    const payload = JSON.parse(base64UrlDecodeToBuffer(encodedPayload).toString('utf8'));
    const nowSec = Math.floor(Date.now() / 1000);
    if (
      !payload ||
      typeof payload !== 'object' ||
      typeof payload.sub !== 'string' ||
      typeof payload.email !== 'string' ||
      typeof payload.exp !== 'number' ||
      payload.exp <= nowSec
    ) {
      return null;
    }

    return {
      sub: payload.sub,
      email: payload.email,
      name: typeof payload.name === 'string' ? payload.name : payload.email.split('@')[0],
      picture: typeof payload.picture === 'string' ? payload.picture : '',
    };
  } catch {
    return null;
  }
}

export function getSessionUserFromRequest(req, rootDir = process.cwd()) {
  const { sessionSecret } = loadAuthConfig(rootDir);
  if (!sessionSecret) return null;
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  return verifySessionToken(rawToken, sessionSecret);
}

async function fetchGooglePublicKey(kid) {
  const now = Date.now();
  if (jwksCache.expiresAt > now && jwksCache.keys.has(kid)) {
    return jwksCache.keys.get(kid);
  }

  const resp = await fetch(GOOGLE_JWKS_URL, {
    headers: { Accept: 'application/json' },
  });
  if (!resp.ok) {
    throw new Error(`Failed to fetch Google JWKS (HTTP ${resp.status})`);
  }

  const data = await resp.json();
  const keys = new Map();
  if (data && Array.isArray(data.keys)) {
    for (const jwk of data.keys) {
      if (jwk && typeof jwk.kid === 'string') {
        keys.set(jwk.kid, crypto.createPublicKey({ key: jwk, format: 'jwk' }));
      }
    }
  }

  const cc = resp.headers.get('cache-control') || '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cc);
  const maxAgeSec = maxAgeMatch ? Math.min(3600, Math.max(60, parseInt(maxAgeMatch[1], 10))) : 600;
  jwksCache = { keys, expiresAt: Date.now() + maxAgeSec * 1000 };

  return keys.get(kid) || null;
}

/**
 * Cryptographically verifies a Google Identity Services RS256 ID token against Google's JWKS.
 * Accepts any valid, email-verified Google account matching `expectedClientId`.
 */
export async function verifyGoogleIdToken(credential, expectedClientId) {
  if (!credential || typeof credential !== 'string') {
    throw new Error('Missing Google credential token');
  }
  const parts = credential.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Google ID token');
  }
  const [encodedHeader, encodedPayload, encodedSignature] = parts;

  let header;
  let payload;
  try {
    header = JSON.parse(base64UrlDecodeToBuffer(encodedHeader).toString('utf8'));
    payload = JSON.parse(base64UrlDecodeToBuffer(encodedPayload).toString('utf8'));
  } catch {
    throw new Error('Invalid Google ID token encoding');
  }

  if (!header || header.alg !== 'RS256' || typeof header.kid !== 'string') {
    throw new Error('Unsupported Google ID token algorithm');
  }

  const publicKey = await fetchGooglePublicKey(header.kid);
  if (!publicKey) {
    throw new Error('Unable to match Google signing key');
  }

  const signingInput = Buffer.from(`${encodedHeader}.${encodedPayload}`, 'utf8');
  const signature = base64UrlDecodeToBuffer(encodedSignature);
  const verified = crypto.verify('RSA-SHA256', signingInput, publicKey, signature);
  if (!verified) {
    throw new Error('Invalid Google ID token signature');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!VALID_ISSUERS.has(payload.iss)) {
    throw new Error('Invalid Google token issuer');
  }
  if (payload.aud !== expectedClientId) {
    throw new Error('Google token audience mismatch');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec - 60) {
    throw new Error('Google sign-in token has expired');
  }
  if (typeof payload.sub !== 'string' || !payload.sub) {
    throw new Error('Missing Google account subject');
  }
  if (typeof payload.email !== 'string' || !payload.email) {
    throw new Error('Google account email is missing');
  }
  if (payload.email_verified !== true) {
    throw new Error('Google account email must be verified');
  }

  return {
    sub: payload.sub,
    email: payload.email,
    name: typeof payload.name === 'string' && payload.name.trim() ? payload.name.trim() : payload.email.split('@')[0],
    picture: typeof payload.picture === 'string' ? payload.picture : '',
  };
}

function sendJson(req, res, statusCode, bodyObj, extraHeaders = {}) {
  const payload = JSON.stringify(bodyObj);
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v);
  }
  res.setHeader('Content-Length', String(Buffer.byteLength(payload)));
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  res.end(payload);
}

async function readJsonBody(req, maxBytes = 32 * 1024) {
  // Vercel's Node runtime may pre-parse req.body
  if (req.body && typeof req.body === 'object') {
    return req.body;
  }
  if (typeof req.body === 'string' && req.body.length > 0) {
    return JSON.parse(req.body);
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      throw new Error('Request payload too large');
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

function buildCookieHeader(value, maxAgeSeconds, secure) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${value}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (secure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function handleAuthMeHttp(req, res, rootDir = process.cwd()) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(req, res, 405, { error: 'Method not allowed' }, { Allow: 'GET, HEAD' });
    return;
  }
  const { clientId } = loadAuthConfig(rootDir);
  const user = getSessionUserFromRequest(req, rootDir);
  sendJson(req, res, 200, {
    configured: Boolean(clientId),
    clientId,
    user,
  });
}

export async function handleGoogleSignInHttp(req, res, rootDir = process.cwd()) {
  if (req.method !== 'POST') {
    sendJson(req, res, 405, { error: 'Method not allowed' }, { Allow: 'POST' });
    return;
  }

  const { clientId, sessionSecret } = loadAuthConfig(rootDir);
  if (!clientId || !sessionSecret) {
    sendJson(req, res, 503, {
      error: 'Google SSO is not configured on the server (set GOOGLE_CLIENT_ID).',
    });
    return;
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    sendJson(req, res, 400, { error: 'Invalid JSON request body' });
    return;
  }

  const credential = body && typeof body.credential === 'string' ? body.credential : '';
  try {
    const user = await verifyGoogleIdToken(credential, clientId);
    const sessionToken = createSessionToken(user, sessionSecret);
    const cookie = buildCookieHeader(sessionToken, SESSION_TTL_SECONDS, isSecureRequest(req));
    sendJson(req, res, 200, { user }, { 'Set-Cookie': cookie });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Google sign-in verification failed';
    sendJson(req, res, 401, { error: message });
  }
}

export function handleLogoutHttp(req, res) {
  if (req.method !== 'POST') {
    sendJson(req, res, 405, { error: 'Method not allowed' }, { Allow: 'POST' });
    return;
  }
  const cookie = buildCookieHeader('', 0, isSecureRequest(req));
  sendJson(req, res, 200, { ok: true }, { 'Set-Cookie': cookie });
}
