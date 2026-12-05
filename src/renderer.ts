import {
  AllCommunityModule,
  createGrid,
  ModuleRegistry,
  themeQuartz,
  type ColDef,
  type GridApi,
} from "ag-grid-community";
import Papa from "papaparse";
import type {
  ExecutionRow,
  ExecutionStep,
  FieldDefinition,
  RunResult,
  ServiceDefinition,
} from "./core/domain/models";
import {
  getCatalogValuesForServicePlan,
  getDynamicFields,
} from "./core/metadata/DynamicFields";
import type { BootstrapData } from "./shared/contracts";
import "./index.css";

ModuleRegistry.registerModules([AllCommunityModule]);

const byId = <T extends HTMLElement>(id: string): T => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`No se encontró el elemento ${id}.`);
  return element as T;
};

const gridElement = byId<HTMLDivElement>("grid");
gridElement.classList.add("ag-theme-quartz");
const serviceSelect = byId<HTMLSelectElement>("service-select");
const notification = byId<HTMLParagraphElement>("notification");
const issueList = byId<HTMLUListElement>("validation-issues");
const progressElement = byId<HTMLProgressElement>("progress");
const progressLabel = byId<HTMLParagraphElement>("progress-label");
const resultsBody = byId<HTMLTableSectionElement>("results-body");
const resultsSummary = byId<HTMLDivElement>("result-summary");
const tsvDialog = byId<HTMLDialogElement>("tsv-dialog");
const tsvInput = byId<HTMLTextAreaElement>("tsv-input");

let bootstrap: BootstrapData;
let rows: ExecutionRow[] = [];
let gridApi: GridApi<ExecutionRow> | undefined;
let activeFields: FieldDefinition[] = [];
let currentRunId: string | undefined;
let resultUnsubscribe: (() => void) | undefined;

function showNotice(message: string): void {
  notification.textContent = message;
  notification.hidden = false;
  window.setTimeout(() => {
    notification.hidden = true;
  }, 4500);
}

function getService(serviceId: string): ServiceDefinition {
  const service = bootstrap.services.find((item) => item.id === serviceId);
  if (!service) throw new Error("El servicio seleccionado no existe.");
  return service;
}

function fieldCatalogValues(field: FieldDefinition): string[] {
  if (!field.catalog) return [];
  const catalog = bootstrap.catalogs[field.catalog];
  if (!catalog) throw new Error(`No existe el catálogo ${field.catalog}.`);
  return getCatalogValuesForServicePlan(
    field,
    serviceSelect.value,
    bootstrap.services,
    catalog,
  );
}

function columnsFor(serviceId: string): FieldDefinition[] {
  return getDynamicFields(serviceId, bootstrap.services);
}

function updateSelectedCount(): void {
  byId<HTMLSpanElement>("selected-count").textContent = String(
    gridApi?.getSelectedRows().length ?? 0,
  );
}

function renderGrid(): void {
  const serviceId = serviceSelect.value;
  activeFields = columnsFor(serviceId);
  gridApi?.destroy();
  gridElement.replaceChildren();

  const columnDefs: ColDef<ExecutionRow>[] = [
    { field: "id", headerName: "ID local", editable: false, minWidth: 140 },
    ...activeFields.map((field) => {
      const options = field.catalog ? fieldCatalogValues(field) : [];
      return {
        field: field.field,
        headerName: field.label,
        tooltipField: field.field,
        editable:
          field.editable &&
          !["generated", "dependent", "protected"].includes(field.source),
        cellEditor: field.catalog
          ? "agSelectCellEditor"
          : field.editor === "checkbox"
            ? "agCheckboxCellEditor"
            : field.dataType === "number"
              ? "agNumberCellEditor"
              : "agTextCellEditor",
        ...(field.catalog ? { cellEditorParams: { values: options } } : {}),
        cellDataType: field.dataType === "boolean" ? "boolean" : "text",
        minWidth: 150,
        flex: 1,
      };
    }),
  ];

  gridApi = createGrid(gridElement, {
    theme: themeQuartz,
    columnDefs,
    rowData: rows,
    rowSelection: "multiple",
    selectionColumnDef: { pinned: "left", width: 48 },
    singleClickEdit: true,
    stopEditingWhenCellsLoseFocus: true,
    animateRows: false,
    defaultColDef: { resizable: true, sortable: true, wrapHeaderText: true },
    onSelectionChanged: updateSelectedCount,
    onCellValueChanged: () => {
      rows = gridApi?.getGridOption("rowData") ?? rows;
      byId<HTMLSpanElement>("row-count").textContent = `${rows.length} filas`;
    },
  });
  byId<HTMLSpanElement>("row-count").textContent = `${rows.length} filas`;
  byId<HTMLSpanElement>("run-service").textContent =
    getService(serviceId).label;
  updateSelectedCount();
}

function setRows(nextRows: ExecutionRow[]): void {
  rows = nextRows;
  gridApi?.setGridOption("rowData", rows);
  byId<HTMLSpanElement>("row-count").textContent = `${rows.length} filas`;
  updateSelectedCount();
}

