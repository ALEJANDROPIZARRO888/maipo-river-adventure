// Caudal del río Maipo para la tarjeta de la app.
// Fuente: chilewaterlevels.com/maipo (datos provisorios de la DGA + clima Open-Meteo). Su API no permite leerla desde el
// navegador (sin CORS), así que la lee el servidor, la resume y la guarda unos minutos para no consultarla en cada pantalla.
// Si la fuente falla, se entrega la última lectura buena (guardada en la tabla config) marcada como "vieja".

export const FUENTE_URL = 'https://chilewaterlevels.com/maipo/api/data';
export const FUENTE_WEB = 'https://chilewaterlevels.com/maipo/';
// Las dos estaciones que encierran los tramos: El Ingenio queda río arriba de San Alfonso; El Manzano, río abajo de San José.
export const ESTACIONES = {
  ingenio: { codigo: '05704016-5', nombre: 'El Ingenio', donde: 'río arriba de San Alfonso' },
  manzano: { codigo: '05710001-K', nombre: 'El Manzano', donde: 'río abajo de San José' }
};
const CACHE_MS = 5 * 60e3; // la DGA publica cada ~1 hora; 5 minutos basta para que se vea "en vivo" sin abusar de la fuente
const HORAS_SERIE = 24;

// Códigos de tiempo WMO (Open-Meteo) → texto corto.
const CLIMA = [[0, 'Despejado'], [1, 'Mayormente despejado'], [2, 'Parcialmente nublado'], [3, 'Nublado'], [45, 'Neblina'], [48, 'Neblina'],
  [51, 'Llovizna'], [53, 'Llovizna'], [55, 'Llovizna'], [61, 'Lluvia débil'], [63, 'Lluvia'], [65, 'Lluvia fuerte'], [66, 'Lluvia helada'], [67, 'Lluvia helada'],
  [71, 'Nieve débil'], [73, 'Nieve'], [75, 'Nieve fuerte'], [77, 'Nieve'], [80, 'Chubascos'], [81, 'Chubascos'], [82, 'Chubascos fuertes'],
  [85, 'Chubascos de nieve'], [86, 'Chubascos de nieve'], [95, 'Tormenta'], [96, 'Tormenta con granizo'], [99, 'Tormenta con granizo']];
export const climaTexto = c => (CLIMA.find(([k]) => k === c) || [null, null])[1];

const num = v => (typeof v === 'number' && isFinite(v) ? v : null);
const r1 = v => (v === null ? null : Math.round(v * 10) / 10);

// Tendencia: compara la lectura actual con la de ~3 horas antes. ±5 % se considera estable.
export function tendencia(puntos, ahoraT, actual) {
  if (!Array.isArray(puntos) || actual === null) return null;
  const ref = [...puntos].reverse().find(p => p[0] <= ahoraT - 2.5 * 3600);
  if (!ref || !(ref[1] > 0)) return null;
  const d = (actual - ref[1]) / ref[1];
  return d > 0.05 ? 'sube' : d < -0.05 ? 'baja' : 'estable';
}

