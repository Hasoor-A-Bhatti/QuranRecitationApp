import { LocateFixed, Minus, Plus, Repeat, X } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePlaybackTime, usePlayer } from '../context/PlayerContext';
import type { QueueTrack, WordSegment } from '../types/quran';
import { EqualizerBars } from './EqualizerBars';

const FONT_SIZE_KEY = 'qiraah:lyricsFontSize:v1';

const FONT_SCALES = [
  { label: 'S', textClass: 'text-xl sm:text-2xl leading-[2.1]' },
  { label: 'M', textClass: 'text-2xl sm:text-3xl leading-[2.2]' },
  { label: 'L', textClass: 'text-3xl sm:text-4xl leading-[2.25]' },
  { label: 'XL', textClass: 'text-4xl sm:text-[42px] leading-[2.3]' },
] as const;

const ARABIC_INDIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
const PAUSE_SIGN_RE = /^[\u06D6-\u06ED\u06DE\u06E9]+$/;

export function toArabicIndic(num: number): string {
  return String(num).replace(/\d/g, (d) => ARABIC_INDIC_DIGITS[Number(d)]);
}

interface ParsedToken {
  text: string;
  wordIdx: number | null;
  anchorWordIdx: number;
}

function parseArabicTokens(text: string): ParsedToken[] {
  const raw = text.trim().split(/\s+/).filter(Boolean);
  let spokenCounter = 0;
  return raw.map((token) => {
    if (PAUSE_SIGN_RE.test(token)) {
      return { text: token, wordIdx: null, anchorWordIdx: spokenCounter };
    }
    spokenCounter += 1;
    return { text: token, wordIdx: spokenCounter, anchorWordIdx: spokenCounter };
  });
}

interface ActiveSyncState {
  activeWordIdx: number;
  isRepeatingPhrase: boolean;
}

export function resolveActiveWordFromSegments(
  segments: WordSegment[] | undefined,
  currentTimeMs: number,
  durationMs: number,
  spokenCount: number
): ActiveSyncState {
  if (!segments || segments.length === 0) {
    const ratio = durationMs > 0 ? Math.max(0, Math.min(1, currentTimeMs / durationMs)) : 0;
    const idx = Math.min(spokenCount, Math.max(1, Math.ceil(ratio * spokenCount)));
    return { activeWordIdx: ratio <= 0.01 ? 0 : idx, isRepeatingPhrase: false };
  }

  const t = currentTimeMs + 45;

  if (t < segments[0][1]) {
    return { activeWordIdx: 0, isRepeatingPhrase: false };
  }

  let matchedSegIdx = -1;
  for (let i = 0; i < segments.length; i++) {
    const [, startMs, endMs] = segments[i];
    if (t >= startMs && t < endMs) {
      matchedSegIdx = i;
      break;
    }
    if (t >= endMs) {
      matchedSegIdx = i;
    } else {
      break;
    }
  }

  if (matchedSegIdx < 0) {
    return { activeWordIdx: 0, isRepeatingPhrase: false };
  }

  const lastSeg = segments[segments.length - 1];
  if (matchedSegIdx === segments.length - 1 && t > lastSeg[2] + 350) {
    return { activeWordIdx: spokenCount + 1, isRepeatingPhrase: false };
  }

  const activeWordIdx = segments[matchedSegIdx][0];
  let isRepeatingPhrase = false;
  for (let i = 0; i < matchedSegIdx; i++) {
    if (segments[i][0] === activeWordIdx) {
      isRepeatingPhrase = true;
      break;
    }
  }

  return { activeWordIdx, isRepeatingPhrase };
}

/**
 * Self-contained live active Arabic verse text subscribing to PlaybackTimeContext
 * so only the single active verse re-renders at 30fps while scrolling stays 60/120fps.
 */
