import { ArrowDownUp, ChevronDown, ChevronRight, Languages, LayoutGrid, List, Pause, Play } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { usePlayer } from '../context/PlayerContext';
import type { AlbumSummary, Catalog } from '../types/quran';
import { getAlbumPalette } from '../utils/artwork';
import { formatLongDuration, getGreeting } from '../utils/format';
import { AlbumArtwork } from './AlbumArtwork';
import { AlbumCard } from './AlbumCard';
import { EqualizerBars } from './EqualizerBars';
import { SegmentedTabs } from './SegmentedTabs';
import { ThemeToggle } from './ThemeToggle';

interface HomeViewProps {
  catalog: Catalog;
  mode: 'home' | 'browse';
  onOpenAlbum: (slug: string) => void;
}

type FilterType = 'all' | 'Meccan' | 'Medinan' | 'short' | 'long';
type SortType = 'order-asc' | 'order-desc' | 'shortest' | 'longest' | 'alpha';
type LayoutMode = 'grid' | 'list';

/** "Top Picks": a hand-picked chapter with the reason it is picked, as Apple Music captions its cards. */
const TOP_PICKS: { n: number; caption: string }[] = [
  { n: 18, caption: 'Friday Recitation' },
  { n: 36, caption: 'Heart of the Quran' },
  { n: 67, caption: 'Before Sleep' },
  { n: 55, caption: 'Most Loved' },
  { n: 1, caption: 'The Opening' },
  { n: 2, caption: 'The Longest Chapter' },
];

const FREQUENTLY_RECITED = [56, 19, 12, 78, 112, 113, 114, 103, 97, 94];

const SORT_LABELS: Record<SortType, string> = {
  'order-asc': '1 → 114',
  'order-desc': '114 → 1',
  shortest: 'Shortest',
  longest: 'Longest',
  alpha: 'A – Z',
};

function goToBrowse() {
  if (window.location.hash !== '#/browse') window.location.hash = '#/browse';
}

/** Apple Music shelf header: bold 22pt title with a trailing chevron when it leads somewhere. */
function ShelfHeader({ title, onSeeAll }: { title: string; onSeeAll?: () => void }) {
  if (!onSeeAll) return <h2 className="shelf-title mb-2.5">{title}</h2>;
  return (
    <button
      type="button"
      onClick={onSeeAll}
      className="mb-2.5 flex items-center gap-0.5 text-left active:opacity-60 transition-opacity"
    >
      <h2 className="shelf-title">{title}</h2>
      <ChevronRight className="mt-0.5 h-[22px] w-[22px] text-label-2" strokeWidth={2.6} />
    </button>
  );
}

/** A horizontally scrolling Apple Music shelf, bleeding to the screen edge on phones. */
function Shelf({ children }: { children: ReactNode }) {
  return (
    <div className="-mx-4 sm:-mx-6 lg:-mx-8 flex gap-3 sm:gap-4 overflow-x-auto px-4 sm:px-6 lg:px-8 pb-1 no-scrollbar snap-x snap-mandatory scroll-px-4 sm:scroll-px-6 lg:scroll-px-8">
      {children}
    </div>
  );
}

