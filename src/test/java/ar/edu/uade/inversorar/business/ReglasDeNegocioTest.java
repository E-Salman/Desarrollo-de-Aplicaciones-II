package ar.edu.uade.inversorar.business;

import ar.edu.uade.inversorar.business.dto.CompraRequest;
import ar.edu.uade.inversorar.business.dto.VentaRequest;
import ar.edu.uade.inversorar.data.*;
import ar.edu.uade.inversorar.ia.Asistente;
import ar.edu.uade.inversorar.ia.AsistenteGateway;
import ar.edu.uade.inversorar.ia.ProveedorSimulado;
import ar.edu.uade.inversorar.ia.ReglasAsistente;
import ar.edu.uade.inversorar.mensajeria.ProductorOrdenes;
import ar.edu.uade.inversorar.security.Passwords;
import jakarta.ejb.EJBException;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.function.Consumer;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import static ar.edu.uade.inversorar.business.ComponentesTest.inyectar;
import static ar.edu.uade.inversorar.business.ComponentesTest.n;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Validaciones y caminos alternativos de los casos de uso que no cubren los tests de los flujos principales. */
class ReglasDeNegocioTest {

    static void rechaza(String mensaje, Runnable accion) {
        var e = assertThrows(ReglaNegocioException.class, accion::run);
        assertTrue(e.getMessage().contains(mensaje), "esperaba «" + mensaje + "» y llegó «" + e.getMessage() + "»");
    }

    static ConfiguracionApp mysql(boolean activo) {
        var config = mock(ConfiguracionApp.class);
        when(config.catalogoMysql()).thenReturn(activo);
        return config;
    }

    @Nested class Catalogo {
        CompraServiceBean bean = new CompraServiceBean();
        CatalogoMercadoRepository catalogo = mock(CatalogoMercadoRepository.class);

        void con(boolean mysql) throws Exception {
            inyectar(bean, "catalogo", catalogo); inyectar(bean, "configuracion", mysql(mysql));
        }

        @Test void sinMysqlNoHayCatalogoNiPrecios() throws Exception {
            con(false);
            rechaza("no configurado", () -> bean.listarCatalogo("btc", 0));
            rechaza("no configurado", () -> bean.preciosHistoricos(1, 30));
            verifyNoInteractions(catalogo);
        }

        @Test void laBusquedaTieneLimites() throws Exception {
            con(true);
            rechaza("Búsqueda inválida", () -> bean.listarCatalogo(null, 0));
            rechaza("Búsqueda inválida", () -> bean.listarCatalogo("x".repeat(81), 0));
            rechaza("Búsqueda inválida", () -> bean.listarCatalogo("btc", -1));
            rechaza("Búsqueda inválida", () -> bean.listarCatalogo("btc", 10001));
            verifyNoInteractions(catalogo);
            bean.listarCatalogo("  btc  ", 10000);
            bean.listarCatalogo("x".repeat(80), 0);
            verify(catalogo).listar("btc", 10000, 50);
        }

        @Test void losPreciosHistoricosTienenRango() throws Exception {
            con(true);
            rechaza("Rango inválido", () -> bean.preciosHistoricos(0, 30));
            rechaza("Rango inválido", () -> bean.preciosHistoricos(1, 0));
            rechaza("Rango inválido", () -> bean.preciosHistoricos(1, 366));
            verifyNoInteractions(catalogo);
            bean.preciosHistoricos(1, 1); bean.preciosHistoricos(1, 365);
            verify(catalogo).precios(1, 1); verify(catalogo).precios(1, 365);
        }

        @Test void listaLosInstrumentosComoDto() throws Exception {
            var instrumentos = mock(InstrumentoRepository.class);
            when(instrumentos.listar()).thenReturn(List.of(new Instrumento("Apple", "AAPL", TipoInstrumento.ACCION, n("195"))));
            inyectar(bean, "instrumentos", instrumentos);
            var lista = bean.listarInstrumentos();
            assertEquals(1, lista.size());
            assertEquals("AAPL", lista.get(0).ticker);
            assertEquals("ACCION", lista.get(0).tipo);
        }
    }

