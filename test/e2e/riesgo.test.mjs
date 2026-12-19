// Riesgo médico en la ficha: aviso a la recepción (y administración) al llegar la ficha, y al guía de la balsa del
// pasajero cuando acepta el turno o cuando el pasajero llega a una balsa con guía confirmado. Una vez por persona.
import assert from 'node:assert/strict';
import { imp, montar } from './_db.mjs';

const { q } = await montar();
const H = { app: (await imp('api/app.js')).default, reservas: (await imp('api/reservas.js')).default, ficha: (await imp('api/ficha.js')).default };
const { riesgoMedico, avisarRiesgo } = await imp('api/_riesgo.js');
globalThis.fetch = async () => { throw new Error('sin red en pruebas'); }; // el caudal se fija con la corrección manual
async function call(h, { method = 'GET', query = {}, body, token, ip = '1.1.1.' + Math.floor(Math.random() * 200) } = {}) {
  const req = { method, query, body, headers: { host: 'test.local', 'x-forwarded-for': ip, ...(token ? { authorization: 'Bearer ' + token } : {}) } };
  let status = 200, json; const res = { setHeader() {}, end() {}, status(c) { status = c; return res; }, json(j) { json = j; return res; } };
  await h(req, res); return { status, json };
}
const get = (a, token, query = {}) => call(H.app, { query: { a, ...query }, token });
const post = (accion, token, body = {}) => call(H.app, { method: 'POST', body: { accion, ...body }, token });
const login = async r => (await post('login', null, { usuario: r.json.usuario, password: r.json.clave })).json.token;
const espera = () => new Promise(r => setTimeout(r, 200)); // los avisos de la ficha pública corren sin bloquear la respuesta
const riesgos = async cuenta => (await q`select titulo, cuerpo, ruta from avisos where cuenta_id = ${cuenta} and tipo = 'riesgo' order by id`);
let n = 0; const ok = m => console.log('  ok', ++n, '-', m);

// ---- Qué cuenta como riesgo
const no = { v: false, d: '' };
const base = { nada: { v: true }, experiencia: no, seguro: no, alergias: no, medicamentos: no, cronica: no, lesion: no, embarazada: no, dieta: no, otros: no };
assert.deepEqual(riesgoMedico({ salud: base }), []);
assert.deepEqual(riesgoMedico({ salud: { ...base, dieta: { v: true, d: 'Vegano' } } }), [], 'un régimen alimenticio no es riesgo para el río');
assert.deepEqual(riesgoMedico({ salud: { ...base, cronica: { v: true, d: 'Asma' }, embarazada: { v: true, d: '' } } }), ['Enfermedad crónica: Asma', 'Embarazada']);
assert.deepEqual(riesgoMedico({ medico: 'ninguna' }), []);
assert.deepEqual(riesgoMedico({ medico: 'epilepsia' }), ['epilepsia'], 'fichas del formato anterior: texto libre');
ok('riesgo médico: enfermedad crónica, medicamentos, alergia, lesión, embarazo u otros; no el régimen alimenticio');

// ---- Equipo
const M = (await post('setup', null, { clave: 'clave-de-prueba', nombre: 'Dueño Uno', correo: 'd@x.cl', password: 'clavelarga1' })).json.token;
const [maestra] = await q`select id from cuentas where tipo = 'admin' limit 1`;
const rc = await post('equipo_crear', M, { nombre: 'Rocío Recepción', funciones: [], permisos: ['reservas', 'balsas', 'fotos'] });
const R = await login(rc);
const g1 = await post('equipo_crear', M, { nombre: 'Gonzalo Guía', funciones: ['guia'] });
const g2 = await post('equipo_crear', M, { nombre: 'Gabriela Guía', funciones: ['guia'] });
const kc = await post('equipo_crear', M, { nombre: 'Kevin Kayak', funciones: ['seguridad'] });
const G1 = await login(g1), G2 = await login(g2), K = await login(kc);

