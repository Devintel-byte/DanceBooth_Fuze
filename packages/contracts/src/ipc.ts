import { z } from 'zod';
import {
  boothErrorSchema,
  boothSettingsSchema,
  eventCustomizationSchema,
  type EventCustomization,
  characterCatalogSchema,
  difficultySchema,
  eventProfileSchema,
  qualityPresetSchema,
  routineManifestSchema,
  slugSchema,
} from './schemas';

/**
 * IPC channel names. Every channel has a fixed direction and a set of allowed
 * callers enforced in the main process. Payloads are validated with the
 * matching schema on receipt; renderer messages are untrusted.
 */
export const IPC = {
  /** renderer -> main (invoke). Returns `BootstrapData`. */
  getBootstrap: 'booth:get-bootstrap',
  /** operator -> main (invoke). Partial settings patch; returns updated settings. */
  updateSettings: 'booth:update-settings',
  /** operator -> main (send). Forwarded to the participant window. */
  operatorCommand: 'booth:operator-command',
  /** main -> participant (event). */
  participantCommand: 'booth:participant-command',
  /** participant -> main (send). Forwarded to the operator window. */
  participantStatus: 'booth:participant-status',
  /** main -> operator (event). */
  operatorStatus: 'booth:operator-status',
  /** main -> both renderers (event) after settings change. */
  settingsChanged: 'booth:settings-changed',
  /** renderer -> main (send). Structured log line. */
  log: 'booth:log',
  /** participant -> main (send). Anonymous session result record. */
  sessionRecord: 'booth:session-record',
  /** operator -> main (invoke). Writes a diagnostics bundle; returns its path. */
  exportDiagnostics: 'booth:export-diagnostics',
  /** operator -> main (invoke). Recent main-process error history. */
  getErrorHistory: 'booth:get-error-history',
  /** operator -> main (invoke). Reloads the participant window. */
  reloadParticipant: 'booth:reload-participant',
  /** operator -> main (invoke). Saves the event settings for the active event (replaces them); returns the new bootstrap. */
  setCustomization: 'booth:set-customization',
  /** operator -> main (invoke). Stores an uploaded logo image in the booth's data folder; returns its asset path. */
  uploadLogo: 'booth:upload-logo',
} as const;

export type IpcChannel = (typeof IPC)[keyof typeof IPC];

export const sessionModeSchema = z.enum(['single', 'duo']);
export type SessionMode = z.infer<typeof sessionModeSchema>;

export const operatorCommandSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('start'),
    mode: sessionModeSchema,
    routineId: slugSchema.optional(),
    difficulty: difficultySchema.optional(),
  }),
  /** The song new sessions start with (participants can still change it at character select). */
  z.object({ type: z.literal('select-routine'), routineId: slugSchema }),
  z.object({ type: z.literal('pause') }),
  z.object({ type: z.literal('resume') }),
  z.object({ type: z.literal('abort') }),
  z.object({ type: z.literal('reset') }),
  z.object({ type: z.literal('enter-maintenance') }),
  z.object({ type: z.literal('exit-maintenance') }),
  z.object({ type: z.literal('select-camera'), deviceId: z.string().max(512) }),
  z.object({ type: z.literal('restart-tracking') }),
  z.object({ type: z.literal('audio-test') }),
  z.object({ type: z.literal('set-replay'), enabled: z.boolean() }),
  z.object({ type: z.literal('skip-calibration') }),
]);
export type OperatorCommand = z.infer<typeof operatorCommandSchema>;

const nullableNumber = z.number().finite().nullable();

export const participantStatusSchema = z.object({
  state: z.string().max(40),
  sessionId: z.number().int().nonnegative(),
  mode: sessionModeSchema.nullable(),
  routineId: z.string().max(64).nullable(),
  songTimeSec: nullableNumber,
  durationSec: nullableNumber,
  inputSource: z.enum(['webcam', 'replay', 'none']),
  players: z
    .array(
      z.object({
        slot: z.union([z.literal(1), z.literal(2)]),
        status: z.enum(['empty', 'tracked', 'lost']),
        confidence: z.number().min(0).max(1),
        score: z.number().min(0),
        points: z.number().int().nonnegative().default(0),
      }),
    )
    .max(2),
  tracking: z.object({
    status: z.string().max(200),
    delegate: z.enum(['CPU', 'GPU']).nullable(),
    updateRateHz: z.number().nonnegative(),
    lastInferenceMs: nullableNumber,
    latestResultAgeMs: nullableNumber,
    inFlight: z.number().int().nonnegative(),
    framesDroppedBusy: z.number().int().nonnegative(),
    framesDroppedStale: z.number().int().nonnegative(),
    framesCompleted: z.number().int().nonnegative(),
  }),
  render: z.object({
    fps: z.number().nonnegative(),
    frameMsP50: nullableNumber,
    frameMsP95: nullableNumber,
    frameMsP99: nullableNumber,
  }),
  memory: z.object({ jsHeapUsedMB: nullableNumber }),
  cameras: z.array(z.object({ deviceId: z.string().max(512), label: z.string().max(256) })).max(16),
  activeCameraId: z.string().max(512).nullable(),
  lastError: boothErrorSchema.nullable(),
});
export type ParticipantStatus = z.infer<typeof participantStatusSchema>;

export const logEntrySchema = z.object({
  level: z.enum(['debug', 'info', 'warn', 'error']),
  message: z.string().max(2000),
  code: z.string().max(64).optional(),
  context: z.record(z.string().max(64), z.union([z.string().max(500), z.number(), z.boolean(), z.null()])).optional(),
});
export type LogEntry = z.infer<typeof logEntrySchema>;

