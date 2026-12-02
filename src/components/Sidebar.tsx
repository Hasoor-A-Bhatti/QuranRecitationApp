import { BookOpen, Home, Library, LogOut, Search, Sparkles, X } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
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
  const { user, signOut } = useAuth();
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
      <div className="glass-panel rounded-3xl p-4 ring-1 ring-slate-900/[0.08]">
        <button
          type="button"
          onClick={() => onSelectTab('home')}
          className="mb-4 flex w-full items-center gap-3 text-left group"
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-md shadow-emerald-600/25">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <div className="text-base font-extrabold tracking-tight text-slate-900 group-hover:text-emerald-700 transition-colors">
              Qira&apos;ah
            </div>
            <div className="text-[11px] font-medium text-slate-500">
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
                aria-current={active ? 'page' : undefined}
                onClick={() => onSelectTab(id)}
                className={`flex w-full items-center gap-3.5 rounded-2xl px-3.5 py-3 text-sm font-semibold transition-all ${
                  active
                    ? 'bg-white/90 text-slate-900 shadow-sm ring-1 ring-slate-900/[0.08]'
                    : 'text-slate-600 hover:bg-white/60 hover:text-slate-900'
                }`}
              >
                <Icon className={`h-5 w-5 ${active ? 'text-emerald-600' : ''}`} />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Scrollable 114 Chapters Shelf */}
      <div className="glass-panel flex min-h-0 flex-1 flex-col rounded-3xl ring-1 ring-slate-900/[0.08]">
        <div className="flex items-center justify-between px-4 pt-4 pb-2">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Chapters (1 → 114)
          </span>
          <span className="rounded-full bg-slate-900/[0.06] px-2 py-0.5 text-[11px] font-semibold text-slate-600">
            {filteredAlbums.length}
          </span>
        </div>

        <div className="px-3 pb-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Quick filter chapter..."
              className="w-full rounded-xl bg-white/75 py-1.5 pl-8 pr-8 text-xs text-slate-900 placeholder-slate-400 outline-none ring-1 ring-slate-900/[0.09] focus:bg-white focus:ring-emerald-600/45 transition"
            />
            {filter && (
              <button
                type="button"
                onClick={() => setFilter('')}
                aria-label="Clear chapter filter"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-6 w-6 items-center justify-center rounded-full text-slate-400 hover:bg-slate-900/[0.07] hover:text-slate-900 transition"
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
                    ? 'bg-white/90 shadow-xs ring-1 ring-slate-900/[0.08]'
                    : 'hover:bg-white/60'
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
                      isActiveAudio ? 'text-emerald-600' : 'text-slate-900'
                    }`}
                  >
                    {album.number}. {album.name}
                  </div>
                  <div className="truncate text-[11px] text-slate-500">
                    {album.verseCount} verses • {album.totalDurationFormatted}
                  </div>
                </div>
                {isActiveAudio ? (
                  <EqualizerBars playing={isPlaying} className="h-3.5 w-3.5 shrink-0 mr-1" />
                ) : (
                  <span dir="rtl" className="font-arabic text-sm text-slate-400 group-hover:text-slate-700 shrink-0 pr-1">
                    {album.arabicName}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Signed-in Google Account Card */}
      {user && (
        <div className="glass-panel flex items-center justify-between gap-2.5 rounded-3xl px-3.5 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            {user.picture ? (
              <img
                src={user.picture}
                alt={user.name}
                referrerPolicy="no-referrer"
                className="h-9 w-9 shrink-0 rounded-full object-cover ring-1 ring-white/80 shadow-sm"
              />
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-xs font-extrabold text-white shadow-sm">
                {(user.name || user.email).charAt(0).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="truncate text-xs font-bold text-slate-900">{user.name}</div>
              <div className="truncate text-[11px] text-slate-500">{user.email}</div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void signOut()}
            aria-label="Sign out"
            title="Sign out"
            className="glass-control flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-600 hover:text-red-600 active:scale-95 transition"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      )}
    </aside>
  );
}
