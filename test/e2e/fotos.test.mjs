// Fotos de regalo: subir (solo el conductor de la salida o un admin), validar tipo, borrar, vista previa, enviar una vez
// a todos los pasajeros, página pública, vencimiento a 30 días y limpieza del almacenamiento. Vercel Blob simulado.
import assert from 'node:assert/strict';
import { imp, montar } from './_db.mjs';

const { q } = await montar();
const app = (await imp('api/app.js')).default;
const fotosH = (await imp('api/fotos.js')).default;
const cron = (await imp('api/respaldo.js')).default;
const F = await imp('api/_fotos.js');

const guardadas = new Map(); let borradas = [];
F._usarBlob({
  put: async (path, buf, o) => { const url = `https://blob.test/${path.replace('foto.', 'foto-' + guardadas.size + '.')}`; guardadas.set(url, buf.length); assert.equal(o.access, 'public'); return { url, pathname: path }; },
  del: async u => { for (const x of [].concat(u)) { guardadas.delete(x); borradas.push(x); } }
});

async function call(h, { method = 'GET', query = {}, body, token } = {}) {
  const req = { method, query, body, headers: { host: 'maipo.test', 'x-forwarded-for': '1.1.1.1', ...(token ? { authorization: 'Bearer ' + token } : {}) } };
  let status = 200, json; const res = { setHeader() {}, end() {}, status(c) { status = c; return res; }, json(j) { json = j; return res; } };
  await h(req, res); return { status, json };
}
const get = (a, token, query = {}) => call(app, { query: { a, ...query }, token });
const post = (accion, token, b = {}) => call(app, { method: 'POST', body: { accion, ...b }, token });
const subir = (token, turno, buf) => call(fotosH, { method: 'POST', query: { turno: String(turno) }, body: buf, token });
let n = 0; const ok = m => console.log('  ok', ++n, '-', m);

const JPG = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(2000, 7)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), Buffer.alloc(500, 1)]);
assert.equal(F.tipoImagen(JPG), 'image/jpeg'); assert.equal(F.tipoImagen(PNG), 'image/png');
assert.equal(F.tipoImagen(Buffer.from('<html><script>alert(1)</script></html>')), null);
ok('reconoce JPG/PNG por sus bytes y rechaza lo demás');

const M = (await post('setup', null, { clave: 'clave-de-prueba', nombre: 'Dueño Uno', correo: 'd@x.cl', password: 'clavelarga1' })).json.token;
const mk = async (nombre, funciones) => { const r = await post('equipo_crear', M, { nombre, funciones }); return { id: r.json.id, tk: (await post('login', null, { usuario: r.json.usuario, password: r.json.clave })).json.token }; };
const cami = await mk('Camila Díaz', ['conductor']), nico = await mk('Nico Guía', ['guia']), otro = await mk('Otro Conductor', ['conductor']);

const [bj] = await q`insert into bajadas (fecha, horario, tramo, estado) values ('2026-12-05', '11:00', 'san_alfonso_melocoton', 'publicada') returning id`;
const tur = async (c, funcion, puesto, estado = 'aceptado') => (await q`insert into turnos (bajada_id, puesto, trabajador_id, funcion, estado, tarifa) values (${bj.id}, ${puesto}, ${c.id}, ${funcion}, ${estado}, 20000) returning id`)[0].id;
const tC = await tur(cami, 'conductor', 'apoyo'), tG = await tur(nico, 'guia', 'g1');
const [rv] = await q`insert into reservas (token, nombre, telefono, correo, fecha, horario, personas, plan, tramo, monto, bajada_id, estado)
  values ('tk-reserva-1', 'Ana Titular', '+569', 'Ana@Correo.cl', '2026-12-05', '11:00', 3, 'Rafting', 'San Alfonso — Melocotón', 0, ${bj.id}, 'confirmada') returning id`;
for (const [nom, correo] of [['Ana Titular', 'ana@correo.cl'], ['Beto', 'beto@x.cl'], ['Caro', null]])
  await q`insert into fichas (reserva_id, nombre, correo, consentimiento, firma) values (${rv.id}, ${nom}, ${correo}, true, ${nom})`;
assert.deepEqual((await F.destinatarios(q, bj.id)).sort(), ['ana@correo.cl', 'beto@x.cl']);
ok('destinatarios: todos los pasajeros con correo de la salida, sin repetir');

