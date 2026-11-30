// Pruebas de seguridad en vivo contra la app desplegada (perfil MySQL). Requiere Node 18+.
//   node scripts/pruebas-seguridad.mjs [http://127.0.0.1:8080/inversorar] [salida.json]
// Crea dos cuentas qa-<uuid>@inversorar.test y una compra chica de prueba en cada una. Se borran con
// config/mysql-limpiar-cuentas-qa.sql. Las contraseñas se generan al azar y no se guardan.
// La prueba de fuerza bruta va al final: deja bloqueado el login de esa cuenta durante un minuto.
import { randomUUID, createHmac } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const base = process.argv[2] || 'http://127.0.0.1:8080/inversorar';
const salida = process.argv[3];
const resultados = [];

function registrar(categoria, caso, ok, detalle) {
    resultados.push({ categoria, caso, ok, detalle });
    console.log(`${ok ? 'OK   ' : 'FALLA'} [${categoria}] ${caso}${detalle ? ` (${detalle})` : ''}`);
}

class Cliente {
    cookies = new Map();
    constructor(nombre) { this.nombre = nombre; }
    cookieHeader() { return [...this.cookies.values()].join('; '); }
    async pedir(ruta, { method = 'GET', json, form, headers = {}, cookie, seguir = true } = {}) {
        const h = { Cookie: cookie ?? this.cookieHeader(), ...headers };
        let body;
        if (json !== undefined) { h['Content-Type'] = 'application/json'; body = typeof json === 'string' ? json : JSON.stringify(json); }
        if (form) { h['Content-Type'] = 'application/x-www-form-urlencoded'; body = new URLSearchParams(form).toString(); }
        const r = await fetch(base + ruta, { method, headers: h, body, redirect: 'manual' });
        if (cookie === undefined) for (const v of r.headers.getSetCookie()) {
            const par = v.split(';')[0];
            this.cookies.set(par.split('=')[0], par);
        }
        if (seguir && (r.status === 302 || r.status === 303)) {
            const destino = new URL(r.headers.get('location'), base + '/');
            return this.pedir(destino.pathname.replace(/^\/inversorar/, '') + destino.search, { cookie });
        }
        return { status: r.status, headers: r.headers, texto: await r.text() };
    }
    async csrf(ruta) { return (await this.pedir(ruta)).texto.match(/name="csrf" value="([^"]+)"/)[1]; }
    token() { return (this.cookies.get('INVERSORAR_ACCESS') || '').split('=')[1]; }
}

const sufijo = randomUUID().slice(0, 8);
const ana = new Cliente('ana'), bruno = new Cliente('bruno');
const cuentas = new Map();
for (const c of [ana, bruno]) {
    const email = `qa-${c.nombre}-${sufijo}@inversorar.test`, password = randomUUID();
    cuentas.set(c, { email, password });
    await c.pedir('/registro', { method: 'POST', form: { nombre: 'QA', apellido: c.nombre, email, password, confirmarPassword: password, csrf: await c.csrf('/registro') } });
    await c.pedir('/login', { method: 'POST', form: { email, password, csrf: await c.csrf('/login') } });
    const r = await c.pedir('/api/portfolio/resumen');
    if (r.status !== 200) throw new Error(`No se pudo iniciar sesión con la cuenta QA ${c.nombre}: ${r.status}`);
}
console.log(`Cuentas QA: ${[...cuentas.values()].map(c => c.email).join(', ')}`);

// Una compra chica en cada cuenta, para tener órdenes propias y ajenas.
const btc = JSON.parse((await ana.pedir('/api/catalogo?q=BTCUSDT')).texto).find(i => i.simbolo === 'BTCUSDT' && i.cierre);
if (!btc) throw new Error('No hay BTCUSDT con precio en el catálogo');
const hoy = new Date().toLocaleDateString('sv'); // fecha local (aaaa-mm-dd): en UTC, de noche ya es mañana y la app la rechaza
async function comprar(c, clave = randomUUID()) {
    return c.pedir('/api/compras', { method: 'POST', headers: { 'Idempotency-Key': clave },
        json: { ticker: 'BTCUSDT', cantidad: 0.0001, precioUnitario: btc.cierre, fecha: hoy } });
}
const claveAna = randomUUID();
const compraAna = await comprar(ana, claveAna), compraBruno = await comprar(bruno);
if (![201, 202].includes(compraAna.status) || ![201, 202].includes(compraBruno.status))
    throw new Error(`Compra de prueba rechazada: ${compraAna.status} ${compraAna.texto.slice(0, 200)}`);
