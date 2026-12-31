const encoder = new TextEncoder();
export const CAPACITOR_ORIGINS = Object.freeze(['capacitor://localhost', 'ionic://localhost', 'http://localhost', 'https://localhost']);

function bytesToBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function base64UrlToBytes(value) {
  if (!/^[A-Za-z0-9_-]*$/.test(value)) throw new Error('Invalid base64url');
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function encodeJson(value) {
  return bytesToBase64Url(encoder.encode(JSON.stringify(value)));
}

function decodeJson(value) {
  return JSON.parse(new TextDecoder().decode(base64UrlToBytes(value)));
}

async function hmac(secret, value) {
  if (!secret || typeof secret !== 'string' || secret.length < 32) {
    throw new Error('AUTH_SESSION_SECRET must contain at least 32 characters');
  }
  const key = await crypto.subtle.importKey(
    'raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(value)));
}

export function constantTimeEqual(left, right) {
  const a = typeof left === 'string' ? encoder.encode(left) : left;
  const b = typeof right === 'string' ? encoder.encode(right) : right;
  const length = Math.max(a.length, b.length);
  let difference = a.length ^ b.length;
  for (let i = 0; i < length; i += 1) difference |= (a[i % (a.length || 1)] || 0) ^ (b[i % (b.length || 1)] || 0);
  return difference === 0;
}

export async function signCookie(payload, secret) {
  const body = encodeJson(payload);
  return `${body}.${bytesToBase64Url(await hmac(secret, body))}`;
}

export async function verifyCookie(token, secret, now = Date.now()) {
  if (typeof token !== 'string' || token.length > 8192) return null;
  const separator = token.lastIndexOf('.');
  if (separator <= 0) return null;
  const body = token.slice(0, separator);
  const supplied = token.slice(separator + 1);
  let expected;
  try {
    expected = bytesToBase64Url(await hmac(secret, body));
  } catch {
    return null;
  }
  if (!constantTimeEqual(supplied, expected)) return null;
  try {
    const payload = decodeJson(body);
    if (!payload || typeof payload !== 'object' || !Number.isFinite(payload.exp) || payload.exp <= Math.floor(now / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function randomBase64Url(byteLength = 32) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

export async function createPkceChallenge(verifier) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(verifier));
  return bytesToBase64Url(new Uint8Array(digest));
}

export function safeRelativeRedirect(candidate, fallback = '/') {
  if (typeof candidate !== 'string' || candidate.length === 0 || encoder.encode(candidate).byteLength > 512) return fallback;
  if (!candidate.startsWith('/') || candidate.startsWith('//') || candidate.includes('\\') || /[\u0000-\u001f\u007f]/.test(candidate)) return fallback;
  try {
    const parsed = new URL(candidate, 'https://auth.invalid');
    if (parsed.origin !== 'https://auth.invalid' || parsed.pathname.startsWith('//')) return fallback;
    if (parsed.pathname === '/api' || parsed.pathname.startsWith('/api/') || parsed.pathname === '/login' || parsed.pathname.startsWith('/login/')) return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}

export function isAllowedGoogleAccount(email, env = {}) {
  const normalized = String(email || '').trim().toLowerCase();
  if (!normalized || !normalized.includes('@')) return false;
  const emails = String(env.AUTH_ALLOWED_EMAILS || '').split(',').map((item) => item.trim().toLowerCase()).filter(Boolean);
  const domains = String(env.AUTH_ALLOWED_DOMAINS || '').split(',').map((item) => item.trim().toLowerCase().replace(/^@/, '')).filter(Boolean);
  if (emails.length || domains.length) {
    const domain = normalized.slice(normalized.lastIndexOf('@') + 1);
    return emails.includes(normalized) || domains.includes(domain);
  }
  return true;
}

export function hasEmailAllowlist(env = {}) {
  return Boolean(
    String(env.AUTH_ALLOWED_EMAILS || '').split(',').some((value) => value.trim()) ||
    String(env.AUTH_ALLOWED_DOMAINS || '').split(',').some((value) => value.trim())
  );
}

export function isAllowedProviderAccount(provider, claims, env = {}) {
  const email = typeof claims?.email === 'string' ? claims.email.trim().toLowerCase() : '';
  const emailVerified = claims?.email_verified === true || (provider === 'apple' && claims?.email_verified === 'true');
  const emailRules = hasEmailAllowlist(env);
  const tenantIds = String(env.AUTH_ALLOWED_TENANT_IDS || '').split(',').map((value) => value.trim().toLowerCase()).filter(Boolean);
  const tenantRules = tenantIds.length > 0;
  if (!emailRules && !tenantRules) return true;
  if (!email || !emailVerified) return false;
  if (provider === 'microsoft') {
    const tenantMatches = tenantRules && tenantIds.includes(String(claims.tid || '').toLowerCase());
    return tenantMatches && (!emailRules || isAllowedGoogleAccount(email, env));
  }
  if (!emailRules) return false;
  return isAllowedGoogleAccount(email, env);
}

export const PROVIDERS = ['apple', 'google', 'microsoft'];

export function providerConfigured(provider, env = process.env) {
  const sessionReady = typeof env.AUTH_SESSION_SECRET === 'string' && env.AUTH_SESSION_SECRET.length >= 32;
  return sessionReady && providerCredentialsConfigured(provider, env);
}

export function providerCredentialsConfigured(provider, env = process.env) {
  if (provider === 'google') return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
  if (provider === 'microsoft') return Boolean(env.MICROSOFT_CLIENT_ID && env.MICROSOFT_CLIENT_SECRET);
  if (provider === 'apple') return Boolean(env.APPLE_CLIENT_ID && env.APPLE_TEAM_ID && env.APPLE_KEY_ID && env.APPLE_PRIVATE_KEY);
  return false;
}

export function callbackPath(provider) {
  return provider === 'google' ? '/api/auth/callback' : `/api/auth/callback/${provider}`;
}

export function requestUrlForAuth(req) {
  const host = req.headers.host || 'localhost';
  const forwarded = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  let localHost = false;
  try { localHost = ['localhost', '127.0.0.1'].includes(new URL(`http://${host}`).hostname); } catch { /* invalid host is rejected by URL below */ }
  const protocol = forwarded || (localHost && process.env.VERCEL !== '1' ? 'http' : 'https');
  return new URL(req.url, `${protocol}://${host}`);
}

export function authCookieAttributes(req, url, sameSite = 'Lax') {
  const localHttp = url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname) && process.env.VERCEL !== '1';
  return `Path=/; HttpOnly;${localHttp ? '' : ' Secure;'} SameSite=${sameSite}`;
}

export function makeProviderAuthorizationUrl(provider, { clientId, redirectUri, state, challenge, nonce }) {
  let endpoint;
  let values;
  if (provider === 'google') {
    endpoint = 'https://accounts.google.com/o/oauth2/v2/auth';
    values = { client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: 'openid email profile', state, code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account', nonce };
  } else if (provider === 'microsoft') {
    endpoint = 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize';
    values = { client_id: clientId, redirect_uri: redirectUri, response_type: 'code', response_mode: 'query', scope: 'openid profile email', state, code_challenge: challenge, code_challenge_method: 'S256', nonce };
  } else if (provider === 'apple') {
    endpoint = 'https://appleid.apple.com/auth/authorize';
    values = { client_id: clientId, redirect_uri: redirectUri, response_type: 'code', response_mode: 'form_post', scope: 'name email', state, nonce };
  } else throw new Error('Unsupported provider');
  const url = new URL(endpoint);
  url.search = new URLSearchParams(values).toString();
  return url.toString();
}

function base64url(bytes) { return bytesToBase64Url(bytes); }
function decodeBase64(value) { return Uint8Array.from(atob(value), (char) => char.charCodeAt(0)); }

export async function createAppleClientSecret(env = process.env, now = Date.now()) {
  const keyId = env.APPLE_KEY_ID;
  const teamId = env.APPLE_TEAM_ID;
  const clientId = env.APPLE_CLIENT_ID;
  const pem = String(env.APPLE_PRIVATE_KEY || '').replace(/\\n/g, '\n');
  const encoded = pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, '');
  if (!keyId || !teamId || !clientId || !encoded) throw new Error('Apple sign-in is not configured');
  const key = await crypto.subtle.importKey('pkcs8', decodeBase64(encoded), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const header = base64url(encoder.encode(JSON.stringify({ alg: 'ES256', kid: keyId, typ: 'JWT' })));
  const issued = Math.floor(now / 1000);
  const payload = base64url(encoder.encode(JSON.stringify({ iss: teamId, iat: issued, exp: issued + 300, aud: 'https://appleid.apple.com', sub: clientId })));
  const input = `${header}.${payload}`;
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, encoder.encode(input));
  return `${input}.${base64url(new Uint8Array(signature))}`;
}

export async function verifyAppleIdentityToken(token, clientId, fetchImpl = fetch, now = Date.now()) {
  if (typeof token !== 'string') throw new Error('Missing Apple identity token');
  const pieces = token.split('.');
  if (pieces.length !== 3) throw new Error('Invalid Apple identity token');
  const header = decodeJson(pieces[0]);
  const claims = decodeJson(pieces[1]);
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') throw new Error('Invalid Apple token header');
  let response;
  try { response = await fetchImpl('https://appleid.apple.com/auth/keys', { headers: { Accept: 'application/json' } }); }
  catch (error) { error.code = 'AUTH_PROVIDER_UNAVAILABLE'; throw error; }
  if (!response.ok) { const error = new Error('Could not load Apple signing keys'); error.code = 'AUTH_PROVIDER_UNAVAILABLE'; throw error; }
  const keySet = await response.json();
  const jwk = keySet.keys?.find((item) => item.kid === header.kid && item.kty === 'RSA');
  if (!jwk) throw new Error('Unknown Apple signing key');
  const publicKey = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', publicKey, base64UrlToBytes(pieces[2]), encoder.encode(`${pieces[0]}.${pieces[1]}`));
  const allowedAudiences = Array.isArray(clientId) ? clientId : [clientId];
  if (!valid || claims.iss !== 'https://appleid.apple.com' || !allowedAudiences.includes(claims.aud) || !Number.isFinite(claims.exp) || claims.exp <= Math.floor(now / 1000) || typeof claims.sub !== 'string') throw new Error('Invalid Apple identity claims');
  return claims;
}

export function validSession(payload) {
  if (!payload || payload.typ !== 'session') return false;
  // Accept unexpired Google sessions minted before provider IDs were added.
  if (!payload.provider && payload.email_verified === true) return true;
  if (typeof payload.sub !== 'string' || !payload.sub) return false;
  return payload.provider === 'google' ? payload.email_verified === true : ['apple', 'microsoft'].includes(payload.provider);
}

function headerValue(req, name) {
  if (typeof req?.headers?.get === 'function') return req.headers.get(name) || '';
  return req?.headers?.[name.toLowerCase()] || req?.headers?.[name] || '';
}

export function applyCapacitorCors(req, res) {
  const origin = headerValue(req, 'origin');
  const allowed = CAPACITOR_ORIGINS.includes(origin);
  res.setHeader('Vary', 'Origin');
  if (allowed) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Requested-With');
    res.setHeader('Access-Control-Allow-Methods', 'GET, PUT, POST, DELETE, OPTIONS');
  }
  return allowed;
}

export function handleCapacitorPreflight(req, res) {
  const method = req?.method || '';
  if (method.toUpperCase() !== 'OPTIONS') return false;
  const allowed = applyCapacitorCors(req, res);
  if (!allowed) return res.status(403).end();
  return res.status(204).end();
}

export async function verifySessionToken(token, secret, now = Date.now()) {
  const payload = await verifyCookie(token, secret, now);
  return validSession(payload) ? payload : null;
}

export async function getSessionFromRequest(req, secret = process.env.AUTH_SESSION_SECRET) {
  const authorization = headerValue(req, 'authorization');
  const bearer = /^Bearer\s+(.+)$/i.exec(authorization)?.[1]?.trim() || '';
  const cookieHeader = headerValue(req, 'cookie');
  let cookie = '';
  for (const part of String(cookieHeader).split(';')) {
    const index = part.indexOf('=');
    if (index > 0 && part.slice(0, index).trim() === 'ms_session') { cookie = part.slice(index + 1).trim(); break; }
  }
  const bearerSession = bearer ? await verifySessionToken(bearer, secret) : null;
  return bearerSession || await verifySessionToken(cookie, secret);
}

export async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
