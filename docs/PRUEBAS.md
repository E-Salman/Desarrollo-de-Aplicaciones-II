# Pruebas y demo reproducible

Para el registro/login actual usar [AUTENTICACION.md](AUTENTICACION.md) y
`scripts/smoke_auth.mjs`. Las instrucciones BASIC de este documento son históricas.

## Unitarias

`.\mvnw.cmd -Pmysql clean verify`: 207 pruebas JUnit/Mockito, 196 sin fallas ni errores y 11 de IA salteadas (30/11/2026). Las pruebas de IA contra Gemini real no cuentan: se corren a mano (ver [ASISTENTE_IA.md](ASISTENTE_IA.md)).

### Cobertura y mutación de la capa de negocio

| Métrica | Herramienta | Meta | Resultado (28/11/2026) |
|---|---|---|---|
| Cobertura de ramas de `business` | JaCoCo | 70% | **86,9%** (238 de 274 ramas) |
| Cobertura de líneas de `business` | JaCoCo | 80% | **91,1%** |
| Mutantes eliminados en `business` | PIT | 60% | **85%** (223 de 262) |

- **JaCoCo:** `.\mvnw.cmd -Pmysql clean verify` genera `target/site/jacoco/index.html`. El CI publica la cobertura por paquete.
- **PIT:** `.\mvnw.cmd -Pmysql test-compile org.pitest:pitest-maven:mutationCoverage` genera `target/pit-reports/index.html`. Muta las clases de `business` (sin los DTO ni `DatosIniciales`, que solo carga datos de demo) con los tests de ese paquete. Si baja de 60%, el build falla. No se puede combinar con `-DskipTests`, porque PIT también se saltea.
- La cobertura de ramas pasó de 61% a 85,8% con `ReglasDeNegocioTest` (86,9% después, con los tests de ganancia realizada). Ese test cubre las validaciones y los caminos alternativos de catálogo, compra, venta, usuarios, órdenes y asistente, y verifica el mensaje de cada rechazo y que no se persista nada. Por eso también elimina mutantes y no solo suma cobertura.
- De los 39 mutantes no eliminados, 23 sobreviven y 16 caen en código sin cubrir. Los que sobreviven son sobre todo límites de comparaciones (`<` en lugar de `<=`) en `PortfolioServiceBean` (7), `CompraServiceBean` (6) y `VentaServiceBean` (4). Quedan para revisar si sobra tiempo.

### Análisis estático (SonarCloud)

El CI analiza con SonarCloud cada push a `entrega_final`, la rama principal del equipo, usando la cobertura de JaCoCo, y espera el resultado del Quality Gate "Sonar way". Si el gate falla, el CI falla. En las demás ramas el paso se saltea, porque el plan gratuito de SonarCloud solo analiza la rama principal. También se saltea si el repositorio no tiene el secreto `SONAR_TOKEN`.

El JavaScript de las pantallas (`src/main/webapp`) queda fuera de la **métrica de cobertura** (`sonar.coverage.exclusions` en el `pom.xml`): no tiene tests unitarios y se prueba en el navegador, con los scripts de puppeteer, Lighthouse y las pruebas en vivo. Sonar lo sigue analizando por bugs, vulnerabilidades y duplicación. Se decidió el 30/11, cuando el merge de las pantallas nuevas sumó unas 290 líneas de JS y el gate cayó a 11,3% de cobertura del código nuevo. El código Java nuevo estaba al 100%.

Alta, una sola vez, por un administrador del repositorio:

1. Entrar a sonarcloud.io con GitHub e importar el repositorio. Las claves esperadas son la organización `e-salman` y el proyecto `E-Salman_Desarrollo-de-Aplicaciones-II`. Si SonarCloud asigna otras, hay que cambiarlas en el `pom.xml`.
2. En el proyecto, ir a *Administration → Analysis Method* y desactivar *Automatic Analysis*, porque el análisis lo hace el CI. En *Administration → Branches and Pull Requests*, renombrar la rama principal a `entrega_final`.
3. Generar un token en *My Account → Security* y guardarlo en GitHub, en *Settings → Secrets and variables → Actions*, como `SONAR_TOKEN`.

