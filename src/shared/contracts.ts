import { z } from "zod";
import {
  ExecutionProfileSchema,
  ExecutionRowSchema,
  ServiceDefinitionSchema,
  CatalogEntrySchema,
  type ExecutionPlan,
  type ExecutionProfile,
  type ExecutionRow,
  type ServiceDefinition,
  type CatalogEntry,
} from "../core/domain/models";

export const IpcChannels = {
  bootstrap: "app:bootstrap",
  saveRows: "data:save",
  importRows: "data:import",
  saveJson: "data:export-json",
  exportExcel: "results:export-excel",
  prepareRun: "run:prepare",
  executeDemo: "run:demo",
  cancelRun: "run:cancel",
  exportReport: "report:export",
  runEvent: "run:event",
} as const;

export const SaveRowsSchema = z.object({
  rows: z.array(ExecutionRowSchema).min(1).max(500),
});

export const PrepareRunSchema = z.object({
  selectedIds: z.array(z.string().min(1)).min(1).max(500),
  operationId: z.string().min(1).max(80),
});

export const RunIdSchema = z.object({ runId: z.string().uuid() });

export const ExecutionStepSchema = z.object({
  id: z.string(),
  rowId: z.string(),
  operationId: z.string(),
  prerequisites: z.array(z.string()),
  status: z.enum([
    "PENDING",
    "RUNNING",
    "PASSED",
    "FAILED",
    "ERROR",
    "BLOCKED",
    "SKIPPED",
    "UNVERIFIED",
    "UNKNOWN",
  ]),
  result: z
    .object({
      rowId: z.string(),
      operationId: z.string(),
      status: z.enum([
        "PASSED",
        "FAILED",
        "ERROR",
        "BLOCKED",
        "SKIPPED",
        "UNVERIFIED",
        "UNKNOWN",
      ]),
      httpStatus: z.number().optional(),
      durationMs: z.number(),
      assertions: z.array(
        z.object({
          name: z.string(),
          passed: z.boolean(),
          message: z.string().optional(),
        }),
      ),
      error: z.string().optional(),
    })
    .optional(),
});

export const ExecutionEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("progress"),
    runId: z.string(),
    completed: z.number(),
    total: z.number(),
    step: ExecutionStepSchema,
  }),
  z.object({
    type: z.literal("finished"),
    result: z.object({
      runId: z.string(),
      mode: z.literal("DEMO"),
      startedAt: z.string(),
      finishedAt: z.string(),
      steps: z.array(ExecutionStepSchema),
      statusCounts: z.record(
        z.enum([
          "PASSED",
          "FAILED",
          "ERROR",
          "BLOCKED",
          "SKIPPED",
          "UNVERIFIED",
          "UNKNOWN",
        ]),
        z.number(),
      ),
    }),
  }),
  z.object({ type: z.literal("cancelled"), runId: z.string() }),
  z.object({
    type: z.literal("error"),
    runId: z.string(),
    message: z.string(),
  }),
]);

export interface BootstrapData {
  services: ServiceDefinition[];
  catalogs: Record<string, CatalogEntry[]>;
  rows: ExecutionRow[];
  profile: ExecutionProfile;
  dataDirectory: string;
  safeStorageAvailable: boolean;
}

export interface PrepareRunResponse {
  plan: ExecutionPlan;
}

export interface DesktopApi {
  getBootstrap(): Promise<BootstrapData>;
  saveRows(rows: ExecutionRow[]): Promise<void>;
  importRows(): Promise<ExecutionRow[] | null>;
  exportJson(): Promise<void>;
  exportExcel(): Promise<void>;
  prepareRun(
    selectedIds: string[],
    operationId: string,
  ): Promise<PrepareRunResponse>;
  executeDemo(runId: string): Promise<void>;
  cancelRun(runId: string): Promise<void>;
  exportReport(): Promise<void>;
  onRunEvent(
    callback: (event: z.infer<typeof ExecutionEventSchema>) => void,
  ): () => void;
}

export const bootstrapSchema = z.object({
  services: ServiceDefinitionSchema.array(),
  catalogs: z.record(z.string(), CatalogEntrySchema.array()),
  rows: ExecutionRowSchema.array(),
  profile: ExecutionProfileSchema,
  dataDirectory: z.string(),
  safeStorageAvailable: z.boolean(),
});
