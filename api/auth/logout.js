import { applyCapacitorCors, authCookieAttributes, getSessionFromRequest, handleCapacitorPreflight, requestUrlForAuth } from '../../lib/webAuth.mjs';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  applyCapacitorCors(req, res);
  if (handleCapacitorPreflight(req, res)) return res;
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).setHeader('Allow', 'GET, POST').end();
  if (req.method === 'POST' && !await getSessionFromRequest(req)) return res.status(401).json({ error: 'Authentication required' });
  res.setHeader('Set-Cookie', `ms_session=; ${authCookieAttributes(req, requestUrlForAuth(req))}; Max-Age=0`);
  if (req.method === 'POST' || (req.headers.accept || '').includes('application/json')) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.status(200).json(req.method === 'POST' ? { ok: true } : { authenticated: false, user: null });
  }
  return res.redirect(302, '/login?signedOut=1');
}
