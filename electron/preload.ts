import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { AppUpdateStatus, ScanEvent, Settings, UpdateEvent } from '../src/shared/types'

function subscribe<T>(channel: string) {
  return (callback: (event: T) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, payload: T) => callback(payload)
    ipcRenderer.on(channel, listener)
    return () => ipcRenderer.removeListener(channel, listener)
  }
}

const api = {
  getStatus: () => ipcRenderer.invoke('status:get'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (settings: Partial<Settings>) => ipcRenderer.invoke('settings:set', settings),
  autoDetect: () => ipcRenderer.invoke('settings:autodetect'),
  getHistory: () => ipcRenderer.invoke('history:get'),
  clearHistory: () => ipcRenderer.invoke('history:clear'),
  startScan: (target: string) => ipcRenderer.invoke('scan:start', target),
  pauseScan: () => ipcRenderer.invoke('scan:pause'),
  resumeScan: () => ipcRenderer.invoke('scan:resume'),
  cancelScan: () => ipcRenderer.invoke('scan:cancel'),
  startUpdate: () => ipcRenderer.invoke('update:start'),
  getAppUpdateStatus: () => ipcRenderer.invoke('appUpdate:get'),
  checkForAppUpdate: () => ipcRenderer.invoke('appUpdate:check'),
  installAppUpdate: () => ipcRenderer.invoke('appUpdate:install'),
  quarantine: (filePath: string) => ipcRenderer.invoke('quarantine:file', filePath),
  showItem: (filePath: string) => ipcRenderer.invoke('shell:showItem', filePath),
  openPath: (dirPath: string) => ipcRenderer.invoke('shell:openPath', dirPath),
  getQuarantineDir: () => ipcRenderer.invoke('quarantine:dir'),
  pickTarget: (kind: 'file' | 'folder') => ipcRenderer.invoke('dialog:pick', kind),
  pathForFile: (file: File) => webUtils.getPathForFile(file),
  onScanEvent: subscribe<ScanEvent>('scan:event'),
  onUpdateEvent: subscribe<UpdateEvent>('update:event'),
  onAppUpdateStatus: subscribe<AppUpdateStatus>('appUpdate:status'),
}

export type ClamApi = typeof api

contextBridge.exposeInMainWorld('clamav', api)
