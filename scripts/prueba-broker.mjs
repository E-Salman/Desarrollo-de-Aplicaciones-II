// Prueba de que una orden no se pierde si se apaga el broker (WildFly + Artemis). Requiere Node 18+.
// La orquesta scripts/prueba-broker.ps1:
//   node scripts/prueba-broker.mjs crear  <base> <archivo-estado>  → cuenta QA + compra; guarda credenciales y el id de la orden
//   node scripts/prueba-broker.mjs estado <base> <archivo-estado>  → vuelve a iniciar sesión e imprime el estado de la orden
// La cuenta qa-broker-...@inversorar.test se borra con config/mysql-limpiar-cuentas-qa.sql.
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const [accion, base = 'http://127.0.0.1:8080/inversorar', archivo] = process.argv.slice(2);
const cookies = new Map();
async function pedir(ruta, { method = 'GET', form, json } = {}) {
    const headers = { Cookie: [...cookies.values()].join('; ') };
    let body;
    if (form) { headers['Content-Type'] = 'application/x-www-form-urlencoded'; body = new URLSearchParams(form).toString(); }
    if (json) { headers['Content-Type'] = 'application/json'; headers['Idempotency-Key'] = randomUUID(); body = JSON.stringify(json); }
    const r = await fetch(base + ruta, { method, headers, body, redirect: 'manual' });
    for (const v of r.headers.getSetCookie()) { const par = v.split(';')[0]; cookies.set(par.split('=')[0], par); }
    return { status: r.status, texto: await r.text() };
}
const csrf = async ruta => (await pedir(ruta)).texto.match(/name="csrf" value="([^"]+)"/)[1];
async function entrar(email, password) {
    await pedir('/login', { method: 'POST', form: { email, password, csrf: await csrf('/login') } });
    if ((await pedir('/api/portfolio/resumen')).status !== 200) throw new Error('No se pudo iniciar sesión');
}

if (accion === 'crear') {
    const email = `qa-broker-${randomUUID().slice(0, 8)}@inversorar.test`, password = randomUUID();
    await pedir('/registro', { method: 'POST', form: { nombre: 'QA', apellido: 'Broker', email, password, confirmarPassword: password, csrf: await csrf('/registro') } });
    await entrar(email, password);
    const btc = JSON.parse((await pedir('/api/catalogo?q=BTCUSDT')).texto).find(i => i.simbolo === 'BTCUSDT');
    const r = await pedir('/api/compras', { method: 'POST', json: { ticker: 'BTCUSDT', cantidad: 0.0001, precioUnitario: btc.cierre, fecha: new Date().toLocaleDateString('sv') } }); // fecha local: en UTC, de noche ya es mañana
    if (r.status !== 202) throw new Error(`La compra no quedó en la cola: HTTP ${r.status} ${r.texto.slice(0, 200)}`);
    const orden = JSON.parse(r.texto);
    writeFileSync(archivo, JSON.stringify({ email, password, orden: orden.id }));
    console.log(`orden ${orden.id} ${orden.estado}`);
} else if (accion === 'estado') {
    const { email, password, orden } = JSON.parse(readFileSync(archivo, 'utf8'));
    await entrar(email, password);
    const o = JSON.parse((await pedir(`/api/ordenes/${orden}`)).texto);
    console.log(`orden ${o.id} ${o.estado}${o.motivo ? ' (' + o.motivo + ')' : ''}`);
} else {
    console.error('Uso: node scripts/prueba-broker.mjs crear|estado <base> <archivo-estado>');
    process.exit(2);
}
