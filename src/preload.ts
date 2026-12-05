import { contextBridge, ipcRenderer } from "electron";
import {
  ExecutionEventSchema,
  IpcChannels,
  type DesktopApi,
} from "./shared/contracts";

const api: DesktopApi = {
  getBootstrap: () => ipcRenderer.invoke(IpcChannels.bootstrap),
  saveRows: (rows) => ipcRenderer.invoke(IpcChannels.saveRows, { rows }),
  importRows: () => ipcRenderer.invoke(IpcChannels.importRows),
  exportJson: () => ipcRenderer.invoke(IpcChannels.saveJson),
  exportExcel: () => ipcRenderer.invoke(IpcChannels.exportExcel),
  prepareRun: (selectedIds, operationId) =>
    ipcRenderer.invoke(IpcChannels.prepareRun, { selectedIds, operationId }),
  executeDemo: (runId) =>
    ipcRenderer.invoke(IpcChannels.executeDemo, { runId }),
  cancelRun: (runId) => ipcRenderer.invoke(IpcChannels.cancelRun, { runId }),
  exportReport: () => ipcRenderer.invoke(IpcChannels.exportReport),
  onRunEvent: (callback) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      payload: unknown,
    ): void => {
      callback(ExecutionEventSchema.parse(payload));
    };
    ipcRenderer.on(IpcChannels.runEvent, listener);
    return () => ipcRenderer.removeListener(IpcChannels.runEvent, listener);
  },
};

contextBridge.exposeInMainWorld("desktopApi", api);
