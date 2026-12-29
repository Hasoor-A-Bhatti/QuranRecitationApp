#!/usr/bin/env python3
"""
Precision Audio-Anchored Footnote Karaoke Alignment (MLS-077).

Aligns all live Tafseer-e-Sagheer footnote audio files served by `/api/r2-audio?edition=footnote`
(MP3 for 1:1..2:42, cleaned double-RIFF/C2PA-stripped WAV for 2:47..3:35) using a hybrid:
  1. 10ms RMS waveform VAD (intro "حاشیہ" offset + exact silence valleys)
  2. Silence-valley-chunked mlx-whisper (`mlx-community/whisper-large-v3-turbo`, Urdu + Arabic)
  3. Banded monotone DP word alignment (1:1, 2:1, 1:2) to the exact `urduKaraoke.ts` token stream
  4. 10ms RMS silence-valley onset/offset snapping (eliminates Whisper's pause-swallowing bias)
  5. Adaptive RDP anchor selection with mandatory silence-hold boundary pairs

Writes compact, strictly monotonic `fd` (reference duration, 2dp) and `fa` (`[[wordIdx, startSec], ...]`,
0-based word index) directly into `public/data/tafsir/{001,002,003}.json`.
"""

from __future__ import annotations

import argparse
import datetime
import hashlib
import hmac
import json
import math
import os
import re
import struct
import subprocess
import sys
import time
import urllib.parse
import urllib.request
import wave
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

import numpy as np
from scipy.signal import resample_poly

REPO_ROOT = Path(__file__).resolve().parent.parent
TAFSIR_DIR = REPO_ROOT / "public" / "data" / "tafsir"
DEFAULT_WORK_DIR = Path("/tmp/mls077_align")
DEFAULT_WHISPER_REPO = "mlx-community/whisper-large-v3-turbo"
R2_FOOTNOTE_PREFIX = "quran-commentary/tafsir_sagheer/ur/gemini-3.8-flash-tts/charon/"

# ---------------------------------------------------------------------------
# 1. Exact bit-for-bit mirror of src/utils/urduKaraoke.ts tokenizer & weights
# ---------------------------------------------------------------------------
COMBINING_MARKS_RE = re.compile(r"[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]")
HARAKAT_RE = re.compile(r"[\u064B-\u065F\u0670]")
STRONG_ARABIC_MARK_RE = re.compile(r"[\u0651\u0653\u0670]")
INVISIBLE_MARKS_RE = re.compile(r"[\u0640\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]")
PUNCTUATION_STRIP_RE = re.compile(r"[\s\u060C\u061B\u061F\u06D4.,;:!?()[\]{}«»''\"\"’‘—–\-|]")
STANDALONE_PUNCT_RE = re.compile(r"^[\s\u060C\u061B\u061F\u06D4.,;:!?()[\]{}«»''\"\"’‘—–\-|]+$")
SENTENCE_END_RE = re.compile(r"[\u06D4.!\u061F?][)\]}»'\"\"’‘]*$")
CLAUSE_PAUSE_RE = re.compile(r"[\u060C,\u061B;:‘][)\]}»'\"\"’‘]*$")
CLOSING_PAREN_RE = re.compile(r"[)\]}»”’]$")
HONORIFIC_LONG_RE = re.compile(r"[\u0610\uFDFA]")
HONORIFIC_MED_RE = re.compile(r"[\u0611\u0612\u0613]")
SPOKEN_DIGIT_RE = re.compile(r"[\u06F0-\u06F9\u0660-\u06690-9]")
MUQATTAAT_RE = re.compile(r"[\u0653].*[\u0640\u0653]|[\u0640]{2,}")
GLUED_URDU_PERIOD_RE = re.compile(
    r"([^\s\u06F0-\u06F9\u0660-\u06690-9]\u06D4)([^\s\u06F0-\u06F9\u0660-\u06690-9)\]}»''\"\"’‘\u06D4.!\u061F?])"
)


def _punct_pause(tok: str) -> float:
    pause = 0.0
    if SENTENCE_END_RE.search(tok):
        pause += 3.5
    elif CLAUSE_PAUSE_RE.search(tok):
        pause += 1.8
    if CLOSING_PAREN_RE.search(tok):
        pause += 0.6
    return pause


def parse_footnote_words(raw_text: str) -> List[Dict[str, Any]]:
    normalized = raw_text.replace("\r\n", "\n").replace("\r", "\n").strip()
    if not normalized:
        return []
    raw_paras = [p.strip() for p in re.split(r"\n+", normalized) if p.strip()]
    words: List[Dict[str, Any]] = []
    arabic_flags: List[bool] = []

    for p_idx, para in enumerate(raw_paras):
        ws_tokens = [t for t in re.split(r"\s+", para) if t]
        raw_tokens: List[str] = []
        for raw in ws_tokens:
            if "\u06D4" not in raw:
                raw_tokens.append(raw)
                continue
            sep = GLUED_URDU_PERIOD_RE.sub(r"\1\0\2", raw)
            if "\0" not in sep:
                raw_tokens.append(raw)
            else:
                raw_tokens.extend(p for p in sep.split("\0") if p)

        last_w = -1
        for tok in raw_tokens:
            if STANDALONE_PUNCT_RE.match(tok):
                if last_w >= 0:
                    words[last_w]["weight"] += _punct_pause(tok)
                    if SENTENCE_END_RE.search(tok):
                        words[last_w]["is_sent_end"] = True
                    elif CLAUSE_PAUSE_RE.search(tok):
                        words[last_w]["is_clause_end"] = True
                continue

            hc = len(HARAKAT_RE.findall(tok))
            is_ar = hc >= 2 or (hc >= 1 and bool(STRONG_ARABIC_MARK_RE.search(tok)))

            if last_w >= 0 and arabic_flags[last_w] and not is_ar:
                run = 0
                k = last_w
                while k >= 0 and arabic_flags[k]:
                    run += 1
                    k -= 1
                if run >= 2:
                    words[last_w]["weight"] += 2.5
                    words[last_w]["is_quote_end"] = True

            stripped = PUNCTUATION_STRIP_RE.sub(
                "", INVISIBLE_MARKS_RE.sub("", COMBINING_MARKS_RE.sub("", tok))
            )
            chars = len(stripped)
            bw = 1.2 if chars == 0 else max(1.5, chars * 0.85 + 1.15)
            if is_ar:
                bw *= 1.35
            if MUQATTAAT_RE.search(tok):
                bw += 6.5
            bw += len(HONORIFIC_MED_RE.findall(tok)) * 8.5
            bw += len(HONORIFIC_LONG_RE.findall(tok)) * 12.0
            bw += len(SPOKEN_DIGIT_RE.findall(tok)) * 2.0

            pw = _punct_pause(tok)
            last_w = len(words)
            words.append(
                {
                    "idx": last_w,
                    "text": tok,
                    "para": p_idx,
                    "weight": bw + pw,
                    "base_weight": bw,
                    "is_arabic": is_ar,
                    "is_sent_end": bool(SENTENCE_END_RE.search(tok)),
                    "is_clause_end": bool(CLAUSE_PAUSE_RE.search(tok)),
                    "is_para_end": False,
                    "is_quote_end": False,
                }
            )
            arabic_flags.append(is_ar)

        if p_idx < len(raw_paras) - 1 and last_w >= 0:
            words[last_w]["weight"] += 4.5
            words[last_w]["is_para_end"] = True

    total_w = sum(w["weight"] for w in words)
    acc = 0.0
    for w in words:
        w["start_ratio"] = acc / total_w if total_w > 0 else 0.0
        acc += w["weight"]
        w["end_ratio"] = acc / total_w if total_w > 0 else 1.0
    return words


