import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { LOGO_JPG } from './_logoFicha.js';

// PDF de la ficha de pasajero con el mismo diseño de las plantillas Word de la empresa
// ("Ficha de inscripción y aceptación del riesgo" en español / "Registration and risk acceptance form" en inglés)
// y su traducción al italiano.
// Hoja carta, una página (si un pasajero escribe mucho, sigue en una segunda). Lo usa el respaldo en Drive y el correo.

const AZUL = rgb(0x1f / 255, 0x4e / 255, 0x79 / 255);
const GRIS = rgb(0.5, 0.5, 0.5);
const GRIS_T = rgb(0x55 / 255, 0x55 / 255, 0x55 / 255);
const NEGRO = rgb(0.08, 0.08, 0.08);
const TINTA = rgb(0.05, 0.2, 0.45); // lo que escribió el pasajero, en azul tinta como en papel
const BLANCO = rgb(1, 1, 1);

const W = 612, H = 792, ML = 56.7, MR = 56.7, MT = 36, MB = 30, ANCHO = W - ML - MR;

export const TRAMOS = { san_alfonso_melocoton: 'San Alfonso — Melocotón', melocoton_san_jose: 'Melocotón — San José', seccion_completa: 'Sección completa' };
// Lugar de embarque según el tramo de la salida.
export function embarqueDe(tramo) {
  const t = String(tramo || '').toLowerCase();
  if (!t) return '';
  if (t.startsWith('melocoton') || /^mel/.test(t)) return 'melocoton';
  if (t.includes('alfonso') || t.includes('completa')) return 'san_alfonso';
  return '';
}

export const SALUD = ['nada', 'experiencia', 'seguro', 'alergias', 'medicamentos', 'cronica', 'lesion', 'embarazada', 'dieta', 'otros'];

