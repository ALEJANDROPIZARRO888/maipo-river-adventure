// Pago con Mercado Pago: apagado por defecto, monto exacto calculado en el servidor, aviso verificado contra la API, confirmación
// automática una sola vez, devoluciones, reservas sin pagar que se eliminan y reservas manuales.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { imp, montar } from './_db.mjs';
const { q } = await montar();
process.env.RESEND_API_KEY = 'x'; delete process.env.MP_ACCESS_TOKEN; delete process.env.MP_WEBHOOK_SECRET;
const correos = [], prefs = [], hoja = [], pagos = {}; let mpCaido = false, sitio = 'MLC';
globalThis.fetch = async (u, o = {}) => {
  u = String(u); const r = (status, j) => ({ ok: status < 400, status, json: async () => j, text: async () => JSON.stringify(j) });
  if (u.includes('resend')) { correos.push(JSON.parse(o.body)); return r(200, {}); }
  if (u.includes('script.google')) { hoja.push(JSON.parse(o.body)); return r(200, { ok: true }); }
  if (u.includes('api.mercadopago.com')) {
    if (mpCaido) return r(500, { message: 'caído' });
    assert.equal(o.headers.Authorization, 'Bearer APP_USR-prueba');
    if (u.endsWith('/users/me')) return r(200, { nickname: 'MAIPORIVER', email: 'm@x.cl', site_id: sitio });
    if (u.endsWith('/checkout/preferences')) { prefs.push(JSON.parse(o.body)); return r(201, { id: 'p', init_point: 'https://www.mercadopago.cl/checkout/v1/redirect?pref_id=p' + prefs.length }); }
    const s = /search\?external_reference=(.+)$/.exec(u); if (s) return r(200, { results: Object.values(pagos).filter(p => p.external_reference === s[1]) });
    const p = pagos[u.split('/').pop()]; return p ? r(200, p) : r(404, {});
  }
  return r(200, { ok: true });
};
const reservas = (await imp('api/reservas.js')).default, app = (await imp('api/app.js')).default, aviso = (await imp('api/mp.js')).default;
async function call(h, { method = 'GET', query = {}, body, token, headers = {} } = {}) {
  const req = { method, query, body, headers: { host: 'maipo.test', 'x-forwarded-for': '1.1.1.1', ...headers, ...(token ? { authorization: 'Bearer ' + token } : {}) } };
  let status = 200, json; const res = { setHeader() {}, end() {}, status(c) { status = c; return res; }, json(j) { json = j; return res; } };
  await h(req, res); return { status, json };
}
let n = 0; const ok = m => console.log('  ok', ++n, '-', m);
const M = (await call(app, { method: 'POST', body: { accion: 'setup', clave: 'clave-de-prueba', nombre: 'Dueño Uno', correo: 'd@x.cl', password: 'clavelarga1' } })).json.token;
const datos = { nombre: 'Giulia Rossi', telefono: '+56911112222', correo: 'g@x.it', fecha: '2027-02-10', horario: '11:00', personas: 3, plan: 'Sección completa (San Alfonso – Las Paulonias) $45.000 CLP p/p', cupoWeb: true, idioma: 'it' };
const post = (body, token) => call(reservas, { method: 'POST', body, token });
const ver = (t, x = {}) => call(reservas, { query: { pago: t, ...x } }).then(r => r.json);
const pago = (id, rid, monto, status = 'approved', x = {}) => { pagos[id] = { id, status, transaction_amount: monto, transaction_amount_refunded: 0, currency_id: 'CLP', external_reference: 'maipo-' + rid, ...x }; };
const avisar = id => call(aviso, { method: 'POST', query: { 'data.id': String(id), type: 'payment' }, body: {} });
const fila = async id => (await q`select estado, abonado, pago_aviso from reservas where id = ${id}`)[0];
const confirmadas = () => correos.filter(c => /confirmed/.test(c.subject)).length;

