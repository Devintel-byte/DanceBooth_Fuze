import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app, ipcMain, powerSaveBlocker, screen, type BrowserWindow, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron';
import started from 'electron-squirrel-startup';
import {
  IPC,
  bootstrapDataSchema,
  effectiveCaptureBackend,
  type BoothSettings,
  type BootstrapData,
  type ParticipantStatus,
  applyCustomization,
  type CustomizationInfo,
  type EventCustomization,
  type EventProfile,
} from '@booth/contracts';
import { loadContent, type LoadedContent } from '@booth/content';
import { checkIpc, type PolicedChannel } from './ipc-policy';
import { Logger } from './logger';
import { assetsRoot, dataDir, rendererRoot } from './paths';
import { ASSET_BASE_URL, APP_SCHEME, handleProtocols, registerSchemesAsPrivileged } from './protocol';
import { RestartPolicy } from './restart-policy';
import { SessionRecords, type StoredRecord } from './records';
import { installSecurity, senderRole, type Role } from './security';
import { applyPatch, loadSettings, saveSettings } from './settings';
import { migrateUserData, previousDataDir } from './user-data-migration';
import { pruneLogos, storeLogo } from './custom-logo';
import { createOperatorWindow, createParticipantWindow, ensureOnDisplay } from './windows';

if (started) app.quit();

const isDevServer = typeof PARTICIPANT_VITE_DEV_SERVER_URL === 'string' && PARTICIPANT_VITE_DEV_SERVER_URL.length > 0;

// Test/dev isolation: allow a separate profile directory, never in packaged builds.
if (!app.isPackaged && process.env.BOOTH_USER_DATA_DIR) {
  app.setPath('userData', path.resolve(process.env.BOOTH_USER_DATA_DIR));
}

// Renamed (DanceOff Booth -> Maltina -> FUZE Power Stage): carry settings and records over to the new data folder once.
let migratedUserData: string[] = [];
if (!process.env.BOOTH_USER_DATA_DIR) {
  try {
    const from = previousDataDir(app.getPath('appData'));
    migratedUserData = from ? migrateUserData(from, app.getPath('userData')) : [];
  } catch (e) {
    console.error('user-data migration failed', e);
  }
}

registerSchemesAsPrivileged();

if (!app.requestSingleInstanceLock()) {
  app.quit();
}

/**
 * Windows camera path, chosen before Chromium starts (it cannot change at runtime).
 * Depth cameras such as the Azure Kinect time out under Media Foundation
 * ("Timeout starting video source" after 10 s); DirectShow, as OBS uses, works.
 */
const activeCaptureBackend: 'media-foundation' | 'directshow' = (() => {
  if (process.platform !== 'win32') return 'media-foundation';
  let camera: { captureBackend?: string; label?: string | null } | undefined;
  try {
    camera = (JSON.parse(readFileSync(path.join(app.getPath('userData'), 'settings.json'), 'utf-8')) as { camera?: typeof camera }).camera;
  } catch {
    camera = undefined;
  }
  const backend = effectiveCaptureBackend(camera);
  if (backend === 'directshow') app.commandLine.appendSwitch('disable-features', 'MediaFoundationVideoCapture');
  return backend;
})();

const windowUrls = {
  participant: isDevServer ? PARTICIPANT_VITE_DEV_SERVER_URL : `${APP_SCHEME}://participant/index.html`,
  operator: isDevServer ? OPERATOR_VITE_DEV_SERVER_URL : `${APP_SCHEME}://operator/index.html`,
};
/** Custom schemes may report an opaque origin via URL; normalise to scheme://host. */
function originFor(url: string, role: Role): string {
  const u = new URL(url);
  return u.protocol === `${APP_SCHEME}:` ? `${APP_SCHEME}://${role}` : u.origin;
}
const expectedOrigin = (role: Role) => originFor(windowUrls[role], role);

