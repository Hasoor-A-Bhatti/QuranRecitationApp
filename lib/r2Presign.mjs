import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Allowed verse-by-verse audio editions in the playerma-audios R2 bucket.
 * - `urdu`: Clean legacy Urdu translation (`audio/books/quran/<uuid>/{SSS}/{VVV}.mp3`, all 6,348 verses, 0 crackling).
 * - `footnote`: Tafseer-e-Sagheer Urdu footnote commentary (`quran-commentary/tafsir_sagheer/ur/gemini-3.8-flash-tts/<voice>/{SSS}/{SSS}_{VVV}.mp3`).
 */
export const R2_EDITIONS = Object.freeze({
  urdu: 'e2552ca1970d4903b1b37ff555fc671c',
  footnote: 'tafsir_sagheer_footnote',
});

/**
 * Default prefix for Tafseer-e-Sagheer Urdu footnote MP3 audio.
 * Layout: `<prefix>/{SSS}/{SSS}_{VVV}.mp3`
 * Can be overridden at runtime via `R2_FOOTNOTE_PREFIX` env var (or `R2_FOOTNOTE_VOICE`).
 */
export const DEFAULT_FOOTNOTE_BASE_PREFIX =
  'quran-commentary/tafsir_sagheer/ur/gemini-3.8-flash-tts';
export const DEFAULT_FOOTNOTE_VOICE = 'charon';
export const DEFAULT_URDU_PRIMARY_PREFIX = `${DEFAULT_FOOTNOTE_BASE_PREFIX}/${DEFAULT_FOOTNOTE_VOICE}`;

/**
 * Safe client-side trim window for uncleaned Gemini 3.8 Flash TTS footnote MP3s (MLS-053):
 * - Head: skips the embedded 44B inner RIFF header pop (~0.00–0.03s).
 * - Tail: stops before the appended 7,716B C2PA/SynthID static burst (~0.16–0.20s).
 * Set R2_FOOTNOTE_CLEANED=1 in env once R2 files are permanently re-encoded cleanly.
 */
export const DEFAULT_FOOTNOTE_TRIM_START_SEC = 0.08;
export const DEFAULT_FOOTNOTE_TRIM_END_SEC = 0.24;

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
const PRIMARY_CACHE_MAX_ENTRIES = 1024;
const PRIMARY_EXISTS_TTL_MS = 15 * 60 * 1000; // Positive hits stay fast in memory for 15m
const PRIMARY_MISSING_TTL_MS = 90 * 1000; // Negative hits expire in 90s so new uploads go live automatically
const PRIMARY_ERROR_BACKOFF_MS = 15 * 1000; // Brief backoff on transient network/5xx errors
const PRIMARY_HEAD_TIMEOUT_MS = 1500;
const FALLBACK_REDIRECT_MAX_AGE_SECONDS = 90;
const PRIMARY_REDIRECT_MAX_AGE_SECONDS = 1800;

const presignedUrlCache = new Map();
const objectExistenceCache = new Map();
const inFlightExistenceChecks = new Map();

function normalizePrefix(raw) {
  return String(raw || '').trim().replace(/^\/+|\/+$/g, '');
}

