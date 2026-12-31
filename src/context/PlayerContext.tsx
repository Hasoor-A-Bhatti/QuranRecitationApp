import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { buildAlbumQueue, fetchAlbumManifest } from '../data/catalogService';
import {
  MAX_PLAYBACK_RATE,
  MIN_PLAYBACK_RATE,
  type AlbumManifest,
  type AlbumSummary,
  type LikedVerse,
  type PlaybackStage,
  type QueueTrack,
  type RepeatMode,
  type TranslationMode,
  type LastPlayed,
  type SleepMode,
  type NoteTag,
  type SyncedProfile,
  type UserSettings,
} from '../types/quran';
import {
  chapterProgressOf,
  MAX_NOTES,
  sanitizeNotes,
  type VerseNotes,
  currentStreak,
  dayKey,
  isVerseKey,
  percentOf,
  TOTAL_VERSES,
  VERSE_COUNTS,
  type DailyActivity,
} from '../utils/progress';
import { useTheme } from './ThemeContext';
import { getMediaArtworkUrl } from '../utils/artwork';
import { cleanGeminiWavBuffer } from '../utils/cleanWav';
import {
  canPrefetchAudioSourceViaFetch,
  clearAudioPrefetchCache,
  clearCachedAudioSource,
  getBestAvailableAudioSourceUrl,
  pinAudioObjectUrl,
  prefetchAudioSource,
  unpinAudioObjectUrl,
} from '../utils/audioPrefetch';
import {
  getTranslationApiBase,
  resolveAudioUrl,
  resolveTranslationAudioUrl,
  type FootnoteAudioLookup,
} from '../utils/format';

const FOOTNOTE_POS_TTL_MS = 15 * 60 * 1000;
const FOOTNOTE_NEG_TTL_MS = 90 * 1000;
const FOOTNOTE_DEFAULT_TRIM_START = 0.08;
const FOOTNOTE_DEFAULT_TRIM_END = 0.24;
const FOOTNOTE_FADE_MS = 40;

interface FootnoteCacheEntry {
  data: FootnoteAudioLookup;
  expiresAt: number;
}

const footnoteMetaCache = new Map<string, FootnoteCacheEntry>();
const footnoteInFlight = new Map<string, Promise<FootnoteAudioLookup>>();
const blockedCorsOrigins = new Set<string>();

function getOriginOf(rawUrl: string): string | null {
  try {
    return new URL(rawUrl, typeof window !== 'undefined' ? window.location.href : undefined).origin;
  } catch {
    return null;
  }
}

/**
 * Returns true only for guaranteed CORS-safe same-origin static files or `blob:` URLs.
 * Cross-origin streams and `/api/r2-audio` (which 302-redirects to presigned R2 URLs without
 * CORS headers) return false so WebAudio never mutes playback or triggers CORS errors.
 */
function isWebAudioDspSafeUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof window === 'undefined') return false;
  if (rawUrl.startsWith('blob:')) return true;
  try {
    const parsed = new URL(rawUrl, window.location.href);
    if (parsed.origin !== window.location.origin) return false;
    if (parsed.pathname.startsWith('/api/r2-audio')) return false;
    return true;
  } catch {
    return false;
  }
}

function getCachedFootnoteMeta(surah: number, ayah: number): FootnoteAudioLookup | null {
  const key = `${surah}:${ayah}`;
  const entry = footnoteMetaCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    footnoteMetaCache.delete(key);
    return null;
  }
  return entry.data;
}

function fetchFootnoteMeta(
  surah: number,
  ayah: number,
  signal?: AbortSignal
): Promise<FootnoteAudioLookup> {
  const cached = getCachedFootnoteMeta(surah, ayah);
  if (cached) return Promise.resolve(cached);

  const key = `${surah}:${ayah}`;
  const existing = footnoteInFlight.get(key);
  if (existing && !signal) return existing;

  const url = resolveTranslationAudioUrl('footnote', surah, ayah, 'json');
  const promise = (async (): Promise<FootnoteAudioLookup> => {
    try {
      const res = await fetch(url, { signal });
      if (!res.ok) {
        const miss: FootnoteAudioLookup = { available: false, trimStartSec: 0, trimEndSec: 0 };
        footnoteMetaCache.set(key, { data: miss, expiresAt: Date.now() + 15_000 });
        return miss;
      }
      const json = (await res.json()) as {
        available?: boolean;
        url?: string;
        source?: 'footnote_mp3' | 'footnote_wav' | 'missing';
        audioFormat?: 'mp3' | 'wav';
        needsWavClean?: boolean;
        trimStartSec?: number;
        trimEndSec?: number;
      };
      if (json.available && typeof json.url === 'string' && json.url.length > 0) {
        const inferredFormat: 'mp3' | 'wav' =
          json.audioFormat === 'wav' || /\.wav(\?|$)/i.test(json.url) ? 'wav' : 'mp3';
        const data: FootnoteAudioLookup = {
          available: true,
          url: json.url,
          source: json.source,
          audioFormat: inferredFormat,
          needsWavClean:
            typeof json.needsWavClean === 'boolean'
              ? json.needsWavClean
              : inferredFormat === 'wav',
          trimStartSec:
            typeof json.trimStartSec === 'number' && Number.isFinite(json.trimStartSec)
              ? Math.max(0, json.trimStartSec)
              : FOOTNOTE_DEFAULT_TRIM_START,
          trimEndSec:
            typeof json.trimEndSec === 'number' && Number.isFinite(json.trimEndSec)
              ? Math.max(0, json.trimEndSec)
              : FOOTNOTE_DEFAULT_TRIM_END,
        };
        footnoteMetaCache.set(key, { data, expiresAt: Date.now() + FOOTNOTE_POS_TTL_MS });
        return data;
      }
      const miss: FootnoteAudioLookup = { available: false, trimStartSec: 0, trimEndSec: 0 };
      footnoteMetaCache.set(key, { data: miss, expiresAt: Date.now() + FOOTNOTE_NEG_TTL_MS });
      return miss;
    } catch {
      return { available: false, trimStartSec: 0, trimEndSec: 0 };
    } finally {
      if (!signal) {
        footnoteInFlight.delete(key);
      }
    }
  })();

  if (!signal) {
    footnoteInFlight.set(key, promise);
  }
  return promise;
}

function normalizeTranslationMode(value: unknown): TranslationMode {
  if (value === 'off' || value === 'urdu' || value === 'urdu_footnotes') return value;
  return 'urdu';
}

interface NativePlaybackStatePayload {
  hasQueue: boolean;
  albumSlug: string;
  albumNumber: number;
  currentIndex: number;
  stage: PlaybackStage;
  isPlaying: boolean;
  isBuffering: boolean;
  currentTime: number;
  duration: number;
  trimStartSec?: number;
  trimEndSec?: number;
  audioError?: string;
  volume?: number;
  muted?: boolean;
  isSystemVolume?: boolean;
}

interface NativeTimeUpdatePayload {
  currentTime: number;
  duration: number;
}

interface NativeVolumeChangePayload {
  volume: number;
  muted: boolean;
  isSystemVolume?: boolean;
}

interface AudioSourceDescriptor {
  sourceUrl: string;
  prefetchKey: string;
  stage: PlaybackStage;
  allowBlobPrefetch: boolean;
}

interface ActiveAudioSource {
  prefetchKey: string;
  sourceUrl: string;
  resolvedUrl: string;
  stage: PlaybackStage;
}

interface PlaybackBridgePlugin {
  preparePhonePlayback(): Promise<void>;
  loadQueue(options: {
    albumSlug: string;
    albumNumber: number;
    albumName: string;
    albumEnglishTitle: string;
    reciterName: string;
    tracks: Array<{
      surah: number;
      ayah: number;
      verseKey: string;
      title: string;
      remoteUrl: string;
      durationSeconds: number;
    }>;
    startIndex: number;
    stage: PlaybackStage;
    autoPlay: boolean;
    seekTime?: number;
    translationMode: TranslationMode;
    repeatMode: RepeatMode;
    shuffle: boolean;
    arabicRate: number;
    urduRate: number;
    volume: number;
    muted: boolean;
    translationApiBase: string;
  }): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  seek(options: { time: number }): Promise<void>;
  next(): Promise<void>;
  previous(): Promise<void>;
  updateSettings(options: {
    translationMode?: TranslationMode;
    repeatMode?: RepeatMode;
    shuffle?: boolean;
    arabicRate?: number;
    urduRate?: number;
    volume?: number;
    muted?: boolean;
    translationApiBase?: string;
  }): Promise<void>;
  setAppearance?(options: { isDark: boolean }): Promise<void>;
  drainCompletedVerses(): Promise<{ verses: string[] }>;
  setSleepTimer(options: { mode: 'off' | 'minutes' | 'end_of_surah'; durationSeconds?: number }): Promise<void>;
  addListener(eventName: 'verseCompleted', listenerFunc: (verse: { surah: number; ayah: number }) => void): Promise<PluginListenerHandle>;
  addListener(eventName: 'sleepTimerFired', listenerFunc: () => void): Promise<PluginListenerHandle>;
  getState(): Promise<NativePlaybackStatePayload>;
  addListener(
    eventName: 'playbackState',
    listenerFunc: (state: NativePlaybackStatePayload) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'timeUpdate',
    listenerFunc: (payload: NativeTimeUpdatePayload) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'volumeChange',
    listenerFunc: (payload: NativeVolumeChangePayload) => void
  ): Promise<PluginListenerHandle>;
}

export const playbackBridge = registerPlugin<PlaybackBridgePlugin>('PlaybackBridge');

function isNativeIosAudioEnabled(): boolean {
  return Capacitor.getPlatform() === 'ios' && Capacitor.isPluginAvailable('PlaybackBridge');
}

async function playPhoneAudio(audio: HTMLAudioElement): Promise<void> {
  if (isNativeIosAudioEnabled()) {
    await playbackBridge.preparePhonePlayback();
  }
  return audio.play();
}

const STORAGE_KEYS = {
  favorites: 'qiraah:favoriteChapters:v1',
  likedVerses: 'qiraah:likedVerses:v1',
  recent: 'qiraah:recentChapters:v1',
  prefs: 'qiraah:prefs:v1',
  lastPlayed: 'qiraah:lastPlayed:v1',
  completed: 'qiraah:completedVerses:v1',
  activity: 'qiraah:dailyActivity:v1',
  settings: 'qiraah:settings:v1',
  fontSize: 'qiraah:lyricsFontSize:v1',
  verseNotes: 'qiraah:verseNotes:v1',
} as const;

/** Lyrics font steps (S M L XL) <-> the three synced text sizes. */
const TEXT_SIZE_INDEX = { compact: 1, standard: 2, large: 3 } as const;

interface StoredPrefs {
  volume: number;
  playbackRate?: number;
  arabicPlaybackRate?: number;
  urduPlaybackRate?: number;
  repeatMode: RepeatMode;
  translationMode?: TranslationMode;
}

function normalizePlaybackRate(value: unknown, fallback = 1): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  const clamped = Math.max(MIN_PLAYBACK_RATE, Math.min(MAX_PLAYBACK_RATE, value));
  return Math.round(clamped * 4) / 4;
}

type StoredLastPlayed = Pick<LastPlayed, 'albumSlug' | 'ayah'> & { updatedAt?: string };

interface StoredSettings {
  dailyGoalVerses: number;
  autoMarkCompleted: boolean;
  smartResume: boolean;
}

function readSettings(): StoredSettings {
  const raw = readStorage<Partial<StoredSettings>>(STORAGE_KEYS.settings, {});
  return {
    dailyGoalVerses: typeof raw.dailyGoalVerses === 'number' ? raw.dailyGoalVerses : 10,
    autoMarkCompleted: raw.autoMarkCompleted !== false,
    smartResume: raw.smartResume !== false,
  };
}

function readActivity(): DailyActivity {
  const raw = readStorage<unknown>(STORAGE_KEYS.activity, {});
  if (!raw || typeof raw !== 'object') return {};
  return Object.fromEntries(Object.entries(raw).filter(([, n]) => Number.isInteger(n) && (n as number) > 0)) as DailyActivity;
}

function readFontScale(): number | null {
  const saved = readStorage<unknown>(STORAGE_KEYS.fontSize, null);
  return typeof saved === 'number' && Number.isInteger(saved) && saved >= 0 && saved <= 3 ? saved : null;
}

function readLastPlayed(): LastPlayed | null {
  const saved = readStorage<StoredLastPlayed | null>(STORAGE_KEYS.lastPlayed, null);
  return saved?.albumSlug ? { ...saved, updatedAt: saved.updatedAt ?? new Date(0).toISOString() } : null;
}

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (parsed === null || parsed === undefined) return fallback;
    return parsed as T;
  } catch {
    return fallback;
  }
}

function normalizeVolume(value: unknown, fallback = 0.9): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(1, value));
}

function normalizeRepeatMode(value: unknown): RepeatMode {
  return value === 'chapter' || value === 'verse' || value === 'off' ? value : 'off';
}

function readStringArray(key: string): string[] {
  const parsed = readStorage<unknown>(key, []);
  return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
}

export function readLikedVerses(key: string): LikedVerse[] {
  const parsed = readStorage<unknown>(key, []);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(
    (item): item is LikedVerse =>
      Boolean(item) &&
      typeof item === 'object' &&
      typeof (item as LikedVerse).verseKey === 'string' &&
      typeof (item as LikedVerse).albumSlug === 'string'
  );
}

