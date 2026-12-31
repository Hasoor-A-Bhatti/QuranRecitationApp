import type { ReactNode } from 'react';
import type { WebSessionValue, SignInProvider } from '../hooks/useWebSession';

const APPLE_MARK = (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5 fill-current">
    <path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z" />
  </svg>
);

const GOOGLE_MARK = (
  <svg viewBox="0 0 48 48" aria-hidden="true" className="h-5 w-5">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);

const MICROSOFT_MARK = (
  <svg viewBox="0 0 21 21" aria-hidden="true" className="h-5 w-5">
    <path fill="#f25022" d="M1 1h9v9H1z" />
    <path fill="#7fba00" d="M11 1h9v9h-9z" />
    <path fill="#00a4ef" d="M1 11h9v9H1z" />
    <path fill="#ffb900" d="M11 11h9v9h-9z" />
  </svg>
);

const providers: { id: SignInProvider; label: string; mark: ReactNode; className: string }[] = [
  { id: 'apple', label: 'Apple', mark: APPLE_MARK, className: 'border border-white bg-white text-black hover:bg-white/90' },
  { id: 'google', label: 'Google', mark: GOOGLE_MARK, className: 'border border-white/15 bg-[#1c1c1e] text-white hover:bg-[#29292b]' },
  { id: 'microsoft', label: 'Microsoft', mark: MICROSOFT_MARK, className: 'border border-white/15 bg-[#1c1c1e] text-white hover:bg-[#29292b]' },
];

export function NativeSignInGate({ session }: { session: WebSessionValue }) {
  return (
    <main className="fixed inset-0 z-50 flex min-h-[100dvh] flex-col items-center overflow-y-auto bg-black px-6 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] pt-[calc(1.25rem+env(safe-area-inset-top,0px))] text-white motion-safe:animate-[gate-in_260ms_ease-out]">
      <div className="flex w-full max-w-sm flex-1 flex-col items-center justify-center py-5 text-center">
        <img src="/splash-logo.png" alt="Minnatus Samee" className="mb-7 h-[clamp(96px,26vw,132px)] w-auto object-contain" />
        <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.035em]">Minnatus Samee</h1>
        <p className="mt-2 max-w-[340px] text-[15px] leading-[1.45] text-white/65">
          Sync your Quran completion progress, study notes, and listening settings across devices.
        </p>

        <div className="mt-7 w-full space-y-3">
          {providers.map(({ id, label, mark, className }) => {
            const active = session.signingIn === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => void (id === 'apple' ? session.signInWithApple() : id === 'google' ? session.signInWithGoogle() : session.signInWithMicrosoft())}
                disabled={session.signingIn !== null}
                className={`relative flex h-12 w-full items-center justify-center gap-2.5 rounded-xl px-4 text-[16px] font-semibold transition-colors active:scale-[0.985] disabled:opacity-65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d8b15a] focus-visible:ring-offset-2 focus-visible:ring-offset-black ${className}`}
              >
                {active ? <span aria-hidden="true" className="h-[18px] w-[18px] animate-spin rounded-full border-2 border-current/25 border-t-current motion-reduce:animate-none" /> : mark}
                {active ? 'Signing in…' : `Continue with ${label}`}
              </button>
            );
          })}
        </div>

        <p role="status" className="mt-3 min-h-5 text-[13px] leading-snug text-[#e6d5ad] empty:hidden">
          {session.signInNotice}
        </p>
        <button
          type="button"
          onClick={session.continueWithoutAccount}
          className="mt-2 min-h-11 px-3 text-[14px] font-medium text-white/60 transition-colors hover:text-white focus-visible:rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
        >
          Continue without an account
        </button>
      </div>

      <footer className="flex min-h-11 items-center justify-center gap-6 text-[13px] text-white/55">
        <a href="https://quran-translation-114.vercel.app/privacy" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center rounded px-2 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50">
          Privacy
        </a>
        <a href="https://quran-translation-114.vercel.app/support" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center rounded px-2 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50">
          Support
        </a>
      </footer>
    </main>
  );
}
