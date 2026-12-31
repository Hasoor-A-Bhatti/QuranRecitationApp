import { ChevronRight, Play, Search as SearchIcon, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { usePlayer } from '../context/PlayerContext';
import type { WebSessionValue } from '../hooks/useWebSession';
import type { AlbumSummary } from '../types/quran';
import { AlbumArtwork } from './AlbumArtwork';
import { AlbumCard } from './AlbumCard';
import { verseJump } from './AlbumView';
import { ThemeToggle } from './ThemeToggle';
import { ProfileButton } from './ProfileButton';

// Outlives the view so Back from a chapter returns to the same results (and scroll position)
let savedQuery = '';

interface SearchViewProps {
  albums: AlbumSummary[];
  onOpenAlbum: (slug: string) => void;
  webSession: WebSessionValue;
}

const POPULAR_QUERIES = ['Al-Kahf', 'Ya-Sin', 'Ar-Rahman', 'Al-Mulk', '2:255', 'Al-Ikhlas'];

export function SearchView({ albums, onOpenAlbum, webSession }: SearchViewProps) {
  const { playAlbum } = usePlayer();
  const [query, setQuery] = useState(savedQuery);
  savedQuery = query;
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
      searchInputRef.current?.focus();
    }
  }, []);

  // Support direct "surah:ayah" jump (e.g. "2:255" -> Al-Baqarah Verse 255)
  const directVerseMatch = useMemo(() => {
    const match = /^\s*(\d{1,3})\s*[:.\-\s]\s*(\d{1,3})\s*$/.exec(query);
    if (!match) return null;
    const surahNum = parseInt(match[1], 10);
    const ayahNum = parseInt(match[2], 10);
    const album = albums.find((a) => a.number === surahNum);
    if (!album || ayahNum < 1 || ayahNum > album.verseCount) return null;
    return { album, ayah: ayahNum };
  }, [albums, query]);

  const openDirectVerse = () => {
    if (!directVerseMatch) return;
    verseJump.key = `${directVerseMatch.album.number}:${directVerseMatch.ayah}`;
    onOpenAlbum(directVerseMatch.album.slug);
  };

  const matchingAlbums = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const normalized = q.replace(/[-'\s]/g, '');
    return albums.filter((a) => {
      const nameNorm = a.name.toLowerCase().replace(/[-'\s]/g, '');
      const engNorm = a.englishTitle.toLowerCase().replace(/[-'\s]/g, '');
      return (
        String(a.number) === q ||
        String(a.number).padStart(3, '0') === q ||
        a.name.toLowerCase().includes(q) ||
        nameNorm.includes(normalized) ||
        a.englishTitle.toLowerCase().includes(q) ||
        engNorm.includes(normalized) ||
        a.revelationType.toLowerCase().includes(q) ||
        a.arabicName.includes(query.trim())
      );
    });
  }, [albums, query]);

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 pt-4 sm:pt-7 pb-12 space-y-6">
      <header className="space-y-3 pt-safe">
        <div className="flex items-end justify-between gap-3">
          <h1 className="large-title">Search</h1>
          <div className="mb-1 flex shrink-0 items-center gap-1.5 lg:hidden">
            <ThemeToggle compact />
            <ProfileButton session={webSession} />
          </div>
        </div>

        <div className="relative max-w-2xl">
          <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-label-2" />
          <input
            ref={searchInputRef}
            type="text"
            inputMode="search"
            enterKeyHint="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Chapters, meanings or 2:255"
            className="h-10 w-full rounded-[10px] bg-fill pl-10 pr-12 text-[17px] text-label placeholder-label-2 caret-accent outline-none transition"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-full text-label-3 hover:bg-fill hover:text-label active:scale-95 transition"
            >
              <X className="h-4.5 w-4.5" />
            </button>
          )}
        </div>

      </header>

      {/* Suggested searches: a plain iOS list, like Apple Music's search suggestions */}
      {!query.trim() && (
        <section aria-label="Suggested searches">
          <h2 className="shelf-title mb-1">Suggestions</h2>
          <div className="-mx-4 sm:mx-0">
            {POPULAR_QUERIES.map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => setQuery(term)}
                className="hover-row group flex w-full items-center gap-3 pl-4 text-left transition-colors active:bg-fill"
              >
                <SearchIcon className="h-[18px] w-[18px] shrink-0 text-label-2" strokeWidth={2.2} />
                <span className="flex min-h-[46px] flex-1 items-center gap-2 border-b-[0.5px] border-separator pr-4 group-last:border-b-0">
                  <span className="flex-1 truncate text-[17px] text-label">{term}</span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-label-3" strokeWidth={2.4} />
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Direct Surah:Ayah Match */}
      {directVerseMatch && (
        <section>
          <h2 className="shelf-title mb-2">
            Top Result
          </h2>
          <div className="flex items-center justify-between gap-3 sm:gap-4 rounded-[12px] bg-grouped p-3 sm:p-4">
            <div
              role="button"
              tabIndex={0}
              onClick={openDirectVerse}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  openDirectVerse();
                }
              }}
              className="flex min-w-0 flex-1 items-center gap-3.5 cursor-pointer"
            >
              <AlbumArtwork
                number={directVerseMatch.album.number}
                name={directVerseMatch.album.name}
                arabicName={directVerseMatch.album.arabicName}
                size="sm"
              />
              <div className="min-w-0">
                <div className="truncate text-base font-bold text-label">
                  {directVerseMatch.album.name} — Verse {directVerseMatch.ayah}
                </div>
                <div className="truncate text-xs text-label-2">
                  Chapter {directVerseMatch.album.number} • {directVerseMatch.album.englishTitle} • Ayah{' '}
                  {directVerseMatch.album.number}:{directVerseMatch.ayah}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void playAlbum(directVerseMatch.album.slug, directVerseMatch.ayah)}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent text-white transition hover:brightness-110 active:scale-95"
              aria-label={`Play ${directVerseMatch.album.name} Verse ${directVerseMatch.ayah}`}
            >
              <Play className="h-5 w-5 fill-current ml-0.5" />
            </button>
          </div>
        </section>
      )}

      {/* Search Results or Browse Categories */}
      {query.trim() ? (
        matchingAlbums.length > 0 ? (
          <section>
            <h2 className="shelf-title mb-3">
              Chapters ({matchingAlbums.length})
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-x-4 gap-y-5">
              {matchingAlbums.map((album) => (
                <AlbumCard key={album.slug} album={album} onOpen={onOpenAlbum} />
              ))}
            </div>
          </section>
        ) : !directVerseMatch ? (
          <div className="py-16 px-6 text-center">
            <p className="text-base font-semibold text-label">
              No chapters found for &ldquo;{query}&rdquo;
            </p>
            <p className="mt-1 text-sm text-label-2">
              Search by Surah number (1–114), English or Arabic name, or a verse like 2:255.
            </p>
          </div>
        ) : null
      ) : (
        <section className="space-y-4">
          <h2 className="shelf-title">Frequently Recited</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-x-4 gap-y-5">
            {[1, 2, 18, 19, 36, 55, 56, 67, 78, 112]
              .map((n) => albums.find((a) => a.number === n))
              .filter((a): a is AlbumSummary => Boolean(a))
              .map((album) => (
                <AlbumCard key={album.slug} album={album} onOpen={onOpenAlbum} />
              ))}
          </div>
        </section>
      )}
    </div>
  );
}
