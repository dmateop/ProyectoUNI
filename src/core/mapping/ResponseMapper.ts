export class ResponseMapper {
  extract<T>(response: unknown, path: string): T | undefined {
    return path.split(".").reduce<unknown>((current, segment) => {
      if (typeof current !== "object" || current === null) return undefined;
      return (current as Record<string, unknown>)[segment];
    }, response) as T | undefined;
  }
}
