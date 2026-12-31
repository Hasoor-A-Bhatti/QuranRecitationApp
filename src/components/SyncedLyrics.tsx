import { BookOpenText, Languages, LocateFixed, Minus, NotebookText, Plus, Repeat, X } from 'lucide-react';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { usePlaybackTime, usePlayer } from '../context/PlayerContext';
import type { PlaybackStage, QueueTrack, TranslationMode, WordSegment } from '../types/quran';
import { useChapterTafsir, type VerseTafsir } from '../utils/tafsirData';
import {
  computeSpokenProgress,
  parseUrduKaraokeDocument,
  resolveActiveUrduWord,
  type UrduKaraokeDocument,
} from '../utils/urduKaraoke';
import { AudioModePicker } from './AudioModeControl';
import { EqualizerBars } from './EqualizerBars';

const FONT_SCALES = [
  {
    label: 'S',
    arabicClass: 'text-xl sm:text-2xl leading-[2.1]',
    urduClass: 'text-[18px] sm:text-[20px] leading-[2.38]',
    footnoteClass: 'text-[16.5px] sm:text-[18px] leading-[2.4]',
  },
  {
    label: 'M',
    arabicClass: 'text-2xl sm:text-3xl leading-[2.2]',
    urduClass: 'text-[20.5px] sm:text-[23px] leading-[2.4]',
    footnoteClass: 'text-[18.5px] sm:text-[20px] leading-[2.42]',
  },
  {
    label: 'L',
    arabicClass: 'text-3xl sm:text-4xl leading-[2.25]',
    urduClass: 'text-[23.5px] sm:text-[26.5px] leading-[2.45]',
    footnoteClass: 'text-[20.5px] sm:text-[23px] leading-[2.45]',
  },
  {
    label: 'XL',
    arabicClass: 'text-4xl sm:text-[42px] leading-[2.3]',
    urduClass: 'text-[27px] sm:text-[31px] leading-[2.5]',
    footnoteClass: 'text-[23px] sm:text-[25.5px] leading-[2.5]',
  },
] as const;

type FontScale = (typeof FONT_SCALES)[number];

interface ReadLayers {
  arabic: boolean;
  urdu: boolean;
  footnotes: boolean;
}

function layersForTranslationMode(mode: TranslationMode): ReadLayers {
  if (mode === 'urdu_footnotes') {
    return { arabic: true, urdu: true, footnotes: true };
  }
  if (mode === 'urdu') {
    return { arabic: true, urdu: true, footnotes: false };
  }
  return { arabic: true, urdu: false, footnotes: false };
}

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
 * Shared pure renderer for tokenized Arabic verse text.
 * Uses pure color transitions (no font-weight/size changes) for zero RTL layout shift.
 */
const TokenizedArabicVerse = React.memo(function TokenizedArabicVerse({
  tokens,
  activeWordIdx,
  isRepeatingPhrase,
  isPlaying,
  activeWordRef,
  className = '',
}: {
  tokens: ParsedToken[];
  activeWordIdx: number;
  isRepeatingPhrase: boolean;
  isPlaying: boolean;
  activeWordRef?: React.RefObject<HTMLSpanElement | null>;
  className?: string;
}) {
  return (
    <span dir="rtl" lang="ar" className={`font-arabic ${className}`}>
      {tokens.map((tok, i) => {
        const isPause = tok.wordIdx === null;
        const isCurrent = tok.wordIdx !== null && tok.wordIdx === activeWordIdx;
        const isPast =
          tok.wordIdx === null
            ? tok.anchorWordIdx > 0 && tok.anchorWordIdx < activeWordIdx
            : tok.wordIdx < activeWordIdx;

        let wordStyle = 'text-label/35';
        if (isCurrent) {
          wordStyle = isRepeatingPhrase
            ? 'text-amber-600'
            : isPlaying
              ? 'text-accent'
              : 'text-accent';
        } else if (isPause) {
          wordStyle = 'text-label-2';
        } else if (isPast) {
          wordStyle = 'text-label';
        }

        return (
          <span
            key={i}
            ref={isCurrent && activeWordRef ? activeWordRef : undefined}
            data-karaoke-word={isCurrent ? 'active' : isPast ? 'past' : 'upcoming'}
            className={`transition-colors duration-100 ${wordStyle}`}
          >
            {tok.text}
            {i < tokens.length - 1 ? ' ' : ''}
          </span>
        );
      })}
    </span>
  );
});

/**
 * Shared pure renderer for tokenized Urdu translation & multi-paragraph Tafseer footnotes.
 * Mirrors the exact Apple System Blue karaoke sweep of Arabic live sync with zero layout shift.
 */
