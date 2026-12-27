// Abono en línea: apagado por defecto, monto calculado en el servidor, aviso del cliente, registro del admin y confirmación.
import assert from 'node:assert/strict';
import { imp, montar } from './_db.mjs';
const { q } = await montar();
process.env.RESEND_API_KEY = 'x';
const correos = []; globalThis.fetch = async (u, o) => { if (String(u).includes('resend')) correos.push(JSON.parse(o.body)); return { ok: true, status: 200, json: async () => ({ ok: true }), text: async () => '{"ok":true}' }; };
const reservas = (await imp('api/reservas.js')).default, app = (await imp('api/app.js')).default;
async function call(h, { method = 'GET', query = {}, body, token } = {}) {
  const req = { method, query, body, headers: { host: 'maipo.test', 'x-forwarded-for': '1.1.1.1', ...(token ? { authorization: 'Bearer ' + token } : {}) } };
  let status = 200, json; const res = { setHeader() {}, end() {}, status(c) { status = c; return res; }, json(j) { json = j; return res; } };
  await h(req, res); return { status, json };
}
let n = 0; const ok = m => console.log('  ok', ++n, '-', m);
const M = (await call(app, { method: 'POST', body: { accion: 'setup', clave: 'clave-de-prueba', nombre: 'Dueño Uno', correo: 'd@x.cl', password: 'clavelarga1' } })).json.token;
const datos = { nombre: 'Giulia Rossi', telefono: '+56911112222', correo: 'g@x.it', fecha: '2027-02-10', horario: '11:00', personas: 3, plan: 'Sección completa (San Alfonso – Las Paulonias) $45.000 CLP p/p', cupoWeb: true, idioma: 'it' };
const post = (body, token) => call(reservas, { method: 'POST', body, token });
const pago = t => call(reservas, { query: { pago: t } }).then(r => r.json);

assert.equal((await call(reservas, { query: { abono: '1' } })).json.activo, false);
let r = await post(datos); assert.equal(r.status, 201); assert.equal(r.json.pagoUrl, null);
let tk = r.json.fichaUrl.split('r=')[1];
assert.equal((await post({ accion: 'pago_aviso', r: tk, monto: 67500 })).status, 409);
assert.ok(!correos.some(c => /Pagar abono/.test(c.html)));
ok('apagado por defecto: la reserva funciona como siempre y no se aceptan avisos de pago');

assert.equal((await post({ accion: 'abono_config', activo: true })).status, 401);
assert.equal((await post({ accion: 'abono_config', link: 'https://evil.com/mpago.la' }, M)).status, 400);
assert.equal((await post({ accion: 'abono_config', activo: true }, M)).json.abono.link, 'https://link.mercadopago.cl/maiporiveradventures');
ok('solo un admin lo enciende; rechaza links que no son de Mercado Pago');

correos.length = 0;
r = await post({ ...datos, plan: datos.plan.replace('45.000', '1.000') }); tk = r.json.pagoUrl.split('r=')[1];
let p = await pago(tk);
assert.deepEqual([p.total, p.minimo, p.abonado, p.activo, p.nombre, p.plan], [135000, 67500, 0, true, 'Giulia', 'Sección completa (San Alfonso – Las Paulonias)']);
assert.ok(correos.find(c => c.to.includes('g@x.it')).html.includes('$67.500'));
ok('el monto sale de la tabla del servidor aunque el navegador mande otro precio; el correo lleva el abono');

for (const m of [0, 500, 135001, 'x']) assert.equal((await post({ accion: 'pago_aviso', r: tk, monto: m })).status, 400);
assert.equal((await post({ accion: 'pago_aviso', r: tk, monto: 67500, operacion: '123<b>' })).status, 200);
await post({ accion: 'pago_aviso', r: tk, monto: 67500 });
assert.equal((await q`select count(*)::int as n from avisos where tipo = 'abono'`)[0].n, 1, 'el doble toque avisa una vez');
p = await pago(tk); assert.deepEqual([p.avisado, p.abonado, p.estado], [67500, 0, 'nueva']);
ok('"Ya pagué" avisa al equipo, pero no cuenta como pagado ni confirma');

