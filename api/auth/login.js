import { createPkceChallenge, randomBase64Url, safeRelativeRedirect, signCookie } from '../../lib/webAuth.mjs';

const COOKIE_BASE = 'Path=/; HttpOnly; Secure; SameSite=Lax';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).setHeader('Allow', 'GET').end();
  const { GOOGLE_CLIENT_ID, AUTH_SESSION_SECRET } = process.env;
  if (!GOOGLE_CLIENT_ID || typeof AUTH_SESSION_SECRET !== 'string' || AUTH_SESSION_SECRET.length < 32) {
    return res.status(503).send('Google sign-in is not configured.');
  }

  const requestUrl = new URL(req.url, `https://${req.headers.host || 'localhost'}`);
  const state = randomBase64Url(32);
  const verifier = randomBase64Url(48);
  const challenge = await createPkceChallenge(verifier);
  const now = Math.floor(Date.now() / 1000);
  const next = safeRelativeRedirect(requestUrl.searchParams.get('next'), '/');
  const stateCookie = await signCookie({ typ: 'oauth_state', state, verifier, next, exp: now + 600 }, AUTH_SESSION_SECRET);
  const redirectUri = process.env.AUTH_REDIRECT_URI || `${requestUrl.origin}/api/auth/callback`;
  const googleUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  googleUrl.search = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString();
  res.setHeader('Set-Cookie', `ms_oauth_state=${stateCookie}; ${COOKIE_BASE}; Max-Age=600`);
  return res.redirect(302, googleUrl.toString());
}