let logger: Logger;
let records: SessionRecords;
let settings: BoothSettings;
let content: LoadedContent;
let participant: BrowserWindow | null = null;
let operator: BrowserWindow | null = null;
let lastStatus: ParticipantStatus | null = null;
let powerBlockerId: number | null = null;
const participantRestarts = new RestartPolicy(3, 10 * 60_000);
const settingsFile = () => dataDir('settings.json');

function roleOf(wc: Electron.WebContents): Role | null {
  if (participant && !participant.isDestroyed() && wc.id === participant.webContents.id) return 'participant';
  if (operator && !operator.isDestroyed() && wc.id === operator.webContents.id) return 'operator';
  return null;
}

/** The active profile as it ships, before the operator's event settings. */
function baseProfile(): EventProfile | undefined {
  return content.profiles.find((p) => p.id === settings.activeProfileId) ?? content.profiles[0];
}

function customizationOf(id: string): EventCustomization {
  return settings.customization[id] ?? {};
}

/** What the operator's Event settings panel shows: saved values and the profile's own. */
function customizationInfo(base: EventProfile, routineDurations: number[]): CustomizationInfo {
  return {
    values: customizationOf(base.id),
    defaults: {
      productName: base.productName,
      productNameAccent: base.productNameAccent ?? '',
      eventName: base.eventName,
      tagline: base.tagline,
      meterLabel: base.energy.meterLabel,
      primaryColor: base.colors.brandOrange,
      accentColor: base.colors.brandGold,
      stageColor: base.colors.stageBackground,
      logo: base.logo ?? null,
      resultsDisplaySec: base.session.resultsDisplaySec,
    },
    longestDanceSec: Math.floor(routineDurations.length ? Math.min(...routineDurations) : 0),
  };
}

function buildBootstrap(): BootstrapData {
  const base = baseProfile();
  if (!base) throw new Error('No valid event profile available');
  const profile = applyCustomization(base, customizationOf(base.id));
  // Keep the profile's order: the first enabled routine is the default.
  const routines = profile.enabledRoutines
    .map((id) => content.routines.find((r) => r.id === id))
    .filter((r): r is NonNullable<typeof r> => !!r);
  const characters = content.characters ?? { schemaVersion: 1 as const, characters: [] };
  return bootstrapDataSchema.parse({
    app: {
      version: app.getVersion(),
      isPackaged: app.isPackaged,
      devTools: !app.isPackaged,
      assetBaseUrl: ASSET_BASE_URL,
      startInReplay: !app.isPackaged && process.env.BOOTH_FORCE_REPLAY === '1',
      replayFixture: 'fixtures/demo-synthetic.json',
      captureBackend: activeCaptureBackend,
    },
    settings: rendererSettings(),
    profile,
    profiles: content.profiles.map((p) => ({ id: p.id, eventName: p.eventName })),
    routines,
    characters: {
      ...characters,
      // Profile order is the character-select order.
      characters: profile.enabledCharacters
        .map((id) => characters.characters.find((c) => c.id === id))
        .filter((c): c is NonNullable<typeof c> => !!c),
    },
    customization: customizationInfo(base, routines.map((r) => r.durationSec)),
    contentIssues: content.issues,
  });
}

/** Settings as renderers see them. */
function rendererSettings(): BoothSettings {
  return settings;
}

function broadcastSettings(): void {
  for (const w of [participant, operator]) {
    if (w && !w.isDestroyed()) w.webContents.send(IPC.settingsChanged, rendererSettings());
  }
}

function sendToOperator(status: ParticipantStatus): void {
  if (operator && !operator.isDestroyed()) operator.webContents.send(IPC.operatorStatus, status);
}

function rendererDownStatus(message: string): ParticipantStatus {
  return {
    ...(lastStatus ?? {
      state: 'UNKNOWN',
      sessionId: 0,
      mode: null,
      routineId: null,
      songTimeSec: null,
      durationSec: null,
      inputSource: 'none',
      players: [],
      tracking: {
        status: 'unknown',
        delegate: null,
        updateRateHz: 0,
        lastInferenceMs: null,
        latestResultAgeMs: null,
        inFlight: 0,
        framesDroppedBusy: 0,
        framesDroppedStale: 0,
        framesCompleted: 0,
      },
      render: { fps: 0, frameMsP50: null, frameMsP95: null, frameMsP99: null },
      memory: { jsHeapUsedMB: null },
      cameras: [],
      activeCameraId: null,
    }),
    state: 'RENDERER_DOWN',
    lastError: { code: 'RENDERER_CRASHED', message, recoverable: false },
  };
}

