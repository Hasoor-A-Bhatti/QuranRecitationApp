import { applyCapacitorCors, getSessionFromRequest, handleCapacitorPreflight } from './webAuth.mjs';
import { isUserDeleted } from './userStore.mjs';
export async function requireUser(req, res) {
  const payload = await getSessionFromRequest(req);
  if (!payload?.userId || typeof payload.userId !== 'string') { res.status(401).json({ error: 'Authentication required' }); return null; }
  try {
    if (await isUserDeleted(payload.userId, payload.iatMs ?? payload.iat)) { res.status(401).json({ error: 'This account was deleted. Sign in again to create a new synced profile.' }); return null; }
  } catch { res.status(503).json({ error: 'Account status is temporarily unavailable' }); return null; }
  return { ...payload.user, provider: payload.provider, sub: payload.sub, userId: payload.userId, sessionIat: payload.iat, sessionIatMs: payload.iatMs };
}
export function csrfOkay(req) { return req.headers['x-requested-with'] === 'fetch'; }
export function jsonHeaders(res) { res.setHeader('Cache-Control', 'no-store'); res.setHeader('Content-Type', 'application/json; charset=utf-8'); }
export function prepareUserRequest(req, res) {
  jsonHeaders(res);
  applyCapacitorCors(req, res);
  return handleCapacitorPreflight(req, res);
}
