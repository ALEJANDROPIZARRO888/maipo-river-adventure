import { db, fmtFecha } from './_lib.js';
import { enviarPush } from './_push.js';

// 'lunes, 21 de septiembre' en vez de '2026-09-21'
const dia = f => fmtFecha(f, 'es').replace(/ de \d{4}$/, '');

// Un aviso = una fila en el centro de avisos de la app + un push al celular. `ruta` dice a qué pantalla lleva al tocarlo:
//   turno:<id> · armar:<AAAA-MM-DD> · reservas · pagos · agenda · avisos
const corta = (s, n) => { const t = String(s ?? ''); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
const conLimite = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r('limite'), ms))]);

// destino: 'admins', 'admins+<permiso>' (admins y los trabajadores con ese permiso, p. ej. la recepción) o un id / lista de ids. Nunca lanza.
export async function notificar(q, destino, { tipo, titulo, cuerpo = null, ruta = null, ref = null }) {
  try {
    const permiso = typeof destino === 'string' && destino.startsWith('admins+') ? destino.slice(7) : null;
    const ids = destino === 'admins' ? (await q`select id from cuentas where tipo = 'admin' and activa`).map(r => r.id)
      : permiso ? (await q`select id from cuentas where activa and (tipo = 'admin' or ${permiso}::text = any(permisos))`).map(r => r.id)
      : [].concat(destino);
    if (!ids.length) return;
    await q`insert into avisos (cuenta_id, tipo, titulo, cuerpo, ruta, ref_id) select id, ${tipo}::text, ${titulo}::text, ${cuerpo}::text, ${ruta}::text, ${ref}::int from unnest(${ids}::int[]) as id`;
    // El push tiene un límite de tiempo: si el servicio del navegador tarda, la operación no espera más.
    const r = await conLimite(enviarPush(q, ids, { t: corta(titulo, 80), b: corta(cuerpo, 180), r: ruta, g: tipo + ':' + (ref ?? '') }), 3500);
    if (r === 'limite') console.error('push: tardó demasiado');
  } catch (e) {
    if (e && e.code === '42P01') return; // la app del equipo aún no está instalada: no hay a quién avisar
    console.error('notificar', e && e.message);
  }
}

// ---- Avisos que nacen en la web pública (reserva y ficha). Se llaman con import() dinámico y sin await propio: si algo
// falla (por ejemplo la app aún no está instalada) la reserva o la ficha del cliente no se enteran.
const MAX_AVISOS_RESERVA = 10; // por admin cada 10 minutos
export async function reservaNueva({ nombre, personas, fecha, horario, plan }) {
  // El formulario público es anónimo: si alguien lo inunda, se deja de avisar (las reservas igual quedan en la lista)
  // para no dejar inservibles los avisos reales ni llenar la base.
  const [r] = await db()`select count(*)::int as n from avisos where tipo = 'reserva' and creada > now() - interval '10 minutes'
    and cuenta_id = (select min(id) from cuentas where tipo = 'admin' and activa)`;
  if (r && r.n >= MAX_AVISOS_RESERVA) return;
  await notificar(db(), 'admins+reservas', {
    tipo: 'reserva', titulo: 'Nueva reserva de la web', ruta: 'reservas',
    cuerpo: `${nombre} · ${personas} ${personas === 1 ? 'persona' : 'personas'} · ${dia(fecha)} ${horario} · ${plan}`
  });
}
// Mercado Pago aprobó (o devolvió) un pago de una reserva.
export async function pagoRecibido({ id, nombre, monto, abonado, total, cancelada }) {
  const p = x => '$' + Number(x).toLocaleString('es-CL');
  await notificar(db(), 'admins+reservas', {
    tipo: 'abono', titulo: cancelada && monto > 0 ? '⚠️ Pago en una reserva cancelada' : monto > 0 ? 'Pago recibido' : 'Pago devuelto', ruta: 'reservas', ref: id,
    cuerpo: `${nombre} · ${p(Math.abs(monto))} por Mercado Pago. ` + (cancelada && monto > 0 ? 'Reactívala si queda cupo o devuelve el dinero.' : `Lleva ${p(abonado)} de ${p(total)}.`)
  });
}
export async function sinAbono({ id, nombre, personas, fecha, horario, libre }) {
  await notificar(db(), 'admins+reservas', {
    tipo: 'sin_abono', titulo: 'Reserva eliminada: sin abono', ruta: 'reservas', ref: id,
    cuerpo: `${nombre} · ${personas} ${personas === 1 ? 'persona' : 'personas'} · ${dia(fecha)} ${horario}. ${libre ? 'Su cupo quedó libre.' : 'La planilla no respondió: libera el cupo a mano.'}`
  });
}
export async function fichasCompletas({ titular, total, personas, fecha, horario }) {
  await notificar(db(), 'admins+balsas', {
    tipo: 'fichas', titulo: `Fichas completas: ${titular}`, ruta: 'armar:' + String(fecha).slice(0, 10),
    cuerpo: `Ya llenaron su ficha ${total} de ${personas} · ${dia(fecha)} ${horario}`
  });
}
// El navegador del cliente no pudo restar el cupo en la planilla (bloqueador, red, script caído) y el servidor tampoco
// pudo hacerlo de respaldo (SHEET_SYNC_KEY sin configurar, o el script la rechazó): la web puede seguir mostrando cupo
// donde ya no queda. Es el único aviso que no tiene límite de frecuencia: cada vez que pasa hay que corregir la planilla a mano.
export async function cupoSinSincronizar({ nombre, personas, fecha, horario, origen }) {
  await notificar(db(), 'admins', {
    tipo: 'cupo_error', titulo: '⚠️ Cupo no descontado en la planilla', ruta: 'reservas',
    cuerpo: `${nombre} · ${personas} ${personas === 1 ? 'persona' : 'personas'} · ${dia(fecha)} ${horario} (${origen}). Revisa y ajusta el cupo a mano.`
  });
}
