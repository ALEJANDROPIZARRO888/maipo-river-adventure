// Fichas al Drive: PDF (HTML que el script convierte) en carpeta por fecha de salida, fila ordenada para estadística
// sin datos personales sensibles, firma dibujada, envío automático al llenar la ficha, reintento y botón del admin.
import assert from 'node:assert/strict';
import { imp, montar } from './_db.mjs';

const { q } = await montar();
const app = (await imp('api/app.js')).default;
const ficha = (await imp('api/ficha.js')).default;
const cron = (await imp('api/respaldo.js')).default;
const D = await imp('api/_fichasDrive.js');

const URL_OK = 'https://script.google.com/macros/s/AKfyc_prueba-123/exec';
let recibido = [], caido = false;
globalThis.fetch = async (url, opt) => {
  assert.equal(url, URL_OK);
  const d = JSON.parse(opt.body); recibido.push(d);
  if (caido) return { status: 500, text: async () => 'error' };
  return { status: 200, text: async () => JSON.stringify(d.accion === 'ficha' ? { ok: true, url: 'https://drive.google.com/file/d/F' + d.id } : { ok: true, prueba: !!d.prueba, url: 'https://docs.google.com/x' }) };
};
async function call(h, { method = 'GET', query = {}, body, token } = {}) {
  const req = { method, query, body, headers: { host: 'maipo.test', 'x-forwarded-for': '1.1.1.' + Math.floor(Math.random() * 200), ...(token ? { authorization: 'Bearer ' + token } : {}) } };
  let status = 200, json; const res = { setHeader() {}, end() {}, status(c) { status = c; return res; }, json(j) { json = j; return res; } };
  await h(req, res); return { status, json };
}
const post = (accion, token, b = {}) => call(app, { method: 'POST', body: { accion, ...b }, token });
const espera = async (cond, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await cond()) return true; await new Promise(r => setTimeout(r, 30)); } return false; };
let n = 0; const ok = m => console.log('  ok', ++n, '-', m);

assert.deepEqual([D.rangoEdad(8), D.rangoEdad(17), D.rangoEdad(18), D.rangoEdad(40), D.rangoEdad(70), D.rangoEdad(null)], ['0-11', '12-17', '18-25', '36-45', '61+', '']);
assert.deepEqual(['chilena', 'CHILE', ' Perú ', 'usa', 'Islandia'].map(D.nacionalidad), ['Chile', 'Chile', 'Perú', 'Estados Unidos', 'Islandia']);
assert.deepEqual(['ninguna', 'No', 'none', '', 'Asma leve'].map(D.declaraCondicion), [false, false, false, false, true]);
assert.deepEqual(['es', 'ES', 'Español', 'spanish', 'EN', 'english', 'Portugués', 'klingon', ''].map(D.idioma), ['Español', 'Español', 'Español', 'Español', 'Inglés', 'Inglés', 'Portugués', 'Klingon', '']);
ok('rango de edad, nacionalidad normalizada y condición médica sí/no para la estadística');

const M = (await post('setup', null, { clave: 'clave-de-prueba', nombre: 'Dueño Uno', correo: 'd@x.cl', password: 'clavelarga1' })).json.token;
const FIRMA = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const base = { nombre: 'Ana Pérez Soto', documento: '12.345.678-5', nacimiento: '1990-01-01', telefono: '+56 9 1234 5678', correo: 'ana@x.cl', nacionalidad: 'chilena',
  emergencia: 'Marta 999', medico: 'Asma leve', consentimiento: true, consentTexto: 'Declaro conocer…', firma: 'Ana Pérez Soto', idiomaFicha: 'ES', salida: '2026-12-20 11:00', grupo: 'Panadería Carlitos', firmaImg: FIRMA, sabeNadar: true, usoImagen: false };

assert.equal((await call(ficha, { method: 'POST', body: base })).status, 201);
const [f1] = await q`select id, firma_img, drive_en from fichas order by id desc limit 1`;
assert.equal(f1.firma_img, FIRMA); assert.equal(f1.drive_en, null, 'sin Drive conectado queda pendiente');
assert.equal((await call(ficha, { method: 'POST', body: { ...base, nombre: 'Beto Malo', firma: 'Beto Malo', firmaImg: 'data:text/html;base64,PHNjcmlwdD4=' } })).status, 201);
assert.equal((await q`select firma_img from fichas order by id desc limit 1`)[0].firma_img, null, 'una firma que no es PNG no se guarda');
ok('la ficha guarda la firma dibujada (solo PNG) y sin Drive queda pendiente');

