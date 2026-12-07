import { randomBytes } from 'node:crypto';
import { db, sendMail, emailShell, esc, fmtFecha, clp } from './_lib.js';

// Venta de videos del guía. Los videos viven en el Google Drive del guía (la app nunca los guarda) y el cobro es con
// SU link de pago de Mercado Pago: la empresa no recibe ni retiene nada. Flujo:
//  1. Tras cerrar la bajada, el guía pega el enlace de la carpeta de Drive, cuántos videos son y el precio.
//  2. "Generar enlace": correo a los pasajeros de SU balsa con una página de compra que vale 15 días.
//  3. El cliente paga con el link del guía y avisa "Ya pagué" (nombre, correo, n° de operación).
//  4. El guía revisa su Mercado Pago y confirma: la app le envía al cliente el enlace de Drive.
export const DIAS_LINK = 15;
export const PRECIO_MIN = 1000, PRECIO_BAJO = 3000, PRECIO_MAX = 500000;
const DRIVE = /^https:\/\/(drive|docs)\.google\.com\/\S+$/i;
const MP = /^https:\/\/((www\.)?mpago\.(la|li)|link\.mercadopago\.[a-z.]+|(www\.)?mercadopago\.[a-z.]+)\/\S*$/i;
const MAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const F = (estado, msg) => Object.assign(new Error(msg), { estado });
export const linkDriveOk = u => DRIVE.test(String(u || '').trim());
export const linkMpOk = u => MP.test(String(u || '').trim());

let _listo;
export function ensureVideos() {
  return (_listo ||= (async () => {
    const q = db();
    await q.transaction([
      q`alter table cuentas add column if not exists mp_link text`,
      q`create table if not exists videos (
        id serial primary key,
        turno_id int not null unique references turnos(id) on delete cascade,
        guia_id int not null references cuentas(id),
        bajada_id int not null references bajadas(id) on delete cascade,
        creada timestamptz not null default now(),
        drive_url text,
        cantidad int not null default 0,
        precio int,
        mp_link text,
        token text not null unique,
        publicado_en timestamptz,
        vence timestamptz,
        enviado_a int
      )`,
      q`create table if not exists video_compras (
        id serial primary key,
        video_id int not null references videos(id) on delete cascade,
        creada timestamptz not null default now(),
        nombre text not null,
        correo text not null,
        operacion text,
        estado text not null default 'pendiente',
        revisada_en timestamptz
      )`,
      q`create index if not exists video_compras_video on video_compras (video_id, id)`
    ]);
  })().catch(e => { _listo = undefined; throw e; }));
}

let correoFn = null;
export function _usarCorreo(f) { correoFn = f; }
const enviar = m => (correoFn || sendMail)(m);
const tope = (p, ms) => Promise.race([Promise.resolve(p).catch(() => false), new Promise(r => setTimeout(() => r(false), ms))]);

// Turno de guía de la cuenta, cerrado (o pagado). Solo esas bajadas pueden vender videos.
async function turnoGuia(q, yo, turnoId) {
  const id = parseInt(turnoId, 10);
  const [t] = id > 0 ? await q`select t.id, t.bajada_id, t.bote_id, t.funcion, t.estado, t.trabajador_id, b.fecha::text as fecha, b.horario, b.tramo, bo.nombre as bote
    from turnos t join bajadas b on b.id = t.bajada_id left join botes bo on bo.id = t.bote_id where t.id = ${id}` : [];
  if (!t || t.trabajador_id !== yo.id) throw F(404, 'El turno no existe.');
  if (t.funcion !== 'guia') throw F(403, 'Solo los guías de balsa venden videos.');
  if (!['cerrado', 'pagado'].includes(t.estado)) throw F(409, 'Primero cierra la bajada.');
  return t;
}
async function videoDe(q, t, guiaId, crear) {
  let [v] = await q`select * from videos where turno_id = ${t.id}`;
  if (!v && crear) [v] = await q`insert into videos (turno_id, guia_id, bajada_id, token) values (${t.id}, ${guiaId}, ${t.bajada_id}, ${randomBytes(18).toString('base64url')})
    on conflict (turno_id) do update set turno_id = excluded.turno_id returning *`;
  return v || null;
}
// Pasajeros de la balsa del guía con correo.
export async function correosBalsa(q, t) {
  if (!t.bote_id) return [];
  const r = await q`select distinct lower(trim(f.correo)) as c from fichas f left join reservas r on r.id = f.reserva_id
    where coalesce(f.bajada_id, r.bajada_id) = ${t.bajada_id} and f.bote_id = ${t.bote_id} and f.correo is not null`;
  return r.map(x => x.c).filter(c => MAIL.test(c));
}

