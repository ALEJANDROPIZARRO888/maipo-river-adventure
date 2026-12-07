// Venta de videos del guía: datos, bloqueos con el texto del diseño, enlace de 15 días a su balsa, compra pública,
// confirmación del guía (envía el Drive), permisos y ventas informativas en Pagos del admin.
import assert from 'node:assert/strict';
import { imp, montar } from './_db.mjs';

const { q } = await montar();
const app = (await imp('api/app.js')).default;
const pub = (await imp('api/videos.js')).default;
const V = await imp('api/_videos.js');
const correos = []; V._usarCorreo(async m => { correos.push(m); return true; });

async function call(h, { method = 'GET', query = {}, body, token, ip = '1.1.1.1' } = {}) {
  const req = { method, query, body, headers: { host: 'maipo.test', 'x-forwarded-for': ip, ...(token ? { authorization: 'Bearer ' + token } : {}) } };
  let status = 200, json; const res = { setHeader() {}, end() {}, status(c) { status = c; return res; }, json(j) { json = j; return res; } };
  await h(req, res); return { status, json };
}
const get = (a, token, query = {}) => call(app, { query: { a, ...query }, token });
const post = (accion, token, b = {}) => call(app, { method: 'POST', body: { accion, ...b }, token });
let n = 0; const ok = m => console.log('  ok', ++n, '-', m);

assert.ok(V.linkDriveOk('https://drive.google.com/drive/folders/abc')); assert.ok(!V.linkDriveOk('https://dropbox.com/x'));
assert.ok(V.linkMpOk('https://mpago.la/2abc')); assert.ok(V.linkMpOk('https://link.mercadopago.cl/maipo')); assert.ok(!V.linkMpOk('https://evil.com/mpago.la'));
assert.equal(V.bloqueo(null, 'x'), 'Faltan los videos'); assert.equal(V.bloqueo({ drive_url: 'u', cantidad: 2 }, null), 'Falta Mercado Pago');
assert.equal(V.bloqueo({ drive_url: 'u', cantidad: 2, precio: null }, 'm'), 'Falta el precio'); assert.equal(V.bloqueo({ drive_url: 'u', cantidad: 2, precio: 15000 }, 'm'), null);
ok('valida enlaces de Drive y Mercado Pago; bloqueos con el texto del diseño');

const M = (await post('setup', null, { clave: 'clave-de-prueba', nombre: 'Dueño Uno', correo: 'd@x.cl', password: 'clavelarga1' })).json.token;
const mk = async (nombre, funciones) => { const r = await post('equipo_crear', M, { nombre, funciones }); return { id: r.json.id, tk: (await post('login', null, { usuario: r.json.usuario, password: r.json.clave })).json.token }; };
const nico = await mk('Nico Aravena', ['guia']), dani = await mk('Daniela Soto', ['guia']), cami = await mk('Camila Díaz', ['conductor']);
const [bj] = await q`insert into bajadas (fecha, horario, tramo, estado) values (current_date - 1, '14:00', 'melocoton_san_jose', 'cerrada') returning id`;
const [b1] = await q`insert into botes (bajada_id, nombre, clase, capacidad) values (${bj.id}, 'Balsa 1', 'balsa', 8) returning id`;
const [b2] = await q`insert into botes (bajada_id, nombre, clase, capacidad) values (${bj.id}, 'Balsa 2', 'balsa', 8) returning id`;
const tur = async (c, f, p, bote, est = 'cerrado') => (await q`insert into turnos (bajada_id, puesto, bote_id, trabajador_id, funcion, estado, tarifa) values (${bj.id}, ${p}, ${bote}, ${c.id}, ${f}, ${est}, 35000) returning id`)[0].id;
const tN = await tur(nico, 'guia', 'g1', b1.id), tD = await tur(dani, 'guia', 'g2', b2.id, 'aceptado'), tC = await tur(cami, 'conductor', 'apoyo', null);
const [rv] = await q`insert into reservas (token, nombre, telefono, correo, fecha, horario, personas, plan, tramo, monto, bajada_id, estado)
  values ('tk-v1', 'Ana', '+569', 'ana@x.cl', current_date - 1, '14:00', 4, 'Rafting', 'Melocotón — San José', 0, ${bj.id}, 'confirmada') returning id`;
for (const [nom, correo, bote] of [['Ana', 'ana@x.cl', b1.id], ['Beto', 'beto@x.cl', b1.id], ['Caro', 'caro@x.cl', b2.id], ['Dani', null, b1.id]])
  await q`insert into fichas (reserva_id, nombre, correo, consentimiento, firma, bote_id) values (${rv.id}, ${nom}, ${correo}, true, ${nom}, ${bote})`;

let r = await get('videos', nico.tk);
assert.equal(r.status, 200); assert.equal(r.json.bajadas.length, 1); assert.equal(r.json.mp_link, null);
const b = r.json.bajadas[0];
assert.deepEqual([b.turno_id, b.estado, b.bloqueo, b.pasajeros], [tN, 'sin_videos', 'Faltan los videos', 2]);
assert.equal((await get('videos', dani.tk)).json.bajadas.length, 0, 'una bajada sin cerrar no aparece');
assert.equal((await get('videos', M)).status, 403);
ok('la pestaña muestra solo las bajadas cerradas como guía, con los pasajeros de su balsa');

