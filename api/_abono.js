// Cobro del abono con Mercado Pago (Checkout Pro), conectado a la cuenta de la empresa con MP_ACCESS_TOKEN (variable de Vercel).
//   1. El cliente reserva, elige pagar el 50% o el total y pasa directo a Mercado Pago con el monto exacto ya puesto.
//   2. Mercado Pago avisa a /api/mp. El aviso no se cree a ciegas: el pago se consulta en su API con el token.
//   3. Aprobado: se suma a reservas.abonado (una sola vez por pago) y, si cubre el mínimo, la reserva se confirma y sale el correo.
// Se enciende y apaga desde la app (Reservas). Apagado o sin token, la web recibe reservas como siempre, sin pago en línea.
// Encendido, ninguna reserva se confirma sin el mínimo, y la que no paga en su plazo se cancela sola y libera el cupo (expirarSinAbono:
// corre al abrir la web, al reservar, al ver Reservas y en el cron diario). Las creadas con el cobro apagado no se tocan.
import { sendMail, emailShell, syncCupos, esc, fmtFecha } from './_lib.js';
import { reservaCambio } from './_reservasDrive.js';
import { confirmarPagada } from './_confirmacion.js';

export const PCT = 50;
export const HORAS_WEB = 2, HORAS_MANUAL = 24; // plazo para pagar el abono
export const minimo = monto => Math.ceil((Number(monto) || 0) * PCT / 100);
const F = (status, msg) => Object.assign(new Error(msg), { status });

