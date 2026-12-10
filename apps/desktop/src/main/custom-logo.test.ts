import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { pruneLogos, sniffImage, storeLogo } from './custom-logo';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const WEBP = new Uint8Array([...'RIFF'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [...'WEBP'].map((c) => c.charCodeAt(0))));

describe('uploaded logos', () => {
  it('recognises PNG, JPEG and WebP by their bytes only', () => {
    expect(sniffImage(PNG)).toBe('png');
    expect(sniffImage(JPG)).toBe('jpg');
    expect(sniffImage(new Uint8Array(WEBP))).toBe('webp');
    expect(sniffImage(new TextEncoder().encode('<svg onload="x"></svg>'))).toBeNull();
    expect(sniffImage(new Uint8Array([1, 2, 3]))).toBeNull();
  });

  it('stores a copy under a new name each time and refuses other files', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'logo-'));
    let n = 1000;
    const a = storeLogo(dir, PNG, () => n++);
    const b = storeLogo(dir, JPG, () => n++);
    expect(a).toEqual({ ok: true, logo: `_custom/logo-${(1000).toString(36)}.png` });
    expect(b.ok && b.logo.endsWith('.jpg')).toBe(true);
    expect(storeLogo(dir, new TextEncoder().encode('hello'))).toEqual({ ok: false, error: 'Use a PNG, JPEG or WebP image.' });
    expect(readdirSync(dir).length).toBe(2);
  });

  it('tidies only its own unused copies', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'logo-'));
    const keep = storeLogo(dir, PNG, () => 1);
    storeLogo(dir, PNG, () => 2);
    writeFileSync(path.join(dir, 'notes.txt'), 'not a logo');
    const removed = pruneLogos(dir, [keep.ok ? keep.logo : null, undefined]);
    expect(removed).toEqual(['logo-2.png']);
    expect(existsSync(path.join(dir, 'notes.txt'))).toBe(true);
    expect(readdirSync(dir).sort()).toEqual(['logo-1.png', 'notes.txt']);
  });
});