export function LiveActiveArabicVerse({
  text,
  segments,
  fallbackDurationSec,
  isPlaying,
  className = '',
}: {
  text: string;
  segments?: WordSegment[];
  fallbackDurationSec: number;
  isPlaying: boolean;
  className?: string;
}) {
  const { currentTime, duration } = usePlaybackTime();
  const tokens = useMemo(() => parseArabicTokens(text), [text]);
  const spokenCount = useMemo(
    () => tokens.reduce((acc, t) => (t.wordIdx !== null ? acc + 1 : acc), 0),
    [tokens]
  );

  const currentTimeMs = currentTime * 1000;
  const durationMs = (duration || fallbackDurationSec || 0) * 1000;

  const { activeWordIdx, isRepeatingPhrase } = resolveActiveWordFromSegments(
    segments,
    currentTimeMs,
    durationMs,
    spokenCount
  );

  return (
    <span dir="rtl" className={`font-arabic ${className}`}>
      {tokens.map((tok, i) => {
        const isPause = tok.wordIdx === null;
        const isCurrent = tok.wordIdx !== null && tok.wordIdx === activeWordIdx;
        const isPast =
          tok.wordIdx === null
            ? tok.anchorWordIdx > 0 && tok.anchorWordIdx < activeWordIdx
            : tok.wordIdx < activeWordIdx;

        let wordStyle = 'text-white/45';
        if (isCurrent) {
          wordStyle = isRepeatingPhrase
            ? 'text-amber-300 drop-shadow-[0_0_16px_rgba(251,191,36,0.7)]'
            : isPlaying
            ? 'text-emerald-300 drop-shadow-[0_0_16px_rgba(52,211,153,0.7)]'
            : 'text-emerald-200';
        } else if (isPast) {
          wordStyle = isPause ? 'text-white/75' : 'text-white';
        } else if (isPause) {
          wordStyle = 'text-white/35';
        }

        return (
          <span key={i} className={`transition-colors duration-100 ${wordStyle}`}>
            {tok.text}
            {i < tokens.length - 1 ? ' ' : ''}
          </span>
        );
      })}
    </span>
  );
}

/** Active verse card in SyncedLyrics: isolated subscriber for live progress & repetition pill */
function ActiveLyricsVerseCard({
  track,
  isPlaying,
  compact,
  activeFontClass,
  onClick,
  buttonRef,
}: {
  track: QueueTrack;
  isPlaying: boolean;
  compact: boolean;
  activeFontClass: string;
  onClick: () => void;
  buttonRef: (node: HTMLButtonElement | null) => void;
}) {
  const { currentTime, duration } = usePlaybackTime();
  const currentTimeMs = currentTime * 1000;
  const durationMs = (duration || track.durationSeconds || 0) * 1000;
  const verseProgress = durationMs > 0 ? Math.min(1, currentTimeMs / durationMs) : 0;

  const spokenCount = useMemo(
    () =>
      track.arabicText
        .trim()
        .split(/\s+/)
        .filter((w) => w && !PAUSE_SIGN_RE.test(w)).length,
    [track.arabicText]
  );

  const { isRepeatingPhrase } = resolveActiveWordFromSegments(
    track.segments,
    currentTimeMs,
    durationMs,
    spokenCount
  );

  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={onClick}
      className={`group relative block w-full rounded-2xl bg-white/[0.11] text-right ring-1 ring-emerald-400/35 shadow-[0_12px_40px_rgba(0,0,0,0.35)] transition-all duration-300 ${
        compact ? 'px-4 py-3.5' : 'px-5 sm:px-7 py-5 sm:py-6'
      }`}
    >
      <div className="mb-2 flex items-center justify-between gap-2 text-left">
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-emerald-500/25 px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-emerald-300 ring-1 ring-emerald-400/30">
            {track.verseKey}
          </span>
          <EqualizerBars playing={isPlaying} className="h-3 w-3" />
          {isRepeatingPhrase && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/20 px-2 py-0.5 text-[10px] font-bold text-amber-300 ring-1 ring-amber-400/30">
              <Repeat className="h-2.5 w-2.5" />
              Repeating
            </span>
          )}
        </div>
        <span className="text-[11px] font-medium tabular-nums text-zinc-300">
          {track.durationFormatted}
        </span>
      </div>

      <div dir="rtl" className={`w-full text-right ${activeFontClass}`}>
        <LiveActiveArabicVerse
          text={track.arabicText}
          segments={track.segments}
          fallbackDurationSec={track.durationSeconds}
          isPlaying={isPlaying}
        />
        <span
          className="mr-2.5 inline-block font-arabic text-[0.72em] align-middle text-emerald-300/90"
          aria-hidden="true"
        >
          ﴿{toArabicIndic(track.ayah)}﴾
        </span>
      </div>

      <div className="mt-3.5 h-[3px] w-full overflow-hidden rounded-full bg-white/15">
        <div
          className="ml-auto h-full rounded-full bg-gradient-to-l from-emerald-300 to-teal-400"
          style={{ width: `${verseProgress * 100}%` }}
        />
      </div>
    </button>
  );
}

