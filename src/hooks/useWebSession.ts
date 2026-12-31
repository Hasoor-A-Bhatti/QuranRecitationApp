import { Capacitor } from '@capacitor/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getTranslationApiBase } from '../utils/format';
import { NativeAuth } from '../utils/nativeAuth';

type User = { email?: unknown; name?: unknown; provider?: unknown; userId?: unknown };

interface SessionResponse {
  authenticated?: unknown;
  user?: User | null;
}

export type SignInProvider = 'apple' | 'google' | 'microsoft';

export interface WebSessionValue {
  authenticated: boolean;
  isSessionResolved: boolean;
  guestDismissed: boolean;
  continueWithoutAccount: () => void;
  email: string | null;
  name: string | null;
  provider: string | null;
  userId: string | null;
  isSigningOut: boolean;
  signOut: () => Promise<void>;
  /** Native iOS only: the Keychain session, sent as a Bearer token. The web uses its cookie. */
  authToken: string | null;
  signingIn: SignInProvider | null;
  signInNotice: string | null;
  signInWithApple: () => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signInWithMicrosoft: () => Promise<void>;
  /** Forget a native session the server no longer accepts. */
  expireSession: (notice?: string) => Promise<void>;
}

const CACHED_USER_KEY = 'qiraah:nativeUser:v1';
const GUEST_DISMISSED_KEY = 'qiraah:guestDismissed:v1';
const CALLBACK_SCHEME = 'minnatussamee';
const text = (value: unknown) => (typeof value === 'string' && value ? value : null);
const coded = (code: string) => Object.assign(new Error(code), { code });

function cachedUser(): User | null {
  try {
    return JSON.parse(localStorage.getItem(CACHED_USER_KEY) ?? 'null');
  } catch {
    return null;
  }
}

