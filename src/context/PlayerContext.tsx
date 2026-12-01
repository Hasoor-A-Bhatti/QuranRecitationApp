import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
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
} from '../types/quran';
import { getMediaArtworkUrl } from '../utils/artwork';
import { resolveAudioUrl, resolveTranslationAudioUrl } from '../utils/format';

const STORAGE_KEYS = {
  favorites: 'qiraah:favoriteChapters:v1',
  likedVerses: 'qiraah:likedVerses:v1',
  recent: 'qiraah:recentChapters:v1',
  prefs: 'qiraah:prefs:v1',
  lastPlayed: 'qiraah:lastPlayed:v1',
} as const;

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

interface StoredLastPlayed {
  albumSlug: string;
  ayah: number;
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

function readLikedVerses(key: string): LikedVerse[] {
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
  nowPlayingTab: NowPlayingTab;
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
}

const PlayerContext = createContext<PlayerContextValue | null>(null);
const PlaybackTimeContext = createContext<PlaybackTimeContextValue>({
  currentTime: 0,
  duration: 0,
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
      translationMode: (safeObj.translationMode === 'off' ? 'off' : 'urdu') as TranslationMode,
    };
  }, []);

  const [queue, setQueue] = useState<QueueTrack[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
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

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const preloadAudioRef = useRef<HTMLAudioElement | null>(null);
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

  // Refs synced with latest state for stable audio event callbacks
  const queueRef = useRef(queue);
  const currentIndexRef = useRef(currentIndex);
  const repeatModeRef = useRef(repeatMode);
  const shuffleRef = useRef(shuffle);
  const arabicPlaybackRateRef = useRef(arabicPlaybackRate);
  const urduPlaybackRateRef = useRef(urduPlaybackRate);
  const translationModeRef = useRef(translationMode);
  const playbackStageRef = useRef(playbackStage);

  queueRef.current = queue;
  currentIndexRef.current = currentIndex;
  repeatModeRef.current = repeatMode;
  shuffleRef.current = shuffle;
  arabicPlaybackRateRef.current = arabicPlaybackRate;
  urduPlaybackRateRef.current = urduPlaybackRate;
  translationModeRef.current = translationMode;
  playbackStageRef.current = playbackStage;

  const playbackRate = playbackStage === 'urdu' ? urduPlaybackRate : arabicPlaybackRate;

  const getActivePlaybackRate = useCallback(
    (stage: PlaybackStage = playbackStageRef.current): number => {
      const rate = stage === 'urdu' ? urduPlaybackRateRef.current : arabicPlaybackRateRef.current;
      return rate > 0 ? rate : 1;
    },
    []
  );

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
      const audio = audioRef.current;
      if (!audio) return;

      const reqId = ++playRequestIdRef.current;
      shouldAutoPlayRef.current = shouldAutoPlay;
      playbackStageRef.current = stage;
      setPlaybackStage(stage);
      setAudioError(null);
      const pendingSeek = pendingSeekRef.current;
      setCurrentTime(pendingSeek !== null ? pendingSeek : 0);
      setDuration(stage === 'arabic' ? track.durationSeconds || 0 : 0);

      const src =
        stage === 'urdu'
          ? resolveTranslationAudioUrl('urdu', track.surah, track.ayah)
          : resolveAudioUrl(track.path, track.remoteUrl, useRemoteFallbackRef.current);
      currentSourceIsRemoteRef.current = stage === 'urdu' ? true : useRemoteFallbackRef.current;

      // Apply defaultPlaybackRate BEFORE setting src so Safari starts at the target speed from frame 1
      const stageRate = getActivePlaybackRate(stage);
      audio.defaultPlaybackRate = stageRate;
      audio.src = src;
      audio.playbackRate = stageRate;

      if (pendingSeekRef.current !== null && audio.readyState >= 1) {
        const maxDur =
          Number.isFinite(audio.duration) && audio.duration > 0
            ? audio.duration
            : stage === 'arabic'
              ? track.durationSeconds || pendingSeekRef.current
              : pendingSeekRef.current;
        const target = Math.max(0, Math.min(pendingSeekRef.current, maxDur));
        pendingSeekRef.current = null;
        try {
          audio.currentTime = target;
          setCurrentTime(target);
        } catch {
          // Defer to loadedmetadata if seek is not ready
          pendingSeekRef.current = target;
        }
      }

      writeStorage(STORAGE_KEYS.lastPlayed, {
        albumSlug: track.albumSlug,
        ayah: track.ayah,
      } satisfies StoredLastPlayed);

      if (shouldAutoPlay) {
        setIsBuffering(true);
        const promise = audio.play();
        if (promise !== undefined) {
          promise
            .then(() => {
              if (playRequestIdRef.current === reqId) {
                const activeRate = getActivePlaybackRate();
                audio.defaultPlaybackRate = activeRate;
                audio.playbackRate = activeRate;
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
    },
    [getActivePlaybackRate, updateMediaPositionState]
  );

  // Debounced preload of the next sequential clip (prevents R2/network bursts on rapid skipping)
  const preloadNextTrack = useCallback(
    (tracks: QueueTrack[], idx: number, stage: PlaybackStage = 'arabic') => {
      if (preloadTimerRef.current !== null) {
        window.clearTimeout(preloadTimerRef.current);
        preloadTimerRef.current = null;
      }
      if (!preloadAudioRef.current) return;
      const current = tracks[idx];
      let nextSrc: string | null = null;

      if (stage === 'arabic' && translationModeRef.current === 'urdu' && current) {
        nextSrc = resolveTranslationAudioUrl('urdu', current.surah, current.ayah);
      } else if (repeatModeRef.current === 'verse' && current) {
        nextSrc = resolveAudioUrl(current.path, current.remoteUrl, useRemoteFallbackRef.current);
      } else if (!shuffleRef.current) {
        let nextIdx = idx + 1;
        if (nextIdx >= tracks.length && repeatModeRef.current === 'chapter' && tracks.length > 0) {
          nextIdx = 0;
        }
        if (nextIdx >= 0 && nextIdx < tracks.length) {
          const nextTrack = tracks[nextIdx];
          nextSrc = resolveAudioUrl(
            nextTrack.path,
            nextTrack.remoteUrl,
            useRemoteFallbackRef.current
          );
        }
      }

      if (!nextSrc) return;
      const targetSrc = nextSrc;
      preloadTimerRef.current = window.setTimeout(() => {
        preloadTimerRef.current = null;
        const preloader = preloadAudioRef.current;
        if (!preloader) return;
        const resolvedHref = new URL(targetSrc, window.location.origin).href;
        if (preloader.src !== resolvedHref) {
          preloader.src = targetSrc;
          preloader.load();
        }
      }, 350);
    },
    []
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
  }, [playAlbum, playQueueIndex]);

  const playPrevious = useCallback(() => {
    const audio = audioRef.current;
    const tracks = queueRef.current;
    const idx = currentIndexRef.current;
    if (tracks.length === 0) return;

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
  }, [loadAndPlayTrack, playQueueIndex, preloadNextTrack, updateMediaPositionState]);

  const resumePlayback = useCallback(() => {
    const audio = audioRef.current;
    const tracks = queueRef.current;
    const idx = currentIndexRef.current;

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
    // Reload cleanly if no src yet or the audio element errored (e.g., transient network drop or expired presigned URL)
    if ((!audio.getAttribute('src') || audio.error) && track) {
      loadAndPlayTrack(track, true, playbackStageRef.current);
      preloadNextTrack(tracks, idx, playbackStageRef.current);
      return;
    }

    if (audio.paused) {
      const reqId = ++playRequestIdRef.current;
      shouldAutoPlayRef.current = true;
      const activeRate = getActivePlaybackRate();
      audio.defaultPlaybackRate = activeRate;
      audio.playbackRate = activeRate;
      const p = audio.play();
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
          }
        });
      }
    }
  }, [getActivePlaybackRate, loadAndPlayTrack, playAlbum, preloadNextTrack]);

  const pausePlayback = useCallback(() => {
    albumRequestIdRef.current += 1;
    shouldAutoPlayRef.current = false;
    const audio = audioRef.current;
    if (audio && !audio.paused) {
      audio.pause();
    }
    setIsPlaying(false);
    setIsBuffering(false);
  }, []);

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    const tracks = queueRef.current;
    const idx = currentIndexRef.current;

    if (!audio) return;
    if (tracks.length === 0 || idx < 0 || audio.paused) {
      resumePlayback();
    } else {
      pausePlayback();
    }
  }, [pausePlayback, resumePlayback]);

  const seek = useCallback(
    (timeSeconds: number) => {
      const audio = audioRef.current;
      if (!audio || !Number.isFinite(timeSeconds)) return;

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
        updateMediaPositionState();
        return;
      }

      pendingSeekRef.current = null;
      audio.currentTime = clamped;
      setCurrentTime(clamped);
      updateMediaPositionState();
    },
    [updateMediaPositionState]
  );

  const setVolume = useCallback((vol: number) => {
    const clamped = normalizeVolume(vol, 0.9);
    setVolumeState(clamped);
    if (clamped > 0) {
      lastNonZeroVolumeRef.current = clamped;
    }
    setIsMuted(clamped === 0);
    if (audioRef.current) {
      audioRef.current.volume = clamped;
      audioRef.current.muted = clamped === 0;
    }
  }, []);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      if (!next && volume === 0) {
        const restored = lastNonZeroVolumeRef.current > 0 ? lastNonZeroVolumeRef.current : 0.8;
        setVolumeState(restored);
        if (audioRef.current) {
          audioRef.current.volume = restored;
          audioRef.current.muted = false;
        }
        return false;
      }
      if (audioRef.current) {
        audioRef.current.muted = next;
      }
      return next;
    });
  }, [volume]);

  const setArabicPlaybackRate = useCallback(
    (rate: number) => {
      const normalized = normalizePlaybackRate(rate, arabicPlaybackRateRef.current);
      arabicPlaybackRateRef.current = normalized;
      setArabicPlaybackRateState(normalized);
      if (playbackStageRef.current === 'arabic') {
        if (audioRef.current) {
          audioRef.current.defaultPlaybackRate = normalized;
          audioRef.current.playbackRate = normalized;
        }
        updateMediaPositionState();
      }
    },
    [updateMediaPositionState]
  );

  const setUrduPlaybackRate = useCallback(
    (rate: number) => {
      const normalized = normalizePlaybackRate(rate, urduPlaybackRateRef.current);
      urduPlaybackRateRef.current = normalized;
      setUrduPlaybackRateState(normalized);
      if (playbackStageRef.current === 'urdu') {
        if (audioRef.current) {
          audioRef.current.defaultPlaybackRate = normalized;
          audioRef.current.playbackRate = normalized;
        }
        updateMediaPositionState();
      }
    },
    [updateMediaPositionState]
  );

  const setPlaybackRate = useCallback(
    (rate: number) => {
      if (playbackStageRef.current === 'urdu') {
        setUrduPlaybackRate(rate);
      } else {
        setArabicPlaybackRate(rate);
      }
    },
    [setArabicPlaybackRate, setUrduPlaybackRate]
  );

  const toggleShuffle = useCallback(() => {
    setShuffle((prev) => !prev);
  }, []);

  const cycleRepeatMode = useCallback(() => {
    setRepeatMode((prev) => (prev === 'off' ? 'chapter' : prev === 'chapter' ? 'verse' : 'off'));
  }, []);

  const setTranslationMode = useCallback(
    (mode: TranslationMode) => {
      translationModeRef.current = mode;
      setTranslationModeState(mode);
      setAudioError(null);

      const tracks = queueRef.current;
      const idx = currentIndexRef.current;
      const active = tracks[idx];
      if (!active) return;

      if (mode === 'off' && playbackStageRef.current === 'urdu') {
        const wasPlaying = Boolean(audioRef.current && !audioRef.current.paused);
        pendingSeekRef.current = null;
        loadAndPlayTrack(active, wasPlaying, 'arabic');
        preloadNextTrack(tracks, idx, 'arabic');
      } else {
        preloadNextTrack(tracks, idx, playbackStageRef.current);
      }
    },
    [loadAndPlayTrack, preloadNextTrack]
  );

  const toggleTranslationMode = useCallback(() => {
    setTranslationMode(translationModeRef.current === 'urdu' ? 'off' : 'urdu');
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

  const isVerseLiked = useCallback(
    (verseKey: string) => likedVerses.some((v) => v.verseKey === verseKey),
    [likedVerses]
  );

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

  // Initialize persistent HTMLAudioElements once
  useEffect(() => {
    const audio = new Audio();
    audio.preload = 'auto';
    audio.volume = initialVolumeRef.current;
    const initialRate = getActivePlaybackRate();
    audio.defaultPlaybackRate = initialRate;
    audio.playbackRate = initialRate;
    audioRef.current = audio;

    const preloader = new Audio();
    preloader.preload = 'auto';
    preloadAudioRef.current = preloader;

    const applyPendingSeek = () => {
      const pending = pendingSeekRef.current;
      if (pending === null) return;
      const maxDur =
        Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : pending;
      const target = Math.max(0, Math.min(pending, maxDur));
      pendingSeekRef.current = null;
      try {
        audio.currentTime = target;
        setCurrentTime(target);
      } catch {
        // Ignore if media element cannot seek yet
      }
      updateMediaPositionStateRef.current();
    };

    const onTimeUpdate = () => {
      setCurrentTime(audio.currentTime);
    };
    const onDurationChange = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
        updateMediaPositionStateRef.current();
      }
    };
    const onLoadedMetadata = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
      }
      applyPendingSeek();
      updateMediaPositionStateRef.current();
    };
    const onWaiting = () => setIsBuffering(true);
    const onCanPlay = () => {
      const activeRate = getActivePlaybackRate();
      audio.defaultPlaybackRate = activeRate;
      audio.playbackRate = activeRate;
      applyPendingSeek();
      setIsBuffering(false);
    };
    const onPlay = () => {
      const activeRate = getActivePlaybackRate();
      audio.defaultPlaybackRate = activeRate;
      audio.playbackRate = activeRate;
      setIsPlaying(true);
      if (audio.readyState >= 3) {
        setIsBuffering(false);
      }
      updateMediaPositionStateRef.current();
    };
    const onPlaying = () => {
      const activeRate = getActivePlaybackRate();
      audio.defaultPlaybackRate = activeRate;
      audio.playbackRate = activeRate;
      setIsPlaying(true);
      setIsBuffering(false);
      updateMediaPositionStateRef.current();
    };
    const onPause = () => {
      setIsPlaying(false);
      updateMediaPositionStateRef.current();
    };

    const onEnded = () => {
      const tracks = queueRef.current;
      const idx = currentIndexRef.current;
      const active = tracks[idx];

      // Immediately play Urdu translation right after Arabic recitation of the same verse
      if (
        playbackStageRef.current === 'arabic' &&
        translationModeRef.current === 'urdu' &&
        active
      ) {
        pendingSeekRef.current = null;
        loadAndPlayTrackRef.current(active, true, 'urdu');
        preloadNextTrackRef.current(tracks, idx, 'urdu');
        return;
      }

      if (repeatModeRef.current === 'verse') {
        pendingSeekRef.current = null;
        if (playbackStageRef.current === 'urdu' && active) {
          loadAndPlayTrackRef.current(active, true, 'arabic');
          preloadNextTrackRef.current(tracks, idx, 'arabic');
          return;
        }
        const activeRate = getActivePlaybackRate('arabic');
        audio.currentTime = 0;
        audio.defaultPlaybackRate = activeRate;
        audio.playbackRate = activeRate;
        void audio.play().catch(() => {});
        return;
      }

      playNextRef.current();
    };

    const onError = () => {
      // Ignore synthetic error events emitted when clearing audio.src = ''
      if (!audio.getAttribute('src')) return;

      const tracks = queueRef.current;
      const idx = currentIndexRef.current;
      const active = tracks[idx];

      // If Urdu translation audio failed to load, do NOT fall back to EveryAyah Arabic CDN
      if (playbackStageRef.current === 'urdu') {
        setIsPlaying(false);
        setIsBuffering(false);
        setAudioError(
          'Unable to load Urdu translation audio. Check your connection or server R2 configuration.'
        );
        return;
      }

      // Seamless automatic fallback to EveryAyah CDN if local /audio/ isn't bundled on a static deploy
      if (active && !currentSourceIsRemoteRef.current && active.remoteUrl) {
        useRemoteFallbackRef.current = true;
        currentSourceIsRemoteRef.current = true;
        const arabicRate = getActivePlaybackRate('arabic');
        audio.defaultPlaybackRate = arabicRate;
        audio.src = active.remoteUrl;
        audio.playbackRate = arabicRate;
        preloadNextTrackRef.current(tracks, idx, 'arabic');
        if (shouldAutoPlayRef.current) {
          void audio.play().catch(() => {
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

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('durationchange', onDurationChange);
    audio.addEventListener('loadedmetadata', onLoadedMetadata);
    audio.addEventListener('waiting', onWaiting);
    audio.addEventListener('canplay', onCanPlay);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('playing', onPlaying);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);

    return () => {
      if (preloadTimerRef.current !== null) {
        window.clearTimeout(preloadTimerRef.current);
        preloadTimerRef.current = null;
      }
      audio.pause();
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('durationchange', onDurationChange);
      audio.removeEventListener('loadedmetadata', onLoadedMetadata);
      audio.removeEventListener('waiting', onWaiting);
      audio.removeEventListener('canplay', onCanPlay);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('playing', onPlaying);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
      audio.removeAttribute('src');
      audio.load();
      if (preloadAudioRef.current) {
        preloadAudioRef.current.pause();
        preloadAudioRef.current.removeAttribute('src');
        preloadAudioRef.current.load();
      }
    };
  }, [getActivePlaybackRate]);

  // High-frequency ~30fps time sync while playing for crisp millisecond word highlighting
  useEffect(() => {
    if (!isPlaying) return;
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
  }, [isPlaying]);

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

  // Native OS / Mobile Lock Screen Media Session API integration
  useEffect(() => {
    if (!('mediaSession' in navigator) || !currentTrack) return;

    const artworkUrl = getMediaArtworkUrl(
      currentTrack.albumNumber,
      currentTrack.albumName,
      currentTrack.albumArabicName
    );

    navigator.mediaSession.metadata = new MediaMetadata({
      title:
        playbackStage === 'urdu'
          ? `${currentTrack.albumName} — ${currentTrack.title} (Urdu)`
          : `${currentTrack.albumName} — ${currentTrack.title}`,
      artist:
        playbackStage === 'urdu'
          ? 'Urdu Translation • Tafseer-e-Sagheer'
          : 'Mishary Rashid Alafasy',
      album: `${String(currentTrack.albumNumber).padStart(3, '0')} • ${currentTrack.albumName} (${currentTrack.albumEnglishTitle})`,
      artwork: [
        { src: artworkUrl, sizes: '512x512', type: 'image/svg+xml' },
      ],
    });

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
  }, [currentTrack, pausePlayback, playbackStage, playNext, playPrevious, resumePlayback, seek]);

  useEffect(() => {
    if (!('mediaSession' in navigator) || !currentTrack) return;
    navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
  }, [currentTrack, isPlaying]);

  useEffect(() => {
    if (!currentTrack) return;
    updateMediaPositionState();
  }, [currentTrack, duration, playbackRate, playbackStage, isPlaying, updateMediaPositionState]);

  // Global keyboard shortcuts for desktop listening
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Never hijack browser/OS shortcuts (Cmd+L, Cmd+M, Cmd/Alt+Arrows, etc.)
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const target = e.target as HTMLElement | null;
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

  const timeValue = useMemo<PlaybackTimeContextValue>(
    () => ({ currentTime, duration }),
    [currentTime, duration]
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
      nowPlayingTab,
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
    }),
    [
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
      nowPlayingTab,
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
      <PlaybackTimeContext.Provider value={timeValue}>
        {children}
      </PlaybackTimeContext.Provider>
    </PlayerContext.Provider>
  );
}

export function usePlayer(): PlayerContextValue {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayer must be used inside PlayerProvider');
  return ctx;
}

export function usePlaybackTime(): PlaybackTimeContextValue {
  return useContext(PlaybackTimeContext);
}