assert.equal((await subir(null, tC, JPG)).status, 401);
assert.equal((await subir(nico.tk, tG, JPG)).status, 403, 'el guía no sube');
assert.equal((await subir(otro.tk, tC, JPG)).status, 404, 'otro conductor no puede usar un turno ajeno');
assert.equal((await subir(cami.tk, tC, Buffer.from('no soy foto, soy texto largo....'))).status, 400);
assert.equal((await subir(cami.tk, tC, Buffer.alloc(F.MAX_BYTES + 10, 0xFF))).status, 400);
let r = await subir(cami.tk, tC, JPG); assert.equal(r.status, 200); assert.equal(r.json.total, 1);
r = await subir(cami.tk, tC, PNG); assert.equal(r.json.total, 2);
r = await subir(M, tC, JPG); assert.equal(r.json.total, 3, 'un admin también puede subir');
assert.equal(guardadas.size, 3);
ok('solo el conductor de la salida (o un admin) sube fotos válidas');

let al = await get('album', cami.tk, { turno: tC });
assert.equal(al.json.total, 3); assert.equal(al.json.destinatarios, 2); assert.equal(al.json.url, null);
assert.equal(al.json.correo.asunto, 'Tus fotos del Maipo — de regalo'); assert.ok(al.json.correo.lineas.some(l => l.includes('con mucho cariño, son nuestro regalo')));
assert.equal((await get('album', otro.tk, { turno: tC })).status, 404);
const tg = await get('turno', nico.tk, { id: tG }); assert.deepEqual([tg.json.album.total, tg.json.album.enviado], [3, false]);
ok('vista previa con el asunto y texto del diseño; el guía ve el estado del álbum');

r = await post('album_borrar', cami.tk, { turno_id: tC, foto_id: al.json.fotos[0].id });
assert.equal(r.json.total, 2); assert.equal(guardadas.size, 2);
assert.equal((await post('album_borrar', nico.tk, { turno_id: tG, foto_id: al.json.fotos[1].id })).status, 403);
ok('quitar una foto la borra del almacenamiento');

assert.equal((await post('album_enviar', nico.tk, { turno_id: tG })).status, 403);
const fallo = await post('album_enviar', cami.tk, { turno_id: tC });
assert.equal(fallo.status, 502, 'sin correo configurado no queda marcado como enviado');
assert.equal((await get('album', cami.tk, { turno: tC })).json.enviado_en, null);
const enviados = []; F._usarCorreo(async m => { enviados.push(m.to); return true; });
r = await post('album_enviar', cami.tk, { turno_id: tC });
assert.equal(r.status, 200); assert.equal(r.json.destinatarios, 2); assert.equal(r.json.enviados, 2);
assert.deepEqual(enviados.sort(), ['ana@correo.cl', 'beto@x.cl'], 'un correo por pasajero');
assert.match(r.json.url, /^https:\/\/maipo\.test\/fotos\/\?a=[\w-]{20,}$/);
const dias = (Date.parse(r.json.vence) - Date.now()) / 864e5; assert.ok(dias > 29.9 && dias <= 30.01);
assert.equal((await post('album_enviar', cami.tk, { turno_id: tC })).status, 409, 'se envía una sola vez');
assert.equal((await q`select count(*)::int as n from avisos where tipo = 'fotos'`)[0].n, 1, 'aviso al admin');
ok('enviar: una sola vez, enlace con vencimiento a 30 días y aviso a los admins');

const tok = r.json.url.split('a=')[1];
let p = await call(fotosH, { query: { a: tok } });
assert.equal(p.status, 200); assert.equal(p.json.fotos.length, 2); assert.equal(p.json.horario, '11:00'); assert.ok(!('correo' in p.json));
assert.equal((await call(fotosH, { query: { a: 'x'.repeat(24) } })).status, 404);
r = await subir(cami.tk, tC, JPG); assert.equal(r.json.total, 3);
assert.equal((await call(fotosH, { query: { a: tok } })).json.fotos.length, 3, 'las fotos nuevas aparecen en el mismo enlace');
ok('página pública: solo fotos y datos de la salida, sin datos de pasajeros');

await q`update albumes set vence = now() - interval '1 minute'`;
assert.equal((await call(fotosH, { query: { a: tok } })).status, 410);
const c = await call(cron);
assert.equal(c.json.fotos.albumes, 1); assert.equal(c.json.fotos.fotos, 3); assert.equal(guardadas.size, 0);
assert.equal((await subir(cami.tk, tC, JPG)).status, 410, 'un álbum borrado no recibe fotos');
assert.equal((await call(cron)).json.fotos.albumes, 0, 'no se borra dos veces');
ok('al vencer, la página responde 410 y el cron diario borra las fotos del almacenamiento');

const tPend = await tur(otro, 'conductor', 'apoyo2', 'asignado');
assert.equal((await subir(otro.tk, tPend, JPG)).status, 403, 'sin aceptar el turno no sube');
ok('el conductor tiene que haber aceptado el turno');
console.log(`fotos: ${n} grupos de pruebas OK`);
