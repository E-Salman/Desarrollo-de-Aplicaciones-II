// Prueba de carga de InversorAR con k6. La corre scripts/prueba-carga.ps1, que crea las sesiones QA.
// Cada usuario virtual usa su propia cuenta (el límite de pedidos es por usuario) y navega a ritmo humano:
// dashboard, resumen, posiciones, órdenes, búsqueda en el catálogo, historial de precios y simulación.
// El asistente de IA queda afuera: depende de un servicio externo con cupo.
import http from 'k6/http';
import { check, sleep } from 'k6';
import exec from 'k6/execution';

const BASE = __ENV.BASE || 'http://127.0.0.1:8080/inversorar';
const sesiones = JSON.parse(open(__ENV.SESIONES));
const VUS = sesiones.length;
const BUSQUEDAS = ['btc', 'eth', 'usdt', 'sol', 'bnb', 'ada', 'xrp', 'doge'];

export const options = {
    scenarios: {
        navegacion: {
            executor: 'ramping-vus',
            startVUs: 0,
            stages: [
                { duration: '30s', target: VUS },  // subida
                { duration: '2m', target: VUS },   // carga sostenida
                { duration: '15s', target: 0 },    // bajada
            ],
            gracefulRampDown: '10s',
        },
    },
    thresholds: {
        http_req_duration: ['p(95)<500'],
        http_req_failed: ['rate<0.01'],
        checks: ['rate>0.99'],
    },
    summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

export default function () {
    const sesion = sesiones[(exec.vu.idInTest - 1) % VUS];
    const params = nombre => ({ headers: { Cookie: sesion }, redirects: 0, tags: { name: nombre } });
    const ok = (r, nombre) => check(r, { [`${nombre} 200`]: x => x.status === 200 });

    ok(http.get(`${BASE}/dashboard`, params('dashboard')), 'dashboard');
    ok(http.get(`${BASE}/api/portfolio/resumen`, params('resumen')), 'resumen');
    ok(http.get(`${BASE}/api/portfolio/posiciones`, params('posiciones')), 'posiciones');
    ok(http.get(`${BASE}/api/ordenes?limite=20`, params('ordenes')), 'ordenes');
    sleep(1);
    const q = BUSQUEDAS[Math.floor(Math.random() * BUSQUEDAS.length)];
    const catalogo = http.get(`${BASE}/api/catalogo?q=${q}`, params('catalogo'));
    ok(catalogo, 'catalogo');
    const lista = catalogo.status === 200 ? catalogo.json() : [];
    if (lista.length) ok(http.get(`${BASE}/api/catalogo/${lista[0].id}/precios?limite=30`, params('precios')), 'precios');
    ok(http.get(`${BASE}/api/portfolio/simulacion`, params('simulacion')), 'simulacion');
    sleep(1 + Math.random());
}
