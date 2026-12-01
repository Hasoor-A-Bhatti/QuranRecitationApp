import { Play, Search as SearchIcon, Sparkles, X } from 'lucide-react';
import { useMemo, useState } from 'react';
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
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
          Search
        </h1>

        <div className="relative max-w-2xl">
          <SearchIcon className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-zinc-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search chapters, Arabic names, meanings, or verse (e.g. 2:255)..."
            autoFocus
            className="w-full rounded-2xl bg-white/[0.08] py-3.5 pl-12 pr-11 text-sm sm:text-base font-medium text-white placeholder-zinc-400 outline-none ring-1 ring-white/10 focus:bg-white/[0.11] focus:ring-emerald-500/60 transition"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-3.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Popular search pills */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-xs font-medium text-zinc-500">Try:</span>
          {POPULAR_QUERIES.map((term) => (
            <button
              key={term}
              type="button"
              onClick={() => setQuery(term)}
              className="rounded-full bg-white/[0.06] px-3 py-1 text-xs font-semibold text-zinc-300 transition hover:bg-white/[0.13] hover:text-white"
            >
              {term}
            </button>
          ))}
        </div>
      </header>

      {/* Direct Surah:Ayah Match */}
      {directVerseMatch && (
        <section>
          <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
            <Sparkles className="h-4 w-4" />
            Direct Verse Match
          </h2>
          <div className="flex items-center justify-between gap-4 rounded-2xl bg-gradient-to-r from-emerald-950/70 to-white/[0.05] p-4 ring-1 ring-emerald-500/30">
            <div
              role="button"
              tabIndex={0}
              onClick={() => onOpenAlbum(directVerseMatch.album.slug)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') onOpenAlbum(directVerseMatch.album.slug);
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
                <div className="truncate text-base font-bold text-white">
                  {directVerseMatch.album.name} — Verse {directVerseMatch.ayah}
                </div>
                <div className="truncate text-xs text-zinc-300">
                  Chapter {directVerseMatch.album.number} • {directVerseMatch.album.englishTitle} • Ayah{' '}
                  {directVerseMatch.album.number}:{directVerseMatch.ayah}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void playAlbum(directVerseMatch.album.slug, directVerseMatch.ayah)}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-zinc-950 shadow-lg transition hover:scale-105 hover:bg-emerald-400"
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
            <h2 className="mb-4 text-lg font-bold text-white">
              Chapters ({matchingAlbums.length})
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4">
              {matchingAlbums.map((album) => (
                <AlbumCard key={album.slug} album={album} onOpen={onOpenAlbum} />
              ))}
            </div>
          </section>
        ) : !directVerseMatch ? (
          <div className="py-16 text-center">
            <p className="text-base font-semibold text-zinc-200">
              No chapters found for &ldquo;{query}&rdquo;
            </p>
            <p className="mt-1 text-sm text-zinc-500">
              Search by Surah number (1–114), English or Arabic name, or a verse like 2:255.
            </p>
          </div>
        ) : null
      ) : (
        <section className="space-y-4">
          <h2 className="text-lg font-bold text-white">Frequently Recited Chapters</h2>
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
