// Ficha con la plantilla oficial (ES/EN): datos nuevos (peso, 2 contactos, salud Sí/No, embarque, datos personales),
// validación, compatibilidad con el formato anterior y PDF con el diseño de la plantilla que va al Drive.
import assert from 'node:assert/strict';
import { imp, montar } from './_db.mjs';

const { q } = await montar();
const app = (await imp('api/app.js')).default;
const ficha = (await imp('api/ficha.js')).default;
const D = await imp('api/_fichasDrive.js');
const P = await imp('api/_fichaPdf.js');
const { PDFDocument } = await import('pdf-lib');

const URL_OK = 'https://script.google.com/macros/s/AKfyc_prueba-123/exec';
let recibido = [];
globalThis.fetch = async (url, opt) => {
  const d = JSON.parse(opt.body); recibido.push(d);
  return { status: 200, text: async () => JSON.stringify(d.accion === 'ficha' ? { ok: true, url: 'https://drive.google.com/file/d/F' + d.id } : { ok: true, url: 'https://docs.google.com/x' }) };
};
async function call(h, { method = 'GET', query = {}, body, token } = {}) {
  const req = { method, query, body, headers: { host: 'maipo.test', 'x-forwarded-for': '2.2.2.' + Math.floor(Math.random() * 200), ...(token ? { authorization: 'Bearer ' + token } : {}) } };
  let status = 200, json; const res = { setHeader() {}, end() {}, status(c) { status = c; return res; }, json(j) { json = j; return res; } };
  await h(req, res); return { status, json };
}
const post = (accion, token, b = {}) => call(app, { method: 'POST', body: { accion, ...b }, token });
const espera = async (cond, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await cond()) return true; await new Promise(r => setTimeout(r, 30)); } return false; };
let n = 0; const ok = m => console.log('  ok', ++n, '-', m);

const FIRMA = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const no = { v: false, d: '' };
const salud = Object.fromEntries(P.SALUD.map(k => [k, no]));
const base = {
  nombre: 'Camila Soto Pérez', rut: '18.234.567-9', nacimiento: '1994-03-12', telefono: '+56 9 8765 4321', email: 'camila@x.cl', nacionalidad: 'Chilena',
  idioma: 'Español', peso: '64,5', embarque: 'san_alfonso', salida: '2026-12-26 11:00',
  contactos: [{ nombre: 'Jorge Soto', parentesco: 'Padre', telefono: '+56 9 1111 2222' }, { nombre: 'Ana Pérez', parentesco: 'Madre', telefono: '+56 9 3333 4444' }],
  emergencia: 'Jorge Soto (Padre) +56 9 1111 2222',
  salud: { ...salud, nada: { v: true }, alergias: { v: true, d: 'Penicilina' }, cronica: { v: true, d: 'Asma leve' } },
  usoImagen: false, consentDatos: true, consentimiento: true, consentTexto: 'Yo, Camila…', firma: 'Camila Soto Pérez', firmaImg: FIRMA, idiomaFicha: 'ES'
};

// ---- Validación de lo nuevo
const malo = async (cambio, campo) => {
  const r = await call(ficha, { method: 'POST', body: { ...base, ...cambio } });
  assert.equal(r.status, 400, 'debió rechazar: ' + campo); assert.ok(r.json.campos.includes(campo), `${campo} en ${r.json.campos}`);
};
await malo({ peso: '' }, 'peso');
await malo({ peso: '900' }, 'peso');
await malo({ contactos: [] , emergencia: '' }, 'contacto');
await malo({ contactos: [{ nombre: 'Jorge', telefono: '12' }] }, 'contacto');
await malo({ salud: { ...base.salud, seguro: { v: null } } }, 'salud_seguro');
await malo({ salud: { ...base.salud, medicamentos: { v: true, d: '' } } }, 'salud_medicamentos');
await malo({ usoImagen: undefined }, 'imagen');
await malo({ consentDatos: false }, 'datos');
await malo({ nacimiento: '2012-05-02', apoderado: '', apoderadoRut: '' }, 'apoderado');
assert.equal((await q`select count(*)::int as n from fichas`)[0].n, 0);
ok('rechaza peso, contacto de urgencia, salud sin responder o sin especificar, imagen y datos sin marcar, y menor sin tutor');

