import { useEffect, useState } from 'react';
import { usePlayer } from '../context/PlayerContext';
import { formatPercent } from '../utils/progress';

export function ProgressRing({ percent, size, stroke }: { percent: number; size: number; stroke: number }) {
  const radius = (size - stroke) / 2;
  const length = 2 * Math.PI * radius;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="var(--app-fill-2)" strokeWidth={stroke} />
      {percent > 0 && (
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--app-accent)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={length}
          strokeDashoffset={length * (1 - percent / 100)}
        />
      )}
    </svg>
  );
}

export function ProgressBar({ percent, className = '' }: { percent: number; className?: string }) {
  return (
    <div className={`h-[3px] overflow-hidden rounded-full bg-fill-2 ${className}`} aria-hidden="true">
      <div className="h-full rounded-full bg-accent" style={{ width: `${Math.min(100, percent)}%` }} />
    </div>
  );
}

/** Renders nothing until a chapter has been started. */
export function ChapterProgressPill({ number, verseCount }: { number: number; verseCount: number }) {
  const { completed, percent } = usePlayer().chapterProgress(number, verseCount);
  if (!completed) return null;
  return (
    <span className="shrink-0 rounded-full bg-accent/12 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-accent">
      <span className="sr-only">Completed </span>
      {formatPercent(percent)}
    </span>
  );
}

/** "14:59 left" or "Stops after this surah"; ticks on its own so the player context stays quiet. */
export function SleepRemaining({ className = '' }: { className?: string }) {
  const { sleepTimer } = usePlayer();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (sleepTimer.endsAt === null) return;
    setNow(Date.now());
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [sleepTimer.endsAt]);

  if (sleepTimer.mode === 'off') return null;
  const seconds = Math.max(0, Math.ceil(((sleepTimer.endsAt ?? now) - now) / 1000));
  return (
    <span className={`block text-[12px] font-medium tabular-nums text-accent ${className}`}>
      {sleepTimer.mode === 'surah'
        ? 'Sleep timer: end of surah'
        : `Sleep timer: ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} left`}
    </span>
  );
}