function renderResults(result: RunResult): void {
  resultsBody.replaceChildren();
  for (const step of result.steps) {
    const row = document.createElement("tr");
    const values = [
      step.rowId,
      step.operationId,
      step.status,
      step.result?.httpStatus ?? "—",
      step.result?.durationMs ?? "—",
      step.result?.assertions.length ?? 0,
    ];
    for (const value of values) {
      const cell = document.createElement("td");
      cell.textContent = String(value);
      row.append(cell);
    }
    resultsBody.append(row);
  }
  const counts = Object.entries(result.statusCounts)
    .filter(([, count]) => count > 0)
    .map(([status, count]) => `${status}: ${count}`)
    .join(" · ");
  resultsSummary.textContent = `DEMO simulado · ${counts || "Sin pasos"}`;
  byId<HTMLButtonElement>("export-report").disabled = false;
}

function handleRunEvent(event: {
  type: "progress" | "finished" | "cancelled" | "error";
  runId?: string;
  completed?: number;
  total?: number;
  step?: ExecutionStep;
  result?: RunResult;
  message?: string;
}): void {
  const eventRunId =
    event.type === "finished" ? event.result?.runId : event.runId;
  if (eventRunId !== currentRunId) return;
  if (event.type === "progress") {
    progressElement.max = event.total ?? 1;
    progressElement.value = event.completed ?? 0;
    progressLabel.textContent = `Simulando fila ${event.step?.rowId ?? ""}: ${event.completed}/${event.total}`;
  } else if (event.type === "finished" && event.result) {
    currentRunId = undefined;
    byId<HTMLButtonElement>("run-demo").disabled = false;
    byId<HTMLButtonElement>("cancel-run").disabled = true;
    progressLabel.textContent = "Simulación DEMO finalizada.";
    renderResults(event.result);
    showNotice(
      "Simulación local finalizada. No se realizaron llamadas de red.",
    );
  } else if (event.type === "cancelled") {
    currentRunId = undefined;
    byId<HTMLButtonElement>("run-demo").disabled = false;
    byId<HTMLButtonElement>("cancel-run").disabled = true;
    progressLabel.textContent = "Ejecución cancelada.";
  } else if (event.type === "error") {
    currentRunId = undefined;
    byId<HTMLButtonElement>("run-demo").disabled = false;
    byId<HTMLButtonElement>("cancel-run").disabled = true;
    progressLabel.textContent = event.message ?? "Falló la ejecución.";
    showNotice(progressLabel.textContent);
  }
}

function showValidationIssues(
  issues: { rowId: string; field?: string; message: string }[],
): void {
  issueList.replaceChildren();
  for (const issue of issues) {
    const item = document.createElement("li");
    item.textContent = `${issue.rowId}${issue.field ? ` · ${issue.field}` : ""}: ${issue.message}`;
    issueList.append(item);
  }
}

async function prepareAndRun(): Promise<void> {
  try {
    const selected = gridApi?.getSelectedRows() ?? [];
    if (selected.length === 0) {
      showNotice("Selecciona al menos una fila en el editor.");
      return;
    }
    await window.desktopApi.saveRows(rows);
    const { plan } = await window.desktopApi.prepareRun(
      selected.map((row) => row.id),
      serviceSelect.value,
    );
    showValidationIssues(plan.issues);
    if (!plan.valid) {
      showNotice(
        "El lote tiene errores de validación; corrígelos antes de ejecutar.",
      );
      return;
    }
    currentRunId = plan.runId;
    progressElement.max = plan.steps.length;
    progressElement.value = 0;
    progressLabel.textContent = "Iniciando proceso de simulación…";
    byId<HTMLButtonElement>("run-demo").disabled = true;
    byId<HTMLButtonElement>("cancel-run").disabled = false;
    await window.desktopApi.executeDemo(plan.runId);
  } catch (error) {
    byId<HTMLButtonElement>("run-demo").disabled = false;
    byId<HTMLButtonElement>("cancel-run").disabled = true;
    showNotice(
      error instanceof Error
        ? error.message
        : "No se pudo preparar la simulación.",
    );
  }
}

function addRowsFromTsv(): void {
  const parsed = Papa.parse<string[]>(tsvInput.value, {
    delimiter: "\t",
    header: false,
    skipEmptyLines: true,
  });
  if (parsed.errors.length > 0) {
    showNotice("El texto TSV no se pudo interpretar.");
    return;
  }
  const imported = parsed.data.map((values) => {
    const row: ExecutionRow = { id: crypto.randomUUID() };
    activeFields.forEach((field, index) => {
      if (values[index] !== undefined) row[field.field] = values[index];
    });
    return row;
  });
  setRows([...rows, ...imported]);
  tsvInput.value = "";
  tsvDialog.close();
}

