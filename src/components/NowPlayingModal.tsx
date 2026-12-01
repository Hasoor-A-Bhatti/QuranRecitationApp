import {
  BookOpenText,
  ChevronDown,
  Disc3,
  Heart,
  ListMusic,
  Loader2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { usePlayer } from '../context/PlayerContext';
import { getAlbumPalette } from '../utils/artwork';
import { AlbumArtwork } from './AlbumArtwork';
import { EqualizerBars } from './EqualizerBars';
import { Scrubber } from './Scrubber';
import { LiveActiveArabicVerse, SyncedLyrics } from './SyncedLyrics';

interface NowPlayingModalProps {
  onOpenAlbum: (slug: string) => void;
}

const SPEEDS = [0.75, 1, 1.25, 1.5];

export function NowPlayingModal({ onOpenAlbum }: NowPlayingModalProps) {
  const {
    queue,
    currentIndex,
    currentTrack,
    isPlaying,
    isBuffering,
    playbackRate,
    shuffle,
    repeatMode,
    isNowPlayingOpen,
    nowPlayingTab,
    setNowPlayingOpen,
    setNowPlayingTab,
    playQueueIndex,
    togglePlay,
    playNext,
    playPrevious,
    setPlaybackRate,
    toggleShuffle,
    cycleRepeatMode,
    isVerseLiked,
    toggleLikeVerse,
  } = usePlayer();

  // Swipe-down to dismiss gesture from top handle/header
  const dragStartYRef = useRef<number | null>(null);
  const [dragOffsetY, setDragOffsetY] = useState(0);

  // Swipe left/right on artwork to change verses
  const artSwipeRef = useRef<{ x: number; y: number } | null>(null);
  const [artOffsetX, setArtOffsetX] = useState(0);

  if (!isNowPlayingOpen || !currentTrack) return null;

  const palette = getAlbumPalette(currentTrack.albumNumber);
  const liked = isVerseLiked(currentTrack.verseKey);

  const cycleSpeed = () => {
    const idx = SPEEDS.indexOf(playbackRate);
    setPlaybackRate(SPEEDS[(idx + 1) % SPEEDS.length]);
  };

  const handleHeaderTouchStart = (e: React.TouchEvent) => {
    dragStartYRef.current = e.touches[0].clientY;
  };

  const handleHeaderTouchMove = (e: React.TouchEvent) => {
    if (dragStartYRef.current === null) return;
    const dy = e.touches[0].clientY - dragStartYRef.current;
    if (dy > 0) {
      setDragOffsetY(Math.min(260, dy * 0.85));
    }
  };

  const handleHeaderTouchEnd = () => {
    if (dragOffsetY > 90) {
      setNowPlayingOpen(false);
    }
    setDragOffsetY(0);
    dragStartYRef.current = null;
  };

  const handleArtTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    artSwipeRef.current = { x: t.clientX, y: t.clientY };
  };

  const handleArtTouchMove = (e: React.TouchEvent) => {
    if (!artSwipeRef.current) return;
    const t = e.touches[0];
    const dx = t.clientX - artSwipeRef.current.x;
    const dy = t.clientY - artSwipeRef.current.y;
    if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      setArtOffsetX(Math.max(-90, Math.min(90, dx * 0.6)));
    }
  };

  const handleArtTouchEnd = () => {
    if (artOffsetX <= -48) {
      playNext();
    } else if (artOffsetX >= 48) {
      playPrevious();
    }
    setArtOffsetX(0);
    artSwipeRef.current = null;
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Now Playing"
      className="fixed inset-0 z-50 flex h-[100dvh] flex-col overflow-hidden bg-[#090a0d] text-white"
      style={{
        transform: `translate3d(0, ${dragOffsetY}px, 0)`,
        transition: dragOffsetY === 0 ? 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
        backgroundImage: `linear-gradient(180deg, ${palette.from} 0%, ${palette.to} 46%, #090a0d 100%)`,
      }}
    >
      {/* Top Drag Handle + Header (Swipe down anywhere here to dismiss) */}
      <div
        onTouchStart={handleHeaderTouchStart}
        onTouchMove={handleHeaderTouchMove}
        onTouchEnd={handleHeaderTouchEnd}
        onTouchCancel={handleHeaderTouchEnd}
        className="shrink-0 pt-safe select-none"
      >
        <div className="flex justify-center pt-2.5 pb-1">
          <div className="h-1 w-10 rounded-full bg-white/30" />
        </div>

        <header className="flex items-center justify-between px-4 sm:px-6 pt-1 pb-2">
          <button
            type="button"
            onClick={() => setNowPlayingOpen(false)}
            aria-label="Close Now Playing"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-black/25 text-white backdrop-blur-md hover:bg-black/40 active:scale-95 transition"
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
            <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-white/65">
              Chapter {currentTrack.albumNumber}
            </div>
            <div className="truncate text-sm font-bold text-white group-hover:underline">
              {currentTrack.albumName}
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              setNowPlayingTab(nowPlayingTab === 'lyrics' ? 'artwork' : 'lyrics')
            }
            aria-label="Toggle synced Arabic lyrics"
            className={`flex h-10 w-10 items-center justify-center rounded-full backdrop-blur-md active:scale-95 transition ${
              nowPlayingTab === 'lyrics'
                ? 'bg-emerald-500 text-zinc-950'
                : 'bg-black/25 text-white hover:bg-black/40'
            }`}
          >
            <BookOpenText className="h-5 w-5" />
          </button>
        </header>

        {/* Segmented Mode Switcher */}
        <div className="flex justify-center pb-2">
          <div className="inline-flex items-center gap-1 rounded-full bg-black/30 p-1 backdrop-blur-md ring-1 ring-white/10">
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
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                    active
                      ? 'bg-white text-zinc-950 shadow'
                      : 'text-white/75 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      <div
        className={`mx-auto flex min-h-0 w-full flex-1 flex-col justify-between px-4 sm:px-6 pb-4 pb-safe ${
          nowPlayingTab === 'lyrics' ? 'max-w-2xl' : 'max-w-md'
        }`}
      >
        {nowPlayingTab === 'lyrics' && (
          <div className="my-1.5 flex min-h-0 flex-1 flex-col overflow-hidden rounded-3xl bg-black/30 ring-1 ring-white/10 backdrop-blur-xl">
            <SyncedLyrics compact />
          </div>
        )}

        {nowPlayingTab === 'queue' && (
          <div className="my-1.5 flex min-h-0 flex-1 flex-col overflow-hidden rounded-3xl bg-black/35 ring-1 ring-white/10 backdrop-blur-xl">
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
              <span className="text-xs font-bold uppercase tracking-wider text-zinc-300">
                {currentTrack.albumName} — {queue.length} Verses
              </span>
              <button
                type="button"
                onClick={() => setNowPlayingTab('artwork')}
                className="text-xs font-semibold text-emerald-400"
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
                    type="button"
                    onClick={() => playQueueIndex(idx)}
                    className={`verse-row-cv flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                      active
                        ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/25'
                        : 'hover:bg-white/10 active:bg-white/15 text-zinc-200'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="w-7 text-center text-xs tabular-nums text-zinc-400">
                        {active ? (
                          <EqualizerBars playing={isPlaying} className="h-3.5 w-3.5 mx-auto" />
                        ) : (
                          item.ayah
                        )}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold">{item.title}</div>
                        <div
                          dir="rtl"
                          className="truncate font-arabic text-sm text-zinc-300/80"
                        >
                          {item.arabicText}
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 text-xs tabular-nums text-zinc-400">
                      {item.durationFormatted}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {nowPlayingTab === 'artwork' && (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-evenly gap-3 py-1">
            {/* Swipeable Album Cover (responsive on short & tall phone screens) */}
            <div
              onTouchStart={handleArtTouchStart}
              onTouchMove={handleArtTouchMove}
              onTouchEnd={handleArtTouchEnd}
              onTouchCancel={handleArtTouchEnd}
              className={`flex justify-center transition-transform duration-500 ease-out ${
                isPlaying ? 'scale-100' : 'scale-[0.94]'
              }`}
              style={{
                width: 'min(58vw, 270px, 31dvh)',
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
                className="w-full shadow-[0_24px_60px_rgba(0,0,0,0.65)]"
              />
            </div>

            {/* Live Synced Arabic Preview Card (tap to expand into full Arabic lyrics) */}
            {currentTrack.arabicText && (
              <button
                type="button"
                onClick={() => setNowPlayingTab('lyrics')}
                className="w-full rounded-2xl bg-black/30 px-4 py-3 text-right ring-1 ring-white/12 backdrop-blur-md transition hover:bg-black/40 active:scale-[0.99]"
              >
                <div className="mb-1 flex items-center justify-between text-left">
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-emerald-300">
                    <BookOpenText className="h-3 w-3" />
                    Live Arabic • {currentTrack.verseKey}
                  </span>
                  <span className="text-[10px] font-semibold text-white/55">Tap to expand</span>
                </div>
                <div dir="rtl" className="line-clamp-2 text-lg sm:text-xl leading-relaxed">
                  <LiveActiveArabicVerse
                    text={currentTrack.arabicText}
                    segments={currentTrack.segments}
                    fallbackDurationSec={currentTrack.durationSeconds}
                    isPlaying={isPlaying}
                  />
                </div>
              </button>
            )}
          </div>
        )}

        {/* Bottom Controls Stack */}
        <div className="shrink-0 space-y-3 pt-1.5">
          {nowPlayingTab !== 'lyrics' && (
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="truncate text-lg sm:text-2xl font-extrabold tracking-tight text-white">
                  {currentTrack.albumName} — {currentTrack.title}
                </h2>
                <div className="mt-0.5 flex items-center gap-2 text-xs sm:text-sm text-white/70">
                  <span className="truncate">Mishary Rashid Alafasy</span>
                  <span>•</span>
                  <span dir="rtl" className="font-arabic text-base text-white/85">
                    {currentTrack.albumArabicName}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => toggleLikeVerse(currentTrack)}
                aria-label={liked ? 'Remove verse from liked' : 'Like verse'}
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full active:scale-90 transition ${
                  liked ? 'text-emerald-400 bg-emerald-500/15' : 'text-white/75 hover:bg-white/10'
                }`}
              >
                <Heart className={`h-5 w-5 ${liked ? 'fill-current' : ''}`} />
              </button>
            </div>
          )}

          {/* Isolated Touch-Friendly Scrubber */}
          <Scrubber variant="modal" fallbackDuration={currentTrack.durationSeconds} />

          {/* Thumb-Friendly Transport Controls */}
          <div className="flex items-center justify-between px-1">
            <button
              type="button"
              onClick={toggleShuffle}
              aria-label="Toggle shuffle"
              className={`flex h-11 w-11 items-center justify-center rounded-full active:scale-90 transition ${
                shuffle ? 'text-emerald-400' : 'text-white/70 hover:text-white'
              }`}
            >
              <Shuffle className="h-5 w-5" />
            </button>

            <button
              type="button"
              onClick={playPrevious}
              aria-label="Previous verse"
              className="flex h-12 w-12 items-center justify-center rounded-full text-white active:scale-90 transition"
            >
              <SkipBack className="h-7 w-7 fill-current" />
            </button>

            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="flex h-15 w-15 items-center justify-center rounded-full bg-white text-zinc-950 shadow-2xl active:scale-95 transition"
            >
              {isBuffering ? (
                <Loader2 className="h-7 w-7 animate-spin" />
              ) : isPlaying ? (
                <Pause className="h-7 w-7 fill-current" />
              ) : (
                <Play className="h-7 w-7 fill-current ml-1" />
              )}
            </button>

            <button
              type="button"
              onClick={playNext}
              aria-label="Next verse"
              className="flex h-12 w-12 items-center justify-center rounded-full text-white active:scale-90 transition"
            >
              <SkipForward className="h-7 w-7 fill-current" />
            </button>

            <button
              type="button"
              onClick={cycleRepeatMode}
              aria-label={`Repeat mode: ${repeatMode}`}
              className={`flex h-11 w-11 items-center justify-center rounded-full active:scale-90 transition ${
                repeatMode !== 'off' ? 'text-emerald-400' : 'text-white/70 hover:text-white'
              }`}
            >
              {repeatMode === 'verse' ? (
                <Repeat1 className="h-5 w-5" />
              ) : (
                <Repeat className="h-5 w-5" />
              )}
            </button>
          </div>

          {/* Secondary Utility Pills */}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={cycleSpeed}
              className="rounded-full bg-white/10 px-3.5 py-1.5 text-xs font-bold tabular-nums text-white hover:bg-white/15 active:scale-95 transition"
            >
              Speed {playbackRate}x
            </button>

            <span className="rounded-full bg-white/10 px-3.5 py-1.5 text-xs font-semibold text-white/80 tabular-nums">
              Ayah {currentTrack.verseKey}
            </span>

            <span className="rounded-full bg-white/10 px-3 py-1.5 text-[11px] font-semibold text-white/75 tabular-nums">
              {currentIndex + 1} / {queue.length}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
