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
import { AnimatePresence, motion } from 'motion/react';
import { usePlaybackTime, usePlayer } from '../context/PlayerContext';
import { PLAYBACK_SPEED_STEPS } from '../types/quran';
import { AlbumArtwork } from './AlbumArtwork';
import { AudioModePicker } from './AudioModeControl';
import { MOBILE_DOCK_BOTTOM } from './MobileNav';
import { Scrubber } from './Scrubber';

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
    setVolumeDragging,
    setArabicPlaybackRate,
    setUrduPlaybackRate,
    toggleShuffle,
    cycleRepeatMode,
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
      {/* MOBILE FLOATING GLASS MINI PLAYER (iOS 26 Apple Music capsule above the tab bar) */}
      <AnimatePresence>
      {currentTrack && (
        <motion.div
          key="mini-player"
          initial={{ y: 90, opacity: 0, scale: 0.92 }}
          animate={{ y: 0, opacity: 1, scale: 1 }}
          exit={{ y: 90, opacity: 0, scale: 0.92 }}
          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
          className="lg:hidden fixed inset-x-4 z-30 mx-auto max-w-[420px]"
          style={{ bottom: `calc(${MOBILE_DOCK_BOTTOM} + 70px)` }}
        >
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
            aria-label="Open Now Playing"
            className="glass-nav-shell touch-pan-y relative flex h-[58px] items-center gap-3 overflow-hidden rounded-full cursor-pointer pl-2.5 pr-1.5 active:scale-[0.985] transition-transform"
            style={{
              transform: `translate3d(${swipeOffsetX}px, 0, 0)`,
              transition: swipeOffsetX === 0 ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
            }}
          >
            <motion.div
              className="relative shrink-0"
              animate={{ scale: isPlaying ? 1 : 0.86 }}
              transition={{ type: 'spring', stiffness: 300, damping: 18 }}
            >
              <AlbumArtwork
                number={currentTrack.albumNumber}
                name={currentTrack.albumName}
                arabicName={currentTrack.albumArabicName}
                size="xs"
                className="relative h-[40px] w-[40px] rounded-[8px] shadow-[0_2px_8px_rgba(0,0,0,0.45)]"
              />
            </motion.div>

            <div className="min-w-0 flex-1">
              <div className="truncate text-[15px] font-semibold leading-tight text-label">
                {currentTrack.albumName} · {currentTrack.title}
              </div>
              <div className="mt-0.5 truncate text-[13px] leading-tight text-label-2">
                {playbackStage === 'footnote' ? (
                  <>
                    <span className="font-semibold text-accent">Footnote</span> · Tafseer-e-Sagheer
                  </>
                ) : playbackStage === 'urdu' ? (
                  <>
                    <span className="font-semibold text-label">Urdu</span> · Tafseer-e-Sagheer
                  </>
                ) : (
                  <>Mishary Rashid Alafasy · {currentIndex + 1}/{queue.length}</>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handlePrimaryPlayClick();
              }}
              aria-label={
                isViewingDifferentChapter ? 'Play viewed chapter' : showPauseIcon ? 'Pause' : 'Play'
              }
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-label active:scale-90 active:bg-fill transition"
            >
              {isBuffering ? (
                <Loader2 className="h-6 w-6 animate-spin" />
              ) : showPauseIcon ? (
                <Pause className="h-[26px] w-[26px] fill-current" strokeWidth={0} />
              ) : (
                <Play className="h-[26px] w-[26px] fill-current ml-0.5" strokeWidth={0} />
              )}
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                playNext();
              }}
              aria-label="Next verse"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-label active:scale-90 active:bg-fill transition"
            >
              <SkipForward className="h-6 w-6 fill-current" />
            </button>
            <MiniProgress />
          </div>
        </motion.div>
      )}
      </AnimatePresence>

      {/* DESKTOP GLASS PLAYER CONSOLE (176px, driving-friendly targets) */}
      <footer
        className="hidden lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(340px,420px)_minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_minmax(460px,560px)_minmax(0,1fr)] 2xl:grid-cols-[minmax(0,1fr)_minmax(500px,600px)_minmax(0,1fr)] h-[176px] shrink-0 items-center gap-4 xl:gap-6 mx-3 mb-3 mt-1 rounded-xl glass-dock px-4 xl:px-6 select-none relative z-20 overflow-visible"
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
                  className="h-14 w-14 xl:h-18 xl:w-18 rounded-lg shadow-md"
                />
              </button>

              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => onOpenAlbum(currentTrack.albumSlug)}
                  className="block max-w-full truncate text-left text-sm xl:text-base font-semibold text-label hover:underline"
                >
                  {currentTrack.albumName} — {currentTrack.title}
                </button>
                <div className="mt-1 flex items-center gap-1.5 xl:gap-2 truncate text-xs xl:text-sm text-label-2">
                  {playbackStage === 'footnote' ? (
                    <span className="inline-flex min-w-0 items-center gap-1 truncate font-semibold text-accent">
                      <Languages className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">Footnote • Tafseer-e-Sagheer</span>
                    </span>
                  ) : playbackStage === 'urdu' ? (
                    <span className="inline-flex min-w-0 items-center gap-1 truncate font-semibold text-label-2">
                      <Languages className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">Urdu • Tafseer-e-Sagheer</span>
                    </span>
                  ) : (
                    <span className="truncate">Mishary Rashid Alafasy</span>
                  )}
                  <span className="hidden xl:inline shrink-0">•</span>
                  <span dir="rtl" className="hidden xl:inline shrink-0 font-arabic text-base text-label-2">
                    {currentTrack.albumArabicName}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => toggleLikeVerse(currentTrack)}
                aria-label={liked ? 'Unlike verse' : 'Like verse'}
                className={`flex h-10 w-10 xl:h-11 xl:w-11 shrink-0 items-center justify-center rounded-full transition active:scale-95 ${
                  liked
                    ? 'text-accent'
                    : 'text-label-2 hover:bg-fill hover:text-label'
                }`}
              >
                <Heart className={`h-5 w-5 ${liked ? 'fill-current' : ''}`} />
              </button>
            </>
          ) : (
            <div className="text-sm text-label-2">Select a chapter to start listening</div>
          )}
        </div>

        {/* Center: Mathematically Centered Scrubber -> 3 Info/Speed Pills -> Large Driving Transport Controls */}
        <div className="flex min-w-0 w-full flex-col items-center justify-center gap-2.5">
          {/* 1. Scrubber Line */}
          <Scrubber variant="desktop" fallbackDuration={currentTrack?.durationSeconds} />

          {/* 2. Arabic Speed + Urdu Speed + Ayah + Reference Pills Directly Underneath Scrubber */}
          <div className="flex w-full items-center justify-center gap-1.5 xl:gap-2">
            <button
              type="button"
              onClick={cycleArabicSpeed}
              title="Arabic recitation speed (0.75x – 2.5x)"
              aria-label={`Arabic playback speed ${arabicPlaybackRate}x. Click to cycle`}
              className={`flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full px-2.5 xl:px-3.5 text-xs font-semibold tabular-nums whitespace-nowrap transition active:scale-95 ${
                arabicPlaybackRate !== 1
                  ? 'bg-fill text-accent'
                  : 'glass-pill text-label hover:bg-fill-2'
              }`}
            >
                            <span className="text-label-2">Arabic</span>
              <span>{arabicPlaybackRate}x</span>
            </button>

            <button
              type="button"
              onClick={cycleUrduSpeed}
              title="Urdu translation speed (0.75x – 2.5x)"
              aria-label={`Urdu playback speed ${urduPlaybackRate}x. Click to cycle`}
              className={`flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full px-2.5 xl:px-3.5 text-xs font-semibold tabular-nums whitespace-nowrap transition active:scale-95 ${
                urduPlaybackRate !== 1
                  ? 'bg-fill text-accent'
                  : 'glass-pill text-label hover:bg-fill-2'
              } ${translationMode === 'off' ? 'opacity-55' : ''}`}
            >
                            <span className="text-label-2">Urdu</span>
              <span>{urduPlaybackRate}x</span>
            </button>

            <span className="glass-pill flex h-9 shrink-0 items-center justify-center rounded-full px-2.5 xl:px-3.5 text-xs font-bold tabular-nums whitespace-nowrap text-label">
              Ayah {currentTrack ? currentTrack.verseKey : '—'}
            </span>

            <span className="glass-pill flex h-9 shrink-0 items-center justify-center rounded-full px-2.5 xl:px-3.5 text-xs font-bold tabular-nums whitespace-nowrap text-label-2">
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
              className={`flex h-11 w-11 items-center justify-center rounded-full transition active:scale-95 ${
                shuffle
                  ? 'bg-fill text-accent'
                  : 'text-label-2 hover:bg-fill hover:text-label'
              }`}
            >
              <Shuffle className="h-5 w-5" />
            </button>

            <button
              type="button"
              onClick={playPrevious}
              aria-label="Previous verse"
              className="hover:bg-fill flex h-13 w-13 items-center justify-center rounded-full text-label active:scale-95 transition"
            >
              <SkipBack className="h-7 w-7 fill-current" />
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
              className="flex h-15 w-15 items-center justify-center rounded-full text-label transition hover:bg-fill active:scale-95"
            >
              {isBuffering ? (
                <Loader2 className="h-7 w-7 animate-spin" />
              ) : showPauseIcon ? (
                <Pause className="h-9 w-9 fill-current" strokeWidth={0} />
              ) : (
                <Play className="h-9 w-9 fill-current ml-1" strokeWidth={0} />
              )}
            </button>

            <button
              type="button"
              onClick={playNext}
              aria-label="Next verse"
              className="hover:bg-fill flex h-13 w-13 items-center justify-center rounded-full text-label active:scale-95 transition"
            >
              <SkipForward className="h-7 w-7 fill-current" />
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
              className={`flex h-11 w-11 items-center justify-center rounded-full transition active:scale-95 ${
                repeatMode !== 'off'
                  ? 'bg-fill text-accent'
                  : 'text-label-2 hover:bg-fill hover:text-label'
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
            <AudioModePicker variant="pill" align="right" direction="up" />

            <button
              type="button"
              onClick={() => setLyricsOpen(!isLyricsOpen)}
              aria-label="Toggle synced Arabic lyrics"
              title="Synced Arabic Lyrics (L)"
              className={`flex h-11 shrink-0 items-center gap-1.5 rounded-full px-2.5 xl:px-3.5 text-xs font-bold transition active:scale-95 ${
                isLyricsOpen
                  ? 'bg-fill text-accent'
                  : 'text-label-2 hover:bg-fill hover:text-label'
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
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition active:scale-95 ${
                isQueueOpen
                  ? 'bg-fill text-accent'
                  : 'text-label-2 hover:bg-fill hover:text-label'
              }`}
            >
              <ListMusic className="h-5 w-5" />
            </button>

            <button
              type="button"
              onClick={() => setNowPlayingOpen(true, 'artwork')}
              aria-label="Open full-screen Now Playing"
              title="Full screen player"
              className="hover:bg-fill flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-label-2 hover:text-label active:scale-95 transition"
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
              className="hover:bg-fill flex h-9 w-9 items-center justify-center rounded-full text-label-2 hover:text-label transition"
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="h-5 w-5" />
              ) : (
                <Volume2 className="h-5 w-5" />
              )}
            </button>
            <div className="relative flex w-32 items-center h-7">
              <div className="pointer-events-none absolute inset-x-0 h-1.5 rounded-full bg-fill-2 overflow-hidden">
                <div
                  className="h-full rounded-full bg-label-2"
                  style={{ width: `${(isMuted ? 0 : volume) * 100}%` }}
                />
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
                className="audio-slider relative z-10 w-full h-7"
              />
            </div>
          </div>
        </div>
      </footer>
    </>
  );
}

/** A hairline of light along the capsule's bottom edge showing progress through the verse. */
function MiniProgress() {
  const { currentTime, duration } = usePlaybackTime();
  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  return (
    <span className="pointer-events-none absolute inset-x-6 bottom-[3px] h-[2px] overflow-hidden rounded-full bg-fill-2" aria-hidden="true">
      <span
        className="block h-full w-full origin-left rounded-full bg-accent transition-transform duration-300 ease-linear will-change-transform"
        style={{ transform: `scaleX(${pct / 100})` }}
      />
    </span>
  );
}
