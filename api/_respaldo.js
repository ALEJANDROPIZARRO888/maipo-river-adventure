import { randomBytes } from 'node:crypto';

// Respaldos de la base: exportar todas las tablas (CSV en la app) y copia semanal a Google Drive.
// La copia a Drive la hace un Apps Script del dueño (docs/respaldo-apps-script.gs), publicado como aplicación web:
// recibe las tablas y crea una planilla de Google por respaldo en la carpeta "Respaldos Maipo River" de su Drive.
// Así no hace falta guardar credenciales de Google en Vercel: el script corre con la cuenta del dueño.

// Qué se respalda. Nunca salen secretos: claves (pass_hash), llaves de sesión/push, tokens de enlaces ni intentos de login.
export const TABLAS = {
  reservas: { titulo: 'Reservas', quitar: ['token'] },
  fichas: { titulo: 'Fichas de pasajeros', quitar: [] },
  bajadas: { titulo: 'Bajadas', quitar: [] },
  botes: { titulo: 'Balsas por bajada', quitar: [] },
  turnos: { titulo: 'Turnos del equipo', quitar: [] },
  cuentas: { titulo: 'Equipo (sin contraseñas)', quitar: ['pass_hash'] },
  avisos: { titulo: 'Avisos', quitar: [] }
};
const LEER = {
  reservas: q => q`select * from reservas order by id`,
  fichas: q => q`select * from fichas order by id`,
  bajadas: q => q`select * from bajadas order by id`,
  botes: q => q`select * from botes order by id`,
  turnos: q => q`select * from turnos order by id`,
  cuentas: q => q`select * from cuentas order by id`,
  avisos: q => q`select * from avisos order by id`
};

// Valor de celda: texto plano (fechas en ISO, listas/objetos en JSON, null vacío).
export function celda(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object') return JSON.stringify(v);
  // Texto escrito por clientes en la ficha pública: si empieza con = + - @ Excel/Sheets lo tomarían como fórmula.
  // Un apóstrofo delante lo deja como texto (en Google Sheets no se ve; en Excel se ve al inicio de la celda).
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(v)) return "'" + v;
  return v;
}

export async function exportarTablas(q) {
  const out = {};
  for (const [t, cfg] of Object.entries(TABLAS)) {
    let filas = [];
    try { filas = await LEER[t](q); } catch (e) { if (e && e.code === '42P01') filas = []; else throw e; } // tabla aún no creada
    const columnas = filas.length ? Object.keys(filas[0]).filter(c => !cfg.quitar.includes(c)) : [];
    out[t] = { titulo: cfg.titulo, columnas, filas: filas.map(f => columnas.map(c => celda(f[c]))) };
  }
  return out;
}

// CSV para Excel en Chile: separador ';' (la coma es el decimal) y BOM para que lea bien los acentos.
export function aCSV({ columnas, filas }) {
  const esc = v => { const s = String(v ?? ''); return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return '﻿' + [columnas, ...filas].map(r => r.map(esc).join(';')).join('\r\n') + '\r\n';
}

// ---- configuración (tabla config)
export async function conf(q, k) { const [r] = await q`select v from config where k = ${k}`; if (!r) return null; try { return JSON.parse(r.v); } catch { return null; } }
async function guardar(q, k, v) { await q`insert into config (k, v) values (${k}, ${JSON.stringify(v)}) on conflict (k) do update set v = excluded.v`; }
const URL_SCRIPT = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/;

export async function estadoRespaldo(q) {
  const d = await conf(q, 'respaldo_drive'), ultimo = await conf(q, 'respaldo_ultimo'), ultimoOk = await conf(q, 'respaldo_ultimo_ok');
  return { configurado: !!(d && d.url), url: d ? d.url : null, clave: d ? d.clave : null, ultimo, ultimoOk };
}

// Guarda la dirección del script; la clave la genera el servidor la primera vez (el admin la pega en el script).
export async function configurarDrive(q, url) {
  const u = String(url || '').trim();
  if (u && !URL_SCRIPT.test(u)) throw Object.assign(new Error('La dirección debe ser la de la aplicación web del script: https://script.google.com/macros/s/…/exec'), { estado: 400 });
  const d = (await conf(q, 'respaldo_drive')) || {};
  await guardar(q, 'respaldo_drive', { url: u || null, clave: d.clave || randomBytes(18).toString('base64url') });
  return estadoRespaldo(q);
}

export async function enviarAlScript(url, cuerpo, fetchFn = fetch) {
  const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 50000);
  try {
    const r = await fetchFn(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(cuerpo), redirect: 'follow', signal: ctl.signal });
    const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch {}
    if (j.ok !== true) throw new Error(j.error === 'clave' ? 'El script rechazó la clave: revisa que pegaste la clave correcta.'
      : j.error === 'accion' ? 'El script de Drive es una versión antigua (no conoce esta acción): copia el código nuevo y publícalo como nueva versión.'
      : 'El script no respondió bien (' + r.status + '). Revisa que esté publicado con acceso "Cualquier usuario".');
    return j;
  } finally { clearTimeout(to); }
}

const fechaCL = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });

// motivo: 'manual' (botón), 'semanal' (cron) o 'prueba' (solo verifica la conexión, no copia datos).
export async function respaldarEnDrive(q, { motivo = 'manual', por = null, fetchFn = fetch } = {}) {
  const d = await conf(q, 'respaldo_drive');
  if (!d || !d.url) throw Object.assign(new Error('Primero conecta tu Google Drive en esta pantalla.'), { estado: 409 });
  const en = Date.now();
  try {
    if (motivo === 'prueba') { await enviarAlScript(d.url, { clave: d.clave, prueba: true }, fetchFn); return { ok: true, prueba: true }; }
    const tablas = await exportarTablas(q);
    const filas = Object.fromEntries(Object.entries(tablas).map(([k, t]) => [k, t.filas.length]));
    const j = await enviarAlScript(d.url, { clave: d.clave, nombre: `Respaldo Maipo River ${fechaCL()}${motivo === 'semanal' ? '' : ' (' + motivo + ')'}`, tablas }, fetchFn);
    const reg = { en, ok: true, motivo, por, url: j.url || null, filas };
    await guardar(q, 'respaldo_ultimo', reg); await guardar(q, 'respaldo_ultimo_ok', reg);
    return reg;
  } catch (e) {
    const reg = { en, ok: false, motivo, por, error: e.name === 'AbortError' ? 'El script tardó demasiado.' : e.message };
    if (motivo !== 'prueba') await guardar(q, 'respaldo_ultimo', reg);
    throw Object.assign(new Error(reg.error), { estado: 502, registro: reg });
  }
}

// El respaldo semanal solo corre si el último bueno tiene más de 6 días: aunque alguien llame la ruta, no llena el Drive.
export async function respaldoSemanal(q, { fetchFn = fetch } = {}) {
  const d = await conf(q, 'respaldo_drive');
  if (!d || !d.url) return { ok: false, omitido: 'sin configurar' };
  const okPrev = await conf(q, 'respaldo_ultimo_ok');
  if (okPrev && Date.now() - okPrev.en < 6 * 864e5) return { ok: true, omitido: 'reciente' };
  return respaldarEnDrive(q, { motivo: 'semanal', fetchFn });
}
