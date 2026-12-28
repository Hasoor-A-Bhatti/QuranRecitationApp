import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getVerifiedUrduTafseerSagheerObjectKey } from '../data/urduTafseerSagheerVerified.mjs';

/**
 * Allowed verse-by-verse audio editions in the playerma-audios R2 bucket.
 * Keys map to the legacy `audio/books/quran/<uuid>/{SSS}/{VVV}.mp3` layout.
 * Verified Tafseer-e-Sagheer overrides are resolved per-verse below and fall back here.
 */
export const R2_EDITIONS = Object.freeze({
  urdu: 'e2552ca1970d4903b1b37ff555fc671c',
});

/**
 * Exact verse counts per chapter (1–114) matching `public/data/albums.json`
 * and the R2 bucket layout (Bismillah counted as verse 1 for Surahs 2–8 and 10–114).
 */
export const SURAH_VERSE_COUNTS = Object.freeze([
  7, 287, 201, 177, 121, 166, 207, 76, 129, 110, 124, 112, 44, 53, 100, 129, 112, 111, 99, 136,
  113, 79, 119, 65, 78, 228, 94, 89, 70, 61, 35, 31, 74, 55, 46, 84, 183, 89, 76, 86, 55, 54, 90,
  60, 38, 36, 39, 30, 19, 46, 61, 50, 63, 56, 79, 97, 30, 23, 25, 14, 15, 12, 12, 19, 13, 13, 31,
  53, 53, 45, 29, 29, 21, 57, 41, 32, 51, 41, 47, 43, 30, 20, 37, 26, 23, 18, 20, 27, 31, 21, 16,
  22, 12, 9, 9, 20, 6, 9, 9, 12, 12, 9, 4, 10, 6, 5, 8, 4, 7, 4, 6, 5, 6, 7,
]);

let cachedLocalEnv = null;
let cachedLocalEnvRoot = null;
const PRESIGNED_URL_TTL_SECONDS = 3600;
const PRESIGNED_URL_CACHE_MS = 55 * 60 * 1000;
const presignedUrlCache = new Map();

/**
 * Reads R2_* environment variables from process.env, falling back to `.env.local`
 * when running locally (Vite dev/preview or `node server.mjs`).
 */
export function loadR2Config(rootDir = process.cwd()) {
  if (
    process.env.R2_ENDPOINT &&
    process.env.R2_BUCKET &&
    process.env.R2_ACCESS_KEY_ID &&
    process.env.R2_SECRET_ACCESS_KEY
  ) {
    return {
      endpoint: process.env.R2_ENDPOINT.trim(),
      region: (process.env.R2_REGION || 'auto').trim(),
      bucket: process.env.R2_BUCKET.trim(),
      accessKeyId: process.env.R2_ACCESS_KEY_ID.trim(),
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY.trim(),
    };
  }

  const resolvedRoot = path.resolve(rootDir);
  if (cachedLocalEnv === null || cachedLocalEnvRoot !== resolvedRoot) {
    cachedLocalEnv = {};
    cachedLocalEnvRoot = resolvedRoot;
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
          cachedLocalEnv[key] = val;
        }
      }
    } catch {
      // Ignore unreadable local env file
    }
  }

  const endpoint = (process.env.R2_ENDPOINT || cachedLocalEnv.R2_ENDPOINT || '').trim();
  const region = (process.env.R2_REGION || cachedLocalEnv.R2_REGION || 'auto').trim();
  const bucket = (process.env.R2_BUCKET || cachedLocalEnv.R2_BUCKET || '').trim();
  const accessKeyId = (
    process.env.R2_ACCESS_KEY_ID ||
    cachedLocalEnv.R2_ACCESS_KEY_ID ||
    ''
  ).trim();
  const secretAccessKey = (
    process.env.R2_SECRET_ACCESS_KEY ||
    cachedLocalEnv.R2_SECRET_ACCESS_KEY ||
    ''
  ).trim();

  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    return null;
  }

  return { endpoint, region, bucket, accessKeyId, secretAccessKey };
}