# ---------------------------------------------------------------------------
# 2. R2 Audio Listing & Download (exact /api/r2-audio precedence: mp3 > wav)
# ---------------------------------------------------------------------------
def download_all_r2_footnotes(audio_dir: Path) -> List[Path]:
    sys.path.insert(0, str(REPO_ROOT / "scripts"))
    from inspect_r2 import list_objects_v2, load_env_local, sign

    env = load_env_local()
    items: List[Tuple[str, int]] = []
    tok: Optional[str] = None
    while True:
        batch, _, tok = list_objects_v2(
            env["R2_ENDPOINT"],
            env.get("R2_REGION", "auto"),
            env["R2_BUCKET"],
            env["R2_ACCESS_KEY_ID"],
            env["R2_SECRET_ACCESS_KEY"],
            tok,
            R2_FOOTNOTE_PREFIX,
        )
        items.extend(batch)
        if not tok:
            break

    by_key: Dict[Tuple[int, int], Dict[str, str]] = {}
    for k, _ in items:
        m = re.search(r"/(\d{3})/(\d{3})_(\d{3})\.(mp3|wav)$", k)
        if m:
            by_key.setdefault((int(m.group(2)), int(m.group(3))), {})[m.group(4)] = k

    targets: List[Tuple[int, int, str, str]] = []
    for (s, a), exts in sorted(by_key.items()):
        if "mp3" in exts:
            targets.append((s, a, "mp3", exts["mp3"]))
        else:
            targets.append((s, a, "wav", exts["wav"]))

    audio_dir.mkdir(parents=True, exist_ok=True)

    def _download(item: Tuple[int, int, str, str]) -> Path:
        s, a, ext, key = item
        dest = audio_dir / f"{s:03d}_{a:03d}.{ext}"
        if dest.exists() and dest.stat().st_size > 0:
            return dest
        endpoint = env["R2_ENDPOINT"].rstrip("/")
        region = env.get("R2_REGION", "auto")
        bucket = env["R2_BUCKET"]
        ak = env["R2_ACCESS_KEY_ID"]
        sk = env["R2_SECRET_ACCESS_KEY"]
        parsed = urllib.parse.urlparse(endpoint)
        host = parsed.netloc
        enc_key = "/".join(urllib.parse.quote(seg, safe="") for seg in key.split("/"))
        uri = f"/{bucket}/{enc_key}"
        now = datetime.datetime.now(datetime.timezone.utc)
        amz_date = now.strftime("%Y%m%dT%H%M%SZ")
        date_stamp = now.strftime("%Y%m%d")
        ph = hashlib.sha256(b"").hexdigest()
        ch = f"host:{host}\nx-amz-content-sha256:{ph}\nx-amz-date:{amz_date}\n"
        sh = "host;x-amz-content-sha256;x-amz-date"
        cr = "\n".join(["GET", uri, "", ch, sh, ph])
        scope = f"{date_stamp}/{region}/s3/aws4_request"
        sts = "\n".join(
            ["AWS4-HMAC-SHA256", amz_date, scope, hashlib.sha256(cr.encode()).hexdigest()]
        )
        k_sig = sign(("AWS4" + sk).encode(), date_stamp)
        k_sig = sign(k_sig, region)
        k_sig = sign(k_sig, "s3")
        k_sig = sign(k_sig, "aws4_request")
        sig = hmac.new(k_sig, sts.encode(), hashlib.sha256).hexdigest()
        auth = f"AWS4-HMAC-SHA256 Credential={ak}/{scope}, SignedHeaders={sh}, Signature={sig}"
        req = urllib.request.Request(
            f"{endpoint}{uri}",
            headers={
                "Host": host,
                "x-amz-date": amz_date,
                "x-amz-content-sha256": ph,
                "Authorization": auth,
            },
        )
        with urllib.request.urlopen(req, timeout=60) as resp:
            dest.write_bytes(resp.read())
        return dest

    paths: List[Path] = []
    with ThreadPoolExecutor(max_workers=8) as ex:
        futs = [ex.submit(_download, t) for t in targets]
        for fut in as_completed(futs):
            paths.append(fut.result())
    return sorted(paths)


