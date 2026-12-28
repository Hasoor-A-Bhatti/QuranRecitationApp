'use client'

// GlassSelect — a select whose list is one body of liquid glass with its trigger: it swells out
// of the whole button, holds on by a neck that thins and snaps, and closes by the same motion
// played backwards (GlassPopup, `glass-popup.tsx`).
//
//   <GlassSelect label="Role" placeholder="Pick a role" options={[{ value: 'admin', label: 'Admin' }]} />
//
// UI SDK owns the behaviour (keyboard, typeahead, focus, the top layer, positioning, ARIA); the
// kit's engine owns the material. Needs @ui-sdk/core and @ui-sdk/react.
// Without WebGL2 it is a plain frosted list.

import { Select, SelectContent, SelectItem, SelectLabel, SelectList, SelectTrigger, SelectValue } from '@ui-sdk/react/select'
import type { CSSProperties, ReactNode } from 'react'

import type { GlassTempo } from './engine'
import { GlassPopupAnchor, GlassPopupSurface, useGlassPopup } from './glass-popup'

export type GlassSelectOption = { value: string; label: ReactNode; disabled?: boolean }

export type GlassSelectProps = {
  label?: ReactNode
  options: GlassSelectOption[]
  value?: string | null
  defaultValue?: string | null
  onValueChange?: (value: string | null) => void
  placeholder?: string
  ariaLabel?: string
  disabled?: boolean
  name?: string
  /** `quick`: it opens in 250 ms and shuts in 200 (Emil Kowalski's timings for a list that opens), the same motion played faster. Default: the page's tempo (`setGlassTempo`), else `default`, the time it was made with. */
  tempo?: GlassTempo
  className?: string
}

export function GlassSelect({ label, options, value, defaultValue, onValueChange, placeholder, ariaLabel, disabled, name, tempo, className = '' }: GlassSelectProps) {
  const popup = useGlassPopup({ matchWidth: true, tempo })
  const controlled = value !== undefined ? { value } : {}
  const initial = defaultValue !== undefined ? { defaultValue } : {}

  return (
    <Select
      {...controlled}
      {...initial}
      onValueChange={(next: unknown) => onValueChange?.((next as string | null) ?? null)}
      placeholder={placeholder}
      disabled={disabled}
      name={name}
    >
      <div className={`flex flex-col gap-1.5 ${className}`}>
        {label && <SelectLabel className="text-xs font-bold text-white/80">{label}</SelectLabel>}
        <SelectTrigger
          data-glass-host=""
          aria-label={ariaLabel}
          style={{ '--glass-tint': '#050816' } as CSSProperties}
          className="flex h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-2xl border border-white/24 bg-[#050816] pr-3.5 pl-4 text-sm font-semibold text-white outline-none select-none focus-visible:ring-2 focus-visible:ring-[#7c3aed] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <GlassPopupAnchor popup={popup} />
          <span className="min-w-0 flex-1 truncate text-left text-white [&_[data-placeholder]]:text-white/70">
            <SelectValue />
          </span>
          <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4 shrink-0 text-white/80">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </SelectTrigger>
      </div>
      <SelectContent
        data-glass-popup=""
        data-glass-skip=""
        sideOffset={10}
        style={{ '--glass-tint': '#050816' } as CSSProperties}
        className="z-50 rounded-3xl border border-white/24 bg-[#050816] p-1.5 text-sm text-white shadow-[0_24px_56px_-12px_rgba(5,8,22,0.75)] outline-none"
      >
        <GlassPopupSurface popup={popup} />
        <SelectList className="max-h-72 overflow-y-auto rounded-[18px] outline-none">
          {options.map((o, i) => (
            <SelectItem
              key={o.value}
              value={o.value}
              disabled={o.disabled}
              style={{ '--glass-i': i } as CSSProperties}
              className="relative flex h-10 cursor-pointer items-center rounded-2xl px-3.5 font-medium text-white outline-none select-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40 data-[highlighted]:bg-[#7c3aed] data-[highlighted]:text-white data-[selected]:bg-white/12 data-[selected]:font-bold"
            >
              <span className="truncate">{o.label}</span>
            </SelectItem>
          ))}
        </SelectList>
      </SelectContent>
    </Select>
  )
}

export default GlassSelect
