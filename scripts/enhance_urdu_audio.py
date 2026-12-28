#!/usr/bin/env python3
"""Enhance the existing Tafseer-e-Sagheer Urdu clips ("A_smoother" + medium voice smoothing, chosen 2026-12-22).

Per clip: Resemble Enhance restoration -> EQ -> harshness suppression -> compression ->
pitch-synchronous voice smoothing -> -20 LUFS -> 48 kHz mono 128 kbps MP3 (same bitrate as the originals).
Speech recognition then compares the wording with the original. On a mismatch the clip is restored again
with another seed; after 4 tries the version without AI restoration is used and the clip is listed for review.

Reads from R2 only; writes to WORK and never uploads. Finished clips are skipped, so it can be stopped and resumed.
  WORK/final/SSS/VVV.mp3   results      WORK/results.jsonl   seed, method and wording for each clip

Tools live in ~/.cache/qiraah-enhance (override with ENHANCE_TOOLS). Run with its enhance-env/bin/python:
  enhance_urdu_audio.py --work DIR 112 3:9     # SURAH or SURAH:FILE; no targets = everything, short chapters first
"""
import argparse, difflib, json, os, re, runpy, subprocess, sys, tempfile, time
from concurrent.futures import FIRST_COMPLETED, ProcessPoolExecutor, wait
from pathlib import Path
from unittest.mock import MagicMock
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
EDITION = "audio/books/quran/e2552ca1970d4903b1b37ff555fc671c/"
TOOLS = Path(os.environ.get("ENHANCE_TOOLS", Path.home() / ".cache/qiraah-enhance"))
FF = str(TOOLS / "ffmpeg")
SEEDS = 4
EQ = ("aresample=48000,highpass=f=60,lowshelf=f=130:g=-4.5,equalizer=f=300:t=q:w=1:g=-2,"
      "equalizer=f=2700:t=q:w=0.9:g=-1,equalizer=f=5200:t=q:w=1:g=3,highshelf=f=8500:g=5.5")
MODEL = None


def ff(*args):
    return subprocess.run([FF, "-hide_banner", "-nostats", "-y", *map(str, args)],
                          check=True, capture_output=True, text=True).stderr


def soften(x, sr, depth=0.7):
    """Turn down narrow ringing peaks and sibilance only while they stick out."""
    from scipy.signal import stft, istft
    from scipy.ndimage import gaussian_filter1d
    f, _, X = stft(x, sr, nperseg=2048, noverlap=1536)
    db = 20 * np.log10(np.abs(X) + 1e-9)
    lf = np.geomspace(1500, 16000, 240)
    G = np.stack([np.interp(lf, f, c) for c in db.T], 1)
    top = G.max(0)
    active = top > np.percentile(top, 95) - 35
    w = np.interp(np.log(lf), np.log([1500, 2300, 3000, 8000, 11000, 16000]), [0, .6, 1, 1, .7, .3])[:, None]
    cut = np.clip((gaussian_filter1d(G, 2.5, axis=0) - gaussian_filter1d(G, 22, axis=0) - 3) * depth, 0, 7) * w * active
    hi = 10 * np.log10((np.abs(X) ** 2)[(f >= 5000) & (f < 10000)].sum(0) + 1e-12)
    ess = np.clip((hi - np.percentile(hi, 93) + 1) * .5 * depth, 0, 6) * (hi > np.percentile(hi, 97) - 14)
    shape = np.interp(np.log(lf), np.log([1500, 4000, 5200, 10000, 16000]), [0, 0, 1, 1, .6])[:, None]
    cut = gaussian_filter1d(np.minimum(cut + shape * ess, 9), 1.2, axis=1)
    g, m = np.zeros_like(db), f >= 1500
    for i in range(db.shape[1]):
        g[m, i] = np.interp(f[m], lf, cut[:, i])
    return istft(X * 10 ** (-g / 20), sr, nperseg=2048, noverlap=1536)[1][:len(x)]


