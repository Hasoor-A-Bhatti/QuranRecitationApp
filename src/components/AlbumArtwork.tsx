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
    radius: 'rounded-lg',
  },
  lg: {
    container: 'h-44 w-44 sm:h-52 sm:w-52 lg:h-56 lg:w-56',
    arabic: 'text-5xl sm:text-6xl',
    badge: 'text-xs px-2.5 py-1 top-3.5 left-3.5',
    subtitle: 'text-xs bottom-3.5 inset-x-4',
    radius: 'rounded-xl',
  },
  xl: {
    container: 'aspect-square',
    arabic: 'text-[clamp(1.25rem,22cqw,3.5rem)]',
    badge: 'text-[clamp(9px,5.5cqw,12px)] px-2 py-0.5 top-[6%] left-[6%]',
    subtitle: 'text-[clamp(10px,6.2cqw,14px)] bottom-[6%] inset-x-3',
    radius: 'rounded-xl',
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
  // Let callers override the corner radius without fighting the size default.
  const radius = /(^|\s)rounded(-|\s|$)/.test(className) ? '' : styles.radius;

  return (
    <div
      className={`@container relative shrink-0 overflow-hidden select-none ring-[0.5px] ring-white/10 ${styles.container} ${radius} ${className}`}
      style={{
        containerType: 'inline-size',
        backgroundColor: palette.from,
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

      {/* Chapter number pill */}
      {showBadge && styles.badge !== 'hidden' && (
        <span
          className={`absolute rounded-full bg-black/20 font-semibold tracking-widest text-white/85 ${styles.badge}`}
        >
          {padded}
        </span>
      )}

      {/* Centered Arabic Surah calligraphy */}
      <div className="relative z-10 flex h-full w-full items-center justify-center px-2 text-center">
        <span
          dir="rtl"
          className={`font-arabic font-bold leading-tight text-white ${styles.arabic}`}
        >
          {arabicName}
        </span>
      </div>

      {/* Bottom English chapter label on larger covers */}
      {styles.subtitle !== 'hidden' && (
        <div
          className={`absolute truncate text-center font-medium tracking-wide text-white/75 ${styles.subtitle}`}
        >
          {name}
        </div>
      )}
    </div>
  );
}
