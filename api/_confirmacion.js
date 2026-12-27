import { sendMail, esc, fmtFecha, baseH, clp, emailShell } from './_lib.js';

// Correo "Tu reserva está confirmada" (ES/EN/IT), con lo pagado y el saldo si hubo abono.
export async function correoConfirmacion(antes, base) {
  const fichaUrl = `${base}/fichapasajero?r=${antes.token}`;
  const n = esc(antes.nombre);
  const btn = (href, txt) => `<p style="margin:16px 0"><a href="${href}" style="background:#5980a6;color:#fff;text-decoration:none;padding:12px 18px;display:inline-block;font-weight:700">${txt}</a></p>`;
  const pago = (a, b) => antes.abonado > 0 ? `<p style="margin:4px 0">${a}: <b>${clp(antes.abonado)}</b> · ${b}: <b>${clp(Math.max(0, antes.monto - antes.abonado))}</b></p>` : '';
  const admin = process.env.ADMIN_EMAIL || 'maiporiveradventure@gmail.com';
  const r = await Promise.allSettled([sendMail({
    to: antes.correo,
    replyTo: admin,
    subject: 'Reserva confirmada / Booking confirmed / Prenotazione confermata — Maipo River Adventure',
    html: emailShell(`<h2 style="margin:8px 0">Hola ${n}, tu reserva está confirmada</h2>
      <p style="margin:14px 0 4px"><b>${fmtFecha(antes.fecha, 'es')}</b> · ${esc(antes.horario)} hrs<br>${antes.personas} ${antes.personas === 1 ? 'persona' : 'personas'}</p>
      ${pago('Pago recibido', 'Saldo pendiente')}
      <p>Llega 20 minutos antes a nuestra base: ${baseH}. Para agilizar el día, <b>cada pasajero</b> debe completar su ficha de seguridad:</p>
      ${btn(fichaUrl, 'Completar ficha de seguridad')}
      <hr style="border:0;border-top:1px solid #c9ccd0;margin:20px 0">
      <h2 style="margin:8px 0">Hi ${n}, your booking is confirmed</h2>
      <p style="margin:14px 0 4px"><b>${fmtFecha(antes.fecha, 'en')}</b> · ${esc(antes.horario)}<br>${antes.personas} ${antes.personas === 1 ? 'person' : 'people'}</p>
      ${pago('Payment received', 'Balance due')}
      <p>Arrive 20 minutes early at our base: ${baseH}. To speed things up, <b>every passenger</b> must fill in the safety form:</p>
      ${btn(fichaUrl, 'Fill in the safety form')}
      <hr style="border:0;border-top:1px solid #c9ccd0;margin:20px 0">
      <h2 style="margin:8px 0">Ciao ${n}, la tua prenotazione è confermata</h2>
      <p style="margin:14px 0 4px"><b>${fmtFecha(antes.fecha, 'it')}</b> · ${esc(antes.horario)}<br>${antes.personas} ${antes.personas === 1 ? 'persona' : 'persone'}</p>
      ${pago('Pagamento ricevuto', 'Saldo da pagare')}
      <p>Arriva 20 minuti prima alla nostra base: ${baseH}. Per fare più in fretta, <b>ogni passeggero</b> deve compilare il modulo di sicurezza:</p>
      ${btn(fichaUrl, 'Compila il modulo di sicurezza')}
      <p style="font-size:13px;color:#5b6167">WhatsApp: <a href="https://wa.me/56976437931">+56 9 7643 7931</a></p>`)
  })]);
  return r[0].status === 'fulfilled' && r[0].value !== false;
}

// La confirma una sola vez aunque el aviso de pago llegue repetido.
export async function confirmarPagada(q, id, base) {
  const [r] = await q`update reservas set estado = 'confirmada' where id = ${id} and estado = 'nueva'
    returning nombre, correo, token, fecha::text as fecha, horario, personas, monto, abonado`;
  if (r && /^\S+@\S+\.\S+$/.test(r.correo)) await correoConfirmacion(r, base || process.env.PUBLIC_BASE_URL || 'https://www.maiporiveradventure.cl').catch(() => {});
  return !!r;
}
