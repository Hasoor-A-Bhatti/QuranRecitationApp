import type { AlbumManifest, Catalog, QueueTrack } from '../types/quran';

let catalogPromise: Promise<Catalog> | null = null;
const albumCache = new Map<string, Promise<AlbumManifest>>();
const VALID_SLUG_RE = /^[a-z0-9-]+$/i;

function isValidCatalog(data: unknown): data is Catalog {
  return Boolean(data && typeof data === 'object' && Array.isArray((data as Catalog).albums));
}

function isValidAlbumManifest(data: unknown): data is AlbumManifest {
  return Boolean(
    data &&
      typeof data === 'object' &&
      typeof (data as AlbumManifest).slug === 'string' &&
      Array.isArray((data as AlbumManifest).tracks)
  );
}

async function tryReadJson(res: Response): Promise<unknown | null> {
  if (!res.ok) return null;
  try {
    return await res.json();
  } catch {
    return null;
  }
}

export async function fetchCatalog(): Promise<Catalog> {
  if (!catalogPromise) {
    catalogPromise = fetch('/data/albums.json')
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`Failed to load Quran catalog (${res.status})`);
        }
        const data: unknown = await res.json();
        if (!isValidCatalog(data)) {
          throw new Error('Invalid Quran catalog format');
        }
        return data;
      })
      .catch((err) => {
        catalogPromise = null;
        throw err;
      });
  }
  return catalogPromise;
}

export async function fetchAlbumManifest(slug: string): Promise<AlbumManifest> {
  if (!VALID_SLUG_RE.test(slug)) {
    throw new Error(`Invalid chapter identifier "${slug}"`);
  }

  let cached = albumCache.get(slug);
  if (!cached) {
    const safeSlug = encodeURIComponent(slug);
    cached = fetch(`/data/albums/${safeSlug}.json`)
      .then(async (res) => {
        const primary = await tryReadJson(res);
        if (isValidAlbumManifest(primary)) {
          return primary;
        }
        // Fallback to local audio folder path if needed
        const alt = await fetch(`/audio/albums/${safeSlug}/album.json`);
        const fallback = await tryReadJson(alt);
        if (isValidAlbumManifest(fallback)) {
          return fallback;
        }
        throw new Error(`Failed to load chapter album "${slug}" (${res.status})`);
      })
      .catch((err) => {
        albumCache.delete(slug);
        throw err;
      });
    albumCache.set(slug, cached);
  }
  return cached;
}

export function buildAlbumQueue(manifest: AlbumManifest): QueueTrack[] {
  return manifest.tracks.map((t) => ({
    id: `${manifest.slug}-${String(t.ayah).padStart(3, '0')}`,
    albumSlug: manifest.slug,
    albumNumber: manifest.number,
    albumName: manifest.name,
    albumArabicName: manifest.arabicName,
    albumEnglishTitle: manifest.englishTitle,
    surah: t.surah,
    ayah: t.ayah,
    trackNumber: t.trackNumber,
    verseKey: t.verseKey,
    title: `Verse ${t.ayah}`,
    subtitle: `${manifest.name} • Ayah ${t.verseKey}`,
    arabicText: t.arabicText || '',
    segments: t.segments,
    filename: t.filename,
    path: t.path,
    remoteUrl: t.remoteUrl,
    sizeBytes: t.sizeBytes,
    durationSeconds: t.durationSeconds,
    durationFormatted: t.durationFormatted,
  }));
}
