import { neon } from '@neondatabase/serverless';
import { readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';

export const ALBUMS = [{"slug":"001-al-fatihah","verseCount":7},{"slug":"002-al-baqarah","verseCount":287},{"slug":"003-ali-imran","verseCount":201},{"slug":"004-an-nisa","verseCount":177},{"slug":"005-al-maidah","verseCount":121},{"slug":"006-al-anam","verseCount":166},{"slug":"007-al-araf","verseCount":207},{"slug":"008-al-anfal","verseCount":76},{"slug":"009-at-tawbah","verseCount":129},{"slug":"010-yunus","verseCount":110},{"slug":"011-hud","verseCount":124},{"slug":"012-yusuf","verseCount":112},{"slug":"013-ar-rad","verseCount":44},{"slug":"014-ibrahim","verseCount":53},{"slug":"015-al-hijr","verseCount":100},{"slug":"016-an-nahl","verseCount":129},{"slug":"017-al-isra","verseCount":112},{"slug":"018-al-kahf","verseCount":111},{"slug":"019-maryam","verseCount":99},{"slug":"020-taha","verseCount":136},{"slug":"021-al-anbya","verseCount":113},{"slug":"022-al-hajj","verseCount":79},{"slug":"023-al-muminun","verseCount":119},{"slug":"024-an-nur","verseCount":65},{"slug":"025-al-furqan","verseCount":78},{"slug":"026-ash-shuara","verseCount":228},{"slug":"027-an-naml","verseCount":94},{"slug":"028-al-qasas","verseCount":89},{"slug":"029-al-ankabut","verseCount":70},{"slug":"030-ar-rum","verseCount":61},{"slug":"031-luqman","verseCount":35},{"slug":"032-as-sajdah","verseCount":31},{"slug":"033-al-ahzab","verseCount":74},{"slug":"034-saba","verseCount":55},{"slug":"035-fatir","verseCount":46},{"slug":"036-ya-sin","verseCount":84},{"slug":"037-as-saffat","verseCount":183},{"slug":"038-sad","verseCount":89},{"slug":"039-az-zumar","verseCount":76},{"slug":"040-ghafir","verseCount":86},{"slug":"041-fussilat","verseCount":55},{"slug":"042-ash-shura","verseCount":54},{"slug":"043-az-zukhruf","verseCount":90},{"slug":"044-ad-dukhan","verseCount":60},{"slug":"045-al-jathiyah","verseCount":38},{"slug":"046-al-ahqaf","verseCount":36},{"slug":"047-muhammad","verseCount":39},{"slug":"048-al-fath","verseCount":30},{"slug":"049-al-hujurat","verseCount":19},{"slug":"050-qaf","verseCount":46},{"slug":"051-adh-dhariyat","verseCount":61},{"slug":"052-at-tur","verseCount":50},{"slug":"053-an-najm","verseCount":63},{"slug":"054-al-qamar","verseCount":56},{"slug":"055-ar-rahman","verseCount":79},{"slug":"056-al-waqiah","verseCount":97},{"slug":"057-al-hadid","verseCount":30},{"slug":"058-al-mujadila","verseCount":23},{"slug":"059-al-hashr","verseCount":25},{"slug":"060-al-mumtahanah","verseCount":14},{"slug":"061-as-saf","verseCount":15},{"slug":"062-al-jumuah","verseCount":12},{"slug":"063-al-munafiqun","verseCount":12},{"slug":"064-at-taghabun","verseCount":19},{"slug":"065-at-talaq","verseCount":13},{"slug":"066-at-tahrim","verseCount":13},{"slug":"067-al-mulk","verseCount":31},{"slug":"068-al-qalam","verseCount":53},{"slug":"069-al-haqqah","verseCount":53},{"slug":"070-al-maarij","verseCount":45},{"slug":"071-nuh","verseCount":29},{"slug":"072-al-jinn","verseCount":29},{"slug":"073-al-muzzammil","verseCount":21},{"slug":"074-al-muddaththir","verseCount":57},{"slug":"075-al-qiyamah","verseCount":41},{"slug":"076-al-insan","verseCount":32},{"slug":"077-al-mursalat","verseCount":51},{"slug":"078-an-naba","verseCount":41},{"slug":"079-an-naziat","verseCount":47},{"slug":"080-abasa","verseCount":43},{"slug":"081-at-takwir","verseCount":30},{"slug":"082-al-infitar","verseCount":20},{"slug":"083-al-mutaffifin","verseCount":37},{"slug":"084-al-inshiqaq","verseCount":26},{"slug":"085-al-buruj","verseCount":23},{"slug":"086-at-tariq","verseCount":18},{"slug":"087-al-ala","verseCount":20},{"slug":"088-al-ghashiyah","verseCount":27},{"slug":"089-al-fajr","verseCount":31},{"slug":"090-al-balad","verseCount":21},{"slug":"091-ash-shams","verseCount":16},{"slug":"092-al-layl","verseCount":22},{"slug":"093-ad-duha","verseCount":12},{"slug":"094-ash-sharh","verseCount":9},{"slug":"095-at-tin","verseCount":9},{"slug":"096-al-alaq","verseCount":20},{"slug":"097-al-qadr","verseCount":6},{"slug":"098-al-bayyinah","verseCount":9},{"slug":"099-az-zalzalah","verseCount":9},{"slug":"100-al-adiyat","verseCount":12},{"slug":"101-al-qariah","verseCount":12},{"slug":"102-at-takathur","verseCount":9},{"slug":"103-al-asr","verseCount":4},{"slug":"104-al-humazah","verseCount":10},{"slug":"105-al-fil","verseCount":6},{"slug":"106-quraysh","verseCount":5},{"slug":"107-al-maun","verseCount":8},{"slug":"108-al-kawthar","verseCount":4},{"slug":"109-al-kafirun","verseCount":7},{"slug":"110-an-nasr","verseCount":4},{"slug":"111-al-masad","verseCount":6},{"slug":"112-al-ikhlas","verseCount":5},{"slug":"113-al-falaq","verseCount":6},{"slug":"114-an-nas","verseCount":7}];
export const SURAH_VERSE_COUNTS = ALBUMS.map((album) => album.verseCount);
const ALBUM_MAP = new Map(ALBUMS.map((album) => [album.slug, album.verseCount]));
export const DEFAULT_SETTINGS = { dailyGoalVerses: 10, defaultTranslationMode: 'urdu', arabicPlaybackRate: 1, urduPlaybackRate: 1, textSize: 'standard', theme: 'dark', autoMarkCompleted: true, smartResume: true };
export class ProfileValidationError extends Error { constructor(message) { super(message); this.name = 'ProfileValidationError'; } }
export class DeletedAccountError extends Error { constructor() { super('This account was deleted. Sign in again to create a new synced profile.'); this.name = 'DeletedAccountError'; } }
const localPath = () => join(process.cwd(), '.local-dev-users.json');
let localQueue = Promise.resolve();
let cachedFirestoreToken = null;
const localTicketUses = new Map();
function serialLocal(operation) {
  const result = localQueue.then(operation, operation);
  localQueue = result.then(() => undefined, () => undefined);
  return result;
}
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

export function emptyProfile(now = new Date().toISOString()) {
  return { completedVerses: [], dailyActivity: {}, favorites: [], likedVerses: [], recentChapters: [], verseNotes: {}, lastPlayed: null, settings: { ...DEFAULT_SETTINGS }, updatedAt: now };
}
function withProfileDefaults(profile) {
  return { ...emptyProfile(profile?.updatedAt || new Date().toISOString()), ...(profile || {}), verseNotes: isObject(profile?.verseNotes) ? profile.verseNotes : {}, settings: { ...DEFAULT_SETTINGS, ...(profile?.settings || {}) } };
}
function validateSlug(value) { return typeof value === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(value) && value.length <= 80; }
function validateAlbum(value, ayah) { return validateSlug(value) && ALBUM_MAP.has(value) && (ayah === undefined || (Number.isInteger(ayah) && ayah >= 1 && ayah <= ALBUM_MAP.get(value))); }
function validateVerse(value) {
  if (typeof value !== 'string' || !/^(?:[1-9]|[1-9]\d|1[01]\d|12[0-9]|1[0-1][0-4]):[1-9]\d{0,2}$/.test(value)) return false;
  const [surah, ayah] = value.split(':').map(Number);
  return surah >= 1 && surah <= 114 && ayah <= SURAH_VERSE_COUNTS[surah - 1];
}
export function validateProfileInput(input) {
  if (!isObject(input)) throw new ProfileValidationError('Profile must be a JSON object');
  if (new TextEncoder().encode(JSON.stringify(input)).byteLength > 1_000_000) throw new ProfileValidationError('Profile payload is too large');
  if (Object.keys(input).some((key) => !['completedVerses', 'dailyActivity', 'favorites', 'likedVerses', 'recentChapters', 'verseNotes', 'lastPlayed', 'settings'].includes(key))) throw new ProfileValidationError('Unknown profile field');
  const out = {};
  if (own(input, 'completedVerses')) {
    if (!Array.isArray(input.completedVerses) || input.completedVerses.length > 6348 || input.completedVerses.some((item) => !validateVerse(item))) throw new ProfileValidationError('Invalid completedVerses');
    out.completedVerses = [...new Set(input.completedVerses)];
  }
  if (own(input, 'dailyActivity')) {
    if (!isObject(input.dailyActivity) || Object.keys(input.dailyActivity).length > 400) throw new ProfileValidationError('Invalid dailyActivity');
    const entries = Object.entries(input.dailyActivity);
    for (const [date, count] of entries) if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isInteger(count) || count < 0 || count > 6348 || !Number.isFinite(Date.parse(`${date}T00:00:00Z`)) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) throw new ProfileValidationError('Invalid dailyActivity');
    out.dailyActivity = Object.fromEntries(entries.sort(([a], [b]) => a.localeCompare(b)).slice(-400));
  }
  for (const key of ['favorites', 'recentChapters']) if (own(input, key)) {
    const maximum = key === 'recentChapters' ? 20 : 114;
    if (!Array.isArray(input[key]) || input[key].length > maximum || input[key].some((item) => !validateAlbum(item))) throw new ProfileValidationError(`Invalid ${key}`);
    out[key] = [...new Set(input[key])].slice(0, maximum);
  }
  if (own(input, 'likedVerses')) {
    if (!Array.isArray(input.likedVerses) || input.likedVerses.length > 6348 || input.likedVerses.some((item) => !isObject(item) || Object.keys(item).some((key) => !['albumSlug', 'albumTitle', 'ayah', 'arabicText', 'likedAt'].includes(key)) || !validateAlbum(item.albumSlug, item.ayah) || typeof item.albumTitle !== 'string' || item.albumTitle.length > 200 || typeof item.arabicText !== 'string' || item.arabicText.length > 5000 || typeof item.likedAt !== 'string' || !Number.isFinite(Date.parse(item.likedAt)))) throw new ProfileValidationError('Invalid likedVerses');
    out.likedVerses = input.likedVerses;
  }
  if (own(input, 'lastPlayed')) {
    const value = input.lastPlayed;
    if (value !== null && (!isObject(value) || Object.keys(value).some((key) => !['albumSlug', 'ayah', 'updatedAt'].includes(key)) || !validateAlbum(value.albumSlug, value.ayah) || typeof value.updatedAt !== 'string' || !Number.isFinite(Date.parse(value.updatedAt)))) throw new ProfileValidationError('Invalid lastPlayed');
    out.lastPlayed = value;
  }
  if (own(input, 'settings')) {
    if (!isObject(input.settings)) throw new ProfileValidationError('Invalid settings');
    const settings = {};
    for (const [key, item] of Object.entries(input.settings)) {
      if (key === 'dailyGoalVerses' && Number.isInteger(item) && item >= 1 && item <= 200) settings[key] = item;
      else if (key === 'defaultTranslationMode' && ['arabic', 'urdu', 'urdu_footnotes'].includes(item)) settings[key] = item;
      else if (['arabicPlaybackRate', 'urduPlaybackRate'].includes(key) && typeof item === 'number' && Number.isFinite(item) && item >= 0.5 && item <= 2.5) settings[key] = item;
      else if (key === 'textSize' && ['compact', 'standard', 'large'].includes(item)) settings[key] = item;
      else if (key === 'theme' && ['light', 'dark'].includes(item)) settings[key] = item;
      else if (['autoMarkCompleted', 'smartResume'].includes(key) && typeof item === 'boolean') settings[key] = item;
      else throw new ProfileValidationError(`Invalid setting: ${key}`);
    }
    out.settings = settings;
  }
  if (own(input, 'verseNotes')) {
    if (!isObject(input.verseNotes) || Object.keys(input.verseNotes).length > 500) throw new ProfileValidationError('Invalid verseNotes');
    const notes = {};
    for (const [key, value] of Object.entries(input.verseNotes)) {
      if (!validateVerse(key) || !isObject(value) || Object.keys(value).some((field) => !['text', 'tag', 'updatedAt'].includes(field)) || typeof value.text !== 'string') throw new ProfileValidationError('Invalid verseNotes');
      const text = value.text.trim();
      const tag = value.tag === undefined ? 'reflection' : value.tag;
      if (text.length < 1 || text.length > 2000 || !['reflection', 'memorization', 'tafseer', 'daily_wird'].includes(tag) || typeof value.updatedAt !== 'string' || !Number.isFinite(Date.parse(value.updatedAt))) throw new ProfileValidationError('Invalid verseNotes');
      notes[key] = { text, tag, updatedAt: value.updatedAt };
    }
    out.verseNotes = notes;
  }
  return out;
}
function mergeProfile(current, incoming, replace) {
  const base = replace ? emptyProfile() : { ...emptyProfile(), ...current };
  const merged = { ...base, ...incoming, settings: { ...base.settings, ...(incoming.settings || {}) } };
  if (!replace) {
    for (const key of ['completedVerses', 'favorites', 'likedVerses']) if (incoming[key]) {
      const map = new Map([...(current[key] || []), ...incoming[key]].map((item) => [key === 'likedVerses' ? `${item.albumSlug}:${item.ayah}` : (typeof item === 'string' ? item : JSON.stringify(item)), item]));
      merged[key] = [...map.values()].slice(key === 'completedVerses' ? 0 : -6348);
    }
    if (incoming.dailyActivity) {
      const combined = { ...(current.dailyActivity || {}) };
      for (const [date, count] of Object.entries(incoming.dailyActivity)) combined[date] = Math.max(combined[date] || 0, count);
      merged.dailyActivity = Object.fromEntries(Object.entries(combined).sort(([a], [b]) => a.localeCompare(b)).slice(-400));
    }
    if (incoming.recentChapters) merged.recentChapters = [...new Set([...incoming.recentChapters, ...(current.recentChapters || [])])].slice(0, 20);
    if (incoming.lastPlayed && current.lastPlayed && Date.parse(incoming.lastPlayed.updatedAt) < Date.parse(current.lastPlayed.updatedAt)) merged.lastPlayed = current.lastPlayed;
    if (incoming.verseNotes) {
      merged.verseNotes = { ...(current.verseNotes || {}) };
      for (const [key, note] of Object.entries(incoming.verseNotes)) {
        const previous = merged.verseNotes[key];
        if (!previous || Date.parse(note.updatedAt) >= Date.parse(previous.updatedAt)) merged.verseNotes[key] = note;
      }
      merged.verseNotes = Object.fromEntries(Object.entries(merged.verseNotes)
        .sort(([, left], [, right]) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt))
        .slice(0, 500));
    }
  }
  merged.updatedAt = new Date().toISOString();
  if (new TextEncoder().encode(JSON.stringify(merged)).byteLength > 900_000) throw new ProfileValidationError('Merged profile is too large');
  return merged;
}
async function localRead() {
  try { const value = JSON.parse(await readFile(localPath(), 'utf8')); return isObject(value) ? value : {}; }
  catch (error) { if (error.code === 'ENOENT') return {}; throw error; }
}
async function localWrite(value) {
  const target = localPath();
  const temp = `${target}.${process.pid}.tmp`;
  await writeFile(temp, JSON.stringify(value), { mode: 0o600 });
  await rename(temp, target);
}
async function db() {
  const sql = neon(process.env.DATABASE_URL);
  await sql`CREATE TABLE IF NOT EXISTS user_profiles (user_id TEXT PRIMARY KEY, provider TEXT, email TEXT, name TEXT, profile JSONB NOT NULL, apple_refresh_token TEXT, apple_client_id TEXT, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`;
  await sql`ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS apple_refresh_token TEXT`;
  await sql`ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS apple_client_id TEXT`;
  await sql`CREATE TABLE IF NOT EXISTS user_account_deletions (user_id TEXT PRIMARY KEY, deleted_at TIMESTAMPTZ NOT NULL)`;
  await sql`CREATE TABLE IF NOT EXISTS ios_auth_ticket_redemptions (user_id TEXT NOT NULL, jti TEXT NOT NULL, expires_at TIMESTAMPTZ NOT NULL, PRIMARY KEY (user_id, jti))`;
  return sql;
}