const TX = {
  ES: {
    titulo: 'FICHA DE INSCRIPCIÓN Y ACEPTACIÓN DEL RIESGO DE LA ACTIVIDAD',
    sub: 'Maipo River Adventure SpA · Prestador de servicios de turismo aventura',
    reg: 'Registro Sernatur N° __________ · maiporiveradventure@gmail.com · www.maiporiveradventure.cl',
    s1: '1. DATOS DE LA ACTIVIDAD', actividad: 'Actividad', actividadV: 'Rafting río Maipo, clase III', fecha: 'Fecha', guia: 'Guía a cargo', rutGuia: 'RUT guía',
    inicio: 'Hora inicio', termino: 'Hora término', embarque: 'Embarque', salidaLlegada: 'Salida y llegada', base: 'Camping Las Paulonias, San José de Maipo',
    recorrido: 'Recorrido:', recorridoV: 'descenso guiado desde el embarque marcado hasta San José de Maipo. No requiere experiencia previa.',
    s2: '2. DATOS PERSONALES', nombre: 'Nombre completo', doc: 'RUT o pasaporte', nac: 'Nacionalidad', fnac: 'Fecha nac. / Edad', tel: 'Teléfono', peso: 'Peso (kg)',
    email: 'Email', idioma: 'Idioma', es: 'Español', en: 'Inglés', otro: 'Otro', anios: 'años',
    s3: '3. CONTACTO EN CASO DE URGENCIA (que no participe en la bajada)', cNombre: 'Nombre', cPar: 'Parentesco', cTel: 'Teléfono',
    s4: '4. DECLARACIÓN DE SALUD Y EXPERIENCIA', si: 'Sí', no: 'No', esp: 'Especificar',
    salud: { nada: '¿Sabe nadar?', experiencia: 'Experiencia en rafting', seguro: '¿Cuenta con seguro?', alergias: 'Alergias', medicamentos: 'Medicamentos',
      cronica: 'Enfermedad crónica (corazón, asma, epilepsia, diabetes)', lesion: 'Lesión u operación reciente', embarazada: 'Embarazada', dieta: 'Régimen alimenticio especial', otros: 'Otros' },
    s5: '5. DECLARACIÓN Y ACEPTACIÓN DEL RIESGO',
    yo: 'Yo,', rutPas: 'RUT/pasaporte',
    decl: 'declaro conocer y entender los riesgos que envuelve la participación en esta actividad (entre ellos caídas al agua, volcamiento, hipotermia, golpes contra rocas y lesiones), los cuales no pueden ser completamente eliminados aun cuando exista el cumplimiento de estándares de seguridad acreditados por el prestador, cuya finalidad es disminuirlos. Participo en forma libre y voluntaria, declaro que la información de salud entregada es verdadera, y me comprometo a usar casco y chaleco en todo momento y a acatar las instrucciones de la empresa y del guía a cargo. Es deber del prestador informar las condiciones y requisitos de la actividad, y de los participantes informarse adecuadamente de ellas.',
    enRep: 'en representación del menor', imagen: 'Uso de imagen:', autorizo: 'Autorizo', noAutorizo: 'No autorizo', imagenFin: 'el uso de mi imagen en la web y redes sociales de la empresa.',
    datos: 'Datos personales:', datosV: 'Autorizo el uso de mis datos, incluidos los de salud, solo para esta actividad y para atender emergencias.',
    menor: 'Menor de edad:', menorV: 'completa y firma el padre, madre o tutor que lo acompaña.', tutor: 'Nombre del tutor:', rut: 'RUT:', parentesco: 'Parentesco:',
    firmaP: 'Firma participante', firmaT: 'Firma padre, madre o tutor (si es menor)', nomRut: 'Nombre y RUT:',
    interno: 'Uso interno:', talla: 'Talla chaleco', balsa: 'Balsa N°', charla: 'Charla', saludRev: 'Salud revisada', apto: 'Apto', verif: 'Verificado por:',
    pie: (id, cuando, ip) => `Ficha N° ${id} · completada y firmada electrónicamente en la web el ${cuando} (hora de Chile)${ip ? ' · IP ' + ip : ''}`,
    firmaEscrita: 'Nombre escrito como firma:', grupo: 'Grupo o empresa:', acomp: 'Acompañantes:', reserva: 'Reserva de:'
  },
  EN: {
    titulo: 'REGISTRATION AND RISK ACCEPTANCE FORM',
    sub: 'Maipo River Adventure SpA · Adventure tourism provider',
    reg: 'Sernatur Registry No. __________ · maiporiveradventure@gmail.com · www.maiporiveradventure.cl',
    s1: '1. ACTIVITY DETAILS', actividad: 'Activity', actividadV: 'Maipo River rafting, class III', fecha: 'Date', guia: 'Lead guide', rutGuia: 'Guide ID',
    inicio: 'Start time', termino: 'End time', embarque: 'Put-in', salidaLlegada: 'Start and end point', base: 'Camping Las Paulonias, San José de Maipo',
    recorrido: 'Route:', recorridoV: 'guided descent from the marked put-in to San José de Maipo. No previous experience required.',
    s2: '2. PERSONAL DETAILS', nombre: 'Full name', doc: 'ID or passport No.', nac: 'Nationality', fnac: 'Date of birth / Age', tel: 'Phone', peso: 'Weight (kg)',
    email: 'Email', idioma: 'Language', es: 'Spanish', en: 'English', otro: 'Other', anios: 'years',
    s3: '3. EMERGENCY CONTACT (someone not on the trip)', cNombre: 'Name', cPar: 'Relationship', cTel: 'Phone',
    s4: '4. HEALTH AND EXPERIENCE STATEMENT', si: 'Yes', no: 'No', esp: 'Details',
    salud: { nada: 'Can you swim?', experiencia: 'Rafting experience', seguro: 'Do you have insurance?', alergias: 'Allergies', medicamentos: 'Medication',
      cronica: 'Chronic condition (heart, asthma, epilepsy, diabetes)', lesion: 'Recent injury or surgery', embarazada: 'Pregnant', dieta: 'Special diet', otros: 'Other' },
    s5: '5. RISK ACKNOWLEDGEMENT AND ACCEPTANCE',
    yo: 'I,', rutPas: 'ID/passport No.',
    decl: 'declare that I know and understand the risks involved in taking part in this activity (including falling into the water, raft flips, hypothermia, impacts against rocks and injuries), which cannot be fully eliminated even when the provider complies with accredited safety standards, whose purpose is to reduce them. I take part freely and voluntarily, I declare that the health information I have given is true, and I agree to wear my helmet and life jacket at all times and to follow the instructions of the company and the lead guide. The provider must inform participants of the conditions and requirements of the activity, and participants must inform themselves adequately about them.',
    enRep: 'on behalf of the minor', imagen: 'Use of images:', autorizo: 'I authorise', noAutorizo: 'I do not authorise', imagenFin: 'the use of my image on the company’s website and social media.',
    datos: 'Personal data:', datosV: 'I consent to the use of my data, including health data, only for this activity and to respond to emergencies.',
    menor: 'Participants under 18:', menorV: 'to be completed and signed by the accompanying parent or guardian.', tutor: 'Guardian’s name:', rut: 'ID:', parentesco: 'Relationship:',
    firmaP: 'Participant signature', firmaT: 'Parent or guardian signature (if under 18)', nomRut: 'Name and ID:',
    interno: 'Staff use:', talla: 'Life jacket size', balsa: 'Raft No.', charla: 'Briefing', saludRev: 'Health checked', apto: 'Fit', verif: 'Checked by:',
    pie: (id, cuando, ip) => `Form No. ${id} · completed and signed electronically on the website on ${cuando} (Chile time)${ip ? ' · IP ' + ip : ''}`,
    firmaEscrita: 'Name typed as signature:', grupo: 'Group or company:', acomp: 'Companions:', reserva: 'Booking by:'
  },
  IT: {
    titulo: 'MODULO DI ISCRIZIONE E ACCETTAZIONE DEL RISCHIO DELL’ATTIVITÀ',
    sub: 'Maipo River Adventure SpA · Operatore di turismo d’avventura',
    reg: 'Registro Sernatur n. __________ · maiporiveradventure@gmail.com · www.maiporiveradventure.cl',
    s1: '1. DATI DELL’ATTIVITÀ', actividad: 'Attività', actividadV: 'Rafting sul fiume Maipo, classe III', fecha: 'Data', guia: 'Guida responsabile', rutGuia: 'Documento guida',
    inicio: 'Ora di inizio', termino: 'Ora di fine', embarque: 'Imbarco', salidaLlegada: 'Partenza e arrivo', base: 'Camping Las Paulonias, San José de Maipo',
    recorrido: 'Percorso:', recorridoV: 'discesa guidata dal punto d’imbarco indicato fino a San José de Maipo. Non serve esperienza precedente.',
    s2: '2. DATI PERSONALI', nombre: 'Nome e cognome', doc: 'Documento o passaporto', nac: 'Nazionalità', fnac: 'Data nascita / Età', tel: 'Telefono', peso: 'Peso (kg)',
    email: 'Email', idioma: 'Lingua', it: 'Italiano', es: 'Spagnolo', en: 'Inglese', otro: 'Altra', anios: 'anni',
    s3: '3. CONTATTO DI EMERGENZA (che non partecipi alla discesa)', cNombre: 'Nome', cPar: 'Parentela', cTel: 'Telefono',
    s4: '4. DICHIARAZIONE DI SALUTE ED ESPERIENZA', si: 'Sì', no: 'No', esp: 'Specificare',
    salud: { nada: 'Sa nuotare?', experiencia: 'Esperienza di rafting', seguro: 'Ha un’assicurazione?', alergias: 'Allergie', medicamentos: 'Farmaci',
        cronica: 'Malattia cronica (cuore, asma, epilessia, diabete)', lesion: 'Infortunio o intervento recente', embarazada: 'Gravidanza', dieta: 'Dieta speciale', otros: 'Altro' },
    s5: '5. DICHIARAZIONE E ACCETTAZIONE DEL RISCHIO',
    yo: 'Io,', rutPas: 'documento/passaporto n.',
    decl: 'dichiaro di conoscere e comprendere i rischi che comporta la partecipazione a questa attività (tra cui cadute in acqua, ribaltamento del gommone, ipotermia, urti contro le rocce e lesioni), i quali non possono essere completamente eliminati nemmeno quando il fornitore rispetta gli standard di sicurezza accreditati, la cui finalità è ridurli. Partecipo in modo libero e volontario, dichiaro che le informazioni sulla salute fornite sono veritiere e mi impegno a indossare casco e giubbotto in ogni momento e a rispettare le istruzioni dell’azienda e della guida responsabile. È dovere del fornitore informare sulle condizioni e sui requisiti dell’attività, e dei partecipanti informarsi adeguatamente su di essi.',
    enRep: 'in rappresentanza del minore', imagen: 'Uso dell’immagine:', autorizo: 'Autorizzo', noAutorizo: 'Non autorizzo', imagenFin: 'l’uso della mia immagine sul sito web e sui social dell’azienda.',
    datos: 'Dati personali:', datosV: 'Autorizzo l’uso dei miei dati, compresi quelli sulla salute, solo per questa attività e per gestire eventuali emergenze.',
    menor: 'Minorenne:', menorV: 'compila e firma il padre, la madre o il tutore che lo accompagna.', tutor: 'Nome del tutore:', rut: 'Documento:', parentesco: 'Parentela:',
    firmaP: 'Firma del partecipante', firmaT: 'Firma del padre, della madre o del tutore (se minorenne)', nomRut: 'Nome e documento:',
    interno: 'Uso interno:', talla: 'Talla chaleco', balsa: 'Balsa N°', charla: 'Charla', saludRev: 'Salud revisada', apto: 'Apto', verif: 'Verificado por:', // lo llena el equipo: en español
    pie: (id, cuando, ip) => `Modulo n. ${id} · compilato e firmato elettronicamente sul sito il ${cuando} (ora del Cile)${ip ? ' · IP ' + ip : ''}`,
    firmaEscrita: 'Nome scritto come firma:', grupo: 'Gruppo o azienda:', acomp: 'Accompagnatori:', reserva: 'Prenotazione di:'
  }
};

