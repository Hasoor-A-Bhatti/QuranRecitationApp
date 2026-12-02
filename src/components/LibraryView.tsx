import { Clock, Heart, Languages, LogOut, Play, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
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
  const { user, signOut } = useAuth();
  const {
    favoriteChapters,
    likedVerses,
    recentChapters,
    currentTrack,
    isPlaying,
    playbackStage,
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
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
              Your Library
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-slate-600">
              Your saved chapters, bookmarked verses, and listening history
            </p>
          </div>
          {user && (
            <button
              type="button"
              onClick={() => void signOut()}
              aria-label="Sign out"
              className="lg:hidden glass-pill inline-flex h-11 shrink-0 items-center gap-1.5 rounded-2xl px-3 text-xs font-bold text-slate-700 hover:text-red-600 active:scale-95 transition"
            >
              <LogOut className="h-4 w-4" />
              <span>Sign out</span>
            </button>
          )}
        </div>

        <div className="-mx-3.5 px-3.5 sm:mx-0 sm:px-0 mt-4 flex items-center gap-2 overflow-x-auto py-1 no-scrollbar">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex h-11 shrink-0 items-center gap-2 rounded-full px-4 text-xs font-semibold transition active:scale-95 ${
                tab === t.id
                  ? 'bg-emerald-600 text-white shadow-md shadow-emerald-900/20'
                  : 'glass-pill text-slate-700 hover:bg-white/90 hover:text-slate-900'
              }`}
            >
              <span>{t.label}</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                  tab === t.id
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-900/[0.07] text-slate-600'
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
          <div className="glass-panel divide-y divide-slate-900/[0.07] rounded-3xl ring-1 ring-slate-900/[0.08] overflow-hidden">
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
                  className={`group flex min-h-16 items-center gap-3.5 px-3.5 sm:px-4 py-3 transition cursor-pointer ${
                    isCurrent
                      ? 'bg-emerald-600/[0.10]'
                      : 'hover:bg-slate-900/[0.03] active:bg-slate-900/[0.06]'
                  }`}
                >
                  <AlbumArtwork
                    number={v.albumNumber}
                    name={v.albumName}
                    arabicName={v.albumArabicName}
                    size="xs"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`truncate text-sm font-semibold ${
                          isCurrent
                            ? playbackStage === 'urdu'
                              ? 'text-indigo-700'
                              : 'text-emerald-700'
                            : 'text-slate-900'
                        }`}
                      >
                        {v.title}
                      </span>
                      {isCurrent && playbackStage === 'urdu' && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-indigo-600/12 px-2 py-0.5 text-[10px] font-bold text-indigo-700 ring-1 ring-indigo-600/25">
                          <Languages className="h-2.5 w-2.5" />
                          Urdu
                        </span>
                      )}
                    </div>
                    <div className="truncate text-xs text-slate-600">
                      Surah {v.albumNumber} • Ayah {v.verseKey} • Mishary Rashid Alafasy
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    {isVersePlaying ? (
                      <EqualizerBars playing />
                    ) : (
                      <Play className="h-4 w-4 text-slate-500 group-hover:text-slate-900 fill-current" />
                    )}
                    <span className="w-10 text-right text-xs font-medium tabular-nums text-slate-500">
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
    <div className="glass-panel flex flex-col items-center justify-center rounded-3xl border border-dashed border-slate-900/[0.14] px-6 py-16 text-center">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-slate-900/[0.06] text-slate-600">
        <Icon className="h-5 w-5" />
      </div>
      <h3 className="text-base font-bold text-slate-900">{title}</h3>
      <p className="mt-1 max-w-sm text-xs sm:text-sm text-slate-600">{description}</p>
    </div>
  );
}
