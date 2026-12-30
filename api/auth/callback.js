import { isAllowedGoogleAccount, safeRelativeRedirect, signCookie, verifyCookie } from '../../lib/webAuth.mjs';

const COOKIE_BASE = 'Path=/; HttpOnly; Secure; SameSite=Lax';
const CLEAR_STATE = `ms_oauth_state=; ${COOKIE_BASE}; Max-Age=0`;

function fail(res, code) {
  res.setHeader('Set-Cookie', CLEAR_STATE);
  res.setHeader('Cache-Control', 'no-store');
  return res.redirect(302, `/login?error=${encodeURIComponent(code)}`);
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).setHeader('Allow', 'GET').end();
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, AUTH_SESSION_SECRET } = process.env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || typeof AUTH_SESSION_SECRET !== 'string' || AUTH_SESSION_SECRET.length < 32) {
    res.setHeader('Set-Cookie', CLEAR_STATE);
    return res.status(503).send('Google sign-in is not configured.');
  }
  const url = new URL(req.url, `https://${req.headers.host || 'localhost'}`);
  const code = url.searchParams.get('code');
  const returnedState = url.searchParams.get('state');
  if (url.searchParams.has('error')) return fail(res, 'cancelled');
  const cookieHeader = req.headers.cookie || '';
  const stateToken = cookieHeader.split(';').map((part) => part.trim()).find((part) => part.startsWith('ms_oauth_state='))?.slice('ms_oauth_state='.length);
  const stateData = stateToken ? await verifyCookie(stateToken, process.env.AUTH_SESSION_SECRET) : null;
  if (!code || !returnedState || !stateData || stateData.typ !== 'oauth_state' || stateData.state !== returnedState || !stateData.verifier) return fail(res, 'state');

  try {
    const redirectUri = process.env.AUTH_REDIRECT_URI || `${url.origin}/api/auth/callback`;
    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({
        code,
        client_id: GOOGLE_CLIENT_ID,
        client_secret: GOOGLE_CLIENT_SECRET,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
        code_verifier: stateData.verifier,
      }),
    });
    if (!tokenResponse.ok) return fail(res, 'google');
    const tokenData = await tokenResponse.json();
    if (typeof tokenData.access_token !== 'string') return fail(res, 'google');
    const profileResponse = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}`, Accept: 'application/json' },
    });
    if (!profileResponse.ok) return fail(res, 'google');
    const profile = await profileResponse.json();
    if (profile.email_verified !== true || !isAllowedGoogleAccount(profile.email, process.env)) return fail(res, 'account');

    const now = Math.floor(Date.now() / 1000);
    const user = {
      email: String(profile.email).toLowerCase(),
      name: typeof profile.name === 'string' ? profile.name : '',
      picture: typeof profile.picture === 'string' ? profile.picture : '',
    };
    const session = await signCookie({ typ: 'session', user, email_verified: true, exp: now + 604800 }, AUTH_SESSION_SECRET);
    res.setHeader('Set-Cookie', [CLEAR_STATE, `ms_session=${session}; ${COOKIE_BASE}; Max-Age=604800`]);
    return res.redirect(302, safeRelativeRedirect(stateData.next, '/'));
  } catch {
    return fail(res, 'google');
  }
}
