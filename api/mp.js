import { createHmac, timingSafeEqual } from 'node:crypto';
import { db, ensureSchema, body } from './_lib.js';
import { mp, registrarPago } from './_abono.js';

// Mercado Pago llama aquí cuando cambia un pago. Avisa dos veces (formato Webhooks ?type=payment&data.id= e IPN ?topic=): se atiende
// solo el primero. Del aviso se usa únicamente el número: el pago se consulta en la API de Mercado Pago con nuestra clave.
export default async function handler(req, res) {
  const query = req.query || {}, b = req.method === 'POST' ? await body(req) : {};
  const id = String(query['data.id'] || (b.data && b.data.id) || ''), tipo = query.type || b.type;
  if (query.topic || tipo !== 'payment' || !/^\d{1,25}$/.test(id)) return res.status(200).json({ ok: true });
  // Firma opcional: si MP_WEBHOOK_SECRET está en Vercel, se exige.
  const secreto = (process.env.MP_WEBHOOK_SECRET || '').trim();
  if (secreto) {
    const f = Object.fromEntries(String(req.headers['x-signature'] || '').split(',').map(x => x.trim().split('=')));
    const bien = Buffer.from(createHmac('sha256', secreto).update(`id:${id};request-id:${req.headers['x-request-id']};ts:${f.ts};`).digest('hex')), v = Buffer.from(String(f.v1 || ''));
    if (bien.length !== v.length || !timingSafeEqual(bien, v)) return res.status(401).json({ error: 'firma inválida' });
  }
  try {
    await ensureSchema();
    let pago;
    for (let i = 0; !pago; i++) { // a veces avisa antes de que el pago se pueda consultar
      try { pago = await mp('/v1/payments/' + id); }
      catch (e) { if (e.mp !== 404) throw e; if (i >= 3) return res.status(200).json({ ok: true, desconocido: true }); await new Promise(r => setTimeout(r, 1200)); }
    }
    await registrarPago(db(), pago, process.env.PUBLIC_BASE_URL || `https://${req.headers.host}`);
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error('mp webhook', e && e.message);
    return res.status(500).json({ error: 'reintentar' }); // Mercado Pago vuelve a avisar más tarde
  }
}
