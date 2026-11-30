// Registra una cuenta QA nueva (qa-<nombre>-<uuid>@inversorar.test), inicia sesión e imprime el encabezado
// Cookie de esa sesión. Lo usan el escaneo ZAP y la prueba de carga. Requiere Node 18+.
//   node scripts/sesion-qa.mjs [http://127.0.0.1:8080/inversorar] [nombre]
// La contraseña se genera al azar y no se guarda. Las cuentas se borran con config/mysql-limpiar-cuentas-qa.sql.
import { randomUUID } from 'node:crypto';

const base = process.argv[2] || 'http://127.0.0.1:8080/inversorar';
const nombre = (process.argv[3] || 'sesion').replace(/[^a-z0-9]/gi, '').toLowerCase();
const cookies = new Map();

async function pedir(ruta, { method = 'GET', form } = {}) {
    const r = await fetch(base + ruta, { method, redirect: 'manual',
        headers: { Cookie: [...cookies.values()].join('; '), ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
        body: form ? new URLSearchParams(form).toString() : undefined });
    for (const v of r.headers.getSetCookie()) { const par = v.split(';')[0]; cookies.set(par.split('=')[0], par); }
    return { status: r.status, texto: await r.text() };
}
const csrf = async ruta => (await pedir(ruta)).texto.match(/name="csrf" value="([^"]+)"/)[1];

const email = `qa-${nombre}-${randomUUID().slice(0, 8)}@inversorar.test`, password = randomUUID();
await pedir('/registro', { method: 'POST', form: { nombre: 'QA', apellido: nombre, email, password, confirmarPassword: password, csrf: await csrf('/registro') } });
await pedir('/login', { method: 'POST', form: { email, password, csrf: await csrf('/login') } });
if ((await pedir('/api/portfolio/resumen')).status !== 200) { console.error('No se pudo iniciar sesión con la cuenta QA'); process.exit(1); }
console.error(`Sesión QA: ${email}`);
console.log([...cookies.values()].join('; '));
