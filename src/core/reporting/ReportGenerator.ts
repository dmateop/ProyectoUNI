import type { RunResult } from "../domain/models";

export interface LocalReport {
  generatedAt: string;
  run: RunResult;
}

export class ReportGenerator {
  build(run: RunResult): LocalReport {
    const steps = run.steps.map((step) => ({
      ...step,
      result: step.result
        ? {
            ...step.result,
            ...(step.result.error
              ? { error: this.redact(step.result.error) }
              : {}),
            assertions: step.result.assertions.map((assertion) => ({
              ...assertion,
              name: this.redact(assertion.name),
              ...(assertion.message
                ? { message: this.redact(assertion.message) }
                : {}),
            })),
          }
        : undefined,
    }));
    return {
      generatedAt: new Date().toISOString(),
      run: { ...run, steps },
    };
  }

  toJSON(report: LocalReport): string {
    return JSON.stringify(report, null, 2);
  }

  toHTML(report: LocalReport): string {
    const counts = Object.entries(report.run.statusCounts)
      .map(
        ([status, count]) =>
          `<li><strong>${this.escape(status)}</strong>: ${count}</li>`,
      )
      .join("");
    const rows = report.run.steps
      .map(
        (step) =>
          `<tr><td>${this.escape(step.rowId)}</td><td>${this.escape(step.operationId)}</td><td>${this.escape(step.status)}</td><td>${this.escape(step.result?.httpStatus ?? "")}</td><td>${this.escape(step.result?.error ?? "")}</td></tr>`,
      )
      .join("");

    return `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Reporte DEMO ${this.escape(report.run.runId)}</title><style>body{font:15px system-ui;margin:2rem;color:#1b2635}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccd3dc;padding:.5rem;text-align:left}th{background:#edf2f7}</style><h1>Reporte de regresión DEMO</h1><p>Simulación local; no se realizaron llamadas de red.</p><p>Run: ${this.escape(report.run.runId)} · ${this.escape(report.generatedAt)}</p><ul>${counts}</ul><table><thead><tr><th>Fila</th><th>Operación</th><th>Estado</th><th>HTTP</th><th>Error depurado</th></tr></thead><tbody>${rows}</tbody></table></html>`;
  }

  private escape(value: unknown): string {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  private redact(value: string): string {
    return value
      .replace(/Bearer\s+\S+/gi, "Bearer [REDACTED]")
      .replace(
        /(authorization|proxy-authorization|x-api-key|set-cookie|cookie|access[_-]?token|refresh[_-]?token|password|secret|client[_-]?secret)(\s*[:=]\s*)[^\s,;]+/gi,
        "$1$2[REDACTED]",
      );
  }
}
