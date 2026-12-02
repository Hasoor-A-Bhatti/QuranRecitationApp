import {
  AlertCircle,
  BookOpenText,
  Car,
  Languages,
  Loader2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';

interface GoogleAccountsId {
  initialize: (config: {
    client_id: string;
    callback: (response: { credential?: string }) => void;
    auto_select?: boolean;
    cancel_on_tap_outside?: boolean;
  }) => void;
  renderButton: (
    parent: HTMLElement,
    options: {
      type?: 'standard' | 'icon';
      theme?: 'outline' | 'filled_blue' | 'filled_black';
      size?: 'large' | 'medium' | 'small';
      text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
      shape?: 'rectangular' | 'pill' | 'circle' | 'square';
      logo_alignment?: 'left' | 'center';
      width?: number;
    }
  ) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: GoogleAccountsId;
      };
    };
  }
}

const GIS_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';

function loadGoogleIdentityScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.google?.accounts?.id) return Promise.resolve();

  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${GIS_SCRIPT_SRC}"]`
    );
    if (existing) {
      if (window.google?.accounts?.id) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => reject(new Error('Could not load Google Sign-In script.')),
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = GIS_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Could not load Google Sign-In script.'));
    document.head.appendChild(script);
  });
}

export function LoginPage() {
  const {
    googleClientId,
    isConfigured,
    isSigningIn,
    authError,
    clearAuthError,
    signInWithGoogleCredential,
  } = useAuth();

  const buttonContainerRef = useRef<HTMLDivElement | null>(null);
  const signInRef = useRef(signInWithGoogleCredential);
  signInRef.current = signInWithGoogleCredential;

  const [scriptReady, setScriptReady] = useState(false);
  const [scriptError, setScriptError] = useState<string | null>(null);

  useEffect(() => {
    if (!googleClientId) return;
    let cancelled = false;
    setScriptError(null);

    loadGoogleIdentityScript()
      .then(() => {
        if (cancelled) return;
        const gsi = window.google?.accounts?.id;
        if (!gsi) {
          setScriptError('Google Sign-In failed to initialize. Please refresh the page.');
          return;
        }

        gsi.initialize({
          client_id: googleClientId,
          callback: (response) => {
            if (response.credential) {
              void signInRef.current(response.credential);
            }
          },
          auto_select: false,
          cancel_on_tap_outside: true,
        });

        const container = buttonContainerRef.current;
        if (container) {
          container.innerHTML = '';
          const measuredWidth = Math.max(
            240,
            Math.min(360, Math.floor(container.clientWidth || 320))
          );
          gsi.renderButton(container, {
            type: 'standard',
            theme: 'outline',
            size: 'large',
            text: 'continue_with',
            shape: 'pill',
            logo_alignment: 'left',
            width: measuredWidth,
          });
        }

        setScriptReady(true);
      })
      .catch((err) => {
        if (cancelled) return;
        setScriptError(
          err instanceof Error
            ? err.message
            : 'Unable to load Google Sign-In. Check your internet connection or ad blocker.'
        );
      });

    return () => {
      cancelled = true;
    };
  }, [googleClientId]);

  const currentOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'https://your-domain.vercel.app';

  const features = [
    { icon: Sparkles, label: 'All 114 Chapters' },
    { icon: BookOpenText, label: 'Word-Synced Arabic' },
    { icon: Languages, label: 'Urdu Translation' },
    { icon: Car, label: 'Driving-Safe Player' },
  ];

  const visibleError = authError || scriptError;

  return (
    <div className="relative flex min-h-[100dvh] w-full items-center justify-center overflow-hidden bg-[#eef2f7] px-4 py-8 pt-safe pb-safe text-slate-900">
      {/* Luminous Liquid Glass 3-orb aurora backdrop */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        <div className="absolute -top-32 -left-24 h-[520px] w-[520px] rounded-full bg-emerald-400 blur-[130px] opacity-[0.34]" />
        <div className="absolute top-1/3 -right-28 h-[500px] w-[500px] rounded-full bg-sky-400 blur-[135px] opacity-[0.26]" />
        <div className="absolute -bottom-32 left-1/4 h-[480px] w-[480px] rounded-full bg-indigo-400 blur-[140px] opacity-[0.24]" />
      </div>

      {/* Centered Floating Frosted Glass Auth Card */}
      <main className="relative z-10 w-full max-w-md">
        <div className="glass-dock rounded-[32px] p-6 sm:p-8 space-y-6">
          {/* Brand Header */}
          <div className="flex flex-col items-center text-center">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-3xl bg-gradient-to-br from-emerald-500 via-teal-600 to-emerald-700 text-white shadow-[0_14px_32px_rgba(16,185,129,0.34)] ring-1 ring-white/50">
              <Sparkles className="h-8 w-8" />
            </div>

            <div
              dir="rtl"
              className="font-arabic text-2xl sm:text-3xl font-bold text-emerald-700 leading-none"
            >
              القرآن الكريم
            </div>

            <h1 className="mt-2.5 text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
              Welcome to Qira&apos;ah
            </h1>
            <p className="mt-2 max-w-sm text-sm font-medium text-slate-600 leading-relaxed">
              Sign in with any Google account to stream verse-by-verse Quran recitation with live
              synced Arabic and Urdu translation.
            </p>
          </div>

          {/* Feature Highlights */}
          <div className="grid grid-cols-2 gap-2">
            {features.map(({ icon: Icon, label }) => (
              <div
                key={label}
                className="glass-pill flex items-center gap-2 rounded-2xl px-3 py-2.5 text-xs font-bold text-slate-800"
              >
                <Icon className="h-4 w-4 shrink-0 text-emerald-600" />
                <span className="truncate">{label}</span>
              </div>
            ))}
          </div>

          {/* Error Notice */}
          {visibleError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-2xl bg-red-50/90 px-3.5 py-3 text-xs font-semibold text-red-700 ring-1 ring-red-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <div className="min-w-0 flex-1 leading-relaxed">{visibleError}</div>
              {authError && (
                <button
                  type="button"
                  onClick={clearAuthError}
                  className="shrink-0 text-[11px] font-bold underline hover:text-red-900"
                >
                  Dismiss
                </button>
              )}
            </div>
          )}

          {/* Google SSO Action Area */}
          <div className="space-y-3">
            {isConfigured && googleClientId ? (
              <div className="glass-panel flex min-h-[76px] flex-col items-center justify-center rounded-2xl px-4 py-4">
                {isSigningIn ? (
                  <div className="flex items-center gap-2.5 text-sm font-bold text-slate-800">
                    <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
                    <span>Signing you in with Google...</span>
                  </div>
                ) : (
                  <>
                    {!scriptReady && !scriptError && (
                      <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                        <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
                        <span>Loading Google Sign-In...</span>
                      </div>
                    )}
                    <div
                      ref={buttonContainerRef}
                      className="flex w-full items-center justify-center"
                    />
                  </>
                )}
              </div>
            ) : (
              <div className="glass-panel rounded-2xl p-4 text-left space-y-2">
                <div className="text-xs font-extrabold uppercase tracking-wider text-amber-700">
                  Google SSO Setup Needed
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  Add your Google OAuth Web Client ID as{' '}
                  <code className="rounded bg-slate-900/10 px-1.5 py-0.5 font-mono text-[11px] text-slate-900">
                    GOOGLE_CLIENT_ID
                  </code>{' '}
                  in Vercel Environment Variables (or local{' '}
                  <code className="rounded bg-slate-900/10 px-1.5 py-0.5 font-mono text-[11px] text-slate-900">
                    .env.local
                  </code>
                  ), and authorize{' '}
                  <code className="rounded bg-slate-900/10 px-1.5 py-0.5 font-mono text-[11px] text-slate-900 break-all">
                    {currentOrigin}
                  </code>{' '}
                  in Google Cloud Console.
                </p>
              </div>
            )}

            <div className="flex items-center justify-center gap-1.5 text-[11px] font-medium text-slate-500">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
              <span>Any verified Google account can sign in</span>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
