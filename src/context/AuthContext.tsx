import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

export interface AuthUser {
  sub: string;
  email: string;
  name: string;
  picture: string;
}

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  googleClientId: string | null;
  isConfigured: boolean;
  isSigningIn: boolean;
  authError: string | null;
  clearAuthError: () => void;
  signInWithGoogleCredential: (credential: string) => Promise<void>;
  signOut: () => Promise<void>;
}

interface AuthMeResponse {
  configured?: boolean;
  clientId?: string | null;
  user?: AuthUser | null;
}

const FALLBACK_CLIENT_ID =
  (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() || null;

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [googleClientId, setGoogleClientId] = useState<string | null>(FALLBACK_CLIENT_ID);
  const [isConfigured, setIsConfigured] = useState<boolean>(Boolean(FALLBACK_CLIENT_ID));
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  useEffect(() => {
    let cancelled = false;

    fetch('/api/auth/me', {
      method: 'GET',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`Auth check failed (${res.status})`);
        return (await res.json()) as AuthMeResponse;
      })
      .then((data) => {
        if (cancelled) return;
        const resolvedClientId = data.clientId || FALLBACK_CLIENT_ID;
        setGoogleClientId(resolvedClientId);
        setIsConfigured(Boolean(data.configured || resolvedClientId));
        if (data.user && typeof data.user.email === 'string') {
          setUser(data.user);
          setStatus('authenticated');
        } else {
          setUser(null);
          setStatus('unauthenticated');
        }
      })
      .catch(() => {
        if (cancelled) return;
        setUser(null);
        setStatus('unauthenticated');
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const signInWithGoogleCredential = useCallback(async (credential: string) => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      const res = await fetch('/api/auth/google', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ credential }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        user?: AuthUser;
        error?: string;
      };

      if (!res.ok || !data.user) {
        throw new Error(data.error || 'Unable to verify your Google account. Please try again.');
      }

      setUser(data.user);
      setStatus('authenticated');
    } catch (err) {
      setUser(null);
      setStatus('unauthenticated');
      setAuthError(
        err instanceof Error ? err.message : 'Unable to complete Google sign-in. Please try again.'
      );
    } finally {
      setIsSigningIn(false);
    }
  }, []);

  const signOut = useCallback(async () => {
    setAuthError(null);
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
      });
    } catch {
      // Clear local auth state even if network logout fails
    }

    try {
      const googleApi = (
        window as unknown as {
          google?: { accounts?: { id?: { disableAutoSelect?: () => void } } };
        }
      ).google;
      googleApi?.accounts?.id?.disableAutoSelect?.();
    } catch {
      // Ignore GIS cleanup errors
    }

    setUser(null);
    setStatus('unauthenticated');
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      googleClientId,
      isConfigured,
      isSigningIn,
      authError,
      clearAuthError,
      signInWithGoogleCredential,
      signOut,
    }),
    [
      status,
      user,
      googleClientId,
      isConfigured,
      isSigningIn,
      authError,
      clearAuthError,
      signInWithGoogleCredential,
      signOut,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
