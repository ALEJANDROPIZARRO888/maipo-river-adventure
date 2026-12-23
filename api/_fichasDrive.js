import { db, esc } from './_lib.js';
import { conf, enviarAlScript, celda } from './_respaldo.js';
import { salidaDeTexto, ensureBajadas } from './_bajadas.js';
import { pdfFicha } from './_fichaPdf.js';
import { lugarDelDia } from './_reservasDrive.js';

// Copia de cada ficha en el Google Drive de la empresa, vía el mismo Apps Script de los respaldos:
//  - PDF de la ficha en "RESPALDO SALIDAS/FICHA DE PASAJERO/AAAA/AAAA-MM-DD" (fecha de la salida; si no se sabe, la del registro).
//  - Una fila en la hoja "Pasajeros" de la planilla "ANÁLISIS SALIDAS — Maipo River", con datos ordenados para estadística.
//  - Una fila en la hoja "Pasajeros" de la planilla de ese día (RESERVAS/AAAA/MM - mes/AAAA-MM-DD (día)).
// Las planillas NO llevan RUT, teléfono, correo, contacto de emergencia ni detalle médico: esos datos quedan solo en el PDF.
// Cada ficha se marca como enviada (drive_en); las que fallan se reintentan en el cron diario o con el botón del admin.

let _listo;
export function ensureFichasDrive() {
  return (_listo ||= (async () => {
    const q = db();
    await q.transaction([
      q`alter table fichas add column if not exists drive_en timestamptz`,
      q`alter table fichas add column if not exists drive_url text`,
      q`alter table fichas add column if not exists drive_error text`
    ]);
  })().catch(e => { _listo = undefined; throw e; }));
}

export const COLUMNAS = ['Ficha ID', 'Registrada (fecha)', 'Registrada (hora)', 'Fecha salida', 'Día de la semana', 'Mes', 'Horario', 'Tramo',
  'Origen', 'Grupo o empresa', 'Titular de la reserva', 'Nombre', 'Edad', 'Rango de edad', 'Menor de edad', 'Nacionalidad', 'Idioma en el río',
  'Idioma de la ficha', 'Sabe nadar', 'Declara condición médica', 'Autoriza uso de imagen', 'Visitas (contando esta)', 'Balsa', 'PDF'];

// Hoja "Pasajeros" de la planilla del día (lista para la operación). La última columna (PDF) la llena el script.
export const COLUMNAS_DIA = ['Horario', 'Ficha ID', 'Nombre', 'Edad', 'Menor de edad', 'Sabe nadar', 'Declara condición médica', 'Nacionalidad',
  'Idioma en el río', 'Titular de la reserva', 'Grupo o empresa', 'Balsa', 'PDF'];

const TRAMOS = { san_alfonso_melocoton: 'San Alfonso — Melocotón', melocoton_san_jose: 'Melocotón — San José', seccion_completa: 'Sección completa' };
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const SIN_COND = /^(ningun[ao]?s?|no|none|nada|n\/a|-|sin)\.?$/i;
export const declaraCondicion = m => !!(m && String(m).trim() && !SIN_COND.test(String(m).trim()));
export function rangoEdad(e) {
  if (e === null || e === undefined) return '';
  if (e < 12) return '0-11'; if (e < 18) return '12-17'; if (e < 26) return '18-25'; if (e < 36) return '26-35';
  if (e < 46) return '36-45'; if (e < 61) return '46-60'; return '61+';
}
// Nacionalidad normalizada para contar ("chilena", "CHILE", "cl" -> "Chile").
export function nacionalidad(n) {
  const t = String(n || '').trim(); if (!t) return '';
  const k = t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const M = { chile: 'Chile', chilena: 'Chile', chileno: 'Chile', cl: 'Chile', argentina: 'Argentina', argentino: 'Argentina', brasil: 'Brasil', brazil: 'Brasil', brasilena: 'Brasil', brasileno: 'Brasil',
    peru: 'Perú', peruana: 'Perú', peruano: 'Perú', colombia: 'Colombia', colombiana: 'Colombia', colombiano: 'Colombia', venezuela: 'Venezuela', venezolana: 'Venezuela', venezolano: 'Venezuela',
    'estados unidos': 'Estados Unidos', usa: 'Estados Unidos', us: 'Estados Unidos', eeuu: 'Estados Unidos', 'united states': 'Estados Unidos', estadounidense: 'Estados Unidos', american: 'Estados Unidos',
    mexico: 'México', mexicana: 'México', mexicano: 'México', espana: 'España', spain: 'España', espanola: 'España', espanol: 'España', francia: 'Francia', france: 'Francia', alemania: 'Alemania', germany: 'Alemania',
    uruguay: 'Uruguay', uruguaya: 'Uruguay', uruguayo: 'Uruguay', bolivia: 'Bolivia', boliviana: 'Bolivia', boliviano: 'Bolivia', ecuador: 'Ecuador', ecuatoriana: 'Ecuador', ecuatoriano: 'Ecuador',
    italia: 'Italia', italy: 'Italia', italiana: 'Italia', italiano: 'Italia', paraguay: 'Paraguay', uk: 'Reino Unido', 'reino unido': 'Reino Unido', england: 'Reino Unido', canada: 'Canadá', australia: 'Australia' };
  return M[k] || t.charAt(0).toUpperCase() + t.slice(1);
}

