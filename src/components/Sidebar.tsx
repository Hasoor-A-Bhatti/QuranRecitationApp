import { BookOpen, Home, Library, Search, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { usePlayer } from '../context/PlayerContext';
import type { AlbumSummary } from '../types/quran';
import { AlbumArtwork } from './AlbumArtwork';
import { EqualizerBars } from './EqualizerBars';

export type NavTab = 'home' | 'browse' | 'search' | 'library' | 'album';

interface SidebarProps {
  activeTab: NavTab;
  selectedAlbumSlug: string | null;
  albums: AlbumSummary[];
  onSelectTab: (tab: Exclude<NavTab, 'album'>) => void;
  onSelectAlbum: (slug: string) => void;
}

export function Sidebar({
  activeTab,
  selectedAlbumSlug,
  albums,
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
    <aside className="hidden lg:flex lg:w-72 xl:w-80 shrink-0 flex-col gap-2 bg-[#090a0d] p-2.5 pr-0 select-none">
      {/* Brand + Main Nav */}
      <div className="rounded-2xl bg-[#111318] p-4 ring-1 ring-white/[0.06]">
        <button
          type="button"
          onClick={() => onSelectTab('home')}
          className="mb-4 flex w-full items-center gap-3 text-left group"
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-teal-700 text-zinc-950 shadow-lg shadow-emerald-950/50">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <div className="text-base font-extrabold tracking-tight text-white group-hover:text-emerald-300 transition-colors">
              Qira&apos;ah
            </div>
            <div className="text-[11px] font-medium text-zinc-400">
              Noble Quran Audio
            </div>
          </div>
        </button>

        <nav className="space-y-1">
          {navItems.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectTab(id)}
                className={`flex w-full items-center gap-3.5 rounded-xl px-3 py-2.5 text-sm font-semibold transition-all ${
                  active
                    ? 'bg-white/[0.09] text-white'
                    : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100'
                }`}
              >
                <Icon className={`h-5 w-5 ${active ? 'text-emerald-400' : ''}`} />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Scrollable 114 Chapters Shelf (like Spotify's playlist rail) */}
      <div className="flex min-h-0 flex-1 flex-col rounded-2xl bg-[#111318] ring-1 ring-white/[0.06]">
        <div className="flex items-center justify-between px-4 pt-4 pb-2">
          <span className="text-xs font-bold uppercase tracking-wider text-zinc-400">
            Chapters (1 → 114)
          </span>
          <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[11px] font-medium text-zinc-400">
            {filteredAlbums.length}
          </span>
        </div>

        <div className="px-3 pb-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Quick filter chapter..."
              className="w-full rounded-lg bg-white/[0.05] py-1.5 pl-8 pr-3 text-xs text-zinc-200 placeholder-zinc-500 outline-none ring-1 ring-white/[0.05] focus:ring-emerald-500/50 transition"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-2 pb-3 space-y-0.5">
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
                    ? 'bg-white/[0.11]'
                    : 'hover:bg-white/[0.05]'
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
                      isActiveAudio ? 'text-emerald-400' : 'text-zinc-100'
                    }`}
                  >
                    {album.number}. {album.name}
                  </div>
                  <div className="truncate text-[11px] text-zinc-400">
                    {album.verseCount} verses • {album.totalDurationFormatted}
                  </div>
                </div>
                {isActiveAudio ? (
                  <EqualizerBars playing={isPlaying} className="h-3.5 w-3.5 shrink-0 mr-1" />
                ) : (
                  <span dir="rtl" className="font-arabic text-sm text-zinc-500 group-hover:text-zinc-300 shrink-0 pr-1">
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
