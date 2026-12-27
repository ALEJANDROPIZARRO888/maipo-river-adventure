import { db } from './_lib.js';
import { respaldoSemanal } from './_respaldo.js';
import { ensureFotos, limpiarAlbumes } from './_fotos.js';
import { ensureApp } from './_auth.js';
import { enviarFichasDrive } from './_fichasDrive.js';
import { ensureSchema } from './_lib.js';
import { expirarSinAbono } from './_abono.js';
import { enviarReservasDrive } from './_reservasDrive.js';

// Ruta del Vercel Cron (vercel.json, todos los días 04:00 de Chile):
//  1. Borra las fotos de regalo de álbumes vencidos (30 días).
//  2. Copia semanal de la base al Google Drive del dueño (solo si el último respaldo bueno tiene más de 6 días).
// Si CRON_SECRET está configurada en Vercel, solo el cron puede llamarla. Aunque no lo esté, llamarla de más no hace daño:
// no hay nada que borrar y el respaldo se salta si es reciente.
export default async function handler(req, res) {
  const secreto = process.env.CRON_SECRET;
  if (secreto && req.headers.authorization !== 'Bearer ' + secreto) return res.status(401).json({ error: 'no autorizado' });
  const q = db(), out = {};
  try { await ensureApp(); await ensureFotos(); out.fotos = await limpiarAlbumes(q); }
  catch (e) { console.error('limpieza de fotos', e && e.message); out.fotos = { error: e.message }; }
  try { await ensureSchema(); await expirarSinAbono(q); } catch (e) { console.error('reservas sin abono', e && e.message); }
  try { out.reservas = await enviarReservasDrive(q, { limite: 150 }); }
  catch (e) { console.error('reservas a drive', e && e.message); out.reservas = { error: e.message }; }
  try { out.fichas = await enviarFichasDrive(q, { limite: 100 }); }
  catch (e) { console.error('fichas a drive', e && e.message); out.fichas = { error: e.message }; }
  try {
    const r = await respaldoSemanal(q);
    return res.status(200).json({ ok: r.ok, omitido: r.omitido || null, filas: r.filas || null, fotos: out.fotos, fichas: out.fichas, reservas: out.reservas });
  } catch (e) {
    console.error('respaldo semanal', e && e.message);
    return res.status(500).json({ ok: false, error: e.message, fotos: out.fotos });
  }
}
