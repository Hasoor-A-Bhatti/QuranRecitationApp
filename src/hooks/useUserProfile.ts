import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePlayer } from '../context/PlayerContext';
import { fetchAlbumManifest } from '../data/catalogService';
import type { AlbumManifest, LikedVerse, SyncedProfile, UserSettings } from '../types/quran';
import { getTranslationApiBase } from '../utils/format';
import { isVerseKey, mergeActivity, mergeList, mergeNotes, sanitizeNotes } from '../utils/progress';
import type { WebSessionValue } from './useWebSession';

export type SyncState = 'idle' | 'syncing' | 'synced' | 'local_only' | 'error';

/** What this browser and the account last agreed on; lets a removal be told apart from "not seen yet". */
const BASE_KEY = 'qiraah:syncBase:v1';
const RESET_KEY = 'qiraah:pendingReset:v1';

type CloudProfile = Record<string, any>;

const slugRe = /^\d{3}-[a-z0-9-]+$/i;
const unique = <T,>(list: T[]) => [...new Set(list)];
const clampRate = (rate: number) => Math.max(0.5, Math.min(2, rate));
const verseKeyOfLike = (like: LikedVerse) => like.verseKey;

/** Local shapes -> the /api/user/profile schema. One invalid entry would 400 the whole write. */
export function toCloud(p: SyncedProfile): CloudProfile {
  return {
    completedVerses: p.completedVerses,
    dailyActivity: p.dailyActivity,
    favorites: p.favorites.filter((slug) => slugRe.test(slug)).slice(0, 114),
    likedVerses: p.likedVerses
      .filter((v) => slugRe.test(v.albumSlug) && isVerseKey(v.verseKey))
      // The server rejects any other key; the rest is rebuilt from the chapter on the way back.
      .map((v) => ({
        albumSlug: v.albumSlug,
        ayah: v.ayah,
        albumTitle: (v.albumName ?? '').slice(0, 200),
        arabicText: '',
        likedAt: new Date(v.likedAt || 0).toISOString(),
      })),
    recentChapters: p.recentChapters.filter((slug) => slugRe.test(slug)).slice(0, 20),
    lastPlayed: p.lastPlayed,
    verseNotes: sanitizeNotes(p.verseNotes),
    settings: {
      ...p.settings,
      arabicPlaybackRate: clampRate(p.settings.arabicPlaybackRate),
      urduPlaybackRate: clampRate(p.settings.urduPlaybackRate),
    },
  };
}

export function fromCloud(
  cloud: CloudProfile,
  fallback: UserSettings,
  manifests: ReadonlyMap<string, AlbumManifest> = new Map()
): SyncedProfile {
  const likes: LikedVerse[] = (cloud.likedVerses ?? []).map(({ albumSlug, albumTitle, ayah, likedAt }: any) => {
    const albumNumber = parseInt(albumSlug, 10);
    const manifest = manifests.get(albumSlug);
    const albumName = manifest?.name ?? albumTitle;
    return {
      verseKey: `${albumNumber}:${ayah}`,
      albumSlug,
      albumNumber,
      albumName,
      albumArabicName: manifest?.arabicName ?? '',
      ayah,
      title: `${albumName} — Verse ${ayah}`,
      durationFormatted: manifest?.tracks.find((t) => t.ayah === ayah)?.durationFormatted ?? '',
      likedAt: Date.parse(likedAt) || 0,
    };
  });
  return {
    completedVerses: unique<string>((cloud.completedVerses ?? []).filter(isVerseKey)),
    dailyActivity: cloud.dailyActivity ?? {},
    favorites: unique<string>(cloud.favorites ?? []),
    likedVerses: mergeList([], likes, [], verseKeyOfLike),
    recentChapters: unique<string>(cloud.recentChapters ?? []).slice(0, 12),
    lastPlayed: cloud.lastPlayed ?? null,
    verseNotes: sanitizeNotes(cloud.verseNotes),
    settings: { ...fallback, ...cloud.settings },
  };
}

/** A never-written account answers with server defaults, which must not override this device. */
function isUntouched(cloud: CloudProfile): boolean {
  const s = cloud.settings ?? {};
  return (
    ['completedVerses', 'favorites', 'likedVerses', 'recentChapters'].every((key) => !cloud[key]?.length) &&
    !Object.keys(cloud.dailyActivity ?? {}).length &&
    !Object.keys(cloud.verseNotes ?? {}).length &&
    !cloud.lastPlayed &&
    s.dailyGoalVerses === 5 &&
    s.autoMarkCompleted === false &&
    s.theme === 'dark'
  );
}

