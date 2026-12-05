import { app, BrowserWindow, dialog, ipcMain, utilityProcess } from "electron";
import log from "electron-log/main";
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { CatalogManager } from "./core/catalog/CatalogManager";
import type { ExecutionPlan, ExecutionRow } from "./core/domain/models";
import { MetadataManager } from "./core/metadata/MetadataManager";
import { ExecutionPlanBuilder } from "./core/orchestration/ExecutionPlanBuilder";
import { DependencyResolver } from "./core/orchestration/DependencyResolver";
import { DataValidator } from "./core/validation/DataValidator";
import { ReportGenerator } from "./core/reporting/ReportGenerator";
import { LocalStorageManager } from "./infrastructure/storage/LocalStorageManager";
import { CredentialManager } from "./infrastructure/security/CredentialManager";
import {
  ExecutionEventSchema,
  IpcChannels,
  PrepareRunSchema,
  RunIdSchema,
  SaveRowsSchema,
  bootstrapSchema,
  type BootstrapData,
} from "./shared/contracts";

declare const MAIN_WINDOW_WEBPACK_ENTRY: string;
declare const MAIN_WINDOW_PRELOAD_WEBPACK_ENTRY: string;

interface ActiveRun {
  worker: Electron.UtilityProcess;
  plan: ExecutionPlan;
}

let mainWindow: BrowserWindow | undefined;
let storage: LocalStorageManager;
let latestReport: ReturnType<ReportGenerator["build"]> | undefined;
const reportGenerator = new ReportGenerator();
const credentialManager = new CredentialManager();
const plans = new Map<string, ExecutionPlan>();
const activeRuns = new Map<string, ActiveRun>();

const profileDirectory = path.join(
  process.env.LOCALAPPDATA || app.getPath("userData"),
  "CommerceRegressionQaTool",
);

function resourcesDirectory(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, "resources")
    : path.join(app.getAppPath(), "resources");
}

async function loadResource<T>(relativePath: string): Promise<T> {
  const contents = await readFile(
    path.join(resourcesDirectory(), relativePath),
    "utf8",
  );
  return JSON.parse(contents) as T;
}

async function getManagers(): Promise<{
  catalogManager: CatalogManager;
  metadataManager: MetadataManager;
}> {
  const [banks, cameras, services, profile] = await Promise.all([
    loadResource<unknown>("catalogs/banks.json"),
    loadResource<unknown>("catalogs/cameras.json"),
    loadResource<unknown>("services/services.json"),
    loadResource<unknown>("profiles/demo.json"),
  ]);
  return {
    catalogManager: new CatalogManager({ banks, cameras }),
    metadataManager: new MetadataManager(services, profile),
  };
}

function assertTrustedSender(event: Electron.IpcMainInvokeEvent): void {
  const actualUrl = event.senderFrame?.url;
  if (!actualUrl) throw new Error("Solicitante IPC no autorizado.");
  const expected = new URL(MAIN_WINDOW_WEBPACK_ENTRY);
  const actual = new URL(actualUrl);
  if (
    actual.origin !== expected.origin ||
    actual.pathname !== expected.pathname
  ) {
    throw new Error("Solicitante IPC no autorizado.");
  }
}

function requireWindow(): BrowserWindow {
  if (!mainWindow || mainWindow.isDestroyed()) {
    throw new Error("La ventana principal no está disponible.");
  }
  return mainWindow;
}

function sendRunEvent(event: unknown): void {
  const parsed = ExecutionEventSchema.safeParse(event);
  if (!parsed.success) {
    log.error("Se descartó un mensaje interno inválido.");
    return;
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(IpcChannels.runEvent, parsed.data);
  }
}

async function getBootstrap(): Promise<BootstrapData> {
  const [{ catalogManager, metadataManager }, rows] = await Promise.all([
    getManagers(),
    storage.loadRows(),
  ]);
  return bootstrapSchema.parse({
    services: [...metadataManager.services],
    catalogs: catalogManager.toJSON() as BootstrapData["catalogs"],
    rows,
    profile: metadataManager.profile,
    dataDirectory: path.join(profileDirectory, "data"),
    safeStorageAvailable: credentialManager.canEncryptInMemory(),
  });
}