const TokenizedUrduDocument = React.memo(function TokenizedUrduDocument({
  doc,
  activeWordIdx,
  activeWordRef,
  paragraphClassName = '',
  containerClassName = 'space-y-2.5',
  inline = false,
}: {
  doc: UrduKaraokeDocument;
  activeWordIdx: number;
  activeWordRef?: React.RefObject<HTMLSpanElement | null>;
  paragraphClassName?: string;
  containerClassName?: string;
  inline?: boolean;
}) {
  const renderTokens = (tokens: UrduKaraokeDocument['paragraphs'][number]['tokens']) =>
    tokens.map((tok, i) => {
      const isCurrent =
        tok.wordIdx !== null
          ? tok.wordIdx === activeWordIdx
          : tok.anchorWordIdx > 0 && tok.anchorWordIdx === activeWordIdx;
      const isPast =
        tok.wordIdx !== null
          ? tok.wordIdx < activeWordIdx
          : tok.anchorWordIdx > 0 && tok.anchorWordIdx < activeWordIdx;

      const wordStyle = isCurrent
        ? 'text-accent'
        : isPast
          ? 'text-label'
          : 'text-label/35';

      return (
        <span
          key={i}
          ref={tok.wordIdx !== null && isCurrent && activeWordRef ? activeWordRef : undefined}
          data-karaoke-word={
            tok.wordIdx === null ? undefined : isCurrent ? 'active' : isPast ? 'past' : 'upcoming'
          }
          className={`font-normal transition-colors duration-100 ${wordStyle}`}
        >
          {tok.text}
          {i < tokens.length - 1 && !tok.noTrailingSpace ? ' ' : ''}
        </span>
      );
    });

  if (inline) {
    return (
      <span dir="rtl" lang="ur" className={`font-urdu ${paragraphClassName}`}>
        {doc.paragraphs.map((para, pIdx) => (
          <React.Fragment key={para.index}>
            {pIdx > 0 ? ' ' : null}
            {renderTokens(para.tokens)}
          </React.Fragment>
        ))}
      </span>
    );
  }

  return (
    <div dir="rtl" lang="ur" className={`font-urdu overflow-visible leading-[2.4] text-right ${containerClassName}`}>
      {doc.paragraphs.map((para) => (
        <p key={para.index} className={`py-1.5 ${paragraphClassName}`}>
          {renderTokens(para.tokens)}
        </p>
      ))}
    </div>
  );
});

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

  if (playbackStage === 'urdu' || playbackStage === 'footnote') {
    return (
      <span dir="rtl" lang="ar" className={`font-arabic text-label ${className}`}>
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

/**
 * Compact live karaoke preview card for the NowPlayingModal `Player` tab.
 * Automatically tracks all 3 playback stages (Arabic -> Urdu Translation -> Tafseer Footnote)
 * with smooth active-line scrolling so long footnotes always display the sentence being spoken.
 */
export function LiveCompactVersePreview({
  track,
  isPlaying,
  playbackStage,
  onExpand,
}: {
  track: QueueTrack;
  isPlaying: boolean;
  playbackStage: PlaybackStage;
  onExpand: () => void;
}) {
  const { currentTime, duration, trimStartSec, trimEndSec } = usePlaybackTime();
  const chapterTafsir = useChapterTafsir(track.surah);
  const verseTafsir = chapterTafsir?.[track.ayah];

  const scrollBoxRef = useRef<HTMLDivElement | null>(null);
  const activeWordRef = useRef<HTMLSpanElement | null>(null);

  const effectiveStage: PlaybackStage =
    playbackStage === 'footnote' && verseTafsir?.footnote
      ? 'footnote'
      : (playbackStage === 'urdu' || playbackStage === 'footnote') && verseTafsir?.translation
        ? 'urdu'
        : 'arabic';

  const arabicTokens = useMemo(() => parseArabicTokens(track.arabicText), [track.arabicText]);
  const arabicSpokenCount = useMemo(
    () => arabicTokens.reduce((acc, t) => (t.wordIdx !== null ? acc + 1 : acc), 0),
    [arabicTokens]
  );

  const activeUrduText =
    effectiveStage === 'footnote'
      ? verseTafsir?.footnote ?? ''
      : effectiveStage === 'urdu'
        ? verseTafsir?.translation ?? ''
        : '';

  const urduDoc = useMemo(
    () =>
      activeUrduText
        ? parseUrduKaraokeDocument(
            activeUrduText,
            effectiveStage === 'footnote' ? 'footnote' : 'translation'
          )
        : null,
    [activeUrduText, effectiveStage]
  );

  const arabicSync =
    effectiveStage === 'arabic'
      ? resolveActiveWordFromSegments(
          track.segments,
          currentTime * 1000,
          (duration || track.durationSeconds || 0) * 1000,
          arabicSpokenCount
        )
      : { activeWordIdx: arabicSpokenCount + 1, isRepeatingPhrase: false };

  const urduSync =
    effectiveStage !== 'arabic' && urduDoc
      ? resolveActiveUrduWord(
          urduDoc,
          currentTime,
          duration,
          effectiveStage === 'footnote' ? trimStartSec : 0,
          effectiveStage === 'footnote' ? trimEndSec : 0,
          effectiveStage === 'footnote' ? verseTafsir?.footnoteTiming : undefined
        )
      : { activeWordIdx: 0, activeParagraphIdx: 0, progress: 0 };

  const trackedWordIdx =
    effectiveStage === 'arabic' ? arabicSync.activeWordIdx : urduSync.activeWordIdx;

  const hasMountedScrollRef = useRef(false);

  // Reset scroll to top on verse or stage change
  useEffect(() => {
    hasMountedScrollRef.current = false;
    const box = scrollBoxRef.current;
    if (box) {
      box.scrollTop = 0;
    }
  }, [track.id, effectiveStage]);

  // Snap compact preview cleanly to whole integer line boundaries so no Nastaliq line is ever sliced.
  useEffect(() => {
    const box = scrollBoxRef.current;
    const wordEl = activeWordRef.current;
    if (!box || !wordEl) return;
    if (box.scrollHeight <= box.clientHeight + 2) return;

    const lineH = effectiveStage === 'arabic' ? 38 : 44;
    const visibleLines = 2;
    const contentEl = box.firstElementChild as HTMLElement | null;
    if (!contentEl) return;

    const wordRect = wordEl.getBoundingClientRect();
    const contentTop = contentEl.getBoundingClientRect().top;
    const wordCenterInContent = wordRect.top - contentTop + wordRect.height * 0.5;
    const wordLineIdx = Math.max(0, Math.floor(wordCenterInContent / lineH));
    const totalLines = Math.max(1, Math.round(contentEl.scrollHeight / lineH));
    const maxFirstLine = Math.max(0, totalLines - visibleLines);
    const currentFirstLine = Math.round(box.scrollTop / lineH);

    const outOfView =
      wordLineIdx < currentFirstLine || wordLineIdx >= currentFirstLine + visibleLines;

    if (!hasMountedScrollRef.current || outOfView) {
      const targetFirstLine = Math.max(0, Math.min(maxFirstLine, wordLineIdx));
      const nextTop = targetFirstLine * lineH;
      if (!hasMountedScrollRef.current) {
        box.scrollTop = nextTop;
        hasMountedScrollRef.current = true;
      } else {
        box.scrollTo({ top: nextTop, behavior: 'smooth' });
      }
    }
  }, [trackedWordIdx, effectiveStage, track.id]);

  if (!track.arabicText && !activeUrduText) return null;

  const eyebrowLabel =
    effectiveStage === 'footnote'
      ? `Tafseer Footnote · ${track.verseKey}`
      : effectiveStage === 'urdu'
        ? `Urdu Translation · ${track.verseKey}`
        : `Live Arabic · ${track.verseKey}`;

  return (
    <button
      type="button"
      onClick={onExpand}
      data-testid="compact-live-preview"
      data-preview-stage={effectiveStage}
      className="liquid shrink-0 w-full rounded-2xl px-4 py-2.5 text-right transition active:scale-[0.99]"
    >
      <div className="mb-1 flex items-center justify-between gap-2 text-left">
        <span
          className={`truncate text-[11px] font-semibold uppercase tracking-wide ${
            effectiveStage === 'arabic' ? 'text-label-2' : 'text-accent'
          }`}
        >
          {eyebrowLabel}
        </span>
        <span className="shrink-0 text-[11px] text-label-2">Tap to expand</span>
      </div>

      <div
        ref={scrollBoxRef}
        dir="rtl"
        lang={effectiveStage === 'arabic' ? 'ar' : 'ur'}
        className="no-scrollbar pointer-events-none overflow-hidden text-right"
        style={{
          height: effectiveStage === 'arabic' ? '76px' : '88px',
        }}
      >
        {effectiveStage === 'arabic' ? (
          <div className="font-arabic text-[19px]" style={{ lineHeight: '38px' }}>
            <TokenizedArabicVerse
              tokens={arabicTokens}
              activeWordIdx={arabicSync.activeWordIdx}
              isRepeatingPhrase={arabicSync.isRepeatingPhrase}
              isPlaying={isPlaying}
              activeWordRef={activeWordRef}
            />
          </div>
        ) : urduDoc ? (
          <div className="font-urdu text-[18px]" style={{ lineHeight: '44px' }}>
            <TokenizedUrduDocument
              doc={urduDoc}
              activeWordIdx={urduSync.activeWordIdx}
              activeWordRef={activeWordRef}
              inline
            />
          </div>
        ) : null}
      </div>
    </button>
  );
}

/** Active verse card in SyncedLyrics: single subscriber for live Arabic, Urdu & Footnote karaoke */
function ActiveLyricsVerseCard({
  track,
  tafsir,
  isPlaying,
  playbackStage,
  layers,
  compact,
  fontScale,
  onClick,
  cardRef,
  urduSectionRef,
  footnoteSectionRef,
  onActiveWordAnchor,
}: {
  track: QueueTrack;
  tafsir?: VerseTafsir;
  isPlaying: boolean;
  playbackStage: PlaybackStage;
  layers: ReadLayers;
  compact: boolean;
  fontScale: FontScale;
  onClick: () => void;
  cardRef: (node: HTMLDivElement | null) => void;
  urduSectionRef: React.RefObject<HTMLDivElement | null>;
  footnoteSectionRef: React.RefObject<HTMLDivElement | null>;
  onActiveWordAnchor: (el: HTMLSpanElement | null) => void;
}) {
  const { currentTime, duration, trimStartSec, trimEndSec } = usePlaybackTime();
  const activeWordElRef = useRef<HTMLSpanElement | null>(null);

  const arabicTokens = useMemo(() => parseArabicTokens(track.arabicText), [track.arabicText]);
  const arabicSpokenCount = useMemo(
    () => arabicTokens.reduce((acc, t) => (t.wordIdx !== null ? acc + 1 : acc), 0),
    [arabicTokens]
  );

  const translationDoc = useMemo(
    () => (tafsir?.translation ? parseUrduKaraokeDocument(tafsir.translation, 'translation') : null),
    [tafsir?.translation]
  );
  const footnoteDoc = useMemo(
    () => (tafsir?.footnote ? parseUrduKaraokeDocument(tafsir.footnote, 'footnote') : null),
    [tafsir?.footnote]
  );

  const staticFootnote = useMemo(
    () =>
      footnoteDoc?.paragraphs.map((para) => (
        <p key={para.index} className={`py-1.5 text-label-2 ${fontScale.footnoteClass}`}>
          {para.tokens
            .map((t, tIdx) =>
              tIdx < para.tokens.length - 1 && !t.noTrailingSpace ? `${t.text} ` : t.text
            )
            .join('')}
        </p>
      )),
    [footnoteDoc, fontScale]
  );

  const isUrduStage = playbackStage === 'urdu';
  const isFootnoteStage = playbackStage === 'footnote';
  const isArabicStage = playbackStage === 'arabic';

  const currentTimeMs = currentTime * 1000;
  const arabicDurationMs = (duration > 0 ? duration : track.durationSeconds || 0) * 1000;

  const { activeWordIdx: arabicWordIdx, isRepeatingPhrase } = isArabicStage
    ? resolveActiveWordFromSegments(track.segments, currentTimeMs, arabicDurationMs, arabicSpokenCount)
    : { activeWordIdx: arabicSpokenCount + 1, isRepeatingPhrase: false };

  const urduSync =
    isUrduStage && translationDoc
      ? resolveActiveUrduWord(translationDoc, currentTime, duration, 0, 0)
      : { activeWordIdx: 0, activeParagraphIdx: 0, progress: 0 };

  const footnoteSync =
    isFootnoteStage && footnoteDoc
      ? resolveActiveUrduWord(
          footnoteDoc,
          currentTime,
          duration,
          trimStartSec,
          trimEndSec,
          tafsir?.footnoteTiming
        )
      : { activeWordIdx: 0, activeParagraphIdx: 0, progress: 0 };

  const verseProgress = isArabicStage
    ? arabicDurationMs > 0
      ? Math.min(1, currentTimeMs / arabicDurationMs)
      : 0
    : isFootnoteStage
      ? footnoteDoc
        ? footnoteSync.progress
        : computeSpokenProgress(currentTime, duration, trimStartSec, trimEndSec, 'footnote')
      : translationDoc
        ? urduSync.progress
        : computeSpokenProgress(currentTime, duration, 0, 0, 'translation');

  const trackedWordIdx = isArabicStage
    ? arabicWordIdx
    : isUrduStage
      ? urduSync.activeWordIdx
      : footnoteSync.activeWordIdx;

  // Notify parent scroll tracker only when the highlighted word actually advances
  useEffect(() => {
    if (trackedWordIdx > 0) {
      onActiveWordAnchor(activeWordElRef.current);
    }
  }, [trackedWordIdx, playbackStage, track.id, onActiveWordAnchor]);

  const showArabicBlock = layers.arabic;
  const showUrduBlock = layers.urdu && Boolean(translationDoc);
  const showFootnoteBlock = layers.footnotes && Boolean(footnoteDoc);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onClick();
    }
  };

  const handleCardClick = () => {
    if (typeof window !== 'undefined' && window.getSelection()?.toString()) {
      return;
    }
    onClick();
  };

  return (
    <div
      ref={cardRef}
      role="button"
      tabIndex={0}
      onClick={handleCardClick}
      onKeyDown={handleKeyDown}
      data-testid="active-verse-card"
      data-verse-key={track.verseKey}
      data-stage={playbackStage}
      className={`group relative block w-full cursor-pointer rounded-2xl bg-grouped text-right ring-[0.5px] ring-separator shadow-[0_2px_12px_rgba(0,0,0,0.06)] transition-[background-color,box-shadow] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 ${
        compact ? 'px-4 py-3.5' : 'px-5 sm:px-7 py-5 sm:py-6'
      }`}
    >
      {/* Card Metadata Header */}
      <div className="mb-2.5 flex items-center justify-between gap-2 text-left">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
          <span
            className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold tabular-nums ${
              isArabicStage ? 'bg-accent/12 text-accent' : 'bg-fill text-label-2'
            }`}
          >
            {track.verseKey}
          </span>
          <EqualizerBars playing={isPlaying} className="h-3 w-3 shrink-0" />
          {(isUrduStage || isFootnoteStage) && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-accent/12 px-2.5 py-0.5 text-[10.5px] font-semibold text-accent">
              {isFootnoteStage ? (
                <NotebookText className="h-2.5 w-2.5" />
              ) : (
                <Languages className="h-2.5 w-2.5" />
              )}
              <span>
                {isFootnoteStage ? (
                  <>
                    Tafseer<span className="hidden min-[380px]:inline"> Footnote</span>
                  </>
                ) : (
                  <>
                    Urdu<span className="hidden min-[380px]:inline"> Translation</span>
                  </>
                )}
              </span>
            </span>
          )}
          {isArabicStage && isRepeatingPhrase && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-700 ring-1 ring-amber-500/30">
              <Repeat className="h-2.5 w-2.5" />
              Repeating
            </span>
          )}
        </div>
        <span className="shrink-0 text-[11px] font-medium tabular-nums text-label-2">
          {track.durationFormatted}
        </span>
      </div>

      {/* Arabic Verse */}
      {showArabicBlock && (
        <div dir="rtl" lang="ar" className={`w-full text-right ${fontScale.arabicClass}`}>
          {isArabicStage ? (
            <TokenizedArabicVerse
              tokens={arabicTokens}
              activeWordIdx={arabicWordIdx}
              isRepeatingPhrase={isRepeatingPhrase}
              isPlaying={isPlaying}
              activeWordRef={activeWordElRef}
            />
          ) : (
            <span className="font-arabic text-label">{track.arabicText}</span>
          )}
          <span
            className={`mr-2.5 inline-block font-arabic text-[0.72em] align-middle ${
              isArabicStage ? 'text-accent' : 'text-label-2'
            }`}
            aria-hidden="true"
          >
            ﴿{toArabicIndic(track.ayah)}﴾
          </span>
        </div>
      )}

      {/* Urdu Translation */}
      {showUrduBlock && translationDoc && (
        <div
          ref={urduSectionRef}
          data-testid="active-urdu-translation"
          className={showArabicBlock ? 'mt-3.5 border-t border-separator/70 pt-3.5' : ''}
        >
          {isUrduStage ? (
            <TokenizedUrduDocument
              doc={translationDoc}
              activeWordIdx={urduSync.activeWordIdx}
              activeWordRef={activeWordElRef}
              paragraphClassName={fontScale.urduClass}
            />
          ) : (
            <p
              dir="rtl"
              lang="ur"
              className={`font-urdu py-1.5 text-right ${fontScale.urduClass} ${
                showArabicBlock ? 'text-label-2' : 'text-label'
              }`}
            >
              {tafsir?.translation}
            </p>
          )}
        </div>
      )}

      {/* Tafseer-e-Sagheer Footnote Inset Card — never rendered if verse has no footnote */}
      {showFootnoteBlock && footnoteDoc && (
        <div
          ref={footnoteSectionRef}
          data-testid="active-footnote-card"
          className={`mt-3.5 rounded-xl border px-3.5 py-3 sm:px-4 sm:py-3.5 transition-colors duration-200 ${
            isFootnoteStage
              ? 'border-accent/30 bg-accent/[0.05] shadow-[inset_0_1px_0_rgba(10,132,255,0.08)]'
              : 'border-separator/70 bg-fill/40'
          }`}
        >
          <div className="mb-2 flex items-center justify-between gap-2 text-left">
            <span
              className={`inline-flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider ${
                isFootnoteStage ? 'text-accent' : 'text-label-2'
              }`}
            >
              <BookOpenText className="h-3 w-3 shrink-0" />
              <span>
                {isFootnoteStage ? 'Tafseer-e-Sagheer · Live Footnote' : 'Tafseer-e-Sagheer · Footnote'}
              </span>
            </span>
          </div>

          {isFootnoteStage ? (
            <TokenizedUrduDocument
              doc={footnoteDoc}
              activeWordIdx={footnoteSync.activeWordIdx}
              activeWordRef={activeWordElRef}
              paragraphClassName={fontScale.footnoteClass}
              containerClassName="space-y-3"
            />
          ) : (
            <div dir="rtl" lang="ur" className="font-urdu overflow-visible leading-[2.4] space-y-2.5 text-right">
              {staticFootnote}
            </div>
          )}
        </div>
      )}

      {/* Stage Progress Hairline */}
      <div className="mt-3.5 h-[3px] w-full overflow-hidden rounded-full bg-fill">
        <div
          className="ml-auto h-full rounded-full bg-accent"
          style={{ width: `${verseProgress * 100}%` }}
        />
      </div>
    </div>
  );
}

/** Memoized inactive verse card — performs ZERO re-renders during 30fps playback ticks! */
const InactiveLyricsVerseCard = React.memo(function InactiveLyricsVerseCard({
  track,
  tafsir,
  index,
  isPast,
  layers,
  compact,
  fontScale,
  onSelect,
}: {
  track: QueueTrack;
  tafsir?: VerseTafsir;
  index: number;
  isPast: boolean;
  layers: ReadLayers;
  compact: boolean;
  fontScale: FontScale;
  onSelect: (idx: number) => void;
}) {
  const showArabicBlock = layers.arabic;
  const showUrduBlock = layers.urdu && Boolean(tafsir?.translation);
  const showFootnoteBlock = layers.footnotes && Boolean(tafsir?.footnote);
  const footnoteParagraphs = useMemo(
    () => (showFootnoteBlock && tafsir?.footnote ? tafsir.footnote.split(/\n+/).filter(Boolean) : []),
    [showFootnoteBlock, tafsir?.footnote]
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelect(index);
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onSelect(index)}
      onKeyDown={handleKeyDown}
      data-verse-key={track.verseKey}
      className={`verse-row-cv group relative block w-full cursor-pointer rounded-2xl text-right transition-opacity duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
        compact ? 'px-4 py-3' : 'px-5 sm:px-7 py-4 sm:py-5'
      } ${
        isPast
          ? 'opacity-45 hover:opacity-90 active:opacity-95 hover:bg-fill'
          : 'opacity-65 hover:opacity-100 active:opacity-100 hover:bg-fill'
      }`}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2 text-left">
        <span className="rounded-full bg-fill px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-label-2">
          {track.verseKey}
        </span>
        <span className="text-[11px] font-medium tabular-nums text-label-2">
          {track.durationFormatted}
        </span>
      </div>

      {showArabicBlock && (
        <div dir="rtl" lang="ar" className={`w-full text-right ${fontScale.arabicClass}`}>
          <span className="font-arabic text-label">{track.arabicText}</span>
          <span
            className="mr-2.5 inline-block font-arabic text-[0.72em] align-middle text-label-3"
            aria-hidden="true"
          >
            ﴿{toArabicIndic(track.ayah)}﴾
          </span>
        </div>
      )}

      {showUrduBlock && tafsir?.translation && (
        <p
          dir="rtl"
          lang="ur"
          className={`font-urdu py-1.5 text-right ${fontScale.urduClass} ${
            showArabicBlock
              ? 'mt-2.5 border-t border-separator/60 pt-3 text-label-2'
              : 'text-label'
          }`}
        >
          {tafsir.translation}
        </p>
      )}

      {showFootnoteBlock && footnoteParagraphs.length > 0 && (
        <div
          data-testid={`inactive-footnote-${track.verseKey}`}
          className="mt-2.5 rounded-xl border border-separator/60 bg-fill/35 px-3.5 py-2.5"
        >
          <div className="mb-1.5 flex items-center gap-1.5 text-left text-[10px] font-semibold uppercase tracking-wider text-label-2">
            <BookOpenText className="h-3 w-3 shrink-0" />
            <span>Tafseer-e-Sagheer · Footnote</span>
          </div>
          <div dir="rtl" lang="ur" className="font-urdu overflow-visible leading-[2.4] space-y-2 text-right">
            {footnoteParagraphs.map((para, pIdx) => (
              <p key={pIdx} className={`py-1.5 text-label-2 ${fontScale.footnoteClass}`}>
                {para}
              </p>
            ))}
          </div>
        </div>
      )}
    </div>
  );
});

// Read list renders only a window of verses; spacers stand in for the rest.
const ROWS_BEFORE = 8;
const ROWS_AFTER = 10;

/** Rough height of a never-mounted row; replaced by the measured height once mounted. */
function estimateRowHeight(
  track: QueueTrack,
  tafsir: VerseTafsir | undefined,
  layers: ReadLayers,
  scaleIdx: number,
  width: number
): number {
  const px = [18, 22, 26, 32][scaleIdx];
  const block = (text: string, lineH: number) =>
    Math.ceil((text.length * px * 0.42) / width) * px * lineH;
  let h = 70;
  if (layers.arabic) h += block(track.arabicText, 2.2);
  if (layers.urdu && tafsir?.translation) h += block(tafsir.translation, 2.1) + 24;
  if (layers.footnotes && tafsir?.footnote) h += block(tafsir.footnote, 1.9) + 60;
  return h;
}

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
    playQueueIndex,
    togglePlay,
    fontScaleIdx: storedFontScaleIdx,
    setFontScaleIdx,
  } = usePlayer();

  const chapterTafsir = useChapterTafsir(currentTrack?.surah);

  const [layers, setLayers] = useState<ReadLayers>(() =>
    layersForTranslationMode(translationMode)
  );

  // Automatically reflect player Urdu / Footnotes toggles whenever translationMode changes
  useEffect(() => {
    setLayers(layersForTranslationMode(translationMode));
  }, [translationMode]);

  const toggleLayer = useCallback((key: keyof ReadLayers) => {
    setLayers((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      // Prevent turning off every layer at once
      if (!next.arabic && !next.urdu && !next.footnotes) {
        return prev;
      }
      return next;
    });
  }, []);

  const fontScaleIdx = storedFontScaleIdx ?? (compact ? 1 : 2);

  const [autoScrollLocked, setAutoScrollLocked] = useState(true);
  const autoScrollLockedRef = useRef(true);
  autoScrollLockedRef.current = autoScrollLocked;

  // Window centre: follows playback while locked, follows the user's scroll position otherwise.
  const [scrollCenter, setScrollCenter] = useState(0);
  const centerIdx = autoScrollLocked
    ? currentIndex
    : Math.min(scrollCenter, queue.length - 1);
  const windowStart = Math.max(0, centerIdx - ROWS_BEFORE);
  const windowEnd = Math.min(queue.length, centerIdx + ROWS_AFTER + 1);
  const rowHeights = useMemo(
    () => new Map<number, number>(),
    [queue[0]?.id, compact, fontScaleIdx, layers, Boolean(chapterTafsir)]
  );
  const rowEls = useRef(new Map<number, HTMLDivElement>());
  const scrollAnchorRef = useRef<{ idx: number; top: number } | null>(null);
  const skipAutoScrollRef = useRef(false);
  const lastScrolledIndexRef = useRef<number | null>(null);
  const resyncRafRef = useRef(0);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const activeVerseElRef = useRef<HTMLDivElement | null>(null);
  const activeUrduSectionRef = useRef<HTMLDivElement | null>(null);
  const activeFootnoteSectionRef = useRef<HTMLDivElement | null>(null);
  const activeWordAnchorRef = useRef<HTMLSpanElement | null>(null);

  const changeFontScale = (delta: number) => {
    setFontScaleIdx(Math.max(0, Math.min(FONT_SCALES.length - 1, fontScaleIdx + delta)));
  };

  const rowHeight = (idx: number) =>
    rowHeights.get(idx) ??
    estimateRowHeight(
      queue[idx],
      chapterTafsir?.[queue[idx].ayah],
      layers,
      fontScaleIdx,
      (scrollContainerRef.current?.clientWidth || 360) - 40
    );
  const spacerHeight = (from: number, to: number) => {
    let h = 0;
    for (let i = from; i < to; i++) h += rowHeight(i);
    return h;
  };
  const measureRows = () => {
    rowEls.current.forEach((el, idx) => rowHeights.set(idx, el.offsetHeight));
  };

  // Measure what is mounted, then keep the on-screen verse still if rows above it changed height
  // (WKWebView has no native scroll anchoring).
  useLayoutEffect(() => {
    measureRows();
    const anchor = scrollAnchorRef.current;
    scrollAnchorRef.current = null;
    const container = scrollContainerRef.current;
    const el = anchor && rowEls.current.get(anchor.idx);
    if (!anchor || !container || !el) return;
    const delta = el.getBoundingClientRect().top - anchor.top;
    // shortcut: cuts iOS momentum when a never-measured row mounts above; better estimates if felt on device
    if (Math.abs(delta) > 1) container.scrollTop += delta;
  });

  const handleScroll = () => {
    const container = scrollContainerRef.current;
    if (!container || autoScrollLockedRef.current) return;
    measureRows();
    const middle = container.scrollTop + container.clientHeight / 2;
    let idx = 0;
    for (let y = rowHeight(0); y < middle && idx < queue.length - 1; y += rowHeight(idx)) idx += 1;
    if (Math.abs(idx - centerIdx) < 3) return;
    const containerTop = container.getBoundingClientRect().top;
    for (const [i, el] of rowEls.current) {
      if (el.getBoundingClientRect().bottom > containerTop) {
        scrollAnchorRef.current = { idx: i, top: el.getBoundingClientRect().top };
        break;
      }
    }
    setScrollCenter(idx);
  };

  // The list may have moved before the unlock rendered; catch the window up once
  useLayoutEffect(() => {
    if (!autoScrollLocked) handleScroll();
  }, [autoScrollLocked]);

  /** Scrolls an element inside the lyrics container without disturbing outer sheets or page scroll. */
  const scrollTargetIntoContainer = useCallback(
    (
      target: HTMLElement | null,
      anchorRatio = 0.36,
      behavior: ScrollBehavior = 'smooth',
      alignTopInsetPx?: number
    ) => {
      const container = scrollContainerRef.current;
      if (!container || !target) return;
      const containerRect = container.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      const relTop = targetRect.top - containerRect.top;

      let offset: number;
      if (alignTopInsetPx !== undefined) {
        offset = alignTopInsetPx;
      } else if (targetRect.height < containerRect.height * 0.65) {
        offset = (containerRect.height - targetRect.height) * 0.45;
      } else {
        offset = containerRect.height * anchorRatio;
      }

      const nextTop = Math.max(
        0,
        Math.min(container.scrollHeight - container.clientHeight, container.scrollTop + relTop - offset)
      );
      container.scrollTo({ top: nextTop, behavior });
    },
    []
  );

  const scrollToActiveContext = useCallback(
    (behavior: ScrollBehavior = 'smooth') => {
      if (playbackStage === 'footnote') {
        const fnEl = activeFootnoteSectionRef.current;
        const wordEl = activeWordAnchorRef.current;
        if (fnEl && wordEl?.isConnected) {
          const wordOffsetInFn = wordEl.getBoundingClientRect().top - fnEl.getBoundingClientRect().top;
          const containerH = scrollContainerRef.current?.clientHeight ?? 320;
          // Near the start of a footnote, frame the footnote card header cleanly with 12px top breathing room
          if (wordOffsetInFn < containerH * 0.55) {
            scrollTargetIntoContainer(fnEl, 0.08, behavior, 12);
            return;
          }
          scrollTargetIntoContainer(wordEl, 0.38, behavior);
          return;
        }
        if (fnEl) {
          scrollTargetIntoContainer(fnEl, 0.08, behavior, 12);
          return;
        }
      }
      if (playbackStage === 'urdu' && activeVerseElRef.current) {
        // Frame the active verse card cleanly from top inset so header badge + Arabic + live Urdu are never clipped
        scrollTargetIntoContainer(activeVerseElRef.current, 0.1, behavior, 12);
        return;
      }
      scrollTargetIntoContainer(activeVerseElRef.current, 0.35, behavior);
    },
    [playbackStage, scrollTargetIntoContainer]
  );

  const hasChapterTafsir = Boolean(chapterTafsir);

  // Smoothly scroll to active verse / active stage section when verse, stage, or tafsir load changes
  useEffect(() => {
    if (skipAutoScrollRef.current) {
      skipAutoScrollRef.current = false;
      return;
    }
    if (autoScrollLocked && currentIndex >= 0) {
      const timer = window.setTimeout(() => {
        // Smooth only for neighbouring verses; a long glide would cross unmounted spacer
        const last = lastScrolledIndexRef.current;
        lastScrolledIndexRef.current = currentIndex;
        scrollToActiveContext(
          last !== null && Math.abs(currentIndex - last) <= 2 ? 'smooth' : 'auto'
        );
      }, 45);
      return () => window.clearTimeout(timer);
    }
  }, [autoScrollLocked, currentIndex, playbackStage, hasChapterTafsir, scrollToActiveContext]);

  // Smooth paragraph-aware word tracking inside long footnotes & verses
  const handleActiveWordAnchor = useCallback((wordEl: HTMLSpanElement | null) => {
    activeWordAnchorRef.current = wordEl;
    if (!autoScrollLockedRef.current || !wordEl) return;
    const container = scrollContainerRef.current;
    if (!container) return;

    const containerRect = container.getBoundingClientRect();
    const wordRect = wordEl.getBoundingClientRect();
    const relTop = wordRect.top - containerRect.top;
    const relBottom = wordRect.bottom - containerRect.top;

    const upperBound = containerRect.height * 0.2;
    const lowerBound = containerRect.height * 0.64;

    if (relTop < upperBound || relBottom > lowerBound) {
      const targetTop = Math.max(
        0,
        Math.min(
          container.scrollHeight - container.clientHeight,
          container.scrollTop + relTop - containerRect.height * 0.38
        )
      );
      container.scrollTo({ top: targetTop, behavior: 'smooth' });
    }
  }, []);

  const currentIndexRef = useRef(currentIndex);
  currentIndexRef.current = currentIndex;

  const handleUserScrollIntent = useCallback(() => {
    if (!autoScrollLockedRef.current) return;
    window.cancelAnimationFrame(resyncRafRef.current);
    setScrollCenter(currentIndexRef.current);
    setAutoScrollLocked(false);
  }, []);

  const handleResync = () => {
    const container = scrollContainerRef.current;
    if (!container) return;
    // Kill leftover iOS momentum so it cannot override the jump
    container.style.overflowY = 'hidden';
    void container.offsetHeight;
    container.style.overflowY = '';

    scrollAnchorRef.current = null;
    skipAutoScrollRef.current = true;
    lastScrolledIndexRef.current = currentIndex;
    // Mount the target verse before jumping to it
    flushSync(() => setAutoScrollLocked(true));
    scrollToActiveContext('auto');

    resyncRafRef.current = window.requestAnimationFrame(() => {
      resyncRafRef.current = window.requestAnimationFrame(() => {
        const card = activeVerseElRef.current?.getBoundingClientRect();
        const view = container.getBoundingClientRect();
        if (!card || card.bottom <= view.top || card.top >= view.bottom) {
          scrollToActiveContext('auto');
        }
      });
    });
  };

  const playbackActionsRef = useRef({ playQueueIndex, togglePlay });
  playbackActionsRef.current = { playQueueIndex, togglePlay };

  const handleVerseClick = useCallback((idx: number) => {
    setAutoScrollLocked(true);
    if (idx === currentIndexRef.current) {
      playbackActionsRef.current.togglePlay();
    } else {
      playbackActionsRef.current.playQueueIndex(idx);
    }
  }, []);

  if (!currentTrack || queue.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-8 text-center text-label-2">
        <p className="text-base font-semibold text-label">No recitation playing</p>
        <p className="mt-1 text-sm text-label-2">
          Start any chapter to follow along with synced Arabic, Urdu translation, and footnotes.
        </p>
      </div>
    );
  }

  const activeFontScale = FONT_SCALES[fontScaleIdx];

  const filterPills: Array<{ key: keyof ReadLayers; label: string }> = [
    { key: 'arabic', label: 'Arabic' },
    { key: 'urdu', label: 'Urdu' },
    { key: 'footnotes', label: 'Footnotes' },
  ];

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      {/* Top Bar */}
      <div
        className={`shrink-0 border-b border-separator ${
          compact
            ? 'px-3 sm:px-4 pt-2.5 pb-2.5'
            : 'px-4 sm:px-8 pt-[calc(1rem+env(safe-area-inset-top,0px))] lg:pt-4 pb-3.5'
        }`}
      >
        <div className="flex items-center justify-between gap-2 sm:gap-3">
          <div className="min-w-0">
            {onOpenAlbum ? (
              <button
                type="button"
                onClick={() => onOpenAlbum(currentTrack.albumSlug)}
                className="group flex min-w-0 items-center gap-2 text-left"
              >
                <span className="truncate text-sm sm:text-base font-bold text-label group-hover:underline">
                  {currentTrack.albumNumber}. {currentTrack.albumName}
                </span>
                <span
                  dir="rtl"
                  lang="ar"
                  className="hidden sm:inline shrink-0 font-arabic text-base sm:text-lg text-accent"
                >
                  {currentTrack.albumArabicName}
                </span>
              </button>
            ) : (
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="truncate text-xs font-bold uppercase tracking-wide text-label-2">
                  Read
                </span>
                <span className="shrink-0 rounded-full bg-accent/12 px-2 py-0.5 text-[10.5px] font-bold text-accent tabular-nums">
                  {currentTrack.verseKey}
                </span>
              </div>
            )}
            {!compact && (
              <div className="mt-0.5 truncate text-xs text-label-2">
                Live word-synced Arabic, Urdu & Tafseer-e-Sagheer • Tap any verse to jump
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {!compact && <AudioModePicker variant="pill" align="right" />}

            <div className="flex items-center gap-0.5 rounded-full bg-fill p-0.5">
              <button
                type="button"
                onClick={() => changeFontScale(-1)}
                disabled={fontScaleIdx === 0}
                aria-label="Decrease reading font size"
                className="flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-full text-label-2 hover:bg-fill active:bg-fill-2 disabled:opacity-35 transition"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="w-5 text-center text-[11px] font-bold text-label select-none">
                {FONT_SCALES[fontScaleIdx].label}
              </span>
              <button
                type="button"
                onClick={() => changeFontScale(1)}
                disabled={fontScaleIdx === FONT_SCALES.length - 1}
                aria-label="Increase reading font size"
                className="flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-full text-label-2 hover:bg-fill active:bg-fill-2 disabled:opacity-35 transition"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close synced reading view"
                title="Close Read view (L)"
                className="flex h-10 w-10 items-center justify-center rounded-full bg-fill text-label-2 hover:bg-fill-2 hover:text-label active:scale-95 transition"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Crisp Apple Layer Toggle Pills (auto-synced with player mode, manually overridable) */}
        <div
          role="group"
          aria-label="Visible text layers"
          className={`flex items-center gap-1.5 ${compact ? 'mt-2' : 'mt-3'}`}
        >
          {filterPills.map((pill) => {
            const active = layers[pill.key];
            return (
              <button
                key={pill.key}
                type="button"
                onClick={() => toggleLayer(pill.key)}
                aria-pressed={active}
                data-testid={`read-filter-${pill.key}`}
                className={`inline-flex h-8 sm:h-9 items-center justify-center rounded-full px-3.5 text-[12px] font-semibold whitespace-nowrap transition-[background-color,color,box-shadow,transform] duration-150 active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                  active
                    ? 'bg-accent text-white shadow-[0_4px_12px_-4px_rgba(10,132,255,0.55)]'
                    : 'bg-fill text-label-2 hover:bg-fill-2 hover:text-label'
                }`}
              >
                {pill.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable Synced Verses Stream */}
      <div
        ref={scrollContainerRef}
        onWheel={handleUserScrollIntent}
        onTouchMove={handleUserScrollIntent}
        onScroll={handleScroll}
        onPointerDown={(e) => {
          // Scrollbar drag counts as manual scrolling too
          if (e.target === e.currentTarget && e.nativeEvent.offsetX >= e.currentTarget.clientWidth) {
            handleUserScrollIntent();
          }
        }}
        onKeyDown={(e) => {
          if (/^(Page|Arrow(Up|Down)|Home|End)/.test(e.key)) handleUserScrollIntent();
        }}
        data-testid="read-scroll-container"
        className={`flex-1 overflow-y-auto overscroll-contain [overflow-anchor:none] ${
          compact ? 'px-3 py-4' : 'px-4 sm:px-10 lg:px-16 py-8'
        }`}
      >
        <div className="mx-auto max-w-3xl pb-24">
          {windowStart > 0 && <div style={{ height: spacerHeight(0, windowStart) }} />}
          {queue.slice(windowStart, windowEnd).map((track, offset) => {
            const idx = windowStart + offset;
            const verseTafsir = chapterTafsir?.[track.ayah];
            return (
              <div
                key={track.id}
                ref={(node) => {
                  if (node) rowEls.current.set(idx, node);
                  else rowEls.current.delete(idx);
                }}
                className="pb-2.5 sm:pb-4"
              >
                {idx === currentIndex ? (
                  <ActiveLyricsVerseCard
                    track={track}
                    tafsir={verseTafsir}
                    isPlaying={isPlaying}
                    playbackStage={playbackStage}
                    layers={layers}
                    compact={compact}
                    fontScale={activeFontScale}
                    onClick={() => handleVerseClick(idx)}
                    cardRef={(node) => {
                      activeVerseElRef.current = node;
                    }}
                    urduSectionRef={activeUrduSectionRef}
                    footnoteSectionRef={activeFootnoteSectionRef}
                    onActiveWordAnchor={handleActiveWordAnchor}
                  />
                ) : (
                  <InactiveLyricsVerseCard
                    track={track}
                    tafsir={verseTafsir}
                    index={idx}
                    isPast={idx < currentIndex}
                    layers={layers}
                    compact={compact}
                    fontScale={activeFontScale}
                    onSelect={handleVerseClick}
                  />
                )}
              </div>
            );
          })}
          {windowEnd < queue.length && (
            <div style={{ height: spacerHeight(windowEnd, queue.length) }} />
          )}
        </div>
      </div>

      {/* Floating Re-Sync Pill */}
      {!autoScrollLocked && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3.5 flex justify-center px-4">
          <button
            type="button"
            onClick={handleResync}
            className="pointer-events-auto inline-flex min-h-11 items-center gap-2 rounded-full bg-accent px-4 py-2.5 text-xs font-bold text-white shadow-[0_8px_20px_-6px_rgba(10,132,255,0.6)] hover:brightness-110 active:scale-95 transition"
          >
            <LocateFixed className="h-3.5 w-3.5" />
            <span>Sync to Verse {currentTrack.verseKey}</span>
          </button>
        </div>
      )}
    </div>
  );
}
