/** Pure Quran-progress and profile-merge helpers (no React, no storage). */
import type { NoteTag, VerseNote } from '../types/quran';

export const TOTAL_VERSES = 6348;
export const TOTAL_CHAPTERS = 114;
/** Verses per chapter album (index 0 = surah 1), matching public/data/albums/*.json. */
export const VERSE_COUNTS = [
  7, 287, 201, 177, 121, 166, 207, 76, 129, 110, 124, 112, 44, 53, 100, 129, 112, 111, 99, 136, 113, 79, 119, 65, 78,
  228, 94, 89, 70, 61, 35, 31, 74, 55, 46, 84, 183, 89, 76, 86, 55, 54, 90, 60, 38, 36, 39, 30, 19, 46, 61, 50, 63, 56,
  79, 97, 30, 23, 25, 14, 15, 12, 12, 19, 13, 13, 31, 53, 53, 45, 29, 29, 21, 57, 41, 32, 51, 41, 47, 43, 30, 20, 37,
  26, 23, 18, 20, 27, 31, 21, 16, 22, 12, 9, 9, 20, 6, 9, 9, 12, 12, 9, 4, 10, 6, 5, 8, 4, 7, 4, 6, 5, 6, 7,
];

export type DailyActivity = Record<string, number>;

export function isVerseKey(value: unknown): value is string {
  if (typeof value !== 'string' || !/^[1-9]\d{0,2}:[1-9]\d{0,2}$/.test(value)) return false;
  const [surah, ayah] = value.split(':').map(Number);
  return ayah <= (VERSE_COUNTS[surah - 1] ?? 0);
}

/** One decimal, floored, so 100 only ever means every verse. */
export function percentOf(done: number, total: number): number {
  return total > 0 ? Math.floor((Math.min(done, total) / total) * 1000) / 10 : 0;
}

export function formatPercent(percent: number): string {
  return percent >= 100 ? '100%' : `${percent.toFixed(1)}%`;
}

/** Local calendar day, not UTC: a streak follows the listener's midnight. */
export function dayKey(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Consecutive active days ending today, or yesterday while today can still extend it. */
export function currentStreak(activity: DailyActivity, now = new Date()): number {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  if (!activity[dayKey(day)]) day.setDate(day.getDate() - 1);
  let streak = 0;
  while (activity[dayKey(day)] > 0) {
    streak += 1;
    day.setDate(day.getDate() - 1);
  }
  return streak;
}

export function chapterProgressOf(completed: ReadonlySet<string>, surah: number, total: number) {
  let done = 0;
  for (let ayah = 1; ayah <= total; ayah += 1) if (completed.has(`${surah}:${ayah}`)) done += 1;
  return { completed: done, total, percent: percentOf(done, total) };
}

/**
 * Three-way set merge. `base` is what both sides last agreed on, so something missing from either
 * side but present in base was deleted there; everything else is a union.
 */
export function mergeList<T>(base: T[], local: T[], cloud: T[], keyOf: (item: T) => string): T[] {
  const baseKeys = new Set(base.map(keyOf));
  const localKeys = new Set(local.map(keyOf));
  const cloudKeys = new Set(cloud.map(keyOf));
  const out = new Map<string, T>();
  for (const item of [...local, ...cloud]) {
    const key = keyOf(item);
    if (baseKeys.has(key) && !(localKeys.has(key) && cloudKeys.has(key))) continue;
    if (!out.has(key)) out.set(key, item);
  }
  return [...out.values()];
}

/** A side that changed since base wins; if both changed, keep the higher count. */
export function mergeActivity(base: DailyActivity, local: DailyActivity, cloud: DailyActivity): DailyActivity {
  const out: DailyActivity = {};
  for (const date of new Set([...Object.keys(local), ...Object.keys(cloud)])) {
    const b = base[date];
    const l = local[date];
    const c = cloud[date];
    const value = b === undefined || (l !== b && c !== b) ? Math.max(l ?? 0, c ?? 0) : l !== b ? l : c;
    if (value) out[date] = value;
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [z]) => a.localeCompare(z)).slice(-400));
}

export const MAX_NOTES = 500;
export const MAX_NOTE_LENGTH = 2000;
export const NOTE_TAGS: { value: NoteTag; label: string }[] = [
  { value: 'reflection', label: 'Reflection' },
  { value: 'memorization', label: 'Memorization' },
  { value: 'tafseer', label: 'Tafseer Study' },
  { value: 'daily_wird', label: 'Daily Wird' },
];
export type VerseNotes = Record<string, VerseNote>;

/** Keeps only notes the server accepts (one bad entry would reject the whole write), newest first. */
export function sanitizeNotes(input: unknown): VerseNotes {
  if (!input || typeof input !== 'object') return {};
  const valid = Object.entries(input as Record<string, Partial<VerseNote> | null>).flatMap(([key, note]) => {
    const text = typeof note?.text === 'string' ? note.text.slice(0, MAX_NOTE_LENGTH) : '';
    if (!isVerseKey(key) || !text.trim() || !NOTE_TAGS.some((t) => t.value === note?.tag)) return [];
    const updatedAt = Date.parse(note!.updatedAt ?? '') ? note!.updatedAt! : new Date(0).toISOString();
    return [[key, { text, tag: note!.tag!, updatedAt }] as const];
  });
  return Object.fromEntries(valid.sort(([, a], [, b]) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, MAX_NOTES));
}

/** Three-way merge: newest edit wins; a delete wins only over a side that has not edited since `base`. */
export function mergeNotes(base: VerseNotes, local: VerseNotes, cloud: VerseNotes): VerseNotes {
  const out: VerseNotes = {};
  for (const key of new Set([...Object.keys(local), ...Object.keys(cloud)])) {
    const [b, l, c] = [base[key], local[key], cloud[key]];
    if (l && c) out[key] = Date.parse(c.updatedAt) > Date.parse(l.updatedAt) ? c : l;
    else if (!b || (l ?? c).updatedAt !== b.updatedAt) out[key] = l ?? c;
  }
  return out;
}
