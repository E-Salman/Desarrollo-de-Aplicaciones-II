# InversorAR — Compra, Venta y Portfolio de Instrumentos

La [guía de segunda entrega parcial](docs/ENTREGA_2.md) reúne los requisitos del 16/11, las pruebas, los ADR y el guion de exposición.

Componentes Jakarta EE 10 implementados en capas: **Compra** y **Venta** (EJB `@Stateless`) registran operaciones; **Portfolio** (EJB `@Stateful`, uno por sesión HTTP vía `PortfolioSesion`) las consolida y además conserva una planificación/simulación de distribución de capital mientras dura la sesión. Un perfil opcional de **MySQL** reemplaza el catálogo de demostración por un catálogo real con precios históricos y agrega el registro transaccional de órdenes de compra.

## Documentación

- [Tecnologías y versiones](docs/TECNOLOGIAS.md)
- [Arquitectura en capas](docs/ARQUITECTURA.md)
- [Requisitos y checklist](docs/REQUISITOS.md)
- [Funcionamiento de la venta](docs/VENTA.md)
- [Documento técnico](docs/TECNICO.md) (el PDF en `docs/TECNICO.pdf` quedó desactualizado; no se lo considera vigente)
- [API REST: Problem Details, Idempotency-Key, ETag y 429](docs/API_REST.md)
- [Integraciones externas: SOAP con el mercado legado, precios por REST con el actualizador, timeout y fallback](docs/INTEGRACIONES_EXTERNAS.md)
- [Asistente de IA: gateway, Gemini, reglas, fallback y pruebas de IA](docs/ASISTENTE_IA.md)
- [Integración con Login, BD y otras ramas](docs/INTEGRACION.md)
- [Esquema MySQL completo](docs/MYSQL_ESQUEMA.md) y [configuración/pruebas MySQL](docs/MYSQL.md)
- [Pruebas y demo](docs/PRUEBAS.md)
- [Registro, login y configuración de seguridad vigente](docs/AUTENTICACION.md)

## Arquitectura

`JSP/Servlet + JAX-RS` → `CompraService` / `VentaService` (`@Stateless`, registran operaciones) y `PortfolioService` (`@Stateful` por sesión HTTP vía `PortfolioSesion`, Service Facade que consolida con `CotizacionStrategy`) → `Repositories JPA` → `H2 ExampleDS` / `MySQL`.

La pantalla se abre en `/inversorar/dashboard`. Todas las rutas siguientes llevan prefijo `/inversorar/api` y requieren rol `USUARIO` y la sesión del login de la aplicación:

| Método y ruta | Resultado |
|---|---|
| GET `/instrumentos` | Catálogo disponible (demo H2, o vista rápida del catálogo MySQL) |
| GET `/catalogo?q=BTCUSDT&pagina=0` | Catálogo MySQL completo con búsqueda, 50 resultados por página |
| GET `/catalogo/{id}/precios?limite=90` | Precios históricos del instrumento, hasta 365 registros |
| POST `/compras` | Registra compra; 201 con resumen actualizado |
| POST `/ventas` | Registra venta; 201 con resumen actualizado |
| GET `/portfolio/resumen` | Capital invertido, patrimonio, ganancia (realizada + no realizada) y posiciones |
| GET `/portfolio/posiciones` | Cantidad, precio promedio, cotización, costo, valor y rendimiento por instrumento |
| GET `/portfolio/simulacion` | Estado de la planificación de la sesión HTTP |
| PUT `/portfolio/simulacion/capital` | `{"valor":1000000}` |
| PUT `/portfolio/simulacion/porcentajes/{tipo}` | `{"valor":40}`; tipos: ACCION, BONO, CRIPTO, CEDEAR, MONEDA |
| DELETE `/portfolio/simulacion` | Reinicia solo el plan temporal; 204 |
| DELETE `/portfolio/sesion` | Invalida la sesión HTTP y retira el EJB Portfolio mediante `@Remove`; 204 |

`/api/simulador/*` se mantiene como alias deprecado de `/api/portfolio/simulacion/*` (misma conversación, sin otro EJB).

La compra y la venta reciben `ticker`, `cantidad`, `precioUnitario` y `fecha`. El servidor valida los valores, calcula el total y, en una venta, además valida que no se supere la cantidad poseída del instrumento. El cliente no envía un portfolioId: la cartera se resuelve por identidad autenticada (`PortfolioActual` para persistir operaciones, `PortfolioSesion` para la conversación de Portfolio).