// Helvetica estándar usa WinAnsi: se conservan tildes, ñ, ü, etc.; lo que no se puede escribir se aproxima o se cambia por '?'.
const EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
const okChar = c => { const n = c.codePointAt(0); return (n >= 0x20 && n <= 0x7e) || (n >= 0xa0 && n <= 0xff) || EXTRA.includes(c); };
export function limpio(s) {
  return [...String(s ?? '').normalize('NFC').replace(/[\r\n\t]+/g, ' ')].map(c => {
    if (okChar(c)) return c;
    const b = c.normalize('NFD').replace(/[̀-ͯ]/g, '');
    return b && [...b].every(okChar) ? b : '?';
  }).join('');
}

const fechaDMY = f => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(f || '')); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
const iso = d => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : '');

// Lleva una ficha de la base (formato nuevo o antiguo) a lo que pinta el PDF.
export function datosPdf(f, extra = {}) {
  const lang = TX[f.idioma_ficha] ? f.idioma_ficha : 'ES';
  const salud = {};
  const s = (f.salud && typeof f.salud === 'object') ? f.salud : null;
  for (const k of SALUD) salud[k] = s && s[k] ? { v: s[k].v === true ? true : s[k].v === false ? false : null, d: s[k].d || '' } : { v: null, d: '' };
  if (!s) { // ficha antigua: sabe nadar y condiciones médicas en texto libre
    salud.nada = { v: f.sabe_nadar === true ? true : f.sabe_nadar === false ? false : null, d: '' };
    const m = String(f.medico || '').trim();
    if (m && !/^(ningun[ao]?s?|no|none|nada|n\/a|-|sin)\.?$/i.test(m)) salud.otros = { v: true, d: m };
  }
  let contactos = Array.isArray(f.contactos) ? f.contactos.filter(c => c && (c.nombre || c.telefono)) : [];
  if (!contactos.length && f.emergencia_nombre) contactos = [{ nombre: f.emergencia_nombre, parentesco: '', telefono: '' }];
  const apo = f.apoderado && typeof f.apoderado === 'object' ? f.apoderado : null;
  const idi = String(f.idioma || '').toLowerCase();
  const idioma = /^(es|español|espanol|spanish|castellano)/.test(idi) ? 'es' : /^(en|ingl|english)/.test(idi) ? 'en' : lang === 'IT' && /^it/.test(idi) ? 'it' : (idi ? 'otro' : '');
  return {
    lang, id: f.id, nombre: f.nombre || '', documento: f.documento || '', nacionalidad: f.nacionalidad || '', nacimiento: iso(f.nacimiento), edad: f.edad,
    telefono: f.telefono || '', correo: f.correo || '', peso: f.peso != null && f.peso !== '' ? String(Number(f.peso)) : '',
    idioma, idiomaOtro: idioma === 'otro' ? f.idioma : '', contactos, salud,
    usoImagen: f.uso_imagen === true ? true : f.uso_imagen === false ? false : null,
    consentDatos: f.consent_datos === true || (f.consent_datos == null && f.consentimiento === true),
    menor: !!f.menor, apoderado: apo, firma: f.firma || '', firmaImg: f.firma_img || null,
    fecha: extra.fecha || '', horario: extra.horario || '', guia: extra.guia || '', balsa: extra.balsa || f.bote || '',
    embarque: f.embarque || embarqueDe(extra.tramo || f.b_tramo || f.tramo),
    cuando: extra.cuando || '', ip: f.ip || '', grupo: f.grupo || '', acompanantes: f.acompanantes || '', titular: f.titular || ''
  };
}