# ---------------------------------------------------------------------------
# 3. Exact Audio Decoding (MP3 via afconvert, WAV via RIFF/C2PA clean parser)
# ---------------------------------------------------------------------------
def load_audio_16k(path: Path) -> Tuple[np.ndarray, float, float, float]:
    """Returns (pcm_16k_float32, exact_served_duration_sec, trim_start_sec, trim_end_sec)."""
    if path.suffix.lower() == ".mp3":
        tmp_wav = path.with_suffix(".16k.wav")
        if not tmp_wav.exists():
            subprocess.check_call(
                ["afconvert", "-f", "WAVE", "-d", "LEI16@16000", "-c", "1", str(path), str(tmp_wav)]
            )
        with wave.open(str(tmp_wav), "rb") as wf:
            pcm = (
                np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.int16).astype(np.float32)
                / 32768.0
            )
        return pcm, len(pcm) / 16000.0, 0.08, 0.24

    # Exact cleanGeminiWavBytes / CleanFootnoteWavCache inner-RIFF + C2PA strip
    raw = path.read_bytes()
    if len(raw) < 44 or raw[0:4] != b"RIFF" or raw[8:12] != b"WAVE":
        raise ValueError(f"Invalid WAV file: {path}")
    is_dbl = len(raw) >= 88 and raw[44:48] == b"RIFF" and raw[52:56] == b"WAVE"
    rs = 44 if is_dbl else 0
    decl = struct.unpack_from("<I", raw, rs + 4)[0]
    rend = min(len(raw), rs + 8 + decl)
    pos = rs + 12
    sr = 24000
    ch = 1
    bps = 16
    ds = -1
    dsz = 0
    while pos + 8 <= rend:
        cid = raw[pos : pos + 4]
        csz = struct.unpack_from("<I", raw, pos + 4)[0]
        body_start = pos + 8
        if body_start + csz > len(raw):
            break
        if cid == b"fmt " and csz >= 16:
            ch = struct.unpack_from("<H", raw, body_start + 2)[0]
            sr = struct.unpack_from("<I", raw, body_start + 4)[0]
            bps = struct.unpack_from("<H", raw, body_start + 14)[0]
        elif cid == b"data":
            ds = body_start
            dsz = csz
        pos = body_start + csz + (csz & 1)
    if ds < 0 or dsz <= 0 or bps != 16:
        raise ValueError(f"Failed to parse WAV PCM data chunk: {path}")
    frame_bytes = ch * 2
    aligned_sz = dsz - (dsz % frame_bytes)
    pcm_raw = np.frombuffer(raw[ds : ds + aligned_sz], dtype=np.int16).astype(np.float32) / 32768.0
    if ch > 1:
        pcm_raw = pcm_raw.reshape(-1, ch).mean(axis=1)
    dur = len(pcm_raw) / sr
    if sr == 24000:
        pcm16 = resample_poly(pcm_raw, 2, 3).astype(np.float32)
    elif sr == 16000:
        pcm16 = pcm_raw
    else:
        g = math.gcd(16000, sr)
        pcm16 = resample_poly(pcm_raw, 16000 // g, sr // g).astype(np.float32)
    return pcm16, dur, 0.0, 0.0


# ---------------------------------------------------------------------------
# 4. 10ms RMS Waveform VAD & Intro Detection
# ---------------------------------------------------------------------------
def compute_rms_10ms(pcm: np.ndarray, sr: int = 16000) -> np.ndarray:
    hop = sr // 100
    n_frames = len(pcm) // hop
    if n_frames <= 0:
        return np.zeros(1, dtype=np.float32)
    frames = pcm[: n_frames * hop].reshape(n_frames, hop)
    return np.sqrt(np.mean(frames * frames, axis=1) + 1e-12)


def find_silences(
    rms: np.ndarray,
    trim_start: float,
    trim_end: float,
    dur: float,
    min_sil_ms: int = 160,
) -> Tuple[List[Tuple[float, float]], float]:
    i0 = max(0, int(round(trim_start * 100)))
    i1 = min(len(rms), int(round((dur - trim_end) * 100)))
    active = rms[i0:i1]
    p90 = float(np.percentile(active, 90)) if len(active) else 0.05
    p10 = float(np.percentile(active, 10)) if len(active) else 0.001
    thresh = max(0.006, min(0.022, p10 * 2.5 + p90 * 0.055))
    is_sil = (rms < thresh).copy()

    # Bridge isolated 10-20ms click/breath blips inside silence
    for k in range(1, len(is_sil) - 2):
        if not is_sil[k] and is_sil[k - 1] and is_sil[k + 1]:
            is_sil[k] = True
        elif not is_sil[k] and not is_sil[k + 1] and is_sil[k - 1] and is_sil[k + 2]:
            if rms[k] < thresh * 1.6 and rms[k + 1] < thresh * 1.6:
                is_sil[k] = True
                is_sil[k + 1] = True

    silences: List[Tuple[float, float]] = []
    min_frames = min_sil_ms // 10
    i = i0
    while i < i1:
        if is_sil[i]:
            j = i
            while j < i1 and is_sil[j]:
                j += 1
            if j - i >= min_frames:
                silences.append((round(i * 0.01, 3), round(j * 0.01, 3)))
            i = j
        else:
            i += 1
    return silences, thresh


def detect_intro_end(
    silences: Sequence[Tuple[float, float]], dur: float, trim_start: float
) -> float:
    for s_start, s_end in silences:
        if (
            s_start >= trim_start + 0.15
            and s_start <= 1.25
            and (s_end - s_start) >= 0.22
            and s_end <= min(2.4, dur * 0.65)
        ):
            return s_end
    return max(trim_start, 0.05)


def detect_speech_end(
    rms: np.ndarray, trim_end: float, dur: float, thresh: float, body_start: float
) -> float:
    i1 = min(len(rms) - 1, int(round((dur - trim_end) * 100)) - 1)
    i0 = int(round(body_start * 100))
    for i in range(i1, i0, -1):
        if rms[i] >= thresh:
            return min(dur - trim_end, round((i + 2) * 0.01, 3))
    return dur - trim_end


# ---------------------------------------------------------------------------
# 5. Silence-Valley-Chunked mlx-whisper Transcription with Retry Guard
# ---------------------------------------------------------------------------
def _whisper_transcribe_slice(
    pcm: np.ndarray, cs: float, ce: float, repo: str, temperature: Any = (0.0, 0.2, 0.4)
) -> List[Dict[str, Any]]:
    import mlx_whisper

    s_idx = max(0, int(round(cs * 16000)))
    e_idx = min(len(pcm), int(round(ce * 16000)))
    sub = pcm[s_idx:e_idx]
    if len(sub) < 800:
        return []
    res = mlx_whisper.transcribe(
        sub,
        path_or_hf_repo=repo,
        language="ur",
        word_timestamps=True,
        condition_on_previous_text=False,
        no_speech_threshold=None,
        logprob_threshold=None,
        temperature=temperature,
    )
    chunk_dur = len(sub) / 16000.0
    words: List[Dict[str, Any]] = []
    for seg in res.get("segments", []):
        for w in seg.get("words", []):
            txt = str(w.get("word", "")).strip()
            if not txt:
                continue
            ws = max(0.0, min(chunk_dur, float(w["start"])))
            we = max(ws, min(chunk_dur, float(w["end"])))
            words.append({"w": txt, "s": round(cs + ws, 3), "e": round(cs + we, 3)})
    return words


def transcribe_chunked(
    pcm: np.ndarray,
    silences: Sequence[Tuple[float, float]],
    body_start: float,
    body_end: float,
    repo: str = DEFAULT_WHISPER_REPO,
) -> Tuple[List[Dict[str, Any]], int]:
    # Slice [body_start, body_end] into <=28.5s chunks at deepest silence valleys
    chunks: List[Tuple[float, float]] = []
    cur = body_start
    while body_end - cur > 28.5:
        target = cur + 26.5
        cands = [(s, e) for s, e in silences if cur + 14.0 <= (s + e) / 2.0 <= cur + 28.5]
        if cands:
            best = max(
                cands,
                key=lambda se: (se[1] - se[0]) - 0.035 * abs((se[0] + se[1]) / 2.0 - target),
            )
            cut = (best[0] + best[1]) / 2.0
        else:
            cut = cur + 26.0
        chunks.append((cur, cut))
        cur = cut
    chunks.append((cur, body_end))

    all_words: List[Dict[str, Any]] = []
    for cs, ce in chunks:
        cw = _whisper_transcribe_slice(pcm, cs, ce, repo)
        # Retry guard: if a chunk >= 5s dropped speech (< 1.1 words/sec), bisect at internal silence
        span = ce - cs
        if span >= 5.0 and len(cw) < span * 1.1:
            mid_target = (cs + ce) / 2.0
            inner = [(s, e) for s, e in silences if cs + 2.0 <= (s + e) / 2.0 <= ce - 2.0]
            if inner:
                best = max(
                    inner,
                    key=lambda se: (se[1] - se[0]) - 0.05 * abs((se[0] + se[1]) / 2.0 - mid_target),
                )
                mid = (best[0] + best[1]) / 2.0
            else:
                mid = mid_target
            cw_a = _whisper_transcribe_slice(pcm, cs, mid, repo)
            cw_b = _whisper_transcribe_slice(pcm, mid, ce, repo)
            if len(cw_a) + len(cw_b) > len(cw):
                cw = cw_a + cw_b
        all_words.extend(cw)

    # Filter extreme repetition hallucinations (6+ identical consecutive words)
    cleaned: List[Dict[str, Any]] = []
    run_w = ""
    run_len = 0
    for w in all_words:
        if w["w"] == run_w:
            run_len += 1
        else:
            run_w = w["w"]
            run_len = 1
        if run_len <= 4:
            cleaned.append(w)
    return cleaned, len(chunks)


# ---------------------------------------------------------------------------
# 6. Urdu/Arabic Fuzzy Normalization & Banded Monotone DP Aligner
# ---------------------------------------------------------------------------
NORM_MAP = str.maketrans(
    {
        "آ": "ا",
        "أ": "ا",
        "إ": "ا",
        "ٱ": "ا",
        "ٰ": "ا",
        "ى": "ی",
        "ي": "ی",
        "ئ": "ی",
        "ے": "ی",
        "ك": "ک",
        "ة": "ہ",
        "ۀ": "ہ",
        "ھ": "ہ",
        "ہ": "ہ",
        "ه": "ہ",
        "ؤ": "و",
        "ٹ": "ت",
        "ڈ": "د",
        "ڑ": "ر",
        "ں": "ن",
        "ذ": "ز",
        "ض": "ز",
        "ظ": "ز",
        "ث": "س",
        "ص": "س",
        "ق": "ک",
        "ح": "ہ",
        "ط": "ت",
        "ع": "ا",
    }
)
AR_STRIP_RE = re.compile(r"[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640\u200B-\u200F\uFEFF]")
NON_AR_RE = re.compile(r"[^\u0621-\u064A\u0671-\u06D30-9\u0660-\u0669\u06F0-\u06F9]")


def norm_urdu(s: str) -> str:
    return NON_AR_RE.sub("", AR_STRIP_RE.sub("", s).translate(NORM_MAP))


def char_sim(a: str, b: str) -> float:
    if not a or not b:
        return 0.0
    if a == b:
        return 1.0
    la, lb = len(a), len(b)
    if abs(la - lb) > max(la, lb) * 0.65 + 2:
        return 0.0
    prev = list(range(lb + 1))
    for i, ca in enumerate(a, 1):
        curr = [i] + [0] * lb
        for j, cb in enumerate(b, 1):
            cost = 0 if ca == cb else 1
            curr[j] = min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost)
        prev = curr
    return max(0.0, 1.0 - prev[lb] / max(la, lb))


