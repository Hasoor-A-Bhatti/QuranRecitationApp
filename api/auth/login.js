import { authCookieAttributes, callbackPath, createPkceChallenge, makeProviderAuthorizationUrl, providerCredentialsConfigured, randomBase64Url, requestUrlForAuth, safeRelativeRedirect, signCookie } from '../../lib/webAuth.mjs';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).setHeader('Allow', 'GET').end();
  const requestUrl = requestUrlForAuth(req);
  const provider = requestUrl.searchParams.get('provider') || 'google';
  const client = requestUrl.searchParams.get('client');
  if (client !== null && client !== 'ios') return res.status(400).send('Invalid client.');
  if (client === 'ios' && !['google', 'microsoft'].includes(provider)) return res.status(400).send('Native OAuth is available for Google and Microsoft.');
  if (!['google', 'microsoft', 'apple'].includes(provider)) return res.redirect(302, '/login?error=provider_unavailable');
  if (!providerCredentialsConfigured(provider)) {
    if (client === 'ios') return res.redirect(302, 'minnatussamee://auth/callback?error=provider_unavailable');
    const pending = new URL('/login', requestUrl.origin);
    pending.searchParams.set('error', 'provider_unavailable');
    pending.searchParams.set('provider', provider);
    return res.redirect(302, pending.pathname + pending.search);
  }
  const { AUTH_SESSION_SECRET } = process.env;
  if (typeof AUTH_SESSION_SECRET !== 'string' || AUTH_SESSION_SECRET.length < 32) return res.status(503).send('Sign-in is not configured.');
  const state = randomBase64Url(32);
  const verifier = randomBase64Url(48);
  const challenge = await createPkceChallenge(verifier);
  const nonce = randomBase64Url(32);
  const next = safeRelativeRedirect(requestUrl.searchParams.get('next'), '/');
  const stateCookie = await signCookie({ typ: 'oauth_state', provider, state, verifier, nonce, next, ...(client === 'ios' ? { client: 'ios' } : {}), exp: Math.floor(Date.now() / 1000) + 600 }, AUTH_SESSION_SECRET);
  const redirectUri = provider === 'google' && process.env.AUTH_REDIRECT_URI ? process.env.AUTH_REDIRECT_URI : `${requestUrl.origin}${callbackPath(provider)}`;
  const clientId = process.env[`${provider.toUpperCase()}_CLIENT_ID`];
  const authorizationUrl = makeProviderAuthorizationUrl(provider, { clientId, redirectUri, state, challenge, nonce });
  const stateCookieBase = authCookieAttributes(req, requestUrl, provider === 'apple' ? 'None' : 'Lax');
  res.setHeader('Set-Cookie', `ms_oauth_state=${stateCookie}; ${stateCookieBase}; Max-Age=600`);
  return res.redirect(302, authorizationUrl);
}
