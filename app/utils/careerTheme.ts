import type { CSSProperties } from 'vue'
import {
  CAREER_BRAND_FALLBACK_ACCENT,
  CAREER_THEME_FONT_META,
  CAREER_THEME_RADIUS_META,
  DEFAULT_CAREER_THEME,
  contrastForeground,
  hexToRgb,
  type CareerTheme,
  type CareerThemeAppearance,
  type CareerThemePreset,
} from '~~/shared/career-site'

/**
 * Turn a career theme into the CSS custom properties the renderer reads.
 * Every visual decision on the public page flows through these variables so
 * the builder preview and the live page can't drift.
 */

interface Palette {
  bg: string
  alt: string
  surface: string
  text: string
  muted: string
  border: string
}

const PALETTES: Record<CareerThemeAppearance, Record<CareerThemePreset, Palette>> = {
  light: {
    corporate: { bg: '#ffffff', alt: '#f5f7fa', surface: '#ffffff', text: '#0f172a', muted: '#4b5563', border: '#e2e8f0' },
    minimal: { bg: '#ffffff', alt: '#fafafa', surface: '#ffffff', text: '#111111', muted: '#5b5b5b', border: '#ececec' },
    bold: { bg: '#ffffff', alt: '#f3f4f6', surface: '#ffffff', text: '#0a0a0a', muted: '#3f3f46', border: '#e4e4e7' },
    warm: { bg: '#fdfbf7', alt: '#f6f1e9', surface: '#fffdf9', text: '#2b2521', muted: '#6b5f57', border: '#eadfd2' },
  },
  dark: {
    corporate: { bg: '#0b1220', alt: '#111a2c', surface: '#151f33', text: '#e6ebf5', muted: '#a0aabf', border: '#223049' },
    minimal: { bg: '#0f0f0f', alt: '#161616', surface: '#1b1b1b', text: '#f2f2f2', muted: '#a8a8a8', border: '#2a2a2a' },
    bold: { bg: '#09090b', alt: '#121215', surface: '#18181c', text: '#fafafa', muted: '#a1a1aa', border: '#27272a' },
    warm: { bg: '#1a1613', alt: '#221d19', surface: '#2a241f', text: '#f3ece4', muted: '#bdb0a2', border: '#3a322b' },
  },
}

const TYPOGRAPHY: Record<CareerThemePreset, { weight: string; tracking: string; heroScale: string }> = {
  corporate: { weight: '600', tracking: '-0.022em', heroScale: '1' },
  minimal: { weight: '500', tracking: '-0.012em', heroScale: '0.95' },
  bold: { weight: '800', tracking: '-0.035em', heroScale: '1.15' },
  warm: { weight: '600', tracking: '-0.015em', heroScale: '1' },
}

/**
 * OKLCH lightness (0–1), chroma and hue (0–360) of an sRGB colour. OKLCH is
 * perceptually uniform, so shifting L or H by a fixed amount looks the same
 * on every brand — the gradients below lean on that to build clean tints
 * instead of the grey mid-tones you get from mixing in sRGB or HSL.
 */
function hexToOklch(hex: string): [number, number, number] {
  const [r, g, b] = hexToRgb(hex).map((c) => {
    const v = c / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  const C = Math.hypot(A, B)
  const H = C < 1e-4 ? 0 : ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360
  return [L, C, H]
}

/**
 * The dark brand surfaces (apply section, image-less hero) keep the accent's
 * hue but pin OKLCH lightness to this band: dark enough for white text on any
 * brand, light enough that the brand still reads as itself. Chroma is capped
 * so a neon accent settles into a rich, not garish, surface.
 */
const DEEP = { minL: 0.38, maxL: 0.5, maxC: 0.17 }

export function resolveCareerTheme(theme?: Partial<CareerTheme> | null): CareerTheme {
  return { ...DEFAULT_CAREER_THEME, ...(theme ?? {}) }
}

export function careerThemeStyle(input?: Partial<CareerTheme> | null): CSSProperties {
  const theme = resolveCareerTheme(input)
  const accent = theme.accentColor?.trim() || CAREER_BRAND_FALLBACK_ACCENT
  const [r, g, b] = hexToRgb(accent)
  const [okL, okC, okH] = hexToOklch(accent)
  const deepL = Math.min(DEEP.maxL, Math.max(DEEP.minL, okL))
  const deepC = Math.min(DEEP.maxC, okC)
  const palette = PALETTES[theme.appearance][theme.preset]
  const type = TYPOGRAPHY[theme.preset]
  const fonts = CAREER_THEME_FONT_META[theme.font]

  return {
    '--cs-accent': accent,
    '--cs-accent-fg': contrastForeground(accent),
    '--cs-accent-soft': `rgba(${r}, ${g}, ${b}, ${theme.appearance === 'dark' ? 0.18 : 0.1})`,
    '--cs-accent-ring': `rgba(${r}, ${g}, ${b}, 0.35)`,
    '--cs-accent-rgb': `${r}, ${g}, ${b}`,
    '--cs-accent-ok-l': deepL.toFixed(3),
    '--cs-accent-ok-c': deepC.toFixed(4),
    '--cs-accent-ok-h': okH.toFixed(1),
    '--cs-accent-deep': `oklch(${deepL.toFixed(3)} ${deepC.toFixed(4)} ${okH.toFixed(1)})`,
    '--cs-bg': palette.bg,
    '--cs-bg-alt': palette.alt,
    '--cs-surface': palette.surface,
    '--cs-text': palette.text,
    '--cs-muted': palette.muted,
    '--cs-border': palette.border,
    '--cs-radius': CAREER_THEME_RADIUS_META[theme.radius].value,
    '--cs-font-heading': fonts.heading,
    '--cs-font-body': fonts.body,
    '--cs-heading-weight': type.weight,
    '--cs-heading-tracking': type.tracking,
    '--cs-hero-scale': type.heroScale,
    'colorScheme': theme.appearance,
  } as CSSProperties
}

/**
 * The slice of the theme the logo lockup needs — accent and corner radius —
 * for hosts that draw it *outside* the `.cs` scope (the classic job and apply
 * pages, the dashboard previews). Without these the lockup falls back to
 * product tokens, so the same logo would be plated in Reqcore blue with a
 * dashboard corner while the career site draws it in the org's own accent.
 */
export function careerBrandVars(input?: Partial<CareerTheme> | null): CSSProperties {
  const theme = resolveCareerTheme(input)
  const accent = theme.accentColor?.trim() || CAREER_BRAND_FALLBACK_ACCENT
  return {
    '--cs-accent': accent,
    '--cs-accent-fg': contrastForeground(accent),
    '--cs-radius': CAREER_THEME_RADIUS_META[theme.radius].value,
  } as CSSProperties
}
