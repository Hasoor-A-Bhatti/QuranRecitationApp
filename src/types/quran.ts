export interface ReciterInfo {
  id: string;
  name: string;
  arabicName: string;
  bitrateKbps: number;
  source: string;
}

/** [spokenWordIndex1Based, startMs, endMs] relative to the verse MP3 start */
export type WordSegment = [number, number, number];

export interface AudioItem {
  surah: number;
  ayah: number;
  title: string;
  arabicText: string;
  segments?: WordSegment[];
  filename: string;
  path: string;
  remoteUrl: string;
  sizeBytes: number;
  durationSeconds: number;
  durationFormatted: string;
}

export interface VerseTrack extends AudioItem {
  trackNumber: number;
  verseKey: string;
}

export interface QueueTrack {
  id: string;
  albumSlug: string;
  albumNumber: number;
  albumName: string;
  albumArabicName: string;
  albumEnglishTitle: string;
  surah: number;
  ayah: number;
  trackNumber: number;
  verseKey: string;
  title: string;
  subtitle: string;
  arabicText: string;
  segments?: WordSegment[];
  filename: string;
  path: string;
  remoteUrl: string;
  sizeBytes: number;
  durationSeconds: number;
  durationFormatted: string;
}

export interface AlbumSummary {
  id: string;
  number: number;
  slug: string;
  name: string;
  arabicName: string;
  englishTitle: string;
  revelationType: 'Meccan' | 'Medinan';
  verseCount: number;
  totalDurationSeconds: number;
  totalDurationFormatted: string;
  totalSizeBytes: number;
  manifestPath: string;
  manifestUrl?: string;
}

export interface AlbumManifest extends Omit<AlbumSummary, 'manifestPath' | 'manifestUrl'> {
  reciter: ReciterInfo;
  tracks: VerseTrack[];
}

export interface Catalog {
  title: string;
  reciter: ReciterInfo;
  albumCount: number;
  totalVerses: number;
  totalAudioFiles: number;
  totalDurationSeconds: number;
  totalDurationFormatted: string;
  totalSizeBytes: number;
  albums: AlbumSummary[];
}

export type RepeatMode = 'off' | 'chapter' | 'verse';

export type TranslationMode = 'off' | 'urdu' | 'urdu_footnotes';

export type PlaybackStage = 'arabic' | 'urdu' | 'footnote';

export const PLAYBACK_SPEED_STEPS = [0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5] as const;

export type PlaybackSpeed = (typeof PLAYBACK_SPEED_STEPS)[number];

export const MIN_PLAYBACK_RATE = PLAYBACK_SPEED_STEPS[0];
export const MAX_PLAYBACK_RATE = PLAYBACK_SPEED_STEPS[PLAYBACK_SPEED_STEPS.length - 1];

export interface LikedVerse {
  verseKey: string;
  albumSlug: string;
  albumNumber: number;
  albumName: string;
  albumArabicName: string;
  ayah: number;
  title: string;
  durationFormatted: string;
  likedAt: number;
}

export interface UserSettings {
  dailyGoalVerses: number;
  defaultTranslationMode: 'arabic' | 'urdu' | 'urdu_footnotes';
  arabicPlaybackRate: number;
  urduPlaybackRate: number;
  textSize: 'compact' | 'standard' | 'large';
  theme: 'light' | 'dark';
  autoMarkCompleted: boolean;
  smartResume: boolean;
}

export interface LastPlayed {
  albumSlug: string;
  ayah: number;
  updatedAt: string;
}

export type NoteTag = 'reflection' | 'memorization' | 'tafseer' | 'daily_wird';

export interface VerseNote {
  text: string;
  tag: NoteTag;
  updatedAt: string;
}

export interface SyncedProfile {
  completedVerses: string[];
  dailyActivity: Record<string, number>;
  favorites: string[];
  likedVerses: LikedVerse[];
  recentChapters: string[];
  lastPlayed: LastPlayed | null;
  settings: UserSettings;
  /** Personal study notes keyed by "surah:ayah". */
  verseNotes: Record<string, VerseNote>;
}

/** Minutes, or stop when the current surah ends. */
export type SleepMode = 'off' | 10 | 15 | 30 | 'surah';
