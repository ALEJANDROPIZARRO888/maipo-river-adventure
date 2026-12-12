// Perfil Recepcionista: un trabajador con permisos de oficina ('reservas', 'balsas', 'fotos') reserva pasajeros,
// los reparte en las balsas y sube las fotos que tomó el chofer. No toca personal, tarifas, pagos, equipo ni datos sensibles.
import assert from 'node:assert/strict';
import { imp, montar } from './_db.mjs';

const { q } = await montar();
const H = { app: (await imp('api/app.js')).default, reservas: (await imp('api/reservas.js')).default, ficha: (await imp('api/ficha.js')).default, bajadas: (await imp('api/bajadas.js')).default };
async function call(h, { method = 'GET', query = {}, body, token, ip = '1.1.1.' + Math.floor(Math.random() * 200) } = {}) {
  const req = { method, query, body, headers: { host: 'test.local', 'x-forwarded-for': ip, ...(token ? { authorization: 'Bearer ' + token } : {}) } };
  let status = 200, json; const res = { setHeader() {}, end() {}, status(c) { status = c; return res; }, json(j) { json = j; return res; } };
  await h(req, res); return { status, json };
}
const get = (a, token, query = {}) => call(H.app, { query: { a, ...query }, token });
const post = (accion, token, body = {}) => call(H.app, { method: 'POST', body: { accion, ...body }, token });
const login = async r => (await post('login', null, { usuario: r.json.usuario, password: r.json.clave })).json.token;
let n = 0; const ok = m => console.log('  ok', ++n, '-', m);

const M = (await post('setup', null, { clave: 'clave-de-prueba', nombre: 'Dueño Uno', correo: 'd@x.cl', password: 'clavelarga1' })).json.token;
const TODOS = ['reservas', 'balsas', 'fotos'];

// ---- Alta
assert.equal((await post('equipo_crear', M, { nombre: 'Sin Nada', funciones: [] })).status, 400, 'sin función ni perfil no se crea');
assert.equal((await post('equipo_crear', M, { nombre: 'Mal Permiso', funciones: [], permisos: ['pagos'] })).status, 400);
const rc = await post('equipo_crear', M, { nombre: 'Rocío Recepción', funciones: [], permisos: TODOS });
assert.equal(rc.status, 200);
const R = await login(rc);
const yo = (await get('yo', R)).json.cuenta;
assert.deepEqual([yo.tipo, yo.funciones, yo.permisos], ['trabajador', [], TODOS]);
const gc = await post('equipo_crear', M, { nombre: 'Gonzalo Guía', funciones: ['guia'] });
const G = await login(gc);
const cc = await post('equipo_crear', M, { nombre: 'Carla Chofer', funciones: ['conductor'] });
ok('Recepcionista se crea sin función de río; sin función ni perfil, o con un permiso inventado, se rechaza');

