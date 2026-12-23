import { waitUntil } from '@vercel/functions';
import { enviarFichasDrive, fichaCompletaPdf, pdfDeFicha } from './_fichasDrive.js';
import { SALUD } from './_fichaPdf.js';
import { reservaCambio } from './_reservasDrive.js';
import { db, ensureSchema, cors, body, clientIp, sendMail, esc, fmtFecha, emailShell } from './_lib.js';
import { ensureBajadas } from './_bajadas.js';
import { puede } from './_auth.js';

const MAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const clip = (v, n) => String(v ?? '').trim().slice(0, n);
const palabras = t => t.trim().split(/\s+/).filter(Boolean).length;
const SALUD_DET = ['alergias', 'medicamentos', 'cronica', 'lesion', 'dieta', 'otros']; // con "Sí" hay que especificar
const SALUD_ES = { alergias: 'Alergias', medicamentos: 'Medicamentos', cronica: 'Enfermedad crónica', lesion: 'Lesión u operación reciente', embarazada: 'Embarazada', dieta: 'Régimen alimenticio especial', otros: 'Otros' };
const ahora = (loc = 'es-CL') => new Date().toLocaleString(loc, { timeZone: 'America/Santiago', dateStyle: 'long', timeStyle: 'short' });

function edadDe(nac) {
  const n = new Date(nac + 'T00:00:00Z');
  if (isNaN(n)) return null;
  const h = new Date();
  let a = h.getUTCFullYear() - n.getUTCFullYear();
  const m = h.getUTCMonth() - n.getUTCMonth();
  if (m < 0 || (m === 0 && h.getUTCDate() < n.getUTCDate())) a--;
  return a >= 0 && a < 120 ? a : null;
}

