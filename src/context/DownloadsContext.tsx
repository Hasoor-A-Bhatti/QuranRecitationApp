import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { fetchAlbumManifest } from '../data/catalogService';
import type { AlbumManifest, AlbumSummary, LikedVerse } from '../types/quran';
import { getTranslationApiBase } from '../utils/format';
import { playbackBridge } from './PlayerContext';

/**
 * Offline downloads for chapters and the Liked Verses playlist.
 *
 * Files live on the device (iOS native OfflineStore); the native player and CarPlay pick them up
 * automatically. Each verse is "downloaded" once both its Arabic recitation and Urdu translation exist.
 */

interface OfflineVerse {
  surah: number;
  ayah: number;
  remoteUrl: string;
}

interface DownloadProgressPayload {
  jobId: string;
  completed: number;
  failed: number;
  total: number;
  state: 'running' | 'done' | 'cancelled';
}

interface OfflineStatePayload {
  arabic: string[];
  urdu: string[];
  totalBytes: number;
}

interface OfflineBridge {
  downloadVerses(options: {
    jobId: string;
    verses: OfflineVerse[];
    includeTranslation: boolean;
    translationApiBase: string;
  }): Promise<{ total: number }>;
  cancelDownload(options: { jobId: string }): Promise<void>;
  removeVerses(options: { verses: Array<{ surah: number; ayah: number }> }): Promise<void>;
  removeAllDownloads(): Promise<void>;
  getOfflineState(): Promise<OfflineStatePayload>;
  addListener(
    eventName: 'downloadProgress',
    listener: (payload: DownloadProgressPayload) => void
  ): Promise<PluginListenerHandle>;
}

const bridge = playbackBridge as unknown as OfflineBridge;

export type DownloadState = 'none' | 'partial' | 'downloading' | 'downloaded';

export interface DownloadStatus {
  state: DownloadState;
  /** 0..1 while downloading, otherwise the share of verses already stored. */
  progress: number;
  failed: number;
}

export const LIKED_PLAYLIST_ID = 'liked';

export function albumJobId(slug: string): string {
  return `album:${slug}`;
}

interface DownloadsContextValue {
  supported: boolean;
  totalBytes: number;
  downloadedVerseKeys: ReadonlySet<string>;
  isVerseDownloaded: (surah: number, ayah: number) => boolean;
  getAlbumStatus: (album: Pick<AlbumSummary, 'slug' | 'number' | 'verseCount'>) => DownloadStatus;
  getLikedStatus: (liked: LikedVerse[]) => DownloadStatus;
  downloadAlbum: (album: AlbumManifest | AlbumSummary) => Promise<void>;
  removeAlbum: (album: Pick<AlbumSummary, 'slug' | 'number' | 'verseCount'>) => Promise<void>;
  downloadLiked: (liked: LikedVerse[]) => Promise<void>;
  removeLiked: (liked: LikedVerse[]) => Promise<void>;
  cancel: (jobId: string) => Promise<void>;
  removeAll: () => Promise<void>;
}

const DownloadsContext = createContext<DownloadsContextValue | null>(null);

function isOfflineSupported(): boolean {
  return Capacitor.getPlatform() === 'ios' && Capacitor.isPluginAvailable('PlaybackBridge');
}

function verseKey(surah: number, ayah: number): string {
  return `${surah}:${ayah}`;
}

/** Liked verses store "surah:ayah" as their key and the album number as the surah. */
function likedSurahAyah(v: LikedVerse): { surah: number; ayah: number } {
  return { surah: v.albumNumber, ayah: v.ayah };
}

