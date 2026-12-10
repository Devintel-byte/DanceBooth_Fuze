import { existsSync, mkdirSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Logos uploaded in the operator console are copied into the booth's data
 * folder (`custom/`) and served as `booth-asset://content/_custom/<file>`, so
 * profiles and screens reference them like any bundled asset.
 */
export const CUSTOM_PREFIX = '_custom/';

/** The image type from the file's first bytes (never trust a file name): PNG, JPEG or WebP. */
export function sniffImage(b: Uint8Array): 'png' | 'jpg' | 'webp' | null {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (b.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp';
  return null;
}

/** Saves an uploaded logo; returns its asset path (`_custom/logo-<id>.<ext>`) or an error for the operator. */
export function storeLogo(dir: string, bytes: Uint8Array, now: () => number = Date.now): { ok: true; logo: string } | { ok: false; error: string } {
  const ext = sniffImage(bytes);
  if (!ext) return { ok: false, error: 'Use a PNG, JPEG or WebP image.' };
  mkdirSync(dir, { recursive: true });
  // A new name every upload, so screens never show a cached older logo.
  const file = `logo-${now().toString(36)}.${ext}`;
  writeFileSync(path.join(dir, file), bytes);
  return { ok: true, logo: `${CUSTOM_PREFIX}${file}` };
}

/**
 * Removes uploaded logos no event uses any more (the app's own copies in its
 * data folder; the operator's original file is never touched).
 */
export function pruneLogos(dir: string, inUse: readonly (string | null | undefined)[]): string[] {
  if (!existsSync(dir)) return [];
  const keep = new Set(inUse.filter((x): x is string => !!x && x.startsWith(CUSTOM_PREFIX)).map((x) => x.slice(CUSTOM_PREFIX.length)));
  const removed: string[] = [];
  for (const f of readdirSync(dir)) {
    if (!/^logo-[0-9a-z]+\.(png|jpg|webp)$/.test(f) || keep.has(f)) continue;
    unlinkSync(path.join(dir, f));
    removed.push(f);
  }
  return removed;
}
