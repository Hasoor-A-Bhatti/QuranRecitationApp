import { useState } from 'react';
import { usePlaybackTime, usePlayer } from '../context/PlayerContext';
import { formatTime } from '../utils/format';

interface ScrubberProps {
  variant?: 'desktop' | 'modal';
  fallbackDuration?: number;
}

/**
 * Isolated scrubber subscribing to PlaybackTimeContext so 30fps time updates
 * never trigger re-renders in surrounding player chrome or track lists.
 */
export function Scrubber({ variant = 'desktop', fallbackDuration = 0 }: ScrubberProps) {
  const { seek } = usePlayer();
  const { currentTime, duration } = usePlaybackTime();
  const [dragTime, setDragTime] = useState<number | null>(null);

  const effectiveDuration = duration > 0 ? duration : fallbackDuration;
  const displayTime = dragTime !== null ? dragTime : currentTime;
  const pct = effectiveDuration > 0 ? Math.min(100, (displayTime / effectiveDuration) * 100) : 0;

  const commitSeek = (value: number) => {
    seek(value);
    setDragTime(null);
  };

  if (variant === 'modal') {
    return (
      <div className="space-y-1">
        <div className="relative flex h-9 items-center">
          <div
            className={`pointer-events-none absolute inset-x-0 rounded-full bg-white/20 overflow-hidden transition-[height] duration-150 ${
              dragTime !== null ? 'h-2.5' : 'h-1.5'
            }`}
          >
            <div
              className="h-full rounded-full bg-white"
              style={{ width: `${pct}%` }}
            />
          </div>
          <input
            type="range"
            min={0}
            max={effectiveDuration || 1}
            step={0.05}
            value={Math.min(displayTime, effectiveDuration || 1)}
            onChange={(e) => setDragTime(parseFloat(e.target.value))}
            onPointerUp={(e) => commitSeek(parseFloat((e.target as HTMLInputElement).value))}
            onTouchEnd={(e) => commitSeek(parseFloat((e.target as HTMLInputElement).value))}
            onKeyUp={(e) => commitSeek(parseFloat((e.target as HTMLInputElement).value))}
            aria-label="Seek verse position"
            className="audio-slider relative z-10 w-full h-9"
          />
        </div>
        <div className="flex items-center justify-between text-xs font-medium tabular-nums text-white/70">
          <span>{formatTime(displayTime)}</span>
          <span>-{formatTime(Math.max(0, effectiveDuration - displayTime))}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex w-full items-center gap-2.5">
      <span className="w-10 text-right text-[11px] font-medium tabular-nums text-zinc-400">
        {formatTime(displayTime)}
      </span>
      <div className="relative flex flex-1 items-center">
        <div className="pointer-events-none absolute inset-x-0 h-1 rounded-full bg-white/15 overflow-hidden">
          <div
            className="h-full rounded-full bg-emerald-400"
            style={{ width: `${pct}%` }}
          />
        </div>
        <input
          type="range"
          min={0}
          max={effectiveDuration || 1}
          step={0.05}
          value={Math.min(displayTime, effectiveDuration || 1)}
          onChange={(e) => setDragTime(parseFloat(e.target.value))}
          onPointerUp={(e) => commitSeek(parseFloat((e.target as HTMLInputElement).value))}
          onTouchEnd={(e) => commitSeek(parseFloat((e.target as HTMLInputElement).value))}
          onKeyUp={(e) => commitSeek(parseFloat((e.target as HTMLInputElement).value))}
          aria-label="Seek audio position"
          className="audio-slider relative z-10 w-full h-4"
        />
      </div>
      <span className="w-10 text-[11px] font-medium tabular-nums text-zinc-400">
        {formatTime(effectiveDuration)}
      </span>
    </div>
  );
}

/** Razor-thin live progress hairline for the mobile mini-player pill. */
export function MiniProgressBar({ fallbackDuration = 0 }: { fallbackDuration?: number }) {
  const { currentTime, duration } = usePlaybackTime();
  const effectiveDuration = duration > 0 ? duration : fallbackDuration;
  const pct = effectiveDuration > 0 ? Math.min(100, (currentTime / effectiveDuration) * 100) : 0;

  return (
    <div className="h-[2.5px] w-full bg-white/10">
      <div
        className="h-full bg-emerald-400"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}