/** Memoized inactive verse card — performs ZERO re-renders during playback! */
const InactiveLyricsVerseCard = React.memo(function InactiveLyricsVerseCard({
  track,
  isPast,
  compact,
  activeFontClass,
  onClick,
}: {
  track: QueueTrack;
  isPast: boolean;
  compact: boolean;
  activeFontClass: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`verse-row-cv group relative block w-full rounded-2xl text-right transition-opacity duration-200 ${
        compact ? 'px-4 py-3' : 'px-5 sm:px-7 py-4 sm:py-5'
      } ${
        isPast
          ? 'opacity-45 hover:opacity-85 active:opacity-90 hover:bg-white/[0.04]'
          : 'opacity-65 hover:opacity-95 active:opacity-100 hover:bg-white/[0.05]'
      }`}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2 text-left">
        <span className="rounded-full bg-white/[0.07] px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-zinc-400">
          {track.verseKey}
        </span>
        <span className="text-[11px] font-medium tabular-nums text-zinc-400">
          {track.durationFormatted}
        </span>
      </div>

      <div dir="rtl" className={`w-full text-right ${activeFontClass}`}>
        <span className="font-arabic text-white/95">{track.arabicText}</span>
        <span
          className="mr-2.5 inline-block font-arabic text-[0.72em] align-middle text-white/40"
          aria-hidden="true"
        >
          ﴿{toArabicIndic(track.ayah)}﴾
        </span>
      </div>
    </button>
  );
});

interface SyncedLyricsProps {
  compact?: boolean;
  onOpenAlbum?: (slug: string) => void;
  onClose?: () => void;
}