    @Nested class Compra {
        OperacionRepository operaciones = mock(OperacionRepository.class);

        void rechazaCompra(String mensaje, Consumer<CompraRequest> cambio) throws Exception {
            var bean = new ComponentesTest().compraBean(operaciones);
            var r = new ComponentesTest().request(); cambio.accept(r);
            rechaza(mensaje, () -> bean.registrarCompra(r));
            verifyNoInteractions(operaciones);
        }

        @Test void cadaCampoObligatorioTieneSuMensaje() throws Exception {
            rechazaCompra("seleccionar un instrumento", r -> r.ticker = null);
            rechazaCompra("seleccionar un instrumento", r -> r.ticker = "   ");
            rechazaCompra("cantidad debe ser mayor", r -> r.cantidad = null);
            rechazaCompra("cantidad debe ser mayor", r -> r.cantidad = n("-1"));
            rechazaCompra("precio unitario debe ser mayor", r -> r.precioUnitario = null);
            rechazaCompra("precio unitario debe ser mayor", r -> r.precioUnitario = BigDecimal.ZERO);
            rechazaCompra("fecha de compra es inválida", r -> r.fecha = null);
            rechazaCompra("fuera de rango: cantidad", r -> r.cantidad = n("12345678901234"));
            rechazaCompra("fuera de rango: precio", r -> r.precioUnitario = n("0.00000000001"));
        }

        @Test void laFechaDeHoySeAcepta() throws Exception {
            var r = new ComponentesTest().request(); r.fecha = LocalDate.now();
            assertNull(new ComponentesTest().compraBean(operaciones).registrarCompra(r));
            verify(operaciones).guardar(any());
        }
    }

    @Nested class Venta {
        VentaServiceBean bean = new VentaServiceBean();
        InstrumentoRepository instrumentos = mock(InstrumentoRepository.class);
        OperacionRepository operaciones = mock(OperacionRepository.class);
        OrdenRepository ordenes = mock(OrdenRepository.class);
        ProductorOrdenes productor = mock(ProductorOrdenes.class);
        Instrumento apple = new Instrumento("Apple", "AAPL", TipoInstrumento.ACCION, n("195"));
        Portfolio cartera = new Portfolio("Prueba", "ana");

        Venta() throws Exception {
            var actual = mock(PortfolioActual.class); when(actual.obtener()).thenReturn(cartera);
            when(instrumentos.buscarPorTicker("AAPL")).thenReturn(Optional.of(apple));
            inyectar(cartera, "id", 5L);
            for (var campo : Map.of("instrumentos", instrumentos, "portfolioActual", actual, "operaciones", operaciones,
                    "ordenes", ordenes, "productor", productor).entrySet())
                inyectar(bean, campo.getKey(), campo.getValue());
        }

        VentaRequest pedido(String cantidad) {
            var r = new VentaRequest(); r.ticker = " aapl "; r.cantidad = n(cantidad); r.precioUnitario = n("190"); r.fecha = LocalDate.now();
            return r;
        }

        void historial(Operacion... movimientos) { when(operaciones.porPortfolioYTicker(5L, "AAPL")).thenReturn(List.of(movimientos)); }
        Operacion compra(String cantidad) { return new Operacion(cartera, apple, n(cantidad), n("180"), LocalDate.now()); }
        Operacion venta(String cantidad) { return new Operacion(cartera, apple, TipoOperacion.VENTA, n(cantidad), n("200"), LocalDate.now()); }