def load(threads):
    global MODEL
    # deepspeed is only needed for training; stub it so inference imports work on macOS.
    class Stub(MagicMock):
        __path__ = []
    for n in ("", ".accelerator", ".runtime", ".runtime.engine", ".runtime.utils"):
        sys.modules["deepspeed" + n] = Stub()
    sys.modules["deepspeed"].DeepSpeedEngine = type("E", (), {})
    import torch
    torch.set_num_threads(threads)
    from resemble_enhance.enhancer import inference
    from resemble_enhance.enhancer.enhancer import Enhancer
    from resemble_enhance.enhancer.hparams import HParams
    run = TOOLS / "model/enhancer_stage2"
    m = Enhancer(HParams.load(run))
    m.load_state_dict(torch.load(run / "ds/G/default/mp_rank_00_model_states.pt", map_location="cpu")["module"])
    m.eval()
    inference.load_enhancer = lambda *a: m
    MODEL = (torch, inference)


def _lags(lp, sr, f0, ft, sign):
    """Best-matching neighbouring glottal cycle (lag, correlation) for each pitch frame."""
    L, C = np.zeros(len(ft)), np.zeros(len(ft))
    for i, (t, f) in enumerate(zip(ft, f0)):
        if f <= 0:
            continue
        c, h, r = int(t * sr), int(sr / f), np.arange(int(sr / f * .85), int(sr / f * 1.15) + 1)
        if c - h - r[-1] < 0 or c + h + r[-1] + 1 >= len(lp):
            continue
        a = lp[c - h:c + h]
        seg = lp[c - h + r[0]:c + h + r[-1]] if sign > 0 else lp[c - h - r[-1]:c + h - r[0]]
        W = np.lib.stride_tricks.sliding_window_view(seg, 2 * h)
        W = W if sign > 0 else W[::-1]
        n = min(len(W), len(r))
        k = (W[:n] @ a) / (np.sqrt((W[:n] ** 2).sum(1) * (a @ a)) + 1e-9)
        j = int(k.argmax())
        L[i], C[i] = r[j], k[j]
    return L, C


def _comb(x, sr, amount):
    import parselmouth
    from scipy.signal import butter, sosfiltfilt
    from scipy.ndimage import gaussian_filter1d, median_filter
    pt = parselmouth.Sound(x, sr).to_pitch_ac(time_step=.005, pitch_floor=60, pitch_ceiling=280, voicing_threshold=.35)
    f0, ft = pt.selected_array["frequency"], pt.xs()
    lp, n = sosfiltfilt(butter(4, 1200, fs=sr, output="sos"), x), np.arange(len(x))
    y, tot = np.zeros_like(x), np.zeros_like(x)
    for s in (1, -1):
        L, C = _lags(lp, sr, f0, ft, s)
        ok = L > 0
        if ok.sum() < 5:
            continue
        lag = gaussian_filter1d(np.interp(ft, ft[ok], median_filter(L[ok], 5)), 1)
        w = np.interp(n / sr, ft, gaussian_filter1d(np.clip((C - .45) / .3, 0, 1) * ok, 1.5) * amount)
        y += w * np.interp(n + s * np.interp(n / sr, ft, lag), n, x)
        tot += w
    return x * (1 - tot) + y


def smooth_voice(x, sr, amount=.25, split=4000):
    """Average each vocal-cord cycle with its neighbours to reduce gravel ("medium")."""
    from scipy.signal import butter, sosfiltfilt
    lowpass = lambda v: sosfiltfilt(butter(4, split, fs=sr, output="sos"), v)
    lo = lowpass(x)
    hi = x - lo
    lo = _comb(lo, sr, amount)
    hi2 = _comb(hi + lo, sr, amount * .6)
    return lo + .5 * hi + .5 * (hi2 - lowpass(hi2))


def pieces(x, sr, lo=14, hi=28):
    """Cut long clips at their quietest moments so the model never has to stitch overlaps."""
    out = []
    while len(x) > hi * sr:
        w = int(.05 * sr)
        e = np.convolve(x[lo * sr:hi * sr] ** 2, np.ones(w), "valid")
        cut = lo * sr + int(e.argmin()) + w // 2
        out.append(x[:cut])
        x = x[cut:]
    return out + [x]


