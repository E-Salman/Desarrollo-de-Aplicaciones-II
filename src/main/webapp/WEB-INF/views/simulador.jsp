<%@ page contentType="text/html; charset=UTF-8" pageEncoding="UTF-8" %>
<%@ page import="ar.edu.uade.inversorar.data.TipoInstrumento" %>
<%!
 private String nombre(TipoInstrumento t) {
  switch(t.name()) { case "ACCION": return "Acción"; case "CRIPTO": return "Cripto"; case "BONO": return "Bono"; case "CEDEAR": return "CEDEAR"; case "FONDO": return "Fondo"; case "MONEDA": return "Moneda"; default: return t.name(); }
 }
 private String icono(TipoInstrumento t) {
  switch(t.name()) { case "ACCION": return "📈"; case "CRIPTO": return "🪙"; case "BONO": return "🏛️"; case "CEDEAR": return "📊"; case "FONDO": return "🏦"; case "MONEDA": return "💵"; default: return "▪"; }
 }
%>
<!doctype html>
<html lang="es">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Simulador - InversorAR</title>
<link rel="stylesheet" href="<%= request.getContextPath() %>/assets/dashboard.css?v=20261129-selector-compra">
<link rel="stylesheet" href="<%= request.getContextPath() %>/assets/simulador.css?v=3">
<script defer src="<%= request.getContextPath() %>/assets/simulador.js?v=3"></script>
</head>
<body>
<jsp:include page="/WEB-INF/jspf/navbar.jsp" />
<main class="sim-main" id="simulador" data-context="<%= request.getContextPath() %>">
 <h1>Simulador de portfolio</h1>
 <p class="sim-intro">Distribuí tu capital y explorá el rendimiento estimado anual.</p>
 <form id="sim-form"><fieldset id="sim-fields" disabled>
 <div class="sim-capital"><div><label for="sim-capital">Capital a invertir</label><input id="sim-capital" type="number" min="0" max="999999999999.99" step="0.01" required value="0"></div><div><label for="sim-currency">Moneda</label><select id="sim-currency"><option value="ARS">ARS</option><option value="USD">USD</option></select></div></div>
 <section class="sim-panel"><div class="sim-table-heading"><h2>Distribución</h2><span id="sim-allocation">0%</span></div>
 <div class="sim-types">
 <% for (TipoInstrumento tipo : (TipoInstrumento[]) request.getAttribute("tiposSimulacion")) { %>
 <div class="sim-type" data-tipo="<%= tipo.name() %>" data-nombre="<%= nombre(tipo) %>" data-icono="<%= icono(tipo) %>">
 <label for="sim-<%= tipo.name() %>"><%= icono(tipo) %> &nbsp;<%= nombre(tipo) %></label>
 <input class="sim-number" id="sim-<%= tipo.name() %>" type="number" min="0" max="100" step="0.0001" required value="0" aria-label="Porcentaje de <%= nombre(tipo) %>">
 <input class="sim-slider" type="range" min="0" max="100" step="0.0001" value="0" aria-label="Distribución de <%= nombre(tipo) %>">
 <span class="sim-unit">%</span>
 <button type="button" class="sim-resto" title="Asignar a <%= nombre(tipo) %> el porcentaje que queda sin asignar" aria-label="Asignar a <%= nombre(tipo) %> el porcentaje que queda sin asignar">Resto</button>
 <output class="sim-amount">—</output><small class="sim-catalogo" hidden></small>
 </div>
 <% } %>
 </div></section>
 <div class="sim-actions"><button type="submit" id="sim-save">Guardar simulación</button><button type="button" id="sim-reset">Reiniciar</button></div>
 </fieldset></form>
 <p id="sim-status" role="status" aria-live="polite">Cargando tu plan…</p><p id="sim-feedback" hidden></p>
 <section id="sim-result" aria-label="Resultado de la simulación">
 <div class="sim-cards">
 <div class="sim-panel sim-metric"><span>Capital</span><strong id="sim-total">—</strong></div>
 <div class="sim-panel sim-metric"><span>Proyectado (1 año)</span><strong id="sim-projected">—</strong><small class="sim-return">—</small></div>
 <div class="sim-panel sim-metric"><span>Ganancia estimada</span><strong id="sim-gain">—</strong><small class="sim-return">—</small></div>
 </div>
 <div class="sim-table-wrap"><table class="sim-table"><thead><tr><th>Instrumento</th><th>A invertir</th><th>%</th><th>Rend. est.</th><th>Riesgo</th><th>Proyección</th></tr></thead><tbody id="sim-table-body"></tbody></table></div>
 <div class="sim-bottom"><span id="sim-result-state"></span><span>Sin asignar: <strong id="sim-remaining">—</strong> · <span id="sim-percent"></span></span></div>
 <p class="sim-footnote">Tasas anuales y riesgos ilustrativos, no cotizaciones ni pronósticos. El capital sin asignar no genera rendimiento. Cambiar la moneda no convierte importes. La simulación no modifica tu cartera y se conserva durante la sesión.</p>
 <div id="sim-bar" hidden></div><dl id="sim-breakdown" hidden></dl>
 </section>
 <noscript>Activá JavaScript para usar el simulador.</noscript>
 <dialog id="sim-leave" class="sim-leave" aria-labelledby="sim-leave-title" aria-describedby="sim-leave-description"><h2 id="sim-leave-title">Tenés cambios sin aplicar</h2><p id="sim-leave-description"></p><div class="sim-actions"><button type="button" id="sim-stay" autofocus>Seguir editando</button><button type="button" id="sim-leave-confirm">Salir sin aplicar</button></div></dialog>
</main></body></html>
