const encoder = new TextEncoder();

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