// Qué impide publicar, con el texto del diseño.
export function bloqueo(v, mp) {
  if (!v || !v.drive_url || !(v.cantidad > 0)) return 'Faltan los videos';
  if (!mp) return 'Falta Mercado Pago';
  if (!(v.precio >= PRECIO_MIN)) return 'Falta el precio';
  return null;
}

const vista = (v, t, compras, mpPerfil, base, pasajeros) => {
  const mp = (v && v.mp_link) || mpPerfil || null;
  const activo = !!(v && v.publicado_en && new Date(v.vence) > new Date());
  const pagadas = compras.filter(c => c.estado === 'pagada');
  return {
    turno_id: t.id, fecha: t.fecha, horario: t.horario, tramo: t.tramo, bote: t.bote,
    drive_url: v ? v.drive_url : null, cantidad: v ? v.cantidad : 0, precio: v ? v.precio : null,
    mp_link: mp, mp_propio: !!(v && v.mp_link), pasajeros,
    estado: activo ? 'activo' : v && v.publicado_en ? 'vencido' : !v || !v.drive_url || !v.cantidad ? 'sin_videos' : 'sin_publicar',
    bloqueo: v && v.publicado_en ? null : bloqueo(v, mp),
    url: v && v.publicado_en ? `${base}/videos/?v=${v.token}` : null, vence: v ? v.vence : null, enviado_a: v ? v.enviado_a : null,
    compras: compras.map(c => ({ id: c.id, creada: c.creada, nombre: c.nombre, correo: c.correo, operacion: c.operacion, estado: c.estado })),
    vendidos: pagadas.length, recibido: pagadas.length * (v && v.precio ? v.precio : 0)
  };
};

// Pestaña Videos: las bajadas como guía cerradas en los últimos 60 días (y cualquiera con link vivo).
export async function misVideos(q, yo, base) {
  const [c] = await q`select mp_link from cuentas where id = ${yo.id}`;
  const ts = await q`select t.id, t.bajada_id, t.bote_id, b.fecha::text as fecha, b.horario, b.tramo, bo.nombre as bote
    from turnos t join bajadas b on b.id = t.bajada_id left join botes bo on bo.id = t.bote_id
    where t.trabajador_id = ${yo.id} and t.funcion = 'guia' and t.estado in ('cerrado', 'pagado') and b.fecha >= (now() - interval '60 days')::date
    order by b.fecha desc, b.horario desc`;
  const out = [];
  for (const t of ts) {
    const v = await videoDe(q, t, yo.id, false);
    const compras = v ? await q`select * from video_compras where video_id = ${v.id} order by id desc` : [];
    out.push(vista(v, t, compras, c.mp_link, base, (await correosBalsa(q, t)).length));
  }
  const mes = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' }).slice(0, 7);
  const [m] = await q`select count(*)::int as n, coalesce(sum(v.precio), 0)::int as total from video_compras vc join videos v on v.id = vc.video_id
    where v.guia_id = ${yo.id} and vc.estado = 'pagada' and to_char(vc.revisada_en at time zone 'America/Santiago', 'YYYY-MM') = ${mes}`;
  return { mp_link: c.mp_link, bajadas: out, mes: { vendidos: m.n, recibido: m.total } };
}

