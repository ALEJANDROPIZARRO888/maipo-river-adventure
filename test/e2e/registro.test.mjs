// Autoregistro del trabajador: validaciones, cuenta pendiente, correo, aviso al admin, aprobar con funciones y rechazar.
import assert from 'node:assert/strict';
import { imp, montar } from './_db.mjs';

const { q } = await montar();
const app = (await imp('api/app.js')).default;
async function call(body, ip = '1.1.1.1', token, query = {}, method = 'POST') {
  const req = { method, query, body, headers: { host: 't.local', 'x-forwarded-for': ip, ...(token ? { authorization: 'Bearer ' + token } : {}) } };
  let status = 200, json; const res = { setHeader() {}, end() {}, status(c) { status = c; return res; }, json(j) { json = j; return res; } };
  await app(req, res); return { status, json };
}
const post = (accion, b = {}, token, ip) => call({ accion, ...b }, ip, token);
const get = (a, token) => call(undefined, '1.1.1.1', token, { a }, 'GET');
let n = 0; const ok = m => console.log('  ok', ++n, '-', m);

const M = (await post('setup', { clave: 'clave-de-prueba', nombre: 'Dueño Uno', correo: 'd@x.cl', password: 'clavelarga1' })).json.token;
const base = { nombre: 'Nico Aravena', telefono: '+56 9 1111 2222', correo: 'Nico@X.cl', usuario: 'nico.aravena', password: 'miclave123' };

for (const [cambio, motivo] of [[{ nombre: 'Nico' }, /apellido/], [{ telefono: '123' }, /teléfono/], [{ correo: 'malo' }, /correo/],
  [{ usuario: 'a b' }, /usuario/], [{ usuario: 'jefe.admin' }, /reservado/], [{ password: 'corta' }, /8/]]) {
  const r = await post('registro', { ...base, ...cambio }, null, '2.2.2.2');
  assert.equal(r.status, 400); assert.match(r.json.error, motivo);
}
ok('valida nombre y apellido, teléfono, correo, usuario (sin espacios ni .admin) y contraseña');

const r = await post('registro', { ...base, funciones: ['guia', 'piloto'] });
assert.equal(r.status, 200); assert.equal(r.json.usuario, 'nico.aravena'); assert.equal(r.json.correo, 'nico@x.cl');
const [c] = await q`select * from cuentas where usuario = 'nico.aravena'`;
assert.equal(c.tipo, 'trabajador'); assert.equal(c.activa, false); assert.equal(c.pendiente, true); assert.deepEqual(c.funciones, ['guia']);
assert.equal((await q`select count(*)::int as n from avisos where tipo = 'registro'`)[0].n, 1, 'aviso a los admins');
assert.equal((await post('registro', { ...base, correo: 'otro@x.cl' })).status, 409, 'usuario repetido');
assert.equal((await post('registro', { ...base, usuario: 'nico2' })).status, 409, 'correo repetido');
ok('crea la cuenta inactiva y pendiente, guarda solo funciones válidas y avisa a los admins');

let L = await post('login', { usuario: 'nico.aravena', password: 'miclave123' });
assert.equal(L.status, 403); assert.match(L.json.error, /pendiente/);
assert.equal((await post('login', { usuario: 'nico.aravena', password: 'mala1234' })).status, 401, 'con clave mala no revela que está pendiente');
ok('mientras está pendiente no entra, y solo quien sabe la clave ve el motivo');

const eq = (await get('equipo', M)).json.equipo.find(x => x.usuario === 'nico.aravena');
assert.equal(eq.pendiente, true);
const T = (await post('equipo_crear', { nombre: 'Trab Uno', funciones: ['guia'] }, M));
const Ttk = (await post('login', { usuario: T.json.usuario, password: T.json.clave })).json.token;
assert.equal((await post('equipo_aprobar', { id: c.id, aprobar: true }, Ttk)).status, 403, 'un trabajador no aprueba');
assert.equal((await post('equipo_editar', { id: c.id, activa: true }, M)).status, 409, 'no se activa por la puerta de atrás');
assert.equal((await post('equipo_aprobar', { id: c.id, aprobar: true, funciones: [] }, M)).status, 400);
assert.equal((await post('equipo_aprobar', { id: c.id, aprobar: true, funciones: ['guia', 'conductor'] }, M)).status, 200);
const [c2] = await q`select activa, pendiente, funciones from cuentas where id = ${c.id}`;
assert.deepEqual([c2.activa, c2.pendiente, c2.funciones], [true, false, ['guia', 'conductor']]);
L = await post('login', { usuario: 'nico.aravena', password: 'miclave123' });
assert.equal(L.status, 200);
assert.equal((await post('equipo_aprobar', { id: c.id, aprobar: true, funciones: ['guia'] }, M)).status, 404, 'ya revisada');
ok('el admin elige funciones y aprueba; recién ahí entra con su usuario y clave');

await post('registro', { ...base, usuario: 'spam.uno', correo: 's@x.cl' }, null, '3.3.3.3');
const [s] = await q`select id from cuentas where usuario = 'spam.uno'`;
assert.equal((await post('equipo_aprobar', { id: s.id, aprobar: false }, M)).status, 200);
assert.equal((await q`select count(*)::int as n from cuentas where usuario = 'spam.uno'`)[0].n, 0);
ok('rechazar borra la solicitud');

for (let i = 0; i < 8; i++) await post('registro', { ...base, usuario: 'x' + i + 'yy', correo: `x${i}@x.cl` }, null, '4.4.4.4');
assert.equal((await post('registro', { ...base, usuario: 'zzz9', correo: 'z@x.cl' }, null, '4.4.4.4')).status, 429);
ok('máximo de registros por IP cada 10 minutos');
console.log(`registro: ${n} grupos de pruebas OK`);
