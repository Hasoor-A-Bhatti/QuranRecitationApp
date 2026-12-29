import { memo } from 'react';

export interface SegmentedTabOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedTabsProps<T extends string> {
  options: SegmentedTabOption<T>[];
  value: T;
  onValueChange: (value: T) => void;
  'aria-label': string;
  size?: 'md' | 'lg';
  className?: string;
}

function SegmentedTabsInner<T extends string>({
  options,
  value,
  onValueChange,
  'aria-label': ariaLabel,
  size = 'md',
  className = '',
}: SegmentedTabsProps<T>) {
  const activeIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  );
  const count = options.length;
  const heightClass = size === 'lg' ? 'h-10 text-[14px]' : 'h-9 text-[13px]';

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`seg-track ${className}`}
    >
      <span
        aria-hidden="true"
        className="seg-pill"
        style={{
          width: `calc((100% - 6px) / ${count})`,
          transform: `translate3d(${activeIndex * 100}%, 0, 0)`,
        }}
      />
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onValueChange(option.value)}
            className={`relative z-10 flex flex-1 items-center justify-center whitespace-nowrap rounded-full px-2 font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${heightClass} ${
              active ? 'text-label' : 'text-label-2 hover:text-label'
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export const SegmentedTabs = memo(SegmentedTabsInner) as typeof SegmentedTabsInner;
