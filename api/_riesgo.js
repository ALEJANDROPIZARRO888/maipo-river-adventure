import { db, fmtFecha } from './_lib.js';
import { ensureBajadas } from './_bajadas.js';
import { notificar } from './_notif.js';
import { tieneCondicion } from './_auto.js';
import { caudalActual, nivel as nivelDe, ESTACIONES } from './_caudal.js';

// Avisos de seguridad que nacen de la ficha del pasajero. Cada uno llega a dos personas, una sola vez a cada una:
//  · la recepción (y administración);
//  · el guía de la balsa donde va ese pasajero, cuando ya aceptó el turno (antes de aceptar no ve datos de salud).
//    Si el pasajero cambia de balsa, se avisa al guía nuevo.
// 1. Riesgo médico: apenas llega la ficha, cualquier día.
// 2. No sabe nadar: solo cuando el río está en nivel ALTO (o crítico) según los umbrales de caudal de la app, y solo para
//    las salidas de hoy (el nivel es el de ahora). Se revisa al llegar la ficha, al repartir balsas, cuando el guía
//    acepta y cada vez que la app lee el caudal: si el río sube durante el día, el aviso sale en ese momento.
// Nunca lanza: un aviso fallido no frena la ficha ni el armado.

// Puntos de la declaración de salud que cuentan como riesgo médico. "Régimen alimenticio" no es riesgo para el río.
export const RIESGO = { cronica: 'Enfermedad crónica', medicamentos: 'Medicamentos', alergias: 'Alergia', lesion: 'Lesión u operación reciente', embarazada: 'Embarazada', otros: 'Otros' };
export const NIVELES_NADO = ['alto', 'critico'];

export function riesgoMedico(f) {
  const s = typeof f.salud === 'string' ? (() => { try { return JSON.parse(f.salud); } catch { return null; } })() : f.salud;
  if (s && typeof s === 'object') return Object.keys(RIESGO).filter(k => s[k] && s[k].v === true).map(k => RIESGO[k] + (s[k].d ? ': ' + s[k].d : ''));
  return tieneCondicion(f.medico) ? [String(f.medico).trim()] : []; // fichas del formato anterior: texto libre
}

const hoyCL = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });

// Nivel del río ahora, con la misma regla que la tarjeta de caudal de la app: umbrales del admin y, si hay, la corrección
// manual del día (que manda sobre la medición). Sin umbrales configurados no hay nivel.
async function confGet(q, k) { const [r] = await q`select v from config where k = ${k}`; if (!r) return null; try { return JSON.parse(r.v); } catch { return null; } }
export async function nivelActual(q = db()) {
  const umbrales = await confGet(q, 'caudal_umbrales');
  if (!umbrales) return { nivel: null, valor: null };
  const ajuste = await confGet(q, 'caudal_ajuste');
  let valor = ajuste && ajuste.fecha === hoyCL() ? ajuste.valor : null;
  if (valor === null) {
    const est = ESTACIONES[umbrales.estacion] ? umbrales.estacion : 'ingenio';
    const f = await caudalActual(q);
    valor = f && f.estaciones[est] ? f.estaciones[est].caudal : null;
  }
  return { nivel: nivelDe(valor, umbrales), valor };
}

let listo = false;
async function ensureRiesgo(q) {
  if (listo) return;
  await ensureBajadas();
  await q.transaction([
    q`alter table fichas add column if not exists riesgo_recep_en timestamptz`, // riesgo médico: cuándo se avisó a la recepción
    q`alter table fichas add column if not exists riesgo_guia_id int`, // riesgo médico: a qué guía se le avisó
    q`alter table fichas add column if not exists nada_recep_en timestamptz`, // no sabe nadar con río alto: recepción
    q`alter table fichas add column if not exists nada_guia_id int` // no sabe nadar con río alto: guía
  ]);
  listo = true;
}

const corto = s => { const t = String(s ?? ''); return t.length > 160 ? t.slice(0, 159) + '…' : t; };

// Guía con el turno aceptado en la balsa del pasajero (o nada si aún no hay / la app no está instalada).
async function guiaDe(q, boteId) {
  if (!boteId) return null;
  try { const [g] = await q`select id, trabajador_id from turnos where bote_id = ${boteId} and funcion = 'guia' and estado = 'aceptado' order by id desc limit 1`; return g || null; }
  catch (e) { if (e && e.code === '42P01') return null; throw e; }
}