export function mergeProfiles(
  base: SyncedProfile | null,
  local: SyncedProfile,
  cloud: SyncedProfile,
  cloudUntouched: boolean
): SyncedProfile {
  const settings = { ...local.settings } as Record<string, unknown>;
  for (const key of Object.keys(settings) as (keyof UserSettings)[]) {
    const changedHere = base ? local.settings[key] !== base.settings[key] : cloudUntouched;
    if (!changedHere) settings[key] = cloud.settings[key];
  }
  const merged = settings as unknown as UserSettings;
  const recentUnchanged = base && base.recentChapters.join() === local.recentChapters.join();
  const newer = [local.lastPlayed, cloud.lastPlayed]
    .filter((v) => v !== null)
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0];

  return {
    completedVerses: mergeList(base?.completedVerses ?? [], local.completedVerses, cloud.completedVerses, String),
    dailyActivity: mergeActivity(base?.dailyActivity ?? {}, local.dailyActivity, cloud.dailyActivity),
    favorites: mergeList(base?.favorites ?? [], local.favorites, cloud.favorites, String),
    likedVerses: mergeList(base?.likedVerses ?? [], local.likedVerses, cloud.likedVerses, verseKeyOfLike),
    recentChapters: unique(
      recentUnchanged
        ? [...cloud.recentChapters, ...local.recentChapters]
        : [...local.recentChapters, ...cloud.recentChapters]
    ).slice(0, 12),
    verseNotes: mergeNotes(base?.verseNotes ?? {}, local.verseNotes, cloud.verseNotes),
    lastPlayed: (merged.smartResume ? newer : local.lastPlayed ?? newer) ?? null,
    settings: merged,
  };
}

/** True when `next` lacks something the account holds, which a union write could never remove. */
export function removesFromCloud(cloud: SyncedProfile, next: SyncedProfile): boolean {
  const lost = (a: string[], b: string[]) => a.some((item) => !b.includes(item));
  return (
    lost(cloud.completedVerses, next.completedVerses) ||
    lost(cloud.favorites, next.favorites) ||
    lost(Object.keys(cloud.verseNotes), Object.keys(next.verseNotes)) ||
    lost(cloud.likedVerses.map(verseKeyOfLike), next.likedVerses.map(verseKeyOfLike)) ||
    Object.entries(cloud.dailyActivity).some(([date, count]) => (next.dailyActivity[date] ?? 0) < count)
  );
}

/** Order-independent fingerprint of what would be written. */
function signature(p: SyncedProfile): string {
  const c = toCloud(p);
  const sorted = (o: object) => Object.entries(o).sort(([a], [b]) => a.localeCompare(b));
  return JSON.stringify([
    [...c.completedVerses].sort(),
    sorted(c.dailyActivity),
    [...c.favorites].sort(),
    c.likedVerses.map((v: { albumSlug: string; ayah: number }) => `${v.albumSlug}:${v.ayah}`).sort(),
    c.recentChapters,
    c.lastPlayed && [c.lastPlayed.albumSlug, c.lastPlayed.ayah],
    sorted(c.settings),
    sorted(c.verseNotes).map(([key, n]: [string, any]) => [key, n.text, n.tag, n.updatedAt]),
  ]);
}

function readBase(): { userId: string; base: SyncedProfile } | null {
  try {
    return JSON.parse(localStorage.getItem(BASE_KEY) ?? 'null');
  } catch {
    return null;
  }
}

/** Cookie on the web; on native iOS the absolute API with the Keychain token. */
async function api(path: string, token: string | null, init: RequestInit = {}) {
  const headers: Record<string, string> = {};
  if (init.method) headers['Content-Type'] = 'application/json';
  if (init.method || token) headers['X-Requested-With'] = 'fetch';
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(token ? `${getTranslationApiBase()}${path}` : path, {
    credentials: token ? 'omit' : 'same-origin',
    cache: 'no-store',
    ...init,
    headers,
  });
  if (!response.ok) throw Object.assign(new Error(`Request failed (${response.status})`), { status: response.status });
  return response.json();
}