// ---- Guarda todo
let r = await call(ficha, { method: 'POST', body: base });
assert.equal(r.status, 201);
let [f] = await q`select * from fichas order by id desc limit 1`;
assert.equal(Number(f.peso), 64.5); assert.equal(f.embarque, 'san_alfonso'); assert.equal(f.consent_datos, true); assert.equal(f.uso_imagen, false);
assert.equal(f.contactos.length, 2); assert.equal(f.contactos[1].parentesco, 'Madre');
assert.equal(f.salud.alergias.d, 'Penicilina'); assert.equal(f.salud.seguro.v, false);
assert.equal(f.sabe_nadar, true, 'sabe nadar sale de la declaración de salud');
assert.equal(f.medico, 'Alergias: Penicilina; Enfermedad crónica: Asma leve', 'el resumen médico de siempre se arma con los "Sí"');
assert.equal(f.emergencia_nombre, 'Jorge Soto (Padre) +56 9 1111 2222');
ok('guarda peso, embarque, 2 contactos, salud Sí/No con detalle y consentimiento de datos; arma sabe nadar y resumen médico');

const menor = await call(ficha, { method: 'POST', body: { ...base, nombre: 'Tomás Soto', firma: 'Jorge Soto Ruiz', nacimiento: '2012-05-02', apoderado: 'Jorge Soto Ruiz', apoderadoRut: '9.876.543-2', apoderadoParentesco: 'Padre', idiomaFicha: 'EN' } });
assert.equal(menor.status, 201);
const [fm] = await q`select menor, apoderado from fichas order by id desc limit 1`;
assert.deepEqual([fm.menor, fm.apoderado], [true, { nombre: 'Jorge Soto Ruiz', rut: '9.876.543-2', parentesco: 'Padre' }]);
const vieja = await call(ficha, { method: 'POST', body: { nombre: 'Juan Pérez Rojas', rut: '12.345.678-5', nacimiento: '1980-01-01', telefono: '+56911112222', email: 'j@x.cl',
  emergencia: 'María 999', medico: 'Hipertensión', sabeNadar: false, usoImagen: true, consentimiento: true, firma: 'Juan Pérez Rojas', idiomaFicha: 'ES' } });
assert.equal(vieja.status, 201, 'el formato anterior (página en caché) se sigue aceptando');
ok('menor con tutor y parentesco; el formato anterior de ficha sigue funcionando');

// ---- Italiano
r = await call(ficha, { method: 'POST', body: { ...base, nombre: 'Giulia Rossi', firma: 'Giulia Rossi', idioma: 'Italiano', idiomaFicha: 'IT' } });
assert.equal(r.status, 201);
const [fi] = await q`select * from fichas order by id desc limit 1`;
assert.equal(fi.idioma_ficha, 'IT');
assert.deepEqual([P.datosPdf(fi).lang, P.datosPdf(fi).idioma], ['IT', 'it']);
assert.equal(P.datosPdf({ ...fi, idioma_ficha: 'XX' }).lang, 'ES', 'un idioma desconocido cae en español');
assert.equal(D.idioma('Italiano'), 'Italiano');
ok('ficha en italiano: se guarda como IT y su PDF sale en italiano');

