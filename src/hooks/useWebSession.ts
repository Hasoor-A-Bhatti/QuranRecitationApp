import { Capacitor } from '@capacitor/core';
import { useCallback, useEffect, useRef, useState } from 'react';

interface SessionResponse {
  authenticated?: unknown;
  user?: { email?: unknown } | null;
}

export interface WebSessionValue {
  authenticated: boolean;
  email: string | null;
  isSigningOut: boolean;
  signOut: () => Promise<void>;
}

const nativeSignOut = async () => {};

export function useWebSession(): WebSessionValue {
  const isNative = Capacitor.isNativePlatform();
  const [authenticated, setAuthenticated] = useState(false);
  const [email, setEmail] = useState<string | null>(null);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const signingOutRef = useRef(false);

  useEffect(() => {
    if (isNative) return;
    let active = true;
    void fetch('/api/auth/session', { credentials: 'same-origin', cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json()) as SessionResponse;
      })
      .then((session) => {
        if (!active || session?.authenticated !== true) return;
        setAuthenticated(true);
        setEmail(typeof session.user?.email === 'string' ? session.user.email : null);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isNative]);

  const signOut = useCallback(async () => {
    if (isNative || signingOutRef.current) return;
    signingOutRef.current = true;
    setIsSigningOut(true);
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
    } catch {
      // Continue to the signed-out page if the session endpoint is unavailable.
    }
    window.location.assign('/login?signedOut=1');
  }, [isNative]);

  if (isNative) {
    return { authenticated: false, email: null, isSigningOut: false, signOut: nativeSignOut };
  }

  return { authenticated, email, isSigningOut, signOut };
}
