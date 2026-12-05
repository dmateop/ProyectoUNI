import { randomUUID } from "node:crypto";
import type { FieldDefinition, MappedRequest } from "../domain/models";

export class RequestMapper {
  map(
    fields: readonly FieldDefinition[],
    row: Record<string, unknown>,
    context: Readonly<Record<string, unknown>> = {},
    now = new Date(),
  ): MappedRequest {
    const request: MappedRequest = {
      headers: {},
      body: {},
      query: {},
      path: {},
    };

    for (const field of fields) {
      let value =
        row[field.field] ?? context[field.field] ?? field.defaultValue;
      if (field.source === "generated" && field.field === "requestId") {
        value = randomUUID();
      } else if (field.source === "generated" && field.dataType === "date") {
        value = now.toISOString();
      } else if (
        field.source === "generated" &&
        field.field === "requestDate"
      ) {
        value = now.toISOString();
      }
      if (value === undefined || value === null || value === "") continue;

      switch (field.location) {
        case "header":
          request.headers[field.apiField] = String(value);
          break;
        case "query":
          request.query[field.apiField] = String(value);
          break;
        case "path":
          request.path[field.apiField] = String(value);
          break;
        case "body":
          this.setNested(request.body, field.apiField, value);
          break;
      }
    }

    return request;
  }

  private setNested(
    target: Record<string, unknown>,
    path: string,
    value: unknown,
  ): void {
    const segments = path.split(".");
    let current = target;
    for (const segment of segments.slice(0, -1)) {
      const child = current[segment];
      if (typeof child !== "object" || child === null || Array.isArray(child)) {
        current[segment] = {};
      }
      current = current[segment] as Record<string, unknown>;
    }
    current[segments[segments.length - 1]] = value;
  }
}

export const generateRequestId = (): string => randomUUID();
