import { Check, ChevronDown, Languages, NotebookText, Volume2 } from 'lucide-react';
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { usePlayer } from '../context/PlayerContext';
import type { TranslationMode } from '../types/quran';
import { SegmentedTabs } from './SegmentedTabs';

export interface AudioModeOption {
  value: TranslationMode;
  shortLabel: string;
  segLabel: string;
  segSublabel?: string;
  label: string;
  description: string;
  icon: typeof Volume2;
}

export const AUDIO_MODE_OPTIONS: AudioModeOption[] = [
  {
    value: 'off',
    shortLabel: 'Arabic',
    segLabel: 'Arabic',
    label: 'Arabic Only',
    description: 'Recitation by Mishary Rashid Alafasy',
    icon: Volume2,
  },
  {
    value: 'urdu',
    shortLabel: 'Urdu',
    segLabel: 'Urdu',
    label: 'Urdu Translation',
    description: 'Clean translation after Arabic',
    icon: Languages,
  },
  {
    value: 'urdu_footnotes',
    shortLabel: 'Urdu + Notes',
    segLabel: 'Urdu',
    segSublabel: '+ Notes',
    label: 'Urdu + Footnotes',
    description: 'Adds Tafseer-e-Sagheer notes',
    icon: NotebookText,
  },
];

export function getAudioModeShortLabel(mode: TranslationMode): string {
  if (mode === 'urdu_footnotes') return 'Urdu + Notes';
  if (mode === 'urdu') return 'Urdu';
  return 'Arabic';
}

interface AudioModePickerProps {
  variant?: 'glass' | 'pill' | 'icon';
  align?: 'left' | 'right';
  direction?: 'down' | 'up';
  className?: string;
}

/**
 * Compact Apple-HIG popover selector for switching between:
 * - Arabic Only
 * - Urdu Translation (clean legacy audio)
 * - Urdu + Footnotes (clean translation + trimmed Tafseer-e-Sagheer notes)
 */
export const AudioModePicker = memo(function AudioModePicker({
  variant = 'glass',
  align = 'right',
  direction = 'down',
  className = '',
}: AudioModePickerProps) {
  const { translationMode, setTranslationMode } = usePlayer();
  const [open, setOpen] = useState(false);
  const [shiftX, setShiftX] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!open || !menuRef.current) {
      setShiftX(0);
      return;
    }
    const rect = menuRef.current.getBoundingClientRect();
    const pad = 8;
    if (rect.left < pad) {
      setShiftX(Math.ceil(pad - rect.left));
    } else if (rect.right > window.innerWidth - pad) {
      setShiftX(-Math.ceil(rect.right - (window.innerWidth - pad)));
    } else {
      setShiftX(0);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const isActive = translationMode !== 'off';
  const hasNotes = translationMode === 'urdu_footnotes';
  const currentLabel = getAudioModeShortLabel(translationMode);

  const buttonClasses =
    variant === 'icon'
      ? `liquid flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition active:scale-90 ${
          isActive ? '!text-accent' : 'text-label'
        }`
      : variant === 'pill'
        ? `flex h-10 sm:h-11 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold transition active:scale-95 ${
            isActive
              ? 'bg-accent/12 text-accent'
              : 'bg-fill text-label hover:bg-fill-2'
          }`
        : `liquid inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full pl-3 pr-2.5 text-[14px] font-semibold transition active:scale-95 ${
            isActive ? 'text-accent' : 'text-label'
          }`;

  return (
    <div ref={rootRef} className={`relative inline-flex ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Audio mode: ${currentLabel}. Change audio mode`}
        title={`Audio mode: ${currentLabel}`}
        className={buttonClasses}
      >
        {hasNotes ? (
          <NotebookText className="h-[17px] w-[17px] shrink-0" strokeWidth={2.15} />
        ) : (
          <Languages className="h-[17px] w-[17px] shrink-0" strokeWidth={2.15} />
        )}
        {variant !== 'icon' && (
          <>
            <span className="whitespace-nowrap">{currentLabel}</span>
            <ChevronDown
              className={`h-3.5 w-3.5 shrink-0 opacity-70 transition-transform duration-150 ${
                open ? 'rotate-180' : ''
              }`}
              strokeWidth={2.5}
            />
          </>
        )}
      </button>

      {open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label="Audio playback mode"
          className={`audio-mode-menu absolute z-50 w-[284px] max-w-[calc(100vw-1rem)] rounded-2xl p-1.5 ${
            direction === 'up' ? 'bottom-[calc(100%+8px)]' : 'top-[calc(100%+8px)]'
          } ${align === 'right' ? 'right-0' : 'left-0'}`}
          style={shiftX !== 0 ? { transform: `translateX(${shiftX}px)` } : undefined}
        >
          <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-label-2">
            Audio Mode
          </div>
          {AUDIO_MODE_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const selected = translationMode === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                onClick={() => {
                  setTranslationMode(opt.value);
                  setOpen(false);
                }}
                className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2.5 text-left transition-colors active:scale-[0.99] ${
                  selected ? 'bg-accent/12 text-label' : 'text-label hover:bg-fill'
                }`}
              >
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                    selected ? 'bg-accent text-white' : 'bg-fill text-label-2'
                  }`}
                >
                  <Icon className="h-4 w-4" strokeWidth={2.2} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-semibold leading-tight text-label">
                    {opt.label}
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] leading-tight text-label-2">
                    {opt.description}
                  </span>
                </span>
                {selected && (
                  <Check className="h-4 w-4 shrink-0 text-accent" strokeWidth={2.6} />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
});

/**
 * Direct 3-segment Apple-HIG audio mode bar for NowPlayingModal bottom toolbar (zero extra tap).
 */
export const AudioModeSegmented = memo(function AudioModeSegmented({
  className = '',
}: {
  className?: string;
}) {
  const { translationMode, setTranslationMode } = usePlayer();
  return (
    <SegmentedTabs
      aria-label="Audio playback mode"
      size="bar"
      tone="accent"
      value={translationMode}
      onValueChange={setTranslationMode}
      options={AUDIO_MODE_OPTIONS.map((o) => ({
        value: o.value,
        label: o.segLabel,
        sublabel: o.segSublabel,
        ariaLabel: `${o.label} — ${o.description}`,
        title: `${o.label}: ${o.description}`,
      }))}
      className={className}
    />
  );
});
