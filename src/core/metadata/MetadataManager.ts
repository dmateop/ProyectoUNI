import {
  ExecutionProfileSchema,
  ServiceDefinitionSchema,
  type ExecutionProfile,
  type FieldDefinition,
  type ServiceDefinition,
} from "../domain/models";
import { getDynamicFields } from "./DynamicFields";

export class MetadataManager {
  readonly services: readonly ServiceDefinition[];
  readonly profile: ExecutionProfile;

  constructor(services: unknown, profile: unknown) {
    this.services = ServiceDefinitionSchema.array().parse(services);
    this.profile = ExecutionProfileSchema.parse(profile);

    const ids = new Set(this.services.map((service) => service.id));
    if (ids.size !== this.services.length) {
      throw new Error("Los identificadores de servicio deben ser únicos.");
    }
    for (const service of this.services) {
      for (const dependency of service.dependencies) {
        if (!ids.has(dependency)) {
          throw new Error(`Dependencia desconocida: ${dependency}`);
        }
      }
    }
  }

  getService(id: string): ServiceDefinition {
    const service = this.services.find((item) => item.id === id);
    if (!service) {
      throw new Error(`Servicio desconocido: ${id}`);
    }
    return service;
  }

  getFields(id: string): readonly FieldDefinition[] {
    return this.getService(id).fields;
  }

  getDynamicFields(id: string): readonly FieldDefinition[] {
    return getDynamicFields(id, this.services);
  }
}
