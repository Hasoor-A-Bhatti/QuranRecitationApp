/**
 * Natural Urdu & Tafseer-e-Sagheer Footnote word-timing karaoke engine.
 *
 * Weights each spoken token by its spoken base-character count (excluding Urdu/Arabic
 * combining diacritics & zero-width marks) plus realistic speech pause weights for
 * Urdu punctuation (`۔`, `،`, `؛`, `؟`, `:`, parentheses) and paragraph breaks.
 */

export interface UrduToken {
  text: string;
  /** 1-based spoken word index, or null for standalone punctuation anchored to the previous word */
  wordIdx: number | null;
  /** Anchored spoken word index (used to keep standalone punctuation visually consistent) */
  anchorWordIdx: number;
  paragraphIdx: number;
}

export interface UrduParagraph {
  index: number;
  tokens: UrduToken[];
}

export interface UrduWordSpan {
  wordIdx: number;
  paragraphIdx: number;
  startRatio: number;
  endRatio: number;
}

export interface UrduKaraokeDocument {
  paragraphs: UrduParagraph[];
  spans: UrduWordSpan[];
  spokenCount: number;
}

// Urdu/Arabic combining diacritics, harakat, superscipt alef, Koranic annotation marks
const COMBINING_MARKS_RE = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;
// Tatweel, zero-width joiners/non-joiners, directional formatting marks
const INVISIBLE_MARKS_RE = /[\u0640\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
// Punctuation, quotes, brackets, dashes stripped when counting spoken base letters
const PUNCTUATION_STRIP_RE = /[\s\u060C\u061B\u061F\u06D4.,;:!?()[\]{}«»''""’‘—–\-|]/g;
// Pure punctuation token (e.g. standalone "۔" after closing parenthesis)
const STANDALONE_PUNCT_RE = /^[\s\u060C\u061B\u061F\u06D4.,;:!?()[\]{}«»''""’‘—–\-|]+$/;

const SENTENCE_END_RE = /[\u06D4.!\u061F?][)\]}»'""’‘]*$/;
const CLAUSE_PAUSE_RE = /[\u060C,\u061B;:‘][)\]}»'""’‘]*$/;
const CLOSING_PAREN_RE = /[)\]}»”’]$/;

const PARSE_CACHE_LIMIT = 128;
const parseCache = new Map<string, UrduKaraokeDocument>();

function punctuationPauseWeight(token: string): number {
  let pause = 0;
  if (SENTENCE_END_RE.test(token)) {
    pause += 4.2;
  } else if (CLAUSE_PAUSE_RE.test(token)) {
    pause += 2.2;
  }
  if (CLOSING_PAREN_RE.test(token)) {
    pause += 0.7;
  }
  return pause;
}

function spokenBaseLength(token: string): number {
  const stripped = token
    .replace(COMBINING_MARKS_RE, '')
    .replace(INVISIBLE_MARKS_RE, '')
    .replace(PUNCTUATION_STRIP_RE, '');
  return stripped.length;
}

function baseWordWeight(token: string): number {
  const chars = spokenBaseLength(token);
  if (chars === 0) return 1.2;
  // Smooth sublinear-floor weighting: short function words (کا، ہے، اور) keep realistic beat duration
  return Math.max(1.5, chars * 0.85 + 1.15);
}

/**
 * Tokenizes Urdu translation or multi-paragraph footnote text and precomputes a normalized
 * [0..1] cumulative speech timeline per spoken word. Cached for zero-cost reuse across renders.
 */