async function postJson(path: string, body: unknown) {
  const response = await fetch(`${getTranslationApiBase()}${path}`, {
    method: 'POST',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw coded('failed');
  return response.json() as Promise<{ token?: unknown; user?: User }>;
}

async function webProviderSignIn(provider: 'google' | 'microsoft') {
  const { callbackUrl } = await NativeAuth.signInWithWebProvider({
    url: `${getTranslationApiBase()}/api/auth/login?provider=${provider}&client=ios`,
    callbackScheme: CALLBACK_SCHEME,
  });
  const params = new URL(callbackUrl).searchParams;
  const ticket = params.get('ticket');
  const err = params.get('error');
  if (!ticket) throw coded(err === 'access_denied' || err === 'cancelled' ? 'cancelled' : 'failed');
  return postJson('/api/auth/ios-exchange', { ticket });
}

async function appleSignIn() {
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('');
  const { identityToken, authorizationCode, fullName } = await NativeAuth.signInWithApple({ nonce });
  return postJson('/api/auth/apple-native', { identityToken, authorizationCode, nonce, fullName });
}

const NOTICES: Record<string, string> = {
  cancelled: 'Sign-in cancelled.',
  entitlement_missing:
    'Sign in with Apple needs App Store signing, so it is unavailable on this development build. Try Google or Microsoft.',
  keychain: 'Your sign-in could not be saved securely on this device. Please try again.',
};

export function useWebSession(): WebSessionValue {
  const isNative = Capacitor.isNativePlatform();
  const [isSessionResolved, setIsSessionResolved] = useState(!isNative);
  const [guestDismissed, setGuestDismissed] = useState(() => {
    try {
      return localStorage.getItem(GUEST_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [user, setUser] = useState<User | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [signingIn, setSigningIn] = useState<SignInProvider | null>(null);
  const [signInNotice, setSignInNotice] = useState<string | null>(null);
  const busyRef = useRef(false);
  const restoreAbortRef = useRef<AbortController | null>(null);
  const authEpochRef = useRef(0);

  const expireSession = useCallback(async (notice?: string) => {
    authEpochRef.current += 1;
    restoreAbortRef.current?.abort();
    restoreAbortRef.current = null;
    setAuthToken(null);
    setUser(null);
    localStorage.removeItem(CACHED_USER_KEY);
    if (isNative) {
      localStorage.removeItem(GUEST_DISMISSED_KEY);
      setGuestDismissed(false);
      if (notice !== undefined) setSignInNotice(notice);
    }
    await NativeAuth.clearSessionToken().catch(() => {});
  }, [isNative]);

  const continueWithoutAccount = useCallback(() => {
    if (!isNative) return;
    localStorage.setItem(GUEST_DISMISSED_KEY, '1');
    setGuestDismissed(true);
  }, [isNative]);

  useEffect(() => {
    let active = true;
    const restore = async () => {
      const epoch = authEpochRef.current;
      let token: string | undefined;
      let abortTimer: number | undefined;
      const controller = new AbortController();
      restoreAbortRef.current = controller;
      try {
        if (isNative) {
          token = (await NativeAuth.getSessionToken()).token;
          if (!active || authEpochRef.current !== epoch) return;
          if (!token) {
            setIsSessionResolved(true);
            return;
          }
          setAuthToken(token);
          const cached = cachedUser();
          if (cached) {
            setUser(cached);
            // Open immediately from cache; validate the Keychain token quietly in the background.
            setIsSessionResolved(true);
          } else {
            // Never let a stalled session check trap launch cover indefinitely when cache is missing.
            abortTimer = window.setTimeout(() => controller.abort(), 3000);
          }
        }
        const response = await fetch(`${isNative ? getTranslationApiBase() : ''}/api/auth/session`, {
          cache: 'no-store',
          signal: controller.signal,
          ...(token
            ? { credentials: 'omit', headers: { Authorization: `Bearer ${token}`, 'X-Requested-With': 'fetch' } }
            : { credentials: 'same-origin' }),
        });
        if (!active || authEpochRef.current !== epoch) return;
        if (response.status === 401) {
          if (isNative) await expireSession();
          return;
        }
        if (!response.ok) return;
        const session = (await response.json()) as SessionResponse;
        if (!active || authEpochRef.current !== epoch) return;
        if (session.authenticated === true && session.user) {
          setUser(session.user);
          if (isNative) localStorage.setItem(CACHED_USER_KEY, JSON.stringify(session.user));
        } else if (isNative) {
          await expireSession();
        }
      } finally {
        if (abortTimer !== undefined) window.clearTimeout(abortTimer);
        if (restoreAbortRef.current === controller) restoreAbortRef.current = null;
        if (isNative && active) setIsSessionResolved(true);
      }
    };
    void restore().catch(() => {
      if (isNative && active) setIsSessionResolved(true);
    });
    return () => {
      active = false;
      restoreAbortRef.current?.abort();
      restoreAbortRef.current = null;
    };
  }, [isNative, expireSession]);

  const signIn = useCallback(
    async (provider: SignInProvider) => {
      if (!isNative || busyRef.current) return;
      authEpochRef.current += 1;
      restoreAbortRef.current?.abort();
      restoreAbortRef.current = null;
      busyRef.current = true;
      setSigningIn(provider);
      setSignInNotice(null);
      try {
        const result = provider === 'apple' ? await appleSignIn() : await webProviderSignIn(provider);
        if (typeof result.token !== 'string' || !result.user) throw coded('failed');
        await NativeAuth.setSessionToken({ token: result.token });
        localStorage.setItem(CACHED_USER_KEY, JSON.stringify(result.user));
        setUser(result.user);
        setAuthToken(result.token);
      } catch (error) {
        const code = (error as { code?: string }).code ?? '';
        setSignInNotice(NOTICES[code] ?? 'Could not sign in. Check your connection and try again.');
      } finally {
        busyRef.current = false;
        setSigningIn(null);
      }
    },
    [isNative]
  );

  const signInWithApple = useCallback(() => signIn('apple'), [signIn]);
  const signInWithGoogle = useCallback(() => signIn('google'), [signIn]);
  const signInWithMicrosoft = useCallback(() => signIn('microsoft'), [signIn]);

  const signOut = useCallback(async () => {
    if (busyRef.current) return;
    authEpochRef.current += 1;
    restoreAbortRef.current?.abort();
    restoreAbortRef.current = null;
    busyRef.current = true;
    setIsSigningOut(true);
    try {
      await fetch(`${isNative ? getTranslationApiBase() : ''}/api/auth/logout`, {
        method: 'POST',
        credentials: isNative ? 'omit' : 'same-origin',
        headers: {
          Accept: 'application/json',
          'X-Requested-With': 'fetch',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      });
    } catch {
      // Best effort: the local session is dropped either way.
    }
    if (!isNative) return window.location.assign('/login?signedOut=1');
    await expireSession('Signed out.');
    busyRef.current = false;
    setIsSigningOut(false);
  }, [isNative, authToken, expireSession]);

  return {
    authenticated: Boolean(user) && (!isNative || Boolean(authToken)),
    isSessionResolved,
    guestDismissed,
    continueWithoutAccount,
    email: text(user?.email),
    name: text(user?.name),
    provider: text(user?.provider),
    userId: text(user?.userId) ?? text(user?.email),
    isSigningOut,
    signOut,
    authToken,
    signingIn,
    signInNotice,
    signInWithApple,
    signInWithGoogle,
    signInWithMicrosoft,
    expireSession,
  };
}