/** Registers a validated handler. Rejected calls are logged, never executed. */
function on<C extends PolicedChannel>(channel: C, handler: (payload: never, role: Role) => void): void {
  ipcMain.on(channel, (event: IpcMainEvent, payload: unknown) => {
    const role = senderRole(event.sender, event.senderFrame, { roleOf, expectedOrigin });
    const r = checkIpc(channel, role, payload);
    if (!r.ok) {
      logger.warn(`IPC rejected on ${channel}: ${r.reason}`, { code: 'IPC_REJECTED' });
      return;
    }
    handler(r.payload as never, role!);
  });
}

function handle<C extends PolicedChannel, R>(channel: C, handler: (payload: never, role: Role) => R | Promise<R>): void {
  ipcMain.handle(channel, async (event: IpcMainInvokeEvent, payload: unknown) => {
    const role = senderRole(event.sender, event.senderFrame, { roleOf, expectedOrigin });
    const r = checkIpc(channel, role, payload);
    if (!r.ok) {
      logger.warn(`IPC rejected on ${channel}: ${r.reason}`, { code: 'IPC_REJECTED' });
      throw new Error('IPC_REJECTED');
    }
    return handler(r.payload as never, role!);
  });
}

function exportDiagnostics(): { ok: true; path: string } | { ok: false; error: string } {
  try {
    const dir = dataDir('diagnostics');
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `diagnostics-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    const bundle = {
      exportedAt: new Date().toISOString(),
      note: 'Contains no images or participant-identifying data.',
      app: {
        version: app.getVersion(),
        electron: process.versions.electron,
        chrome: process.versions.chrome,
        node: process.versions.node,
        isPackaged: app.isPackaged,
      },
      system: {
        platform: process.platform,
        release: os.release(),
        arch: process.arch,
        cpus: os.cpus().length,
        cpuModel: os.cpus()[0]?.model ?? null,
        totalMemMB: Math.round(os.totalmem() / 1e6),
        freeMemMB: Math.round(os.freemem() / 1e6),
        gpuFeatureStatus: app.getGPUFeatureStatus(),
        displays: screen.getAllDisplays().map((d) => ({ id: d.id, bounds: d.bounds, scaleFactor: d.scaleFactor })),
      },
      appMetrics: app.getAppMetrics().map((m) => ({ type: m.type, cpu: m.cpu.percentCPUUsage, memoryKB: m.memory.workingSetSize })),
      settings,
      contentIssues: content.issues,
      lastParticipantStatus: lastStatus,
      errorHistory: logger.errors,
      recentLog: logger.tail(500),
    };
    writeFileSync(file, JSON.stringify(bundle, null, 2));
    logger.info('diagnostics exported', { file });
    return { ok: true, path: file };
  } catch (e) {
    logger.error(`diagnostics export failed: ${(e as Error).message}`, { code: 'DISK_WRITE_FAILED' });
    return { ok: false, error: (e as Error).message };
  }
}

function registerIpc(): void {
  handle(IPC.getBootstrap, () => buildBootstrap());

  on(IPC.log, (entry: { level: 'debug' | 'info' | 'warn' | 'error'; message: string; code?: string; context?: Record<string, unknown> }, role) => {
    logger.log(entry.level, entry.message, { source: role, code: entry.code, ...entry.context });
  });

  on(IPC.participantStatus, (status: ParticipantStatus) => {
    lastStatus = status;
    sendToOperator(status);
  });

  on(IPC.sessionRecord, (record: Omit<StoredRecord, 'at' | 'eventId' | 'recordId'>) => {
    try {
      const stored: StoredRecord = { ...record, recordId: randomUUID(), at: new Date().toISOString(), eventId: settings.activeProfileId };
      records.append(stored);
    } catch (e) {
      logger.error(`session record write failed: ${(e as Error).message}`, { code: 'DISK_WRITE_FAILED' });
    }
  });

  on(IPC.operatorCommand, (command: { type: string }) => {
    logger.info(`operator command: ${command.type}`);
    if (participant && !participant.isDestroyed()) participant.webContents.send(IPC.participantCommand, command);
  });

  handle(IPC.updateSettings, async (patch: Parameters<typeof applyPatch>[1]) => {
    settings = applyPatch(settings, patch);
    try {
      saveSettings(settingsFile(), settings);
    } catch (e) {
      logger.error(`settings save failed: ${(e as Error).message}`, { code: 'DISK_WRITE_FAILED' });
    }
    logger.setRetention(settings.retention);
    records.setRetention(settings.retention.sessionRecordDays);
    if (participant && !participant.isDestroyed() && participant.isKiosk() !== settings.kiosk) {
      participant.setKiosk(settings.kiosk);
    }
    broadcastSettings();
    const wantBackend = effectiveCaptureBackend(settings.camera);
    if (process.platform === 'win32' && wantBackend !== activeCaptureBackend) {
      logger.info(`camera driver ${activeCaptureBackend} -> ${wantBackend}: restarting the app`);
      setTimeout(() => {
        app.relaunch();
        app.exit(0);
      }, 800);
    }
    return rendererSettings();
  });

  handle(IPC.exportDiagnostics, () => exportDiagnostics());
  handle(IPC.getErrorHistory, () => logger.errors.slice(-100));
  handle(IPC.uploadLogo, (p: { bytes: Uint8Array }) => {
    const res = storeLogo(dataDir('custom'), p.bytes);
    logger.info(res.ok ? `logo uploaded (${p.bytes.byteLength} bytes)` : `logo upload refused: ${res.error}`);
    return res;
  });
  handle(IPC.setCustomization, (p: { values: EventCustomization }) => {
    const id = baseProfile()?.id ?? settings.activeProfileId;
    settings = { ...settings, customization: { ...settings.customization, [id]: p.values } };
    try {
      saveSettings(settingsFile(), settings);
    } catch (e) {
      logger.error(`settings save failed: ${(e as Error).message}`, { code: 'DISK_WRITE_FAILED' });
    }
    try {
      pruneLogos(dataDir('custom'), Object.values(settings.customization).map((c) => c.logo));
    } catch (e) {
      logger.warn(`could not tidy old logos: ${(e as Error).message}`);
    }
    logger.info(`event settings saved for ${id}: ${Object.keys(p.values).join(', ') || 'defaults'}`);
    // The participant screen is reloaded by the operator (it may be mid-session).
    broadcastSettings();
    return buildBootstrap();
  });

  handle(IPC.reloadParticipant, () => {
    participantRestarts.reset();
    if (participant && !participant.isDestroyed()) participant.webContents.reload();
    else openParticipant();
  });
}

function openParticipant(): void {
  participant = createParticipantWindow({
    url: windowUrls.participant,
    displayId: settings.displays.participantDisplayId,
    kiosk: settings.kiosk,
    devTools: !app.isPackaged,
  });
  const wc = participant.webContents;

  wc.on('render-process-gone', (_e, details) => {
    logger.error(`participant renderer gone: ${details.reason} (${details.exitCode})`, { code: 'RENDERER_CRASHED' });
    if (details.reason === 'clean-exit') return;
    if (participantRestarts.tryRestart(Date.now())) {
      logger.warn('reloading participant renderer', { code: 'RENDERER_CRASHED' });
      wc.reload();
    } else {
      logger.error('participant renderer crash limit reached; maintenance required', { code: 'RENDERER_CRASHED' });
      sendToOperator(rendererDownStatus('Participant screen crashed repeatedly. Use "Reload participant" after checking logs.'));
    }
  });
  wc.on('unresponsive', () => logger.warn('participant renderer unresponsive', { code: 'RENDERER_CRASHED' }));
  wc.on('responsive', () => logger.info('participant renderer responsive again'));
  wc.on('preload-error', (_e, p, err) => logger.error(`participant preload error ${p}: ${err.message}`));
  wc.on('did-fail-load', (_e, code, desc, url) => logger.error(`participant failed to load ${url}: ${code} ${desc}`));

  // Maintenance escape from kiosk: Ctrl+Shift+Alt+M leaves kiosk and focuses the operator console.
  wc.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.control && input.shift && input.alt && input.key.toLowerCase() === 'm') {
      event.preventDefault();
      if (participant?.isKiosk()) participant.setKiosk(false);
      if (!operator || operator.isDestroyed()) openOperator();
      operator?.show();
      operator?.focus();
    }
  });

  participant.on('closed', () => {
    participant = null;
  });
}

function openOperator(): void {
  const participantDisplay = participant
    ? screen.getDisplayMatching(participant.getBounds()).id
    : screen.getPrimaryDisplay().id;
  operator = createOperatorWindow({
    url: windowUrls.operator,
    displayId: settings.displays.operatorDisplayId,
    avoidDisplayId: participantDisplay,
    devTools: !app.isPackaged,
  });
  operator.webContents.on('render-process-gone', (_e, d) => {
    logger.error(`operator renderer gone: ${d.reason}`, { code: 'RENDERER_CRASHED' });
    if (d.reason !== 'clean-exit') operator?.webContents.reload();
  });
  operator.on('closed', () => {
    operator = null;
  });
}

app.on('second-instance', () => {
  operator?.show();
  operator?.focus();
});

app.whenReady().then(() => {
  logger = new Logger(dataDir('logs'), { logDays: 14, maxLogBytes: 50_000_000 });
  logger.info('app starting', { version: app.getVersion(), packaged: app.isPackaged, electron: process.versions.electron });
  if (migratedUserData.length) logger.info('copied data from the previous "DanceOff Booth" folder', { entries: migratedUserData });
  settings = loadSettings(settingsFile(), (m) => logger.warn(m, { code: 'CONTENT_INVALID' }));
  logger.setRetention(settings.retention);
  records = new SessionRecords(dataDir('records'), settings.retention.sessionRecordDays);
  records.prune();
  const root = assetsRoot();
  content = loadContent(root, { verifyIntegrity: true });
  for (const issue of content.issues) logger.warn(`content issue ${issue.file}: ${issue.message}`, { code: 'CONTENT_INVALID' });
  for (const n of content.notices) logger.info(`content notice ${n.file}: ${n.message}`);
  logger.info('content loaded', { assetsRoot: root, routines: content.routines.length, profiles: content.profiles.length });

  const devOrigins = () =>
    isDevServer ? (['participant', 'operator'] as const).map((r) => new URL(windowUrls[r]).origin) : [];
  installSecurity({
    isDev: isDevServer,
    devOrigins,
    roleOf,
    expectedOrigin,
    onBlocked: (what, detail) => logger.warn(`blocked ${what}: ${detail}`),
  });
  handleProtocols({
    assetsRoot: root,
    customRoot: dataDir('custom'),
    rendererRoot: rendererRoot(),
    isDev: isDevServer,
    allowedOrigins: () => [expectedOrigin('participant'), expectedOrigin('operator'), ...devOrigins()],
  });
  registerIpc();

  powerBlockerId = powerSaveBlocker.start('prevent-display-sleep');
  openParticipant();
  openOperator();

  screen.on('display-removed', () => {
    logger.warn('display removed; relocating windows if needed');
    ensureOnDisplay(participant, 'participant');
    ensureOnDisplay(operator, 'operator');
  });
  screen.on('display-added', () => logger.info('display added'));
}).catch((e: unknown) => {
  console.error('fatal startup error', e);
  app.exit(1);
});

app.on('window-all-closed', () => {
  app.quit();
});

app.on('before-quit', () => {
  if (powerBlockerId !== null && powerSaveBlocker.isStarted(powerBlockerId)) powerSaveBlocker.stop(powerBlockerId);
  logger?.info('app quitting', { lastState: lastStatus?.state ?? null });
});
