import type { ServiceDefinition } from "../domain/models";

export class DependencyResolver {
  resolve(
    requestedIds: readonly string[],
    services: readonly ServiceDefinition[],
  ): ServiceDefinition[] {
    const byId = new Map(services.map((service) => [service.id, service]));
    const ordered: ServiceDefinition[] = [];
    const visiting = new Set<string>();
    const visited = new Set<string>();

    const visit = (id: string): void => {
      if (visited.has(id)) return;
      if (visiting.has(id)) {
        throw new Error(`Ciclo de dependencias en ${id}.`);
      }
      const service = byId.get(id);
      if (!service) throw new Error(`Servicio desconocido: ${id}`);

      visiting.add(id);
      for (const dependency of service.dependencies) visit(dependency);
      visiting.delete(id);
      visited.add(id);
      ordered.push(service);
    };

    for (const id of requestedIds) visit(id);
    return ordered;
  }
}
