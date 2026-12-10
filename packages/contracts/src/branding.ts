import type { EventCustomization, EventProfile, ThemeColors } from './schemas';

/** WCAG 2.x relative luminance of a #rrggbb colour. */
export function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const toHex = (rgb: number[]) => `#${rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;
const rgbOf = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** Mixes `hex` towards `toward` by t (0..1). */
export function mix(hex: string, toward: string, t: number): string {
  const a = rgbOf(hex);
  const b = rgbOf(toward);
  return toHex(a.map((v, i) => v + (b[i]! - v) * t));
}

/** The first shade of `hex` towards `toward` (in 5 % steps) that reaches `min` contrast with `against`. */
export function shadeFor(hex: string, toward: '#000000' | '#ffffff', against: string, min: number): string {
  for (let t = 0; t <= 1.0001; t += 0.05) {
    const c = mix(hex, toward, t);
    if (contrastRatio(c, against) >= min) return c;
  }
  return toward;
}

/**
 * The theme colours for chosen primary / accent / stage colours. The chosen
 * colours are used as given; the shades that must stay readable are derived:
 * a dark primary for white button text, a light accent, a stage background
 * dark enough for white text, and a slightly lighter stage panel.
 */
export function themeFor(base: ThemeColors, c: Pick<EventCustomization, 'primaryColor' | 'accentColor' | 'stageColor'>): ThemeColors {
  const out = { ...base };
  if (c.primaryColor) {
    out.brandOrange = c.primaryColor.toLowerCase();
    out.brandOrangeDark = shadeFor(c.primaryColor, '#000000', base.textOnDark, 4.5);
  }
  if (c.accentColor) {
    out.brandGold = c.accentColor.toLowerCase();
    out.brandGoldLight = mix(c.accentColor, '#ffffff', 0.65);
  }
  if (c.stageColor) {
    out.stageBackground = shadeFor(c.stageColor, '#000000', base.textOnDark, 7);
    out.stagePanel = mix(out.stageBackground, '#ffffff', 0.08);
    if (contrastRatio(base.textOnDark, out.stagePanel) < 4.5) out.stagePanel = out.stageBackground;
  }
  return out;
}

export interface ColorCheck {
  ok: boolean;
  message: string;
}

/**
 * Readability problems with chosen colours (shown in the operator console;
 * they never block saving). Text on the primary and accent colours is the
 * profile's dark text colour; both must stand out on the stage background.
 */
export function colorWarnings(theme: ThemeColors): string[] {
  const w: string[] = [];
  if (contrastRatio(theme.textPrimary, theme.brandOrange) < 4.5) w.push('Primary colour is too dark for the dark text drawn on it. Pick a lighter shade.');
  if (contrastRatio(theme.textPrimary, theme.brandGold) < 4.5) w.push('Accent colour is too dark for the dark text drawn on it. Pick a lighter, brighter shade.');
  if (contrastRatio(theme.brandOrange, theme.stageBackground) < 3) w.push('Primary colour does not stand out on the stage background.');
  if (contrastRatio(theme.brandGold, theme.stageBackground) < 3) w.push('Accent colour does not stand out on the stage background.');
  return w;
}

/** The event profile with the operator's event settings applied. */
export function applyCustomization(profile: EventProfile, c: EventCustomization | undefined): EventProfile {
  if (!c || Object.keys(c).length === 0) return profile;
  const productName = c.productName ?? profile.productName;
  const accent = c.productNameAccent !== undefined ? c.productNameAccent : profile.productNameAccent;
  // The accent must be part of the name to be drawn; otherwise it is dropped.
  const productNameAccent = accent && productName.includes(accent) ? accent : undefined;
  const out: EventProfile = {
    ...profile,
    productName,
    eventName: c.eventName ?? profile.eventName,
    tagline: c.tagline ?? profile.tagline,
    colors: themeFor(profile.colors, c),
    energy: { ...profile.energy, meterLabel: c.meterLabel ?? profile.energy.meterLabel },
    session: {
      ...profile.session,
      ...(c.maxDanceSec !== undefined ? { maxDanceSec: c.maxDanceSec } : {}),
      ...(c.resultsDisplaySec !== undefined ? { resultsDisplaySec: c.resultsDisplaySec } : {}),
    },
  };
  if (productNameAccent) out.productNameAccent = productNameAccent;
  else delete out.productNameAccent;
  if (c.logo === null) delete out.logo;
  else if (c.logo) out.logo = c.logo;
  return out;
}
