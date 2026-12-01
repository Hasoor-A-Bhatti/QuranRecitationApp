import {
  BookOpenText,
  Heart,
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
import { getAlbumPalette } from '../utils/artwork';
import { AlbumArtwork } from './AlbumArtwork';
import { MiniProgressBar, Scrubber } from './Scrubber';

interface PlayerBarProps {
  onOpenAlbum: (slug: string) => void;
}

const SPEEDS = [0.75, 1, 1.25, 1.5];

export function PlayerBar({ onOpenAlbum }: PlayerBarProps) {
  const {
    currentTrack,
    isPlaying,
    isBuffering,
    volume,
    isMuted,
    playbackRate,
    shuffle,
    repeatMode,
    isQueueOpen,
    isLyricsOpen,
    setNowPlayingOpen,
    setQueueOpen,
    setLyricsOpen,
    togglePlay,
    playNext,
    playPrevious,
    setVolume,
    toggleMute,
    setPlaybackRate,
    toggleShuffle,
    cycleRepeatMode,
    isVerseLiked,
    toggleLikeVerse,
  } = usePlayer();

  // Horizontal swipe gesture state for Mobile Mini-Player (swipe left = next, right = prev)
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const [swipeOffsetX, setSwipeOffsetX] = useState(0);
  const didSwipeRef = useRef(false);

  const liked = currentTrack ? isVerseLiked(currentTrack.verseKey) : false;

  const cycleSpeed = () => {
    const idx = SPEEDS.indexOf(playbackRate);
    const next = SPEEDS[(idx + 1) % SPEEDS.length];
    setPlaybackRate(next);
  };

  const palette = currentTrack ? getAlbumPalette(currentTrack.albumNumber) : null;

  const onMiniTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    touchStartRef.current = { x: t.clientX, y: t.clientY };
    didSwipeRef.current = false;
  };

  const onMiniTouchMove = (e: React.TouchEvent) => {
    if (!touchStartRef.current) return;
    const t = e.touches[0];
    const dx = t.clientX - touchStartRef.current.x;
    const dy = t.clientY - touchStartRef.current.y;
    if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      didSwipeRef.current = true;
      // Soft resistance clamping
      const clamped = Math.max(-72, Math.min(72, dx * 0.65));
      setSwipeOffsetX(clamped);
    }
  };

  const onMiniTouchEnd = () => {
    if (swipeOffsetX <= -42) {
      playNext();
    } else if (swipeOffsetX >= 42) {
      playPrevious();
    }
    setSwipeOffsetX(0);
    touchStartRef.current = null;
  };

  return (
    <>
      {/* MOBILE FLOATING MINI-PLAYER PILL (supports swipe left/right to skip verses) */}
      {currentTrack && (
        <div className="lg:hidden fixed inset-x-2.5 bottom-[calc(4.3rem+env(safe-area-inset-bottom,0px))] z-30">
          <div
            role="button"
            tabIndex={0}
            onTouchStart={onMiniTouchStart}
            onTouchMove={onMiniTouchMove}
            onTouchEnd={onMiniTouchEnd}
            onTouchCancel={onMiniTouchEnd}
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
            className="relative overflow-hidden rounded-2xl bg-[#161922]/95 shadow-2xl shadow-black/80 backdrop-blur-xl ring-1 ring-white/12 cursor-pointer"
            style={{
              transform: `translate3d(${swipeOffsetX}px, 0, 0)`,
              transition: swipeOffsetX === 0 ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
              backgroundImage: palette
                ? `linear-gradient(95deg, ${palette.from}cc 0%, #151821ee 58%, #12151cf2 100%)`
                : undefined,
            }}
          >
            <div className="flex items-center gap-2.5 px-2.5 py-2">
              <AlbumArtwork
                number={currentTrack.albumNumber}
                name={currentTrack.albumName}
                arabicName={currentTrack.albumArabicName}
                size="xs"
                className="h-11 w-11 rounded-xl"
              />

              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-bold text-white leading-tight">
                  {currentTrack.albumName} • {currentTrack.title}
                </div>
                {currentTrack.arabicText ? (
                  <div
                    dir="rtl"
                    className="truncate font-arabic text-sm text-zinc-200/85 leading-snug mt-0.5 text-right"
                  >
                    {currentTrack.arabicText}
                  </div>
                ) : (
                  <div className="truncate text-xs text-zinc-300/85">
                    Mishary Rashid Alafasy • {currentTrack.verseKey}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setNowPlayingOpen(true, 'lyrics');
                  }}
                  aria-label="Open synced Arabic lyrics"
                  className="flex h-10 w-10 items-center justify-center rounded-full text-emerald-300 active:scale-90 active:bg-white/10 transition"
                >
                  <BookOpenText className="h-4.5 w-4.5" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    togglePlay();
                  }}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-white/12 text-white active:scale-90 transition"
                >
                  {isBuffering ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : isPlaying ? (
                    <Pause className="h-5 w-5 fill-current" />
                  ) : (
                    <Play className="h-5 w-5 fill-current ml-0.5" />
                  )}
                </button>
              </div>
            </div>

            {/* Isolated razor-thin live progress indicator */}
            <MiniProgressBar fallbackDuration={currentTrack.durationSeconds} />
          </div>
        </div>
      )}

      {/* DESKTOP PERSISTENT PLAYER BAR */}
      <footer className="hidden lg:grid lg:grid-cols-[1fr_minmax(380px,540px)_1fr] h-[88px] shrink-0 items-center gap-4 border-t border-white/[0.07] bg-[#0b0d11]/95 px-5 backdrop-blur-xl select-none">
        {/* Left: Active Verse Info */}
        <div className="flex min-w-0 items-center gap-3.5">
          {currentTrack ? (
            <>
              <button
                type="button"
                onClick={() => setNowPlayingOpen(true, 'artwork')}
                className="group relative shrink-0"
                aria-label="Expand Now Playing"
              >
                <AlbumArtwork
                  number={currentTrack.albumNumber}
                  name={currentTrack.albumName}
                  arabicName={currentTrack.albumArabicName}
                  size="sm"
                  className="h-14 w-14 rounded-xl"
                />
              </button>

              <div className="min-w-0">
                <button
                  type="button"
                  onClick={() => onOpenAlbum(currentTrack.albumSlug)}
                  className="block max-w-full truncate text-left text-sm font-bold text-white hover:underline"
                >
                  {currentTrack.albumName} — {currentTrack.title}
                </button>
                <div className="flex items-center gap-1.5 truncate text-xs text-zinc-400">
                  <span>Mishary Rashid Alafasy</span>
                  <span>•</span>
                  <span dir="rtl" className="font-arabic text-zinc-300">
                    {currentTrack.albumArabicName}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => toggleLikeVerse(currentTrack)}
                aria-label={liked ? 'Unlike verse' : 'Like verse'}
                className={`ml-1 rounded-full p-2 transition ${
                  liked ? 'text-emerald-400' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Heart className={`h-4 w-4 ${liked ? 'fill-current' : ''}`} />
              </button>
            </>
          ) : (
            <div className="text-xs text-zinc-500">Select a chapter to start listening</div>
          )}
        </div>

        {/* Center: Transport Controls + Isolated Scrubber */}
        <div className="flex flex-col items-center gap-1.5">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={toggleShuffle}
              aria-label="Shuffle"
              title={shuffle ? 'Shuffle on' : 'Shuffle off'}
              className={`rounded-full p-1.5 transition ${
                shuffle ? 'text-emerald-400' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Shuffle className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={playPrevious}
              aria-label="Previous verse"
              className="rounded-full p-1.5 text-zinc-200 hover:text-white active:scale-95 transition"
            >
              <SkipBack className="h-5 w-5 fill-current" />
            </button>

            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-zinc-950 shadow-md transition hover:scale-105 active:scale-95"
            >
              {isBuffering ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : isPlaying ? (
                <Pause className="h-5 w-5 fill-current" />
              ) : (
                <Play className="h-5 w-5 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={playNext}
              aria-label="Next verse"
              className="rounded-full p-1.5 text-zinc-200 hover:text-white active:scale-95 transition"
            >
              <SkipForward className="h-5 w-5 fill-current" />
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
              className={`rounded-full p-1.5 transition ${
                repeatMode !== 'off' ? 'text-emerald-400' : 'text-zinc-400 hover:text-white'
              }`}
            >
              {repeatMode === 'verse' ? (
                <Repeat1 className="h-4 w-4" />
              ) : (
                <Repeat className="h-4 w-4" />
              )}
            </button>
          </div>

          <Scrubber variant="desktop" fallbackDuration={currentTrack?.durationSeconds} />
        </div>

        {/* Right: Speed, Lyrics, Queue, Volume, Expand */}
        <div className="flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={cycleSpeed}
            title="Playback speed"
            className={`rounded-full px-2.5 py-1 text-xs font-bold tabular-nums transition ${
              playbackRate !== 1
                ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                : 'bg-white/[0.06] text-zinc-300 hover:bg-white/[0.12] hover:text-white'
            }`}
          >
            {playbackRate}x
          </button>

          <button
            type="button"
            onClick={() => setLyricsOpen(!isLyricsOpen)}
            aria-label="Toggle synced Arabic lyrics"
            title="Synced Arabic Lyrics (L)"
            className={`rounded-full p-2 transition ${
              isLyricsOpen
                ? 'bg-emerald-500/20 text-emerald-400 ring-1 ring-emerald-500/35'
                : 'text-zinc-400 hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            <BookOpenText className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setQueueOpen(!isQueueOpen)}
            aria-label="Toggle queue"
            title="Up Next Queue"
            className={`rounded-full p-2 transition ${
              isQueueOpen
                ? 'bg-emerald-500/15 text-emerald-400'
                : 'text-zinc-400 hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            <ListMusic className="h-4 w-4" />
          </button>

          {/* Volume */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleMute}
              aria-label={isMuted ? 'Unmute' : 'Mute'}
              className="text-zinc-400 hover:text-white transition"
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="h-4 w-4" />
              ) : (
                <Volume2 className="h-4 w-4" />
              )}
            </button>
            <div className="relative flex w-24 items-center">
              <div className="pointer-events-none absolute inset-x-0 h-1 rounded-full bg-white/15 overflow-hidden">
                <div
                  className="h-full rounded-full bg-zinc-200"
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
                className="audio-slider relative z-10 w-full h-4"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => setNowPlayingOpen(true, 'artwork')}
            aria-label="Open full-screen Now Playing"
            title="Full screen player"
            className="rounded-full p-2 text-zinc-400 hover:bg-white/[0.06] hover:text-white transition"
          >
            <Maximize2 className="h-4 w-4" />
          </button>
        </div>
      </footer>
    </>
  );
}