const token = () => (process.env.MP_ACCESS_TOKEN || '').trim();
export async function mp(ruta, body) {
  const r = await fetch('https://api.mercadopago.com' + ruta, { method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(9000),
    headers: { Authorization: 'Bearer ' + token(), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(`Mercado Pago respondió ${r.status}: ${String(j.message || j.error || '').slice(0, 200)}`), { mp: r.status });
  return j;
}

let _listo;
export function ensurePagos(q) {
  return (_listo ||= (async () => { await q`create table if not exists pagos_mp (
    id text primary key, reserva_id int not null references reservas(id) on delete cascade, estado text not null,
    neto int not null default 0, aplicado int not null default 0, creado timestamptz not null default now())`; })().catch(e => { _listo = undefined; throw e; }));
}

export async function abonoConf(q) {
  const [r] = await q`select v from config where k = 'abono'`;
  let c = {}; try { c = r ? JSON.parse(r.v) : {}; } catch {}
  return { activo: c.activo === true && !!token(), conectada: !!token(), cuenta: token() ? c.cuenta || null : null, pct: PCT };
}
// Encender comprueba la clave y guarda a qué cuenta llega el dinero, para que el admin la vea.
export async function guardarAbono(q, { activo }) {
  let cuenta = (await abonoConf(q)).cuenta;
  if (activo === true) {
    if (!token()) throw F(409, 'Falta conectar Mercado Pago: agrega MP_ACCESS_TOKEN en Vercel y vuelve a publicar.');
    let u; try { u = await mp('/users/me'); } catch (e) { throw F(409, e.mp === 401 || e.mp === 403 ? 'Mercado Pago rechazó la clave. Revisa que MP_ACCESS_TOKEN sea el Access Token de producción.' : 'Mercado Pago no respondió. Intenta de nuevo.'); }
    if (u.site_id && u.site_id !== 'MLC') throw F(409, 'Esa cuenta de Mercado Pago no es de Chile.');
    cuenta = [u.nickname, u.email].filter(Boolean).join(' · ') || String(u.id || '');
  }
  await q`insert into config (k, v) values ('abono', ${JSON.stringify({ activo: activo === true, cuenta })}) on conflict (k) do update set v = excluded.v`;
  return abonoConf(q);
}

// Crea el cobro con el monto exacto (calculado aquí, nunca en el navegador) y devuelve la dirección de pago de Mercado Pago.
export async function crearCobro(r, modo, base) {
  const saldo = r.monto - r.abonado, monto = modo === 'total' ? saldo : Math.min(saldo, minimo(r.monto) - r.abonado);
  if (!(monto > 0)) throw F(409, 'esta reserva no tiene nada por pagar');
  const vuelta = e => `${base}/pago?r=${r.token}&mp=${e}`, correo = /^\S+@\S+\.\S+$/.test(r.correo) ? r.correo : undefined;
  const p = await mp('/checkout/preferences', {
    items: [{ id: 'reserva-' + r.id, title: `Rafting ${r.plan.replace(/\s*[($].*$/, '')} · ${r.personas} ${r.personas === 1 ? 'persona' : 'personas'} · ${modo === 'total' ? (r.abonado ? 'saldo' : 'pago total') : 'abono'}`, quantity: 1, unit_price: monto, currency_id: 'CLP' }],
    external_reference: 'maipo-' + r.id,
    payer: { name: r.nombre, email: correo },
    back_urls: { success: vuelta('exito'), failure: vuelta('fallo'), pending: vuelta('pendiente') }, auto_return: 'approved',
    notification_url: `${base}/api/mp`,
    payment_methods: { excluded_payment_types: [{ id: 'ticket' }, { id: 'atm' }] }, // solo medios digitales: el efectivo tarda días y dejaría el cupo tomado
    ...(r.estado === 'nueva' && r.pago_vence ? { expires: true, expiration_date_to: new Date(r.pago_vence).toISOString().replace('Z', '+00:00') } : {})
  });
  if (!/^https:\/\/[\w.-]*mercadopago\.[a-z.]+\//.test(p.init_point || '')) throw new Error('Mercado Pago no devolvió la dirección de pago');
  return p.init_point;
}

// Aplica a la reserva lo que Mercado Pago dice de un pago. Se puede llamar varias veces (reenvíos, vuelta del cliente): suma solo la diferencia.
export async function registrarPago(q, pago, base) {
  const id = Number((/^maipo-(\d+)$/.exec(pago.external_reference || '') || [])[1]);
  if (!id || pago.currency_id !== 'CLP') return null;
  await ensurePagos(q);
  const bruto = Math.round(Number(pago.transaction_amount) || 0), pid = String(pago.id);
  const neto = ['approved', 'refunded'].includes(pago.status) ? Math.max(0, bruto - Math.round(Number(pago.transaction_amount_refunded) || 0)) : 0;
  await q`insert into pagos_mp (id, reserva_id, estado, neto) select ${pid}, r.id, ${pago.status}, ${neto}::int from reservas r where r.id = ${id}
    on conflict (id) do update set estado = excluded.estado, neto = excluded.neto`;
  const [c] = await q`with o as (select id, reserva_id, neto, aplicado from pagos_mp where id = ${pid} and aplicado <> neto for update),
      u as (update pagos_mp p set aplicado = o.neto from o where p.id = o.id returning o.reserva_id, o.neto - o.aplicado as d)
    update reservas r set abonado = greatest(0, r.abonado + u.d), pago_aviso = null from u where r.id = u.reserva_id
    returning r.id, r.nombre, r.estado, r.monto, r.abonado, u.d`;
  if (c) {
    const avisos = await import('./_notif.js');
    if (c.d > 0 && c.estado === 'nueva' && c.abonado >= minimo(c.monto)) await confirmarPagada(q, c.id, base);
    await reservaCambio(q, c.id);
    await avisos.pagoRecibido({ id: c.id, nombre: c.nombre, monto: c.d, abonado: c.abonado, total: c.monto, cancelada: c.estado === 'cancelada' }).catch(() => {});
  } else if (['pending', 'in_process', 'authorized'].includes(pago.status)) { // en revisión: no se elimina mientras Mercado Pago decide
    await q`update reservas set pago_aviso = ${JSON.stringify({ monto: bruto, operacion: pid })}::jsonb where id = ${id} and abonado = 0`;
  } else if (['rejected', 'cancelled'].includes(pago.status)) {
    await q`update reservas set pago_aviso = null where id = ${id} and pago_aviso->>'operacion' = ${pid}`;
  }
  return id;
}
export async function revisarPagos(q, id, base) {
  const j = await mp('/v1/payments/search?external_reference=maipo-' + Number(id));
  for (const p of j.results || []) await registrarPago(q, p, base);
}

export async function expirarSinAbono(q) {
  if (!(await abonoConf(q)).activo) return 0;
  // Por si un aviso de Mercado Pago se perdió: antes de eliminar, le pregunta si esas reservas tienen pagos. Sin respuesta, no se eliminan.
  const cand = await q`select id from reservas where estado = 'nueva' and pago_vence < now() - interval '15 minutes' and abonado = 0 and pago_aviso is null order by id limit 10`;
  const ids = (await Promise.all(cand.map(r => revisarPagos(q, r.id).then(() => r.id, () => null)))).filter(Boolean);
  if (!ids.length) return 0;
  // Un solo update con sus condiciones: si dos visitas llegan a la vez, cada reserva la elimina una sola.
  const filas = await q`update reservas set estado = 'cancelada' where id = any(${ids}::int[])
      and estado = 'nueva' and abonado = 0 and pago_aviso is null
    returning id, nombre, correo, fecha::text as fecha, horario, personas, cupo_sync`;
  await Promise.allSettled(filas.map(async r => {
    const libre = r.cupo_sync ? await syncCupos(r.fecha, r.horario, -r.personas) : true;
    await reservaCambio(q, r.id);
    await import('./_notif.js').then(m => m.sinAbono({ ...r, libre })).catch(() => {});
    if (!/^\S+@\S+\.\S+$/.test(r.correo)) return;
    const n = esc(r.nombre), cuando = l => `<b>${fmtFecha(r.fecha, l)}</b>, ${esc(r.horario)}`, hr = '<hr style="border:0;border-top:1px solid #c9ccd0;margin:20px 0">', wa = '<a href="https://wa.me/56976437931">WhatsApp</a>';
    await sendMail({ to: r.correo, replyTo: process.env.ADMIN_EMAIL || 'maiporiveradventure@gmail.com',
      subject: 'Tu reserva se liberó por falta de abono / Booking released / Prenotazione annullata — Maipo River Adventure',
      html: emailShell(`<h2 style="margin:8px 0">Hola ${n}, liberamos tu reserva</h2><p>No recibimos el abono de tu bajada del ${cuando('es')}, así que el cupo quedó libre. Si ya pagaste, escríbenos por ${wa}. Si aún quieres venir, puedes reservar de nuevo en la web.</p>${hr}
        <h2 style="margin:8px 0">Hi ${n}, your booking was released</h2><p>We did not receive the deposit for your trip on ${cuando('en')}, so the spots are open again. If you already paid, message us on ${wa}. If you still want to come, you can book again on our website.</p>${hr}
        <h2 style="margin:8px 0">Ciao ${n}, la tua prenotazione è stata annullata</h2><p>Non abbiamo ricevuto l’acconto per la discesa di ${cuando('it')}, quindi i posti sono di nuovo liberi. Se hai già pagato, scrivici su ${wa}. Se vuoi ancora venire, puoi prenotare di nuovo sul sito.</p>`) });
  }));
  return filas.length;
}
