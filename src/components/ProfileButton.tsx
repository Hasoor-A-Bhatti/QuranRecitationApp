import { User } from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import type { WebSessionValue } from '../hooks/useWebSession';
import { formatPercent } from '../utils/progress';
import { ProgressRing } from './Progress';

export function initialsOf(session: WebSessionValue): string {
  if (!session.authenticated) return '';
  const words = (session.name ?? session.email?.split('@')[0] ?? '').split(/[\s._-]+/).filter(Boolean);
  const picked = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  return picked.map((word) => [...word][0].toUpperCase()).join('');
}

export function ProfileButton({ session, className = '' }: { session: WebSessionValue; className?: string }) {
  const { overallPercent, setProfileOpen } = usePlayer();
  const initials = initialsOf(session);
  const label = `Profile and settings, ${formatPercent(overallPercent)} of the Quran completed`;

  return (
    <button
      type="button"
      aria-label={label}
      aria-haspopup="dialog"
      title={label}
      onClick={() => setProfileOpen(true)}
      className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-fill text-accent transition-transform duration-150 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${className}`}
    >
      <span className="absolute inset-0">
        <ProgressRing percent={overallPercent} size={36} stroke={2} />
      </span>
      {initials ? (
        <span className="text-[12px] font-semibold leading-none">{initials}</span>
      ) : (
        <User className="h-[18px] w-[18px]" strokeWidth={2.2} />
      )}
    </button>
  );
}
