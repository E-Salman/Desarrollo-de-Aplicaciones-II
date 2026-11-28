package ar.edu.uade.inversorar.presentation;

import jakarta.servlet.DispatcherType;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.annotation.WebFilter;
import jakarta.servlet.http.HttpFilter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.security.SecureRandom;
import java.util.Base64;

/**
 * Encabezados de seguridad en todas las respuestas. La CSP solo permite scripts propios, Chart.js desde
 * jsDelivr, las fuentes de Google Fonts y los bloques inline que llevan el nonce de este pedido
 * ({@code <script nonce="${cspNonce}">}).
 */
@WebFilter(urlPatterns = "/*", dispatcherTypes = {DispatcherType.REQUEST, DispatcherType.ERROR})
public class FiltroEncabezadosSeguridad extends HttpFilter {
    public static final String ATRIBUTO_NONCE = "cspNonce";
    private static final SecureRandom AZAR = new SecureRandom();

    static String politica(String nonce) {
        return "default-src 'self'; script-src 'self' 'nonce-" + nonce + "' https://cdn.jsdelivr.net; "
                + "style-src 'self' https://fonts.googleapis.com; img-src 'self' data:; connect-src 'self'; "
                + "font-src 'self' https://fonts.gstatic.com; object-src 'none'; "
                + "base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
    }

    @Override
    protected void doFilter(HttpServletRequest pedido, HttpServletResponse respuesta, FilterChain cadena)
            throws IOException, ServletException {
        String nonce = (String) pedido.getAttribute(ATRIBUTO_NONCE);
        if (nonce == null) {
            byte[] bytes = new byte[16];
            AZAR.nextBytes(bytes);
            nonce = Base64.getEncoder().encodeToString(bytes);
            pedido.setAttribute(ATRIBUTO_NONCE, nonce);
        }
        respuesta.setHeader("Content-Security-Policy", politica(nonce));
        respuesta.setHeader("X-Content-Type-Options", "nosniff");
        respuesta.setHeader("X-Frame-Options", "DENY");
        respuesta.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
        respuesta.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
        respuesta.setHeader("Cross-Origin-Opener-Policy", "same-origin");
        cadena.doFilter(pedido, respuesta);
    }
}
