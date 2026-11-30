package ar.edu.uade.inversorar.ia;

import java.net.http.HttpConnectTimeoutException;
import java.net.http.HttpTimeoutException;
import java.time.Duration;

/** Texto de una falla de conexión con un servicio externo (Gemini, noticias), para el log y el fallback. */
final class MotivoFalla {
    private MotivoFalla() { }

    /**
     * El HttpClient tiene el mismo plazo que la espera del pedido: si vence primero, la falla llega como
     * HttpTimeoutException y también es "sin respuesta". No conectar a tiempo sí es un error de conexión.
     */
    static String de(Throwable falla, Duration plazo) {
        Throwable causa = falla.getCause() != null ? falla.getCause() : falla;
        if (causa instanceof HttpTimeoutException && !(causa instanceof HttpConnectTimeoutException))
            return "sin respuesta en " + plazo.toMillis() + " ms";
        return "error de conexión (" + causa.getClass().getSimpleName() + ")";
    }
}