def align_whisper_to_text(
    text_words: Sequence[Dict[str, Any]],
    whisper_words: Sequence[Dict[str, Any]],
    body_start: float,
    body_end: float,
) -> Dict[int, Tuple[float, float, float]]:
    N = len(text_words)
    M = len(whisper_words)
    if N == 0 or M == 0:
        return {}

    tn = [norm_urdu(w["text"]) for w in text_words]
    wn = [norm_urdu(w["w"]) for w in whisper_words]
    dur_body = max(0.5, body_end - body_start)
    w_ratios = [max(0.0, min(1.0, (w["s"] - body_start) / dur_body)) for w in whisper_words]
    t_ratios = [w["start_ratio"] for w in text_words]

    NEG = -1e9
    dp = np.full((N + 1, M + 1), NEG, dtype=np.float64)
    bp = np.zeros((N + 1, M + 1), dtype=np.int8)
    dp[0, 0] = 0.0
    for i in range(1, N + 1):
        dp[i, 0] = dp[i - 1, 0] - 0.35
        bp[i, 0] = 2
    for j in range(1, M + 1):
        dp[0, j] = dp[0, j - 1] - 0.35
        bp[0, j] = 3

    band = max(40, int(max(N, M) * 0.28))
    for i in range(1, N + 1):
        j_center = int(round(t_ratios[i - 1] * M))
        j_lo = max(1, j_center - band)
        j_hi = min(M, j_center + band)
        ti = tn[i - 1]
        tr = t_ratios[i - 1]
        for j in range(j_lo, j_hi + 1):
            wj = wn[j - 1]
            time_pen = abs(tr - w_ratios[j - 1]) * 1.15
            sim = char_sim(ti, wj)
            best = dp[i - 1, j - 1] + (2.4 * sim - 0.65) - time_pen
            act = 1

            s_t = dp[i - 1, j] - 0.42
            if s_t > best:
                best = s_t
                act = 2
            s_w = dp[i, j - 1] - 0.42
            if s_w > best:
                best = s_w
                act = 3

            if i >= 2 and len(ti) + len(tn[i - 2]) <= len(wj) + 4:
                sim21 = char_sim(tn[i - 2] + ti, wj)
                if sim21 >= 0.72:
                    sc = dp[i - 2, j - 1] + (3.2 * sim21 - 0.6) - time_pen
                    if sc > best:
                        best = sc
                        act = 4
            if j >= 2 and len(wj) + len(wn[j - 2]) <= len(ti) + 4:
                sim12 = char_sim(ti, wn[j - 2] + wj)
                if sim12 >= 0.72:
                    sc = dp[i - 1, j - 2] + (3.2 * sim12 - 0.6) - time_pen
                    if sc > best:
                        best = sc
                        act = 5

            dp[i, j] = best
            bp[i, j] = act

    matches: Dict[int, Tuple[float, float, float]] = {}
    i, j = N, M
    while i > 0 or j > 0:
        act = int(bp[i, j])
        if act == 1:
            sim = char_sim(tn[i - 1], wn[j - 1])
            if sim >= 0.52:
                matches[i - 1] = (whisper_words[j - 1]["s"], whisper_words[j - 1]["e"], sim)
            i -= 1
            j -= 1
        elif act == 4:
            sim = char_sim(tn[i - 2] + tn[i - 1], wn[j - 1])
            ws, we = whisper_words[j - 1]["s"], whisper_words[j - 1]["e"]
            w1 = text_words[i - 2]["base_weight"]
            w2 = text_words[i - 1]["base_weight"]
            mid = ws + (we - ws) * (w1 / max(0.1, w1 + w2))
            matches[i - 2] = (ws, mid, sim)
            matches[i - 1] = (mid, we, sim)
            i -= 2
            j -= 1
        elif act == 5:
            sim = char_sim(tn[i - 1], wn[j - 2] + wn[j - 1])
            matches[i - 1] = (whisper_words[j - 2]["s"], whisper_words[j - 1]["e"], sim)
            i -= 1
            j -= 2
        elif act == 2:
            i -= 1
        elif act == 3:
            j -= 1
        else:
            break

    # Enforce strict monotonic timestamps across matches (drop any local inversion/outlier)
    clean: Dict[int, Tuple[float, float, float]] = {}
    last_s = -1.0
    for idx in sorted(matches.keys()):
        ws, we, sim = matches[idx]
        ws = max(body_start, min(body_end, ws))
        we = max(ws, min(body_end, we))
        if ws < last_s - 0.02:
            continue
        if ws < last_s:
            ws = last_s
            we = max(ws, we)
        clean[idx] = (ws, we, sim)
        last_s = ws
    return clean