export function useUserProfile(session: WebSessionValue) {
  const { syncedProfile, applySyncedProfile, resetReadingProgress, clearLocalData } = usePlayer();
  const userId = session.authenticated ? session.userId : null;
  const { authToken, expireSession } = session;
  const userRef = useRef(userId);
  userRef.current = userId;
  const [syncState, setSyncState] = useState<SyncState>('local_only');
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const applyRef = useRef(applySyncedProfile);
  applyRef.current = applySyncedProfile;
  const localRef = useRef(syncedProfile);
  localRef.current = syncedProfile;
  const syncedSignature = useRef('');
  const queue = useRef<Promise<void>>(Promise.resolve());
  const deleted = useRef(false);
  const localSignature = useMemo(() => signature(syncedProfile), [syncedProfile]);

  const runSync = useCallback(async () => {
    if (!userId || deleted.current) return;
    setSyncState('syncing');
    try {
      const data = await api('/api/user/profile', authToken);
      // No database behind the API: its empty profile is not the account's, so never merge it in.
      if (data.persisted === false) return setSyncState('local_only');

      if (userRef.current !== userId) return; // signed out or switched while loading
      const local = localRef.current;
      const stored = readBase();
      const untouched = isUntouched(data.profile);
      // A failed chapter load fails the sync, so a like is never stored with blank details.
      const slugs = unique<string>((data.profile.likedVerses ?? []).map((v: LikedVerse) => v.albumSlug));
      const manifests = await Promise.all(slugs.map(fetchAlbumManifest));
      const cloud = fromCloud(data.profile, local.settings, new Map(manifests.map((m) => [m.slug, m])));
      let merged: SyncedProfile;
      if (stored && stored.userId !== userId) {
        // Someone else's progress is on this device: don't write it into this account.
        merged = untouched ? { ...cloud, settings: local.settings } : cloud;
      } else {
        let base = stored && !untouched ? stored.base : null;
        // A response without notes at all says nothing about deletions.
        if (base && !data.profile.verseNotes) base = { ...base, verseNotes: {} };
        const resetting = localStorage.getItem(RESET_KEY) === userId;
        const source = resetting ? { ...cloud, completedVerses: local.completedVerses, dailyActivity: local.dailyActivity } : cloud;
        merged = mergeProfiles(base, local, source, untouched);
      }
      if (signature(merged) !== signature(local)) applyRef.current(merged);

      const written = fromCloud(toCloud(merged), merged.settings);
      if (untouched || signature(written) !== signature(cloud)) {
        const saved = await api('/api/user/profile', authToken, {
          method: 'PUT',
          body: JSON.stringify({ profile: toCloud(merged), replace: removesFromCloud(cloud, written) }),
        });
        if (saved.persisted === false) return setSyncState('local_only');
      }
      localStorage.setItem(BASE_KEY, JSON.stringify({ userId, base: written }));
      localStorage.removeItem(RESET_KEY);
      syncedSignature.current = signature(merged);
      setLastSyncedAt(Date.now());
      setSyncState('synced');
    } catch (error) {
      if (authToken && (error as { status?: number }).status === 401) return void expireSession();
      setSyncState('error');
    }
  }, [userId, authToken, expireSession]);

  const syncNow = useCallback(() => {
    queue.current = queue.current.then(runSync, runSync);
    return queue.current;
  }, [runSync]);

  // A different account (or none) starts from a clean slate.
  useEffect(() => {
    deleted.current = false;
    syncedSignature.current = '';
    setSyncState('local_only');
    setLastSyncedAt(null);
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    void syncNow();
    const retry = () => void syncNow();
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [userId, syncNow]);

  useEffect(() => {
    if (!userId || localSignature === syncedSignature.current) return;
    const timer = window.setTimeout(() => void syncNow(), 1500);
    return () => window.clearTimeout(timer);
  }, [userId, localSignature, syncNow]);

  const resetProgress = useCallback(() => {
    if (userId) localStorage.setItem(RESET_KEY, userId);
    resetReadingProgress();
    // Let React commit the cleared state before the write reads it.
    window.setTimeout(() => void syncNow(), 0);
  }, [userId, resetReadingProgress, syncNow]);

  const deleteAccount = useCallback(async () => {
    deleted.current = true; // no write may recreate the row after it is gone
    try {
      await queue.current;
      await api('/api/user/account', authToken, { method: 'DELETE', body: JSON.stringify({ confirm: 'DELETE' }) });
    } catch (error) {
      deleted.current = false;
      throw error;
    }
    clearLocalData();
    localStorage.removeItem(BASE_KEY);
    localStorage.removeItem(RESET_KEY);
    if (authToken) await expireSession('Your account and cloud data have been deleted.');
    else window.location.assign('/login?signedOut=1');
  }, [clearLocalData, authToken, expireSession]);

  return { syncState, lastSyncedAt, syncNow, resetProgress, deleteAccount };
}

export type UserProfileValue = ReturnType<typeof useUserProfile>;
