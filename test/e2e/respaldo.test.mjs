// Respaldos: exportar tablas sin secretos, conectar el Apps Script de Drive, respaldo manual y semanal, permisos.
import assert from 'node:assert/strict';
import { imp, montar } from './_db.mjs';

const { q } = await montar();
const app = (await imp('api/app.js')).default;
const cron = (await imp('api/respaldo.js')).default;
const R = await imp('api/_respaldo.js');

async function call(h, { method = 'GET', query = {}, body, token, headers = {} } = {}) {
  const req = { method, query, body, headers: { host: 't', 'x-forwarded-for': '1.1.1.1', ...headers, ...(token ? { authorization: 'Bearer ' + token } : {}) } };
  let status = 200, json; const res = { setHeader() {}, end() {}, status(c) { status = c; return res; }, json(j) { json = j; return res; } };
  await h(req, res); return { status, json };
}
const get = (a, token, query = {}) => call(app, { query: { a, ...query }, token });
const post = (accion, token, b = {}) => call(app, { method: 'POST', body: { accion, ...b }, token });
let n = 0; const ok = m => console.log('  ok', ++n, '-', m);

// Script de Drive simulado
const URL_OK = 'https://script.google.com/macros/s/AKfyc_prueba-123/exec';
let recibido = [], claveScript = null, scriptCaido = false;
globalThis.fetch = async (url, opt) => {
  assert.equal(url, URL_OK);
  const d = JSON.parse(opt.body); recibido.push(d);
  if (scriptCaido) return { status: 500, text: async () => 'error' };
  if (d.clave !== claveScript) return { status: 200, text: async () => JSON.stringify({ ok: false, error: 'clave' }) };
  return { status: 200, text: async () => JSON.stringify(d.prueba ? { ok: true, prueba: true } : { ok: true, url: 'https://docs.google.com/spreadsheets/d/xyz' }) };
};

assert.equal(R.aCSV({ columnas: ['a', 'b'], filas: [['x;y', 'di "hola"'], [1, '']] }), '﻿a;b\r\n"x;y";"di ""hola"""\r\n1;\r\n');
assert.equal(R.celda(new Date(0)), '1970-01-01T00:00:00.000Z'); assert.equal(R.celda({ a: 1 }), '{"a":1}'); assert.equal(R.celda(null), ''); assert.equal(R.celda('=HYPERLINK("x")'), '\'=HYPERLINK("x")'); assert.equal(R.celda('+56911111111'), "'+56911111111"); assert.equal(R.celda(-3), -3);
ok('CSV con ";" y comillas escapadas para Excel en Chile; fechas y objetos como texto; fórmulas neutralizadas');

const S = await post('setup', null, { clave: 'clave-de-prueba', nombre: 'Dueño Uno', correo: 'd@x.cl', password: 'clavelarga1' });
const M = S.json.token;
const t = await post('equipo_crear', M, { nombre: 'Nico Guía', funciones: ['guia'] });
const T = (await post('login', null, { usuario: t.json.usuario, password: t.json.clave })).json.token;

for (const a of ['respaldos', 'exportar']) assert.equal((await get(a, T)).status, 403);
for (const a of ['respaldo_config', 'respaldo_ahora']) assert.equal((await post(a, T)).status, 403);
ok('el trabajador no ve ni exporta respaldos');

const ex = await get('exportar', M);
assert.equal(ex.status, 200);
const cu = ex.json.tablas.cuentas;
assert.ok(cu.columnas.includes('usuario') && !cu.columnas.includes('pass_hash'), 'sin contraseñas');
assert.equal(cu.filas.length, 2);
assert.deepEqual(Object.keys(ex.json.tablas), ['reservas', 'fichas', 'bajadas', 'botes', 'turnos', 'cuentas', 'avisos']);
assert.ok(!JSON.stringify(ex.json).includes('app_secret') && !JSON.stringify(ex.json).includes('scrypt'));
ok('exporta las 7 tablas de operación sin pass_hash, config ni llaves');

let r = await get('respaldos', M);
assert.equal(r.json.configurado, false); assert.equal(r.json.clave, null);
assert.equal((await post('respaldo_ahora', M)).status, 409, 'sin conectar no respalda');
assert.equal((await call(cron)).json.omitido, 'sin configurar');
assert.equal((await post('respaldo_config', M, { url: 'https://evil.example/exec' })).status, 400);
r = await post('respaldo_config', M, { url: '' });
const clave = r.json.clave; assert.ok(clave.length >= 20); assert.equal(r.json.configurado, false);
r = await post('respaldo_config', M, { url: URL_OK });
assert.equal(r.json.clave, clave, 'la clave no cambia al guardar la URL'); assert.equal(r.json.configurado, true);
ok('conectar: genera la clave, solo acepta URLs de script.google.com/.../exec');

claveScript = 'otra';
const mala = await post('respaldo_ahora', M);
assert.equal(mala.status, 502); assert.match(mala.json.error, /clave/);
assert.equal((await get('respaldos', M)).json.ultimo.ok, false);
claveScript = clave;
recibido = [];
assert.equal((await post('respaldo_ahora', M, { prueba: true })).status, 200);
assert.equal(recibido[0].prueba, true); assert.equal(recibido[0].tablas, undefined, 'la prueba no envía datos');
r = await post('respaldo_ahora', M);
assert.equal(r.status, 200); assert.equal(r.json.ultimoOk.ok, true); assert.equal(r.json.ultimoOk.url, 'https://docs.google.com/spreadsheets/d/xyz');
assert.equal(r.json.ultimoOk.filas.cuentas, 2); assert.equal(r.json.ultimoOk.por, 'Dueño Uno');
const env = recibido.at(-1); assert.equal(env.tablas.cuentas.titulo, 'Equipo (sin contraseñas)'); assert.match(env.nombre, /^Respaldo Maipo River \d{4}-\d{2}-\d{2} \(manual\)$/);
ok('clave equivocada queda registrada como falla; la prueba no copia datos; el respaldo manual envía las tablas y guarda el enlace');

recibido = [];
assert.equal((await call(cron)).json.omitido, 'reciente');
assert.equal(recibido.length, 0, 'con un respaldo de menos de 6 días el cron no hace nada');
await q`update config set v = jsonb_set(v::jsonb, '{en}', to_jsonb(${Date.now() - 7 * 864e5}::bigint))::text where k = 'respaldo_ultimo_ok'`;
const c1 = await call(cron);
assert.equal(c1.json.ok, true); assert.equal(recibido.length, 1); assert.match(recibido[0].nombre, /^Respaldo Maipo River \d{4}-\d{2}-\d{2}$/);
process.env.CRON_SECRET = 's3creto';
assert.equal((await call(cron)).status, 401);
assert.equal((await call(cron, { headers: { authorization: 'Bearer s3creto' } })).status, 200);
delete process.env.CRON_SECRET;
await q`update config set v = jsonb_set(v::jsonb, '{en}', to_jsonb(${Date.now() - 7 * 864e5}::bigint))::text where k = 'respaldo_ultimo_ok'`;
scriptCaido = true;
assert.equal((await call(cron)).status, 500);
assert.equal((await get('respaldos', M)).json.ultimo.ok, false, 'la falla queda a la vista en la pantalla');
ok('el respaldo semanal corre solo si pasaron 6 días, respeta CRON_SECRET y registra las fallas');
console.log(`respaldo: ${n} grupos de pruebas OK`);
