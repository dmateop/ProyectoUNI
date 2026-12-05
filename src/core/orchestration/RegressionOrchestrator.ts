import type {
  ExecutionEngine,
  ExecutionEvent,
  ExecutionPlan,
  ExecutionRow,
  ExecutionStep,
  ResultStatus,
  RunResult,
  ServiceDefinition,
} from "../domain/models";
import { RequestMapper } from "../mapping/RequestMapper";
import { ExecutionContext } from "./ExecutionContext";

const resultStatuses: ResultStatus[] = [
  "PASSED",
  "FAILED",
  "ERROR",
  "BLOCKED",
  "SKIPPED",
  "UNVERIFIED",
  "UNKNOWN",
];

export class RegressionOrchestrator {
  constructor(private readonly requestMapper = new RequestMapper()) {}

  async execute(
    plan: ExecutionPlan,
    rows: readonly ExecutionRow[],
    services: readonly ServiceDefinition[],
    engine: ExecutionEngine,
    onEvent: (event: ExecutionEvent) => void = () => undefined,
    signal?: AbortSignal,
  ): Promise<RunResult> {
    if (!plan.valid) {
      throw new Error(
        "No se puede ejecutar un plan con errores de validación.",
      );
    }

    const rowById = new Map(rows.map((row) => [row.id, row]));
    const serviceById = new Map(
      services.map((service) => [service.id, service]),
    );
    const contexts = new Map<string, ExecutionContext>();
    const states = new Map<string, ResultStatus>();
    const steps: ExecutionStep[] = [];
    const startedAt = new Date();

    let wasCancelled = false;
    for (const [index, original] of plan.steps.entries()) {
      if (signal?.aborted) {
        wasCancelled = true;
        for (const skipped of plan.steps.slice(index)) {
          const step: ExecutionStep = { ...skipped, status: "SKIPPED" };
          states.set(step.id, "SKIPPED");
          steps.push(step);
          onEvent({
            type: "progress",
            runId: plan.runId,
            completed: steps.length,
            total: plan.steps.length,
            step,
          });
        }
        onEvent({ type: "cancelled", runId: plan.runId });
        break;
      }
      const step: ExecutionStep = { ...original, status: "RUNNING" };
      let status: ResultStatus;
      const unmet = step.prerequisites.some(
        (dependency) => states.get(dependency) !== "PASSED",
      );
      if (unmet) {
        status = "BLOCKED";
        step.status = status;
      } else {
        const row = rowById.get(step.rowId);
        const service = serviceById.get(step.operationId);
        if (!row || !service) {
          status = "ERROR";
          step.status = status;
          step.result = {
            rowId: step.rowId,
            operationId: step.operationId,
            status: "ERROR",
            durationMs: 0,
            assertions: [],
            error: "El plan referencia datos o metadatos inexistentes.",
          };
        } else {
          const context =
            contexts.get(step.rowId) ??
            new ExecutionContext(step.rowId, plan.runId);
          contexts.set(step.rowId, context);
          try {
            const mapped = this.requestMapper.map(
              service.fields,
              row,
              context.snapshot(),
            );
            const input: Record<string, unknown> = {
              headers: mapped.headers,
              body: mapped.body,
              query: mapped.query,
              path: mapped.path,
            };
            step.result = await engine.execute(
              step.rowId,
              step.operationId,
              input,
            );
            status = step.result.status;
            step.status = status;
            if (status === "PASSED") {
              context.set(`${step.operationId}:complete`, true);
            }
          } catch (error) {
            status = "ERROR";
            step.status = status;
            step.result = {
              rowId: step.rowId,
              operationId: step.operationId,
              status: "ERROR",
              durationMs: 0,
              assertions: [],
              error:
                error instanceof Error ? error.message : "Error de ejecución.",
            };
          }
        }
      }

      states.set(step.id, status);
      steps.push(step);
      onEvent({
        type: "progress",
        runId: plan.runId,
        completed: index + 1,
        total: plan.steps.length,
        step,
      });
    }

    const finishedAt = new Date();
    const statusCounts = Object.fromEntries(
      resultStatuses.map((status) => [
        status,
        steps.filter((step) => step.status === status).length,
      ]),
    ) as Record<ResultStatus, number>;
    const result: RunResult = {
      runId: plan.runId,
      mode: "DEMO",
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      steps,
      statusCounts,
    };
    if (!wasCancelled) onEvent({ type: "finished", result });
    return result;
  }
}