export default async function handler(req, res) {
  if (cors(req, res)) return;
  try {
    await ensureSchema();
    const q = db();

    if (req.method === 'GET') {
      // La ficha en PDF (mismo documento que queda en el Drive), para la app del equipo.
      if (req.query.pdf) {
        if (!(await puede(req, 'reservas'))) return res.status(401).json({ error: 'no autorizado' });
        const f = await fichaCompletaPdf(q, parseInt(req.query.pdf, 10) || 0);
        if (!f) return res.status(404).json({ error: 'ficha no encontrada' });
        const buf = await pdfDeFicha(q, f);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="Ficha ${f.id}.pdf"`);
        res.setHeader('Cache-Control', 'private, no-store');
        res.statusCode = 200;
        return res.end(buf);
      }
      // Admin: todas las fichas (las más nuevas primero)
      if (req.query.lista) {
        if (!(await puede(req, 'reservas'))) return res.status(401).json({ error: 'no autorizado' });
        await ensureBajadas();
        // Fecha y horario: los de la reserva o, en las fichas por QR, los de la salida asignada. Y la balsa, si ya tiene.
        const fichas = await q`
          select f.id, f.creada, f.nombre, f.documento, f.nacimiento::text as nacimiento, f.edad, f.telefono, f.correo,
                 f.nacionalidad, f.idioma, f.emergencia_nombre, f.medico, f.menor, f.apoderado, f.sabe_nadar, f.uso_imagen, f.grupo, f.acompanantes,
                 f.peso, f.contactos, f.salud, f.embarque, f.consent_datos, f.idioma_ficha,
                 f.salida, f.tramo, f.firma, f.ip, f.reserva_id, r.nombre as titular,
                 coalesce(r.fecha, bj.fecha)::text as fecha, coalesce(r.horario, bj.horario) as horario, bo.nombre as balsa
          from fichas f left join reservas r on r.id = f.reserva_id
            left join bajadas bj on bj.id = coalesce(f.bajada_id, r.bajada_id)
            left join botes bo on bo.id = f.bote_id
          order by f.id desc limit 500`;
        return res.status(200).json({ fichas });
      }
      // Público: datos de la reserva para mostrar en la ficha
      const t = String(req.query.r || '');
      const [r] = await q`select id, nombre, fecha::text as fecha, horario, personas, tramo from reservas where token = ${t}`;
      if (!r) return res.status(404).json({ error: 'reserva no encontrada' });
      const [c] = await q`select count(*)::int as n from fichas where reserva_id = ${r.id}`;
      return res.status(200).json({ titular: r.nombre, fecha: r.fecha, horario: r.horario, personas: r.personas, tramo: r.tramo, fichas: c.n });
    }

    // Admin: asignar una ficha a una salida (las fichas con reserva ya heredan la de su reserva) y a una balsa
    if (req.method === 'PATCH') {
      await ensureBajadas();
      if (!(await puede(req, 'balsas'))) return res.status(401).json({ error: 'no autorizado' });
      const b = await body(req);
      const id = parseInt(b.id, 10);
      const [f] = id > 0 ? await q`select f.bajada_id, f.bote_id, r.bajada_id as rbajada from fichas f left join reservas r on r.id = f.reserva_id where f.id = ${id}` : [];
      if (!f) return res.status(404).json({ error: 'la ficha no existe' });

      const bajada = 'bajada_id' in b ? (b.bajada_id == null ? null : parseInt(b.bajada_id, 10)) : f.bajada_id;
      if (bajada !== null) {
        if (!(bajada > 0)) return res.status(400).json({ error: 'salida inválida' });
        const [s] = await q`select id from bajadas where id = ${bajada}`;
        if (!s) return res.status(404).json({ error: 'la salida no existe' });
      }
      const efectiva = bajada ?? f.rbajada;

      const pedida = 'bote_id' in b;
      let bote = pedida ? (b.bote_id == null ? null : parseInt(b.bote_id, 10)) : f.bote_id;
      if (bote !== null) {
        if (!(bote > 0)) return res.status(400).json({ error: 'balsa inválida' });
        const [x] = await q`select bajada_id, nombre, capacidad, (select count(*)::int from fichas where bote_id = botes.id and id <> ${id}) as ocupados
          from botes where id = ${bote}`;
        if (!x) return res.status(404).json({ error: 'la balsa no existe' });
        if (x.bajada_id !== efectiva) {
          if (pedida) return res.status(409).json({ error: 'Esa balsa es de otra salida.' });
          bote = null; // cambió de salida: pierde la balsa que tenía
        } else if (x.ocupados >= x.capacidad) {
          return res.status(409).json({ error: `${x.nombre} ya está llena (${x.capacidad} de ${x.capacidad}).` });
        }
      }
      await q`update fichas set bajada_id = ${bajada}, bote_id = ${bote} where id = ${id}`;
      // Si el pasajero tiene riesgo médico y cambió de balsa, se avisa al guía de la balsa nueva.
      await import('./_riesgo.js').then(m => m.avisarRiesgo(q, { ids: [id] })).catch(() => {});
      return res.status(200).json({ ok: true });
    }

    if (req.method !== 'POST') return res.status(405).json({ error: 'método no permitido' });
    const b = await body(req);
    if (b.website) return res.status(200).json({ ok: true }); // honeypot anti-bot

    // Reserva opcional: la ficha puede llegar con ?r=TOKEN (link del correo) o libre (QR de la base)
    let r = null;
    if (b.r) {
      [r] = await q`select id, nombre, fecha::text as fecha, horario, personas, tramo, grupo from reservas where token = ${String(b.r)}`;
      if (!r) return res.status(404).json({ error: 'reserva no encontrada' });
    }

    const lang = ['EN', 'IT'].includes(b.idiomaFicha) ? b.idiomaFicha : 'ES';
    const es = lang === 'ES', it = lang === 'IT';
    const nombre = clip(b.nombre, 120);
    const documento = clip(b.rut ?? b.documento, 40);
    const telefono = clip(b.telefono, 40);
    const correo = clip(b.email ?? b.correo, 160);
    const nacionalidad = clip(b.nacionalidad, 60);
    const idioma = clip(b.idioma, 40) || lang;
    // Ficha de la plantilla oficial: contactos de urgencia (hasta 2), declaración de salud Sí/No, peso y embarque.
    const plantilla = b.salud && typeof b.salud === 'object';
    const contactos = (Array.isArray(b.contactos) ? b.contactos : []).slice(0, 2)
      .map(c => ({ nombre: clip(c && c.nombre, 120), parentesco: clip(c && c.parentesco, 60), telefono: clip(c && c.telefono, 40) }))
      .filter(c => c.nombre || c.telefono);
    let salud = null;
    if (plantilla) {
      salud = {};
      for (const k of SALUD) {
        const x = b.salud[k] || {};
        salud[k] = { v: x.v === true ? true : x.v === false ? false : null, d: clip(x.d, 200) };
      }
    }
    const pesoN = b.peso === '' || b.peso == null ? null : Number(String(b.peso).replace(',', '.'));
    const peso = pesoN !== null && isFinite(pesoN) ? Math.round(pesoN * 10) / 10 : null;
    const embarque = ['san_alfonso', 'melocoton'].includes(b.embarque) ? b.embarque : null;
    const c1 = contactos[0];
    const emergencia = plantilla ? (c1 ? [c1.nombre, c1.parentesco && `(${c1.parentesco})`, c1.telefono].filter(Boolean).join(' ') : '') : clip(b.emergencia, 200);
    const grupo = clip(b.grupo, 80).replace(/\s+/g, ' ') || (r && r.grupo) || null, acompanantes = clip(b.acompanantes, 300) || null;
    const medico = plantilla
      ? (Object.keys(SALUD_ES).filter(k => salud[k].v === true).map(k => SALUD_ES[k] + (salud[k].d ? ': ' + salud[k].d : '')).join('; ') || 'ninguna')
      : (clip(b.medico, 1000) || (es ? 'ninguna' : 'none'));
    const firma = clip(b.firma, 120);
    const salida = clip(b.salida, 80);
    const tramo = clip(b.tramo, 80) || (r ? r.tramo : '');
    const consentTexto = clip(b.consentTexto, 6000);
    const nacimiento = /^\d{4}-\d{2}-\d{2}$/.test(String(b.nacimiento || '')) ? String(b.nacimiento) : null;
    const edad = nacimiento ? edadDe(nacimiento) : null;
    const menor = edad !== null && edad < 18;
    const apoNombre = clip(b.apoderado, 120);
    const apoRut = clip(b.apoderadoRut, 60);
    const apoPar = clip(b.apoderadoParentesco, 60);
    const sabeNadar = plantilla ? salud.nada.v === true : b.sabeNadar === true;
    const usoImagen = b.usoImagen === true;
    const consentDatos = plantilla ? b.consentDatos === true : null;
    // Firma dibujada: solo PNG en data URL y de tamaño razonable (la app la reduce a 600 px).
    const firmaImg = typeof b.firmaImg === 'string' && b.firmaImg.length < 250000 && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(b.firmaImg) ? b.firmaImg : null;

    const errores = [];
    if (palabras(nombre) < 2) errores.push('nombre');
    if (!documento) errores.push('rut');
    if (edad === null) errores.push('nacimiento');
    if (telefono.replace(/\D/g, '').length < 6) errores.push('telefono');
    if (!MAIL_RE.test(correo)) errores.push('email');
    if (!emergencia) errores.push('emergencia');
    if (plantilla) {
      if (!c1 || palabras(c1.nombre) < 1 || c1.telefono.replace(/\D/g, '').length < 6) errores.push('contacto');
      if (contactos[1] && contactos[1].telefono && contactos[1].telefono.replace(/\D/g, '').length < 6) errores.push('contacto2');
      if (!(peso >= 10 && peso <= 250)) errores.push('peso');
      for (const k of SALUD) {
        if (salud[k].v === null) errores.push('salud_' + k);
        else if (salud[k].v === true && SALUD_DET.includes(k) && !salud[k].d) errores.push('salud_' + k);
      }
      if (typeof b.usoImagen !== 'boolean') errores.push('imagen');
      if (!consentDatos) errores.push('datos');
    }
    if (menor && (!apoNombre || !apoRut)) errores.push('apoderado');
    if (b.consentimiento !== true) errores.push('consentimiento');
    if (palabras(firma) < 2 || firma.length <= 5) errores.push('firma');
    if (errores.length) return res.status(400).json({ error: 'datos inválidos', campos: errores });

    const ip = clientIp(req);
    if (ip) {
      const [k] = await q`select count(*)::int as n from fichas where ip = ${ip} and creada > now() - interval '10 minutes'`;
      if (k.n >= 20) return res.status(429).json({ error: 'demasiados envíos, intenta en unos minutos' });
    }
    let total = null;
    if (r) {
      const [c] = await q`select count(*)::int as n from fichas where reserva_id = ${r.id}`;
      if (c.n >= r.personas + 10) return res.status(429).json({ error: 'demasiadas fichas para esta reserva' });
      total = c.n + 1;
    }

    const apo = menor ? JSON.stringify(apoPar ? { nombre: apoNombre, rut: apoRut, parentesco: apoPar } : { nombre: apoNombre, rut: apoRut }) : null;
    const [nueva] = await q`insert into fichas
      (reserva_id, nombre, documento, nacimiento, telefono, correo, nacionalidad, idioma, emergencia_nombre, medico,
       menor, apoderado, consentimiento, firma, ip, salida, tramo, edad, sabe_nadar, uso_imagen, consent_texto, idioma_ficha, grupo, acompanantes, firma_img,
       peso, contactos, salud, embarque, consent_datos)
      values (${r ? r.id : null}, ${nombre}, ${documento}, ${nacimiento}, ${telefono}, ${correo}, ${nacionalidad || null}, ${idioma},
              ${emergencia}, ${medico}, ${menor}, ${apo}::jsonb, true, ${firma}, ${ip}, ${salida || null}, ${tramo || null},
              ${edad}, ${sabeNadar}, ${usoImagen}, ${consentTexto || null}, ${lang}, ${grupo}, ${acompanantes}, ${firmaImg},
              ${peso}, ${plantilla ? JSON.stringify(contactos) : null}::jsonb, ${salud ? JSON.stringify(salud) : null}::jsonb, ${embarque}, ${consentDatos}) returning id`;
    // Riesgo médico (y "no sabe nadar" si hoy el río está alto): aviso a la recepción y al guía de su balsa, si ya tiene.
    // Corre después de responder: leer el caudal no debe demorar al pasajero.
    try { waitUntil(import('./_riesgo.js').then(m => m.avisarRiesgo(q, { ids: [nueva.id] })).catch(() => {})); } catch {}
    // Copia en el Drive de la empresa (PDF + fila en la planilla). Corre después de responder; si falla, el cron la reintenta.
    try { waitUntil(enviarFichasDrive(q, { ids: [nueva.id] }).catch(e => console.error('ficha a drive', e && e.message))); } catch {}
    if (r) await reservaCambio(q, r.id); // la planilla del día muestra cuántas fichas lleva cada reserva
    // La ficha en PDF (mismo documento que queda en el Drive) va adjunta a los correos.
    let adjuntos;
    try {
      const ff = await fichaCompletaPdf(q, nueva.id);
      if (ff) adjuntos = [{ filename: `${es ? 'Ficha' : it ? 'Modulo' : 'Form'} ${nueva.id} - ${nombre.replace(/[\\/:*?"<>|#%]+/g, ' ')}.pdf`, content: await pdfDeFicha(q, ff), contentType: 'application/pdf' }];
    } catch (e) { console.error('pdf ficha', e && e.message); }

    // ---- Correos automáticos (no bloquean la respuesta si fallan)
    const base = process.env.PUBLIC_BASE_URL || `https://${req.headers.host}`;
    const admin = process.env.ADMIN_EMAIL || 'maiporiveradventure@gmail.com';
    const primer = esc(nombre.split(/\s+/)[0]);
    const cuando = r
      ? `${fmtFecha(r.fecha, lang.toLowerCase())} · ${esc(r.horario)}${es ? ' hrs' : ''}`
      : (salida ? esc(salida) : (es ? 'salida por confirmar' : it ? 'uscita da confermare' : 'departure to be confirmed'));
    const tramoH = tramo ? ` · ${esc(tramo)}` : '';
    const li = arr => '<ul style="margin:6px 0 12px;padding-left:20px">' + arr.map(x => '<li>' + x + '</li>').join('') + '</ul>';

    const paraPasajero = it
      ? `<h2 style="margin:8px 0">Ciao ${primer}, il tuo modulo è pronto</h2>
         <p>La tua registrazione è stata salvata per: <b>${cuando}</b>${tramoH}.</p>
         <p style="margin:12px 0 0"><b>Cosa ricordare</b></p>
         ${li(['Arriva 20 minuti prima alla nostra base a San Alfonso.', 'Porta costume da bagno, asciugamano e un cambio asciutto.', 'Casco, giubbotto e muta li mettiamo noi.', 'La guida terrà il briefing di sicurezza prima di salire sul gommone.'])}
         <p style="font-size:13px;color:#5b6167">Dopo la discesa ti inviamo via email le foto della giornata, in omaggio.</p>
         <hr style="border:0;border-top:1px solid #c9ccd0;margin:18px 0">
         <p style="margin:0 0 6px"><b>Consenso di sicurezza</b>: accettato e firmato elettronicamente da <b>${esc(firma)}</b> il ${esc(ahora('it-IT'))} (ora del Cile).</p>
         ${consentTexto ? `<div style="font-size:12px;line-height:1.5;color:#5b6167;border:1px solid #c9ccd0;padding:10px">${esc(consentTexto)}</div>` : ''}
         <p style="font-size:13px;color:#5b6167">In allegato trovi il modulo firmato in PDF; ne conserviamo una copia. Se devi cambiare qualcosa, scrivici su WhatsApp: <a href="https://wa.me/56976437931">+56 9 7643 7931</a></p>`
      : es
      ? `<h2 style="margin:8px 0">Hola ${primer}, tu ficha está lista</h2>
         <p>Tu registro quedó guardado para: <b>${cuando}</b>${tramoH}.</p>
         <p style="margin:12px 0 0"><b>Qué recordar</b></p>
         ${li(['Llega 20 minutos antes a nuestra base en San Alfonso.', 'Trae traje de baño, toalla y una muda seca.', 'El casco, el chaleco y el traje los ponemos nosotros.', 'Tu guía dará la charla de seguridad antes de subir a la balsa.'])}
         <p style="font-size:13px;color:#5b6167">Después de la bajada te enviamos las fotos del día por correo, de regalo.</p>
         <hr style="border:0;border-top:1px solid #c9ccd0;margin:18px 0">
         <p style="margin:0 0 6px"><b>Consentimiento de seguridad</b>: aceptado y firmado electrónicamente por <b>${esc(firma)}</b> el ${esc(ahora())}.</p>
         ${consentTexto ? `<div style="font-size:12px;line-height:1.5;color:#5b6167;border:1px solid #c9ccd0;padding:10px">${esc(consentTexto)}</div>` : ''}
         <p style="font-size:13px;color:#5b6167">Adjuntamos tu ficha firmada en PDF y guardamos una copia. Si necesitas cambiar algo, escríbenos por WhatsApp: <a href="https://wa.me/56976437931">+56 9 7643 7931</a></p>`
      : `<h2 style="margin:8px 0">Hi ${primer}, your form is ready</h2>
         <p>Your registration is saved for: <b>${cuando}</b>${tramoH}.</p>
         <p style="margin:12px 0 0"><b>What to remember</b></p>
         ${li(['Arrive 20 minutes early at our base in San Alfonso.', 'Bring swimwear, a towel and dry clothes.', 'Helmet, vest and wetsuit are on us.', 'Your guide gives the safety briefing before you board.'])}
         <p style="font-size:13px;color:#5b6167">After the descent we email you the day's photos as a gift.</p>
         <hr style="border:0;border-top:1px solid #c9ccd0;margin:18px 0">
         <p style="margin:0 0 6px"><b>Safety consent</b>: accepted and signed electronically by <b>${esc(firma)}</b> on ${esc(ahora())} (Chile time).</p>
         ${consentTexto ? `<div style="font-size:12px;line-height:1.5;color:#5b6167;border:1px solid #c9ccd0;padding:10px">${esc(consentTexto)}</div>` : ''}
         <p style="font-size:13px;color:#5b6167">Your signed form is attached as a PDF and we keep a copy. If you need to change anything, message us on WhatsApp: <a href="https://wa.me/56976437931">+56 9 7643 7931</a></p>`;

    const fila = (k, val) => `<tr><td style="padding:3px 12px 3px 0;color:#5b6167;vertical-align:top">${k}</td><td style="padding:3px 0"><b>${val || '-'}</b></td></tr>`;
    const paraAdmin = `<h2 style="margin:8px 0">Nueva ficha de pasajero${menor ? ' — MENOR DE EDAD' : ''}</h2>
      <p style="margin:0 0 8px">${cuando}${tramoH}${r ? ` · reserva de <b>${esc(r.nombre)}</b>` : ' · ficha libre (QR / link)'}</p>
      <table style="font-size:14px;border-collapse:collapse">
        ${fila('Nombre', esc(nombre))}${fila('Documento', esc(documento))}${fila('Edad', edad + ' años')}
        ${fila('Teléfono', esc(telefono))}${fila('Correo', esc(correo))}${fila('Nacionalidad', esc(nacionalidad))}${fila('Idioma', esc(idioma))}
        ${fila('Peso', peso ? peso + ' kg' : '')}${fila('Emergencia', esc(emergencia))}${contactos[1] ? fila('Contacto 2', esc([contactos[1].nombre, contactos[1].parentesco && `(${contactos[1].parentesco})`, contactos[1].telefono].filter(Boolean).join(' '))) : ''}
        ${fila('Salud', esc(medico))}
        ${fila('Sabe nadar', sabeNadar ? 'sí' : 'NO')}${fila('Uso de imagen', usoImagen ? 'sí' : 'no')}
        ${menor ? fila('Apoderado', esc(apoNombre) + ' — ' + esc(apoRut)) : ''}
        ${fila('Firma', esc(firma))}
      </table>
      <p style="margin:16px 0"><a href="${base}/admin" style="background:#5980a6;color:#fff;text-decoration:none;padding:12px 18px;display:inline-block;font-weight:700">Abrir panel</a></p>`;

    await Promise.allSettled([
      // Aviso al celular de los admin cuando la última ficha de una reserva queda lista (app del equipo). Aislado del flujo del cliente.
      r && total === r.personas ? import('./_notif.js').then(m => m.fichasCompletas({ titular: r.nombre, total, personas: r.personas, fecha: r.fecha, horario: r.horario })).catch(() => {}) : null,
      sendMail({
        to: correo,
        replyTo: admin,
        subject: es ? 'Tu ficha está lista — Maipo River Adventure' : it ? 'Il tuo modulo è pronto — Maipo River Adventure' : 'Your registration is confirmed — Maipo River Adventure',
        html: emailShell(paraPasajero),
        attachments: adjuntos
      }),
      sendMail({
        to: admin,
        replyTo: correo,
        subject: `Nueva ficha — ${nombre}${menor ? ' (MENOR)' : ''}${sabeNadar ? '' : ' · NO SABE NADAR'}`,
        html: emailShell(paraAdmin),
        attachments: adjuntos
      })
    ]);

    return res.status(201).json({ ok: true, fichas: total, personas: r ? r.personas : null });
  } catch (e) {
    console.error('ficha error', e);
    return res.status(500).json({ error: 'error interno' });
  }
}
