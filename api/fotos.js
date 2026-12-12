import { db, cors } from './_lib.js';
import { ensureApp, cuentaDe } from './_auth.js';
import { ensureFotos, bajadaDeTurno, guardarFoto, albumPublico, MAX_BYTES } from './_fotos.js';

// POST /api/fotos?turno=ID  (cuerpo: la foto, application/octet-stream; sesión de la app)  -> sube una foto al álbum
// POST /api/fotos?bajada=ID (igual, para la recepción o un admin: fotos del chofer de esa salida)
// GET  /api/fotos?a=TOKEN   (público)  -> datos del álbum para la página /fotos
async function leerCuerpo(req) {
  if (Buffer.isBuffer(req.body)) return req.body;
  if (req.body instanceof Uint8Array) return Buffer.from(req.body);
  const partes = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > MAX_BYTES + 1) break; partes.push(c); }
  return Buffer.concat(partes);
}

export default async function handler(req, res) {
  if (cors(req, res)) return;
  try {
    await ensureApp(); await ensureFotos();
    const q = db();
    if (req.method === 'GET') {
      const r = await albumPublico(q, req.query && req.query.a);
      res.setHeader('Cache-Control', 'no-store');
      if (r.estado !== 200) return res.status(r.estado).json({ error: r.estado === 410 ? 'Este álbum ya venció.' : 'Álbum no encontrado.' });
      return res.status(200).json(r.album);
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'método no permitido' });
    const yo = await cuentaDe(req);
    if (!yo) return res.status(401).json({ error: 'sesión no válida' });
    const t = await bajadaDeTurno(q, yo, req.query && req.query.turno, req.query && req.query.bajada);
    const r = await guardarFoto(q, yo, t, await leerCuerpo(req));
    return res.status(200).json(r);
  } catch (e) {
    if (e && e.estado) return res.status(e.estado).json({ error: e.message });
    console.error('fotos error', e);
    return res.status(500).json({ error: 'No se pudo guardar la foto.' });
  }
}