function firestoreConfigured(env = process.env) {
  return Boolean(env.FIRESTORE_PROJECT_ID && env.FIRESTORE_CLIENT_EMAIL && env.FIRESTORE_PRIVATE_KEY);
}
function isFirestoreConflict(status, body) {
  return status === 409 || status === 412 || (status === 400 && body?.error?.status === 'FAILED_PRECONDITION');
}
function base64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}
function decodeBase64(value) { return Uint8Array.from(atob(value), (char) => char.charCodeAt(0)); }
function privateKeyBytes(value) {
  const pem = String(value || '').replace(/\\n/g, '\n');
  const body = pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, '');
  if (!body) throw new Error('Firestore service-account private key is missing');
  return decodeBase64(body);
}
export function firestoreDocumentId(userId) {
  if (typeof userId !== 'string' || !userId) throw new TypeError('Invalid userId');
  return base64Url(new TextEncoder().encode(userId));
}
export function clearFirestoreTokenCache() { cachedFirestoreToken = null; }

export async function firestoreAccessToken(env = process.env, fetchImpl = fetch, now = Date.now()) {
  if (!firestoreConfigured(env)) throw new Error('Firestore is not configured');
  const cacheKey = `${env.FIRESTORE_PROJECT_ID}\u0000${env.FIRESTORE_CLIENT_EMAIL}`;
  if (cachedFirestoreToken?.cacheKey === cacheKey && cachedFirestoreToken.expiresAt > now + 60_000) return cachedFirestoreToken.token;
  const header = base64Url(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const issuedAt = Math.floor(now / 1000);
  const claims = base64Url(new TextEncoder().encode(JSON.stringify({ iss: env.FIRESTORE_CLIENT_EMAIL, scope: 'https://www.googleapis.com/auth/datastore', aud: 'https://oauth2.googleapis.com/token', iat: issuedAt, exp: issuedAt + 3600 })));
  const assertion = `${header}.${claims}`;
  const signingKey = await crypto.subtle.importKey('pkcs8', privateKeyBytes(env.FIRESTORE_PRIVATE_KEY), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', signingKey, new TextEncoder().encode(assertion));
  const jwt = `${assertion}.${base64Url(new Uint8Array(signature))}`;
  const response = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
  });
  if (!response.ok) throw new Error(`Firestore service authentication failed (${response.status})`);
  const data = await response.json();
  if (typeof data.access_token !== 'string' || !Number.isFinite(data.expires_in)) throw new Error('Firestore token response was invalid');
  const safeTtl = Math.max(60, Math.min(data.expires_in, 3300) - 300) * 1000;
  cachedFirestoreToken = { cacheKey, token: data.access_token, expiresAt: now + safeTtl };
  return data.access_token;
}