function resolveFootnotePrefixFromEnv(envObj) {
  const explicit = normalizePrefix(envObj.R2_FOOTNOTE_PREFIX);
  if (explicit) return explicit;
  const voice = normalizePrefix(envObj.R2_FOOTNOTE_VOICE).toLowerCase();
  if (voice === 'charon' || voice === 'sadaltager') {
    return `${DEFAULT_FOOTNOTE_BASE_PREFIX}/${voice}`;
  }
  return DEFAULT_URDU_PRIMARY_PREFIX;
}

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
    const cleaned = process.env.R2_FOOTNOTE_CLEANED === '1';
    return {
      endpoint: process.env.R2_ENDPOINT.trim(),
      region: (process.env.R2_REGION || 'auto').trim(),
      bucket: process.env.R2_BUCKET.trim(),
      accessKeyId: process.env.R2_ACCESS_KEY_ID.trim(),
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY.trim(),
      footnotePrefix: resolveFootnotePrefixFromEnv(process.env),
      footnoteCleaned: cleaned,
      footnoteTrimStartSec: cleaned ? 0 : DEFAULT_FOOTNOTE_TRIM_START_SEC,
      footnoteTrimEndSec: cleaned ? 0 : DEFAULT_FOOTNOTE_TRIM_END_SEC,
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
  const mergedEnv = { ...cachedLocalEnv, ...process.env };
  const footnotePrefix = resolveFootnotePrefixFromEnv(mergedEnv);
  const cleaned = mergedEnv.R2_FOOTNOTE_CLEANED === '1';

  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    return null;
  }

  return {
    endpoint,
    region,
    bucket,
    accessKeyId,
    secretAccessKey,
    footnotePrefix,
    footnoteCleaned: cleaned,
    footnoteTrimStartSec: cleaned ? 0 : DEFAULT_FOOTNOTE_TRIM_START_SEC,
    footnoteTrimEndSec: cleaned ? 0 : DEFAULT_FOOTNOTE_TRIM_END_SEC,
  };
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

function cacheKeyFor(config, objectKey, suffix = '') {
  return [
    config.endpoint,
    config.region,
    config.bucket,
    config.accessKeyId,
    suffix,
    objectKey,
  ].join('|');
}

function getCachedPresignedUrl(config, objectKey, method = 'GET') {
  const now = Date.now();
  const cacheKey = cacheKeyFor(config, objectKey, method);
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

function setExistenceCache(cacheKey, exists, ttlMs) {
  const now = Date.now();
  if (objectExistenceCache.has(cacheKey)) {
    objectExistenceCache.delete(cacheKey);
  }
  objectExistenceCache.set(cacheKey, {
    exists,
    expiresAt: now + ttlMs,
  });

  for (const [key, value] of objectExistenceCache.entries()) {
    if (value.expiresAt <= now) {
      objectExistenceCache.delete(key);
    }
  }

  while (objectExistenceCache.size > PRIMARY_CACHE_MAX_ENTRIES) {
    const oldestKey = objectExistenceCache.keys().next().value;
    if (!oldestKey) break;
    objectExistenceCache.delete(oldestKey);
  }
}

/**
 * Checks whether an object currently exists in R2 via a fast presigned HEAD request.
 * Positive hits are cached 15m; negative hits (404) are cached 90s so newly uploaded
 * TTS MP3 files switch over automatically without redeploys or hardcoded verse lists.
 */
export async function checkR2ObjectExists(config, objectKey, fetchImpl = fetch) {
  const now = Date.now();
  const cacheKey = cacheKeyFor(config, objectKey, 'EXISTS');
  const cached = objectExistenceCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.exists;
  }

  const inFlight = inFlightExistenceChecks.get(cacheKey);
  if (inFlight) {
    return inFlight;
  }

  const checkPromise = (async () => {
    try {
      const headUrl = getCachedPresignedUrl(config, objectKey, 'HEAD');
      const response = await fetchImpl(headUrl, {
        method: 'HEAD',
        signal: AbortSignal.timeout(PRIMARY_HEAD_TIMEOUT_MS),
      });

      if (response.ok) {
        setExistenceCache(cacheKey, true, PRIMARY_EXISTS_TTL_MS);
        return true;
      }

      if (response.status === 404 || response.status === 403) {
        setExistenceCache(cacheKey, false, PRIMARY_MISSING_TTL_MS);
        return false;
      }

      // Transient non-404 status (e.g. 429/5xx): short backoff, fall back cleanly
      setExistenceCache(cacheKey, false, PRIMARY_ERROR_BACKOFF_MS);
      return false;
    } catch {
      // Timeout or network hiccup: brief backoff, fall back cleanly to legacy audio
      setExistenceCache(cacheKey, false, PRIMARY_ERROR_BACKOFF_MS);
      return false;
    } finally {
      inFlightExistenceChecks.delete(cacheKey);
    }
  })();

  inFlightExistenceChecks.set(cacheKey, checkPromise);
  return checkPromise;
}

