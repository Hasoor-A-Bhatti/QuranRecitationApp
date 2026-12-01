import { ArrowDownUp, LayoutGrid, List, Pause, Play, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import { usePlayer } from '../context/PlayerContext';
import type { AlbumSummary, Catalog } from '../types/quran';
import { formatLongDuration, getGreeting } from '../utils/format';
import { AlbumArtwork } from './AlbumArtwork';
import { AlbumCard } from './AlbumCard';
import { EqualizerBars } from './EqualizerBars';

interface HomeViewProps {
  catalog: Catalog;
  mode: 'home' | 'browse';
  onOpenAlbum: (slug: string) => void;
}

type FilterType = 'all' | 'Meccan' | 'Medinan' | 'short' | 'long';
type SortType = 'order-asc' | 'order-desc' | 'shortest' | 'longest' | 'alpha';
type LayoutMode = 'grid' | 'list';

const QUICK_PICK_NUMBERS = [1, 2, 18, 36, 55, 67];

export function HomeView({ catalog, mode, onOpenAlbum }: HomeViewProps) {
  const { activeAlbumSlug, isPlaying, playAlbum, togglePlay, recentChapters } = usePlayer();
  const [filter, setFilter] = useState<FilterType>('all');
  const [sort, setSort] = useState<SortType>('order-asc');
  const [layout, setLayout] = useState<LayoutMode>(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 640 && mode === 'browse') {
      return 'list';
    }
    return mode === 'browse' ? 'list' : 'grid';
  });

  const quickPicks = useMemo(() => {
    const byNum = new Map(catalog.albums.map((a) => [a.number, a]));
    return QUICK_PICK_NUMBERS.map((n) => byNum.get(n)).filter(
      (a): a is AlbumSummary => Boolean(a)
    );
  }, [catalog.albums]);

  const recentAlbums = useMemo(() => {
    const bySlug = new Map(catalog.albums.map((a) => [a.slug, a]));
    return recentChapters
      .map((slug) => bySlug.get(slug))
      .filter((a): a is AlbumSummary => Boolean(a))
      .slice(0, 8);
  }, [catalog.albums, recentChapters]);

  const filteredAlbums = useMemo(() => {
    let list = [...catalog.albums];
    if (filter === 'Meccan' || filter === 'Medinan') {
      list = list.filter((a) => a.revelationType === filter);
    } else if (filter === 'short') {
      list = list.filter((a) => a.verseCount <= 26);
    } else if (filter === 'long') {
      list = list.filter((a) => a.verseCount >= 100);
    }

    switch (sort) {
      case 'order-desc':
        list.sort((a, b) => b.number - a.number);
        break;
      case 'shortest':
        list.sort((a, b) => a.totalDurationSeconds - b.totalDurationSeconds);
        break;
      case 'longest':
        list.sort((a, b) => b.totalDurationSeconds - a.totalDurationSeconds);
        break;
      case 'alpha':
        list.sort((a, b) => a.name.localeCompare(b.name));
        break;
      default:
        list.sort((a, b) => a.number - b.number);
    }
    return list;
  }, [catalog.albums, filter, sort]);

  const filterChips: { id: FilterType; label: string }[] = [
    { id: 'all', label: 'All 114' },
    { id: 'Meccan', label: 'Meccan' },
    { id: 'Medinan', label: 'Medinan' },
    { id: 'short', label: 'Short' },
    { id: 'long', label: 'Long' },
  ];

  return (
    <div className="relative min-h-full">
      {/* Subtle top ambient gradient */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-72 opacity-60"
        style={{
          background:
            'radial-gradient(ellipse 85% 60% at 20% 0%, rgba(16, 185, 129, 0.22) 0%, rgba(9, 10, 13, 0) 70%)',
        }}
      />

      <div className="relative z-10 mx-auto max-w-7xl px-3.5 sm:px-6 lg:px-8 pt-4 sm:pt-7 pb-10 space-y-7 sm:space-y-8">
        {mode === 'home' && (
          <>
            {/* Mobile Brand Header + Greeting */}
            <header className="flex items-end justify-between gap-4 pt-safe">
              <div>
                <div className="mb-1.5 flex items-center gap-2 lg:hidden">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-400 to-teal-700 text-zinc-950">
                    <Sparkles className="h-3.5 w-3.5" />
                  </span>
                  <span className="text-xs font-bold uppercase tracking-widest text-emerald-400">
                    Qira&apos;ah
                  </span>
                </div>
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                  {getGreeting()}
                </h1>
                <p className="mt-1 text-xs sm:text-sm text-zinc-400">
                  <span className="text-zinc-200 font-medium">{catalog.reciter.name}</span> •{' '}
                  {catalog.albumCount} chapters • {catalog.totalVerses.toLocaleString()} verses •{' '}
                  {formatLongDuration(catalog.totalDurationSeconds)}
                </p>
              </div>
            </header>

            {/* Spotify-style Quick Picks 2x3 Compact Grid */}
            <section aria-label="Quick picks">
              <div className="grid grid-cols-2 md:grid-cols-3 gap-2 sm:gap-3">
                {quickPicks.map((album) => {
                  const isCurrent = activeAlbumSlug === album.slug;
                  const playingHere = isCurrent && isPlaying;
                  return (
                    <div
                      key={album.slug}
                      role="button"
                      tabIndex={0}
                      onClick={() => onOpenAlbum(album.slug)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onOpenAlbum(album.slug);
                        }
                      }}
                      className="group flex items-center gap-2.5 sm:gap-3 overflow-hidden rounded-xl bg-white/[0.06] pr-2 transition-all hover:bg-white/[0.12] active:scale-[0.98] cursor-pointer ring-1 ring-white/[0.05]"
                    >
                      <AlbumArtwork
                        number={album.number}
                        name={album.name}
                        arabicName={album.arabicName}
                        size="sm"
                        className="h-13 w-13 sm:h-16 sm:w-16 rounded-none rounded-l-xl"
                      />
                      <div className="min-w-0 flex-1 py-1.5">
                        <div
                          className={`truncate text-xs sm:text-sm font-bold ${
                            isCurrent ? 'text-emerald-400' : 'text-white'
                          }`}
                        >
                          {album.name}
                        </div>
                        <div className="truncate text-[11px] text-zinc-400">
                          Ch. {album.number} • {album.verseCount}v
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isCurrent) togglePlay();
                          else void playAlbum(album.slug);
                        }}
                        aria-label={playingHere ? `Pause ${album.name}` : `Play ${album.name}`}
                        className={`flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-zinc-950 shadow-lg transition-all hover:scale-105 hover:bg-emerald-400 ${
                          playingHere
                            ? 'opacity-100'
                            : 'opacity-0 sm:group-hover:opacity-100 focus:opacity-100'
                        }`}
                      >
                        {playingHere ? (
                          <Pause className="h-3.5 w-3.5 fill-current" />
                        ) : (
                          <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Recently Played Horizontal Shelf */}
            {recentAlbums.length > 0 && (
              <section aria-label="Recently played">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white">
                    Jump back in
                  </h2>
                </div>
                <div className="-mx-3.5 px-3.5 sm:mx-0 sm:px-0 flex gap-3 sm:gap-4 overflow-x-auto pb-2 no-scrollbar snap-x">
                  {recentAlbums.map((album) => (
                    <div key={album.slug} className="w-36 sm:w-44 shrink-0 snap-start">
                      <AlbumCard album={album} onOpen={onOpenAlbum} />
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}

        {/* All 114 Chapters Album Browser */}
        <section aria-label="All 114 Chapters" className={mode === 'browse' ? 'pt-safe' : ''}>
          <div className="mb-3.5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
                {mode === 'browse' ? 'All 114 Chapters' : 'Browse Chapters'}
              </h2>
              <p className="text-xs sm:text-sm text-zinc-400">
                Verse-by-verse chapter albums (1 → 114)
              </p>
            </div>

            {/* Sort + Layout Switcher */}
            <div className="flex items-center justify-between sm:justify-end gap-2">
              <div className="flex items-center gap-1.5">
                <ArrowDownUp className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value as SortType)}
                  aria-label="Sort chapters"
                  className="rounded-full bg-white/[0.07] px-3 py-1.5 text-xs font-semibold text-zinc-200 outline-none ring-1 ring-white/[0.08] focus:ring-emerald-500/60"
                >
                  <option value="order-asc" className="bg-zinc-900">1 → 114</option>
                  <option value="order-desc" className="bg-zinc-900">114 → 1</option>
                  <option value="shortest" className="bg-zinc-900">Shortest</option>
                  <option value="longest" className="bg-zinc-900">Longest</option>
                  <option value="alpha" className="bg-zinc-900">A – Z</option>
                </select>
              </div>

              <div className="flex items-center rounded-full bg-white/[0.06] p-0.5 ring-1 ring-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setLayout('list')}
                  aria-label="List view"
                  className={`flex h-7 w-8 items-center justify-center rounded-full transition ${
                    layout === 'list' ? 'bg-white text-zinc-950' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <List className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setLayout('grid')}
                  aria-label="Grid view"
                  className={`flex h-7 w-8 items-center justify-center rounded-full transition ${
                    layout === 'grid' ? 'bg-white text-zinc-950' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Filter pills */}
          <div className="-mx-3.5 px-3.5 sm:mx-0 sm:px-0 mb-4 flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
            {filterChips.map((chip) => {
              const active = filter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setFilter(chip.id)}
                  className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
                    active
                      ? 'bg-emerald-500 text-zinc-950 shadow-sm shadow-emerald-950/40'
                      : 'bg-white/[0.06] text-zinc-300 hover:bg-white/[0.12]'
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>

          {layout === 'grid' ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-2.5 sm:gap-4">
              {filteredAlbums.map((album) => (
                <AlbumCard key={album.slug} album={album} onOpen={onOpenAlbum} />
              ))}
            </div>
          ) : (
            <div className="divide-y divide-white/[0.05] rounded-2xl bg-white/[0.025] ring-1 ring-white/[0.06] overflow-hidden">
              {filteredAlbums.map((album) => {
                const isCurrent = activeAlbumSlug === album.slug;
                const playingHere = isCurrent && isPlaying;
                return (
                  <div
                    key={album.slug}
                    role="button"
                    tabIndex={0}
                    onClick={() => onOpenAlbum(album.slug)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onOpenAlbum(album.slug);
                      }
                    }}
                    className={`verse-row-cv flex items-center gap-3 px-3 sm:px-4 py-2.5 sm:py-3 transition-colors cursor-pointer ${
                      isCurrent ? 'bg-emerald-500/[0.1]' : 'hover:bg-white/[0.05] active:bg-white/[0.08]'
                    }`}
                  >
                    <AlbumArtwork
                      number={album.number}
                      name={album.name}
                      arabicName={album.arabicName}
                      size="sm"
                      className="h-11 w-11 sm:h-12 sm:w-12 rounded-xl"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span
                          className={`truncate text-sm font-bold ${
                            isCurrent ? 'text-emerald-400' : 'text-zinc-100'
                          }`}
                        >
                          {album.number}. {album.name}
                        </span>
                        {isCurrent && <EqualizerBars playing={isPlaying} className="h-3 w-3 shrink-0" />}
                      </div>
                      <div className="truncate text-xs text-zinc-400">
                        {album.englishTitle} • {album.verseCount} verses • {album.totalDurationFormatted}
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <span
                        dir="rtl"
                        className="font-arabic text-base sm:text-lg text-zinc-300/90 hidden xs:inline sm:inline"
                      >
                        {album.arabicName}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isCurrent) togglePlay();
                          else void playAlbum(album.slug);
                        }}
                        aria-label={playingHere ? `Pause ${album.name}` : `Play ${album.name}`}
                        className={`flex h-9 w-9 items-center justify-center rounded-full transition active:scale-90 ${
                          playingHere
                            ? 'bg-emerald-500 text-zinc-950'
                            : 'bg-white/[0.08] text-zinc-200 hover:bg-emerald-500 hover:text-zinc-950'
                        }`}
                      >
                        {playingHere ? (
                          <Pause className="h-4 w-4 fill-current" />
                        ) : (
                          <Play className="h-4 w-4 fill-current ml-0.5" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
