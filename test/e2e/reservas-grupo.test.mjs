// Reserva de grupo cargada a mano desde la app: grupo, monto calculado, link de fichas con el grupo,
// fichas que heredan el grupo, progreso de fichas y "Enviar QR" (validaciones y permisos).
import assert from 'node:assert/strict';
import { imp, montar } from './_db.mjs';

const { q } = await montar();
const app = (await imp('api/app.js')).default;
const reservas = (await imp('api/reservas.js')).default;
const ficha = (await imp('api/ficha.js')).default;

async function call(h, { method = 'GET', query = {}, body, token } = {}) {
  const req = { method, query, body, headers: { host: 'maipo.test', 'x-forwarded-for': '1.1.1.1', 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) } };
  let status = 200, json; const res = { setHeader() {}, end() {}, status(c) { status = c; return res; }, json(j) { json = j; return res; } };
  await h(req, res); return { status, json };
}
const post = (accion, token, b = {}) => call(app, { method: 'POST', body: { accion, ...b }, token });
let n = 0; const ok = m => console.log('  ok', ++n, '-', m);

const M = (await post('setup', null, { clave: 'clave-de-prueba', nombre: 'Dueño Uno', correo: 'd@x.cl', password: 'clavelarga1' })).json.token;
const t = await post('equipo_crear', M, { nombre: 'Nico Guía', funciones: ['guia'] });
const T = (await post('login', null, { usuario: t.json.usuario, password: t.json.clave })).json.token;
const manana = new Date(Date.now() + 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
const datos = { nombre: 'Carlos Muñoz', grupo: '  Panadería   Carlitos ', telefono: '+56 9 1111 2222', correo: 'carlos@x.cl', fecha: manana, horario: '11:00', personas: 8,
  plan: 'Sección Extrema (San Alfonso – Melocotón, incluye salto al agua) $35.000 CLP p/p' };

const rt = await call(reservas, { method: 'POST', body: datos, token: T });
if (rt.status === 201) { const [x] = await q`select origen, estado from reservas where id = ${rt.json.id}`; assert.deepEqual([x.origen, x.estado], ['web', 'nueva'], 'un trabajador no crea reservas manuales confirmadas'); await q`delete from reservas where id = ${rt.json.id}`; }
const r = await call(reservas, { method: 'POST', body: datos, token: M });
assert.equal(r.status, 201);
assert.match(r.json.fichaUrl, /\/fichapasajero\?r=[\w-]+&grupo=Panader%C3%ADa%20Carlitos$/);
const [rv] = await q`select * from reservas where id = ${r.json.id}`;
assert.deepEqual([rv.grupo, rv.monto, rv.tramo, rv.estado, rv.origen], ['Panadería Carlitos', 280000, 'San Alfonso — Melocotón', 'confirmada', 'manual']);
ok('reserva de grupo: queda confirmada y manual, con el grupo limpio, tramo y monto calculados (8 × $35.000)');

const r2 = await call(reservas, { method: 'POST', body: { ...datos, grupo: '', monto: '$250.000', correo: '' }, token: M });
const [rv2] = await q`select grupo, monto from reservas where id = ${r2.json.id}`;
assert.deepEqual([rv2.grupo, rv2.monto], [null, 250000]); assert.ok(!r2.json.fichaUrl.includes('grupo='));
ok('sin grupo y con monto escrito a mano');

const f = { r: rv.token, nombre: 'Ana Pérez', documento: '12.345.678-5', nacimiento: '1990-01-01', telefono: '+56 9 1234 5678', correo: 'ana@x.cl', emergencia: 'Marta 999', consentimiento: true, firma: 'Ana Pérez', idiomaFicha: 'ES' };
assert.equal((await call(ficha, { method: 'POST', body: f })).status, 201);
assert.equal((await call(ficha, { method: 'POST', body: { ...f, nombre: 'Beto Soto', firma: 'Beto Soto', grupo: 'Otro nombre' } })).status, 201);
const fs = await q`select nombre, grupo from fichas where reserva_id = ${rv.id} order by id`;
assert.deepEqual(fs.map(x => x.grupo), ['Panadería Carlitos', 'Otro nombre'], 'hereda el grupo de la reserva si no escribe otro');
const lista = (await call(reservas, { token: M })).json.reservas.find(x => x.id === rv.id);
assert.deepEqual([lista.fichas, lista.personas, lista.grupo, lista.qr_enviado_en], [2, 8, 'Panadería Carlitos', null]);
ok('las fichas que llegan por el link heredan el grupo; la lista trae el progreso (2 de 8)');

assert.equal((await post('reserva_qr', T, { id: rv.id })).status, 403);
assert.equal((await post('reserva_qr', M, { id: 99999 })).status, 404);
assert.equal((await post('reserva_qr', M, { id: r2.json.id })).status, 409, 'sin correo no se puede');
const sinSmtp = await post('reserva_qr', M, { id: rv.id });
assert.equal(sinSmtp.status, 502, 'si el correo no sale, lo dice y no marca enviado');
assert.equal((await q`select qr_enviado_en from reservas where id = ${rv.id}`)[0].qr_enviado_en, null);
const { default: QR } = await import('qrcode');
const png = await QR.toBuffer('https://x', { type: 'png', width: 120 });
assert.equal(png.slice(1, 4).toString(), 'PNG');
ok('Enviar QR: solo admin, necesita correo válido, no marca enviado si falla; el QR se genera como PNG');
console.log(`reservas de grupo: ${n} grupos de pruebas OK`);
