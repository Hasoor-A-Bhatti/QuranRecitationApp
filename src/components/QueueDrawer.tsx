import { ListMusic, X } from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import { AlbumArtwork } from './AlbumArtwork';
import { EqualizerBars } from './EqualizerBars';

interface QueueDrawerProps {
  onOpenAlbum: (slug: string) => void;
}

export function QueueDrawer({ onOpenAlbum }: QueueDrawerProps) {
  const {
    queue,
    currentIndex,
    currentTrack,
    isPlaying,
    isQueueOpen,
    setQueueOpen,
    playQueueIndex,
  } = usePlayer();

  if (!isQueueOpen) return null;

  const upcoming = queue.slice(currentIndex + 1, currentIndex + 60);

  return (
    <aside className="hidden lg:flex w-80 xl:w-88 shrink-0 flex-col bg-[#090a0d] p-2.5 pl-0">
      <div className="flex min-h-0 flex-1 flex-col rounded-2xl bg-[#111318] ring-1 ring-white/[0.06]">
        <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3.5">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <ListMusic className="h-4 w-4 text-emerald-400" />
            <span>Up Next</span>
          </div>
          <button
            type="button"
            onClick={() => setQueueOpen(false)}
            aria-label="Close queue"
            className="rounded-full p-1 text-zinc-400 hover:bg-white/10 hover:text-white transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
          {currentTrack ? (
            <>
              <div>
                <div className="mb-2 px-1 text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                  Now Playing
                </div>
                <button
                  type="button"
                  onClick={() => onOpenAlbum(currentTrack.albumSlug)}
                  className="flex w-full items-center gap-3 rounded-xl bg-emerald-500/[0.12] p-2.5 text-left ring-1 ring-emerald-500/25 hover:bg-emerald-500/[0.18] transition"
                >
                  <AlbumArtwork
                    number={currentTrack.albumNumber}
                    name={currentTrack.albumName}
                    arabicName={currentTrack.albumArabicName}
                    size="xs"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-bold text-emerald-300">
                      {currentTrack.albumName} — {currentTrack.title}
                    </div>
                    <div className="truncate text-[11px] text-zinc-400">
                      {currentTrack.subtitle}
                    </div>
                  </div>
                  <EqualizerBars playing={isPlaying} />
                </button>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between px-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                    Next in {currentTrack.albumName}
                  </span>
                  <span className="text-[11px] text-zinc-500">
                    {Math.max(0, queue.length - currentIndex - 1)} left
                  </span>
                </div>

                {upcoming.length > 0 ? (
                  <div className="space-y-0.5">
                    {upcoming.map((track, offset) => {
                      const targetIdx = currentIndex + 1 + offset;
                      return (
                        <button
                          key={track.id}
                          type="button"
                          onClick={() => playQueueIndex(targetIdx)}
                          className="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left hover:bg-white/[0.06] transition"
                        >
                          <div className="min-w-0">
                            <div className="truncate text-xs font-semibold text-zinc-200">
                              {track.albumName} — {track.title}
                            </div>
                            <div className="truncate text-[11px] text-zinc-500">
                              Ayah {track.verseKey}
                            </div>
                          </div>
                          <span className="shrink-0 text-[11px] tabular-nums text-zinc-500">
                            {track.durationFormatted}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="px-1 text-xs text-zinc-500">
                    End of chapter — next chapter will play automatically.
                  </p>
                )}
              </div>
            </>
          ) : (
            <p className="py-12 text-center text-xs text-zinc-500">
              Select any chapter or verse to start listening.
            </p>
          )}
        </div>
      </div>
    </aside>
  );
}
