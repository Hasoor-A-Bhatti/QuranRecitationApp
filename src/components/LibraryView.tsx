import { Clock, Heart, Play, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import { usePlayer } from '../context/PlayerContext';
import type { AlbumSummary } from '../types/quran';
import { AlbumArtwork } from './AlbumArtwork';
import { AlbumCard } from './AlbumCard';
import { EqualizerBars } from './EqualizerBars';

interface LibraryViewProps {
  albums: AlbumSummary[];
  onOpenAlbum: (slug: string) => void;
}

type LibraryTab = 'chapters' | 'verses' | 'recent';

export function LibraryView({ albums, onOpenAlbum }: LibraryViewProps) {
  const {
    favoriteChapters,
    likedVerses,
    recentChapters,
    currentTrack,
    isPlaying,
    playAlbum,
    togglePlay,
  } = usePlayer();

  const [tab, setTab] = useState<LibraryTab>('chapters');

  const albumBySlug = useMemo(
    () => new Map(albums.map((a) => [a.slug, a])),
    [albums]
  );

  const savedAlbums = useMemo(
    () =>
      favoriteChapters
        .map((s) => albumBySlug.get(s))
        .filter((a): a is AlbumSummary => Boolean(a)),
    [albumBySlug, favoriteChapters]
  );

  const recentAlbums = useMemo(
    () =>
      recentChapters
        .map((s) => albumBySlug.get(s))
        .filter((a): a is AlbumSummary => Boolean(a)),
    [albumBySlug, recentChapters]
  );

  const tabs: { id: LibraryTab; label: string; count: number }[] = [
    { id: 'chapters', label: 'Saved Chapters', count: savedAlbums.length },
    { id: 'verses', label: 'Liked Verses', count: likedVerses.length },
    { id: 'recent', label: 'Recently Played', count: recentAlbums.length },
  ];

  return (
    <div className="mx-auto max-w-6xl px-3.5 sm:px-6 lg:px-8 pt-4 sm:pt-7 pb-12 space-y-6">
      <header className="pt-safe">
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
          Your Library
        </h1>
        <p className="mt-1 text-xs sm:text-sm text-zinc-400">
          Your saved chapters, bookmarked verses, and listening history
        </p>

        <div className="mt-4 flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex shrink-0 items-center gap-2 rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                tab === t.id
                  ? 'bg-emerald-500 text-zinc-950'
                  : 'bg-white/[0.06] text-zinc-300 hover:bg-white/[0.12]'
              }`}
            >
              <span>{t.label}</span>
              <span
                className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                  tab === t.id ? 'bg-black/20 text-zinc-950' : 'bg-white/10 text-zinc-400'
                }`}
              >
                {t.count}
              </span>
            </button>
          ))}
        </div>
      </header>

      {tab === 'chapters' &&
        (savedAlbums.length > 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4">
            {savedAlbums.map((album) => (
              <AlbumCard key={album.slug} album={album} onOpen={onOpenAlbum} />
            ))}
          </div>
        ) : (
          <EmptyState
            icon={Heart}
            title="No saved chapters yet"
            description="Tap the heart icon on any Surah album to pin it here for quick access."
          />
        ))}

      {tab === 'verses' &&
        (likedVerses.length > 0 ? (
          <div className="space-y-1">
            {likedVerses.map((v) => {
              const isCurrent =
                currentTrack?.albumSlug === v.albumSlug &&
                currentTrack.ayah === v.ayah;
              const isVersePlaying = isCurrent && isPlaying;
              return (
                <div
                  key={v.verseKey}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    if (isCurrent) togglePlay();
                    else void playAlbum(v.albumSlug, v.ayah);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      if (isCurrent) togglePlay();
                      else void playAlbum(v.albumSlug, v.ayah);
                    }
                  }}
                  className={`group flex items-center gap-3.5 rounded-xl px-3 py-2.5 transition cursor-pointer ${
                    isCurrent
                      ? 'bg-emerald-500/[0.12] ring-1 ring-emerald-500/20'
                      : 'hover:bg-white/[0.06]'
                  }`}
                >
                  <AlbumArtwork
                    number={v.albumNumber}
                    name={v.albumName}
                    arabicName={v.albumArabicName}
                    size="xs"
                  />
                  <div className="min-w-0 flex-1">
                    <div
                      className={`truncate text-sm font-semibold ${
                        isCurrent ? 'text-emerald-400' : 'text-zinc-100'
                      }`}
                    >
                      {v.title}
                    </div>
                    <div className="truncate text-xs text-zinc-400">
                      Surah {v.albumNumber} • Ayah {v.verseKey} • Mishary Rashid Alafasy
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    {isVersePlaying ? (
                      <EqualizerBars playing />
                    ) : (
                      <Play className="h-4 w-4 text-zinc-400 group-hover:text-white fill-current" />
                    )}
                    <span className="w-10 text-right text-xs tabular-nums text-zinc-400">
                      {v.durationFormatted}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <EmptyState
            icon={Sparkles}
            title="No liked verses yet"
            description="Bookmark individual verses while listening to build your personal verse playlist."
          />
        ))}

      {tab === 'recent' &&
        (recentAlbums.length > 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4">
            {recentAlbums.map((album) => (
              <AlbumCard key={album.slug} album={album} onOpen={onOpenAlbum} />
            ))}
          </div>
        ) : (
          <EmptyState
            icon={Clock}
            title="No listening history yet"
            description="Chapters you listen to will appear here so you can jump right back in."
          />
        ))}
    </div>
  );
}

function EmptyState({
  icon: Icon,
  title,
  description,
}: {
  icon: typeof Heart;
  title: string;
  description: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/10 bg-white/[0.02] px-6 py-16 text-center">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-white/[0.06] text-zinc-400">
        <Icon className="h-5 w-5" />
      </div>
      <h3 className="text-base font-bold text-zinc-200">{title}</h3>
      <p className="mt-1 max-w-sm text-xs sm:text-sm text-zinc-500">{description}</p>
    </div>
  );
}
