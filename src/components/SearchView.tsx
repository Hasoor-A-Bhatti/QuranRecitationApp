import { Play, Search as SearchIcon, Sparkles, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { usePlayer } from '../context/PlayerContext';
import type { AlbumSummary } from '../types/quran';
import { AlbumArtwork } from './AlbumArtwork';
import { AlbumCard } from './AlbumCard';

interface SearchViewProps {
  albums: AlbumSummary[];
  onOpenAlbum: (slug: string) => void;
}

const POPULAR_QUERIES = ['Al-Kahf', 'Ya-Sin', 'Ar-Rahman', 'Al-Mulk', '2:255', 'Al-Ikhlas'];

export function SearchView({ albums, onOpenAlbum }: SearchViewProps) {
  const { playAlbum } = usePlayer();
  const [query, setQuery] = useState('');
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
    <div className="mx-auto max-w-6xl px-3.5 sm:px-6 lg:px-8 pt-4 sm:pt-7 pb-12 space-y-6">
      <header className="space-y-3 pt-safe">
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
          Search
        </h1>

        <div className="relative max-w-2xl">
          <SearchIcon className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
          <input
            ref={searchInputRef}
            type="text"
            inputMode="search"
            enterKeyHint="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search chapters, Arabic names, meanings, or verse (e.g. 2:255)..."
            className="h-13 sm:h-14 w-full rounded-2xl bg-white/85 backdrop-blur-xl pl-12 pr-13 text-base font-medium text-slate-900 placeholder-slate-400 outline-none ring-1 ring-slate-900/[0.08] shadow-[0_6px_24px_rgba(15,23,42,0.06)] focus:bg-white focus:ring-2 focus:ring-emerald-600/50 transition"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-full text-slate-400 hover:bg-slate-900/[0.06] hover:text-slate-900 active:scale-95 transition"
            >
              <X className="h-4.5 w-4.5" />
            </button>
          )}
        </div>

        {/* Popular search pills */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-xs font-semibold text-slate-500">Try:</span>
          {POPULAR_QUERIES.map((term) => (
            <button
              key={term}
              type="button"
              onClick={() => setQuery(term)}
              className="glass-pill inline-flex h-11 items-center rounded-full bg-white/75 px-4 text-xs font-semibold text-slate-700 ring-1 ring-slate-900/[0.08] shadow-sm transition hover:bg-white hover:text-slate-900 active:scale-95"
            >
              {term}
            </button>
          ))}
        </div>
      </header>

      {/* Direct Surah:Ayah Match */}
      {directVerseMatch && (
        <section>
          <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-emerald-700 flex items-center gap-1.5">
            <Sparkles className="h-4 w-4" />
            Direct Verse Match
          </h2>
          <div className="flex items-center justify-between gap-3 sm:gap-4 rounded-3xl bg-gradient-to-r from-emerald-50/95 via-white/85 to-white/75 backdrop-blur-xl p-3.5 sm:p-4 ring-1 ring-emerald-600/25 shadow-[0_8px_24px_rgba(16,185,129,0.08)]">
            <div
              role="button"
              tabIndex={0}
              onClick={() => onOpenAlbum(directVerseMatch.album.slug)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onOpenAlbum(directVerseMatch.album.slug);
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
                <div className="truncate text-base font-bold text-slate-900">
                  {directVerseMatch.album.name} — Verse {directVerseMatch.ayah}
                </div>
                <div className="truncate text-xs text-slate-600">
                  Chapter {directVerseMatch.album.number} • {directVerseMatch.album.englishTitle} • Ayah{' '}
                  {directVerseMatch.album.number}:{directVerseMatch.ayah}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void playAlbum(directVerseMatch.album.slug, directVerseMatch.ayah)}
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white shadow-lg shadow-emerald-900/20 transition hover:scale-105 hover:bg-emerald-700 active:scale-95"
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
            <h2 className="mb-4 text-lg font-bold text-slate-900">
              Chapters ({matchingAlbums.length})
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4">
              {matchingAlbums.map((album) => (
                <AlbumCard key={album.slug} album={album} onOpen={onOpenAlbum} />
              ))}
            </div>
          </section>
        ) : !directVerseMatch ? (
          <div className="glass-panel rounded-3xl py-16 px-6 text-center ring-1 ring-slate-900/[0.08]">
            <p className="text-base font-semibold text-slate-800">
              No chapters found for &ldquo;{query}&rdquo;
            </p>
            <p className="mt-1 text-sm text-slate-500">
              Search by Surah number (1–114), English or Arabic name, or a verse like 2:255.
            </p>
          </div>
        ) : null
      ) : (
        <section className="space-y-4">
          <h2 className="text-lg font-bold text-slate-900">Frequently Recited Chapters</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4">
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
