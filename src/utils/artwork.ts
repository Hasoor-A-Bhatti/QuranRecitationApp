export interface AlbumPalette {
  from: string;
  via: string;
  to: string;
  accent: string;
  ambient: string;
  patternOpacity: number;
  motif: number;
}

const PALETTES: Omit<AlbumPalette, 'motif'>[] = [
  {
    from: '#064e3b',
    via: '#065f46',
    to: '#022c22',
    accent: '#34d399',
    ambient: 'rgba(16, 185, 129, 0.34)',
    patternOpacity: 0.16,
  },
  {
    from: '#1e3a5f',
    via: '#1d4ed8',
    to: '#0f172a',
    accent: '#60a5fa',
    ambient: 'rgba(59, 130, 246, 0.32)',
    patternOpacity: 0.15,
  },
  {
    from: '#78350f',
    via: '#b45309',
    to: '#291507',
    accent: '#fbbf24',
    ambient: 'rgba(245, 158, 11, 0.32)',
    patternOpacity: 0.16,
  },
  {
    from: '#134e4a',
    via: '#0f766e',
    to: '#042f2e',
    accent: '#2dd4bf',
    ambient: 'rgba(20, 184, 166, 0.32)',
    patternOpacity: 0.15,
  },
  {
    from: '#4c1d95',
    via: '#6d28d9',
    to: '#1e1038',
    accent: '#a78bfa',
    ambient: 'rgba(139, 92, 246, 0.30)',
    patternOpacity: 0.14,
  },
  {
    from: '#7f1d1d',
    via: '#991b1b',
    to: '#2a0a0a',
    accent: '#f87171',
    ambient: 'rgba(220, 38, 38, 0.28)',
    patternOpacity: 0.15,
  },
  {
    from: '#1e293b',
    via: '#334155',
    to: '#090d16',
    accent: '#cbd5e1',
    ambient: 'rgba(148, 163, 184, 0.28)',
    patternOpacity: 0.15,
  },
  {
    from: '#14532d',
    via: '#166534',
    to: '#052e16',
    accent: '#4ade80',
    ambient: 'rgba(34, 197, 94, 0.30)',
    patternOpacity: 0.16,
  },
  {
    from: '#701a75',
    via: '#86198f',
    to: '#27072b',
    accent: '#e879f9',
    ambient: 'rgba(192, 38, 211, 0.28)',
    patternOpacity: 0.14,
  },
  {
    from: '#164e63',
    via: '#0e7490',
    to: '#082633',
    accent: '#22d3ee',
    ambient: 'rgba(6, 182, 212, 0.32)',
    patternOpacity: 0.15,
  },
  {
    from: '#7c2d12',
    via: '#9a3412',
    to: '#2b0f06',
    accent: '#fb923c',
    ambient: 'rgba(234, 88, 12, 0.30)',
    patternOpacity: 0.15,
  },
  {
    from: '#312e81',
    via: '#4338ca',
    to: '#131136',
    accent: '#818cf8',
    ambient: 'rgba(99, 102, 241, 0.30)',
    patternOpacity: 0.14,
  },
];

export function getAlbumPalette(surahNumber: number): AlbumPalette {
  const safeNum = Number.isFinite(surahNumber) && surahNumber >= 1 ? Math.floor(surahNumber) : 1;
  const index = (safeNum - 1) % PALETTES.length;
  return {
    ...PALETTES[index],
    motif: (safeNum - 1) % 4,
  };
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Generate a crisp SVG data URL for OS lock-screen / Media Session artwork. */
export function getMediaArtworkUrl(
  surahNumber: number,
  name: string,
  arabicName: string
): string {
  const palette = getAlbumPalette(surahNumber);
  const safeName = escapeXml(name);
  const safeArabic = escapeXml(arabicName);
  const numStr = String(surahNumber).padStart(3, '0');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${palette.from}"/>
        <stop offset="55%" stop-color="${palette.via}"/>
        <stop offset="100%" stop-color="${palette.to}"/>
      </linearGradient>
    </defs>
    <rect width="512" height="512" fill="url(#bg)"/>
    <circle cx="256" cy="256" r="196" fill="none" stroke="${palette.accent}" stroke-opacity="0.22" stroke-width="2"/>
    <rect x="116" y="116" width="280" height="280" rx="20" fill="none" stroke="${palette.accent}" stroke-opacity="0.18" stroke-width="2" transform="rotate(45 256 256)"/>
    <rect x="116" y="116" width="280" height="280" rx="20" fill="none" stroke="${palette.accent}" stroke-opacity="0.18" stroke-width="2"/>
    <text x="48" y="76" font-family="sans-serif" font-size="26" font-weight="700" fill="${palette.accent}" letter-spacing="4">${numStr}</text>
    <text x="256" y="268" text-anchor="middle" font-family="serif" font-size="88" font-weight="700" fill="#ffffff">${safeArabic}</text>
    <text x="256" y="346" text-anchor="middle" font-family="sans-serif" font-size="30" font-weight="600" fill="#f4f4f5">${safeName}</text>
    <text x="256" y="392" text-anchor="middle" font-family="sans-serif" font-size="20" fill="#d4d4d8" fill-opacity="0.8">Mishary Rashid Alafasy</text>
  </svg>`;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
