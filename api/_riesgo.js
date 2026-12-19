import { db, fmtFecha } from './_lib.js';
import { ensureBajadas } from './_bajadas.js';
import { notificar } from './_notif.js';
import { tieneCondicion } from './_auto.js';

// Riesgo médico declarado en la ficha del pasajero. Avisa a dos personas, una sola vez cada una:
//  · la recepción (y administración) apenas llega la ficha, para que lo sepan antes de armar las balsas;
//  · el guía de la balsa donde va ese pasajero, cuando ya aceptó el turno (antes de aceptar no ve datos de salud).
// Si el pasajero cambia de balsa, se avisa al guía nuevo. Nunca lanza: un aviso fallido no frena la ficha ni el armado.

// Puntos de la declaración de salud que cuentan como riesgo médico. "Régimen alimenticio" no es riesgo para el río;
// "¿Sabe nadar?" no es médico, pero si el pasajero tiene riesgo se suma al aviso porque cambia cómo lo cuida el guía.
export const RIESGO = { cronica: 'Enfermedad crónica', medicamentos: 'Medicamentos', alergias: 'Alergia', lesion: 'Lesión u operación reciente', embarazada: 'Embarazada', otros: 'Otros' };

export function riesgoMedico(f) {
  const s = typeof f.salud === 'string' ? (() => { try { return JSON.parse(f.salud); } catch { return null; } })() : f.salud;
  if (s && typeof s === 'object') return Object.keys(RIESGO).filter(k => s[k] && s[k].v === true).map(k => RIESGO[k] + (s[k].d ? ': ' + s[k].d : ''));
  return tieneCondicion(f.medico) ? [String(f.medico).trim()] : []; // fichas del formato anterior: texto libre
}

let listo = false;
async function ensureRiesgo(q) {
  if (listo) return;
  await ensureBajadas();
  await q.transaction([
    q`alter table fichas add column if not exists riesgo_recep_en timestamptz`, // cuándo se avisó a la recepción
    q`alter table fichas add column if not exists riesgo_guia_id int` // a qué guía se le avisó (cambia si el pasajero cambia de balsa)
  ]);
  listo = true;
}

const corto = s => { const t = String(s ?? ''); return t.length > 160 ? t.slice(0, 159) + '…' : t; };

// { ids: [fichas] } y/o { bajadaId }: revisa esas fichas y avisa lo que falte.
export async function avisarRiesgo(q = db(), { ids = [], bajadaId = null } = {}) {
  try {
    await ensureRiesgo(q);
    const fichas = await q`
      select f.id, f.nombre, f.salud, f.medico, f.sabe_nadar, f.menor, f.edad, f.bote_id, f.riesgo_recep_en, f.riesgo_guia_id,
             bo.nombre as bote, coalesce(r.fecha, bj.fecha)::text as fecha, coalesce(r.horario, bj.horario) as horario, f.salida
      from fichas f left join reservas r on r.id = f.reserva_id
        left join bajadas bj on bj.id = coalesce(f.bajada_id, r.bajada_id)
        left join botes bo on bo.id = f.bote_id
      where f.id = any(${ids.map(Number).filter(n => n > 0)}::int[]) or (${bajadaId}::int is not null and coalesce(f.bajada_id, r.bajada_id) = ${bajadaId}::int)`;
    for (const f of fichas) {
      const riesgos = riesgoMedico(f);
      if (!riesgos.length) continue;
      const extra = [f.sabe_nadar === false ? 'NO SABE NADAR' : null, f.menor ? `menor (${f.edad} años)` : null].filter(Boolean);
      const detalle = corto([...riesgos, ...extra].join(' · '));
      const cuando = f.fecha ? `${fmtFecha(f.fecha, 'es').replace(/ de \d{4}$/, '')} ${f.horario}` : (f.salida || 'salida por asignar');

      // Recepción y administración: una vez por ficha. La marca va primero para que dos llamadas a la vez no dupliquen.
      if (!f.riesgo_recep_en) {
        const [gan] = await q`update fichas set riesgo_recep_en = now() where id = ${f.id} and riesgo_recep_en is null returning id`;
        if (gan) await notificar(q, 'admins+reservas', {
          tipo: 'riesgo', titulo: `⚠️ Riesgo médico: ${f.nombre}`, ruta: 'fichas', ref: f.id,
          cuerpo: `${detalle} · ${cuando}${f.bote ? ' · ' + f.bote : ''}`
        });
      }

      // Guía de su balsa, solo si ya aceptó el turno. Si el pasajero cambió de balsa, se avisa al guía nuevo.
      if (!f.bote_id) continue;
      let g;
      try { [g] = await q`select id, trabajador_id from turnos where bote_id = ${f.bote_id} and funcion = 'guia' and estado = 'aceptado' order by id desc limit 1`; }
      catch (e) { if (e && e.code === '42P01') continue; throw e; } // la app del equipo aún no está instalada: no hay guías
      if (!g || g.trabajador_id === f.riesgo_guia_id) continue;
      const [gan] = await q`update fichas set riesgo_guia_id = ${g.trabajador_id} where id = ${f.id} and riesgo_guia_id is distinct from ${g.trabajador_id}::int returning id`;
      if (gan) await notificar(q, g.trabajador_id, {
        tipo: 'riesgo', titulo: `⚠️ Pasajero con riesgo médico en tu balsa: ${f.nombre}`, ruta: 'turno:' + g.id, ref: f.id,
        cuerpo: `${detalle} · ${f.bote || 'tu balsa'} · ${cuando}`
      });
    }
  } catch (e) {
    console.error('aviso riesgo', e && e.message);
  }
}