// ---- PDF con el diseño de la plantilla
const lee = async buf => { const d = await PDFDocument.load(buf); return d.getPageCount(); };
const todas = await q`select f.*, null as titular from fichas f order by id`;
for (const x of todas) {
  const buf = await P.pdfFicha(x, { fecha: '2026-12-26', horario: '11:00', cuando: '14-12-2026 10:00' });
  assert.equal(buf.slice(0, 5).toString(), '%PDF-'); assert.equal(await lee(buf), 1, 'una sola hoja carta');
}
const d1 = P.datosPdf(todas[0]), d3 = P.datosPdf(todas[2]);
assert.deepEqual([d1.lang, d1.idioma, d1.embarque, d1.contactos.length, d1.salud.cronica.d], ['ES', 'es', 'san_alfonso', 2, 'Asma leve']);
assert.equal(P.datosPdf(todas[1]).lang, 'EN');
assert.deepEqual([d3.salud.nada.v, d3.salud.otros.d, d3.contactos[0].nombre], [false, 'Hipertensión', 'María 999'], 'la ficha antigua se lleva a la plantilla');
assert.equal(P.embarqueDe('melocoton_san_jose'), 'melocoton'); assert.equal(P.embarqueDe('Sección completa'), 'san_alfonso');
assert.equal(P.limpio('Ñandú 😀 “ok” ā'), 'Ñandú ? “ok” a', 'caracteres que la fuente no tiene no rompen el PDF');
const largo = await P.pdfFicha({ ...todas[0], salud: Object.fromEntries(P.SALUD.map(k => [k, { v: true, d: 'x'.repeat(200) }])), acompanantes: 'y '.repeat(150) }, {});
assert.ok(await lee(largo) >= 1);
ok('PDF de una hoja en ES y EN (también para fichas antiguas) y no se rompe con textos largos o emojis');

// ---- Va al Drive como PDF listo (y HTML de respaldo para un script antiguo)
const M = (await post('setup', null, { clave: 'clave-de-prueba', nombre: 'Dueño Uno', correo: 'd@x.cl', password: 'clavelarga1' })).json.token;
await post('respaldo_config', M, { url: URL_OK });
assert.ok(await espera(() => recibido.filter(x => x.accion === 'ficha').length >= 3));
const e = recibido.find(x => x.accion === 'ficha' && x.id === todas[0].id);
const pdf = Buffer.from(e.pdf, 'base64');
assert.equal(pdf.slice(0, 5).toString(), '%PDF-'); assert.equal(await lee(pdf), 1);
assert.ok(e.html && e.html.includes('Camila'), 'sigue el HTML de respaldo');
assert.equal(e.carpeta, '2026-12-26'); assert.equal(e.anio, '2026');
ok('al Drive va el PDF de la plantilla en la misma carpeta de siempre (FICHA DE PASAJERO/año/fecha)');

// ---- El correo lleva el PDF adjunto
const L = await imp('api/_lib.js');
assert.match(String(L.sendMail), /attachments/);
const src = (await import('node:fs')).readFileSync(new URL('../../api/ficha.js', import.meta.url), 'utf8');
assert.equal(src.match(/attachments: adjuntos/g).length, 2, 'pasajero y empresa reciben la ficha en PDF');
ok('los correos de la ficha llevan el PDF adjunto');

// ---- La app del equipo descarga la ficha en PDF
async function bajar(token, id) {
  const req = { method: 'GET', query: { pdf: String(id) }, headers: { host: 'maipo.test', ...(token ? { authorization: 'Bearer ' + token } : {}) } };
  const out = { status: 200, headers: {} };
  const res = { setHeader(k, v) { out.headers[k.toLowerCase()] = v; }, set statusCode(c) { out.status = c; }, end(b) { out.body = b; }, status(c) { out.status = c; return res; }, json(j) { out.json = j; return res; } };
  await ficha(req, res); return out;
}
assert.equal((await bajar(null, todas[0].id)).status, 401);
const pd = await bajar(M, todas[0].id);
assert.equal(pd.headers['content-type'], 'application/pdf'); assert.equal(await lee(pd.body), 1);
assert.equal((await bajar(M, 99999)).status, 404);
const lista = (await call(ficha, { query: { lista: '1' }, token: M })).json.fichas;
assert.equal(Number(lista.find(x => x.id === todas[0].id).peso), 64.5);
ok('la app del equipo ve los datos nuevos y descarga la ficha firmada en PDF (solo con sesión)');

process.exit(0);
