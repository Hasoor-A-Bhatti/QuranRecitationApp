// Theme colors shared by every canvas glass control; light/dark match the hero slider.
export type GlassThemeName = 'light' | 'dark'

export type GlassTokens = {
  /** Page color the glass refracts where nothing is drawn beneath it. */
  surface: string
  track: string
  accent: string
  accentDeep: string
  frostCenter: string
  frostEdge: string
  text: string
  textMuted: string
  well: string
}

export const glassTokens: Record<GlassThemeName, GlassTokens> = {
  light: {
    surface: '#f8fafc',
    track: 'rgba(5, 8, 22, 0.2)',
    accent: '#7c3aed',
    accentDeep: '#7c3aed',
    frostCenter: '#ffffff',
    frostEdge: '#f8fafc',
    text: '#050816',
    textMuted: 'rgba(5, 8, 22, 0.72)',
    well: 'rgba(5, 8, 22, 0.06)',
  },
  dark: {
    surface: '#050816',
    track: 'rgba(255, 255, 255, 0.24)',
    accent: '#7c3aed',
    accentDeep: '#7c3aed',
    frostCenter: '#ffffff',
    frostEdge: '#f8fafc',
    text: '#ffffff',
    textMuted: 'rgba(255, 255, 255, 0.78)',
    well: 'rgba(255, 255, 255, 0.08)',
  },
}

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h.slice(0, 6), 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}
