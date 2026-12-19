// Caudal del río: lectura desde chilewaterlevels.com (simulada), caché, respaldo cuando la fuente cae,
// corrección manual, umbrales, suspensión de la jornada y permisos. Corre los handlers reales sobre PGlite.
import assert from 'node:assert/strict';
import { imp, montar } from './_db.mjs';

const { q } = await montar();
const app = (await imp('api/app.js')).default;
const C = await imp('api/_caudal.js');

// Respuesta con la misma forma que https://chilewaterlevels.com/maipo/api/data
const ahoraS = Math.floor(Date.now() / 1000);
const serie = (base, paso) => Array.from({ length: 30 }, (_, i) => [ahoraS - (29 - i) * 3600, base + i * paso]);
const fuente = flujoIngenio => ({
  generatedAt: Date.now(),
  stations: {
    '05704016-5': { current: { flow: flujoIngenio, t: ahoraS - 600, dgaStatus: 'Transmitiendo' }, history: { points: serie(150, 2), thresholds: { blue: null, yellow: null, red: null } } },
    '05710001-K': { current: { flow: 315.6, t: ahoraS - 900, dgaStatus: 'Transmitiendo' }, history: { points: serie(300, 0.1), thresholds: { blue: 422.3, yellow: 675.9, red: 838.2 } } }
  },
  wx: { points: { ingenio: { t: [ahoraS - 1800, ahoraS + 1800], temp: [22.4, 21], code: [1, 2], precip: [0, 0], daily: { t: [ahoraS - 36000, ahoraS + 50000], tmin: [15.4, 13], tmax: [22.8, 20] } } } }
});
let llamadas = 0, caida = false, valor = 210.7;
globalThis.fetch = async url => {
  assert.equal(url, C.FUENTE_URL);
  llamadas++;
  if (caida) throw new Error('sin red');
  return { ok: true, status: 200, json: async () => fuente(valor) };
};

async function call({ method = 'GET', query = {}, body, token }) {
  const req = { method, query, body, headers: { host: 't', 'x-forwarded-for': '1.1.1.1', ...(token ? { authorization: 'Bearer ' + token } : {}) } };
  let status = 200, json; const res = { setHeader() {}, end() {}, status(c) { status = c; return res; }, json(j) { json = j; return res; } };
  await app(req, res); return { status, json };
}
const get = (a, token, query = {}) => call({ query: { a, ...query }, token });
const post = (accion, token, b = {}) => call({ method: 'POST', body: { accion, ...b }, token });
let n = 0; const ok = m => console.log('  ok', ++n, '-', m);

// Funciones puras
assert.equal(C.tendencia([[0, 100], [3 * 3600, 100]], 3 * 3600, 120), 'sube');
assert.equal(C.tendencia([[0, 100]], 3 * 3600, 98), 'estable');
assert.equal(C.tendencia([[0, 100]], 3 * 3600, 80), 'baja');
assert.equal(C.nivel(200, null), null, 'sin umbrales no se inventa un nivel');
const u = { alto: 250, critico: 320 };
assert.deepEqual([30, 249, 250, 320, 321].map(v => C.nivel(v, u)), ['bajo', 'bajo', 'alto', 'alto', 'critico'], 'tres niveles: bajo, alto, crítico');
const base = C.umbralesDe(null);
assert.deepEqual([base.alto, base.critico, base.estacion], [120, 280, 'ingenio'], 'sin umbrales guardados: alto desde 120, crítico sobre 280');
assert.deepEqual([119, 120, 280, 281].map(v => C.nivel(v, base)), ['bajo', 'alto', 'alto', 'critico']);
assert.equal(C.umbralesDe({ bajo: 40, alto: 300, critico: 400 }).alto, 120, 'los umbrales del esquema antiguo (4 niveles) se reemplazan');
assert.throws(() => C.resumir({}), /sin estaciones/);
ok('tendencia, nivel y validación de la respuesta');

// Cuentas
const S = await post('setup', null, { clave: 'clave-de-prueba', nombre: 'Dueño Uno', correo: 'd@x.cl', password: 'clavelarga1' });
const M = S.json.token;
const t = await post('equipo_crear', M, { nombre: 'Nico Guía', funciones: ['guia'] });
const T = (await post('login', null, { usuario: t.json.usuario, password: t.json.clave })).json.token;

assert.equal((await get('caudal')).status, 401, 'requiere sesión');
const r1 = await get('caudal', T);
assert.equal(r1.status, 200);
const f = r1.json.fuente;
assert.equal(f.estaciones.ingenio.caudal, 210.7);
assert.equal(f.estaciones.manzano.caudal, 315.6);
assert.equal(f.estaciones.manzano.alertaDGA.azul, 422.3);
assert.ok(f.estaciones.ingenio.serie.length >= 24 && f.estaciones.ingenio.serie.length <= 26, 'serie de ~24 h');
assert.equal(f.clima.temp, 22.4); assert.equal(f.clima.texto, 'Mayormente despejado'); assert.equal(f.clima.max, 22.8);
assert.equal(r1.json.nivel, 'alto', '210,7 m³/s con los umbrales de la empresa'); assert.equal(r1.json.web, 'https://chilewaterlevels.com/maipo/');
ok('el trabajador lee el caudal de El Ingenio y El Manzano, la curva de 24 h y el clima de San Alfonso');

const antes = llamadas;
await get('caudal', T); await get('caudal', M);
assert.equal(llamadas, antes, 'dentro de 5 min se usa la caché');
valor = 230; await get('caudal', M, { forzar: '1' });
assert.equal(llamadas, antes + 1);
assert.equal((await get('caudal', T)).json.fuente.estaciones.ingenio.caudal, 230);
ok('caché de 5 minutos; "Actualizar" fuerza una lectura nueva');