// Idioma normalizado para contar ("es", "español", "Spanish" -> "Español"). El campo es texto libre y por defecto es ES/EN.
export function idioma(i) {
  const t = String(i || '').trim(); if (!t) return '';
  const k = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[.]/g, '');
  const M = { es: 'Español', esp: 'Español', espanol: 'Español', castellano: 'Español', spanish: 'Español', 'es-cl': 'Español',
    en: 'Inglés', eng: 'Inglés', ingles: 'Inglés', english: 'Inglés', pt: 'Portugués', portugues: 'Portugués', portuguese: 'Portugués',
    fr: 'Francés', frances: 'Francés', french: 'Francés', de: 'Alemán', aleman: 'Alemán', german: 'Alemán', deutsch: 'Alemán',
    it: 'Italiano', italiano: 'Italiano', italian: 'Italiano' };
  return M[k] || t.charAt(0).toUpperCase() + t.slice(1);
}

// Columna date (sin hora): se lee tal cual, sin pasar por zona horaria (si no, corre un día).
const soloFecha = d => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : '');
const hoyCL = d => new Date(d).toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
const horaCL = d => new Date(d).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Santiago' });

// Ficha con todo lo necesario (salida, reserva, balsa, visitas).
async function leerFichas(q, { ids = null, limite = 25 } = {}) {
  // Sin fragmentos SQL anidados (el driver no los admite): ids vacío = las pendientes.
  const todas = !ids, lista = ids || [];
  return q`select f.*, r.nombre as titular, r.origen as r_origen, coalesce(b.fecha, r.fecha)::text as s_fecha, coalesce(b.horario, r.horario) as s_horario,
      b.tramo as b_tramo, bo.nombre as bote,
      (select count(distinct coalesce(x.bajada_id, xr.bajada_id, -x.id))::int from fichas x left join reservas xr on xr.id = x.reserva_id
        where regexp_replace(lower(x.documento), '[^0-9k]', '', 'g') = regexp_replace(lower(f.documento), '[^0-9k]', '', 'g') and x.id <= f.id) as visitas
    from fichas f left join reservas r on r.id = f.reserva_id left join bajadas b on b.id = coalesce(f.bajada_id, r.bajada_id) left join botes bo on bo.id = f.bote_id
    where (${todas}::boolean and f.drive_en is null) or f.id = any(${lista}::int[]) order by f.id limit ${limite}`;
}

export function datosSalida(f) {
  let fecha = f.s_fecha, horario = f.s_horario;
  if (!fecha && f.salida) { const s = salidaDeTexto(f.salida); if (s) { fecha = s.fecha; horario = s.horario; } }
  return { fecha: fecha || hoyCL(f.creada), horario: horario || '', conocida: !!fecha };
}

export function filaDeFicha(f) {
  const s = datosSalida(f), d = new Date(s.fecha + 'T12:00:00Z');
  const origen = f.reserva_id ? (f.r_origen === 'manual' ? 'Reserva manual' : 'Reserva web') : 'QR de la base';
  const si = v => (v === true ? 'Sí' : v === false ? 'No' : '');
  return [f.id, hoyCL(f.creada), horaCL(f.creada), s.conocida ? s.fecha : '', s.conocida ? DIAS[d.getUTCDay()] : '', s.conocida ? s.fecha.slice(0, 7) + ' ' + MESES[d.getUTCMonth()] : '',
    s.horario, TRAMOS[f.b_tramo] || f.tramo || '', origen, f.grupo || '', f.titular || '', f.nombre, f.edad ?? '', rangoEdad(f.edad), si(f.menor),
    nacionalidad(f.nacionalidad), idioma(f.idioma), f.idioma_ficha || '', si(f.sabe_nadar), declaraCondicion(f.medico) ? 'Sí' : 'No', si(f.uso_imagen),
    f.visitas || 1, f.bote || ''].map(celda);
}