export const sessionRecordSchema = z.object({
  sessionId: z.number().int().nonnegative(),
  routineId: z.string().max(64),
  mode: sessionModeSchema,
  difficulty: difficultySchema,
  endedReason: z.enum(['completed', 'aborted', 'error', 'timeout']),
  durationSec: z.number().nonnegative(),
  inputSource: z.enum(['webcam', 'replay']),
  scores: z
    .array(
      z.object({
        slot: z.union([z.literal(1), z.literal(2)]),
        score: z.number().min(0),
        points: z.number().int().nonnegative().optional(),
        judgedMoves: z.number().int().nonnegative(),
        insufficientEvidence: z.number().int().nonnegative(),
        /** Energy experience: the shared meter at the end (0..100) and the song time it reached 100 % (null: not full). */
        energyPercent: z.number().int().min(0).max(100).optional(),
        fullAtSec: z.number().nonnegative().nullable().optional(),
      }),
    )
    .max(2),
});
export type SessionRecord = z.infer<typeof sessionRecordSchema>;

export const settingsPatchSchema = z
  .object({
    activeProfileId: slugSchema,
    camera: boothSettingsSchema.shape.camera.unwrap().partial(),
    tracking: boothSettingsSchema.shape.tracking.unwrap().partial(),
    calibrationOffsetMs: z.number().min(-500).max(500),
    quality: qualityPresetSchema,
    showPerfOverlay: z.boolean(),
    reducedMotion: z.boolean(),
    liveAvatar: z.boolean(),
    uiSoundVolume: z.number().min(0).max(1),
    maxRenderFps: z.number().int().min(0).max(144),
    kiosk: z.boolean(),
  })
  .partial()
  .strict();
export type SettingsPatch = z.infer<typeof settingsPatchSchema>;

export const setCustomizationSchema = z.object({ values: eventCustomizationSchema }).strict();
/** Logo uploads: raw image bytes, at most 3 MB. */
export const LOGO_MAX_BYTES = 3 * 1024 * 1024;
export const uploadLogoSchema = z
  .object({ bytes: z.instanceof(Uint8Array).refine((b) => b.byteLength > 0 && b.byteLength <= LOGO_MAX_BYTES, 'logo must be at most 3 MB') })
  .strict();

/** What the operator's Event settings panel needs: the saved values and the profile's own. */
export const customizationInfoSchema = z.object({
  values: eventCustomizationSchema,
  defaults: z.object({
    productName: z.string(),
    productNameAccent: z.string(),
    eventName: z.string(),
    tagline: z.string(),
    meterLabel: z.string(),
    primaryColor: z.string(),
    accentColor: z.string(),
    stageColor: z.string(),
    logo: z.string().nullable(),
    resultsDisplaySec: z.number(),
  }),
  /** Longest a dance can be: the shortest song of the event, in whole seconds. */
  longestDanceSec: z.number(),
});
export type CustomizationInfo = z.infer<typeof customizationInfoSchema>;

export const bootstrapDataSchema = z.object({
  app: z.object({
    version: z.string(),
    isPackaged: z.boolean(),
    devTools: z.boolean(),
    /** Base URL for content assets served by the app's custom protocol. */
    assetBaseUrl: z.string(),
    /** Start with deterministic replay input instead of the webcam (dev/E2E only). */
    startInReplay: z.boolean(),
    /** Asset path of the replay fixture used in replay mode. */
    replayFixture: z.string(),
    /** Windows camera path this run uses (fixed at startup). */
    captureBackend: z.enum(['media-foundation', 'directshow']).default('media-foundation'),
  }),
  settings: boothSettingsSchema,
  profile: eventProfileSchema,
  profiles: z.array(z.object({ id: z.string(), eventName: z.string() })),
  routines: z.array(routineManifestSchema),
  characters: characterCatalogSchema,
  /** Operator console Event settings (values and profile defaults). */
  customization: customizationInfoSchema.optional(),
  /** Content problems found at startup; sessions are blocked for invalid routines. */
  contentIssues: z.array(z.object({ file: z.string(), message: z.string() })),
});
export type BootstrapData = z.infer<typeof bootstrapDataSchema>;

/** The API exposed on `window.booth` by the preload script. */
export interface BoothBridge {
  role: 'participant' | 'operator';
  getBootstrap(): Promise<BootstrapData>;
  log(entry: LogEntry): void;
  // participant
  sendStatus(status: ParticipantStatus): void;
  sendSessionRecord(record: SessionRecord): void;
  onCommand(listener: (command: OperatorCommand) => void): () => void;
  // operator
  sendCommand(command: OperatorCommand): void;
  updateSettings(patch: SettingsPatch): Promise<z.infer<typeof boothSettingsSchema>>;
  exportDiagnostics(): Promise<{ ok: true; path: string } | { ok: false; error: string }>;
  getErrorHistory(): Promise<{ at: string; code: string; message: string }[]>;
  reloadParticipant(): Promise<void>;
  /** Saves the event settings for the active event (replacing earlier ones) and returns the updated bootstrap. */
  setCustomization(values: EventCustomization): Promise<BootstrapData>;
  /** Stores a PNG, JPEG or WebP logo (at most 3 MB). */
  uploadLogo(bytes: Uint8Array): Promise<{ ok: true; logo: string } | { ok: false; error: string }>;
  onStatus(listener: (status: ParticipantStatus) => void): () => void;
  // shared
  onSettingsChanged(listener: (settings: z.infer<typeof boothSettingsSchema>) => void): () => void;
}
