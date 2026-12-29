/**
 * Natural Urdu & Tafseer-e-Sagheer Footnote word-timing karaoke engine.
 *
 * Weights each spoken token by its spoken base-character count (excluding Urdu/Arabic
 * combining diacritics & zero-width marks) plus realistic speech pause weights for
 * Urdu punctuation (`۔`, `،`, `؛`, `؟`, `:`, parentheses) and paragraph breaks.
 *
 * Footnote mode (`kind: 'footnote'`) applies measurement-calibrated Gemini TTS pacing:
 * - Accounts for the spoken "حاشیہ" intro + breath pause (~1.26s) before word 1 starts.
 * - Splits glued Urdu full-stops (`ہے۔جب`) without altering rendered spacing.
 * - Weights slow diacritized Arabic quotations, post-quote breath pauses, Muqatta'at
 *   (`الٓـــمٓـ`), honorific sign glyphs (`ؓ`, `ؑ`, `ؒ`, `ؐ`, `ﷺ`), and spoken Urdu digits.
 * - Applies the measured gentle prosodic tempo ramp across long footnotes.
 */

export type UrduKaraokeKind = 'translation' | 'footnote';

export interface UrduToken {
  text: string;
  /** 1-based spoken word index, or null for standalone punctuation anchored to the previous word */
  wordIdx: number | null;
  /** Anchored spoken word index (used to keep standalone punctuation visually consistent) */
  anchorWordIdx: number;
  paragraphIdx: number;
  /** Suppresses trailing space when a glued punctuation token (e.g. `ہے۔جب`) was split for timing */
  noTrailingSpace?: boolean;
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
  kind: UrduKaraokeKind;
  paragraphs: UrduParagraph[];
  spans: UrduWordSpan[];
  spokenCount: number;
}

// Urdu/Arabic combining diacritics, harakat, superscript alef, Koranic annotation marks
const COMBINING_MARKS_RE = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;
// Vocalization harakat marks used to identify deliberate Quranic Arabic quotations
const HARAKAT_RE = /[\u064B-\u065F\u0670]/g;
const STRONG_ARABIC_MARK_RE = /[\u0651\u0653\u0670]/;
// Tatweel, zero-width joiners/non-joiners, directional formatting marks
const INVISIBLE_MARKS_RE = /[\u0640\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
// Punctuation, quotes, brackets, dashes stripped when counting spoken base letters
const PUNCTUATION_STRIP_RE = /[\s\u060C\u061B\u061F\u06D4.,;:!?()[\]{}«»''""’‘—–\-|]/g;
// Pure punctuation token (e.g. standalone "۔" after closing parenthesis)
const STANDALONE_PUNCT_RE = /^[\s\u060C\u061B\u061F\u06D4.,;:!?()[\]{}«»''""’‘—–\-|]+$/;

const SENTENCE_END_RE = /[\u06D4.!\u061F?][)\]}»'""’‘]*$/;
const CLAUSE_PAUSE_RE = /[\u060C,\u061B;:‘][)\]}»'""’‘]*$/;
const CLOSING_PAREN_RE = /[)\]}»”’]$/;

// Honorific Unicode signs expanded by TTS into multi-word spoken phrases:
// ؐ / ﷺ -> "صلی اللہ علیہ و سلم" (4-5 words), ؑ / ؒ / ؓ -> "علیہ السلام" / "رضی اللہ تعالیٰ عنہ" (2-4 words)
const HONORIFIC_LONG_RE = /[\u0610\uFDFA]/g;
const HONORIFIC_MED_RE = /[\u0611\u0612\u0613]/g;
const SPOKEN_DIGIT_RE = /[\u06F0-\u06F9\u0660-\u06690-9]/g;
// Stretched isolated Quranic letters (Muqatta'at, e.g. الٓـــمٓـ -> "الف لام میم")
const MUQATTAAT_RE = /[\u0653].*[\u0640\u0653]|[\u0640]{2,}/;
// Glued Urdu full-stop missing space (e.g. "ہے۔جب") while preserving digit ranges ("۱۲۔۱۳")
const GLUED_URDU_PERIOD_RE =
  /([^\s\u06F0-\u06F9\u0660-\u06690-9]\u06D4)([^\s\u06F0-\u06F9\u0660-\u06690-9)\]}»''""’‘\u06D4.!\u061F?])/g;

