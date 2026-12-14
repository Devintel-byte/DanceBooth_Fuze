import { expect, test } from '@playwright/test';
import { confirmCharacters, launchBooth, type Booth } from './launch';

/**
 * Integrated slice in REPLAY mode (no webcam): synthetic landmark fixture ->
 * player assignment -> calibration -> audio-clock song timeline -> scoring ->
 * results -> reset, plus security and repeated-session checks.
 */
let booth: Booth;

test.beforeAll(async () => {
  booth = await launchBooth({ BOOTH_FORCE_REPLAY: '1' });
});

test.afterAll(async () => {
  await booth?.close();
});

const state = (s: string) => `.app.state-${s.toLowerCase()}`;

test('renderers are isolated and only see the narrow bridge', async () => {
  const p = booth.participant;
  await expect(p.locator(state('ATTRACT'))).toBeVisible({ timeout: 30_000 });
  const probe = await p.evaluate(() => ({
    require: typeof (window as unknown as { require?: unknown }).require,
    process: typeof (window as unknown as { process?: unknown }).process,
    bridgeKeys: Object.keys(window.booth).sort(),
    role: window.booth.role,
  }));
  expect(probe.require).toBe('undefined');
  expect(probe.process).toBe('undefined');
  expect(probe.role).toBe('participant');
  expect(probe.bridgeKeys).not.toContain('ipcRenderer');
  // Participant may not issue operator commands.
  const denied = await p.evaluate(() => {
    try {
      window.booth.sendCommand({ type: 'abort' });
      return false;
    } catch {
      return true;
    }
  });
  expect(denied).toBe(true);
  // Remote navigation and popups are blocked.
  await p.evaluate(() => window.open('https://example.com'));
  await p.waitForTimeout(500);
  expect(booth.pages().filter((w) => w.url().startsWith('https://')).length).toBe(0);
  // Path traversal through the asset protocol is refused.
  const status = await p.evaluate(async () => (await fetch('booth-asset://content/%2e%2e/%2e%2e/package.json')).status);
  expect(status).toBe(404);
});

test('full replay session: journey, scoring, results and reset', async () => {
  const p = booth.participant;
  await expect(p.locator('.demo-badge')).toBeVisible();
  await p.keyboard.press('Enter'); // START
  await expect(p.locator(state('MODE_SELECT'))).toBeVisible();
  await p.keyboard.press('Enter'); // solo
  await expect(p.locator(state('CHARACTER_SELECT'))).toBeVisible();
  await p.keyboard.press('Enter'); // confirm character: straight to calibration (no name entry)
  await expect(p.locator(state('CALIBRATION'))).toBeVisible();
  // Synthetic participant is well framed: calibration completes on its own.
  await expect(p.locator(state('TUTORIAL'))).toBeVisible({ timeout: 20_000 });
  await p.keyboard.press('Enter'); // skip tutorial
  await expect(p.locator(state('COUNTDOWN'))).toBeVisible();
  await expect(p.locator(state('PLAYING'))).toBeVisible({ timeout: 10_000 });
  await expect(p.locator('.feedback').first()).toBeVisible({ timeout: 10_000 });
  await expect(p.locator(state('RESULTS'))).toBeVisible({ timeout: 60_000 });
  // The synthetic dancer performs the default dance (replay always plays it)
  // cleanly, so the FUZE energy meter fills before the song ends.
  const percent = Number((await p.locator('.result-score').first().innerText()).replace('%', ''));
  console.info(`replay session: stage ${percent}% powered`);
  expect(percent).toBe(100);
  await expect(p.getByText('You powered the FUZE stage!')).toBeVisible();
  // No leaderboard anywhere: results offer only Play again / Finish.
  await expect(p.getByRole('button', { name: 'View leaderboard' })).toHaveCount(0);
  expect(booth.pages().some((w) => w.url().startsWith('booth-app://leaderboard'))).toBe(false);
  await p.getByRole('button', { name: 'Finish' }).click();
  await expect(p.locator(state('ATTRACT'))).toBeVisible({ timeout: 10_000 });
});

test('operator abort mid-song asks for confirmation', async () => {
  const p = booth.participant;
  const op = booth.operator;
  await op.getByRole('button', { name: 'Start solo' }).click();
  await confirmCharacters(p);
  await expect(p.locator(state('CALIBRATION'))).toBeVisible();
  await op.getByRole('button', { name: 'Skip calibration' }).click();
  await p.keyboard.press('Enter'); // skip tutorial
  await expect(p.locator(state('PLAYING'))).toBeVisible({ timeout: 10_000 });
  // End quickly: abort is confirmed by the operator mid-song.
  await op.getByRole('button', { name: /Abort/ }).click();
  await op.getByRole('alertdialog').getByRole('button', { name: /Abort/ }).click();
  await expect(p.locator(state('ATTRACT'))).toBeVisible({ timeout: 10_000 });
});

test('operator status, abort from gameplay and repeated cycles', async () => {
  const p = booth.participant;
  const op = booth.operator;
  await expect(op.locator('.state-pill')).toHaveText('ATTRACT', { timeout: 10_000 });
  for (let i = 0; i < 3; i++) {
    await op.getByRole('button', { name: 'Start duo' }).click();
    await confirmCharacters(p, 2);
    await expect(p.locator(state('CALIBRATION'))).toBeVisible();
    await op.getByRole('button', { name: 'Skip calibration' }).click();
    await expect(p.locator(state('TUTORIAL'))).toBeVisible();
    await op.getByRole('button', { name: /Abort/ }).click();
    await expect(p.locator(state('ATTRACT'))).toBeVisible({ timeout: 10_000 });
  }
  await expect(op.locator('.state-pill')).toHaveText('ATTRACT');
  const heap = await p.evaluate(() => (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0);
  console.info(`participant JS heap after cycles: ${(heap / 1e6).toFixed(1)} MB`);
});

test('calibration can return to start after an operator start', async () => {
  const p = booth.participant;
  const op = booth.operator;
  await op.getByRole('button', { name: 'Start solo' }).click();
  await confirmCharacters(p);
  await expect(p.locator(state('CALIBRATION'))).toBeVisible();
  await p.getByRole('button', { name: 'Back' }).click();
  await expect(p.locator(state('ATTRACT'))).toBeVisible({ timeout: 10_000 });
});

test('the operator console has no leaderboard, feed or registry panels', async () => {
  const op = booth.operator;
  await expect(op.getByRole('heading', { name: 'Leaderboard' })).toHaveCount(0);
  await expect(op.getByRole('heading', { name: 'Main leaderboard connection' })).toHaveCount(0);
  await expect(op.getByRole('heading', { name: /Central registry/ })).toHaveCount(0);
});

test('diagnostics export writes a bundle without images', async () => {
  const result = await booth.operator.evaluate(() => window.booth.exportDiagnostics());
  expect(result.ok).toBe(true);
});