        @Test void cadaCampoObligatorioTieneSuMensaje() {
            for (var caso : List.<Map.Entry<String, Consumer<VentaRequest>>>of(
                    Map.entry("seleccionar un instrumento", r -> r.ticker = null),
                    Map.entry("seleccionar un instrumento", r -> r.ticker = " "),
                    Map.entry("cantidad debe ser mayor", r -> r.cantidad = null),
                    Map.entry("cantidad debe ser mayor", r -> r.cantidad = BigDecimal.ZERO),
                    Map.entry("precio unitario debe ser mayor", r -> r.precioUnitario = null),
                    Map.entry("precio unitario debe ser mayor", r -> r.precioUnitario = n("-5")),
                    Map.entry("fecha de venta es inválida", r -> r.fecha = null),
                    Map.entry("fecha de venta es inválida", r -> r.fecha = LocalDate.now().plusDays(1)),
                    Map.entry("fuera de rango: cantidad", r -> r.cantidad = n("0.00000000001")),
                    Map.entry("fuera de rango: precio", r -> r.precioUnitario = n("1234567890123456")),
                    Map.entry("no existe", r -> r.ticker = "NOEXISTE"))) {
                var r = pedido("1"); caso.getValue().accept(r);
                rechaza(caso.getKey(), () -> bean.registrarVenta(r));
            }
            rechaza("seleccionar un instrumento", () -> bean.registrarVenta(null));
            verifyNoInteractions(operaciones, ordenes, productor);
        }

        @Test void sinTenenciaNoSePuedeVender() {
            historial();
            rechaza("No tenés ese instrumento", () -> bean.registrarVenta(pedido("1")));
            historial(compra("3"), venta("3"));
            rechaza("No tenés ese instrumento", () -> bean.registrarVenta(pedido("1")));
            verify(operaciones, never()).guardar(any());
        }

        @Test void lasVentasAnterioresSeDescuentanDeLoQueSeTiene() {
            historial(compra("10"), venta("4"));
            rechaza("más cantidad de la que tenés", () -> bean.registrarVenta(pedido("6.0001")));
            assertNull(bean.registrarVenta(pedido("6")));   // sin MySQL: se registra la operación directamente
            var guardada = org.mockito.ArgumentCaptor.forClass(Operacion.class);
            verify(operaciones).guardar(guardada.capture());
            assertEquals(TipoOperacion.VENTA, guardada.getValue().getTipo());
            ComponentesTest.igual("6", guardada.getValue().getCantidad());
            verifyNoInteractions(ordenes, productor);
        }

        @Test void conMysqlLaCuentaTieneQueEstarVinculada() throws Exception {
            inyectar(bean, "configuracion", mysql(true));
            historial(compra("10"));
            rechaza("no está vinculada", () -> bean.registrarVenta(pedido("1")));
            verifyNoInteractions(ordenes, productor);
        }

        @Test void conMysqlSePuedeVenderTodoLoDisponible() throws Exception {
            inyectar(bean, "configuracion", mysql(true)); inyectar(cartera, "usuarioId", 42L);
            historial(compra("10"));
            when(ordenes.ventasPendientes(42L, apple)).thenReturn(n("4"));
            var pendiente = Orden.pendiente(42L, TipoOperacion.VENTA, LocalDate.now(), "USD", n("1140"));
            var detalle = new OrdenDetalle(pendiente, apple, n("6"), n("190"));
            when(ordenes.crearPendiente(eq(42L), eq(TipoOperacion.VENTA), same(apple), any(), any(), any())).thenReturn(detalle);
            assertEquals("PENDIENTE", bean.registrarVenta(pedido("6")).estado);
            verify(productor).enviar(pendiente, detalle);
            verify(operaciones, never()).guardar(any());
        }
    }

    @Nested class Usuarios {
        UsuarioRepository repo = mock(UsuarioRepository.class);
        PasswordResetTokenRepository tokens = mock(PasswordResetTokenRepository.class);
        Passwords passwords = mock(Passwords.class);
        UsuarioServiceBean bean = new UsuarioServiceBean();

        Usuarios() throws Exception {
            inyectar(bean, "usuarioRepository", repo); inyectar(bean, "passwords", passwords);
            inyectar(bean, "passwordResetTokenRepository", tokens);
        }