export async function guardarVideo(q, yo, b, base) {
  const t = await turnoGuia(q, yo, b.turno_id);
  const v = await videoDe(q, t, yo.id, true);
  const sets = {};
  if ('drive_url' in b) { const u = String(b.drive_url || '').trim(); if (u && !linkDriveOk(u)) throw F(400, 'Pega el enlace de la carpeta o archivo de Google Drive (https://drive.google.com/…).'); sets.drive_url = u || null; }
  if ('cantidad' in b) { const n = parseInt(b.cantidad, 10); if (!(n >= 0 && n <= 50)) throw F(400, 'Cantidad de videos inválida.'); sets.cantidad = n; }
  if ('precio' in b) { const p = b.precio === '' || b.precio === null ? null : parseInt(String(b.precio).replace(/\D/g, ''), 10); if (p !== null && !(p >= PRECIO_MIN && p <= PRECIO_MAX)) throw F(400, `El precio por video debe estar entre ${clp(PRECIO_MIN)} y ${clp(PRECIO_MAX)}.`); sets.precio = p; }
  if ('mp_link' in b) { const u = String(b.mp_link || '').trim(); if (u && !linkMpOk(u)) throw F(400, 'Pega un link de pago de Mercado Pago (https://mpago.la/… o https://link.mercadopago.cl/…).'); sets.mp_link = u || null; }
  if (v.publicado_en && ('precio' in sets || 'mp_link' in sets) && (sets.precio !== v.precio || ('mp_link' in sets && sets.mp_link !== v.mp_link)))
    throw F(409, 'El enlace ya se envió con ese precio y ese link de pago; no se pueden cambiar.');
  if ('drive_url' in sets) await q`update videos set drive_url = ${sets.drive_url} where id = ${v.id}`;
  if ('cantidad' in sets) await q`update videos set cantidad = ${sets.cantidad} where id = ${v.id}`;
  if ('precio' in sets && !v.publicado_en) await q`update videos set precio = ${sets.precio} where id = ${v.id}`;
  if ('mp_link' in sets && !v.publicado_en) await q`update videos set mp_link = ${sets.mp_link} where id = ${v.id}`;
  return misVideos(q, yo, base);
}

export async function guardarMpPerfil(q, yo, link) {
  const u = String(link || '').trim();
  if (u && !linkMpOk(u)) throw F(400, 'Pega un link de pago de Mercado Pago (https://mpago.la/… o https://link.mercadopago.cl/…).');
  await q`update cuentas set mp_link = ${u || null} where id = ${yo.id}`;
}

export async function publicarVideo(q, yo, b, base) {
  const t = await turnoGuia(q, yo, b.turno_id);
  const v = await videoDe(q, t, yo.id, false);
  const [c] = await q`select mp_link, nombre from cuentas where id = ${yo.id}`;
  if (v && v.publicado_en) throw F(409, 'El enlace de esta bajada ya se generó.');
  const mp = (v && v.mp_link) || c.mp_link;
  const falta = bloqueo(v, mp);
  if (falta) throw F(409, falta + '.');
  const para = await correosBalsa(q, t);
  const [ok] = await q`update videos set publicado_en = now(), vence = now() + make_interval(days => ${DIAS_LINK}), mp_link = ${mp}, enviado_a = ${para.length}
    where id = ${v.id} and publicado_en is null returning vence`;
  if (!ok) throw F(409, 'El enlace de esta bajada ya se generó.');
  const url = `${base}/videos/?v=${v.token}`;
  let enviados = 0;
  for (const to of para) {
    if (await tope(enviar({ to, subject: 'El video de tu bajada por el Maipo',
      html: emailShell(`<h2 style="margin:8px 0">Tu bajada en video</h2>
        <p>${esc(c.nombre.split(' ')[0])}, tu guía de balsa, grabó ${v.cantidad === 1 ? 'un video' : esc(v.cantidad) + ' videos'} de la bajada del ${esc(fmtFecha(t.fecha, 'es'))}.</p>
        <p>Puedes comprarlo por <b>${esc(clp(v.precio))}</b>. El pago va directo al guía.</p>
        <p style="margin:18px 0"><a href="${url}" style="background:#5980a6;color:#fff;text-decoration:none;padding:12px 18px;display:inline-block;font-weight:700">Ver y comprar</a></p>
        <p style="font-size:13px;color:#5b6167">El enlace vale ${DIAS_LINK} días.</p>`) }), 8000)) enviados++;
  }
  return { enviados, destinatarios: para.length, url, vence: ok.vence };
}

