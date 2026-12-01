import {
  ArrowLeft,
  BookOpenText,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Heart,
  Languages,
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
  isUrduStage: boolean;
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
  isUrduStage,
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
      className={`verse-row-cv group rounded-3xl sm:rounded-2xl px-4 py-3.5 transition-colors cursor-pointer ${
        isTrackActive
          ? isUrduStage
            ? 'bg-indigo-600/[0.08] ring-1 ring-indigo-600/30 backdrop-blur-xl shadow-sm'
            : 'bg-emerald-600/[0.10] ring-1 ring-emerald-600/30 backdrop-blur-xl shadow-sm'
          : 'bg-white/75 sm:bg-transparent backdrop-blur-md sm:backdrop-blur-none hover:bg-white/95 sm:hover:bg-white/70 active:bg-white ring-1 ring-slate-900/[0.08] sm:ring-0 shadow-[0_2px_12px_rgba(15,23,42,0.04)] sm:shadow-none'
      }`}
    >
      {/* MOBILE-OPTIMIZED CARD LAYOUT (< sm): Full-width uncluttered Arabic text */}
      <div className="sm:hidden space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`inline-flex h-6 min-w-[2.5rem] shrink-0 items-center justify-center rounded-full px-2 text-[11px] font-bold tabular-nums ${
                isTrackActive
                  ? isUrduStage
                    ? 'bg-indigo-600/15 text-indigo-700'
                    : 'bg-emerald-600/15 text-emerald-700'
                  : 'bg-slate-900/[0.06] text-slate-700'
              }`}
            >
              {track.verseKey}
            </span>
            <span
              className={`truncate text-xs font-semibold ${
                isTrackActive
                  ? isUrduStage
                    ? 'text-indigo-700'
                    : 'text-emerald-700'
                  : 'text-slate-600'
              }`}
            >
              Verse {track.ayah}
            </span>
            {isTrackPlaying && <EqualizerBars playing className="h-3 w-3 shrink-0" />}
            {isUrduStage && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-indigo-600/12 px-2 py-0.5 text-[10px] font-bold text-indigo-700 ring-1 ring-indigo-600/25">
                <Languages className="h-2.5 w-2.5" />
                Urdu
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <span className="text-[11px] font-medium tabular-nums text-slate-500 mr-1">
              {track.durationFormatted}
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleLike(track);
              }}
              onKeyDown={(e) => e.stopPropagation()}
              aria-label={liked ? `Remove verse ${track.verseKey} from liked` : `Like verse ${track.verseKey}`}
              className={`flex h-11 w-11 items-center justify-center rounded-full transition active:scale-90 ${
                liked ? 'text-emerald-600' : 'text-slate-400 hover:text-slate-700 active:text-slate-900'
              }`}
            >
              <Heart className={`h-4.5 w-4.5 ${liked ? 'fill-current' : ''}`} />
            </button>
          </div>
        </div>

        {track.arabicText && (
          <div
            dir="rtl"
            className={`w-full text-right leading-[2.05] ${
              isTrackActive
                ? 'text-[22px]'
                : 'font-arabic text-[20px] text-slate-900'
            }`}
          >
            {isTrackActive ? (
              <LiveActiveArabicVerse
                text={track.arabicText}
                segments={track.segments}
                fallbackDurationSec={track.durationSeconds}
                isPlaying={isTrackPlaying}
                playbackStage={isUrduStage ? 'urdu' : 'arabic'}
              />
            ) : (
              track.arabicText
            )}
          </div>
        )}
      </div>

      {/* DESKTOP / TABLET APPLE MUSIC–STYLE TRACK ROW (>= sm) */}
      <div className="hidden sm:grid sm:grid-cols-[44px_1fr_92px_100px] items-center gap-4">
        <div className="flex items-center justify-center text-sm font-medium tabular-nums text-slate-500">
          {isTrackPlaying ? (
            <EqualizerBars playing />
          ) : isTrackActive ? (
            <Play className={`h-4 w-4 fill-current ${isUrduStage ? 'text-indigo-600' : 'text-emerald-600'}`} />
          ) : (
            <>
              <span className="group-hover:hidden">{track.ayah}</span>
              <Play className="hidden group-hover:block h-4 w-4 fill-current text-slate-900" />
            </>
          )}
        </div>

        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2">
            <span
              className={`truncate text-sm font-semibold ${
                isTrackActive
                  ? isUrduStage
                    ? 'text-indigo-700'
                    : 'text-emerald-700'
                  : 'text-slate-900'
              }`}
            >
              {albumName} — Verse {track.ayah}
            </span>
            {isUrduStage && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-indigo-600/12 px-2 py-0.5 text-[10px] font-bold text-indigo-700 ring-1 ring-indigo-600/25">
                <Languages className="h-2.5 w-2.5" />
                Urdu Translation
              </span>
            )}
          </div>
          {track.arabicText ? (
            <div
              dir="rtl"
              className={`text-right leading-relaxed ${
                isTrackActive
                  ? 'text-xl'
                  : 'line-clamp-2 font-arabic text-lg text-slate-700 group-hover:text-slate-900'
              }`}
            >
              {isTrackActive ? (
                <LiveActiveArabicVerse
                  text={track.arabicText}
                  segments={track.segments}
                  fallbackDurationSec={track.durationSeconds}
                  isPlaying={isTrackPlaying}
                  playbackStage={isUrduStage ? 'urdu' : 'arabic'}
                />
              ) : (
                track.arabicText
              )}
            </div>
          ) : (
            <div className="truncate text-xs text-slate-500">{reciterName}</div>
          )}
        </div>

        <div className="text-right">
          <span className="rounded-md bg-slate-900/[0.06] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-slate-600">
            {track.verseKey}
          </span>
        </div>

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleLike(track);
            }}
            onKeyDown={(e) => e.stopPropagation()}
            aria-label={liked ? `Remove verse ${track.verseKey} from liked` : `Like verse ${track.verseKey}`}
            className={`flex h-11 w-11 items-center justify-center rounded-full transition ${
              liked
                ? 'text-emerald-600'
                : 'text-slate-400 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-slate-900'
            }`}
          >
            <Heart className={`h-4 w-4 ${liked ? 'fill-current' : ''}`} />
          </button>
          <span className="w-10 text-right text-xs font-medium tabular-nums text-slate-500">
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
    translationMode,
    playbackStage,
    playAlbumManifest,
    togglePlay,
    toggleShuffle,
    toggleTranslationMode,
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
        const rootTop = entry.rootBounds?.top ?? 0;
        setShowStickyBar(!entry.isIntersecting && entry.boundingClientRect.top < rootTop);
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
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-8 pt-safe animate-pulse space-y-6">
        <div className="flex flex-col sm:flex-row gap-6 items-center sm:items-end">
          <div className="h-44 w-44 rounded-2xl bg-slate-900/[0.08]" />
          <div className="space-y-3 w-full max-w-md">
            <div className="h-4 w-28 rounded bg-slate-900/[0.08] mx-auto sm:mx-0" />
            <div className="h-9 w-56 rounded bg-slate-900/[0.10] mx-auto sm:mx-0" />
            <div className="h-4 w-44 rounded bg-slate-900/[0.08] mx-auto sm:mx-0" />
          </div>
        </div>
        <div className="space-y-2.5 pt-2">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="h-20 sm:h-16 rounded-2xl bg-white/75 ring-1 ring-slate-900/[0.06]" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !manifest) {
    return (
      <div className="flex flex-col items-center justify-center py-20 px-4 text-center">
        <p className="text-slate-700 font-semibold">{error || 'Chapter not found'}</p>
        <button
          type="button"
          onClick={onBack}
          className="mt-4 inline-flex h-11 items-center justify-center rounded-full bg-slate-900 px-6 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800 active:scale-95"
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
      {/* Zero-layout-shift Sticky Compact Scrolled Header */}
      <div className="sticky top-0 z-20 h-0 overflow-visible">
        <div
          aria-hidden={!showStickyBar}
          className={`transition-all duration-200 ${
            showStickyBar
              ? 'opacity-100 translate-y-0 pointer-events-auto'
              : 'opacity-0 -translate-y-2 pointer-events-none'
          }`}
        >
          <div className="glass-dock flex items-center justify-between gap-2.5 sm:gap-3 border-b border-slate-900/[0.08] px-3.5 sm:px-6 pt-[calc(0.625rem+env(safe-area-inset-top,0px))] pb-2.5">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                tabIndex={showStickyBar ? 0 : -1}
                onClick={onBack}
                aria-label="Back"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/80 text-slate-900 ring-1 ring-slate-900/[0.1] shadow-sm hover:bg-white active:scale-95 transition"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
              <div className="min-w-0">
                <div className="truncate text-sm font-extrabold text-slate-900">
                  {manifest.number}. {manifest.name}
                </div>
                <div className="truncate text-xs text-slate-600">
                  {manifest.verseCount} verses • {manifest.arabicName}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                tabIndex={showStickyBar ? 0 : -1}
                onClick={handleOpenLiveArabic}
                aria-label="Open live Arabic view"
                className="flex h-11 items-center gap-2 rounded-2xl bg-white/80 px-3.5 text-xs font-bold text-slate-900 ring-1 ring-slate-900/[0.1] shadow-sm hover:bg-white active:scale-95 transition"
              >
                <BookOpenText className="h-4 w-4 text-emerald-600" />
                <span>Arabic</span>
              </button>
              <button
                type="button"
                tabIndex={showStickyBar ? 0 : -1}
                onClick={handlePlayAlbumButton}
                aria-label={isThisAlbumPlaying ? `Pause ${manifest.name}` : `Play ${manifest.name}`}
                className={`flex h-11 w-11 items-center justify-center rounded-2xl shadow-md active:scale-95 transition ${
                  isThisAlbumPlaying
                    ? 'bg-emerald-600 text-white shadow-emerald-900/20'
                    : 'bg-slate-900 text-white shadow-slate-900/20'
                }`}
              >
                {isThisAlbumPlaying ? (
                  <Pause className="h-5 w-5 fill-current" />
                ) : (
                  <Play className="h-5 w-5 fill-current ml-0.5" />
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Luminous Light-Mode Apple Music Ambient Hero Wash */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-[420px] sm:h-[460px] opacity-65"
        style={{
          background: `linear-gradient(180deg, ${palette.ambient} 0%, rgba(244, 246, 249, 0.45) 62%, rgba(244, 246, 249, 0) 100%)`,
        }}
      />

      <div className="relative z-10 mx-auto max-w-6xl px-3.5 sm:px-6 lg:px-8 pt-3.5 sm:pt-6">
        {/* Top Navigation Row */}
        <div className="mb-4 sm:mb-5 flex items-center justify-between pt-safe">
          <button
            type="button"
            onClick={onBack}
            className="glass-pill inline-flex h-11 items-center gap-2 rounded-2xl bg-white/75 px-4 text-sm font-bold text-slate-900 ring-1 ring-slate-900/[0.1] shadow-sm transition hover:bg-white active:scale-95"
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
                className="glass-pill flex h-11 w-11 items-center justify-center rounded-2xl bg-white/75 text-slate-900 ring-1 ring-slate-900/[0.1] shadow-sm transition hover:bg-white active:scale-95"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
            )}
            {nextAlbum && (
              <button
                type="button"
                onClick={() => onOpenAlbum(nextAlbum.slug)}
                title={`Next: ${nextAlbum.number}. ${nextAlbum.name}`}
                aria-label={`Next chapter: ${nextAlbum.name}`}
                className="glass-pill flex h-11 w-11 items-center justify-center rounded-2xl bg-white/75 text-slate-900 ring-1 ring-slate-900/[0.1] shadow-sm transition hover:bg-white active:scale-95"
              >
                <ChevronRight className="h-5 w-5" />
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
            className="h-40 w-40 sm:h-52 sm:w-52 lg:h-56 lg:w-56 shadow-2xl shadow-slate-900/20"
          />

          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 text-[11px] font-bold uppercase tracking-widest text-slate-700">
              <span className="rounded-full bg-white/75 px-3 py-1 backdrop-blur-md ring-1 ring-slate-900/[0.08] shadow-sm">
                Chapter {String(manifest.number).padStart(3, '0')}
              </span>
              <span className="rounded-full bg-white/75 px-3 py-1 backdrop-blur-md ring-1 ring-slate-900/[0.08] shadow-sm">
                {manifest.revelationType}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-4">
              <h1 className="text-2xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-slate-900">
                {manifest.name}
              </h1>
              <span
                dir="rtl"
                className="font-arabic text-2xl sm:text-3xl lg:text-4xl font-bold text-slate-800"
              >
                {manifest.arabicName}
              </span>
            </div>

            <p className="text-sm sm:text-base font-medium text-slate-700">
              {manifest.englishTitle}
            </p>

            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-2 gap-y-1 pt-0.5 text-xs sm:text-sm text-slate-600">
              <span className="font-semibold text-slate-900">{manifest.reciter.name}</span>
              <span className="text-slate-400">•</span>
              <span>{manifest.verseCount} verses</span>
              <span className="text-slate-400">•</span>
              <span>{formatLongDuration(manifest.totalDurationSeconds)}</span>
            </div>
          </div>
        </div>

        {/* Sentinel for sticky scrolled header */}
        <div ref={heroSentinelRef} className="h-1 w-full" aria-hidden="true" />

        {/* Action Toolbar (Large Driving-Friendly Glass Controls) */}
        <div className="mt-5 sm:mt-7 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3.5 border-b border-slate-900/[0.08] pb-5">
          <div className="flex items-center justify-between sm:justify-start gap-2 sm:gap-3">
            <div className="flex items-center gap-2 sm:gap-3">
              <button
                type="button"
                onClick={handlePlayAlbumButton}
                className={`flex h-13 w-13 sm:h-15 sm:w-15 shrink-0 items-center justify-center rounded-full shadow-xl transition hover:scale-105 active:scale-95 ${
                  isThisAlbumPlaying
                    ? 'bg-emerald-600 text-white shadow-emerald-900/25'
                    : 'bg-slate-900 text-white shadow-slate-900/25'
                }`}
                aria-label={isThisAlbumPlaying ? `Pause ${manifest.name}` : `Play ${manifest.name}`}
              >
                {isThisAlbumPlaying ? (
                  <Pause className="h-6 w-6 sm:h-7 sm:w-7 fill-current" />
                ) : (
                  <Play className="h-6 w-6 sm:h-7 sm:w-7 fill-current ml-0.5" />
                )}
              </button>

              <button
                type="button"
                onClick={toggleShuffle}
                aria-label="Toggle shuffle"
                className={`flex h-11 w-11 sm:h-12 sm:w-12 shrink-0 items-center justify-center rounded-2xl ring-1 shadow-sm transition active:scale-95 ${
                  shuffle
                    ? 'bg-emerald-600 text-white ring-emerald-600 shadow-emerald-900/20'
                    : 'glass-pill bg-white/80 text-slate-800 ring-slate-900/[0.1] hover:bg-white'
                }`}
              >
                <Shuffle className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
              </button>

              <button
                type="button"
                onClick={() => toggleFavoriteChapter(manifest.slug)}
                aria-label={isFavorited ? 'Remove chapter from favorites' : 'Save chapter to favorites'}
                className={`flex h-11 w-11 sm:h-12 sm:w-12 shrink-0 items-center justify-center rounded-2xl ring-1 shadow-sm transition active:scale-95 ${
                  isFavorited
                    ? 'bg-emerald-600 text-white ring-emerald-600 shadow-emerald-900/20'
                    : 'glass-pill bg-white/80 text-slate-800 ring-slate-900/[0.1] hover:bg-white'
                }`}
              >
                <Heart className={`h-4.5 w-4.5 sm:h-5 sm:w-5 ${isFavorited ? 'fill-current' : ''}`} />
              </button>
            </div>

            <div className="flex items-center gap-2">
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
                className={`inline-flex h-11 sm:h-12 shrink-0 items-center gap-1.5 rounded-2xl px-2.5 sm:px-4 text-xs sm:text-sm font-bold ring-1 shadow-sm transition active:scale-95 ${
                  translationMode === 'urdu'
                    ? 'bg-indigo-600/15 text-indigo-700 ring-indigo-600/35'
                    : 'glass-pill bg-white/80 text-slate-800 ring-slate-900/[0.1] hover:bg-white'
                }`}
              >
                <Languages className="h-4 w-4 shrink-0" />
                <span>Urdu</span>
              </button>

              <button
                type="button"
                onClick={handleOpenLiveArabic}
                className="glass-pill inline-flex h-11 sm:h-12 shrink-0 items-center gap-1.5 sm:gap-2 rounded-2xl bg-white/80 px-2.5 sm:px-5 text-xs sm:text-sm font-bold text-slate-900 ring-1 ring-slate-900/[0.1] shadow-sm transition hover:bg-emerald-50 hover:text-emerald-800 hover:ring-emerald-600/30 active:scale-95"
              >
                <BookOpenText className="h-4 w-4 sm:h-4.5 sm:w-4.5 shrink-0 text-emerald-600" />
                <span className="sm:hidden">Arabic</span>
                <span className="hidden sm:inline">Live Arabic</span>
              </button>
            </div>
          </div>

          {/* Inline Jump-to-Verse Search */}
          <div className="relative w-full sm:w-60">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              inputMode="search"
              value={verseFilter}
              onChange={(e) => setVerseFilter(e.target.value)}
              placeholder={`Jump to verse (1–${manifest.verseCount})...`}
              className="h-11 w-full rounded-full bg-white/80 pl-10 pr-11 text-base sm:text-sm font-medium text-slate-900 placeholder-slate-400 outline-none ring-1 ring-slate-900/[0.08] shadow-sm focus:bg-white focus:ring-emerald-600/50 transition"
            />
            {verseFilter && (
              <button
                type="button"
                onClick={() => setVerseFilter('')}
                aria-label="Clear verse filter"
                className="absolute right-0.5 top-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center rounded-full text-slate-400 hover:bg-slate-900/[0.06] hover:text-slate-900 active:scale-95 transition"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Tracklist Header (Desktop) */}
        <div className="hidden sm:grid sm:grid-cols-[44px_1fr_92px_100px] items-center gap-4 px-4 py-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-900/[0.07]">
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
                isUrduStage={isTrackActive && playbackStage === 'urdu'}
                liked={liked}
                onPlay={handlePlayVerse}
                onToggleLike={handleToggleLikeTrack}
              />
            );
          })}

          {filteredTracks.length === 0 && (
            <div className="py-12 text-center text-sm text-slate-500">
              No verses matching &ldquo;{verseFilter}&rdquo; in {manifest.name}.
            </div>
          )}
        </div>

        {/* Previous / Next Chapter Navigation Cards */}
        <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-slate-900/[0.08] pt-6">
          {prevAlbum ? (
            <button
              type="button"
              onClick={() => onOpenAlbum(prevAlbum.slug)}
              className="flex items-center gap-3.5 rounded-2xl bg-white/75 backdrop-blur-xl p-3.5 text-left transition hover:bg-white active:scale-[0.99] ring-1 ring-slate-900/[0.08] shadow-sm"
            >
              <ChevronLeft className="h-5 w-5 shrink-0 text-slate-400" />
              <AlbumArtwork
                number={prevAlbum.number}
                name={prevAlbum.name}
                arabicName={prevAlbum.arabicName}
                size="sm"
              />
              <div className="min-w-0">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Previous Chapter
                </div>
                <div className="truncate text-sm font-bold text-slate-900">
                  {prevAlbum.number}. {prevAlbum.name}
                </div>
              </div>
            </button>
          ) : (
            <div className="hidden sm:block" />
          )}

          {nextAlbum && (
            <button
              type="button"
              onClick={() => onOpenAlbum(nextAlbum.slug)}
              className="flex items-center justify-end gap-3.5 rounded-2xl bg-white/75 backdrop-blur-xl p-3.5 text-right transition hover:bg-white active:scale-[0.99] ring-1 ring-slate-900/[0.08] shadow-sm"
            >
              <div className="min-w-0">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Next Chapter
                </div>
                <div className="truncate text-sm font-bold text-slate-900">
                  {nextAlbum.number}. {nextAlbum.name}
                </div>
              </div>
              <AlbumArtwork
                number={nextAlbum.number}
                name={nextAlbum.name}
                arabicName={nextAlbum.arabicName}
                size="sm"
              />
              <ChevronRight className="h-5 w-5 shrink-0 text-slate-400" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