# ---------------------------------------------------------------------------
# 7. Per-Word Timeline + 10ms RMS Silence-Valley Snapping + Adaptive RDP Pruning
# ---------------------------------------------------------------------------
def build_snapped_timeline_and_anchors(
    text_words: Sequence[Dict[str, Any]],
    matches: Dict[int, Tuple[float, float, float]],
    silences: Sequence[Tuple[float, float]],
    body_start: float,
    speech_end: float,
    dur: float,
    epsilon: float = 0.16,
) -> Tuple[List[float], List[float], List[List[Any]], Dict[str, Any]]:
    N = len(text_words)
    if N == 0:
        return [], [], [], {"sil_snapped": 0}
    if N == 1:
        t0 = round(max(0.0, min(dur - 0.05, body_start)), 2)
        return [t0], [speech_end], [[0, t0]], {"sil_snapped": 0}

    # Step A: Initialize per-word [ws, we] from matched words + calibrated weighted fill
    word_s = [0.0] * N
    word_e = [0.0] * N
    is_matched = [False] * N
    for idx, (ws, we, _) in matches.items():
        word_s[idx] = ws
        word_e[idx] = we
        is_matched[idx] = True

    # Lock word 0 start to exact waveform onset after "حاشیہ"
    word_s[0] = body_start
    if not is_matched[0] or word_e[0] < body_start + 0.05:
        word_e[0] = min(speech_end, body_start + 0.25)
    is_matched[0] = True

    # Fill all unmatched gaps using exact urduKaraoke cumulative start_ratio weights
    known = [i for i in range(N) if is_matched[i]]
    # Tail after last known word
    last_k = known[-1]
    if last_k < N - 1:
        r0 = text_words[last_k]["start_ratio"]
        r_end = 1.0
        t0 = word_s[last_k]
        t_end = max(t0 + 0.08 * (N - last_k), speech_end)
        for k in range(last_k + 1, N):
            frac = (
                (text_words[k]["start_ratio"] - r0) / (r_end - r0)
                if r_end > r0
                else (k - last_k) / (N - last_k)
            )
            word_s[k] = t0 + frac * (t_end - t0)
        for k in range(last_k, N - 1):
            word_e[k] = max(word_s[k], word_s[k + 1])
        word_e[N - 1] = speech_end

    # Internal gaps between consecutive known words
    for idx_pos in range(len(known) - 1):
        a = known[idx_pos]
        b = known[idx_pos + 1]
        if b - a <= 1:
            continue
        t0 = word_s[a]
        t1 = max(t0 + 0.02 * (b - a), word_s[b])
        r0 = text_words[a]["start_ratio"]
        r1 = text_words[b]["start_ratio"]
        for k in range(a + 1, b):
            frac = (
                (text_words[k]["start_ratio"] - r0) / (r1 - r0)
                if r1 > r0
                else (k - a) / (b - a)
            )
            word_s[k] = t0 + frac * (t1 - t0)
        for k in range(a, b):
            if not is_matched[k]:
                word_e[k] = word_s[k + 1]

    # Normalize word_e[i] <= word_s[i+1] softly where needed
    for i in range(N - 1):
        if word_s[i + 1] < word_s[i]:
            word_s[i + 1] = word_s[i]
        if word_e[i] < word_s[i]:
            word_e[i] = word_s[i]
        if word_e[i] > word_s[i + 1] + 0.02:
            word_e[i] = word_s[i + 1]
    word_e[N - 1] = max(word_s[N - 1], speech_end)

    # Step B: 10ms RMS Silence-Valley Onset/Offset Snapping
    # Eliminates Whisper's pause-swallowing (starting post-pause word inside silence)
    # and records mandatory silence-hold boundary pairs (i, i+1).
    body_sils = [
        (ss, se)
        for ss, se in silences
        if ss > body_start + 0.20 and se < speech_end - 0.15 and (se - ss) >= 0.18
    ]
    mandatory = {0, N - 1}
    snapped_boundaries = set()
    sil_snapped = 0

    for ss, se in body_sils:
        sil_dur = se - ss
        # Find best word boundary (i -> i+1) corresponding to silence (ss, se)
        best_i = -1
        best_cost = 1e9
        for i in range(N - 1):
            ws_next = word_s[i + 1]
            we_next = word_e[i + 1]
            we_prev = word_e[i]
            ws_prev = word_s[i]

            # Boundary is near (ss, se) if:
            # 1) word i+1 spans across se (Whisper silence-swallowing: ws_next <= se <= we_next), OR
            # 2) gap/boundary between word i and i+1 is within ±0.45s of [ss, se]
            swallowed = (ws_next <= se + 0.12) and (we_next >= se + 0.02) and (ws_next >= ss - 0.35)
            near_edge = abs(ws_next - se) <= 0.45 or abs(we_prev - ss) <= 0.45
            if not (swallowed or near_edge):
                continue
            # Don't snap a word that clearly started well before ss unless it's word i
            if ws_next < ss - 0.40:
                continue
            if ws_prev > ss + 0.20:
                continue

            # Cost: alignment of prev-end to ss and next-start to se (with allowance for swallowing)
            if swallowed:
                cost = abs(we_prev - ss) * 0.8 + max(0.0, ws_next - se) * 1.5
            else:
                cost = abs(ws_next - se) + abs(we_prev - ss) * 0.7

            # Strong linguistic tie-breaker when multiple boundaries sit near the pause
            w_prev = text_words[i]
            if w_prev["is_para_end"]:
                cost -= 0.28
            elif w_prev["is_sent_end"]:
                cost -= 0.22
            elif w_prev["is_quote_end"]:
                cost -= 0.14
            elif w_prev["is_clause_end"]:
                cost -= 0.10

            if cost < best_cost:
                best_cost = cost
                best_i = i

        if best_i >= 0 and best_i not in snapped_boundaries:
            # Snap word i+1 start to EXACT 10ms RMS speech onset `se`,
            # and ensure word i starts strictly before `ss` so word i holds during [ss, se].
            word_e[best_i] = min(word_e[best_i], ss)
            word_s[best_i + 1] = se
            if word_e[best_i + 1] < se + 0.04:
                word_e[best_i + 1] = min(speech_end, se + 0.12)
            # Ensure pre-pause word best_i starts before ss - 0.05s
            if word_s[best_i] > ss - 0.05:
                word_s[best_i] = max(body_start, ss - 0.15)
            snapped_boundaries.add(best_i)
            sil_snapped += 1

            # Mandatory silence-hold pair: hold highlight on word best_i across [ss..se],
            # then jump to word best_i+1 at exact `se`!
            w_prev = text_words[best_i]
            if sil_dur >= 0.22 or (sil_dur >= 0.18 and (w_prev["is_sent_end"] or w_prev["is_para_end"])):
                mandatory.add(best_i)
                mandatory.add(best_i + 1)

    # Final strict monotonicity pass on word_s (preserve snapped values, smooth any tiny local overlap)
    word_s[0] = max(0.0, min(dur - 0.05, body_start))
    # Backward pass: if snapped word_s[i] got pushed earlier than word_s[i-1], gently compress preceding run
    for i in range(N - 2, 0, -1):
        if word_s[i] > word_s[i + 1] - 0.02:
            word_s[i] = max(word_s[0], word_s[i + 1] - 0.02)
    # Forward pass: guarantee strictly increasing
    for i in range(1, N):
        if word_s[i] < word_s[i - 1] + 0.02:
            word_s[i] = min(dur - 0.01, word_s[i - 1] + 0.02)

    # Clamp final word start strictly below speech_end (or dur)
    max_last = max(word_s[0] + 0.02 * (N - 1), min(dur - 0.04, speech_end - 0.04))
    if word_s[N - 1] > max_last:
        word_s[N - 1] = min(dur - 0.02, max(word_s[N - 2] + 0.02, max_last))

    # Step C: Adaptive RDP Anchor Selection using EXACT TS intra-segment weighted interpolation
    kept = sorted(mandatory)

    def _refine(a: int, b: int, out_set: set[int]) -> None:
        if b - a <= 1:
            return
        ta, tb = word_s[a], word_s[b]
        ra, rb = text_words[a]["start_ratio"], text_words[b]["start_ratio"]
        denom = rb - ra
        worst_idx = -1
        worst_err = 0.0
        for k in range(a + 1, b):
            frac = (text_words[k]["start_ratio"] - ra) / denom if denom > 0 else (k - a) / (b - a)
            t_pred = ta + frac * (tb - ta)
            err = abs(t_pred - word_s[k])
            if err > worst_err:
                worst_err = err
                worst_idx = k
        if worst_idx >= 0 and worst_err > epsilon:
            out_set.add(worst_idx)
            _refine(a, worst_idx, out_set)
            _refine(worst_idx, b, out_set)

    anchor_indices = set(kept)
    for idx_pos in range(len(kept) - 1):
        _refine(kept[idx_pos], kept[idx_pos + 1], anchor_indices)

    # Step D: Emit compact rounded [wordIdx, startSec] pairs with strict monotonicity
    fd = round(dur, 2)
    raw_anchors = sorted(anchor_indices)
    fa: List[List[Any]] = []
    prev_w = -1
    prev_t = -1.0
    for w_idx in raw_anchors:
        t_val = round(max(0.0, min(fd, word_s[w_idx])), 2)
        if w_idx <= prev_w:
            continue
        if t_val <= prev_t:
            t_val = round(prev_t + 0.01, 2)
            if t_val > fd:
                continue
        fa.append([int(w_idx), t_val])
        prev_w = w_idx
        prev_t = t_val

    # Guarantee word 0 is always present as first anchor
    if not fa or fa[0][0] != 0:
        t0 = round(max(0.0, min(fd, word_s[0])), 2)
        fa = [[0, t0]] + [pair for pair in fa if pair[0] > 0 and pair[1] > t0]

    # Measure reconstruction error of fa vs word_s across all N words
    errs = []
    for k_pos in range(len(fa) - 1):
        w0, t0 = fa[k_pos]
        w1, t1 = fa[k_pos + 1]
        r0 = text_words[w0]["start_ratio"]
        r1 = text_words[w1]["start_ratio"]
        denom = r1 - r0
        for k in range(w0, w1):
            if w1 == w0 + 1:
                t_p = t0
            else:
                frac = (text_words[k]["start_ratio"] - r0) / denom if denom > 0 else (k - w0) / (w1 - w0)
                t_p = t0 + frac * (t1 - t0)
            errs.append(abs(t_p - word_s[k]))
    errs.append(abs(fa[-1][1] - word_s[fa[-1][0]]))

    meta = {
        "sil_snapped": sil_snapped,
        "anchor_count": len(fa),
        "recon_mae": round(float(np.mean(errs)), 4) if errs else 0.0,
        "recon_max": round(float(np.max(errs)), 4) if errs else 0.0,
    }
    return word_s, word_e, fa, meta


