<%@ page contentType="text/html; charset=UTF-8" pageEncoding="UTF-8" %>

<label for="instrumentoCompra">Instrumento</label>
<div class="selector-instrumentos">
    <input id="instrumentoCompra" type="text" role="combobox" placeholder="Seleccioná un instrumento…"
           autocomplete="off" spellcheck="false" aria-required="true" aria-autocomplete="list" aria-expanded="false"
           aria-controls="opcionesInstrumentoCompra" aria-describedby="disponibilidadInstrumentoCompra">
    <div id="opcionesInstrumentoCompra" class="opciones-instrumentos" role="listbox"
         aria-label="Instrumentos" hidden></div>
</div>
<p id="disponibilidadInstrumentoCompra" class="sub" role="status"></p>

<script src="<%= request.getContextPath() %>/assets/selectorInstrumentos.js?v=2" defer></script>
