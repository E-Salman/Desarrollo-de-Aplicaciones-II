// Comprueba que el JSP contiene los controles usados al inicializar el JS.
// Ejecuta también carga de resumen, apertura de compra y venta con datos simulados.
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import fs from 'node:fs';
import vm from 'node:vm';

const web = 'src/main/webapp/';
const navbar = fs.readFileSync(web + 'WEB-INF/jspf/navbar.jsp', 'utf8');
const transacciones = fs.readFileSync(web + 'WEB-INF/jspf/transacciones.jsp', 'utf8');
const selector = fs.readFileSync(web + 'WEB-INF/jspf/selectorInstrumentos.jsp', 'utf8');
const selectorCode = fs.readFileSync(web + 'assets/selectorInstrumentos.js', 'utf8');
const html = fs.readFileSync(web + 'WEB-INF/views/dashboard.jsp', 'utf8') + navbar + transacciones + selector;
const code = fs.readFileSync(web + 'assets/dashboard.js', 'utf8');
const ordersCode = fs.readFileSync(web + 'assets/transacciones.js', 'utf8');
function elemento() {
    return {
        value: '', disabled: true, hidden: true, textContent: '', innerHTML: '', children: [], eventos: {},
        dataset: {}, classList: { add() {}, remove() {} },
        setAttribute(nombre, valor) { this[nombre] = valor; },
        removeAttribute(nombre) { delete this[nombre]; },
        addEventListener(tipo, listener) { this.eventos[tipo] = listener; },
        appendChild(hijo) { this.children.push(hijo); },
        replaceChildren(...hijos) { this.children = hijos; this.value = hijos[0]?.value ?? ''; },
        select() {}, scrollIntoView() {},
        reset() {}, showModal() { this.open = true; }, close() { this.open = false; }
    };
}
const controles = markup => new Map(Array.from(markup.matchAll(/\bid="([^"]+)"/g), ([, id]) => [id, elemento()]));
const nodes = controles(html);
const calls = [];
const resumen = { posiciones: [], capitalInvertido: 0, patrimonioTotal: 0, gananciaTotal: 0, moneda: 'USD' };
const instrumentos = [
    { ticker: 'AAPL', nombre: 'Apple', tipo: 'ACCION', cotizacionActual: 195, moneda: 'USD' },
    { ticker: 'BTC', nombre: 'Bitcóin', tipo: 'CRIPTO', cotizacionActual: 100, moneda: 'USD' },
    { ticker: 'BTCARS', nombre: 'Bitcóin en pesos', tipo: 'CRIPTO', cotizacionActual: null, moneda: 'ARS' },
    { ticker: 'IUSD', nombre: 'Índice dólar', tipo: 'ACCION', cotizacionActual: 1, moneda: 'ARS' },
    { ticker: 'UDEL', nombre: 'Unidad en USD', tipo: 'BONO', cotizacionActual: 1, moneda: 'ARS' },
    { ticker: 'USDX', nombre: 'Dólar futuro', tipo: 'MONEDA', cotizacionActual: 1, moneda: 'ARS' },
    { ticker: 'USD', nombre: 'Dólar', tipo: 'MONEDA', cotizacionActual: 1, moneda: 'ARS' },
    { ticker: 'UT', nombre: 'Unidad tributaria', tipo: 'MONEDA', cotizacionActual: 1, moneda: 'ARS' }
];
const context = {
    crypto: webcrypto,
    window: { APP_CONTEXT: '/inversorar', addEventListener() {} },
    location: { pathname: '/inversorar/dashboard', hash: '', search: '' },
    document: { getElementById: id => nodes.get(id) ?? null, createElement: elemento },
    localStorage: { getItem: () => '["AAPL"]' },
    Option: function(text, value) { this.text = text; this.value = value; },
    fetch: async (url, options) => {
        calls.push({ url, options });
        const body = url.endsWith('/configuracion') ? { mysql: true }
            : url.endsWith('/instrumentos') ? instrumentos
            : url.includes('/ordenes?') ? []
            : resumen;
        return { ok: true, json: async () => body };
    }
};
function probarBusquedaCompra(elementos, ids) {
    const buscar = elementos.get('instrumentoCompra');
    const lista = elementos.get('opcionesInstrumentoCompra');
    const tipo = elementos.get(ids.tipo);
    const precio = elementos.get(ids.precio);
    const estado = elementos.get('disponibilidadInstrumentoCompra');
    const opciones = () => lista.children.flatMap(hijo => hijo.role === 'option' ? [hijo] : hijo.children.slice(1));
    const consultar = texto => {
        buscar.value = texto;
        buscar.eventos.input();
    };
    const tecla = key => {
        let interceptada = false;
        buscar.eventos.keydown({ key, preventDefault() { interceptada = true; } });
        assert.equal(interceptada, true);
    };
    buscar.eventos.click();
    assert.equal(lista.hidden, false);
    assert.equal(opciones().length, instrumentos.length);
    assert.ok(lista.children.every(hijo => hijo.role === 'group'));
    consultar(' usd ');
    assert.deepEqual(opciones().map(opcion => opcion.textContent), [
        'Dólar (USD)', 'Dólar futuro (USDX)', 'Unidad en USD (UDEL)', 'Índice dólar (IUSD)'
    ]);
    consultar(' BITCOIN ');
    assert.deepEqual(opciones().map(opcion => opcion.textContent), [
        'Bitcóin (BTC)', 'Bitcóin en pesos (BTCARS) — datos incompletos'
    ]);
    assert.equal(opciones()[1]['aria-disabled'], 'true');
    lista.eventos.click({ target: { closest: () => opciones()[1] } });
    assert.equal(buscar.value, ' BITCOIN ');
    tecla('ArrowDown');
    tecla('Enter');
    assert.equal(lista.hidden, true);
    assert.equal(buscar.value, 'Bitcóin (BTC)');
    assert.equal(elementos.get(ids.ticker).value, 'BTC');
    precio.value = '115';
    buscar.eventos.click();
    assert.equal(opciones().length, instrumentos.length);
    assert.equal(precio.value, '115');
    consultar('btc');
    assert.equal(elementos.get(ids.ticker).value, '');
    assert.equal(elementos.get(ids.guardar).disabled, true);
    consultar('no existe');
    assert.equal(lista.hidden, true);
    assert.match(estado.textContent, /No hay instrumentos que coincidan/);
    buscar.eventos.blur();
    assert.equal(buscar.value, '');
    tipo.value = 'FAVORITOS';
    tipo.onchange();
    buscar.eventos.click();
    assert.deepEqual(opciones().map(opcion => opcion.textContent), ['Apple (AAPL)']);
    lista.eventos.click({ target: { closest: () => opciones()[0] } });
    assert.equal(elementos.get(ids.ticker).value, 'AAPL');
    assert.equal(elementos.get(ids.guardar).disabled, false);
}
async function probarHistorial(pagina, vista) {
    const { context: browser, nodes: elementos, calls: pedidos } = vista;
    browser.location.pathname = '/inversorar/' + pagina;
    const modal = elementos.get('transacciones');
    modal.dataset = { context: '/inversorar' };
    const pestanias = ['pendientes', 'completadas', 'rechazadas'].map(estado => ({
        dataset: { vista: estado },
        classList: { toggle() {} },
        setAttribute(nombre, valor) { this[nombre] = valor; }
    }));
    modal.querySelectorAll = () => pestanias;
    vm.runInNewContext(ordersCode, browser);
    const totalPedidos = pedidos.length;
    elementos.get('abrirHistorialOrdenes').onclick();
    assert.equal(modal.open, true);
    assert.equal(pestanias[1]['aria-selected'], true);
    assert.equal(browser.location.pathname, '/inversorar/' + pagina);
    assert.equal(browser.location.hash, '');
    assert.ok(pedidos.slice(totalPedidos).some(c => c.url.endsWith('/ordenes?estado=COMPLETADA&limite=50')));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(elementos.get('ordenes').innerHTML, '');
    assert.equal(elementos.get('errorOrdenes').textContent, '');
    elementos.get('cerrarTransacciones').onclick();
    assert.equal(modal.open, false);
}

assert.match(navbar, /<button type="button" id="abrirHistorialOrdenes"/);
assert.doesNotMatch(navbar, /\/dashboard#transacciones/);
assert.match(navbar, /<jsp:include page="\/WEB-INF\/jspf\/transacciones\.jsp"\s*\/>/);
for (const pagina of ['favoritos', 'simulador']) {
    const view = fs.readFileSync(web + 'WEB-INF/views/' + pagina + '.jsp', 'utf8');
    assert.match(view, /<jsp:include page="\/WEB-INF\/jspf\/navbar\.jsp"\s*\/>/);
    const elementos = new Map(Array.from(nodes, ([id, node]) => [id, { ...node }]));
    await probarHistorial(pagina, {
        context: { ...context, window: { ...context.window }, location: { ...context.location },
            document: { getElementById: id => elementos.get(id) ?? null } },
        nodes: elementos, calls
    });
}
await probarHistorial('dashboard', { context, nodes, calls });
vm.runInNewContext(selectorCode, context);
vm.runInNewContext(code, context);
await new Promise(resolve => setImmediate(resolve));
assert.equal(nodes.get('abrirModal').disabled, false);
assert.equal(nodes.get('abrirModalVenta').disabled, false);
assert.ok(calls.some(c => c.url.endsWith('/portfolio/resumen')));
assert.match(nodes.get('posiciones').innerHTML, /Aún no hay inversiones/);
nodes.get('abrirModal').onclick();
assert.equal(nodes.get('modal').open, true);
probarBusquedaCompra(nodes, {
    tipo: 'tipoInstrumento', precio: 'precio', ticker: 'ticker', guardar: 'guardarCompra'
});

const modalesCompartidos = fs.readFileSync(web + 'WEB-INF/jspf/modalesInversion.jsp', 'utf8');
const compartidos = controles(navbar + modalesCompartidos + selector);
const contextoCompartido = {
    ...context,
    window: { APP_CONTEXT: '/inversorar' },
    document: { getElementById: id => compartidos.get(id) ?? null, createElement: elemento }
};
vm.runInNewContext(selectorCode, contextoCompartido);
vm.runInNewContext(fs.readFileSync(web + 'assets/operaciones.js', 'utf8'), contextoCompartido);
await compartidos.get('abrirModal').eventos.click();
assert.equal(compartidos.get('modalCompraCompartido').open, true);
probarBusquedaCompra(compartidos, {
    tipo: 'tipoCompraCompartido', precio: 'precioCompraCompartido', ticker: 'tickerCompraCompartido',
    guardar: 'guardarCompraCompartida'
});

nodes.get('abrirModalVenta').onclick();
assert.equal(nodes.get('modalVenta').open, true);
assert.equal(nodes.get('guardarVenta').disabled, true);
assert.match(nodes.get('disponibilidadVenta').textContent, /compra primero/);
resumen.posiciones.push({ ticker: 'AAPL', nombre: 'Apple', cantidad: 10, actual: 1950, moneda: 'USD' });
nodes.get('abrirModalVenta').onclick();
nodes.get('instrumentoVenta').value = 'AAPL';
nodes.get('instrumentoVenta').onchange({ target: nodes.get('instrumentoVenta') });
assert.equal(nodes.get('guardarVenta').disabled, false);
assert.equal(nodes.get('cantidadVenta').max, 10);
nodes.get('venderTodo').onclick();
assert.equal(nodes.get('cantidadVenta').value, 10);
await nodes.get('formVenta').onsubmit({ preventDefault() {} });
const venta = calls.find(c => c.url.endsWith('/ventas'));
assert.equal(venta.options.method, 'POST');
assert.equal(JSON.parse(venta.options.body).ticker, 'AAPL');
console.log('OK: historial local, búsqueda en ambos selectores de compra y envío de venta.');
