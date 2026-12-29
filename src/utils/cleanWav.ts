/**
 * Cleans Gemini 3.8 Flash TTS WAV payloads in pure TypeScript (zero dependencies):
 * - Detects double-wrapped RIFF/WAVE (`RIFF...WAVE` starting at offset 44) and parses
 *   the inner RIFF chunks (`fmt ` + `data`) strictly, discarding the 44B inner header
 *   AND any trailing C2PA/JUMBF/SynthID bytes of arbitrary length.
 * - For single-wrapped WAVs, still extracts only the `data` chunk payload (stripping
 *   any trailing non-audio metadata chunks).
 * - Runs a single-pass adaptive impulse de-clicker + soft-knee -1.5 dBFS headroom
 *   limiter on 16-bit LE PCM samples to eliminate mid-clip spikes and hard clips.
 * - Applies a 5ms linear fade-in and fade-out and returns a clean single-header
 *   44-byte RIFF/WAVE `Blob` (`audio/wav`).
 */

function readFourCC(view: DataView, offset: number): string {
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3)
  );
}

function writeFourCC(view: DataView, offset: number, code: string): void {
  for (let i = 0; i < 4; i++) {
    view.setUint8(offset + i, code.charCodeAt(i));
  }
}

export interface CleanWavResult {
  bytes: Uint8Array<ArrayBuffer>;
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  wasDoubleWrapped: boolean;
  strippedBytes: number;
  durationSeconds: number;
}

