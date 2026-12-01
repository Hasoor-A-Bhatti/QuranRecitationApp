import { getAlbumPalette } from '../utils/artwork';

type ArtworkSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

interface AlbumArtworkProps {
  number: number;
  name: string;
  arabicName: string;
  size?: ArtworkSize;
  className?: string;
  showBadge?: boolean;
}

const SIZE_STYLES: Record<
  ArtworkSize,
  {
    container: string;
    arabic: string;
    badge: string;
    subtitle: string;
    radius: string;
  }
> = {
  xs: {
    container: 'h-10 w-10',
    arabic: 'text-[13px]',
    badge: 'hidden',
    subtitle: 'hidden',
    radius: 'rounded-md',
  },
  sm: {
    container: 'h-12 w-12',
    arabic: 'text-[15px]',
    badge: 'hidden',
    subtitle: 'hidden',
    radius: 'rounded-lg',
  },
  md: {
    container: 'aspect-square w-full',
    arabic: 'text-[clamp(1.35rem,20cqw,2.25rem)]',
    badge: 'text-[10px] px-2 py-0.5 top-2 left-2 sm:top-2.5 sm:left-2.5',
    subtitle: 'text-[11px] bottom-2 sm:bottom-2.5 inset-x-2.5 sm:inset-x-3',
    radius: 'rounded-xl',
  },
  lg: {
    container: 'h-44 w-44 sm:h-52 sm:w-52 lg:h-56 lg:w-56',
    arabic: 'text-5xl sm:text-6xl',
    badge: 'text-xs px-2.5 py-1 top-3.5 left-3.5',
    subtitle: 'text-xs bottom-3.5 inset-x-4',
    radius: 'rounded-2xl',
  },
  xl: {
    container: 'aspect-square',
    arabic: 'text-[clamp(1.25rem,22cqw,3.5rem)]',
    badge: 'text-[clamp(9px,5.5cqw,12px)] px-2 py-0.5 top-[6%] left-[6%]',
    subtitle: 'text-[clamp(10px,6.2cqw,14px)] bottom-[6%] inset-x-3',
    radius: 'rounded-3xl',
  },
};

export function AlbumArtwork({
  number,
  name,
  arabicName,
  size = 'md',
  className = '',
  showBadge = true,
}: AlbumArtworkProps) {
  const palette = getAlbumPalette(number);
  const styles = SIZE_STYLES[size];
  const padded = String(number).padStart(3, '0');

  return (
    <div
      className={`@container relative shrink-0 overflow-hidden select-none shadow-lg ring-1 ring-white/10 ${styles.container} ${styles.radius} ${className}`}
      style={{
        containerType: 'inline-size',
        background: `radial-gradient(circle at 22% 18%, ${palette.via} 0%, ${palette.from} 48%, ${palette.to} 100%)`,
      }}
    >
      {/* Subtle geometric Islamic octagram watermark */}
      <svg
        viewBox="0 0 200 200"
        className="pointer-events-none absolute inset-0 h-full w-full"
        style={{ opacity: palette.patternOpacity }}
        aria-hidden="true"
      >
        <circle cx="100" cy="100" r="82" fill="none" stroke={palette.accent} strokeWidth="1" />
        <circle cx="100" cy="100" r="64" fill="none" stroke={palette.accent} strokeWidth="0.75" strokeDasharray="3 4" />
        {palette.motif % 2 === 0 ? (
          <>
            <rect
              x="44"
              y="44"
              width="112"
              height="112"
              rx="6"
              fill="none"
              stroke={palette.accent}
              strokeWidth="1"
            />
            <rect
              x="44"
              y="44"
              width="112"
              height="112"
              rx="6"
              fill="none"
              stroke={palette.accent}
              strokeWidth="1"
              transform="rotate(45 100 100)"
            />
          </>
        ) : (
          <>
            <polygon
              points="100,20 170,140 30,140"
              fill="none"
              stroke={palette.accent}
              strokeWidth="1"
            />
            <polygon
              points="100,180 170,60 30,60"
              fill="none"
              stroke={palette.accent}
              strokeWidth="1"
            />
          </>
        )}
      </svg>

      {/* Soft top sheen */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(155deg, rgba(255,255,255,0.16) 0%, rgba(255,255,255,0) 46%, rgba(0,0,0,0.34) 100%)',
        }}
      />

      {/* Chapter number pill */}
      {showBadge && styles.badge !== 'hidden' && (
        <span
          className={`absolute rounded-full bg-black/35 font-semibold tracking-widest backdrop-blur-md ring-1 ring-white/15 ${styles.badge}`}
          style={{ color: palette.accent }}
        >
          {padded}
        </span>
      )}

      {/* Centered Arabic Surah calligraphy */}
      <div className="relative z-10 flex h-full w-full items-center justify-center px-2 text-center">
        <span
          dir="rtl"
          className={`font-arabic font-bold leading-tight text-white drop-shadow-[0_3px_12px_rgba(0,0,0,0.45)] ${styles.arabic}`}
        >
          {arabicName}
        </span>
      </div>

      {/* Bottom English chapter label on larger covers */}
      {styles.subtitle !== 'hidden' && (
        <div
          className={`absolute truncate text-center font-medium tracking-wide text-white/80 drop-shadow ${styles.subtitle}`}
        >
          {name}
        </div>
      )}
    </div>
  );
}