assert.equal((await post('video_guardar', cami.tk, { turno_id: tC, cantidad: 2 })).status, 403, 'el conductor no vende videos');
assert.equal((await post('video_guardar', dani.tk, { turno_id: tN, cantidad: 2 })).status, 404, 'turno ajeno');
assert.equal((await post('video_guardar', dani.tk, { turno_id: tD, cantidad: 2 })).status, 409, 'sin cerrar');
assert.equal((await post('video_guardar', nico.tk, { turno_id: tN, drive_url: 'https://wetransfer.com/x' })).status, 400);
assert.equal((await post('video_guardar', nico.tk, { turno_id: tN, precio: '500' })).status, 400);
r = await post('video_guardar', nico.tk, { turno_id: tN, drive_url: 'https://drive.google.com/drive/folders/XYZ', cantidad: 3, precio: '$15.000' });
assert.equal(r.status, 200); const b2v = r.json.bajadas[0];
assert.deepEqual([b2v.cantidad, b2v.precio, b2v.bloqueo, b2v.estado], [3, 15000, 'Falta Mercado Pago', 'sin_publicar']);
assert.equal((await post('video_publicar', nico.tk, { turno_id: tN })).status, 409);
assert.equal((await post('perfil', nico.tk, { mp_link: 'https://evil.com' })).status, 400);
assert.equal((await post('perfil', nico.tk, { mp_link: 'https://mpago.la/nico' })).json.cuenta.mp_link, 'https://mpago.la/nico');
assert.equal((await get('videos', nico.tk)).json.bajadas[0].bloqueo, null);
ok('guardar videos y precio; sin Mercado Pago no publica; el link se guarda en el perfil del guía');

r = await post('video_publicar', nico.tk, { turno_id: tN });
assert.equal(r.status, 200); assert.equal(r.json.destinatarios, 2); assert.equal(r.json.enviados, 2);
assert.deepEqual(correos.map(c => c.to).sort(), ['ana@x.cl', 'beto@x.cl'], 'solo su balsa');
assert.ok(!correos.some(c => c.html.includes('drive.google.com')), 'el correo no trae el Drive');
const dias = (Date.parse(r.json.vence) - Date.now()) / 864e5; assert.ok(dias > 14.9 && dias <= 15.01);
assert.equal((await post('video_publicar', nico.tk, { turno_id: tN })).status, 409, 'una sola vez');
assert.equal((await post('video_guardar', nico.tk, { turno_id: tN, precio: 9000 })).status, 409, 'no cambia el precio tras publicar');
const tk = r.json.url.split('v=')[1];
ok('generar enlace: correo a los pasajeros de su balsa, vence en 15 días, precio congelado');

let p = await call(pub, { query: { v: tk } });
assert.equal(p.status, 200); assert.deepEqual([p.json.precio, p.json.cantidad, p.json.mp_link, p.json.guia], [15000, 3, 'https://mpago.la/nico', 'Nico']);
assert.ok(!JSON.stringify(p.json).includes('drive.google'), 'la página pública no expone el Drive');
assert.equal((await call(pub, { method: 'POST', query: { v: tk }, body: { nombre: 'Ana', correo: 'malo' } })).status, 400);
correos.length = 0;
assert.equal((await call(pub, { method: 'POST', query: { v: tk }, body: { nombre: 'Ana', correo: 'ana@x.cl', operacion: '123456' } })).status, 200);
assert.equal((await call(pub, { method: 'POST', query: { v: tk }, body: { nombre: 'Ana', correo: 'ana@x.cl' } })).json.repetida, true);
await call(pub, { method: 'POST', query: { v: tk }, body: { nombre: 'Troll', correo: 'troll@x.cl' } });
assert.equal((await q`select count(*)::int as n from avisos where tipo = 'video_compra' and cuenta_id = ${nico.id}`)[0].n, 2, 'aviso al guía');
ok('página pública sin datos privados; "Ya pagué" queda por confirmar y avisa al guía');

let v = (await get('videos', nico.tk)).json.bajadas[0];
const [cAna, cTroll] = [v.compras.find(c => c.nombre === 'Ana'), v.compras.find(c => c.nombre === 'Troll')];
assert.equal((await post('video_compra', dani.tk, { compra_id: cAna.id, pagada: true })).status, 404, 'otro guía no confirma');
r = await post('video_compra', nico.tk, { compra_id: cAna.id, pagada: true });
assert.equal(r.status, 200); assert.equal(correos.length, 1); assert.equal(correos[0].to, 'ana@x.cl'); assert.ok(correos[0].html.includes('https://drive.google.com/drive/folders/XYZ'));
r = await post('video_compra', nico.tk, { compra_id: cTroll.id, pagada: false });
assert.equal(correos.length, 1, 'rechazar no envía nada');
assert.equal((await post('video_compra', nico.tk, { compra_id: cAna.id, pagada: true })).status, 409);
v = r.json.bajadas[0]; assert.deepEqual([v.vendidos, v.recibido], [1, 15000]); assert.deepEqual(r.json.mes, { vendidos: 1, recibido: 15000 });
ok('el guía confirma y la app envía el Drive al comprador; rechazar no envía; totales del mes');

const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
const pg = await get('pagos', M, { desde: hoy, hasta: hoy });
assert.deepEqual(pg.json.videos, [{ nombre: 'Nico Aravena', compras: 1, total: 15000 }]);
ok('Pagos del admin muestra las ventas de video aparte (informativo)');

await q`update videos set vence = now() - interval '1 minute'`;
assert.equal((await call(pub, { query: { v: tk } })).status, 410);
assert.equal((await call(pub, { method: 'POST', query: { v: tk }, body: { nombre: 'Tarde', correo: 't@x.cl' } })).status, 410);
assert.equal((await get('videos', nico.tk)).json.bajadas[0].estado, 'vencido');
ok('a los 15 días el enlace vence y no acepta compras');
console.log(`videos: ${n} grupos de pruebas OK`);