await post('respaldo_config', M, { url: '' });
const clave = (await post('respaldo_config', M, { url: URL_OK })).json.clave;
// Al conectar, las pendientes se envían solas (después de responder); el botón deja todo al día.
assert.ok(await espera(() => recibido.filter(x => x.accion === 'ficha').length >= 2), 'al conectar se envían las fichas pendientes');
let r = await post('fichas_drive', M);
assert.equal(r.status, 200); assert.equal(r.json.pendientes, 0);
const e = recibido.find(x => x.accion === 'ficha' && x.id === f1.id);
assert.equal(e.clave, clave); assert.equal(e.anio, '2026'); assert.equal(e.carpeta, '2026-12-20', 'carpeta = fecha de la salida');
assert.match(e.archivo, new RegExp(`^F${f1.id} - Ana Pérez Soto$`));
const fila = Object.fromEntries(D.COLUMNAS.map((c, i) => [c, e.fila[i]]));
assert.deepEqual([fila['Fecha salida'], fila['Día de la semana'], fila['Mes'], fila['Horario'], fila['Origen'], fila['Grupo o empresa'], fila['Nacionalidad'], fila['Rango de edad'], fila['Sabe nadar'], fila['Declara condición médica'], fila['Autoriza uso de imagen']],
  ['2026-12-20', 'domingo', '2026-12 diciembre', '11:00', 'QR de la base', 'Panadería Carlitos', 'Chile', '36-45', 'Sí', 'Sí', 'No']);
for (const privado of ['12.345.678-5', 'ana@x.cl', '+56 9 1234 5678', 'Marta 999', 'Asma leve']) assert.ok(!e.fila.includes(privado), 'la planilla no lleva ' + privado);
assert.ok(e.html.includes('12.345.678-5') && e.html.includes('Asma leve') && e.html.includes('Marta 999') && e.html.includes(FIRMA), 'el PDF sí lleva todo y la firma');
assert.equal(e.columnas.length, e.fila.length + 1, 'la última columna (PDF) la llena el script');
ok('envía PDF en carpeta año/fecha de salida y fila ordenada para estadística sin RUT, contacto ni detalle médico');

recibido = [];
assert.equal((await call(ficha, { method: 'POST', body: { ...base, nombre: 'Caro Díaz', firma: 'Caro Díaz', salida: undefined } })).status, 201);
const enviada = await espera(async () => (await q`select drive_en from fichas order by id desc limit 1`)[0].drive_en !== null);
assert.ok(enviada, 'una ficha nueva se envía sola');
assert.match(recibido[0].carpeta, /^\d{4}-\d{2}-\d{2}$/); assert.equal(D.filaDeFicha({ ...recibido[0], creada: new Date(), id: 1, nombre: 'x' })[3], '', 'sin salida conocida la columna Fecha salida queda vacía');
ok('cada ficha nueva se envía sola al Drive; sin salida se archiva por fecha de registro');

caido = true;
assert.equal((await call(ficha, { method: 'POST', body: { ...base, nombre: 'Dani Rojas', firma: 'Dani Rojas' } })).status, 201, 'si el Drive falla, la ficha igual se guarda');
await espera(async () => (await q`select drive_error from fichas order by id desc limit 1`)[0].drive_error !== null);
let est = (await call(app, { query: { a: 'respaldos' }, token: M })).json.fichasDrive;
assert.equal(est.pendientes, 1); assert.ok(est.error);
caido = false;
const c = await call(cron);
assert.equal(c.json.fichas.enviadas, 1);
est = (await call(app, { query: { a: 'respaldos' }, token: M })).json.fichasDrive;
assert.deepEqual([est.pendientes, est.enviadas, est.error], [0, 4, null]);
ok('si el Drive falla queda pendiente con el error a la vista; el cron diario la reintenta');

const t = await post('equipo_crear', M, { nombre: 'Nico Guía', funciones: ['guia'] });
const T = (await post('login', null, { usuario: t.json.usuario, password: t.json.clave })).json.token;
assert.equal((await post('fichas_drive', T)).status, 403);
ok('solo un admin fuerza el envío');
console.log(`fichas al drive: ${n} grupos de pruebas OK`);