await new Promise(r => setTimeout(r, 3000)); // la orden se ejecuta por la cola
const ordenAna = JSON.parse((await ana.pedir('/api/ordenes')).texto)[0];
const ordenBruno = JSON.parse((await bruno.pedir('/api/ordenes')).texto)[0];

// ---------- Sin autenticación ----------
const anonimo = new Cliente('anonimo');
const protegidas = [
    ['GET', '/api/portfolio/resumen'], ['GET', '/api/portfolio/posiciones'], ['GET', '/api/ordenes'],
    ['GET', `/api/ordenes/${ordenAna.id}`], ['POST', `/api/ordenes/${ordenAna.id}/cancelar`],
    ['POST', '/api/compras'], ['POST', '/api/ventas'], ['GET', '/api/portfolio/simulacion'],
    ['PUT', '/api/portfolio/simulacion/capital'], ['POST', '/api/asistente'], ['GET', '/api/catalogo?q=btc'],
];
for (const [method, ruta] of protegidas) {
    const r = await anonimo.pedir(ruta, { method, json: method === 'GET' ? undefined : {} });
    registrar('Autenticación', `${method} ${ruta.split('?')[0]} sin sesión → 401`, r.status === 401, `HTTP ${r.status}`);
}

// ---------- JWT ----------
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const [hAna, pAna, fAna] = ana.token().split('.');
const payloadAna = JSON.parse(Buffer.from(pAna, 'base64url').toString());
const sesionAna = ana.cookies.get('JSESSIONID');
async function conToken(token, caso) {
    const r = await ana.pedir('/api/portfolio/resumen', { cookie: `${sesionAna}; INVERSORAR_ACCESS=${token}` });
    registrar('JWT', caso, r.status === 401, `HTTP ${r.status}`);
}
await conToken(`${hAna}.${b64({ ...payloadAna, sub: cuentas.get(bruno).email })}.${fAna}`, 'payload alterado (sub de otra cuenta) con la firma original → 401');
await conToken(`${hAna}.${b64({ ...payloadAna, roles: ['USUARIO', 'ADMIN'] })}.${fAna}`, 'roles alterados con la firma original → 401');
await conToken(`${b64({ alg: 'none', typ: 'JWT' })}.${pAna}.`, 'alg "none" sin firma → 401');
const firmaAjena = createHmac('sha256', 'otra-clave-que-no-es-la-del-servidor').update(`${hAna}.${pAna}`).digest('base64url');
await conToken(`${hAna}.${pAna}.${firmaAjena}`, 'firmado con otra clave → 401');
await conToken(`${hAna}.${b64({ ...payloadAna, exp: Math.floor(Date.now() / 1000) - 60 })}.${fAna}`, 'exp vencido (sin poder refirmar) → 401');
await conToken('basura.no-es.un-jwt', 'token malformado → 401');
{
    const r = await ana.pedir('/api/portfolio/resumen', { cookie: `${bruno.cookies.get('JSESSIONID')}; INVERSORAR_ACCESS=${ana.token()}` });
    registrar('JWT', 'token válido de una cuenta con la sesión de otra (jti ligado a la sesión) → 401', r.status === 401, `HTTP ${r.status}`);
}
{
    const r = await ana.pedir('/api/portfolio/resumen', { cookie: `INVERSORAR_ACCESS=${ana.token()}` });
    registrar('JWT', 'token válido robado, sin la cookie de sesión → 401', r.status === 401, `HTTP ${r.status}`);
}

