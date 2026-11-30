package ar.edu.uade.inversorar.data;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

import jakarta.persistence.EntityManager;
import jakarta.persistence.Query;
import java.util.List;
import org.junit.jupiter.api.Test;

class CatalogoBusquedaTest {
    @Test
    void losComodinesDeLikeSeBuscanLiterales() {
        assertEquals("\\%", CatalogoMercadoRepository.escaparLike("%"));
        assertEquals("btc\\_usdt", CatalogoMercadoRepository.escaparLike("btc_usdt"));
        assertEquals("a\\\\b", CatalogoMercadoRepository.escaparLike("a\\b"));
        assertEquals("btc/usdt", CatalogoMercadoRepository.escaparLike("btc/usdt"));
    }

    @Test
    void listarBuscaElTextoEscapadoYEnMinusculasConPaginacion() throws Exception {
        var em = mock(EntityManager.class);
        var query = mock(Query.class);
        when(em.createNativeQuery(anyString())).thenReturn(query);
        when(query.getResultList()).thenReturn(List.of());
        var repositorio = new CatalogoMercadoRepository();
        var campo = CatalogoMercadoRepository.class.getDeclaredField("em");
        campo.setAccessible(true);
        campo.set(repositorio, em);

        assertTrue(repositorio.listar("BTC_%", 2, 50).isEmpty());

        verify(query).setParameter("busqueda", "%btc\\_\\%%");
        verify(query).setFirstResult(100);
        verify(query).setMaxResults(50);
    }
}
