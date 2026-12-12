import { waitUntil } from '@vercel/functions';
import { db } from './_lib.js';
import { conf, enviarAlScript, celda } from './_respaldo.js';

// Copia de cada reserva en el Google Drive de la empresa, vía el mismo Apps Script de los respaldos y las fichas:
//  - Una planilla por día de salida en "RESPALDO SALIDAS/RESERVAS/AAAA/MM - mes/AAAA-MM-DD (día)", hoja "Reservas",
//    ordenada por horario y con el contacto del titular (es la lista de trabajo del día).
//  - Una fila en la hoja "Reservas" de la planilla "ANÁLISIS SALIDAS — Maipo River" (sin teléfono, correo ni comentarios).
// Cada cambio (reserva nueva, cambio de estado, ficha nueva de esa reserva) la deja pendiente (drive_en = null) y se reenvía:
// el script la reemplaza por su ID, nunca la duplica. Las que fallan se reintentan en el cron diario o con el botón del admin.

let _listo;
export function ensureReservasDrive() {
  return (_listo ||= (async () => {
    const q = db();
    await q.transaction([
      q`alter table reservas add column if not exists drive_en timestamptz`,
      q`alter table reservas add column if not exists drive_error text`
    ]);
  })().catch(e => { _listo = undefined; throw e; }));
}

export const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const ESTADO = { nueva: 'Nueva', confirmada: 'Confirmada', cancelada: 'Cancelada', completada: 'Completada' };
const hoyCL = d => new Date(d).toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
const horaCL = d => new Date(d).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Santiago' });

// Dónde cae un día en el Drive: carpeta del año, del mes y nombre de la planilla del día.
export function lugarDelDia(fecha) {
  const d = new Date(fecha + 'T12:00:00Z'), m = d.getUTCMonth();
  return { fecha, anio: fecha.slice(0, 4), mes: `${String(m + 1).padStart(2, '0')} - ${MESES[m]}`, dia: `${fecha} (${DIAS[d.getUTCDay()]})`,
    diaSemana: DIAS[d.getUTCDay()], mesTxt: `${fecha.slice(0, 7)} ${MESES[m]}` };
}

// Planilla de análisis: sin datos de contacto.
export const COLUMNAS = ['Reserva ID', 'Creada (fecha)', 'Creada (hora)', 'Fecha salida', 'Día de la semana', 'Mes', 'Horario', 'Tramo', 'Plan',
  'Personas', 'Monto estimado (CLP)', 'Estado', 'Origen', 'Grupo o empresa', 'Fichas llenas', 'Fichas faltantes', 'Anticipación (días)'];
// Planilla del día: la lista de trabajo, con el contacto del titular.
export const COLUMNAS_DIA = ['Horario', 'Reserva ID', 'Estado', 'Titular', 'Teléfono', 'Correo', 'Personas', 'Fichas llenas', 'Fichas faltantes',
  'Plan', 'Tramo', 'Monto estimado (CLP)', 'Origen', 'Grupo o empresa', 'Comentarios'];

const limpio = v => (v === '-' ? '' : v ?? '');

export function filaDeReserva(r) {
  const L = lugarDelDia(r.fecha), creada = hoyCL(r.creada);
  const anticipacion = Math.round((Date.parse(r.fecha + 'T12:00:00Z') - Date.parse(creada + 'T12:00:00Z')) / 864e5);
  const faltan = Math.max(0, (r.personas || 0) - (r.fichas || 0));
  return [r.id, creada, horaCL(r.creada), r.fecha, L.diaSemana, L.mesTxt, r.horario, limpio(r.tramo), r.plan || '', r.personas, r.monto ?? '',
    ESTADO[r.estado] || r.estado, r.origen === 'manual' ? 'Reserva manual' : 'Reserva web', r.grupo || '', r.fichas || 0, faltan, anticipacion].map(celda);
}
export function filaDiaDeReserva(r) {
  const faltan = Math.max(0, (r.personas || 0) - (r.fichas || 0));
  return [r.horario, r.id, ESTADO[r.estado] || r.estado, r.nombre, limpio(r.telefono), limpio(r.correo), r.personas, r.fichas || 0, faltan,
    r.plan || '', limpio(r.tramo), r.monto ?? '', r.origen === 'manual' ? 'Reserva manual' : 'Reserva web', r.grupo || '', r.comentarios || ''].map(celda);
}

async function leerReservas(q, { ids = null, limite = 50 } = {}) {
  const todas = !ids, lista = ids || [];
  return q`select r.*, r.fecha::text as fecha, (select count(*)::int from fichas f where f.reserva_id = r.id) as fichas
    from reservas r where (${todas}::boolean and r.drive_en is null) or r.id = any(${lista}::int[]) order by r.id limit ${limite}`;
}

// Envía al Drive las reservas pendientes (o las indicadas). Devuelve cuántas se enviaron y cuántas quedan.
export async function enviarReservasDrive(q, { ids = null, limite = 50, fetchFn = fetch } = {}) {
  await ensureReservasDrive();
  const d = await conf(q, 'respaldo_drive');
  if (!d || !d.url) return { enviadas: 0, pendientes: null, sinConectar: true };
  const reservas = await leerReservas(q, { ids, limite });
  let enviadas = 0, error = null;
  for (const r of reservas) {
    const L = lugarDelDia(r.fecha);
    try {
      await enviarAlScript(d.url, { clave: d.clave, accion: 'reserva', id: r.id, ...L, columnas: COLUMNAS, fila: filaDeReserva(r),
        columnasDia: COLUMNAS_DIA, filaDia: filaDiaDeReserva(r) }, fetchFn);
      await q`update reservas set drive_en = now(), drive_error = null where id = ${r.id}`;
      enviadas++;
    } catch (e) {
      error = e.name === 'AbortError' ? 'El script tardó demasiado.' : e.message;
      await q`update reservas set drive_error = ${error} where id = ${r.id}`;
      if (/clave|Cualquier usuario|no conoce/.test(error)) break; // problema de conexión o script viejo: no insistir con las demás
    }
  }
  const [p] = await q`select count(*)::int as n from reservas where drive_en is null`;
  return { enviadas, pendientes: p.n, error };
}

// La reserva cambió: queda pendiente y se envía después de responder (si falla, la reintenta el cron).
export async function reservaCambio(q, id) {
  if (!id) return;
  try {
    await ensureReservasDrive();
    await q`update reservas set drive_en = null where id = ${id}`;
    try { waitUntil(enviarReservasDrive(q, { ids: [id] }).catch(e => console.error('reserva a drive', e && e.message))); } catch {}
  } catch (e) { console.error('reserva a drive', e && e.message); }
}

export async function estadoReservasDrive(q) {
  await ensureReservasDrive();
  const [r] = await q`select count(*) filter (where drive_en is not null)::int as enviadas, count(*) filter (where drive_en is null)::int as pendientes,
    max(drive_en) as ultima, (array_agg(drive_error order by id desc) filter (where drive_error is not null and drive_en is null))[1] as error from reservas`;
  return r;
}
