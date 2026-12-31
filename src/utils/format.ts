import { Capacitor } from '@capacitor/core';

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;

  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatLongDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0 min';
  const totalMins = Math.round(seconds / 60);
  if (totalMins < 1) return `${Math.round(seconds)} sec`;
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hours === 0) return `${mins} min`;
  if (mins === 0) return `${hours} hr`;
  return `${hours} hr ${mins} min`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 KB';
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

const CUSTOM_AUDIO_BASE = (import.meta.env.VITE_AUDIO_BASE_URL as string | undefined)?.replace(/\/+$/, '');
const DEFAULT_NATIVE_API_BASE = 'https://quran-translation-114.vercel.app';
const API_BASE =
  ((import.meta.env.VITE_API_BASE || import.meta.env.VITE_API_BASE_URL) as string | undefined)?.replace(/\/+$/, '') ||
  (Capacitor.isNativePlatform() ? DEFAULT_NATIVE_API_BASE : '');

export function getTranslationApiBase(): string {
  return API_BASE || DEFAULT_NATIVE_API_BASE;
}

export function resolveAudioUrl(localPath: string, remoteUrl: string, forceRemote = false): string {
  if (forceRemote) return remoteUrl;
  if (CUSTOM_AUDIO_BASE) {
    const clean = localPath.replace(/^audio\//, '');
    return `${CUSTOM_AUDIO_BASE}/${clean}`;
  }
  if (Capacitor.isNativePlatform()) {
    return remoteUrl;
  }
  return `/${localPath.replace(/^\/+/, '')}`;
}

export function resolveTranslationAudioUrl(
  edition: 'urdu' | 'footnote',
  surah: number,
  ayah: number,
  format?: 'json'
): string {
  const suffix = format === 'json' ? '&format=json' : '';
  const path = `/api/r2-audio?edition=${encodeURIComponent(edition)}&surah=${surah}&ayah=${ayah}${suffix}`;
  return API_BASE ? `${API_BASE}${path}` : path;
}

export interface FootnoteAudioLookup {
  available: boolean;
  url?: string;
  source?: 'footnote_mp3' | 'footnote_wav' | 'missing';
  audioFormat?: 'mp3' | 'wav';
  needsWavClean?: boolean;
  trimStartSec: number;
  trimEndSec: number;
}

export function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}
