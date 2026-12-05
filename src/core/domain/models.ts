import { z } from "zod";

export const FieldDefinitionSchema = z.object({
  field: z.string().min(1),
  label: z.string().min(1),
  apiField: z.string().min(1),
  location: z.enum(["header", "body", "query", "path"]),
  dataType: z.enum(["string", "number", "boolean", "date"]),
  editor: z.enum(["text", "number", "checkbox", "select", "date"]),
  required: z.boolean(),
  editable: z.boolean(),
  catalog: z.string().optional(),
  defaultValue: z.union([z.string(), z.number(), z.boolean()]).optional(),
  source: z.enum(["manual", "default", "generated", "dependent", "protected"]),
  description: z.string(),
  conditional: z
    .object({
      field: z.string(),
      equals: z.union([z.string(), z.number(), z.boolean()]),
      required: z.boolean().optional(),
      allowedValues: z.array(z.string()).optional(),
    })
    .optional(),
});

export const ServiceDefinitionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  operation: z.string().min(1),
  dependencies: z.array(z.string()),
  fields: z.array(FieldDefinitionSchema),
});

export const CatalogEntrySchema = z.object({
  value: z.string(),
  label: z.string(),
  operations: z.array(z.string()).optional(),
});

export const ExecutionProfileSchema = z.object({
  id: z.string(),
  label: z.string(),
  mode: z.literal("DEMO"),
  operations: z.array(z.string()),
});

export const ExecutionRowSchema = z
  .object({ id: z.string().min(1) })
  .catchall(z.union([z.string(), z.number(), z.boolean(), z.null()]));

export type FieldDefinition = z.infer<typeof FieldDefinitionSchema>;
export type ServiceDefinition = z.infer<typeof ServiceDefinitionSchema>;
export type CatalogEntry = z.infer<typeof CatalogEntrySchema>;
export type ExecutionProfile = z.infer<typeof ExecutionProfileSchema>;
export type ExecutionRow = z.infer<typeof ExecutionRowSchema>;
export type ResultStatus =
  | "PASSED"
  | "FAILED"
  | "ERROR"
  | "BLOCKED"
  | "SKIPPED"
  | "UNVERIFIED"
  | "UNKNOWN";

export interface AssertionResult {
  name: string;
  passed: boolean;
  message?: string;
}

export interface OperationResult {
  rowId: string;
  operationId: string;
  status: ResultStatus;
  httpStatus?: number;
  durationMs: number;
  assertions: AssertionResult[];
  error?: string;
}

export interface ExecutionStep {
  id: string;
  rowId: string;
  operationId: string;
  prerequisites: string[];
  status: ResultStatus | "PENDING" | "RUNNING";
  result?: OperationResult;
}

export interface ExecutionPlan {
  runId: string;
  selectedRowIds: string[];
  steps: ExecutionStep[];
  valid: boolean;
  issues: ValidationIssue[];
}

export interface ValidationIssue {
  rowId: string;
  field?: string;
  message: string;
}

export interface RunResult {
  runId: string;
  mode: "DEMO";
  startedAt: string;
  finishedAt: string;
  steps: ExecutionStep[];
  statusCounts: Record<ResultStatus, number>;
}

export type ExecutionEvent =
  | {
      type: "progress";
      runId: string;
      completed: number;
      total: number;
      step: ExecutionStep;
    }
  | { type: "finished"; result: RunResult }
  | { type: "cancelled"; runId: string };

export interface MappedRequest {
  headers: Record<string, string>;
  body: Record<string, unknown>;
  query: Record<string, string>;
  path: Record<string, string>;
}

export interface ExecutionEngine {
  execute(
    rowId: string,
    operationId: string,
    input: Record<string, unknown>,
  ): Promise<OperationResult>;
}
