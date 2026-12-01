import { Languages, ListMusic, X } from 'lucide-react';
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
    playbackStage,
    isQueueOpen,
    setQueueOpen,
    playQueueIndex,
  } = usePlayer();

  if (!isQueueOpen) return null;

  const upcoming = queue.slice(currentIndex + 1, currentIndex + 60);
  const isUrduStage = playbackStage === 'urdu';

  return (
    <aside className="hidden lg:flex w-80 xl:w-88 shrink-0 flex-col p-3 pl-0 pb-2">
      <div className="glass-panel flex min-h-0 flex-1 flex-col rounded-3xl ring-1 ring-slate-900/[0.08]">
        <div className="flex items-center justify-between border-b border-slate-900/[0.08] px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <ListMusic className="h-4 w-4 text-emerald-600" />
            <span>Up Next</span>
          </div>
          <button
            type="button"
            onClick={() => setQueueOpen(false)}
            aria-label="Close queue"
            className="flex h-9 w-9 items-center justify-center rounded-full text-slate-500 hover:bg-slate-900/[0.07] hover:text-slate-900 transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain px-3 py-3 space-y-4">
          {currentTrack ? (
            <>
              <div>
                <div className="mb-2 flex items-center justify-between px-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Now Playing
                  </span>
                  {isUrduStage && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-indigo-600/12 px-2 py-0.5 text-[10px] font-bold text-indigo-700 ring-1 ring-indigo-600/25">
                      <Languages className="h-2.5 w-2.5" />
                      Urdu
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onOpenAlbum(currentTrack.albumSlug)}
                  className={`flex w-full items-center gap-3 rounded-xl p-2.5 text-left ring-1 transition ${
                    isUrduStage
                      ? 'bg-indigo-600/[0.08] ring-indigo-600/25 hover:bg-indigo-600/[0.13]'
                      : 'bg-emerald-600/[0.1] ring-emerald-600/25 hover:bg-emerald-600/[0.15]'
                  }`}
                >
                  <AlbumArtwork
                    number={currentTrack.albumNumber}
                    name={currentTrack.albumName}
                    arabicName={currentTrack.albumArabicName}
                    size="xs"
                  />
                  <div className="min-w-0 flex-1">
                    <div
                      className={`truncate text-xs font-bold ${
                        isUrduStage ? 'text-indigo-700' : 'text-emerald-700'
                      }`}
                    >
                      {currentTrack.albumName} — {currentTrack.title}
                    </div>
                    <div className="truncate text-[11px] text-slate-600">
                      {isUrduStage ? 'Urdu • Tafseer-e-Sagheer' : currentTrack.subtitle}
                    </div>
                  </div>
                  <EqualizerBars playing={isPlaying} />
                </button>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between px-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Next in {currentTrack.albumName}
                  </span>
                  <span className="text-[11px] text-slate-500">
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
                          className="flex w-full items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-left hover:bg-white/75 transition"
                        >
                          <div className="min-w-0">
                            <div className="truncate text-xs font-semibold text-slate-900">
                              {track.albumName} — {track.title}
                            </div>
                            <div className="truncate text-[11px] text-slate-500">
                              Ayah {track.verseKey}
                            </div>
                          </div>
                          <span className="shrink-0 text-[11px] tabular-nums text-slate-500">
                            {track.durationFormatted}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="px-1 text-xs text-slate-500">
                    End of chapter — next chapter will play automatically.
                  </p>
                )}
              </div>
            </>
          ) : (
            <p className="py-12 text-center text-xs text-slate-500">
              Select any chapter or verse to start listening.
            </p>
          )}
        </div>
      </div>
    </aside>
  );
}
