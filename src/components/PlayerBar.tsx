import {
  BookOpenText,
  Heart,
  Languages,
  ListMusic,
  Loader2,
  Maximize2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { usePlayer } from '../context/PlayerContext';
import { PLAYBACK_SPEED_STEPS } from '../types/quran';
import { getAlbumPalette } from '../utils/artwork';
import { AlbumArtwork } from './AlbumArtwork';
import { MiniProgressBar, Scrubber } from './Scrubber';

interface PlayerBarProps {
  onOpenAlbum: (slug: string) => void;
  viewingAlbumSlug?: string | null;
}

function nextSpeed(current: number): number {
  const idx = PLAYBACK_SPEED_STEPS.findIndex((s) => s === current);
  return PLAYBACK_SPEED_STEPS[(idx + 1) % PLAYBACK_SPEED_STEPS.length];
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
    setArabicPlaybackRate,
    setUrduPlaybackRate,
    toggleShuffle,
    cycleRepeatMode,
    toggleTranslationMode,
    isVerseLiked,
    toggleLikeVerse,
  } = usePlayer();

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

  const cycleArabicSpeed = () => setArabicPlaybackRate(nextSpeed(arabicPlaybackRate));
  const cycleUrduSpeed = () => setUrduPlaybackRate(nextSpeed(urduPlaybackRate));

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

            {/* Bottom Row: Symmetrical Driving Controls (AR Speed, Prev, Big Play/Pause, Next, UR Speed) */}
            <div className="flex items-center justify-between gap-1.5 min-[390px]:gap-2 pt-0.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  cycleArabicSpeed();
                }}
                aria-label={`Arabic playback speed ${arabicPlaybackRate}x. Tap to change`}
                className={`flex h-11 min-[390px]:h-12 min-w-[3.4rem] min-[390px]:min-w-[3.85rem] shrink-0 items-center justify-center gap-1 rounded-2xl px-2 text-xs font-extrabold tabular-nums whitespace-nowrap ring-1 active:scale-95 transition ${
                  arabicPlaybackRate !== 1
                    ? 'bg-emerald-600/15 text-emerald-700 ring-emerald-600/35'
                    : 'bg-slate-900/[0.06] text-slate-900 ring-slate-900/[0.1]'
                }`}
              >
                <span className="text-[10px] font-extrabold text-emerald-700">AR</span>
                <span>{arabicPlaybackRate}x</span>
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
                  cycleUrduSpeed();
                }}
                aria-label={`Urdu playback speed ${urduPlaybackRate}x. Tap to change`}
                className={`flex h-11 min-[390px]:h-12 min-w-[3.4rem] min-[390px]:min-w-[3.85rem] shrink-0 items-center justify-center gap-1 rounded-2xl px-2 text-xs font-extrabold tabular-nums whitespace-nowrap ring-1 active:scale-95 transition ${
                  urduPlaybackRate !== 1
                    ? 'bg-indigo-600/15 text-indigo-700 ring-indigo-600/35'
                    : 'bg-slate-900/[0.06] text-slate-900 ring-slate-900/[0.1]'
                } ${translationMode === 'off' ? 'opacity-55' : ''}`}
              >
                <span className="text-[10px] font-extrabold text-indigo-700">UR</span>
                <span>{urduPlaybackRate}x</span>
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

          {/* 2. Speed (AR & UR) + Ayah + Reference Pills Directly Underneath Scrubber and Above Play Button */}
          <div className="flex w-full items-center justify-center gap-1.5 xl:gap-2.5">
            <button
              type="button"
              onClick={cycleArabicSpeed}
              title="Arabic recitation speed (0.75x – 2.5x)"
              aria-label={`Arabic playback speed ${arabicPlaybackRate}x. Click to cycle`}
              className={`flex h-9 shrink-0 items-center justify-center gap-1 rounded-full px-2.5 xl:px-3.5 text-xs font-extrabold tabular-nums whitespace-nowrap ring-1 transition active:scale-95 ${
                arabicPlaybackRate !== 1
                  ? 'bg-emerald-600/15 text-emerald-700 ring-emerald-600/35'
                  : 'bg-slate-900/[0.06] text-slate-900 ring-slate-900/[0.1] hover:bg-slate-900/[0.1]'
              }`}
            >
              <span className="text-[10px] font-extrabold text-emerald-700">AR</span>
              <span>{arabicPlaybackRate}x</span>
            </button>

            <button
              type="button"
              onClick={cycleUrduSpeed}
              title="Urdu translation speed (0.75x – 2.5x)"
              aria-label={`Urdu playback speed ${urduPlaybackRate}x. Click to cycle`}
              className={`flex h-9 shrink-0 items-center justify-center gap-1 rounded-full px-2.5 xl:px-3.5 text-xs font-extrabold tabular-nums whitespace-nowrap ring-1 transition active:scale-95 ${
                urduPlaybackRate !== 1
                  ? 'bg-indigo-600/15 text-indigo-700 ring-indigo-600/35'
                  : 'bg-slate-900/[0.06] text-slate-900 ring-slate-900/[0.1] hover:bg-slate-900/[0.1]'
              } ${translationMode === 'off' ? 'opacity-55' : ''}`}
            >
              <span className="text-[10px] font-extrabold text-indigo-700">UR</span>
              <span>{urduPlaybackRate}x</span>
            </button>

            <span className="flex h-9 shrink-0 items-center justify-center rounded-full bg-slate-900/[0.05] px-2.5 xl:px-3.5 text-xs font-bold tabular-nums whitespace-nowrap text-slate-800 ring-1 ring-slate-900/[0.1]">
              Ayah {currentTrack ? currentTrack.verseKey : '—'}
            </span>

            <span className="flex h-9 shrink-0 items-center justify-center rounded-full bg-slate-900/[0.05] px-2.5 xl:px-3.5 text-xs font-bold tabular-nums whitespace-nowrap text-slate-600 ring-1 ring-slate-900/[0.1]">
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
    </>
  );
}
