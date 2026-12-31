import { authCallback } from './authCallback.mjs';
import {
  applyCapacitorCors,
  authCookieAttributes,
  callbackPath,
  createAppleClientSecret,
  createPkceChallenge,
  getSessionFromRequest,
  handleCapacitorPreflight,
  isAllowedProviderAccount,
  makeProviderAuthorizationUrl,
  providerConfigured,
  providerCredentialsConfigured,
  randomBase64Url,
  requestUrlForAuth,
  safeRelativeRedirect,
  sha256Hex,
  signCookie,
  verifyAppleIdentityToken,
  verifyCookie,
} from './webAuth.mjs';
import { consumeIosTicket, isUserDeleted, saveAppleRefreshToken } from './userStore.mjs';

export async function loginHandler(req, res) {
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

export function callbackGoogleHandler(req, res) {
  return authCallback(req, res, 'google');
}

export function callbackMicrosoftHandler(req, res) {
  return authCallback(req, res, 'microsoft');
}

export function callbackAppleHandler(req, res) {
  return authCallback(req, res, 'apple');
}

export function providersHandler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  applyCapacitorCors(req, res);
  if (handleCapacitorPreflight(req, res)) return res;
  if (req.method !== 'GET') return res.status(405).setHeader('Allow', 'GET').json({ error: 'Method not allowed' });
  return res.status(200).json({ providers: { apple: providerConfigured('apple'), google: providerConfigured('google'), microsoft: providerConfigured('microsoft') } });
}

export async function sessionHandler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  applyCapacitorCors(req, res);
  if (handleCapacitorPreflight(req, res)) return res;
  if (req.method !== 'GET') return res.status(405).setHeader('Allow', 'GET').json({ authenticated: false, user: null });
  const payload = await getSessionFromRequest(req);
  const authenticated = Boolean(payload?.userId && payload.user && typeof payload.user === 'object');
  return res.status(200).json({ authenticated, user: authenticated ? { ...payload.user, provider: payload.provider, userId: payload.userId } : null });
}

export async function logoutHandler(req, res) {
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

export async function iosExchangeHandler(req, res) {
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

function displayName(value) {
  const given = typeof value?.givenName === 'string' ? value.givenName.trim() : '';
  const family = typeof value?.familyName === 'string' ? value.familyName.trim() : '';
  return [given, family].filter(Boolean).join(' ').slice(0, 200);
}

export async function appleNativeHandler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  applyCapacitorCors(req, res);
  if (handleCapacitorPreflight(req, res)) return res;
  if (req.method !== 'POST') return res.status(405).setHeader('Allow', 'POST, OPTIONS').json({ error: 'Method not allowed' });
  const secret = process.env.AUTH_SESSION_SECRET;
  if (typeof secret !== 'string' || secret.length < 32) return res.status(503).json({ error: 'Sign-in is not configured' });
  let body;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; }
  catch { return res.status(400).json({ error: 'Invalid request body' }); }
  if (typeof body?.identityToken !== 'string' || typeof body?.nonce !== 'string' || !body.nonce.trim()) return res.status(400).json({ error: 'Identity token and nonce are required' });
  if (body.authorizationCode !== undefined && (typeof body.authorizationCode !== 'string' || !body.authorizationCode || body.authorizationCode.length > 4096)) return res.status(400).json({ error: 'Invalid Apple authorization code' });
  try {
    const configured = String(process.env.APPLE_BUNDLE_ID || 'com.minnatussamee.app').split(',').map((value) => value.trim()).filter(Boolean);
    const nonceHash = await sha256Hex(body.nonce);
    const claims = await verifyAppleIdentityToken(body.identityToken, configured, fetch);
    if (claims.nonce !== nonceHash) return res.status(401).json({ error: 'Apple nonce did not match' });
    if (!isAllowedProviderAccount('apple', { email: claims.email, email_verified: claims.email_verified }, process.env)) return res.status(403).json({ error: 'This account is not allowed' });
    const userId = `apple:${claims.sub}`;
    const now = Math.floor(Date.now() / 1000);
    const nowMs = Date.now();
    if (await isUserDeleted(userId, nowMs)) return res.status(401).json({ error: 'This account was deleted. Sign in again to create a fresh profile.' });
    const user = { email: typeof claims.email === 'string' ? claims.email.toLowerCase() : '', name: displayName(body.fullName), picture: '', provider: 'apple', userId };
    const nativeClientId = String(process.env.APPLE_BUNDLE_ID || 'com.minnatussamee.app').split(',')[0].trim();
    const appleSigningReady = Boolean(process.env.APPLE_TEAM_ID && process.env.APPLE_KEY_ID && process.env.APPLE_PRIVATE_KEY);
    if (body.authorizationCode && appleSigningReady) {
      let tokenResponse;
      try {
        const clientSecret = await createAppleClientSecret({ ...process.env, APPLE_CLIENT_ID: nativeClientId });
        tokenResponse = await fetch('https://appleid.apple.com/auth/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: new URLSearchParams({ client_id: nativeClientId, client_secret: clientSecret, code: body.authorizationCode, grant_type: 'authorization_code' }) });
      } catch { return res.status(503).json({ error: 'Apple authorization is temporarily unavailable' }); }
      if (!tokenResponse.ok) return res.status(503).json({ error: 'Apple authorization is temporarily unavailable' });
      const tokenData = await tokenResponse.json().catch(() => ({}));
      if (typeof tokenData.refresh_token === 'string') {
        try { await saveAppleRefreshToken({ ...user, sessionIat: now, sessionIatMs: nowMs }, tokenData.refresh_token, nativeClientId); }
        catch { return res.status(503).json({ error: 'Account storage is temporarily unavailable' }); }
      }
    }
    const token = await signCookie({ typ: 'session', provider: 'apple', sub: claims.sub, userId, iat: now, iatMs: nowMs, email_verified: claims.email_verified === true || claims.email_verified === 'true', user, exp: now + 30 * 24 * 60 * 60 }, secret);
    return res.status(200).json({ token, expiresAt: new Date((now + 30 * 24 * 60 * 60) * 1000).toISOString(), user });
  } catch (error) {
    if (error?.code === 'AUTH_PROVIDER_UNAVAILABLE' || error?.code === 'FIRESTORE_UNAVAILABLE') return res.status(503).json({ error: 'Sign-in is temporarily unavailable' });
    if (error instanceof Error && /Firestore|database|temporarily unavailable|storage failed/i.test(error.message)) return res.status(503).json({ error: 'Account storage is temporarily unavailable' });
    return res.status(401).json({ error: 'Apple identity token is invalid' });
  }
}
