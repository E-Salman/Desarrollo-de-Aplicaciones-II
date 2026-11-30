(() => {
  const tipos = { ACCION: "Acciones", BONO: "Bonos", CEDEAR: "CEDEARs", CRIPTO: "Criptomonedas", MONEDA: "Monedas" };
  const normalizar = texto => String(texto ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  const etiqueta = i => i.nombre + " (" + i.ticker + ")";
  const comprable = i => i.cotizacionActual != null && i.moneda != null;

  function prioridad({ nombre, ticker }, consulta) {
    if (nombre === consulta || ticker === consulta) return 0;
    if (nombre.startsWith(consulta) || ticker.startsWith(consulta)) return 1;
    if (!nombre.includes(consulta) && !ticker.includes(consulta)) return null;
    return nombre.startsWith(consulta[0]) || ticker.startsWith(consulta[0]) ? 2 : 3;
  }

  window.crearSelectorInstrumentos = alSeleccionar => {
    const campo = document.getElementById("instrumentoCompra");
    const lista = document.getElementById("opcionesInstrumentoCompra");
    const estado = document.getElementById("disponibilidadInstrumentoCompra");
    let grupos = new Map(), seleccion = null, mensajeVacio = "", activa = -1, opciones = [];

    function cerrar() {
      lista.hidden = true;
      campo.setAttribute("aria-expanded", "false");
      campo.removeAttribute("aria-activedescendant");
      estado.textContent = grupos.size ? "" : mensajeVacio;
    }

    function elegir(instrumento) {
      seleccion = instrumento;
      campo.value = instrumento ? etiqueta(instrumento) : "";
      if (instrumento && document.activeElement === campo) campo.select();
      cerrar();
      alSeleccionar(instrumento);
    }

    function activar(indice) {
      opciones[activa]?.elemento.classList.remove("activa");
      activa = indice;
      const opcion = opciones[activa]?.elemento;
      if (!opcion) {
        campo.removeAttribute("aria-activedescendant");
        return;
      }
      opcion.classList.add("activa");
      campo.setAttribute("aria-activedescendant", opcion.id);
      opcion.scrollIntoView({ block: "nearest" });
    }

    function agregarOpcion({ instrumento }, contenedor) {
      const elemento = document.createElement("div");
      const habilitada = comprable(instrumento);
      elemento.id = lista.id + "-" + opciones.length;
      elemento.dataset.indice = opciones.length;
      elemento.setAttribute("role", "option");
      elemento.setAttribute("aria-selected", String(instrumento === seleccion));
      elemento.setAttribute("aria-disabled", String(!habilitada));
      elemento.textContent = etiqueta(instrumento) + (habilitada ? "" : " — datos incompletos");
      opciones.push({ elemento, instrumento, habilitada });
      contenedor.appendChild(elemento);
    }

    function mostrarGrupos() {
      for (const [tipo, instrumentos] of grupos) {
        const grupo = document.createElement("div");
        grupo.setAttribute("role", "group");
        grupo.setAttribute("aria-label", tipos[tipo] || tipo);
        const titulo = document.createElement("div");
        titulo.className = "grupo-instrumentos";
        titulo.setAttribute("aria-hidden", "true");
        titulo.textContent = tipos[tipo] || tipo;
        grupo.appendChild(titulo);
        instrumentos.forEach(instrumento => agregarOpcion(instrumento, grupo));
        lista.appendChild(grupo);
      }
    }

    function mostrarCoincidencias(consulta) {
      const coincidencias = [...grupos.values()].flat()
        .map(instrumento => ({ instrumento, orden: prioridad(instrumento, consulta) }))
        .filter(({ orden }) => orden !== null)
        .sort((a, b) => a.orden - b.orden);
      coincidencias.forEach(({ instrumento }) => agregarOpcion(instrumento, lista));
    }

    function mostrar(texto = "") {
      const consulta = normalizar(texto.trim());
      lista.replaceChildren();
      opciones = [];
      activar(-1);
      if (consulta) mostrarCoincidencias(consulta);
      else mostrarGrupos();
      lista.hidden = opciones.length === 0;
      lista.scrollTop = 0;
      campo.setAttribute("aria-expanded", String(!lista.hidden));
      estado.textContent = lista.hidden
        ? (grupos.size ? "No hay instrumentos que coincidan con la búsqueda." : mensajeVacio)
        : "";
    }

    campo.addEventListener("click", () => {
      if (seleccion) campo.select();
      if (lista.hidden) mostrar(seleccion ? "" : campo.value);
    });
    campo.addEventListener("input", () => {
      if (seleccion) {
        seleccion = null;
        alSeleccionar(null);
      }
      mostrar(campo.value);
    });
    campo.addEventListener("blur", () => {
      if (!seleccion) campo.value = "";
      cerrar();
    });
    campo.addEventListener("keydown", e => {
      if (e.isComposing) return;
      if (e.key === "Enter") {
        e.preventDefault();
        const opcion = !lista.hidden && opciones[activa];
        if (opcion?.habilitada) elegir(opcion.instrumento);
      } else if (e.key === "Escape" && (!lista.hidden || (!seleccion && campo.value))) {
        e.preventDefault();
        e.stopPropagation();
        if (!seleccion) campo.value = "";
        cerrar();
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (lista.hidden) mostrar(seleccion ? "" : campo.value);
        const paso = e.key === "ArrowDown" ? 1 : -1;
        let indice = activa < 0 && paso < 0 ? opciones.length - 1 : activa + paso;
        while (opciones[indice] && !opciones[indice].habilitada) indice += paso;
        if (opciones[indice]) activar(indice);
      }
    });
    lista.addEventListener("mousedown", e => {
      if (e.target.closest("[role=option]")) e.preventDefault();
    });
    lista.addEventListener("click", e => {
      const opcion = opciones[e.target.closest("[role=option]")?.dataset.indice];
      if (opcion?.habilitada) elegir(opcion.instrumento);
    });

    return {
      actualizar(instrumentos, mensaje, ticker = seleccion?.ticker) {
        mensajeVacio = mensaje;
        grupos = new Map();
        for (const instrumento of instrumentos) {
          if (!grupos.has(instrumento.tipo)) grupos.set(instrumento.tipo, []);
          grupos.get(instrumento.tipo).push({
            instrumento, nombre: normalizar(instrumento.nombre), ticker: normalizar(instrumento.ticker)
          });
        }
        const siguiente = instrumentos.find(i => i.ticker === ticker && comprable(i)) ?? null;
        if (siguiente !== seleccion || ticker === "") elegir(siguiente);
        else if (!seleccion && campo.value && document.activeElement === campo) mostrar(campo.value);
        else cerrar();
      }
    };
  };
})();
