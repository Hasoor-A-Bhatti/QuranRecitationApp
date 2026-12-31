import { authCookieAttributes, createAppleClientSecret, isAllowedProviderAccount, randomBase64Url, requestUrlForAuth, safeRelativeRedirect, signCookie, validSession, verifyAppleIdentityToken, verifyCookie } from './webAuth.mjs';
import { saveAppleRefreshToken } from './userStore.mjs';

function cookieValue(header, name) {
  for (const part of String(header || '').split(';')) {
    const index = part.indexOf('=');
    if (index >= 0 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return '';
}

function parseAppleName(raw) {
  if (!raw) return '';
  try {
    const value = typeof raw === 'string' ? JSON.parse(raw) : raw;
    const name = value?.name || value;
    return [name?.firstName, name?.lastName].filter((part) => typeof part === 'string' && part.trim()).join(' ').trim();
  } catch { return ''; }
}

function fail(res, code, provider, clearState, ios = false) {
  res.setHeader('Set-Cookie', clearState);
  if (ios) return res.redirect(302, `minnatussamee://auth/callback?error=${encodeURIComponent(code)}`);
  const destination = new URL('/login', 'https://local.invalid');
  destination.searchParams.set('error', code);
  if (provider && provider !== 'google') destination.searchParams.set('provider', provider);
  return res.redirect(302, destination.pathname + destination.search);
}

async function verifyMicrosoftToken(token, clientId, nonce) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new Error('Invalid Microsoft identity token');
  const decode = (value) => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4)), (char) => char.charCodeAt(0))));
  const header = decode(parts[0]);
  const claims = decode(parts[1]);
  if (header.alg !== 'RS256' || !header.kid) throw new Error('Unsupported Microsoft token');
  const keyResponse = await fetch('https://login.microsoftonline.com/common/discovery/v2.0/keys');
  if (!keyResponse.ok) throw new Error('Could not load Microsoft signing keys');
  const keys = await keyResponse.json();
  const jwk = keys.keys?.find((key) => key.kid === header.kid && key.kty === 'RSA');
  if (!jwk) throw new Error('Unknown Microsoft signing key');
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const signature = Uint8Array.from(atob(parts[2].replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - parts[2].length % 4) % 4)), (char) => char.charCodeAt(0));
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, signature, new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  const expectedIssuer = typeof claims.tid === 'string' ? `https://login.microsoftonline.com/${claims.tid}/v2.0` : '';
  const keyIssuer = typeof jwk.issuer === 'string' ? jwk.issuer.replace('{tenantid}', claims.tid) : expectedIssuer;
  if (!valid || claims.aud !== clientId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(claims.tid || '') || claims.iss !== expectedIssuer || keyIssuer !== expectedIssuer || claims.nonce !== nonce || !Number.isFinite(claims.exp) || claims.exp <= Math.floor(Date.now() / 1000) || typeof claims.oid !== 'string' || !claims.oid) throw new Error('Invalid Microsoft token claims');
  return claims;
}

