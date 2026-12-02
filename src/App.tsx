import { Loader2, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AlbumView } from './components/AlbumView';
import { HomeView } from './components/HomeView';
import { LibraryView } from './components/LibraryView';
import { LoginPage } from './components/LoginPage';
import { MobileNav } from './components/MobileNav';
import { NowPlayingModal } from './components/NowPlayingModal';
import { PlayerBar } from './components/PlayerBar';
import { QueueDrawer } from './components/QueueDrawer';
import { SearchView } from './components/SearchView';
import { Sidebar, type NavTab } from './components/Sidebar';
import { SyncedLyrics } from './components/SyncedLyrics';
import { AuthProvider, useAuth } from './context/AuthContext';
import { PlayerProvider, usePlayer } from './context/PlayerContext';
import { fetchCatalog } from './data/catalogService';
import type { Catalog } from './types/quran';
import { getAlbumPalette } from './utils/artwork';

interface RouteState {
  tab: NavTab;
  albumSlug: string | null;
}

function parseHashRoute(): RouteState {
  const hash = window.location.hash.replace(/^#\/?/, '').split('?')[0].replace(/\/+$/, '');
  if (hash.startsWith('album/')) {
    try {
      const slug = decodeURIComponent(hash.slice('album/'.length));
      if (slug) return { tab: 'album', albumSlug: slug };
    } catch {
      return { tab: 'home', albumSlug: null };
    }
  }
  if (hash === 'browse') return { tab: 'browse', albumSlug: null };
  if (hash === 'search') return { tab: 'search', albumSlug: null };
  if (hash === 'library') return { tab: 'library', albumSlug: null };
  return { tab: 'home', albumSlug: null };
}

function AppShell() {
  const {
    registerCatalogAlbums,
    currentTrack,
    audioError,
    clearAudioError,
    translationMode,
    setTranslationMode,
    isLyricsOpen,
    setLyricsOpen,
  } = usePlayer();
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [route, setRoute] = useState<RouteState>(parseHashRoute);
  const previousTabRef = useRef<Exclude<NavTab, 'album'>>('home');
  const mainScrollRef = useRef<HTMLElement | null>(null);

  const loadCatalog = useCallback(() => {
    setLoadError(null);
    fetchCatalog()
      .then((data) => {
        setCatalog(data);
        registerCatalogAlbums(data.albums);
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : 'Unable to load Quran catalog');
      });
  }, [registerCatalogAlbums]);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    const onHashChange = () => {
      setRoute(parseHashRoute());
      if (mainScrollRef.current) mainScrollRef.current.scrollTop = 0;
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigateTab = useCallback((tab: Exclude<NavTab, 'album'>) => {
    setLyricsOpen(false);
    previousTabRef.current = tab;
    const nextHash = tab === 'home' ? '#/' : `#/${tab}`;
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    } else {
      setRoute({ tab, albumSlug: null });
    }
    if (mainScrollRef.current) mainScrollRef.current.scrollTop = 0;
  }, [setLyricsOpen]);

  const openAlbum = useCallback((slug: string) => {
    setLyricsOpen(false);
    if (route.tab !== 'album') {
      previousTabRef.current = route.tab;
    }
    const nextHash = `#/album/${encodeURIComponent(slug)}`;
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    } else {
      setRoute({ tab: 'album', albumSlug: slug });
    }
    if (mainScrollRef.current) mainScrollRef.current.scrollTop = 0;
  }, [route.tab, setLyricsOpen]);

  const handleBackFromAlbum = useCallback(() => {
    navigateTab(previousTabRef.current || 'home');
  }, [navigateTab]);

  if (loadError) {
    return (
      <div className="flex h-full items-center justify-center bg-[#f4f6f9] p-6 pt-safe pb-safe text-center">
        <div className="glass-panel max-w-md rounded-3xl p-7 ring-1 ring-slate-900/[0.08]">
          <h1 className="text-lg font-bold text-slate-900">Could not load Quran catalog</h1>
          <p className="mt-2 text-sm text-slate-500">{loadError}</p>
          <button
            type="button"
            onClick={loadCatalog}
            className="mt-5 inline-flex h-11 items-center justify-center rounded-full bg-slate-900 px-6 text-sm font-bold text-white shadow-md shadow-slate-900/15 hover:bg-slate-800 active:scale-95 transition"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!catalog) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-[#f4f6f9] pt-safe pb-safe text-slate-500">
        <Loader2 className="h-7 w-7 animate-spin text-emerald-600" />
        <p className="text-sm font-medium">Loading 114 chapter albums...</p>
      </div>
    );
  }

  // Reserve generous bottom space on mobile for the elevated 2x-height glass playbar + bottom nav
  const mobileBottomPadding = currentTrack
    ? 'pb-[calc(16.75rem+env(safe-area-inset-bottom,0px))] lg:pb-0'
    : 'pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))] lg:pb-0';

  const activePalette = currentTrack ? getAlbumPalette(currentTrack.albumNumber) : null;

  return (
    <div className="relative flex h-[100dvh] flex-col overflow-hidden bg-[#eef2f7] text-slate-900">
      {/* Rich luminous aurora mesh behind frosted Liquid Glass surfaces */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        <div
          className="absolute -top-36 -left-28 h-[560px] w-[560px] rounded-full blur-[125px] opacity-[0.34] transition-colors duration-700"
          style={{ backgroundColor: activePalette?.via || '#10b981' }}
        />
        <div
          className="absolute top-1/3 -right-28 h-[520px] w-[520px] rounded-full blur-[135px] opacity-[0.26] transition-colors duration-700"
          style={{ backgroundColor: activePalette?.from || '#3b82f6' }}
        />
        <div
          className="absolute -bottom-36 left-1/4 h-[500px] w-[500px] rounded-full blur-[140px] opacity-[0.24] transition-colors duration-700"
          style={{ backgroundColor: activePalette?.accent || '#6366f1' }}
        />
      </div>

      {/* Middle Workspace: Sidebar + Main Viewport + Optional Queue Drawer */}
      <div className="relative z-10 flex min-h-0 flex-1 overflow-hidden">
        <Sidebar
          activeTab={route.tab}
          selectedAlbumSlug={route.albumSlug}
          albums={catalog.albums}
          onSelectTab={navigateTab}
          onSelectAlbum={openAlbum}
        />

        <main
          ref={mainScrollRef}
          className={`relative min-w-0 flex-1 overflow-y-auto overscroll-contain lg:m-3 lg:mb-2 lg:rounded-3xl lg:glass-panel lg:ring-1 lg:ring-slate-900/[0.08] ${mobileBottomPadding}`}
        >
          {audioError && (
            <div className="sticky top-[calc(0.5rem+env(safe-area-inset-top,0px))] z-30 mx-3.5 sm:mx-4 mt-2 flex items-center justify-between gap-2.5 rounded-2xl bg-red-50/95 px-3.5 py-2 text-xs font-semibold text-red-700 ring-1 ring-red-200 shadow-sm backdrop-blur">
              <span className="min-w-0 flex-1">{audioError}</span>
              <div className="flex shrink-0 items-center gap-1.5">
                {translationMode === 'urdu' && (
                  <button
                    type="button"
                    onClick={() => setTranslationMode('off')}
                    className="inline-flex h-9 items-center justify-center rounded-xl bg-red-600 px-3 text-xs font-bold text-white hover:bg-red-700 active:scale-95 transition"
                  >
                    Arabic Only
                  </button>
                )}
                <button
                  type="button"
                  onClick={clearAudioError}
                  aria-label="Dismiss error"
                  className="flex h-9 w-9 items-center justify-center rounded-xl text-red-600 hover:bg-red-100 active:scale-95 transition"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {isLyricsOpen && currentTrack ? (
            <div
              className="relative flex h-full flex-col overflow-hidden bg-[#f8fafc] text-slate-900"
              style={{
                backgroundImage: `linear-gradient(180deg, ${getAlbumPalette(currentTrack.albumNumber).ambient} 0%, rgba(248, 250, 252, 0.92) 48%, #f8fafc 100%)`,
              }}
            >
              <SyncedLyrics onOpenAlbum={openAlbum} onClose={() => setLyricsOpen(false)} />
            </div>
          ) : (
            <>
              {(route.tab === 'home' || route.tab === 'browse') && (
                <HomeView key={route.tab} catalog={catalog} mode={route.tab} onOpenAlbum={openAlbum} />
              )}

              {route.tab === 'search' && (
                <SearchView albums={catalog.albums} onOpenAlbum={openAlbum} />
              )}

              {route.tab === 'library' && (
                <LibraryView albums={catalog.albums} onOpenAlbum={openAlbum} />
              )}

              {route.tab === 'album' && route.albumSlug && (
                <AlbumView
                  slug={route.albumSlug}
                  allAlbums={catalog.albums}
                  onBack={handleBackFromAlbum}
                  onOpenAlbum={openAlbum}
                />
              )}
            </>
          )}
        </main>

        <QueueDrawer onOpenAlbum={openAlbum} />
      </div>

      {/* Persistent Desktop Player Bar & Mobile Floating Mini-Player */}
      <PlayerBar
        onOpenAlbum={openAlbum}
        viewingAlbumSlug={route.tab === 'album' ? route.albumSlug : null}
      />

      {/* Mobile Bottom Navigation */}
      <MobileNav activeTab={route.tab} onSelectTab={navigateTab} />

      {/* Full-Screen Now Playing Sheet */}
      <NowPlayingModal onOpenAlbum={openAlbum} />
    </div>
  );
}

function AuthGate() {
  const { status } = useAuth();

  if (status === 'loading') {
    return (
      <div className="relative flex h-[100dvh] flex-col items-center justify-center gap-3 overflow-hidden bg-[#eef2f7] text-slate-600 pt-safe pb-safe">
        <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
          <div className="absolute -top-32 -left-24 h-[480px] w-[480px] rounded-full bg-emerald-400 blur-[130px] opacity-[0.3]" />
          <div className="absolute -bottom-32 -right-24 h-[480px] w-[480px] rounded-full bg-indigo-400 blur-[135px] opacity-[0.22]" />
        </div>
        <div className="glass-dock relative z-10 flex items-center gap-3 rounded-3xl px-6 py-4">
          <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
          <span className="text-sm font-bold text-slate-800">Loading Qira&apos;ah...</span>
        </div>
      </div>
    );
  }

  if (status !== 'authenticated') {
    return <LoginPage />;
  }

  return (
    <PlayerProvider>
      <AppShell />
    </PlayerProvider>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AuthGate />
    </AuthProvider>
  );
}
