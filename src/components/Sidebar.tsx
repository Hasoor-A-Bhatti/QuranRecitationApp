import { BookOpen, Home, Library, Search, Sparkles, X } from 'lucide-react';
import { useState } from 'react';
import { usePlayer } from '../context/PlayerContext';
import type { AlbumSummary } from '../types/quran';
import type { WebSessionValue } from '../hooks/useWebSession';
import { AlbumArtwork } from './AlbumArtwork';
import { EqualizerBars } from './EqualizerBars';
import { ChapterProgressPill } from './Progress';
import { ThemeToggle } from './ThemeToggle';
import { ProfileButton } from './ProfileButton';

export type NavTab = 'home' | 'browse' | 'search' | 'library' | 'album';

interface SidebarProps {
  activeTab: NavTab;
  selectedAlbumSlug: string | null;
  albums: AlbumSummary[];
  webSession: WebSessionValue;
  onSelectTab: (tab: Exclude<NavTab, 'album'>) => void;
  onSelectAlbum: (slug: string) => void;
}

export function Sidebar({
  activeTab,
  selectedAlbumSlug,
  albums,
  webSession,
  onSelectTab,
  onSelectAlbum,
}: SidebarProps) {
  const { activeAlbumSlug, isPlaying } = usePlayer();
  const [filter, setFilter] = useState('');

  const filteredAlbums = filter.trim()
    ? albums.filter((a) => {
        const q = filter.toLowerCase().trim();
        return (
          String(a.number) === q ||
          a.name.toLowerCase().includes(q) ||
          a.englishTitle.toLowerCase().includes(q) ||
          a.arabicName.includes(filter.trim())
        );
      })
    : albums;

  const navItems: { id: Exclude<NavTab, 'album'>; label: string; icon: typeof Home }[] = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'browse', label: 'All 114 Chapters', icon: BookOpen },
    { id: 'search', label: 'Search', icon: Search },
    { id: 'library', label: 'Your Library', icon: Library },
  ];

  return (
    <aside className="hidden lg:flex lg:w-72 xl:w-80 shrink-0 flex-col gap-3 p-3 pr-0 pb-2 select-none">
      {/* Brand + Main Nav */}
      <div className="glass-nav-panel rounded-2xl p-3">
        <div className="mb-4 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onSelectTab('home')}
            className="flex min-w-0 flex-1 items-center gap-2 text-left group"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent text-white shadow-sm">
              <Sparkles className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[15px] font-extrabold tracking-tight text-label group-hover:text-accent transition-colors">
                Minnatus Samee
              </div>
              <div className="truncate text-[11px] font-medium text-label-2">
                Noble Quran Audio
              </div>
            </div>
          </button>
          <div className="flex shrink-0 items-center gap-1.5">
            <ThemeToggle compact />
            <ProfileButton session={webSession} />
          </div>
        </div>

        <nav className="space-y-1">
          {navItems.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => onSelectTab(id)}
                className={`flex w-full items-center gap-3.5 rounded-lg px-3 py-2.5 text-[15px] transition-all ${
                  active ? 'bg-fill-2 text-label font-semibold' : 'text-label hover:bg-fill'
                }`}
              >
                <Icon className="h-5 w-5 text-accent" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Scrollable 114 Chapters Shelf */}
      <div className="glass-nav-panel flex min-h-0 flex-1 flex-col rounded-2xl">
        <div className="flex items-center justify-between px-4 pt-4 pb-2">
          <span className="text-xs font-bold uppercase tracking-wider text-label-2">
            Chapters (1 → 114)
          </span>
          <span className="rounded-full bg-fill px-2 py-0.5 text-[11px] font-semibold text-label-2">
            {filteredAlbums.length}
          </span>
        </div>

        <div className="px-3 pb-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-label-3" />
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Quick filter chapter..."
              className="w-full rounded-lg bg-fill py-2 pl-8 pr-8 text-[13px] text-label placeholder-label-2 outline-none focus:ring-2 focus:ring-accent/40 transition"
            />
            {filter && (
              <button
                type="button"
                onClick={() => setFilter('')}
                aria-label="Clear chapter filter"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-6 w-6 items-center justify-center rounded-full text-label-3 hover:bg-fill hover:text-label transition"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain px-2 pb-3 space-y-0.5">
          {filteredAlbums.map((album) => {
            const isSelected = activeTab === 'album' && selectedAlbumSlug === album.slug;
            const isActiveAudio = activeAlbumSlug === album.slug;
            return (
              <button
                key={album.slug}
                type="button"
                onClick={() => onSelectAlbum(album.slug)}
                className={`group flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors ${
                  isSelected
                    ? 'bg-fill-2'
                    : 'hover:bg-fill'
                }`}
              >
                <AlbumArtwork
                  number={album.number}
                  name={album.name}
                  arabicName={album.arabicName}
                  size="xs"
                />
                <div className="min-w-0 flex-1">
                  <div
                    className={`truncate text-[13px] font-semibold ${
                      isActiveAudio ? 'text-accent' : 'text-label'
                    }`}
                  >
                    {album.number}. {album.name}
                  </div>
                  <div className="truncate text-[11px] text-label-2">
                    {album.verseCount} verses • {album.totalDurationFormatted}
                  </div>
                </div>
                <ChapterProgressPill number={album.number} verseCount={album.verseCount} />
                {isActiveAudio ? (
                  <EqualizerBars playing={isPlaying} className="h-3.5 w-3.5 shrink-0 mr-1" />
                ) : (
                  <span dir="rtl" className="font-arabic text-sm text-label-3 group-hover:text-label shrink-0 pr-1">
                    {album.arabicName}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
