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
      className="group relative flex flex-col rounded-2xl bg-white/[0.03] p-3 sm:p-3.5 transition-all duration-200 hover:bg-white/[0.08] active:scale-[0.985] cursor-pointer ring-1 ring-white/[0.04] hover:ring-white/[0.1]"
    >
      <div className="relative mb-3">
        <AlbumArtwork
          number={album.number}
          name={album.name}
          arabicName={album.arabicName}
          size="md"
        />

        {/* Floating Spotify/Apple Music style play button */}
        <button
          type="button"
          onClick={handlePlayClick}
          aria-label={isAlbumPlaying ? `Pause ${album.name}` : `Play ${album.name}`}
          className={`absolute right-2.5 bottom-2.5 flex h-11 w-11 items-center justify-center rounded-full bg-emerald-500 text-zinc-950 shadow-xl shadow-black/50 transition-all duration-200 hover:scale-105 hover:bg-emerald-400 active:scale-95 ${
            isAlbumPlaying
              ? 'opacity-100 translate-y-0'
              : 'opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 focus:opacity-100 focus:translate-y-0'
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
              isCurrentAlbum ? 'text-emerald-400' : 'text-zinc-100'
            }`}
          >
            {album.number}. {album.name}
          </h3>
        </div>
        <p className="mt-0.5 truncate text-xs text-zinc-400">{album.englishTitle}</p>
        <div className="mt-1.5 flex items-center gap-1.5 text-[11px] font-medium text-zinc-500">
          <span>{album.verseCount} verses</span>
          <span>•</span>
          <span>{album.totalDurationFormatted}</span>
        </div>
      </div>
    </div>
  );
}
