import { applyCapacitorCors, handleCapacitorPreflight, isAllowedProviderAccount, signCookie, verifyCookie } from '../../lib/webAuth.mjs';
import { consumeIosTicket, isUserDeleted } from '../../lib/userStore.mjs';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  applyCapacitorCors(req, res);
  if (handleCapacitorPreflight(req, res)) return res;
  if (req.method !== 'POST') return res.status(405).setHeader('Allow', 'POST, OPTIONS').json({ error: 'Method not allowed' });
  const secret = process.env.AUTH_SESSION_SECRET;
  if (typeof secret !== 'string' || secret.length < 32) return res.status(503).json({ error: 'Sign-in is not configured' });
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    const ticket = typeof body?.ticket === 'string' ? body.ticket : '';
    const payload = await verifyCookie(ticket, secret);
    if (payload?.typ !== 'ios_ticket' || !payload.jti || !payload.userId || !payload.sub || !['google', 'microsoft'].includes(payload.provider) || !isAllowedProviderAccount(payload.provider, { email: payload.email, email_verified: payload.email_verified, tid: payload.tid }, process.env)) return res.status(401).json({ error: 'Sign-in ticket is invalid or expired' });
    let deleted;
    try { deleted = await isUserDeleted(payload.userId, payload.iatMs ?? payload.iat); }
    catch { return res.status(503).json({ error: 'Account status is temporarily unavailable' }); }
    if (deleted) return res.status(401).json({ error: 'This account was deleted. Start a new sign-in to create a fresh profile.' });
    let consumed;
    try { consumed = await consumeIosTicket({ userId: payload.userId, provider: payload.provider, email: payload.email, name: payload.name }, payload.jti, payload.exp); }
    catch { return res.status(503).json({ error: 'Sign-in ticket exchange is temporarily unavailable' }); }
    if (!consumed) return res.status(401).json({ error: 'Sign-in ticket has already been used' });
    const now = Math.floor(Date.now() / 1000);
    const nowMs = Date.now();
    const user = { email: payload.email || '', name: payload.name || '', picture: payload.picture || '', provider: payload.provider, userId: payload.userId };
    const token = await signCookie({ typ: 'session', provider: payload.provider, sub: payload.sub, userId: payload.userId, iat: now, iatMs: nowMs, email_verified: payload.email_verified === true, user, exp: now + 30 * 24 * 60 * 60 }, secret);
    return res.status(200).json({ token, expiresAt: new Date((now + 30 * 24 * 60 * 60) * 1000).toISOString(), user });
  } catch {
    return res.status(401).json({ error: 'Invalid sign-in ticket' });
  }
}
