import { useEffect, useState } from 'react';
import type { FootnoteTimingAnchor, FootnoteTimingData } from './urduKaraoke';

export interface VerseTafsir {
  translation: string;
  footnote?: string;
  footnoteTiming?: FootnoteTimingData;
}

export type ChapterTafsirMap = Record<number, VerseTafsir>;

interface RawTafsirFile {
  surah: number;
  verses: Record<string, { t?: string; f?: string; fd?: unknown; fa?: unknown }>;
}

const chapterCache = new Map<number, ChapterTafsirMap>();
const inFlightCache = new Map<number, Promise<ChapterTafsirMap>>();

function isValidSurah(surah: number): boolean {
  return Number.isInteger(surah) && surah >= 1 && surah <= 114;
}

function parseFootnoteTiming(fd: unknown, fa: unknown): FootnoteTimingData | undefined {
  if (typeof fd !== 'number' || !Number.isFinite(fd) || fd <= 0) return undefined;
  if (!Array.isArray(fa) || fa.length === 0) return undefined;

  const anchors: FootnoteTimingAnchor[] = [];
  let prevWord = -1;
  let prevSec = -1;
  for (let i = 0; i < fa.length; i++) {
    const item = fa[i];
    if (!Array.isArray(item) || item.length !== 2) return undefined;
    const w = item[0];
    const sec = item[1];
    if (
      typeof w !== 'number' ||
      !Number.isInteger(w) ||
      w < 0 ||
      w <= prevWord ||
      typeof sec !== 'number' ||
      !Number.isFinite(sec) ||
      sec < 0 ||
      sec > fd + 0.05 ||
      sec <= prevSec
    ) {
      return undefined;
    }
    anchors.push([w, sec]);
    prevWord = w;
    prevSec = sec;
  }

  return { durationSec: fd, anchors };
}

function parseRawTafsirFile(raw: unknown): ChapterTafsirMap | null {
  if (!raw || typeof raw !== 'object') return null;
  const verses = (raw as RawTafsirFile).verses;
  if (!verses || typeof verses !== 'object') return null;

  const out: ChapterTafsirMap = {};
  for (const [key, value] of Object.entries(verses)) {
    const ayah = Number(key);
    if (!Number.isInteger(ayah) || ayah < 1 || !value || typeof value !== 'object') continue;
    const translation = typeof value.t === 'string' ? value.t : '';
    const footnote = typeof value.f === 'string' && value.f.length > 0 ? value.f : undefined;
    if (translation || footnote) {
      const footnoteTiming = footnote ? parseFootnoteTiming(value.fd, value.fa) : undefined;
      out[ayah] = footnote
        ? footnoteTiming
          ? { translation, footnote, footnoteTiming }
          : { translation, footnote }
        : { translation };
    }
  }
  return out;
}

/** Synchronous cache lookup for instant zero-flicker renders when chapter data is already warm. */
export function getCachedChapterTafsir(surah: number): ChapterTafsirMap | null {
  if (!isValidSurah(surah)) return null;
  return chapterCache.get(surah) ?? null;
}

/** Lazy-fetches and caches `public/data/tafsir/{001..114}.json` with in-flight deduplication. */
export function loadChapterTafsir(surah: number): Promise<ChapterTafsirMap> {
  if (!isValidSurah(surah)) {
    return Promise.resolve({});
  }

  const cached = chapterCache.get(surah);
  if (cached) {
    return Promise.resolve(cached);
  }

  const existing = inFlightCache.get(surah);
  if (existing) {
    return existing;
  }

  const padded = String(surah).padStart(3, '0');
  const promise = fetch(`/data/tafsir/${padded}.json`)
    .then(async (res) => {
      if (!res.ok) {
        throw new Error(`Failed to load tafsir for surah ${surah} (${res.status})`);
      }
      const json: unknown = await res.json();
      const parsed = parseRawTafsirFile(json);
      if (!parsed) {
        throw new Error(`Invalid tafsir payload for surah ${surah}`);
      }
      chapterCache.set(surah, parsed);
      return parsed;
    })
    .finally(() => {
      inFlightCache.delete(surah);
    });

  inFlightCache.set(surah, promise);
  return promise;
}

/** React hook returning the cached or lazy-loaded Tafseer-e-Sagheer map for a surah. */
export function useChapterTafsir(surah: number | null | undefined): ChapterTafsirMap | null {
  const validSurah = typeof surah === 'number' && isValidSurah(surah) ? surah : null;

  const [state, setState] = useState<{ surah: number | null; data: ChapterTafsirMap | null }>(() => ({
    surah: validSurah,
    data: validSurah !== null ? getCachedChapterTafsir(validSurah) : null,
  }));

  useEffect(() => {
    if (validSurah === null) {
      setState((prev) => (prev.surah === null && prev.data === null ? prev : { surah: null, data: null }));
      return;
    }

    const cached = getCachedChapterTafsir(validSurah);
    if (cached) {
      setState((prev) => (prev.surah === validSurah && prev.data === cached ? prev : { surah: validSurah, data: cached }));
      return;
    }

    let cancelled = false;
    loadChapterTafsir(validSurah)
      .then((data) => {
        if (!cancelled) {
          setState({ surah: validSurah, data });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setState((prev) => (prev.surah === validSurah ? prev : { surah: validSurah, data: null }));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [validSurah]);

  if (validSurah === null) return null;
  if (state.surah === validSurah) return state.data;
  return getCachedChapterTafsir(validSurah);
}