export async function authCallback(req, res, provider = 'google') {
  res.setHeader('Cache-Control', 'no-store');
  const method = provider === 'apple' ? 'POST' : 'GET';
  if (req.method !== method) return res.status(405).setHeader('Allow', method).end();
  const requestUrl = requestUrlForAuth(req);
  const clearState = `ms_oauth_state=; ${authCookieAttributes(req, requestUrl, 'None')}; Max-Age=0`;
  const secret = process.env.AUTH_SESSION_SECRET;
  if (typeof secret !== 'string' || secret.length < 32) {
    res.setHeader('Set-Cookie', clearState);
    return res.status(503).send('Sign-in is not configured.');
  }
  const params = provider === 'apple' ? new URLSearchParams(req.body || {}) : requestUrl.searchParams;
  const code = params.get('code');
  const state = params.get('state');
  const stateData = await verifyCookie(cookieValue(req.headers.cookie, 'ms_oauth_state'), secret);
  if (params.has('error')) return fail(res, 'cancelled', provider, clearState, stateData?.client === 'ios');
  if (!code || !state || !stateData || stateData.typ !== 'oauth_state' || (stateData.provider || 'google') !== provider || stateData.state !== state || !stateData.verifier) return fail(res, 'state', provider, clearState, stateData?.client === 'ios');

  try {
    const prefix = provider.toUpperCase();
    const clientId = process.env[`${prefix}_CLIENT_ID`];
    const clientSecret = provider === 'apple' ? await createAppleClientSecret() : process.env[`${prefix}_CLIENT_SECRET`];
    const redirectUri = provider === 'google' && process.env.AUTH_REDIRECT_URI ? process.env.AUTH_REDIRECT_URI : `${requestUrl.origin}/api/auth/callback${provider === 'google' ? '' : `/${provider}`}`;
    const tokenEndpoint = provider === 'google' ? 'https://oauth2.googleapis.com/token' : provider === 'microsoft' ? 'https://login.microsoftonline.com/common/oauth2/v2.0/token' : 'https://appleid.apple.com/auth/token';
    const body = new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' });
    if (provider !== 'apple') body.set('code_verifier', stateData.verifier);
    const tokenResponse = await fetch(tokenEndpoint, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body });
    if (!tokenResponse.ok) return fail(res, provider, provider, clearState, stateData.client === 'ios');
    const tokenData = await tokenResponse.json();
    let user;
    let sub;
    let userId;
    let emailVerified = false;
    let tenantId;
    if (provider === 'google') {
      const profileResponse = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${tokenData.access_token}`, Accept: 'application/json' } });
      if (!profileResponse.ok) return fail(res, 'google', provider, clearState, stateData.client === 'ios');
      const profile = await profileResponse.json();
      if (profile.email_verified !== true || !isAllowedProviderAccount('google', profile, process.env)) return fail(res, 'account', provider, clearState, stateData.client === 'ios');
      sub = profile.sub;
      emailVerified = profile.email_verified === true;
      user = { email: String(profile.email).toLowerCase(), name: typeof profile.name === 'string' ? profile.name : '', picture: typeof profile.picture === 'string' ? profile.picture : '' };
    } else if (provider === 'microsoft') {
      const claims = await verifyMicrosoftToken(tokenData.id_token, clientId, stateData.nonce);
      const email = claims.email || claims.preferred_username || '';
      if (!isAllowedProviderAccount('microsoft', { email, email_verified: claims.email_verified, tid: claims.tid }, process.env)) return fail(res, 'account', provider, clearState, stateData.client === 'ios');
      sub = claims.oid;
      emailVerified = claims.email_verified === true;
      tenantId = claims.tid;
      userId = `microsoft:${claims.tid}:${claims.oid}`;
      user = { email: String(email).toLowerCase(), name: claims.name || '', picture: '' };
    } else {
      const claims = await verifyAppleIdentityToken(tokenData.id_token, clientId);
      if (claims.nonce !== stateData.nonce) return fail(res, 'state', provider, clearState, stateData.client === 'ios');
      sub = claims.sub;
      emailVerified = claims.email_verified === true || claims.email_verified === 'true';
      if (!isAllowedProviderAccount('apple', { email: claims.email, email_verified: claims.email_verified }, process.env)) return fail(res, 'account', provider, clearState, stateData.client === 'ios');
      const formUser = parseAppleName(params.get('user'));
      user = { email: typeof claims.email === 'string' ? claims.email.toLowerCase() : '', name: formUser || '', picture: '' };
    }
    if (!sub) return fail(res, 'account', provider, clearState, stateData.client === 'ios');
    const issuedAt = Math.floor(Date.now() / 1000);
    const issuedAtMs = Date.now();
    userId ||= `${provider}:${sub}`;
    if (provider === 'apple' && typeof tokenData.refresh_token === 'string') {
      await saveAppleRefreshToken({ userId, provider, email: user.email, name: user.name, sessionIat: issuedAt, sessionIatMs: issuedAtMs }, tokenData.refresh_token);
    }
    if (stateData.client === 'ios') {
      const ticket = await signCookie({ typ: 'ios_ticket', jti: randomBase64Url(24), provider, sub, userId, email: user.email, name: user.name, picture: user.picture, email_verified: emailVerified, ...(tenantId ? { tid: tenantId } : {}), iat: issuedAt, iatMs: issuedAtMs, exp: issuedAt + 59 }, secret);
      res.setHeader('Set-Cookie', clearState);
      return res.redirect(302, `minnatussamee://auth/callback?ticket=${encodeURIComponent(ticket)}`);
    }
    const session = await signCookie({ typ: 'session', provider, sub, userId, iat: issuedAt, iatMs: issuedAtMs, email_verified: provider === 'google', user, exp: issuedAt + 604800 }, secret);
    if (!validSession(await verifyCookie(session, secret))) return fail(res, 'account', provider, clearState, stateData.client === 'ios');
    res.setHeader('Set-Cookie', [clearState, `ms_session=${session}; ${authCookieAttributes(req, requestUrl)}; Max-Age=604800`]);
    return res.redirect(302, safeRelativeRedirect(stateData.next, '/'));
  } catch (error) {
    const code = error?.code === 'AUTH_PROVIDER_UNAVAILABLE' || /Firestore|storage failed/i.test(error?.message || '') ? 'temporarily_unavailable' : provider;
    return fail(res, code, provider, clearState, stateData.client === 'ios');
  }
}
