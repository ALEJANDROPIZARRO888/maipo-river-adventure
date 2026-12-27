// Abono en línea con el link de Mercado Pago de la empresa ("Tu link": el cliente escribe el monto).
//   1. El cliente reserva en la web y pasa a /pago?r=TOKEN, que le muestra el total y el abono mínimo.
//   2. Paga en Mercado Pago y avisa "Ya pagué" (queda en reservas.pago_aviso; NO cuenta como pagado).
//   3. Un admin mira su Mercado Pago y registra lo recibido (reservas.abonado). Si cubre el mínimo, la reserva se confirma.
// Se enciende y apaga desde la app (Reservas). Mientras está apagado, la web funciona como siempre, sin pago en línea.
import { linkMpOk } from './_videos.js';

export const PCT = 50;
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
