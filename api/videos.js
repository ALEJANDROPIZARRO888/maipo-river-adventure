import { db, cors, body, clientIp } from './_lib.js';
import { ensureApp, bloqueado, registrarFallo } from './_auth.js';
import { ensureVideos, videoPublico, registrarCompra } from './_videos.js';
import { notificar } from './_notif.js';

// Página pública de compra de videos (/videos/?v=TOKEN):
//   GET  /api/videos?v=TOKEN            -> datos para comprar (sin el enlace de Drive)
//   POST /api/videos?v=TOKEN {nombre, correo, operacion} -> "Ya pagué": avisa al guía para que confirme
export default async function handler(req, res) {
  if (cors(req, res)) return;
  res.setHeader('Cache-Control', 'no-store');
  try {
    await ensureApp(); await ensureVideos();
    const q = db(), tk = req.query && req.query.v;
    if (req.method === 'GET') {
      const r = await videoPublico(q, tk);
      if (r.estado !== 200) return res.status(r.estado).json({ error: r.estado === 410 ? 'Este enlace ya venció.' : 'Enlace no encontrado.' });
      return res.status(200).json(r.video);
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'método no permitido' });
    const ip = clientIp(req);
    if (await bloqueado('vc:' + ip, ip)) return res.status(429).json({ error: 'Demasiados intentos, espera unos minutos.' });
    await registrarFallo('vc:' + ip, ip);
    const r = await registrarCompra(q, tk, await body(req), (id, aviso) => notificar(q, id, aviso));
    return res.status(200).json(r);
  } catch (e) {
    if (e && e.estado) return res.status(e.estado).json({ error: e.message });
    console.error('videos error', e);
    return res.status(500).json({ error: 'error interno' });
  }
}
