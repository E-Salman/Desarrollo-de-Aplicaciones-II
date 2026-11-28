package ar.edu.uade.inversorar.ia;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.io.IOException;
import java.net.ConnectException;
import java.net.http.HttpConnectTimeoutException;
import java.net.http.HttpTimeoutException;
import java.time.Duration;
import java.util.concurrent.ExecutionException;
import org.junit.jupiter.api.Test;

class MotivoFallaTest {
    private static final Duration PLAZO = Duration.ofMillis(300);

    @Test void siVencePrimeroElPlazoDelHttpClientEsSinRespuesta() {
        assertEquals("sin respuesta en 300 ms", MotivoFalla.de(new ExecutionException(new HttpTimeoutException("request timed out")), PLAZO));
    }
    @Test void noConectarATiempoEsUnErrorDeConexion() {
        assertEquals("error de conexión (HttpConnectTimeoutException)",
                MotivoFalla.de(new ExecutionException(new HttpConnectTimeoutException("connect timed out")), PLAZO));
    }
    @Test void otrasFallasNombranSuCausa() {
        assertEquals("error de conexión (ConnectException)", MotivoFalla.de(new ExecutionException(new ConnectException()), PLAZO));
        assertEquals("error de conexión (IOException)", MotivoFalla.de(new IOException(), PLAZO));
    }
}
