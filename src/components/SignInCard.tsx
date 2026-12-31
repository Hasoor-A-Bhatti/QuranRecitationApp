import type { ReactNode } from 'react';
import type { WebSessionValue } from '../hooks/useWebSession';

const APPLE = (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="h-[18px] w-[18px] fill-current">
    <path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z" />
  </svg>
);
const GOOGLE = (
  <svg viewBox="0 0 48 48" aria-hidden="true" className="h-[18px] w-[18px]">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);
const MICROSOFT = (
  <svg viewBox="0 0 21 21" aria-hidden="true" className="h-[18px] w-[18px]">
    <path fill="#f25022" d="M1 1h9v9H1z" />
    <path fill="#7fba00" d="M11 1h9v9h-9z" />
    <path fill="#00a4ef" d="M1 11h9v9H1z" />
    <path fill="#ffb900" d="M11 11h9v9h-9z" />
  </svg>
);

const button =
  'flex h-12 w-full items-center justify-center gap-2.5 rounded-xl text-[17px] font-semibold transition-transform active:scale-[0.98] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60';
const secondary = `${button} border border-separator bg-grouped text-label`;

/** Optional, never a wall (App Review 5.1.1(v)); Apple first and most prominent (4.8). */
export function SignInCard({ session }: { session: WebSessionValue }) {
  const { signingIn, signInNotice } = session;
  const provider = (name: string, id: string, icon: ReactNode, onClick: () => void, className: string) => (
    <button type="button" onClick={onClick} disabled={signingIn !== null} className={className}>
      {icon}
      {signingIn === id ? 'Signing in…' : `Continue with ${name}`}
    </button>
  );

  return (
    <section aria-labelledby="sign-in-title" className="rounded-xl bg-grouped p-4">
      <h3 id="sign-in-title" className="text-[20px] font-bold text-label">
        Sign in to Sync Across Devices
      </h3>
      <p className="mt-1 text-[15px] leading-snug text-label-2">
        Keep your Quran completion and streaks, verse study notes, bookmarks and settings on every device. Everything keeps
        working without an account.
      </p>
      <div className="mt-4 space-y-2.5">
        {provider('Apple', 'apple', APPLE, () => void session.signInWithApple(), `${button} bg-black text-white [[data-theme=dark]_&]:bg-white [[data-theme=dark]_&]:text-black`)}
        {provider('Google', 'google', GOOGLE, () => void session.signInWithGoogle(), secondary)}
        {provider('Microsoft', 'microsoft', MICROSOFT, () => void session.signInWithMicrosoft(), secondary)}
      </div>
      <p role="status" className="mt-3 text-[13px] text-label-2 empty:hidden">
        {signInNotice}
      </p>
    </section>
  );
}
