import {
  BookOpenText,
  ChevronUp,
  Gauge,
  Heart,
  Languages,
  ListMusic,
  Loader2,
  Maximize2,
  Minus,
  Pause,
  Play,
  Plus,
  Repeat,
  Repeat1,
  RotateCcw,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePlayer } from '../context/PlayerContext';
import { PLAYBACK_SPEED_STEPS } from '../types/quran';
import { getAlbumPalette } from '../utils/artwork';
import { AlbumArtwork } from './AlbumArtwork';
import { MiniProgressBar, Scrubber } from './Scrubber';

interface PlayerBarProps {
  onOpenAlbum: (slug: string) => void;
  viewingAlbumSlug?: string | null;
}

export interface DualSpeedPopoverProps {
  isOpen: boolean;
  onClose: () => void;
  placement?: 'dock' | 'modal';
}

function stepSpeed(current: number, delta: -1 | 1): number {
  const idx = PLAYBACK_SPEED_STEPS.findIndex((s) => s === current);
  if (idx === -1) {
    const min = PLAYBACK_SPEED_STEPS[0];
    const max = PLAYBACK_SPEED_STEPS[PLAYBACK_SPEED_STEPS.length - 1];
    return Math.max(min, Math.min(max, Math.round((current + delta * 0.25) * 4) / 4));
  }
  const nextIdx = Math.max(0, Math.min(PLAYBACK_SPEED_STEPS.length - 1, idx + delta));
  return PLAYBACK_SPEED_STEPS[nextIdx];
}