const id = r.json.id, patch = (b, t = M) => call(reservas, { method: 'PATCH', body: { id, ...b }, token: t });
assert.equal((await patch({ abonado: 1000 }, null)).status, 401);
assert.equal((await patch({ abonado: 200000 })).status, 400);
assert.equal((await patch({ abonado: 50000 })).json.confirmada, false); assert.equal((await pago(tk)).estado, 'nueva');
correos.length = 0;
assert.equal((await patch({ abonado: 67500 })).json.ok, true);
p = await pago(tk); assert.deepEqual([p.estado, p.abonado, p.avisado], ['confirmada', 67500, 0]);
const c = correos.find(x => /confermata/.test(x.subject)); assert.ok(c.html.includes('Pagamento ricevuto') && (c.html.match(/\$67\.500/g) || []).length === 6);
ok('bajo el mínimo no confirma; al cubrirlo confirma y el correo trae pagado y saldo');

const fila = (await call(reservas, { token: M })).json; const f = fila.reservas.find(x => x.id === id);
assert.deepEqual([f.abonado, f.abono_min, f.idioma, fila.abono.activo], [67500, 67500, 'it', true]);
assert.equal((await post({ ...datos, plan: 'Aún no lo sé, recomiéndenme' })).status, 400);
assert.equal((await call(reservas, { query: { pago: 'no-existe' } })).status, 404);
ok('la lista del equipo trae el pago; sin plan con precio no se puede reservar');
// ---- Sin abono no hay reserva
const vieja = (await q`select id from reservas where pago_vence is null and estado = 'nueva' order by id limit 1`)[0].id; // creada con el cobro apagado
const nueva = async x => { const r = await post({ ...datos, ...x }); return { id: r.json.id, tk: r.json.pagoUrl.split('r=')[1] }; };
const A = await nueva({ nombre: 'Sin Pago' }), B = await nueva({ nombre: 'Aviso Hecho' }), C = await nueva({ nombre: 'En Plazo' });
assert.equal((await call(reservas, { method: 'PATCH', body: { id: A.id, estado: 'confirmada' }, token: M })).status, 409);
await post({ accion: 'pago_aviso', r: B.tk, monto: 67500 });
await q`update reservas set pago_vence = now() - interval '1 minute' where id in (${A.id}, ${B.id})`;
process.env.SHEET_SYNC_KEY = 'k'; const pub = globalThis.fetch, hoja = [];
globalThis.fetch = async (u, o) => { if (String(u).includes('script.google')) hoja.push(JSON.parse(o.body)); return pub(u, o); };
correos.length = 0;
await Promise.all([call(reservas, { query: { abono: '1' } }), call(reservas, { query: { abono: '1' } })]);
const est = async i => (await q`select estado from reservas where id = ${i}`)[0].estado;
assert.deepEqual([await est(A.id), await est(B.id), await est(C.id), await est(vieja)], ['cancelada', 'nueva', 'nueva', 'nueva']);
assert.deepEqual(hoja.map(x => x.delta), [-3], 'libera el cupo una sola vez');
assert.equal(correos.filter(x => /se liberó/.test(x.subject)).length, 1);
ok('la que no paga ni avisa a tiempo se elimina una vez y libera su cupo; no toca las avisadas, en plazo ni anteriores al cobro');

const man = { ...datos, correo: 'grupo@x.cl', nombre: 'Grupo Uno', personas: 4 }; correos.length = 0;
let g = await post(man, M); assert.equal(await est(g.json.id), 'nueva'); assert.ok(g.json.pagoUrl);
assert.ok(/Paga tu abono/.test(correos.find(x => x.to.includes('grupo@x.cl')).subject));
g = await post({ ...man, abonado: '90.000' }, M); assert.equal(await est(g.json.id), 'confirmada'); assert.equal(g.json.pagoUrl, null);
assert.equal((await post({ ...man, abonado: 999999 }, M)).status, 400);
ok('las reservas manuales también piden el 50%: sin él quedan por pagar con su link');
await post({ accion: 'abono_config', activo: false }, M);
g = await post(man, M); assert.equal(await est(g.json.id), 'confirmada');
ok('al apagarlo, todo vuelve a como era');
console.log(`abono: ${n} grupos de pruebas OK`);