        @Test void nombreYApellidoSonObligatoriosYConLargoMaximo() {
            String largo = "a".repeat(101);
            for (String[] caso : new String[][]{{null, "Perez"}, {" ", "Perez"}, {largo, "Perez"}, {"Ana", null}, {"Ana", ""}, {"Ana", largo}})
                assertThrows(RegistroException.class, () -> bean.registrar(caso[0], caso[1], "a@b.com", "secreto123"),
                        caso[0] + " / " + caso[1]);
            verifyNoInteractions(repo, passwords);
        }

        @Test void emailYContrasenaValidos() {
            assertThrows(RegistroException.class, () -> bean.registrar("Ana", "Perez", null, "secreto123"));
            assertThrows(RegistroException.class, () -> bean.registrar("Ana", "Perez", "a".repeat(250) + "@b.com", "secreto123"));
            assertThrows(RegistroException.class, () -> bean.registrar("Ana", "Perez", "a@b.com", null));
            assertThrows(RegistroException.class, () -> bean.registrar("Ana", "Perez", "a@b.com", "x".repeat(129)));
            verifyNoInteractions(repo, passwords);
        }

        @Test void losLimitesExactosSeAceptan() {
            when(repo.buscarPorEmail("a@b.com")).thenReturn(Optional.empty());
            when(passwords.generar(any())).thenReturn("hash");
            assertNotNull(bean.registrar("a".repeat(100), "b".repeat(100), "a@b.com", "x".repeat(128)));
            assertNotNull(bean.registrar("Ana", "Perez", "a@b.com", "x".repeat(8)));
        }

        @Test void unEmailYaRegistradoNoSeVuelveACrear() {
            when(repo.buscarPorEmail("a@b.com")).thenReturn(Optional.of(mock(Usuario.class)));
            assertNull(bean.registrar("Ana", "Perez", "A@B.com", "secreto123"));
            verify(repo, never()).guardar(any()); verifyNoInteractions(passwords);
        }

        @Test void unaFallaQueNoEsDuplicadoSePropaga() {
            when(repo.buscarPorEmail("a@b.com")).thenReturn(Optional.empty());
            doThrow(new EJBException("sin conexión")).when(repo).guardar(any());
            assertThrows(EJBException.class, () -> bean.registrar("Ana", "Perez", "a@b.com", "secreto123"));
        }

        @Test void loginSoloConUsuarioYContrasenaCorrectos() {
            var ana = new Usuario("Ana", "Perez", "a@b.com", "hash");
            when(repo.buscarPorEmail("a@b.com")).thenReturn(Optional.of(ana));
            when(passwords.verificar("bien", "hash")).thenReturn(true);
            assertSame(ana, bean.login("a@b.com", "bien"));
            assertNull(bean.login("a@b.com", "mal"));
            assertNull(bean.login("otro@b.com", "bien"));
            assertNull(bean.login(null, "bien"));
        }

        @Test void elTokenDeRecuperacionReemplazaAlAnterior() {
            var ana = mock(Usuario.class); when(ana.getId()).thenReturn(7L);
            when(repo.buscarPorEmail("a@b.com")).thenReturn(Optional.of(ana));
            String token = bean.generarTokenRecuperacion("a@b.com");
            assertNotNull(token);
            var orden = inOrder(tokens);
            orden.verify(tokens).eliminarPorUsuario(7L);
            orden.verify(tokens).guardar(any());
            assertNull(bean.generarTokenRecuperacion("nadie@b.com"));
            verifyNoMoreInteractions(tokens);
        }
    }

    @Nested class Ordenes {
        OrdenServiceBean bean = new OrdenServiceBean();
        OrdenRepository ordenes = mock(OrdenRepository.class);
        Portfolio cartera = new Portfolio("Prueba", "ana");

        Ordenes() throws Exception {
            var actual = mock(PortfolioActual.class); when(actual.obtener()).thenReturn(cartera);
            inyectar(bean, "portfolioActual", actual); inyectar(bean, "ordenes", ordenes);
        }