El resumen del portfolio consolida compras y ventas por ticker a costo promedio ponderado (una venta parcial reduce cantidad e invertido proporcionalmente, dejando `rendimiento` como la ganancia potencial sobre lo que sigue en cartera). La ganancia ya realizada en ventas se acumula aparte (`gananciaRealizada`) y se suma en el KPI `gananciaTotal` del portfolio, sin perderse cuando una posición se vende por completo. Con instrumentos en más de una moneda, los totales únicos quedan `null` y se exponen agrupados en `totalesPorMoneda` para no sumar monedas distintas. Ver [detalle y ejemplo numérico](docs/VENTA.md).

## Componentes y patrones

Stateful y Stateless son tipos de EJB; Strategy y Service Facade son patrones de diseño. No son alternativas entre sí.

| Componente | Tipo y responsabilidad | Patrones |
|---|---|---|
| Compra | `CompraServiceBean` `@Stateless`: catálogo, validación y registro de compras (y de la orden vinculada en modo MySQL) | Repository/DAO |
| Venta | `VentaServiceBean` `@Stateless`: valida cantidad poseída y registra la venta | Repository/DAO |
| Portfolio | `PortfolioServiceBean` `@Stateful`: consolida compras y ventas (costo promedio ponderado, ganancia realizada, multi-moneda) y guarda la planificación temporal por sesión | Service Facade, Repository/DAO y Strategy de cotización |

[Texto breve para el equipo](docs/RESUMEN_COMPONENTES.md), [decisiones técnicas](docs/TECNICO.md) y [evidencia real de ciclo de vida](docs/EVIDENCIA.md). Compra, Venta y Portfolio tienen callbacks `@PostConstruct`/`@PreDestroy`; Portfolio también tiene `@Remove`. Los registros del contenedor documentan su ejecución.

## MySQL

El perfil `mysql` reemplaza el catálogo de demostración por el catálogo real recibido del equipo (`CatalogoMercadoRepository`, tablas `instrumentos`/`precios`/`activos`) y guarda cada compra como una `Orden`/`OrdenDetalle` vinculada a la `Operacion`, en la misma transacción. Las tablas `portfolios` y `operaciones` se crean mediante `config/mysql-compras.sql`; las órdenes con `config/mysql-ordenes.sql`, vinculadas mediante `config/mysql-vincular-ordenes.sql`. No se agregan instrumentos ni cotizaciones de demostración en este perfil. El precio de una compra se expresa en la moneda del par (p. ej. BTCUSDT cotiza en USDT, no se presupone USD); los importes del portfolio se agrupan por moneda.

Estructura completa para el equipo: [diccionario de las 11 tablas y sus relaciones](docs/MYSQL_ESQUEMA.md) y [SQL de estructura sin datos](config/mysql-esquema.sql) (indica orden de migraciones, vinculación de usuarios y cómo migrar compras anteriores sin duplicarlas). Configuración, permisos mínimos, cambios de API y evidencia: [MySQL](docs/MYSQL.md).

## Ejecutar

### Build con un solo comando

Requiere solo JDK 17 o superior (`JAVA_HOME` apuntando a ese JDK). Maven **no** hace falta instalarlo: el repositorio incluye el Maven Wrapper, que la primera vez descarga Maven 3.9.16 (versión fijada en `.mvn/wrapper/maven-wrapper.properties`) a `~/.m2/wrapper`. Compila, corre los tests y genera `target/inversorar.war`:

```powershell
.\mvnw.cmd -Pmysql clean verify
```

En Linux/Mac o en CI: `./mvnw -Pmysql clean verify`. Sin `-Pmysql` se genera la variante de desarrollo con H2. Si el JDK o Maven no alcanzan, `maven-enforcer-plugin` corta el build con un mensaje claro.

### Levantar la aplicación

Requisitos previos, que se instalan una sola vez y a mano: JDK 17+, WildFly 41 descomprimido fuera de OneDrive y MySQL 8 con la base preparada. La base **no** la crea ningún script automático: se importa el dump del equipo (fuera de Git) y se aplican los scripts de `config/` en este orden, según [MySQL](docs/MYSQL.md):

1. `mysql-compras.sql`
2. `mysql-ordenes.sql`
3. `mysql-vincular-ordenes.sql`
4. `mysql-ordenes-estado.sql`

Solo `mysql-compras.sql` y `mysql-ordenes-estado.sql` se pueden repetir; los otros dos se ejecutan una única vez. Con la base lista, un solo comando configura WildFly, compila y despliega (si WildFly no está corriendo, lo arranca en segundo plano en modo full, y abre el simulador del mercado en otra ventana):

```powershell
powershell -ExecutionPolicy Bypass -File config\setup-wildfly.ps1
```

