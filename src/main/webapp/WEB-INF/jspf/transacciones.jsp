<%@ page contentType="text/html; charset=UTF-8" pageEncoding="UTF-8" %>

<dialog id="transacciones" data-context="<%= request.getContextPath() %>" class="panel transacciones" aria-labelledby="tituloTransacciones">

    <div class="modalTitulo">
        <h2 id="tituloTransacciones">Transacciones</h2>
        <button type="button" id="cerrarTransacciones" class="cerrar" aria-label="Cerrar transacciones">×</button>
    </div>

    <div class="pestanias" role="tablist" aria-label="Estado de las órdenes">
        <button type="button" class="pestania" role="tab" data-vista="pendientes">
            Pendientes <span id="contadorPendientes" class="contador contador-pendientes" hidden></span>
        </button>
        <button type="button" class="pestania" role="tab" data-vista="completadas">Completadas</button>
        <button type="button" class="pestania" role="tab" data-vista="rechazadas">
            Rechazadas <span id="contadorRechazadas" class="contador" hidden></span>
        </button>
    </div>

    <div id="ordenes" class="ordenes">
        <p>Cargando…</p>
    </div>

    <p id="errorOrdenes" class="error" role="alert"></p>

</dialog>

<script src="<%= request.getContextPath() %>/assets/transacciones.js?v=2" defer></script>
