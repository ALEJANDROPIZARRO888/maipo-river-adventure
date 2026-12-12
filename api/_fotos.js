import { randomBytes } from 'node:crypto';
import { db, sendMail, emailShell, esc, fmtFecha } from './_lib.js';

// Fotos de regalo: el conductor/fotógrafo sube las fotos del descenso y se envían GRATIS a todos los pasajeros de la salida.
// Las fotos viven en Vercel Blob (públicas, con nombre imposible de adivinar). El enlace del álbum vale 30 días;
// después el cron diario (api/respaldo.js) borra las fotos para no llenar el almacenamiento.
export const DIAS_ALBUM = 30;
export const MAX_FOTOS = 150;
export const MAX_BYTES = 4 * 1024 * 1024; // la app reduce cada foto a ~300 KB antes de subirla; esto es solo un tope

// Texto del correo. Lo central viene del diseño (asunto y "te enviamos las fotos con mucho cariño, son nuestro regalo").
export const CORREO = {
  asunto: 'Tus fotos del Maipo — de regalo',
  saludo: '¡Hola!',
  gracias: 'Gracias por habernos elegido para bajar el río Maipo.',
  regalo: 'Te enviamos las fotos con mucho cariño, son nuestro regalo.',
  boton: 'Ver y descargar las fotos',
  vigencia: dias => `Puedes verlas y descargarlas durante ${dias} días.`,
  volver: '¡Te esperamos de vuelta en el río!',
  firma: 'Equipo Maipo River Adventure'
};

let _listo;
export function ensureFotos() {
  return (_listo ||= (async () => {
    const q = db();
    await q.transaction([
      q`create table if not exists albumes (
        id serial primary key,
        bajada_id int not null unique references bajadas(id) on delete cascade,
        token text not null unique,
        creada timestamptz not null default now(),
        subido_por int references cuentas(id),
        enviado_en timestamptz,
        enviado_a int,
        vence timestamptz,
        borrado_en timestamptz
      )`,
      q`create table if not exists album_fotos (
        id serial primary key,
        album_id int not null references albumes(id) on delete cascade,
        creada timestamptz not null default now(),
        url text not null,
        pathname text not null,
        bytes int not null,
        ancho int,
        alto int
      )`,
      q`create index if not exists album_fotos_album on album_fotos (album_id, id)`
    ]);
  })().catch(e => { _listo = undefined; throw e; }));
}

// ---- almacenamiento (inyectable en pruebas)
let blob = null, correoFn = null;
export function _usarBlob(b) { blob = b; }
export function _usarCorreo(f) { correoFn = f; }
async function almacen() {
  if (blob) return blob;
  if (!process.env.BLOB_READ_WRITE_TOKEN) throw Object.assign(new Error('Falta conectar el almacenamiento de fotos (Vercel Blob) al proyecto.'), { estado: 503 });
  const m = await import('@vercel/blob');
  return (blob = { put: m.put, del: m.del });
}

