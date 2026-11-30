package ar.edu.uade.inversorar.presentation;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

import jakarta.servlet.FilterChain;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.HashMap;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class FiltroEncabezadosSeguridadTest {

    private Map<String, String> filtrar(HttpServletRequest pedido) throws Exception {
        var respuesta = mock(HttpServletResponse.class);
        Map<String, String> encabezados = new HashMap<>();
        doAnswer(i -> encabezados.put(i.getArgument(0), i.getArgument(1))).when(respuesta).setHeader(anyString(), anyString());
        var cadena = mock(FilterChain.class);
        new FiltroEncabezadosSeguridad().doFilter(pedido, respuesta, cadena);
        verify(cadena).doFilter(pedido, respuesta);
        return encabezados;
    }

    @Test
    void agregaLosEncabezadosYUnNonceQueLaVistaPuedeUsar() throws Exception {
        var pedido = mock(HttpServletRequest.class);
        var encabezados = filtrar(pedido);
        var nonce = ArgumentCaptor.forClass(Object.class);
        verify(pedido).setAttribute(eq(FiltroEncabezadosSeguridad.ATRIBUTO_NONCE), nonce.capture());
        String csp = encabezados.get("Content-Security-Policy");
        assertTrue(csp.contains("'nonce-" + nonce.getValue() + "'"));
        assertTrue(csp.contains("frame-ancestors 'none'"));
        assertTrue(csp.contains("object-src 'none'"));
        assertFalse(csp.contains("unsafe-inline"));
        assertFalse(csp.contains("unsafe-eval"));
        assertEquals("nosniff", encabezados.get("X-Content-Type-Options"));
        assertEquals("DENY", encabezados.get("X-Frame-Options"));
        assertNotNull(encabezados.get("Referrer-Policy"));
    }

    @Test
    void cadaPedidoTieneUnNonceDistintoYLaPaginaDeErrorReusaElDelPedido() throws Exception {
        var a = mock(HttpServletRequest.class);
        var b = mock(HttpServletRequest.class);
        assertNotEquals(filtrar(a).get("Content-Security-Policy"), filtrar(b).get("Content-Security-Policy"));

        var error = mock(HttpServletRequest.class);
        when(error.getAttribute(FiltroEncabezadosSeguridad.ATRIBUTO_NONCE)).thenReturn("abc123");
        assertTrue(filtrar(error).get("Content-Security-Policy").contains("'nonce-abc123'"));
        verify(error, never()).setAttribute(eq(FiltroEncabezadosSeguridad.ATRIBUTO_NONCE), any());
    }
}