function firestoreDocumentUrl(userId, env) {
  const id = firestoreDocumentId(userId);
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(env.FIRESTORE_PROJECT_ID)}/databases/(default)/documents/user_profiles/${id}`;
}
function profileFromDocument(document) {
  const raw = document?.fields?.profileJson?.stringValue;
  if (typeof raw !== 'string') throw new Error('Stored Firestore profile is malformed');
  try { const profile = JSON.parse(raw); if (!isObject(profile)) throw new Error(); return profile; }
  catch { throw new Error('Stored Firestore profile is malformed'); }
}
async function firestoreRequest(url, options, env, fetchImpl) {
  const token = await firestoreAccessToken(env, fetchImpl);
  return fetchImpl(url, { ...options, headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(options.headers || {}) } });
}
export async function readFirestoreProfile(user, env = process.env, fetchImpl = fetch) {
  const response = await firestoreRequest(firestoreDocumentUrl(user.userId, env), { method: 'GET' }, env, fetchImpl);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Firestore profile read failed (${response.status})`);
  return profileFromDocument(await response.json());
}
export async function writeFirestoreProfile(user, incoming, env = process.env, fetchImpl = fetch, replace = false) {
  const url = firestoreDocumentUrl(user.userId, env);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    if (await isUserDeleted(user.userId, user.sessionIatMs ?? user.sessionIat, env, fetchImpl)) throw new DeletedAccountError();
    const readResponse = await firestoreRequest(url, { method: 'GET' }, env, fetchImpl);
    let exists = false;
    let current = emptyProfile();
    let updateTime;
    if (readResponse.status !== 404) {
      if (!readResponse.ok) throw new Error(`Firestore profile read failed (${readResponse.status})`);
      const document = await readResponse.json();
      exists = true;
      updateTime = document.updateTime;
      if (!updateTime) throw new Error('Stored Firestore profile has no updateTime');
      current = profileFromDocument(document);
    }
    const profile = mergeProfile(current, incoming, replace);
    const fields = {
      userId: { stringValue: user.userId }, provider: { stringValue: user.provider || '' }, email: { stringValue: user.email || '' }, name: { stringValue: user.name || '' },
      profileJson: { stringValue: JSON.stringify(profile) }, updatedAt: { timestampValue: profile.updatedAt },
    };
    const patchUrl = new URL(url);
    for (const field of Object.keys(fields)) patchUrl.searchParams.append('updateMask.fieldPaths', field);
    if (exists) patchUrl.searchParams.set('currentDocument.updateTime', updateTime);
    else patchUrl.searchParams.set('currentDocument.exists', 'false');
    const updated = await firestoreRequest(patchUrl.toString(), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }) }, env, fetchImpl);
    if (updated.ok) {
      const savedDocument = await updated.json();
      if (await isUserDeleted(user.userId, user.sessionIatMs ?? user.sessionIat, env, fetchImpl)) {
        if (savedDocument.updateTime) await deleteFirestoreProfile(user.userId, env, fetchImpl, savedDocument.updateTime);
        throw new DeletedAccountError();
      }
      return profile;
    }
    const errorBody = await updated.json().catch(() => null);
    if (isFirestoreConflict(updated.status, errorBody)) continue;
    throw new Error(`Firestore profile write failed (${updated.status})`);
  }
  const error = new Error('Firestore profile changed repeatedly while saving');
  error.code = 'FIRESTORE_CONFLICT';
  throw error;
}
export async function deleteFirestoreProfile(userId, env = process.env, fetchImpl = fetch, updateTime) {
  const url = new URL(firestoreDocumentUrl(userId, env));
  if (updateTime) url.searchParams.set('currentDocument.updateTime', updateTime);
  const response = await firestoreRequest(url.toString(), { method: 'DELETE' }, env, fetchImpl);
  const errorBody = response.ok || response.status === 404 ? null : await response.json().catch(() => null);
  if (updateTime && isFirestoreConflict(response.status, errorBody)) return;
  if (response.status === 404 || response.ok) return;
  throw new Error(`Firestore profile delete failed (${response.status})`);
}

