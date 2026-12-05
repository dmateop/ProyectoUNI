import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import ExcelJS from "exceljs";
import Papa from "papaparse";
import {
  ExecutionRowSchema,
  type ExecutionRow,
  type RunResult,
} from "../../core/domain/models";
import type { LocalReport } from "../../core/reporting/ReportGenerator";

export class LocalStorageManager {
  private readonly dataDirectory: string;
  private readonly reportDirectory: string;

  constructor(
    private readonly baseDirectory: string,
    private readonly templatePath: string,
  ) {
    this.dataDirectory = path.join(baseDirectory, "data");
    this.reportDirectory = path.join(baseDirectory, "reports");
  }

  async initialize(): Promise<void> {
    await Promise.all([
      mkdir(this.dataDirectory, { recursive: true }),
      mkdir(this.reportDirectory, { recursive: true }),
      mkdir(path.join(this.baseDirectory, "logs"), { recursive: true }),
    ]);
  }

  async loadRows(): Promise<ExecutionRow[]> {
    await this.initialize();
    const target = path.join(this.dataDirectory, "rows.json");
    try {
      return this.parseRows(await readFile(target, "utf8"));
    } catch (error) {
      if (!this.isMissingFile(error)) throw error;
      const defaults = this.parseRows(
        await readFile(this.templatePath, "utf8"),
      );
      await this.saveRows(defaults);
      return defaults;
    }
  }

  async saveRows(rows: readonly ExecutionRow[]): Promise<void> {
    await this.initialize();
    const target = path.join(this.dataDirectory, "rows.json");
    await writeFile(target, JSON.stringify(rows, null, 2), "utf8");
  }

  async importRows(filePath: string): Promise<ExecutionRow[]> {
    const extension = path.extname(filePath).toLowerCase();
    const rows =
      extension === ".csv"
        ? this.parseCsv(await readFile(filePath, "utf8"))
        : extension === ".xlsx"
          ? await this.parseWorkbook(filePath)
          : (() => {
              throw new Error("Solo se permite importar archivos CSV o XLSX.");
            })();
    await this.saveRows(rows);
    return rows;
  }

  async saveReport(report: LocalReport): Promise<void> {
    await this.initialize();
    const safeId = report.run.runId.replace(/[^a-zA-Z0-9-]/g, "");
    await writeFile(
      path.join(this.reportDirectory, `${safeId}.json`),
      JSON.stringify(report, null, 2),
      "utf8",
    );
    await writeFile(
      path.join(this.reportDirectory, `${safeId}.html`),
      this.renderHtml(report),
      "utf8",
    );
  }

  async exportReport(report: LocalReport, filePath: string): Promise<void> {
    const contents = filePath.toLowerCase().endsWith(".html")
      ? this.renderHtml(report)
      : JSON.stringify(report, null, 2);
    await writeFile(filePath, contents, "utf8");
  }

  async exportRowsExcel(
    rows: readonly ExecutionRow[],
    filePath: string,
  ): Promise<void> {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Resultados");
    const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
    sheet.addRow(columns);
    for (const row of rows) {
      sheet.addRow(columns.map((key) => this.safeSpreadsheetValue(row[key])));
    }
    await workbook.xlsx.writeFile(filePath);
  }

  async exportRowsCsv(
    rows: readonly ExecutionRow[],
    filePath: string,
  ): Promise<void> {
    const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
    const safeRows = rows.map((row) =>
      Object.fromEntries(
        columns.map((key) => [key, this.safeSpreadsheetValue(row[key])]),
      ),
    );
    await writeFile(filePath, Papa.unparse(safeRows, { columns }), "utf8");
  }

  private parseRows(contents: string): ExecutionRow[] {
    return ExecutionRowSchema.array().parse(JSON.parse(contents));
  }

  private parseCsv(contents: string): ExecutionRow[] {
    const result = Papa.parse<Record<string, string>>(contents, {
      header: true,
      skipEmptyLines: true,
      dynamicTyping: false,
    });
    if (result.errors.length > 0) {
      throw new Error(`CSV inválido: ${result.errors[0].message}`);
    }
    return result.data.map((row) => ({ id: randomUUID(), ...row }));
  }

  private async parseWorkbook(filePath: string): Promise<ExecutionRow[]> {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(filePath);
    const sheet = workbook.worksheets[0];
    if (!sheet || sheet.rowCount < 1) {
      throw new Error("El archivo XLSX no contiene una hoja con encabezados.");
    }
    const headerRow = sheet.getRow(1);
    const headers: string[] = [];
    for (let column = 1; column <= headerRow.cellCount; column += 1) {
      const value = headerRow.getCell(column).value;
      if (typeof value !== "string" && typeof value !== "number") {
        throw new Error("Los encabezados XLSX deben ser texto o números.");
      }
      headers.push(String(value).trim());
    }
    if (headers.some((header) => header.length === 0)) {
      throw new Error("Los encabezados de XLSX no pueden estar vacíos.");
    }

    const rows: ExecutionRow[] = [];
    for (let index = 2; index <= sheet.rowCount; index += 1) {
      const currentRow = sheet.getRow(index);
      if (
        Array.from(
          { length: headers.length },
          (_, column) => currentRow.getCell(column + 1).value,
        ).every(
          (value) => value === null || value === undefined || value === "",
        )
      ) {
        continue;
      }
      const row: Record<string, unknown> = { id: randomUUID() };
      for (let column = 0; column < headers.length; column += 1) {
        const header = headers[column];
        if (!header) continue;
        const value = currentRow.getCell(column + 1).value;
        if (typeof value === "object" && value !== null) {
          if (value instanceof Date) {
            row[header] = value.toISOString();
            continue;
          }
          throw new Error(
            "No se importan fórmulas ni objetos de celda desde XLSX.",
          );
        }
        row[header] = value;
      }
      rows.push(row as ExecutionRow);
    }
    return rows;
  }

  private safeSpreadsheetValue(
    value: unknown,
  ): string | number | boolean | null {
    if (value === null || value === undefined) return null;
    if (typeof value === "number" || typeof value === "boolean") return value;
    if (value instanceof Date) return value.toISOString();
    const text = String(value);
    return /^[=+\-@]/.test(text.trimStart()) ? `'${text}` : text;
  }

  private renderHtml(report: LocalReport): string {
    const escape = (value: unknown): string =>
      String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");
    const entries = report.run.steps
      .map(
        (step) =>
          `<tr><td>${escape(step.rowId)}</td><td>${escape(step.operationId)}</td><td>${escape(step.status)}</td><td>${escape(step.result?.httpStatus ?? "")}</td></tr>`,
      )
      .join("");
    return `<!doctype html><html lang="es"><meta charset="utf-8"><title>Reporte DEMO</title><h1>Reporte de regresión DEMO</h1><p>Simulación local; no se realizaron llamadas de red.</p><table><thead><tr><th>Fila</th><th>Operación</th><th>Estado</th><th>HTTP</th></tr></thead><tbody>${entries}</tbody></table></html>`;
  }

  private isMissingFile(error: unknown): boolean {
    return (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "ENOENT"
    );
  }
}

export type PersistedRun = RunResult;
