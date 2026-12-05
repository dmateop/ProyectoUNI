# Arquitectura

Monolito modular de escritorio y almacenamiento local. Las flechas muestran dependencias de código; el renderer solo conversa con Main mediante la API tipada del preload. Los datos y reportes de trabajo se guardan bajo `%LOCALAPPDATA%`; catálogos y definiciones son recursos locales de solo lectura.

## Componentes C01–C10

| Componente                                | Responsabilidad                                                                                                                                             | Directorios reales                                                 |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| C01 Interfaz                              | Editor AG Grid Community, metadatos dinámicos, selección, monitor, resultados y configuración. Pegado TSV se realiza en diálogo local.                      | `src/renderer.ts`, `src/index.html`, `src/index.css`               |
| C02 CatalogManager                        | Validación Zod, consulta de bancos/cámaras y compatibilidad por operación.                                                                                  | `src/core/catalog/`, `resources/catalogs/`                         |
| C03 MetadataManager                       | Valida servicios, campos, dependencias y perfil DEMO.                                                                                                       | `src/core/metadata/`, `resources/services/`, `resources/profiles/` |
| C04 DataValidator                         | Reglas de obligatoriedad, tipo, catálogos y condiciones antes de generar el plan.                                                                           | `src/core/validation/`                                             |
| C05 RegressionOrchestrator                | Ordena operaciones, mantiene contexto separado por fila y bloquea dependientes no satisfechos.                                                              | `src/core/orchestration/`                                          |
| C06 RequestMapper / ResponseMapper        | Mapeo tipado entre campos/metadatos, objetos JSON anidados y salidas.                                                                                       | `src/core/mapping/`                                                |
| C07 NewmanExecutor / MockExecutor         | Adaptador Newman de loopback y executor simulado bajo la misma interfaz. El adaptador Newman se verifica en pruebas; la aplicación solo usa el worker DEMO. | `src/core/execution/`, `src/main/workers/`, `tests/integration/`   |
| C08 ResultClassifier / ReportGenerator    | Clasificación, estados, aserciones y sanitización/escape HTML de reportes.                                                                                  | `src/core/results/`, `src/core/reporting/`                         |
| C09 LocalStorageManager                   | Datos JSON locales, importación CSV/XLSX y exportación JSON/Excel/CSV e historial de reportes.                                                              | `src/infrastructure/storage/`                                      |
| C10 CredentialManager / DestinationPolicy | Verifica disponibilidad de `safeStorage`, no guarda secretos en esta fase y conserva política HTTPS para destinos futuros.                                  | `src/infrastructure/security/`                                     |

```mermaid
flowchart LR
  subgraph UI["Proceso renderer (sandbox)"]
    C01["C01 Interfaz<br/>AG Grid Community"]
  end
  subgraph Bridge["Proceso renderer: preload"]
    P["contextBridge<br/>API IPC tipada"]
  end
  subgraph Main["Proceso main Electron"]
    IPC["IPC validado con Zod<br/>diálogos y ciclo de vida"]
    C02["C02 CatalogManager"]
    C03["C03 MetadataManager"]
    C04["C04 DataValidator"]
    C05["C05 RegressionOrchestrator<br/>ExecutionPlanBuilder / DependencyResolver"]
    C06["C06 RequestMapper / ResponseMapper"]
    C08["C08 ResultClassifier / ReportGenerator"]
    C09["C09 LocalStorageManager"]
    C10["C10 CredentialManager / DestinationPolicy"]
  end
  subgraph Utility["Proceso utilityProcess aislado"]
    C07["C07 MockExecutor DEMO<br/>NewmanExecutor no se habilita en UI"]
  end
  RES["resources/ solo lectura"]
  LOCAL["%LOCALAPPDATA%<br/>datos / reportes / logs"]

  C01 --> P --> IPC
  IPC --> C02
  IPC --> C03
  C03 --> C04 --> C05
  C05 --> C06
  IPC -->|mensajes sanitizados y tipados| C07
  C07 -->|progreso / resultados DEMO| IPC
  C05 --> C08
  IPC --> C09 --> LOCAL
  C08 --> C09
  C10 -. "sin secretos persistidos" .-> IPC
  RES --> C02
  RES --> C03
```

## Secuencia de ejecución DEMO

```mermaid
sequenceDiagram
  autonumber
  participant UI as C01 Renderer sandbox
  participant Preload as Preload contextBridge
  participant Main as Main / IPC
  participant Core as C02–C05 Core
  participant Worker as C07 utilityProcess
  participant Storage as C08–C09 reportes locales

  UI->>Preload: getBootstrap / saveRows
  Preload->>Main: canales IPC concretos
  Main->>Main: valida remitente, Zod y límites
  Main->>Storage: lee/escribe datos por ruta interna
  UI->>Preload: prepareRun(selectedIds, operationId)
  Preload->>Main: payload serializable sin rutas
  Main->>Core: metadatos, filas guardadas y perfil DEMO
  Core->>Core: valida, resuelve dependencias y construye plan
  Main-->>Preload: plan e incidencias
  UI->>Preload: executeDemo(runId)
  Preload->>Main: identificador del plan en memoria
  Main->>Worker: pasos sanitizados, sin datos ni credenciales
  loop ejecución simulada secuencial
    Worker-->>Main: evento de progreso tipado
    Main-->>Preload: evento validado
    Preload-->>UI: callback con función de desuscripción
  end
  Worker-->>Main: resultados DEMO
  Main->>Storage: reporte JSON/HTML depurado
  Main-->>UI: resultado final
```

## Newman loopback de integración

`NewmanExecutor` implementa `ExecutionEngine` y recibe un proveedor de colecciones por inyección. Antes de llamar `newman.run()` inspecciona las URLs y permite únicamente HTTP/HTTPS con host `127.0.0.1` y puerto explícito; configura tiempos finitos, `insecure: false` y no sigue redirects. La prueba usa una fixture Postman v2.1 sintética, sustituye el puerto solo en memoria y levanta/cierra un servidor efímero en `127.0.0.1`. El renderer no puede invocar este adaptador ni enviar una colección.

Las llamadas a APIs corporativas, secretos, scripts o colecciones importadas no forman parte del flujo actual. La activación futura requiere revisión de colección y destinos, política de egreso y aprobación de acceso.