export function DownloadsProvider({ children }: { children: React.ReactNode }) {
  const supported = useMemo(isOfflineSupported, []);
  const [arabicKeys, setArabicKeys] = useState<Set<string>>(() => new Set());
  const [urduKeys, setUrduKeys] = useState<Set<string>>(() => new Set());
  const [totalBytes, setTotalBytes] = useState(0);
  const [jobs, setJobs] = useState<Record<string, DownloadProgressPayload>>({});
  const refreshTimerRef = useRef<number | null>(null);

  const refresh = useCallback(async () => {
    if (!supported) return;
    try {
      const state = await bridge.getOfflineState();
      setArabicKeys(new Set(state.arabic));
      setUrduKeys(new Set(state.urdu));
      setTotalBytes(state.totalBytes);
    } catch {
      // Native store unavailable: keep the last known state.
    }
  }, [supported]);

  // Coalesce refreshes while a download is streaming progress events.
  const scheduleRefresh = useCallback(
    (delay = 600) => {
      if (refreshTimerRef.current !== null) return;
      refreshTimerRef.current = window.setTimeout(() => {
        refreshTimerRef.current = null;
        void refresh();
      }, delay);
    },
    [refresh]
  );

  useEffect(() => {
    if (!supported) return;
    void refresh();
    let handle: PluginListenerHandle | null = null;
    let disposed = false;
    bridge
      .addListener('downloadProgress', (payload) => {
        setJobs((prev) => {
          if (payload.state !== 'running') {
            const next = { ...prev };
            delete next[payload.jobId];
            return next;
          }
          return { ...prev, [payload.jobId]: payload };
        });
        if (payload.state === 'running') scheduleRefresh();
        else void refresh();
      })
      .then((h) => {
        if (disposed) void h.remove();
        else handle = h;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      void handle?.remove();
      if (refreshTimerRef.current !== null) window.clearTimeout(refreshTimerRef.current);
    };
  }, [refresh, scheduleRefresh, supported]);

  const downloadedVerseKeys = useMemo(() => {
    const both = new Set<string>();
    for (const key of arabicKeys) if (urduKeys.has(key)) both.add(key);
    return both;
  }, [arabicKeys, urduKeys]);

  const isVerseDownloaded = useCallback(
    (surah: number, ayah: number) => downloadedVerseKeys.has(verseKey(surah, ayah)),
    [downloadedVerseKeys]
  );

  const statusFor = useCallback(
    (jobId: string, keys: string[]): DownloadStatus => {
      const job = jobs[jobId];
      if (job) {
        return {
          state: 'downloading',
          progress: job.total > 0 ? job.completed / job.total : 0,
          failed: job.failed,
        };
      }
      if (keys.length === 0) return { state: 'none', progress: 0, failed: 0 };
      const stored = keys.reduce((n, k) => n + (downloadedVerseKeys.has(k) ? 1 : 0), 0);
      if (stored === 0) return { state: 'none', progress: 0, failed: 0 };
      if (stored === keys.length) return { state: 'downloaded', progress: 1, failed: 0 };
      return { state: 'partial', progress: stored / keys.length, failed: 0 };
    },
    [downloadedVerseKeys, jobs]
  );

  const albumKeys = (album: Pick<AlbumSummary, 'number' | 'verseCount'>) =>
    Array.from({ length: album.verseCount }, (_, i) => verseKey(album.number, i + 1));

  const getAlbumStatus = useCallback(
    (album: Pick<AlbumSummary, 'slug' | 'number' | 'verseCount'>) =>
      statusFor(albumJobId(album.slug), albumKeys(album)),
    [statusFor]
  );

  const getLikedStatus = useCallback(
    (liked: LikedVerse[]) =>
      statusFor(
        LIKED_PLAYLIST_ID,
        liked.map((v) => {
          const { surah, ayah } = likedSurahAyah(v);
          return verseKey(surah, ayah);
        })
      ),
    [statusFor]
  );

  const startJob = useCallback(
    async (jobId: string, verses: OfflineVerse[]) => {
      if (!supported || verses.length === 0) return;
      // Show the ring immediately; native progress events take over from here.
      setJobs((prev) => ({
        ...prev,
        [jobId]: { jobId, completed: 0, failed: 0, total: verses.length * 2, state: 'running' },
      }));
      try {
        await bridge.downloadVerses({
          jobId,
          verses,
          includeTranslation: true,
          translationApiBase: getTranslationApiBase(),
        });
      } catch {
        setJobs((prev) => {
          const next = { ...prev };
          delete next[jobId];
          return next;
        });
      }
    },
    [supported]
  );

  const downloadAlbum = useCallback(
    async (album: AlbumManifest | AlbumSummary) => {
      const manifest = 'tracks' in album ? album : await fetchAlbumManifest(album.slug);
      await startJob(
        albumJobId(manifest.slug),
        manifest.tracks.map((t) => ({ surah: t.surah, ayah: t.ayah, remoteUrl: t.remoteUrl }))
      );
    },
    [startJob]
  );

  const removeVerses = useCallback(
    async (verses: Array<{ surah: number; ayah: number }>) => {
      if (!supported || verses.length === 0) return;
      await bridge.removeVerses({ verses }).catch(() => {});
      await refresh();
    },
    [refresh, supported]
  );

  const removeAlbum = useCallback(
    async (album: Pick<AlbumSummary, 'slug' | 'number' | 'verseCount'>) => {
      await bridge.cancelDownload({ jobId: albumJobId(album.slug) }).catch(() => {});
      await removeVerses(
        Array.from({ length: album.verseCount }, (_, i) => ({ surah: album.number, ayah: i + 1 }))
      );
    },
    [removeVerses]
  );

  const downloadLiked = useCallback(
    async (liked: LikedVerse[]) => {
      if (liked.length === 0) return;
      const slugs = Array.from(new Set(liked.map((v) => v.albumSlug)));
      const manifests = await Promise.all(slugs.map((s) => fetchAlbumManifest(s).catch(() => null)));
      const bySlug = new Map(manifests.filter(Boolean).map((m) => [m!.slug, m!]));
      const verses: OfflineVerse[] = [];
      for (const v of liked) {
        const track = bySlug.get(v.albumSlug)?.tracks.find((t) => t.ayah === v.ayah);
        if (track) verses.push({ surah: track.surah, ayah: track.ayah, remoteUrl: track.remoteUrl });
      }
      await startJob(LIKED_PLAYLIST_ID, verses);
    },
    [startJob]
  );

  const removeLiked = useCallback(
    async (liked: LikedVerse[]) => {
      await bridge.cancelDownload({ jobId: LIKED_PLAYLIST_ID }).catch(() => {});
      await removeVerses(liked.map(likedSurahAyah));
    },
    [removeVerses]
  );

  const cancel = useCallback(
    async (jobId: string) => {
      if (!supported) return;
      await bridge.cancelDownload({ jobId }).catch(() => {});
    },
    [supported]
  );

  const removeAll = useCallback(async () => {
    if (!supported) return;
    await bridge.removeAllDownloads().catch(() => {});
    setJobs({});
    await refresh();
  }, [refresh, supported]);

  const value = useMemo<DownloadsContextValue>(
    () => ({
      supported,
      totalBytes,
      downloadedVerseKeys,
      isVerseDownloaded,
      getAlbumStatus,
      getLikedStatus,
      downloadAlbum,
      removeAlbum,
      downloadLiked,
      removeLiked,
      cancel,
      removeAll,
    }),
    [
      supported,
      totalBytes,
      downloadedVerseKeys,
      isVerseDownloaded,
      getAlbumStatus,
      getLikedStatus,
      downloadAlbum,
      removeAlbum,
      downloadLiked,
      removeLiked,
      cancel,
      removeAll,
    ]
  );

  return <DownloadsContext.Provider value={value}>{children}</DownloadsContext.Provider>;
}

export function useDownloads(): DownloadsContextValue {
  const ctx = useContext(DownloadsContext);
  if (!ctx) throw new Error('useDownloads must be used within DownloadsProvider');
  return ctx;
}