## Seguridad, ZAP, accesibilidad y carga

Las herramientas se descargan con `scripts\instalar-herramientas-qa.ps1` (o `config\setup-wildfly.ps1 -HerramientasQA`) en `.tools\qa`, con versiones fijas y verificadas por SHA-256: gitleaks 8.30.1, k6 2.4.0, OWASP ZAP 2.17.0 (sin Docker, con el Java 17+ de `JAVA_HOME`) y Lighthouse 13.6.0. Todas las pruebas usan cuentas `qa-...@inversorar.test` creadas por los scripts con contraseñas al azar. Al terminar se borran con `config/mysql-limpiar-cuentas-qa.sql`, que no toca ninguna otra cuenta.

| Prueba | Comando | Meta | Resultado (regresión del 30/11/2026) |
|---|---|---|---|
| Secretos en el historial | `.tools\qa\gitleaks\gitleaks.exe git . --log-opts="--all" --redact` | Ninguno | **Ninguno** en 52 commits de todas las ramas |
| Seguridad en vivo | `node scripts/pruebas-seguridad.mjs` | Todo correcto | **53 de 53** |
| OWASP ZAP | `scripts\escaneo-zap.ps1` | Sin alertas High | **0 High, 0 Medium, 0 Low** (2 informativas) |
| Lighthouse, móvil | ver abajo | Accesibilidad ≥ 90 | **Accesibilidad 100** en login, dashboard, favoritos y simulador |
| Carga | `scripts\prueba-carga.ps1 -Usuarios 20` | p95 < 500 ms | **p95 55 ms**, p99 79 ms, 0% de errores (7.812 pedidos; el 28/11, con el catálogo de 1.365 instrumentos, p95 40 ms) |
| Broker apagado | `scripts\prueba-broker.ps1 -WildflyHome <carpeta>` | Sin pérdida de mensajes | **Sin pérdida:** la orden #62, en la cola durante el apagado, se entregó de nuevo al volver a levantar y quedó COMPLETADA |

**Seguridad en vivo** (`scripts/pruebas-seguridad.mjs`):
- **Autenticación:** 11 endpoints sin sesión responden 401.
- **JWT:** se rechazan un payload alterado (otra cuenta u otros roles), `alg: none`, otra clave, `exp` vencido, un token malformado, un token válido usado con la sesión de otra cuenta y un token robado sin la cookie de sesión.
- **BOLA/IDOR:** otra cuenta no puede leer, cancelar, descartar ni reintentar una orden ajena, ni verla al enumerar 20 IDs vecinos. Reusar la `Idempotency-Key` de otra cuenta no devuelve su respuesta.
- **BFLA:** la app tiene un solo rol (`USUARIO`). Se probaron métodos no expuestos (405), la consola de WildFly sin credenciales (401) y que la simulación de una cuenta no altere la de otra.
- **Inyecciones:** SQL en la búsqueda, en el ticker y en el ID de la ruta; comodines de `LIKE`; JSON malformado (400 sin stack); un formulario contra un endpoint JSON (415); XSS reflejado; login sin token CSRF (403).
- **Encabezados de seguridad** y página de error sin datos del servidor.
- **Fuerza bruta:** con más de 5 intentos de login por minuto para un mismo email, responde 429 con `Retry-After`, y durante el bloqueo ni la contraseña correcta entra.

**Defectos que encontraron estas pruebas, ya corregidos:**
- Faltaban los encabezados de seguridad. `FiltroEncabezadosSeguridad` agrega:
  - una CSP con nonce: sin `unsafe-inline` y solo con Chart.js y Google Fonts como orígenes externos;
  - `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` y `Cross-Origin-Opener-Policy`.

  Para la CSP, los scripts inline de las vistas llevan el nonce y los `onclick` del login y del registro pasaron a JavaScript.