// Convierte la respuesta de la fuente en lo justo que necesita la app. Pura: se prueba sin red.
export function resumir(d, ahoraMs = Date.now()) {
  if (!d || typeof d !== 'object' || !d.stations) throw new Error('respuesta de caudal sin estaciones');
  const est = {};
  for (const [k, e] of Object.entries(ESTACIONES)) {
    const s = d.stations[e.codigo];
    const cur = s && s.current ? s.current : {};
    const flujo = num(cur.flow), t = num(cur.t);
    const puntos = s && s.history && Array.isArray(s.history.points) ? s.history.points.filter(p => Array.isArray(p) && num(p[0]) && num(p[1]) !== null) : [];
    const desde = (t || ahoraMs / 1000) - HORAS_SERIE * 3600;
    const thr = s && s.history && s.history.thresholds ? s.history.thresholds : {};
    est[k] = {
      ...e,
      caudal: r1(flujo),
      medidoEn: t ? t * 1000 : null,
      tendencia: tendencia(puntos, t || ahoraMs / 1000, flujo),
      serie: puntos.filter(p => p[0] >= desde).map(p => [p[0] * 1000, r1(p[1])]),
      transmision: cur.dgaStatus || null,
      // Umbrales de alerta de la propia DGA (solo existen para algunas estaciones, p. ej. El Manzano).
      alertaDGA: { azul: num(thr.blue), amarilla: num(thr.yellow), roja: num(thr.red) }
    };
  }
  let clima = null;
  const w = d.wx && d.wx.points && d.wx.points.ingenio;
  if (w && Array.isArray(w.t)) {
    const ahoraS = ahoraMs / 1000;
    let i = w.t.findIndex(x => x > ahoraS); i = i <= 0 ? 0 : i - 1;
    const dd = w.daily || {};
    let j = Array.isArray(dd.t) ? dd.t.findIndex(x => x > ahoraS) : -1; j = j <= 0 ? 0 : j - 1;
    clima = {
      temp: r1(num(w.temp && w.temp[i])),
      texto: climaTexto(w.code && w.code[i]),
      min: r1(num(dd.tmin && dd.tmin[j])), max: r1(num(dd.tmax && dd.tmax[j])),
      lluvia: r1(num(w.precip && w.precip[i]))
    };
  }
  return { estaciones: est, clima, generadoEn: num(d.generatedAt) || ahoraMs, leidoEn: ahoraMs };
}

// Nivel operacional según los umbrales que define el admin (m³/s, medidos en la estación elegida). Sin umbrales → null.
// Tres niveles: bajo (menos de "alto"), alto (desde "alto" hasta "crítico") y crítico (sobre "crítico").
export function nivel(caudal, u) {
  if (caudal === null || caudal === undefined || !u || !(u.alto > 0) || !(u.critico > 0)) return null;
  if (caudal > u.critico) return 'critico';
  if (caudal >= u.alto) return 'alto';
  return 'bajo';
}

// Umbrales con que opera la empresa (El Ingenio): alto desde 120 m³/s, crítico sobre 250 m³/s. El admin puede cambiarlos
// en la app; los guardados con el esquema antiguo de cuatro niveles (sin "tres") se reemplazan por estos.
export const UMBRALES_BASE = { alto: 120, critico: 250, estacion: 'ingenio', tres: true };
export function umbralesDe(guardados) {
  return guardados && guardados.tres && guardados.alto > 0 && guardados.critico > guardados.alto ? guardados : { ...UMBRALES_BASE };
}

// ---- lectura con caché en memoria + respaldo en la base
let memo = null, enCurso = null;
async function traer(fetchFn) {
  const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetchFn(FUENTE_URL, { signal: ctl.signal, headers: { accept: 'application/json', 'user-agent': 'MaipoRiverAdventure-app/1.0 (+https://www.maiporiveradventure.cl)' } });
    if (!r.ok) throw new Error('fuente respondió ' + r.status);
    return resumir(await r.json());
  } finally { clearTimeout(to); }
}

// q: cliente sql (para guardar/leer la última lectura buena). fetchFn: inyectable en pruebas.
export async function caudalActual(q, { fetchFn = fetch, forzar = false } = {}) {
  if (!forzar && memo && Date.now() - memo.leidoEn < CACHE_MS) return { ...memo, viejo: false };
  enCurso ||= (async () => {
    try {
      const r = await traer(fetchFn);
      memo = r;
      try { await q`insert into config (k, v) values ('caudal_ultimo', ${JSON.stringify(r)}) on conflict (k) do update set v = excluded.v`; } catch {}
      return { ...r, viejo: false };
    } catch (e) {
      console.error('caudal: fuente no disponible', e && e.message);
      if (memo) return { ...memo, viejo: true };
      try {
        const [row] = await q`select v from config where k = 'caudal_ultimo'`;
        if (row) { memo = JSON.parse(row.v); return { ...memo, viejo: true }; }
      } catch {}
      return null;
    } finally { enCurso = null; }
  })();
  return enCurso;
}
export function _reiniciarCache() { memo = null; enCurso = null; }