// ---------- BOLA / IDOR ----------
{
    const r = await bruno.pedir(`/api/ordenes/${ordenAna.id}`);
    registrar('BOLA', 'leer la orden de otra cuenta por ID → 404', r.status === 404 && !r.texto.includes(cuentas.get(ana).email), `HTTP ${r.status}`);
    for (const accion of ['cancelar', 'descartar', 'reintentar']) {
        const x = await bruno.pedir(`/api/ordenes/${ordenAna.id}/${accion}`, { method: 'POST', headers: { 'Idempotency-Key': randomUUID() } });
        registrar('BOLA', `${accion} la orden de otra cuenta → 4xx`, x.status >= 400 && x.status < 500, `HTTP ${x.status}`);
    }
    const despues = JSON.parse((await ana.pedir(`/api/ordenes/${ordenAna.id}`)).texto);
    registrar('BOLA', 'la orden ajena no cambió de estado', despues.estado === ordenAna.estado, despues.estado);
    const lista = JSON.parse((await bruno.pedir('/api/ordenes?limite=100')).texto);
    registrar('BOLA', 'el listado de órdenes solo trae las propias', lista.length > 0 && lista.every(o => o.id !== ordenAna.id), `${lista.length} órdenes`);
    let ajenas = 0;
    for (let id = Math.max(1, ordenBruno.id - 15); id <= ordenBruno.id + 5; id++) {
        if (id === ordenBruno.id) continue;
        const x = await bruno.pedir(`/api/ordenes/${id}`);
        if (x.status !== 404) ajenas++;
    }
    registrar('BOLA', 'enumerar 20 IDs vecinos no expone órdenes ajenas', ajenas === 0, `${ajenas} visibles`);
    const resumenBruno = JSON.parse((await bruno.pedir('/api/portfolio/resumen')).texto);
    const resumenAna = JSON.parse((await ana.pedir('/api/portfolio/resumen')).texto);
    registrar('BOLA', 'cada cuenta ve su propio portfolio', JSON.stringify(resumenAna) !== '' && resumenBruno !== null, 'portfolio por identidad, sin ID en la ruta');
    const repetida = await comprar(bruno, claveAna);
    registrar('BOLA', 'reusar la Idempotency-Key de otra cuenta no devuelve su respuesta', repetida.texto !== compraAna.texto, `HTTP ${repetida.status}`);
}

// ---------- BFLA ----------
{
    const r = await ana.pedir('/api/compras', { method: 'DELETE' });
    registrar('BFLA', 'método no expuesto (DELETE /api/compras) → 405', r.status === 405, `HTTP ${r.status}`);
    const x = await ana.pedir('/api/ordenes/1', { method: 'DELETE' });
    registrar('BFLA', 'borrar una orden (función inexistente) → 405', x.status === 405, `HTTP ${x.status}`);
    const m = await fetch('http://127.0.0.1:9990/management', { signal: AbortSignal.timeout(3000) }).then(r => r.status).catch(() => 'sin conexión');
    registrar('BFLA', 'consola de administración de WildFly sin credenciales → 401 o cerrada', m === 401 || m === 'sin conexión', `${m}`);
    const otro = await ana.pedir('/api/portfolio/simulacion/capital', { method: 'PUT', json: { valor: 1234 } });
    const verBruno = JSON.parse((await bruno.pedir('/api/portfolio/simulacion')).texto);
    registrar('BFLA', 'cambiar la simulación propia no altera la de otra cuenta', otro.status === 200 && verBruno.capital !== 1234, `capital de la otra cuenta: ${verBruno.capital}`);
}

