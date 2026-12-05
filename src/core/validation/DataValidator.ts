import type { CatalogManager } from "../catalog/CatalogManager";
import type { MetadataManager } from "../metadata/MetadataManager";
import type {
  ExecutionRow,
  ServiceDefinition,
  ValidationIssue,
} from "../domain/models";

export class DataValidator {
  constructor(
    private readonly catalogs: CatalogManager,
    private readonly metadata: MetadataManager,
  ) {}

  validateRow(
    row: ExecutionRow,
    service: ServiceDefinition,
  ): ValidationIssue[] {
    const issues: ValidationIssue[] = [];

    for (const field of service.fields) {
      const value = row[field.field];
      const conditionalActive =
        field.conditional !== undefined &&
        row[field.conditional.field] === field.conditional.equals;
      const required = field.conditional?.required ?? field.required;
      const requiredNow = required && (!field.conditional || conditionalActive);
      const empty = value === undefined || value === null || value === "";

      if (requiredNow && empty && field.source === "manual") {
        issues.push({
          rowId: row.id,
          field: field.field,
          message: `${field.label} es obligatorio.`,
        });
        continue;
      }
      if (empty) continue;

      if (field.dataType === "string" && typeof value !== "string") {
        issues.push({
          rowId: row.id,
          field: field.field,
          message: `${field.label} debe ser texto.`,
        });
      } else if (
        field.dataType === "number" &&
        (typeof value !== "number" || !Number.isFinite(value))
      ) {
        issues.push({
          rowId: row.id,
          field: field.field,
          message: `${field.label} debe ser un número válido.`,
        });
      } else if (field.dataType === "boolean" && typeof value !== "boolean") {
        issues.push({
          rowId: row.id,
          field: field.field,
          message: `${field.label} debe ser verdadero o falso.`,
        });
      } else if (
        field.dataType === "date" &&
        (typeof value !== "string" || Number.isNaN(Date.parse(value)))
      ) {
        issues.push({
          rowId: row.id,
          field: field.field,
          message: `${field.label} debe ser una fecha válida.`,
        });
      }

      if (
        field.catalog &&
        !this.catalogs.hasValue(field.catalog, value, service.operation)
      ) {
        issues.push({
          rowId: row.id,
          field: field.field,
          message: `${field.label} no pertenece al catálogo permitido.`,
        });
      }
      if (
        field.conditional?.allowedValues &&
        conditionalActive &&
        typeof value === "string" &&
        !field.conditional.allowedValues.includes(value)
      ) {
        issues.push({
          rowId: row.id,
          field: field.field,
          message: `${field.label} no es compatible con la condición.`,
        });
      }
    }

    return issues;
  }

  validatePlan(
    rows: readonly ExecutionRow[],
    services: readonly ServiceDefinition[],
  ): ValidationIssue[] {
    return rows.flatMap((row) =>
      services.flatMap((service) => {
        if (!this.metadata.services.some((item) => item.id === service.id)) {
          throw new Error(`Metadata de servicio desconocida: ${service.id}`);
        }
        return this.validateRow(row, service);
      }),
    );
  }
}