// ---- Reservas
const manana = new Date(Date.now() + 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
const datos = { nombre: 'Carlos Muñoz', grupo: 'Panadería', telefono: '+56 9 1111 2222', correo: 'carlos@x.cl', fecha: manana, horario: '11:00', personas: 4,
  plan: 'Sección Extrema (San Alfonso – Melocotón, incluye salto al agua) $35.000 CLP p/p' };
assert.equal((await call(H.reservas, { token: G })).status, 401, 'un guía no ve las reservas');
const rr = await call(H.reservas, { method: 'POST', body: datos, token: R });
assert.equal(rr.status, 201);
const [rv] = await q`select origen, estado, bajada_id from reservas where id = ${rr.json.id}`;
assert.deepEqual([rv.origen, rv.estado], ['manual', 'confirmada'], 'la recepción crea reservas manuales confirmadas');
assert.equal((await call(H.reservas, { token: R })).json.reservas.length, 1);
const r2 = await call(H.reservas, { method: 'POST', body: { ...datos, nombre: 'Otra Persona', personas: 2 }, token: R });
assert.equal((await call(H.reservas, { method: 'PATCH', body: { id: r2.json.id, estado: 'cancelada' }, token: R })).status, 200);
ok('reserva (manual y confirmada), lista y cancela; un guía no');

// ---- Fichas y balsas
const tokR = rr.json.fichaUrl.split('r=')[1].split('&')[0];
const fpost = o => call(H.ficha, { method: 'POST', body: { telefono: '+56922222222', email: 'p@q.cl', emergencia: 'Mamá — 99999999', consentimiento: true, sabeNadar: true, usoImagen: true, nacimiento: '1990-05-05', rut: '1-9', idioma: 'ES', r: tokR, ...o } });
for (const nom of ['Ana Pérez', 'Luis Pérez', 'Sofía Pérez']) assert.equal((await fpost({ nombre: nom, firma: nom, medico: nom === 'Luis Pérez' ? 'asma' : 'ninguna' })).status, 201);
const FL = await call(H.ficha, { query: { lista: '1' }, token: R });
assert.equal(FL.status, 200);
const luis = FL.json.fichas.find(f => f.nombre === 'Luis Pérez');
assert.deepEqual([luis.documento, luis.medico, luis.emergencia_nombre, luis.fecha, luis.horario], ['1-9', 'asma', 'Mamá — 99999999', manana, '11:00']);
assert.equal((await call(H.ficha, { query: { lista: '1' }, token: G })).status, 401, 'un guía no ve el registro de fichas');
ok('ve el registro completo de fichas (RUT, salud, emergencia, fecha y horario de la salida); un guía no');
const D = await get('dia', R, { fecha: manana });
assert.equal(D.status, 200);
const s = D.json.salidas[0];
assert.ok(s.puestos.every(p => !p.turno || !('tarifa' in p.turno)), 'la recepción no ve tarifas');
assert.equal((await get('dia', G, { fecha: manana })).status, 403, 'un guía no ve el armado');
const A = await post('autodistribuir', R, { bajada_id: s.id });
assert.equal(A.status, 200); assert.equal(A.json.distribuidos, 3); assert.equal(A.json.asignados, 0);
const [t0] = await q`select count(*)::int as n from turnos where bajada_id = ${s.id}`;
assert.equal(t0.n, 0, 'la recepción reparte pasajeros pero no asigna personal');
const f1 = (await q`select id, bote_id from fichas order by id limit 1`)[0];
const otro = s.botes.find(b => b.id !== f1.bote_id);
assert.equal((await call(H.ficha, { method: 'PATCH', body: { id: f1.id, bote_id: otro.id }, token: R })).status, 200);
assert.equal((await q`select bote_id from fichas where id = ${f1.id}`)[0].bote_id, otro.id);
assert.equal((await call(H.ficha, { method: 'PATCH', body: { id: f1.id, bote_id: null }, token: G })).status, 401);
assert.equal((await call(H.bajadas, { method: 'PATCH', body: { id: s.id, cupo: 20 }, token: R })).status, 403, 'tramo, cupo, caudal y estado: solo admin');
assert.equal((await call(H.bajadas, { query: { fecha: manana }, token: R })).status, 200);
for (const [a, b] of [['publicar', { bajada_id: s.id }], ['asignar', { bajada_id: s.id, puesto: 'conductor', trabajador_id: 1 }], ['pagar', {}], ['equipo_crear', { nombre: 'X Y', funciones: ['guia'] }]])
  assert.equal((await post(a, R, b)).status, 403, a);
for (const a of ['pagos', 'respaldos']) assert.equal((await get(a, R)).status, 403, a);
const EQ = await get('equipo', R);
assert.equal(EQ.status, 200); assert.equal(EQ.json.lectura, true);
assert.ok(EQ.json.equipo.some(c => c.nombre === 'Gonzalo Guía') && EQ.json.equipo.every(c => !('usuario' in c) && !('carga' in c)), 'directorio sin usuarios de acceso ni cargas');
assert.equal((await get('equipo', G)).status, 403, 'un guía no ve el directorio');
await post('asignar', M, { bajada_id: s.id, puesto: 'conductor', trabajador_id: cc.json.id });
await q`update cuentas set telefono = '+56977776666' where id = ${cc.json.id}`;
const D2 = (await get('dia', R, { fecha: manana })).json.salidas[0];
const cond = D2.puestos.find(p => p.funcion === 'conductor').turno;
assert.deepEqual([cond.nombre, cond.telefono, 'tarifa' in cond], ['Carla Chofer', '+56977776666', false], 'equipo de la bajada con teléfono y sin tarifa');
ok('ve el día con el equipo de cada bajada (sin tarifas) y el directorio del equipo; reparte pasajeros sin tocar personal; no publica, no asigna, no paga ni ve respaldos');

// ---- Fotos del chofer
const F = await get('fotos_dia', R, { fecha: manana });
assert.equal(F.status, 200); assert.equal(F.json.salidas[0].id, s.id); assert.equal(F.json.salidas[0].album.total, 0);
const al = await get('album', R, { bajada: s.id });
assert.equal(al.status, 200); assert.equal(al.json.total, 0); assert.equal(al.json.destinatarios, 2, 'titular y pasajeros con correo de esa salida, sin repetir');
assert.equal((await get('album', G, { bajada: s.id })).status, 403, 'sin el permiso no se ve ni se sube por salida');
assert.equal((await get('fotos_dia', G, { fecha: manana })).status, 403);
assert.equal((await post('album_enviar', R, { bajada_id: s.id })).status, 409, 'sin fotos no se envía');
// Subida real: /api/fotos?bajada=  (sin almacenamiento configurado responde 503 después de validar el permiso)
const fotos = (await imp('api/fotos.js')).default;
const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c6300010000050001', 'hex');
const sub = async (token, query) => { const req = { method: 'POST', query, body: png, headers: { host: 'test.local', authorization: 'Bearer ' + token } }; let st = 200, j; const res = { setHeader() {}, status(c) { st = c; return res; }, json(x) { j = x; return res; } }; await fotos(req, res); return { st, j }; };
assert.equal((await sub(G, { bajada: String(s.id) })).st, 403);
assert.ok([200, 503].includes((await sub(R, { bajada: String(s.id) })).st), 'la recepción pasa el permiso');
ok('elige la salida del día, ve su álbum y sube por salida; un guía no; sin fotos no se envía');

// ---- Avisos y edición del perfil
await (await imp('api/_notif.js')).reservaNueva({ nombre: 'Web', personas: 2, fecha: manana, horario: '14:00', plan: 'x' });
const [av] = await q`select count(*)::int as n from avisos where cuenta_id = ${rc.json.id} and tipo = 'reserva'`;
const [avG] = await q`select count(*)::int as n from avisos where cuenta_id = ${gc.json.id} and tipo = 'reserva'`;
assert.deepEqual([av.n, avG.n], [1, 0], 'la recepción recibe el aviso de reserva nueva; un guía no');
assert.equal((await post('equipo_editar', M, { id: rc.json.id, permisos: [] })).status, 400, 'no puede quedar sin función ni perfil');
assert.equal((await post('equipo_editar', M, { id: cc.json.id, permisos: TODOS })).status, 200, 'el chofer también puede ser recepcionista');
const C = await login(cc);
assert.deepEqual((await get('yo', C)).json.cuenta.permisos, TODOS);
assert.equal((await post('equipo_editar', M, { id: cc.json.id, funciones: [] })).status, 200, 'con el perfil puede quedar sin funciones de río');
assert.equal((await post('equipo_editar', M, { id: rc.json.id, funciones: ['guia'], permisos: [] })).status, 200);
assert.equal((await call(H.reservas, { token: R })).status, 401, 'al quitarle el perfil pierde el acceso de inmediato');
assert.equal((await post('equipo_editar', R, { id: gc.json.id, permisos: TODOS })).status, 403, 'solo administración da el perfil');
ok('recibe avisos de reservas; el perfil se da y se quita en Equipo y el cambio rige de inmediato');