export function HomeView({ catalog, mode, onOpenAlbum }: HomeViewProps) {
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
  const [layout, setLayout] = useState<LayoutMode>(() => (mode === 'browse' ? 'list' : 'grid'));

  useEffect(() => {
    setLayout(mode === 'browse' ? 'list' : 'grid');
  }, [mode]);

  const byNumber = useMemo(() => new Map(catalog.albums.map((a) => [a.number, a])), [catalog.albums]);

  const topPicks = useMemo(
    () =>
      TOP_PICKS.map(({ n, caption }) => ({ album: byNumber.get(n), caption })).filter(
        (p): p is { album: AlbumSummary; caption: string } => Boolean(p.album)
      ),
    [byNumber]
  );

  const frequentlyRecited = useMemo(
    () => FREQUENTLY_RECITED.map((n) => byNumber.get(n)).filter((a): a is AlbumSummary => Boolean(a)),
    [byNumber]
  );

  const shortChapters = useMemo(
    () => [...catalog.albums].sort((a, b) => a.totalDurationSeconds - b.totalDurationSeconds).slice(0, 12),
    [catalog.albums]
  );

  const recentAlbums = useMemo(() => {
    const bySlug = new Map(catalog.albums.map((a) => [a.slug, a]));
    return recentChapters
      .map((slug) => bySlug.get(slug))
      .filter((a): a is AlbumSummary => Boolean(a))
      .slice(0, 10);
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

  const urduOn = translationMode === 'urdu';
  const urduToggle = (
    <button
      type="button"
      onClick={toggleTranslationMode}
      aria-label={urduOn ? 'Disable Urdu translation after Arabic' : 'Enable Urdu translation after Arabic'}
      aria-pressed={urduOn}
      title="Play Urdu translation after each Arabic verse"
      className={`liquid inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full pl-3 pr-3.5 text-[15px] font-semibold transition-[transform,color] duration-200 active:scale-95 ${
        urduOn ? 'text-accent' : 'text-label'
      }`}
    >
      <Languages className="h-[18px] w-[18px]" strokeWidth={2.2} />
      <span>Urdu</span>
      <span
        aria-hidden="true"
        className={`ml-0.5 h-1.5 w-1.5 rounded-full transition-opacity duration-200 bg-accent ${urduOn ? 'opacity-100' : 'opacity-0'}`}
      />
    </button>
  );

  const shelfCard = (album: AlbumSummary) => (
    <div key={album.slug} className="w-[38vw] max-w-[180px] min-w-[136px] shrink-0 snap-start">
      <AlbumCard album={album} onOpen={onOpenAlbum} />
    </div>
  );

  return (
    <div className="relative min-h-full">
      <div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-4 sm:pt-7 pb-10">
        {mode === 'home' ? (
          <div className="space-y-8">
            <header className="flex items-end justify-between gap-3 pt-safe">
              <h1 className="large-title">Home</h1>
              <div className="mb-1 flex items-center gap-2">
                {urduToggle}
                <ThemeToggle compact className="lg:hidden" />
              </div>
            </header>

            {/* Top Picks: tall captioned cards, the artwork's colour filling the footer */}
            <section aria-label="Top picks">
              <h2 className="shelf-title mb-2.5">Top Picks for You</h2>
              <Shelf>
                {topPicks.map(({ album, caption }) => {
                  const palette = getAlbumPalette(album.number);
                  const isCurrent = activeAlbumSlug === album.slug;
                  const playingHere = isCurrent && isPlaying;
                  return (
                    <div key={album.slug} className="w-[64vw] max-w-[260px] shrink-0 snap-start">
                      <p className="mb-1.5 truncate text-[13px] text-label-2">{caption}</p>
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => onOpenAlbum(album.slug)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onOpenAlbum(album.slug);
                          }
                        }}
                        className="relative cursor-pointer overflow-hidden rounded-[12px] ring-[0.5px] ring-separator shadow-[0_8px_24px_-10px_rgba(0,0,0,0.45)] transition-transform duration-150 active:scale-[0.98]"
                        style={{ backgroundColor: palette.to }}
                      >
                        <AlbumArtwork
                          number={album.number}
                          name={album.name}
                          arabicName={album.arabicName}
                          size="md"
                          className="rounded-none ring-0"
                        />
                        <div className="flex items-end gap-2 px-3.5 pt-3 pb-3.5" style={{ backgroundColor: palette.from }}>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-[17px] font-semibold leading-tight text-white">{album.name}</div>
                            <div className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-white/70">
                              {album.englishTitle} · {album.verseCount} verses · {album.totalDurationFormatted}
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
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/20 text-white transition active:scale-90"
                          >
                            {playingHere ? (
                              <Pause className="h-4 w-4 fill-current" strokeWidth={0} />
                            ) : (
                              <Play className="ml-0.5 h-4 w-4 fill-current" strokeWidth={0} />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </Shelf>
            </section>

            {recentAlbums.length > 0 && (
              <section aria-label="Recently played">
                <ShelfHeader title="Recently Played" />
                <Shelf>{recentAlbums.map(shelfCard)}</Shelf>
              </section>
            )}

            <section aria-label="Frequently recited">
              <ShelfHeader title="Frequently Recited" onSeeAll={goToBrowse} />
              <Shelf>{frequentlyRecited.map(shelfCard)}</Shelf>
            </section>

            <section aria-label="Short chapters">
              <ShelfHeader title="Short Chapters" onSeeAll={goToBrowse} />
              <Shelf>{shortChapters.map(shelfCard)}</Shelf>
            </section>

            <section aria-label="All chapters">
              <ShelfHeader title="All 114 Chapters" onSeeAll={goToBrowse} />
              <Shelf>{catalog.albums.map(shelfCard)}</Shelf>
            </section>

            <p className="pt-2 text-center text-[13px] text-label-3">
              {catalog.reciter.name} · {catalog.albumCount} chapters · {catalog.totalVerses.toLocaleString()} verses ·{' '}
              {formatLongDuration(catalog.totalDurationSeconds)}
              <br />
              {getGreeting()}
            </p>
          </div>
        ) : (
          <section aria-label="All 114 Chapters">
            <header className="pt-safe">
              <div className="flex items-end justify-between gap-3">
                <h1 className="large-title">Chapters</h1>
                <div className="mb-1 flex items-center gap-2">
                  {urduToggle}
                  <ThemeToggle compact className="lg:hidden" />
                </div>
              </div>
            </header>

            {/* Segmented control with GPU transform-only sliding pill (replaces WebGL GlassTabs) */}
            <div className="mt-3">
              <SegmentedTabs
                aria-label="Filter chapters"
                size="md"
                value={filter}
                onValueChange={(v) => setFilter(v)}
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'Meccan', label: 'Meccan' },
                  { value: 'Medinan', label: 'Medinan' },
                  { value: 'short', label: 'Short' },
                  { value: 'long', label: 'Long' },
                ]}
                className="w-full sm:max-w-lg"
              />
            </div>

            {/* Count + sort menu + layout toggle (plain tinted text controls, like Apple Music's toolbar) */}
            <div className="mt-3 mb-1 flex items-center justify-between gap-2">
              <span className="text-[13px] text-label-2">
                {filteredAlbums.length} {filteredAlbums.length === 1 ? 'chapter' : 'chapters'}
              </span>
              <div className="flex items-center gap-1">
                <label className="relative inline-flex h-11 items-center gap-1.5 rounded-full px-2 text-[15px] text-accent active:opacity-60">
                  <ArrowDownUp className="h-4 w-4 shrink-0" strokeWidth={2.2} />
                  <span>{SORT_LABELS[sort]}</span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0" strokeWidth={2.6} />
                  <select
                    value={sort}
                    onChange={(e) => setSort(e.target.value as SortType)}
                    aria-label="Sort chapters"
                    className="absolute inset-0 cursor-pointer appearance-none opacity-0 text-base"
                  >
                    {(Object.keys(SORT_LABELS) as SortType[]).map((k) => (
                      <option key={k} value={k} className="bg-grouped text-label">
                        {SORT_LABELS[k]}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  onClick={() => setLayout(layout === 'list' ? 'grid' : 'list')}
                  aria-label={layout === 'list' ? 'Show as grid' : 'Show as list'}
                  className="flex h-11 w-11 items-center justify-center rounded-full text-accent transition active:opacity-60"
                >
                  {layout === 'list' ? (
                    <LayoutGrid className="h-[20px] w-[20px]" strokeWidth={2.1} />
                  ) : (
                    <List className="h-[22px] w-[22px]" strokeWidth={2.1} />
                  )}
                </button>
              </div>
            </div>

            {layout === 'grid' ? (
              <div className="mt-1 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-x-4 gap-y-5">
                {filteredAlbums.map((album) => (
                  <AlbumCard key={album.slug} album={album} onOpen={onOpenAlbum} />
                ))}
              </div>
            ) : (
              <div className="-mx-4 sm:mx-0">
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
                      className="verse-row-cv hover-row group flex items-center gap-3 pl-4 transition-colors cursor-pointer active:bg-fill"
                    >
                      <AlbumArtwork
                        number={album.number}
                        name={album.name}
                        arabicName={album.arabicName}
                        size="sm"
                        className="h-14 w-14 rounded-[6px]"
                      />
                      <div className="flex min-w-0 flex-1 items-center gap-2 self-stretch border-b-[0.5px] border-separator py-2.5 pr-2 group-last:border-b-0">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-[17px] leading-snug text-label">{album.name}</span>
                            {isCurrent && <EqualizerBars playing={isPlaying} className="h-3 w-3 shrink-0" />}
                          </div>
                          <div className="truncate text-[13px] text-label-2">
                            {album.number}. {album.englishTitle} · {album.verseCount} verses · {album.totalDurationFormatted}
                          </div>
                        </div>

                        <span dir="rtl" className="hidden shrink-0 font-arabic text-lg text-label-2 sm:inline">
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
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-label-2 transition active:scale-90 active:bg-fill"
                        >
                          {playingHere ? (
                            <Pause className="h-[18px] w-[18px] fill-current" strokeWidth={0} />
                          ) : (
                            <Play className="ml-0.5 h-[18px] w-[18px] fill-current" strokeWidth={0} />
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