// Calibrated Gemini 3.8 Flash TTS footnote timing constants (measured across 12 live R2 clips)
const FOOTNOTE_INTRO_OFFSET_SEC = 1.26; // Spoken "حاشیہ" (~0.47s) + breath pause (~0.79s)
const FOOTNOTE_INTRO_MAX_FRACTION = 0.28; // Safety cap for ultra-short footnotes
const FOOTNOTE_TEMPO_CURVE = 0.038; // Measured Q1 (0.963x) -> Q4 (1.035x) gentle prosodic ramp
const FOOTNOTE_SENTENCE_PAUSE = 3.5;
const FOOTNOTE_CLAUSE_PAUSE = 1.8;
const FOOTNOTE_CLOSING_PAREN_PAUSE = 0.6;
const FOOTNOTE_PARAGRAPH_PAUSE = 4.5;
const FOOTNOTE_ARABIC_WEIGHT_MULT = 1.35;
const FOOTNOTE_ARABIC_QUOTE_END_PAUSE = 2.5;
const FOOTNOTE_HONORIFIC_MED_WEIGHT = 8.5;
const FOOTNOTE_HONORIFIC_LONG_WEIGHT = 12.0;
const FOOTNOTE_DIGIT_EXTRA_WEIGHT = 2.0;
const FOOTNOTE_MUQATTAAT_EXTRA_WEIGHT = 6.5;

const PARSE_CACHE_LIMIT = 128;
const parseCache = new Map<string, UrduKaraokeDocument>();