function firestoreDeletionUrl(userId, env) {
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(env.FIRESTORE_PROJECT_ID)}/databases/(default)/documents/user_account_deletions/${firestoreDocumentId(userId)}`;
}
export async function isUserDeleted(userId, sessionIssuedAt, env = process.env, fetchImpl = fetch) {
  let deletedAt = null;
  if (firestoreConfigured(env)) {
    const response = await firestoreRequest(firestoreDeletionUrl(userId, env), { method: 'GET' }, env, fetchImpl);
    if (response.status === 404) return false;
    if (!response.ok) throw new Error(`Firestore deletion-marker read failed (${response.status})`);
    const document = await response.json();
    const value = document.fields?.deletedAt?.timestampValue;
    if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) throw new Error('Stored deletion marker is malformed');
    deletedAt = Date.parse(value);
  } else if (process.env.DATABASE_URL) {
    const sql = await db();
    const rows = await sql`SELECT deleted_at FROM user_account_deletions WHERE user_id = ${userId}`;
    if (!rows.length) return false;
    deletedAt = new Date(rows[0].deleted_at).getTime();
  } else if (process.env.VERCEL === '1') return false;
  else {
    const data = await localRead();
    const value = data._deleted?.[userId];
    if (!value) return false;
    deletedAt = Date.parse(value);
  }
  const sessionTime = !Number.isFinite(sessionIssuedAt) ? NaN : sessionIssuedAt >= 1_000_000_000_000 ? sessionIssuedAt : sessionIssuedAt * 1000;
  return !Number.isFinite(sessionTime) || deletedAt >= sessionTime;
}

async function writeFirestoreDeletionMarker(userId, deletedAt, env = process.env, fetchImpl = fetch) {
  const url = firestoreDeletionUrl(userId, env);
  const fields = { deletedAt: { timestampValue: deletedAt } };
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const read = await firestoreRequest(url, { method: 'GET' }, env, fetchImpl);
    if (read.status !== 404 && !read.ok) throw new Error(`Firestore deletion-marker read failed (${read.status})`);
    const existing = read.status !== 404 ? await read.json() : null;
    const patchUrl = new URL(url);
    patchUrl.searchParams.set('updateMask.fieldPaths', 'deletedAt');
    patchUrl.searchParams.set('currentDocument.exists', existing ? 'true' : 'false');
    if (existing?.updateTime) {
      patchUrl.searchParams.delete('currentDocument.exists');
      patchUrl.searchParams.set('currentDocument.updateTime', existing.updateTime);
    }
    const response = await firestoreRequest(patchUrl.toString(), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }) }, env, fetchImpl);
    if (response.ok) return;
    const errorBody = await response.json().catch(() => null);
    if (isFirestoreConflict(response.status, errorBody)) continue;
    throw new Error(`Firestore deletion-marker write failed (${response.status})`);
  }
  throw new Error('Firestore deletion marker changed repeatedly');
}

export async function readUserProfile(user) {
  if (firestoreConfigured()) {
    const profile = await readFirestoreProfile(user);
    return { profile: withProfileDefaults(profile), storage: 'firestore', persisted: true };
  }
  if (process.env.DATABASE_URL) {
    const sql = await db();
    const rows = await sql`SELECT profile FROM user_profiles WHERE user_id = ${user.userId}`;
    return { profile: withProfileDefaults(rows[0]?.profile), storage: 'postgres', persisted: true };
  }
  if (process.env.VERCEL === '1') return { profile: emptyProfile(), storage: 'local_only', persisted: false };
  const data = await localRead();
  return { profile: withProfileDefaults(data[user.userId]), storage: 'local_json', persisted: true };
}
export async function writeUserProfile(user, incoming, replace = false) {
  const clean = validateProfileInput(incoming);
  if (firestoreConfigured()) {
    const profile = await writeFirestoreProfile(user, clean, process.env, fetch, replace);
    return { profile, storage: 'firestore', persisted: true };
  }
  if (process.env.DATABASE_URL) {
    const currentResult = await readUserProfile(user);
    const profile = mergeProfile(currentResult.profile, clean, replace);
    const sql = await db();
    await sql`INSERT INTO user_profiles (user_id, provider, email, name, profile, updated_at) VALUES (${user.userId}, ${user.provider}, ${user.email || ''}, ${user.name || ''}, ${JSON.stringify(profile)}::jsonb, NOW()) ON CONFLICT (user_id) DO UPDATE SET provider=EXCLUDED.provider, email=EXCLUDED.email, name=EXCLUDED.name, profile=CASE WHEN ${replace} THEN EXCLUDED.profile ELSE
      (jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(user_profiles.profile,
        '{completedVerses}', COALESCE((SELECT jsonb_agg(DISTINCT value) FROM jsonb_array_elements(COALESCE(user_profiles.profile->'completedVerses','[]'::jsonb) || COALESCE(EXCLUDED.profile->'completedVerses','[]'::jsonb))), '[]'::jsonb)),
        '{favorites}', COALESCE((SELECT jsonb_agg(DISTINCT value) FROM jsonb_array_elements(COALESCE(user_profiles.profile->'favorites','[]'::jsonb) || COALESCE(EXCLUDED.profile->'favorites','[]'::jsonb))), '[]'::jsonb)),
        '{likedVerses}', COALESCE((SELECT jsonb_agg(DISTINCT value) FROM jsonb_array_elements(COALESCE(user_profiles.profile->'likedVerses','[]'::jsonb) || COALESCE(EXCLUDED.profile->'likedVerses','[]'::jsonb))), '[]'::jsonb)),
        '{dailyActivity}', COALESCE((SELECT jsonb_object_agg(key, count_value) FROM (SELECT key, to_jsonb(MAX((value #>> '{}')::integer)) AS count_value FROM (SELECT key, value FROM jsonb_each(COALESCE(user_profiles.profile->'dailyActivity','{}'::jsonb)) UNION ALL SELECT key, value FROM jsonb_each(COALESCE(EXCLUDED.profile->'dailyActivity','{}'::jsonb))) activity GROUP BY key) daily), '{}'::jsonb),
        '{verseNotes}', COALESCE((SELECT jsonb_object_agg(key, value) FROM (SELECT DISTINCT ON (key) key, value FROM (SELECT key, value FROM jsonb_each(COALESCE(user_profiles.profile->'verseNotes','{}'::jsonb)) UNION ALL SELECT key, value FROM jsonb_each(COALESCE(EXCLUDED.profile->'verseNotes','{}'::jsonb))) notes ORDER BY key, (value->>'updatedAt')::timestamptz DESC) latest_notes), '{}'::jsonb))
        || (EXCLUDED.profile - 'completedVerses' - 'favorites' - 'likedVerses' - 'dailyActivity' - 'verseNotes') END, updated_at=NOW()`;
    return { profile, storage: 'postgres', persisted: true };
  }
  if (process.env.VERCEL === '1') {
    const currentResult = await readUserProfile(user);
    return { profile: mergeProfile(currentResult.profile, clean, replace), storage: 'local_only', persisted: false };
  }
  return serialLocal(async () => {
    const all = await localRead();
    if (all._deleted?.[user.userId] && await isUserDeleted(user.userId, user.sessionIatMs ?? user.sessionIat)) throw new DeletedAccountError();
    const profile = mergeProfile(all[user.userId] || emptyProfile(), clean, replace);
    all[user.userId] = profile;
    await localWrite(all);
    return { profile, storage: 'local_json', persisted: true };
  });
}
export async function deleteUserProfile(userId) {
  const deletedAt = new Date().toISOString();
  if (firestoreConfigured()) { await writeFirestoreDeletionMarker(userId, deletedAt); await deleteFirestoreProfile(userId); return { storage: 'firestore', persisted: true }; }
  if (process.env.DATABASE_URL) { const sql = await db(); await sql`INSERT INTO user_account_deletions (user_id, deleted_at) VALUES (${userId}, ${deletedAt}) ON CONFLICT (user_id) DO UPDATE SET deleted_at=EXCLUDED.deleted_at`; await sql`DELETE FROM user_profiles WHERE user_id = ${userId}`; return { storage: 'postgres', persisted: true }; }
  if (process.env.VERCEL === '1') return { storage: 'local_only', persisted: false };
  return serialLocal(async () => { const all = await localRead(); delete all[userId]; if (all._appleTokens) delete all._appleTokens[userId]; all._deleted ||= {}; all._deleted[userId] = deletedAt; await localWrite(all); return { storage: 'local_json', persisted: true }; });
}

export async function saveAppleRefreshToken(user, refreshToken, clientId = process.env.APPLE_CLIENT_ID) {
  if (typeof refreshToken !== 'string' || !refreshToken || refreshToken.length > 8192) throw new TypeError('Invalid Apple refresh token');
  if (typeof clientId !== 'string' || !clientId) throw new TypeError('Invalid Apple client ID');
  if (firestoreConfigured()) {
    const existing = await readFirestoreProfile(user);
    if (!existing) await writeFirestoreProfile(user, {}, process.env, fetch, false);
    const url = new URL(firestoreDocumentUrl(user.userId, process.env));
    url.searchParams.append('updateMask.fieldPaths', 'appleRefreshToken');
    url.searchParams.append('updateMask.fieldPaths', 'appleClientId');
    const response = await firestoreRequest(url.toString(), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: { appleRefreshToken: { stringValue: refreshToken }, appleClientId: { stringValue: clientId } } }) }, process.env, fetch);
    if (!response.ok) throw new Error(`Apple refresh-token storage failed (${response.status})`);
    return;
  }
  if (process.env.DATABASE_URL) {
    const sql = await db();
    const profile = (await readUserProfile(user)).profile;
    await sql`INSERT INTO user_profiles (user_id, provider, email, name, profile, apple_refresh_token, apple_client_id, updated_at) VALUES (${user.userId}, ${user.provider || 'apple'}, ${user.email || ''}, ${user.name || ''}, ${JSON.stringify(profile)}::jsonb, ${refreshToken}, ${clientId}, NOW()) ON CONFLICT (user_id) DO UPDATE SET apple_refresh_token=EXCLUDED.apple_refresh_token, apple_client_id=EXCLUDED.apple_client_id`;
    return;
  }
  if (process.env.VERCEL === '1') throw new Error('Apple token storage is unavailable');
  await serialLocal(async () => {
    const all = await localRead();
    all._appleTokens ||= {};
    all._appleTokens[user.userId] = { token: refreshToken, clientId };
    await localWrite(all);
  });
}

export async function getAppleRefreshToken(userId) {
  if (firestoreConfigured()) {
    const token = await firestoreAccessToken(process.env, fetch);
    const response = await fetch(firestoreDocumentUrl(userId, process.env), { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Apple refresh-token read failed (${response.status})`);
    const fields = (await response.json()).fields || {};
    const refreshToken = fields.appleRefreshToken?.stringValue;
    if (typeof refreshToken !== 'string') return null;
    return { token: refreshToken, clientId: fields.appleClientId?.stringValue || process.env.APPLE_CLIENT_ID };
  }
  if (process.env.DATABASE_URL) {
    const sql = await db();
    const rows = await sql`SELECT apple_refresh_token, apple_client_id FROM user_profiles WHERE user_id = ${userId}`;
    return typeof rows[0]?.apple_refresh_token === 'string' ? { token: rows[0].apple_refresh_token, clientId: rows[0].apple_client_id || process.env.APPLE_CLIENT_ID } : null;
  }
  if (process.env.VERCEL === '1') return null;
  const all = await localRead();
  const value = all._appleTokens?.[userId];
  return typeof value?.token === 'string' ? value : null;
}

export async function consumeIosTicket(user, jti, expiresAt) {
  if (typeof jti !== 'string' || !jti || !Number.isFinite(expiresAt)) throw new TypeError('Invalid native sign-in ticket');
  const now = Date.now();
  if (firestoreConfigured()) {
    const url = new URL(firestoreDocumentUrl(user.userId, process.env));
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const read = await firestoreRequest(url.toString(), { method: 'GET' }, process.env, fetch);
      if (read.status !== 404 && !read.ok) throw new Error(`Firestore ticket read failed (${read.status})`);
      const doc = read.status === 404 ? null : await read.json();
      const tickets = doc?.fields?.usedIosTicketIds?.arrayValue?.values || [];
      const active = tickets.map((item) => item?.mapValue?.fields || {}).filter((item) => Number(item.expiresAt?.integerValue || 0) > now);
      if (active.some((item) => item.jti?.stringValue === jti)) return false;
      const next = [...active, { jti: { stringValue: jti }, expiresAt: { integerValue: String(expiresAt * 1000) } }];
      const fields = { usedIosTicketIds: { arrayValue: { values: next.map((item) => ({ mapValue: { fields: item } })) } } };
      const patchUrl = new URL(url);
      patchUrl.searchParams.append('updateMask.fieldPaths', 'usedIosTicketIds');
      if (doc?.updateTime) patchUrl.searchParams.set('currentDocument.updateTime', doc.updateTime);
      else {
        fields.userId = { stringValue: user.userId };
        fields.provider = { stringValue: user.provider || '' };
        fields.email = { stringValue: user.email || '' };
        fields.name = { stringValue: user.name || '' };
        fields.profileJson = { stringValue: JSON.stringify(emptyProfile()) };
        fields.updatedAt = { timestampValue: new Date().toISOString() };
        for (const key of ['userId', 'provider', 'email', 'name', 'profileJson', 'updatedAt']) patchUrl.searchParams.append('updateMask.fieldPaths', key);
        patchUrl.searchParams.set('currentDocument.exists', 'false');
      }
      const response = await firestoreRequest(patchUrl.toString(), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }) }, process.env, fetch);
      if (response.ok) return true;
      const errorBody = await response.json().catch(() => null);
      if (isFirestoreConflict(response.status, errorBody)) continue;
      throw new Error(`Firestore ticket write failed (${response.status})`);
    }
    throw new Error('Firestore ticket record changed repeatedly');
  }
  if (process.env.DATABASE_URL) {
    const sql = await db();
    await sql`DELETE FROM ios_auth_ticket_redemptions WHERE expires_at < NOW()`;
    const rows = await sql`INSERT INTO ios_auth_ticket_redemptions (user_id, jti, expires_at) VALUES (${user.userId}, ${jti}, ${new Date(expiresAt * 1000).toISOString()}) ON CONFLICT DO NOTHING RETURNING jti`;
    return rows.length > 0;
  }
  if (process.env.VERCEL === '1') throw new Error('Native ticket replay protection is unavailable');
  for (const [key, expiry] of localTicketUses) if (expiry <= now) localTicketUses.delete(key);
  const key = `${user.userId}:${jti}`;
  if (localTicketUses.has(key)) return false;
  localTicketUses.set(key, expiresAt * 1000);
  return true;
}

