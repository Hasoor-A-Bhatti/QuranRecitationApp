import {
  BookOpenText,
  CircleCheck,
  ChevronLeft,
  ChevronRight,
  Heart,
  Pause,
  Play,
  Search,
  Shuffle,
  StickyNote,
  Volume2,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { albumJobId, useDownloads } from '../context/DownloadsContext';
import { usePlayer } from '../context/PlayerContext';
import { fetchAlbumManifest } from '../data/catalogService';
import type { AlbumManifest, AlbumSummary, QueueTrack, VerseTrack } from '../types/quran';
import { formatLongDuration } from '../utils/format';
import { AlbumArtwork } from './AlbumArtwork';
import { AudioModePicker } from './AudioModeControl';
import { DownloadButton, DownloadedBadge } from './DownloadButton';
import { motion } from 'motion/react';
import { EqualizerBars } from './EqualizerBars';
import { LiveActiveArabicVerse } from './SyncedLyrics';
import { ProgressBar } from './Progress';
import { formatPercent } from '../utils/progress';

interface AlbumViewProps {
  slug: string;
  allAlbums: AlbumSummary[];
  onBack: () => void;
  onOpenAlbum: (slug: string) => void;
}

/** Set before navigating here to land on that verse (Library > Study Notes). */
export const verseJump = { key: null as string | null };

interface VerseRowProps {
  track: VerseTrack;
  albumName: string;
  reciterName: string;
  isTrackActive: boolean;
  isTrackPlaying: boolean;
  activeStage: 'arabic' | 'urdu' | 'footnote';
  liked: boolean;
  completed: boolean;
  onToggleCompleted: (surah: number, ayah: number) => void;
  downloaded: boolean;
  onPlay: (ayah: number, isActive: boolean) => void;
  onToggleLike: (track: VerseTrack) => void;
  hasNote: boolean;
  onOpenNote: (verseKey: string) => void;
}

const VerseRow = React.memo(function VerseRow({
  track,
  albumName,
  reciterName,
  isTrackActive,
  isTrackPlaying,
  activeStage,
  liked,
  completed,
  onToggleCompleted,
  downloaded,
  onPlay,
  onToggleLike,
  hasNote,
  onOpenNote,
}: VerseRowProps) {
  const isUrduStage = isTrackActive && activeStage === 'urdu';
  const isFootnoteStage = isTrackActive && activeStage === 'footnote';
  return (
    <div
      id={`verse-${track.verseKey}`}
      role="button"
      tabIndex={0}
      onClick={() => onPlay(track.ayah, isTrackActive)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onPlay(track.ayah, isTrackActive);
        }
      }}
      className="verse-row-cv group flex cursor-pointer gap-3 pl-4 sm:pl-2 transition-colors active:bg-fill sm:hover:bg-fill/60 sm:rounded-lg"
    >
      {/* Track number / now-playing glyph */}
      <div className="flex w-7 shrink-0 items-start justify-center pt-[13px] text-[15px] tabular-nums text-label-2">
        {isTrackPlaying ? (
          <EqualizerBars playing className="h-3.5 w-3.5 mt-0.5" />
        ) : isTrackActive ? (
          <Volume2 className="h-4 w-4 text-accent" />
        ) : (
          <>
            <span className="sm:group-hover:hidden">{track.ayah}</span>
            <Play className="hidden sm:group-hover:block h-4 w-4 fill-current text-label" strokeWidth={0} />
          </>
        )}
      </div>

      <div className="min-w-0 flex-1 border-b-[0.5px] border-separator py-2.5 pr-4 sm:pr-2 group-last:border-b-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className={`truncate text-[17px] ${isTrackActive ? 'text-label font-semibold' : 'text-label'}`}>
              Verse {track.ayah}
            </span>
            {isFootnoteStage && (
              <span className="shrink-0 text-[11px] font-semibold uppercase tracking-wide text-accent">
                Footnote
              </span>
            )}
            {isUrduStage && (
              <span className="shrink-0 text-[11px] font-semibold uppercase tracking-wide text-label-2">
                Urdu
              </span>
            )}
            <span className="hidden sm:inline truncate text-[13px] text-label-2">
              {albumName} · {track.verseKey}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {downloaded && <DownloadedBadge />}
            <span className="text-[13px] tabular-nums text-label-2">{track.durationFormatted}</span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleCompleted(track.surah, track.ayah);
              }}
              onKeyDown={(e) => e.stopPropagation()}
              aria-pressed={completed}
              aria-label={`Verse ${track.verseKey} completed`}
              title={completed ? 'Completed' : 'Mark as completed'}
              className={`-my-2 -mr-2 flex h-11 w-11 items-center justify-center rounded-full transition active:scale-90 ${
                completed ? 'text-accent' : 'text-label-3 hover:text-label-2'
              }`}
            >
              <CircleCheck className="h-[18px] w-[18px]" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenNote(track.verseKey);
              }}
              onKeyDown={(e) => e.stopPropagation()}
              aria-label={hasNote ? `Edit note for verse ${track.verseKey}` : `Add note to verse ${track.verseKey}`}
              className={`-my-2 -mr-2 flex h-11 w-11 items-center justify-center rounded-full transition active:scale-90 ${
                hasNote ? 'text-accent' : 'text-label-3 hover:text-label-2'
              }`}
            >
              <StickyNote className="h-[18px] w-[18px]" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleLike(track);
              }}
              onKeyDown={(e) => e.stopPropagation()}
              aria-label={liked ? `Remove verse ${track.verseKey} from liked` : `Like verse ${track.verseKey}`}
              className={`-my-2 -mr-2 flex h-11 w-11 items-center justify-center rounded-full transition active:scale-90 ${
                liked ? 'text-accent' : 'text-label-2/70 hover:text-label-2'
              }`}
            >
              <Heart className={`h-[18px] w-[18px] ${liked ? 'fill-current' : ''}`} />
            </button>
          </div>
        </div>

        {track.arabicText ? (
          <div
            dir="rtl"
            className={`mt-1 w-full text-right leading-[2] ${
              isTrackActive ? 'text-[22px] sm:text-2xl' : 'font-arabic text-[20px] sm:text-xl text-label'
            }`}
          >
            {isTrackActive ? (
              <LiveActiveArabicVerse
                text={track.arabicText}
                segments={track.segments}
                fallbackDurationSec={track.durationSeconds}
                isPlaying={isTrackPlaying}
                playbackStage={activeStage}
              />
            ) : (
              track.arabicText
            )}
          </div>
        ) : (
          <div className="truncate text-[13px] text-label-2">{reciterName}</div>
        )}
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
    setLyricsOpen,
    setNowPlayingOpen,
    isFavoriteChapter,
    toggleFavoriteChapter,
    isVerseLiked,
    toggleLikeVerse,
    completedSet,
    chapterProgress,
    toggleVerseCompleted,
    markChapterCompleted,
    verseNotes,
    openVerseNote,
  } = usePlayer();
  const downloads = useDownloads();
  const { isVerseDownloaded } = downloads;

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

  useEffect(() => {
    if (!manifest || !verseJump.key) return;
    const row = document.getElementById(`verse-${verseJump.key}`);
    if (!row) return;
    verseJump.key = null;
    row.scrollIntoView({ block: 'center' });
  }, [manifest, loading]);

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
          <div className="h-56 w-56 rounded-xl bg-fill" />
          <div className="space-y-3 w-full max-w-md">
            <div className="h-4 w-28 rounded bg-fill mx-auto sm:mx-0" />
            <div className="h-9 w-56 rounded bg-fill mx-auto sm:mx-0" />
            <div className="h-4 w-44 rounded bg-fill mx-auto sm:mx-0" />
          </div>
        </div>
        <div className="space-y-2.5 pt-2">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="h-20 sm:h-16 rounded-lg bg-grouped" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !manifest) {
    return (
      <div className="flex flex-col items-center justify-center py-20 px-4 text-center">
        <p className="text-label-2 font-semibold">{error || 'Chapter not found'}</p>
        <button
          type="button"
          onClick={onBack}
          className="mt-4 inline-flex h-11 items-center justify-center rounded-full bg-fill px-6 text-[15px] font-semibold text-accent transition active:scale-95"
        >
          Go back
        </button>
      </div>
    );
  }

  const isThisAlbumActive = activeAlbumSlug === manifest.slug;
  const isThisAlbumPlaying = isThisAlbumActive && isPlaying;
  const progress = chapterProgress(manifest.number, manifest.verseCount);
  const isRead = progress.completed === progress.total;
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

  const glassIconBtn =
    'liquid flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-label transition active:scale-90';

  return (
    <div className="relative min-h-full pb-12">
      {/* Sticky glass nav bar (appears once the hero scrolls away) */}
      <div className="sticky top-0 z-20 h-0 overflow-visible">
        <div
          aria-hidden={!showStickyBar}
          className={`transition-opacity duration-200 ${
            showStickyBar ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
          }`}
        >
          <div className="glass-bar grid grid-cols-[auto_1fr_auto] items-center gap-2 px-2 sm:px-4 pt-[calc(0.25rem+env(safe-area-inset-top,0px))] pb-1">
            <button
              type="button"
              tabIndex={showStickyBar ? 0 : -1}
              onClick={onBack}
              aria-label="Back"
              className="flex h-11 w-11 items-center justify-center rounded-full text-accent active:bg-fill transition"
            >
              <ChevronLeft className="h-7 w-7" strokeWidth={2.2} />
            </button>
            <div className="min-w-0 text-center">
              <div className="truncate text-[17px] font-semibold text-label">{manifest.name}</div>
            </div>
            <button
              type="button"
              tabIndex={showStickyBar ? 0 : -1}
              onClick={handlePlayAlbumButton}
              aria-label={isThisAlbumPlaying ? `Pause ${manifest.name}` : `Play ${manifest.name}`}
              className="flex h-11 w-11 items-center justify-center rounded-full text-accent active:bg-fill transition"
            >
              {isThisAlbumPlaying ? (
                <Pause className="h-6 w-6 fill-current" strokeWidth={0} />
              ) : (
                <Play className="h-6 w-6 fill-current ml-0.5" strokeWidth={0} />
              )}
            </button>
          </div>
        </div>
      </div>

      <div className="relative z-10 mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 pt-2 sm:pt-6">
        {/* Top floating glass controls: back + secondary actions */}
        <div className="mb-3 sm:mb-5 flex items-center justify-between gap-2 pt-safe">
          <button type="button" onClick={onBack} aria-label="Back" className={glassIconBtn}>
            <ChevronLeft className="h-6 w-6" strokeWidth={2.2} />
          </button>

          <div className="flex items-center gap-2">
            <AudioModePicker variant="icon" align="right" />
            <button
              type="button"
              onClick={handleOpenLiveArabic}
              aria-label="Open live Arabic view"
              title="Live Arabic"
              className={glassIconBtn}
            >
              <BookOpenText className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => toggleFavoriteChapter(manifest.slug)}
              aria-label={isFavorited ? 'Remove chapter from favorites' : 'Save chapter to favorites'}
              className={`${glassIconBtn} ${isFavorited ? '!text-accent' : ''}`}
            >
              <Heart className={`h-5 w-5 ${isFavorited ? 'fill-current' : ''}`} />
            </button>
            {downloads.supported && (
              <DownloadButton
                size="lg"
                label={manifest.name}
                status={downloads.getAlbumStatus(manifest)}
                onDownload={() => void downloads.downloadAlbum(manifest)}
                onCancel={() => void downloads.cancel(albumJobId(manifest.slug))}
                onRemove={() => void downloads.removeAlbum(manifest)}
                className="liquid"
              />
            )}
          </div>
        </div>

        {/* Hero: centred artwork + title block (side-by-side on wider screens) */}
        <div className="flex flex-col items-center gap-5 text-center sm:flex-row sm:items-end sm:gap-7 sm:text-left">
          <motion.div
            className="relative shrink-0"
            initial={{ scale: 0.92, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 320, damping: 30 }}
          >
            <AlbumArtwork
              number={manifest.number}
              name={manifest.name}
              arabicName={manifest.arabicName}
              size="lg"
              className="h-[min(68vw,270px)] w-[min(68vw,270px)] sm:h-56 sm:w-56 lg:h-60 lg:w-60 rounded-[12px] shadow-[0_24px_48px_-16px_rgba(0,0,0,0.8)]"
            />
          </motion.div>

          <div className="w-full min-w-0 flex-1">
            <h1 className="text-[22px] sm:text-[28px] lg:text-[34px] font-bold leading-tight tracking-[-0.01em] text-label">
              {manifest.name}
            </h1>
            <p className="mt-0.5 text-[20px] sm:text-[22px] leading-tight text-accent">
              {manifest.reciter.name}
            </p>
            <p className="mt-1.5 text-[12px] font-semibold uppercase tracking-[0.02em] text-label-2">
              {manifest.englishTitle} · {manifest.revelationType} · {manifest.verseCount} verses
              {translationMode === 'urdu' && ' · Urdu'}
              {translationMode === 'urdu_footnotes' && ' · Urdu + Footnotes'}
            </p>

            {/* Play / Shuffle: crisp Apple-style tinted buttons (zero WebGL overhead, light & dark native) */}
            <div className="mt-5 flex gap-3 sm:max-w-sm">
              <button
                type="button"
                onClick={handlePlayAlbumButton}
                aria-label={isThisAlbumPlaying ? `Pause ${manifest.name}` : `Play ${manifest.name}`}
                className="inline-flex h-[50px] flex-1 items-center justify-center gap-2 rounded-[12px] bg-fill-2 px-4 text-[17px] font-semibold text-accent transition-[background-color,transform] duration-150 hover:bg-grouped-2 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
              >
                {isThisAlbumPlaying ? (
                  <Pause className="h-5 w-5 fill-current" strokeWidth={0} />
                ) : (
                  <Play className="h-5 w-5 fill-current" strokeWidth={0} />
                )}
                <span>{isThisAlbumPlaying ? 'Pause' : 'Play'}</span>
              </button>
              <button
                type="button"
                onClick={toggleShuffle}
                aria-label="Toggle shuffle"
                aria-pressed={shuffle}
                className={`inline-flex h-[50px] flex-1 items-center justify-center gap-2 rounded-[12px] px-4 text-[17px] font-semibold transition-[background-color,color,transform] duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                  shuffle ? 'bg-accent text-white shadow-sm' : 'bg-fill-2 text-accent hover:bg-grouped-2'
                }`}
              >
                <Shuffle className="h-5 w-5" strokeWidth={2.4} />
                <span>Shuffle</span>
              </button>
            </div>
          </div>
        </div>

        {/* Sentinel for sticky scrolled header */}
        <div ref={heroSentinelRef} className="h-1 w-full" aria-hidden="true" />

        <div className="mt-3 flex items-center gap-3">
          {progress.completed > 0 && (
            <div className="min-w-0 flex-1 sm:max-w-xs">
              <p className="text-[13px] tabular-nums text-label-2">
                {progress.completed} of {progress.total} verses · {formatPercent(progress.percent)}
              </p>
              <ProgressBar percent={progress.percent} className="mt-1" />
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              const question = isRead
                ? `Mark all of ${manifest.name} as unread?`
                : `Mark all ${manifest.verseCount} verses of ${manifest.name} as completed?`;
              if (window.confirm(question)) markChapterCompleted(manifest.slug, manifest.verseCount, !isRead);
            }}
            className="ml-auto h-11 shrink-0 rounded-full px-2 text-[15px] font-semibold text-accent active:opacity-60"
          >
            {isRead ? 'Mark Unread' : 'Mark as Read'}
          </button>
        </div>

        {/* Jump-to-verse search field */}
        <div className="relative mt-4 sm:mt-6 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-label-2" />
          <input
            type="text"
            inputMode="search"
            value={verseFilter}
            onChange={(e) => setVerseFilter(e.target.value)}
            placeholder={`Find a verse (1–${manifest.verseCount})`}
            className="h-10 w-full rounded-[10px] bg-fill pl-9 pr-11 text-base sm:text-[15px] text-label placeholder-label-2 outline-none focus:ring-2 focus:ring-accent/40 transition"
          />
          {verseFilter && (
            <button
              type="button"
              onClick={() => setVerseFilter('')}
              aria-label="Clear verse filter"
              className="absolute right-0 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-full text-label-2 active:scale-95 transition"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Verse list: plain rows with inset hairlines */}
        <div className="-mx-4 sm:mx-0 mt-3">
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
                activeStage={isTrackActive ? playbackStage : 'arabic'}
                liked={liked}
                completed={completedSet.has(track.verseKey)}
                onToggleCompleted={toggleVerseCompleted}
                downloaded={isVerseDownloaded(track.surah, track.ayah)}
                onPlay={handlePlayVerse}
                onToggleLike={handleToggleLikeTrack}
                hasNote={Boolean(verseNotes[track.verseKey])}
                onOpenNote={openVerseNote}
              />
            );
          })}

          {filteredTracks.length === 0 && (
            <div className="py-12 text-center text-[15px] text-label-2">
              No verses matching &ldquo;{verseFilter}&rdquo; in {manifest.name}.
            </div>
          )}
        </div>

        <p className="mt-4 text-[15px] text-label-2">
          {manifest.verseCount} verses, {formatLongDuration(manifest.totalDurationSeconds)}
          <br />
          <span className="font-arabic text-[17px]" dir="rtl">{manifest.arabicName}</span> · {manifest.reciter.name}
        </p>

        {/* Previous / Next chapter */}
        <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-3">
          {prevAlbum ? (
            <button
              type="button"
              onClick={() => onOpenAlbum(prevAlbum.slug)}
              className="flex items-center gap-3 rounded-xl bg-grouped p-3 text-left transition active:bg-fill-2"
            >
              <ChevronLeft className="h-5 w-5 shrink-0 text-label-3" />
              <AlbumArtwork
                number={prevAlbum.number}
                name={prevAlbum.name}
                arabicName={prevAlbum.arabicName}
                size="sm"
                className="rounded-md"
              />
              <div className="min-w-0">
                <div className="text-[13px] text-label-2">Previous Chapter</div>
                <div className="truncate text-[15px] font-semibold text-label">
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
              className="flex items-center justify-end gap-3 rounded-xl bg-grouped p-3 text-right transition active:bg-fill-2"
            >
              <div className="min-w-0">
                <div className="text-[13px] text-label-2">Next Chapter</div>
                <div className="truncate text-[15px] font-semibold text-label">
                  {nextAlbum.number}. {nextAlbum.name}
                </div>
              </div>
              <AlbumArtwork
                number={nextAlbum.number}
                name={nextAlbum.name}
                arabicName={nextAlbum.arabicName}
                size="sm"
                className="rounded-md"
              />
              <ChevronRight className="h-5 w-5 shrink-0 text-label-3" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
