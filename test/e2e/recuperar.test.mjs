// Recuperar contraseña por correo: respuesta que no revela cuentas, enlace de un solo uso que vence, límites y sesión nueva.
import assert from 'node:assert/strict';
import { imp, montar } from './_db.mjs';

const { q } = await montar();
const app = (await imp('api/app.js')).default;
const { hashToken, nuevoToken } = await imp('api/_auth.js');

async function call(body, ip = '1.1.1.1', token) {
  const req = { method: 'POST', query: {}, body, headers: { host: 't.local', 'x-forwarded-for': ip, ...(token ? { authorization: 'Bearer ' + token } : {}) } };
  let status = 200, json; const res = { setHeader() {}, end() {}, status(c) { status = c; return res; }, json(j) { json = j; return res; } };
  await app(req, res); return { status, json };
}
const post = (accion, b = {}, ip, token) => call({ accion, ...b }, ip, token);
let n = 0; const ok = m => console.log('  ok', ++n, '-', m);

const S = await post('setup', { clave: 'clave-de-prueba', nombre: 'Dueño Uno', correo: 'Duenio@X.cl', password: 'clavelarga1' });
const M = S.json.token;
const t = await post('equipo_crear', { nombre: 'Sin Correo', funciones: ['guia'] }, '1.1.1.1', M);

const a = await post('recuperar', { dato: 'dueno.uno.admin' });
const b = await post('recuperar', { dato: 'nadie@x.cl' }, '2.2.2.2');
const c = await post('recuperar', { dato: t.json.usuario }, '3.3.3.3');
assert.equal(a.status, 200); assert.deepEqual(a.json, b.json); assert.deepEqual(a.json, c.json);
assert.equal((await q`select count(*)::int as n from recuperaciones`)[0].n, 1, 'solo la cuenta con correo recibe enlace');
await post('recuperar', { dato: 'duenio@x.cl' }, '4.4.4.4');
assert.equal((await q`select count(*)::int as n from recuperaciones`)[0].n, 2, 'también por correo, sin importar mayúsculas');
assert.equal((await post('recuperar', { dato: 'x' })).status, 400);
ok('responde igual exista o no la cuenta; solo crea enlaces para cuentas con correo');

for (let i = 0; i < 7; i++) await post('recuperar', { dato: 'dueno.uno.admin' }, '5.5.5.' + i);
assert.equal((await post('recuperar', { dato: 'dueno.uno.admin' }, '6.6.6.6')).status, 429);
ok('máximo 8 pedidos por usuario cada 10 minutos');

const [cuenta] = await q`select id from cuentas where usuario = 'dueno.uno.admin'`;
const tk = nuevoToken(), viejo = nuevoToken();
await q`insert into recuperaciones (cuenta_id, token_hash, vence) values (${cuenta.id}, ${hashToken(tk)}, now() + interval '1 hour'), (${cuenta.id}, ${hashToken(viejo)}, now() - interval '1 minute')`;
assert.equal((await post('restablecer', { token: viejo, password: 'nuevaclave1' })).status, 400, 'vencido');
assert.equal((await post('restablecer', { token: tk, password: 'corta' })).status, 400);
assert.equal((await post('restablecer', { token: 'inventado-xxxxxxxxxxxxxxxx', password: 'nuevaclave1' })).status, 400);
const r = await post('restablecer', { token: tk, password: 'nuevaclave1' });
assert.equal(r.status, 200); assert.equal(r.json.cuenta.usuario, 'dueno.uno.admin'); assert.ok(r.json.token.startsWith('mra1.'));
assert.equal((await post('restablecer', { token: tk, password: 'otraclave22' })).status, 400, 'un solo uso');
assert.equal((await q`select count(*)::int as n from recuperaciones where cuenta_id = ${cuenta.id} and usado is null and vence > now()`)[0].n, 0, 'los demás enlaces de la cuenta dejan de valer');
assert.equal((await post('login', { usuario: 'dueno.uno.admin', password: 'clavelarga1' }, '7.7.7.7')).status, 401, 'la clave vieja ya no sirve');
assert.equal((await post('login', { usuario: 'dueno.uno.admin', password: 'nuevaclave1' }, '7.7.7.7')).status, 200);
assert.equal((await call({ accion: 'leido', todos: true }, '1.1.1.1', M)).status, 401, 'la sesión anterior queda cerrada');
ok('el enlace cambia la clave una sola vez, vence, invalida los demás enlaces y cierra las sesiones anteriores');

for (let i = 0; i < 8; i++) await post('restablecer', { token: 'inventado-' + i + 'xxxxxxxxxxxxxxx', password: 'nuevaclave1' }, '9.9.9.9');
assert.equal((await post('restablecer', { token: 'inventado-zzzzzzzzzzzzzzzz', password: 'nuevaclave1' }, '9.9.9.9')).status, 429);
assert.equal((await post('restablecer', { token: 'inventado-zzzzzzzzzzzzzzzz', password: 'nuevaclave1' }, '8.8.8.8')).status, 400, 'el bloqueo es por IP, no para todos');
ok('probar enlaces al azar se bloquea por IP');
console.log(`recuperar: ${n} grupos de pruebas OK`);