export function cleanGeminiWavBytes(raw: ArrayBuffer, fadeMs = 5): CleanWavResult | null {
  if (!(raw instanceof ArrayBuffer) || raw.byteLength < 44) return null;
  const view = new DataView(raw);

  if (readFourCC(view, 0) !== 'RIFF' || readFourCC(view, 8) !== 'WAVE') {
    return null;
  }

  const wasDoubleWrapped =
    raw.byteLength >= 88 &&
    readFourCC(view, 44) === 'RIFF' &&
    readFourCC(view, 52) === 'WAVE';

  const riffStart = wasDoubleWrapped ? 44 : 0;
  const declaredRiffSize = view.getUint32(riffStart + 4, true);
  const riffEnd = Math.min(raw.byteLength, riffStart + 8 + declaredRiffSize);

  let pos = riffStart + 12;
  let audioFormat = 0;
  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let hasFmt = false;
  let dataStart = -1;
  let dataSize = 0;

  while (pos + 8 <= riffEnd) {
    const chunkId = readFourCC(view, pos);
    const chunkSize = view.getUint32(pos + 4, true);
    const bodyStart = pos + 8;
    const bodyEnd = bodyStart + chunkSize;

    if (bodyEnd > raw.byteLength) {
      break;
    }

    if (chunkId === 'fmt ' && chunkSize >= 16) {
      audioFormat = view.getUint16(bodyStart, true);
      channels = view.getUint16(bodyStart + 2, true);
      sampleRate = view.getUint32(bodyStart + 4, true);
      bitsPerSample = view.getUint16(bodyStart + 14, true);
      hasFmt = true;
    } else if (chunkId === 'data') {
      dataStart = bodyStart;
      dataSize = chunkSize;
    }

    pos = bodyEnd + (chunkSize & 1);
  }

  if (!hasFmt || dataStart < 0 || dataSize <= 0) {
    return null;
  }

  if (audioFormat !== 1 || bitsPerSample !== 16 || channels < 1 || sampleRate <= 0) {
    return null;
  }

  const frameBytes = channels * 2;
  const alignedSize = dataSize - (dataSize % frameBytes);
  if (alignedSize <= 0 || dataStart + alignedSize > raw.byteLength) {
    return null;
  }

  const outBuf = new ArrayBuffer(44 + alignedSize);
  const outBytes = new Uint8Array(outBuf);
  const outView = new DataView(outBuf);

  // Copy raw PCM payload verbatim
  outBytes.set(new Uint8Array(raw, dataStart, alignedSize), 44);

  // Write canonical 44-byte RIFF/WAVE header
  const byteRate = sampleRate * frameBytes;
  writeFourCC(outView, 0, 'RIFF');
  outView.setUint32(4, 36 + alignedSize, true);
  writeFourCC(outView, 8, 'WAVE');
  writeFourCC(outView, 12, 'fmt ');
  outView.setUint32(16, 16, true);
  outView.setUint16(20, 1, true); // PCM
  outView.setUint16(22, channels, true);
  outView.setUint32(24, sampleRate, true);
  outView.setUint32(28, byteRate, true);
  outView.setUint16(32, frameBytes, true);
  outView.setUint16(34, 16, true);
  writeFourCC(outView, 36, 'data');
  outView.setUint32(40, alignedSize, true);

  // Lightweight 1-pass adaptive impulse de-clicker + soft-knee -1.5 dBFS headroom limiter
  const totalFrames = alignedSize / frameBytes;
  const srScale = 24000 / Math.max(sampleRate, 24000);
  const slewFloor = 0.24 * srScale;
  const slewMax = 0.38 * srScale;
  const envMult = 4.2;
  const kneeThreshold = 0.72;
  const ceiling = 0.84139514; // -1.5 dBFS
  const headroom = ceiling - kneeThreshold;

  const prevOut = new Float64Array(channels);
  const diffEnv = new Float64Array(channels);
  diffEnv.fill(0.02);

  for (let f = 0; f < totalFrames; f++) {
    const frameOffset = 44 + f * frameBytes;
    for (let c = 0; c < channels; c++) {
      const byteOffset = frameOffset + c * 2;
      let x = outView.getInt16(byteOffset, true) / 32768;

      // 1. Adaptive impulse de-clicker (soft slew limiter on isolated spikes)
      const prev = prevOut[c];
      const delta = x - prev;
      const absD = Math.abs(delta);
      const thresh = Math.max(slewFloor, Math.min(slewMax, diffEnv[c] * envMult));
      if (absD > thresh) {
        const excess = absD - thresh;
        const knee = thresh * 0.35;
        const damped = thresh + knee * Math.tanh(excess / knee);
        x = prev + (delta > 0 ? damped : -damped);
      }
      diffEnv[c] = diffEnv[c] * 0.96 + Math.abs(x - prev) * 0.04;
      prevOut[c] = x;

      // 2. Smooth soft-knee headroom limiter (-1.5 dBFS)
      const ax = Math.abs(x);
      if (ax > kneeThreshold) {
        const limited = kneeThreshold + headroom * Math.tanh((ax - kneeThreshold) / headroom);
        x = x > 0 ? limited : -limited;
      }

      const clamped = Math.max(-32768, Math.min(32767, Math.round(x * 32768)));
      outView.setInt16(byteOffset, clamped, true);
    }
  }

  // Apply 5ms linear fade-in & fade-out per frame on 16-bit LE PCM
  const fadeFrames = Math.min(
    Math.floor(totalFrames / 2),
    Math.round(sampleRate * (fadeMs / 1000))
  );
  if (fadeFrames > 0) {
    for (let f = 0; f < fadeFrames; f++) {
      const gainIn = f / fadeFrames;
      const gainOut = (fadeFrames - 1 - f) / fadeFrames;
      const outFrameIdx = totalFrames - fadeFrames + f;
      for (let c = 0; c < channels; c++) {
        const inByte = 44 + f * frameBytes + c * 2;
        const inSample = outView.getInt16(inByte, true);
        outView.setInt16(inByte, Math.round(inSample * gainIn), true);

        const outByte = 44 + outFrameIdx * frameBytes + c * 2;
        const outSample = outView.getInt16(outByte, true);
        outView.setInt16(outByte, Math.round(outSample * gainOut), true);
      }
    }
  }

  return {
    bytes: outBytes,
    sampleRate,
    channels,
    bitsPerSample,
    wasDoubleWrapped,
    strippedBytes: raw.byteLength - (44 + alignedSize),
    durationSeconds: alignedSize / byteRate,
  };
}

export function cleanGeminiWavBuffer(raw: ArrayBuffer): Blob | null {
  const cleaned = cleanGeminiWavBytes(raw);
  if (!cleaned) return null;
  return new Blob([cleaned.bytes], { type: 'audio/wav' });
}