function hmacSha256(key, data) {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data, 'utf8').digest('hex');
}

function encodeRfc3986(str) {
  return encodeURIComponent(str).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

/**
 * Generates an AWS Signature Version 4 presigned GET/HEAD URL for a single R2 object.
 * Pure Node `node:crypto` — zero external dependencies.
 */
export function createR2PresignedGetUrl(
  config,
  objectKey,
  expiresSeconds = 3600,
  method = 'GET'
) {
  const httpMethod = method === 'HEAD' ? 'HEAD' : 'GET';
  const parsed = new URL(config.endpoint);
  const host = parsed.host;

  const encodedKey = objectKey
    .split('/')
    .map((segment) => encodeRfc3986(segment))
    .join('/');
  const canonicalUri = `/${encodeRfc3986(config.bucket)}/${encodedKey}`;

  const now = new Date();
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(now.getUTCDate()).padStart(2, '0');
  const hh = String(now.getUTCHours()).padStart(2, '0');
  const min = String(now.getUTCMinutes()).padStart(2, '0');
  const ss = String(now.getUTCSeconds()).padStart(2, '0');

  const dateStamp = `${yyyy}${mm}${dd}`;
  const amzDate = `${dateStamp}T${hh}${min}${ss}Z`;
  const credentialScope = `${dateStamp}/${config.region}/s3/aws4_request`;

  const queryParams = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', `${config.accessKeyId}/${credentialScope}`],
    ['X-Amz-Date', amzDate],
    ['X-Amz-Expires', String(expiresSeconds)],
    ['X-Amz-SignedHeaders', 'host'],
  ];
  queryParams.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  const canonicalQueryString = queryParams
    .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
    .join('&');

  const canonicalHeaders = `host:${host}\n`;
  const canonicalRequest = [
    httpMethod,
    canonicalUri,
    canonicalQueryString,
    canonicalHeaders,
    'host',
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${config.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, config.region);
  const kService = hmacSha256(kRegion, 's3');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto
    .createHmac('sha256', kSigning)
    .update(stringToSign, 'utf8')
    .digest('hex');

  return `${parsed.origin}${canonicalUri}?${canonicalQueryString}&X-Amz-Signature=${signature}`;
}

function getCachedPresignedUrl(config, objectKey, method = 'GET') {
  const now = Date.now();
  const cacheKey = [
    config.endpoint,
    config.region,
    config.bucket,
    config.accessKeyId,
    method,
    objectKey,
  ].join('|');
  const cached = presignedUrlCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.url;
  }

  if (cached) {
    presignedUrlCache.delete(cacheKey);
  }

  const url = createR2PresignedGetUrl(config, objectKey, PRESIGNED_URL_TTL_SECONDS, method);
  presignedUrlCache.set(cacheKey, {
    url,
    expiresAt: now + PRESIGNED_URL_CACHE_MS,
  });

  for (const [key, value] of presignedUrlCache.entries()) {
    if (value.expiresAt <= now) {
      presignedUrlCache.delete(key);
    }
  }

  while (presignedUrlCache.size > 256) {
    const oldestKey = presignedUrlCache.keys().next().value;
    if (!oldestKey) break;
    presignedUrlCache.delete(oldestKey);
  }

  return url;
}

/**
 * Resolves and validates query parameters for `/api/r2-audio`.
 * Returns either `{ ok: true, objectKey, edition, surah, ayah }` or `{ ok: false, status, error }`.
 */