def validate_anchors(fa: Sequence[Sequence[Any]], fd: float, total_words: int, key: str) -> None:
    if not fa:
        raise ValueError(f"{key}: empty anchor list")
    if not (math.isfinite(fd) and fd > 0):
        raise ValueError(f"{key}: invalid fd={fd}")
    prev_w = -1
    prev_t = -1.0
    for pair in fa:
        if len(pair) != 2:
            raise ValueError(f"{key}: bad anchor tuple {pair}")
        w, t = pair[0], pair[1]
        if not isinstance(w, int) or w < 0 or w >= total_words:
            raise ValueError(f"{key}: wordIdx {w} out of bounds [0, {total_words})")
        if not (isinstance(t, (int, float)) and math.isfinite(t) and 0.0 <= t <= fd + 1e-9):
            raise ValueError(f"{key}: sec {t} out of bounds [0, {fd}]")
        if w <= prev_w:
            raise ValueError(f"{key}: non-monotonic wordIdx {w} <= {prev_w}")
        if t <= prev_t:
            raise ValueError(f"{key}: non-monotonic sec {t} <= {prev_t}")
        prev_w = w
        prev_t = t


def main() -> int:
    parser = argparse.ArgumentParser(description="Align live R2 footnote audio to Tafseer JSON anchors.")
    parser.add_argument("--work-dir", default=str(DEFAULT_WORK_DIR), help="Working directory for audio/cache")
    parser.add_argument("--download", action="store_true", help="Download all live R2 footnote files first")
    parser.add_argument("--whisper-repo", default=DEFAULT_WHISPER_REPO, help="mlx-whisper HuggingFace repo")
    parser.add_argument("--epsilon", type=float, default=0.16, help="RDP max intra-segment interpolation error (s)")
    parser.add_argument("--only", default="", help="Comma-separated verse keys (e.g. 001_001,002_047)")
    parser.add_argument("--write", action="store_true", help="Write fd/fa into public/data/tafsir/{001,002,003}.json")
    parser.add_argument("--summary-out", default="", help="Optional path to save detailed alignment stats JSON")
    args = parser.parse_args()

    work_dir = Path(args.work_dir)
    audio_dir = work_dir / "audio"
    cache_dir = work_dir / "whisper_cache"
    cache_dir.mkdir(parents=True, exist_ok=True)

    if args.download or not audio_dir.exists() or not any(audio_dir.glob("*.*")):
        print("Downloading live R2 footnote audio files...")
        download_all_r2_footnotes(audio_dir)

    audio_files = sorted(
        p for p in audio_dir.iterdir()
        if p.suffix.lower() in (".mp3", ".wav") and not p.name.endswith(".16k.wav")
    )
    if args.only:
        allowed = {x.strip() for x in args.only.split(",") if x.strip()}
        audio_files = [p for p in audio_files if p.stem in allowed]

    if not audio_files:
        print("No audio files found.", file=sys.stderr)
        return 1

    # Load tafsir JSONs for all referenced surahs
    surahs = sorted({int(p.stem.split("_")[0]) for p in audio_files})
    tafsir_files: Dict[int, Dict[str, Any]] = {}
    for s in surahs:
        fp = TAFSIR_DIR / f"{s:03d}.json"
        tafsir_files[s] = json.loads(fp.read_text(encoding="utf-8"))

    t_start = time.time()
    stats: List[Dict[str, Any]] = []
    aligned_map: Dict[Tuple[int, int], Tuple[float, List[List[Any]]]] = {}
    total_audio_sec = 0.0
    total_words = 0
    total_matched = 0
    total_anchors = 0

    for idx, audio_path in enumerate(audio_files, 1):
        s, a = map(int, audio_path.stem.split("_"))
        key = f"{s}:{a}"
        verse_entry = tafsir_files[s]["verses"].get(str(a))
        if not verse_entry or not verse_entry.get("f"):
            raise RuntimeError(f"Missing footnote text in tafsir JSON for {key}")

        text_words = parse_footnote_words(verse_entry["f"])
        pcm, dur, trim_start, trim_end = load_audio_16k(audio_path)
        rms = compute_rms_10ms(pcm)
        silences, thr = find_silences(rms, trim_start, trim_end, dur, min_sil_ms=160)
        body_start = detect_intro_end(silences, dur, trim_start)
        speech_end = detect_speech_end(rms, trim_end, dur, thr, body_start)

        cache_path = cache_dir / f"{audio_path.stem}.json"
        if cache_path.exists():
            cached = json.loads(cache_path.read_text(encoding="utf-8"))
            whisper_words = cached["words"]
            n_chunks = cached.get("chunks", 0)
            w_dt = 0.0
        else:
            tw0 = time.time()
            whisper_words, n_chunks = transcribe_chunked(
                pcm, silences, body_start, speech_end, repo=args.whisper_repo
            )
            w_dt = time.time() - tw0
            cache_path.write_text(
                json.dumps(
                    {
                        "key": key,
                        "ext": audio_path.suffix.lower(),
                        "dur": round(dur, 4),
                        "body_start": body_start,
                        "speech_end": speech_end,
                        "chunks": n_chunks,
                        "words": whisper_words,
                    },
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )

        matches = align_whisper_to_text(text_words, whisper_words, body_start, speech_end)
        word_s, word_e, fa, meta = build_snapped_timeline_and_anchors(
            text_words, matches, silences, body_start, speech_end, dur, epsilon=args.epsilon
        )
        fd = round(dur, 2)
        validate_anchors(fa, fd, len(text_words), key)

        aligned_map[(s, a)] = (fd, fa)
        total_audio_sec += dur
        total_words += len(text_words)
        total_matched += len(matches)
        total_anchors += len(fa)

        match_pct = (len(matches) / len(text_words) * 100.0) if text_words else 100.0
        row = {
            "key": key,
            "stem": audio_path.stem,
            "ext": audio_path.suffix.lower(),
            "fd": fd,
            "body_start": round(body_start, 2),
            "speech_end": round(speech_end, 2),
            "text_words": len(text_words),
            "whisper_words": len(whisper_words),
            "matched_words": len(matches),
            "match_pct": round(match_pct, 1),
            "sil_snapped": meta["sil_snapped"],
            "anchors": meta["anchor_count"],
            "recon_mae": meta["recon_mae"],
            "recon_max": meta["recon_max"],
        }
        stats.append(row)
        if idx % 10 == 0 or idx == len(audio_files) or w_dt > 0:
            elapsed = time.time() - t_start
            print(
                f"[{idx:3d}/{len(audio_files)}] {key:6s} ({audio_path.suffix[1:]:3s}) "
                f"dur={fd:6.2f}s b0={body_start:4.2f}s | tw={len(text_words):4d} "
                f"match={match_pct:5.1f}% | silSnap={meta['sil_snapped']:2d} "
                f"anc={len(fa):3d} rMAE={meta['recon_mae']:.3f}s | t={elapsed:5.1f}s",
                flush=True,
            )

    if args.summary_out:
        Path(args.summary_out).write_text(
            json.dumps(
                {
                    "count": len(stats),
                    "total_audio_sec": round(total_audio_sec, 2),
                    "total_words": total_words,
                    "total_matched": total_matched,
                    "overall_match_pct": round(total_matched / max(1, total_words) * 100.0, 2),
                    "total_anchors": total_anchors,
                    "epsilon": args.epsilon,
                    "items": stats,
                },
                ensure_ascii=False,
                indent=2,
            ),
            encoding="utf-8",
        )

    if args.write:
        added_bytes = 0
        for s in surahs:
            fp = TAFSIR_DIR / f"{s:03d}.json"
            before_sz = fp.stat().st_size
            data = tafsir_files[s]
            for (ms, ma), (fd, fa) in aligned_map.items():
                if ms == s:
                    v = data["verses"][str(ma)]
                    v["fd"] = fd
                    v["fa"] = fa
            serialized = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
            fp.write_text(serialized, encoding="utf-8")
            after_sz = fp.stat().st_size
            delta = after_sz - before_sz
            added_bytes += delta
            print(f"Updated {fp.name}: {before_sz:,}B -> {after_sz:,}B ({delta:+,}B)")
        print(f"Total JSON delta across {len(surahs)} files: {added_bytes:+,}B ({added_bytes/1024:.1f} KB)")

    print(
        f"\nDONE {len(stats)} footnotes | audio={total_audio_sec:.1f}s ({total_audio_sec/60:.1f}m) | "
        f"words={total_matched}/{total_words} ({total_matched/max(1,total_words)*100:.2f}%) | "
        f"anchors={total_anchors} (avg {total_anchors/max(1,len(stats)):.1f}/fn) | "
        f"elapsed={time.time()-t_start:.1f}s"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