Detalle de lo que hace el script en [WildFly con mensajería](#wildfly-con-mensajería-perfil-mysql). Después: `http://localhost:8080/inversorar/dashboard`.

Las órdenes se ejecutan contra el **mercado legado (SOAP)**, un simulador que corre aparte. `setup-wildfly.ps1` lo abre solo en otra ventana si no está corriendo (con `-SinMercado` no lo abre); esa ventana hay que dejarla abierta, porque sin el simulador las órdenes terminan en ERROR tras los reintentos. Para abrirlo a mano:

```powershell
powershell -ExecutionPolicy Bypass -File legado\iniciar-mercado.ps1
```

Los precios del portfolio salen de MySQL: el último precio de cada instrumento, que mantiene al día el actualizador de abajo. Detalle, modos de falla para la demo y por qué se simula el legado: [integraciones externas](docs/INTEGRACIONES_EXTERNAS.md).

#### Actualizar precios en MySQL

`scripts/actualizar_en_vivo.py` mantiene al día la tabla `precios` mientras cada mercado está abierto. Se deja corriendo en otra consola:

| Mercado | Fuente | Frecuencia | Horario |
|---|---|---|---|
| Acciones de NASDAQ | API de NASDAQ (un pedido para todas) | 5 min | Lun-Vie 9:30-16:00 de Nueva York, sin feriados ni cierres tempranos |
| ETFs que NASDAQ no publica | Yahoo Finance (opcional, `pip install yfinance pandas`) | 15 min | Igual que NASDAQ |
| CEDEARs y bonos | data912 (BYMA) | 5 min | Lun-Vie 11-17 de Buenos Aires, sin feriados (API de ArgentinaDatos, con lista de respaldo) |
| Cripto | Binance, vela del día de a 100 pares | 60 s | 24/7 |

Al arrancar completa la moneda de cotización que falte (`config/mysql-monedas-instrumentos.sql`): USD para acciones, ARS para CEDEARs y bonos. Sin ella, la app no deja comprar esos instrumentos.

```powershell
pip install mysql-connector-python requests tzdata
# En la MISMA consola donde se corre el script (cada consola tiene sus propias variables). La contraseña no se ve al escribirla.
$s = Read-Host "Contraseña de MySQL" -AsSecureString; $env:DB_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))
python scripts\actualizar_en_vivo.py --probar          # prueba las fuentes sin tocar la base
python scripts\actualizar_en_vivo.py                   # deja todo actualizándose
```
DB_HOST, DB_PORT, DB_USER y DB_NAME tienen valores por defecto (localhost, 3306, root e instrumentos).

### Variante H2 (desarrollo)

Verificación original realizada con WildFly 30.0.1.Final.

```powershell
.\mvnw.cmd test
.\mvnw.cmd package
```

El WAR normal **no crea ni borra tablas**. Para una instalación nueva de demostración, con H2 ExampleDS vacío y aislado:

```powershell
.\mvnw.cmd -Pdemo-init package
Copy-Item target/inversorar.war "$env:WILDFLY_HOME/standalone/deployments/"
```

Antes de desplegar, ejecutar `bin/jboss-cli.bat --connect --file=config/wildfly-security.cli` desde el repositorio. Luego abrir `/inversorar/registro` y crear una cuenta; `/dashboard` lleva al formulario de login. El principal y el rol `USUARIO` se establecen mediante Jakarta Security contra la BD. Ver [configuración y migración](docs/AUTENTICACION.md). Se requiere HTTPS fuera de localhost.

### WildFly con mensajería (perfil MySQL)

La mensajería asincrónica usa el broker ActiveMQ Artemis embebido en WildFly, que solo está en `standalone-full.xml`; el proyecto compila contra `jakarta.jakartaee-api` (plataforma completa, no Web Profile). Cada `standalone*.xml` tiene su propia configuración, así que lo hecho sobre `standalone.xml` no se hereda. Verificado con WildFly 41.0.1.Final, JDK 21 y MySQL 8.0.

Requisitos: MySQL con la base preparada (ver [MySQL](docs/MYSQL.md)) y WildFly fuera de OneDrive. El driver Connector/J no hace falta instalarlo: si WildFly no tiene el módulo `com.mysql`, el script lo crea con un `.jar` que encuentre en `standalone/deployments` o en `.m2`, o lo descarga de Maven Central verificando su SHA-1 (`-DriverJar` permite indicar uno propio). También se puede ejecutar con F5 desde PowerShell ISE abriendo `config\setup-wildfly.ps1` del repositorio: si no recibe la carpeta de WildFly, la pregunta.

1. (Opcional: si se saltea, el script del paso 2 abre WildFly en otra ventana.) Arrancar WildFly con **doble clic en `config\iniciar-wildfly.bat`** y dejar esa ventana abierta (Ctrl+C lo detiene). Siempre usa `standalone-full.xml`, avisa si ya hay un WildFly corriendo (y ofrece cerrarlo) y la primera vez pregunta la carpeta de WildFly y la recuerda (`%APPDATA%\InversorAR\wildfly-home.txt`; acepta también la carpeta que la contiene). `-CambiarCarpeta` la vuelve a preguntar. Equivale a `bin/standalone.bat -c standalone-full.xml`.
2. Desde la carpeta del repositorio, ejecutar el script de puesta en marcha (pide la contraseña de MySQL oculta la primera vez; si ya se usó `iniciar-wildfly.bat`, toma la carpeta recordada y `-WildflyHome` no hace falta):

```powershell
powershell -ExecutionPolicy Bypass -File config\setup-wildfly.ps1 -WildflyHome C:\ruta\a\wildfly
```

El script carga las propiedades `inversorar.jdbc.url`, `inversorar.jdbc.user` e `inversorar.jdbc.password` (solo en la configuración local de WildFly, nunca en Git), ejecuta `config/mysql-driver.cli`, `config/mysql-datasource.cli`, `config/wildfly-security.cli` y `config/wildfly-messaging.cli`, compila con `-Pmysql` y despliega el WAR, verificando cada paso. Se puede repetir sin duplicar nada. La primera vez pregunta servidor, puerto, base de datos y usuario de MySQL (Enter acepta lo sugerido: `127.0.0.1`, `3306`, `instrumentos`, `root`); después conserva lo cargado. Opciones: `-Servidor`, `-Puerto`, `-BaseDatos`, `-Usuario` para indicarlos sin preguntar, `-CambiarConexion` para volver a cargarlos, `-CambiarPassword`, `-JdbcUrl` (URL completa, avanzado) y `-SinCompilar`. Si se prefiere hacerlo a mano, son esos mismos scripts `.cli` en ese orden, con `jboss-cli.bat --connect --file=...`.

`wildfly-messaging.cli` crea la cola `ordenes` (`java:/jms/queue/ordenes`) y `DLQ.ordenes`: tras 3 entregas fallidas, con 5 s de espera, el mensaje pasa a la DLQ. Las colas y su cantidad de mensajes se ven en la consola de administración (`http://127.0.0.1:9990`, Runtime → Messaging), que requiere un usuario de administración creado con `bin/add-user.bat`.

El perfil `demo-init` usa `create`, solo para una BD vacía. No es una migración ni debe desplegarse sobre datos del equipo. H2 ExampleDS es una demostración en memoria; MySQL se prepara mediante `mvn -Pmysql package` y un datasource externo. Ver [integración y BD](docs/INTEGRACION.md).

## Patrones y componentes con ciclo de vida

Patrones presentes: Repository/DAO, Service Facade (`PortfolioService`) y Strategy (`CotizacionStrategy` de cotización). `CompraServiceBean` y `VentaServiceBean` son EJB stateless con transacción `REQUIRED`, `@RolesAllowed("USUARIO")` y callbacks `@PostConstruct`/`@PreDestroy` con logging. `PortfolioServiceBean` es el EJB stateful: conserva capital y porcentajes de la simulación por sesión HTTP, sus consultas de posiciones son `REQUIRED` y la planificación es `NOT_SUPPORTED`; se cierra explícitamente con `@Remove` (disparado por `PortfolioSesion` al terminar o invalidar la sesión).

## Prueba rápida de API

```json
POST /inversorar/api/compras
{
  "ticker": "AAPL",
  "cantidad": 10,
  "precioUnitario": 180,
  "fecha": "2026-08-30"
}
```

```json
POST /inversorar/api/ventas
{
  "ticker": "AAPL",
  "cantidad": 4,
  "precioUnitario": 195,
  "fecha": "2026-09-10"
}
```

Ejemplo con catálogo MySQL: `{"ticker":"BTCUSDT","cantidad":"0.002","precioUnitario":"70000","fecha":"2026-09-01"}` (AAPL corresponde al catálogo ficticio del perfil H2). La fecha debe ser válida y no futura. Errores de negocio: 400. Sin autenticación: 401. Sin rol: 403.

La base se recrea al desplegar con el perfil `demo-init` para que la demostración siempre comience con el catálogo inicial y carteras vacías; el perfil por defecto y el perfil `mysql` conservan los datos existentes.

## Documentación y entrega

**Entrega general pendiente:** integrar el login definitivo del equipo y acordar la relación definitiva con usuarios; ejecutar una demo/smoke conjunta que incluya Venta contra el WAR desplegado (ver [PRUEBAS.md](docs/PRUEBAS.md) y [REQUISITOS.md](docs/REQUISITOS.md) para el detalle de lo ya verificado y lo que falta).