function writeStorage(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

export type NowPlayingTab = 'artwork' | 'lyrics' | 'queue';

interface PlaybackTimeContextValue {
  currentTime: number;
  duration: number;
  trimStartSec: number;
  trimEndSec: number;
}

interface PlayerContextValue {
  queue: QueueTrack[];
  currentIndex: number;
  currentTrack: QueueTrack | null;
  activeAlbumSlug: string | null;
  isPlaying: boolean;
  isBuffering: boolean;
  volume: number;
  isMuted: boolean;
  arabicPlaybackRate: number;
  urduPlaybackRate: number;
  playbackRate: number;
  shuffle: boolean;
  repeatMode: RepeatMode;
  translationMode: TranslationMode;
  playbackStage: PlaybackStage;
  audioError: string | null;
  clearAudioError: () => void;
  isNowPlayingOpen: boolean;
  isQueueOpen: boolean;
  isLyricsOpen: boolean;
  favoriteChapters: string[];
  likedVerses: LikedVerse[];
  recentChapters: string[];
  setNowPlayingOpen: (open: boolean, tab?: NowPlayingTab) => void;
  setNowPlayingTab: (tab: NowPlayingTab) => void;
  setQueueOpen: (open: boolean) => void;
  setLyricsOpen: (open: boolean) => void;
  playAlbum: (slug: string, startAyah?: number) => Promise<void>;
  playAlbumManifest: (manifest: AlbumManifest, startAyah?: number) => void;
  playQueueIndex: (index: number) => void;
  togglePlay: () => void;
  playNext: () => void;
  playPrevious: () => void;
  seek: (timeSeconds: number) => void;
  setVolume: (vol: number) => void;
  toggleMute: () => void;
  setVolumeDragging: (dragging: boolean) => void;
  setArabicPlaybackRate: (rate: number) => void;
  setUrduPlaybackRate: (rate: number) => void;
  setPlaybackRate: (rate: number) => void;
  toggleShuffle: () => void;
  cycleRepeatMode: () => void;
  setTranslationMode: (mode: TranslationMode) => void;
  toggleTranslationMode: () => void;
  toggleFavoriteChapter: (slug: string) => void;
  isFavoriteChapter: (slug: string) => boolean;
  toggleLikeVerse: (track: QueueTrack) => void;
  isVerseLiked: (verseKey: string) => boolean;
  registerCatalogAlbums: (albums: AlbumSummary[]) => void;
  completedSet: ReadonlySet<string>;
  completedVerseCount: number;
  completedChapterCount: number;
  overallPercent: number;
  todayCompletedCount: number;
  currentStreakDays: number;
  chapterProgress: (surah: number, verseCount: number) => ReturnType<typeof chapterProgressOf>;
  toggleVerseCompleted: (surah: number, ayah: number) => void;
  markChapterCompleted: (albumSlug: string, totalVerses: number, completed: boolean) => void;
  resetReadingProgress: () => void;
  /** Everything that syncs to the account, in local shapes. */
  syncedProfile: SyncedProfile;
  applySyncedProfile: (next: SyncedProfile) => void;
  updateSettings: (patch: Partial<UserSettings>) => void;
  clearLocalData: () => void;
  sleepTimer: { mode: SleepMode; endsAt: number | null };
  setSleepTimer: (mode: SleepMode) => void;
  fontScaleIdx: number | null;
  setFontScaleIdx: (index: number) => void;
  isProfileOpen: boolean;
  setProfileOpen: (open: boolean) => void;
  verseNotes: VerseNotes;
  /** False when a new note would exceed the account limit. */
  saveVerseNote: (verseKey: string, text: string, tag: NoteTag) => boolean;
  deleteVerseNote: (verseKey: string) => void;
  /** The verse whose note sheet is open. */
  noteVerseKey: string | null;
  openVerseNote: (verseKey: string | null) => void;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);
// Separate so switching Player/Read/Playlist does not re-render every usePlayer() consumer
const NowPlayingTabContext = createContext<NowPlayingTab>('artwork');
const PlaybackTimeContext = createContext<PlaybackTimeContextValue>({
  currentTime: 0,
  duration: 0,
  trimStartSec: 0,
  trimEndSec: 0,
});

export function PlayerProvider({ children }: { children: React.ReactNode }) {
  const initialPrefs = useMemo(() => {
    const raw = readStorage<Partial<StoredPrefs>>(STORAGE_KEYS.prefs, {});
    const safeObj = raw && typeof raw === 'object' ? raw : {};
    const vol = normalizeVolume(safeObj.volume, 0.9);
    const legacy = normalizePlaybackRate(safeObj.playbackRate, 1);
    return {
      volume: vol,
      arabicPlaybackRate: normalizePlaybackRate(safeObj.arabicPlaybackRate, legacy),
      urduPlaybackRate: normalizePlaybackRate(safeObj.urduPlaybackRate, legacy),
      repeatMode: normalizeRepeatMode(safeObj.repeatMode),
      translationMode: normalizeTranslationMode(safeObj.translationMode),
    };
  }, []);

  const [queue, setQueue] = useState<QueueTrack[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [activeTrim, setActiveTrim] = useState<{ start: number; end: number }>({
    start: 0,
    end: 0,
  });
  const [volume, setVolumeState] = useState(initialPrefs.volume);
  const [isMuted, setIsMuted] = useState(initialPrefs.volume === 0);
  const [arabicPlaybackRate, setArabicPlaybackRateState] = useState(
    initialPrefs.arabicPlaybackRate
  );
  const [urduPlaybackRate, setUrduPlaybackRateState] = useState(initialPrefs.urduPlaybackRate);
  const [shuffle, setShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>(initialPrefs.repeatMode);
  const [translationMode, setTranslationModeState] = useState<TranslationMode>(
    initialPrefs.translationMode
  );
  const [playbackStage, setPlaybackStage] = useState<PlaybackStage>('arabic');
  const [audioError, setAudioError] = useState<string | null>(null);
  const clearAudioError = useCallback(() => setAudioError(null), []);
  const [isNowPlayingOpen, setNowPlayingOpenState] = useState(false);
  const [nowPlayingTab, setNowPlayingTab] = useState<NowPlayingTab>('artwork');
  const [isQueueOpen, setQueueOpen] = useState(false);
  const [isLyricsOpen, setLyricsOpen] = useState(false);

  const setNowPlayingOpen = useCallback((open: boolean, tab?: NowPlayingTab) => {
    if (tab) setNowPlayingTab(tab);
    setNowPlayingOpenState(open);
  }, []);

  const [favoriteChapters, setFavoriteChapters] = useState<string[]>(() =>
    readStringArray(STORAGE_KEYS.favorites)
  );
  const [likedVerses, setLikedVerses] = useState<LikedVerse[]>(() =>
    readLikedVerses(STORAGE_KEYS.likedVerses)
  );
  const [recentChapters, setRecentChapters] = useState<string[]>(() =>
    readStringArray(STORAGE_KEYS.recent)
  );

  const { theme, setTheme } = useTheme();
  const [completedVerses, setCompletedVerses] = useState<string[]>(() =>
    readStringArray(STORAGE_KEYS.completed).filter(isVerseKey)
  );
  const [dailyActivity, setDailyActivity] = useState<DailyActivity>(readActivity);
  const [storedSettings, setStoredSettings] = useState<StoredSettings>(readSettings);
  const [fontScaleIdx, setFontScaleIdx] = useState<number | null>(readFontScale);
  const [lastPlayed, setLastPlayed] = useState<LastPlayed | null>(readLastPlayed);
  const [sleepTimer, setSleepTimerState] = useState<{ mode: SleepMode; endsAt: number | null }>({
    mode: 'off',
    endsAt: null,
  });
  const [isProfileOpen, setProfileOpen] = useState(false);
  const [verseNotes, setVerseNotes] = useState<VerseNotes>(() => sanitizeNotes(readStorage(STORAGE_KEYS.verseNotes, {})));
  const [noteVerseKey, openVerseNote] = useState<string | null>(null);
  const verseNotesRef = useRef(verseNotes);
  verseNotesRef.current = verseNotes;
  useEffect(() => writeStorage(STORAGE_KEYS.verseNotes, verseNotes), [verseNotes]);

  const saveVerseNote = useCallback((verseKey: string, text: string, tag: NoteTag) => {
    const current = verseNotesRef.current;
    if (!current[verseKey] && Object.keys(current).length >= MAX_NOTES) return false;
    verseNotesRef.current = { ...current, [verseKey]: { text: text.trim(), tag, updatedAt: new Date().toISOString() } };
    setVerseNotes(verseNotesRef.current);
    return true;
  }, []);
  const deleteVerseNote = useCallback((verseKey: string) => {
    setVerseNotes(({ [verseKey]: _removed, ...rest }) => rest);
  }, []);
  const completedRef = useRef(completedVerses);
  completedRef.current = completedVerses;
  const autoMarkRef = useRef(storedSettings.autoMarkCompleted);
  autoMarkRef.current = storedSettings.autoMarkCompleted;
  const sleepModeRef = useRef<SleepMode>(sleepTimer.mode);
  sleepModeRef.current = sleepTimer.mode;
  const pausePlaybackRef = useRef<() => void>(() => {});

  useEffect(() => writeStorage(STORAGE_KEYS.completed, completedVerses), [completedVerses]);
  useEffect(() => writeStorage(STORAGE_KEYS.activity, dailyActivity), [dailyActivity]);
  useEffect(() => writeStorage(STORAGE_KEYS.settings, storedSettings), [storedSettings]);
  useEffect(() => {
    if (fontScaleIdx !== null) writeStorage(STORAGE_KEYS.fontSize, fontScaleIdx);
  }, [fontScaleIdx]);

  const saveLastPlayed = useCallback((track: QueueTrack) => {
    const next = { albumSlug: track.albumSlug, ayah: track.ayah, updatedAt: new Date().toISOString() };
    writeStorage(STORAGE_KEYS.lastPlayed, next);
    setLastPlayed(next);
  }, []);

  /** The only writer of completion, so today's activity always moves with it. */
  const markVerses = useCallback((keys: string[], done: boolean) => {
    const current = new Set(completedRef.current);
    const changed = keys.filter((key) => isVerseKey(key) && current.has(key) !== done);
    if (changed.length === 0) return;
    for (const key of changed) {
      if (done) current.add(key);
      else current.delete(key);
    }
    completedRef.current = [...current];
    setCompletedVerses(completedRef.current);
    // shortcut: un-marking always debits today, keep a per-verse date if history must be exact.
    setDailyActivity((prev) => {
      const today = dayKey();
      const count = Math.max(0, (prev[today] ?? 0) + (done ? changed.length : -changed.length));
      const next = { ...prev };
      if (count) next[today] = count;
      else delete next[today];
      return next;
    });
  }, []);

  const setSleepTimer = useCallback((mode: SleepMode) => {
    sleepModeRef.current = mode;
    // Native iOS owns the timer: the WebView is suspended behind the lock screen.
    if (isNativeIosAudioEnabled()) {
      void playbackBridge
        .setSleepTimer(
          typeof mode === 'number'
            ? { mode: 'minutes', durationSeconds: mode * 60 }
            : { mode: mode === 'surah' ? 'end_of_surah' : 'off' }
        )
        .catch(() => {});
    }
    setSleepTimerState({ mode, endsAt: typeof mode === 'number' ? Date.now() + mode * 60_000 : null });
  }, []);

  /** A verse played through every stage. Returns true when the sleep timer stops playback here. */
  const finishVerse = useCallback(
    (track: QueueTrack | undefined): boolean => {
      if (!track) return false;
      if (autoMarkRef.current) markVerses([track.verseKey], true);
      const tracks = queueRef.current;
      if (sleepModeRef.current !== 'surah' || tracks[tracks.length - 1]?.verseKey !== track.verseKey) return false;
      setSleepTimer('off');
      pausePlaybackRef.current();
      return true;
    },
    [markVerses, setSleepTimer]
  );
  const finishVerseRef = useRef(finishVerse);
  finishVerseRef.current = finishVerse;

  const useNativeIosAudio = useMemo(() => isNativeIosAudioEnabled(), []);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const standbyAudioRef = useRef<HTMLAudioElement | null>(null);
  const standbyDescriptorRef = useRef<AudioSourceDescriptor | null>(null);
  const dspAudioRef = useRef<HTMLAudioElement | null>(null);
  const webAudioDspRef = useRef<{
    ctx: AudioContext;
    source: MediaElementAudioSourceNode;
    shelf: BiquadFilterNode;
    limiter: DynamicsCompressorNode;
  } | null>(null);
  const activateAudioForUrlRef = useRef<
    ((resolvedUrl: string, stage: PlaybackStage) => HTMLAudioElement | null) | null
  >(null);
  const resumeWebAudioDspRef = useRef<(() => void) | null>(null);
  const activeSourceRef = useRef<ActiveAudioSource | null>(null);
  const activeBlobUrlRef = useRef<string | null>(null);
  const footnoteBlobUrlRef = useRef<string | null>(null);
  const blobRetrySourceRef = useRef<string | null>(null);
  const preloadAbortRef = useRef<AbortController | null>(null);
  const footnoteAbortRef = useRef<AbortController | null>(null);
  const activeTrimRef = useRef<{ start: number; end: number }>({ start: 0, end: 0 });
  const trimTriggeredRef = useRef(false);
  const fadeRafRef = useRef<number>(0);
  const resetAudioElementRef = useRef<((audio: HTMLAudioElement) => void) | null>(null);
  const primeStandbyAudioRef = useRef<((descriptor: AudioSourceDescriptor) => void) | null>(null);
  const activateStandbyAudioRef = useRef<((prefetchKey: string) => HTMLAudioElement | null) | null>(
    null
  );
  const preloadTimerRef = useRef<number | null>(null);
  const catalogAlbumsRef = useRef<AlbumSummary[]>([]);
  const useRemoteFallbackRef = useRef(false);
  const currentSourceIsRemoteRef = useRef(false);
  const shouldAutoPlayRef = useRef(false);
  const playRequestIdRef = useRef(0);
  const albumRequestIdRef = useRef(0);
  const pendingSeekRef = useRef<number | null>(null);
  const initialVolumeRef = useRef(initialPrefs.volume);
  const lastNonZeroVolumeRef = useRef(initialPrefs.volume > 0 ? initialPrefs.volume : 0.8);
  const isVolumeDraggingRef = useRef(false);
  const lastVolumeWriteAtRef = useRef(0);
  const pendingNativeVolumeRef = useRef<NativeVolumeChangePayload | null>(null);
  const volumeSettleTimerRef = useRef<number | null>(null);
  const nativeSystemVolumeActiveRef = useRef(false);
  const nativeLoadedSlugRef = useRef<string | null>(null);
  const nativeAlbumSyncSlugRef = useRef<string | null>(null);

  // Refs synced with latest state for stable audio event callbacks
  const queueRef = useRef(queue);
  const currentIndexRef = useRef(currentIndex);
  const isPlayingRef = useRef(isPlaying);
  const isBufferingRef = useRef(isBuffering);
  const volumeRef = useRef(volume);
  const isMutedRef = useRef(isMuted);
  const repeatModeRef = useRef(repeatMode);
  const shuffleRef = useRef(shuffle);
  const arabicPlaybackRateRef = useRef(arabicPlaybackRate);
  const urduPlaybackRateRef = useRef(urduPlaybackRate);
  const translationModeRef = useRef(translationMode);
  const playbackStageRef = useRef(playbackStage);

  queueRef.current = queue;
  currentIndexRef.current = currentIndex;
  isPlayingRef.current = isPlaying;
  isBufferingRef.current = isBuffering;
  volumeRef.current = volume;
  isMutedRef.current = isMuted;
  repeatModeRef.current = repeatMode;
  shuffleRef.current = shuffle;
  arabicPlaybackRateRef.current = arabicPlaybackRate;
  urduPlaybackRateRef.current = urduPlaybackRate;
  translationModeRef.current = translationMode;
  playbackStageRef.current = playbackStage;

  const isUrduFamilyStage = (stage: PlaybackStage) => stage === 'urdu' || stage === 'footnote';

  const playbackRate = isUrduFamilyStage(playbackStage) ? urduPlaybackRate : arabicPlaybackRate;

  const getActivePlaybackRate = useCallback(
    (stage: PlaybackStage = playbackStageRef.current): number => {
      const rate =
        stage === 'urdu' || stage === 'footnote'
          ? urduPlaybackRateRef.current
          : arabicPlaybackRateRef.current;
      return rate > 0 ? rate : 1;
    },
    []
  );

  const cancelVolumeFade = useCallback(() => {
    if (fadeRafRef.current) {
      window.cancelAnimationFrame(fadeRafRef.current);
      fadeRafRef.current = 0;
    }
  }, []);

  const restoreTargetVolume = useCallback(
    (target: HTMLAudioElement | null = audioRef.current) => {
      cancelVolumeFade();
      if (!target) return;
      target.volume = volumeRef.current;
      target.muted = isMutedRef.current;
    },
    [cancelVolumeFade]
  );

  const runMicroFadeIn = useCallback(
    (target: HTMLAudioElement) => {
      cancelVolumeFade();
      const targetVol = isMutedRef.current ? 0 : volumeRef.current;
      if (targetVol <= 0) return;
      target.volume = 0;
      const startTime = performance.now();
      const step = (now: number) => {
        if (target !== audioRef.current || target.paused) {
          fadeRafRef.current = 0;
          if (target === audioRef.current) {
            target.volume = isMutedRef.current ? 0 : volumeRef.current;
          }
          return;
        }
        const t = Math.max(0, Math.min(1, (now - startTime) / FOOTNOTE_FADE_MS));
        const goal = isMutedRef.current ? 0 : volumeRef.current;
        target.volume = Math.max(0, Math.min(1, goal * t));
        if (t < 1) {
          fadeRafRef.current = window.requestAnimationFrame(step);
        } else {
          fadeRafRef.current = 0;
        }
      };
      fadeRafRef.current = window.requestAnimationFrame(step);
    },
    [cancelVolumeFade]
  );

  const getTrackSourceDescriptor = useCallback(
    (track: QueueTrack, stage: PlaybackStage): AudioSourceDescriptor => {
      const sourceUrl =
        stage === 'urdu'
          ? resolveTranslationAudioUrl('urdu', track.surah, track.ayah)
          : stage === 'footnote'
            ? getCachedFootnoteMeta(track.surah, track.ayah)?.url ||
              resolveTranslationAudioUrl('footnote', track.surah, track.ayah)
            : resolveAudioUrl(track.path, track.remoteUrl, useRemoteFallbackRef.current);
      return {
        sourceUrl,
        prefetchKey: `${stage}:${track.surah}:${track.ayah}:${sourceUrl}`,
        stage,
        allowBlobPrefetch: stage === 'arabic' && canPrefetchAudioSourceViaFetch(sourceUrl),
      };
    },
    []
  );

  const abortPreloadCycle = useCallback(() => {
    preloadAbortRef.current?.abort();
    preloadAbortRef.current = null;
  }, []);

  const releaseActiveObjectUrlPin = useCallback(() => {
    if (!activeBlobUrlRef.current) return;
    unpinAudioObjectUrl(activeBlobUrlRef.current);
    activeBlobUrlRef.current = null;
  }, []);

  const revokeFootnoteBlobUrl = useCallback(() => {
    if (!footnoteBlobUrlRef.current) return;
    try {
      URL.revokeObjectURL(footnoteBlobUrlRef.current);
    } catch {
      // Ignore already-revoked object URL
    }
    footnoteBlobUrlRef.current = null;
  }, []);

  const setActiveResolvedSource = useCallback(
    (descriptor: AudioSourceDescriptor, resolvedUrl: string) => {
      releaseActiveObjectUrlPin();
      if (footnoteBlobUrlRef.current && footnoteBlobUrlRef.current !== resolvedUrl) {
        revokeFootnoteBlobUrl();
      }
      if (resolvedUrl.startsWith('blob:') && resolvedUrl !== footnoteBlobUrlRef.current) {
        pinAudioObjectUrl(resolvedUrl);
        activeBlobUrlRef.current = resolvedUrl;
      }
      activeSourceRef.current = {
        prefetchKey: descriptor.prefetchKey,
        sourceUrl: descriptor.sourceUrl,
        resolvedUrl,
        stage: descriptor.stage,
      };
    },
    [releaseActiveObjectUrlPin, revokeFootnoteBlobUrl]
  );

  const clearStandbyAudioElement = useCallback(() => {
    standbyDescriptorRef.current = null;
    const standby = standbyAudioRef.current;
    const resetAudioElement = resetAudioElementRef.current;
    if (!standby || standby === audioRef.current || !resetAudioElement) return;
    resetAudioElement(standby);
  }, []);

  const currentTrack = currentIndex >= 0 && currentIndex < queue.length ? queue[currentIndex] : null;
  const activeAlbumSlug = currentTrack?.albumSlug ?? null;

  // Persist preferences
  useEffect(() => {
    writeStorage(STORAGE_KEYS.prefs, {
      volume,
      playbackRate: arabicPlaybackRate,
      arabicPlaybackRate,
      urduPlaybackRate,
      repeatMode,
      translationMode,
    } satisfies StoredPrefs);
  }, [volume, arabicPlaybackRate, urduPlaybackRate, repeatMode, translationMode]);

  useEffect(() => {
    writeStorage(STORAGE_KEYS.favorites, favoriteChapters);
  }, [favoriteChapters]);

  useEffect(() => {
    writeStorage(STORAGE_KEYS.likedVerses, likedVerses);
  }, [likedVerses]);

  useEffect(() => {
    writeStorage(STORAGE_KEYS.recent, recentChapters);
  }, [recentChapters]);

  const recordRecentChapter = useCallback((slug: string) => {
    setRecentChapters((prev) => {
      const next = [slug, ...prev.filter((item) => item !== slug)].slice(0, 12);
      return next;
    });
  }, []);

  const updateMediaPositionState = useCallback(() => {
    if (
      typeof navigator === 'undefined' ||
      !('mediaSession' in navigator) ||
      typeof navigator.mediaSession.setPositionState !== 'function'
    ) {
      return;
    }
    const audio = audioRef.current;
    if (!audio) return;

    const activeTrack = queueRef.current[currentIndexRef.current];
    const fallbackDur = playbackStageRef.current === 'arabic' ? activeTrack?.durationSeconds ?? 0 : 0;
    const rawDuration =
      Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : fallbackDur;
    if (!Number.isFinite(rawDuration) || rawDuration <= 0) return;

    const rawPos =
      pendingSeekRef.current !== null
        ? pendingSeekRef.current
        : Number.isFinite(audio.currentTime)
          ? audio.currentTime
          : 0;
    const position = Math.max(0, Math.min(rawPos, rawDuration));
    const rate = getActivePlaybackRate();

    try {
      navigator.mediaSession.setPositionState({
        duration: rawDuration,
        playbackRate: rate,
        position,
      });
    } catch {
      // Unsupported or invalid MediaSession position state
    }
  }, [getActivePlaybackRate]);

  const loadAndPlayTrack = useCallback(
    (track: QueueTrack, shouldAutoPlay: boolean, stage: PlaybackStage = 'arabic') => {
      if (useNativeIosAudio) {
        const tracks = queueRef.current;
        const idx = currentIndexRef.current;
        const pendingSeek = pendingSeekRef.current;
        pendingSeekRef.current = null;
        shouldAutoPlayRef.current = shouldAutoPlay;
        playbackStageRef.current = stage;
        setPlaybackStage(stage);
        setAudioError(null);
        setCurrentTime(pendingSeek !== null ? pendingSeek : 0);
        setDuration(stage === 'arabic' ? track.durationSeconds || 0 : 0);
        setIsBuffering(shouldAutoPlay);
        if (!shouldAutoPlay) {
          setIsPlaying(false);
        }

        saveLastPlayed(track);

        nativeLoadedSlugRef.current = track.albumSlug;
        void playbackBridge.loadQueue({
          albumSlug: track.albumSlug,
          albumNumber: track.albumNumber,
          albumName: track.albumName,
          albumEnglishTitle: track.albumEnglishTitle,
          reciterName: 'Mishary Rashid Alafasy',
          tracks: tracks.map((t) => ({
            surah: t.surah,
            ayah: t.ayah,
            verseKey: t.verseKey,
            title: t.title,
            remoteUrl: resolveAudioUrl(t.path, t.remoteUrl, useRemoteFallbackRef.current),
            durationSeconds: t.durationSeconds,
          })),
          startIndex: idx >= 0 && idx < tracks.length ? idx : 0,
          stage,
          autoPlay: shouldAutoPlay,
          ...(pendingSeek !== null ? { seekTime: pendingSeek } : {}),
          translationMode: translationModeRef.current,
          repeatMode: repeatModeRef.current,
          shuffle: shuffleRef.current,
          arabicRate: arabicPlaybackRateRef.current,
          urduRate: urduPlaybackRateRef.current,
          volume: volumeRef.current,
          muted: isMutedRef.current,
          translationApiBase: getTranslationApiBase(),
        });
        return;
      }

      if (!audioRef.current) return;

      const reqId = ++playRequestIdRef.current;
      footnoteAbortRef.current?.abort();
      footnoteAbortRef.current = null;
      revokeFootnoteBlobUrl();
      trimTriggeredRef.current = false;
      activeTrimRef.current = { start: 0, end: 0 };
      setActiveTrim((prev) => (prev.start === 0 && prev.end === 0 ? prev : { start: 0, end: 0 }));
      cancelVolumeFade();

      shouldAutoPlayRef.current = shouldAutoPlay;
      playbackStageRef.current = stage;
      setPlaybackStage(stage);
      setAudioError(null);
      const pendingSeek = pendingSeekRef.current;
      setCurrentTime(pendingSeek !== null ? pendingSeek : 0);
      setDuration(stage === 'arabic' ? track.durationSeconds || 0 : 0);

      currentSourceIsRemoteRef.current =
        stage === 'urdu' || stage === 'footnote' ? true : useRemoteFallbackRef.current;

      // Apply defaultPlaybackRate BEFORE setting src so Safari starts at the target speed from frame 1
      const stageRate = getActivePlaybackRate(stage);
      setIsBuffering(shouldAutoPlay);

      void (async () => {
        let resolvedSourceUrl: string;
        let trimStart = 0;
        let trimEnd = 0;

        if (stage === 'footnote') {
          activeSourceRef.current = null;
          const fnAbort = new AbortController();
          footnoteAbortRef.current = fnAbort;
          const fnMeta = await fetchFootnoteMeta(track.surah, track.ayah, fnAbort.signal);
          if (footnoteAbortRef.current === fnAbort) {
            footnoteAbortRef.current = null;
          }
          if (playRequestIdRef.current !== reqId) return;
          if (shouldAutoPlay && !shouldAutoPlayRef.current) {
            setIsPlaying(false);
            setIsBuffering(false);
            return;
          }
          if (!fnMeta.available || !fnMeta.url) {
            // Silently skip verses without footnote audio (0 console errors), honoring pause intent
            const effectiveAutoPlay = shouldAutoPlay && shouldAutoPlayRef.current;
            if (!effectiveAutoPlay) {
              setIsPlaying(false);
              setIsBuffering(false);
              return;
            }
            if (finishVerseRef.current(track)) return;
            if (repeatModeRef.current === 'verse') {
              loadAndPlayTrackRef.current(track, effectiveAutoPlay, 'arabic');
              preloadNextTrackRef.current(queueRef.current, currentIndexRef.current, 'arabic');
            } else {
              playNextRef.current();
            }
            return;
          }
          resolvedSourceUrl = fnMeta.url;
          trimStart = fnMeta.trimStartSec;
          trimEnd = fnMeta.trimEndSec;

          // For uncleaned WAV footnotes, download & strip double-RIFF/C2PA + apply 5ms fades in-browser.
          // If CORS blocks fetch on an origin, cache the origin and fall back cleanly to presigned URL + trim.
          if (fnMeta.audioFormat === 'wav' && fnMeta.needsWavClean) {
            const wavOrigin = getOriginOf(fnMeta.url);
            const isSameOrigin =
              typeof window !== 'undefined' && wavOrigin === window.location.origin;
            const skipFetch = Boolean(wavOrigin && !isSameOrigin && blockedCorsOrigins.has(wavOrigin));
            if (!skipFetch) {
              const wavAbort = new AbortController();
              footnoteAbortRef.current = wavAbort;
              try {
                const wavRes = await fetch(fnMeta.url, { signal: wavAbort.signal });
                if (wavRes.ok) {
                  const rawBuf = await wavRes.arrayBuffer();
                  if (playRequestIdRef.current !== reqId) return;
                  if (shouldAutoPlay && !shouldAutoPlayRef.current) {
                    setIsPlaying(false);
                    setIsBuffering(false);
                    return;
                  }
                  const cleanedBlob = cleanGeminiWavBuffer(rawBuf);
                  if (cleanedBlob) {
                    revokeFootnoteBlobUrl();
                    const blobUrl = URL.createObjectURL(cleanedBlob);
                    footnoteBlobUrlRef.current = blobUrl;
                    resolvedSourceUrl = blobUrl;
                    trimStart = 0;
                    trimEnd = 0;
                  }
                }
              } catch (err: unknown) {
                if (footnoteAbortRef.current === wavAbort) {
                  footnoteAbortRef.current = null;
                }
                if (
                  (err instanceof DOMException && err.name === 'AbortError') ||
                  playRequestIdRef.current !== reqId ||
                  (shouldAutoPlay && !shouldAutoPlayRef.current)
                ) {
                  setIsPlaying(false);
                  setIsBuffering(false);
                  return;
                }
                // Cross-origin fetch blocked (e.g. R2 bucket without CORS): remember origin & fall back to trimmed direct URL
                if (wavOrigin && !isSameOrigin) {
                  blockedCorsOrigins.add(wavOrigin);
                }
                trimStart = fnMeta.trimStartSec > 0 ? fnMeta.trimStartSec : FOOTNOTE_DEFAULT_TRIM_START;
                trimEnd = fnMeta.trimEndSec > 0 ? fnMeta.trimEndSec : FOOTNOTE_DEFAULT_TRIM_END;
              } finally {
                if (footnoteAbortRef.current === wavAbort) {
                  footnoteAbortRef.current = null;
                }
              }
            } else {
              trimStart = fnMeta.trimStartSec > 0 ? fnMeta.trimStartSec : FOOTNOTE_DEFAULT_TRIM_START;
              trimEnd = fnMeta.trimEndSec > 0 ? fnMeta.trimEndSec : FOOTNOTE_DEFAULT_TRIM_END;
            }
          }

          activeTrimRef.current = { start: trimStart, end: trimEnd };
          setActiveTrim((prev) =>
            prev.start === trimStart && prev.end === trimEnd
              ? prev
              : { start: trimStart, end: trimEnd }
          );
        } else {
          const descriptor = getTrackSourceDescriptor(track, stage);
          const prefersDsp = isWebAudioDspSafeUrl(descriptor.sourceUrl);
          const primedAudio = prefersDsp
            ? null
            : activateStandbyAudioRef.current?.(descriptor.prefetchKey) ?? null;
          if (!primedAudio) {
            clearStandbyAudioElement();
          }

          const bestSourceUrl = primedAudio
            ? descriptor.sourceUrl
            : await getBestAvailableAudioSourceUrl(
                descriptor.prefetchKey,
                descriptor.sourceUrl,
                shouldAutoPlay ? 180 : 0
              );
          if (playRequestIdRef.current !== reqId) return;

          const targetAudio =
            primedAudio ??
            activateAudioForUrlRef.current?.(bestSourceUrl, stage) ??
            audioRef.current;
          if (!targetAudio) return;

          targetAudio.preload = 'auto';
          targetAudio.volume = volumeRef.current;
          targetAudio.muted = isMutedRef.current;
          targetAudio.defaultPlaybackRate = stageRate;
          if (!primedAudio || targetAudio.getAttribute('src') !== bestSourceUrl) {
            targetAudio.src = bestSourceUrl;
          }
          targetAudio.playbackRate = stageRate;
          setActiveResolvedSource(descriptor, bestSourceUrl);
          blobRetrySourceRef.current = null;

          if (primedAudio && Number.isFinite(targetAudio.duration) && targetAudio.duration > 0) {
            setDuration(targetAudio.duration);
            if (pendingSeekRef.current === null && targetAudio.currentTime === 0) {
              setCurrentTime(0);
            }
          }

          if (pendingSeekRef.current !== null && targetAudio.readyState >= 1) {
            const maxDur =
              Number.isFinite(targetAudio.duration) && targetAudio.duration > 0
                ? targetAudio.duration
                : stage === 'arabic'
                  ? track.durationSeconds || pendingSeekRef.current
                  : pendingSeekRef.current;
            const target = Math.max(0, Math.min(pendingSeekRef.current, maxDur));
            pendingSeekRef.current = null;
            try {
              targetAudio.currentTime = target;
              setCurrentTime(target);
            } catch {
              pendingSeekRef.current = target;
            }
          }

          saveLastPlayed(track);

          const effectiveAutoPlay = shouldAutoPlay && shouldAutoPlayRef.current;
          if (effectiveAutoPlay) {
            const promise = playPhoneAudio(targetAudio);
            if (promise !== undefined) {
              promise
                .then(() => {
                  if (playRequestIdRef.current === reqId && shouldAutoPlayRef.current) {
                    const activeRate = getActivePlaybackRate();
                    targetAudio.defaultPlaybackRate = activeRate;
                    targetAudio.playbackRate = activeRate;
                    setIsPlaying(true);
                    setIsBuffering(false);
                    updateMediaPositionState();
                  }
                })
                .catch((err: unknown) => {
                  if (playRequestIdRef.current !== reqId) return;
                  if (err instanceof DOMException && err.name === 'AbortError') return;
                  setIsPlaying(false);
                  setIsBuffering(false);
                  if (err instanceof DOMException && err.name === 'NotAllowedError') {
                    setAudioError('Playback paused by browser — tap Play to continue.');
                  }
                });
            }
          } else {
            setIsPlaying(false);
            setIsBuffering(false);
            updateMediaPositionState();
          }
          return;
        }

        // Footnote audio path: direct presigned URL with safe head/tail trim & micro fade-in/out
        if (playRequestIdRef.current !== reqId) return;
        if (shouldAutoPlay && !shouldAutoPlayRef.current) {
          setIsPlaying(false);
          setIsBuffering(false);
          return;
        }
        clearStandbyAudioElement();
        const targetAudio =
          activateAudioForUrlRef.current?.(resolvedSourceUrl, 'footnote') ?? audioRef.current;
        if (!targetAudio) return;

        const fnDescriptor: AudioSourceDescriptor = {
          sourceUrl: resolvedSourceUrl,
          prefetchKey: `footnote:${track.surah}:${track.ayah}:${resolvedSourceUrl}`,
          stage: 'footnote',
          allowBlobPrefetch: false,
        };
        targetAudio.preload = 'auto';
        const isCleanedWavBlob =
          resolvedSourceUrl.startsWith('blob:') && trimStart === 0 && trimEnd === 0;
        targetAudio.volume = isCleanedWavBlob ? volumeRef.current : 0;
        targetAudio.muted = isMutedRef.current;
        targetAudio.defaultPlaybackRate = stageRate;
        targetAudio.src = resolvedSourceUrl;
        targetAudio.playbackRate = stageRate;
        setActiveResolvedSource(fnDescriptor, resolvedSourceUrl);
        blobRetrySourceRef.current = null;

        // Schedule start seek right past the embedded 44B inner RIFF header pop (only needed when uncleaned)
        if (pendingSeekRef.current === null && trimStart > 0) {
          pendingSeekRef.current = trimStart;
          setCurrentTime(trimStart);
        }

        saveLastPlayed(track);

        const effectiveFnAutoPlay = shouldAutoPlay && shouldAutoPlayRef.current;
        if (effectiveFnAutoPlay) {
          const promise = playPhoneAudio(targetAudio);
          if (promise !== undefined) {
            promise
              .then(() => {
                if (playRequestIdRef.current !== reqId || !shouldAutoPlayRef.current) {
                  restoreTargetVolume(targetAudio);
                  return;
                }
                if (trimStart > 0 && targetAudio.currentTime < trimStart - 0.01) {
                  try {
                    targetAudio.currentTime = trimStart;
                  } catch {
                    // pendingSeekRef will apply on loadedmetadata/canplay
                  }
                }
                const activeRate = getActivePlaybackRate('footnote');
                targetAudio.defaultPlaybackRate = activeRate;
                targetAudio.playbackRate = activeRate;
                if (!isCleanedWavBlob) {
                  runMicroFadeIn(targetAudio);
                }
                setIsPlaying(true);
                setIsBuffering(false);
                updateMediaPositionState();
              })
              .catch((err: unknown) => {
                if (playRequestIdRef.current !== reqId) return;
                restoreTargetVolume(targetAudio);
                if (err instanceof DOMException && err.name === 'AbortError') return;
                setIsPlaying(false);
                setIsBuffering(false);
                if (err instanceof DOMException && err.name === 'NotAllowedError') {
                  setAudioError('Playback paused by browser — tap Play to continue.');
                }
              });
          }
        } else {
          restoreTargetVolume(targetAudio);
          setIsPlaying(false);
          setIsBuffering(false);
          updateMediaPositionState();
        }
      })();
    },
    [
      cancelVolumeFade,
      clearStandbyAudioElement,
      getActivePlaybackRate,
      getTrackSourceDescriptor,
      restoreTargetVolume,
      revokeFootnoteBlobUrl,
      runMicroFadeIn,
      saveLastPlayed,
      setActiveResolvedSource,
      updateMediaPositionState,
      useNativeIosAudio,
    ]
  );

  // Debounced preload of the upcoming clip chain so Arabic -> Urdu -> next Arabic handoffs
  // are already warm before the active verse ends.
  const preloadNextTrack = useCallback(
    (tracks: QueueTrack[], idx: number, stage: PlaybackStage = 'arabic') => {
      if (useNativeIosAudio) return;
      if (preloadTimerRef.current !== null) {
        window.clearTimeout(preloadTimerRef.current);
        preloadTimerRef.current = null;
      }
      abortPreloadCycle();
      const current = tracks[idx];
      if (!current) {
        clearStandbyAudioElement();
        return;
      }

      const nextSequentialIndex = (fromIndex: number): number | null => {
        let nextIdx = fromIndex + 1;
        if (nextIdx >= tracks.length && repeatModeRef.current === 'chapter' && tracks.length > 0) {
          nextIdx = 0;
        }
        return nextIdx >= 0 && nextIdx < tracks.length ? nextIdx : null;
      };

      const plan: AudioSourceDescriptor[] = [];
      const seen = new Set<string>();
      const pushTrack = (track: QueueTrack | undefined, clipStage: PlaybackStage) => {
        if (!track) return;
        const descriptor = getTrackSourceDescriptor(track, clipStage);
        if (seen.has(descriptor.prefetchKey)) return;
        seen.add(descriptor.prefetchKey);
        plan.push(descriptor);
      };

      const hasTranslation =
        translationModeRef.current === 'urdu' || translationModeRef.current === 'urdu_footnotes';
      const hasFootnotes = translationModeRef.current === 'urdu_footnotes';

      if (stage === 'arabic' && hasTranslation) {
        pushTrack(current, 'urdu');
      }
      if (hasFootnotes && (stage === 'arabic' || stage === 'urdu')) {
        // Warm footnote availability metadata JSON so Arabic -> Urdu -> Footnote skips instantly if absent
        void fetchFootnoteMeta(current.surah, current.ayah);
      }

      if (repeatModeRef.current === 'verse') {
        pushTrack(current, 'arabic');
        if (hasTranslation && (stage === 'urdu' || stage === 'footnote')) {
          pushTrack(current, 'urdu');
        }
      } else if (!shuffleRef.current) {
        const nextIdx = nextSequentialIndex(idx);
        const nextTrack = nextIdx !== null ? tracks[nextIdx] : undefined;
        pushTrack(nextTrack, 'arabic');
        if (hasTranslation) {
          pushTrack(nextTrack, 'urdu');
        }
        const nextAfterNextIdx = nextIdx !== null ? nextSequentialIndex(nextIdx) : null;
        if (nextAfterNextIdx !== null) {
          pushTrack(tracks[nextAfterNextIdx], 'arabic');
        }
      }

      if (plan.length === 0) {
        clearStandbyAudioElement();
        return;
      }

      preloadTimerRef.current = window.setTimeout(() => {
        preloadTimerRef.current = null;
        const controller = new AbortController();
        preloadAbortRef.current = controller;

        const [immediate, ...lookahead] = plan.slice(0, 3);
        if (immediate) {
          primeStandbyAudioRef.current?.(immediate);
        } else {
          clearStandbyAudioElement();
        }

        for (const item of lookahead) {
          if (!item.allowBlobPrefetch) continue;
          void prefetchAudioSource(item.prefetchKey, item.sourceUrl, controller.signal);
        }
      }, 120);
    },
    [abortPreloadCycle, clearStandbyAudioElement, getTrackSourceDescriptor, useNativeIosAudio]
  );

  const playAlbumManifest = useCallback(
    (manifest: AlbumManifest, startAyah?: number) => {
      albumRequestIdRef.current += 1;
      const newQueue = buildAlbumQueue(manifest);
      if (newQueue.length === 0) {
        setIsBuffering(false);
        return;
      }

      let targetIndex = 0;
      if (startAyah !== undefined) {
        const found = newQueue.findIndex((t) => t.ayah === startAyah);
        targetIndex = found >= 0 ? found : 0;
      }

      pendingSeekRef.current = null;
      // Sync refs immediately so synchronous audio error/metadata callbacks see the new queue/index
      queueRef.current = newQueue;
      currentIndexRef.current = targetIndex;
      setQueue(newQueue);
      setCurrentIndex(targetIndex);
      recordRecentChapter(manifest.slug);
      loadAndPlayTrack(newQueue[targetIndex], true, 'arabic');
      preloadNextTrack(newQueue, targetIndex, 'arabic');
    },
    [loadAndPlayTrack, preloadNextTrack, recordRecentChapter]
  );

  const playAlbum = useCallback(
    async (slug: string, startAyah?: number) => {
      const reqId = ++albumRequestIdRef.current;
      try {
        setIsBuffering(true);
        const manifest = await fetchAlbumManifest(slug);
        if (albumRequestIdRef.current !== reqId) return;
        playAlbumManifest(manifest, startAyah);
      } catch (err) {
        if (albumRequestIdRef.current !== reqId) return;
        setIsBuffering(false);
        setAudioError(err instanceof Error ? err.message : 'Unable to load chapter album');
      }
    },
    [playAlbumManifest]
  );

  const playQueueIndex = useCallback(
    (index: number) => {
      const tracks = queueRef.current;
      if (index < 0 || index >= tracks.length) return;
      albumRequestIdRef.current += 1;
      pendingSeekRef.current = null;
      currentIndexRef.current = index;
      setCurrentIndex(index);
      loadAndPlayTrack(tracks[index], true, 'arabic');
      preloadNextTrack(tracks, index, 'arabic');
    },
    [loadAndPlayTrack, preloadNextTrack]
  );

  const playNext = useCallback(() => {
    const tracks = queueRef.current;
    const idx = currentIndexRef.current;
    if (tracks.length === 0) return;

    if (useNativeIosAudio && nativeLoadedSlugRef.current) {
      void playbackBridge.next();
      return;
    }

    if (shuffleRef.current && tracks.length > 1) {
      let randomIdx = idx;
      while (randomIdx === idx) {
        randomIdx = Math.floor(Math.random() * tracks.length);
      }
      playQueueIndex(randomIdx);
      return;
    }

    if (idx + 1 < tracks.length) {
      playQueueIndex(idx + 1);
      return;
    }

    if (repeatModeRef.current === 'chapter') {
      playQueueIndex(0);
      return;
    }

    // Seamlessly advance to next chapter (1 -> 114)
    const activeTrack = tracks[idx];
    const allAlbums = catalogAlbumsRef.current;
    if (activeTrack && allAlbums.length > 0) {
      const nextChapterNum = activeTrack.albumNumber + 1;
      const nextAlbum = allAlbums.find((a) => a.number === nextChapterNum);
      if (nextAlbum) {
        void playAlbum(nextAlbum.slug);
        return;
      }
    }

    // End of Surah 114
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
    }
    setIsPlaying(false);
  }, [playAlbum, playQueueIndex, useNativeIosAudio]);

  const playPrevious = useCallback(() => {
    const audio = audioRef.current;
    const tracks = queueRef.current;
    const idx = currentIndexRef.current;
    if (tracks.length === 0) return;

    if (useNativeIosAudio && nativeLoadedSlugRef.current) {
      void playbackBridge.previous();
      return;
    }

    // Step back cleanly: footnote -> urdu -> arabic -> previous verse
    if (playbackStageRef.current === 'footnote' && tracks[idx]) {
      pendingSeekRef.current = null;
      loadAndPlayTrack(tracks[idx], true, 'urdu');
      preloadNextTrack(tracks, idx, 'urdu');
      return;
    }

    // If currently listening to the Urdu translation of this verse, jump back to its Arabic recitation
    if (playbackStageRef.current === 'urdu' && tracks[idx]) {
      pendingSeekRef.current = null;
      loadAndPlayTrack(tracks[idx], true, 'arabic');
      preloadNextTrack(tracks, idx, 'arabic');
      return;
    }

    // Standard Spotify/Apple Music behavior: if >3s elapsed, restart current verse
    if (audio && audio.currentTime > 3) {
      pendingSeekRef.current = null;
      audio.currentTime = 0;
      setCurrentTime(0);
      updateMediaPositionState();
      return;
    }

    if (idx > 0) {
      playQueueIndex(idx - 1);
      return;
    }

    if (repeatModeRef.current === 'chapter') {
      playQueueIndex(tracks.length - 1);
      return;
    }

    if (audio) {
      pendingSeekRef.current = null;
      audio.currentTime = 0;
      setCurrentTime(0);
      updateMediaPositionState();
    }
  }, [loadAndPlayTrack, playQueueIndex, preloadNextTrack, updateMediaPositionState, useNativeIosAudio]);

  const resumePlayback = useCallback(() => {
    const audio = audioRef.current;
    const tracks = queueRef.current;
    const idx = currentIndexRef.current;

    if (useNativeIosAudio) {
      if (tracks.length === 0 || idx < 0) {
        const firstAlbum = catalogAlbumsRef.current[0];
        if (firstAlbum) {
          void playAlbum(firstAlbum.slug);
        }
        return;
      }
      albumRequestIdRef.current += 1;
      setAudioError(null);
      const track = tracks[idx];
      if (track && nativeLoadedSlugRef.current !== track.albumSlug) {
        loadAndPlayTrack(track, true, playbackStageRef.current);
        return;
      }
      shouldAutoPlayRef.current = true;
      void playbackBridge.play();
      return;
    }

    if (!audio) return;
    if (tracks.length === 0 || idx < 0) {
      const firstAlbum = catalogAlbumsRef.current[0];
      if (firstAlbum) {
        void playAlbum(firstAlbum.slug);
      }
      return;
    }

    albumRequestIdRef.current += 1;
    setAudioError(null);
    const track = tracks[idx];
    const needsStageReload =
      !activeSourceRef.current ||
      activeSourceRef.current.stage !== playbackStageRef.current ||
      !audio.getAttribute('src') ||
      Boolean(audio.error) ||
      audio.ended;
    // Reload cleanly if no src, errored/ended, or active element belongs to a prior stage
    if (needsStageReload && track) {
      loadAndPlayTrack(track, true, playbackStageRef.current);
      preloadNextTrack(tracks, idx, playbackStageRef.current);
      return;
    }

    if (audio.paused) {
      const reqId = ++playRequestIdRef.current;
      shouldAutoPlayRef.current = true;
      resumeWebAudioDspRef.current?.();
      const activeRate = getActivePlaybackRate();
      audio.defaultPlaybackRate = activeRate;
      audio.playbackRate = activeRate;
      const p = playPhoneAudio(audio);
      if (p !== undefined) {
        p.then(() => {
          if (playRequestIdRef.current !== reqId) return;
          const resumedRate = getActivePlaybackRate();
          audio.defaultPlaybackRate = resumedRate;
          audio.playbackRate = resumedRate;
          setIsPlaying(true);
        }).catch((err: unknown) => {
          if (playRequestIdRef.current !== reqId) return;
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setIsPlaying(false);
          // Retry with fresh URL if resuming a stale/expired stream failed
          if (track) {
            loadAndPlayTrack(track, true, playbackStageRef.current);
            preloadNextTrack(tracks, idx, playbackStageRef.current);
          }
        });
      }
    }
  }, [getActivePlaybackRate, loadAndPlayTrack, playAlbum, preloadNextTrack, useNativeIosAudio]);

  const pausePlayback = useCallback(() => {
    albumRequestIdRef.current += 1;
    playRequestIdRef.current += 1;
    shouldAutoPlayRef.current = false;
    footnoteAbortRef.current?.abort();
    footnoteAbortRef.current = null;
    cancelVolumeFade();
    if (useNativeIosAudio) {
      void playbackBridge.pause();
      setIsPlaying(false);
      setIsBuffering(false);
      return;
    }
    const audio = audioRef.current;
    if (audio && !audio.paused) {
      audio.pause();
    }
    restoreTargetVolume(audio);
    setIsPlaying(false);
    setIsBuffering(false);
  }, [cancelVolumeFade, restoreTargetVolume, useNativeIosAudio]);

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    const tracks = queueRef.current;
    const idx = currentIndexRef.current;

    if (useNativeIosAudio) {
      if (tracks.length === 0 || idx < 0 || !isPlayingRef.current) {
        resumePlayback();
      } else {
        pausePlayback();
      }
      return;
    }

    if (!audio) return;
    if (tracks.length === 0 || idx < 0) {
      resumePlayback();
      return;
    }
    // Cancel deterministically if a footnote lookup or buffering autoplay is in flight
    const lookupInFlight = Boolean(footnoteAbortRef.current);
    if (
      lookupInFlight ||
      ((isPlayingRef.current || isBufferingRef.current) && shouldAutoPlayRef.current) ||
      !audio.paused
    ) {
      pausePlayback();
    } else {
      resumePlayback();
    }
  }, [pausePlayback, resumePlayback, useNativeIosAudio]);

  const seek = useCallback(
    (timeSeconds: number) => {
      if (!Number.isFinite(timeSeconds)) return;

      if (useNativeIosAudio) {
        const activeTrack = queueRef.current[currentIndexRef.current];
        const fallbackDur =
          playbackStageRef.current === 'arabic' ? activeTrack?.durationSeconds ?? 0 : 0;
        const maxDuration = fallbackDur > 0 ? Math.max(fallbackDur, timeSeconds) : timeSeconds;
        const clamped = Math.max(0, Math.min(timeSeconds, maxDuration));
        if (!nativeLoadedSlugRef.current) {
          pendingSeekRef.current = clamped;
          setCurrentTime(clamped);
          return;
        }
        pendingSeekRef.current = null;
        setCurrentTime(clamped);
        void playbackBridge.seek({ time: clamped });
        return;
      }

      const audio = audioRef.current;
      if (!audio) return;

      const hasLoadedDuration = Number.isFinite(audio.duration) && audio.duration > 0;
      const activeTrack = queueRef.current[currentIndexRef.current];
      const fallbackDur =
        playbackStageRef.current === 'arabic' ? activeTrack?.durationSeconds ?? 0 : 0;
      const maxDuration = hasLoadedDuration
        ? audio.duration
        : fallbackDur > 0
          ? fallbackDur
          : timeSeconds;
      const clamped = Math.max(0, Math.min(timeSeconds, maxDuration));

      if (!audio.src || audio.readyState === 0) {
        pendingSeekRef.current = clamped;
        setCurrentTime(clamped);
        clearStandbyAudioElement();
        preloadNextTrackRef.current(queueRef.current, currentIndexRef.current, playbackStageRef.current);
        updateMediaPositionState();
        return;
      }

      pendingSeekRef.current = null;
      audio.currentTime = clamped;
      setCurrentTime(clamped);
      clearStandbyAudioElement();
      preloadNextTrackRef.current(queueRef.current, currentIndexRef.current, playbackStageRef.current);
      updateMediaPositionState();
    },
    [clearStandbyAudioElement, updateMediaPositionState, useNativeIosAudio]
  );

  const applyNativeVolume = useCallback(
    (payload: NativeVolumeChangePayload, force = false) => {
      if (typeof payload.isSystemVolume === 'boolean') {
        nativeSystemVolumeActiveRef.current = payload.isSystemVolume;
      }
      if (!payload.isSystemVolume) return;
      if (typeof payload.volume !== 'number' || !Number.isFinite(payload.volume)) return;

      const clamped = normalizeVolume(payload.volume, volumeRef.current);
      const muted = Boolean(payload.muted) || clamped <= 0.001;
      const inGraceWindow = performance.now() - lastVolumeWriteAtRef.current < 220;

      if (!force && (isVolumeDraggingRef.current || inGraceWindow)) {
        pendingNativeVolumeRef.current = { volume: clamped, muted, isSystemVolume: true };
        return;
      }

      pendingNativeVolumeRef.current = null;
      volumeRef.current = clamped;
      isMutedRef.current = muted;
      if (clamped > 0.001) {
        lastNonZeroVolumeRef.current = clamped;
      }
      setVolumeState(clamped);
      setIsMuted(muted);
    },
    []
  );

  const setVolumeDragging = useCallback(
    (dragging: boolean) => {
      isVolumeDraggingRef.current = dragging;
      if (volumeSettleTimerRef.current !== null) {
        window.clearTimeout(volumeSettleTimerRef.current);
        volumeSettleTimerRef.current = null;
      }
      if (!dragging && pendingNativeVolumeRef.current) {
        const remaining = 240 - (performance.now() - lastVolumeWriteAtRef.current);
        if (remaining <= 0) {
          const pending = pendingNativeVolumeRef.current;
          pendingNativeVolumeRef.current = null;
          applyNativeVolume(pending, true);
        } else {
          volumeSettleTimerRef.current = window.setTimeout(() => {
            volumeSettleTimerRef.current = null;
            if (!isVolumeDraggingRef.current && pendingNativeVolumeRef.current) {
              const pending = pendingNativeVolumeRef.current;
              pendingNativeVolumeRef.current = null;
              applyNativeVolume(pending, true);
            }
          }, remaining + 20);
        }
      }
    },
    [applyNativeVolume]
  );

  const setVolume = useCallback(
    (vol: number) => {
      const clamped = normalizeVolume(vol, 0.9);
      lastVolumeWriteAtRef.current = performance.now();
      pendingNativeVolumeRef.current = null;
      volumeRef.current = clamped;
      isMutedRef.current = clamped === 0;
      setVolumeState(clamped);
      if (clamped > 0) {
        lastNonZeroVolumeRef.current = clamped;
      }
      setIsMuted(clamped === 0);
      if (useNativeIosAudio) {
        void playbackBridge.updateSettings({ volume: clamped, muted: clamped === 0 });
        return;
      }
      if (audioRef.current) {
        audioRef.current.volume = clamped;
        audioRef.current.muted = clamped === 0;
      }
    },
    [useNativeIosAudio]
  );

  const toggleMute = useCallback(() => {
    lastVolumeWriteAtRef.current = performance.now();
    pendingNativeVolumeRef.current = null;
    const nextMuted = !isMutedRef.current;

    if (!nextMuted) {
      const restored =
        volumeRef.current > 0.001
          ? volumeRef.current
          : lastNonZeroVolumeRef.current > 0.001
            ? lastNonZeroVolumeRef.current
            : 0.8;
      volumeRef.current = restored;
      isMutedRef.current = false;
      setVolumeState(restored);
      setIsMuted(false);
      if (useNativeIosAudio) {
        void playbackBridge.updateSettings({ volume: restored, muted: false });
      } else if (audioRef.current) {
        audioRef.current.volume = restored;
        audioRef.current.muted = false;
      }
      return;
    }

    if (volumeRef.current > 0.001) {
      lastNonZeroVolumeRef.current = volumeRef.current;
    }
    isMutedRef.current = true;
    setIsMuted(true);
    if (useNativeIosAudio) {
      if (nativeSystemVolumeActiveRef.current) {
        volumeRef.current = 0;
        setVolumeState(0);
        void playbackBridge.updateSettings({ volume: 0, muted: true });
      } else {
        void playbackBridge.updateSettings({ muted: true });
      }
    } else if (audioRef.current) {
      audioRef.current.muted = true;
    }
  }, [useNativeIosAudio]);

  const setArabicPlaybackRate = useCallback(
    (rate: number) => {
      const normalized = normalizePlaybackRate(rate, arabicPlaybackRateRef.current);
      arabicPlaybackRateRef.current = normalized;
      setArabicPlaybackRateState(normalized);
      if (useNativeIosAudio) {
        void playbackBridge.updateSettings({ arabicRate: normalized });
        return;
      }
      if (playbackStageRef.current === 'arabic') {
        if (audioRef.current) {
          audioRef.current.defaultPlaybackRate = normalized;
          audioRef.current.playbackRate = normalized;
        }
        updateMediaPositionState();
      }
    },
    [updateMediaPositionState, useNativeIosAudio]
  );

  const setUrduPlaybackRate = useCallback(
    (rate: number) => {
      const normalized = normalizePlaybackRate(rate, urduPlaybackRateRef.current);
      urduPlaybackRateRef.current = normalized;
      setUrduPlaybackRateState(normalized);
      if (useNativeIosAudio) {
        void playbackBridge.updateSettings({ urduRate: normalized });
        return;
      }
      if (playbackStageRef.current === 'urdu' || playbackStageRef.current === 'footnote') {
        if (audioRef.current) {
          audioRef.current.defaultPlaybackRate = normalized;
          audioRef.current.playbackRate = normalized;
        }
        updateMediaPositionState();
      }
    },
    [updateMediaPositionState, useNativeIosAudio]
  );

  const setPlaybackRate = useCallback(
    (rate: number) => {
      if (playbackStageRef.current === 'urdu' || playbackStageRef.current === 'footnote') {
        setUrduPlaybackRate(rate);
      } else {
        setArabicPlaybackRate(rate);
      }
    },
    [setArabicPlaybackRate, setUrduPlaybackRate]
  );

  const toggleShuffle = useCallback(() => {
    setShuffle((prev) => {
      const next = !prev;
      if (useNativeIosAudio) {
        void playbackBridge.updateSettings({ shuffle: next });
      }
      return next;
    });
  }, [useNativeIosAudio]);

  const cycleRepeatMode = useCallback(() => {
    setRepeatMode((prev) => {
      const next: RepeatMode = prev === 'off' ? 'chapter' : prev === 'chapter' ? 'verse' : 'off';
      if (useNativeIosAudio) {
        void playbackBridge.updateSettings({ repeatMode: next });
      }
      return next;
    });
  }, [useNativeIosAudio]);

  const setTranslationMode = useCallback(
    (mode: TranslationMode) => {
      translationModeRef.current = mode;
      setTranslationModeState(mode);
      setAudioError(null);
      footnoteAbortRef.current?.abort();
      footnoteAbortRef.current = null;

      if (useNativeIosAudio) {
        void playbackBridge.updateSettings({ translationMode: mode });
        return;
      }

      const tracks = queueRef.current;
      const idx = currentIndexRef.current;
      const active = tracks[idx];
      if (!active) return;

      const stage = playbackStageRef.current;
      const shouldDropToArabic =
        (mode === 'off' && (stage === 'urdu' || stage === 'footnote')) ||
        (mode === 'urdu' && stage === 'footnote');

      if (shouldDropToArabic) {
        const wasPlaying = Boolean(audioRef.current && !audioRef.current.paused);
        pendingSeekRef.current = null;
        const fallbackStage: PlaybackStage = mode === 'urdu' && stage === 'footnote' ? 'urdu' : 'arabic';
        loadAndPlayTrack(active, wasPlaying, fallbackStage);
        preloadNextTrack(tracks, idx, fallbackStage);
      } else {
        preloadNextTrack(tracks, idx, stage);
      }
    },
    [loadAndPlayTrack, preloadNextTrack, useNativeIosAudio]
  );

  const toggleTranslationMode = useCallback(() => {
    const curr = translationModeRef.current;
    const next: TranslationMode =
      curr === 'off' ? 'urdu' : curr === 'urdu' ? 'urdu_footnotes' : 'off';
    setTranslationMode(next);
  }, [setTranslationMode]);

  const toggleFavoriteChapter = useCallback((slug: string) => {
    setFavoriteChapters((prev) =>
      prev.includes(slug) ? prev.filter((s) => s !== slug) : [slug, ...prev]
    );
  }, []);

  const isFavoriteChapter = useCallback(
    (slug: string) => favoriteChapters.includes(slug),
    [favoriteChapters]
  );

  const toggleLikeVerse = useCallback((track: QueueTrack) => {
    setLikedVerses((prev) => {
      const exists = prev.some((v) => v.verseKey === track.verseKey);
      if (exists) {
        return prev.filter((v) => v.verseKey !== track.verseKey);
      }
      const entry: LikedVerse = {
        verseKey: track.verseKey,
        albumSlug: track.albumSlug,
        albumNumber: track.albumNumber,
        albumName: track.albumName,
        albumArabicName: track.albumArabicName,
        ayah: track.ayah,
        title: `${track.albumName} — Verse ${track.ayah}`,
        durationFormatted: track.durationFormatted,
        likedAt: Date.now(),
      };
      return [entry, ...prev];
    });
  }, []);

  const likedKeys = useMemo(() => new Set(likedVerses.map((v) => v.verseKey)), [likedVerses]);
  const isVerseLiked = useCallback((verseKey: string) => likedKeys.has(verseKey), [likedKeys]);

  const registerCatalogAlbums = useCallback((albums: AlbumSummary[]) => {
    catalogAlbumsRef.current = albums;
  }, []);

  const playNextRef = useRef(playNext);
  playNextRef.current = playNext;
  const loadAndPlayTrackRef = useRef(loadAndPlayTrack);
  loadAndPlayTrackRef.current = loadAndPlayTrack;
  const preloadNextTrackRef = useRef(preloadNextTrack);
  preloadNextTrackRef.current = preloadNextTrack;
  const updateMediaPositionStateRef = useRef(updateMediaPositionState);
  updateMediaPositionStateRef.current = updateMediaPositionState;

  // Native iOS AVPlayer state & foreground time sync (survives lock screen, phone calls, Maps/Waze)
  useEffect(() => {
    if (!useNativeIosAudio) return;

    let cancelled = false;
    const handles: PluginListenerHandle[] = [];

    const applyNativeState = (state: NativePlaybackStatePayload) => {
      if (cancelled) return;

      setIsPlaying(Boolean(state.isPlaying));
      setIsBuffering(Boolean(state.isBuffering));
      setAudioError(state.audioError ?? null);
      if (state.stage === 'arabic' || state.stage === 'urdu' || state.stage === 'footnote') {
        playbackStageRef.current = state.stage;
        setPlaybackStage(state.stage);
      }
      if (Number.isFinite(state.currentTime) && state.currentTime >= 0) {
        setCurrentTime(state.currentTime);
      }
      if (Number.isFinite(state.duration) && state.duration >= 0) {
        setDuration(state.duration);
      }
      if (typeof state.trimStartSec === 'number' || typeof state.trimEndSec === 'number') {
        const nextStart =
          typeof state.trimStartSec === 'number' && Number.isFinite(state.trimStartSec)
            ? Math.max(0, state.trimStartSec)
            : 0;
        const nextEnd =
          typeof state.trimEndSec === 'number' && Number.isFinite(state.trimEndSec)
            ? Math.max(0, state.trimEndSec)
            : 0;
        activeTrimRef.current = { start: nextStart, end: nextEnd };
        setActiveTrim((prev) =>
          prev.start === nextStart && prev.end === nextEnd
            ? prev
            : { start: nextStart, end: nextEnd }
        );
      }
      if (typeof state.volume === 'number' && Number.isFinite(state.volume)) {
        applyNativeVolume({
          volume: state.volume,
          muted: Boolean(state.muted),
          isSystemVolume: state.isSystemVolume,
        });
      }

      if (!state.hasQueue || !state.albumSlug) return;
      nativeLoadedSlugRef.current = state.albumSlug;

      const currentTracks = queueRef.current;
      const loadedSlug = currentTracks[0]?.albumSlug ?? null;

      if (loadedSlug === state.albumSlug) {
        if (
          state.currentIndex >= 0 &&
          state.currentIndex < currentTracks.length &&
          state.currentIndex !== currentIndexRef.current
        ) {
          currentIndexRef.current = state.currentIndex;
          setCurrentIndex(state.currentIndex);
          const track = currentTracks[state.currentIndex];
          if (track) {
            saveLastPlayed(track);
          }
        }
        return;
      }

      if (nativeAlbumSyncSlugRef.current === state.albumSlug) return;
      nativeAlbumSyncSlugRef.current = state.albumSlug;
      fetchAlbumManifest(state.albumSlug)
        .then((manifest) => {
          if (cancelled || nativeLoadedSlugRef.current !== manifest.slug) return;
          const newQueue = buildAlbumQueue(manifest);
          if (newQueue.length === 0) return;
          const safeIndex = Math.max(0, Math.min(state.currentIndex, newQueue.length - 1));
          queueRef.current = newQueue;
          currentIndexRef.current = safeIndex;
          setQueue(newQueue);
          setCurrentIndex(safeIndex);
          recordRecentChapter(manifest.slug);
          const track = newQueue[safeIndex];
          if (track) {
            saveLastPlayed(track);
          }
        })
        .catch(() => {
          // Ignore transient sync error; next state event or foreground check will retry
        })
        .finally(() => {
          if (nativeAlbumSyncSlugRef.current === state.albumSlug) {
            nativeAlbumSyncSlugRef.current = null;
          }
        });
    };

    void Promise.all([
      playbackBridge.addListener('playbackState', applyNativeState),
      playbackBridge.addListener('timeUpdate', (payload) => {
        if (cancelled) return;
        if (Number.isFinite(payload.currentTime) && payload.currentTime >= 0) {
          setCurrentTime(payload.currentTime);
        }
        if (Number.isFinite(payload.duration) && payload.duration > 0) {
          setDuration(payload.duration);
        }
      }),
      playbackBridge.addListener('volumeChange', (payload) => {
        if (cancelled) return;
        applyNativeVolume(payload);
      }),
    ]).then((registered) => {
      if (cancelled) {
        registered.forEach((h) => void h.remove());
      } else {
        handles.push(...registered);
      }
    });

    const syncFromNative = () => {
      void playbackBridge.getState().then(applyNativeState).catch(() => {});
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        syncFromNative();
      }
    };

    syncFromNative();
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      cancelled = true;
      if (volumeSettleTimerRef.current !== null) {
        window.clearTimeout(volumeSettleTimerRef.current);
        volumeSettleTimerRef.current = null;
      }
      document.removeEventListener('visibilitychange', onVisibilityChange);
      handles.forEach((h) => void h.remove());
    };
  }, [applyNativeVolume, recordRecentChapter, saveLastPlayed, useNativeIosAudio]);

  // Verses finished natively (also behind the lock screen) and the native sleep timer.
  useEffect(() => {
    if (!useNativeIosAudio) return;
    let cancelled = false;
    // Only drain while visible, so the native queue keeps everything heard with the screen locked.
    const drain = () => {
      if (document.visibilityState !== 'visible') return;
      void playbackBridge
        .drainCompletedVerses()
        .then(({ verses }) => {
          if (autoMarkRef.current) markVerses(verses, true);
        })
        .catch(() => {});
    };
    const handles = [
      playbackBridge.addListener('verseCompleted', drain),
      playbackBridge.addListener('sleepTimerFired', () => {
        if (!cancelled) setSleepTimer('off');
      }),
    ];
    drain();
    document.addEventListener('visibilitychange', drain);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', drain);
      for (const handle of handles) void handle.then((h) => h.remove()).catch(() => {});
    };
  }, [markVerses, setSleepTimer, useNativeIosAudio]);

  // Initialize persistent HTMLAudioElements once (web/desktop only; iOS uses NativeAudioPlayer)
  useEffect(() => {
    if (useNativeIosAudio) return;

    const primaryAudio = new Audio();
    const standbyAudio = new Audio();
    const dspAudio = new Audio();
    primaryAudio.preload = 'auto';
    standbyAudio.preload = 'auto';
    dspAudio.preload = 'auto';
    primaryAudio.volume = initialVolumeRef.current;
    standbyAudio.volume = initialVolumeRef.current;
    dspAudio.volume = initialVolumeRef.current;
    dspAudioRef.current = dspAudio;

    const ensureWebAudioDsp = (stage: PlaybackStage): boolean => {
      const freq = stage === 'arabic' ? 9500 : 8000;
      const gainDb = stage === 'arabic' ? -1 : -3;
      const existing = webAudioDspRef.current;
      if (existing) {
        const now = existing.ctx.currentTime;
        existing.shelf.frequency.setTargetAtTime(freq, now, 0.015);
        existing.shelf.gain.setTargetAtTime(gainDb, now, 0.015);
        if (existing.ctx.state === 'suspended') {
          void existing.ctx.resume().catch(() => {});
        }
        return true;
      }
      if (typeof window === 'undefined') return false;
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return false;
      try {
        const ctx = new AudioCtx();
        const source = ctx.createMediaElementSource(dspAudio);
        const shelf = ctx.createBiquadFilter();
        shelf.type = 'highshelf';
        shelf.frequency.value = freq;
        shelf.gain.value = gainDb;

        const limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -6;
        limiter.knee.value = 12;
        limiter.ratio.value = 8;
        limiter.attack.value = 0.002;
        limiter.release.value = 0.06;

        source.connect(shelf);
        shelf.connect(limiter);
        limiter.connect(ctx.destination);
        webAudioDspRef.current = { ctx, source, shelf, limiter };
        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => {});
        }
        return true;
      } catch {
        return false;
      }
    };

    const syncAudioState = (
      target: HTMLAudioElement,
      stage: PlaybackStage = playbackStageRef.current
    ) => {
      const activeRate = getActivePlaybackRate(stage);
      target.preload = 'auto';
      target.volume = volumeRef.current;
      target.muted = isMutedRef.current;
      target.defaultPlaybackRate = activeRate;
      target.playbackRate = activeRate;
    };

    const resetAudioElement = (target: HTMLAudioElement) => {
      target.pause();
      target.removeAttribute('src');
      target.load();
    };

    const applyPendingSeek = (target: HTMLAudioElement) => {
      const pending = pendingSeekRef.current;
      if (pending === null) return;
      const maxDur = Number.isFinite(target.duration) && target.duration > 0 ? target.duration : pending;
      const seekTarget = Math.max(0, Math.min(pending, maxDur));
      pendingSeekRef.current = null;
      try {
        target.currentTime = seekTarget;
        setCurrentTime(seekTarget);
      } catch {
        // Ignore if media element cannot seek yet
      }
      updateMediaPositionStateRef.current();
    };

    const onTimeUpdate = (event: Event) => {
      const target = event.currentTarget as HTMLAudioElement;
      if (target !== audioRef.current) return;
      setCurrentTime(target.currentTime);

      // Early cutoff before Gemini TTS trailing 161ms C2PA/SynthID static burst
      if (
        playbackStageRef.current === 'footnote' &&
        !trimTriggeredRef.current &&
        activeTrimRef.current.end > 0 &&
        Number.isFinite(target.duration) &&
        target.duration > 0.6
      ) {
        const cutoff = target.duration - activeTrimRef.current.end;
        if (target.currentTime >= cutoff) {
          trimTriggeredRef.current = true;
          cancelVolumeFade();
          target.volume = 0;
          target.pause();
          onEnded(event);
        }
      }
    };
    const onDurationChange = (event: Event) => {
      const target = event.currentTarget as HTMLAudioElement;
      if (target !== audioRef.current) return;
      if (Number.isFinite(target.duration) && target.duration > 0) {
        setDuration(target.duration);
        updateMediaPositionStateRef.current();
      }
    };
    const onLoadedMetadata = (event: Event) => {
      const target = event.currentTarget as HTMLAudioElement;
      if (target !== audioRef.current) return;
      blobRetrySourceRef.current = null;
      if (Number.isFinite(target.duration) && target.duration > 0) {
        setDuration(target.duration);
      }
      applyPendingSeek(target);
      updateMediaPositionStateRef.current();
    };
    const onWaiting = (event: Event) => {
      const target = event.currentTarget as HTMLAudioElement;
      if (target !== audioRef.current) return;
      setIsBuffering(true);
    };
    const onCanPlay = (event: Event) => {
      const target = event.currentTarget as HTMLAudioElement;
      if (target !== audioRef.current) return;
      blobRetrySourceRef.current = null;
      const activeRate = getActivePlaybackRate();
      target.defaultPlaybackRate = activeRate;
      target.playbackRate = activeRate;
      applyPendingSeek(target);
      setIsBuffering(false);
    };
    const onPlay = (event: Event) => {
      const target = event.currentTarget as HTMLAudioElement;
      if (target !== audioRef.current) return;
      const activeRate = getActivePlaybackRate();
      target.defaultPlaybackRate = activeRate;
      target.playbackRate = activeRate;
      setIsPlaying(true);
      if (target.readyState >= 3) {
        setIsBuffering(false);
      }
      updateMediaPositionStateRef.current();
    };
    const onPlaying = (event: Event) => {
      const target = event.currentTarget as HTMLAudioElement;
      if (target !== audioRef.current) return;
      blobRetrySourceRef.current = null;
      const activeRate = getActivePlaybackRate();
      target.defaultPlaybackRate = activeRate;
      target.playbackRate = activeRate;
      setIsPlaying(true);
      setIsBuffering(false);
      updateMediaPositionStateRef.current();
    };
    const onPause = (event: Event) => {
      const target = event.currentTarget as HTMLAudioElement;
      if (target !== audioRef.current) return;
      setIsPlaying(false);
      updateMediaPositionStateRef.current();
    };

    const onEnded = (event: Event) => {
      const target = event.currentTarget as HTMLAudioElement;
      if (target !== audioRef.current) return;

      restoreTargetVolume(target);
      const tracks = queueRef.current;
      const idx = currentIndexRef.current;
      const active = tracks[idx];
      const stage = playbackStageRef.current;
      const mode = translationModeRef.current;

      if (stage === 'arabic' && (mode === 'urdu' || mode === 'urdu_footnotes') && active) {
        pendingSeekRef.current = null;
        loadAndPlayTrackRef.current(active, true, 'urdu');
        preloadNextTrackRef.current(tracks, idx, 'urdu');
        return;
      }

      if (stage === 'urdu' && mode === 'urdu_footnotes' && active) {
        pendingSeekRef.current = null;
        loadAndPlayTrackRef.current(active, true, 'footnote');
        return;
      }

      if (finishVerseRef.current(active)) return;

      if (repeatModeRef.current === 'verse') {
        pendingSeekRef.current = null;
        if ((stage === 'urdu' || stage === 'footnote') && active) {
          loadAndPlayTrackRef.current(active, true, 'arabic');
          preloadNextTrackRef.current(tracks, idx, 'arabic');
          return;
        }
        const activeRate = getActivePlaybackRate('arabic');
        target.currentTime = 0;
        target.defaultPlaybackRate = activeRate;
        target.playbackRate = activeRate;
        void playPhoneAudio(target).catch(() => {});
        return;
      }

      playNextRef.current();
    };

    const onError = (event: Event) => {
      const target = event.currentTarget as HTMLAudioElement;
      if (target !== audioRef.current) return;

      const failingSrc = target.currentSrc || target.getAttribute('src') || '';
      if (!failingSrc) return;

      const tracks = queueRef.current;
      const idx = currentIndexRef.current;
      const active = tracks[idx];
      const activeSource = activeSourceRef.current;
      const blobRetryKey = activeSource ? `${activeSource.prefetchKey}|${failingSrc}` : null;

      // Skip blob retry when the blob is our own cleaned footnote WAV
      if (
        failingSrc.startsWith('blob:') &&
        activeSource &&
        activeSource.stage !== 'footnote' &&
        blobRetrySourceRef.current !== blobRetryKey
      ) {
        blobRetrySourceRef.current = blobRetryKey;
        clearCachedAudioSource(activeSource.prefetchKey);
        setActiveResolvedSource(
          {
            prefetchKey: activeSource.prefetchKey,
            sourceUrl: activeSource.sourceUrl,
            stage: activeSource.stage,
            allowBlobPrefetch: false,
          },
          activeSource.sourceUrl
        );
        const retryTarget =
          activateAudioForUrlRef.current?.(activeSource.sourceUrl, activeSource.stage) ?? target;
        const activeRate = getActivePlaybackRate(activeSource.stage);
        retryTarget.defaultPlaybackRate = activeRate;
        retryTarget.src = activeSource.sourceUrl;
        retryTarget.playbackRate = activeRate;
        preloadNextTrackRef.current(tracks, idx, playbackStageRef.current);
        if (shouldAutoPlayRef.current) {
          void playPhoneAudio(retryTarget).catch(() => {
            setIsPlaying(false);
            setIsBuffering(false);
          });
        } else {
          setIsPlaying(false);
          setIsBuffering(false);
          updateMediaPositionStateRef.current();
        }
        return;
      }

      blobRetrySourceRef.current = null;
      restoreTargetVolume(target);

      if (playbackStageRef.current === 'footnote') {
        // Gracefully skip broken/missing footnote audio without blocking continuous playback
        if (finishVerseRef.current(active)) return;
        if (repeatModeRef.current === 'verse' && active) {
          loadAndPlayTrackRef.current(active, shouldAutoPlayRef.current, 'arabic');
        } else {
          playNextRef.current();
        }
        return;
      }

      if (playbackStageRef.current === 'urdu') {
        setIsPlaying(false);
        setIsBuffering(false);
        setAudioError(
          'Unable to load Urdu translation audio. Check your connection or server R2 configuration.'
        );
        return;
      }

      if (active && !currentSourceIsRemoteRef.current && active.remoteUrl) {
        useRemoteFallbackRef.current = true;
        currentSourceIsRemoteRef.current = true;
        const fallbackDescriptor: AudioSourceDescriptor = {
          sourceUrl: active.remoteUrl,
          prefetchKey: `arabic:${active.remoteUrl}`,
          stage: 'arabic',
          allowBlobPrefetch: canPrefetchAudioSourceViaFetch(active.remoteUrl),
        };
        setActiveResolvedSource(fallbackDescriptor, active.remoteUrl);
        const fallbackTarget =
          activateAudioForUrlRef.current?.(active.remoteUrl, 'arabic') ?? target;
        const arabicRate = getActivePlaybackRate('arabic');
        fallbackTarget.defaultPlaybackRate = arabicRate;
        fallbackTarget.src = active.remoteUrl;
        fallbackTarget.playbackRate = arabicRate;
        preloadNextTrackRef.current(tracks, idx, 'arabic');
        if (shouldAutoPlayRef.current) {
          void playPhoneAudio(fallbackTarget).catch(() => {
            setIsPlaying(false);
            setIsBuffering(false);
          });
        } else {
          setIsPlaying(false);
          setIsBuffering(false);
        }
        return;
      }
      setIsPlaying(false);
      setIsBuffering(false);
      setAudioError('Unable to play this audio track.');
    };

    const attachAudioListeners = (target: HTMLAudioElement) => {
      target.addEventListener('timeupdate', onTimeUpdate);
      target.addEventListener('durationchange', onDurationChange);
      target.addEventListener('loadedmetadata', onLoadedMetadata);
      target.addEventListener('waiting', onWaiting);
      target.addEventListener('canplay', onCanPlay);
      target.addEventListener('play', onPlay);
      target.addEventListener('playing', onPlaying);
      target.addEventListener('pause', onPause);
      target.addEventListener('ended', onEnded);
      target.addEventListener('error', onError);
    };

    const detachAudioListeners = (target: HTMLAudioElement) => {
      target.removeEventListener('timeupdate', onTimeUpdate);
      target.removeEventListener('durationchange', onDurationChange);
      target.removeEventListener('loadedmetadata', onLoadedMetadata);
      target.removeEventListener('waiting', onWaiting);
      target.removeEventListener('canplay', onCanPlay);
      target.removeEventListener('play', onPlay);
      target.removeEventListener('playing', onPlaying);
      target.removeEventListener('pause', onPause);
      target.removeEventListener('ended', onEnded);
      target.removeEventListener('error', onError);
    };

    const activateAudioElement = (
      nextAudio: HTMLAudioElement,
      stage: PlaybackStage = playbackStageRef.current
    ): HTMLAudioElement => {
      const currentActive = audioRef.current;
      if (currentActive !== nextAudio) {
        if (currentActive) {
          detachAudioListeners(currentActive);
          currentActive.pause();
        }
        audioRef.current = nextAudio;
        attachAudioListeners(nextAudio);
        if (currentActive && currentActive !== nextAudio && currentActive !== dspAudio) {
          standbyAudioRef.current = currentActive;
        }
      }
      syncAudioState(nextAudio, stage);
      return nextAudio;
    };

    activateAudioForUrlRef.current = (resolvedUrl: string, stage: PlaybackStage) => {
      if (isWebAudioDspSafeUrl(resolvedUrl) && ensureWebAudioDsp(stage)) {
        return activateAudioElement(dspAudio, stage);
      }
      if (audioRef.current === dspAudio) {
        const directTarget =
          standbyAudioRef.current && standbyAudioRef.current !== dspAudio
            ? standbyAudioRef.current
            : primaryAudio;
        const otherDirect = directTarget === primaryAudio ? standbyAudio : primaryAudio;
        // Detach dspAudio listeners before resetting it so onPause never flickers isPlaying=false
        const activated = activateAudioElement(directTarget, stage);
        resetAudioElement(dspAudio);
        standbyAudioRef.current = otherDirect;
        return activated;
      }
      const active = audioRef.current ?? primaryAudio;
      syncAudioState(active, stage);
      return active;
    };

    resumeWebAudioDspRef.current = () => {
      if (audioRef.current === dspAudio && webAudioDspRef.current?.ctx.state === 'suspended') {
        void webAudioDspRef.current.ctx.resume().catch(() => {});
      }
    };

    resetAudioElementRef.current = resetAudioElement;
    primeStandbyAudioRef.current = (descriptor: AudioSourceDescriptor) => {
      const standby = standbyAudioRef.current;
      if (!standby || standby === audioRef.current) return;
      const currentDescriptor = standbyDescriptorRef.current;
      if (currentDescriptor?.prefetchKey === descriptor.prefetchKey && standby.getAttribute('src')) {
        syncAudioState(standby, descriptor.stage);
        return;
      }
      resetAudioElement(standby);
      standbyDescriptorRef.current = descriptor;
      syncAudioState(standby, descriptor.stage);
      standby.src = descriptor.sourceUrl;
      standby.load();
    };
    activateStandbyAudioRef.current = (prefetchKey: string) => {
      const standby = standbyAudioRef.current;
      const descriptor = standbyDescriptorRef.current;
      if (!standby || !descriptor || descriptor.prefetchKey !== prefetchKey) {
        return null;
      }
      if (!standby.getAttribute('src')) {
        return null;
      }
      const activeAudio = activateAudioElement(standby, descriptor.stage);
      const recycledStandby = standbyAudioRef.current;
      standbyDescriptorRef.current = null;
      if (recycledStandby && recycledStandby !== activeAudio) {
        resetAudioElement(recycledStandby);
      }
      return activeAudio;
    };

    audioRef.current = primaryAudio;
    standbyAudioRef.current = standbyAudio;
    attachAudioListeners(primaryAudio);
    syncAudioState(primaryAudio);
    syncAudioState(standbyAudio);

    return () => {
      if (preloadTimerRef.current !== null) {
        window.clearTimeout(preloadTimerRef.current);
        preloadTimerRef.current = null;
      }
      abortPreloadCycle();
      footnoteAbortRef.current?.abort();
      footnoteAbortRef.current = null;
      cancelVolumeFade();
      activateStandbyAudioRef.current = null;
      activateAudioForUrlRef.current = null;
      resumeWebAudioDspRef.current = null;
      primeStandbyAudioRef.current = null;
      resetAudioElementRef.current = null;
      blobRetrySourceRef.current = null;
      standbyDescriptorRef.current = null;
      activeSourceRef.current = null;
      releaseActiveObjectUrlPin();
      revokeFootnoteBlobUrl();

      detachAudioListeners(primaryAudio);
      detachAudioListeners(standbyAudio);
      detachAudioListeners(dspAudio);
      primaryAudio.pause();
      standbyAudio.pause();
      dspAudio.pause();
      primaryAudio.removeAttribute('src');
      standbyAudio.removeAttribute('src');
      dspAudio.removeAttribute('src');
      primaryAudio.load();
      standbyAudio.load();
      dspAudio.load();
      if (webAudioDspRef.current) {
        void webAudioDspRef.current.ctx.close().catch(() => {});
        webAudioDspRef.current = null;
      }
      audioRef.current = null;
      standbyAudioRef.current = null;
      dspAudioRef.current = null;
      clearAudioPrefetchCache();
    };
  }, [abortPreloadCycle, cancelVolumeFade, getActivePlaybackRate, releaseActiveObjectUrlPin, restoreTargetVolume, revokeFootnoteBlobUrl, setActiveResolvedSource, useNativeIosAudio]);

  // High-frequency ~30fps time sync while playing for crisp millisecond word highlighting (web/desktop)
  useEffect(() => {
    if (useNativeIosAudio || !isPlaying) return;
    let rafId = 0;
    let lastEmit = 0;

    const tick = (now: number) => {
      if (document.visibilityState === 'hidden') {
        rafId = 0;
        return;
      }
      const audio = audioRef.current;
      if (audio && !audio.paused && now - lastEmit >= 33) {
        lastEmit = now;
        setCurrentTime(audio.currentTime);
        if (
          playbackStageRef.current === 'footnote' &&
          !trimTriggeredRef.current &&
          activeTrimRef.current.end > 0 &&
          Number.isFinite(audio.duration) &&
          audio.duration > 0.6 &&
          audio.currentTime >= audio.duration - activeTrimRef.current.end
        ) {
          trimTriggeredRef.current = true;
          cancelVolumeFade();
          audio.volume = 0;
          audio.pause();
          // Trigger natural advance via ended handler logic
          const tracks = queueRef.current;
          const idx = currentIndexRef.current;
          const active = tracks[idx];
          restoreTargetVolume(audio);
          if (finishVerseRef.current(active)) return;
          if (repeatModeRef.current === 'verse' && active) {
            pendingSeekRef.current = null;
            loadAndPlayTrackRef.current(active, true, 'arabic');
            preloadNextTrackRef.current(tracks, idx, 'arabic');
          } else {
            playNextRef.current();
          }
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (rafId === 0 && document.visibilityState !== 'hidden') {
        lastEmit = 0;
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const stopLoop = () => {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        stopLoop();
      } else {
        const audio = audioRef.current;
        if (audio) {
          setCurrentTime(audio.currentTime);
        }
        startLoop();
      }
    };

    startLoop();
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      stopLoop();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [cancelVolumeFade, isPlaying, restoreTargetVolume, useNativeIosAudio]);

  // Restore last played verse (paused) on initial mount
  useEffect(() => {
    const saved = readStorage<StoredLastPlayed | null>(STORAGE_KEYS.lastPlayed, null);
    const targetSlug = saved?.albumSlug || '001-al-fatihah';
    const targetAyah = saved ? saved.ayah : 1;

    fetchAlbumManifest(targetSlug)
      .then((manifest) => {
        // Don't overwrite if the user already started playing something
        if (queueRef.current.length > 0 || albumRequestIdRef.current > 0) return;
        const restoredQueue = buildAlbumQueue(manifest);
        const foundIdx = restoredQueue.findIndex((t) => t.ayah === targetAyah);
        const idx = foundIdx >= 0 ? foundIdx : 0;
        setQueue(restoredQueue);
        setCurrentIndex(idx);
        if (restoredQueue[idx]) {
          setDuration(restoredQueue[idx].durationSeconds);
        }
      })
      .catch(() => {
        // Silent restore failure
      });
  }, []);

  // Native OS / Mobile Lock Screen Media Session API integration (web/desktop only; iOS uses MPNowPlayingInfoCenter)
  useEffect(() => {
    if (useNativeIosAudio || !('mediaSession' in navigator) || !currentTrack) return;

    const artworkUrl = getMediaArtworkUrl(
      currentTrack.albumNumber,
      currentTrack.albumName,
      currentTrack.albumArabicName
    );

    navigator.mediaSession.metadata = new MediaMetadata({
      title:
        playbackStage === 'footnote'
          ? `${currentTrack.albumName} — ${currentTrack.title} (Footnote)`
          : playbackStage === 'urdu'
            ? `${currentTrack.albumName} — ${currentTrack.title} (Urdu)`
            : `${currentTrack.albumName} — ${currentTrack.title}`,
      artist:
        playbackStage === 'footnote'
          ? 'Urdu Footnote • Tafseer-e-Sagheer'
          : playbackStage === 'urdu'
            ? 'Urdu Translation • Tafseer-e-Sagheer'
            : 'Mishary Rashid Alafasy',
      album: `${String(currentTrack.albumNumber).padStart(3, '0')} • ${currentTrack.albumName} (${currentTrack.albumEnglishTitle})`,
      artwork: [
        { src: artworkUrl, sizes: '512x512', type: 'image/svg+xml' },
      ],
    });
  }, [currentTrack, playbackStage, useNativeIosAudio]);

  useEffect(() => {
    if (useNativeIosAudio || !('mediaSession' in navigator)) return;

    const setHandler = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch {
        // Unsupported action on this browser
      }
    };

    setHandler('play', () => resumePlayback());
    setHandler('pause', () => pausePlayback());
    setHandler('previoustrack', () => playPrevious());
    setHandler('nexttrack', () => playNext());
    setHandler('seekto', (details) => {
      if (details.seekTime !== undefined) seek(details.seekTime);
    });
    setHandler('seekbackward', (details) => {
      const offset = details.seekOffset || 5;
      const baseTime = pendingSeekRef.current ?? audioRef.current?.currentTime ?? 0;
      seek(baseTime - offset);
    });
    setHandler('seekforward', (details) => {
      const offset = details.seekOffset || 5;
      const baseTime = pendingSeekRef.current ?? audioRef.current?.currentTime ?? 0;
      seek(baseTime + offset);
    });

    return () => {
      setHandler('play', null);
      setHandler('pause', null);
      setHandler('previoustrack', null);
      setHandler('nexttrack', null);
      setHandler('seekto', null);
      setHandler('seekbackward', null);
      setHandler('seekforward', null);
    };
  }, [pausePlayback, playNext, playPrevious, resumePlayback, seek, useNativeIosAudio]);

  useEffect(() => {
    if (useNativeIosAudio || !('mediaSession' in navigator) || !currentTrack) return;
    navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
  }, [currentTrack, isPlaying, useNativeIosAudio]);

  useEffect(() => {
    if (useNativeIosAudio || !currentTrack) return;
    updateMediaPositionState();
  }, [currentTrack, duration, playbackRate, playbackStage, isPlaying, updateMediaPositionState, useNativeIosAudio]);

  // Global keyboard shortcuts for desktop listening
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Never hijack browser/OS shortcuts (Cmd+L, Cmd+M, Cmd/Alt+Arrows, etc.)
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const target = e.target as HTMLElement | null;
      if (target?.closest?.('dialog')) return;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.code === 'Space') {
        if (
          target &&
          (target.tagName === 'BUTTON' ||
            target.tagName === 'A' ||
            target.getAttribute('role') === 'button' ||
            Boolean(target.closest('button, a, [role="button"]')))
        ) {
          return;
        }
        e.preventDefault();
        togglePlay();
      } else if (e.code === 'ArrowRight' && e.shiftKey) {
        e.preventDefault();
        playNext();
      } else if (e.code === 'ArrowLeft' && e.shiftKey) {
        e.preventDefault();
        playPrevious();
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        const baseTime = pendingSeekRef.current ?? audioRef.current?.currentTime ?? 0;
        seek(baseTime + 5);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        const baseTime = pendingSeekRef.current ?? audioRef.current?.currentTime ?? 0;
        seek(baseTime - 5);
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        toggleMute();
      } else if (e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        setLyricsOpen((prev) => !prev);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [playNext, playPrevious, seek, toggleMute, togglePlay]);

  pausePlaybackRef.current = pausePlayback;

  // Heard 80% of the Arabic recitation.
  useEffect(() => {
    if (!storedSettings.autoMarkCompleted || !isPlaying || playbackStage !== 'arabic' || !currentTrack) return;
    if (duration <= 0 || currentTime < duration * 0.8) return;
    // While a skip is loading, the clock still belongs to the previous verse's audio.
    if (!useNativeIosAudio && activeSourceRef.current?.prefetchKey !== getTrackSourceDescriptor(currentTrack, 'arabic').prefetchKey) return;
    markVerses([currentTrack.verseKey], true);
  }, [currentTime, duration, isPlaying, playbackStage, currentTrack, storedSettings.autoMarkCompleted, markVerses, getTrackSourceDescriptor, useNativeIosAudio]);

  // Timed sleep timer. A suspended tab or app catches up as soon as it is visible again.
  useEffect(() => {
    const { endsAt } = sleepTimer;
    if (endsAt === null) return;
    const expire = () => {
      if (Date.now() < endsAt) return;
      // Native already paused at the deadline; pausing again could stop audio the listener restarted.
      if (!useNativeIosAudio) pausePlaybackRef.current();
      setSleepTimer('off');
    };
    const timer = window.setTimeout(expire, Math.max(0, endsAt - Date.now()));
    document.addEventListener('visibilitychange', expire);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', expire);
    };
  }, [sleepTimer, setSleepTimer, useNativeIosAudio]);

  const completedSet = useMemo(() => new Set(completedVerses), [completedVerses]);
  const completedChapterCount = useMemo(
    () => VERSE_COUNTS.filter((total, i) => chapterProgressOf(completedSet, i + 1, total).completed === total).length,
    [completedSet]
  );
  const chapterProgress = useCallback(
    (surah: number, verseCount: number) => chapterProgressOf(completedSet, surah, verseCount),
    [completedSet]
  );
  const toggleVerseCompleted = useCallback(
    (surah: number, ayah: number) => {
      const key = `${surah}:${ayah}`;
      markVerses([key], !completedRef.current.includes(key));
    },
    [markVerses]
  );
  const markChapterCompleted = useCallback(
    (albumSlug: string, totalVerses: number, completed: boolean) => {
      const surah = parseInt(albumSlug, 10);
      markVerses(Array.from({ length: totalVerses }, (_, i) => `${surah}:${i + 1}`), completed);
    },
    [markVerses]
  );
  const resetReadingProgress = useCallback(() => {
    completedRef.current = [];
    setCompletedVerses([]);
    setDailyActivity({});
  }, []);

  const textSize: UserSettings['textSize'] =
    fontScaleIdx === null || fontScaleIdx === 2 ? 'standard' : fontScaleIdx === 3 ? 'large' : 'compact';

  const syncedProfile = useMemo<SyncedProfile>(
    () => ({
      completedVerses,
      dailyActivity,
      favorites: favoriteChapters,
      likedVerses,
      recentChapters,
      lastPlayed,
      verseNotes,
      settings: {
        ...storedSettings,
        defaultTranslationMode: translationMode === 'off' ? 'arabic' : translationMode,
        arabicPlaybackRate,
        urduPlaybackRate,
        textSize,
        theme,
      },
    }),
    [completedVerses, dailyActivity, favoriteChapters, likedVerses, recentChapters, lastPlayed, verseNotes, storedSettings, translationMode, arabicPlaybackRate, urduPlaybackRate, textSize, theme]
  );
  const syncedProfileRef = useRef(syncedProfile);
  syncedProfileRef.current = syncedProfile;

  const updateSettings = useCallback(
    (patch: Partial<UserSettings>) => {
      const now = syncedProfileRef.current.settings;
      const { defaultTranslationMode: mode, arabicPlaybackRate: arabic, urduPlaybackRate: urdu, textSize: size, theme: nextTheme, ...rest } = patch;
      if (Object.keys(rest).length) setStoredSettings((prev) => ({ ...prev, ...rest }));
      if (mode && mode !== now.defaultTranslationMode) setTranslationMode(mode === 'arabic' ? 'off' : mode);
      if (arabic && arabic !== now.arabicPlaybackRate) setArabicPlaybackRate(arabic);
      if (urdu && urdu !== now.urduPlaybackRate) setUrduPlaybackRate(urdu);
      if (size && size !== now.textSize) setFontScaleIdx(TEXT_SIZE_INDEX[size]);
      if (nextTheme) setTheme(nextTheme);
    },
    [setArabicPlaybackRate, setTheme, setTranslationMode, setUrduPlaybackRate]
  );

  const applySyncedProfile = useCallback(
    (next: SyncedProfile) => {
      completedRef.current = next.completedVerses;
      setCompletedVerses(next.completedVerses);
      setDailyActivity(next.dailyActivity);
      setFavoriteChapters(next.favorites);
      setLikedVerses(next.likedVerses);
      setRecentChapters(next.recentChapters);
      setVerseNotes(next.verseNotes);
      updateSettings(next.settings);

      const resume = next.lastPlayed;
      const local = syncedProfileRef.current.lastPlayed;
      if (!resume || (resume.albumSlug === local?.albumSlug && resume.ayah === local.ayah)) return;
      // Never yank playback away from someone who already pressed play.
      if (albumRequestIdRef.current > 0 || isPlayingRef.current) return;
      writeStorage(STORAGE_KEYS.lastPlayed, resume);
      setLastPlayed(resume);
      fetchAlbumManifest(resume.albumSlug)
        .then((manifest) => {
          if (albumRequestIdRef.current > 0) return;
          const restored = buildAlbumQueue(manifest);
          const index = Math.max(0, restored.findIndex((t) => t.ayah === resume.ayah));
          queueRef.current = restored;
          currentIndexRef.current = index;
          setQueue(restored);
          setCurrentIndex(index);
          setCurrentTime(0);
          setDuration(restored[index]?.durationSeconds ?? 0);
          activeSourceRef.current = null;
        })
        .catch(() => {});
    },
    [updateSettings]
  );

  const clearLocalData = useCallback(() => {
    resetReadingProgress();
    setFavoriteChapters([]);
    setLikedVerses([]);
    setRecentChapters([]);
    setLastPlayed(null);
    setVerseNotes({});
    openVerseNote(null);
    try {
      const { completed, activity, favorites, likedVerses: liked, recent, lastPlayed: last, verseNotes: notes } = STORAGE_KEYS;
      for (const key of [completed, activity, favorites, liked, recent, last, notes]) localStorage.removeItem(key);
    } catch {
      // Storage unavailable: nothing was persisted.
    }
  }, [resetReadingProgress]);

  const timeValue = useMemo<PlaybackTimeContextValue>(
    () => ({
      currentTime,
      duration,
      trimStartSec: activeTrim.start,
      trimEndSec: activeTrim.end,
    }),
    [currentTime, duration, activeTrim.start, activeTrim.end]
  );

  const value = useMemo<PlayerContextValue>(
    () => ({
      queue,
      currentIndex,
      currentTrack,
      activeAlbumSlug,
      isPlaying,
      isBuffering,
      volume,
      isMuted,
      arabicPlaybackRate,
      urduPlaybackRate,
      playbackRate,
      shuffle,
      repeatMode,
      translationMode,
      playbackStage,
      audioError,
      clearAudioError,
      isNowPlayingOpen,
      isQueueOpen,
      isLyricsOpen,
      favoriteChapters,
      likedVerses,
      recentChapters,
      setNowPlayingOpen,
      setNowPlayingTab,
      setQueueOpen,
      setLyricsOpen,
      playAlbum,
      playAlbumManifest,
      playQueueIndex,
      togglePlay,
      playNext,
      playPrevious,
      seek,
      setVolume,
      toggleMute,
      setVolumeDragging,
      setArabicPlaybackRate,
      setUrduPlaybackRate,
      setPlaybackRate,
      toggleShuffle,
      cycleRepeatMode,
      setTranslationMode,
      toggleTranslationMode,
      toggleFavoriteChapter,
      isFavoriteChapter,
      toggleLikeVerse,
      isVerseLiked,
      registerCatalogAlbums,
      completedSet,
      completedVerseCount: completedVerses.length,
      completedChapterCount,
      overallPercent: percentOf(completedVerses.length, TOTAL_VERSES),
      todayCompletedCount: dailyActivity[dayKey()] ?? 0,
      currentStreakDays: currentStreak(dailyActivity),
      chapterProgress,
      toggleVerseCompleted,
      markChapterCompleted,
      resetReadingProgress,
      syncedProfile,
      applySyncedProfile,
      updateSettings,
      clearLocalData,
      sleepTimer,
      setSleepTimer,
      fontScaleIdx,
      setFontScaleIdx,
      isProfileOpen,
      setProfileOpen,
      verseNotes,
      saveVerseNote,
      deleteVerseNote,
      noteVerseKey,
      openVerseNote,
    }),
    [
      completedSet,
      completedVerses.length,
      completedChapterCount,
      dailyActivity,
      chapterProgress,
      toggleVerseCompleted,
      markChapterCompleted,
      resetReadingProgress,
      syncedProfile,
      applySyncedProfile,
      updateSettings,
      clearLocalData,
      sleepTimer,
      setSleepTimer,
      fontScaleIdx,
      isProfileOpen,
      verseNotes,
      saveVerseNote,
      deleteVerseNote,
      noteVerseKey,
      queue,
      currentIndex,
      currentTrack,
      activeAlbumSlug,
      isPlaying,
      isBuffering,
      volume,
      isMuted,
      arabicPlaybackRate,
      urduPlaybackRate,
      playbackRate,
      shuffle,
      repeatMode,
      translationMode,
      playbackStage,
      audioError,
      clearAudioError,
      isNowPlayingOpen,
      isQueueOpen,
      isLyricsOpen,
      favoriteChapters,
      likedVerses,
      recentChapters,
      setNowPlayingOpen,
      playAlbum,
      playAlbumManifest,
      playQueueIndex,
      togglePlay,
      playNext,
      playPrevious,
      seek,
      setVolume,
      toggleMute,
      setVolumeDragging,
      setArabicPlaybackRate,
      setUrduPlaybackRate,
      setPlaybackRate,
      toggleShuffle,
      cycleRepeatMode,
      setTranslationMode,
      toggleTranslationMode,
      toggleFavoriteChapter,
      isFavoriteChapter,
      toggleLikeVerse,
      isVerseLiked,
      registerCatalogAlbums,
    ]
  );

  return (
    <PlayerContext.Provider value={value}>
      <NowPlayingTabContext.Provider value={nowPlayingTab}>
        <PlaybackTimeContext.Provider value={timeValue}>
          {children}
        </PlaybackTimeContext.Provider>
      </NowPlayingTabContext.Provider>
    </PlayerContext.Provider>
  );
}

export function usePlayer(): PlayerContextValue {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayer must be used inside PlayerProvider');
  return ctx;
}

export function useNowPlayingTab(): NowPlayingTab {
  return useContext(NowPlayingTabContext);
}

export function usePlaybackTime(): PlaybackTimeContextValue {
  return useContext(PlaybackTimeContext);
}
