import type { ExecutionEngine, OperationResult } from "../domain/models";

export class MockExecutor implements ExecutionEngine {
  constructor(private readonly delayMs = 40) {}

  async execute(rowId: string, operationId: string): Promise<OperationResult> {
    await new Promise<void>((resolve) => setTimeout(resolve, this.delayMs));
    return {
      rowId,
      operationId,
      status: "PASSED",
      httpStatus: 200,
      durationMs: this.delayMs,
      assertions: [{ name: "Resultado DEMO simulado", passed: true }],
    };
  }
}