function setupIpc(): void {
  ipcMain.handle(IpcChannels.bootstrap, async (event) => {
    assertTrustedSender(event);
    return getBootstrap();
  });

  ipcMain.handle(IpcChannels.saveRows, async (event, payload: unknown) => {
    assertTrustedSender(event);
    const parsed = SaveRowsSchema.parse(payload);
    if (JSON.stringify(parsed.rows).length > 1_000_000) {
      throw new Error("El lote supera el tamaño local permitido.");
    }
    await storage.saveRows(parsed.rows as ExecutionRow[]);
  });

  ipcMain.handle(IpcChannels.importRows, async (event) => {
    assertTrustedSender(event);
    const result = await dialog.showOpenDialog(requireWindow(), {
      title: "Importar datos sintéticos",
      properties: ["openFile"],
      filters: [{ name: "CSV o Excel", extensions: ["csv", "xlsx"] }],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    return storage.importRows(result.filePaths[0]);
  });

  ipcMain.handle(IpcChannels.saveJson, async (event) => {
    assertTrustedSender(event);
    const result = await dialog.showSaveDialog(requireWindow(), {
      title: "Exportar datos a JSON",
      defaultPath: path.join(profileDirectory, "commerce-data.json"),
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    if (result.canceled || !result.filePath) return;
    const rows = await storage.loadRows();
    const { writeFile } = await import("node:fs/promises");
    await writeFile(result.filePath, JSON.stringify(rows, null, 2), "utf8");
  });

  ipcMain.handle(IpcChannels.exportExcel, async (event) => {
    assertTrustedSender(event);
    const result = await dialog.showSaveDialog(requireWindow(), {
      title: "Exportar resultados tabulares",
      defaultPath: path.join(profileDirectory, "commerce-results.xlsx"),
      filters: [{ name: "Excel", extensions: ["xlsx"] }],
    });
    if (result.canceled || !result.filePath) return;
    const rows = latestReport
      ? latestReport.run.steps.map((step) => ({
          id: step.rowId,
          operation: step.operationId,
          status: step.status,
          httpStatus: step.result?.httpStatus ?? "",
          durationMs: step.result?.durationMs ?? "",
          assertions: step.result?.assertions.length ?? 0,
          error: step.result?.error ?? "",
        }))
      : await storage.loadRows();
    await storage.exportRowsExcel(rows as ExecutionRow[], result.filePath);
  });

  ipcMain.handle(IpcChannels.prepareRun, async (event, payload: unknown) => {
    assertTrustedSender(event);
    const request = PrepareRunSchema.parse(payload);
    const [{ catalogManager, metadataManager }, rows] = await Promise.all([
      getManagers(),
      storage.loadRows(),
    ]);
    if (!metadataManager.profile.operations.includes(request.operationId)) {
      throw new Error("La operación no está habilitada en el perfil DEMO.");
    }
    const validator = new DataValidator(catalogManager, metadataManager);
    const builder = new ExecutionPlanBuilder(
      validator,
      new DependencyResolver(),
    );
    const plan = builder.build(
      rows,
      request.selectedIds,
      [request.operationId],
      metadataManager.services,
    );
    plans.set(plan.runId, plan);
    return { plan };
  });

  ipcMain.handle(IpcChannels.executeDemo, async (event, payload: unknown) => {
    assertTrustedSender(event);
    const { runId } = RunIdSchema.parse(payload);
    const plan = plans.get(runId);
    if (!plan)
      throw new Error("El plan ya no está disponible; prepáralo de nuevo.");
    if (!plan.valid)
      throw new Error("Corrige los errores de validación antes de ejecutar.");
    const workerPath = app.isPackaged
      ? path.join(process.resourcesPath, "execution-worker.js")
      : path.join(
          app.getAppPath(),
          "dist",
          "main",
          "workers",
          "execution-worker.js",
        );
    if (!existsSync(workerPath)) {
      throw new Error(
        "No se encontró el worker compilado. Ejecuta build:worker.",
      );
    }

    const modulesPath = path.join(app.getAppPath(), "node_modules");
    const env = Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    );
    env.NODE_PATH = [modulesPath, env.NODE_PATH]
      .filter(Boolean)
      .join(path.delimiter);
    const worker = utilityProcess.fork(workerPath, [], {
      env,
      serviceName: "Commerce Regression DEMO",
    });
    activeRuns.set(runId, { worker, plan });
    worker.on("message", async (message: unknown) => {
      const parsed = ExecutionEventSchema.safeParse(message);
      if (!parsed.success) {
        log.error("Se descartó un mensaje no válido del worker.");
        return;
      }
      if (parsed.data.type === "finished") {
        latestReport = reportGenerator.build(parsed.data.result);
        try {
          await storage.saveReport(latestReport);
          sendRunEvent(parsed.data);
        } catch {
          sendRunEvent({
            type: "error",
            runId,
            message:
              "La simulación terminó, pero no se pudo guardar el reporte local.",
          });
        }
        plans.delete(runId);
        activeRuns.delete(runId);
        return;
      }
      if (parsed.data.type === "cancelled") {
        plans.delete(runId);
        activeRuns.delete(runId);
      }
      sendRunEvent(parsed.data);
    });
    worker.on("error", () => {
      sendRunEvent({
        type: "error",
        runId,
        message: "El proceso de ejecución DEMO terminó con un error.",
      });
      activeRuns.delete(runId);
    });
    worker.on("exit", (code) => {
      if (code !== 0 && activeRuns.has(runId)) {
        sendRunEvent({
          type: "error",
          runId,
          message: "El proceso de ejecución DEMO terminó inesperadamente.",
        });
      }
      activeRuns.delete(runId);
    });
    const [rows, { metadataManager }] = await Promise.all([
      storage.loadRows(),
      getManagers(),
    ]);
    worker.postMessage({
      type: "run",
      plan,
      rows: rows.filter((row) => plan.selectedRowIds.includes(row.id)),
      services: metadataManager.services.filter((service) =>
        plan.steps.some((step) => step.operationId === service.id),
      ),
    });
  });

  ipcMain.handle(IpcChannels.cancelRun, (event, payload: unknown) => {
    assertTrustedSender(event);
    const { runId } = RunIdSchema.parse(payload);
    const active = activeRuns.get(runId);
    if (active) active.worker.postMessage({ type: "cancel", runId });
  });

  ipcMain.handle(IpcChannels.exportReport, async (event) => {
    assertTrustedSender(event);
    if (!latestReport)
      throw new Error("Todavía no hay un reporte de ejecución.");
    const result = await dialog.showSaveDialog(requireWindow(), {
      title: "Exportar reporte local",
      defaultPath: path.join(
        profileDirectory,
        `${latestReport.run.runId}.html`,
      ),
      filters: [
        { name: "HTML", extensions: ["html"] },
        { name: "JSON", extensions: ["json"] },
      ],
    });
    if (result.canceled || !result.filePath) return;
    await storage.exportReport(latestReport, result.filePath);
  });
}

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    show: false,
    webPreferences: {
      preload: MAIN_WINDOW_PRELOAD_WEBPACK_ENTRY,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event, url) => {
    if (url !== MAIN_WINDOW_WEBPACK_ENTRY) event.preventDefault();
  });
  window.webContents.on("will-redirect", (event, url) => {
    if (url !== MAIN_WINDOW_WEBPACK_ENTRY) event.preventDefault();
  });
  window.once("ready-to-show", () => window.show());
  void window.loadURL(MAIN_WINDOW_WEBPACK_ENTRY).catch(() => {
    dialog.showErrorBox(
      "No se pudo abrir la aplicación",
      "Falló la carga de la interfaz local.",
    );
    app.quit();
  });
  return window;
}

app.on("ready", async () => {
  try {
    await mkdir(path.join(profileDirectory, "logs"), { recursive: true });
    storage = new LocalStorageManager(
      profileDirectory,
      path.join(resourcesDirectory(), "templates", "demo-rows.json"),
    );
    await storage.initialize();
    log.transports.file.resolvePathFn = () =>
      path.join(profileDirectory, "logs", "main.log");
    setupIpc();
    mainWindow = createWindow();
  } catch {
    dialog.showErrorBox(
      "No se pudo iniciar",
      "La configuración o los recursos locales no están disponibles.",
    );
    app.quit();
  }
});

app.on("window-all-closed", () => {
  activeRuns.forEach(({ worker }) => worker.kill());
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) mainWindow = createWindow();
});