function activateView(name: string): void {
  document.querySelectorAll<HTMLElement>(".view").forEach((view) => {
    const active = view.id === `view-${name}`;
    view.classList.toggle("active", active);
    view.hidden = !active;
  });
  document.querySelectorAll<HTMLButtonElement>(".tab").forEach((tab) => {
    tab.classList.toggle("active", tab.dataset.view === name);
  });
  if (name === "regressions") updateSelectedCount();
}

async function initialize(): Promise<void> {
  bootstrap = await window.desktopApi.getBootstrap();
  rows = bootstrap.rows;
  byId<HTMLSpanElement>("profile-label").textContent = bootstrap.profile.label;
  byId<HTMLParagraphElement>("data-directory").textContent =
    bootstrap.dataDirectory;
  byId<HTMLSpanElement>("safe-storage-state").textContent =
    bootstrap.safeStorageAvailable
      ? "disponible; no se guardan secretos"
      : "no disponible; no se guardan secretos";
  serviceSelect.replaceChildren(
    ...bootstrap.services.map((service) => {
      const option = document.createElement("option");
      option.value = service.id;
      option.textContent = service.label;
      return option;
    }),
  );
  serviceSelect.value = "registerCommerce";
  serviceSelect.addEventListener("change", renderGrid);
  renderGrid();
  resultUnsubscribe = window.desktopApi.onRunEvent(handleRunEvent);

  document
    .querySelectorAll<HTMLButtonElement>(".tab")
    .forEach((tab) =>
      tab.addEventListener("click", () =>
        activateView(tab.dataset.view ?? "editor"),
      ),
    );
  byId<HTMLButtonElement>("add-row").addEventListener("click", () => {
    const row: ExecutionRow = { id: crypto.randomUUID() };
    activeFields.forEach((field) => {
      if (field.source === "generated" || field.source === "dependent") {
        row[field.field] = "";
      } else if (field.defaultValue !== undefined) {
        row[field.field] = field.defaultValue;
      }
    });
    setRows([...rows, row]);
  });
  byId<HTMLButtonElement>("duplicate-row").addEventListener("click", () => {
    const selected = gridApi?.getSelectedRows() ?? [];
    if (selected.length === 0)
      return showNotice("Selecciona al menos una fila.");
    setRows([
      ...rows,
      ...selected.map((row) => ({ ...row, id: crypto.randomUUID() })),
    ]);
  });
  byId<HTMLButtonElement>("delete-row").addEventListener("click", () => {
    const selectedIds = new Set(
      (gridApi?.getSelectedRows() ?? []).map((row) => row.id),
    );
    if (selectedIds.size === 0)
      return showNotice("Selecciona las filas que deseas eliminar.");
    setRows(rows.filter((row) => !selectedIds.has(row.id)));
  });
  byId<HTMLButtonElement>("import-data").addEventListener("click", async () => {
    try {
      const imported = await window.desktopApi.importRows();
      if (imported) setRows(imported);
    } catch (error) {
      showNotice(
        error instanceof Error
          ? error.message
          : "No se pudo importar el archivo.",
      );
    }
  });
  byId<HTMLButtonElement>("paste-tsv").addEventListener("click", () =>
    tsvDialog.showModal(),
  );
  byId<HTMLButtonElement>("confirm-tsv").addEventListener("click", (event) => {
    event.preventDefault();
    addRowsFromTsv();
  });
  byId<HTMLButtonElement>("save-data").addEventListener("click", async () => {
    try {
      await window.desktopApi.saveRows(rows);
      showNotice("Datos guardados en el perfil local.");
    } catch (error) {
      showNotice(
        error instanceof Error
          ? error.message
          : "No se pudieron guardar los datos.",
      );
    }
  });
  byId<HTMLButtonElement>("export-json").addEventListener("click", () => {
    void window.desktopApi
      .exportJson()
      .catch((error: unknown) =>
        showNotice(
          error instanceof Error ? error.message : "No se pudo exportar JSON.",
        ),
      );
  });
  byId<HTMLButtonElement>("run-demo").addEventListener(
    "click",
    () => void prepareAndRun(),
  );
  byId<HTMLButtonElement>("cancel-run").addEventListener("click", () => {
    if (currentRunId) void window.desktopApi.cancelRun(currentRunId);
  });
  byId<HTMLButtonElement>("export-report").addEventListener("click", () => {
    void window.desktopApi
      .exportReport()
      .catch((error: unknown) =>
        showNotice(
          error instanceof Error
            ? error.message
            : "No se pudo exportar el reporte.",
        ),
      );
  });
  byId<HTMLButtonElement>("export-excel").addEventListener("click", () => {
    void window.desktopApi
      .exportExcel()
      .catch((error: unknown) =>
        showNotice(
          error instanceof Error ? error.message : "No se pudo exportar Excel.",
        ),
      );
  });

  window.addEventListener("beforeunload", () => {
    resultUnsubscribe?.();
  });
}

void initialize().catch((error: unknown) => {
  showNotice(
    error instanceof Error ? error.message : "No se pudo cargar la aplicación.",
  );
});