// Tipo real del archivo por sus primeros bytes (no por lo que dice el navegador).
export function tipoImagen(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return 'image/jpeg';
  if (buf[0] === 0x89 && buf.toString('latin1', 1, 4) === 'PNG') return 'image/png';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

// El turno del conductor (o un admin) puede subir y enviar. Devuelve la bajada del turno.
// Con { bajada } (sin turno): la recepción o un admin suben las fotos que tomó el chofer, eligiendo la salida.
export async function bajadaDeTurno(q, yo, turnoId, bajadaId) {
  if ((turnoId === undefined || turnoId === null || turnoId === '') && bajadaId !== undefined && bajadaId !== null && bajadaId !== '') {
    if (!(yo.tipo === 'admin' || (Array.isArray(yo.permisos) && yo.permisos.includes('fotos'))))
      throw Object.assign(new Error('Tu cuenta no tiene el permiso de subir fotos.'), { estado: 403 });
    const bid = parseInt(bajadaId, 10);
    const [b] = bid > 0 ? await q`select id as bajada_id, fecha::text as fecha, horario, tramo from bajadas where id = ${bid}` : [];
    if (!b) throw Object.assign(new Error('La salida no existe.'), { estado: 404 });
    return { ...b, id: null, funcion: null, recepcion: true };
  }
  const id = parseInt(turnoId, 10);
  const [t] = id > 0 ? await q`select t.id, t.bajada_id, t.funcion, t.estado, t.trabajador_id, b.fecha::text as fecha, b.horario, b.tramo
    from turnos t join bajadas b on b.id = t.bajada_id where t.id = ${id}` : [];
  if (!t || (yo.tipo !== 'admin' && t.trabajador_id !== yo.id)) throw Object.assign(new Error('El turno no existe.'), { estado: 404 });
  return t;
}
export function puedeSubir(yo, t) {
  if (t.recepcion) return yo.tipo === 'admin' || (Array.isArray(yo.permisos) && yo.permisos.includes('fotos'));
  return yo.tipo === 'admin' || (t.funcion === 'conductor' && ['aceptado', 'cerrado', 'pagado'].includes(t.estado));
}

async function albumDe(q, bajadaId, crear, yoId) {
  let [a] = await q`select * from albumes where bajada_id = ${bajadaId}`;
  if (!a && crear) {
    [a] = await q`insert into albumes (bajada_id, token, subido_por) values (${bajadaId}, ${randomBytes(18).toString('base64url')}, ${yoId})
      on conflict (bajada_id) do update set subido_por = coalesce(albumes.subido_por, excluded.subido_por) returning *`;
  }
  return a || null;
}

// Correos de todos los pasajeros de la salida (fichas + titulares de reserva), sin repetir.
export async function destinatarios(q, bajadaId) {
  const r = await q`select distinct lower(trim(c)) as correo from (
      select f.correo as c from fichas f left join reservas r on r.id = f.reserva_id where coalesce(f.bajada_id, r.bajada_id) = ${bajadaId}
      union all select r.correo from reservas r where r.bajada_id = ${bajadaId} and r.estado <> 'cancelada'
    ) x where c is not null and c ~ '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$'`;
  return r.map(x => x.correo);
}

export function correoHtml({ url, fotos, dias = DIAS_ALBUM }) {
  return emailShell(`<h2 style="margin:8px 0">${esc(CORREO.asunto)}</h2>
    <p>${esc(CORREO.saludo)} ${esc(CORREO.gracias)}</p>
    <p>${esc(CORREO.regalo)}</p>
    <p style="margin:18px 0"><a href="${url}" style="background:#5980a6;color:#fff;text-decoration:none;padding:12px 18px;display:inline-block;font-weight:700">${esc(CORREO.boton)} (${fotos})</a></p>
    <p style="font-size:13px;color:#5b6167">${esc(CORREO.vigencia(dias))}</p>
    <p>${esc(CORREO.volver)}<br>${esc(CORREO.firma)}</p>`);
}

export async function resumenAlbum(q, bajadaId) {
  const [a] = await q`select a.*, (select count(*)::int from album_fotos f where f.album_id = a.id) as total from albumes a where a.bajada_id = ${bajadaId}`;
  if (!a) return { total: 0, enviado: false };
  return { total: a.total, enviado: !!a.enviado_en, enviado_en: a.enviado_en, enviado_a: a.enviado_a, vence: a.vence, borrado: !!a.borrado_en };
}

export async function detalleAlbum(q, t, base) {
  const a = await albumDe(q, t.bajada_id, false);
  const fotos = a ? await q`select id, url, ancho, alto, bytes from album_fotos where album_id = ${a.id} order by id` : [];
  const para = await destinatarios(q, t.bajada_id);
  const url = a ? `${base}/fotos/?a=${a.token}` : null;
  return {
    fotos, total: fotos.length, max: MAX_FOTOS, destinatarios: para.length,
    enviado_en: a ? a.enviado_en : null, enviado_a: a ? a.enviado_a : null, vence: a ? a.vence : null, borrado: !!(a && a.borrado_en),
    url: a && a.enviado_en ? url : null,
    correo: { asunto: CORREO.asunto, lineas: [`${CORREO.saludo} ${CORREO.gracias}`, CORREO.regalo, `[ ${CORREO.boton} ]`, CORREO.vigencia(DIAS_ALBUM), CORREO.volver, CORREO.firma] }
  };
}

export async function guardarFoto(q, yo, t, buf) {
  if (!puedeSubir(yo, t)) throw Object.assign(new Error('Solo el conductor/fotógrafo de esta salida sube las fotos.'), { estado: 403 });
  const tipo = tipoImagen(buf);
  if (!tipo) throw Object.assign(new Error('El archivo no es una foto (JPG, PNG o WEBP).'), { estado: 400 });
  if (buf.length > MAX_BYTES) throw Object.assign(new Error('La foto es demasiado grande.'), { estado: 413 });
  const a = await albumDe(q, t.bajada_id, true, yo.id);
  if (a.borrado_en) throw Object.assign(new Error('Este álbum ya venció y se borró.'), { estado: 410 });
  const [n] = await q`select count(*)::int as n from album_fotos where album_id = ${a.id}`;
  if (n.n >= MAX_FOTOS) throw Object.assign(new Error(`Máximo ${MAX_FOTOS} fotos por salida.`), { estado: 409 });
  const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[tipo];
  const b = await almacen();
  const r = await b.put(`albumes/${t.bajada_id}-${a.token.slice(0, 8)}/foto.${ext}`, buf, { access: 'public', contentType: tipo, addRandomSuffix: true });
  const [f] = await q`insert into album_fotos (album_id, url, pathname, bytes) values (${a.id}, ${r.url}, ${r.pathname}, ${buf.length}) returning id, url, bytes`;
  return { foto: f, total: n.n + 1 };
}

export async function borrarFoto(q, yo, t, fotoId) {
  if (!puedeSubir(yo, t)) throw Object.assign(new Error('Solo el conductor/fotógrafo de esta salida maneja las fotos.'), { estado: 403 });
  const [f] = await q`select f.id, f.url from album_fotos f join albumes a on a.id = f.album_id where f.id = ${parseInt(fotoId, 10) || 0} and a.bajada_id = ${t.bajada_id}`;
  if (!f) throw Object.assign(new Error('La foto no existe.'), { estado: 404 });
  try { await (await almacen()).del(f.url); } catch (e) { console.error('del foto', e && e.message); }
  await q`delete from album_fotos where id = ${f.id}`;
}

// Envía el correo a cada pasajero por separado (nadie ve los correos de los demás). Se puede enviar una sola vez.
export async function enviarAlbum(q, yo, t, base, { conTope } = {}) {
  if (!puedeSubir(yo, t)) throw Object.assign(new Error('Solo el conductor/fotógrafo de esta salida envía las fotos.'), { estado: 403 });
  const a = await albumDe(q, t.bajada_id, false);
  const [n] = a ? await q`select count(*)::int as n from album_fotos where album_id = ${a.id}` : [{ n: 0 }];
  if (!a || !n.n) throw Object.assign(new Error('Primero sube al menos una foto.'), { estado: 409 });
  if (a.enviado_en) throw Object.assign(new Error('Las fotos de esta salida ya se enviaron.'), { estado: 409 });
  const para = await destinatarios(q, t.bajada_id);
  if (!para.length) throw Object.assign(new Error('Ningún pasajero de esta salida dejó su correo.'), { estado: 409 });
  // Se marca antes de enviar: si alguien toca dos veces, el segundo intento no repite los correos.
  const [ok] = await q`update albumes set enviado_en = now(), enviado_a = ${para.length}, vence = now() + make_interval(days => ${DIAS_ALBUM})
    where id = ${a.id} and enviado_en is null returning vence`;
  if (!ok) throw Object.assign(new Error('Las fotos de esta salida ya se enviaron.'), { estado: 409 });
  const url = `${base}/fotos/?a=${a.token}`, html = correoHtml({ url, fotos: n.n });
  let enviados = 0;
  for (const to of para) {
    const p = (correoFn || sendMail)({ to, subject: CORREO.asunto, html });
    if (await (conTope ? conTope(p, 8000) : p)) enviados++;
  }
  // Si no salió ningún correo (por ejemplo el correo del sistema no está configurado), se deja como no enviado para reintentar.
  if (!enviados) {
    await q`update albumes set enviado_en = null, enviado_a = null, vence = null where id = ${a.id}`;
    throw Object.assign(new Error('No se pudo enviar ningún correo. Revisa la conexión e inténtalo de nuevo.'), { estado: 502 });
  }
  return { enviados, destinatarios: para.length, vence: ok.vence, url };
}

// Página pública del álbum.
export async function albumPublico(q, token) {
  const tk = String(token || '');
  const [a] = tk.length >= 20 ? await q`select a.*, b.fecha::text as fecha, b.horario, b.tramo from albumes a join bajadas b on b.id = a.bajada_id where a.token = ${tk}` : [];
  if (!a || !a.enviado_en) return { estado: 404 };
  if (a.borrado_en || (a.vence && new Date(a.vence) < new Date())) return { estado: 410 };
  const fotos = await q`select id, url from album_fotos where album_id = ${a.id} order by id`;
  return { estado: 200, album: { fecha: a.fecha, fechaTexto: fmtFecha(a.fecha, 'es'), horario: a.horario, tramo: a.tramo, vence: a.vence, fotos } };
}

// Borra del almacenamiento los álbumes vencidos (y los nunca enviados de hace más de 30 días). Lo llama el cron diario.
export async function limpiarAlbumes(q) {
  const viejos = await q`select id from albumes where borrado_en is null
    and ((vence is not null and vence < now()) or (enviado_en is null and creada < now() - make_interval(days => ${DIAS_ALBUM})))`;
  let fotos = 0;
  for (const a of viejos) {
    const fs = await q`select url from album_fotos where album_id = ${a.id}`;
    if (fs.length) { await (await almacen()).del(fs.map(f => f.url)); fotos += fs.length; }
    await q`delete from album_fotos where album_id = ${a.id}`;
    await q`update albumes set borrado_en = now() where id = ${a.id}`;
  }
  return { albumes: viejos.length, fotos };
}
