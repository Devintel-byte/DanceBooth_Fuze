import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { applyCustomization, colorWarnings, contrastRatio, themeFor } from './branding';
import { eventCustomizationSchema, eventProfileSchema } from './schemas';

const fuze = eventProfileSchema.parse(JSON.parse(readFileSync(path.resolve(__dirname, '../../../assets/profiles/fuze.json'), 'utf-8')));

describe('event settings (operator console)', () => {
  it('no settings keep the profile as it is', () => {
    expect(applyCustomization(fuze, {})).toBe(fuze);
    expect(applyCustomization(fuze, undefined)).toBe(fuze);
  });

  it('applies names, meter label, timings and logo', () => {
    const p = applyCustomization(fuze, {
      productName: 'FUZE Night Stage',
      productNameAccent: 'FUZE',
      eventName: 'FUZE Night',
      tagline: 'Light it up.',
      meterLabel: 'Power',
      maxDanceSec: 30,
      resultsDisplaySec: 20,
      logo: '_custom/logo-abc.png',
    });
    expect(p).toMatchObject({ productName: 'FUZE Night Stage', productNameAccent: 'FUZE', eventName: 'FUZE Night', tagline: 'Light it up.', logo: '_custom/logo-abc.png' });
    expect(p.energy.meterLabel).toBe('Power');
    expect(p.session.maxDanceSec).toBe(30);
    expect(p.session.resultsDisplaySec).toBe(20);
    // Still a valid profile.
    expect(() => eventProfileSchema.parse(p)).not.toThrow();
  });

  it('drops a name accent that is not part of the name; null logo hides it', () => {
    const p = applyCustomization({ ...fuze, logo: 'branding/x.png' }, { productName: 'Power Stage', logo: null });
    expect(p.productNameAccent).toBeUndefined();
    expect(p.logo).toBeUndefined();
  });

  it('derives readable shades from chosen colours', () => {
    const t = themeFor(fuze.colors, { primaryColor: '#FF0066', accentColor: '#FFE600', stageColor: '#1a1a40' });
    expect(t.brandOrange).toBe('#ff0066');
    expect(contrastRatio(t.textOnDark, t.brandOrangeDark)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(t.textOnDark, t.stageBackground)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(t.textOnDark, t.stagePanel)).toBeGreaterThanOrEqual(4.5);
    expect(colorWarnings(t)).toEqual([]);
  });

  it('warns about colours that are hard to read, and accepts the shipped ones', () => {
    expect(colorWarnings(fuze.colors)).toEqual([]);
    expect(colorWarnings(themeFor(fuze.colors, { primaryColor: '#202060' })).length).toBeGreaterThan(0);
  });

  it('rejects unknown fields and logo paths outside the upload folder', () => {
    expect(() => eventCustomizationSchema.parse({ productName: 'x', evil: 1 })).toThrow();
    expect(() => eventCustomizationSchema.parse({ logo: '../secret.png' })).toThrow();
    expect(() => eventCustomizationSchema.parse({ logo: 'branding/fuze.png' })).toThrow();
    expect(() => eventCustomizationSchema.parse({ primaryColor: 'red' })).toThrow();
  });
});