export function parseUrduKaraokeDocument(rawText: string): UrduKaraokeDocument {
  const cached = parseCache.get(rawText);
  if (cached) return cached;

  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) {
    return { paragraphs: [], spans: [], spokenCount: 0 };
  }

  const rawParagraphs = normalized
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const paragraphs: UrduParagraph[] = [];
  const wordWeights: Array<{ wordIdx: number; paragraphIdx: number; weight: number }> = [];
  let spokenCounter = 0;

  for (let pIdx = 0; pIdx < rawParagraphs.length; pIdx++) {
    const rawTokens = rawParagraphs[pIdx].split(/\s+/).filter(Boolean);
    const tokens: UrduToken[] = [];
    let lastWordWeightIdx = -1;

    for (const text of rawTokens) {
      if (STANDALONE_PUNCT_RE.test(text)) {
        // Attach standalone punctuation pause to the preceding spoken word
        if (lastWordWeightIdx >= 0) {
          wordWeights[lastWordWeightIdx].weight += punctuationPauseWeight(text);
        }
        tokens.push({
          text,
          wordIdx: null,
          anchorWordIdx: spokenCounter,
          paragraphIdx: pIdx,
        });
        continue;
      }

      spokenCounter += 1;
      const weight = baseWordWeight(text) + punctuationPauseWeight(text);
      lastWordWeightIdx = wordWeights.length;
      wordWeights.push({
        wordIdx: spokenCounter,
        paragraphIdx: pIdx,
        weight,
      });
      tokens.push({
        text,
        wordIdx: spokenCounter,
        anchorWordIdx: spokenCounter,
        paragraphIdx: pIdx,
      });
    }

    // Add natural narrator breath pause at paragraph boundary (except final paragraph)
    if (pIdx < rawParagraphs.length - 1 && lastWordWeightIdx >= 0) {
      wordWeights[lastWordWeightIdx].weight += 6.5;
    }

    if (tokens.length > 0) {
      paragraphs.push({ index: pIdx, tokens });
    }
  }

  const totalWeight = wordWeights.reduce((sum, item) => sum + item.weight, 0);
  const spans: UrduWordSpan[] = [];
  let acc = 0;

  for (const item of wordWeights) {
    const startRatio = totalWeight > 0 ? acc / totalWeight : 0;
    acc += item.weight;
    const endRatio = totalWeight > 0 ? acc / totalWeight : 1;
    spans.push({
      wordIdx: item.wordIdx,
      paragraphIdx: item.paragraphIdx,
      startRatio,
      endRatio,
    });
  }

  const doc: UrduKaraokeDocument = {
    paragraphs,
    spans,
    spokenCount: spokenCounter,
  };

  if (parseCache.size >= PARSE_CACHE_LIMIT) {
    const oldestKey = parseCache.keys().next().value;
    if (oldestKey !== undefined) {
      parseCache.delete(oldestKey);
    }
  }
  parseCache.set(rawText, doc);
  return doc;
}

/**
 * Computes normalized [0..1] playback progress across the actual spoken audio window,
 * accounting for footnote head/tail trim boundaries when present.
 */
export function computeSpokenProgress(
  currentTimeSec: number,
  durationSec: number,
  trimStartSec = 0,
  trimEndSec = 0
): number {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return 0;
  if (!Number.isFinite(currentTimeSec) || currentTimeSec <= 0) return 0;

  const safeStart =
    trimStartSec > 0 ? Math.min(trimStartSec, durationSec * 0.2) : 0;
  const safeEnd =
    trimEndSec > 0
      ? Math.max(safeStart + 0.25, durationSec - Math.min(trimEndSec, durationSec * 0.3))
      : durationSec;

  const spokenWindow = safeEnd - safeStart;
  if (spokenWindow <= 0.05) {
    return Math.max(0, Math.min(1, currentTimeSec / durationSec));
  }

  // Slight ~45ms lead-in matching Arabic live sync so highlights feel locked to voice onset
  const elapsed = currentTimeSec - safeStart + 0.045;
  if (elapsed <= 0) return 0;
  return Math.max(0, Math.min(1, elapsed / spokenWindow));
}

/**
 * Resolves the 1-based active spoken word index in O(log N) via binary search.
 * Returns 0 before speech begins, 1..spokenCount while speaking, and spokenCount + 1 when finished.
 */
export function resolveActiveUrduWord(
  doc: UrduKaraokeDocument,
  currentTimeSec: number,
  durationSec: number,
  trimStartSec = 0,
  trimEndSec = 0
): { activeWordIdx: number; activeParagraphIdx: number; progress: number } {
  const { spans, spokenCount } = doc;
  if (spokenCount === 0) {
    return { activeWordIdx: 0, activeParagraphIdx: 0, progress: 0 };
  }

  const progress = computeSpokenProgress(currentTimeSec, durationSec, trimStartSec, trimEndSec);
  if (currentTimeSec <= 0.01 && progress <= 0.015) {
    return { activeWordIdx: 0, activeParagraphIdx: 0, progress: 0 };
  }
  if (progress >= 0.996) {
    const last = spans[spans.length - 1];
    return {
      activeWordIdx: spokenCount + 1,
      activeParagraphIdx: last.paragraphIdx,
      progress: 1,
    };
  }

  let lo = 0;
  let hi = spans.length - 1;
  let found = spans.length - 1;

  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (progress < spans[mid].endRatio) {
      found = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }

  const span = spans[found];
  return {
    activeWordIdx: span.wordIdx,
    activeParagraphIdx: span.paragraphIdx,
    progress,
  };
}
