import newman from "newman";
import type { CollectionDefinition } from "postman-collection";
import type {
  AssertionResult,
  ExecutionEngine,
  OperationResult,
} from "../domain/models";
import { ResultClassifier } from "../results/ResultClassifier";

export type NewmanCollectionProvider = (
  operationId: string,
  input: Record<string, unknown>,
) => CollectionDefinition;

export class NewmanExecutor implements ExecutionEngine {
  constructor(
    private readonly collections: NewmanCollectionProvider,
    private readonly classifier = new ResultClassifier(),
    private readonly requestTimeoutMs = 5_000,
    private readonly scriptTimeoutMs = 1_000,
  ) {
    if (requestTimeoutMs <= 0 || scriptTimeoutMs <= 0) {
      throw new Error(
        "Los tiempos límite de Newman deben ser finitos y positivos.",
      );
    }
  }

  async execute(
    rowId: string,
    operationId: string,
    input: Record<string, unknown>,
  ): Promise<OperationResult> {
    const collection = this.collections(operationId, input);
    this.assertLoopbackOnly(collection);
    const started = Date.now();
    const assertions: AssertionResult[] = [];
    let httpStatus: number | undefined;
    let doneFailureCount = 0;

    return new Promise<OperationResult>((resolve) => {
      const runner = newman.run(
        {
          collection,
          timeout: this.requestTimeoutMs + this.scriptTimeoutMs + 2_000,
          timeoutRequest: this.requestTimeoutMs,
          timeoutScript: this.scriptTimeoutMs,
          insecure: false,
          ignoreRedirects: true,
          suppressExitCode: true,
          reporters: [],
        },
        (error, summary) => {
          const failures = summary?.run.failures ?? [];
          for (const failure of failures) {
            const name = failure.error?.test || failure.at;
            if (
              !assertions.some(
                (assertion) => assertion.name === name && !assertion.passed,
              )
            ) {
              assertions.push({
                name,
                passed: false,
                message: failure.error?.message,
              });
            }
          }
          if (doneFailureCount > 0 && assertions.length === 0) {
            assertions.push({
              name: "Newman reportó aserciones fallidas.",
              passed: false,
            });
          }
          const ambiguous = Boolean(error);
          const errorMessage = error?.message;
          const expectedStatus =
            typeof input.expectedHttpStatus === "number"
              ? input.expectedHttpStatus
              : undefined;
          resolve({
            rowId,
            operationId,
            status: this.classifier.classify(
              httpStatus,
              assertions,
              errorMessage,
              expectedStatus,
              ambiguous,
            ),
            httpStatus,
            durationMs: Date.now() - started,
            assertions,
            ...(errorMessage ? { error: errorMessage } : {}),
          });
        },
      );

      runner.on(
        "request",
        (_error: Error | null, args: { response?: { code?: number } }) => {
          httpStatus = args.response?.code ?? httpStatus;
        },
      );
      runner.on(
        "assertion",
        (
          _error: Error | null,
          args: { assertion?: string; error?: { message?: string } },
        ) => {
          if (!args.assertion) return;
          assertions.push({
            name: args.assertion,
            passed: !args.error,
            ...(args.error?.message ? { message: args.error.message } : {}),
          });
        },
      );
      runner.on(
        "done",
        (
          _error: Error | null,
          summary?: { run?: { failures?: unknown[] } },
        ) => {
          doneFailureCount = summary?.run?.failures?.length ?? 0;
        },
      );
    });
  }

  private assertLoopbackOnly(collection: CollectionDefinition): void {
    const urls: string[] = [];
    const visit = (value: unknown): void => {
      if (Array.isArray(value)) {
        value.forEach(visit);
        return;
      }
      if (typeof value !== "object" || value === null) return;
      const item = value as Record<string, unknown>;
      if (
        "request" in item &&
        item.request &&
        typeof item.request === "object"
      ) {
        const request = item.request as Record<string, unknown>;
        const rawUrl =
          typeof request.url === "string"
            ? request.url
            : typeof request.url === "object" &&
                request.url !== null &&
                "raw" in request.url &&
                typeof request.url.raw === "string"
              ? request.url.raw
              : undefined;
        if (rawUrl) urls.push(rawUrl);
      }
      Object.values(item).forEach(visit);
    };

    visit(collection);
    if (urls.length === 0) {
      throw new Error("La colección no contiene solicitudes verificables.");
    }
    for (const rawUrl of urls) {
      let parsed: URL;
      try {
        parsed = new URL(rawUrl);
      } catch {
        throw new Error("La colección contiene una URL no válida.");
      }
      if (
        parsed.hostname !== "127.0.0.1" ||
        !["http:", "https:"].includes(parsed.protocol) ||
        !parsed.port
      ) {
        throw new Error(
          "Newman solo puede ejecutarse contra 127.0.0.1 con puerto explícito.",
        );
      }
    }
  }
}
