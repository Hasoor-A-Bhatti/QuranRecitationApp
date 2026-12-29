import { memo, useRef } from 'react';

export interface SegmentedTabOption<T extends string> {
  value: T;
  label: string;
  sublabel?: string;
  ariaLabel?: string;
  title?: string;
}

interface SegmentedTabsProps<T extends string> {
  options: SegmentedTabOption<T>[];
  value: T;
  onValueChange: (value: T) => void;
  'aria-label': string;
  size?: 'md' | 'lg' | 'bar';
  tone?: 'neutral' | 'accent';
  className?: string;
}

function SegmentedTabsInner<T extends string>({
  options,
  value,
  onValueChange,
  'aria-label': ariaLabel,
  size = 'md',
  tone = 'neutral',
  className = '',
}: SegmentedTabsProps<T>) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const activeIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  );
  const count = options.length;
  const isBar = size === 'bar';
  const trackSizeClass = isBar ? 'h-11 sm:h-12 !py-0' : '';
  const heightClass = isBar
    ? 'h-full px-1 sm:px-2'
    : size === 'lg'
      ? 'h-10 px-1.5 sm:px-2 text-[14px]'
      : 'h-9 sm:h-10 px-1.5 sm:px-2 text-[12.5px] sm:text-[13px]';
  const isAccent = tone === 'accent';

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (count <= 1) return;
    let nextIndex: number | null = null;
    if (e.key === 'ArrowRight') nextIndex = (activeIndex + 1) % count;
    else if (e.key === 'ArrowLeft') nextIndex = (activeIndex - 1 + count) % count;
    else if (e.key === 'Home') nextIndex = 0;
    else if (e.key === 'End') nextIndex = count - 1;
    if (nextIndex === null) return;
    e.preventDefault();
    const targetOption = options[nextIndex];
    if (targetOption) {
      onValueChange(targetOption.value);
      tabRefs.current[nextIndex]?.focus();
    }
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={handleKeyDown}
      className={`seg-track ${trackSizeClass} ${className}`}
    >
      <span
        aria-hidden="true"
        className={`seg-pill ${isAccent ? 'seg-pill-accent' : ''}`}
        style={{
          width: `calc((100% - 6px) / ${count})`,
          transform: `translate3d(${activeIndex * 100}%, 0, 0)`,
        }}
      />
      {options.map((option, index) => {
        const active = option.value === value;
        const hasSublabel = Boolean(option.sublabel);
        return (
          <button
            key={option.value}
            ref={(el) => {
              tabRefs.current[index] = el;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            aria-label={option.ariaLabel}
            title={option.title}
            tabIndex={active ? 0 : -1}
            onClick={() => onValueChange(option.value)}
            className={`relative z-10 flex min-w-0 flex-1 items-center justify-center whitespace-nowrap rounded-full font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${heightClass} ${
              active
                ? isAccent
                  ? 'text-white'
                  : 'text-label'
                : 'text-label-2 hover:text-label'
            }`}
          >
            {hasSublabel ? (
              <span className="flex flex-col items-center justify-center gap-[1.5px] leading-none">
                <span className="text-[11.5px] sm:text-[12.5px] font-semibold leading-[1.05]">
                  {option.label}
                </span>
                <span
                  className={`text-[9.5px] sm:text-[10.5px] font-medium leading-[1.05] tracking-[0.01em] ${
                    active ? (isAccent ? 'text-white/95' : 'text-label-2') : 'text-label-2'
                  }`}
                >
                  {option.sublabel}
                </span>
              </span>
            ) : isBar ? (
              <span className="text-[12px] sm:text-[13px] leading-none">{option.label}</span>
            ) : (
              option.label
            )}
          </button>
        );
      })}
    </div>
  );
}

export const SegmentedTabs = memo(SegmentedTabsInner) as typeof SegmentedTabsInner;
