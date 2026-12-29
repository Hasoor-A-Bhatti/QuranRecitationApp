import {
  BookOpenText,
  ChevronDown,
  Heart,
  Loader2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { usePlayer } from '../context/PlayerContext';
import { useTheme } from '../context/ThemeContext';
import { SegmentedTabs } from './SegmentedTabs';
import { PLAYBACK_SPEED_STEPS } from '../types/quran';
import { getAlbumPalette } from '../utils/artwork';
import { AlbumArtwork } from './AlbumArtwork';
import { EqualizerBars } from './EqualizerBars';
import { Scrubber } from './Scrubber';
import { LiveActiveArabicVerse, SyncedLyrics } from './SyncedLyrics';

interface NowPlayingModalProps {
  onOpenAlbum: (slug: string) => void;
}

function nextSpeed(current: number): number {
  const idx = PLAYBACK_SPEED_STEPS.findIndex((s) => s === current);
  return PLAYBACK_SPEED_STEPS[(idx + 1) % PLAYBACK_SPEED_STEPS.length];
}

export function NowPlayingModal({ onOpenAlbum }: NowPlayingModalProps) {
  const {
    queue,
    currentIndex,
    currentTrack,
    isPlaying,
    isBuffering,
    arabicPlaybackRate,
    urduPlaybackRate,
    shuffle,
    repeatMode,
    translationMode,
    playbackStage,
    audioError,
    clearAudioError,
    isNowPlayingOpen,
    nowPlayingTab,
    setNowPlayingOpen,
    setNowPlayingTab,
    playQueueIndex,
    togglePlay,
    playNext,
    playPrevious,
    setArabicPlaybackRate,
    setUrduPlaybackRate,
    toggleShuffle,
    cycleRepeatMode,
    setTranslationMode,
    isVerseLiked,
    toggleLikeVerse,
    volume,
    isMuted,
    setVolume,
    toggleMute,
    setVolumeDragging,
  } = usePlayer();

  // Swipe-down to dismiss gesture from top handle/header
  const dragStartYRef = useRef<number | null>(null);
  const dragOffsetYRef = useRef(0);
  const [dragOffsetY, setDragOffsetY] = useState(0);

  // Swipe left/right on artwork to change verses
  const artSwipeRef = useRef<{ x: number; y: number } | null>(null);
  const artOffsetXRef = useRef(0);
  const [artOffsetX, setArtOffsetX] = useState(0);

  const activeQueueItemRef = useRef<HTMLButtonElement | null>(null);

  // Auto-scroll active verse into view when opening Playlist tab
  useEffect(() => {
    if (isNowPlayingOpen && nowPlayingTab === 'queue') {
      const timer = window.setTimeout(() => {
        activeQueueItemRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 40);
      return () => window.clearTimeout(timer);
    }
  }, [isNowPlayingOpen, nowPlayingTab, currentIndex]);

  // Close modal on Escape key
  useEffect(() => {
    if (!isNowPlayingOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setNowPlayingOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isNowPlayingOpen, setNowPlayingOpen]);

  const { theme } = useTheme();
  const isLight = theme === 'light';
  const reduceMotion = useReducedMotion();

  if (!isNowPlayingOpen || !currentTrack) return null;

  const palette = getAlbumPalette(currentTrack.albumNumber);
  const liked = isVerseLiked(currentTrack.verseKey);
  const cycleArabicSpeed = () => setArabicPlaybackRate(nextSpeed(arabicPlaybackRate));
  const cycleUrduSpeed = () => setUrduPlaybackRate(nextSpeed(urduPlaybackRate));

  const handleHeaderTouchStart = (e: React.TouchEvent) => {
    dragStartYRef.current = e.touches[0].clientY;
    dragOffsetYRef.current = 0;
  };

  const handleHeaderTouchMove = (e: React.TouchEvent) => {
    if (dragStartYRef.current === null) return;
    const dy = e.touches[0].clientY - dragStartYRef.current;
    if (dy > 0) {
      const clamped = Math.min(260, dy * 0.85);
      dragOffsetYRef.current = clamped;
      setDragOffsetY(clamped);
    }
  };

  const handleHeaderTouchEnd = () => {
    if (dragOffsetYRef.current > 90) {
      setNowPlayingOpen(false);
    }
    dragOffsetYRef.current = 0;
    setDragOffsetY(0);
    dragStartYRef.current = null;
  };

  const handleHeaderTouchCancel = () => {
    dragOffsetYRef.current = 0;
    setDragOffsetY(0);
    dragStartYRef.current = null;
  };

  const handleArtTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    artSwipeRef.current = { x: t.clientX, y: t.clientY };
    artOffsetXRef.current = 0;
  };

  const handleArtTouchMove = (e: React.TouchEvent) => {
    if (!artSwipeRef.current) return;
    const t = e.touches[0];
    const dx = t.clientX - artSwipeRef.current.x;
    const dy = t.clientY - artSwipeRef.current.y;
    if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      const clamped = Math.max(-90, Math.min(90, dx * 0.6));
      artOffsetXRef.current = clamped;
      setArtOffsetX(clamped);
    }
  };

  const handleArtTouchEnd = () => {
    const offset = artOffsetXRef.current;
    if (offset <= -48) {
      playNext();
    } else if (offset >= 48) {
      playPrevious();
    }
    artOffsetXRef.current = 0;
    setArtOffsetX(0);
    artSwipeRef.current = null;
  };

  const handleArtTouchCancel = () => {
    artOffsetXRef.current = 0;
    setArtOffsetX(0);
    artSwipeRef.current = null;
  };

  const transportGlyph =
    'flex items-center justify-center rounded-full text-label transition active:scale-90 active:bg-fill';
  const toggleGlyph = (on: boolean) =>
    `flex h-11 w-11 items-center justify-center rounded-[10px] transition-[transform,background-color,color] duration-150 active:scale-90 ${
      on ? 'bg-accent/18 text-accent' : 'text-label-2 hover:text-label'
    }`;
  const urduOn = translationMode !== 'off';
  const footnotesOn = translationMode === 'urdu_footnotes';
  const toggleUrdu = () => setTranslationMode(urduOn ? 'off' : 'urdu');
  const toggleFootnotes = () => {
    if (!urduOn) return;
    setTranslationMode(footnotesOn ? 'urdu' : 'urdu_footnotes');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Now Playing"
      className="sheet-surface fixed inset-0 z-50 flex h-[100dvh] flex-col overflow-hidden animate-[sheet-up_420ms_cubic-bezier(0.32,0.72,0,1)]"
      style={{
        transform: `translate3d(0, ${dragOffsetY}px, 0)`,
        transition: dragOffsetY === 0 ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
      }}
    >
      {/* Artwork-tinted atmospheric backdrop adapted cleanly for both dark and light modes */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        {[
          { c: palette.via, x: ['-20%', '25%', '-10%'], y: ['-25%', '5%', '-15%'], size: '95%', d: 22 },
          { c: palette.from, x: ['40%', '-5%', '30%'], y: ['30%', '55%', '20%'], size: '85%', d: 27 },
          { c: palette.accent, x: ['10%', '50%', '0%'], y: ['70%', '40%', '85%'], size: '60%', d: 31 },
        ].map((b, i) => (
          <motion.div
            key={i}
            className="absolute left-0 top-0 aspect-square rounded-full will-change-transform"
            style={{
              width: b.size,
              background: `radial-gradient(closest-side, ${b.c}, transparent)`,
              opacity: isLight ? (i === 2 ? 0.16 : 0.24) : i === 2 ? 0.35 : 0.65,
            }}
            animate={reduceMotion ? undefined : { x: b.x, y: b.y, scale: [1, 1.14, 0.96] }}
            transition={
              reduceMotion
                ? undefined
                : { duration: isPlaying ? b.d : b.d * 2.2, repeat: Infinity, repeatType: 'mirror', ease: 'easeInOut' }
            }
          />
        ))}
        <div
          className="absolute inset-0"
          style={{
            background: isLight
              ? 'radial-gradient(120% 80% at 50% 100%, rgba(245,247,251,0.92), rgba(245,247,251,0.62))'
              : 'radial-gradient(120% 80% at 50% 100%, rgba(0,0,0,0.85), rgba(0,0,0,0.35))',
          }}
        />
      </div>

      {/* Grabber + header (swipe down anywhere here to dismiss) */}
      <div
        onTouchStart={handleHeaderTouchStart}
        onTouchMove={handleHeaderTouchMove}
        onTouchEnd={handleHeaderTouchEnd}
        onTouchCancel={handleHeaderTouchCancel}
        className="relative z-10 shrink-0 pt-safe select-none"
      >
        <div className="flex justify-center pt-2 pb-1">
          <div className="h-[5px] w-9 rounded-full bg-label-3" />
        </div>

        <header className="grid grid-cols-[auto_1fr_auto] items-center gap-2 px-3 sm:px-6 pb-2">
          <button
            type="button"
            onClick={() => setNowPlayingOpen(false)}
            aria-label="Close Now Playing"
            className="liquid flex h-11 w-11 items-center justify-center rounded-full text-label active:scale-90 transition"
          >
            <ChevronDown className="h-6 w-6" />
          </button>

          <button
            type="button"
            onClick={() => {
              setNowPlayingOpen(false);
              onOpenAlbum(currentTrack.albumSlug);
            }}
            className="min-w-0 px-2 text-center"
          >
            <div className="text-[12px] font-medium uppercase tracking-wide text-label-2">
              Playing from Chapter {currentTrack.albumNumber}
            </div>
            <div className="truncate text-[15px] font-semibold text-label">{currentTrack.albumName}</div>
          </button>

          <button
            type="button"
            onClick={() => setNowPlayingTab(nowPlayingTab === 'lyrics' ? 'artwork' : 'lyrics')}
            aria-label="Toggle synced Arabic lyrics"
            className={`glass-nav-action flex h-11 w-11 items-center justify-center rounded-full active:scale-90 transition ${
              nowPlayingTab === 'lyrics' ? 'text-accent' : 'text-label'
            }`}
          >
            <BookOpenText className="h-5 w-5" />
          </button>
        </header>

        {/* Segmented control (GPU transform pill, replaces WebGL GlassTabs) */}
        <div className="flex justify-center px-4 pb-2">
          <SegmentedTabs
            aria-label="Now Playing view"
            size="lg"
            value={nowPlayingTab}
            onValueChange={(v) => setNowPlayingTab(v)}
            options={[
              { value: 'artwork', label: 'Player' },
              { value: 'lyrics', label: 'Arabic' },
              { value: 'queue', label: 'Playlist' },
            ]}
            className="w-full max-w-xs"
          />
        </div>
      </div>

      {/* Main content */}
      <div
        className={`relative z-10 mx-auto flex min-h-0 w-full flex-1 flex-col gap-3 [@media(max-height:700px)]:gap-2 px-5 sm:px-6 pt-1 pb-[calc(clamp(1rem,3dvh,2rem)+env(safe-area-inset-bottom,0px))] sm:pb-8 ${
          nowPlayingTab === 'lyrics' ? 'max-w-2xl' : 'max-w-lg'
        }`}
      >
        {nowPlayingTab === 'lyrics' && (
          <div className="surface-card flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl">
            <SyncedLyrics compact />
          </div>
        )}

        {nowPlayingTab === 'queue' && (
          <div className="surface-card flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl">
            <div className="flex items-center justify-between border-b-[0.5px] border-separator px-4 py-2.5">
              <span className="truncate text-[15px] font-semibold text-label">
                {currentTrack.albumName} · {queue.length} Verses
              </span>
              <button
                type="button"
                onClick={() => setNowPlayingTab('artwork')}
                className="flex h-11 shrink-0 items-center px-2 text-[15px] font-semibold text-accent active:opacity-60"
              >
                Done
              </button>
            </div>
            <div className="flex-1 overflow-y-auto overscroll-contain">
              {queue.map((item, idx) => {
                const active = idx === currentIndex;
                return (
                  <button
                    key={item.id}
                    ref={active ? activeQueueItemRef : undefined}
                    type="button"
                    onClick={() => playQueueIndex(idx)}
                    className="verse-row-cv group flex w-full items-center gap-3 pl-3 text-left transition active:bg-fill"
                  >
                    <span className="flex w-7 shrink-0 justify-center text-[15px] tabular-nums text-label-2">
                      {active ? <EqualizerBars playing={isPlaying} className="h-3.5 w-3.5" /> : item.ayah}
                    </span>
                    <div className="flex min-w-0 flex-1 items-center gap-3 border-b-[0.5px] border-separator py-2.5 pr-4 group-last:border-b-0">
                      <div className="min-w-0 flex-1">
                        <div className={`truncate text-[15px] ${active ? 'font-semibold text-accent' : 'text-label'}`}>
                          {item.title}
                        </div>
                        <div dir="rtl" className="truncate text-right font-arabic text-[15px] text-label-2">
                          {item.arabicText}
                        </div>
                      </div>
                      <span className="shrink-0 text-[13px] tabular-nums text-label-2">
                        {item.durationFormatted}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {nowPlayingTab === 'artwork' && (
          <div className="flex min-h-0 flex-1 flex-col gap-3">
            {/* Artwork slot shrinks automatically on shorter phones */}
            <div className="flex min-h-0 flex-1 items-center justify-center py-1">
              <div
                onTouchStart={handleArtTouchStart}
                onTouchMove={handleArtTouchMove}
                onTouchEnd={handleArtTouchEnd}
                onTouchCancel={handleArtTouchCancel}
                className="aspect-square h-full touch-pan-y"
                style={{
                  maxHeight: 'min(320px, 82vw)',
                  maxWidth: 'min(320px, 82vw)',
                  transform: `translate3d(${artOffsetX}px, 0, 0)`,
                  transition:
                    artOffsetX === 0 ? 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
                }}
              >
                {/* Apple Music's signature: artwork springs back to full size on play, settles smaller on pause */}
                <motion.div
                  className="h-full w-full"
                  animate={{ scale: isPlaying ? 1 : 0.82 }}
                  transition={{ type: 'spring', stiffness: 220, damping: 16, mass: 0.9 }}
                >
                  <AnimatePresence mode="popLayout" initial={false}>
                    <motion.div
                      key={currentTrack.albumNumber}
                      className="h-full w-full"
                      initial={{ opacity: 0, scale: 0.92 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 1.04 }}
                      transition={{ type: 'spring', stiffness: 260, damping: 26 }}
                    >
                      <AlbumArtwork
                        number={currentTrack.albumNumber}
                        name={currentTrack.albumName}
                        arabicName={currentTrack.albumArabicName}
                        size="xl"
                        className="h-full w-full rounded-[14px] shadow-[0_30px_60px_-18px_rgba(0,0,0,0.85)]"
                      />
                    </motion.div>
                  </AnimatePresence>
                </motion.div>
              </div>
            </div>

            {/* Live synced Arabic preview */}
            {currentTrack.arabicText && (
              <button
                type="button"
                onClick={() => setNowPlayingTab('lyrics')}
                className="liquid shrink-0 w-full rounded-2xl px-4 py-2.5 text-right transition active:scale-[0.99]"
              >
                <div className="mb-0.5 flex items-center justify-between text-left">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-label-2">
                    {playbackStage === 'footnote'
                      ? 'Urdu Footnote'
                      : playbackStage === 'urdu'
                        ? 'Urdu Translation'
                        : 'Live Arabic'}{' '}
                    · {currentTrack.verseKey}
                  </span>
                  <span className="text-[11px] text-label-2">Tap to expand</span>
                </div>
                <div dir="rtl" className="line-clamp-2 text-[clamp(1rem,4.2vw,1.25rem)] leading-relaxed">
                  <LiveActiveArabicVerse
                    text={currentTrack.arabicText}
                    segments={currentTrack.segments}
                    fallbackDurationSec={currentTrack.durationSeconds}
                    isPlaying={isPlaying}
                    playbackStage={playbackStage}
                  />
                </div>
              </button>
            )}
          </div>
        )}

        {/* Controls (flat, on the sheet itself) */}
        <div className="shrink-0 space-y-2.5 [@media(max-height:700px)]:space-y-1.5">
          {audioError && (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
              <span className="min-w-0 flex-1 leading-snug">{audioError}</span>
              <div className="flex shrink-0 items-center gap-1.5">
                {translationMode !== 'off' && (
                  <button
                    type="button"
                    onClick={() => setTranslationMode('off')}
                    className="h-9 rounded-lg bg-red-600 px-2.5 text-[11px] font-bold text-white active:scale-95 transition"
                  >
                    Arabic Only
                  </button>
                )}
                <button
                  type="button"
                  onClick={clearAudioError}
                  aria-label="Dismiss audio error"
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-red-600 active:scale-95 transition"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* Title / subtitle + Urdu + Like */}
          {nowPlayingTab !== 'lyrics' && (
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.h2
                    key={currentTrack.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ type: 'spring', stiffness: 400, damping: 32 }}
                    className="truncate text-[20px] font-semibold tracking-[-0.01em] leading-tight text-label"
                  >
                    {currentTrack.albumName} · {currentTrack.title}
                  </motion.h2>
                </AnimatePresence>
                <div className="mt-0.5 flex items-center gap-1.5 truncate text-[17px] leading-tight text-label-2">
                  {playbackStage === 'footnote' ? (
                    <span className="truncate">
                      <span className="text-[13px] font-semibold uppercase tracking-wide text-accent">Footnote</span> · Tafseer-e-Sagheer
                    </span>
                  ) : playbackStage === 'urdu' ? (
                    <span className="truncate">
                      <span className="text-[13px] font-semibold uppercase tracking-wide">Urdu</span> · Tafseer-e-Sagheer
                    </span>
                  ) : (
                    <span className="truncate">Mishary Rashid Alafasy</span>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => toggleLikeVerse(currentTrack)}
                aria-label={liked ? 'Remove verse from liked' : 'Like verse'}
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-fill active:scale-90 transition ${
                  liked ? 'text-accent' : 'text-label'
                }`}
              >
                <Heart className={`h-5 w-5 ${liked ? 'fill-current' : ''}`} />
              </button>
            </div>
          )}

          {/* Thin scrubber */}
          <Scrubber variant="modal" fallbackDuration={currentTrack.durationSeconds} />

          {/* Large plain transport glyphs */}
          <div className="flex items-center justify-between px-1 pt-0.5">
            <button type="button" onClick={toggleShuffle} aria-label="Toggle shuffle" aria-pressed={shuffle} className={toggleGlyph(shuffle)}>
              <Shuffle className="h-5 w-5" strokeWidth={2.4} />
            </button>

            <button type="button" onClick={playPrevious} aria-label="Previous verse" className={`${transportGlyph} h-16 w-16`}>
              <SkipBack className="h-9 w-9 fill-current" />
            </button>

            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="flex h-[76px] w-[76px] items-center justify-center rounded-full bg-accent text-white shadow-[0_10px_28px_-8px_rgba(10,132,255,0.65)] transition-[transform,filter] duration-150 hover:brightness-110 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
            >
              {isBuffering ? (
                <Loader2 className="h-9 w-9 animate-spin" />
              ) : isPlaying ? (
                <Pause className="h-10 w-10 fill-current" strokeWidth={0} />
              ) : (
                <Play className="ml-1 h-10 w-10 fill-current" strokeWidth={0} />
              )}
            </button>

            <button type="button" onClick={playNext} aria-label="Next verse" className={`${transportGlyph} h-16 w-16`}>
              <SkipForward className="h-9 w-9 fill-current" />
            </button>

            <button
              type="button"
              onClick={cycleRepeatMode}
              aria-label={`Repeat mode: ${repeatMode}`}
              className={toggleGlyph(repeatMode !== 'off')}
            >
              {repeatMode === 'verse' ? (
                <Repeat1 className="h-5 w-5" strokeWidth={2.4} />
              ) : (
                <Repeat className="h-5 w-5" strokeWidth={2.4} />
              )}
            </button>
          </div>

          {/* Volume */}
          <div className="flex items-center gap-2.5 px-1 [@media(max-height:700px)]:hidden">
            <button
              type="button"
              onClick={toggleMute}
              aria-label={isMuted || volume === 0 ? 'Unmute' : 'Mute'}
              className="flex h-11 w-7 shrink-0 items-center justify-center rounded-full text-label-2 hover:text-label active:scale-90 transition"
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="h-4 w-4" />
              ) : (
                <Volume1 className="h-4 w-4" />
              )}
            </button>
            <div className="relative flex h-11 flex-1 items-center">
              <div className="pointer-events-none absolute inset-x-0 h-1.5 overflow-hidden rounded-full bg-fill-2">
                <div className="h-full rounded-full bg-accent" style={{ width: `${(isMuted ? 0 : volume) * 100}%` }} />
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={isMuted ? 0 : volume}
                onPointerDown={() => setVolumeDragging(true)}
                onPointerUp={() => setVolumeDragging(false)}
                onPointerCancel={() => setVolumeDragging(false)}
                onTouchStart={() => setVolumeDragging(true)}
                onTouchEnd={() => setVolumeDragging(false)}
                onTouchCancel={() => setVolumeDragging(false)}
                onBlur={() => setVolumeDragging(false)}
                onChange={(e) => setVolume(parseFloat(e.target.value))}
                aria-label="Volume"
                aria-valuetext={`${Math.round((isMuted ? 0 : volume) * 100)}%`}
                className="audio-slider touch-pan-x relative z-10 h-11 w-full"
              />
            </div>
            <button
              type="button"
              onClick={() => setVolume(1)}
              aria-label="Maximum volume"
              className="flex h-11 w-7 shrink-0 items-center justify-center rounded-full text-label-2 hover:text-label active:scale-90 transition"
            >
              <Volume2 className="h-4 w-4" />
            </button>
          </div>

          {/* Bottom toolbar: optically inset speed buttons + compact centered [Urdu] [Footnotes] pair */}
          <div className="mx-auto flex w-full max-w-[336px] sm:max-w-[360px] items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={cycleArabicSpeed}
              aria-label={`Arabic playback speed ${arabicPlaybackRate}x. Tap to change`}
              title="Tap to change Arabic recitation speed"
              className={`flex h-[44px] min-w-[54px] shrink-0 flex-col items-center justify-center gap-[2px] rounded-2xl border leading-none tabular-nums transition-[transform,background-color,color,border-color] duration-150 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                arabicPlaybackRate !== 1
                  ? 'border-accent/25 bg-accent/18 text-accent'
                  : 'border-separator/50 bg-fill/45 text-label-2 hover:bg-fill hover:text-label'
              }`}
            >
              <span className="text-[13.5px] font-semibold">{arabicPlaybackRate}×</span>
              <span className="text-[9px] font-semibold uppercase tracking-wide opacity-80">Arabic</span>
            </button>

            <div className="flex items-center justify-center gap-2 sm:gap-2.5">
              <button
                type="button"
                onClick={toggleUrdu}
                aria-pressed={urduOn}
                aria-label={urduOn ? 'Turn off Urdu translation' : 'Turn on Urdu translation'}
                title={urduOn ? 'Urdu translation ON — tap to turn off' : 'Urdu translation OFF — tap to turn on'}
                className={`relative flex h-[40px] sm:h-[42px] min-w-[70px] shrink-0 items-center justify-center rounded-full px-4 text-[13px] font-semibold whitespace-nowrap transition-[transform,background-color,color,border-color,box-shadow] duration-150 after:absolute after:-inset-y-[2px] after:inset-x-0 after:content-[''] active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                  urduOn
                    ? 'bg-accent text-white shadow-[0_6px_16px_-6px_rgba(10,132,255,0.55)]'
                    : 'border border-separator bg-fill text-label hover:bg-fill-2'
                }`}
              >
                Urdu
              </button>

              <button
                type="button"
                onClick={toggleFootnotes}
                disabled={!urduOn}
                aria-pressed={footnotesOn}
                aria-disabled={!urduOn}
                aria-label={
                  !urduOn
                    ? 'Footnotes (turn on Urdu first)'
                    : footnotesOn
                      ? 'Turn off Urdu footnotes'
                      : 'Turn on Urdu footnotes'
                }
                title={
                  !urduOn
                    ? 'Turn on Urdu first to enable footnotes'
                    : footnotesOn
                      ? 'Footnotes ON — tap to turn off'
                      : 'Footnotes OFF — tap to turn on'
                }
                className={`relative flex h-[40px] sm:h-[42px] min-w-[96px] shrink-0 items-center justify-center rounded-full px-4 text-[13px] font-semibold whitespace-nowrap transition-[transform,background-color,color,border-color,box-shadow,opacity] duration-150 after:absolute after:-inset-y-[2px] after:inset-x-0 after:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                  !urduOn
                    ? 'cursor-not-allowed border border-separator/60 bg-fill/50 text-label-2 opacity-40'
                    : footnotesOn
                      ? 'bg-accent text-white shadow-[0_6px_16px_-6px_rgba(10,132,255,0.55)] active:scale-[0.96]'
                      : 'border border-separator bg-fill text-label hover:bg-fill-2 active:scale-[0.96]'
                }`}
              >
                Footnotes
              </button>
            </div>

            <button
              type="button"
              onClick={cycleUrduSpeed}
              aria-label={`Urdu and footnotes playback speed ${urduPlaybackRate}x. Tap to change`}
              title="Tap to change Urdu translation and footnotes speed"
              className={`flex h-[44px] min-w-[54px] shrink-0 flex-col items-center justify-center gap-[2px] rounded-2xl border leading-none tabular-nums transition-[transform,background-color,color,border-color,opacity] duration-150 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                urduPlaybackRate !== 1
                  ? 'border-accent/25 bg-accent/18 text-accent'
                  : 'border-separator/50 bg-fill/45 text-label-2 hover:bg-fill hover:text-label'
              } ${urduOn ? '' : 'opacity-45'}`}
            >
              <span className="text-[13.5px] font-semibold">{urduPlaybackRate}×</span>
              <span className="text-[9px] font-semibold uppercase tracking-wide opacity-80">Urdu</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