export function filaDiaDeFicha(f) {
  const s = datosSalida(f), si = v => (v === true ? 'Sí' : v === false ? 'No' : '');
  return [s.horario, f.id, f.nombre, f.edad ?? '', si(f.menor), si(f.sabe_nadar), declaraCondicion(f.medico) ? 'Sí' : 'No', nacionalidad(f.nacionalidad),
    idioma(f.idioma), f.titular || '', f.grupo || '', f.bote || ''].map(celda);
}

// HTML de la ficha (el script lo convierte a PDF; el conversor de Google no imprime fondos: todo el estilo va en texto y bordes). Lleva todos los datos, el consentimiento y la firma.
export function htmlFicha(f) {
  const s = datosSalida(f), apo = f.apoderado || null;
  const fila = (k, v) => `<tr><th>${esc(k)}</th><td>${esc(v ?? '') || '—'}</td></tr>`;
  const si = v => (v === true ? 'Sí' : v === false ? 'No' : '—');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    body{font-family:Arial,Helvetica,sans-serif;color:#1d1f20;font-size:11pt;margin:0}
    .cab{color:#1d2d3d;padding:12px 18px 10px;border-bottom:3px solid #1d2d3d}.cab h1{margin:2px 0 0;font-size:20pt;color:#1d2d3d}.cab div{font-size:9pt;color:#416180;letter-spacing:1px;font-weight:bold}
    h2{font-size:11pt;color:#416180;border-bottom:1px solid #c9ccd0;padding-bottom:3px;margin:16px 0 6px;text-transform:uppercase;letter-spacing:1px}
    table{width:100%;border-collapse:collapse}th{text-align:left;width:36%;color:#5b6167;font-weight:normal;padding:3px 6px 3px 0;vertical-align:top}td{padding:3px 0;font-weight:bold}
    .c{font-size:9.5pt;line-height:1.45;border:1px solid #c9ccd0;padding:8px 10px;background:#f6f7f8}.f{font-size:14pt;font-style:italic}.pie{font-size:8pt;color:#5b6167;margin-top:14px}
    .w{padding:0 18px}</style></head><body>
    <div class="cab"><div>MAIPO RIVER ADVENTURE · FICHA DE PASAJERO N° ${esc(f.id)}</div><h1>${esc(f.nombre)}</h1></div><div class="w">
    <h2>Salida</h2><table>${fila('Fecha', s.conocida ? s.fecha : 'por confirmar')}${fila('Horario', s.horario)}${fila('Tramo', TRAMOS[f.b_tramo] || f.tramo)}${fila('Balsa', f.bote)}
      ${fila('Reserva', f.titular ? `${f.titular} (${f.r_origen === 'manual' ? 'manual' : 'web'})` : 'QR de la base')}${fila('Grupo o empresa', f.grupo)}${fila('Acompañantes', f.acompanantes)}</table>
    <h2>Pasajero</h2><table>${fila('RUT o pasaporte', f.documento)}${fila('Fecha de nacimiento', soloFecha(f.nacimiento))}${fila('Edad', f.edad)}
      ${fila('Teléfono', f.telefono)}${fila('Correo', f.correo)}${fila('Nacionalidad', f.nacionalidad)}${fila('Idioma en el río', f.idioma)}${fila('Sabe nadar', si(f.sabe_nadar))}
      ${fila('Autoriza uso de imagen', si(f.uso_imagen))}</table>
    <h2>Salud y emergencia</h2><table>${fila('Condiciones médicas', f.medico)}${fila('Contacto de emergencia', f.emergencia_nombre)}</table>
    ${f.menor ? `<h2>Apoderado (menor de edad)</h2><table>${fila('Nombre', apo && apo.nombre)}${fila('RUT', apo && apo.rut)}</table>` : ''}
    <h2>Consentimiento de seguridad (${esc(f.idioma_ficha || 'ES')})</h2><div class="c">${esc(f.consent_texto || 'Aceptó el consentimiento de seguridad vigente.')}</div>
    <table style="margin-top:8px">${fila('Aceptó', f.consentimiento ? 'Sí' : 'No')}<tr><th>Nombre escrito como firma</th><td class="f">${esc(f.firma)}</td></tr>
      ${f.firma_img && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(f.firma_img) ? `<tr><th>Firma dibujada</th><td><img src="${f.firma_img}" style="max-width:280px;max-height:90px;border-bottom:1px solid #c9ccd0" alt="Firma"></td></tr>` : ''}
      ${fila('Fecha y hora', `${hoyCL(f.creada)} ${horaCL(f.creada)} (hora de Chile)`)}${fila('IP', f.ip)}</table>
    <p class="pie">Documento generado automáticamente por la app de Maipo River Adventure a partir de la ficha web completada por el pasajero.</p></div></body></html>`;
}

// Guía de la balsa del pasajero (si ya está armada la salida).
async function guiaDe(q, f) {
  if (!f.bote_id) return '';
  try {
    const [g] = await q`select c.nombre from turnos t join cuentas c on c.id = t.trabajador_id where t.bote_id = ${f.bote_id} and t.funcion = 'guia' order by t.id limit 1`;
    return g ? g.nombre : '';
  } catch { return ''; }
}

// PDF de la ficha (mismo diseño que las plantillas Word ES/EN). Lo usan el Drive y el correo.
export async function pdfDeFicha(q, f) {
  const s = datosSalida(f);
  return pdfFicha(f, { fecha: s.conocida ? s.fecha : '', horario: s.horario, tramo: f.b_tramo || f.tramo, guia: await guiaDe(q, f), balsa: f.bote || '',
    cuando: `${hoyCL(f.creada).split('-').reverse().join('-')} ${horaCL(f.creada)}` });
}

// Una ficha lista para el PDF (con salida, reserva y balsa).
export async function fichaCompletaPdf(q, id) {
  await Promise.all([ensureFichasDrive(), ensureBajadas()]);
  const [f] = await leerFichas(q, { ids: [id], limite: 1 });
  return f || null;
}

const nombreArchivo = f => `F${f.id} - ${String(f.nombre).replace(/[\\/:*?"<>|#%]+/g, ' ').replace(/\s+/g, ' ').trim()}`;

// Envía al Drive las fichas pendientes (o las indicadas). Devuelve cuántas se enviaron y si quedan.
export async function enviarFichasDrive(q, { ids = null, limite = 25, fetchFn = fetch, base = '' } = {}) {
  await ensureFichasDrive();
  const d = await conf(q, 'respaldo_drive');
  if (!d || !d.url) return { enviadas: 0, pendientes: null, sinConectar: true };
  const fichas = await leerFichas(q, { ids, limite });
  let enviadas = 0, error = null;
  for (const f of fichas) {
    if (ids && f.drive_en) continue;
    const s = datosSalida(f);
    try {
      // PDF con el diseño de la plantilla oficial; el HTML va de respaldo para un script antiguo que no lo conozca.
      const pdf = (await pdfDeFicha(q, f)).toString('base64');
      const j = await enviarAlScript(d.url, { clave: d.clave, accion: 'ficha', id: f.id, ...lugarDelDia(s.fecha), carpeta: s.fecha,
        archivo: nombreArchivo(f), pdf, html: htmlFicha(f), columnas: COLUMNAS, fila: filaDeFicha(f), columnasDia: COLUMNAS_DIA, filaDia: filaDiaDeFicha(f) }, fetchFn);
      await q`update fichas set drive_en = now(), drive_url = ${j.url || null}, drive_error = null where id = ${f.id}`;
      enviadas++;
    } catch (e) {
      error = e.name === 'AbortError' ? 'El script tardó demasiado.' : e.message;
      await q`update fichas set drive_error = ${error} where id = ${f.id}`;
      if (/clave|Cualquier usuario|no conoce/.test(error)) break; // problema de conexión: no insistir con las demás
    }
  }
  const [p] = await q`select count(*)::int as n from fichas where drive_en is null`;
  return { enviadas, pendientes: p.n, error };
}

export async function estadoFichasDrive(q) {
  await ensureFichasDrive();
  const [r] = await q`select count(*) filter (where drive_en is not null)::int as enviadas, count(*) filter (where drive_en is null)::int as pendientes,
    max(drive_en) as ultima, (array_agg(drive_error order by id desc) filter (where drive_error is not null and drive_en is null))[1] as error from fichas`;
  return r;
}
