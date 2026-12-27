// Abono en línea con el link de Mercado Pago de la empresa ("Tu link": el cliente escribe el monto).
//   1. El cliente reserva en la web y pasa a /pago?r=TOKEN, que le muestra el total y el abono mínimo.
//   2. Paga en Mercado Pago y avisa "Ya pagué" (queda en reservas.pago_aviso; NO cuenta como pagado).
//   3. Un admin mira su Mercado Pago y registra lo recibido (reservas.abonado). Si cubre el mínimo, la reserva se confirma.
// Se enciende y apaga desde la app (Reservas). Mientras está apagado, la web funciona como siempre, sin pago en línea.
// Encendido, ninguna reserva se confirma sin el mínimo. La que no paga ni avisa dentro del plazo se cancela sola y libera su cupo
// (expirarSinAbono: corre al abrir la web, al reservar, al ver Reservas y en el cron diario). Las creadas con el cobro apagado no se tocan.
import { linkMpOk } from './_videos.js';
import { sendMail, emailShell, syncCupos, esc, fmtFecha } from './_lib.js';
import { reservaCambio } from './_reservasDrive.js';

export const PCT = 50;
export const HORAS_WEB = 2, HORAS_MANUAL = 24; // plazo para pagar el abono
export const LINK_BASE = 'https://link.mercadopago.cl/maiporiveradventures';
export const minimo = monto => Math.ceil((Number(monto) || 0) * PCT / 100);

export async function abonoConf(q) {
  const [r] = await q`select v from config where k = 'abono'`;
  let c = {}; try { c = r ? JSON.parse(r.v) : {}; } catch {}
  return { activo: c.activo === true, link: linkMpOk(c.link || '') ? c.link : LINK_BASE, pct: PCT };
}
export async function guardarAbono(q, { activo, link }) {
  const c = await abonoConf(q);
  if (link !== undefined) {
    const u = String(link).trim();
    if (!linkMpOk(u)) throw Object.assign(new Error('Pega un link de Mercado Pago (https://link.mercadopago.cl/…).'), { status: 400 });
    c.link = u;
  }
  if (activo !== undefined) c.activo = activo === true;
  await q`insert into config (k, v) values ('abono', ${JSON.stringify({ activo: c.activo, link: c.link })}) on conflict (k) do update set v = excluded.v`;
  return c;
}

export async function expirarSinAbono(q) {
  if (!(await abonoConf(q)).activo) return 0;
  // Un solo update con sus condiciones: si dos visitas llegan a la vez, cada reserva la elimina una sola.
  const filas = await q`update reservas set estado = 'cancelada' where id in (select id from reservas
      where estado = 'nueva' and pago_vence < now() and abonado = 0 and pago_aviso is null order by id limit 20)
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
