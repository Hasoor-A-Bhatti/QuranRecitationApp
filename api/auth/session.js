import { applyCapacitorCors, getSessionFromRequest, handleCapacitorPreflight } from '../../lib/webAuth.mjs';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  applyCapacitorCors(req, res);
  if (handleCapacitorPreflight(req, res)) return res;
  if (req.method !== 'GET') return res.status(405).setHeader('Allow', 'GET').json({ authenticated: false, user: null });
  const payload = await getSessionFromRequest(req);
  const authenticated = Boolean(payload?.userId && payload.user && typeof payload.user === 'object');
  return res.status(200).json({ authenticated, user: authenticated ? { ...payload.user, provider: payload.provider, userId: payload.userId } : null });
}