export function resolveR2AudioRequest(searchParams) {
  const edition = (searchParams.get('edition') || 'urdu').trim().toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(R2_EDITIONS, edition)) {
    return { ok: false, status: 400, error: 'Unsupported audio edition' };
  }
  const editionUuid = R2_EDITIONS[edition];

  const rawSurah = (searchParams.get('surah') || '').trim();
  const rawAyah = (searchParams.get('ayah') || '').trim();
  if (!/^\d{1,3}$/.test(rawSurah)) {
    return { ok: false, status: 400, error: 'Invalid surah number (expected 1-114)' };
  }
  if (!/^\d{1,3}$/.test(rawAyah)) {
    return { ok: false, status: 400, error: 'Invalid ayah number' };
  }

  const surah = Number.parseInt(rawSurah, 10);
  const ayah = Number.parseInt(rawAyah, 10);

  if (surah < 1 || surah > 114) {
    return { ok: false, status: 400, error: 'Invalid surah number (expected 1-114)' };
  }
  const maxAyah = SURAH_VERSE_COUNTS[surah - 1];
  if (ayah < 1 || ayah > maxAyah) {
    return {
      ok: false,
      status: 400,
      error: `Invalid ayah number for surah ${surah} (expected 1-${maxAyah})`,
    };
  }

  const sss = String(surah).padStart(3, '0');
  const vvv = String(ayah).padStart(3, '0');
  const objectKey =
    edition === 'urdu'
      ? getVerifiedUrduTafseerSagheerObjectKey(surah, ayah) ||
        `audio/books/quran/${editionUuid}/${sss}/${vvv}.mp3`
      : `audio/books/quran/${editionUuid}/${sss}/${vvv}.mp3`;

  return { ok: true, objectKey, edition, surah, ayah };
}

function sendJson(req, res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Length', String(Buffer.byteLength(body)));
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v);
  }
  res.end(req.method === 'HEAD' ? undefined : body);
}

const ALLOWED_CAPACITOR_ORIGINS = new Set([
  'capacitor://localhost',
  'ionic://localhost',
  'http://localhost',
  'https://localhost',
]);

function applyCorsHeaders(req, res) {
  const origin = req.headers?.origin;
  if (typeof origin === 'string' && ALLOWED_CAPACITOR_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range');
  }
}

/**
 * Shared Node HTTP request handler for `/api/r2-audio` (used by Vercel, Vite, and server.mjs).
 */
export function handleR2AudioHttp(req, res, rootDir = process.cwd()) {
  applyCorsHeaders(req, res);

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(req, res, 405, { error: 'Method not allowed' }, { Allow: 'GET, HEAD' });
    return;
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(req.url || '/', 'http://localhost');
  } catch {
    sendJson(req, res, 400, { error: 'Invalid request URL' });
    return;
  }

  const resolved = resolveR2AudioRequest(parsedUrl.searchParams);
  if (!resolved.ok) {
    sendJson(req, res, resolved.status, { error: resolved.error });
    return;
  }

  const config = loadR2Config(rootDir);
  if (!config) {
    sendJson(req, res, 503, {
      error:
        'R2 credentials are not configured on the server (set R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY).',
    });
    return;
  }

  const isJsonMode = parsedUrl.searchParams.get('format') === 'json';
  const signMethod = !isJsonMode && req.method === 'HEAD' ? 'HEAD' : 'GET';

  let signedUrl;
  try {
    signedUrl = getCachedPresignedUrl(config, resolved.objectKey, signMethod);
  } catch {
    sendJson(req, res, 503, { error: 'R2 endpoint configuration is invalid on the server.' });
    return;
  }

  // Allow optional JSON mode (?format=json) for debugging/diagnostics
  if (isJsonMode) {
    sendJson(
      req,
      res,
      200,
      { url: signedUrl, expiresIn: PRESIGNED_URL_TTL_SECONDS },
      { 'Cache-Control': 'private, max-age=1800' }
    );
    return;
  }

  res.statusCode = 302;
  res.setHeader('Location', signedUrl);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // Avoid caching HEAD-signed Location headers where a cache could reuse them for GET
  res.setHeader('Cache-Control', req.method === 'HEAD' ? 'no-store' : 'private, max-age=1800');
  res.end();
}
