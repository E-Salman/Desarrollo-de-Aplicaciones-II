(() => {
  const $ = id => document.getElementById(id);
  const transacciones = $("transacciones");
  const ctx = transacciones.dataset.context;
  const numero = n => new Intl.NumberFormat("es-AR", { maximumFractionDigits: 10 }).format(n);
  const money = (n, m) => n == null ? "Sin dato" : numero(n) + " " + (m || "(moneda sin identificar)");
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  // La API serializa LocalDate como [año, mes, día] o como "aaaa-mm-dd": se muestra dd/mm/aaaa.
  const fechaCorta = f => {
    const [a, m, d] = Array.isArray(f) ? f : String(f ?? "").split("-");
    return a && m && d ? String(d).padStart(2, "0") + "/" + String(m).padStart(2, "0") + "/" + a : "";
  };

  async function api(path, options) {
    const response = await fetch(ctx + "/api" + path, options);
    if (response.status === 401) throw new Error("Tu sesión venció. Iniciá sesión nuevamente.");
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.detail || error.mensaje || "No se pudo completar la operación (" + response.status + ").");
    }
    return response.json();
  }

  const estados = { PENDIENTE: "Pendiente", COMPLETADA: "Completada", RECHAZADA: "Rechazada", ERROR: "Error técnico", CANCELADA: "Cancelada", DESCARTADA: "Eliminada" };
  const vistas = { pendientes: "PENDIENTE", completadas: "COMPLETADA", rechazadas: "RECHAZADA,ERROR" };
  let vistaOrdenes = "pendientes", sondeo = null, sondeosRestantes = 0, pendientes = new Set();
  async function registrar(o) {
    avisar("Orden #" + o.id + " de " + (o.tipo === "VENTA" ? "venta" : "compra") + " enviada: queda pendiente hasta que se ejecute. La podés seguir en Transacciones.");
    seguirPendientes([o.id]); await actualizarContadores();
  }
  function avisar(texto) {
    const aviso = $("avisoOrden");
    if (!aviso) return;
    aviso.textContent = texto;
    aviso.hidden = false;
  }
  function resultadoOrden(o) {
    const orden = "Orden #" + o.id + " de " + (o.tipo === "VENTA" ? "venta" : "compra");
    if (o.estado === "COMPLETADA") return orden + " completada: ya está en tu portfolio.";
    if (o.estado === "CANCELADA" || o.estado === "DESCARTADA") return orden + " " + estados[o.estado].toLowerCase() + ".";
    const motivo = (o.motivo || "").replace(/^Rechazada por el mercado:\s*/i, "").replace(/\.+$/, "");
    return orden + (o.estado === "RECHAZADA" ? " rechazada por el mercado" : " con error técnico") + (motivo ? ": " + motivo : "") +
      ". La podés enviar de nuevo desde Transacciones.";
  }
  function filaOrden(o) {
    let acciones = "";
    if (o.estado === "PENDIENTE") acciones = '<button class="secundario" data-cancelar="' + o.id + '">Cancelar</button>';
    if (o.estado === "RECHAZADA" || o.estado === "ERROR") acciones = '<button class="secundario" data-reintentar="' + o.id + '">Enviar de nuevo</button>' +
      '<button class="secundario" data-descartar="' + o.id + '">Eliminar</button>';
    return '<article class="orden"><div><b>#' + o.id + ' · ' + (o.tipo === "VENTA" ? "Venta" : "Compra") + ' de ' + numero(o.cantidad) + ' ' + esc(o.ticker) +
      '</b><small>' + esc(money(o.total, o.moneda)) + ' · fecha ' + esc(fechaCorta(o.fechaOperacion)) + '</small>' +
      (o.motivo ? '<small class="motivo">' + esc(o.motivo) + '</small>' : "") +
      '</div><div class="acciones-orden"><span class="estado estado-' + o.estado.toLowerCase() + '">' + (estados[o.estado] || esc(o.estado)) + '</span>' + acciones + '</div></article>';
  }
  async function cargarVista() {
    const vista = vistaOrdenes;
    const lista = await api("/ordenes?estado=" + encodeURIComponent(vistas[vista]) + "&limite=50");
    if (vista === vistaOrdenes) {
      $("ordenes").innerHTML = lista.map(filaOrden).join("");
    }
  }
  function contador(id, n) { $(id).textContent = n; $(id).hidden = !n; }
  // Contadores del botón y de las pestañas. Devuelve las pendientes.
  async function actualizarContadores() {
    const [pend, rech] = await Promise.all([api("/ordenes?estado=PENDIENTE&limite=100"), api("/ordenes?estado=" + encodeURIComponent("RECHAZADA,ERROR") + "&limite=100")]);
    contador("cantidadPendientes", pend.length); contador("contadorPendientes", pend.length); contador("contadorRechazadas", rech.length);
    return pend;
  }
  // Consulta cada 3 s mientras haya órdenes pendientes (hasta 2 minutos); al terminar alguna, refresca el portfolio.
  function seguirPendientes(ids) {
    ids.forEach(id => pendientes.add(id)); sondeosRestantes = 40;
    if (!sondeo && pendientes.size) sondeo = setInterval(sondear, 3000);
  }
  async function cargarPendientes() {
    seguirPendientes((await actualizarContadores()).map(o => o.id));
  }
  async function sondear() {
    try {
      const siguen = new Set((await actualizarContadores()).map(o => o.id));
      const terminadas = [...pendientes].filter(id => !siguen.has(id));
      pendientes = siguen;
      if (terminadas.length) window.dispatchEvent(new Event("ordenes:actualizadas"));
      // El aviso de "orden enviada" se reemplaza por el resultado, para que no quede diciendo "pendiente".
      for (const id of terminadas) avisar(resultadoOrden(await api("/ordenes/" + id)));
      if (transacciones.open) await cargarVista();
    } catch (e) { /* un sondeo fallido no corta los siguientes */ }
    if (!pendientes.size || --sondeosRestantes <= 0) { clearInterval(sondeo); sondeo = null; }
  }
  function mostrarVista(vista) {
    vistaOrdenes = vista; $("errorOrdenes").textContent = "";
    for (const tab of transacciones.querySelectorAll("[data-vista]")) {
      tab.classList.toggle("activa", tab.dataset.vista === vista); tab.setAttribute("aria-selected", tab.dataset.vista === vista);
    }
    $("ordenes").innerHTML = "<p>Cargando…</p>";
    cargarVista().catch(e => {
      if (vista !== vistaOrdenes) return;
      $("ordenes").textContent = "";
      $("errorOrdenes").textContent = e.message;
    });
  }
  for (const tab of transacciones.querySelectorAll("[data-vista]")) tab.onclick = () => mostrarVista(tab.dataset.vista);
  function abrir(vista) {
    if (!transacciones.open) transacciones.showModal();
    mostrarVista(vista);
    cargarPendientes().catch(() => {});
  }
  $("abrirHistorialOrdenes").onclick = () => abrir("completadas");
  $("abrirTransacciones").onclick = e => {
    e.currentTarget.closest("details")?.removeAttribute("open"); // cierra el menú de usuario
    abrir("pendientes");
  };
  $("cerrarTransacciones").onclick = () => transacciones.close();
  $("ordenes").onclick = async e => {
    const boton = e.target.closest("[data-cancelar], [data-reintentar], [data-descartar]"); if (!boton) return;
    const { cancelar, reintentar, descartar } = boton.dataset;
    if (cancelar && !confirm("¿Cancelar la orden #" + cancelar + "? No se va a ejecutar.")) return;
    if (descartar && !confirm("¿Eliminar la orden #" + descartar + " de la lista?")) return;
    boton.disabled = true; $("errorOrdenes").textContent = "";
    try {
      if (cancelar) { await api("/ordenes/" + cancelar + "/cancelar", { method: "POST" }); avisar("Orden #" + cancelar + " cancelada."); }
      if (reintentar) {
        await api("/ordenes/" + reintentar + "/reintentar", { method: "POST" });
        avisar("Orden #" + reintentar + " enviada de nuevo: queda pendiente hasta que se ejecute."); seguirPendientes([Number(reintentar)]);
      }
      if (descartar) { await api("/ordenes/" + descartar + "/descartar", { method: "POST" }); avisar("Orden #" + descartar + " eliminada de la lista."); }
      await Promise.all([cargarVista(), actualizarContadores()]);
    } catch (err) { $("errorOrdenes").textContent = err.message; boton.disabled = false; }
  };

  // Los enlaces guardados al historial del Dashboard siguen abriendo el diálogo.
  function abrirDesdeEnlace() {
    if (location.hash === "#transacciones") abrir("completadas");
  }
  window.addEventListener("hashchange", abrirDesdeEnlace);
  transacciones.addEventListener("close", () => {
    if (location.hash === "#transacciones") history.replaceState(history.state, "", location.pathname + location.search);
  });
  abrirDesdeEnlace();

  const configuracion = api("/catalogo/configuracion");
  window.transacciones = { configuracion, registrar };
  configuracion.then(({ mysql }) => {
    if (!mysql) return;
    $("abrirTransacciones").hidden = false;
    return cargarPendientes();
  }).catch(() => {});
})();