export function DualSpeedPopover({
  isOpen,
  onClose,
  placement = 'dock',
}: DualSpeedPopoverProps) {
  const {
    arabicPlaybackRate,
    urduPlaybackRate,
    playbackStage,
    translationMode,
    setArabicPlaybackRate,
    setUrduPlaybackRate,
  } = usePlayer();

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  const minSpeed = PLAYBACK_SPEED_STEPS[0];
  const maxSpeed = PLAYBACK_SPEED_STEPS[PLAYBACK_SPEED_STEPS.length - 1];
  const isArabicActive = playbackStage === 'arabic';
  const isUrduActive = playbackStage === 'urdu';
  const hasCustomSpeed = arabicPlaybackRate !== 1 || urduPlaybackRate !== 1;

  return createPortal(
    <div
      onClick={onClose}
      className={`fixed inset-0 z-[70] flex justify-center bg-slate-900/20 backdrop-blur-[4px] px-3 pt-3 ${
        placement === 'dock'
          ? 'items-end pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] lg:items-end lg:pb-[196px]'
          : 'items-end pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] sm:items-center sm:pb-6'
      }`}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Playback speed controls"
        onClick={(e) => e.stopPropagation()}
        className={`glass-dock w-full max-w-[440px] max-h-[min(86dvh,calc(100dvh-1.5rem))] overflow-y-auto overscroll-contain rounded-[28px] p-4 sm:p-5 ring-1 ring-slate-900/[0.12] shadow-[0_24px_64px_rgba(15,23,42,0.18)] space-y-3.5 text-slate-900 ${
          placement === 'dock' ? 'lg:max-h-[calc(100dvh-216px)]' : ''
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-900/[0.06] text-slate-800 ring-1 ring-slate-900/[0.08]">
              <Gauge className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="truncate text-base font-extrabold tracking-tight text-slate-900">
                Playback Speed
              </h3>
              <p className="truncate text-xs font-medium text-slate-500">
                Arabic &amp; Urdu speeds independently
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {hasCustomSpeed && (
              <button
                type="button"
                onClick={() => {
                  setArabicPlaybackRate(1);
                  setUrduPlaybackRate(1);
                }}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-slate-900/[0.06] px-3 text-xs font-extrabold text-slate-800 ring-1 ring-slate-900/[0.1] hover:bg-slate-900/[0.12] active:scale-95 transition"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset 1x</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close speed controls"
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900/[0.06] text-slate-700 ring-1 ring-slate-900/[0.1] hover:bg-slate-900/[0.12] hover:text-slate-900 active:scale-95 transition"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Section 1: Arabic Recitation Speed (Emerald) */}
        <section
          aria-label="Arabic recitation speed"
          className={`rounded-2xl p-3.5 space-y-3 transition ${
            isArabicActive
              ? 'bg-emerald-50/80 ring-1 ring-emerald-600/30'
              : 'bg-white/65 ring-1 ring-slate-900/[0.08]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <BookOpenText className="h-4 w-4 shrink-0 text-emerald-700" />
              <span className="truncate text-sm font-extrabold text-slate-900">
                Arabic Recitation
              </span>
            </div>
            {isArabicActive && (
              <span className="shrink-0 rounded-full bg-emerald-600/15 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-emerald-700 ring-1 ring-emerald-600/30">
                Active
              </span>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 rounded-2xl bg-white/85 p-1 ring-1 ring-slate-900/[0.08]">
            <button
              type="button"
              onClick={() => setArabicPlaybackRate(stepSpeed(arabicPlaybackRate, -1))}
              disabled={arabicPlaybackRate <= minSpeed}
              aria-label="Decrease Arabic speed"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-600/10 text-emerald-800 ring-1 ring-emerald-600/20 hover:bg-emerald-600/15 active:scale-95 transition disabled:opacity-35 disabled:cursor-not-allowed"
            >
              <Minus className="h-5 w-5" />
            </button>
            <span className="min-w-[4.5rem] text-center text-lg font-extrabold tabular-nums text-emerald-800">
              {arabicPlaybackRate}x
            </span>
            <button
              type="button"
              onClick={() => setArabicPlaybackRate(stepSpeed(arabicPlaybackRate, 1))}
              disabled={arabicPlaybackRate >= maxSpeed}
              aria-label="Increase Arabic speed"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-600/10 text-emerald-800 ring-1 ring-emerald-600/20 hover:bg-emerald-600/15 active:scale-95 transition disabled:opacity-35 disabled:cursor-not-allowed"
            >
              <Plus className="h-5 w-5" />
            </button>
          </div>

          <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
            {PLAYBACK_SPEED_STEPS.map((speed) => {
              const selected = arabicPlaybackRate === speed;
              return (
                <button
                  key={`ar-${speed}`}
                  type="button"
                  onClick={() => setArabicPlaybackRate(speed)}
                  aria-pressed={selected}
                  className={`flex h-11 items-center justify-center rounded-xl text-xs sm:text-sm font-extrabold tabular-nums transition active:scale-95 ${
                    selected
                      ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/25 ring-1 ring-emerald-700/30'
                      : 'bg-white/85 text-slate-800 ring-1 ring-slate-900/[0.09] hover:bg-white'
                  }`}
                >
                  {speed}x
                </button>
              );
            })}
          </div>
        </section>

        {/* Section 2: Urdu Translation Speed (Indigo) */}
        <section
          aria-label="Urdu translation speed"
          className={`rounded-2xl p-3.5 space-y-3 transition ${
            isUrduActive
              ? 'bg-indigo-50/80 ring-1 ring-indigo-600/30'
              : 'bg-white/65 ring-1 ring-slate-900/[0.08]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Languages className="h-4 w-4 shrink-0 text-indigo-700" />
              <span className="truncate text-sm font-extrabold text-slate-900">
                Urdu Translation
              </span>
            </div>
            {isUrduActive ? (
              <span className="shrink-0 rounded-full bg-indigo-600/15 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-indigo-700 ring-1 ring-indigo-600/30">
                Active
              </span>
            ) : translationMode === 'off' ? (
              <span className="shrink-0 rounded-full bg-slate-900/[0.06] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 ring-1 ring-slate-900/[0.08]">
                Off
              </span>
            ) : null}
          </div>

          <div className="flex items-center justify-between gap-2 rounded-2xl bg-white/85 p-1 ring-1 ring-slate-900/[0.08]">
            <button
              type="button"
              onClick={() => setUrduPlaybackRate(stepSpeed(urduPlaybackRate, -1))}
              disabled={urduPlaybackRate <= minSpeed}
              aria-label="Decrease Urdu speed"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-600/10 text-indigo-800 ring-1 ring-indigo-600/20 hover:bg-indigo-600/15 active:scale-95 transition disabled:opacity-35 disabled:cursor-not-allowed"
            >
              <Minus className="h-5 w-5" />
            </button>
            <span className="min-w-[4.5rem] text-center text-lg font-extrabold tabular-nums text-indigo-800">
              {urduPlaybackRate}x
            </span>
            <button
              type="button"
              onClick={() => setUrduPlaybackRate(stepSpeed(urduPlaybackRate, 1))}
              disabled={urduPlaybackRate >= maxSpeed}
              aria-label="Increase Urdu speed"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-600/10 text-indigo-800 ring-1 ring-indigo-600/20 hover:bg-indigo-600/15 active:scale-95 transition disabled:opacity-35 disabled:cursor-not-allowed"
            >
              <Plus className="h-5 w-5" />
            </button>
          </div>

          <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
            {PLAYBACK_SPEED_STEPS.map((speed) => {
              const selected = urduPlaybackRate === speed;
              return (
                <button
                  key={`ur-${speed}`}
                  type="button"
                  onClick={() => setUrduPlaybackRate(speed)}
                  aria-pressed={selected}
                  className={`flex h-11 items-center justify-center rounded-xl text-xs sm:text-sm font-extrabold tabular-nums transition active:scale-95 ${
                    selected
                      ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/25 ring-1 ring-indigo-700/30'
                      : 'bg-white/85 text-slate-800 ring-1 ring-slate-900/[0.09] hover:bg-white'
                  }`}
                >
                  {speed}x
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>,
    document.body
  );
}

export function PlayerBar({ onOpenAlbum, viewingAlbumSlug }: PlayerBarProps) {
  const {
    queue,
    currentIndex,
    currentTrack,
    activeAlbumSlug,
    isPlaying,
    isBuffering,
    volume,
    isMuted,
    arabicPlaybackRate,
    urduPlaybackRate,
    shuffle,
    repeatMode,
    translationMode,
    playbackStage,
    isNowPlayingOpen,
    isQueueOpen,
    isLyricsOpen,
    setNowPlayingOpen,
    setQueueOpen,
    setLyricsOpen,
    playAlbum,
    togglePlay,
    playNext,
    playPrevious,
    setVolume,
    toggleMute,
    toggleShuffle,
    cycleRepeatMode,
    toggleTranslationMode,
    isVerseLiked,
    toggleLikeVerse,
  } = usePlayer();

  const [isSpeedOpen, setIsSpeedOpen] = useState(false);

  // Close dock speed sheet if full-screen Now Playing modal opens
  useEffect(() => {
    if (isNowPlayingOpen) {
      setIsSpeedOpen(false);
    }
  }, [isNowPlayingOpen]);

  // Horizontal swipe gesture state for Mobile Playbar (swipe left = next, right = prev)
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const swipeOffsetXRef = useRef(0);
  const [swipeOffsetX, setSwipeOffsetX] = useState(0);
  const didSwipeRef = useRef(false);

  const liked = currentTrack ? isVerseLiked(currentTrack.verseKey) : false;
  const isViewingDifferentChapter = Boolean(
    viewingAlbumSlug && viewingAlbumSlug !== activeAlbumSlug
  );
  const showPauseIcon = isPlaying && !isViewingDifferentChapter;

  const hasCustomSpeed = arabicPlaybackRate !== 1 || urduPlaybackRate !== 1;
  const speedsDiffer = arabicPlaybackRate !== urduPlaybackRate;
  const speedActiveClasses = hasCustomSpeed
    ? playbackStage === 'urdu' && urduPlaybackRate !== 1
      ? 'bg-indigo-600/15 text-indigo-700 ring-indigo-600/35'
      : 'bg-emerald-600/15 text-emerald-700 ring-emerald-600/35'
    : isSpeedOpen
      ? 'bg-slate-900/[0.12] text-slate-900 ring-slate-900/25'
      : 'bg-slate-900/[0.06] text-slate-900 ring-slate-900/[0.1] hover:bg-slate-900/[0.1]';

  const handlePrimaryPlayClick = () => {
    if (isViewingDifferentChapter && viewingAlbumSlug) {
      void playAlbum(viewingAlbumSlug);
      return;
    }
    togglePlay();
  };

  const palette = currentTrack ? getAlbumPalette(currentTrack.albumNumber) : null;

  const onMiniTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    touchStartRef.current = { x: t.clientX, y: t.clientY };
    swipeOffsetXRef.current = 0;
    didSwipeRef.current = false;
  };

  const onMiniTouchMove = (e: React.TouchEvent) => {
    if (!touchStartRef.current) return;
    const t = e.touches[0];
    const dx = t.clientX - touchStartRef.current.x;
    const dy = t.clientY - touchStartRef.current.y;
    if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      didSwipeRef.current = true;
      const clamped = Math.max(-72, Math.min(72, dx * 0.65));
      swipeOffsetXRef.current = clamped;
      setSwipeOffsetX(clamped);
    }
  };

  const onMiniTouchEnd = () => {
    const offset = swipeOffsetXRef.current;
    if (offset <= -42) {
      playNext();
    } else if (offset >= 42) {
      playPrevious();
    }
    swipeOffsetXRef.current = 0;
    setSwipeOffsetX(0);
    touchStartRef.current = null;
  };

  const onMiniTouchCancel = () => {
    swipeOffsetXRef.current = 0;
    setSwipeOffsetX(0);
    touchStartRef.current = null;
  };

  return (
    <>
      {/* MOBILE 2X-HEIGHT FLOATING GLASS DRIVING PLAYBAR */}
      {currentTrack && (
        <div className="lg:hidden fixed inset-x-3 bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px))] z-30">
          <div
            role="button"
            tabIndex={0}
            onTouchStart={onMiniTouchStart}
            onTouchMove={onMiniTouchMove}
            onTouchEnd={onMiniTouchEnd}
            onTouchCancel={onMiniTouchCancel}
            onClick={() => {
              if (didSwipeRef.current) {
                didSwipeRef.current = false;
                return;
              }
              setNowPlayingOpen(true, 'artwork');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setNowPlayingOpen(true, 'artwork');
              }
            }}
            className="glass-dock touch-pan-y relative overflow-hidden rounded-[26px] ring-1 ring-slate-900/[0.1] cursor-pointer px-3 min-[390px]:px-3.5 pt-3 pb-3 space-y-2.5"
            style={{
              transform: `translate3d(${swipeOffsetX}px, 0, 0)`,
              transition: swipeOffsetX === 0 ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
              backgroundImage: palette
                ? `linear-gradient(125deg, ${palette.ambient} 0%, rgba(255, 255, 255, 0.88) 46%, rgba(248, 250, 252, 0.94) 100%)`
                : undefined,
            }}
          >
            {/* Top Row: Cover Art + Large Glanceable Title/Arabic + Urdu & Lyrics Buttons */}
            <div className="flex items-center gap-2 min-[390px]:gap-3">
              <AlbumArtwork
                number={currentTrack.albumNumber}
                name={currentTrack.albumName}
                arabicName={currentTrack.albumArabicName}
                size="sm"
                className="h-11 w-11 min-[390px]:h-13 min-[390px]:w-13 rounded-2xl shadow-md shadow-slate-900/15"
              />

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-sm min-[390px]:text-[15px] font-extrabold text-slate-900 leading-tight">
                    {currentTrack.albumName} • {currentTrack.title}
                  </span>
                  {playbackStage === 'urdu' && (
                    <span className="shrink-0 rounded-full bg-indigo-600/15 px-1.5 min-[390px]:px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-indigo-700 ring-1 ring-indigo-600/30">
                      Urdu
                    </span>
                  )}
                </div>
                {currentTrack.arabicText ? (
                  <div
                    dir="rtl"
                    className="truncate font-arabic text-[14px] min-[390px]:text-[15px] text-slate-700 leading-snug mt-0.5 text-right"
                  >
                    {currentTrack.arabicText}
                  </div>
                ) : (
                  <div className="truncate text-xs font-medium text-slate-500 mt-0.5">
                    Ayah {currentTrack.verseKey} • {currentIndex + 1} / {queue.length}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleTranslationMode();
                }}
                aria-label={
                  translationMode === 'urdu'
                    ? 'Disable Urdu translation after Arabic'
                    : 'Enable Urdu translation after Arabic'
                }
                aria-pressed={translationMode === 'urdu'}
                className={`flex h-11 min-[390px]:h-12 shrink-0 items-center justify-center gap-1 rounded-2xl px-2 min-[390px]:px-2.5 text-xs font-extrabold ring-1 active:scale-90 transition ${
                  translationMode === 'urdu'
                    ? 'bg-indigo-600/15 text-indigo-700 ring-indigo-600/35'
                    : 'glass-pill text-slate-600 ring-slate-900/[0.1] hover:bg-white'
                }`}
              >
                <Languages className="h-4 w-4" />
                <span>Urdu</span>
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setNowPlayingOpen(true, 'lyrics');
                }}
                aria-label="Open synced Arabic lyrics"
                className="glass-pill flex h-11 w-11 min-[390px]:h-12 min-[390px]:w-12 shrink-0 items-center justify-center rounded-2xl text-emerald-700 ring-1 ring-slate-900/[0.1] hover:bg-white active:scale-90 transition"
              >
                <BookOpenText className="h-5 w-5" />
              </button>
            </div>

            {/* Live Progress Line */}
            <MiniProgressBar fallbackDuration={currentTrack.durationSeconds} />

            {/* Bottom Row: Large Driving-Safe Controls (Speed, Prev, Big Play/Pause, Next, Expand) */}
            <div className="flex items-center justify-between gap-1.5 min-[390px]:gap-2 pt-0.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsSpeedOpen((prev) => !prev);
                }}
                aria-label="Open Arabic and Urdu playback speed controls"
                aria-haspopup="dialog"
                aria-expanded={isSpeedOpen}
                className={`flex h-11 min-[390px]:h-12 min-w-[3.1rem] min-[390px]:min-w-[3.5rem] shrink-0 items-center justify-center rounded-2xl px-1.5 min-[390px]:px-2.5 font-extrabold tabular-nums whitespace-nowrap ring-1 active:scale-95 transition ${
                  speedsDiffer ? 'text-[10px] min-[390px]:text-xs' : 'text-xs min-[390px]:text-sm'
                } ${speedActiveClasses}`}
              >
                {speedsDiffer
                  ? `${arabicPlaybackRate}x/${urduPlaybackRate}x`
                  : `${arabicPlaybackRate}x`}
              </button>

              <div className="flex items-center gap-1.5 min-[390px]:gap-2.5 sm:gap-3">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    playPrevious();
                  }}
                  aria-label="Previous verse"
                  className="flex h-11 w-11 min-[390px]:h-12 min-[390px]:w-12 items-center justify-center rounded-2xl bg-slate-900/[0.06] text-slate-900 ring-1 ring-slate-900/[0.1] active:scale-90 transition"
                >
                  <SkipBack className="h-5 w-5 min-[390px]:h-6 min-[390px]:w-6 fill-current" />
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handlePrimaryPlayClick();
                  }}
                  aria-label={
                    isViewingDifferentChapter
                      ? 'Play viewed chapter'
                      : showPauseIcon
                      ? 'Pause'
                      : 'Play'
                  }
                  className="flex h-13 w-14 min-[390px]:h-14 min-[390px]:w-16 items-center justify-center rounded-2xl bg-slate-900 text-white shadow-xl shadow-slate-900/25 active:scale-95 transition"
                >
                  {isBuffering ? (
                    <Loader2 className="h-6 w-6 animate-spin" />
                  ) : showPauseIcon ? (
                    <Pause className="h-6 w-6 min-[390px]:h-7 min-[390px]:w-7 fill-current" />
                  ) : (
                    <Play className="h-6 w-6 min-[390px]:h-7 min-[390px]:w-7 fill-current ml-0.5" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    playNext();
                  }}
                  aria-label="Next verse"
                  className="flex h-11 w-11 min-[390px]:h-12 min-[390px]:w-12 items-center justify-center rounded-2xl bg-slate-900/[0.06] text-slate-900 ring-1 ring-slate-900/[0.1] active:scale-90 transition"
                >
                  <SkipForward className="h-5 w-5 min-[390px]:h-6 min-[390px]:w-6 fill-current" />
                </button>
              </div>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setNowPlayingOpen(true, 'artwork');
                }}
                aria-label="Expand full screen player"
                className="flex h-11 w-11 min-[390px]:h-12 min-[390px]:w-12 shrink-0 items-center justify-center rounded-2xl bg-slate-900/[0.06] text-slate-900 ring-1 ring-slate-900/[0.1] active:scale-90 transition"
              >
                <ChevronUp className="h-6 w-6" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DESKTOP 2X-HEIGHT GLASSMORPHIC DRIVING CONSOLE (176px) */}
      <footer
        className="hidden lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(340px,400px)_minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_minmax(440px,540px)_minmax(0,1fr)] 2xl:grid-cols-[minmax(0,1fr)_minmax(500px,600px)_minmax(0,1fr)] h-[176px] shrink-0 items-center gap-4 xl:gap-6 mx-3 mb-3 mt-1 rounded-3xl glass-dock px-4 xl:px-6 ring-1 ring-slate-900/[0.1] select-none relative z-20 overflow-hidden"
        style={
          palette
            ? {
                backgroundImage: `linear-gradient(105deg, ${palette.ambient} 0%, rgba(255, 255, 255, 0.86) 34%, rgba(248, 250, 252, 0.94) 100%)`,
              }
            : undefined
        }
      >
        {/* Left: Large Active Verse Info + Big Like Target */}
        <div className="flex min-w-0 items-center gap-3 xl:gap-4">
          {currentTrack ? (
            <>
              <button
                type="button"
                onClick={() => setNowPlayingOpen(true, 'artwork')}
                className="group relative shrink-0 active:scale-95 transition"
                aria-label="Expand Now Playing"
              >
                <AlbumArtwork
                  number={currentTrack.albumNumber}
                  name={currentTrack.albumName}
                  arabicName={currentTrack.albumArabicName}
                  size="sm"
                  className="h-14 w-14 xl:h-18 xl:w-18 rounded-2xl shadow-lg shadow-slate-900/15"
                />
              </button>

              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => onOpenAlbum(currentTrack.albumSlug)}
                  className="block max-w-full truncate text-left text-sm xl:text-base font-extrabold text-slate-900 hover:underline"
                >
                  {currentTrack.albumName} — {currentTrack.title}
                </button>
                <div className="mt-1 flex items-center gap-1.5 xl:gap-2 truncate text-xs xl:text-sm text-slate-500">
                  {playbackStage === 'urdu' ? (
                    <span className="inline-flex min-w-0 items-center gap-1 truncate font-semibold text-indigo-700">
                      <Languages className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">Urdu • Tafseer-e-Sagheer</span>
                    </span>
                  ) : (
                    <span className="truncate">Mishary Rashid Alafasy</span>
                  )}
                  <span className="hidden xl:inline shrink-0">•</span>
                  <span dir="rtl" className="hidden xl:inline shrink-0 font-arabic text-base text-slate-700">
                    {currentTrack.albumArabicName}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => toggleLikeVerse(currentTrack)}
                aria-label={liked ? 'Unlike verse' : 'Like verse'}
                className={`flex h-10 w-10 xl:h-11 xl:w-11 shrink-0 items-center justify-center rounded-2xl ring-1 transition active:scale-95 ${
                  liked
                    ? 'bg-emerald-600/15 text-emerald-700 ring-emerald-600/35'
                    : 'bg-slate-900/[0.06] text-slate-600 ring-slate-900/[0.1] hover:bg-slate-900/[0.1] hover:text-slate-900'
                }`}
              >
                <Heart className={`h-5 w-5 ${liked ? 'fill-current' : ''}`} />
              </button>
            </>
          ) : (
            <div className="text-sm text-slate-500">Select a chapter to start listening</div>
          )}
        </div>

        {/* Center: Mathematically Centered Scrubber -> 3 Info/Speed Pills -> Large Driving Transport Controls */}
        <div className="flex min-w-0 w-full flex-col items-center justify-center gap-2.5">
          {/* 1. Scrubber Line */}
          <Scrubber variant="desktop" fallbackDuration={currentTrack?.durationSeconds} />

          {/* 2. Three Pills Directly Underneath Scrubber and Above Play Button */}
          <div className="flex w-full items-center justify-center gap-2 xl:gap-3">
            <button
              type="button"
              onClick={() => setIsSpeedOpen((prev) => !prev)}
              title="Arabic & Urdu playback speed (0.75x – 2.5x)"
              aria-label="Open Arabic and Urdu playback speed controls"
              aria-haspopup="dialog"
              aria-expanded={isSpeedOpen}
              className={`flex h-9 shrink-0 items-center justify-center rounded-full px-2.5 xl:px-4 text-xs font-extrabold tabular-nums whitespace-nowrap ring-1 transition active:scale-95 ${speedActiveClasses}`}
            >
              {speedsDiffer
                ? `AR ${arabicPlaybackRate}x · UR ${urduPlaybackRate}x`
                : `Speed ${arabicPlaybackRate}x`}
            </button>

            <span className="flex h-9 shrink-0 items-center justify-center rounded-full bg-slate-900/[0.05] px-2.5 xl:px-4 text-xs font-bold tabular-nums whitespace-nowrap text-slate-800 ring-1 ring-slate-900/[0.1]">
              Ayah {currentTrack ? currentTrack.verseKey : '—'}
            </span>

            <span className="flex h-9 shrink-0 items-center justify-center rounded-full bg-slate-900/[0.05] px-2.5 xl:px-4 text-xs font-bold tabular-nums whitespace-nowrap text-slate-600 ring-1 ring-slate-900/[0.1]">
              {currentTrack ? `${currentIndex + 1} / ${queue.length}` : '0 / 0'}
            </span>
          </div>

          {/* 3. Large Driving-Friendly Transport Controls */}
          <div className="flex items-center justify-center gap-3 xl:gap-4">
            <button
              type="button"
              onClick={toggleShuffle}
              aria-label="Shuffle"
              title={shuffle ? 'Shuffle on' : 'Shuffle off'}
              className={`flex h-11 w-11 items-center justify-center rounded-2xl ring-1 transition active:scale-95 ${
                shuffle
                  ? 'bg-emerald-600/15 text-emerald-700 ring-emerald-600/35'
                  : 'bg-slate-900/[0.05] text-slate-600 ring-slate-900/[0.09] hover:bg-slate-900/[0.1] hover:text-slate-900'
              }`}
            >
              <Shuffle className="h-5 w-5" />
            </button>

            <button
              type="button"
              onClick={playPrevious}
              aria-label="Previous verse"
              className="flex h-13 w-13 items-center justify-center rounded-2xl bg-slate-900/[0.06] text-slate-900 ring-1 ring-slate-900/[0.1] hover:bg-slate-900/[0.12] active:scale-95 transition"
            >
              <SkipBack className="h-6 w-6 fill-current" />
            </button>

            <button
              type="button"
              onClick={handlePrimaryPlayClick}
              aria-label={
                isViewingDifferentChapter
                  ? 'Play viewed chapter'
                  : showPauseIcon
                  ? 'Pause'
                  : 'Play'
              }
              className="flex h-15 w-15 items-center justify-center rounded-full bg-slate-900 text-white shadow-xl shadow-slate-900/25 transition hover:bg-slate-800 hover:scale-105 active:scale-95"
            >
              {isBuffering ? (
                <Loader2 className="h-7 w-7 animate-spin" />
              ) : showPauseIcon ? (
                <Pause className="h-7 w-7 fill-current" />
              ) : (
                <Play className="h-7 w-7 fill-current ml-1" />
              )}
            </button>

            <button
              type="button"
              onClick={playNext}
              aria-label="Next verse"
              className="flex h-13 w-13 items-center justify-center rounded-2xl bg-slate-900/[0.06] text-slate-900 ring-1 ring-slate-900/[0.1] hover:bg-slate-900/[0.12] active:scale-95 transition"
            >
              <SkipForward className="h-6 w-6 fill-current" />
            </button>

            <button
              type="button"
              onClick={cycleRepeatMode}
              aria-label={`Repeat mode: ${repeatMode}`}
              title={
                repeatMode === 'off'
                  ? 'Repeat off'
                  : repeatMode === 'chapter'
                  ? 'Repeat chapter'
                  : 'Repeat current verse'
              }
              className={`flex h-11 w-11 items-center justify-center rounded-2xl ring-1 transition active:scale-95 ${
                repeatMode !== 'off'
                  ? 'bg-emerald-600/15 text-emerald-700 ring-emerald-600/35'
                  : 'bg-slate-900/[0.05] text-slate-600 ring-slate-900/[0.09] hover:bg-slate-900/[0.1] hover:text-slate-900'
              }`}
            >
              {repeatMode === 'verse' ? (
                <Repeat1 className="h-5 w-5" />
              ) : (
                <Repeat className="h-5 w-5" />
              )}
            </button>
          </div>
        </div>

        {/* Right: Urdu, Lyrics, Queue, Fullscreen & Volume */}
        <div className="flex min-w-0 flex-col items-end justify-center gap-3">
          <div className="flex items-center justify-end gap-1.5 xl:gap-2">
            <button
              type="button"
              onClick={toggleTranslationMode}
              aria-label={
                translationMode === 'urdu'
                  ? 'Disable Urdu translation after Arabic'
                  : 'Enable Urdu translation after Arabic'
              }
              aria-pressed={translationMode === 'urdu'}
              title="Play Urdu translation (Tafseer-e-Sagheer) after each Arabic verse"
              className={`flex h-11 shrink-0 items-center gap-1.5 rounded-2xl px-2.5 xl:px-3.5 text-xs font-bold ring-1 transition active:scale-95 ${
                translationMode === 'urdu'
                  ? 'bg-indigo-600/15 text-indigo-700 ring-indigo-600/35'
                  : 'bg-slate-900/[0.06] text-slate-700 ring-slate-900/[0.1] hover:bg-slate-900/[0.12] hover:text-slate-900'
              }`}
            >
              <Languages className="h-4 w-4 shrink-0" />
              <span>Urdu</span>
            </button>

            <button
              type="button"
              onClick={() => setLyricsOpen(!isLyricsOpen)}
              aria-label="Toggle synced Arabic lyrics"
              title="Synced Arabic Lyrics (L)"
              className={`flex h-11 shrink-0 items-center gap-1.5 rounded-2xl px-2.5 xl:px-3.5 text-xs font-bold ring-1 transition active:scale-95 ${
                isLyricsOpen
                  ? 'bg-emerald-600/15 text-emerald-700 ring-emerald-600/35'
                  : 'bg-slate-900/[0.06] text-slate-700 ring-slate-900/[0.1] hover:bg-slate-900/[0.12] hover:text-slate-900'
              }`}
            >
              <BookOpenText className="h-4 w-4 shrink-0" />
              <span>Arabic</span>
            </button>

            <button
              type="button"
              onClick={() => setQueueOpen(!isQueueOpen)}
              aria-label="Toggle queue"
              title="Up Next Queue"
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ring-1 transition active:scale-95 ${
                isQueueOpen
                  ? 'bg-emerald-600/15 text-emerald-700 ring-emerald-600/35'
                  : 'bg-slate-900/[0.06] text-slate-700 ring-slate-900/[0.1] hover:bg-slate-900/[0.12] hover:text-slate-900'
              }`}
            >
              <ListMusic className="h-5 w-5" />
            </button>

            <button
              type="button"
              onClick={() => setNowPlayingOpen(true, 'artwork')}
              aria-label="Open full-screen Now Playing"
              title="Full screen player"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-slate-900/[0.06] text-slate-700 ring-1 ring-slate-900/[0.1] hover:bg-slate-900/[0.12] hover:text-slate-900 active:scale-95 transition"
            >
              <Maximize2 className="h-5 w-5" />
            </button>
          </div>

          {/* Volume Bar */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleMute}
              aria-label={isMuted ? 'Unmute' : 'Mute'}
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900/[0.06] text-slate-600 hover:bg-slate-900/[0.12] hover:text-slate-900 transition"
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="h-5 w-5" />
              ) : (
                <Volume2 className="h-5 w-5" />
              )}
            </button>
            <div className="relative flex w-32 items-center h-7">
              <div className="pointer-events-none absolute inset-x-0 h-1.5 rounded-full bg-slate-900/15 overflow-hidden">
                <div
                  className="h-full rounded-full bg-slate-900"
                  style={{ width: `${(isMuted ? 0 : volume) * 100}%` }}
                />
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={isMuted ? 0 : volume}
                onChange={(e) => setVolume(parseFloat(e.target.value))}
                aria-label="Volume"
                className="audio-slider relative z-10 w-full h-7"
              />
            </div>
          </div>
        </div>
      </footer>

      <DualSpeedPopover
        isOpen={isSpeedOpen}
        onClose={() => setIsSpeedOpen(false)}
        placement="dock"
      />
    </>
  );
}