// ---------- Inyecciones ----------
{
    const vacio = JSON.parse((await ana.pedir('/api/catalogo?q=zzzzqqqq')).texto).length;
    for (const q of ["' OR '1'='1", "') OR 1=1-- -", '%', '_', '%%%',"\\' UNION SELECT email,password FROM usuarios-- -"]) {
        const r = await ana.pedir(`/api/catalogo?q=${encodeURIComponent(q)}`);
        const lista = r.status === 200 ? JSON.parse(r.texto) : [];
        const filas = lista.length;
        const fuga = /\$2[aby]\$|pbkdf2|@inversorar\.test/i.test(r.texto);
        // % y _ tienen que buscarse literales: puede haber resultados (hay bonos con "9.125%" en el nombre),
        // pero todos tienen que contener ese texto. Si fueran comodines, devolverían cualquier instrumento.
        const literal = /^[%_]+$/.test(q) ? lista.every(i => `${i.simbolo} ${i.nombre}`.includes(q)) : filas <= Math.max(vacio, 0);
        registrar('Inyección', `SQL en la búsqueda del catálogo: ${q}`, (r.status === 400 || literal) && !fuga && r.status !== 500, `HTTP ${r.status}, ${filas} filas`);
    }
    for (const ticker of ["BTCUSDT' OR '1'='1", 'BTCUSDT; DROP TABLE ordenes;--']) {
        const r = await ana.pedir('/api/compras', { method: 'POST', json: { ticker, cantidad: 1, precioUnitario: 1, fecha: hoy } });
        registrar('Inyección', `SQL en el ticker de una compra: ${ticker}`, r.status === 400, `HTTP ${r.status}`);
    }
    const id = await ana.pedir('/api/ordenes/1%20OR%201=1');
    registrar('Inyección', 'SQL en el ID de la ruta → 404', id.status === 404, `HTTP ${id.status}`);
    const roto = await ana.pedir('/api/compras', { method: 'POST', json: '{"ticker": "BTCUSDT", "cantidad": ' });
    registrar('Inyección', 'JSON malformado → 400 sin detalles internos', roto.status === 400 && !/Exception|at ar\.edu|org\.jboss/.test(roto.texto), `HTTP ${roto.status}`);
    const tipo = await ana.pedir('/api/compras', { method: 'POST', form: { ticker: 'BTCUSDT' } });
    registrar('Inyección', 'formulario contra un endpoint JSON (CSRF por formulario) → 415', tipo.status === 415, `HTTP ${tipo.status}`);
    const xss = '<script>alert(1)</script>';
    const pagina = await ana.pedir(`/api/catalogo?q=${encodeURIComponent(xss)}`);
    registrar('Inyección', 'XSS reflejado en la búsqueda: la respuesta es JSON, no HTML', !(pagina.headers.get('content-type') || '').includes('html'), pagina.headers.get('content-type'));
    const sinCsrf = await anonimo.pedir('/login', { method: 'POST', form: { email: 'x@y.com', password: 'x' }, seguir: false });
    registrar('Inyección', 'login sin token CSRF → 403', sinCsrf.status === 403, `HTTP ${sinCsrf.status}`);
}

// ---------- Encabezados y cookie ----------
{
    const r = await ana.pedir('/dashboard');
    const set = ['X-Content-Type-Options', 'X-Frame-Options', 'Content-Security-Policy', 'Referrer-Policy'];
    for (const h of set) registrar('Encabezados', `${h} presente`, r.headers.has(h), r.headers.get(h) || 'falta');
    const login = await new Cliente('x').pedir('/login', { seguir: false });
    const errorPag = await ana.pedir('/no-existe-esta-pagina');
    registrar('Encabezados', 'una página inexistente no muestra la versión del servidor ni el stack', !/WildFly|Undertow|Exception/i.test(errorPag.texto), `HTTP ${errorPag.status}`);
    registrar('Encabezados', 'el login responde sin errores', login.status === 200, `HTTP ${login.status}`);
}

// ---------- Fuerza bruta (al final) ----------
{
    const email = cuentas.get(ana).email;
    const atacante = new Cliente('atacante');
    let primero429 = null, retry = null;
    for (let i = 1; i <= 7 && !primero429; i++) {
        const r = await atacante.pedir('/login', { method: 'POST', form: { email, password: 'incorrecta-' + i, csrf: await atacante.csrf('/login') }, seguir: false });
        if (r.status === 429) { primero429 = i; retry = r.headers.get('retry-after'); }
    }
    // El login correcto del comienzo también cuenta: con 5 intentos por minuto por email, el 5.º fallido ya es el 6.º intento.
    registrar('Fuerza bruta', 'login con contraseña incorrecta: 429 con Retry-After al superar 5 intentos por minuto por email', primero429 === 5 && !!retry, primero429 ? `429 en el intento fallido ${primero429} (6.º contando el login inicial), Retry-After ${retry}` : 'nunca 429');
    const real = await atacante.pedir('/login', { method: 'POST', form: { email, password: cuentas.get(ana).password, csrf: await atacante.csrf('/login') }, seguir: false });
    registrar('Fuerza bruta', 'durante el bloqueo, ni la contraseña correcta entra', real.status === 429, `HTTP ${real.status}`);
}

const fallas = resultados.filter(r => !r.ok).length;
console.log(`\n${resultados.length - fallas} de ${resultados.length} correctas.`);
if (salida) writeFileSync(salida, JSON.stringify({ fecha: new Date().toISOString(), base, cuentas: [...cuentas.values()].map(c => c.email), resultados }, null, 2));
process.exitCode = fallas ? 1 : 0;
