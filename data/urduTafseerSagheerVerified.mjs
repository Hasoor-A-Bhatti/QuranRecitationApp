const BASE_PREFIX = 'quran-commentary/tafsir_sagheer/ur/gemini-3.8-flash-tts';
const DEFAULT_VOICE = 'charon';

const VERIFIED_VERSES = Object.freeze({
  1: Object.freeze([1, 2, 4, 5, 6, 7]),
  2: Object.freeze([
    2, 3, 5, 10, 11, 13, 15, 16, 18, 20, 21, 22, 23, 25, 26, 27, 30, 31, 32, 34, 35, 39, 40,
    41, 42,
  ]),
});

const VERIFIED_VERSE_SET = new Map(
  Object.entries(VERIFIED_VERSES).map(([surah, ayahs]) => [Number.parseInt(surah, 10), new Set(ayahs)])
);

export const URDU_TAFSEER_SAGHEER_VERIFIED = Object.freeze({
  basePrefix: BASE_PREFIX,
  preferredVoice: DEFAULT_VOICE,
  verses: VERIFIED_VERSES,
});

export function hasVerifiedUrduTafseerSagheerVerse(surah, ayah) {
  return VERIFIED_VERSE_SET.get(surah)?.has(ayah) ?? false;
}

export function getVerifiedUrduTafseerSagheerObjectKey(surah, ayah, voice = DEFAULT_VOICE) {
  if (!hasVerifiedUrduTafseerSagheerVerse(surah, ayah)) {
    return null;
  }

  const sss = String(surah).padStart(3, '0');
  const vvv = String(ayah).padStart(3, '0');
  return `${BASE_PREFIX}/${voice}/${sss}/${sss}_${vvv}.mp3`;
}
