import type { AssertionResult, ResultStatus } from "../domain/models";

export class ResultClassifier {
  classify(
    httpStatus: number | undefined,
    assertions: readonly AssertionResult[],
    error?: string,
    expectedStatus?: number,
    ambiguous = false,
  ): ResultStatus {
    if (ambiguous) return "UNKNOWN";
    if (error) return "ERROR";
    if (httpStatus === undefined) return "UNKNOWN";
    if (assertions.some((assertion) => !assertion.passed)) return "FAILED";
    if (assertions.length === 0) return "UNVERIFIED";
    if (expectedStatus !== undefined) {
      return httpStatus === expectedStatus ? "PASSED" : "FAILED";
    }
    return httpStatus >= 200 && httpStatus < 300 ? "PASSED" : "FAILED";
  }
}
