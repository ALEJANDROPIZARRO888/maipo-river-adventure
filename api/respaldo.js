import { db } from './_lib.js';
import { respaldoSemanal } from './_respaldo.js';

// Ruta del Vercel Cron (vercel.json, lunes 04:00 de Chile): copia semanal de la base al Google Drive del dueño.
// Si CRON_SECRET está configurada en Vercel, solo el cron puede llamarla. Aunque no lo esté, no hace nada si ya hay
// un respaldo de menos de 6 días, así que llamarla de más no llena el Drive.
export default async function handler(req, res) {
  const secreto = process.env.CRON_SECRET;
  if (secreto && req.headers.authorization !== 'Bearer ' + secreto) return res.status(401).json({ error: 'no autorizado' });
  try {
    const r = await respaldoSemanal(db());
    return res.status(200).json({ ok: r.ok, omitido: r.omitido || null, filas: r.filas || null });
  } catch (e) {
    console.error('respaldo semanal', e && e.message);
    return res.status(500).json({ ok: false, error: e.message });
  }
}