// Página pública de compra. Nunca expone el enlace de Drive ni datos de pasajeros.
export async function videoPublico(q, token) {
  const tk = String(token || '');
  const [v] = tk.length >= 20 ? await q`select v.*, b.fecha::text as fecha, b.horario, b.tramo, c.nombre as guia from videos v
    join bajadas b on b.id = v.bajada_id join cuentas c on c.id = v.guia_id where v.token = ${tk}` : [];
  if (!v || !v.publicado_en) return { estado: 404 };
  if (new Date(v.vence) < new Date()) return { estado: 410 };
  return { estado: 200, video: { fecha: v.fecha, fechaTexto: fmtFecha(v.fecha, 'es'), horario: v.horario, tramo: v.tramo, guia: v.guia.split(' ')[0],
    cantidad: v.cantidad, precio: v.precio, mp_link: v.mp_link, vence: v.vence } };
}

// "Ya pagué": deja la compra pendiente para que el guía la confirme mirando su Mercado Pago.
export async function registrarCompra(q, token, b, avisar) {
  const tk = String(token || '');
  const [v] = tk.length >= 20 ? await q`select * from videos where token = ${tk} and publicado_en is not null and vence > now()` : [];
  if (!v) throw F(410, 'Este enlace ya no está disponible.');
  const nombre = String(b.nombre || '').trim().slice(0, 80), correo = String(b.correo || '').trim().toLowerCase().slice(0, 160);
  const operacion = String(b.operacion || '').trim().slice(0, 40) || null;
  if (nombre.length < 2) throw F(400, 'Escribe tu nombre.');
  if (!MAIL.test(correo)) throw F(400, 'Escribe un correo válido: ahí te llega el video.');
  const [dup] = await q`select id from video_compras where video_id = ${v.id} and correo = ${correo} and estado in ('pendiente', 'pagada')`;
  if (dup) return { ok: true, repetida: true };
  await q`insert into video_compras (video_id, nombre, correo, operacion) values (${v.id}, ${nombre}, ${correo}, ${operacion})`;
  if (avisar) await avisar(v.guia_id, { tipo: 'video_compra', titulo: 'Pago de video por confirmar', cuerpo: `${nombre}${operacion ? ' · operación ' + operacion : ''}. Revisa tu Mercado Pago y confírmalo.`, ruta: 'videos' });
  return { ok: true };
}

// El guía confirma (envía el video por correo) o rechaza un pago.
export async function revisarCompra(q, yo, b, base) {
  const [c] = await q`select vc.*, v.guia_id, v.drive_url, v.precio, v.bajada_id, b.fecha::text as fecha from video_compras vc join videos v on v.id = vc.video_id
    join bajadas b on b.id = v.bajada_id where vc.id = ${parseInt(b.compra_id, 10) || 0}`;
  if (!c || c.guia_id !== yo.id) throw F(404, 'La compra no existe.');
  if (c.estado !== 'pendiente') throw F(409, 'Esta compra ya fue revisada.');
  if (b.pagada) {
    if (!c.drive_url) throw F(409, 'Primero pega el enlace de Drive de los videos.');
    const ok = await tope(enviar({ to: c.correo, subject: 'Tu video del Maipo',
      html: emailShell(`<h2 style="margin:8px 0">¡Gracias, ${esc(c.nombre.split(' ')[0])}!</h2>
        <p>Tu guía confirmó el pago. Aquí está el video de tu bajada del ${esc(fmtFecha(c.fecha, 'es'))}:</p>
        <p style="margin:18px 0"><a href="${esc(c.drive_url)}" style="background:#5980a6;color:#fff;text-decoration:none;padding:12px 18px;display:inline-block;font-weight:700">Abrir y descargar</a></p>
        <p style="font-size:13px;color:#5b6167">Descárgalo pronto: el guía puede quitarlo de su Drive más adelante.</p>`) }), 8000);
    if (!ok) throw F(502, 'No se pudo enviar el correo con el video. Inténtalo de nuevo.');
  }
  await q`update video_compras set estado = ${b.pagada ? 'pagada' : 'rechazada'}, revisada_en = now() where id = ${c.id} and estado = 'pendiente'`;
  return misVideos(q, yo, base);
}

// Para Pagos del admin: ventas del período (solo informativo, no entra en la nómina).
export async function ventasVideo(q, desde, hasta) {
  return q`select c.nombre, count(*)::int as compras, coalesce(sum(v.precio), 0)::int as total from video_compras vc join videos v on v.id = vc.video_id
    join cuentas c on c.id = v.guia_id where vc.estado = 'pagada' and (vc.revisada_en at time zone 'America/Santiago')::date between ${desde}::date and ${hasta}::date
    group by c.nombre order by total desc`;
}
