import { randomUUID } from "node:crypto";
import type {
  ExecutionPlan,
  ExecutionRow,
  ExecutionStep,
  ServiceDefinition,
} from "../domain/models";
import { DataValidator } from "../validation/DataValidator";
import { DependencyResolver } from "./DependencyResolver";

export class ExecutionPlanBuilder {
  constructor(
    private readonly validator: DataValidator,
    private readonly dependencies: DependencyResolver,
  ) {}

  build(
    rows: readonly ExecutionRow[],
    selectedRowIds: readonly string[],
    operationIds: readonly string[],
    services: readonly ServiceDefinition[],
  ): ExecutionPlan {
    const selected = rows.filter((row) => selectedRowIds.includes(row.id));
    if (selected.length !== new Set(selectedRowIds).size) {
      throw new Error("La selección incluye registros inexistentes.");
    }
    if (selected.length === 0) {
      throw new Error("Selecciona al menos un registro.");
    }
    if (operationIds.length === 0) {
      throw new Error("Selecciona al menos una operación.");
    }

    const orderedServices = this.dependencies.resolve(operationIds, services);
    const issues = this.validator.validatePlan(selected, orderedServices);
    const steps: ExecutionStep[] = [];

    for (const row of selected) {
      for (const service of orderedServices) {
        steps.push({
          id: `${row.id}:${service.id}`,
          rowId: row.id,
          operationId: service.id,
          prerequisites: service.dependencies.map(
            (dependency) => `${row.id}:${dependency}`,
          ),
          status: "PENDING",
        });
      }
    }

    return {
      runId: randomUUID(),
      selectedRowIds: selected.map((row) => row.id),
      steps,
      valid: issues.length === 0,
      issues,
    };
  }
}