function punctuationPauseWeight(token: string, kind: UrduKaraokeKind): number {
  const sentW = kind === 'footnote' ? FOOTNOTE_SENTENCE_PAUSE : 4.2;
  const clauseW = kind === 'footnote' ? FOOTNOTE_CLAUSE_PAUSE : 2.2;
  const parenW = kind === 'footnote' ? FOOTNOTE_CLOSING_PAREN_PAUSE : 0.7;

  let pause = 0;
  if (SENTENCE_END_RE.test(token)) {
    pause += sentW;
  } else if (CLAUSE_PAUSE_RE.test(token)) {
    pause += clauseW;
  }
  if (CLOSING_PAREN_RE.test(token)) {
    pause += parenW;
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

function isVocalizedArabicToken(token: string): boolean {
  const harakatMatches = token.match(HARAKAT_RE);
  const count = harakatMatches ? harakatMatches.length : 0;
  return count >= 2 || (count >= 1 && STRONG_ARABIC_MARK_RE.test(token));
}

function baseWordWeight(token: string, kind: UrduKaraokeKind, isArabic: boolean): number {
  const chars = spokenBaseLength(token);
  let weight = chars === 0 ? 1.2 : Math.max(1.5, chars * 0.85 + 1.15);

  if (kind === 'footnote') {
    if (isArabic) {
      weight *= FOOTNOTE_ARABIC_WEIGHT_MULT;
    }
    if (MUQATTAAT_RE.test(token)) {
      weight += FOOTNOTE_MUQATTAAT_EXTRA_WEIGHT;
    }
    const medHon = token.match(HONORIFIC_MED_RE);
    if (medHon) {
      weight += medHon.length * FOOTNOTE_HONORIFIC_MED_WEIGHT;
    }
    const longHon = token.match(HONORIFIC_LONG_RE);
    if (longHon) {
      weight += longHon.length * FOOTNOTE_HONORIFIC_LONG_WEIGHT;
    }
    const digits = token.match(SPOKEN_DIGIT_RE);
    if (digits) {
      weight += digits.length * FOOTNOTE_DIGIT_EXTRA_WEIGHT;
    }
  }

  return weight;
}

interface RawSplitToken {
  text: string;
  noTrailingSpace: boolean;
}

function tokenizeParagraph(paragraph: string, kind: UrduKaraokeKind): RawSplitToken[] {
  const wsTokens = paragraph.split(/\s+/).filter(Boolean);
  if (kind !== 'footnote') {
    return wsTokens.map((text) => ({ text, noTrailingSpace: false }));
  }

  const out: RawSplitToken[] = [];
  for (const raw of wsTokens) {
    if (!raw.includes('\u06D4')) {
      out.push({ text: raw, noTrailingSpace: false });
      continue;
    }
    const separated = raw.replace(GLUED_URDU_PERIOD_RE, '$1\u0000$2');
    if (!separated.includes('\u0000')) {
      out.push({ text: raw, noTrailingSpace: false });
      continue;
    }
    const parts = separated.split('\u0000').filter(Boolean);
    for (let i = 0; i < parts.length; i++) {
      out.push({ text: parts[i], noTrailingSpace: i < parts.length - 1 });
    }
  }
  return out;
}

/**
 * Tokenizes Urdu translation or multi-paragraph footnote text and precomputes a normalized
 * [0..1] cumulative speech timeline per spoken word. Cached for zero-cost reuse across renders.
 */
export function parseUrduKaraokeDocument(
  rawText: string,
  kind: UrduKaraokeKind = 'translation'
): UrduKaraokeDocument {
  const cacheKey = `${kind}:${rawText}`;
  const cached = parseCache.get(cacheKey);
  if (cached) return cached;

  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) {
    return { kind, paragraphs: [], spans: [], spokenCount: 0 };
  }

  const rawParagraphs = normalized
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const paragraphs: UrduParagraph[] = [];
  const wordWeights: Array<{ wordIdx: number; paragraphIdx: number; weight: number }> = [];
  const arabicFlags: boolean[] = [];
  let spokenCounter = 0;

  for (let pIdx = 0; pIdx < rawParagraphs.length; pIdx++) {
    const rawTokens = tokenizeParagraph(rawParagraphs[pIdx], kind);
    const tokens: UrduToken[] = [];
    let lastWordWeightIdx = -1;

    for (const { text, noTrailingSpace } of rawTokens) {
      if (STANDALONE_PUNCT_RE.test(text)) {
        // Attach standalone punctuation pause to the preceding spoken word
        if (lastWordWeightIdx >= 0) {
          wordWeights[lastWordWeightIdx].weight += punctuationPauseWeight(text, kind);
        }
        tokens.push({
          text,
          wordIdx: null,
          anchorWordIdx: spokenCounter,
          paragraphIdx: pIdx,
          ...(noTrailingSpace ? { noTrailingSpace: true } : {}),
        });
        continue;
      }

      const isArabic = kind === 'footnote' && isVocalizedArabicToken(text);

      // Add natural breath pause at the end of a multi-word Quranic Arabic quotation
      if (
        kind === 'footnote' &&
        lastWordWeightIdx >= 0 &&
        arabicFlags[lastWordWeightIdx] &&
        !isArabic
      ) {
        let arabicRun = 0;
        for (let k = lastWordWeightIdx; k >= 0 && arabicFlags[k]; k--) {
          arabicRun += 1;
        }
        if (arabicRun >= 2) {
          wordWeights[lastWordWeightIdx].weight += FOOTNOTE_ARABIC_QUOTE_END_PAUSE;
        }
      }

      spokenCounter += 1;
      const weight =
        baseWordWeight(text, kind, isArabic) + punctuationPauseWeight(text, kind);
      lastWordWeightIdx = wordWeights.length;
      wordWeights.push({
        wordIdx: spokenCounter,
        paragraphIdx: pIdx,
        weight,
      });
      arabicFlags.push(isArabic);
      tokens.push({
        text,
        wordIdx: spokenCounter,
        anchorWordIdx: spokenCounter,
        paragraphIdx: pIdx,
        ...(noTrailingSpace ? { noTrailingSpace: true } : {}),
      });
    }

    // Add natural narrator breath pause at paragraph boundary (except final paragraph)
    if (pIdx < rawParagraphs.length - 1 && lastWordWeightIdx >= 0) {
      wordWeights[lastWordWeightIdx].weight +=
        kind === 'footnote' ? FOOTNOTE_PARAGRAPH_PAUSE : 6.5;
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
    kind,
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
  parseCache.set(cacheKey, doc);
  return doc;
}

/**
 * Computes normalized [0..1] playback progress across the actual spoken audio window,
 * accounting for footnote head/tail trim boundaries, spoken "حاشیہ" intro, and prosodic tempo.
 */
export function computeSpokenProgress(
  currentTimeSec: number,
  durationSec: number,
  trimStartSec = 0,
  trimEndSec = 0,
  kind: UrduKaraokeKind = 'translation'
): number {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return 0;
  if (!Number.isFinite(currentTimeSec) || currentTimeSec <= 0) return 0;

  const safeStart =
    trimStartSec > 0 ? Math.min(trimStartSec, durationSec * 0.2) : 0;
  const safeEnd =
    trimEndSec > 0
      ? Math.max(safeStart + 0.25, durationSec - Math.min(trimEndSec, durationSec * 0.3))
      : durationSec;

  if (kind === 'footnote') {
    const effectiveStart = Math.max(
      safeStart,
      Math.min(FOOTNOTE_INTRO_OFFSET_SEC, safeEnd * FOOTNOTE_INTRO_MAX_FRACTION)
    );
    const spokenWindow = safeEnd - effectiveStart;
    if (spokenWindow <= 0.05) {
      return Math.max(0, Math.min(1, currentTimeSec / durationSec));
    }

    const elapsed = currentTimeSec - effectiveStart;
    if (elapsed <= 0) return 0;
    const linear = Math.max(0, Math.min(1, elapsed / spokenWindow));
    // Smooth strictly-monotonic tempo ramp matching measured Gemini TTS cadence (slower Q1 -> brisker Q4)
    return Math.max(0, Math.min(1, linear - FOOTNOTE_TEMPO_CURVE * linear * (1 - linear)));
  }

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
  const { spans, spokenCount, kind } = doc;
  if (spokenCount === 0) {
    return { activeWordIdx: 0, activeParagraphIdx: 0, progress: 0 };
  }

  const progress = computeSpokenProgress(
    currentTimeSec,
    durationSec,
    trimStartSec,
    trimEndSec,
    kind
  );

  // Hold before word 1 while footnote narrator announces "حاشیہ" intro (matches Arabic pre-speech state)
  if (kind === 'footnote' && progress <= 0) {
    return { activeWordIdx: 0, activeParagraphIdx: 0, progress: 0 };
  }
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