        @Test void elLimiteVaDeUnoACien() throws Exception {
            inyectar(cartera, "usuarioId", 7L);
            rechaza("entre 1 y 100", () -> bean.misOrdenes(Set.of(), 0));
            rechaza("entre 1 y 100", () -> bean.misOrdenes(Set.of(), 101));
            verifyNoInteractions(ordenes);
            assertTrue(bean.misOrdenes(Set.of(EstadoOrden.PENDIENTE), 1).isEmpty());
            assertTrue(bean.misOrdenes(Set.of(), 100).isEmpty());
            verify(ordenes).detallesPorUsuario(7L, Set.of(EstadoOrden.PENDIENTE), 1);
            verify(ordenes).detallesPorUsuario(7L, Set.of(), 100);
        }

        @Test void sinUsuarioVinculadoNoHayOrdenes() {
            rechaza("no está vinculada", () -> bean.misOrdenes(Set.of(), 10));
            rechaza("no está vinculada", () -> bean.cancelar(1));
            verifyNoInteractions(ordenes);
        }

        @Test void unaOrdenPropiaSeDevuelve() throws Exception {
            inyectar(cartera, "usuarioId", 7L);
            var apple = new Instrumento("Apple", "AAPL", TipoInstrumento.ACCION, n("195"));
            var propia = new OrdenDetalle(Orden.pendiente(7L, TipoOperacion.COMPRA, LocalDate.now(), "USD", n("390")), apple, n("2"), n("195"));
            when(ordenes.detalleDe(3L)).thenReturn(Optional.of(propia));
            assertEquals("COMPRA", bean.orden(3L).orElseThrow().tipo);
            assertTrue(bean.orden(4L).isEmpty());
        }
    }

    @Nested class AsistenteDeIa {
        AsistenteServiceBean bean = new AsistenteServiceBean();
        CatalogoMercadoRepository catalogo = mock(CatalogoMercadoRepository.class);
        List<String> temas = new java.util.ArrayList<>();

        AsistenteDeIa() throws Exception {
            var asistente = new Asistente(new ProveedorSimulado(), (tema, plazo) -> { temas.add(tema); return List.of(); },
                    "guía", Clock.systemUTC());
            var gateway = mock(AsistenteGateway.class); when(gateway.asistente()).thenReturn(asistente);
            inyectar(bean, "gateway", gateway); inyectar(bean, "catalogo", catalogo); inyectar(bean, "configuracion", mysql(true));
        }

        @Test void sinModoOConModoAyudaRespondeLaAyuda() {
            assertEquals("SIMULADO", bean.preguntar(null, "¿Cómo compro?", null).origen());
            assertEquals("SIMULADO", bean.preguntar("ayuda", "¿Cómo compro?", "ignorado").origen());
            assertEquals("SIMULADO", bean.proveedor());
            verifyNoInteractions(catalogo);
        }

        @Test void unModoDesconocidoOUnaPreguntaInvalidaSonErroresDeNegocio() {
            rechaza("Modo inválido", () -> bean.preguntar("chat", "hola", "BTC"));
            rechaza("Escribí una pregunta", () -> bean.preguntar("ayuda", "   ", null));
            rechaza("símbolo o el nombre", () -> bean.preguntar("noticias", "", "<script>"));
            verifyNoInteractions(catalogo);
        }

        @Test void lasNoticiasSoloSeBuscanParaUnActivoDelCatalogo() {
            when(catalogo.activoParaNoticias("BTC/ARS")).thenReturn(Optional.of(new String[]{"BTC", "Bitcoin"}));
            bean.preguntar("noticias", "", " BTC/ARS ");
            assertEquals(List.of("Bitcoin"), temas);
            var r = bean.preguntar("noticias", "", "Apple");
            assertEquals(ReglasAsistente.NO_EN_CATALOGO, r.respuesta());
            assertEquals(List.of("Bitcoin"), temas, "un activo que no está en el catálogo no se busca");
        }

        @Test void sinCatalogoMysqlNoHayNoticias() throws Exception {
            inyectar(bean, "configuracion", mysql(false));
            assertEquals(ReglasAsistente.NO_EN_CATALOGO, bean.preguntar("noticias", "", "BTC").respuesta());
            assertTrue(temas.isEmpty());
            verifyNoInteractions(catalogo);
        }
    }
}
