import path from 'node:path';
import { expect, test } from '@playwright/test';
import { confirmCharacters, launchBooth, type Booth } from './launch';

/**
 * Operator console → Event settings: name, colours, logo and dance length are
 * set in the console and reach the participant screen; Reset restores the
 * event's own values. Screenshots go to the test output folder.
 */
let booth: Booth;

test.beforeAll(async () => {
  booth = await launchBooth({ BOOTH_FORCE_REPLAY: '1' });
});

test.afterAll(async () => {
  await booth?.close();
});

const state = (s: string) => `.app.state-${s.toLowerCase()}`;

test('event settings from the console reach the participant screen, and reset', async () => {
  const p = booth.participant;
  const op = booth.operator;
  await expect(p.locator(state('ATTRACT'))).toBeVisible({ timeout: 30_000 });
  const panel = op.locator('section.event-settings');
  await expect(panel).toBeVisible();
  await expect(panel.getByLabel('App name')).toHaveValue('FUZE Power Stage');
  const save = panel.getByRole('button', { name: 'Save and apply' });
  await expect(save).toBeDisabled();

  await panel.getByLabel('App name').fill('Night Power Stage');
  await panel.getByLabel('Highlighted word (in the primary colour)').fill('Night');
  await panel.getByLabel('Event name').fill('Night Festival');
  await panel.getByLabel('Start screen line').fill('Move to light it up.');
  await panel.getByLabel('Meter label').fill('Night power');
  await panel.getByLabel('Accent (energy meter, lights) hex').fill('#ffe600');
  // A name accent that is not in the name is refused before saving.
  await panel.getByLabel('Highlighted word (in the primary colour)').fill('Day');
  await expect(panel.getByText('The highlighted word must be part of the app name.')).toBeVisible();
  await expect(save).toBeDisabled();
  await panel.getByLabel('Highlighted word (in the primary colour)').fill('Night');
  // Logo upload (and a refused non-image).
  const input = panel.locator('input[type="file"]');
  await input.setInputFiles({ name: 'notes.png', mimeType: 'image/png', buffer: Buffer.from('not really a png') });
  await expect(panel.getByText('Use a PNG, JPEG or WebP image.')).toBeVisible();
  await input.setInputFiles(path.resolve(__dirname, 'fixtures/test-logo.png'));
  await expect(panel.locator('.es-logo img')).toBeVisible();
  await panel.getByLabel('Dance length').selectOption('20');
  await panel.scrollIntoViewIfNeeded();
  await panel.screenshot({ path: test.info().outputPath('event-settings-panel.png') });

  await save.click();
  // Not in a session: the participant screen reloads with the new settings.
  await expect(p.locator('.brand-header .wordmark')).toHaveText('Night Power Stage', { timeout: 20_000 });
  await expect(p.locator('.brand-header .wordmark-accent')).toHaveText('Night');
  await expect(p.locator(state('ATTRACT'))).toBeVisible({ timeout: 30_000 });
  // On the start screen the uploaded logo is the hero logo.
  await expect(p.locator('.attract .hero-logo')).toHaveAttribute('src', /_custom\/logo-[0-9a-z]+\.png$/);
  await expect(p.getByText('Power up the Night Festival stage.')).toBeVisible();
  await expect(p.getByText('Move to light it up.')).toBeVisible();
  expect(await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--brand-gold').trim())).toBe('#ffe600');
  await expect(op.locator('.op-head h1')).toHaveText('Night Power Stage · Operator');
  await p.screenshot({ path: test.info().outputPath('event-settings-attract.png') });

  // The dance is cut to 20 s.
  await op.getByRole('button', { name: 'Start solo' }).click();
  await confirmCharacters(p);
  await expect(p.locator(state('CALIBRATION'))).toBeVisible();
  await op.getByRole('button', { name: 'Skip calibration' }).click();
  await p.keyboard.press('Enter'); // skip tutorial
  await expect(p.locator(state('PLAYING'))).toBeVisible({ timeout: 10_000 });
  await expect(p.getByRole('meter', { name: 'Night power' })).toBeVisible();
  const label = await p.locator('.game-timer').getAttribute('aria-label');
  expect(Number(/(\d+)/.exec(label ?? '')?.[1] ?? 99)).toBeLessThanOrEqual(20);
  const started = Date.now();
  await expect(p.locator(state('RESULTS'))).toBeVisible({ timeout: 30_000 });
  expect(Date.now() - started).toBeLessThan(26_000);
  await p.screenshot({ path: test.info().outputPath('event-settings-results.png') });
  await p.getByRole('button', { name: 'Finish' }).click();
  await expect(p.locator(state('ATTRACT'))).toBeVisible({ timeout: 10_000 });

  // Reset to defaults.
  await panel.getByRole('button', { name: 'Reset to defaults' }).click();
  await op.getByRole('alertdialog').getByRole('button', { name: 'Reset to defaults' }).click();
  await expect(p.locator('.brand-header .wordmark')).toHaveText('FUZE Power Stage', { timeout: 20_000 });
  await expect(p.locator(state('ATTRACT'))).toBeVisible({ timeout: 30_000 });
  await expect(p.locator('.brand-header .logo-slot img')).toHaveCount(0);
  await expect(panel.getByLabel('App name')).toHaveValue('FUZE Power Stage');
  await expect(panel.getByLabel('Dance length')).toHaveValue('0');
});
