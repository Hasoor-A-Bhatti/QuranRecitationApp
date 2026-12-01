import { Pause, Play } from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import type { AlbumSummary } from '../types/quran';
import { AlbumArtwork } from './AlbumArtwork';

interface AlbumCardProps {
  album: AlbumSummary;
  onOpen: (slug: string) => void;
}

export function AlbumCard({ album, onOpen }: AlbumCardProps) {
  const { activeAlbumSlug, isPlaying, playAlbum, togglePlay } = usePlayer();
  const isCurrentAlbum = activeAlbumSlug === album.slug;
  const isAlbumPlaying = isCurrentAlbum && isPlaying;

  const handlePlayClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isCurrentAlbum) {
      togglePlay();
    } else {
      void playAlbum(album.slug);
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onOpen(album.slug)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen(album.slug);
        }
      }}
      className={`group relative flex flex-col rounded-3xl backdrop-blur-xl p-3 sm:p-3.5 transition-all duration-200 active:scale-[0.985] cursor-pointer ring-1 shadow-[0_8px_24px_rgba(15,23,42,0.06),inset_0_1px_0_rgba(255,255,255,0.9)] hover:shadow-[0_14px_32px_rgba(15,23,42,0.1)] ${
        isCurrentAlbum
          ? 'bg-emerald-50/85 ring-emerald-600/25 hover:bg-emerald-50'
          : 'bg-white/75 ring-slate-900/[0.08] hover:bg-white/95 hover:ring-slate-900/[0.14]'
      }`}
    >
      <div className="relative mb-3">
        <AlbumArtwork
          number={album.number}
          name={album.name}
          arabicName={album.arabicName}
          size="md"
        />

        {/* Floating Apple Music–inspired play button */}
        <button
          type="button"
          onClick={handlePlayClick}
          onKeyDown={(e) => e.stopPropagation()}
          aria-label={isAlbumPlaying ? `Pause ${album.name}` : `Play ${album.name}`}
          className={`absolute right-2.5 bottom-2.5 flex h-12 w-12 items-center justify-center rounded-full shadow-lg transition-all duration-200 hover:scale-105 active:scale-95 ${
            isAlbumPlaying
              ? 'bg-emerald-600 text-white shadow-emerald-900/25 opacity-100 translate-y-0 pointer-events-auto'
              : 'bg-slate-900 text-white shadow-slate-900/25 opacity-0 translate-y-2 pointer-events-none group-hover:opacity-100 group-hover:translate-y-0 group-hover:pointer-events-auto focus:opacity-100 focus:translate-y-0 focus:pointer-events-auto'
          }`}
        >
          {isAlbumPlaying ? (
            <Pause className="h-5 w-5 fill-current" />
          ) : (
            <Play className="h-5 w-5 fill-current ml-0.5" />
          )}
        </button>
      </div>

      <div className="min-w-0">
        <div className="flex items-center justify-between gap-2">
          <h3
            className={`truncate text-sm font-bold ${
              isCurrentAlbum ? 'text-emerald-700' : 'text-slate-900'
            }`}
          >
            {album.number}. {album.name}
          </h3>
        </div>
        <p className="mt-0.5 truncate text-xs text-slate-600">{album.englishTitle}</p>
        <div className="mt-1.5 truncate text-[11px] font-medium tabular-nums text-slate-500">
          {album.verseCount} verses • {album.totalDurationFormatted}
        </div>
      </div>
    </div>
  );
}