let r = await post(datos); const vieja = r.json.id;
assert.deepEqual([r.status, r.json.pagoUrl, r.json.initPoint, prefs.length], [201, null, null, 0]);
assert.equal((await post({ accion: 'abono_config', activo: true }, M)).status, 409, 'sin clave no se enciende');
process.env.MP_ACCESS_TOKEN = 'APP_USR-prueba';
assert.equal((await post({ accion: 'abono_config', activo: true })).status, 401);
sitio = 'MLA'; assert.equal((await post({ accion: 'abono_config', activo: true }, M)).status, 409); sitio = 'MLC';
assert.equal((await call(reservas, { query: { abono: '1' } })).json.activo, false);
r = await post({ accion: 'abono_config', activo: true }, M); assert.deepEqual([r.json.abono.activo, r.json.abono.cuenta], [true, 'MAIPORIVER · m@x.cl']);
assert.ok(!('cuenta' in (await call(reservas, { query: { abono: '1' } })).json), 'la cuenta no se muestra al público');
ok('apagado por defecto; solo un admin lo enciende, con la clave conectada y de una cuenta chilena');

r = await post({ ...datos, plan: datos.plan.replace('45.000', '1.000') }); const A = r.json.id, tk = r.json.pagoUrl.split('r=')[1];
assert.match(r.json.initPoint, /^https:\/\/www\.mercadopago\.cl\//);
let p = prefs.at(-1);
assert.deepEqual([p.items[0].unit_price, p.items[0].quantity, p.items[0].currency_id, p.external_reference, p.auto_return, p.expires], [67500, 1, 'CLP', 'maipo-' + A, 'approved', true]);
assert.equal(p.items[0].title, 'Rafting Sección completa · 3 personas · abono'); assert.equal(p.notification_url, 'https://maipo.test/api/mp'); assert.match(p.expiration_date_to, /\+00:00$/);
await post({ ...datos, pago: 'total' }); assert.equal(prefs.at(-1).items[0].unit_price, 135000);
ok('pasa directo a Mercado Pago con el monto exacto (50% o total) aunque el navegador mande otro precio');

correos.length = 0;
pago(1, A, 67500, 'in_process'); await avisar(1); assert.deepEqual([(await fila(A)).estado, (await fila(A)).pago_aviso.monto], ['nueva', 67500]);
pago(1, A, 67500); await Promise.all([avisar(1), avisar(1), avisar(1)]); await avisar(1);
assert.deepEqual([(await fila(A)).estado, (await fila(A)).abonado, (await fila(A)).pago_aviso], ['confirmada', 67500, null]);
assert.equal(confirmadas(), 1, 'un solo correo aunque avise cuatro veces');
assert.equal((correos.find(c => /confirmed/.test(c.subject)).html.match(/\$67\.500/g) || []).length, 6);
ok('el pago aprobado confirma la reserva sola, una vez, y el correo trae pagado y saldo');

for (const x of [{ query: { topic: 'payment', id: '1' } }, { query: { type: 'payment', 'data.id': '../users' } }, { query: {} }]) assert.equal((await call(aviso, { method: 'POST', body: {}, ...x })).status, 200);
pago(2, A, 5000, 'approved', { currency_id: 'USD' }); await avisar(2); pago(3, 99999, 5000); await avisar(3);
pago(4, A, 5000, 'approved', { external_reference: 'otra-tienda-1' }); await avisar(4); pago(5, A, 67500, 'rejected'); await avisar(5);
assert.equal((await fila(A)).abonado, 67500);
process.env.MP_WEBHOOK_SECRET = 's'; assert.equal((await avisar(1)).status, 401);
const firma = createHmac('sha256', 's').update('id:1;request-id:abc;ts:9;').digest('hex');
assert.equal((await call(aviso, { method: 'POST', query: { 'data.id': '1', type: 'payment' }, body: {}, headers: { 'x-request-id': 'abc', 'x-signature': `ts=9,v1=${firma}` } })).status, 200);
delete process.env.MP_WEBHOOK_SECRET; mpCaido = true; assert.equal((await avisar(1)).status, 500, 'para que Mercado Pago reintente'); mpCaido = false;
ok('ignora avisos falsos, ajenos, rechazados o en otra moneda; valida la firma si está configurada');

r = await post({ accion: 'pago_crear', r: tk, modo: 'total' }); assert.equal(prefs.at(-1).items[0].unit_price, 67500); assert.ok(!prefs.at(-1).expires);
pago(6, A, 67500); assert.equal((await ver(tk, { mp: '1' })).abonado, 135000, 'al volver se revisa aunque el aviso no llegue');
await avisar(6); assert.equal((await fila(A)).abonado, 135000);
assert.equal((await post({ accion: 'pago_crear', r: tk, modo: 'total' })).status, 409);
pagos[6].status = 'refunded'; pagos[6].transaction_amount_refunded = 67500; await avisar(6); assert.equal((await fila(A)).abonado, 67500);
ok('el saldo se paga después; una devolución hecha en Mercado Pago se descuenta sola');

process.env.SHEET_SYNC_KEY = 'k';
const nueva = async x => (await post({ ...datos, ...x })).json.id;
const S = await nueva({ nombre: 'Sin Pago' }), P = await nueva({ nombre: 'Aviso Perdido' }), E = await nueva({ nombre: 'En Plazo' });
assert.equal((await call(reservas, { method: 'PATCH', body: { id: S, estado: 'confirmada' }, token: M })).status, 409);
await q`update reservas set pago_vence = now() - interval '20 minutes' where id in (${S}, ${P})`; pago(7, P, 67500);
mpCaido = true; await call(reservas, { query: { abono: '1' } }); assert.equal((await fila(S)).estado, 'nueva', 'sin poder consultar, no elimina'); mpCaido = false;
correos.length = hoja.length = 0; await Promise.all([1, 2].map(() => call(reservas, { query: { abono: '1' } })));
assert.deepEqual([(await fila(S)).estado, (await fila(P)).estado, (await fila(E)).estado, (await fila(vieja)).estado], ['cancelada', 'confirmada', 'nueva', 'nueva']);
assert.deepEqual(hoja.map(x => x.delta), [-3], 'libera el cupo una sola vez'); assert.equal(correos.filter(x => /se liberó/.test(x.subject)).length, 1);
pago(8, S, 67500); await avisar(8); assert.deepEqual([(await fila(S)).estado, (await fila(S)).abonado], ['cancelada', 67500]);
assert.equal((await q`select count(*)::int as n from avisos where titulo like '%reserva cancelada%'`)[0].n, 1);
ok('la que no paga se elimina una vez y libera su cupo; rescata pagos con aviso perdido y alerta si pagan una cancelada');

const man = { ...datos, correo: 'grupo@x.cl', nombre: 'Grupo Uno', personas: 4 }; correos.length = 0;
let g = await post(man, M); assert.equal((await fila(g.json.id)).estado, 'nueva'); assert.ok(/Paga tu abono/.test(correos.find(x => x.to.includes('grupo@x.cl')).subject));
g = await post({ ...man, abonado: '90.000' }, M); assert.equal((await fila(g.json.id)).estado, 'confirmada');
assert.equal((await call(reservas, { method: 'PATCH', body: { id: E, abonado: 67500 }, token: M })).status, 200); assert.equal((await fila(E)).estado, 'confirmada');
assert.equal((await post({ ...datos, plan: 'Aún no lo sé, recomiéndenme' })).status, 400);
ok('las manuales también piden el 50%; el efectivo o la transferencia se registran a mano');
mpCaido = true; r = await post(datos); assert.deepEqual([r.status, r.json.initPoint, !!r.json.pagoUrl], [201, null, true]); mpCaido = false;
await post({ accion: 'abono_config', activo: false }, M); g = await post(man, M); assert.equal((await fila(g.json.id)).estado, 'confirmada');
ok('si Mercado Pago falla al crear el cobro queda la página de pago; al apagarlo todo vuelve a como era');
console.log(`pago en línea: ${n} grupos de pruebas OK`);
