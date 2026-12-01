import {
  ArrowLeft,
  BookOpenText,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Heart,
  Pause,
  Play,
  Search,
  Shuffle,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePlayer } from '../context/PlayerContext';
import { fetchAlbumManifest } from '../data/catalogService';
import type { AlbumManifest, AlbumSummary, QueueTrack, VerseTrack } from '../types/quran';
import { getAlbumPalette } from '../utils/artwork';
import { formatLongDuration } from '../utils/format';
import { AlbumArtwork } from './AlbumArtwork';
import { EqualizerBars } from './EqualizerBars';
import { LiveActiveArabicVerse } from './SyncedLyrics';

interface AlbumViewProps {
  slug: string;
  allAlbums: AlbumSummary[];
  onBack: () => void;
  onOpenAlbum: (slug: string) => void;
}

interface VerseRowProps {
  track: VerseTrack;
  albumName: string;
  reciterName: string;
  isTrackActive: boolean;
  isTrackPlaying: boolean;
  liked: boolean;
  onPlay: (ayah: number, isActive: boolean) => void;
  onToggleLike: (track: VerseTrack) => void;
}

const VerseRow = React.memo(function VerseRow({
  track,
  albumName,
  reciterName,
  isTrackActive,
  isTrackPlaying,
  liked,
  onPlay,
  onToggleLike,
}: VerseRowProps) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onPlay(track.ayah, isTrackActive)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onPlay(track.ayah, isTrackActive);
        }
      }}
      className={`verse-row-cv group rounded-2xl sm:rounded-xl px-3.5 sm:px-4 py-3 transition-colors cursor-pointer ${
        isTrackActive
          ? 'bg-emerald-500/[0.13] ring-1 ring-emerald-500/25'
          : 'bg-white/[0.025] sm:bg-transparent hover:bg-white/[0.06] active:bg-white/[0.09] ring-1 ring-white/[0.04] sm:ring-0'
      }`}
    >
      {/* MOBILE-OPTIMIZED CARD LAYOUT (< sm): Full-width uncluttered Arabic text */}
      <div className="sm:hidden space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`inline-flex h-6 min-w-[2.5rem] items-center justify-center rounded-full px-2 text-[11px] font-bold tabular-nums ${
                isTrackActive
                  ? 'bg-emerald-500/25 text-emerald-300'
                  : 'bg-white/[0.07] text-zinc-300'
              }`}
            >
              {track.verseKey}
            </span>
            <span
              className={`truncate text-xs font-semibold ${
                isTrackActive ? 'text-emerald-300' : 'text-zinc-400'
              }`}
            >
              Verse {track.ayah}
            </span>
            {isTrackPlaying && <EqualizerBars playing className="h-3 w-3 shrink-0" />}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <span className="text-[11px] font-medium tabular-nums text-zinc-400 mr-1">
              {track.durationFormatted}
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleLike(track);
              }}
              aria-label={liked ? `Remove verse ${track.verseKey} from liked` : `Like verse ${track.verseKey}`}
              className={`flex h-9 w-9 items-center justify-center rounded-full transition active:scale-90 ${
                liked ? 'text-emerald-400' : 'text-zinc-500 active:text-white'
              }`}
            >
              <Heart className={`h-4 w-4 ${liked ? 'fill-current' : ''}`} />
            </button>
          </div>
        </div>

        {track.arabicText && (
          <div
            dir="rtl"
            className={`w-full text-right leading-[2.05] ${
              isTrackActive
                ? 'text-[22px]'
                : 'font-arabic text-[20px] text-zinc-100/90'
            }`}
          >
            {isTrackActive ? (
              <LiveActiveArabicVerse
                text={track.arabicText}
                segments={track.segments}
                fallbackDurationSec={track.durationSeconds}
                isPlaying={isTrackPlaying}
              />
            ) : (
              track.arabicText
            )}
          </div>
        )}
      </div>

      {/* DESKTOP / TABLET SPOTIFY-STYLE TRACK ROW (>= sm) */}
      <div className="hidden sm:grid sm:grid-cols-[44px_1fr_92px_88px] items-center gap-4">
        <div className="flex items-center justify-center text-sm font-medium tabular-nums text-zinc-400">
          {isTrackPlaying ? (
            <EqualizerBars playing />
          ) : isTrackActive ? (
            <Play className="h-4 w-4 fill-current text-emerald-400" />
          ) : (
            <>
              <span className="group-hover:hidden">{track.ayah}</span>
              <Play className="hidden group-hover:block h-4 w-4 fill-current text-white" />
            </>
          )}
        </div>

        <div className="min-w-0 space-y-1">
          <div
            className={`truncate text-sm font-semibold ${
              isTrackActive ? 'text-emerald-400' : 'text-zinc-100'
            }`}
          >
            {albumName} — Verse {track.ayah}
          </div>
          {track.arabicText ? (
            <div
              dir="rtl"
              className={`text-right leading-relaxed ${
                isTrackActive
                  ? 'text-xl'
                  : 'line-clamp-2 font-arabic text-lg text-zinc-300/85 group-hover:text-zinc-100'
              }`}
            >
              {isTrackActive ? (
                <LiveActiveArabicVerse
                  text={track.arabicText}
                  segments={track.segments}
                  fallbackDurationSec={track.durationSeconds}
                  isPlaying={isTrackPlaying}
                />
              ) : (
                track.arabicText
              )}
            </div>
          ) : (
            <div className="truncate text-xs text-zinc-400">{reciterName}</div>
          )}
        </div>

        <div className="text-right">
          <span className="rounded-md bg-white/[0.05] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-zinc-400">
            {track.verseKey}
          </span>
        </div>

        <div className="flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleLike(track);
            }}
            aria-label={liked ? `Remove verse ${track.verseKey} from liked` : `Like verse ${track.verseKey}`}
            className={`flex h-8 w-8 items-center justify-center rounded-full transition ${
              liked
                ? 'text-emerald-400'
                : 'text-zinc-500 opacity-0 group-hover:opacity-100 hover:text-white'
            }`}
          >
            <Heart className={`h-4 w-4 ${liked ? 'fill-current' : ''}`} />
          </button>
          <span className="w-10 text-right text-xs font-medium tabular-nums text-zinc-400">
            {track.durationFormatted}
          </span>
        </div>
      </div>
    </div>
  );
});

export function AlbumView({ slug, allAlbums, onBack, onOpenAlbum }: AlbumViewProps) {
  const {
    currentTrack,
    activeAlbumSlug,
    isPlaying,
    shuffle,
    playAlbumManifest,
    togglePlay,
    toggleShuffle,
    setLyricsOpen,
    setNowPlayingOpen,
    isFavoriteChapter,
    toggleFavoriteChapter,
    isVerseLiked,
    toggleLikeVerse,
  } = usePlayer();

  const [manifest, setManifest] = useState<AlbumManifest | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [verseFilter, setVerseFilter] = useState('');
  const [showStickyBar, setShowStickyBar] = useState(false);
  const heroSentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setVerseFilter('');
    setShowStickyBar(false);

    fetchAlbumManifest(slug)
      .then((data) => {
        if (!cancelled) {
          setManifest(data);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load chapter album');
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [slug]);

  // Zero-jank sticky compact header trigger via IntersectionObserver
  useEffect(() => {
    const sentinel = heroSentinelRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        setShowStickyBar(!entry.isIntersecting);
      },
      { threshold: 0 }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [manifest]);

  const prevAlbum = useMemo(() => {
    if (!manifest) return null;
    return allAlbums.find((a) => a.number === manifest.number - 1) || null;
  }, [allAlbums, manifest]);

  const nextAlbum = useMemo(() => {
    if (!manifest) return null;
    return allAlbums.find((a) => a.number === manifest.number + 1) || null;
  }, [allAlbums, manifest]);

  const filteredTracks = useMemo(() => {
    if (!manifest) return [];
    const q = verseFilter.trim().toLowerCase();
    if (!q) return manifest.tracks;
    return manifest.tracks.filter(
      (t) =>
        String(t.ayah).includes(q) ||
        t.verseKey.includes(q) ||
        `verse ${t.ayah}`.includes(q) ||
        t.arabicText.includes(verseFilter.trim())
    );
  }, [manifest, verseFilter]);

  const handlePlayVerse = useCallback(
    (ayah: number, isTrackActive: boolean) => {
      if (!manifest) return;
      if (isTrackActive) {
        togglePlay();
      } else {
        playAlbumManifest(manifest, ayah);
      }
    },
    [manifest, playAlbumManifest, togglePlay]
  );

  const handleToggleLikeTrack = useCallback(
    (track: VerseTrack) => {
      if (!manifest) return;
      const qt: QueueTrack = {
        id: `${manifest.slug}-${String(track.ayah).padStart(3, '0')}`,
        albumSlug: manifest.slug,
        albumNumber: manifest.number,
        albumName: manifest.name,
        albumArabicName: manifest.arabicName,
        albumEnglishTitle: manifest.englishTitle,
        surah: manifest.number,
        ayah: track.ayah,
        trackNumber: track.ayah,
        verseKey: track.verseKey,
        title: `Verse ${track.ayah}`,
        subtitle: `${manifest.name} • Ayah ${track.verseKey}`,
        arabicText: track.arabicText,
        segments: track.segments,
        filename: track.filename,
        path: track.path,
        remoteUrl: track.remoteUrl,
        sizeBytes: track.sizeBytes,
        durationSeconds: track.durationSeconds,
        durationFormatted: track.durationFormatted,
      };
      toggleLikeVerse(qt);
    },
    [manifest, toggleLikeVerse]
  );

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-8 animate-pulse space-y-6">
        <div className="flex flex-col sm:flex-row gap-6 items-center sm:items-end">
          <div className="h-44 w-44 rounded-2xl bg-white/[0.06]" />
          <div className="space-y-3 w-full max-w-md">
            <div className="h-4 w-28 rounded bg-white/[0.06] mx-auto sm:mx-0" />
            <div className="h-9 w-56 rounded bg-white/[0.08] mx-auto sm:mx-0" />
            <div className="h-4 w-44 rounded bg-white/[0.06] mx-auto sm:mx-0" />
          </div>
        </div>
        <div className="space-y-2.5 pt-2">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="h-20 sm:h-16 rounded-2xl bg-white/[0.04]" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !manifest) {
    return (
      <div className="flex flex-col items-center justify-center py-20 px-4 text-center">
        <p className="text-zinc-300 font-semibold">{error || 'Chapter not found'}</p>
        <button
          type="button"
          onClick={onBack}
          className="mt-4 rounded-full bg-white/10 px-5 py-2 text-sm font-semibold text-white hover:bg-white/20"
        >
          Go back
        </button>
      </div>
    );
  }

  const palette = getAlbumPalette(manifest.number);
  const isThisAlbumActive = activeAlbumSlug === manifest.slug;
  const isThisAlbumPlaying = isThisAlbumActive && isPlaying;
  const isFavorited = isFavoriteChapter(manifest.slug);

  const handlePlayAlbumButton = () => {
    if (isThisAlbumActive) {
      togglePlay();
    } else {
      playAlbumManifest(manifest);
    }
  };

  const handleOpenLiveArabic = () => {
    if (!isThisAlbumActive) {
      playAlbumManifest(manifest);
    }
    if (window.innerWidth >= 1024) {
      setLyricsOpen(true);
    } else {
      setNowPlayingOpen(true, 'lyrics');
    }
  };

  return (
    <div className="relative min-h-full pb-12">
      {/* Sticky Compact Scrolled Header (instant access to Back, Live Arabic & Play on long chapters) */}
      <div
        className={`sticky top-0 z-20 transition-all duration-200 ${
          showStickyBar
            ? 'opacity-100 translate-y-0 pointer-events-auto'
            : 'opacity-0 -translate-y-2 pointer-events-none h-0 overflow-hidden'
        }`}
      >
        <div
          className="flex items-center justify-between gap-3 border-b border-white/[0.08] px-3.5 sm:px-6 py-2.5 pt-safe backdrop-blur-xl"
          style={{
            backgroundColor: 'rgba(12, 14, 19, 0.88)',
          }}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-white active:scale-95 transition"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold text-white">
                {manifest.number}. {manifest.name}
              </div>
              <div className="truncate text-[11px] text-zinc-400">
                {manifest.verseCount} verses • {manifest.arabicName}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleOpenLiveArabic}
              aria-label="Open live Arabic view"
              className="flex h-9 items-center gap-1.5 rounded-full bg-white/[0.08] px-3 text-xs font-semibold text-zinc-100 active:scale-95 transition"
            >
              <BookOpenText className="h-3.5 w-3.5 text-emerald-400" />
              <span className="hidden xs:inline">Arabic</span>
            </button>
            <button
              type="button"
              onClick={handlePlayAlbumButton}
              aria-label={isThisAlbumPlaying ? `Pause ${manifest.name}` : `Play ${manifest.name}`}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-500 text-zinc-950 shadow-md active:scale-95 transition"
            >
              {isThisAlbumPlaying ? (
                <Pause className="h-4 w-4 fill-current" />
              ) : (
                <Play className="h-4 w-4 fill-current ml-0.5" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Dynamic Spotify / Apple Music Ambient Hero Wash */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-[420px] sm:h-[460px]"
        style={{
          background: `linear-gradient(180deg, ${palette.ambient} 0%, rgba(17, 19, 24, 0.72) 62%, rgba(9, 10, 13, 0) 100%)`,
        }}
      />

      <div className="relative z-10 mx-auto max-w-6xl px-3.5 sm:px-6 lg:px-8 pt-3.5 sm:pt-6">
        {/* Top Navigation Row */}
        <div className="mb-4 sm:mb-5 flex items-center justify-between pt-safe">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 rounded-full bg-black/35 px-3.5 py-2 text-xs font-semibold text-zinc-200 backdrop-blur-md ring-1 ring-white/10 transition hover:bg-black/55 active:scale-95"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back</span>
          </button>

          <div className="flex items-center gap-2">
            {prevAlbum && (
              <button
                type="button"
                onClick={() => onOpenAlbum(prevAlbum.slug)}
                title={`Previous: ${prevAlbum.number}. ${prevAlbum.name}`}
                aria-label={`Previous chapter: ${prevAlbum.name}`}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-black/35 text-zinc-200 backdrop-blur-md ring-1 ring-white/10 transition hover:bg-black/60 active:scale-95"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            )}
            {nextAlbum && (
              <button
                type="button"
                onClick={() => onOpenAlbum(nextAlbum.slug)}
                title={`Next: ${nextAlbum.number}. ${nextAlbum.name}`}
                aria-label={`Next chapter: ${nextAlbum.name}`}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-black/35 text-zinc-200 backdrop-blur-md ring-1 ring-white/10 transition hover:bg-black/60 active:scale-95"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Hero Banner */}
        <div className="flex flex-col items-center gap-5 sm:gap-6 text-center sm:flex-row sm:items-end sm:text-left">
          <AlbumArtwork
            number={manifest.number}
            name={manifest.name}
            arabicName={manifest.arabicName}
            size="lg"
            className="h-40 w-40 sm:h-52 sm:w-52 lg:h-56 lg:w-56 shadow-2xl shadow-black/60"
          />

          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 text-[11px] font-bold uppercase tracking-widest text-zinc-300">
              <span className="rounded-full bg-white/10 px-2.5 py-0.5 backdrop-blur-sm">
                Chapter {String(manifest.number).padStart(3, '0')}
              </span>
              <span className="rounded-full bg-white/10 px-2.5 py-0.5 backdrop-blur-sm">
                {manifest.revelationType}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-4">
              <h1 className="text-2xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-white">
                {manifest.name}
              </h1>
              <span
                dir="rtl"
                className="font-arabic text-2xl sm:text-3xl lg:text-4xl font-bold text-white/85"
              >
                {manifest.arabicName}
              </span>
            </div>

            <p className="text-sm sm:text-base font-medium text-zinc-300">
              {manifest.englishTitle}
            </p>

            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-2 gap-y-1 pt-0.5 text-xs sm:text-sm text-zinc-300">
              <span className="font-semibold text-white">{manifest.reciter.name}</span>
              <span className="text-zinc-500">•</span>
              <span>{manifest.verseCount} verses</span>
              <span className="text-zinc-500">•</span>
              <span>{formatLongDuration(manifest.totalDurationSeconds)}</span>
            </div>
          </div>
        </div>

        {/* Sentinel for sticky scrolled header */}
        <div ref={heroSentinelRef} className="h-1 w-full" aria-hidden="true" />

        {/* Action Toolbar */}
        <div className="mt-5 sm:mt-7 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3.5 border-b border-white/[0.08] pb-4 sm:pb-5">
          <div className="flex items-center justify-between sm:justify-start gap-3">
            <div className="flex items-center gap-2.5 sm:gap-3.5">
              <button
                type="button"
                onClick={handlePlayAlbumButton}
                className="flex h-12 w-12 sm:h-14 sm:w-14 items-center justify-center rounded-full bg-emerald-500 text-zinc-950 shadow-xl shadow-emerald-950/60 transition hover:scale-105 hover:bg-emerald-400 active:scale-95"
                aria-label={isThisAlbumPlaying ? `Pause ${manifest.name}` : `Play ${manifest.name}`}
              >
                {isThisAlbumPlaying ? (
                  <Pause className="h-5 w-5 sm:h-6 sm:w-6 fill-current" />
                ) : (
                  <Play className="h-5 w-5 sm:h-6 sm:w-6 fill-current ml-0.5" />
                )}
              </button>

              <button
                type="button"
                onClick={toggleShuffle}
                aria-label="Toggle shuffle"
                className={`flex h-10 w-10 items-center justify-center rounded-full transition active:scale-95 ${
                  shuffle
                    ? 'bg-emerald-500/20 text-emerald-400 ring-1 ring-emerald-500/40'
                    : 'bg-white/[0.06] text-zinc-300 hover:bg-white/[0.12] hover:text-white'
                }`}
              >
                <Shuffle className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => toggleFavoriteChapter(manifest.slug)}
                aria-label={isFavorited ? 'Remove chapter from favorites' : 'Save chapter to favorites'}
                className={`flex h-10 w-10 items-center justify-center rounded-full transition active:scale-95 ${
                  isFavorited
                    ? 'bg-emerald-500/20 text-emerald-400 ring-1 ring-emerald-500/40'
                    : 'bg-white/[0.06] text-zinc-300 hover:bg-white/[0.12] hover:text-white'
                }`}
              >
                <Heart className={`h-4 w-4 ${isFavorited ? 'fill-current' : ''}`} />
              </button>
            </div>

            <button
              type="button"
              onClick={handleOpenLiveArabic}
              className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.09] px-4 py-2.5 text-xs font-bold text-zinc-100 ring-1 ring-white/12 transition hover:bg-emerald-500/20 hover:text-emerald-300 hover:ring-emerald-500/35 active:scale-95"
            >
              <BookOpenText className="h-4 w-4 text-emerald-400" />
              <span>Live Arabic</span>
            </button>
          </div>

          {/* Inline Jump-to-Verse Search */}
          <div className="relative w-full sm:w-56">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={verseFilter}
              onChange={(e) => setVerseFilter(e.target.value)}
              placeholder={`Jump to verse (1–${manifest.verseCount})...`}
              className="w-full rounded-full bg-white/[0.06] py-2.5 sm:py-2 pl-9 pr-9 text-xs font-medium text-zinc-100 placeholder-zinc-500 outline-none ring-1 ring-white/[0.08] focus:ring-emerald-500/50 transition"
            />
            {verseFilter && (
              <button
                type="button"
                onClick={() => setVerseFilter('')}
                aria-label="Clear verse filter"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-zinc-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Tracklist Header (Desktop) */}
        <div className="hidden sm:grid sm:grid-cols-[44px_1fr_92px_88px] items-center gap-4 px-4 py-2.5 text-[11px] font-bold uppercase tracking-wider text-zinc-500 border-b border-white/[0.05]">
          <div className="text-center">#</div>
          <div>Verse</div>
          <div className="text-right">Reference</div>
          <div className="flex items-center justify-end pr-1">
            <Clock3 className="h-3.5 w-3.5" />
          </div>
        </div>

        {/* Verse Track Rows */}
        <div className="mt-2.5 sm:mt-1.5 space-y-2 sm:space-y-0.5">
          {filteredTracks.map((track) => {
            const isTrackActive =
              currentTrack?.albumSlug === manifest.slug &&
              currentTrack.ayah === track.ayah;
            const isTrackPlaying = isTrackActive && isPlaying;
            const liked = isVerseLiked(track.verseKey);

            return (
              <VerseRow
                key={track.verseKey}
                track={track}
                albumName={manifest.name}
                reciterName={manifest.reciter.name}
                isTrackActive={isTrackActive}
                isTrackPlaying={isTrackPlaying}
                liked={liked}
                onPlay={handlePlayVerse}
                onToggleLike={handleToggleLikeTrack}
              />
            );
          })}

          {filteredTracks.length === 0 && (
            <div className="py-12 text-center text-sm text-zinc-400">
              No verses matching &ldquo;{verseFilter}&rdquo; in {manifest.name}.
            </div>
          )}
        </div>

        {/* Previous / Next Chapter Navigation Cards */}
        <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-white/[0.07] pt-6">
          {prevAlbum ? (
            <button
              type="button"
              onClick={() => onOpenAlbum(prevAlbum.slug)}
              className="flex items-center gap-3.5 rounded-2xl bg-white/[0.04] p-3.5 text-left transition hover:bg-white/[0.09] active:scale-[0.99] ring-1 ring-white/[0.05]"
            >
              <ChevronLeft className="h-5 w-5 shrink-0 text-zinc-400" />
              <AlbumArtwork
                number={prevAlbum.number}
                name={prevAlbum.name}
                arabicName={prevAlbum.arabicName}
                size="sm"
              />
              <div className="min-w-0">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  Previous Chapter
                </div>
                <div className="truncate text-sm font-bold text-white">
                  {prevAlbum.number}. {prevAlbum.name}
                </div>
              </div>
            </button>
          ) : (
            <div />
          )}

          {nextAlbum && (
            <button
              type="button"
              onClick={() => onOpenAlbum(nextAlbum.slug)}
              className="flex items-center justify-end gap-3.5 rounded-2xl bg-white/[0.04] p-3.5 text-right transition hover:bg-white/[0.09] active:scale-[0.99] ring-1 ring-white/[0.05]"
            >
              <div className="min-w-0">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  Next Chapter
                </div>
                <div className="truncate text-sm font-bold text-white">
                  {nextAlbum.number}. {nextAlbum.name}
                </div>
              </div>
              <AlbumArtwork
                number={nextAlbum.number}
                name={nextAlbum.name}
                arabicName={nextAlbum.arabicName}
                size="sm"
              />
              <ChevronRight className="h-5 w-5 shrink-0 text-zinc-400" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