export function SyncedLyrics({ compact = false, onOpenAlbum, onClose }: SyncedLyricsProps) {
  const {
    queue,
    currentIndex,
    currentTrack,
    isPlaying,
    playQueueIndex,
    togglePlay,
  } = usePlayer();

  const [fontScaleIdx, setFontScaleIdx] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(FONT_SIZE_KEY));
      if (Number.isInteger(saved) && saved >= 0 && saved < FONT_SCALES.length) return saved;
    } catch {
      // ignore
    }
    return compact ? 1 : 2;
  });

  const [autoScrollLocked, setAutoScrollLocked] = useState(true);
  const activeVerseElRef = useRef<HTMLButtonElement | null>(null);
  const isProgrammaticScrollRef = useRef(false);
  const programmaticTimerRef = useRef<number | null>(null);

  const changeFontScale = (delta: number) => {
    setFontScaleIdx((prev) => {
      const next = Math.max(0, Math.min(FONT_SCALES.length - 1, prev + delta));
      try {
        localStorage.setItem(FONT_SIZE_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const scrollToActiveVerse = useCallback((behavior: ScrollBehavior = 'smooth') => {
    const el = activeVerseElRef.current;
    if (!el) return;
    isProgrammaticScrollRef.current = true;
    if (programmaticTimerRef.current) {
      window.clearTimeout(programmaticTimerRef.current);
    }
    el.scrollIntoView({ behavior, block: 'center' });
    programmaticTimerRef.current = window.setTimeout(() => {
      isProgrammaticScrollRef.current = false;
    }, 650);
  }, []);

  useEffect(() => {
    if (autoScrollLocked && currentIndex >= 0) {
      const timer = window.setTimeout(() => scrollToActiveVerse('smooth'), 40);
      return () => window.clearTimeout(timer);
    }
  }, [autoScrollLocked, currentIndex, scrollToActiveVerse]);

  const handleUserScroll = () => {
    if (isProgrammaticScrollRef.current) return;
    if (autoScrollLocked) {
      setAutoScrollLocked(false);
    }
  };

  const handleResync = () => {
    setAutoScrollLocked(true);
    scrollToActiveVerse('smooth');
  };

  const handleVerseClick = useCallback(
    (idx: number) => {
      setAutoScrollLocked(true);
      if (idx === currentIndex) {
        togglePlay();
      } else {
        playQueueIndex(idx);
      }
    },
    [currentIndex, playQueueIndex, togglePlay]
  );

  if (!currentTrack || queue.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-8 text-center text-zinc-400">
        <p className="text-base font-semibold text-zinc-200">No recitation playing</p>
        <p className="mt-1 text-sm text-zinc-500">
          Start any chapter to follow along with synced Arabic verses.
        </p>
      </div>
    );
  }

  const activeFontClass = FONT_SCALES[fontScaleIdx].textClass;

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      {/* Top Bar */}
      <div
        className={`flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.08] ${
          compact ? 'px-4 py-2.5' : 'px-5 sm:px-8 py-4'
        }`}
      >
        <div className="min-w-0">
          {onOpenAlbum ? (
            <button
              type="button"
              onClick={() => onOpenAlbum(currentTrack.albumSlug)}
              className="group flex items-center gap-2.5 text-left"
            >
              <span className="truncate text-sm sm:text-base font-bold text-white group-hover:underline">
                {currentTrack.albumNumber}. {currentTrack.albumName}
              </span>
              <span dir="rtl" className="font-arabic text-base sm:text-lg text-emerald-300/90">
                {currentTrack.albumArabicName}
              </span>
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <span className="truncate text-xs font-bold uppercase tracking-wider text-white/80">
                Synced Arabic
              </span>
              <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300 tabular-nums">
                {currentTrack.verseKey}
              </span>
            </div>
          )}
          {!compact && (
            <div className="mt-0.5 text-xs text-zinc-300/75">
              Word-synced to Mishary Rashid Alafasy • Tap any verse to jump
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <div className="flex items-center gap-1 rounded-full bg-black/30 p-1 ring-1 ring-white/10 backdrop-blur-md">
            <button
              type="button"
              onClick={() => changeFontScale(-1)}
              disabled={fontScaleIdx === 0}
              aria-label="Decrease Arabic font size"
              className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-200 hover:bg-white/10 active:bg-white/20 disabled:opacity-35 transition"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <span className="w-6 text-center text-[11px] font-bold text-zinc-200 select-none">
              {FONT_SCALES[fontScaleIdx].label}
            </span>
            <button
              type="button"
              onClick={() => changeFontScale(1)}
              disabled={fontScaleIdx === FONT_SCALES.length - 1}
              aria-label="Increase Arabic font size"
              className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-200 hover:bg-white/10 active:bg-white/20 disabled:opacity-35 transition"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close live lyrics view"
              title="Close lyrics (L)"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-black/30 text-zinc-200 ring-1 ring-white/10 hover:bg-black/50 transition"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Synced Verses Stream */}
      <div
        onScroll={handleUserScroll}
        className={`flex-1 overflow-y-auto overscroll-contain ${
          compact ? 'px-3 py-5' : 'px-4 sm:px-10 lg:px-16 py-10'
        }`}
      >
        <div className="mx-auto max-w-3xl space-y-2.5 sm:space-y-4 pb-24">
          {queue.map((track, idx) =>
            idx === currentIndex ? (
              <ActiveLyricsVerseCard
                key={track.id}
                track={track}
                isPlaying={isPlaying}
                compact={compact}
                activeFontClass={activeFontClass}
                onClick={() => handleVerseClick(idx)}
                buttonRef={(node) => {
                  activeVerseElRef.current = node;
                }}
              />
            ) : (
              <InactiveLyricsVerseCard
                key={track.id}
                track={track}
                isPast={idx < currentIndex}
                compact={compact}
                activeFontClass={activeFontClass}
                onClick={() => handleVerseClick(idx)}
              />
            )
          )}
        </div>
      </div>

      {/* Floating Re-Sync Pill */}
      {!autoScrollLocked && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3.5 flex justify-center px-4">
          <button
            type="button"
            onClick={handleResync}
            className="pointer-events-auto inline-flex items-center gap-2 rounded-full bg-emerald-500 px-4 py-2.5 text-xs font-bold text-zinc-950 shadow-xl shadow-black/50 hover:bg-emerald-400 active:scale-95 transition"
          >
            <LocateFixed className="h-3.5 w-3.5" />
            <span>Sync to Verse {currentTrack.verseKey}</span>
          </button>
        </div>
      )}
    </div>
  );
}
