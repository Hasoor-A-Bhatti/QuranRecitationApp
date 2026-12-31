import { BookMarked, ChevronLeft, ChevronRight, CircleArrowDown, Clock, Heart, Pencil, StickyNote } from 'lucide-react';
import { useMemo, useState } from 'react';
import { LIKED_PLAYLIST_ID, albumJobId, useDownloads } from '../context/DownloadsContext';
import { usePlayer } from '../context/PlayerContext';
import type { AlbumSummary, NoteTag } from '../types/quran';
import { NOTE_TAGS } from '../utils/progress';
import { verseJump } from './AlbumView';
import { formatBytes } from '../utils/format';
import type { WebSessionValue } from '../hooks/useWebSession';
import { AlbumArtwork } from './AlbumArtwork';
import { AlbumCard } from './AlbumCard';
import { DownloadButton } from './DownloadButton';
import { EqualizerBars } from './EqualizerBars';
import { ThemeToggle } from './ThemeToggle';
import { ProfileButton } from './ProfileButton';

interface LibraryViewProps {
  albums: AlbumSummary[];
  onOpenAlbum: (slug: string) => void;
  webSession: WebSessionValue;
}

type LibraryTab = 'chapters' | 'verses' | 'notes' | 'downloaded' | 'recent';

export function LibraryView({ albums, onOpenAlbum, webSession }: LibraryViewProps) {
  const {
    favoriteChapters,
    likedVerses,
    recentChapters,
    currentTrack,
    isPlaying,
    playbackStage,
    playAlbum,
    togglePlay,
    verseNotes,
    openVerseNote,
  } = usePlayer();
  const [noteFilter, setNoteFilter] = useState<NoteTag | 'all'>('all');

  const downloads = useDownloads();
  const [tab, setTab] = useState<LibraryTab | null>(null);
  const [confirmRemoveAll, setConfirmRemoveAll] = useState(false);

  const albumBySlug = useMemo(
    () => new Map(albums.map((a) => [a.slug, a])),
    [albums]
  );

  const savedAlbums = useMemo(
    () =>
      favoriteChapters
        .map((s) => albumBySlug.get(s))
        .filter((a): a is AlbumSummary => Boolean(a)),
    [albumBySlug, favoriteChapters]
  );

  const recentAlbums = useMemo(
    () =>
      recentChapters
        .map((s) => albumBySlug.get(s))
        .filter((a): a is AlbumSummary => Boolean(a)),
    [albumBySlug, recentChapters]
  );

  const starterAlbums = useMemo(
    () => [1, 36, 67, 18].map((n) => albums.find((a) => a.number === n)).filter((a): a is AlbumSummary => Boolean(a)),
    [albums]
  );

  const offlineAlbums = useMemo(
    () =>
      downloads.supported
        ? albums
            .map((album) => ({ album, status: downloads.getAlbumStatus(album) }))
            .filter(({ status }) => status.state !== 'none')
        : [],
    [albums, downloads]
  );

  const likedStatus = downloads.getLikedStatus(likedVerses);

  const notes = Object.entries(verseNotes).sort(([, a], [, b]) => b.updatedAt.localeCompare(a.updatedAt));
  const shownNotes = notes.filter(([, note]) => noteFilter === 'all' || note.tag === noteFilter);
  const jumpToVerse = (album: AlbumSummary, verseKey: string) => {
    verseJump.key = verseKey;
    onOpenAlbum(album.slug);
    void playAlbum(album.slug, Number(verseKey.split(':')[1]));
  };

  const tabs: { id: LibraryTab; label: string; count: number; icon: typeof Heart }[] = [
    { id: 'chapters', label: 'Saved Chapters', count: savedAlbums.length, icon: BookMarked },
    { id: 'verses', label: 'Liked Verses', count: likedVerses.length, icon: Heart },
    { id: 'notes', label: 'Study Notes', count: notes.length, icon: StickyNote },
    ...(downloads.supported
      ? [{ id: 'downloaded' as const, label: 'Downloaded', count: offlineAlbums.length, icon: CircleArrowDown }]
      : []),
    { id: 'recent', label: 'Recently Played', count: recentAlbums.length, icon: Clock },
  ];
  const activeTab = tabs.find((t) => t.id === tab) ?? null;

  const rowBase =
    'group flex min-h-[60px] items-center gap-3 pl-4 transition-colors cursor-pointer active:bg-fill sm:hover:bg-fill/60';
  const rowInner =
    'flex min-w-0 flex-1 items-center gap-3 self-stretch border-b-[0.5px] border-separator py-2 pr-4 group-last:border-b-0';

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 pt-4 sm:pt-7 pb-12">
      <header className="pt-safe">
        {activeTab ? (
          <button
            type="button"
            onClick={() => setTab(null)}
            className="-ml-2 mb-1 inline-flex h-11 items-center gap-0.5 rounded-full pr-3 text-[17px] text-accent active:opacity-60"
          >
            <ChevronLeft className="h-7 w-7" strokeWidth={2.2} />
            Library
          </button>
        ) : (
          <div className="h-3" aria-hidden="true" />
        )}
        <div className="flex items-end justify-between gap-3">
          <h1 className="large-title">{activeTab ? activeTab.label : 'Library'}</h1>
          <div className="mb-1 flex shrink-0 items-center gap-1.5 lg:hidden">
            <ThemeToggle compact />
            <ProfileButton session={webSession} />
          </div>
        </div>
      </header>

      {/* Library root: Apple Music navigation rows */}
      {!activeTab && (
        <>
          <nav aria-label="Library sections" className="-mx-4 sm:mx-0 mt-3">
            {tabs.map(({ id, label, count, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`${rowBase} w-full text-left`}
              >
                <Icon className="h-[24px] w-[24px] shrink-0 text-accent" strokeWidth={2} />
                <span className={`${rowInner} min-h-[52px]`}>
                  <span className="flex-1 truncate text-[20px] leading-tight text-label">{label}</span>
                  <span className="text-[15px] tabular-nums text-label-2">{count}</span>
                  <ChevronRight className="h-5 w-5 shrink-0 text-label-3" />
                </span>
              </button>
            ))}
          </nav>
          <a
            className="inline-flex min-h-11 items-center text-sm font-medium text-accent"
            href="https://quran-translation-114.vercel.app/privacy"
            target="_blank"
            rel="noopener noreferrer"
          >
            Privacy Policy &amp; Support
          </a>

          {/* Apple Music's artwork grid under the library rows */}
          <section className="mt-8">
            <h2 className="shelf-title mb-3">{recentAlbums.length > 0 ? 'Recently Played' : 'Start Listening'}</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-x-4 gap-y-5">
              {(recentAlbums.length > 0 ? recentAlbums.slice(0, 8) : starterAlbums).map((album) => (
                <AlbumCard key={album.slug} album={album} onOpen={onOpenAlbum} />
              ))}
            </div>
          </section>
        </>
      )}

      <div className="mt-4 space-y-4">
        {tab === 'chapters' &&
          (savedAlbums.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-x-4 gap-y-5">
              {savedAlbums.map((album) => (
                <AlbumCard key={album.slug} album={album} onOpen={onOpenAlbum} />
              ))}
            </div>
          ) : (
            <EmptyState
              icon={Heart}
              title="No saved chapters yet"
              description="Tap the heart on any Surah to pin it here for quick access."
            />
          ))}

        {tab === 'verses' && likedVerses.length > 0 && downloads.supported && (
          <div className="flex items-center justify-between gap-3">
            <p className="text-[13px] text-label-2">
              {likedStatus.state === 'downloaded'
                ? 'Available offline'
                : likedStatus.state === 'downloading'
                  ? `Downloading… ${Math.round(likedStatus.progress * 100)}%`
                  : 'Download this playlist to listen offline'}
            </p>
            <DownloadButton
              label="Liked Verses"
              status={likedStatus}
              onDownload={() => void downloads.downloadLiked(likedVerses)}
              onCancel={() => void downloads.cancel(LIKED_PLAYLIST_ID)}
              onRemove={() => void downloads.removeLiked(likedVerses)}
              className="bg-fill"
            />
          </div>
        )}

        {tab === 'verses' &&
          (likedVerses.length > 0 ? (
            <div className="-mx-4 sm:mx-0">
              {likedVerses.map((v) => {
                const isCurrent =
                  currentTrack?.albumSlug === v.albumSlug &&
                  currentTrack.ayah === v.ayah;
                const isVersePlaying = isCurrent && isPlaying;
                return (
                  <div
                    key={v.verseKey}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      if (isCurrent) togglePlay();
                      else void playAlbum(v.albumSlug, v.ayah);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        if (isCurrent) togglePlay();
                        else void playAlbum(v.albumSlug, v.ayah);
                      }
                    }}
                    className={rowBase}
                  >
                    <AlbumArtwork
                      number={v.albumNumber}
                      name={v.albumName}
                      arabicName={v.albumArabicName}
                      size="sm"
                      className="rounded-md"
                    />
                    <div className={rowInner}>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className={`truncate text-[17px] text-label ${isCurrent ? 'font-semibold' : ''}`}>
                            {v.albumName} · {v.title}
                          </span>
                          {isCurrent && (playbackStage === 'urdu' || playbackStage === 'footnote') && (
                            <span className={`shrink-0 text-[11px] font-semibold uppercase tracking-wide ${
                              playbackStage === 'footnote' ? 'text-accent' : 'text-label-2'
                            }`}>
                              {playbackStage === 'footnote' ? 'Footnote' : 'Urdu'}
                            </span>
                          )}
                        </div>
                        <div className="truncate text-[13px] text-label-2">
                          Ayah {v.verseKey} · Mishary Rashid Alafasy
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        {isVersePlaying && <EqualizerBars playing />}
                        <span className="text-[13px] tabular-nums text-label-2">{v.durationFormatted}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <EmptyState
              icon={Heart}
              title="No liked verses yet"
              description="Tap the heart on any verse to build your personal verse playlist."
            />
          ))}

        {tab === 'notes' &&
          (notes.length > 0 ? (
            <>
              <div role="group" aria-label="Filter by category" className="flex flex-wrap gap-2">
                {[{ value: 'all' as const, label: 'All' }, ...NOTE_TAGS].map(({ value, label }) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={noteFilter === value}
                    onClick={() => setNoteFilter(value)}
                    className={`h-10 rounded-full px-4 text-[15px] font-semibold ${
                      noteFilter === value ? 'bg-accent text-white' : 'bg-fill text-label'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <ul className="hairline-list overflow-hidden rounded-xl bg-grouped">
                {shownNotes.map(([verseKey, note]) => {
                  const album = albums.find((a) => a.number === Number(verseKey.split(':')[0]));
                  return (
                    <li key={verseKey} className="flex items-start gap-2 py-3 pl-4 pr-2">
                      <button
                        type="button"
                        onClick={() => album && jumpToVerse(album, verseKey)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <span className="block truncate text-[17px] font-semibold text-label">
                          {album?.name ?? 'Surah'} · {verseKey}
                        </span>
                        <span className="block text-[13px] text-label-2">{NOTE_TAGS.find((t) => t.value === note.tag)?.label}</span>
                        <span dir="auto" className="mt-1 line-clamp-3 whitespace-pre-wrap break-words text-[15px] text-label">
                          {note.text}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openVerseNote(verseKey)}
                        aria-label={`Edit note for verse ${verseKey}`}
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-accent active:bg-fill"
                      >
                        <Pencil className="h-[18px] w-[18px]" />
                      </button>
                    </li>
                  );
                })}
                {shownNotes.length === 0 && (
                  <li className="px-4 py-3 text-[15px] text-label-2">No notes in this category yet.</li>
                )}
              </ul>
            </>
          ) : (
            <EmptyState
              icon={StickyNote}
              title="No study notes yet"
              description="Tap the note button on any verse to record a reflection, memorization cue or tafseer point."
            />
          ))}

        {tab === 'downloaded' &&
          (offlineAlbums.length > 0 ? (
            <>
              <div className="flex items-center justify-between gap-3 text-[13px] text-label-2">
                <span>{formatBytes(downloads.totalBytes)} used on this device</span>
                <button
                  type="button"
                  onClick={() => {
                    if (confirmRemoveAll) {
                      setConfirmRemoveAll(false);
                      void downloads.removeAll();
                    } else {
                      setConfirmRemoveAll(true);
                      window.setTimeout(() => setConfirmRemoveAll(false), 3000);
                    }
                  }}
                  className={`inline-flex h-11 items-center rounded-full px-3 text-[15px] transition active:scale-95 ${
                    confirmRemoveAll ? 'bg-[#ff453a]/15 font-semibold text-[#ff453a]' : 'text-[#ff453a]'
                  }`}
                >
                  {confirmRemoveAll ? 'Tap again to remove all' : 'Remove All Downloads'}
                </button>
              </div>
              <div className="-mx-4 sm:mx-0">
                {offlineAlbums.map(({ album, status }) => (
                  <div key={album.slug} className={rowBase}>
                    <button
                      type="button"
                      onClick={() => onOpenAlbum(album.slug)}
                      className="shrink-0"
                      aria-label={`Open ${album.name}`}
                    >
                      <AlbumArtwork
                        number={album.number}
                        name={album.name}
                        arabicName={album.arabicName}
                        size="sm"
                        className="rounded-md"
                      />
                    </button>
                    <div className={`${rowInner} !pr-2`}>
                      <button
                        type="button"
                        onClick={() => onOpenAlbum(album.slug)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="truncate text-[17px] text-label">
                          {album.number}. {album.name}
                        </div>
                        <div className="truncate text-[13px] text-label-2">
                          {status.state === 'downloaded'
                            ? `${album.verseCount} verses · Arabic + Urdu`
                            : status.state === 'downloading'
                              ? `Downloading… ${Math.round(status.progress * 100)}%`
                              : `${Math.round(status.progress * album.verseCount)} of ${album.verseCount} verses`}
                        </div>
                      </button>
                      <DownloadButton
                        label={album.name}
                        status={status}
                        onDownload={() => void downloads.downloadAlbum(album)}
                        onCancel={() => void downloads.cancel(albumJobId(album.slug))}
                        onRemove={() => void downloads.removeAlbum(album)}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <EmptyState
              icon={CircleArrowDown}
              title="No downloads yet"
              description="Tap the download button on any chapter or your Liked Verses to listen offline."
            />
          ))}

        {tab === 'recent' &&
          (recentAlbums.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-x-4 gap-y-5">
              {recentAlbums.map((album) => (
                <AlbumCard key={album.slug} album={album} onOpen={onOpenAlbum} />
              ))}
            </div>
          ) : (
            <EmptyState
              icon={Clock}
              title="No listening history yet"
              description="Chapters you listen to will appear here so you can jump right back in."
            />
          ))}
      </div>
    </div>
  );
}

function EmptyState({
  icon: Icon,
  title,
  description,
}: {
  icon: typeof Heart;
  title: string;
  description: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
      <Icon className="mb-3 h-12 w-12 text-label-3" strokeWidth={1.5} />
      <h3 className="text-[22px] font-bold text-label">{title}</h3>
      <p className="mt-1 max-w-sm text-[15px] text-label-2">{description}</p>
    </div>
  );
}