// Avisa a la recepción una vez por ficha y al guía de su balsa. La marca va antes del aviso, en una sentencia
// condicional, para que dos llamadas a la vez no dupliquen.
async function avisarPar(q, f, { medico, recep, guia }) {
  if (!(medico ? f.riesgo_recep_en : f.nada_recep_en)) {
    const [gan] = medico
      ? await q`update fichas set riesgo_recep_en = now() where id = ${f.id} and riesgo_recep_en is null returning id`
      : await q`update fichas set nada_recep_en = now() where id = ${f.id} and nada_recep_en is null returning id`;
    if (gan) await notificar(q, 'admins+reservas', { ...recep, ruta: 'fichas', ref: f.id });
  }
  const g = await guiaDe(q, f.bote_id);
  if (!g || g.trabajador_id === (medico ? f.riesgo_guia_id : f.nada_guia_id)) return;
  const [gan] = medico
    ? await q`update fichas set riesgo_guia_id = ${g.trabajador_id} where id = ${f.id} and riesgo_guia_id is distinct from ${g.trabajador_id}::int returning id`
    : await q`update fichas set nada_guia_id = ${g.trabajador_id} where id = ${f.id} and nada_guia_id is distinct from ${g.trabajador_id}::int returning id`;
  if (gan) await notificar(q, g.trabajador_id, { ...guia, ruta: 'turno:' + g.id, ref: f.id });
}

// Revisa fichas y avisa lo que falte. Qué fichas: { ids }, las de una salida { bajadaId } y/o las de un día { fecha }.
// nivelHoy ({ nivel, valor }) evita leer el caudal otra vez cuando quien llama ya lo tiene.
export async function avisarRiesgo(q = db(), { ids = [], bajadaId = null, fecha = null, nivelHoy = null } = {}) {
  try {
    await ensureRiesgo(q);
    const fichas = await q`
      select f.id, f.nombre, f.salud, f.medico, f.sabe_nadar, f.menor, f.edad, f.bote_id, f.riesgo_recep_en, f.riesgo_guia_id, f.nada_recep_en, f.nada_guia_id,
             bo.nombre as bote, coalesce(r.fecha, bj.fecha)::text as fecha, coalesce(r.horario, bj.horario) as horario, f.salida
      from fichas f left join reservas r on r.id = f.reserva_id
        left join bajadas bj on bj.id = coalesce(f.bajada_id, r.bajada_id)
        left join botes bo on bo.id = f.bote_id
      where f.id = any(${ids.map(Number).filter(n => n > 0)}::int[])
        or (${bajadaId}::int is not null and coalesce(f.bajada_id, r.bajada_id) = ${bajadaId}::int)
        or (${fecha}::date is not null and coalesce(r.fecha, bj.fecha) = ${fecha}::date)`;
    const hoy = hoyCL();
    let nv = nivelHoy;
    for (const f of fichas) {
      const cuando = f.fecha ? `${f.fecha === hoy ? 'hoy' : fmtFecha(f.fecha, 'es').replace(/ de \d{4}$/, '')} ${f.horario}` : (f.salida || 'salida por asignar');
      const donde = f.bote ? ' · ' + f.bote : '';

      // 1. Riesgo médico
      const riesgos = riesgoMedico(f);
      if (riesgos.length) {
        const detalle = corto([...riesgos, f.menor ? `menor (${f.edad} años)` : null].filter(Boolean).join(' · '));
        await avisarPar(q, f, {
          medico: true,
          recep: { tipo: 'riesgo', titulo: `⚠️ Riesgo médico: ${f.nombre}`, cuerpo: `${detalle} · ${cuando}${donde}` },
          guia: { tipo: 'riesgo', titulo: `⚠️ Pasajero con riesgo médico en tu balsa: ${f.nombre}`, cuerpo: `${detalle} · ${f.bote || 'tu balsa'} · ${cuando}` }
        });
      }

      // 2. No sabe nadar, solo con el río alto y para las salidas de hoy
      if (f.sabe_nadar === false && f.fecha === hoy) {
        if (!nv) nv = await nivelActual(q).catch(() => ({ nivel: null, valor: null }));
        if (!NIVELES_NADO.includes(nv.nivel)) continue;
        const rio = `Río ${nv.nivel === 'critico' ? 'sobre el límite' : 'alto'}${nv.valor != null ? ` (${String(nv.valor).replace('.', ',')} m³/s)` : ''}`;
        await avisarPar(q, f, {
          medico: false,
          recep: { tipo: 'no_nada', titulo: `⚠️ Río alto: ${f.nombre} no sabe nadar`, cuerpo: `${rio} · ${cuando}${donde}` },
          guia: { tipo: 'no_nada', titulo: `⚠️ Río alto: ${f.nombre} no sabe nadar (tu balsa)`, cuerpo: `${rio} · ${f.bote || 'tu balsa'} · ${cuando}` }
        });
      }
    }
  } catch (e) {
    console.error('aviso riesgo', e && e.message);
  }
}
