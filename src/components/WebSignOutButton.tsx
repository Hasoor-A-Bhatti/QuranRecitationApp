import { LogOut } from 'lucide-react';
import type { WebSessionValue } from '../hooks/useWebSession';

interface WebSignOutButtonProps {
  session: WebSessionValue;
  className?: string;
}

export function WebSignOutButton({ session, className = '' }: WebSignOutButtonProps) {
  if (!session.authenticated) return null;

  return (
    <button
      type="button"
      aria-label="Sign out"
      aria-busy={session.isSigningOut}
      title={session.email ? `Sign out (${session.email})` : 'Sign out'}
      disabled={session.isSigningOut}
      onClick={() => void session.signOut()}
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-fill text-label-2 transition-[background-color,color,transform] duration-150 hover:bg-red-500/10 hover:text-red-600 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:pointer-events-none disabled:opacity-60 dark:hover:text-red-300 ${className}`}
    >
      <LogOut className="h-[18px] w-[18px]" strokeWidth={2.2} />
    </button>
  );
}
