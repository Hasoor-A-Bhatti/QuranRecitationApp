const CLEAR_SESSION = 'ms_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0';

export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).setHeader('Allow', 'GET, POST').end();
  res.setHeader('Set-Cookie', CLEAR_SESSION);
  if ((req.headers.accept || '').includes('application/json')) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.status(200).json({ authenticated: false, user: null });
  }
  return res.redirect(302, '/login?signedOut=1');
}
