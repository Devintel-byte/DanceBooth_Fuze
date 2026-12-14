import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { IPC, type BoothBridge } from '@booth/contracts';

/**
 * Builds the narrow, role-specific bridge. Only named channels are reachable;
 * renderers never see ipcRenderer, Node, or filesystem APIs. Every payload is
 * validated again in the main process.
 */
function subscribe<T>(channel: string, listener: (value: T) => void): () => void {
  const wrapped = (_e: IpcRendererEvent, value: T) => listener(value);
  ipcRenderer.on(channel, wrapped);
  return () => {
    ipcRenderer.removeListener(channel, wrapped);
  };
}

const notAllowed = (name: string) => () => {
  throw new Error(`${name} is not available in this window`);
};

export function exposeBridge(role: 'participant' | 'operator'): void {
  const participant = role === 'participant';
  const operator = role === 'operator';
  const bridge: BoothBridge = {
    role,
    getBootstrap: () => ipcRenderer.invoke(IPC.getBootstrap),
    log: (entry) => ipcRenderer.send(IPC.log, entry),
    onSettingsChanged: (l) => subscribe(IPC.settingsChanged, l),

    sendStatus: participant ? (s) => ipcRenderer.send(IPC.participantStatus, s) : notAllowed('sendStatus'),
    sendSessionRecord: participant ? (r) => ipcRenderer.send(IPC.sessionRecord, r) : notAllowed('sendSessionRecord'),
    onCommand: participant ? (l) => subscribe(IPC.participantCommand, l) : notAllowed('onCommand'),

    sendCommand: operator ? (c) => ipcRenderer.send(IPC.operatorCommand, c) : notAllowed('sendCommand'),
    updateSettings: operator ? (p) => ipcRenderer.invoke(IPC.updateSettings, p) : notAllowed('updateSettings'),
    exportDiagnostics: operator ? () => ipcRenderer.invoke(IPC.exportDiagnostics) : notAllowed('exportDiagnostics'),
    getErrorHistory: operator ? () => ipcRenderer.invoke(IPC.getErrorHistory) : notAllowed('getErrorHistory'),
    reloadParticipant: operator ? () => ipcRenderer.invoke(IPC.reloadParticipant) : notAllowed('reloadParticipant'),
    setCustomization: operator ? (values) => ipcRenderer.invoke(IPC.setCustomization, { values }) : notAllowed('setCustomization'),
    uploadLogo: operator ? (bytes) => ipcRenderer.invoke(IPC.uploadLogo, { bytes }) : notAllowed('uploadLogo'),
    onStatus: operator ? (l) => subscribe(IPC.operatorStatus, l) : notAllowed('onStatus'),

  };
  contextBridge.exposeInMainWorld('booth', bridge);
}
