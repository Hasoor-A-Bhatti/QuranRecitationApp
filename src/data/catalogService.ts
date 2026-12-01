import type { AlbumManifest, Catalog, QueueTrack } from '../types/quran';

let catalogPromise: Promise<Catalog> | null = null;
const albumCache = new Map<string, Promise<AlbumManifest>>();

export async function fetchCatalog(): Promise<Catalog> {
  if (!catalogPromise) {
    catalogPromise = fetch('/data/albums.json')
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`Failed to load Quran catalog (${res.status})`);
        }
        return (await res.json()) as Catalog;
      })
      .catch((err) => {
        catalogPromise = null;
        throw err;
      });
  }
  return catalogPromise;
}

export async function fetchAlbumManifest(slug: string): Promise<AlbumManifest> {
  let cached = albumCache.get(slug);
  if (!cached) {
    cached = fetch(`/data/albums/${slug}.json`)
      .then(async (res) => {
        if (!res.ok) {
          // Fallback to local audio folder path if needed
          const alt = await fetch(`/audio/albums/${slug}/album.json`);
          if (!alt.ok) {
            throw new Error(`Failed to load chapter album "${slug}" (${res.status})`);
          }
          return (await alt.json()) as AlbumManifest;
        }
        return (await res.json()) as AlbumManifest;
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