- `%` y `_` en la búsqueda del catálogo funcionaban como comodines de `LIKE` y devolvían todo el catálogo. Ahora se buscan literales.
- ZAP marcó dos alertas Low. La cookie `JSESSIONID` no tenía `SameSite`: ahora es `Strict` (`WEB-INF/undertow-handlers.conf`). El encabezado `X-Powered-By: JSP/3.1` revelaba la tecnología: lo desactiva `config/wildfly-security.cli`.

**ZAP** corre en modo pasivo (spider y análisis de las respuestas) con la sesión de una cuenta QA, sobre las pantallas y los endpoints GET de la API (`scripts/zap-plan.yaml`). No se corre el escaneo activo, porque enviaría formularios (registro, compras) con datos basura a la base.

**Lighthouse** (perfil móvil):

```powershell
node .tools\qa\lighthouse\node_modules\lighthouse\cli\index.js http://127.0.0.1:8080/inversorar/login --view
```

Para las pantallas con login se pasa la cookie que imprime `node scripts/sesion-qa.mjs` con `--extra-headers`.

| Pantalla | Performance | Accesibilidad | Buenas prácticas | SEO |
|---|---|---|---|---|
| Login | 92 | 100 | 81 | 90 |
| Dashboard | 76 | 100 | 81 | 90 |
| Favoritos | 87 | 100 | 81 | 90 |
| Simulador | 87 | 100 | 81 | 90 |

- Buenas prácticas baja solo porque el entorno local usa HTTP y no HTTPS.
- La performance la limita el primer pintado: las fuentes de Google se cargan con `@import` desde el CSS.

**Carga** (`scripts/carga/k6-carga.js`):
- 20 usuarios virtuales, cada uno con su propia cuenta, porque el límite de pedidos es por usuario.
- Cada usuario navega a ritmo humano: dashboard, resumen, posiciones, órdenes, búsqueda en el catálogo MySQL de 1.365 instrumentos, historial de precios y simulación.
- Las etapas son 30 s de subida, 2 min sostenidos y 15 s de bajada, con unos 48 pedidos por segundo.
- El asistente de IA queda afuera, porque depende del cupo de Gemini.

Historial: en la primera entrega eran 21 pruebas en ComponentesTest y PortfolioSesionTest (`mvn package` con Java 17 y Maven 3.9.9, también en el perfil `demo-init`).

Cobertura: promedio ponderado, vacío, pérdida, Strategy sustituible, consulta por identidad, compra y total, entradas inválidas sin persistencia, simulador aislado y copias defensivas, suma de porcentajes y resolución por principal/rol. Se agregaron casos para separación de monedas, precios de diez decimales y rechazo de compras sin datos suficientes. Estas pruebas no reemplazan las del contenedor.

## Integración MySQL vigente

38 verificaciones HTTP/SQL correctas: catálogo completo, búsqueda, históricos, fecha sin desplazamiento horario, compra válida, validaciones, promedio ponderado, totales por moneda, identidad/rol y persistencia al cerrar la sesión. Se comprobó además que las compras sobreviven a un redespliegue explícito del WAR. El SQL original conservó sus conteos; se limpiaron solamente los registros de las identidades QA. La aplicación local usa MySQL en 18080.

La comprobación de navegador más reciente verificó que Comprar abre directamente el formulario compacto, con Acciones, Bonos, CEDEARs y Monedas visibles pero vacíos, y 1.365 instrumentos bajo Criptomonedas. El catálogo y los históricos son opcionales. El script de abajo es específico para la demo H2: usa AAPL y precios ficticios, por lo que no corresponde ejecutarlo sin adaptar contra MySQL.

Para probar MySQL en otra máquina: seguir MYSQL.md, usar cuentas de prueba separadas, registrar un instrumento con precio y moneda disponibles, comprobar la fila en operaciones, cerrar la sesión y volver a consultar. No usar las cuentas ni las compras reales como datos de pruebas destructivas. El extracto de resultados y callbacks está en EVIDENCIA.md.

## Integración histórica H2

Se desplegó el WAR en WildFly 30.0.1.Final con H2 vacío, usando un servidor separado en localhost:28080. Se crearon cuentas efímeras de prueba fuera del repositorio. No se usó la BD del equipo.