// Divide texto en líneas que caben en `ancho`. Admite tokens enriquecidos: {t, f, c} texto y {box} casilla.
function lineas(tokens, ancho, size) {
  const out = []; let linea = [], x = 0;
  const medir = k => (k.box !== undefined ? size + 5 : k.f.widthOfTextAtSize(k.t, size));
  const esp = tokens.length ? tokens.find(k => k.f)?.f.widthOfTextAtSize(' ', size) || 2 : 2;
  for (const k of tokens) {
    const w = medir(k);
    if (linea.length && x + esp + w > ancho) { out.push(linea); linea = []; x = 0; }
    if (!linea.length && k.f && w > ancho) { // palabra larguísima (un correo): se corta
      let t = k.t; while (t) { let n = t.length; while (n > 1 && k.f.widthOfTextAtSize(t.slice(0, n), size) > ancho) n--; out.push([{ ...k, t: t.slice(0, n) }]); t = t.slice(n); }
      continue;
    }
    x += (linea.length ? esp : 0) + w; linea.push(k);
  }
  if (linea.length) out.push(linea);
  return out;
}

export async function pdfFicha(f, extra = {}) {
  const d = datosPdf(f, extra), T = TX[d.lang];
  const doc = await PDFDocument.create();
  doc.setTitle(`${T.titulo} — ${limpio(d.nombre)}`); doc.setAuthor('Maipo River Adventure SpA'); doc.setCreator('App Maipo River Adventure');
  const R = await doc.embedFont(StandardFonts.Helvetica), B = await doc.embedFont(StandardFonts.HelveticaBold), I = await doc.embedFont(StandardFonts.HelveticaOblique);
  let page = doc.addPage([W, H]); let y = H - MT;

  const nueva = () => { page = doc.addPage([W, H]); y = H - MT; };
  const cabe = h => { if (y - h < MB) nueva(); };
  const texto = (t, x, yy, { f = R, size = 8, color = NEGRO } = {}) => page.drawText(limpio(t), { x, y: yy, size, font: f, color });
  const caja = (x, yy, w, h, fill) => page.drawRectangle({ x, y: yy, width: w, height: h, borderColor: GRIS, borderWidth: 0.5, color: fill });
  const casilla = (x, yBase, marcada, size = 8) => {
    const s = size - 1, y0 = yBase - 1;
    page.drawRectangle({ x, y: y0, width: s, height: s, borderColor: NEGRO, borderWidth: 0.6 });
    if (marcada) { // ✓ en tinta
      page.drawLine({ start: { x: x + 1.2, y: y0 + s * 0.5 }, end: { x: x + s * 0.4, y: y0 + 1.2 }, thickness: 1.1, color: TINTA });
      page.drawLine({ start: { x: x + s * 0.4, y: y0 + 1.2 }, end: { x: x + s + 1.5, y: y0 + s + 1.5 }, thickness: 1.1, color: TINTA });
    }
    return s + 3;
  };
  // Tokens a partir de texto (una fuente y color).
  const tk = (t, f = R, c = NEGRO) => limpio(t).split(' ').filter(Boolean).map(w => ({ t: w, f, c }));
  const pintarLineas = (ls, x, yTop, size, lead) => {
    ls.forEach((ln, i) => {
      let xx = x; const yy = yTop - size - i * lead + 1.5;
      ln.forEach((k, j) => {
        if (j) xx += R.widthOfTextAtSize(' ', size);
        if (k.box !== undefined) xx += casilla(xx + (j ? 2.5 : 0), yy, k.box, size) + (j ? 2.5 : 0) + 1.5;
        else { page.drawText(k.t, { x: xx, y: yy, size, font: k.f, color: k.c || NEGRO }); xx += k.f.widthOfTextAtSize(k.t, size); }
      });
    });
  };
  const SZ = 8, LEAD = 9.6, PAD = 3;
  // Fila de tabla: celdas [{w, tokens|t, bold, fill, center}]. Alto según la celda más alta.
  const fila = (celdas, { min = 14, size = SZ } = {}) => {
    const prep = celdas.map(c => {
      const toks = c.tokens || tk(c.t ?? '', c.bold ? B : R, c.tinta ? TINTA : (c.color || NEGRO));
      return { ...c, ls: lineas(toks, c.w - 2 * PAD, size) };
    });
    const h = Math.max(min, ...prep.map(c => c.ls.length * LEAD + 2 * PAD - (LEAD - size) + 1));
    cabe(h);
    let x = ML;
    for (const c of prep) {
      caja(x, y - h, c.w, h, c.fill);
      const altoTxt = c.ls.length * LEAD - (LEAD - size);
      const yTop = y - (h - altoTxt) / 2 + 0.5;
      if (c.center) {
        c.ls.forEach((ln, i) => {
          const ancho = ln.reduce((a, k, j) => a + (j ? R.widthOfTextAtSize(' ', size) : 0) + (k.box !== undefined ? size + 5 : k.f.widthOfTextAtSize(k.t, size)), 0);
          pintarLineas([ln], x + (c.w - ancho) / 2 + (ln[0]?.box !== undefined ? 1.5 : 0), yTop - i * LEAD, size, LEAD);
        });
      } else pintarLineas(c.ls, x + PAD, yTop, size, LEAD);
      x += c.w;
    }
    y -= h;
  };
  const barra = t => { cabe(16 + 14); y -= 6; page.drawRectangle({ x: ML, y: y - 13, width: ANCHO, height: 13, color: AZUL, borderColor: GRIS, borderWidth: 0.5 }); texto(t, ML + PAD, y - 9.6, { f: B, size: 8, color: BLANCO }); y -= 13; };
  const parrafo = (toks, { size = SZ, lead = LEAD, gap = 3 } = {}) => {
    const ls = lineas(toks, ANCHO, size); cabe(ls.length * lead + gap);
    pintarLineas(ls, ML, y, size, lead); y -= ls.length * lead + gap;
  };

  // ---- Encabezado con logo
  const logo = await doc.embedJpg(Buffer.from(LOGO_JPG, 'base64'));
  const lh = 58, lw = lh * logo.width / logo.height;
  page.drawImage(logo, { x: ML + 2, y: y - lh, width: lw, height: lh });
  const cx = ML + lw + 10, cw = ANCHO - lw - 10, centro = (t, f, s, c, yy) => { const tt = limpio(t); let sz = s; while (f.widthOfTextAtSize(tt, sz) > cw && sz > 6) sz -= 0.25; page.drawText(tt, { x: cx + (cw - f.widthOfTextAtSize(tt, sz)) / 2, y: yy, size: sz, font: f, color: c }); };
  centro(T.titulo, B, 11, AZUL, y - 20);
  centro(T.sub, R, 8.5, NEGRO, y - 34);
  centro(T.reg, R, 7, GRIS, y - 45);
  y -= lh + 4;

  // ---- 1. Actividad
  const c4 = [104, 140, 104, ANCHO - 348];
  const L = t => ({ t, bold: true }), V = t => ({ t, tinta: true });
  const at = (cs) => cs.map((c, i) => ({ ...c, w: c4[i] }));
  barra(T.s1);
  fila(at([L(T.actividad), { t: T.actividadV }, L(T.fecha), d.fecha ? V(fechaDMY(d.fecha)) : { t: '____ / ____ / ________' }]));
  fila(at([L(T.guia), V(d.guia), L(T.rutGuia), V('')]));
  fila(at([L(T.inicio), V(d.horario ? d.horario + (d.lang === 'ES' ? ' hrs' : '') : ''), L(T.termino), V('')]));
  fila(at([L(T.embarque), { tokens: [{ box: d.embarque === 'san_alfonso' }, ...tk('San Alfonso'), { box: d.embarque === 'melocoton' }, ...tk('El Melocotón')] }, L(T.salidaLlegada), { t: T.base }]));
  fila([{ w: ANCHO, tokens: [...tk(T.recorrido, B), ...tk(T.recorridoV)] }]);

  // ---- 2. Datos personales
  barra(T.s2);
  const fnac = [fechaDMY(d.nacimiento), d.edad != null ? `${d.edad} ${T.anios}` : ''].filter(Boolean).join(' · ');
  fila(at([L(T.nombre), V(d.nombre), L(T.doc), V(d.documento)]));
  fila(at([L(T.nac), V(d.nacionalidad), L(T.fnac), V(fnac)]));
  fila(at([L(T.tel), V(d.telefono), L(T.peso), V(d.peso)]));
  const idiomas = d.lang === 'IT'
    ? [{ box: d.idioma === 'it' }, ...tk(T.it), { box: d.idioma === 'es' }, ...tk(T.es), { box: d.idioma === 'en' }, ...tk(T.en)]
    : d.lang === 'ES'
    ? [{ box: d.idioma === 'es' }, ...tk(T.es), { box: d.idioma === 'en' }, ...tk(T.en)]
    : [{ box: d.idioma === 'en' }, ...tk(T.en), { box: d.idioma === 'es' }, ...tk(T.es)];
  fila(at([L(T.email), V(d.correo), L(T.idioma), { tokens: [...idiomas, { box: d.idioma === 'otro' }, ...tk(T.otro), ...tk(d.idiomaOtro, R, TINTA)] }]));

  // ---- 3. Contactos de urgencia
  barra(T.s3);
  const c3 = [205, 110, ANCHO - 315];
  fila([{ w: c3[0], t: T.cNombre, bold: true }, { w: c3[1], t: T.cPar, bold: true }, { w: c3[2], t: T.cTel, bold: true }]);
  for (let i = 0; i < 2; i++) {
    const c = d.contactos[i] || {};
    fila([{ w: c3[0], tokens: [...tk(`${i + 1}.`), ...tk(c.nombre || '', R, TINTA)] }, { w: c3[1], ...V(c.parentesco || '') }, { w: c3[2], ...V(c.telefono || '') }]);
  }

  // ---- 4. Salud y experiencia
  barra(T.s4);
  const half = ANCHO / 2, cs = [half - 23 - 23 - 86, 23, 23, 86];
  const cab4 = () => [...['', T.si, T.no, T.esp], ...['', T.si, T.no, T.esp]].map((t, i) => ({ w: cs[i % 4], t, bold: true, center: i % 4 === 1 || i % 4 === 2 }));
  fila(cab4());
  const izq = ['nada', 'experiencia', 'seguro', 'alergias', 'medicamentos'], der = ['cronica', 'lesion', 'embarazada', 'dieta', 'otros'];
  const celdasSalud = k => {
    const s = d.salud[k];
    return [{ w: cs[0], t: T.salud[k], bold: true }, { w: cs[1], tokens: [{ box: s.v === true }], center: true },
      { w: cs[2], tokens: [{ box: s.v === false }], center: true }, { w: cs[3], t: s.d, tinta: true }];
  };
  for (let i = 0; i < 5; i++) fila([...celdasSalud(izq[i]), ...celdasSalud(der[i])], { min: 16 });

  // ---- 5. Declaración
  cabe(60); y -= 7;
  texto(T.s5, ML, y - 8, { f: B, size: 8.5, color: AZUL }); y -= 13;
  const apo = d.apoderado || {};
  const quien = d.menor && apo.nombre ? apo.nombre : d.nombre, docQuien = d.menor && apo.rut ? apo.rut : d.documento;
  parrafo([...tk(T.yo), ...tk(quien + ',', B, TINTA), ...tk(T.rutPas), ...tk(docQuien + ',', B, TINTA),
    ...(d.menor ? [...tk(T.enRep), ...tk(d.nombre + ',', B, TINTA)] : []), ...tk(T.decl)], { gap: 5 });
  parrafo([...tk(T.imagen, B), { box: d.usoImagen === true }, ...tk(T.autorizo), { box: d.usoImagen === false }, ...tk(T.noAutorizo), ...tk(T.imagenFin)]);
  parrafo([...tk(T.datos, B), { box: d.consentDatos }, ...tk(T.datosV)]);
  const blanco = v => (v ? tk(v, R, TINTA) : tk('—', R, GRIS));
  parrafo([...tk(T.menor, B), ...tk(T.menorV), ...tk(T.tutor), ...blanco(d.menor ? apo.nombre : ''), ...tk(T.rut), ...blanco(d.menor ? apo.rut : ''),
    ...tk(T.parentesco), ...blanco(d.menor ? apo.parentesco : '')], { gap: 6 });

  // Firmas: la firma dibujada va en la casilla de quien firmó (el tutor si es menor).
  const firmaH = 62; cabe(14 + firmaH + 30);
  fila([{ w: half, t: T.firmaP, bold: true }, { w: half, t: T.firmaT, bold: true }]);
  caja(ML, y - firmaH, half, firmaH); caja(ML + half, y - firmaH, half, firmaH);
  let img = null;
  if (d.firmaImg && /^data:image\/png;base64,/.test(d.firmaImg)) { try { img = await doc.embedPng(Buffer.from(d.firmaImg.split(',')[1], 'base64')); } catch { img = null; } }
  const xFirma = d.menor ? ML + half : ML;
  if (img) {
    const mh = firmaH - 20, mw = half - 16, k = Math.min(mw / img.width, mh / img.height);
    page.drawImage(img, { x: xFirma + 8, y: y - 6 - img.height * k, width: img.width * k, height: img.height * k });
  } else if (d.firma) {
    texto(d.firma, xFirma + 8, y - 30, { f: I, size: 13, color: TINTA });
  }
  const nomRut = (x, n, r) => { const ls = lineas([...tk(T.nomRut, R, GRIS_T), ...tk([n, r].filter(Boolean).join(' · '), R, TINTA)], half - 8, 7.5); pintarLineas(ls.slice(-1), x + 4, y - firmaH + 12, 7.5, 9); };
  nomRut(ML, d.nombre, d.documento);
  if (d.menor) nomRut(ML + half, apo.nombre, apo.rut);
  y -= firmaH + 6;

  // Uso interno (lo completa el equipo; la balsa sale de la app si ya está asignada)
  parrafo([...tk(T.interno, B), ...tk(T.talla), ...tk('______'), ...tk(T.balsa), ...(d.balsa ? tk(d.balsa, R, TINTA) : tk('____')), ...tk(T.charla), { box: false },
    ...tk(T.saludRev), { box: false }, ...tk(T.apto), { box: false }, ...tk(T.si), { box: false }, ...tk(T.no), ...tk(T.verif), ...tk('____________________')], { size: 7.5, lead: 9 });

  // Registro de la firma electrónica
  y -= 2; cabe(30);
  page.drawLine({ start: { x: ML, y }, end: { x: ML + ANCHO, y }, thickness: 0.4, color: GRIS }); y -= 2;
  const extraPie = [d.firma ? `${T.firmaEscrita} ${d.firma}` : '', d.titular ? `${T.reserva} ${d.titular}` : '', d.grupo ? `${T.grupo} ${d.grupo}` : '', d.acompanantes ? `${T.acomp} ${d.acompanantes}` : ''].filter(Boolean).join(' · ');
  parrafo(tk(T.pie(d.id ?? '—', d.cuando, d.ip), R, GRIS_T), { size: 6.8, lead: 8, gap: 0 });
  if (extraPie) parrafo(tk(extraPie, R, GRIS_T), { size: 6.8, lead: 8, gap: 0 });

  return Buffer.from(await doc.save());
}

