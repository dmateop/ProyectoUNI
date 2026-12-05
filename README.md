# Commerce Regression QA Tool

Aplicación local de escritorio para preparar datos sintéticos, planificar regresiones de comercios y consultar reportes locales. Versión inicial `0.1.0`. El modo predeterminado es **DEMO**: usa un executor simulado, no realiza llamadas de red y no permite habilitar APIs reales.

Esta fase no incluye gestor de requerimientos/casos de prueba, Selenium, backend web, base de datos centralizada, infraestructura cloud, ejecución de colecciones importadas, terminales ni registro de nuevas llaves. Los metadatos de demostración son parciales y deben conciliarse con contratos aprobados antes de habilitar una integración real.

## Arquitectura

Aplicación Electron de monolito modular y local-first. La interfaz no accede a Node.js, filesystem, secretos ni Newman. Main valida solicitudes IPC y rutas; un `utilityProcess` ejecuta la simulación sin bloquear la interfaz. El núcleo TypeScript no depende de Electron ni AG Grid.

Consulta [`docs/architecture.md`](docs/architecture.md) para los diagramas y los límites C01–C10.

## Requisitos y versiones

- Windows x64 para desarrollo y creación del instalador; Git.
- Node.js `24.x` LTS (referencia comprobada: `v24.15.0`) y npm `>=10` (referencia comprobada: `11.21.2`).
- Registro npm accesible con los permisos aprobados. Si se usa un registro corporativo, configura autenticación vigente, proxy y certificados corporativos según las instrucciones internas. No desactives la verificación TLS para resolver errores de certificados.
- Copilot CLI es opcional para desarrollo y no se necesita para ejecutar el instalador.

Comprobar el entorno:

```powershell
node -v
npm -v
git --version
```

Las versiones instaladas en esta entrega incluyen Electron `45.6.1`, Electron Forge y maker Squirrel `7.11.2`, TypeScript `5.9.3`, AG Grid Community `36.3.0`, Newman `6.2.3`, Zod `4.6.7`, PapaParse `5.7.1`, ExcelJS `4.4.0`, electron-log `5.4.4`, Vitest `5.1.2`, ESLint `8.57.1` y Prettier `3.10.2`. `package-lock.json` fija el árbol reproducible; usa `npm ci` para instalar las versiones bloqueadas.

## Desarrollo

Desde el directorio de este proyecto:

```powershell
npm ci
npm start
npm run typecheck
npm run lint
npm test
npm run package
npm run make
```

`npm start` y los comandos de empaquetado compilan primero `src/main/workers/execution-worker.ts`. Si la instalación devuelve errores de autenticación del registro, proxy o certificados, resuelve el acceso aprobado al registro y vuelve a ejecutar `npm ci`; no uses `npm audit fix --force` ni reduzcas validaciones de seguridad.

Validación de esta entrega en Node.js `24.15.0` y npm `11.21.2`: `npm run typecheck`, `npm run lint`, `npm test` (13 pruebas), `npm run package` y `npm run make` finalizaron correctamente. Newman se prueba con la fixture loopback descrita arriba. El empaquetado del worker muestra dos advertencias de Webpack porque `postman-sandbox` busca `browserify` y `browserify/lib/builtins`; no impidieron estas pruebas, pero scripts Postman que dependan de esos módulos requieren revisión antes de ampliar su uso. La última instalación reportó 75 vulnerabilidades del árbol de dependencias, incluidas 3 críticas; quedan pendientes de evaluación y no se aplicó una actualización forzada.

## Prueba rápida DEMO

1. Ejecuta `npm start`; la ventana local abre con el ambiente `DEMO · SIN RED`.
2. En **Editor**, edita las dos filas sintéticas o agrega filas. Los selectores de `X-CompanyId`, `Commerce.BankId` y `Partner.BankInfo.BankId` conservan valores distintos y ceros iniciales.
3. Selecciona una o más filas y abre **Regresiones**.
4. Pulsa **Preparar lote y simular**. Se validan campos/metadatos y el worker reporta progreso; la simulación no accede a la red.
5. Consulta los estados en **Resultados** y exporta el reporte HTML/JSON o Excel. Los errores y las aserciones se depuran y el reporte HTML escapa contenido.
6. Para pegar texto tabular usa **Pegar TSV**; la selección de celdas, el pegado de portapapeles de AG Grid y las funciones Enterprise no se requieren.