caida = true; C._reiniciarCache();
const r2 = await get('caudal', T);
assert.equal(r2.status, 200); assert.equal(r2.json.fuente.viejo, true); assert.equal(r2.json.fuente.estaciones.ingenio.caudal, 230);
caida = false; C._reiniciarCache();
ok('si la fuente cae, se muestra la última lectura guardada en la base, marcada como vieja');

assert.equal((await post('caudal_config', T, { umbrales: u })).status, 403);
assert.equal((await post('jornada', T, { suspender: true })).status, 403);
assert.equal((await post('caudal_config', M, { umbrales: { alto: 300, critico: 200 } })).status, 400);
let r = await post('caudal_config', M, { umbrales: { ...u, estacion: 'ingenio' } });
assert.equal(r.status, 200); assert.equal(r.json.nivel, 'bajo'); assert.equal(r.json.umbrales.alto, 250); assert.equal(r.json.umbrales.bajo, undefined);
r = await post('caudal_config', M, { ajuste: { valor: '330', nota: 'regla San Alfonso' } });
assert.equal(r.json.ajuste.valor, 330); assert.equal(r.json.nivel, 'critico');
assert.equal((await get('caudal', T)).json.nivel, 'critico', 'el trabajador ve el mismo nivel');
r = await post('caudal_config', M, { ajuste: null });
assert.equal(r.json.ajuste, null); assert.equal(r.json.nivel, 'bajo');
assert.equal((await post('caudal_config', M, { ajuste: { valor: 'abc' } })).status, 400);
ok('solo el admin define umbrales y corrige el caudal; el nivel usa la corrección del día y vuelve al dato DGA al quitarla');

await q`delete from avisos`;
r = await post('jornada', M, { suspender: true, motivo: 'Crecida' });
assert.equal(r.json.jornada.suspendida, true); assert.equal(r.json.jornada.motivo, 'Crecida');
const av = await q`select cuenta_id, titulo from avisos`;
assert.equal(av.length, 1, 'avisa a todos menos a quien suspende'); assert.match(av[0].titulo, /suspendida/);
assert.equal((await get('caudal', T)).json.jornada.suspendida, true);
await post('jornada', M, { suspender: true, motivo: 'Crecida' });
assert.equal((await q`select count(*)::int as n from avisos`)[0].n, 1, 'no repite el aviso');
r = await post('jornada', M, { suspender: false });
assert.equal(r.json.jornada, null);
assert.equal((await q`select count(*)::int as n from avisos where titulo like 'Jornada reanudada'`)[0].n, 1);
await q`insert into config (k, v) values ('jornada', ${JSON.stringify({ fecha: '2020-01-01', suspendida: true, por: 'x', en: 0 })}) on conflict (k) do update set v = excluded.v`;
assert.equal((await get('caudal', T)).json.jornada, null, 'una suspensión de otro día no aplica hoy');
ok('suspender y reanudar la jornada avisa al equipo una sola vez y vale solo para el día');

// ---- Estado público para el sitio web (sin sesión)
let w = await get('rio');
assert.equal(w.status, 200, 'público: no pide sesión');
assert.equal(w.json.nivel, 'bajo'); assert.equal(w.json.estado, 'habilitado'); assert.equal(w.json.motivo, null);
assert.equal(w.json.estaciones.ingenio.caudal, 230); assert.ok(w.json.estaciones.ingenio.serie.length > 20);
assert.deepEqual(w.json.umbrales, { alto: 250, critico: 320 });
assert.equal(w.json.estaciones.ingenio.alertaDGA, undefined, 'solo lo que muestra el sitio');
assert.deepEqual(Object.keys(w.json.estaciones), ['ingenio'], 'el sitio muestra solo El Ingenio');
await post('caudal_config', M, { ajuste: { valor: 20, nota: 'nota interna' } });
w = await get('rio');
assert.deepEqual([w.json.nivel, w.json.estado, w.json.valor, w.json.ajustado], ['bajo', 'habilitado', 20, true]);
assert.ok(!JSON.stringify(w.json).includes('nota interna') && !JSON.stringify(w.json).includes('Dueño'), 'no expone notas ni quién corrigió');
await post('caudal_config', M, { ajuste: { valor: 260 } });
assert.deepEqual([(await get('rio')).json.nivel, (await get('rio')).json.estado], ['alto', 'habilitado']);
await post('caudal_config', M, { ajuste: { valor: 321 } });
w = await get('rio');
assert.deepEqual([w.json.nivel, w.json.estado, w.json.motivo], ['critico', 'suspendido', 'critico']);
await post('caudal_config', M, { ajuste: null });
await post('jornada', M, { suspender: true, motivo: 'Crecida' });
w = await get('rio');
assert.deepEqual([w.json.nivel, w.json.estado, w.json.motivo], ['bajo', 'suspendido', 'jornada'], 'la suspensión del admin también apaga el sitio');
assert.ok(!JSON.stringify(w.json).includes('Crecida'), 'el motivo interno no se publica');
await post('jornada', M, { suspender: false });
await post('caudal_config', M, { umbrales: null });
w = await get('rio');
assert.deepEqual([w.json.nivel, w.json.estado, w.json.umbrales], ['alto', 'habilitado', { alto: 120, critico: 280 }], 'sin umbrales guardados rigen 120 / 280');
ok('el sitio lee el río sin sesión: habilitado con nivel bajo o alto; suspendido con crítico o jornada suspendida; sin datos internos');
console.log(`caudal: ${n} grupos de pruebas OK`);
