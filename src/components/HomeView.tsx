import { ArrowDownUp, Languages, LayoutGrid, List, LogOut, Pause, Play, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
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
  const { user, signOut } = useAuth();
  const {
    activeAlbumSlug,
    isPlaying,
    playAlbum,
    togglePlay,
    recentChapters,
    translationMode,
    toggleTranslationMode,
  } = usePlayer();
  const [filter, setFilter] = useState<FilterType>('all');
  const [sort, setSort] = useState<SortType>('order-asc');
  const [layout, setLayout] = useState<LayoutMode>(() =>
    mode === 'browse' ? 'list' : 'grid'
  );

  useEffect(() => {
    setLayout(mode === 'browse' ? 'list' : 'grid');
  }, [mode]);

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
      {/* Subtle luminous light-mode top ambient gradient */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-72"
        style={{
          background:
            'radial-gradient(ellipse 85% 60% at 20% 0%, rgba(16, 185, 129, 0.14) 0%, rgba(244, 246, 249, 0) 70%)',
        }}
      />

      <div className="relative z-10 mx-auto max-w-7xl px-3.5 sm:px-6 lg:px-8 pt-4 sm:pt-7 pb-10 space-y-7 sm:space-y-8">
        {mode === 'home' && (
          <>
            {/* Mobile Brand Header + Greeting */}
            <header className="flex items-start justify-between gap-3 pt-safe">
              <div className="min-w-0 flex-1">
                <div className="mb-1.5 flex items-center gap-2 lg:hidden">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500 to-teal-700 text-white shadow-sm shadow-emerald-700/25">
                    <Sparkles className="h-3.5 w-3.5" />
                  </span>
                  <span className="text-xs font-bold uppercase tracking-widest text-emerald-700">
                    Qira&apos;ah
                  </span>
                </div>
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
                  {getGreeting()}
                </h1>
                <p className="mt-1 text-xs sm:text-sm text-slate-600">
                  <span className="text-slate-900 font-semibold">{catalog.reciter.name}</span> •{' '}
                  {catalog.albumCount} chapters • {catalog.totalVerses.toLocaleString()} verses •{' '}
                  {formatLongDuration(catalog.totalDurationSeconds)}
                </p>
              </div>
              <div className="mt-1 flex shrink-0 items-center gap-2">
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
                  className={`inline-flex h-11 shrink-0 items-center gap-1.5 rounded-2xl px-3.5 text-xs font-bold transition active:scale-95 ${
                    translationMode === 'urdu'
                      ? 'bg-indigo-500/18 text-indigo-700 border border-indigo-500/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] backdrop-blur-xl'
                      : 'glass-pill text-slate-700 hover:text-slate-900'
                  }`}
                >
                  <Languages className="h-4 w-4" />
                  <span>{translationMode === 'urdu' ? 'Urdu On' : 'Urdu'}</span>
                </button>

                {user && (
                  <button
                    type="button"
                    onClick={() => void signOut()}
                    aria-label={`Sign out ${user.name}`}
                    title={`Signed in as ${user.email} — tap to sign out`}
                    className="lg:hidden glass-pill flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-slate-700 hover:text-red-600 active:scale-95 transition"
                  >
                    <LogOut className="h-4.5 w-4.5" />
                  </button>
                )}
              </div>
            </header>

            {/* Apple Music–inspired Quick Picks 2x3 Compact Grid */}
            <section aria-label="Quick picks">
              <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5 sm:gap-3">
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
                      className={`group flex items-center gap-2 sm:gap-3 overflow-hidden rounded-2xl pr-2.5 transition-all hover:-translate-y-0.5 active:scale-[0.98] cursor-pointer ${
                        isCurrent
                          ? 'glass-card ring-1 ring-emerald-500/40 bg-emerald-50/75'
                          : 'glass-card'
                      }`}
                    >
                      <AlbumArtwork
                        number={album.number}
                        name={album.name}
                        arabicName={album.arabicName}
                        size="sm"
                        className="h-14 w-14 sm:h-16 sm:w-16 rounded-none rounded-l-2xl"
                      />
                      <div className="min-w-0 flex-1 py-1.5">
                        <div className="flex items-center gap-1.5">
                          <div
                            className={`truncate text-[13px] sm:text-sm font-bold ${
                              isCurrent ? 'text-emerald-700' : 'text-slate-900'
                            }`}
                          >
                            {album.name}
                          </div>
                          {isCurrent && (
                            <EqualizerBars playing={isPlaying} className="h-3 w-3 shrink-0 sm:hidden" />
                          )}
                        </div>
                        <div className="truncate text-[11px] font-medium text-slate-500">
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
                        onKeyDown={(e) => e.stopPropagation()}
                        aria-label={playingHere ? `Pause ${album.name}` : `Play ${album.name}`}
                        className={`hidden sm:flex h-11 w-11 shrink-0 items-center justify-center rounded-full shadow-md transition-all hover:scale-105 active:scale-90 ${
                          playingHere
                            ? 'bg-emerald-600 text-white shadow-emerald-900/20 opacity-100'
                            : 'bg-slate-900 text-white shadow-slate-900/20 opacity-0 group-hover:opacity-100 focus:opacity-100'
                        }`}
                      >
                        {playingHere ? (
                          <Pause className="h-4.5 w-4.5 fill-current" />
                        ) : (
                          <Play className="h-4.5 w-4.5 fill-current ml-0.5" />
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
                  <h2 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
                    Jump back in
                  </h2>
                </div>
                <div className="-mx-3.5 px-3.5 sm:mx-0 sm:px-0 flex gap-3 sm:gap-4 overflow-x-auto pt-0.5 pb-2 no-scrollbar snap-x">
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
              <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">
                {mode === 'browse' ? 'All 114 Chapters' : 'Browse Chapters'}
              </h2>
              <p className="text-xs sm:text-sm text-slate-600">
                Verse-by-verse chapter albums (1 → 114)
              </p>
            </div>

            {/* Sort + Layout Switcher */}
            <div className="flex items-center justify-between sm:justify-end gap-2.5">
              <div className="flex items-center gap-1.5">
                <ArrowDownUp className="h-4 w-4 text-slate-500 shrink-0" />
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value as SortType)}
                  aria-label="Sort chapters"
                  className="glass-pill h-11 rounded-full px-4 text-base sm:text-xs font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-emerald-600/50"
                >
                  <option value="order-asc" className="bg-white text-slate-900">1 → 114</option>
                  <option value="order-desc" className="bg-white text-slate-900">114 → 1</option>
                  <option value="shortest" className="bg-white text-slate-900">Shortest</option>
                  <option value="longest" className="bg-white text-slate-900">Longest</option>
                  <option value="alpha" className="bg-white text-slate-900">A – Z</option>
                </select>
              </div>

              <div className="glass-pill flex items-center rounded-full p-0.5">
                <button
                  type="button"
                  onClick={() => setLayout('list')}
                  aria-label="List view"
                  className={`flex h-10 w-11 items-center justify-center rounded-full transition ${
                    layout === 'list'
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <List className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setLayout('grid')}
                  aria-label="Grid view"
                  className={`flex h-10 w-11 items-center justify-center rounded-full transition ${
                    layout === 'grid'
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <LayoutGrid className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Filter pills */}
          <div className="-mx-3.5 px-3.5 sm:mx-0 sm:px-0 mb-4 flex items-center gap-2 overflow-x-auto py-1 no-scrollbar">
            {filterChips.map((chip) => {
              const active = filter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setFilter(chip.id)}
                  className={`inline-flex h-11 shrink-0 items-center justify-center rounded-full px-4 text-xs font-semibold transition-all active:scale-95 ${
                    active
                      ? 'bg-emerald-600 text-white shadow-md shadow-emerald-900/20'
                      : 'glass-pill text-slate-700 hover:bg-white/90 hover:text-slate-900'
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
            <div className="glass-panel divide-y divide-slate-900/[0.07] rounded-3xl ring-1 ring-slate-900/[0.08] overflow-hidden">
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
                    className={`verse-row-cv flex items-center gap-3 px-3.5 sm:px-4 py-3 transition-colors cursor-pointer ${
                      isCurrent
                        ? 'bg-emerald-600/[0.10]'
                        : 'hover:bg-slate-900/[0.03] active:bg-slate-900/[0.06]'
                    }`}
                  >
                    <AlbumArtwork
                      number={album.number}
                      name={album.name}
                      arabicName={album.arabicName}
                      size="sm"
                      className="h-12 w-12 rounded-2xl"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span
                          className={`truncate text-sm font-bold ${
                            isCurrent ? 'text-emerald-700' : 'text-slate-900'
                          }`}
                        >
                          {album.number}. {album.name}
                        </span>
                        {isCurrent && <EqualizerBars playing={isPlaying} className="h-3 w-3 shrink-0" />}
                      </div>
                      <div className="truncate text-xs text-slate-600">
                        {album.englishTitle} • {album.verseCount} verses • {album.totalDurationFormatted}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span
                        dir="rtl"
                        className="font-arabic text-base sm:text-lg text-slate-700 hidden sm:inline"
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
                        onKeyDown={(e) => e.stopPropagation()}
                        aria-label={playingHere ? `Pause ${album.name}` : `Play ${album.name}`}
                        className={`flex h-11 w-11 items-center justify-center rounded-2xl shadow-sm transition active:scale-90 ${
                          playingHere
                            ? 'bg-emerald-600 text-white shadow-emerald-900/20'
                            : 'bg-slate-900 text-white hover:bg-emerald-600 shadow-slate-900/15'
                        }`}
                      >
                        {playingHere ? (
                          <Pause className="h-5 w-5 fill-current" />
                        ) : (
                          <Play className="h-5 w-5 fill-current ml-0.5" />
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
