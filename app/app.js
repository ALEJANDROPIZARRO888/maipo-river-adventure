'use strict';
// App del equipo de Maipo River Adventure. Sin dependencias ni paso de compilación: se edita y se publica tal cual.
// Secciones: utilidades · estado y API · avisos al celular · carga de datos · vistas · navegación · eventos · arranque.

// ------------------------------------------------------------------ utilidades
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clp = n => '$' + Number(n || 0).toLocaleString('es-CL');
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'], MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const fdate = f => { const [y, m, d] = String(f).slice(0, 10).split('-').map(Number); return DIAS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] + ' ' + d + ' ' + MES[m - 1]; };
const sumaDias = (f, n) => { const [y, m, d] = f.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const plural = (n, a, b) => n + ' ' + (n === 1 ? a : b);
const FN = { guia: 'Guía de balsa', seguridad: 'Kayak de seguridad', conductor: 'Conductor / fotógrafo' };
const FN_C = { guia: 'Guía', seguridad: 'Kayak', conductor: 'Conductor' };
const FN_L = { guia: 'guía', seguridad: 'kayak de seguridad', conductor: 'conductor / fotógrafo' };
const VER = { guia: 'Ver mi bote', seguridad: 'Ver mi kayak', conductor: 'Ver mi turno' };
const TRAMOS = { san_alfonso_melocoton: 'San Alfonso — Melocotón', melocoton_san_jose: 'Sección baja: Melocotón — San José', seccion_completa: 'Sección completa: San Alfonso — Las Paulonias' };
const ESTADO = { borrador: 'sin enviar', asignado: 'esperando respuesta', aceptado: 'aceptó', rechazado: 'rechazó', cerrado: 'cerrado', pagado: 'pagado' };
const SIN_CONDICION = /^(ninguna?|none|no|n\/a|-)$/i;
const conCondicion = m => !!m && !SIN_CONDICION.test(String(m).trim());
const store = {
  get: k => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
  del: k => { try { localStorage.removeItem(k); } catch {} },
  limpiar: () => { try { Object.keys(localStorage).filter(k => k.startsWith('mra_c_') || k === 'mra_tok').forEach(k => localStorage.removeItem(k)); } catch {} }
};
const hora12 = t => new Date(t).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Santiago' });
const diaDe = t => new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
const cuando = t => diaDe(t) === S.hoy ? hora12(t) : `${fdate(diaDe(t))} ${hora12(t)}`;

// ------------------------------------------------------------------ estado y API
const S = {
  token: store.get('mra_tok') || '', cuenta: null, vista: 'inicio', rev: -1, hoy: '', fecha: '', periodo: 'Semana', d: {}, equipo: [],
  avisos: -1, online: true, offline: false, error: '', clave: null, instalado: true, cargando: true, ocupado: false, push: 'desconocido', rutaPendiente: '', caudal: null, caudalAt: 0
};
const admin = () => !!S.cuenta && S.cuenta.tipo === 'admin';
const esGuia = () => !!S.cuenta && S.cuenta.tipo === 'trabajador' && (S.cuenta.funciones || []).includes('guia');
// Perfil Recepcionista: un trabajador con permisos de oficina (reservas, balsas, fotos). Un admin los tiene todos.
const PERMISOS = ['reservas', 'balsas', 'fotos'];
const permiso = p => admin() || (!!S.cuenta && (S.cuenta.permisos || []).includes(p));
const recepcion = () => !admin() && !!S.cuenta && (S.cuenta.permisos || []).length > 0;
const soloOficina = () => recepcion() && !(S.cuenta.funciones || []).length; // recepcionista que no baja al río
const inicioRecep = () => permiso('reservas') ? 'reservas' : permiso('balsas') ? 'armar' : 'fotos';
// Álbum de fotos: por turno del conductor ("123") o por salida, desde la recepción ("b45").
const refAlbum = tid => String(tid).startsWith('b') ? { bajada: String(tid).slice(1) } : { turno: tid };
const refAlbumPost = tid => String(tid).startsWith('b') ? { bajada_id: +String(tid).slice(1) } : { turno_id: +tid };

async function pedir(method, url, body, opts = {}) {
  let r;
  try { r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', ...(S.token && !opts.publico ? { Authorization: 'Bearer ' + S.token } : {}) }, body: body ? JSON.stringify(body) : undefined }); }
  catch { S.online = false; const e = new Error('Sin conexión'); e.sinRed = true; throw e; }
  S.online = true;
  if (r.status === 401 && !opts.publico) { cerrarSesion(); throw new Error('Tu sesión terminó. Vuelve a entrar.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || 'Error ' + r.status); e.datos = j; e.estado = r.status; throw e; }
  return j;
}
// Lecturas: si no hay señal se muestra lo último que se vio (útil en el río). Solo para leer; guardar exige conexión.
async function leer(url) {
  const k = 'mra_c_' + (S.cuenta ? S.cuenta.id : 0) + url;
  try {
    const j = await pedir('GET', url); S.offline = false;
    // Un turno ya cerrado no se guarda en el teléfono: los datos de pasajeros no deben quedar guardados más de lo necesario.
    if (j.turno && ['cerrado', 'pagado'].includes(j.turno.estado)) store.del(k); else store.set(k, JSON.stringify(j));
    return j;
  }
  catch (e) { if (e.sinRed) { const c = store.get(k); if (c) { S.offline = true; return JSON.parse(c); } } throw e; }
}
const get = (a, p = {}) => leer('/api/app?' + new URLSearchParams({ a, ...p }));
const post = (accion, body = {}) => pedir('POST', '/api/app', { accion, ...body });
const errorTxt = e => e.sinRed ? 'Sin conexión: no se pudo guardar. Intenta de nuevo cuando vuelva la señal.' : e.message;

function cerrarSesion() { S.token = ''; S.cuenta = null; S.d = {}; S.equipo = []; S.rev = -1; S.avisos = -1; store.limpiar(); limpiarBadge(); render(); }

// Toque protegido: mientras algo se guarda no se acepta otro toque (evita publicar o cerrar dos veces).
async function correr(fn) {
  if (S.ocupado) return;
  S.ocupado = true; document.body.classList.add('ocupado');
  try { return await fn(); } finally { S.ocupado = false; document.body.classList.remove('ocupado'); }
}
async function ejecutar(fn, okMsg) {
  S.error = '';
  try { const r = await fn(); if (okMsg) aviso(okMsg); await refrescar(true); return r; }
  catch (e) { S.error = errorTxt(e); render(); return null; }
}

// ------------------------------------------------------------------ mensajes en pantalla
let toastT;
function aviso(titulo, texto = '', ruta = '') {
  const t = $('#toast'); t.innerHTML = `<b>${esc(titulo)}</b>${esc(texto)}`; t.hidden = false;
  if (ruta) t.dataset.ruta = ruta; else delete t.dataset.ruta;
  try { navigator.vibrate && navigator.vibrate([80, 40, 80]); } catch {}
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 6500);
}
// Cuadro propio en vez de prompt()/confirm() del navegador (se ve mal y a veces se bloquea en apps instaladas).
function dialogo({ titulo, texto = '', campo = null, si = 'Aceptar', no = 'Cancelar', lista = null }) {
  return new Promise(res => {
    const d = $('#dlg');
    d.innerHTML = `<form method="dialog"><h3>${esc(titulo)}</h3>${texto ? `<p>${esc(texto)}</p>` : ''}
      ${lista ? `<ul>${lista.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      ${campo ? `<label for="dlgv">${esc(campo)}</label><textarea id="dlgv" maxlength="300"></textarea>` : ''}
      <div class="row"><button value="si" type="submit">${esc(si)}</button>${no ? `<button class="ghost" value="no" type="submit">${esc(no)}</button>` : ''}</div></form>`;
    d.onclose = () => res(d.returnValue === 'si' ? (campo ? ($('#dlgv') ? $('#dlgv').value : '') : true) : null);
    // returnValue se conserva entre aperturas: sin reiniciarlo, cerrar con Escape (o "atrás") repetiría la respuesta del cuadro anterior.
    d.returnValue = '';
    d.showModal();
  });
}

// ------------------------------------------------------------------ avisos al celular (Web Push)
const esIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const instalada = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const puedePush = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const urlB64 = s => { const p = '='.repeat((4 - s.length % 4) % 4), b = (s + p).replace(/-/g, '+').replace(/_/g, '/'); return Uint8Array.from(atob(b), c => c.charCodeAt(0)); };
const igual = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
// navigator.serviceWorker.ready nunca se resuelve si no hay un service worker activo (registro fallido o en curso).
// Por eso no se espera más de 3 s: un fallo ahí no debe dejar colgada la app ni impedir cerrar sesión.
const swListo = (ms = 3000) => Promise.race([navigator.serviceWorker.ready, new Promise(r => setTimeout(() => r(null), ms))]);

// activo · pendiente (falta activarlos) · bloqueado · instalar (iPhone sin instalar) · no-soportado
async function estadoPush() {
  if (!puedePush()) return esIOS && !instalada() ? 'instalar' : 'no-soportado';
  if (Notification.permission === 'denied') return 'bloqueado';
  if (Notification.permission !== 'granted') return 'pendiente';
  try { const reg = await swListo(); return reg && (await reg.pushManager.getSubscription()) ? 'activo' : 'pendiente'; } catch { return 'pendiente'; }
}
async function suscribirse() {
  const reg = await swListo();
  if (!reg) throw new Error('La app aún no está lista para recibir avisos. Espera unos segundos y vuelve a intentar.');
  const { clave } = await pedir('GET', '/api/app?a=push_clave'), key = urlB64(clave);
  let sub = await reg.pushManager.getSubscription();
  if (sub && !(sub.options && sub.options.applicationServerKey && igual(new Uint8Array(sub.options.applicationServerKey), key))) { await sub.unsubscribe(); sub = null; }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await post('push_suscribir', { sub: sub.toJSON() });
}
// Al abrir la app, si los avisos ya estaban permitidos se vuelve a registrar este teléfono (por si cambió de cuenta o se reinició la base).
async function sincronizarPush() {
  try { if (puedePush() && Notification.permission === 'granted') await suscribirse(); } catch {}
  S.push = await estadoPush(); render();
}
async function activarAvisos() {
  try {
    const perm = await Notification.requestPermission();
    if (perm === 'granted') { await suscribirse(); aviso('Avisos activados', 'Te llegarán al celular aunque la app esté cerrada.'); }
  } catch (e) { S.error = 'No se pudieron activar los avisos: ' + errorTxt(e); }
  S.push = await estadoPush(); render();
}
async function desactivarAvisos() {
  try { const reg = await swListo(), sub = reg && await reg.pushManager.getSubscription(); if (sub) { await post('push_baja', { endpoint: sub.endpoint }); await sub.unsubscribe(); } } catch {}
  S.push = await estadoPush(); render();
}
// Al cerrar sesión el teléfono se desvincula, para que quien use después este celular no reciba los avisos de otra persona.
async function desvincularPush() {
  try { if (puedePush()) { const reg = await swListo(1200), sub = reg && await reg.pushManager.getSubscription(); if (sub) await post('push_baja', { endpoint: sub.endpoint }); } } catch {}
}
const ocultoAvisos = () => Date.now() - Number(store.get('mra_push_no') || 0) < 3 * 864e5;
function limpiarBadge() { try { navigator.clearAppBadge && navigator.clearAppBadge(); } catch {} }
function ponerBadge(n) { try { if (n > 0) navigator.setAppBadge && navigator.setAppBadge(n); else limpiarBadge(); } catch {} }
// Con la app a la vista, los avisos que dejó el sistema en la bandeja ya no hacen falta.
async function limpiarBandeja() {
  try { if (document.hidden || !('serviceWorker' in navigator)) return; const reg = await navigator.serviceWorker.getRegistration('/app/'); if (reg) (await reg.getNotifications()).forEach(n => n.close()); } catch {}
}

function bannerAvisos() {
  const p = S.push, quien = admin() ? 'cada reserva nueva de la web, cuando alguien acepta o rechaza una bajada y cuando llegan las fichas' : 'cada solicitud de bajada y cuando te pagan';
  if (p === 'pendiente' && !ocultoAvisos()) return `<div class="hero"><div class="tag">Recomendado</div><div class="grande-txt">Activa los avisos</div>
    <p>Así te enteras al instante de ${quien}, <b>aunque no tengas la app abierta</b>.</p>
    <div class="row"><button class="grande" data-a="activarAvisos">Activar avisos en este teléfono</button><button class="ghost" data-a="ahoraNo">Ahora no</button></div></div>`;
  if (p === 'instalar') return `<div class="hero"><div class="tag">Para recibir avisos en iPhone</div><div class="grande-txt">Instala la app primero</div>
    <ol class="small"><li>Toca el botón <b>Compartir</b> del navegador (el cuadrado con la flecha).</li><li>Elige <b>Agregar a pantalla de inicio</b>.</li><li>Abre <b>Maipo River</b> desde el ícono nuevo y activa los avisos.</li></ol></div>`;
  if (p === 'bloqueado') return `<div class="warn"><b>Los avisos están bloqueados</b> en este navegador. Para recibirlos, permite las notificaciones de esta página en los ajustes del navegador y vuelve a abrir la app.</div>`;
  return '';
}

// ------------------------------------------------------------------ carga por vista
const rango = p => {
  const h = S.hoy;
  if (p === 'Día') return [h, h];
  const [y, m, d] = h.split('-').map(Number);
  if (p === 'Semana') { const dow = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; const ini = sumaDias(h, -dow); return [ini, sumaDias(ini, 6)]; }
  return [new Date(Date.UTC(y, m - 1, 1)).toISOString().slice(0, 10), new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)];
};
// Caudal: se pide aparte y como máximo cada 5 minutos (la fuente se actualiza ~1 vez por hora). Un fallo no rompe la pantalla.
const CAUDAL_MS = 5 * 60e3;
async function cargarCaudal(forzar) {
  try { S.caudal = await get('caudal', forzar ? { forzar: '1' } : {}); S.caudalAt = Date.now(); } catch {}
}
async function cargarVista() {
  const v = S.vista, d = S.d;
  if (v === 'inicio') cargarCaudal().then(() => { if (S.vista === 'inicio' && !editando()) render(); });
  if (v.startsWith('turno:')) {
    d.turno = await get('turno', { id: v.slice(6) });
    const tt = d.turno.turno;
    d.album = tt.funcion === 'conductor' && ['aceptado', 'cerrado', 'pagado'].includes(tt.estado) ? await get('album', { turno: tt.id }) : null;
    S.albumTid = tt.id;
    return;
  }
  if (v.startsWith('fotos:')) {
    const bid = v.slice(6); S.albumTid = 'b' + bid;
    if (!d.fotos || !d.fotos.salidas.some(s => String(s.id) === bid)) d.fotos = await get('fotos_dia', { fecha: S.fecha || S.hoy });
    d.album = await get('album', { bajada: bid });
    return;
  }
  if (v === 'perfil') return;
  if (admin()) {
    if (v === 'inicio') { [d.dia, d.avisos] = await Promise.all([get('dia', { fecha: S.hoy }), get('avisos')]); }
    else if (v === 'armar') { [d.dia, S.equipo] = await Promise.all([get('dia', { fecha: S.fecha }), get('equipo').then(x => x.equipo)]); }
    else if (v === 'reservas') { const x = await leer('/api/reservas'); d.reservas = x.reservas; d.abono = x.abono; }
    else if (v === 'equipo') S.equipo = (await get('equipo')).equipo;
    else if (v === 'pagos') { const [a, b] = rango(S.periodo); d.pagos = await get('pagos', { desde: a, hasta: b }); }
    else if (v === 'avisos') d.avisos = await get('avisos');
    else if (v === 'respaldos') d.respaldos = await get('respaldos');
  } else {
    if (v === 'reservas' && permiso('reservas')) { const x = await leer('/api/reservas'); d.reservas = x.reservas; d.abono = x.abono; }
    else if (v === 'armar' && permiso('balsas')) d.dia = await get('dia', { fecha: S.fecha });
    else if (v === 'fotos' && permiso('fotos')) d.fotos = await get('fotos_dia', { fecha: S.fecha });
    else if (v === 'fichas' && permiso('reservas')) d.fichas = (await leer('/api/ficha?lista=1')).fichas;
    else if (v === 'equipo' && recepcion()) S.equipo = (await get('equipo')).equipo;
    else if (v === 'inicio') {
      const [a, b] = rango(S.periodo);
      // Desde hace 14 días: así una bajada que se aceptó y no se cerró sigue apareciendo hasta que se cierra.
      [d.turnos, d.periodo] = await Promise.all([get('turnos', { desde: sumaDias(S.hoy, -14), hasta: sumaDias(S.hoy, 30) }), get('turnos', { desde: a, hasta: b })]);
    } else if (v === 'agenda') d.turnos = await get('turnos', { desde: S.hoy, hasta: sumaDias(S.hoy, 30) });
    else if (v === 'pagos') { const [a, b] = rango(S.periodo); d.periodo = await get('turnos', { desde: a, hasta: b }); }
    else if (v === 'videos') d.videos = await get('videos');
    else if (v === 'avisos') d.avisos = await get('avisos');
  }
}
const editando = () => { const a = document.activeElement; return a && ['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName) && a.closest('#vista'); };
let pendiente = false;
async function refrescar(forzar) {
  if (!S.token) return;
  try {
    const y = await get('yo');
    S.cuenta = y.cuenta; S.hoy = y.hoy; if (!S.fecha) S.fecha = y.hoy;
    if (S.vista === 'inicio' && soloOficina()) S.vista = inicioRecep(); // la recepción sin turnos entra a su primera pestaña
    if (y.avisos > S.avisos && S.avisos >= 0 && S.vista !== 'avisos') {
      const u = (await get('avisos')).avisos.find(a => !a.leido); if (u) aviso(u.titulo, u.cuerpo || '', u.ruta || '');
    }
    S.avisos = y.avisos; S.rev = y.rev;
    await cargarVista();
  } catch (e) {
    if (e.estado === 404 && S.vista.startsWith('turno:')) {
      // El turno ya no existe o no es tuyo (por ejemplo un aviso viejo): se vuelve al inicio en vez de dejar una pantalla vacía.
      S.vista = 'inicio'; S.error = 'Ese turno ya no está disponible.';
      try { await cargarVista(); } catch {}
    } else if (!e.sinRed) S.error = errorTxt(e);
  }
  S.cargando = false;
  if (!forzar && editando()) { pendiente = true; return; }
  render(); limpiarBandeja();
}
async function pulso() {
  if (!S.token || document.hidden || S.ocupado) return;
  try {
    const { rev } = await pedir('GET', '/api/app?a=rev');
    if (rev !== S.rev) await refrescar(false); else if (S.offline) await refrescar(false);
    else if (S.vista === 'inicio' && Date.now() - S.caudalAt > CAUDAL_MS) { await cargarCaudal(); if (!editando()) render(); }
    S.online = true;
  } catch { S.online = false; }
  ponerVivo();
}
function ponerVivo() { const v = $('.vivo'); if (v) { v.classList.toggle('off', !S.online); v.lastChild.textContent = S.online ? 'En vivo' : 'Sin conexión'; } }

// ------------------------------------------------------------------ vistas: piezas comunes
function cabecera() {
  const c = S.cuenta, ini = c.nombre.split(/\s+/).map(x => x[0]).slice(0, 2).join('').toUpperCase();
  return `<header><div class="marca">Maipo River<small>${admin() ? 'Administración' : [...(c.funciones || []).map(f => FN_C[f]), ...(recepcion() ? ['Recepción'] : [])].join(' · ')} · ${esc(c.nombre.split(' ')[0])}</small></div>
    <span class="vivo${S.online ? '' : ' off'}"><i></i>${S.online ? 'En vivo' : 'Sin conexión'}</span>
    ${admin() || recepcion() ? `<button class="ib txt" data-a="ir" data-v="avisos" aria-label="Avisos${S.avisos > 0 ? ': ' + S.avisos + ' sin leer' : ''}">Avisos${S.avisos > 0 ? `<span class="n">${S.avisos}</span>` : ''}</button>` : ''}
    <button class="ib av" data-a="ir" data-v="perfil" aria-label="Mi perfil">${esc(ini)}</button></header>${S.offline ? '<div class="off-banner" role="status">Sin señal: mostrando lo último que viste</div>' : ''}`;
}
const menuRecep = () => [...(permiso('reservas') ? [['reservas', 'Reservas']] : []), ...(permiso('balsas') ? [['armar', 'Balsas']] : []),
  ...(permiso('reservas') ? [['fichas', 'Fichas']] : []), ...(permiso('fotos') ? [['fotos', 'Fotos']] : []), ['equipo', 'Equipo']];
function menu() {
  const items = admin() ? [['inicio', 'Inicio'], ['armar', 'Armar'], ['reservas', 'Reservas'], ['equipo', 'Equipo'], ['pagos', 'Pagos']]
    : soloOficina() ? menuRecep()
    : recepcion() ? [['inicio', 'Inicio'], ['agenda', 'Agenda'], ...menuRecep(), ['pagos', 'Pagos']]
    : [['inicio', 'Inicio'], ['agenda', 'Agenda'], ...(esGuia() ? [['videos', 'Videos']] : []), ['pagos', 'Pagos'], ['avisos', 'Avisos']];
  const base = S.vista.startsWith('turno:') ? 'inicio' : S.vista.startsWith('fotos:') ? 'fotos' : S.vista;
  return `<nav aria-label="Secciones"${items.length > 6 ? ' class="muchos"' : ''}>${items.map(([v, t]) => `<button data-a="ir" data-v="${v}" aria-current="${base === v}">${t}${!admin() && v === 'avisos' && S.avisos > 0 ? `<span class="n">${S.avisos}</span>` : ''}</button>`).join('')}</nav>`;
}
const errBox = () => S.error ? `<div class="err" role="alert">${esc(S.error)}</div>` : '';
const cargandoTxt = '<p class="muted" role="status">Cargando…</p>';

// Consejos de primer uso: 3 pasos, se cierran una vez y no vuelven.
function consejo() {
  const k = 'mra_tip_' + (admin() ? 'a' : 't'); if (store.get(k) || soloOficina()) return '';
  const pasos = admin()
    ? ['En <b>Equipo</b> agrega a tu gente: cada persona recibe su usuario y clave.', 'Cuando llega una reserva te avisamos. En <b>Armar</b> toca <b>Armar automáticamente</b>.', 'Revisa y toca <b>Avisar al equipo</b>: cada persona recibe su solicitud en el celular.']
    : ['Cuando el administrador te asigne una bajada, <b>te llega un aviso</b> al celular.', 'Toca <b>Aceptar</b> o <b>No puedo</b>. Si aceptas, se abre tu turno con la lista de tu bote.', 'Al terminar, <b>cierra la bajada</b> en tu turno: así queda sumada a tu pago.'];
  return `<div class="tip"><b>Cómo funciona</b><ol>${pasos.map(p => `<li>${p}</li>`).join('')}</ol><div class="row"><button class="ghost" data-a="cerrarTip">Entendido</button></div></div>`;
}


// ---- Respaldos (admin): descargar todo en CSV y copia semanal a Google Drive (vía un Apps Script del dueño)
const SCRIPT_DRIVE = clave => `// Conexión de la app Maipo River con el Google Drive de la empresa.
// Crea y mantiene esta estructura en "Mi unidad":
//   RESPALDO SALIDAS/
//     FICHA DE PASAJERO/AAAA/AAAA-MM-DD/   un PDF por ficha (fecha de la salida)
//     RESERVAS/AAAA/MM - mes/              una planilla por día de salida (hojas Reservas y Pasajeros)
//     Respaldos semanales/                 copia completa de la base cada lunes (guarda las últimas 12)
//     ANÁLISIS SALIDAS — Maipo River       todas las reservas y pasajeros + Resumen con gráficos
// Primera vez: elige la función crearEstructura arriba, toca Ejecutar y autoriza. Después publícalo como aplicación web.
const CLAVE = '${clave}';
const RAIZ = 'RESPALDO SALIDAS';
const FICHAS = 'FICHA DE PASAJERO';
const RESERVAS = 'RESERVAS';
const RESPALDOS = 'Respaldos semanales';
const ANALISIS = 'ANÁLISIS SALIDAS — Maipo River';
const GUARDAR = 12;
const AZUL = '#1d2d3d', ACENTO = '#416180';
// Títulos de columnas por defecto (la app manda los suyos en cada envío y estos se actualizan solos).
const COL_RESERVAS = ['Reserva ID', 'Creada (fecha)', 'Creada (hora)', 'Fecha salida', 'Día de la semana', 'Mes', 'Horario', 'Tramo', 'Plan',
  'Personas', 'Monto estimado (CLP)', 'Estado', 'Origen', 'Grupo o empresa', 'Fichas llenas', 'Fichas faltantes', 'Anticipación (días)'];
const COL_PASAJEROS = ['Ficha ID', 'Registrada (fecha)', 'Registrada (hora)', 'Fecha salida', 'Día de la semana', 'Mes', 'Horario', 'Tramo',
  'Origen', 'Grupo o empresa', 'Titular de la reserva', 'Nombre', 'Edad', 'Rango de edad', 'Menor de edad', 'Nacionalidad', 'Idioma en el río',
  'Idioma de la ficha', 'Sabe nadar', 'Declara condición médica', 'Autoriza uso de imagen', 'Visitas (contando esta)', 'Balsa', 'PDF'];

function doPost(e) {
  let d = {};
  try { d = JSON.parse(e.postData.contents); } catch (err) { return salida({ ok: false, error: 'json' }); }
  if (d.clave !== CLAVE) return salida({ ok: false, error: 'clave' });
  if (d.prueba) { crearEstructura(); return salida({ ok: true, prueba: true }); }
  if (d.accion === 'ficha') return salida(conCandado(guardarFicha, d));
  if (d.accion === 'reserva') return salida(conCandado(guardarReserva, d));
  if (d.accion) return salida({ ok: false, error: 'accion' });
  if (d.tablas) return salida(respaldo(d));
  return salida({ ok: false, error: 'datos' });
}
function salida(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function conCandado(fn, d) {
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try { return fn(d); } finally { lock.releaseLock(); }
}

// ---- carpetas
function sub(padre, nombre) {
  const it = padre.getFoldersByName(nombre);
  return it.hasNext() ? it.next() : padre.createFolder(nombre);
}
function estructura() {
  const raiz = sub(DriveApp.getRootFolder(), RAIZ);
  return { raiz: raiz, fichas: sub(raiz, FICHAS), reservas: sub(raiz, RESERVAS), respaldos: sub(raiz, RESPALDOS) };
}
// Ejecútala una vez desde el editor: crea las carpetas y la planilla de análisis vacía.
function crearEstructura() {
  const e = estructura();
  const ss = analisis(e.raiz);
  hojaCon(ss, 'Reservas', COL_RESERVAS);
  hojaCon(ss, 'Pasajeros', COL_PASAJEROS);
  armarResumen(ss);
  return e.raiz.getUrl();
}

// ---- hojas
function letra(n) { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
// Separador de argumentos: en planillas en español (y otros idiomas con coma decimal) Sheets usa ";" en vez de ",".
// Se prueba una vez con una fórmula de dos argumentos y se adaptan las comas que están fuera de comillas.
function separador(hoja) {
  const c = hoja.getRange(hoja.getMaxRows(), hoja.getMaxColumns());
  c.setFormula('=SUM(1,2)'); SpreadsheetApp.flush();
  const ok = c.getValue() === 3; c.clearContent();
  return ok ? ',' : ';';
}
function adaptar(f, sep) {
  if (sep === ',') return f;
  let out = '', dentro = false;
  for (let i = 0; i < f.length; i++) { const ch = f.charAt(i); if (ch === '"') dentro = !dentro; out += (ch === ',' && !dentro) ? sep : ch; }
  return out;
}
// Columnas que deben quedar como texto: si no, Sheets toma "11:00" como hora y "12-17" como fecha y las tablas del Resumen fallan.
const TEXTO = /^(Horario|Creada [(]hora[)]|Registrada [(]hora[)]|Rango de edad|Mes|Teléfono)$/;
function encabezar(hoja, columnas) {
  hoja.getRange(1, 1, 1, columnas.length).setValues([columnas]).setFontWeight('bold').setBackground(AZUL).setFontColor('#ffffff').setWrap(true);
  hoja.setFrozenRows(1);
  columnas.forEach(function (t, i) { if (TEXTO.test(t)) hoja.getRange(2, i + 1, hoja.getMaxRows() - 1, 1).setNumberFormat('@'); });
}
// Devuelve la hoja con esos títulos (la crea o actualiza los títulos si la app agregó columnas). creada = true si es nueva.
function hojaCon(ss, nombre, columnas) {
  let hoja = ss.getSheetByName(nombre), creada = false;
  if (!hoja) { hoja = ss.insertSheet(nombre); creada = true; }
  const ancho = Math.max(hoja.getLastColumn(), 1);
  const actuales = hoja.getRange(1, 1, 1, ancho).getValues()[0].filter(function (x) { return x !== ''; });
  if (actuales.join('|') !== columnas.join('|')) { encabezar(hoja, columnas); if (!actuales.length) creada = true; }
  return { hoja: hoja, creada: creada };
}
// Escribe la fila reemplazando la que tenga el mismo ID (columna colId); si no existe, la agrega al final.
function guardarFila(hoja, colId, id, fila) {
  const ultima = hoja.getLastRow();
  if (ultima >= 2) {
    const c = hoja.getRange(2, colId, ultima - 1, 1).createTextFinder(String(id)).matchEntireCell(true).findNext();
    if (c) { hoja.getRange(c.getRow(), 1, 1, fila.length).setValues([fila]); return; }
  }
  hoja.getRange(ultima + 1, 1, 1, fila.length).setValues([fila]);
}
// Ordena por horario y luego por ID (columnas 1 y 2 de las hojas del día).
function ordenar(hoja) {
  const n = hoja.getLastRow();
  if (n > 2) hoja.getRange(2, 1, n - 1, hoja.getLastColumn()).sort([{ column: 1, ascending: true }, { column: 2, ascending: true }]);
}

// ---- planilla de análisis
function analisis(raiz) {
  const it = raiz.getFilesByName(ANALISIS);
  if (it.hasNext()) return SpreadsheetApp.open(it.next());
  const ss = SpreadsheetApp.create(ANALISIS);
  DriveApp.getFileById(ss.getId()).moveTo(raiz);
  ss.getSheets()[0].setName('Resumen');
  return ss;
}

// ---- planilla de cada día: RESERVAS/AAAA/MM - mes/AAAA-MM-DD (día)
function libroDelDia(carpetaReservas, d) {
  const carpeta = sub(sub(carpetaReservas, d.anio), d.mes);
  const it = carpeta.getFilesByName(d.dia);
  if (it.hasNext()) return SpreadsheetApp.open(it.next());
  const ss = SpreadsheetApp.create(d.dia);
  DriveApp.getFileById(ss.getId()).moveTo(carpeta);
  ss.getSheets()[0].setName('Reservas');
  return ss;
}

function guardarReserva(d) {
  const e = estructura();
  const ss = analisis(e.raiz);
  const h = hojaCon(ss, 'Reservas', d.columnas);
  guardarFila(h.hoja, 1, d.id, d.fila);
  if (h.creada) armarResumen(ss);
  const dia = libroDelDia(e.reservas, d);
  const hd = hojaCon(dia, 'Reservas', d.columnasDia);
  guardarFila(hd.hoja, 2, d.id, d.filaDia);
  ordenar(hd.hoja);
  return { ok: true, url: dia.getUrl() };
}

function guardarFicha(d) {
  const e = estructura();
  const carpeta = sub(sub(e.fichas, d.anio), d.carpeta);
  const nombre = d.archivo + '.pdf';
  const viejos = carpeta.getFilesByName(nombre);
  while (viejos.hasNext()) viejos.next().setTrashed(true);
  // La app manda el PDF ya armado con el diseño de la ficha oficial; si no viene, se convierte el HTML como antes.
  const pdf = d.pdf ? Utilities.newBlob(Utilities.base64Decode(d.pdf), 'application/pdf', nombre)
    : Utilities.newBlob(d.html, 'text/html', d.archivo + '.html').getAs('application/pdf').setName(nombre);
  const url = carpeta.createFile(pdf).getUrl();
  const ss = analisis(e.raiz);
  const h = hojaCon(ss, 'Pasajeros', d.columnas);
  guardarFila(h.hoja, 1, d.id, d.fila.concat([url]));
  if (h.creada) armarResumen(ss);
  if (d.columnasDia && d.dia) {
    const dia = libroDelDia(e.reservas, d);
    const hd = hojaCon(dia, 'Pasajeros', d.columnasDia);
    guardarFila(hd.hoja, 2, d.id, d.filaDia.concat([url]));
    ordenar(hd.hoja);
  }
  return { ok: true, url: url };
}

// ---- hoja Resumen: indicadores, tablas por día, horario, edad, mes, etc. y gráficos. Se recalcula sola con cada fila nueva.
function armarResumen(ss) {
  const r = ss.getSheetByName('Resumen') || ss.insertSheet('Resumen', 0);
  r.clear(); r.getCharts().forEach(function (c) { r.removeChart(c); });
  const SEP = separador(r);
  const C = '"';
  const cols = {};
  ['Pasajeros', 'Reservas'].forEach(function (n) {
    const h = ss.getSheetByName(n); cols[n] = {};
    if (!h || h.getLastColumn() < 1) return;
    h.getRange(1, 1, 1, h.getLastColumn()).getValues()[0].forEach(function (t, i) { cols[n][t] = letra(i + 1); });
    cols[n]._fin = letra(h.getLastColumn());
  });
  const P = cols.Pasajeros, R = cols.Reservas;
  const col = function (hoja, t) { return hoja + '!' + cols[hoja][t] + '2:' + cols[hoja][t]; };
  const consulta = function (hoja, q) { return '=IFERROR(QUERY(' + hoja + '!A1:' + cols[hoja]._fin + ',' + C + q + C + ',1),' + C + 'Sin datos aún' + C + ')'; };
  const tiene = function (hoja, lista) { return cols[hoja]._fin && lista.every(function (t) { return cols[hoja][t]; }); };

  r.getRange('A1').setValue('ANÁLISIS DE SALIDAS — MAIPO RIVER ADVENTURE').setFontSize(16).setFontWeight('bold').setFontColor(AZUL);
  r.getRange('A2').setValue('Se actualiza solo con cada reserva y ficha. Las hojas Reservas y Pasajeros las escribe la app: no cambies sus títulos. Para filtrar, usa Datos → Crear un filtro en esas hojas.').setFontColor('#5b6167');

  // Indicadores
  const kpi = [];
  if (P._fin) {
    kpi.push(['Pasajeros registrados', '=COUNTA(' + col('Pasajeros', COL_PASAJEROS[0]) + ')', '0']);
    if (P['Edad']) kpi.push(['Edad promedio', '=IFERROR(ROUND(AVERAGE(' + col('Pasajeros', 'Edad') + '),1),' + C + C + ')', '0.0']);
    if (P['Menor de edad']) kpi.push(['Menores de edad', '=COUNTIF(' + col('Pasajeros', 'Menor de edad') + ',' + C + 'Sí' + C + ')', '0']);
    if (P['Sabe nadar']) kpi.push(['No saben nadar', '=COUNTIF(' + col('Pasajeros', 'Sabe nadar') + ',' + C + 'No' + C + ')', '0']);
    if (P['Visitas (contando esta)']) kpi.push(['Pasajeros que repiten', '=COUNTIF(' + col('Pasajeros', 'Visitas (contando esta)') + ',' + C + '>1' + C + ')', '0']);
  }
  if (tiene('Reservas', ['Estado', 'Personas', 'Monto estimado (CLP)'])) {
    const vivo = col('Reservas', 'Estado') + ',' + C + '<>Cancelada' + C;
    kpi.push(['Reservas (sin canceladas)', '=COUNTIFS(' + vivo + ',' + col('Reservas', 'Reserva ID') + ',' + C + '<>' + C + ')', '0']);
    kpi.push(['Personas reservadas', '=SUMIFS(' + col('Reservas', 'Personas') + ',' + vivo + ')', '0']);
    kpi.push(['Monto estimado (CLP)', '=SUMIFS(' + col('Reservas', 'Monto estimado (CLP)') + ',' + vivo + ')', '$#,##0']);
    if (R['Anticipación (días)']) kpi.push(['Anticipación promedio (días)', '=IFERROR(ROUND(AVERAGEIFS(' + col('Reservas', 'Anticipación (días)') + ',' + vivo + '),1),' + C + C + ')', '0.0']);
  }
  kpi.forEach(function (k, i) {
    const fila = 4 + Math.floor(i / 5) * 3, c = 1 + (i % 5) * 3;
    r.getRange(fila, c).setValue(k[0]).setFontColor('#5b6167');
    r.getRange(fila + 1, c).setFormula(adaptar(k[1], SEP)).setNumberFormat(k[2]).setFontSize(18).setFontWeight('bold').setFontColor(AZUL).setHorizontalAlignment('left');
  });

  // Tablas (y gráfico para las principales)
  const B = [];
  // valor: 'count' (cuenta filas) o 'sum:Columna'. orden: 'campo' (por el dato) o 'valor' (de mayor a menor).
  const g = function (hoja, titulo, campo, valor, etiqueta, orden, extra, grafico) {
    const L = cols[hoja], ag = valor.split(':');
    if (!tiene(hoja, [campo]) || (ag[0] === 'sum' && !L[ag[1]])) return;
    const expr = ag[0] === 'sum' ? 'sum(' + L[ag[1]] + ')' : 'count(' + L[hoja === 'Pasajeros' ? COL_PASAJEROS[0] : 'Reserva ID'] + ')';
    let w = L[campo] + " is not null and " + L[campo] + " <> ''";
    if (hoja === 'Reservas' && L['Estado'] && extra !== 'todas') w += " and " + L['Estado'] + " <> 'Cancelada'";
    const q = 'select ' + L[campo] + ', ' + expr + ' where ' + w + ' group by ' + L[campo] + ' order by ' + (orden === 'campo' ? L[campo] : expr + ' desc') +
      (extra === 'top10' ? ' limit 10' : '') + ' label ' + expr + " '" + etiqueta + "'";
    B.push({ titulo: titulo, formula: consulta(hoja, q), moneda: ag[0] === 'sum' && /Monto/.test(ag[1]), grafico: grafico === true });
  };
  g('Pasajeros', 'Pasajeros por día de la semana', 'Día de la semana', 'count', 'Pasajeros', 'valor', '', true);
  g('Pasajeros', 'Pasajeros por horario', 'Horario', 'count', 'Pasajeros', 'campo', '', true);
  g('Pasajeros', 'Pasajeros por rango de edad', 'Rango de edad', 'count', 'Pasajeros', 'campo', '', true);
  g('Pasajeros', 'Pasajeros por mes', 'Mes', 'count', 'Pasajeros', 'campo', '', true);
  g('Pasajeros', 'Nacionalidad (las 10 con más pasajeros)', 'Nacionalidad', 'count', 'Pasajeros', 'valor', 'top10', false);
  g('Pasajeros', 'Pasajeros por tramo', 'Tramo', 'count', 'Pasajeros', 'valor', '', false);
  g('Pasajeros', 'Idioma en el río', 'Idioma en el río', 'count', 'Pasajeros', 'valor', '', false);
  g('Pasajeros', 'Sabe nadar', 'Sabe nadar', 'count', 'Pasajeros', 'valor', '', false);
  g('Pasajeros', 'Cómo llegó la ficha', 'Origen', 'count', 'Pasajeros', 'valor', '', false);
  g('Reservas', 'Personas reservadas por día de la semana', 'Día de la semana', 'sum:Personas', 'Personas', 'valor', '', false);
  g('Reservas', 'Personas reservadas por horario', 'Horario', 'sum:Personas', 'Personas', 'campo', '', false);
  g('Reservas', 'Monto estimado por mes (CLP)', 'Mes', 'sum:Monto estimado (CLP)', 'Monto', 'campo', '', true);
  g('Reservas', 'Reservas por estado (incluye canceladas)', 'Estado', 'count', 'Reservas', 'valor', 'todas', false);
  g('Reservas', 'Reservas por origen', 'Origen', 'count', 'Reservas', 'valor', '', false);

  const INICIO = 11, ALTO = 16, graficos = [];
  // Día y horario juntos (tabla cruzada), arriba de todo
  let fila = INICIO;
  if (tiene('Pasajeros', ['Día de la semana', 'Horario'])) {
    r.getRange(fila, 1).setValue('Pasajeros por día y horario').setFontWeight('bold').setFontColor(ACENTO);
    r.getRange(fila + 1, 1).setFormula(adaptar(consulta('Pasajeros', 'select ' + P['Día de la semana'] + ', count(' + P[COL_PASAJEROS[0]] + ') where ' + P['Día de la semana'] + " is not null and " + P['Día de la semana'] + " <> '' group by " + P['Día de la semana'] + ' pivot ' + P['Horario']), SEP));
    fila += 11;
  }
  B.forEach(function (b, i) {
    const f = fila + Math.floor(i / 3) * ALTO, c = 1 + (i % 3) * 3;
    r.getRange(f, c).setValue(b.titulo).setFontWeight('bold').setFontColor(ACENTO);
    r.getRange(f + 1, c).setFormula(adaptar(b.formula, SEP));
    if (b.moneda) r.getRange(f + 2, c + 1, ALTO - 3, 1).setNumberFormat('$#,##0');
    if (b.grafico) graficos.push({ titulo: b.titulo, rango: r.getRange(f + 1, c, ALTO - 2, 2) });
  });
  graficos.forEach(function (gr, i) {
    r.insertChart(r.newChart().asColumnChart().addRange(gr.rango).setNumHeaders(1).setOption('title', gr.titulo).setOption('legend', { position: 'none' })
      .setOption('colors', ['#5980a6']).setPosition(INICIO + i * 20, 11, 0, 0).setOption('width', 520).setOption('height', 300).build());
  });
  r.setColumnWidths(1, 9, 150);
}

// ---- respaldo semanal completo (lo manda la app los lunes)
function respaldo(d) {
  const carpeta = estructura().respaldos;
  const ss = SpreadsheetApp.create(d.nombre || 'Respaldo Maipo River');
  DriveApp.getFileById(ss.getId()).moveTo(carpeta);
  let primera = true;
  Object.keys(d.tablas).forEach(function (k) {
    const t = d.tablas[k];
    const hoja = primera ? ss.getSheets()[0] : ss.insertSheet();
    primera = false;
    hoja.setName(t.titulo || k);
    const filas = [t.columnas.length ? t.columnas : ['(sin datos)']].concat(t.filas);
    const ancho = filas[0].length;
    hoja.getRange(1, 1, filas.length, ancho).setValues(filas.map(function (f) { return f.length === ancho ? f : f.concat(new Array(ancho - f.length).fill('')); }));
    hoja.setFrozenRows(1);
  });
  const archivos = [];
  const it = carpeta.getFiles();
  while (it.hasNext()) archivos.push(it.next());
  archivos.sort(function (a, b) { return b.getDateCreated() - a.getDateCreated(); });
  archivos.slice(GUARDAR).forEach(function (f) { f.setTrashed(true); });
  return { ok: true, url: ss.getUrl() };
}
`;
// CSV y ZIP en el teléfono (sin librerías): ';' y BOM para que Excel en Chile lo abra directo.
const aCSV = t => '﻿' + [t.columnas, ...t.filas].map(r => r.map(v => { const x = String(v ?? ''); return /[;"\n\r]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x; }).join(';')).join('\r\n') + '\r\n';
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function zip(archivos) { // [{nombre, texto}] -> Blob (ZIP sin compresión)
  const enc = new TextEncoder(), partes = [], central = []; let off = 0;
  const u16 = n => [n & 255, (n >>> 8) & 255], u32 = n => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
  for (const a of archivos) {
    const nom = enc.encode(a.nombre), dat = enc.encode(a.texto), c = crc32(dat);
    const loc = [...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(c), ...u32(dat.length), ...u32(dat.length), ...u16(nom.length), ...u16(0)];
    partes.push(new Uint8Array(loc), nom, dat);
    central.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(c), ...u32(dat.length), ...u32(dat.length), ...u16(nom.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), nom);
    off += loc.length + nom.length + dat.length;
  }
  const tam = central.reduce((s, x) => s + x.length, 0);
  return new Blob([...partes, ...central, new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(archivos.length), ...u16(archivos.length), ...u32(tam), ...u32(off), ...u16(0)])], { type: 'application/zip' });
}
function bajar(blob, nombre) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nombre; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000); }
const fechaHora = ms => new Date(ms).toLocaleString('es-CL', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'America/Santiago' });
const haceDias = ms => { const d = Math.floor((Date.now() - ms) / 864e5); return d <= 0 ? 'hoy' : d === 1 ? 'ayer' : `hace ${d} días`; };
function tarjetaFichasDrive(r) {
  const f = r.fichasDrive; if (!f) return '';
  const rv = r.reservasDrive || { enviadas: 0, pendientes: 0 }, pend = f.pendientes + rv.pendientes;
  return `<div class="card"><div class="head"><b>RESPALDO SALIDAS en Google Drive</b>${r.configurado ? `<span class="tag">${pend ? plural(pend, 'pendiente', 'pendientes') : 'al día'}</span>` : ''}</div>
    <div class="small">${plural(f.enviadas, 'ficha guardada', 'fichas guardadas')} en PDF · ${plural(rv.enviadas, 'reserva guardada', 'reservas guardadas')} en su planilla del día${f.ultima ? ` · última ficha ${esc(cuando(f.ultima))}` : ''}.</div>
    ${!r.configurado ? '<p class="small muted">Se activan al conectar Google Drive (abajo). Las fichas que ya existen se envían todas en ese momento.</p>' : ''}
    ${r.configurado && (f.error || rv.error) ? `<div class="err">Última falla: ${esc(f.error || rv.error)}</div>` : ''}
    ${r.configurado && pend ? `<div class="row"><button data-a="fichasDrive">Enviar pendientes ahora</button></div><div class="muted small">Cada reserva y ficha nueva se envía sola; las pendientes también se reintentan cada noche. Si son muchas, toca el botón varias veces.</div>` : ''}</div>`;
}
function vRespaldos() {
  const r = S.d.respaldos; if (!r) return cargandoTxt;
  const ok = r.ultimoOk, ult = r.ultimo, c = r.conteo;
  const atrasado = r.configurado && (!ok || Date.now() - ok.en > 8 * 864e5);
  return `<div class="row"><button class="ghost" data-a="ir" data-v="perfil">‹ Volver</button></div><h1>Respaldos</h1>${errBox()}
    <div class="card${atrasado ? '' : ' acento'}"><div class="head"><b>Último respaldo en Google Drive</b>${ok ? `<span class="tag">${esc(haceDias(ok.en))}</span>` : ''}</div>
      ${ok ? `<div class="cifra-r">${esc(fechaHora(ok.en))}</div><div class="muted small">${ok.motivo === 'semanal' ? 'Automático semanal' : 'Hecho a mano' + (ok.por ? ' por ' + esc(ok.por) : '')} · ${plural(Object.values(ok.filas || {}).reduce((a, b) => a + b, 0), 'fila', 'filas')}</div>
        ${ok.url ? `<div class="row"><a class="tag" href="${esc(ok.url)}" target="_blank" rel="noopener">Abrir la planilla en Drive ›</a></div>` : ''}`
      : `<p class="muted">${r.configurado ? 'Aún no hay respaldos. Toca “Respaldar ahora”.' : 'Todavía no hay copia en Drive. Conéctala abajo: toma unos 5 minutos y se hace una sola vez.'}</p>`}
      ${ult && !ult.ok ? `<div class="err">El último intento falló (${esc(fechaHora(ult.en))}): ${esc(ult.error)}</div>` : ''}
      ${atrasado && ok ? '<div class="warn">Pasó más de una semana sin respaldo. Revisa la conexión o toca “Respaldar ahora”.</div>' : ''}
      ${r.configurado ? '<div class="row"><button data-a="respaldoAhora">Respaldar ahora</button></div>' : ''}</div>
    ${tarjetaFichasDrive(r)}
    <div class="stats">${[['reservas', 'reservas'], ['fichas', 'fichas'], ['bajadas', 'bajadas']].map(([k, t]) => `<div class="stat"><b>${c[k]}</b><span class="muted">${t}</span></div>`).join('')}</div>
    <div class="card"><div class="head"><b>Descargar todo ahora</b></div>
      <p class="small muted">Un archivo CSV por tabla, listo para abrir en Excel o Google Sheets. No incluye contraseñas ni claves.</p>
      <div class="row"><button data-a="exportarZip">Descargar todo (ZIP)</button></div>
      <div class="row">${Object.entries(r.tablas).map(([k, t]) => `<button class="ghost" data-a="exportarUna" data-t="${esc(k)}">${esc(t)}</button>`).join('')}</div></div>
    <details class="card" data-k="drive"${abierto('drive', !r.configurado) ? ' open' : ''}><summary><b>Copia semanal a Google Drive</b> <span class="tag">${r.configurado ? 'Conectada' : 'Sin conectar'}</span></summary>
      <p class="small">Con esta conexión, en el Drive de la cuenta de Google que uses:</p>
      <ul class="small"><li>Se crea la carpeta <b>“RESPALDO SALIDAS”</b>.</li>
        <li><b>FICHA DE PASAJERO / año / fecha de la salida</b>: un <b>PDF</b> por cada ficha, con consentimiento y firma.</li>
        <li><b>RESERVAS / año / mes</b>: una planilla por día de salida, con las reservas y los pasajeros ordenados por horario.</li>
        <li><b>ANÁLISIS SALIDAS — Maipo River</b>: todas las reservas y pasajeros, más un resumen con gráficos (día, horario, edad, mes, nacionalidad…).</li>
        <li><b>Respaldos semanales</b>: cada <b>lunes a las 04:00</b>, una copia completa de la base (se guardan las últimas 12).</li></ul>
      <p class="small muted">Usa la cuenta de Google de la empresa (maiporiveradventure@gmail.com). Si ya habías conectado antes, copia el código de nuevo y publícalo como <b>nueva versión</b> de la misma implementación.</p>
      ${!r.clave ? '<div class="row"><button data-a="respaldoEmpezar">Empezar a conectar</button></div>' : `<ol class="small pasos-drive">
        <li>Con la cuenta de Google del negocio abre <a href="https://script.google.com/home/projects/create" target="_blank" rel="noopener">script.google.com → Nuevo proyecto</a>.</li>
        <li>Borra lo que aparece y pega este código. Ya trae tu clave.<div class="row"><button class="ghost" data-a="copiar" data-t="${esc(SCRIPT_DRIVE(r.clave))}">Copiar código</button></div>
          <details><summary class="small">Ver el código (si “Copiar” no funciona, selecciónalo y cópialo a mano)</summary><pre class="small" style="white-space:pre-wrap;max-height:320px;overflow:auto;user-select:all;background:#fff;border:1px solid #c9ccd0;padding:8px">${esc(SCRIPT_DRIVE(r.clave))}</pre></details></li>
        <li>Guarda. Arriba elige la función <b>crearEstructura</b> y toca <b>Ejecutar</b>: autoriza los permisos y se crean las carpetas.</li>
        <li>Toca <b>Implementar → Nueva implementación</b>. Tipo: <b>Aplicación web</b>. Ejecutar como: <b>Yo</b>. Quién tiene acceso: <b>Cualquier usuario</b>. Toca Implementar y autoriza los permisos.</li>
        <li>Copia la <b>URL de la aplicación web</b> (termina en /exec) y pégala aquí:</li></ol>
        <form data-f="respaldoUrl"><label for="rd-url">URL de la aplicación web</label><input id="rd-url" name="url" inputmode="url" autocapitalize="none" placeholder="https://script.google.com/macros/s/…/exec" value="${esc(r.url || '')}">
          <div class="row"><button type="submit">Guardar y probar</button></div></form>`}
    </details>`;
}
// ---- Caudal del río (Inicio de admin y trabajador). Fuente: chilewaterlevels.com (DGA provisorio), leída por el servidor.
const NIVEL = { bajo: 'Bajo', normal: 'Normal', alto: 'Alto', critico: 'Crítico' };
const NIVEL_TXT = { bajo: 'Caudal bajo.', normal: 'Operación normal.', alto: 'Caudal alto: solo guías con experiencia, sin menores.', critico: 'Sobre el límite operacional definido.' };
const FLECHA = { sube: '▲ sube', baja: '▼ baja', estable: '● estable' };
const hace = ms => { const m = Math.max(0, Math.round((Date.now() - ms) / 60e3)); return m < 1 ? 'recién' : m < 60 ? `hace ${m} min` : `hace ${Math.floor(m / 60)} h ${m % 60} min`; };
const horaDe = ms => new Date(ms).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Santiago' });
const m3 = v => v === null || v === undefined ? '–' : (v >= 100 ? Math.round(v) : v.toLocaleString('es-CL', { maximumFractionDigits: 1 }));
function curva(serie) {
  if (!serie || serie.length < 2) return '';
  const xs = serie.map(p => p[0]), ys = serie.map(p => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), lo = Math.min(...ys), hi = Math.max(...ys), r = hi - lo || 1;
  const pts = serie.map(p => `${((p[0] - x0) / (x1 - x0 || 1) * 100).toFixed(2)},${(36 - (p[1] - lo) / r * 32).toFixed(2)}`).join(' ');
  return `<svg class="curva" viewBox="0 0 100 40" preserveAspectRatio="none" role="img" aria-label="Caudal de las últimas 24 horas, entre ${m3(lo)} y ${m3(hi)} m³/s"><polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg>
    <div class="row between muted small" style="margin:0"><span>hace 24 h</span><span>${m3(lo)}–${m3(hi)} m³/s</span><span>ahora</span></div>`;
}
function alertaDGA(e) {
  const a = e && e.alertaDGA, v = e && e.caudal; if (!a || v === null) return '';
  const k = a.roja && v >= a.roja ? 'roja' : a.amarilla && v >= a.amarilla ? 'amarilla' : a.azul && v >= a.azul ? 'azul' : '';
  return k ? `<div class="warn"><b>Alerta ${k} de la DGA</b> en ${esc(e.nombre)} (${m3(v)} m³/s).</div>` : '';
}
function tarjetaCaudal() {
  const c = S.caudal;
  if (!c) return `<div class="card caudal"><div class="tag">Río Maipo · caudal</div><p class="muted" role="status">${S.caudalAt ? 'No se pudo leer el caudal. Reintentamos en unos minutos.' : 'Cargando caudal…'}</p></div>`;
  const f = c.fuente, j = c.jornada, aj = c.ajuste, u = c.umbrales;
  const est = f ? [f.estaciones.ingenio, f.estaciones.manzano] : [];
  const principal = f ? f.estaciones[c.estacionNivel] : null;
  const nv = c.nivel, nvTag = nv ? `<span class="pill nivel-${nv}">${NIVEL[nv]}</span>` : '';
  const medido = principal && principal.medidoEn;
  const susp = j && j.suspendida;
  const adm = admin();
  return `<div class="card caudal${susp ? ' suspendida' : ''}" aria-live="polite">
    <div class="head"><span class="tag">Río Maipo · caudal ahora</span>${nvTag}</div>
    ${susp ? `<div class="susp"><b>Jornada suspendida hoy</b>${j.motivo ? `<div>${esc(j.motivo)}</div>` : ''}<div class="small">Suspendió ${esc(j.por)} a las ${esc(horaDe(j.en))}</div></div>` : ''}
    ${f ? `<div class="estaciones">${est.map(e => `<div><div class="cifra">${m3(e.caudal)}<small> m³/s</small></div>
        <div class="small"><b>${esc(e.nombre)}</b> · ${esc(e.donde)}</div>
        <div class="small ${e.tendencia === 'sube' ? 'sube' : 'muted'}">${e.tendencia ? FLECHA[e.tendencia] : ''}</div></div>`).join('')}</div>
      ${curva(f.estaciones.ingenio.serie)}` : '<p class="muted">La fuente del caudal no responde y no hay lecturas guardadas.</p>'}
    ${aj ? `<div class="info small"><b>Corregido a mano: ${m3(aj.valor)} m³/s</b>${aj.nota ? ' · ' + esc(aj.nota) : ''} · ${esc(aj.por)} ${esc(horaDe(aj.en))}</div>` : ''}
    ${nv ? `<div class="small">${NIVEL_TXT[nv]}</div>` : ''}
    ${adm && !susp && (nv === 'alto' || nv === 'critico') ? `<div class="warn">${nv === 'critico' ? 'El caudal supera el límite que definiste. Revisa el río y decide si suspender.' : 'Caudal alto: revisa quién va en cada balsa.'}</div>` : ''}
    ${f ? alertaDGA(f.estaciones.manzano) : ''}
    ${f && f.clima ? `<div class="small" style="margin-top:6px">San Alfonso: <b>${m3(f.clima.temp)}°</b> · ${esc(f.clima.texto || '')}${f.clima.min !== null ? ` · mín ${m3(f.clima.min)}° máx ${m3(f.clima.max)}°` : ''}</div>` : ''}
    <div class="muted small" style="margin-top:6px">${f && f.viejo ? '<b>Sin conexión con la fuente:</b> última lectura guardada. ' : ''}${medido ? `Medido ${esc(horaDe(medido))} · <span data-hace="${medido}">${hace(medido)}</span> · ` : ''}<a href="${esc(c.web)}" target="_blank" rel="noopener">chilewaterlevels.com</a> (DGA provisorio). Revisa siempre el río.</div>
    ${adm ? `<div class="row">${susp ? `<button class="ok" data-a="jornada" data-on="0">Reanudar la jornada</button>` : `<button class="bad" data-a="jornada" data-on="1">Suspender la jornada</button>`}
        <button class="ghost" data-a="caudalAhora">Actualizar</button></div>
      <details data-k="caudal-ajustes"${abierto('caudal-ajustes', false) ? ' open' : ''}><summary><b>Corregir caudal y umbrales</b></summary>
        <form data-f="caudalAjuste"><div class="grid2"><div><label for="ca-v">Caudal medido hoy (m³/s)</label><input id="ca-v" name="valor" type="number" step="0.1" min="0" inputmode="decimal" value="${aj ? esc(aj.valor) : ''}"></div>
          <div><label for="ca-n">Nota</label><input id="ca-n" name="nota" maxlength="200" value="${aj && aj.nota ? esc(aj.nota) : ''}" placeholder="Ej.: medido en la regla de San Alfonso"></div></div>
          <div class="row"><button type="submit">Guardar corrección</button>${aj ? '<button type="button" class="ghost" data-a="quitarAjuste">Volver al dato de la DGA</button>' : ''}</div></form>
        <form data-f="umbrales"><p class="small muted">Tres niveles según la estación elegida, en m³/s: bajo (menos de «alto»), alto y crítico. Hoy: alto desde 120, crítico sobre 280. El caudal del Maipo cambia mucho con el deshielo.</p>
          <label for="um-e">Estación</label><select id="um-e" name="estacion">${Object.entries({ ingenio: 'El Ingenio (arriba de San Alfonso)', manzano: 'El Manzano (abajo de San José)' }).map(([k, t]) => `<option value="${k}"${c.estacionNivel === k ? ' selected' : ''}>${t}</option>`).join('')}</select>
          <div class="grid2"><div><label for="um-a">Alto: desde</label><input id="um-a" name="alto" type="number" min="0" step="1" inputmode="numeric" required value="${u ? esc(u.alto) : ''}"></div>
          <div><label for="um-c">Crítico: más de</label><input id="um-c" name="critico" type="number" min="0" step="1" inputmode="numeric" required value="${u ? esc(u.critico) : ''}"></div></div>
          <div class="row"><button type="submit">Guardar umbrales</button></div></form>
      </details>` : ''}
  </div>`;
}


// ---- Videos (guía de balsa): venta de los videos de su balsa con su propio link de Mercado Pago
const VEST = { activo: 'Link activo', sin_publicar: 'Sin publicar', sin_videos: 'Sin videos', vencido: 'Link vencido' };
const calcPrecio = (precio, n) => {
  const p = parseInt(String(precio || '').replace(/\D/g, ''), 10);
  if (!(p > 0)) return '<span class="muted">Escribe el precio de cada video.</span>';
  return `${clp(p)} por video${n ? ` · si los ${n} compran, son ${clp(p * n)}` : ''}${p < 3000 ? '<div class="warn">Muy bajo: revisa que sea el precio por video, no el total.</div>' : ''}`;
};
function tarjetaVideo(v) {
  const pub = v.estado === 'activo' || v.estado === 'vencido';
  const pend = v.compras.filter(c => c.estado === 'pendiente');
  return `<div class="card${pend.length ? ' acento' : ''}" id="v-${v.turno_id}"><div class="head"><b>${esc(fdate(v.fecha))} · ${esc(v.horario)}${v.bote ? ' · ' + esc(v.bote) : ''}</b><span class="tag">${VEST[v.estado]}</span></div>
    ${pub ? `<div class="small">${plural(v.cantidad, 'video', 'videos')} · ${clp(v.precio)} por video · enviado a ${plural(v.enviado_a || 0, 'pasajero', 'pasajeros')} de tu balsa</div>
      ${v.estado === 'activo' ? `<div class="small">Vence el ${esc(fechaHoraCorta(v.vence))}</div><div class="row"><a class="tag" href="${esc(v.url)}" target="_blank" rel="noopener">Ver la página de compra ›</a><button class="ghost" data-a="copiar" data-t="${esc(v.url)}">Copiar enlace</button></div>` : ''}
      <h3 style="margin-top:12px">Compras</h3>
      ${v.compras.length ? v.compras.map(c => `<div class="pax"><b>${esc(c.nombre)}</b> <span class="tag">${c.estado === 'pendiente' ? 'por confirmar' : c.estado === 'pagada' ? 'pagada · video enviado' : 'rechazada'}</span>
        <div class="muted small">${esc(c.correo)}${c.operacion ? ' · operación ' + esc(c.operacion) : ''} · ${esc(cuando(c.creada))} · Mercado Pago · a tu cuenta</div>
        ${c.estado === 'pendiente' ? `<div class="row"><button class="ok" data-a="compraVideo" data-id="${c.id}" data-ok="1" data-n="${esc(c.nombre)}">Ya me llegó: enviar video</button><button class="bad" data-a="compraVideo" data-id="${c.id}" data-ok="0" data-n="${esc(c.nombre)}">No me llegó</button></div>` : ''}</div>`).join('') : '<p class="muted small">Todavía nadie compra.</p>'}
      ${v.vendidos ? `<div style="margin-top:8px"><b>Recibido: ${clp(v.recibido)}</b> <span class="muted small">(${plural(v.vendidos, 'venta', 'ventas')})</span></div>` : ''}
      ${!v.drive_url ? '' : `<details><summary class="small">Enlace de Drive</summary><form data-f="video" data-tid="${v.turno_id}"><input name="drive_url" value="${esc(v.drive_url || '')}" inputmode="url"><input type="hidden" name="cantidad" value="${v.cantidad}"><div class="row"><button type="submit" class="ghost">Guardar</button></div></form></details>`}`
    : `<form data-f="video" data-tid="${v.turno_id}">
        <ol class="pasos-video">
          <li><b>Agregar videos.</b> Súbelos a una carpeta de tu Google Drive, compártela como “Cualquier persona con el enlace” y pega el enlace.
            <label for="vd-${v.turno_id}">Enlace de Drive</label><input id="vd-${v.turno_id}" name="drive_url" inputmode="url" autocapitalize="none" placeholder="https://drive.google.com/…" value="${esc(v.drive_url || '')}">
            <label for="vn-${v.turno_id}">Cuántos videos son</label><input id="vn-${v.turno_id}" name="cantidad" type="number" min="0" max="50" inputmode="numeric" value="${v.cantidad || ''}">
            <div class="muted small">${plural(v.cantidad || 0, 'video cargado', 'videos cargados')}</div></li>
          <li><b>Precio por video.</b><label for="vp-${v.turno_id}">Precio (CLP)</label><input id="vp-${v.turno_id}" name="precio" inputmode="numeric" data-calc="${v.pasajeros}" placeholder="15000" value="${v.precio || ''}">
            <div class="small" id="vc-${v.turno_id}">${calcPrecio(v.precio, v.pasajeros)}</div></li>
          <li><b>Generar enlace.</b> Le llega un correo a ${plural(v.pasajeros, 'pasajero', 'pasajeros')} de tu balsa. Vale 15 días.</li>
        </ol>
        <div class="row"><button type="submit" class="ghost">Guardar</button><button type="button" class="ok" data-a="publicarVideo" data-tid="${v.turno_id}"${v.mp_link ? '' : ' disabled'}>${v.mp_link ? 'Generar enlace' : 'Falta Mercado Pago'}</button></div>
      </form>`}
  </div>`;
}
function vVideos() {
  const d = S.d.videos; if (!d) return cargandoTxt;
  return `<h1>Videos</h1>${errBox()}
    <div class="card${d.mp_link ? '' : ' acento'}"><div class="head"><b>Mercado Pago</b><span class="tag">${d.mp_link ? 'Conectada' : 'Falta configurar'}</span></div>
      ${d.mp_link ? `<div class="small" style="word-break:break-all">${esc(d.mp_link)}</div>` : '<p class="small">Sin tu link de pago no puedes publicar videos. Crea un <b>link de pago</b> en tu app de Mercado Pago (Cobrar → Link de pago) y pégalo aquí. Los clientes te pagan directo a ti; la empresa no recibe nada.</p>'}
      <details${d.mp_link ? '' : ' open'}><summary class="small">${d.mp_link ? 'Cambiar link' : 'Pegar link'}</summary><form data-f="mpLink"><label for="mp-l">Link de pago de Mercado Pago</label><input id="mp-l" name="mp_link" inputmode="url" autocapitalize="none" placeholder="https://mpago.la/…" value="${esc(d.mp_link || '')}"><div class="row"><button type="submit">Guardar</button></div></form></details>
      <p class="muted small">Si tu link tiene un monto fijo, debe ser igual al precio por video que pongas.</p></div>
    <div class="stats" style="grid-template-columns:1fr 1fr"><div class="stat"><b>${d.mes.vendidos}</b><span class="muted">videos vendidos este mes</span></div><div class="stat"><b>${clp(d.mes.recibido)}</b><span class="muted">recibido este mes</span></div></div>
    <h2>Mis bajadas con video</h2>
    ${d.bajadas.length ? d.bajadas.map(tarjetaVideo).join('') : '<p class="muted">Cuando cierres una bajada como guía de balsa, aparecerá acá para subir los videos.</p>'}`;
}

// ---- Avisos (centro de avisos: cada uno lleva a su pantalla)
function avisoHtml(a) {
  return `<div class="card tocable ${a.leido ? '' : 'acento'}" data-a="abrirAviso" data-id="${a.id}" data-ruta="${esc(a.ruta || '')}" role="button" tabindex="0">
    <div class="head"><b>${esc(a.titulo)}</b><span class="tag">${esc(cuando(a.creada))}</span></div>
    ${a.cuerpo ? `<div class="muted">${esc(a.cuerpo)}</div>` : ''}${a.ruta ? '<div class="tag" style="margin-top:6px">Tocar para abrir ›</div>' : ''}</div>`;
}
function vAvisos() {
  const l = S.d.avisos ? S.d.avisos.avisos : [];
  return `<h1>Avisos</h1>${l.some(a => !a.leido) ? '<div class="row"><button class="ghost" data-a="leidoTodos">Marcar todo como leído</button></div>' : ''}
    ${l.length ? l.map(avisoHtml).join('') : '<p class="muted">Sin avisos por ahora. Aquí aparece cada solicitud, cada reserva nueva y cada cambio.</p>'}`;
}

// ---- Inicio del admin
function vInicioAdmin() {
  const d = S.d.dia; if (!d) return cargandoTxt;
  const r = d.resumen, av = (S.d.avisos ? S.d.avisos.avisos : []).filter(a => !a.leido).slice(0, 4);
  return `<h1>Hoy · ${esc(fdate(S.hoy))}</h1>${errBox()}${tarjetaCaudal()}${bannerAvisos()}${consejo()}
    <div class="stats"><div class="stat"><b>${r.salidas}</b><span class="muted">${r.salidas === 1 ? 'bajada' : 'bajadas'}</span></div><div class="stat"><b>${r.pasajeros}</b><span class="muted">reservados</span></div><div class="stat"><b>${r.fichas}</b><span class="muted">fichas</span></div></div>
    ${d.reservasNuevas ? `<div class="info"><b>${plural(d.reservasNuevas, 'reserva nueva', 'reservas nuevas')}</b> por confirmar. <a href="#" data-a="ir" data-v="reservas">Ver reservas</a></div>` : ''}
    ${av.length ? `<h2>Sin leer</h2>${av.map(avisoHtml).join('')}<div class="row"><button class="ghost" data-a="ir" data-v="avisos">Ver todos los avisos</button></div>` : ''}
    <h2>Bajadas de hoy</h2>
    ${d.salidas.length ? d.salidas.map(s => { const acp = s.puestos.filter(p => p.turno && ['aceptado', 'cerrado', 'pagado'].includes(p.turno.estado)).length, tot = s.puestos.filter(p => p.turno).length;
      return `<div class="card"><div class="head"><b>${esc(s.horario)} · ${esc(s.tramoEtiqueta || (Object.keys(s.porTramo).length > 1 ? 'Bajada mixta' : 'Tramo por confirmar'))}</b><span class="tag st-${esc(s.estado)}">${esc(s.estado)}</span></div>
        <div>${plural(s.reservadas, 'persona', 'personas')} de ${s.cupo} · ${plural(s.fichas, 'ficha llena', 'fichas llenas')}</div>
        <div class="bar"><i style="width:${Math.min(100, s.reservadas / s.cupo * 100)}%"></i></div>
        <div class="muted small">Equipo: ${tot ? `${acp} de ${tot} confirmaron` : 'sin asignar todavía'}</div>
        <div class="row"><button data-a="armarDia" data-f="${esc(S.hoy)}">Armar esta bajada</button></div></div>`; }).join('') : '<p class="muted">No hay bajadas hoy. Aparecen solas cuando llega una reserva de rafting.</p>'}`;
}

// ---- Armar (admin): pasos claros y un solo botón principal
function selPersonal(s, p) {
  const t = p.turno, otros = new Set(s.puestos.filter(x => x.turno && x.puesto !== p.puesto).map(x => x.turno.trabajador_id));
  const ops = S.equipo.filter(c => c.tipo === 'trabajador' && c.activa && c.funciones.includes(p.funcion));
  const bloqueado = t && ['cerrado', 'pagado'].includes(t.estado);
  return `<select data-c="puesto" data-sid="${s.id}" data-p="${esc(p.puesto)}" aria-label="${esc(FN_C[p.funcion] + ' ' + p.etiqueta)}"${bloqueado ? ' disabled' : ''}><option value="">Sin asignar</option>${ops.map(c =>
    `<option value="${c.id}"${t && t.trabajador_id === c.id ? ' selected' : ''}${otros.has(c.id) ? ' disabled' : ''}>${esc(c.nombre)} (${c.carga})${otros.has(c.id) ? ' · ocupado' : ''}</option>`).join('')}</select>`;
}
function filaFicha(f, s) {
  const tags = [f.menor ? 'MENOR' : '', f.sabe_nadar === false ? 'NO SABE NADAR' : '', conCondicion(f.medico) ? 'MÉDICO' : ''].filter(Boolean).join(' · ');
  return `<div class="pax row between" style="margin:0"><span><b>${esc(f.nombre)}</b> <span class="muted small">${f.edad ?? '?'} años · ${esc(f.idioma || '')}</span>${f.grupo ? ` <span class="tag grupo">${esc(f.grupo)}</span>` : ''}${tags ? ` <span class="tag">${tags}</span>` : ''}${conCondicion(f.medico) ? `<br><span class="muted small">${esc(f.medico)}</span>` : ''}</span>
    <select data-c="bote" data-fid="${f.id}" aria-label="Balsa de ${esc(f.nombre)}"><option value="">Sin balsa</option>${s.botes.map(b => `<option value="${b.id}"${f.bote_id === b.id ? ' selected' : ''}>${esc(b.nombre)} (${b.fichas.length}/${b.capacidad})</option>`).join('')}</select></div>`;
}
// Qué falta para poder avisar al equipo, en tres pasos que se entienden de un vistazo.
function pasos(s) {
  const nec = new Set(s.balsasNecesarias), req = s.puestos.filter(p => p.funcion !== 'guia' || nec.has(p.bote_id));
  const cubiertos = req.filter(p => p.turno).length, sinGuia = req.filter(p => p.funcion === 'guia' && !p.turno);
  const pend = s.puestos.filter(p => p.turno && p.turno.estado === 'borrador').length, enviados = s.puestos.filter(p => p.turno && p.turno.estado !== 'borrador' && p.turno.estado !== 'rechazado').length;
  const acp = s.puestos.filter(p => p.turno && ['aceptado', 'cerrado', 'pagado'].includes(p.turno.estado)).length;
  const p1 = s.fichas === 0 ? { est: 'espera', t: 'Pasajeros en balsas', d: 'Aún no llegan fichas: cada pasajero la llena desde su correo o el QR de la base.' }
    : s.sinBote.length ? { est: 'falta', t: 'Pasajeros en balsas', d: `${plural(s.sinBote.length, 'pasajero sin balsa', 'pasajeros sin balsa')}.` }
    : { est: 'ok', t: 'Pasajeros en balsas', d: `${plural(s.fichas, 'pasajero repartido', 'pasajeros repartidos')}.` };
  const p2 = sinGuia.length ? { est: 'falta', t: 'Equipo', d: `Falta guía en ${sinGuia.map(x => x.etiqueta).join(', ')}.` }
    : cubiertos < req.length ? { est: 'espera', t: 'Equipo', d: `${cubiertos} de ${req.length} puestos cubiertos (faltan ${req.filter(p => !p.turno).map(x => x.etiqueta).join(', ')}).` }
    : { est: 'ok', t: 'Equipo', d: `${cubiertos} de ${req.length} puestos cubiertos.` };
  const p3 = pend ? { est: 'falta', t: 'Avisar al equipo', d: `${plural(pend, 'persona espera', 'personas esperan')} su solicitud.` }
    : enviados ? { est: acp === enviados ? 'ok' : 'espera', t: 'Avisar al equipo', d: `${acp} de ${enviados} ya confirmaron.` }
    : { est: 'espera', t: 'Avisar al equipo', d: 'Aún no se envían solicitudes.' };
  return { lista: [p1, p2, p3], pend, sinGuia: sinGuia.length, faltaEquipo: cubiertos < req.length, sinBote: s.fichas > 0 && s.sinBote.length > 0, nadie: !s.puestos.some(p => p.turno) };
}
const ICONO = { ok: '✓', falta: '!', espera: '…' };
// Recepción: reparte pasajeros en las balsas. El personal y el aviso al equipo los maneja administración.
const telLink = t => t ? ` · <a href="tel:${esc(t)}">${esc(t)}</a>` : '';
function equipoLectura(s) {
  const filas = s.puestos.map(p => `<div class="small" style="margin:4px 0">${esc(FN_C[p.funcion])} · ${esc(p.etiqueta)}: ${p.turno
    ? `<b>${esc(p.turno.nombre)}</b> <span class="tag st-${esc(p.turno.estado)}">${esc(ESTADO[p.turno.estado])}</span>${telLink(p.turno.telefono)}`
    : '<span class="muted">sin asignar</span>'}</div>`).join('');
  return `<details data-k="eqr-${s.id}"${abierto('eqr-' + s.id, true) ? ' open' : ''}><summary><b>Equipo de esta bajada</b></summary>${filas}<div class="muted small">El equipo lo arma administración.</div></details>`;
}
function salidaBalsas(s) {
  const tr = Object.entries(s.porTramo);
  const guiaDe = b => { const p = s.puestos.find(x => x.funcion === 'guia' && x.bote_id === b.id); return p && p.turno ? ` · guía: <b>${esc(p.turno.nombre)}</b>${telLink(p.turno.telefono)}` : ' · <span class="muted">sin guía</span>'; };
  return `<div class="card${s.estado === 'suspendida' ? ' cancelada' : ''}">
    <div class="head"><b>${esc(s.horario)} · ${esc(s.tramoEtiqueta || (tr.length > 1 ? 'Bajada mixta' : 'Tramo por confirmar'))}</b><span class="tag st-${esc(s.estado)}">${esc(s.estado)}</span></div>
    <div><b>${s.reservadas}</b> de ${s.cupo} cupos · ${plural(s.fichas, 'ficha', 'fichas')}${s.sinBote.length ? ` · <b>${plural(s.sinBote.length, 'sin balsa', 'sin balsa')}</b>` : ''}</div>
    <div class="bar"><i style="width:${Math.min(100, s.reservadas / s.cupo * 100)}%"></i></div>
    ${s.alertas.includes('sobrecupo') ? '<div class="warn">Hay más personas reservadas que cupos en esta bajada.</div>' : ''}
    ${s.fichas ? `<div class="row"><button class="${s.sinBote.length ? 'grande' : 'ghost'}" data-a="auto" data-sid="${s.id}">${s.sinBote.length ? 'Repartir pasajeros automáticamente' : 'Repartir de nuevo automáticamente'}</button></div>`
      : '<p class="muted small">Aún no llegan fichas: cada pasajero la llena desde su correo o el QR de la base.</p>'}
    ${equipoLectura(s)}
    ${s.botes.map(b => `<div style="margin:8px 0 2px"><b>${esc(b.nombre)}</b> · ${b.fichas.length} de ${b.capacidad}${guiaDe(b)}</div>${b.fichas.length ? b.fichas.map(f => filaFicha(f, s)).join('') : '<div class="muted small">Nadie asignado todavía.</div>'}`).join('')}
    ${s.sinBote.length ? `<div style="margin:10px 0 2px"><b>Sin balsa (${s.sinBote.length})</b></div>${s.sinBote.map(f => filaFicha(f, s)).join('')}` : ''}
  </div>`;
}
function salidaArmar(s) {
  if (!admin()) return salidaBalsas(s);
  const nec = new Set(s.balsasNecesarias), pa = pasos(s);
  const puesto = p => { const t = p.turno, opc = p.funcion === 'guia' && !nec.has(p.bote_id);
    return `<div class="row between" style="margin:6px 0"><span>${esc(FN_C[p.funcion])} · ${esc(p.etiqueta)}${opc ? ' <span class="muted small">(sin pasajeros: opcional)</span>' : ''}${t ? ` <span class="tag st-${esc(t.estado)}">${esc(ESTADO[t.estado])}</span>` : ''}</span>${selPersonal(s, p)}</div>`; };
  const tr = Object.entries(s.porTramo);
  // Un solo botón principal que cambia según lo que falte.
  let principal = '';
  if (pa.pend) principal = `<button class="ok grande" data-a="publicar" data-sid="${s.id}">Avisar al equipo (${pa.pend})</button>`;
  else if (pa.nadie || pa.faltaEquipo || pa.sinBote) principal = `<button class="grande" data-a="auto" data-sid="${s.id}">${pa.nadie ? 'Armar automáticamente' : 'Completar automáticamente'}</button>`;
  const secundario = pa.pend || (!pa.nadie && !pa.faltaEquipo && !pa.sinBote) ? `<button class="ghost" data-a="auto" data-sid="${s.id}">Repartir de nuevo automáticamente</button>` : '';
  return `<div class="card${s.estado === 'suspendida' ? ' cancelada' : ''}">
    <div class="head"><b>${esc(s.horario)} · ${esc(s.tramoEtiqueta || (tr.length > 1 ? 'Bajada mixta' : 'Tramo por confirmar'))}</b><span class="tag st-${esc(s.estado)}">${esc(s.estado)}</span></div>
    <div><b>${s.reservadas}</b> de ${s.cupo} cupos</div><div class="bar"><i style="width:${Math.min(100, s.reservadas / s.cupo * 100)}%"></i></div>
    ${tr.length ? `<div class="muted small">${tr.map(([k, n]) => n + ' en ' + esc(TRAMOS[k])).join(' · ')}</div>` : ''}
    ${s.publicada_por ? `<div class="muted small">Publicada por ${esc(s.publicada_por)}</div>` : ''}
    ${s.alertas.includes('sobrecupo') ? '<div class="warn">Hay más personas reservadas que cupos en esta bajada.</div>' : ''}
    ${s.alertas.includes('choque_seccion_completa') ? '<div class="warn">La sección completa sale a las 11:00 y ocupa el día, pero hay otra bajada o reserva ese mismo día.</div>' : ''}
    ${s.rechazos.map(r => `<div class="warn"><b>${esc(r.nombre)}</b> rechazó ${esc(FN_L[r.funcion])}${r.motivo_rechazo ? ': “' + esc(r.motivo_rechazo) + '”' : ''}. Elige un reemplazo abajo.</div>`).join('')}
    <ul class="pasos" aria-label="Pasos para armar la bajada">${pa.lista.map(x => `<li class="paso ${x.est}"><span class="ico" aria-hidden="true">${ICONO[x.est]}</span><span><b>${esc(x.t)}</b><span class="muted small">${esc(x.d)}</span></span></li>`).join('')}</ul>
    <div class="row">${principal}${secundario}</div>
    <details data-k="eq-${s.id}"${abierto('eq-' + s.id, pa.faltaEquipo || pa.sinGuia > 0) ? ' open' : ''}><summary><b>Equipo de esta bajada</b></summary>${s.puestos.map(puesto).join('')}</details>
    <details data-k="px-${s.id}"${abierto('px-' + s.id, pa.sinBote) ? ' open' : ''}><summary><b>Pasajeros y balsas</b></summary>
      ${s.botes.map(b => `<div style="margin:8px 0 2px"><b>${esc(b.nombre)}</b> · ${b.fichas.length} de ${b.capacidad}</div>${b.fichas.length ? b.fichas.map(f => filaFicha(f, s)).join('') : '<div class="muted small">Nadie asignado todavía.</div>'}`).join('')}
      ${s.sinBote.length ? `<div style="margin:10px 0 2px"><b>Sin balsa (${s.sinBote.length})</b></div>${s.sinBote.map(f => filaFicha(f, s)).join('')}` : ''}</details>
  </div>`;
}
function vArmar() {
  const d = S.d.dia; if (!d) return cargandoTxt;
  return `<h1>${admin() ? 'Armar bajadas' : 'Balsas del día'}</h1>${admin() ? '' : '<p class="muted small">Reparte a los pasajeros en las balsas. El equipo de cada bajada lo arma administración.</p>'}
    <div class="row"><button class="ghost" data-a="dia" data-n="-1" aria-label="Día anterior">‹</button><input type="date" id="fdia" value="${esc(S.fecha)}" style="flex:1;min-width:140px" data-c="fecha" aria-label="Fecha"><button class="ghost" data-a="dia" data-n="1" aria-label="Día siguiente">›</button><button class="ghost" data-a="dia" data-n="0">Hoy</button></div>
    ${errBox()}
    ${d.salidas.length ? d.salidas.map(salidaArmar).join('') : `<p class="muted">No hay bajadas el ${esc(fdate(S.fecha))}. Aparecen solas cuando llega una reserva de rafting.</p>`}
    ${d.sinSalida.length ? `<div class="card"><div class="head"><b>Fichas sin bajada (${d.sinSalida.length})</b></div><p class="muted small">Llegaron por QR sin reserva. Asígnalas a una bajada de este día.</p>${d.sinSalida.map(f => `<div class="row between" style="margin:4px 0"><span><b>${esc(f.nombre)}</b> <span class="muted small">${f.edad ?? '?'} años${f.salida ? ' · ' + esc(f.salida) : ''}</span></span>
      ${d.salidas.length ? `<select data-c="asig" data-fid="${f.id}" aria-label="Bajada de ${esc(f.nombre)}"><option value="">Asignar a…</option>${d.salidas.map(s => `<option value="${s.id}">${esc(s.horario)}</option>`).join('')}</select>` : ''}</div>`).join('')}</div>` : ''}`;
}

// ---- Reservas (admin)
const PLANES = [
  ['Sección Extrema (San Alfonso – Melocotón, incluye salto al agua) $35.000 CLP p/p', 'Extrema · San Alfonso–Melocotón · $35.000 p/p', 35000],
  ['Sección baja (Melocotón – San José) $35.000 CLP p/p', 'Sección baja · Melocotón–San José · $35.000 p/p', 35000],
  ['Sección completa (San Alfonso – Las Paulonias) $45.000 CLP p/p', 'Sección completa · San Alfonso–Las Paulonias · $45.000 p/p', 45000]];
const linkPago = r => location.origin + '/pago?r=' + r.token;
const POLITICA_ABONO = ['Ninguna reserva se confirma sin el 50%. Si no paga ni avisa a tiempo (2 horas en la web, 24 horas las que cargas tú), se elimina sola y libera el cupo.', 'El abono se devuelve solo si el cliente avisa con 48 horas o más antes de la salida.'];
function abonoCard() {
  const a = S.d.abono; if (!a || !admin()) return '';
  return `<div class="card${a.activo ? '' : ' acento'}"><div class="head"><b>Abono en línea (${a.pct}%)</b><span class="tag">${a.activo ? 'Encendido' : 'Apagado'}</span></div>
    <div class="small">${a.activo ? 'Al reservar en la web, el cliente pasa a pagar el abono en tu Mercado Pago.' : 'La web recibe reservas sin cobrar. Prueba tu link antes de encenderlo.'}</div>
    <div class="small" style="word-break:break-all"><a href="${esc(a.link)}" target="_blank" rel="noopener">${esc(a.link)}</a></div>
    <div class="row"><button${a.activo ? ' class="ghost"' : ''} data-a="abonoOn" data-on="${a.activo ? 0 : 1}">${a.activo ? 'Apagar' : 'Encender'}</button><button class="ghost" data-a="abonoLink">Cambiar link</button></div></div>`;
}
function pagoHtml(r) {
  if (!(r.monto > 0)) return '';
  const on = S.d.abono && S.d.abono.activo; if (!on && !r.abonado && !r.pago_aviso) return '';
  const saldo = Math.max(0, r.monto - r.abonado);
  return `<div style="margin-top:8px">${r.pago_aviso ? `<b>Avisó un pago de ${clp(r.pago_aviso.monto)}</b>${r.pago_aviso.operacion ? ' · operación ' + esc(r.pago_aviso.operacion) : ''}. Revísalo en Mercado Pago.` : r.abonado ? `Pagado <b>${clp(r.abonado)}</b> · ${saldo ? 'saldo ' + clp(saldo) : '✓ total'}` : `Abono pendiente: mínimo ${clp(r.abono_min)}${r.pago_vence ? ' · se elimina ' + esc(cuando(r.pago_vence)) : ''}`}</div>
    <div class="row"><button${r.pago_aviso ? '' : ' class="ghost"'} data-a="pagoReg" data-id="${r.id}">Registrar pago</button>${on && saldo ? `<button class="ghost" data-a="copiar" data-t="${esc(linkPago(r))}">Copiar link de pago</button>` : ''}</div>`;
}
const linkFicha = r => location.origin + '/fichapasajero?r=' + r.token + (r.grupo ? '&grupo=' + encodeURIComponent(r.grupo) : '');
const textoWsp = r => `Hola! Para la bajada del ${fdate(r.fecha)} a las ${r.horario}, cada persona${r.grupo ? ' de ' + r.grupo : ''} debe llenar su ficha de seguridad antes de subir a la balsa (2 minutos): ${linkFicha(r)}`;
function formGrupo() {
  const p = S.nuevaRsv || {};
  return `<form class="card acento" data-f="reservaManual"><h3>Reserva de grupo</h3>
    <div class="grid2"><div><label for="rm-n">Nombre del responsable</label><input id="rm-n" name="nombre" required value="${esc(p.nombre || '')}"></div>
      <div><label for="rm-g">Grupo o empresa (opcional)</label><input id="rm-g" name="grupo" maxlength="80" placeholder="Ej.: Panadería Carlitos" value="${esc(p.grupo || '')}"></div>
      <div><label for="rm-t">Teléfono</label><input id="rm-t" name="telefono" inputmode="tel" placeholder="+56 9…" value="${esc(p.telefono || '')}"></div>
      <div><label for="rm-c">Correo (para enviar el QR)</label><input id="rm-c" name="correo" type="email" value="${esc(p.correo || '')}"></div>
      <div><label for="rm-f">Fecha</label><input id="rm-f" name="fecha" type="date" required min="${S.hoy}" value="${esc(p.fecha || S.hoy)}"></div>
      <div><label for="rm-h">Horario</label><select id="rm-h" name="horario">${['11:00', '14:00', '17:00'].map(h => `<option${p.horario === h ? ' selected' : ''}>${h}</option>`).join('')}</select></div>
      <div><label for="rm-p">Personas</label><input id="rm-p" name="personas" type="number" min="1" max="60" required inputmode="numeric" data-rsv="1" value="${esc(p.personas || '')}"></div>
      <div><label for="rm-pl">Plan</label><select id="rm-pl" name="plan" data-rsv="1">${PLANES.map(([v, t]) => `<option value="${esc(v)}"${p.plan === v ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></div></div>
    <label for="rm-m">Monto total (opcional)</label><input id="rm-m" name="monto" inputmode="numeric" placeholder="Se calcula solo" value="${esc(p.monto || '')}"><div class="muted small" id="rm-calc"></div>
    ${S.d.abono && S.d.abono.activo ? `<label for="rm-a">Abono ya recibido (mínimo 50%)</label><input id="rm-a" name="abonado" inputmode="numeric" placeholder="0 si aún no paga" value="${esc(p.abonado || '')}">` : ''}
    <label for="rm-x">Comentarios</label><input id="rm-x" name="comentarios" maxlength="300" value="${esc(p.comentarios || '')}">
    <div class="row"><button type="submit">Crear reserva</button><button type="button" class="ghost" data-a="grupoCerrar">Cancelar</button></div>
    <div class="muted small">${S.d.abono && S.d.abono.activo ? 'Con el 50% recibido queda confirmada. Sin él, le enviamos el link para pagar y tiene 24 horas.' : 'Queda confirmada, ocupa los cupos de la planilla y le llega al responsable el correo con el link de las fichas.'}</div></form>`;
}
function calcGrupo() {
  const o = document.getElementById('rm-calc'); if (!o) return;
  const n = +document.getElementById('rm-p').value || 0, pl = PLANES.find(x => x[0] === document.getElementById('rm-pl').value);
  o.textContent = n && pl ? `${plural(n, 'persona', 'personas')} × ${clp(pl[2])} = ${clp(n * pl[2])}` : '';
}
function vReservas() {
  const l = S.d.reservas; if (!l) return cargandoTxt;
  const filas = l.filter(r => r.estado !== 'cancelada' && r.estado !== 'completada' && r.fecha.slice(0, 10) >= S.hoy);
  const fichasTot = filas.reduce((a, r) => a + Math.min(r.fichas, r.personas), 0), persTot = filas.reduce((a, r) => a + r.personas, 0);
  return `<h1>Reservas</h1><p class="muted small">Próximas y activas. Las de la web llegan solas; las de teléfono o WhatsApp las cargas aquí.</p>${errBox()}${abonoCard()}
    ${S.grupoForm ? formGrupo() : '<div class="row"><button data-a="grupoAbrir">+ Reserva de grupo</button></div>'}
    ${filas.length ? `<div class="muted small" style="margin:10px 0">${fichasTot} de ${persTot} fichas llenas en las próximas reservas</div>` : ''}
    ${filas.length ? filas.map(r => { const nueva = Date.now() - new Date(r.creada) < 15 * 60e3, pct = Math.min(100, Math.round(r.fichas / r.personas * 100)), faltan = Math.max(0, r.personas - r.fichas);
      const correoOk = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(r.correo || '');
      return `<div class="card${nueva || S.rsvNueva === r.id ? ' acento' : ''}"><div class="head"><b>${esc(r.grupo || r.nombre)}</b><span class="tag st-${esc(r.estado)}">${nueva ? 'NUEVA · ' : ''}${esc(r.estado)}${r.origen === 'manual' ? ' · manual' : ''}</span></div>
      ${r.grupo ? `<div class="small">Responsable: ${esc(r.nombre)}</div>` : ''}
      <div><b>${esc(fdate(r.fecha))}</b> · ${esc(r.horario)} · ${esc(r.tramo)}</div>
      <div class="muted small">${plural(r.personas, 'persona', 'personas')} · ${clp(r.monto)} estimado · <a href="tel:${esc(r.telefono)}">${esc(r.telefono)}</a>${correoOk ? ' · ' + esc(r.correo) : ''}${r.idioma && r.idioma !== 'es' ? ' · habla ' + (r.idioma === 'it' ? 'italiano' : 'inglés') : ''}</div>
      ${pagoHtml(r)}
      <div style="margin-top:8px"><b>${r.fichas} de ${r.personas}</b> fichas llenas${faltan ? ` · faltan ${faltan}` : ' · ✓ completas'}</div>
      <div class="bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="Fichas llenas"><i style="width:${pct}%"></i></div>
      ${r.comentarios ? `<div class="muted small">“${esc(r.comentarios)}”</div>` : ''}
      ${r.qr_enviado_en ? `<div class="muted small">QR enviado ${esc(cuando(r.qr_enviado_en))}</div>` : ''}
      <div class="row">${correoOk ? `<button data-a="enviarQr" data-id="${r.id}"${faltan ? '' : ' class="ghost"'}>${r.qr_enviado_en ? 'Reenviar QR' : 'Enviar QR'}</button>` : ''}
        <a class="tag" href="https://wa.me/${esc(String(r.telefono || '').replace(/\D/g, ''))}?text=${encodeURIComponent(textoWsp(r))}" target="_blank" rel="noopener">WhatsApp ›</a>
        <button class="ghost" data-a="copiar" data-t="${esc(linkFicha(r))}">Copiar link</button></div>
      <div class="row">${r.estado !== 'confirmada' && !(r.pago_vence && S.d.abono && S.d.abono.activo && r.abonado < r.abono_min) ? `<button data-a="rsv" data-id="${r.id}" data-e="confirmada">Confirmar</button>` : ''}
        <button class="ghost" data-a="rsv" data-id="${r.id}" data-e="cancelada" data-n="${esc(r.nombre)}">Cancelar</button></div></div>`; }).join('') : '<p class="muted">No hay reservas próximas.</p>'}`;
}

// ---- Equipo (admin)
function vEquipo() {
  const l = S.equipo, nuevo = S.clave;
  const card = c => `<div class="card" style="${c.activa ? '' : 'opacity:.6'}"><div class="head"><b>${esc(c.nombre)}</b><span>${c.es_maestra ? '<span class="pill">Maestra</span> ' : ''}${c.tipo === 'admin' ? `<span class="pill">${c.verificada ? 'Verificada' : 'Sin verificar'}</span>` : ''}${c.activa ? '' : ' <span class="tag st-cancelada">de baja</span>'}</span></div>
    <div class="muted small">@${esc(c.usuario)}${c.correo ? ' · ' + esc(c.correo) : ''}${c.telefono ? ' · ' + esc(c.telefono) : ''}</div>
    ${c.tipo === 'trabajador' ? `<div class="chips" style="margin-top:8px">${Object.keys(FN).map(f => `<button class="chip" aria-pressed="${c.funciones.includes(f)}" data-a="fn" data-id="${c.id}" data-f="${f}">${esc(FN_C[f])}</button>`).join('')}<button class="chip" aria-pressed="${(c.permisos || []).length > 0}" data-a="recep" data-id="${c.id}" title="Reservas, reparto de balsas y fotos del chofer">Recepcionista</button></div>
      ${(c.permisos || []).length ? '<div class="muted small">Recepción: puede reservar, repartir pasajeros en las balsas y subir las fotos del chofer.</div>' : ''}
      ${c.funciones.length ? `<div class="muted small">${plural(c.mes, 'bajada', 'bajadas')} este mes · ${plural(c.carga, 'acumulada', 'acumuladas')}</div>` : ''}` : ''}
    <div class="row">${c.es_maestra ? '' : `<button class="ghost" data-a="baja" data-id="${c.id}" data-on="${c.activa ? 0 : 1}" data-n="${esc(c.nombre)}">${c.activa ? 'Dar de baja' : 'Reactivar'}</button>`}
      <button class="ghost" data-a="reset" data-id="${c.id}" data-n="${esc(c.nombre)}">Nueva clave</button>
      ${c.tipo === 'admin' && S.cuenta.es_maestra && !c.es_maestra ? `<button class="ghost" data-a="verificar" data-id="${c.id}" data-on="${c.verificada ? 0 : 1}">${c.verificada ? 'Quitar verificación' : 'Verificar'}</button>` : ''}</div></div>`;
  const chipsFn = Object.keys(FN).map(f => `<label class="chip"><input type="checkbox" name="fn" value="${f}"> ${esc(FN_C[f])}</label>`).join('');
  return `<h1>Equipo</h1>${errBox()}
    ${nuevo ? `<div class="card acento"><div class="head"><b>Acceso listo</b></div><p>Entrégale estos datos a <b>${esc(nuevo.nombre)}</b>. La clave se muestra una sola vez.</p>
      <p style="font-size:18px">Usuario: <b>${esc(nuevo.usuario)}</b><br>Clave: <b>${esc(nuevo.clave)}</b></p>${nuevo.correoEnviado ? '<p class="muted small">También se la enviamos por correo.</p>' : ''}
      <div class="row"><button data-a="copiar" data-t="${esc(`Maipo River — entra a ${location.origin}/app\nUsuario: ${nuevo.usuario}\nClave: ${nuevo.clave}`)}">Copiar</button>
      <a class="tag" style="align-self:center" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`Hola ${nuevo.nombre.split(' ')[0]}! Entra a ${location.origin}/app\nUsuario: ${nuevo.usuario}\nClave: ${nuevo.clave}`)}">Enviar por WhatsApp</a>
      <button class="ghost" data-a="cerrarClave">Listo</button></div></div>` : ''}
    <details class="card" data-k="nuevo-miembro"${abierto('nuevo-miembro', false) ? ' open' : ''}><summary><b>Agregar colaborador</b></summary>
      <form data-f="nuevoMiembro"><label for="nm-nombre">Nombre completo</label><input id="nm-nombre" name="nombre" required autocomplete="off">
        <div class="grid2"><div><label for="nm-tel">Teléfono</label><input id="nm-tel" name="telefono" inputmode="tel"></div><div><label for="nm-mail">Correo</label><input id="nm-mail" name="correo" type="email"></div></div>
        ${S.cuenta.es_maestra ? `<label for="nm-tipo">Tipo de cuenta</label><select id="nm-tipo" name="tipo"><option value="trabajador">Trabajador</option><option value="admin">Administración (socio)</option></select>` : ''}
        <label>Funciones que puede cumplir</label><div class="chips">${chipsFn}<label class="chip"><input type="checkbox" name="recep" value="1"> Recepcionista</label></div>
        <div class="muted small">Recepcionista: puede reservar, repartir pasajeros en las balsas y subir las fotos que toma el chofer. No necesita otra función.</div>
        <div class="row"><button type="submit">Crear acceso</button></div></form></details>
    ${pendientesHtml(l.filter(c => c.pendiente))}
    <h2>Trabajadores</h2>${l.filter(c => c.tipo === 'trabajador' && !c.pendiente).map(card).join('') || '<p class="muted">Aún no hay trabajadores. Agrega el primero arriba.</p>'}
    <h2>Administración</h2>${l.filter(c => c.tipo === 'admin').map(card).join('')}`;
}

// Solicitudes de autoregistro: elegir funciones y aprobar, o rechazar.
function pendientesHtml(ps) {
  if (!ps.length) return '';
  return `<h2>Por aprobar (${ps.length})</h2>${ps.map(c => `<div class="card acento"><div class="head"><b>${esc(c.nombre)}</b><span class="tag">se registró ${esc(c.registrada ? cuando(c.registrada) : '')}</span></div>
    <div class="muted small">@${esc(c.usuario)} · ${esc(c.correo || '')} · <a href="tel:${esc(c.telefono || '')}">${esc(c.telefono || '')}</a></div>
    <div class="small" style="margin-top:8px">¿Qué funciones puede cumplir?</div>
    <div class="chips">${Object.keys(FN).map(f => `<button class="chip" aria-pressed="${c.funciones.includes(f)}" data-a="fnPend" data-id="${c.id}" data-f="${f}">${esc(FN_C[f])}</button>`).join('')}</div>
    <div class="row"><button class="ok" data-a="aprobar" data-id="${c.id}" data-n="${esc(c.nombre)}"${c.funciones.length ? '' : ' disabled'}>Aprobar</button>
      <button class="bad" data-a="rechazar" data-id="${c.id}" data-n="${esc(c.nombre)}">Rechazar</button></div>
    ${c.funciones.length ? '' : '<div class="muted small">Elige al menos una función para aprobar.</div>'}</div>`).join('')}`;
}

// ---- Pagos
function selPeriodo() { return `<div class="chips">${['Día', 'Semana', 'Mes'].map(p => `<button class="chip" aria-pressed="${S.periodo === p}" data-a="periodo" data-p="${p}">${p}</button>`).join('')}</div>`; }
function vPagosAdmin() {
  const p = S.d.pagos; if (!p) return cargandoTxt;
  return `<h1>Pagos</h1>${selPeriodo()}<p class="muted small">${esc(fdate(p.desde))} al ${esc(fdate(p.hasta))}. Solo cuentan las bajadas cerradas; lo demás es estimado.</p>${errBox()}
    <div class="stats"><div class="stat"><b>${clp(p.total.porPagar)}</b><span class="muted">por pagar</span></div><div class="stat"><b>${clp(p.total.pagado)}</b><span class="muted">pagado</span></div><div class="stat"><b>${clp(p.total.estimado)}</b><span class="muted">estimado</span></div></div>
    ${p.filas.length ? `<div class="card"><table><tr><th>Persona</th><th>G</th><th>K</th><th>C</th><th>Por pagar</th></tr>${p.filas.map(f => `<tr><td>${esc(f.nombre)}</td><td>${f.guia}</td><td>${f.seguridad}</td><td>${f.conductor}</td><td>${clp(f.porPagar)}</td></tr>`).join('')}</table>
      <p class="muted small">G guía · K kayak de seguridad · C conductor/fotógrafo</p></div>
      ${p.filas.filter(f => f.porPagar > 0).map(f => `<div class="row between"><span><b>${esc(f.nombre)}</b> ${clp(f.porPagar)}</span><button class="ok" data-a="pagar" data-id="${f.id}" data-n="${esc(f.nombre)}" data-m="${f.porPagar}">Marcar pagado</button></div>`).join('')}` : '<p class="muted">Sin bajadas en este período.</p>'}
    ${p.videos && p.videos.length ? `<h2>Ventas de video</h2><div class="card"><table><tr><th>Guía</th><th>Compras</th><th>Cobró</th></tr>${p.videos.map(v => `<tr><td>${esc(v.nombre)}</td><td>${v.compras}</td><td>${clp(v.total)}</td></tr>`).join('')}</table>
      <p class="muted small">Total vendido: ${clp(p.videos.reduce((a, v) => a + v.total, 0))}. Informativo: el precio y el cobro son de cada guía, va directo a su Mercado Pago y no entra en la nómina.</p></div>` : ''}`;
}
function vPagosTrab() {
  const p = S.d.periodo; if (!p) return cargandoTxt;
  const r = p.resumen;
  return `<h1>Mis pagos</h1>${selPeriodo()}
    <div class="stats"><div class="stat"><b>${clp(r.pagar)}</b><span class="muted">a pagar</span></div><div class="stat"><b>${r.cerradas}</b><span class="muted">${r.cerradas === 1 ? 'bajada' : 'bajadas'}</span></div><div class="stat"><b>${clp(r.estimado)}</b><span class="muted">estimado</span></div></div>
    <p class="muted small">${r.porFuncion.guia} guía · ${r.porFuncion.seguridad} kayak · ${r.porFuncion.conductor} apoyo. El estimado no cuenta hasta que cierres la bajada.</p>
    ${p.turnos.length ? p.turnos.filter(t => t.estado !== 'rechazado').map(t => { const cuenta = ['cerrado', 'pagado'].includes(t.estado);
      return `<div class="card" style="${cuenta ? '' : 'opacity:.6'}"><div class="head"><b>${esc(fdate(t.fecha))} · ${esc(t.horario)}</b><b>${cuenta ? '' : '≈ '}${clp(t.tarifa)}</b></div>
        <div class="muted small">${esc(FN_C[t.funcion])} · ${esc(t.tramoEtiqueta || 'tramo por confirmar')} · <span class="st-${esc(t.estado)}">${esc(t.estado)}</span>${cuenta ? '' : ' · no cuenta aún'}</div></div>`; }).join('') : '<p class="muted">Sin bajadas en este período.</p>'}`;
}

// ---- Trabajador: inicio y agenda
const detalleSolicitud = t => `Te piden como <b>${esc(FN_L[t.funcion])}</b> (${esc(t.etiqueta)}) · ${esc(t.tramoEtiqueta || 'tramo por confirmar')}. Te pagan <b>${clp(t.tarifa)}</b>.`;
function solicitudHero(t) {
  return `<div class="hero" role="group" aria-label="Solicitud de bajada"><div class="tag">Solicitud de bajada</div><div class="grande-txt">${esc(fdate(t.fecha))} · ${esc(t.horario)}</div><p>${detalleSolicitud(t)}</p>
    <div class="row"><button class="ok grande" data-a="resp" data-id="${t.id}" data-r="aceptar">Aceptar</button><button class="bad" data-a="resp" data-id="${t.id}" data-r="rechazar">No puedo</button></div></div>`;
}
function tarjetaTurno(t) {
  return `<div class="card"><div class="head"><b>${esc(fdate(t.fecha))} · ${esc(t.horario)}</b><span class="tag st-${esc(t.estado)}">${esc(t.estado === 'asignado' ? 'esperando tu respuesta' : t.estado === 'aceptado' ? 'confirmada' : t.estado)}</span></div>
    <div>${esc(FN[t.funcion])} · ${esc(t.etiqueta)}</div><div class="muted small">${esc(t.tramoEtiqueta || 'Tramo por confirmar')} · ${clp(t.tarifa)}</div>
    <div class="row">${t.estado === 'asignado' ? `<button class="ok" data-a="resp" data-id="${t.id}" data-r="aceptar">Aceptar</button><button class="bad" data-a="resp" data-id="${t.id}" data-r="rechazar">No puedo</button>`
      : `<button data-a="ir" data-v="turno:${t.id}">${esc(VER[t.funcion])}</button>`}</div></div>`;
}
function vInicioTrab() {
  const t = S.d.turnos; if (!t) return cargandoTxt;
  const pend = t.turnos.filter(x => x.estado === 'asignado' && x.fecha >= S.hoy), hoy = t.turnos.filter(x => x.fecha === S.hoy && x.estado !== 'asignado' && x.estado !== 'rechazado');
  const porCerrar = t.turnos.filter(x => x.estado === 'aceptado' && x.fecha < S.hoy);
  const prox = t.turnos.find(x => ['aceptado'].includes(x.estado) && x.fecha > S.hoy);
  const p = S.d.periodo ? S.d.periodo.resumen : { pagar: 0, cerradas: 0, porFuncion: { guia: 0, seguridad: 0, conductor: 0 } };
  // Lo urgente primero: las solicitudes por responder, y recién después los avisos de configuración y los consejos.
  return `<h1>Hola, ${esc(S.cuenta.nombre.split(' ')[0])}</h1>${errBox()}
    ${pend.map(solicitudHero).join('')}
    ${tarjetaCaudal()}
    ${porCerrar.length ? `<h2>Por cerrar</h2><div class="warn">${porCerrar.length === 1 ? 'Esta bajada ya pasó y' : 'Estas bajadas ya pasaron y'} no la${porCerrar.length === 1 ? '' : 's'} has cerrado: mientras no la${porCerrar.length === 1 ? '' : 's'} cierres no cuenta${porCerrar.length === 1 ? '' : 'n'} para tu pago.</div>${porCerrar.map(tarjetaTurno).join('')}` : ''}
    ${bannerAvisos()}${consejo()}
    <h2>Hoy · ${esc(fdate(S.hoy))}</h2>
    ${hoy.length ? hoy.map(tarjetaTurno).join('') : '<p class="muted">No tienes bajadas hoy.</p>'}
    ${prox ? `<h2>Tu próxima bajada</h2>${tarjetaTurno(prox)}` : ''}
    <h2>Mi período</h2>${selPeriodo()}
    <div class="stats" style="grid-template-columns:1fr 1fr"><div class="stat"><b>${p.cerradas}</b><span class="muted">${p.cerradas === 1 ? 'bajada cerrada' : 'bajadas cerradas'} · ${p.porFuncion.guia} guía · ${p.porFuncion.seguridad} kayak · ${p.porFuncion.conductor} apoyo</span></div><div class="stat"><b>${clp(p.pagar)}</b><span class="muted">a pagar</span></div></div>`;
}
function vAgenda() {
  const t = S.d.turnos; if (!t) return cargandoTxt;
  const vig = t.turnos.filter(x => x.estado !== 'rechazado');
  const por = {}; vig.forEach(x => (por[x.fecha] ||= []).push(x));
  return `<h1>Agenda</h1><p class="muted small">Tus próximos 30 días.</p>${Object.keys(por).length ? Object.keys(por).sort().map(f => `<h2>${esc(fdate(f))}</h2>${por[f].map(tarjetaTurno).join('')}`).join('') : '<p class="muted">No tienes bajadas asignadas. Cuando el administrador te asigne una, te llega la solicitud.</p>'}`;
}

// ---- Turno (cambia según la función)
const CHECK = {
  guia: ['Chalecos y cascos según talla', 'Charla de seguridad (ES + EN)', 'Check-in de mis pasajeros con consentimiento firmado', 'Kayak de seguridad en posición'],
  seguridad: ['Kayak, pala y casco revisados', 'Cuerda de rescate y silbato', 'Briefing con los guías de balsa', 'Posición acordada en cada rápido'],
  conductor: ['Combustible y revisión de la van', 'Balsas y remos cargados en el trailer', 'Retiro de pasajeros en la base', 'Cámara con batería y tarjeta libres', 'Traslado de vuelta desde el take-out']
};
const marcas = id => { try { return JSON.parse(store.get('mra_ck_' + id) || '[]'); } catch { return []; } };
const chipsPax = f => [f.menor ? 'MENOR' : '', conCondicion(f.medico) ? 'MÉDICO' : '', f.sabe_nadar === false ? 'NO SABE NADAR' : '', f.visitas > 1 ? f.visitas + 'ª VEZ' : '', f.presente === false ? 'NO LLEGÓ' : ''].filter(Boolean).join(' · ');
function vTurno() {
  const d = S.d.turno; if (!d) return cargandoTxt;
  const t = d.turno, ck = marcas(t.id), listo = t.estado === 'aceptado', cerrado = ['cerrado', 'pagado'].includes(t.estado);
  const cab = `<div class="row"><button class="ghost" data-a="ir" data-v="inicio">‹ Volver</button></div>
    <h1>${esc(t.horario)} · ${esc(t.etiqueta)}</h1><div class="muted">${esc(fdate(t.fecha))} · ${esc(t.tramoEtiqueta || 'Tramo por confirmar')} · ${esc(t.funcionNombre)} · <b>${clp(t.tarifa)}</b></div>${errBox()}`;
  if (t.estado === 'asignado') return cab + solicitudHero({ ...t, etiqueta: t.etiqueta });
  if (t.estado === 'rechazado') return cab + '<div class="info">Rechazaste esta bajada. El administrador ya fue avisado.</div>';
  if (d.datosOcultos) return cab + bloqueAlbum(t) + `<div class="card acento"><b>Bajada cerrada</b><div>${plural(t.pax_finales ?? 0, 'pasajero', 'pasajeros')} · ${clp(t.tarifa)} ${t.estado === 'pagado' ? '· pagado' : 'a pagar'}</div></div><div class="info small">Por privacidad, los datos de los pasajeros ya no están disponibles para una bajada cerrada hace varios días.</div>`;
  const equipo = `<h2>Equipo de la bajada</h2><div class="muted">${d.equipo.map(e => `${esc(e.nombre)} — ${esc(FN_C[e.funcion])} ${esc(e.etiqueta)}`).join('<br>') || 'Aún sin equipo confirmado.'}</div>`;
  const checklist = `<h2>Checklist</h2><div class="card">${CHECK[t.funcion].map((x, i) => `<label style="display:flex;gap:10px;align-items:center;margin:6px 0;text-transform:none;letter-spacing:0;font:500 15px Barlow"><input type="checkbox" data-c="ck" data-id="${t.id}" data-i="${i}" style="min-height:auto;width:22px;height:22px"${ck.includes(i) ? ' checked' : ''}${cerrado ? ' disabled' : ''}> ${esc(x)}</label>`).join('')}</div>`;
  let cuerpo = '';
  if (t.funcion === 'guia') {
    const ps = d.pasajeros || [], pres = ps.filter(f => f.presente).length;
    cuerpo = `<h2>Mis pasajeros · llegaron ${pres} de ${ps.length}</h2>${ps.length ? ps.map(f => `<details class="pax" data-k="pax-${f.id}"${abierto('pax-' + f.id, false) ? ' open' : ''}><summary><input type="checkbox" data-c="checkin" data-fid="${f.id}" style="min-height:auto;width:24px;height:24px;margin-right:8px"${f.presente ? ' checked' : ''}${cerrado ? ' disabled' : ''} aria-label="Llegó ${esc(f.nombre)}"><span><b>${esc(f.nombre)}</b>${f.grupo ? ` <span class="tag grupo">${esc(f.grupo)}</span>` : ''} <span class="muted small">${f.edad ?? '?'} años · ${esc(f.idioma || '')}</span><br><span class="tag">${chipsPax(f) || 'sin condiciones médicas'}</span></span></summary>
      <div class="small" style="padding:4px 0 8px 32px"><div><b>Emergencia:</b> ${esc(f.emergencia_nombre || '-')}</div><div><b>Médico:</b> ${esc(f.medico || '-')}</div>${f.menor && f.apoderado ? `<div><b>Apoderado:</b> ${esc(f.apoderado.nombre)} — ${esc(f.apoderado.rut)}</div>` : ''}<div><b>Contacto:</b> <a href="tel:${esc(f.telefono)}">${esc(f.telefono)}</a></div><div class="muted">${f.visitas > 1 ? f.visitas + 'ª bajada con nosotros · ya conoce la charla' : 'Primera vez · reforzar la charla'} · consentimiento firmado</div></div></details>`).join('')
      : '<p class="muted">El administrador aún no distribuye los pasajeros de esta bajada.</p>'}`;
  } else if (t.funcion === 'seguridad') {
    cuerpo = `<h2>Balsas que cubro</h2>${(d.botes || []).length ? d.botes.map(b => `<div class="card"><div class="head"><b>${esc(b.nombre)}</b><span class="tag">${b.guia ? 'Guía ' + esc(b.guia) : 'sin guía'}</span></div>
      <div>${b.pax ? plural(b.pax, 'pasajero', 'pasajeros') : 'Sin distribuir todavía'} · ${b.medicos ? plural(b.medicos, 'condición médica', 'condiciones médicas') : 'sin condiciones médicas'} · ${b.menores ? plural(b.menores, 'menor a bordo', 'menores a bordo') : 'sin menores'}</div></div>`).join('') : '<p class="muted">Sin distribuir todavía · el administrador aún no reparte esta bajada.</p>'}`;
  } else {
    const m = d.manifiesto || [];
    cuerpo = `<h2>Manifiesto de traslado · ${m.length}</h2>${m.length ? m.map(f => `<div class="pax"><b>${esc(f.nombre)}</b>${f.grupo ? ` <span class="tag grupo">${esc(f.grupo)}</span>` : ''} <span class="tag">${esc(f.bote || 'sin balsa')} · ${esc(f.idioma || '')}${f.menor ? ' · MENOR' : ''}${f.sabe_nadar === false ? ' · NO SABE NADAR' : ''}</span>${f.medico ? `<div class="muted small">${esc(f.medico)}</div>` : ''}</div>`).join('') : '<p class="muted">Aún no hay fichas para esta bajada.</p>'}`;
  }
  let cierre = '';
  if (cerrado) cierre = `<div class="card acento"><b>Bajada cerrada</b><div>${plural(t.pax_finales ?? 0, 'pasajero', 'pasajeros')} · ${clp(t.tarifa)} ${t.estado === 'pagado' ? '· pagado' : 'a pagar'}</div></div>`;
  else if (listo) {
    const pres = (d.pasajeros || []).filter(f => f.presente).length, def = t.funcion === 'guia' ? (pres || (d.pasajeros || []).length) : (t.funcion === 'seguridad' ? d.totalPax : (d.manifiesto || []).length);
    cierre = `<h2>Cerrar ${t.funcion === 'conductor' ? 'traslado' : 'bajada'}</h2><form class="card" data-f="cerrar" data-id="${t.id}"><label for="c-pax">${t.funcion === 'guia' ? '¿Cuántos bajaron en tu balsa?' : t.funcion === 'seguridad' ? '¿Cuántos bajaron en la bajada completa?' : '¿Cuántos pasajeros trasladaste?'}</label>
      <input id="c-pax" name="pax" type="number" min="0" max="60" value="${def ?? 0}" inputmode="numeric" required><label for="c-inc">Incidentes (opcional)</label><textarea id="c-inc" name="incidentes" maxlength="1000" placeholder="Sin novedades"></textarea>
      <div class="row"><button class="ok grande" type="submit">Cerrar y sumar al pago</button></div></form>`;
  }
  return cab + checklist + cuerpo + (t.funcion === 'conductor' && cerrado ? bloqueAlbum(t) : '') + equipo + cierre + (t.funcion === 'conductor' && !cerrado ? bloqueAlbum(t) : '');
}

// ---- Fotos de regalo. El conductor/fotógrafo sube y envía; guía y kayak solo ven el estado.
function estadoAlbum(a) {
  if (!a || !a.total) return 'Sin fotos todavía · las sube el conductor/fotógrafo';
  return `${plural(a.total, 'foto subida', 'fotos subidas')} por el conductor/fotógrafo · ${a.enviado ? 'enviadas a los pasajeros' : 'aún sin enviar'}`;
}
function bloqueAlbum(t) {
  if (t.funcion !== 'conductor') { const a = S.d.turno && S.d.turno.album; return `<h2>Fotos de regalo</h2><div class="muted small">${esc(estadoAlbum(a))}</div>`; }
  const a = S.d.album; if (!a) return '';
  const sub = S.subida, enviado = !!a.enviado_en;
  const motivo = !a.total ? 'Sube al menos una foto.' : !a.destinatarios ? 'Ningún pasajero de esta salida dejó su correo.' : '';
  return `<h2 id="album">Fotos de regalo</h2>
    <div class="card${S.pedirFotos && !a.total ? ' acento' : ''}">
      ${S.pedirFotos && !a.total ? '<div><b>¿Subes las fotos del día?</b> Son gratis para los pasajeros.</div>' : ''}
      <div class="head"><b>${plural(a.total, 'foto cargada', 'fotos cargadas')}</b><span class="tag">máx. ${a.max}</span></div>
      ${sub ? `<div id="subida" role="status"><div class="small"><span id="subida-txt">Subiendo ${sub.hechas + 1} de ${sub.total}…</span></div><div class="bar"><i id="subida-bar" style="width:${sub.pct}%"></i></div></div>` : ''}
      ${a.fotos.length ? `<div class="miniaturas">${a.fotos.map(f => `<div class="mini"><img src="${esc(f.url)}" alt="" loading="lazy">${sub ? '' : `<button class="x" data-a="borrarFoto" data-id="${f.id}" aria-label="Quitar foto">×</button>`}</div>`).join('')}</div>` : ''}
      <input type="file" id="fotos-in" data-tid="${t.id}" accept="image/*" multiple hidden>
      <div class="row"><button class="${a.total ? 'ghost' : 'grande'}" data-a="elegirFotos"${sub || a.borrado ? ' disabled' : ''}>${a.total ? 'Agregar más fotos' : 'Subir fotos del día'}</button>${S.pedirFotos && !a.total ? '<button class="ghost" data-a="fotosLuego">Más tarde</button>' : ''}</div>
      ${enviado ? `<div class="info small" style="margin-top:10px"><b>✓ Enviadas a ${plural(a.enviado_a, 'pasajero', 'pasajeros')}</b> · ${esc(fechaHoraCorta(a.enviado_en))}<br>Disponibles hasta el ${esc(fechaHoraCorta(a.vence))}<br>Si agregas fotos, aparecen en el mismo enlace.
          <div class="row"><a class="tag" href="${esc(a.url)}" target="_blank" rel="noopener">Ver el álbum ›</a><button class="ghost" data-a="copiar" data-t="${esc(a.url)}">Copiar enlace</button></div></div>`
      : `<div class="correo-prev"><div class="muted small">Vista previa del correo · Para: ${plural(a.destinatarios, 'pasajero', 'pasajeros')} de esta salida (cada uno lo recibe por separado)</div>
          <div><b>Asunto:</b> ${esc(a.correo.asunto)}</div>${a.correo.lineas.map(l => `<p>${esc(l)}</p>`).join('')}</div>
        <div class="row"><button class="ok grande" data-a="enviarAlbum" data-tid="${t.id}"${motivo || sub ? ' disabled' : ''}>Confirmar y enviar${a.destinatarios ? ' a ' + plural(a.destinatarios, 'pasajero', 'pasajeros') : ''}</button></div>
        ${motivo ? `<div class="muted small">${esc(motivo)}</div>` : '<div class="muted small">Sin marca de agua. Descarga disponible 30 días.</div>'}`}
    </div>`;
}
const fechaHoraCorta = v => v ? new Date(v).toLocaleString('es-CL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'America/Santiago' }) : '';
// Reduce la foto en el teléfono (lado mayor 1600 px, JPG) para subir rápido con poca señal y no llenar el almacenamiento.
async function reducirFoto(file) {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height)), w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
    const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(bmp, 0, 0, w, h); bmp.close && bmp.close();
    const b = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82)); if (b) return b;
  } catch {}
  return file; // si el navegador no puede leerla, se intenta subir tal cual (el servidor revisa tipo y tamaño)
}
function subirUna(tid, blob, onPct) {
  return new Promise((ok, ko) => {
    const x = new XMLHttpRequest();
    const ref = refAlbum(tid); x.open('POST', '/api/fotos?' + (ref.bajada ? 'bajada=' + encodeURIComponent(ref.bajada) : 'turno=' + encodeURIComponent(tid)));
    x.setRequestHeader('Authorization', 'Bearer ' + S.token); x.setRequestHeader('Content-Type', 'application/octet-stream');
    x.upload.onprogress = e => { if (e.lengthComputable) onPct(e.loaded / e.total); };
    x.onload = () => { let j = {}; try { j = JSON.parse(x.responseText); } catch {} x.status === 200 ? ok(j) : ko(Object.assign(new Error(j.error || 'No se pudo subir la foto.'), { estado: x.status })); };
    x.onerror = () => ko(Object.assign(new Error('Sin conexión: la foto no se subió.'), { sinRed: true }));
    x.send(blob);
  });
}
async function subirFotos(tid, files) {
  files = [...files].filter(f => f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic)$/i.test(f.name));
  if (!files.length) return;
  S.subida = { hechas: 0, total: files.length, pct: 0 }; S.pedirFotos = false; S.error = ''; render();
  const fallas = [];
  for (const f of files) {
    const marca = () => { const b = $('#subida-bar'), tx = $('#subida-txt'); if (b) b.style.width = S.subida.pct + '%'; if (tx) tx.textContent = `Subiendo ${Math.min(S.subida.hechas + 1, S.subida.total)} de ${S.subida.total}…`; };
    try {
      const blob = await reducirFoto(f);
      await subirUna(tid, blob, p => { S.subida.pct = Math.round((S.subida.hechas + p) / S.subida.total * 100); marca(); });
    } catch (e) { fallas.push(e.message); if (e.estado === 409 || e.estado === 503) break; }
    S.subida.hechas++; S.subida.pct = Math.round(S.subida.hechas / S.subida.total * 100); marca();
  }
  S.subida = null;
  try { S.d.album = await get('album', refAlbum(tid)); } catch {}
  if (fallas.length) S.error = `${plural(fallas.length, 'foto no se subió', 'fotos no se subieron')}: ${[...new Set(fallas)].join(' ')}`;
  else aviso('Fotos subidas', `${plural(files.length, 'foto lista', 'fotos listas')}. Revisa la vista previa y envíalas.`);
  render();
}

// ---- Fichas: registro completo de pasajeros (recepción y administración), con búsqueda y filtro por fecha
const siNo = v => v === true ? 'Sí' : v === false ? 'No' : '—';
function fichaCompleta(f) {
  const ap = f.apoderado && (f.apoderado.nombre || f.apoderado.rut) ? `${esc(f.apoderado.nombre || '')}${f.apoderado.rut ? ' · ' + esc(f.apoderado.rut) : ''}` : '';
  const med = conCondicion(f.medico);
  const dato = (k, v) => v ? `<div class="row between" style="margin:2px 0;flex-wrap:nowrap"><span class="muted small">${k}</span><span style="text-align:right">${v}</span></div>` : '';
  return `<div class="card${med || f.menor || f.sabe_nadar === false ? ' acento' : ''}"><div class="head"><b>${esc(f.nombre)}</b><span class="tag">N° ${f.id}</span></div>
    <div><b>${f.fecha ? esc(fdate(f.fecha)) : 'Salida por confirmar'}</b>${f.horario ? ' · ' + esc(f.horario) : ''}${f.balsa ? ' · ' + esc(f.balsa) : ''}</div>
    <div class="small">${f.titular ? 'Reserva de ' + esc(f.titular) : f.salida ? 'QR: ' + esc(f.salida) : 'QR de la base'}${f.grupo ? ` · <span class="tag grupo">${esc(f.grupo)}</span>` : ''}</div>
    ${[f.menor ? 'MENOR' : '', f.sabe_nadar === false ? 'NO SABE NADAR' : '', med ? 'CONDICIÓN MÉDICA' : ''].filter(Boolean).map(t => `<span class="tag">${t}</span> `).join('')}
    <details data-k="fi-${f.id}"${abierto('fi-' + f.id, false) ? ' open' : ''}><summary class="small">Ver ficha completa</summary>
      ${dato('RUT o pasaporte', esc(f.documento || ''))}${dato('Nacimiento', f.nacimiento ? `${esc(fdate(f.nacimiento))} · ${f.edad ?? '?'} años` : '')}
      ${dato('Teléfono', f.telefono ? `<a href="tel:${esc(f.telefono)}">${esc(f.telefono)}</a>` : '')}${dato('Correo', esc(f.correo || ''))}
      ${dato('Nacionalidad', esc(f.nacionalidad || ''))}${dato('Idioma en el río', esc(f.idioma || ''))}
      ${dato('Peso', f.peso ? esc(String(+f.peso)) + ' kg' : '')}${dato('Embarque', f.embarque === 'melocoton' ? 'El Melocotón' : f.embarque === 'san_alfonso' ? 'San Alfonso' : '')}
      ${Array.isArray(f.contactos) && f.contactos.length ? f.contactos.map((c, i) => dato('Urgencia ' + (i + 1), `${esc(c.nombre || '')}${c.parentesco ? ' (' + esc(c.parentesco) + ')' : ''}${c.telefono ? ` · <a href="tel:${esc(c.telefono)}">${esc(c.telefono)}</a>` : ''}`)).join('') : dato('Contacto de emergencia', esc(f.emergencia_nombre || ''))}
      ${f.salud ? dato('Salud', esc(f.medico || 'ninguna')) + dato('Experiencia en rafting', siNo(f.salud.experiencia && f.salud.experiencia.v) + (f.salud.experiencia && f.salud.experiencia.d ? ' · ' + esc(f.salud.experiencia.d) : ''))
        + dato('Seguro', siNo(f.salud.seguro && f.salud.seguro.v) + (f.salud.seguro && f.salud.seguro.d ? ' · ' + esc(f.salud.seguro.d) : '')) : dato('Condiciones médicas', esc(f.medico || 'ninguna'))}
      ${dato('Apoderado', ap)}${dato('Sabe nadar', siNo(f.sabe_nadar))}${dato('Uso de imagen', siNo(f.uso_imagen))}
      ${dato('Acompañantes', esc(f.acompanantes || ''))}${dato('Firma', esc(f.firma || ''))}
      ${dato('Registrada', esc(fechaHoraCorta(f.creada)))}
      <div class="row"><button class="ghost" data-a="fichaPdf" data-id="${f.id}">Ver ficha firmada (PDF)</button></div></details></div>`;
}
function vFichas() {
  const l = S.d.fichas; if (!l) return cargandoTxt;
  const filtro = S.fichasFiltro || 'proximas', txt = (S.fichasBusca || '').toLowerCase().trim();
  const norm = x => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const fil = l.filter(f => (filtro === 'todas' || (filtro === 'hoy' ? f.fecha === S.hoy : !f.fecha || f.fecha >= S.hoy))
    && (!txt || [f.nombre, f.documento, f.grupo, f.titular, f.telefono, f.correo].some(x => norm(x).includes(norm(txt)))));
  return `<h1>Fichas de pasajeros</h1><p class="muted small">Registro completo de cada pasajero: datos, contacto de emergencia, salud y consentimiento.</p>${errBox()}
    <div class="chips">${[['hoy', 'Hoy'], ['proximas', 'Próximas'], ['todas', 'Todas']].map(([k, t]) => `<button class="chip" aria-pressed="${filtro === k}" data-a="fichasFiltro" data-k="${k}">${t}</button>`).join('')}</div>
    <input type="search" data-c="fichasBusca" placeholder="Buscar por nombre, RUT, grupo, teléfono…" value="${esc(S.fichasBusca || '')}" aria-label="Buscar ficha">
    <div class="muted small" style="margin:8px 0">${plural(fil.length, 'ficha', 'fichas')}</div>
    ${fil.length ? fil.map(fichaCompleta).join('') : '<p class="muted">No hay fichas con ese filtro.</p>'}`;
}
// ---- Equipo para la recepción: directorio de contacto (solo lectura)
function vEquipoLectura() {
  const l = S.equipo; if (!l || !l.length) return cargandoTxt;
  const card = c => `<div class="card"><div class="head"><b>${esc(c.nombre)}</b><span class="tag">${c.tipo === 'admin' ? 'Administración' : [...c.funciones.map(f => FN_C[f]), ...((c.permisos || []).length ? ['Recepción'] : [])].join(' · ')}</span></div>
    <div class="small">${c.telefono ? `<a href="tel:${esc(c.telefono)}">${esc(c.telefono)}</a>` : '<span class="muted">sin teléfono</span>'}${c.correo ? ' · ' + esc(c.correo) : ''}</div>
    ${c.telefono ? `<div class="row"><a class="tag" href="https://wa.me/${esc(String(c.telefono).replace(/\D/g, ''))}" target="_blank" rel="noopener">WhatsApp ›</a></div>` : ''}</div>`;
  const trab = l.filter(c => c.tipo === 'trabajador');
  return `<h1>Equipo de trabajo</h1><p class="muted small">Contactos del equipo. Las altas y los cambios los hace administración.</p>${errBox()}
    ${Object.keys(FN).map(f => { const g = trab.filter(c => c.funciones.includes(f)); return g.length ? `<h2>${esc(FN[f])} (${g.length})</h2>${g.map(card).join('')}` : ''; }).join('')}
    ${trab.some(c => !c.funciones.length) ? `<h2>Recepción</h2>${trab.filter(c => !c.funciones.length).map(card).join('')}` : ''}
    <h2>Administración</h2>${l.filter(c => c.tipo === 'admin').map(card).join('')}`;
}

// ---- Fotos (recepción): el chofer entrega las fotos y aquí se suben a la salida y se envían de regalo a los pasajeros
function vFotos() {
  const d = S.d.fotos; if (!d) return cargandoTxt;
  return `<h1>Fotos del descenso</h1><p class="muted small">Elige la salida y sube las fotos que tomó el chofer. A cada pasajero le llega su enlace de regalo.</p>
    <div class="row"><button class="ghost" data-a="dia" data-n="-1" aria-label="Día anterior">‹</button><input type="date" id="fdia" value="${esc(S.fecha)}" style="flex:1;min-width:140px" data-c="fecha" aria-label="Fecha"><button class="ghost" data-a="dia" data-n="1" aria-label="Día siguiente">›</button><button class="ghost" data-a="dia" data-n="0">Hoy</button></div>
    ${errBox()}
    ${d.salidas.length ? d.salidas.map(s => `<div class="card tocable" data-a="ir" data-v="fotos:${s.id}" role="button" tabindex="0">
      <div class="head"><b>${esc(s.horario)} · ${esc(s.tramo || 'Tramo por confirmar')}</b><span class="tag">${s.album.enviado ? 'Enviadas' : s.album.total ? 'Sin enviar' : 'Sin fotos'}</span></div>
      <div class="small">${plural(s.reservadas, 'pasajero', 'pasajeros')}${s.chofer ? ' · chofer: ' + esc(s.chofer) : ''}</div>
      <div class="muted small">${s.album.total ? plural(s.album.total, 'foto subida', 'fotos subidas') : 'Sin fotos todavía'}${s.album.enviado ? ' · enviadas a ' + plural(s.album.enviado_a || 0, 'pasajero', 'pasajeros') : ''}</div>
      <div class="row"><span class="tag">${s.album.total ? 'Ver y enviar ›' : 'Subir fotos ›'}</span></div></div>`).join('')
    : `<p class="muted">No hay bajadas el ${esc(fdate(S.fecha))}.</p>`}`;
}
function vFotoSalida() {
  const bid = S.vista.slice(6), s = S.d.fotos && S.d.fotos.salidas.find(x => String(x.id) === bid);
  if (!S.d.album) return cargandoTxt;
  return `<div class="row"><button class="ghost" data-a="ir" data-v="fotos">‹ Volver</button></div>
    <h1>${s ? esc(fdate(S.d.fotos.fecha)) + ' · ' + esc(s.horario) : 'Fotos de la salida'}</h1>
    ${s ? `<div class="muted small">${esc(s.tramo || 'Tramo por confirmar')} · ${plural(s.reservadas, 'pasajero', 'pasajeros')}${s.chofer ? ' · chofer: ' + esc(s.chofer) : ''}</div>` : ''}${errBox()}
    ${bloqueAlbum({ id: 'b' + bid, funcion: 'conductor' })}`;
}

// ---- Perfil
function tarjetaAvisosPerfil() {
  const p = S.push;
  if (p === 'desconocido') return '';
  if (p === 'activo') return `<div class="card"><h3>Avisos en este teléfono</h3><p><b class="st-aceptado">Activados ✓</b> Te llegan aunque la app esté cerrada.</p><div class="row"><button data-a="probarAvisos">Probar avisos</button><button class="ghost" data-a="desactivarAvisos">Desactivar</button></div></div>`;
  if (p === 'pendiente') return `<div class="card"><h3>Avisos en este teléfono</h3><p>Aún no están activados: no te enteras de nada si no tienes la app abierta.</p><div class="row"><button class="grande" data-a="activarAvisos">Activar avisos</button></div></div>`;
  return `<div class="card">${bannerAvisos() || '<h3>Avisos en este teléfono</h3><p class="muted">Este navegador no permite avisos. Usa la app desde Chrome (Android) o instálala en el iPhone.</p>'}</div>`;
}
function vPerfil() {
  const c = S.cuenta;
  return `<h1>${esc(c.nombre)}</h1><div class="muted">@${esc(c.usuario)} · ${admin() ? 'Administración' + (c.es_maestra ? ' · cuenta maestra' : c.verificada ? ' · verificada' : ' · sin verificar') : 'Trabajador'}</div>${errBox()}
    ${admin() && !c.verificada ? '<div class="warn">Tu cuenta admin no está verificada: no puedes publicar bajadas. La cuenta maestra debe verificarte en Equipo.</div>' : ''}
    ${tarjetaAvisosPerfil()}
    ${admin() ? '<div class="card tocable" data-a="ir" data-v="respaldos" role="button" tabindex="0"><div class="head"><b>Respaldos y exportar datos</b><span class="tag">Abrir ›</span></div><div class="muted small">Descarga todas las tablas en CSV y conecta la copia semanal a Google Drive.</div></div>' : ''}
    <form class="card" data-f="perfil"><h3>Mis datos</h3>
      ${!admin() ? `<label>Funciones que puedo cumplir</label><div class="chips">${Object.keys(FN).map(f => `<label class="chip"><input type="checkbox" name="fn" value="${f}"${(c.funciones || []).includes(f) ? ' checked' : ''}> ${esc(FN_C[f])}</label>`).join('')}</div>` : ''}
      <div class="grid2"><div><label for="p-tel">Teléfono</label><input id="p-tel" name="telefono" value="${esc(c.telefono || '')}" inputmode="tel"></div><div><label for="p-mail">Correo</label><input id="p-mail" name="correo" type="email" value="${esc(c.correo || '')}"></div></div>
      <label for="p-pw">Contraseña nueva (opcional, mínimo 8)</label><input id="p-pw" name="password" type="password" autocomplete="new-password" minlength="8">
      <div class="row"><button type="submit">Guardar</button></div></form>
    <div class="row"><button class="ghost" data-a="salir">Cerrar sesión</button>${admin() ? '<a class="tag" href="/admin">Panel clásico</a>' : ''}</div>
    ${instalada() ? '' : '<p class="muted small">Para instalar: en el celular abre el menú del navegador y elige “Agregar a pantalla de inicio”.</p>'}`;
}

// ------------------------------------------------------------------ pantallas de acceso
function vLogin() {
  return `<div class="center"><img class="logo" src="/app/icon-192.png" alt="Maipo River Adventure"><h1 style="text-align:center">Equipo</h1><p class="muted" style="text-align:center">Ingresa con el usuario y la contraseña que te entregó el administrador.</p>
    ${errBox()}<form data-f="login"><label for="l-u">Usuario</label><input id="l-u" name="usuario" autocomplete="username" autocapitalize="none" required><label for="l-p">Contraseña</label><input id="l-p" name="password" type="password" autocomplete="current-password" required>
    <div class="row"><button type="submit" style="width:100%">Entrar</button></div></form>
    <div class="row" style="justify-content:center"><button class="ghost" data-a="olvide">¿Olvidaste tu contraseña?</button></div>
    <div class="info small" style="margin-top:18px;text-align:center">¿Trabajas con nosotros y aún no tienes cuenta?<div class="row" style="justify-content:center"><button class="ghost" data-a="registrarme">Crear mi cuenta</button></div></div></div>`;
}
function vRegistro() {
  if (S.registro === 'listo') return `<div class="center"><img class="logo" src="/app/icon-192.png" alt="Maipo River Adventure"><h1 style="text-align:center">¡Registro enviado!</h1>
    <p>Tu usuario es <b>${esc(S.regUsuario)}</b>. Te enviamos un correo a <b>${esc(S.regCorreo)}</b>.</p>
    <p>Tu cuenta queda <b>pendiente</b> hasta que un administrador la apruebe. Te avisaremos por correo cuando puedas entrar.</p>
    <div class="row"><button class="ghost" data-a="volverLogin" style="width:100%">Volver a entrar</button></div></div>`;
  return `<div class="center"><img class="logo" src="/app/icon-192.png" alt="Maipo River Adventure"><h1 style="text-align:center">Crear mi cuenta</h1>
    <p class="muted" style="text-align:center">Para guías, kayak de seguridad y conductores. Un administrador aprobará tu cuenta.</p>
    ${errBox()}<form data-f="registro">
      <label for="rg-n">Nombre y apellido</label><input id="rg-n" name="nombre" autocomplete="name" required>
      <div class="grid2"><div><label for="rg-t">Teléfono</label><input id="rg-t" name="telefono" inputmode="tel" autocomplete="tel" placeholder="+56 9…" required></div>
        <div><label for="rg-c">Correo</label><input id="rg-c" name="correo" type="email" autocomplete="email" required></div></div>
      <label for="rg-u">Usuario (para entrar)</label><input id="rg-u" name="usuario" autocapitalize="none" autocomplete="username" pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,29}" placeholder="ej.: nico.aravena" required>
      <div class="grid2"><div><label for="rg-p">Contraseña (mín. 8)</label><input id="rg-p" name="password" type="password" minlength="8" autocomplete="new-password" required></div>
        <div><label for="rg-p2">Repítela</label><input id="rg-p2" name="password2" type="password" minlength="8" autocomplete="new-password" required></div></div>
      <label>¿Qué funciones puedes cumplir? (opcional)</label><div class="chips">${Object.keys(FN).map(f => `<label class="chip"><input type="checkbox" name="fn" value="${f}"> ${esc(FN_C[f])}</label>`).join('')}</div>
      <div class="row"><button type="submit" style="width:100%">Enviar registro</button></div></form>
    <div class="row" style="justify-content:center"><button class="ghost" data-a="volverLogin">Ya tengo cuenta</button></div></div>`;
}
// Recuperar contraseña: pedir el enlace por correo, y crear la nueva al abrir el enlace (/app/#clave:TOKEN).
function vRecuperar() {
  if (S.recuperar === 'enviado') return `<div class="center"><img class="logo" src="/app/icon-192.png" alt="Maipo River Adventure"><h1 style="text-align:center">Revisa tu correo</h1>
    <p>${esc(S.recMsg || '')}</p><p class="muted small">El enlace vale 1 hora. Si no tienes correo registrado, pídele al administrador una clave nueva desde Equipo.</p>
    <div class="row"><button class="ghost" data-a="volverLogin" style="width:100%">Volver a entrar</button></div></div>`;
  if (S.recuperar && S.recuperar.startsWith('tk:')) return `<div class="center"><img class="logo" src="/app/icon-192.png" alt="Maipo River Adventure"><h1 style="text-align:center">Contraseña nueva</h1>
    ${errBox()}<form data-f="restablecer"><label for="r-p">Contraseña nueva (mínimo 8)</label><input id="r-p" name="password" type="password" minlength="8" autocomplete="new-password" required>
    <label for="r-p2">Repítela</label><input id="r-p2" name="password2" type="password" minlength="8" autocomplete="new-password" required>
    <div class="row"><button type="submit" style="width:100%">Guardar y entrar</button></div></form>
    <div class="row" style="justify-content:center"><button class="ghost" data-a="volverLogin">Cancelar</button></div></div>`;
  return `<div class="center"><img class="logo" src="/app/icon-192.png" alt="Maipo River Adventure"><h1 style="text-align:center">¿Olvidaste tu contraseña?</h1>
    <p class="muted" style="text-align:center">Escribe tu usuario o tu correo y te enviamos un enlace para crear una nueva.</p>
    ${errBox()}<form data-f="recuperar"><label for="r-d">Usuario o correo</label><input id="r-d" name="dato" autocomplete="username" autocapitalize="none" required>
    <div class="row"><button type="submit" style="width:100%">Enviar enlace</button></div></form>
    <div class="row" style="justify-content:center"><button class="ghost" data-a="volverLogin">Volver</button></div></div>`;
}
function vInstalar() {
  return `<div class="center"><img class="logo" src="/app/icon-192.png" alt="Maipo River Adventure"><h1 style="text-align:center">Primera instalación</h1>
    <p>Esta es la primera vez que se abre el sistema. <b>La primera cuenta queda como cuenta maestra</b>: es la única que verifica a los otros socios y no se puede transferir sin confirmación.</p>${errBox()}
    <form data-f="instalar"><label for="i-c">Clave del panel de reservas</label><input id="i-c" name="clave" type="password" required autocomplete="off"><div class="muted small">La misma que usas en maiporiveradventure.cl/admin. Así solo el dueño puede instalar.</div>
    <label for="i-n">Nombre completo</label><input id="i-n" name="nombre" required autocomplete="name"><label for="i-m">Correo</label><input id="i-m" name="correo" type="email" required autocomplete="email">
    <label for="i-p">Contraseña (mínimo 8)</label><input id="i-p" name="password" type="password" minlength="8" required autocomplete="new-password">
    <div class="row"><button type="submit" style="width:100%">Crear cuenta maestra</button></div></form></div>`;
}

// ------------------------------------------------------------------ render y navegación
// La pantalla se redibuja entera cuando llega un cambio en vivo. Para no perder lo que la persona está haciendo:
//  · los desplegables recuerdan si los abrió o cerró (por su data-k), y solo usan el valor por defecto si nunca los tocó;
//  · lo que escribió en un campo (por ejemplo "Incidentes") se vuelve a poner tras redibujar.
S.abiertos = new Map();
const abierto = (k, porDefecto) => S.abiertos.has(k) ? S.abiertos.get(k) : !!porDefecto;
document.addEventListener('toggle', e => { const k = e.target.dataset && e.target.dataset.k; if (k) S.abiertos.set(k, e.target.open); }, true);
function valoresEscritos() {
  const o = {};
  document.querySelectorAll('#vista input[id], #vista textarea[id]').forEach(el => {
    if (['checkbox', 'radio', 'password', 'file'].includes(el.type)) return;
    if (el.value !== el.defaultValue) o[el.id] = el.value;
  });
  return o;
}
function restaurarValores(o) { for (const [id, v] of Object.entries(o)) { const el = document.getElementById(id); if (el && el.value === el.defaultValue) el.value = v; } }

function render() {
  const raiz = $('#raiz');
  if (S.cargando && S.token && !S.cuenta) { raiz.innerHTML = '<div class="center"><p class="muted" style="text-align:center" role="status">Cargando…</p></div>'; return; }
  if (!S.token || !S.cuenta) { raiz.innerHTML = S.registro ? vRegistro() : S.recuperar ? vRecuperar() : S.instalado ? vLogin() : vInstalar(); return; }
  const v = S.vista;
  let cuerpo;
  if (v === 'perfil') cuerpo = vPerfil();
  else if (v === 'avisos') cuerpo = vAvisos();
  else if (v.startsWith('turno:')) cuerpo = vTurno();
  else if (v.startsWith('fotos:')) cuerpo = vFotoSalida();
  else if (admin()) cuerpo = ({ inicio: vInicioAdmin, armar: vArmar, reservas: vReservas, equipo: vEquipo, pagos: vPagosAdmin, respaldos: vRespaldos })[v]();
  else cuerpo = (({ inicio: vInicioTrab, agenda: vAgenda, pagos: vPagosTrab, videos: vVideos, reservas: vReservas, armar: vArmar, fotos: vFotos, fichas: vFichas, equipo: vEquipoLectura })[v] || vInicioTrab)();
  const y = window.scrollY, escritos = S.vistaPintada === v ? valoresEscritos() : {}; // solo si sigue en la misma pantalla
  raiz.innerHTML = cabecera() + `<main id="vista">${cuerpo}</main>` + menu();
  restaurarValores(escritos); S.vistaPintada = v;
  window.scrollTo(0, y);
  document.title = (S.avisos > 0 ? `(${S.avisos}) ` : '') + 'Maipo River — Equipo';
  ponerBadge(S.avisos);
}
function ir(v) {
  if (v === 'inicio' && soloOficina()) v = inicioRecep();
  if (((v === 'reservas' || v === 'fichas') && !permiso('reservas')) || (v === 'armar' && !permiso('balsas')) || ((v === 'fotos' || v.startsWith('fotos:')) && !permiso('fotos')) || (v === 'equipo' && !admin() && !recepcion())) v = soloOficina() ? inicioRecep() : 'inicio';
  S.vista = v; S.error = ''; if ((v === 'armar' || v === 'fotos') && !S.fecha) S.fecha = S.hoy;
  S.d = { ...S.d, dia: v === 'armar' ? null : S.d.dia };
  window.scrollTo(0, 0); render(); refrescar(true);
}
// Cada aviso lleva a su pantalla: turno:<id> · armar:<fecha> · reservas · pagos · agenda · avisos · inicio
const SOLO_ADMIN = new Set([]), SOLO_TRAB = new Set(['agenda']);
function irRuta(r) {
  if (!r || !S.cuenta) return;
  const [k, arg] = r.split(':');
  if (k === 'armar') { if (!permiso('balsas')) return ir('inicio'); S.fecha = /^\d{4}-\d{2}-\d{2}$/.test(arg) ? arg : S.hoy; return ir('armar'); }
  if (k === 'turno') return /^\d+$/.test(arg || '') ? ir('turno:' + arg) : ir('inicio');
  if (SOLO_ADMIN.has(k) && !admin()) return ir('inicio');
  if (SOLO_TRAB.has(k) && admin()) return ir('inicio');
  if (k === 'respaldos') return admin() ? ir('respaldos') : ir('inicio');
  if (k === 'videos') return admin() ? ir('inicio') : ir('videos');
  if (['inicio', 'reservas', 'equipo', 'pagos', 'agenda', 'avisos', 'fotos', 'fichas'].includes(k)) return ir(k);
  ir('inicio');
}

// ------------------------------------------------------------------ eventos
const A = {
  ir: el => ir(el.dataset.v),
  armarDia: el => { S.fecha = el.dataset.f; ir('armar'); },
  fichasFiltro: el => { S.fichasFiltro = el.dataset.k; render(); },
  // La ficha firmada en PDF (la misma del Drive). Se pide con la sesión y se abre como archivo.
  fichaPdf: async el => {
    el.disabled = true; const txt = el.textContent; el.textContent = 'Preparando PDF…';
    try {
      const r = await fetch('/api/ficha?pdf=' + encodeURIComponent(el.dataset.id), { headers: { Authorization: 'Bearer ' + S.token } });
      if (!r.ok) throw new Error(r.status === 401 ? 'No tienes permiso para ver fichas.' : 'No se pudo generar el PDF.');
      const u = URL.createObjectURL(await r.blob()), a = document.createElement('a');
      a.href = u; a.download = `Ficha ${el.dataset.id}.pdf`; a.target = '_blank'; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(u), 60000);
    } catch (e) { aviso(e.message); }
    finally { el.disabled = false; el.textContent = txt; }
  },
  dia: el => { const n = +el.dataset.n; S.fecha = n === 0 ? S.hoy : sumaDias(S.fecha, n); S.d.dia = null; S.d.fotos = null; render(); refrescar(true); },
  periodo: el => { S.periodo = el.dataset.p; refrescar(true); },
  salir: async () => { await desvincularPush(); cerrarSesion(); },
  copiar: async el => {
    try { await navigator.clipboard.writeText(el.dataset.t); aviso('Copiado'); return; } catch {}
    // Respaldo para navegadores que bloquean el portapapeles moderno (vistas integradas, http, permisos).
    const t = document.createElement('textarea'); t.value = el.dataset.t; t.setAttribute('readonly', ''); t.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    document.body.appendChild(t); t.select(); let ok = false; try { ok = document.execCommand('copy'); } catch {} t.remove();
    ok ? aviso('Copiado') : aviso('No se pudo copiar', 'Selecciona el texto a mano.');
  },
  abrirAviso: async el => {
    const ruta = el.dataset.ruta;
    try { await post('leido', { id: +el.dataset.id }); } catch {}
    if (ruta) irRuta(ruta); else refrescar(true);
  },
  olvide: () => { S.recuperar = 'pedir'; S.error = ''; render(); },
  registrarme: () => { S.registro = 'form'; S.error = ''; render(); window.scrollTo(0, 0); },
  volverLogin: () => { S.recuperar = ''; S.registro = ''; S.error = ''; history.replaceState(null, '', location.pathname); render(); },
  leidoTodos: () => ejecutar(() => post('leido', { todos: true })),
  publicarVideo: async el => {
    const f = el.closest('form'), d = Object.fromEntries(new FormData(f)), tid = +el.dataset.tid;
    S.d.videos = await post('video_guardar', { turno_id: tid, drive_url: d.drive_url, cantidad: d.cantidad || 0, precio: d.precio });
    const v = S.d.videos.bajadas.find(x => x.turno_id === tid);
    if (v.bloqueo) { S.error = v.bloqueo + '.'; render(); return; }
    if (!(await dialogo({ titulo: `¿Generar el enlace y avisar a ${plural(v.pasajeros, 'pasajero', 'pasajeros')}?`, texto: `${plural(v.cantidad, 'video', 'videos')} a ${clp(v.precio)} cada uno. Después no se puede cambiar el precio.`, si: 'Generar enlace', no: 'Volver' }))) { render(); return; }
    const r = await post('video_publicar', { turno_id: tid }); S.d.videos = r;
    aviso('Enlace generado', `${plural(r.enviados, 'correo enviado', 'correos enviados')} a tu balsa. Vale 15 días.`); render();
  },
  compraVideo: async el => {
    const okp = el.dataset.ok === '1';
    if (!(await dialogo({ titulo: okp ? `¿Te llegó el pago de ${el.dataset.n}?` : `¿Rechazar el pago de ${el.dataset.n}?`, texto: okp ? 'Revísalo en tu Mercado Pago. Al confirmar le enviamos el enlace de los videos por correo.' : 'Se marca como no pagado y no se le envía el video.', si: okp ? 'Sí, enviar video' : 'Rechazar', no: 'Volver' }))) return;
    S.d.videos = await post('video_compra', { compra_id: +el.dataset.id, pagada: okp }); aviso(okp ? 'Video enviado' : 'Pago rechazado'); render();
  },
  fnPend: async el => {
    const c = S.equipo.find(x => x.id === +el.dataset.id), f = el.dataset.f;
    const nuevas = c.funciones.includes(f) ? c.funciones.filter(x => x !== f) : [...c.funciones, f];
    if (!nuevas.length) { c.funciones = []; render(); return; } // en una solicitud se puede dejar sin funciones hasta aprobar
    await ejecutar(() => post('equipo_editar', { id: c.id, funciones: nuevas }));
  },
  aprobar: async el => {
    const c = S.equipo.find(x => x.id === +el.dataset.id);
    await ejecutar(() => post('equipo_aprobar', { id: c.id, aprobar: true, funciones: c.funciones }), `${el.dataset.n} ya puede entrar`);
  },
  rechazar: async el => {
    if (!(await dialogo({ titulo: `¿Rechazar a ${el.dataset.n}?`, texto: 'Se borra la solicitud. Si fue un error, puede registrarse de nuevo.', si: 'Rechazar', no: 'Volver' }))) return;
    await ejecutar(() => post('equipo_aprobar', { id: +el.dataset.id, aprobar: false }), 'Solicitud rechazada');
  },
  elegirFotos: () => { const i = $('#fotos-in'); if (i) i.click(); },
  fotosLuego: () => { S.pedirFotos = false; render(); },
  borrarFoto: async el => {
    if (!(await dialogo({ titulo: '¿Quitar esta foto?', si: 'Quitar', no: 'Volver' }))) return;
    S.d.album = await post('album_borrar', { ...refAlbumPost(S.albumTid), foto_id: +el.dataset.id }); render();
  },
  enviarAlbum: async el => {
    const a = S.d.album;
    if (!(await dialogo({ titulo: `¿Enviar las fotos a ${plural(a.destinatarios, 'pasajero', 'pasajeros')}?`, texto: 'Cada pasajero de la salida recibe el correo con el enlace. Se envía una sola vez.', si: 'Enviar', no: 'Volver' }))) return;
    const r = await post('album_enviar', refAlbumPost(el.dataset.tid));
    S.d.album = r.album; aviso('Fotos enviadas', `${plural(r.enviados, 'correo enviado', 'correos enviados')} de ${r.destinatarios}.`); render();
  },
  exportarZip: async () => {
    const r = await get('exportar'), dia = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
    bajar(zip(Object.entries(r.tablas).map(([k, t]) => ({ nombre: `${k}.csv`, texto: aCSV(t) }))), `maipo-river-respaldo-${dia}.zip`); aviso('Descarga lista');
  },
  exportarUna: async el => {
    const r = await get('exportar'), t = r.tablas[el.dataset.t], dia = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
    bajar(new Blob([aCSV(t)], { type: 'text/csv;charset=utf-8' }), `${el.dataset.t}-${dia}.csv`);
  },
  fichasDrive: async () => {
    const r = await post('fichas_drive'); S.d.respaldos = r;
    aviso(r.enviadas ? `${plural(r.enviadas, 'ficha enviada', 'fichas enviadas')} al Drive` : 'No se envió ninguna ficha', r.pendientes ? `Quedan ${r.pendientes}.` : (r.error || 'Todo al día.')); render();
  },
  respaldoEmpezar: async () => { S.d.respaldos = await post('respaldo_config', { url: '' }); render(); },
  respaldoAhora: async () => {
    try { S.d.respaldos = await post('respaldo_ahora'); aviso('Respaldo guardado en tu Drive'); }
    catch (e) { S.error = errorTxt(e); S.d.respaldos = await get('respaldos'); }
    render();
  },
  caudalAhora: async () => { await cargarCaudal(true); render(); },
  jornada: async el => {
    const on = el.dataset.on === '1';
    if (on) {
      const motivo = await dialogo({ titulo: '¿Suspender la jornada de hoy?', texto: 'Le avisamos al instante a todo el equipo. Puedes reanudarla después.', campo: 'Motivo (se muestra al equipo)', si: 'Suspender', no: 'Volver' });
      if (motivo === false || motivo === null) return;
      S.caudal = await post('jornada', { suspender: true, motivo: typeof motivo === 'string' ? motivo : '' }); aviso('Jornada suspendida', 'El equipo ya fue avisado.');
    } else {
      if (!(await dialogo({ titulo: '¿Reanudar la jornada?', texto: 'Le avisamos al equipo que se vuelve a operar hoy.', si: 'Reanudar', no: 'Volver' }))) return;
      S.caudal = await post('jornada', { suspender: false }); aviso('Jornada reanudada');
    }
    S.caudalAt = Date.now(); render();
  },
  quitarAjuste: async () => { S.caudal = await post('caudal_config', { ajuste: null }); S.caudalAt = Date.now(); aviso('Se usa de nuevo el dato de la DGA'); render(); },
  cerrarClave: () => { S.clave = null; render(); },
  cerrarTip: () => { store.set('mra_tip_' + (admin() ? 'a' : 't'), '1'); render(); },
  ahoraNo: () => { store.set('mra_push_no', String(Date.now())); render(); },
  activarAvisos: () => activarAvisos(),
  desactivarAvisos: () => desactivarAvisos(),
  probarAvisos: async () => {
    try { await post('push_probar'); aviso('Aviso de prueba enviado', 'Debería llegarte en unos segundos.'); }
    catch (e) { S.error = errorTxt(e); render(); }
  },
  auto: async el => {
    const r = await ejecutar(() => post('autodistribuir', { bajada_id: +el.dataset.sid }));
    if (r && !admin()) aviso('Listo', `${plural(r.distribuidos, 'pasajero repartido', 'pasajeros repartidos')}${r.sobran ? ' · ' + plural(r.sobran, 'pasajero no cabe', 'pasajeros no caben') : ''}`);
    else if (r) aviso('Listo', `${plural(r.distribuidos, 'pasajero repartido', 'pasajeros repartidos')} · ${plural(r.asignados, 'puesto cubierto', 'puestos cubiertos')}${r.sinPersonal.length ? ' · falta: ' + r.sinPersonal.join(', ') : ''}${r.sobran ? ' · ' + plural(r.sobran, 'pasajero no cabe', 'pasajeros no caben') : ''}`);
  },
  publicar: async el => {
    const id = +el.dataset.sid;
    try {
      await post('publicar', { bajada_id: id }); aviso('Solicitudes enviadas', 'Cada persona ya recibió su aviso.'); await refrescar(true);
    } catch (e) {
      if (e.datos && e.datos.requiereConfirmar) {
        const si = await dialogo({ titulo: 'Antes de avisar al equipo', texto: 'Hay cosas por revisar. ¿Avisar igual?', lista: e.datos.avisos, si: 'Avisar igual', no: 'Volver' });
        if (si) await ejecutar(() => post('publicar', { bajada_id: id, forzar: true }), 'Solicitudes enviadas');
      } else { S.error = errorTxt(e); render(); }
    }
  },
  resp: async el => {
    const rechazar = el.dataset.r === 'rechazar';
    let motivo = '';
    if (rechazar) { motivo = await dialogo({ titulo: '¿No puedes esta bajada?', texto: 'Le avisamos al administrador para que busque un reemplazo.', campo: 'Motivo (opcional)', si: 'Enviar', no: 'Volver' }); if (motivo === null) return; }
    await ejecutar(() => post('responder', { turno_id: +el.dataset.id, respuesta: el.dataset.r, motivo }), rechazar ? 'Le avisamos al administrador' : 'Bajada aceptada');
  },
  grupoAbrir: () => { S.grupoForm = true; S.nuevaRsv = null; render(); calcGrupo(); const n = $('#rm-n'); if (n) n.focus(); },
  grupoCerrar: () => { S.grupoForm = false; S.nuevaRsv = null; render(); },
  enviarQr: async el => {
    const r = S.d.reservas.find(x => x.id === +el.dataset.id);
    if (!(await dialogo({ titulo: `¿Enviar el QR a ${r.correo}?`, texto: `Le llega a ${r.nombre} el QR y el link de las fichas para compartir con su grupo.`, si: 'Enviar', no: 'Volver' }))) return;
    await post('reserva_qr', { id: r.id }); aviso('QR enviado', r.correo); S.d.reservas = (await leer('/api/reservas')).reservas; render();
  },
  abonoOn: async el => {
    const on = el.dataset.on === '1';
    if (!(await dialogo(on ? { titulo: '¿Encender el cobro del abono?', texto: 'Antes, abre tu link y confirma que muestra tu cuenta y deja escribir el monto. Así va a funcionar:', lista: POLITICA_ABONO, si: 'Encender', no: 'Volver' }
      : { titulo: '¿Apagar el cobro del abono?', texto: 'La web vuelve a recibir reservas sin pago. Los abonos ya registrados se conservan.', si: 'Apagar', no: 'Volver' }))) return;
    await ejecutar(() => pedir('POST', '/api/reservas', { accion: 'abono_config', activo: on }), on ? 'Abono encendido' : 'Abono apagado');
  },
  abonoLink: async () => {
    const u = await dialogo({ titulo: 'Cambiar link de Mercado Pago', texto: 'Usa "Tu link", el que deja que el cliente escriba el monto.', campo: 'Nuevo link', si: 'Guardar', no: 'Volver' });
    if (u && u.trim()) await ejecutar(() => pedir('POST', '/api/reservas', { accion: 'abono_config', link: u.trim() }), 'Link guardado');
  },
  pagoReg: async el => {
    const r = S.d.reservas.find(x => x.id === +el.dataset.id), av = r.pago_aviso;
    const v = await dialogo({ titulo: `Pago de ${r.nombre}`, texto: `Escribe el total recibido hasta ahora, según tu Mercado Pago. Total ${clp(r.monto)}, mínimo ${clp(r.abono_min)}${r.abonado ? ', ya registrado ' + clp(r.abonado) : ''}${av ? '. El cliente avisó ' + clp(av.monto) : ''}. ${r.estado === 'nueva' ? 'Si cubre el mínimo, la reserva se confirma y le llega el correo.' : ''}`, campo: 'Total recibido ($)', si: 'Registrar', no: 'Volver' });
    if (v === null) return;
    const n = v.replace(/\D/g, ''); if (!n) { aviso('Escribe un monto'); return; }
    await ejecutar(() => pedir('PATCH', '/api/reservas', { id: r.id, abonado: +n }), 'Pago registrado');
  },
  rsv: async el => {
    if (el.dataset.e === 'cancelada' && !(await dialogo({ titulo: `¿Cancelar la reserva de ${el.dataset.n}?`, texto: 'Se liberan sus cupos en la planilla.', si: 'Cancelar reserva', no: 'Volver' }))) return;
    await ejecutar(() => pedir('PATCH', '/api/reservas', { id: +el.dataset.id, estado: el.dataset.e }));
  },
  fn: async el => {
    const c = S.equipo.find(x => x.id === +el.dataset.id), f = el.dataset.f;
    const nuevas = c.funciones.includes(f) ? c.funciones.filter(x => x !== f) : [...c.funciones, f];
    if (!nuevas.length && !(c.permisos || []).length) { S.error = 'Debe tener al menos una función o el perfil Recepcionista.'; render(); return; }
    await ejecutar(() => post('equipo_editar', { id: c.id, funciones: nuevas }));
  },
  recep: async el => {
    const c = S.equipo.find(x => x.id === +el.dataset.id), on = !(c.permisos || []).length;
    if (!on && !c.funciones.length) { S.error = `${c.nombre} quedaría sin funciones: agrégale una función antes de quitarle Recepcionista.`; render(); return; }
    await ejecutar(() => post('equipo_editar', { id: c.id, permisos: on ? PERMISOS : [] }), on ? `${c.nombre} ahora es Recepcionista` : 'Perfil Recepcionista quitado');
  },
  baja: async el => {
    const on = el.dataset.on === '1';
    if (!on && !(await dialogo({ titulo: `¿Dar de baja a ${el.dataset.n}?`, texto: 'Pierde el acceso de inmediato, aunque tenga la app instalada.', si: 'Dar de baja', no: 'Volver' }))) return;
    await ejecutar(() => post('equipo_editar', { id: +el.dataset.id, activa: on }));
  },
  reset: async el => {
    if (!(await dialogo({ titulo: `¿Nueva clave para ${el.dataset.n}?`, texto: 'La clave anterior deja de servir.', si: 'Generar', no: 'Volver' }))) return;
    const r = await ejecutar(() => post('equipo_editar', { id: +el.dataset.id, reset_clave: true }));
    if (r && r.clave) { const c = S.equipo.find(x => x.id === +el.dataset.id); S.clave = { nombre: c.nombre, usuario: c.usuario, clave: r.clave, correoEnviado: false }; render(); window.scrollTo(0, 0); }
  },
  verificar: el => ejecutar(() => post('equipo_editar', { id: +el.dataset.id, verificada: el.dataset.on === '1' })),
  pagar: async el => {
    if (!(await dialogo({ titulo: `¿Marcar pagado a ${el.dataset.n}?`, texto: `${clp(el.dataset.m)} en bajadas cerradas de este período.`, si: 'Marcar pagado', no: 'Volver' }))) return;
    const [a, b] = rango(S.periodo);
    await ejecutar(() => post('pagar', { trabajador_id: +el.dataset.id, desde: a, hasta: b }), 'Pago registrado');
  }
};
// Acciones que abren cuadros o piden permisos del navegador no deben quedar bloqueadas por el "ocupado".
const LIBRES = new Set(['registrarme', 'elegirFotos', 'fotosLuego', 'olvide', 'volverLogin', 'ir', 'armarDia', 'dia', 'periodo', 'copiar', 'cerrarClave', 'cerrarTip', 'ahoraNo', 'activarAvisos', 'abrirAviso', 'salir']);
document.addEventListener('click', e => {
  const toast = e.target.closest('#toast[data-ruta]'); if (toast) { $('#toast').hidden = true; irRuta(toast.dataset.ruta); return; }
  const el = e.target.closest('[data-a]'); if (!el || !A[el.dataset.a]) return;
  if (el.tagName === 'A') e.preventDefault();
  if (el.disabled) return;
  if (LIBRES.has(el.dataset.a)) A[el.dataset.a](el); else correr(() => A[el.dataset.a](el));
});
document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.card.tocable')) { e.preventDefault(); e.target.click(); } });
document.addEventListener('change', e => {
  const t = e.target, c = t.dataset.c; if (!c) return;
  if (c === 'fichasBusca') { S.fichasBusca = t.value; const p = t.selectionStart; render(); const i = $('[data-c=fichasBusca]'); if (i) { i.focus(); try { i.setSelectionRange(p, p); } catch {} } return; }
  if (c === 'fecha') { if (t.value) { S.fecha = t.value; S.d.dia = null; S.d.fotos = null; render(); refrescar(true); } return; }
  if (c === 'ck') { const id = t.dataset.id, l = new Set(marcas(id)); t.checked ? l.add(+t.dataset.i) : l.delete(+t.dataset.i); store.set('mra_ck_' + id, JSON.stringify([...l])); return; }
  const hacer = { puesto: () => ejecutar(() => post('asignar', { bajada_id: +t.dataset.sid, puesto: t.dataset.p, trabajador_id: t.value ? +t.value : null })),
    bote: () => ejecutar(() => pedir('PATCH', '/api/ficha', { id: +t.dataset.fid, bote_id: t.value ? +t.value : null })),
    asig: () => t.value ? ejecutar(() => pedir('PATCH', '/api/ficha', { id: +t.dataset.fid, bajada_id: +t.value })) : null,
    checkin: () => ejecutar(() => post('checkin', { ficha_id: +t.dataset.fid, presente: t.checked })) }[c];
  if (hacer) correr(hacer);
});
document.addEventListener('submit', e => {
  const f = e.target, k = f.dataset.f; if (!k) return; e.preventDefault();
  const d = Object.fromEntries(new FormData(f)), fn = new FormData(f).getAll('fn');
  correr(async () => {
    S.error = '';
    try {
      if (k === 'respaldoUrl') {
        S.d.respaldos = await post('respaldo_config', { url: d.url });
        if (d.url) {
          await post('respaldo_ahora', { prueba: true }); S.d.respaldos = await post('respaldo_ahora'); aviso('Drive conectado', 'Ya se guardó el primer respaldo. Ahora enviamos las fichas.');
          try { S.d.respaldos = await post('fichas_drive'); } catch {}
        }
        render(); return;
      }
      if (k === 'reservaManual') {
        S.nuevaRsv = d;
        const r = await pedir('POST', '/api/reservas', { nombre: d.nombre, grupo: d.grupo, telefono: d.telefono, correo: d.correo, fecha: d.fecha, horario: d.horario, personas: +d.personas, plan: d.plan, monto: d.monto, abonado: d.abonado, comentarios: d.comentarios });
        S.grupoForm = false; S.nuevaRsv = null; S.rsvNueva = r.id;
        aviso(r.pagoUrl ? 'Reserva por pagar' : 'Reserva creada', r.pagoUrl ? (r.correo ? 'Le enviamos el link para pagar su abono.' : 'Sin correo: copia el link de pago y mándalo por WhatsApp.') : r.correo ? 'Le enviamos el link de las fichas al responsable.' : 'Sin correo: comparte el link por WhatsApp.');
        await refrescar(true); return;
      }
      if (k === 'video') { S.d.videos = await post('video_guardar', { turno_id: +f.dataset.tid, drive_url: d.drive_url, cantidad: d.cantidad || 0, ...('precio' in d ? { precio: d.precio } : {}) }); aviso('Guardado'); render(); return; }
      if (k === 'mpLink') { const r = await post('perfil', { mp_link: d.mp_link }); S.cuenta = r.cuenta; S.d.videos = await get('videos'); aviso('Link de Mercado Pago guardado'); render(); return; }
      if (k === 'registro') {
        if (d.password !== d.password2) { S.error = 'Las dos contraseñas no son iguales.'; render(); return; }
        const r = await pedir('POST', '/api/app', { accion: 'registro', nombre: d.nombre, telefono: d.telefono, correo: d.correo, usuario: d.usuario, password: d.password, funciones: fn }, { publico: true });
        S.registro = 'listo'; S.regUsuario = r.usuario; S.regCorreo = r.correo; render(); window.scrollTo(0, 0); return;
      }
      if (k === 'recuperar') {
        const r = await pedir('POST', '/api/app', { accion: 'recuperar', dato: d.dato }, { publico: true });
        S.recuperar = 'enviado'; S.recMsg = r.mensaje; render(); return;
      }
      if (k === 'restablecer') {
        if (d.password !== d.password2) { S.error = 'Las dos contraseñas no son iguales.'; render(); return; }
        const r = await pedir('POST', '/api/app', { accion: 'restablecer', token: S.recuperar.slice(3), password: d.password }, { publico: true });
        S.recuperar = ''; history.replaceState(null, '', location.pathname);
        S.token = r.token; S.cuenta = r.cuenta; store.set('mra_tok', r.token); S.vista = 'inicio'; S.fecha = ''; S.avisos = -1; S.cargando = true;
        aviso('Contraseña nueva guardada'); await refrescar(true); sincronizarPush(); return;
      }
      if (k === 'login' || k === 'instalar') {
        const r = await pedir('POST', '/api/app', { accion: k === 'login' ? 'login' : 'setup', ...d }, { publico: true });
        S.token = r.token; S.cuenta = r.cuenta; store.set('mra_tok', r.token); S.vista = 'inicio'; S.fecha = ''; S.avisos = -1; S.cargando = true; S.instalado = true;
        await refrescar(true); sincronizarPush(); return;
      }
      if (k === 'caudalAjuste') { S.caudal = await post('caudal_config', { ajuste: { valor: d.valor, nota: d.nota } }); S.caudalAt = Date.now(); aviso('Caudal corregido para hoy'); render(); return; }
      if (k === 'umbrales') { S.caudal = await post('caudal_config', { umbrales: { estacion: d.estacion, alto: d.alto, critico: d.critico } }); S.caudalAt = Date.now(); aviso('Umbrales guardados'); render(); return; }
      if (k === 'nuevoMiembro') {
        const r = await post('equipo_crear', { nombre: d.nombre, telefono: d.telefono, correo: d.correo, tipo: d.tipo || 'trabajador', funciones: fn, permisos: d.recep && (d.tipo || 'trabajador') === 'trabajador' ? PERMISOS : [] });
        S.clave = { nombre: d.nombre, usuario: r.usuario, clave: r.clave, correoEnviado: r.correoEnviado }; await refrescar(true); window.scrollTo(0, 0); return;
      }
      if (k === 'perfil') {
        const b = { telefono: d.telefono, correo: d.correo }; if (d.password) b.password = d.password; if (!admin()) b.funciones = fn;
        const r = await post('perfil', b); if (r.token) { S.token = r.token; store.set('mra_tok', r.token); }
        S.cuenta = r.cuenta; aviso('Datos guardados'); await refrescar(true); return;
      }
      if (k === 'cerrar') {
        if (!(await dialogo({ titulo: '¿Cerrar la bajada?', texto: `${plural(+d.pax, 'pasajero', 'pasajeros')}. Después de cerrar cuenta para tu pago y no se puede editar.`, si: 'Cerrar', no: 'Volver' }))) return;
        await post('cerrar', { turno_id: +f.dataset.id, pax: +d.pax, incidentes: d.incidentes });
        const conductor = S.d.turno && S.d.turno.turno.funcion === 'conductor';
        aviso(conductor ? 'Traslado cerrado' : 'Bajada cerrada', 'Sumado a tu pago.');
        if (conductor) S.pedirFotos = true;
        await refrescar(true);
        if (S.d.turno && S.d.turno.turno.funcion === 'guia' && await dialogo({ titulo: '¿Subes videos de venta?', texto: 'Los pasajeros de tu balsa los compran con tu link de Mercado Pago. El pago es tuyo.', si: 'Sí', no: 'Esta vez no' })) { ir('videos'); return; }
        if (conductor) { const el = $('#album'); if (el) el.scrollIntoView({ behavior: 'smooth' }); }
      }
    } catch (err) { S.error = errorTxt(err); render(); }
  });
});
document.addEventListener('input', e => { const x = e.target;
  if (x.dataset && x.dataset.c === 'fichasBusca') { S.fichasBusca = x.value; const p = x.selectionStart; render(); const i = $('[data-c=fichasBusca]'); if (i) { i.focus(); try { i.setSelectionRange(p, p); } catch {} } return; }
  if (x.dataset && x.dataset.rsv) calcGrupo(); if (x.dataset && 'calc' in x.dataset) { const o = document.getElementById('vc-' + x.id.slice(3)); if (o) o.innerHTML = calcPrecio(x.value, +x.dataset.calc); } });
document.addEventListener('change', e => { if (e.target.dataset && e.target.dataset.rsv) calcGrupo(); if (e.target.id === 'fotos-in' && e.target.files.length) subirFotos(e.target.dataset.tid, e.target.files); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { pulso(); limpiarBandeja(); } });
document.addEventListener('focusout', () => { if (pendiente) { pendiente = false; setTimeout(() => { if (!editando()) refrescar(true); }, 50); } });
window.addEventListener('online', pulso);
window.addEventListener('hashchange', () => { const r = location.hash.slice(1); if (r && S.cuenta) { history.replaceState(null, '', location.pathname); irRuta(r); } });

// ------------------------------------------------------------------ arranque
(async function () {
  S.rutaPendiente = location.hash.slice(1);
  // Enlace del correo de recuperación: abre la pantalla de contraseña nueva aunque haya otra sesión abierta.
  if (S.rutaPendiente.startsWith('clave:')) { S.recuperar = 'tk:' + S.rutaPendiente.slice(6); S.rutaPendiente = ''; S.token = ''; S.cuenta = null; }
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/app/sw.js', { scope: '/app/' }).catch(() => {});
    // Al tocar un aviso del sistema con la app ya abierta, el service worker nos pide ir a esa pantalla.
    navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.ruta) irRuta(e.data.ruta); });
  }
  try { S.instalado = (await pedir('GET', '/api/app?a=instalado', null, { publico: true })).instalado; } catch {}
  setInterval(pulso, 3000);
  setInterval(() => document.querySelectorAll('[data-hace]').forEach(x => { x.textContent = hace(+x.dataset.hace); }), 30e3);
  if (S.token) {
    S.cargando = true; render(); await refrescar(true);
    if (!S.cuenta) render();
    else { await sincronizarPush(); if (S.rutaPendiente) { history.replaceState(null, '', location.pathname); irRuta(S.rutaPendiente); S.rutaPendiente = ''; } }
  } else { S.cargando = false; render(); }
})();