/**
 * Clears in-memory existence/URL caches (useful for unit tests).
 */
export function clearR2Caches() {
  presignedUrlCache.clear();
  objectExistenceCache.clear();
  inFlightExistenceChecks.clear();
}

/**
 * Resolves and validates query parameters for `/api/r2-audio`.
 * - `edition=urdu` ALWAYS maps to the clean legacy translation MP3 (`audio/books/quran/e2552ca1.../{SSS}/{VVV}.mp3`).
 * - `edition=footnote` maps to the Tafseer-e-Sagheer footnote commentary MP3 (`quran-commentary/.../{SSS}/{SSS}_{VVV}.mp3`).
 */
export function resolveR2AudioRequest(searchParams, footnotePrefix = DEFAULT_URDU_PRIMARY_PREFIX) {
  const edition = (searchParams.get('edition') || 'urdu').trim().toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(R2_EDITIONS, edition)) {
    return { ok: false, status: 400, error: 'Unsupported audio edition' };
  }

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

  if (edition === 'footnote') {
    const normalizedFootnote = normalizePrefix(footnotePrefix) || DEFAULT_URDU_PRIMARY_PREFIX;
    const footnoteMp3Key = `${normalizedFootnote}/${sss}/${sss}_${vvv}.mp3`;
    const footnoteWavKey = `${normalizedFootnote}/${sss}/${sss}_${vvv}.wav`;
    return {
      ok: true,
      edition,
      surah,
      ayah,
      primaryObjectKey: footnoteMp3Key,
      fallbackObjectKey: footnoteWavKey,
      footnoteMp3Key,
      footnoteWavKey,
      objectKey: footnoteMp3Key,
    };
  }

  const editionUuid = R2_EDITIONS[edition];
  const urduObjectKey = `audio/books/quran/${editionUuid}/${sss}/${vvv}.mp3`;
  return {
    ok: true,
    edition,
    surah,
    ayah,
    primaryObjectKey: null,
    fallbackObjectKey: urduObjectKey,
    objectKey: urduObjectKey,
  };
}

/**
 * Resolves the R2 object key:
 * - For `urdu`: ALWAYS clean legacy Urdu translation (6,348 verses, 0 crackling).
 * - For `footnote`: checks `.mp3` AND `.wav` in parallel (1 HEAD round-trip), preferring `.mp3`.
 *   Falls back to `.wav` (`needsWavClean: !config.footnoteCleaned`) if `.mp3` is missing.
 */
