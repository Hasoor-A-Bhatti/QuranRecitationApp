import { useEffect, useRef, useState } from 'react';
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
  const { seek, currentTrack, playbackStage } = usePlayer();
  const { currentTime, duration } = usePlaybackTime();
  const [dragTime, setDragTime] = useState<number | null>(null);
  const dragTimeRef = useRef<number | null>(null);

  useEffect(() => {
    dragTimeRef.current = null;
    setDragTime(null);
  }, [currentTrack?.id, playbackStage]);

  const effectiveDuration =
    duration > 0 ? duration : playbackStage === 'arabic' ? fallbackDuration : 0;
  const displayTime = dragTime !== null ? dragTime : currentTime;
  const pct = effectiveDuration > 0 ? Math.min(100, (displayTime / effectiveDuration) * 100) : 0;
  const isUrdu = playbackStage === 'urdu' || playbackStage === 'footnote';

  const handleDragChange = (value: number) => {
    dragTimeRef.current = value;
    setDragTime(value);
  };

  const commitDrag = () => {
    if (dragTimeRef.current === null) return;
    const value = dragTimeRef.current;
    dragTimeRef.current = null;
    setDragTime(null);
    seek(value);
  };

  const cancelDrag = () => {
    if (dragTimeRef.current === null) return;
    dragTimeRef.current = null;
    setDragTime(null);
  };

  if (variant === 'modal') {
    return (
      <div className="">
        <div className="relative flex h-11 items-center">
          <div
            className={`pointer-events-none absolute inset-x-0 rounded-full bg-fill-2 overflow-hidden transition-[height] duration-150 ${
              dragTime !== null ? 'h-2' : 'h-1'
            }`}
          >
            <div
              className={`h-full rounded-full transition-[background-color] duration-150 ${
                isUrdu ? 'bg-label-2' : 'bg-accent'
              }`}
              style={{ width: `${pct}%` }}
            />
          </div>
          <input
            type="range"
            min={0}
            max={effectiveDuration || 1}
            step={0.05}
            disabled={!currentTrack || effectiveDuration <= 0}
            value={Math.min(displayTime, effectiveDuration || 1)}
            onChange={(e) => handleDragChange(parseFloat(e.target.value))}
            onPointerUp={commitDrag}
            onTouchEnd={commitDrag}
            onMouseUp={commitDrag}
            onPointerCancel={cancelDrag}
            onBlur={commitDrag}
            onKeyUp={commitDrag}
            aria-label="Seek verse position"
            className="audio-slider touch-pan-x relative z-10 w-full h-11 disabled:opacity-50"
          />
        </div>
        <div className="-mt-2 flex items-center justify-between text-[12px] font-medium tabular-nums text-label-2">
          <span>{formatTime(displayTime)}</span>
          <span>-{formatTime(Math.max(0, effectiveDuration - displayTime))}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex w-full items-center gap-3">
      <span className="w-11 text-right text-xs font-semibold tabular-nums text-label-2">
        {formatTime(displayTime)}
      </span>
      <div className="relative flex flex-1 items-center h-7">
        <div className="pointer-events-none absolute inset-x-0 h-1 rounded-full bg-fill-2 overflow-hidden">
          <div
            className={`h-full rounded-full transition-[background-color] duration-150 ${
              isUrdu ? 'bg-label-2' : 'bg-accent'
            }`}
            style={{ width: `${pct}%` }}
          />
        </div>
        <input
          type="range"
          min={0}
          max={effectiveDuration || 1}
          step={0.05}
          disabled={!currentTrack || effectiveDuration <= 0}
          value={Math.min(displayTime, effectiveDuration || 1)}
          onChange={(e) => handleDragChange(parseFloat(e.target.value))}
          onPointerUp={commitDrag}
          onTouchEnd={commitDrag}
          onMouseUp={commitDrag}
          onPointerCancel={cancelDrag}
          onBlur={commitDrag}
          onKeyUp={commitDrag}
          aria-label="Seek audio position"
          className="audio-slider relative z-10 w-full h-7 disabled:opacity-50"
        />
      </div>
      <span className="w-11 text-xs font-semibold tabular-nums text-label-2">
        {formatTime(effectiveDuration)}
      </span>
    </div>
  );
}

/** Crisp live progress track for the 2x-height mobile glass playbar. */
export function MiniProgressBar({ fallbackDuration = 0 }: { fallbackDuration?: number }) {
  const { playbackStage } = usePlayer();
  const { currentTime, duration } = usePlaybackTime();
  const effectiveDuration =
    duration > 0 ? duration : playbackStage === 'arabic' ? fallbackDuration : 0;
  const pct = effectiveDuration > 0 ? Math.min(100, (currentTime / effectiveDuration) * 100) : 0;
  const isUrdu = playbackStage === 'urdu' || playbackStage === 'footnote';

  return (
    <div className="h-1.5 w-full rounded-full bg-fill-2 overflow-hidden">
      <div
        className={`h-full rounded-full ${
          isUrdu ? 'bg-label-2' : 'bg-accent'
        }`}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}