// ---- Reserva y fichas
const manana = new Date(Date.now() + 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
const rr = await call(H.reservas, { method: 'POST', token: R, body: { nombre: 'Carlos Muñoz', telefono: '+56 9 1111 2222', correo: 'carlos@x.cl', fecha: manana, horario: '11:00', personas: 4,
  plan: 'Sección Extrema (San Alfonso – Melocotón, incluye salto al agua) $35.000 CLP p/p' } });
assert.equal(rr.status, 201);
const tokR = rr.json.fichaUrl.split('r=')[1].split('&')[0];
const plantilla = (nombre, salud) => ({ r: tokR, nombre, firma: nombre, rut: '1-9', nacimiento: '1990-05-05', telefono: '+56922222222', email: 'p@q.cl', idioma: 'ES',
  contactos: [{ nombre: 'Jorge Soto', parentesco: 'Padre', telefono: '+56 9 1111 2222' }], peso: 70, salud: { ...base, ...salud }, embarque: 'san_alfonso',
  usoImagen: true, consentDatos: true, consentimiento: true });
assert.equal((await call(H.ficha, { method: 'POST', body: plantilla('Luis Pérez', { cronica: { v: true, d: 'Asma' }, nada: { v: false } }) })).status, 201);
assert.equal((await call(H.ficha, { method: 'POST', body: plantilla('Ana Pérez', { dieta: { v: true, d: 'Vegana' } }) })).status, 201);
assert.equal((await call(H.ficha, { method: 'POST', body: plantilla('Sofía Pérez', {}) })).status, 201);
await espera();
const [luis] = await q`select id from fichas where nombre = 'Luis Pérez'`;

const aR = await riesgos(rc.json.id), aM = await riesgos(maestra.id);
assert.equal(aR.length, 1, 'la recepción recibe un aviso, solo por el pasajero con riesgo');
assert.match(aR[0].titulo, /Riesgo médico: Luis Pérez/);
assert.match(aR[0].cuerpo, /Enfermedad crónica: Asma/); assert.match(aR[0].cuerpo, /11:00/);
assert.doesNotMatch(aR[0].cuerpo, /nadar/i, 'no saber nadar no va en el aviso médico');
assert.equal(aR[0].ruta, 'fichas');
assert.equal(aM.length, 1, 'administración también');
for (const g of [g1, g2, kc]) assert.equal((await riesgos(g.json.id)).length, 0, 'los guías aún no: no tienen balsa');
ok('al llegar la ficha con riesgo se avisa a la recepción y a administración (con el detalle y la salida); una dieta no avisa');

// ---- Armado: balsas, guías y publicación
const s = (await get('dia', M, { fecha: manana })).json.salidas[0];
assert.equal((await post('autodistribuir', R, { bajada_id: s.id })).status, 200);
const [{ bote_id: boteLuis }] = await q`select bote_id from fichas where id = ${luis.id}`;
const otroBote = s.botes.find(b => b.clase === 'balsa' && b.id !== boteLuis);
const puesto = bote => s.puestos.find(p => p.funcion === 'guia' && p.bote_id === bote).puesto;
assert.equal((await post('asignar', M, { bajada_id: s.id, puesto: puesto(boteLuis), trabajador_id: g1.json.id })).status, 200);
assert.equal((await post('asignar', M, { bajada_id: s.id, puesto: puesto(otroBote.id), trabajador_id: g2.json.id })).status, 200);
const pk = s.puestos.find(p => p.funcion === 'seguridad');
if (pk) assert.equal((await post('asignar', M, { bajada_id: s.id, puesto: pk.puesto, trabajador_id: kc.json.id })).status, 200);
assert.equal((await post('publicar', M, { bajada_id: s.id, forzar: true })).status, 200);
assert.equal((await riesgos(g1.json.id)).length, 0, 'al publicar el guía todavía no ve datos de salud: no se le avisa');
ok('al publicar aún no se avisa al guía (antes de aceptar no ve datos de salud)');

const turnoDe = async tok => (await get('turnos', tok, { desde: manana, hasta: manana })).json.turnos[0];
const t1 = await turnoDe(G1), t2 = await turnoDe(G2);
assert.equal((await post('responder', G1, { turno_id: t1.id, respuesta: 'aceptar' })).status, 200);
assert.equal((await post('responder', G2, { turno_id: t2.id, respuesta: 'aceptar' })).status, 200);
if (pk) assert.equal((await post('responder', K, { turno_id: (await turnoDe(K)).id, respuesta: 'aceptar' })).status, 200);
const a1 = await riesgos(g1.json.id);
assert.equal(a1.length, 1, 'el guía de la balsa de Luis recibe el aviso al aceptar');
assert.match(a1[0].titulo, /en tu balsa: Luis Pérez/); assert.match(a1[0].cuerpo, /Asma/); assert.equal(a1[0].ruta, 'turno:' + t1.id);
assert.equal((await riesgos(g2.json.id)).length, 0, 'el guía de la otra balsa no');
assert.equal((await riesgos(kc.json.id)).length, 0, 'el kayak no recibe este aviso');
ok('al aceptar, solo el guía de la balsa del pasajero recibe el aviso, con enlace a su turno');

// ---- Repetir no duplica; cambiar de balsa avisa al guía nuevo
assert.equal((await post('autodistribuir', R, { bajada_id: s.id })).status, 200);
const [{ bote_id: ahora }] = await q`select bote_id from fichas where id = ${luis.id}`;
assert.equal((await riesgos(g1.json.id)).filter(a => /Luis Pérez/.test(a.titulo)).length, 1, 'volver a repartir no repite el aviso al mismo guía');
const destino = ahora === boteLuis ? otroBote.id : boteLuis;
assert.equal((await call(H.ficha, { method: 'PATCH', token: R, body: { id: luis.id, bote_id: destino } })).status, 200);
const guiaNuevo = destino === boteLuis ? g1 : g2;
const aNuevo = await riesgos(guiaNuevo.json.id);
assert.ok(aNuevo.some(a => /Luis Pérez/.test(a.titulo)), 'el pasajero pasa a otra balsa: se avisa al guía nuevo');
assert.equal((await riesgos(rc.json.id)).length, 1, 'la recepción no recibe el aviso de nuevo');
ok('repartir otra vez no repite avisos; si el pasajero cambia de balsa se avisa al guía nuevo; la recepción recibe uno solo');

// ---- Ficha que llega después, a una balsa con guía confirmado
assert.equal((await call(H.ficha, { method: 'POST', body: plantilla('Pedro Pérez', { medicamentos: { v: true, d: 'Insulina' } }) })).status, 201);
await espera();
const [pedro] = await q`select id from fichas where nombre = 'Pedro Pérez'`;
assert.equal((await riesgos(rc.json.id)).length, 2, 'la recepción recibe el aviso de la ficha nueva');
assert.equal((await call(H.ficha, { method: 'PATCH', token: R, body: { id: pedro.id, bote_id: boteLuis } })).status, 200);
assert.ok((await riesgos(g1.json.id)).some(a => /Pedro Pérez/.test(a.titulo) && /Insulina/.test(a.cuerpo)), 'al sentarlo en la balsa, su guía (que ya aceptó) recibe el aviso');
ok('una ficha que llega tarde avisa a la recepción y, al sentarla en una balsa con guía confirmado, a ese guía');

// ---- No sabe nadar: solo con el río alto y para las salidas de hoy
const noNada = async cuenta => (await q`select titulo, cuerpo, ruta from avisos where cuenta_id = ${cuenta} and tipo = 'no_nada' order by id`);
const [{ bote_id: boteHoy }] = await q`select bote_id from fichas where id = ${luis.id}`;
const guiaLuis = boteHoy === boteLuis ? g1 : g2;
assert.equal((await noNada(rc.json.id)).length, 0, 'con la salida de mañana no se avisa por no saber nadar');
const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
await q`update reservas set fecha = ${hoy} where id = ${rr.json.id}`;
await q`update bajadas set fecha = ${hoy} where id = ${s.id}`;
await avisarRiesgo(q, { fecha: hoy });
assert.equal((await noNada(rc.json.id)).length, 0, 'sin umbrales de caudal configurados no hay nivel: no avisa');
const conf = async (k, v) => q`insert into config (k, v) values (${k}, ${JSON.stringify(v)}) on conflict (k) do update set v = excluded.v`;
await conf('caudal_umbrales', { bajo: null, alto: 50, critico: 80, estacion: 'ingenio' });
await conf('caudal_ajuste', { fecha: hoy, valor: 40 });
await avisarRiesgo(q, { fecha: hoy });
assert.equal((await noNada(rc.json.id)).length, 0, 'río normal: no avisa');
ok('no saber nadar no avisa con la salida de otro día, sin umbrales, ni con el río normal');

// El admin corrige el caudal del día a 62 m³/s (nivel alto): la app relee el caudal y avisa en ese momento.
const C = await post('caudal_config', M, { ajuste: { valor: 62 } });
assert.equal(C.status, 200); assert.equal(C.json.nivel, 'alto');
const nR = await noNada(rc.json.id), nG = await noNada(guiaLuis.json.id);
assert.equal(nR.length, 1); assert.match(nR[0].titulo, /Río alto: Luis Pérez no sabe nadar/); assert.match(nR[0].cuerpo, /62 m³\/s/); assert.match(nR[0].cuerpo, /hoy 11:00/);
assert.equal(nG.length, 1, 'el guía de su balsa también'); assert.match(nG[0].titulo, /tu balsa/);
const otroGuia = guiaLuis === g1 ? g2 : g1;
assert.equal((await noNada(otroGuia.json.id)).length, 0, 'el guía de otra balsa no');
assert.equal((await noNada(maestra.id)).length, 1, 'administración también');
for (let i = 0; i < 3; i++) await get('caudal', M);
await avisarRiesgo(q, { fecha: hoy });
assert.deepEqual([(await noNada(rc.json.id)).length, (await noNada(guiaLuis.json.id)).length], [1, 1], 'releer el caudal no repite el aviso');
assert.equal((await noNada((await q`select id from cuentas where nombre = 'Kevin Kayak'`)[0].id)).length, 0);
ok('con el río alto se avisa una vez a la recepción, a administración y al guía de su balsa (con el caudal y la salida); releer no repite');
console.log('riesgo médico: todo ok');