def fetch(rel, src):
    if src.exists():
        return
    m = runpy.run_path(str(ROOT / "scripts/inspect_r2.py"))
    e = m["load_env_local"]()
    a = (e["R2_ENDPOINT"], e.get("R2_REGION", "auto"), e["R2_BUCKET"], e["R2_ACCESS_KEY_ID"], e["R2_SECRET_ACCESS_KEY"])
    src.parent.mkdir(parents=True, exist_ok=True)
    part = src.with_suffix(".part")
    part.write_bytes(m["get_object_bytes"](*a, EDITION + rel)[0])
    part.replace(src)


def render(rel, seed, work):
    """seed None = no AI restoration. Returns (candidate path, seconds of audio)."""
    import soundfile as sf
    src, out = work / "original" / rel, work / "candidate" / rel
    fetch(rel, src)
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as t:
        t = Path(t)
        ff("-i", src, "-ar", 48000, "-ac", 1, "-c:a", "pcm_s16le", t / "in.wav")
        x, sr = sf.read(t / "in.wav", dtype="float32")
        if seed is None:
            sf.write(t / "r.wav", x, sr, subtype="FLOAT")
        else:
            torch, inference = MODEL
            torch.manual_seed(seed)
            ys = [inference.enhance(torch.from_numpy(p.copy()), sr, "cpu", nfe=32, solver="midpoint", lambd=0.1, tau=0.5)
                  for p in pieces(x, sr)]
            sf.write(t / "r.wav", np.concatenate([y.numpy() for y, _ in ys]), ys[0][1], subtype="FLOAT")
        ff("-i", t / "r.wav", "-af", EQ, "-c:a", "pcm_f32le", t / "a.wav")
        y, sr = sf.read(t / "a.wav")
        sf.write(t / "b.wav", soften(y, sr), sr, subtype="FLOAT")
        ff("-i", t / "b.wav", "-af", "acompressor=threshold=-22dB:ratio=2:attack=15:release=180:knee=6", "-c:a", "pcm_f32le", t / "c.wav")
        y, sr = sf.read(t / "c.wav")
        y = smooth_voice(y, sr)
        if not np.isfinite(y).all() or abs(len(y) - len(x)) > .05 * sr:
            raise RuntimeError("bad audio or changed length")
        sf.write(t / "d.wav", y, sr, subtype="FLOAT")
        lufs = float(re.findall(r"I:\s+(-?[\d.]+) LUFS", ff("-i", t / "d.wav", "-af", "ebur128", "-f", "null", "-"))[-1])
        if lufs < -50:
            raise RuntimeError("output is nearly silent")
        ff("-i", t / "d.wav", "-af", f"volume={-20 - lufs}dB,aresample=192000,alimiter=limit=0.80:level=false:attack=3:release=60,"
           "aresample=48000", "-c:a", "libmp3lame", "-b:a", "128k", "-f", "mp3", out)
    return out, len(x) / sr


ASR = """
import sys,json,subprocess,numpy as np,mlx_whisper
for l in sys.stdin:
    p=json.loads(l)
    b=subprocess.run([sys.argv[1],'-v','error','-i',p,'-ar','16000','-ac','1','-f','s16le','-'],capture_output=True,check=True).stdout
    x=np.frombuffer(b,np.int16).astype(np.float32)/32768
    t=mlx_whisper.transcribe(x,path_or_hf_repo=sys.argv[2],language='ur',temperature=0.0,condition_on_previous_text=False)['text']
    print('@@'+json.dumps(t),flush=True)
"""


class Listener:
    def __init__(self):
        self.p = subprocess.Popen([str(TOOLS / "asr-env/bin/python"), "-c", ASR, FF, str(TOOLS / "whisper-turbo")],
                                  stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)

    def __call__(self, path):
        self.p.stdin.write(json.dumps(str(path)) + "\n")
        self.p.stdin.flush()
        for line in self.p.stdout:
            if line.startswith("@@"):
                return json.loads(line[2:]).strip()
        raise RuntimeError("speech recogniser stopped")


