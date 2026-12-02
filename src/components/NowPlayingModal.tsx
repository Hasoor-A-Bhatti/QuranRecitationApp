import {
  BookOpenText,
  ChevronDown,
  Disc3,
  Heart,
  Languages,
  ListMusic,
  Loader2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { usePlayer } from '../context/PlayerContext';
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
    toggleTranslationMode,
    isVerseLiked,
    toggleLikeVerse,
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

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Now Playing"
      className="fixed inset-0 z-50 flex h-[100dvh] flex-col overflow-hidden bg-[#eef2f7] text-slate-900"
      style={{
        transform: `translate3d(0, ${dragOffsetY}px, 0)`,
        transition: dragOffsetY === 0 ? 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
        backgroundImage: `linear-gradient(165deg, ${palette.ambient} 0%, rgba(238, 242, 247, 0.78) 52%, #eef2f7 100%)`,
      }}
    >
      {/* Rich luminous aurora mesh behind frosted Liquid Glass surfaces */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <div
          className="absolute -top-24 left-1/2 -translate-x-1/2 h-96 w-96 rounded-full blur-[110px] opacity-40"
          style={{ backgroundColor: palette.via }}
        />
        <div
          className="absolute bottom-16 -right-24 h-80 w-80 rounded-full blur-[120px] opacity-30"
          style={{ backgroundColor: palette.accent }}
        />
        <div
          className="absolute top-1/2 -left-24 h-72 w-72 rounded-full blur-[125px] opacity-25"
          style={{ backgroundColor: palette.from }}
        />
      </div>

      {/* Top Drag Handle + Header (Swipe down anywhere here to dismiss) */}
      <div
        onTouchStart={handleHeaderTouchStart}
        onTouchMove={handleHeaderTouchMove}
        onTouchEnd={handleHeaderTouchEnd}
        onTouchCancel={handleHeaderTouchCancel}
        className="relative z-10 shrink-0 pt-safe select-none"
      >
        <div className="flex justify-center pt-2.5 pb-1">
          <div className="h-1.5 w-12 rounded-full bg-slate-900/20" />
        </div>

        <header className="flex items-center justify-between px-4 sm:px-6 pt-1 pb-2.5">
          <button
            type="button"
            onClick={() => setNowPlayingOpen(false)}
            aria-label="Close Now Playing"
            className="glass-pill flex h-12 w-12 items-center justify-center rounded-2xl text-slate-800 ring-1 ring-slate-900/[0.1] hover:bg-white active:scale-95 transition"
          >
            <ChevronDown className="h-6 w-6" />
          </button>

          <button
            type="button"
            onClick={() => {
              setNowPlayingOpen(false);
              onOpenAlbum(currentTrack.albumSlug);
            }}
            className="min-w-0 px-3 text-center group"
          >
            <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-slate-500">
              Chapter {currentTrack.albumNumber}
            </div>
            <div className="truncate text-base font-extrabold text-slate-900 group-hover:underline">
              {currentTrack.albumName}
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              setNowPlayingTab(nowPlayingTab === 'lyrics' ? 'artwork' : 'lyrics')
            }
            aria-label="Toggle synced Arabic lyrics"
            className={`flex h-12 w-12 items-center justify-center rounded-2xl ring-1 active:scale-95 transition ${
              nowPlayingTab === 'lyrics'
                ? 'bg-slate-900 text-white ring-slate-900 shadow-lg shadow-slate-900/20'
                : 'glass-pill text-slate-800 ring-slate-900/[0.1] hover:bg-white'
            }`}
          >
            <BookOpenText className="h-5 w-5" />
          </button>
        </header>

        {/* Frosted Glass Segmented Mode Switcher */}
        <div className="flex justify-center pb-2">
          <div className="glass-pill inline-flex items-center gap-1 rounded-2xl p-1 ring-1 ring-slate-900/[0.08]">
            {(
              [
                { id: 'artwork', label: 'Player', icon: Disc3 },
                { id: 'lyrics', label: 'Arabic', icon: BookOpenText },
                { id: 'queue', label: 'Playlist', icon: ListMusic },
              ] as const
            ).map(({ id, label, icon: Icon }) => {
              const active = nowPlayingTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setNowPlayingTab(id)}
                  className={`inline-flex h-10 items-center gap-1.5 rounded-xl px-3 sm:px-4 text-xs sm:text-sm font-bold transition ${
                    active
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main Content Area: guaranteed flex gap between upper card (lyrics/queue/artwork) and bottom controls */}
      <div
        className={`relative z-10 mx-auto flex min-h-0 w-full flex-1 flex-col gap-3 sm:gap-4 [@media(max-height:700px)]:gap-2.5 px-4 sm:px-6 pt-1 pb-[calc(clamp(1.75rem,4.5dvh,3.25rem)+env(safe-area-inset-bottom,0px))] [@media(max-height:700px)]:pb-[calc(1rem+env(safe-area-inset-bottom,0px))] sm:pb-8 ${
          nowPlayingTab === 'lyrics' ? 'max-w-2xl' : 'max-w-lg'
        }`}
      >
        {nowPlayingTab === 'lyrics' && (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-3xl glass-panel ring-1 ring-slate-900/[0.08]">
            <SyncedLyrics compact />
          </div>
        )}

        {nowPlayingTab === 'queue' && (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-3xl glass-panel ring-1 ring-slate-900/[0.08]">
            <div className="flex items-center justify-between border-b border-slate-900/[0.08] px-4 py-3">
              <span className="truncate text-xs font-bold uppercase tracking-wider text-slate-600">
                {currentTrack.albumName} — {queue.length} Verses
              </span>
              <button
                type="button"
                onClick={() => setNowPlayingTab('artwork')}
                className="flex h-9 shrink-0 items-center rounded-full bg-slate-900/[0.07] px-3.5 text-xs font-bold text-slate-800 hover:bg-slate-900/[0.12] active:scale-95 transition"
              >
                Player
              </button>
            </div>
            <div className="flex-1 overflow-y-auto overscroll-contain p-2 space-y-1">
              {queue.map((item, idx) => {
                const active = idx === currentIndex;
                return (
                  <button
                    key={item.id}
                    ref={active ? activeQueueItemRef : undefined}
                    type="button"
                    onClick={() => playQueueIndex(idx)}
                    className={`verse-row-cv flex w-full items-center justify-between gap-3 rounded-2xl px-3.5 py-3 text-left transition ${
                      active
                        ? 'bg-emerald-600/[0.12] text-emerald-700 ring-1 ring-emerald-600/30'
                        : 'hover:bg-white/75 active:bg-white text-slate-900'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="w-7 text-center text-xs font-bold tabular-nums text-slate-500">
                        {active ? (
                          <EqualizerBars playing={isPlaying} className="h-3.5 w-3.5 mx-auto" />
                        ) : (
                          item.ayah
                        )}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold">{item.title}</div>
                        <div
                          dir="rtl"
                          className="truncate font-arabic text-sm text-slate-600"
                        >
                          {item.arabicText}
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 text-xs font-semibold tabular-nums text-slate-500">
                      {item.durationFormatted}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {nowPlayingTab === 'artwork' && (
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
            {/* Dynamically sized Artwork Slot: automatically shrinks on shorter phones so it never pushes the lyric card */}
            <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden py-1">
              <div
                onTouchStart={handleArtTouchStart}
                onTouchMove={handleArtTouchMove}
                onTouchEnd={handleArtTouchEnd}
                onTouchCancel={handleArtTouchCancel}
                className="aspect-square h-full touch-pan-y"
                style={{
                  maxHeight: 'min(240px, 58vw)',
                  maxWidth: 'min(240px, 58vw)',
                  transform: `translate3d(${artOffsetX}px, 0, 0) scale(${isPlaying ? 1 : 0.94})`,
                  transition:
                    artOffsetX === 0 ? 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
                }}
              >
                <AlbumArtwork
                  number={currentTrack.albumNumber}
                  name={currentTrack.albumName}
                  arabicName={currentTrack.albumArabicName}
                  size="xl"
                  className="h-full w-full shadow-[0_20px_48px_rgba(15,23,42,0.2)] ring-1 ring-slate-900/10"
                />
              </div>
            </div>

            {/* Live Synced Arabic Preview Card (shrink-0 with guaranteed separation from bottom console) */}
            {currentTrack.arabicText && (
              <button
                type="button"
                onClick={() => setNowPlayingTab('lyrics')}
                className="glass-panel shrink-0 w-full rounded-3xl px-4 py-2.5 sm:py-3 text-right ring-1 ring-slate-900/[0.09] transition hover:bg-white/85 active:scale-[0.99]"
              >
                <div className="mb-1 flex items-center justify-between text-left">
                  <span
                    className={`inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest ${
                      playbackStage === 'urdu' ? 'text-indigo-700' : 'text-emerald-700'
                    }`}
                  >
                    {playbackStage === 'urdu' ? (
                      <>
                        <Languages className="h-3.5 w-3.5" />
                        Urdu Translation • {currentTrack.verseKey}
                      </>
                    ) : (
                      <>
                        <BookOpenText className="h-3.5 w-3.5" />
                        Live Arabic • {currentTrack.verseKey}
                      </>
                    )}
                  </span>
                  <span className="text-[11px] font-semibold text-slate-500">Tap to expand</span>
                </div>
                <div
                  dir="rtl"
                  className="line-clamp-2 text-[clamp(1rem,4.2vw,1.25rem)] leading-relaxed"
                >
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

        {/* Bottom Glass Controls Console (Driving-First Ergonomics) */}
        <div className="glass-panel shrink-0 rounded-3xl p-3.5 sm:p-5 [@media(max-height:700px)]:p-3 ring-1 ring-slate-900/[0.09] space-y-2.5 sm:space-y-3.5 [@media(max-height:700px)]:space-y-2">
          {audioError && (
            <div className="flex items-center justify-between gap-2 rounded-2xl bg-red-50/95 px-3 py-2 text-xs font-semibold text-red-700 ring-1 ring-red-200">
              <span className="min-w-0 flex-1 leading-snug">{audioError}</span>
              <div className="flex shrink-0 items-center gap-1.5">
                {translationMode === 'urdu' && (
                  <button
                    type="button"
                    onClick={() => setTranslationMode('off')}
                    className="h-9 rounded-xl bg-red-600 px-2.5 text-[11px] font-bold text-white hover:bg-red-700 active:scale-95 transition"
                  >
                    Arabic Only
                  </button>
                )}
                <button
                  type="button"
                  onClick={clearAudioError}
                  aria-label="Dismiss audio error"
                  className="flex h-9 w-9 items-center justify-center rounded-xl text-red-600 hover:bg-red-100 active:scale-95 transition"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* Title + Arabic + Urdu Toggle + Large Like Button */}
          {nowPlayingTab !== 'lyrics' && (
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-base min-[390px]:text-lg sm:text-2xl font-extrabold tracking-tight text-slate-900">
                  {currentTrack.albumName} — {currentTrack.title}
                </h2>
                <div className="mt-0.5 flex items-center gap-2 text-xs sm:text-sm text-slate-500">
                  {playbackStage === 'urdu' ? (
                    <span className="inline-flex items-center gap-1 truncate font-semibold text-indigo-700">
                      <Languages className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">Urdu • Tafseer-e-Sagheer</span>
                    </span>
                  ) : (
                    <span className="truncate">Mishary Rashid Alafasy</span>
                  )}
                  <span>•</span>
                  <span dir="rtl" className="shrink-0 font-arabic text-base text-slate-700">
                    {currentTrack.albumArabicName}
                  </span>
                </div>
              </div>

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
                className={`flex h-12 shrink-0 items-center justify-center gap-1.5 rounded-2xl px-3 text-xs font-extrabold ring-1 active:scale-90 transition ${
                  translationMode === 'urdu'
                    ? 'bg-indigo-600/15 text-indigo-700 ring-indigo-600/35'
                    : 'bg-slate-900/[0.06] text-slate-700 ring-slate-900/[0.1] hover:bg-slate-900/[0.12]'
                }`}
              >
                <Languages className="h-4 w-4" />
                <span>Urdu</span>
              </button>

              <button
                type="button"
                onClick={() => toggleLikeVerse(currentTrack)}
                aria-label={liked ? 'Remove verse from liked' : 'Like verse'}
                className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ring-1 active:scale-90 transition ${
                  liked
                    ? 'bg-emerald-600/15 text-emerald-700 ring-emerald-600/35'
                    : 'bg-slate-900/[0.06] text-slate-700 ring-slate-900/[0.1] hover:bg-slate-900/[0.12]'
                }`}
              >
                <Heart className={`h-5 w-5 ${liked ? 'fill-current' : ''}`} />
              </button>
            </div>
          )}

          {/* 1. Scrubber Line */}
          <Scrubber variant="modal" fallbackDuration={currentTrack.durationSeconds} />

          {/* 2. Action Bar Directly Underneath Scrubber and Above Play Button (Arabic Speed, Urdu Speed, Ayah, Verse) */}
          <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={cycleArabicSpeed}
              aria-label={`Arabic playback speed ${arabicPlaybackRate}x. Tap to change`}
              className={`flex h-12 flex-col items-center justify-center rounded-2xl px-1.5 leading-none gap-0.5 tabular-nums whitespace-nowrap active:scale-95 transition ${
                arabicPlaybackRate !== 1
                  ? 'bg-emerald-500/18 text-emerald-800 border border-emerald-500/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]'
                  : 'glass-control text-slate-900'
              }`}
            >
              <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                Arabic
              </span>
              <span className="text-xs sm:text-sm font-extrabold">{arabicPlaybackRate}x</span>
            </button>

            <button
              type="button"
              onClick={cycleUrduSpeed}
              aria-label={`Urdu playback speed ${urduPlaybackRate}x. Tap to change`}
              className={`flex h-12 flex-col items-center justify-center rounded-2xl px-1.5 leading-none gap-0.5 tabular-nums whitespace-nowrap active:scale-95 transition ${
                urduPlaybackRate !== 1
                  ? 'bg-indigo-500/18 text-indigo-800 border border-indigo-500/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]'
                  : 'glass-control text-slate-900'
              } ${translationMode === 'off' ? 'opacity-55' : ''}`}
            >
              <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-indigo-700">
                Urdu
              </span>
              <span className="text-xs sm:text-sm font-extrabold">{urduPlaybackRate}x</span>
            </button>

            <button
              type="button"
              onClick={() => setNowPlayingTab('lyrics')}
              className="glass-control flex h-12 flex-col items-center justify-center rounded-2xl px-1.5 leading-none gap-0.5 text-slate-800 tabular-nums whitespace-nowrap active:scale-95 transition"
            >
              <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Ayah
              </span>
              <span className="text-xs sm:text-sm font-extrabold">{currentTrack.verseKey}</span>
            </button>

            <button
              type="button"
              onClick={() => setNowPlayingTab('queue')}
              className="glass-control flex h-12 flex-col items-center justify-center rounded-2xl px-1.5 leading-none gap-0.5 text-slate-800 tabular-nums whitespace-nowrap active:scale-95 transition"
            >
              <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Verse
              </span>
              <span className="text-xs sm:text-sm font-extrabold">
                {currentIndex + 1}/{queue.length}
              </span>
            </button>
          </div>

          {/* 3. Extra-Large Driving-Safe Transport Controls */}
          <div className="flex items-center justify-between gap-1 sm:gap-2 pt-1">
            <button
              type="button"
              onClick={toggleShuffle}
              aria-label="Toggle shuffle"
              className={`flex h-11 w-11 min-[390px]:h-12 min-[390px]:w-12 items-center justify-center rounded-2xl active:scale-90 transition ${
                shuffle
                  ? 'bg-emerald-500/18 text-emerald-700 border border-emerald-500/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]'
                  : 'glass-control text-slate-600 hover:text-slate-900'
              }`}
            >
              <Shuffle className="h-5 w-5" />
            </button>

            <button
              type="button"
              onClick={playPrevious}
              aria-label="Previous verse"
              className="glass-control flex h-12 w-12 min-[390px]:h-14 min-[390px]:w-14 items-center justify-center rounded-2xl text-slate-900 active:scale-90 transition"
            >
              <SkipBack className="h-6 w-6 min-[390px]:h-7 min-[390px]:w-7 fill-current" />
            </button>

            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="flex h-16 w-16 min-[390px]:h-19 min-[390px]:w-19 sm:h-20 sm:w-20 items-center justify-center rounded-full bg-slate-900 text-white shadow-[0_12px_30px_rgba(15,23,42,0.3)] hover:bg-slate-800 active:scale-95 transition"
            >
              {isBuffering ? (
                <Loader2 className="h-7 w-7 min-[390px]:h-8 min-[390px]:w-8 animate-spin" />
              ) : isPlaying ? (
                <Pause className="h-8 w-8 min-[390px]:h-9 min-[390px]:w-9 fill-current" />
              ) : (
                <Play className="h-8 w-8 min-[390px]:h-9 min-[390px]:w-9 fill-current ml-1" />
              )}
            </button>

            <button
              type="button"
              onClick={playNext}
              aria-label="Next verse"
              className="glass-control flex h-12 w-12 min-[390px]:h-14 min-[390px]:w-14 items-center justify-center rounded-2xl text-slate-900 active:scale-90 transition"
            >
              <SkipForward className="h-6 w-6 min-[390px]:h-7 min-[390px]:w-7 fill-current" />
            </button>

            <button
              type="button"
              onClick={cycleRepeatMode}
              aria-label={`Repeat mode: ${repeatMode}`}
              className={`flex h-11 w-11 min-[390px]:h-12 min-[390px]:w-12 items-center justify-center rounded-2xl active:scale-90 transition ${
                repeatMode !== 'off'
                  ? 'bg-emerald-500/18 text-emerald-700 border border-emerald-500/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]'
                  : 'glass-control text-slate-600 hover:text-slate-900'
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
      </div>
    </div>
  );
}
