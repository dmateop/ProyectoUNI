import { z } from "zod";
import {
  ExecutionRowSchema,
  ServiceDefinitionSchema,
} from "../../core/domain/models";
import { MockExecutor } from "../../core/execution/MockExecutor";
import { RegressionOrchestrator } from "../../core/orchestration/RegressionOrchestrator";
export { NewmanExecutor } from "../../core/execution/NewmanExecutor";

const StepSchema = z.object({
  id: z.string(),
  rowId: z.string(),
  operationId: z.string(),
  prerequisites: z.array(z.string()),
  status: z.literal("PENDING"),
});
const PlanSchema = z.object({
  runId: z.string().uuid(),
  selectedRowIds: z.array(z.string()),
  steps: z.array(StepSchema),
  valid: z.literal(true),
  issues: z.array(
    z.object({
      rowId: z.string(),
      field: z.string().optional(),
      message: z.string(),
    }),
  ),
});
const WorkerCommandSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("run"),
    plan: PlanSchema,
    rows: ExecutionRowSchema.array(),
    services: ServiceDefinitionSchema.array(),
  }),
  z.object({ type: z.literal("cancel"), runId: z.string().uuid() }),
]);

let activeRunId: string | undefined;
let activeController: AbortController | undefined;

process.parentPort.on("message", (messageEvent) => {
  const parsed = WorkerCommandSchema.safeParse(messageEvent.data);
  if (!parsed.success) throw new Error("Mensaje interno de ejecución inválido.");
  const command = parsed.data;
  if (command.type === "cancel") {
    if (command.runId === activeRunId) activeController?.abort();
    return;
  }
  if (activeRunId) return;
  activeRunId = command.plan.runId;
  activeController = new AbortController();
  void runDemo(
    command.plan,
    command.rows,
    command.services,
    activeController.signal,
  );
});

async function runDemo(
  plan: z.infer<typeof PlanSchema>,
  rows: z.infer<typeof ExecutionRowSchema>[],
  services: z.infer<typeof ServiceDefinitionSchema>[],
  signal: AbortSignal,
): Promise<void> {
  try {
    await new RegressionOrchestrator().execute(
      plan,
      rows,
      services,
      new MockExecutor(70),
      (event) => process.parentPort.postMessage(event),
      signal,
    );
  } catch {
    process.parentPort.postMessage({
      type: "error",
      runId: plan.runId,
      message: "La simulación DEMO no pudo completarse.",
    });
  }
  setTimeout(() => process.exit(0), 100);
}