export async function resolvePreferredR2ObjectKey(config, resolved, fetchImpl = fetch) {
  if (resolved.edition === 'footnote') {
    const mp3Key = resolved.footnoteMp3Key || resolved.objectKey;
    const wavKey = resolved.footnoteWavKey || mp3Key.replace(/\.mp3$/i, '.wav');
    const [mp3Exists, wavExists] = await Promise.all([
      checkR2ObjectExists(config, mp3Key, fetchImpl),
      checkR2ObjectExists(config, wavKey, fetchImpl),
    ]);
    if (mp3Exists) {
      return {
        available: true,
        objectKey: mp3Key,
        source: 'footnote_mp3',
        audioFormat: 'mp3',
        needsWavClean: false,
      };
    }
    if (wavExists) {
      return {
        available: true,
        objectKey: wavKey,
        source: 'footnote_wav',
        audioFormat: 'wav',
        needsWavClean: !config.footnoteCleaned,
      };
    }
    return {
      available: false,
      objectKey: mp3Key,
      source: 'missing',
      audioFormat: null,
      needsWavClean: false,
    };
  }
  return {
    available: true,
    objectKey: resolved.objectKey,
    source: 'legacy_urdu',
    audioFormat: 'mp3',
    needsWavClean: false,
  };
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
export async function handleR2AudioHttp(req, res, rootDir = process.cwd()) {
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

  const config = loadR2Config(rootDir);
  const resolved = resolveR2AudioRequest(parsedUrl.searchParams, config?.footnotePrefix);
  if (!resolved.ok) {
    sendJson(req, res, resolved.status, { error: resolved.error });
    return;
  }

  if (!config) {
    sendJson(req, res, 503, {
      error:
        'R2 credentials are not configured on the server (set R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY).',
    });
    return;
  }

  const isJsonMode = parsedUrl.searchParams.get('format') === 'json';
  const signMethod = !isJsonMode && req.method === 'HEAD' ? 'HEAD' : 'GET';

  let selected;
  try {
    selected = await resolvePreferredR2ObjectKey(config, resolved);
  } catch {
    sendJson(req, res, 503, { error: 'R2 endpoint configuration is invalid on the server.' });
    return;
  }

  // Missing footnote: return clean 200 { available: false } in JSON mode (zero red console errors)
  // and 204 No Content in non-JSON mode so missing footnotes skip silently.
  if (!selected.available) {
    if (isJsonMode) {
      sendJson(
        req,
        res,
        200,
        {
          available: false,
          edition: resolved.edition,
          source: 'missing',
          audioFormat: null,
          needsWavClean: false,
          key: selected.objectKey,
          trimStartSec: 0,
          trimEndSec: 0,
        },
        { 'Cache-Control': `private, max-age=${FALLBACK_REDIRECT_MAX_AGE_SECONDS}` }
      );
      return;
    }
    res.statusCode = 204;
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Audio-Source', 'missing');
    res.setHeader('X-Footnote-Available', 'false');
    res.setHeader('Cache-Control', `private, max-age=${FALLBACK_REDIRECT_MAX_AGE_SECONDS}`);
    res.end();
    return;
  }

  let signedUrl;
  try {
    signedUrl = getCachedPresignedUrl(config, selected.objectKey, signMethod);
  } catch {
    sendJson(req, res, 503, { error: 'R2 endpoint configuration is invalid on the server.' });
    return;
  }

  const isFootnote = resolved.edition === 'footnote';
  const trimStartSec = isFootnote ? config.footnoteTrimStartSec : 0;
  const trimEndSec = isFootnote ? config.footnoteTrimEndSec : 0;
  const maxAge = PRIMARY_REDIRECT_MAX_AGE_SECONDS;

  // Allow optional JSON mode (?format=json) for clean footnote availability checks & diagnostics
  if (isJsonMode) {
    sendJson(
      req,
      res,
      200,
      {
        available: true,
        edition: resolved.edition,
        url: signedUrl,
        expiresIn: PRESIGNED_URL_TTL_SECONDS,
        source: selected.source,
        audioFormat: selected.audioFormat,
        needsWavClean: Boolean(selected.needsWavClean),
        key: selected.objectKey,
        trimStartSec,
        trimEndSec,
      },
      { 'Cache-Control': `private, max-age=${maxAge}` }
    );
    return;
  }

  res.statusCode = 302;
  res.setHeader('Location', signedUrl);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Audio-Source', selected.source);
  if (selected.audioFormat) {
    res.setHeader('X-Audio-Format', selected.audioFormat);
  }
  if (isFootnote) {
    res.setHeader('X-Footnote-Available', 'true');
    res.setHeader('X-Trim-Start', String(trimStartSec));
    res.setHeader('X-Trim-End', String(trimEndSec));
  }
  // Avoid caching HEAD-signed Location headers where a cache could reuse them for GET
  res.setHeader('Cache-Control', req.method === 'HEAD' ? 'no-store' : `private, max-age=${maxAge}`);
  res.end();
}