La integración Newman se prueba por separado con una colección sintética Postman v2.1 y un servidor HTTP efímero ligado exclusivamente a `127.0.0.1` en un puerto dinámico. El servidor se cierra al terminar la prueba. El adaptador solo admite ese destino loopback; el flujo de la aplicación no instancia el adaptador y las APIs reales siguen bloqueadas.

## Archivos locales y recursos

- Datos y configuraciones de trabajo: `%LOCALAPPDATA%\CommerceRegressionQaTool\data`.
- Reportes de historial: `%LOCALAPPDATA%\CommerceRegressionQaTool\reports`.
- Logs: `%LOCALAPPDATA%\CommerceRegressionQaTool\logs`.
- Catálogos, metadatos, perfil DEMO, plantilla y colección sintética: directorio `resources/` del proyecto o del paquete de solo lectura.

El directorio modificable se mantiene separado de los recursos de solo lectura. El renderer no recibe rutas arbitrarias; importar/exportar usa diálogos nativos. No se guardan tokens, credenciales, headers de autorización ni cuerpos sensibles. Si `safeStorage` no está disponible, no se persisten secretos en texto plano; en esta fase no hay campos para introducir secretos.

### Añadir recursos sintéticos

- Añade catálogos JSON en `resources/catalogs/` y registra su nombre al inicializar `CatalogManager`.
- Edita `resources/services/services.json`; Zod valida campos, tipos, ubicaciones, origen, obligatoriedad, reglas condicionales y dependencias.
- Mantén `X-CompanyId`, `Commerce.BankId` y `Partner.BankInfo.BankId` como campos separados. Los catálogos de demostración no representan un contrato de producción.
- Solo conserva fixtures Postman sintéticas. No importes colecciones corporativas ni ejecutes archivos de origen no confiable.

## Empaquetado y uso final

`npm run package` genera el paquete sin instalador bajo `out/commerce-regression-qa-tool-win32-x64/`. `npm run make` usa el maker Squirrel para producir el instalador bajo `out/make/squirrel.windows/x64/`. Comprueba los directorios al ejecutar los comandos: no se afirma que exista un instalador firmado. La firma corporativa queda pendiente de certificados y procedimiento aprobados.

Cuando se entrega un paquete construido correctamente, el tester final no necesita Node.js, Newman global, Postman ni Copilot CLI. El paquete debe incluir la aplicación, Newman como dependencia local y el worker compilado; verifica el contenido de `resources/` antes de distribuirlo. Esta entrega no se publica ni sincroniza a servicios externos.

## Solución de problemas y límites

- **Instalación:** confirma Node/npm, acceso autorizado al registro y que `npm ci` termine sin errores. Conserva el `package-lock.json`.
- **Proxy o certificados:** configura el proxy y CA aprobados para Node/npm; no cambies `strict-ssl`, desactives TLS ni uses un registro no autorizado.
- **TypeScript o lint:** ejecuta `npm run typecheck` y `npm run lint` desde este directorio y atiende el primer error completo.
- **Worker:** `npm start`, `npm run package` y `npm run make` lo compilan. Si falta `dist/main/workers/execution-worker.js`, ejecuta `npm run build:worker`.
- **Paquete/instalador:** ejecuta `npm run package` antes de `npm run make`, confirma arquitectura Windows x64 y permisos de escritura en `out/`. La firma no está configurada.
- **GUI:** se necesita una sesión Windows interactiva para comprobar el arranque visual.

La comparación avanzada de líneas base, decodificación QR específica del core y validación automatizada Oracle/logs quedan previstas para otra fase. La ejecución futura de APIs requiere revisión de scripts Postman, destinos permitidos, controles de egreso y aprobación del acceso; no es una opción de configuración en esta versión.