# Letters that sound the same in Urdu: a different spelling of the same sound is not a wording change.
SOUNDS = str.maketrans({**dict.fromkeys("حھۃة", "ہ"), **dict.fromkeys("صث", "س"), **dict.fromkeys("ذضظ", "ز"), "ط": "ت", "ي": "ی", "ك": "ک"})


def words(t):
    return re.sub(r"[^\w\s]|[\u064b-\u065f\u0670]", " ", t).translate(SOUNDS).split()


def diff(a, b):
    a, b = words(a), words(b)
    if "".join(a) == "".join(b):
        return []
    return [[" ".join(a[i:j]), " ".join(b[k:l])] for o, i, j, k, l in difflib.SequenceMatcher(None, a, b, False).get_opcodes() if o != "equal"]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("targets", nargs="*")
    ap.add_argument("--work", type=Path, required=True)
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--threads", type=int, default=3)
    a = ap.parse_args()
    counts = [int(n) for n in re.findall(r"\d+", re.search(
        r"SURAH_VERSE_COUNTS = Object\.freeze\(\[(.*?)\]", (ROOT / "lib/r2Presign.mjs").read_text(), re.S).group(1))]
    rels = []
    for t in a.targets or map(str, range(114, 0, -1)):
        s, _, v = t.partition(":")
        rels += [f"{int(s):03d}/{n:03d}.mp3" for n in ([int(v)] if v else range(1, counts[int(s) - 1] + 1))]
    a.work.mkdir(parents=True, exist_ok=True)
    todo = [r for r in rels if not (a.work / "final" / r).exists()][::-1]
    total, done, failed, audio, t0 = len(rels), len(rels) - len(todo), 0, 0, time.time()
    print(f"{done}/{total} already done", flush=True)
    listen, heard, tried, errors = Listener(), {}, {}, {}
    with ProcessPoolExecutor(a.workers, initializer=load, initargs=(a.threads,)) as ex, open(a.work / "results.jsonl", "a") as log:
        running = {}
        while todo or running:
            while todo and len(running) < a.workers + 2:
                r = todo.pop()
                running[ex.submit(render, r, 0, a.work)] = (r, 0)
            for fut in wait(running, return_when=FIRST_COMPLETED)[0]:
                rel, seed = running.pop(fut)
                try:
                    out, secs = fut.result()
                except (RuntimeError, OSError, subprocess.CalledProcessError, ValueError, IndexError) as err:
                    errors[rel] = errors.get(rel, 0) + 1
                    print(f"ERROR {rel} seed {seed}: {err}", flush=True)
                    if errors[rel] < 3:
                        running[ex.submit(render, rel, seed, a.work)] = (rel, seed)
                    else:
                        failed += 1
                    continue
                if rel not in heard:
                    heard[rel] = listen(a.work / "original" / rel)
                d = diff(heard[rel], listen(out))
                tried.setdefault(rel, []).append(d)
                if d and seed is not None:
                    nxt = seed + 1 if seed + 1 < SEEDS else None
                    running[ex.submit(render, rel, nxt, a.work)] = (rel, nxt)
                    continue
                final = a.work / "final" / rel
                final.parent.mkdir(parents=True, exist_ok=True)
                log.write(json.dumps({"file": rel, "seconds": round(secs, 2), "seed": seed, "ai_restored": seed is not None,
                                      "review": seed is None, "differences": tried.pop(rel), "heard": heard.pop(rel)}, ensure_ascii=False) + "\n")
                log.flush()
                out.replace(final)
                done, audio = done + 1, audio + secs
                print(f"{time.strftime('%H:%M:%S')} {done}/{total} {rel} {'seed ' + str(seed) if seed is not None else 'NO AI, REVIEW'}"
                      f" | {audio / 60:.1f} min audio in {(time.time() - t0) / 60:.1f} min", flush=True)
    listen.p.stdin.close()
    print(f"FINISHED {done}/{total}, {failed} failed", flush=True)
    sys.exit(bool(failed))


if __name__ == "__main__":
    main()
