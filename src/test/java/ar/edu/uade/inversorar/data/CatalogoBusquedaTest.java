package ar.edu.uade.inversorar.data;

import static org.junit.jupiter.api.Assertions.assertEquals;

import org.junit.jupiter.api.Test;

class CatalogoBusquedaTest {
    @Test
    void losComodinesDeLikeSeBuscanLiterales() {
        assertEquals("\\%", CatalogoMercadoRepository.escaparLike("%"));
        assertEquals("btc\\_usdt", CatalogoMercadoRepository.escaparLike("btc_usdt"));
        assertEquals("a\\\\b", CatalogoMercadoRepository.escaparLike("a\\b"));
        assertEquals("btc/usdt", CatalogoMercadoRepository.escaparLike("btc/usdt"));
    }
}