La ejecución posterior al refactor pasó las 37 comprobaciones HTTP. Se redesplegó además el WAR normal con generación de esquema none y se verificaron USD 2.850 invertidos y USD 75 de ganancia, conservando las dos compras. El servidor QA se apagó al finalizar; no se reemplazó la app de demostración que ya estaba abierta en 18080.

Para reproducir, preparar una instancia de WildFly nueva, asignar con add-user los usuarios `ana` y `bruno` al grupo `USUARIO`, y `lector` al grupo `LECTOR`. Desplegar `mvn -Pdemo-init package` sobre ExampleDS vacío. Definir las variables de entorno `SMOKE_ANA_PASSWORD`, `SMOKE_BRUNO_PASSWORD`, `SMOKE_LECTOR_PASSWORD` y opcionalmente `SMOKE_BASE_URL` (por defecto http://127.0.0.1:8080/inversorar), sin guardar sus valores en Git. Ejecutar:

```powershell
python scripts/smoke.py
```

El script crea dos compras y requiere portfolios vacíos. No repetir sobre datos reales ni interpretar su condición inicial como un pedido de borrado. Comprueba:

- 401 sin autenticación y 403 de compra con rol incorrecto.
- Dashboard 200, portfolio vacío y compra inválida 400.
- Compra AAPL 10 x 180: 201, costo 1800, patrimonio 1950, ganancia 150.
- Otra cuenta mantiene su cartera vacía; posiciones muestran promedio y 8,3333%.
- Ruta vieja con ID responde 404.
- Simulador conserva capital y porcentajes, calcula 400000 para 40% de 1000000.
- Distribución que supera 100% devuelve 400 sin alterar el estado previo.
- Otra sesión no comparte capital; otra identidad usando la misma cookie no accede (403).
- Las rutas /portfolio/simulacion y el alias /simulador comparten el mismo estado.
- Una nueva compra actualiza las posiciones manteniendo el capital simulado.
- Otra sesión de la misma cuenta ve las inversiones guardadas, con un plan propio.
- Cambiar de identidad en la misma cookie no permite leer, comprar ni cerrar la sesión ajena.
- DELETE /portfolio/simulacion reinicia el plan sin borrar compras ni invalidar la sesión.
- DELETE /portfolio/sesion devuelve 204, retira el EJB y una nueva conversación empieza vacía, con las compras conservadas.

## Evidencia de ciclo de vida

En standalone/log/server.log filtrar `CompraServiceBean inicializado`, `CompraServiceBean destruido`, `Portfolio inicializado` y `Portfolio destruido`. Los identificadores de Portfolio permiten correlacionar creación y cierre. La destrucción de Compra se observa al retirar o reemplazar el despliegue, no tras cada compra.

Las evidencias sanitizadas de esta ejecución están en `EVIDENCIA.md`. Se verificó además que redesplegar el WAR normal (schema action none) conserva las operaciones en la misma instancia H2. H2 en memoria no asegura conservar datos al apagar el servidor.

## Pendiente fuera de esta rama

Integrar login definitivo y Venta; mantener los enlaces con usuarios, órdenes y movimientos al incorporar esas funciones. Completar casos de venta parcial/total, concurrencia de stock, costo remanente y ganancias realizadas después de integrar esos componentes. La entrega general de tres componentes no se declara completa aquí.

## Registro de órdenes

21 pruebas unitarias en la última construcción y 20 verificaciones HTTP/SQL específicas de órdenes. Se verificó rechazo de cuentas sin usuario vinculado; creación atómica de orden, detalle y movimiento; precisión y moneda; ausencia de doble conteo; aislamiento entre usuarios y persistencia tras cerrar sesión. Un trigger temporal limitado al portfolio QA forzó un error en la escritura de operaciones: la transacción revirtió las dos inserciones anteriores. El trigger se retiró inmediatamente y se limpiaron sólo los registros QA.

La migración de compras previas se ejecutó dos veces: la segunda encontró cero pendientes. Se comprobó que los importes originales y el resumen se conservaron. El script de estructura también fue ejecutado en una base temporal vacía, con 11 tablas y 13 FK.
