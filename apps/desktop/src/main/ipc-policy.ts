import { z } from 'zod';
import {
  IPC,
  logEntrySchema,
  operatorCommandSchema,
  participantStatusSchema,
  sessionRecordSchema,
  settingsPatchSchema,
  setCustomizationSchema,
  uploadLogoSchema,
} from '@booth/contracts';
import type { Role } from './security';

/** Which roles may use each renderer->main channel, and the payload schema. */
export const IPC_POLICY = {
  [IPC.getBootstrap]: { roles: ['participant', 'operator'], schema: z.undefined() },
  [IPC.log]: { roles: ['participant', 'operator'], schema: logEntrySchema },
  [IPC.participantStatus]: { roles: ['participant'], schema: participantStatusSchema },
  [IPC.sessionRecord]: { roles: ['participant'], schema: sessionRecordSchema },
  [IPC.operatorCommand]: { roles: ['operator'], schema: operatorCommandSchema },
  [IPC.updateSettings]: { roles: ['operator'], schema: settingsPatchSchema },
  [IPC.exportDiagnostics]: { roles: ['operator'], schema: z.undefined() },
  [IPC.getErrorHistory]: { roles: ['operator'], schema: z.undefined() },
  [IPC.reloadParticipant]: { roles: ['operator'], schema: z.undefined() },
  [IPC.setCustomization]: { roles: ['operator'], schema: setCustomizationSchema },
  [IPC.uploadLogo]: { roles: ['operator'], schema: uploadLogoSchema },
} as const satisfies Record<string, { roles: readonly Role[]; schema: z.ZodType }>;

export type PolicedChannel = keyof typeof IPC_POLICY;

export type IpcCheck<C extends PolicedChannel> =
  | { ok: true; payload: z.infer<(typeof IPC_POLICY)[C]['schema']> }
  | { ok: false; reason: string };

/** Pure validation: caller role (already origin-checked) + payload schema. */
export function checkIpc<C extends PolicedChannel>(channel: C, role: Role | null, payload: unknown): IpcCheck<C> {
  const policy = IPC_POLICY[channel];
  if (!role) return { ok: false, reason: 'unknown sender' };
  if (!(policy.roles as readonly Role[]).includes(role)) return { ok: false, reason: `role ${role} not allowed` };
  const parsed = policy.schema.safeParse(payload);
  if (!parsed.success) return { ok: false, reason: `invalid payload: ${parsed.error.issues[0]?.message ?? '?'}` };
  return { ok: true, payload: parsed.data as z.infer<(typeof IPC_POLICY)[C]['schema']> };
}
