import { Languages, LocateFixed, Minus, Plus, Repeat, X } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePlaybackTime, usePlayer } from '../context/PlayerContext';
import type { PlaybackStage, QueueTrack, WordSegment } from '../types/quran';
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
 * Shared pure renderer for tokenized Arabic verse text in Light Mode calligraphy.
 * Used by both LiveActiveArabicVerse and ActiveLyricsVerseCard so ActiveLyricsVerseCard
 * computes resolveActiveWordFromSegments only ONCE per 30fps tick.
 */
function TokenizedArabicVerse({
  tokens,
  activeWordIdx,
  isRepeatingPhrase,
  isPlaying,
  className = '',
}: {
  tokens: ParsedToken[];
  activeWordIdx: number;
  isRepeatingPhrase: boolean;
  isPlaying: boolean;
  className?: string;
}) {
  return (
    <span dir="rtl" className={`font-arabic ${className}`}>
      {tokens.map((tok, i) => {
        const isPause = tok.wordIdx === null;
        const isCurrent = tok.wordIdx !== null && tok.wordIdx === activeWordIdx;
        const isPast =
          tok.wordIdx === null
            ? tok.anchorWordIdx > 0 && tok.anchorWordIdx < activeWordIdx
            : tok.wordIdx < activeWordIdx;

        let wordStyle = 'text-slate-900/35';
        if (isCurrent) {
          wordStyle = isRepeatingPhrase
            ? 'text-amber-600 drop-shadow-[0_0_12px_rgba(217,119,6,0.28)]'
            : isPlaying
            ? 'text-emerald-600 drop-shadow-[0_0_12px_rgba(5,150,105,0.28)]'
            : 'text-emerald-700';
        } else if (isPause) {
          wordStyle = 'text-slate-500';
        } else if (isPast) {
          wordStyle = 'text-slate-900';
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

/**
 * Self-contained live active Arabic verse text subscribing to PlaybackTimeContext
 * so only the single active verse re-renders at 30fps while scrolling stays 60/120fps.
 */
export function LiveActiveArabicVerse({
  text,
  segments,
  fallbackDurationSec,
  isPlaying,
  playbackStage = 'arabic',
  className = '',
}: {
  text: string;
  segments?: WordSegment[];
  fallbackDurationSec: number;
  isPlaying: boolean;
  playbackStage?: PlaybackStage;
  className?: string;
}) {
  const { currentTime, duration } = usePlaybackTime();
  const tokens = useMemo(() => parseArabicTokens(text), [text]);
  const spokenCount = useMemo(
    () => tokens.reduce((acc, t) => (t.wordIdx !== null ? acc + 1 : acc), 0),
    [tokens]
  );

  // While Urdu translation is speaking, keep the full Arabic verse cleanly illuminated
  if (playbackStage === 'urdu') {
    return (
      <span dir="rtl" className={`font-arabic text-slate-900 ${className}`}>
        {text}
      </span>
    );
  }

  const currentTimeMs = currentTime * 1000;
  const durationMs = (duration || fallbackDurationSec || 0) * 1000;

  const { activeWordIdx, isRepeatingPhrase } = resolveActiveWordFromSegments(
    segments,
    currentTimeMs,
    durationMs,
    spokenCount
  );

  return (
    <TokenizedArabicVerse
      tokens={tokens}
      activeWordIdx={activeWordIdx}
      isRepeatingPhrase={isRepeatingPhrase}
      isPlaying={isPlaying}
      className={className}
    />
  );
}

/** Active verse card in SyncedLyrics: single subscriber for live word sync, progress & repetition pill */
function ActiveLyricsVerseCard({
  track,
  isPlaying,
  playbackStage,
  compact,
  activeFontClass,
  onClick,
  buttonRef,
}: {
  track: QueueTrack;
  isPlaying: boolean;
  playbackStage: PlaybackStage;
  compact: boolean;
  activeFontClass: string;
  onClick: () => void;
  buttonRef: (node: HTMLButtonElement | null) => void;
}) {
  const { currentTime, duration } = usePlaybackTime();
  const tokens = useMemo(() => parseArabicTokens(track.arabicText), [track.arabicText]);
  const spokenCount = useMemo(
    () => tokens.reduce((acc, t) => (t.wordIdx !== null ? acc + 1 : acc), 0),
    [tokens]
  );

  const isUrduStage = playbackStage === 'urdu';
  const currentTimeMs = currentTime * 1000;
  const durationMs =
    (duration > 0 ? duration : isUrduStage ? 0 : track.durationSeconds || 0) * 1000;
  const verseProgress = durationMs > 0 ? Math.min(1, currentTimeMs / durationMs) : 0;

  const { activeWordIdx, isRepeatingPhrase } = isUrduStage
    ? { activeWordIdx: spokenCount + 1, isRepeatingPhrase: false }
    : resolveActiveWordFromSegments(track.segments, currentTimeMs, durationMs, spokenCount);

  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={onClick}
      className={`group relative block w-full rounded-2xl bg-white/85 text-right ring-1 shadow-lg shadow-slate-900/[0.06] transition-all duration-300 ${
        isUrduStage ? 'ring-indigo-500/40' : 'ring-emerald-500/40'
      } ${compact ? 'px-4 py-3.5' : 'px-5 sm:px-7 py-5 sm:py-6'}`}
    >
      <div className="mb-2 flex items-center justify-between gap-2 text-left">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
          <span
            className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold tabular-nums ring-1 ${
              isUrduStage
                ? 'bg-indigo-600/12 text-indigo-700 ring-indigo-600/25'
                : 'bg-emerald-600/12 text-emerald-700 ring-emerald-600/25'
            }`}
          >
            {track.verseKey}
          </span>
          <EqualizerBars playing={isPlaying} className="h-3 w-3 shrink-0" />
          {isUrduStage && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-indigo-600/12 px-2 py-0.5 text-[10px] font-bold text-indigo-700 ring-1 ring-indigo-600/25">
              <Languages className="h-2.5 w-2.5" />
              <span>Urdu<span className="hidden min-[390px]:inline"> Translation</span></span>
            </span>
          )}
          {!isUrduStage && isRepeatingPhrase && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-700 ring-1 ring-amber-500/30">
              <Repeat className="h-2.5 w-2.5" />
              Repeating
            </span>
          )}
        </div>
        <span className="shrink-0 text-[11px] font-medium tabular-nums text-slate-500">
          {track.durationFormatted}
        </span>
      </div>

      <div dir="rtl" className={`w-full text-right ${activeFontClass}`}>
        <TokenizedArabicVerse
          tokens={tokens}
          activeWordIdx={activeWordIdx}
          isRepeatingPhrase={isRepeatingPhrase}
          isPlaying={isPlaying}
        />
        <span
          className={`mr-2.5 inline-block font-arabic text-[0.72em] align-middle ${
            isUrduStage ? 'text-indigo-600/90' : 'text-emerald-600/90'
          }`}
          aria-hidden="true"
        >
          ﴿{toArabicIndic(track.ayah)}﴾
        </span>
      </div>

      <div className="mt-3.5 h-[3px] w-full overflow-hidden rounded-full bg-slate-900/10">
        <div
          className={`ml-auto h-full rounded-full ${
            isUrduStage
              ? 'bg-gradient-to-l from-indigo-500 to-teal-500'
              : 'bg-gradient-to-l from-emerald-500 to-teal-500'
          }`}
          style={{ width: `${verseProgress * 100}%` }}
        />
      </div>
    </button>
  );
}

/** Memoized inactive verse card — performs ZERO re-renders during playback! */
const InactiveLyricsVerseCard = React.memo(function InactiveLyricsVerseCard({
  track,
  index,
  isPast,
  compact,
  activeFontClass,
  onSelect,
}: {
  track: QueueTrack;
  index: number;
  isPast: boolean;
  compact: boolean;
  activeFontClass: string;
  onSelect: (idx: number) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onSelect(index)}
      className={`verse-row-cv group relative block w-full rounded-2xl text-right transition-opacity duration-200 ${
        compact ? 'px-4 py-3' : 'px-5 sm:px-7 py-4 sm:py-5'
      } ${
        isPast
          ? 'opacity-45 hover:opacity-90 active:opacity-95 hover:bg-white/60'
          : 'opacity-65 hover:opacity-100 active:opacity-100 hover:bg-white/60'
      }`}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2 text-left">
        <span className="rounded-full bg-slate-900/[0.06] px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-slate-600">
          {track.verseKey}
        </span>
        <span className="text-[11px] font-medium tabular-nums text-slate-500">
          {track.durationFormatted}
        </span>
      </div>

      <div dir="rtl" className={`w-full text-right ${activeFontClass}`}>
        <span className="font-arabic text-slate-900">{track.arabicText}</span>
        <span
          className="mr-2.5 inline-block font-arabic text-[0.72em] align-middle text-slate-400"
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
    playbackStage,
    translationMode,
    toggleTranslationMode,
    playQueueIndex,
    togglePlay,
  } = usePlayer();

  const [fontScaleIdx, setFontScaleIdx] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(FONT_SIZE_KEY);
      if (raw !== null) {
        const saved = Number(raw);
        if (Number.isInteger(saved) && saved >= 0 && saved < FONT_SCALES.length) return saved;
      }
    } catch {
      // ignore
    }
    return compact ? 1 : 2;
  });

  const [autoScrollLocked, setAutoScrollLocked] = useState(true);
  const activeVerseElRef = useRef<HTMLButtonElement | null>(null);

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
    el.scrollIntoView({ behavior, block: 'center' });
  }, []);

  useEffect(() => {
    if (autoScrollLocked && currentIndex >= 0) {
      const timer = window.setTimeout(() => scrollToActiveVerse('smooth'), 40);
      return () => window.clearTimeout(timer);
    }
  }, [autoScrollLocked, currentIndex, scrollToActiveVerse]);

  const handleUserScrollIntent = useCallback(() => {
    setAutoScrollLocked((prev) => (prev ? false : prev));
  }, []);

  const handleResync = () => {
    setAutoScrollLocked(true);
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
      <div className="flex h-full flex-col items-center justify-center p-8 text-center text-slate-500">
        <p className="text-base font-semibold text-slate-900">No recitation playing</p>
        <p className="mt-1 text-sm text-slate-500">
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
        className={`flex shrink-0 items-center justify-between gap-2 sm:gap-3 border-b border-slate-900/[0.08] ${
          compact
            ? 'px-3 sm:px-4 py-2.5'
            : 'px-4 sm:px-8 pt-[calc(1rem+env(safe-area-inset-top,0px))] lg:pt-4 pb-4'
        }`}
      >
        <div className="min-w-0">
          {onOpenAlbum ? (
            <button
              type="button"
              onClick={() => onOpenAlbum(currentTrack.albumSlug)}
              className="group flex min-w-0 items-center gap-2 text-left"
            >
              <span className="truncate text-sm sm:text-base font-bold text-slate-900 group-hover:underline">
                {currentTrack.albumNumber}. {currentTrack.albumName}
              </span>
              <span dir="rtl" className="hidden sm:inline shrink-0 font-arabic text-base sm:text-lg text-emerald-700">
                {currentTrack.albumArabicName}
              </span>
            </button>
          ) : (
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="truncate text-xs font-bold uppercase tracking-wide text-slate-700">
                <span className="hidden min-[400px]:inline">Synced </span>Arabic
              </span>
              <span className="shrink-0 rounded-full bg-emerald-600/12 px-2 py-0.5 text-[10px] font-bold text-emerald-700 tabular-nums">
                {currentTrack.verseKey}
              </span>
            </div>
          )}
          {!compact && (
            <div className="mt-0.5 truncate text-xs text-slate-500">
              Word-synced to Mishary Rashid Alafasy • Tap any verse to jump
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={toggleTranslationMode}
            aria-label={
              translationMode === 'urdu'
                ? 'Disable Urdu translation after Arabic'
                : 'Enable Urdu translation after Arabic'
            }
            aria-pressed={translationMode === 'urdu'}
            title="Play Urdu translation after each Arabic verse"
            className={`inline-flex h-10 items-center gap-1.5 rounded-full px-2.5 sm:px-3 text-xs font-bold ring-1 active:scale-95 transition ${
              translationMode === 'urdu'
                ? 'bg-indigo-600/15 text-indigo-700 ring-indigo-600/35'
                : 'bg-white/75 text-slate-600 ring-slate-900/[0.1] hover:bg-white hover:text-slate-900'
            }`}
          >
            <Languages className="h-3.5 w-3.5 shrink-0" />
            <span>Urdu</span>
          </button>

          <div className="flex items-center gap-0.5 rounded-full bg-white/75 p-0.5 ring-1 ring-slate-900/[0.1] backdrop-blur-md">
            <button
              type="button"
              onClick={() => changeFontScale(-1)}
              disabled={fontScaleIdx === 0}
              aria-label="Decrease Arabic font size"
              className="flex h-9 w-9 items-center justify-center rounded-full text-slate-700 hover:bg-slate-900/[0.07] active:bg-slate-900/[0.12] disabled:opacity-35 transition"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <span className="w-5 text-center text-[11px] font-bold text-slate-800 select-none">
              {FONT_SCALES[fontScaleIdx].label}
            </span>
            <button
              type="button"
              onClick={() => changeFontScale(1)}
              disabled={fontScaleIdx === FONT_SCALES.length - 1}
              aria-label="Increase Arabic font size"
              className="flex h-9 w-9 items-center justify-center rounded-full text-slate-700 hover:bg-slate-900/[0.07] active:bg-slate-900/[0.12] disabled:opacity-35 transition"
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
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white/75 text-slate-700 ring-1 ring-slate-900/[0.1] hover:bg-white hover:text-slate-900 active:scale-95 transition"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Synced Verses Stream */}
      <div
        onWheel={handleUserScrollIntent}
        onTouchMove={handleUserScrollIntent}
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
                playbackStage={playbackStage}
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
                index={idx}
                isPast={idx < currentIndex}
                compact={compact}
                activeFontClass={activeFontClass}
                onSelect={handleVerseClick}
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
            className="pointer-events-auto inline-flex min-h-11 items-center gap-2 rounded-full bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white shadow-lg shadow-emerald-900/20 hover:bg-emerald-700 active:scale-95 transition"
          >
            <LocateFixed className="h-3.5 w-3.5" />
            <span>Sync to Verse {currentTrack.verseKey}</span>
          </button>
        </div>
      )}
    </div>
  );
}
