import { Pause, Play } from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import type { AlbumSummary } from '../types/quran';
import { tapGuardProps } from '../utils/tapGuard';
import { AlbumArtwork } from './AlbumArtwork';
import { EqualizerBars } from './EqualizerBars';

interface AlbumCardProps {
  album: AlbumSummary;
  onOpen: (slug: string) => void;
}

export function AlbumCard({ album, onOpen }: AlbumCardProps) {
  const { activeAlbumSlug, isPlaying, playAlbum, togglePlay } = usePlayer();
  const isCurrentAlbum = activeAlbumSlug === album.slug;
  const isAlbumPlaying = isCurrentAlbum && isPlaying;

  const handlePlayClick = () => {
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
      {...tapGuardProps(() => onOpen(album.slug))}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen(album.slug);
        }
      }}
      className="group relative flex flex-col [touch-action:pan-x_pan-y] transition-transform duration-150 active:scale-[0.97] cursor-pointer"
    >
      <div className="relative mb-2">
        <AlbumArtwork
          number={album.number}
          name={album.name}
          arabicName={album.arabicName}
          size="md"
          className="rounded-[10px] shadow-[0_6px_16px_-6px_rgba(0,0,0,0.6)]"
        />

        {/* Apple Music hover play button (always visible while this chapter plays) */}
        <button
          type="button"
          {...tapGuardProps(handlePlayClick, { stopPropagation: true })}
          onKeyDown={(e) => e.stopPropagation()}
          aria-label={isAlbumPlaying ? `Pause ${album.name}` : `Play ${album.name}`}
          className="absolute right-2 bottom-2 flex h-10 w-10 items-center justify-center rounded-full bg-black/45 text-white ring-[0.5px] ring-white/20 shadow-md [touch-action:pan-x_pan-y] transition-opacity duration-200 active:scale-95 opacity-0 pointer-events-none [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-hover:pointer-events-auto focus-visible:opacity-100 focus-visible:pointer-events-auto"
        >
          {isAlbumPlaying ? (
            <Pause className="h-5 w-5 fill-current" strokeWidth={0} />
          ) : (
            <Play className="h-5 w-5 fill-current ml-0.5" strokeWidth={0} />
          )}
        </button>
      </div>

      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <h3 className="truncate text-[13px] font-normal leading-tight text-label">{album.name}</h3>
          {isCurrentAlbum && <EqualizerBars playing={isPlaying} className="h-2.5 w-2.5 shrink-0" />}
        </div>
        <p className="mt-[3px] truncate text-[13px] leading-tight text-label-2">
          {album.englishTitle} · {album.verseCount} verses
        </p>
      </div>
    </div>
  );
}
