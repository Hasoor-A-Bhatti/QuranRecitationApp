import { verifyCookie } from '../../lib/webAuth.mjs';

function readCookie(header, name) {
  return String(header || '').split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1) || '';
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method !== 'GET') return res.status(405).setHeader('Allow', 'GET').json({ authenticated: false, user: null });
  const payload = await verifyCookie(readCookie(req.headers.cookie, 'ms_session'), process.env.AUTH_SESSION_SECRET);
  const authenticated = Boolean(payload?.typ === 'session' && payload.email_verified === true && payload.user && typeof payload.user.email === 'string');
  return res.status(200).json({ authenticated, user: authenticated ? payload.user : null });
}
