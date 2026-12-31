import { Capacitor } from '@capacitor/core';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { X } from 'lucide-react';
import { MotionConfig } from 'motion/react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AlbumView } from './components/AlbumView';
import { HomeView } from './components/HomeView';
import { LibraryView } from './components/LibraryView';
import { MobileNav } from './components/MobileNav';
import { NativeSignInGate } from './components/NativeSignInGate';
import { ProfileModal } from './components/ProfileModal';
import { NowPlayingModal } from './components/NowPlayingModal';
import { PlayerBar } from './components/PlayerBar';
import { QueueDrawer } from './components/QueueDrawer';
import { SearchView } from './components/SearchView';
import { Sidebar, type NavTab } from './components/Sidebar';
import { SyncedLyrics } from './components/SyncedLyrics';
import { VerseNoteSheet } from './components/VerseNoteSheet';
import { DownloadsProvider } from './context/DownloadsContext';
import { playbackBridge, PlayerProvider, usePlayer } from './context/PlayerContext';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import { fetchCatalog } from './data/catalogService';
import { useUserProfile } from './hooks/useUserProfile';
import { useWebSession } from './hooks/useWebSession';
import type { Catalog } from './types/quran';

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
    setProfileOpen,
  } = usePlayer();
  const { theme } = useTheme();
  const webSession = useWebSession();
  const userProfile = useUserProfile(webSession);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [launchPhase, setLaunchPhase] = useState<'visible' | 'fading' | 'hidden'>('visible');
  const [route, setRoute] = useState<RouteState>(parseHashRoute);
  const previousTabRef = useRef<Exclude<NavTab, 'album'>>('home');
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const nativeSplashHiddenRef = useRef(false);

  const hideNativeSplashOnce = useCallback(() => {
    if (!Capacitor.isNativePlatform() || nativeSplashHiddenRef.current) return;
    nativeSplashHiddenRef.current = true;
    // Exact black-and-gold match underneath -> instant handoff with zero flash or jump
    SplashScreen.hide({ fadeOutDuration: 0 }).catch(() => {});
  }, []);

  // Reveal the matching WebView launch cover seamlessly once its first frame has painted
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let raf1 = 0;
    let raf2 = 0;
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        hideNativeSplashOnce();
      });
    });
    const fallbackTimer = window.setTimeout(hideNativeSplashOnce, 1200);
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
      window.clearTimeout(fallbackTimer);
    };
  }, [hideNativeSplashOnce]);

  const showNativeSignInGate =
    Capacitor.isNativePlatform() &&
    webSession.isSessionResolved &&
    !webSession.authenticated &&
    !webSession.guestDismissed;

  // Close modal sheets above top layer when returning to the native Sign-In gate
  useEffect(() => {
    if (!showNativeSignInGate) return;
    setProfileOpen(false);
    setLyricsOpen(false);
  }, [showNativeSignInGate, setProfileOpen, setLyricsOpen]);

  // Keep native iOS status bar glyphs light over the black launch cover and sign-in gate, then match active theme
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const style =
      (launchPhase === 'visible' && !loadError) || showNativeSignInGate
        ? Style.Dark
        : theme === 'dark'
          ? Style.Dark
          : Style.Light;
    StatusBar.setStyle({ style }).catch(() => {});
  }, [theme, launchPhase, loadError, showNativeSignInGate]);

  // Dismiss native splash & start cross-fade once catalog and Keychain session are ready (or hide immediately on error)
  useEffect(() => {
    if (loadError) {
      hideNativeSplashOnce();
      setLaunchPhase('hidden');
      return;
    }
    if (!catalog || !webSession.isSessionResolved || launchPhase !== 'visible') return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const raf = window.requestAnimationFrame(() => {
      hideNativeSplashOnce();
      setLaunchPhase(prefersReducedMotion ? 'hidden' : 'fading');
    });

    return () => {
      window.cancelAnimationFrame(raf);
    };
  }, [catalog, webSession.isSessionResolved, loadError, launchPhase, hideNativeSplashOnce]);

  // Unmount the launch cover cleanly after the 240ms cross-fade finishes
  useEffect(() => {
    if (launchPhase !== 'fading') return;
    const fadeTimer = window.setTimeout(() => setLaunchPhase('hidden'), 260);
    return () => window.clearTimeout(fadeTimer);
  }, [launchPhase]);

  // Sync native iOS UIWindow + WKWebView backing color with active theme (eliminates black flash in Light Mode)
  useEffect(() => {
    if (Capacitor.getPlatform() === 'ios' && Capacitor.isPluginAvailable('PlaybackBridge')) {
      void playbackBridge.setAppearance?.({ isDark: theme === 'dark' }).catch(() => {});
    }
  }, [theme]);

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
    }
    setRoute({ tab, albumSlug: null });
    // Tapping the tab you are already on scrolls to top
    if (tab === route.tab && mainScrollRef.current) mainScrollRef.current.scrollTop = 0;
  }, [route.tab, setLyricsOpen]);

  const openAlbum = useCallback((slug: string) => {
    setLyricsOpen(false);
    if (route.tab !== 'album') {
      previousTabRef.current = route.tab;
    }
    const nextHash = `#/album/${encodeURIComponent(slug)}`;
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
    setRoute({ tab: 'album', albumSlug: slug });
  }, [route.tab, setLyricsOpen]);

  const handleBackFromAlbum = useCallback(() => {
    navigateTab(previousTabRef.current || 'home');
  }, [navigateTab]);

  // Main tabs share one scroller: remember each tab's position; chapters always open at the top
  const tabScrollRef = useRef<Partial<Record<NavTab, number>>>({});
  useLayoutEffect(() => {
    const el = mainScrollRef.current;
    if (!el || isLyricsOpen) return;
    el.scrollTop = route.tab === 'album' ? 0 : (tabScrollRef.current[route.tab] ?? 0);
  }, [route.tab, route.albumSlug, isLyricsOpen, catalog]);

  if (loadError) {
    return (
      <div className="flex h-full items-center justify-center bg-app-bg p-6 pt-safe pb-safe text-center">
        <div className="max-w-md">
          <h1 className="text-xl font-bold text-label">Could not load Quran catalog</h1>
          <p className="mt-2 text-[15px] text-label-2">{loadError}</p>
          <button
            type="button"
            onClick={loadCatalog}
            className="mt-5 inline-flex h-11 items-center justify-center rounded-full bg-fill px-6 text-[15px] font-semibold text-accent active:scale-95 transition"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const showLaunchCover = launchPhase !== 'hidden';
  const launchCover = showLaunchCover ? (
    <div
      data-testid="launch-cover"
      data-phase={launchPhase}
      role="status"
      aria-live="polite"
      aria-label="Loading Minnatus Samee"
      className={`launch-cover ${launchPhase === 'fading' ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}
    >
      <img
        src="/splash-logo.png"
        alt="Minnatus Samee"
        className="launch-cover-logo"
        decoding="sync"
      />
      <div className="launch-cover-status">
        <span className="launch-spinner" aria-hidden="true" />
        <span className="text-[13px] font-medium tracking-[0.01em] text-[#e6d5ad]/72">
          Loading chapters
        </span>
      </div>
    </div>
  ) : null;

  // Reserve exact height of the floating mobile tab bar (+ mini-player capsule); views supply inner bottom gap
  const mobileBottomPadding = currentTrack
    ? 'pb-[calc(max(0.75rem,env(safe-area-inset-bottom,0px)-0.25rem)+8rem)] lg:pb-0'
    : 'pb-[calc(max(0.75rem,env(safe-area-inset-bottom,0px)-0.25rem)+3.875rem)] lg:pb-0';

  return (
    <>
      {catalog && (
        <div
          inert={showNativeSignInGate ? true : undefined}
          className="relative flex h-[100dvh] flex-col overflow-hidden bg-app-bg text-label"
        >
      {/* Middle Workspace: Sidebar + Main Viewport + Optional Queue Drawer */}
      <div className="relative z-10 flex min-h-0 flex-1 overflow-hidden">
        <Sidebar
          activeTab={route.tab}
          selectedAlbumSlug={route.albumSlug}
          albums={catalog.albums}
          webSession={webSession}
          onSelectTab={navigateTab}
          onSelectAlbum={openAlbum}
        />

        <main
          ref={mainScrollRef}
          onScroll={(e) => {
            if (!isLyricsOpen) tabScrollRef.current[route.tab] = e.currentTarget.scrollTop;
          }}
          className={`app-scroll-pane relative min-w-0 flex-1 overflow-y-auto overscroll-contain lg:m-3 lg:mb-2 lg:rounded-xl lg:ring-[0.5px] lg:ring-separator ${mobileBottomPadding}`}
        >
          {audioError && (
            <div className="sticky top-[calc(0.5rem+env(safe-area-inset-top,0px))] z-30 mx-3.5 sm:mx-4 mt-2 flex items-center justify-between gap-2.5 rounded-2xl bg-red-50/95 px-3.5 py-2 text-xs font-semibold text-red-700 ring-1 ring-red-200 shadow-sm backdrop-blur">
              <span className="min-w-0 flex-1">{audioError}</span>
              <div className="flex shrink-0 items-center gap-1.5">
                {translationMode !== 'off' && (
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
            <div className="relative flex h-full flex-col overflow-hidden bg-app-bg text-label">
              <SyncedLyrics onOpenAlbum={openAlbum} onClose={() => setLyricsOpen(false)} />
            </div>
          ) : (
            <div className="relative z-10 min-h-full">
              {/* Keep primary tabs mounted & toggled via display to guarantee 0ms paint and eliminate iOS WKWebView black tile eviction on tab switches */}
              <div className={route.tab === 'home' ? 'block' : 'hidden'}>
                <HomeView catalog={catalog} mode="home" onOpenAlbum={openAlbum} webSession={webSession} />
              </div>

              <div className={route.tab === 'browse' ? 'block' : 'hidden'}>
                <HomeView catalog={catalog} mode="browse" onOpenAlbum={openAlbum} webSession={webSession} />
              </div>

              <div className={route.tab === 'library' ? 'block' : 'hidden'}>
                <LibraryView albums={catalog.albums} onOpenAlbum={openAlbum} webSession={webSession} />
              </div>

              {route.tab === 'search' && (
                <SearchView albums={catalog.albums} onOpenAlbum={openAlbum} webSession={webSession} />
              )}

              {route.tab === 'album' && route.albumSlug && (
                <AlbumView
                  slug={route.albumSlug}
                  allAlbums={catalog.albums}
                  onBack={handleBackFromAlbum}
                  onOpenAlbum={openAlbum}
                />
              )}
            </div>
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

          <ProfileModal session={webSession} profile={userProfile} albums={catalog.albums} onOpenAlbum={openAlbum} />

          <VerseNoteSheet />
        </div>
      )}
      {showNativeSignInGate && <NativeSignInGate session={webSession} />}
      {launchCover}
    </>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <MotionConfig reducedMotion="user">
        <PlayerProvider>
          <DownloadsProvider>
            <AppShell />
          </DownloadsProvider>
        </PlayerProvider>
      </MotionConfig>
    </ThemeProvider>
  );
}
