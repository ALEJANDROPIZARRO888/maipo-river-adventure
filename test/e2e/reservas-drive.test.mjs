// Reservas al Drive (RESPALDO SALIDAS): planilla del día por fecha de salida, fila de análisis sin contacto,
// reenvío al cambiar de estado o al llenarse una ficha, reenvío de todo al reconectar el script y cron.
import assert from 'node:assert/strict';
import { imp, montar } from './_db.mjs';

const { q } = await montar();
const app = (await imp('api/app.js')).default;
const ficha = (await imp('api/ficha.js')).default;
const reservas = (await imp('api/reservas.js')).default;
const cron = (await imp('api/respaldo.js')).default;
const D = await imp('api/_reservasDrive.js');

const URL_OK = 'https://script.google.com/macros/s/AKfyc_prueba-123/exec';
let recibido = [], viejo = false;
globalThis.fetch = async (url, opt) => {
  const d = JSON.parse(opt.body); recibido.push(d);
  if (viejo && d.accion === 'reserva') return { status: 200, text: async () => JSON.stringify({ ok: false, error: 'accion' }) };
  return { status: 200, text: async () => JSON.stringify({ ok: true, url: 'https://docs.google.com/x' }) };
};
async function call(h, { method = 'GET', query = {}, body, token } = {}) {
  const req = { method, query, body, headers: { host: 'maipo.test', 'x-forwarded-for': '1.1.1.' + Math.floor(Math.random() * 200), ...(token ? { authorization: 'Bearer ' + token } : {}) } };
  let status = 200, json; const res = { setHeader() {}, end() {}, status(c) { status = c; return res; }, json(j) { json = j; return res; } };
  await h(req, res); return { status, json };
}
const espera = async (cond, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await cond()) return true; await new Promise(r => setTimeout(r, 30)); } return false; };
const de = (acc, id) => recibido.filter(x => x.accion === acc && x.id === id);
let n = 0; const ok = m => console.log('  ok', ++n, '-', m);

assert.deepEqual(D.lugarDelDia('2027-01-09'), { fecha: '2027-01-09', anio: '2027', mes: '01 - enero', dia: '2027-01-09 (sábado)', diaSemana: 'sábado', mesTxt: '2027-01 enero' });
ok('cada fecha cae en RESERVAS/año/"MM - mes"/"AAAA-MM-DD (día)"');

const M = (await call(app, { method: 'POST', body: { accion: 'setup', clave: 'clave-de-prueba', nombre: 'Dueño Uno', correo: 'd@x.cl', password: 'clavelarga1' } })).json.token;
const nueva = b => call(reservas, { method: 'POST', body: { telefono: '+56911112222', correo: 'a@x.cl', horario: '14:00', personas: 3, plan: 'Rafting clásico', cupoWeb: true, ...b } });
const r1 = (await nueva({ nombre: 'Ana Pérez', fecha: '2027-01-09' })).json.id;
assert.equal(recibido.length, 0, 'sin Drive conectado no se envía nada');
assert.equal((await q`select drive_en from reservas where id = ${r1}`)[0].drive_en, null);
ok('sin Drive conectado la reserva queda pendiente');

await call(app, { method: 'POST', body: { accion: 'respaldo_config', url: URL_OK }, token: M });
assert.ok(await espera(() => de('reserva', r1).length === 1), 'al conectar se envían las pendientes');
const e = de('reserva', r1)[0];
assert.equal(e.dia, '2027-01-09 (sábado)'); assert.equal(e.mes, '01 - enero'); assert.equal(e.anio, '2027');
const fila = Object.fromEntries(D.COLUMNAS.map((c, i) => [c, e.fila[i]]));
assert.deepEqual([fila['Fecha salida'], fila['Día de la semana'], fila['Horario'], fila['Personas'], fila['Estado'], fila['Origen'], fila['Fichas faltantes']],
  ['2027-01-09', 'sábado', '14:00', 3, 'Nueva', 'Reserva web', 3]);
assert.ok(!e.fila.includes('+56911112222') && !e.fila.includes('a@x.cl'), 'la fila de análisis no lleva contacto');
const dia = Object.fromEntries(D.COLUMNAS_DIA.map((c, i) => [c, e.filaDia[i]]));
assert.deepEqual([dia['Horario'], dia['Titular'], dia['Teléfono']], ['14:00', 'Ana Pérez', "'+56911112222"], 'el teléfono va como texto (apóstrofo: Sheets no lo toma como fórmula)');
ok('envía planilla del día (con contacto) y fila de análisis (sin contacto)');

const r2 = (await nueva({ nombre: 'Luis Soto', fecha: '2027-01-10', horario: '11:00' })).json.id;
assert.ok(await espera(() => de('reserva', r2).length === 1), 'la reserva nueva se envía sola');
await call(reservas, { method: 'PATCH', body: { id: r2, estado: 'cancelada' }, token: 'clave-de-prueba' });
assert.ok(await espera(() => de('reserva', r2).length === 2));
assert.equal(de('reserva', r2)[1].fila[D.COLUMNAS.indexOf('Estado')], 'Cancelada');
ok('reserva nueva y cambio de estado se reenvían (el script reemplaza por ID)');

const [t] = await q`select token from reservas where id = ${r1}`;
const fb = { nombre: 'Ana Pérez Soto', documento: '12.345.678-5', nacimiento: '1990-01-01', telefono: '+56 9 1234 5678', correo: 'ana@x.cl', nacionalidad: 'chilena',
  emergencia: 'Marta 999', medico: 'ninguna', consentimiento: true, consentTexto: 'Declaro…', firma: 'Ana Pérez Soto', idiomaFicha: 'ES', sabeNadar: true, usoImagen: true, r: t.token };
assert.equal((await call(ficha, { method: 'POST', body: fb })).status, 201);
assert.ok(await espera(() => de('reserva', r1).length === 2 && recibido.some(x => x.accion === 'ficha')));
assert.equal(de('reserva', r1)[1].fila[D.COLUMNAS.indexOf('Fichas llenas')], 1);
const f = recibido.find(x => x.accion === 'ficha');
assert.equal(f.dia, '2027-01-09 (sábado)', 'la ficha va a la planilla del día de su reserva'); assert.equal(f.carpeta, '2027-01-09');
assert.equal(f.columnasDia.length, f.filaDia.length + 1, 'la última columna (PDF) la llena el script');
ok('una ficha nueva actualiza las fichas llenas de su reserva y entra a la planilla del día');

viejo = true; recibido = [];
await q`update reservas set drive_en = null`;
const p = await call(app, { method: 'POST', body: { accion: 'fichas_drive' }, token: M });
assert.equal(p.status, 200); assert.equal(de('reserva', r1).length + de('reserva', r2).length, 1, 'con un script viejo no insiste con las demás');
assert.match(p.json.reservasDrive.error, /versión antigua/);
ok('si el script pegado es la versión antigua, avisa que hay que copiar el código nuevo');

viejo = false; recibido = [];
const c = await call(cron, {});
assert.equal(c.json.reservas.enviadas, 2); assert.equal(c.json.reservas.pendientes, 0);
ok('el cron diario reintenta las reservas pendientes');

recibido = [];
await call(app, { method: 'POST', body: { accion: 'respaldo_config', url: URL_OK }, token: M });
assert.ok(await espera(() => de('reserva', r1).length === 1 && de('reserva', r2).length === 1 && recibido.some(x => x.accion === 'ficha')), 'al reconectar se reenvía todo');
ok('al guardar de nuevo la conexión se reenvían todas las reservas y fichas a la estructura nueva');
