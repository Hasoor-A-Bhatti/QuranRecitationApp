import { Loader2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AlbumView } from './components/AlbumView';
import { HomeView } from './components/HomeView';
import { LibraryView } from './components/LibraryView';
import { MobileNav } from './components/MobileNav';
import { NowPlayingModal } from './components/NowPlayingModal';
import { PlayerBar } from './components/PlayerBar';
import { QueueDrawer } from './components/QueueDrawer';
import { SearchView } from './components/SearchView';
import { Sidebar, type NavTab } from './components/Sidebar';
import { SyncedLyrics } from './components/SyncedLyrics';
import { PlayerProvider, usePlayer } from './context/PlayerContext';
import { fetchCatalog } from './data/catalogService';
import type { Catalog } from './types/quran';
import { getAlbumPalette } from './utils/artwork';

interface RouteState {
  tab: NavTab;
  albumSlug: string | null;
}

function parseHashRoute(): RouteState {
  const hash = window.location.hash.replace(/^#\/?/, '');
  if (hash.startsWith('album/')) {
    const slug = decodeURIComponent(hash.slice('album/'.length));
    if (slug) return { tab: 'album', albumSlug: slug };
  }
  if (hash === 'browse') return { tab: 'browse', albumSlug: null };
  if (hash === 'search') return { tab: 'search', albumSlug: null };
  if (hash === 'library') return { tab: 'library', albumSlug: null };
  return { tab: 'home', albumSlug: null };
}

function AppShell() {
  const { registerCatalogAlbums, currentTrack, audioError, isLyricsOpen, setLyricsOpen } = usePlayer();
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [route, setRoute] = useState<RouteState>(parseHashRoute);
  const previousTabRef = useRef<Exclude<NavTab, 'album'>>('home');
  const mainScrollRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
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
    const onHashChange = () => {
      setRoute(parseHashRoute());
      mainScrollRef.current?.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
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
    mainScrollRef.current?.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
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
    mainScrollRef.current?.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [route.tab, setLyricsOpen]);

  const handleBackFromAlbum = useCallback(() => {
    navigateTab(previousTabRef.current || 'home');
  }, [navigateTab]);

  if (loadError) {
    return (
      <div className="flex h-full items-center justify-center bg-[#090a0d] p-6 text-center">
        <div className="max-w-md rounded-2xl bg-[#111318] p-6 ring-1 ring-white/10">
          <h1 className="text-lg font-bold text-white">Could not load Quran catalog</h1>
          <p className="mt-2 text-sm text-zinc-400">{loadError}</p>
        </div>
      </div>
    );
  }

  if (!catalog) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-[#090a0d] text-zinc-400">
        <Loader2 className="h-7 w-7 animate-spin text-emerald-400" />
        <p className="text-sm font-medium">Loading 114 chapter albums...</p>
      </div>
    );
  }

  // Reserve bottom space on mobile for nav bar + floating mini-player
  const mobileBottomPadding = currentTrack
    ? 'pb-[calc(9.5rem+env(safe-area-inset-bottom,0px))] lg:pb-0'
    : 'pb-[calc(5rem+env(safe-area-inset-bottom,0px))] lg:pb-0';

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-[#090a0d]">
      {/* Middle Workspace: Sidebar + Main Viewport + Optional Queue Drawer */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <Sidebar
          activeTab={route.tab}
          selectedAlbumSlug={route.albumSlug}
          albums={catalog.albums}
          onSelectTab={navigateTab}
          onSelectAlbum={openAlbum}
        />

        <main
          ref={mainScrollRef}
          className={`relative min-w-0 flex-1 overflow-y-auto overscroll-contain lg:m-2.5 lg:rounded-2xl lg:bg-[#111318] lg:ring-1 lg:ring-white/[0.06] ${mobileBottomPadding}`}
        >
          {audioError && (
            <div className="sticky top-2 z-20 mx-4 mt-2 rounded-xl bg-red-950/90 px-4 py-2 text-xs font-medium text-red-200 ring-1 ring-red-500/30 backdrop-blur">
              {audioError}
            </div>
          )}

          {isLyricsOpen && currentTrack ? (
            <div
              className="relative flex h-full flex-col overflow-hidden"
              style={{
                backgroundImage: `linear-gradient(180deg, ${getAlbumPalette(currentTrack.albumNumber).from} 0%, ${getAlbumPalette(currentTrack.albumNumber).to} 55%, #0c0e13 100%)`,
              }}
            >
              <SyncedLyrics onOpenAlbum={openAlbum} onClose={() => setLyricsOpen(false)} />
            </div>
          ) : (
            <>
              {(route.tab === 'home' || route.tab === 'browse') && (
                <HomeView catalog={catalog} mode={route.tab} onOpenAlbum={openAlbum} />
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
      <PlayerBar onOpenAlbum={openAlbum} />

      {/* Mobile Bottom Navigation */}
      <MobileNav activeTab={route.tab} onSelectTab={navigateTab} />

      {/* Full-Screen Now Playing Sheet */}
      <NowPlayingModal onOpenAlbum={openAlbum} />
    </div>
  );
}

export default function App() {
  return (
    <PlayerProvider>
      <AppShell />
    </PlayerProvider>
  );
}
