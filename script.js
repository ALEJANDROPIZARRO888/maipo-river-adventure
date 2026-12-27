(function () {
  'use strict';

  var page = document.getElementById('page');
  var header = document.querySelector('header[data-active]');

  // ---------- Idioma (ES/EN/IT) ----------
  var IDIOMAS = { es: 'Español', en: 'Inglés', it: 'Italiano' };
  function lang() { var l = page && page.dataset.lang; return IDIOMAS[l] ? l : 'es'; }
  function tx(es, en, it) { return { es: es, en: en, it: it }[lang()]; }
  function b3(es, en, it) { return '<span class="lang-es">' + es + '</span><span class="lang-en">' + en + '</span><span class="lang-it">' + it + '</span>'; }
  var alCambiarIdioma = [];
  function setLang(l) {
    if (page) page.dataset.lang = l;
    document.documentElement.lang = l;
    try { window.localStorage.setItem('mra_lang', l); } catch (e) {}
    document.querySelectorAll('[data-ph-en]').forEach(function (el) {
      if (!el.dataset.phEs) el.dataset.phEs = el.placeholder;
      el.placeholder = tx(el.dataset.phEs, el.dataset.phEn, el.dataset.phIt);
    });
    alCambiarIdioma.forEach(function (f) { f(); });
  }
  document.querySelectorAll('.langbtn.es').forEach(function (b) {
    b.addEventListener('click', function () { setLang('es'); });
  });
  document.querySelectorAll('.langbtn.en').forEach(function (b) {
    b.addEventListener('click', function () { setLang('en'); });
  });
  document.querySelectorAll('.langbtn.it').forEach(function (b) {
    b.addEventListener('click', function () { setLang('it'); });
  });
  (function initLang() {
    var saved = null;
    try { saved = window.localStorage.getItem('mra_lang'); } catch (e) {}
    if (IDIOMAS[saved]) { setLang(saved); return; }
    var nav = (navigator.language || '').toLowerCase().slice(0, 2);
    if (nav !== 'es') { setLang(nav === 'it' ? 'it' : 'en'); }
  })();

  // ---------- Menú móvil ----------
  var navHam = document.getElementById('navHam');
  var mobileMenu = document.getElementById('mobileMenu');
  if (navHam && mobileMenu) {
    navHam.addEventListener('click', function () {
      var open = mobileMenu.style.display === 'flex';
      mobileMenu.style.display = open ? 'none' : 'flex';
      navHam.setAttribute('aria-expanded', open ? 'false' : 'true');
    });
    mobileMenu.addEventListener('click', function (e) {
      if (e.target.closest('a')) {
        mobileMenu.style.display = 'none';
        navHam.setAttribute('aria-expanded', 'false');
      }
    });
  }

  // ---------- Abrir secciones colapsadas desde el menú ----------
  function revealSection(target) {
    if (!target) return;
    target.style.display = 'block';
    target.open = true;
  }
  function scrollToSectionWhenReady(target) {
    function jump() { target.scrollIntoView({ behavior: 'auto', block: 'start' }); }
    var imgs = target.querySelectorAll('img');
    var pending = 0;
    Array.prototype.forEach.call(imgs, function (img) {
      if (!img.complete) {
        pending++;
        var done = function () { pending--; if (pending <= 0) jump(); };
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', done, { once: true });
      }
    });
    jump();
    [100, 250, 450, 700, 1000].forEach(function (delay) { setTimeout(jump, delay); });
  }
  document.addEventListener('click', function (e) {
    var link = e.target.closest('a[href^="#"]');
    if (!link) return;
    var target = document.getElementById(link.getAttribute('href').slice(1));
    if (!target || !target.classList.contains('acc-section')) return;
    e.preventDefault();
    if (mobileMenu) {
      mobileMenu.style.display = 'none';
      if (navHam) navHam.setAttribute('aria-expanded', 'false');
    }
    revealSection(target);
    scrollToSectionWhenReady(target);
  });
  if (location.hash) {
    var initialTarget = document.getElementById(location.hash.slice(1));
    if (initialTarget && initialTarget.classList.contains('acc-section')) {
      initialTarget.style.display = 'block';
      initialTarget.open = true;
      scrollToSectionWhenReady(initialTarget);
    }
  }

  // ---------- Scroll spy (sección activa en el nav) ----------
  var sectionIds = ['planes', 'kayak', 'como', 'seguridad', 'nosotros', 'galeria', 'faq', 'ubicacion'];
  var sections = sectionIds.map(function (id) { return document.getElementById(id); }).filter(Boolean);
  if (window.IntersectionObserver && sections.length && header) {
    var obs = new IntersectionObserver(function (entries) {
      var vis = entries.filter(function (e) { return e.isIntersecting; })
        .sort(function (a, b) { return b.intersectionRatio - a.intersectionRatio; });
      if (vis[0]) header.dataset.active = vis[0].target.id;
    }, { rootMargin: '-45% 0px -45% 0px', threshold: [0, 0.25, 0.5] });
    sections.forEach(function (el) { obs.observe(el); });
  }

  // ---------- Botón volver arriba ----------
  var backToTop = document.getElementById('backToTop');
  if (backToTop) {
    window.addEventListener('scroll', function () {
      var show = window.pageYOffset > 900;
      backToTop.style.display = show ? 'flex' : 'none';
    }, { passive: true });
  }

  // ---------- Botones "Reservar este plan" ----------
  var reservaForm = document.getElementById('reservaForm');
  document.querySelectorAll('.planBtn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var plan = btn.getAttribute('data-plan');
      if (reservaForm && reservaForm.elements['plan']) {
        reservaForm.elements['plan'].value = plan;
      }
      var el = document.getElementById('reserva');
      if (el) {
        var y = el.getBoundingClientRect().top + window.pageYOffset - 70;
        window.scrollTo({ top: y, behavior: 'smooth' });
      }
    });
  });

  // ---------- Fecha mínima = hoy ----------
  var fechaInput = reservaForm ? reservaForm.elements['fecha'] : null;
  if (fechaInput) {
    var t = new Date();
    var today = t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0');
    fechaInput.min = today;
  }

  // ---------- Cupos en tiempo real ----------
  var CUPOS_API = 'https://script.google.com/macros/s/AKfycbwoIxVXpwzK5aIzoVXqcHUGtwCL1BgFHKHTCzyCsxRQuxY1ZKcKKgOMUPY7NFBx7rCa/exec';
  var horarioSelect = reservaForm ? reservaForm.elements['horario'] : null;
  var horarioLabelsBase = {};
  if (horarioSelect) {
    Array.prototype.forEach.call(horarioSelect.options, function (opt) {
      if (opt.value) horarioLabelsBase[opt.value] = opt.textContent;
    });
  }
  // Sin esto, un visitante puede quedarse viendo una disponibilidad vieja que su navegador guardó en caché (Apps
  // Script no siempre manda cabeceras que impidan cachear un GET): un parámetro que cambia en cada consulta más
  // 'no-store' garantizan que la respuesta sea siempre fresca, no una guardada de una visita anterior.
  function sinCache(url) { return url + (url.indexOf('?') === -1 ? '?' : '&') + '_=' + Date.now(); }
  var ultimaDisp = null;
  function pintarDisponibilidad() {
    if (!horarioSelect || !ultimaDisp) return;
    Array.prototype.forEach.call(horarioSelect.options, function (opt) {
      if (!opt.value) return;
      var cupos = ultimaDisp[opt.value];
      if (typeof cupos !== 'number') return;
      var base = horarioLabelsBase[opt.value] || opt.value;
      opt.disabled = cupos <= 0;
      opt.textContent = base + ' — ' + (cupos <= 0 ? tx('Sin cupo', 'Full', 'Esaurito') : cupos + ' ' + tx('cupos', 'spots', 'posti'));
      if (cupos <= 0 && horarioSelect.value === opt.value) horarioSelect.value = '';
    });
  }
  alCambiarIdioma.push(pintarDisponibilidad);
  function actualizarDisponibilidad(fecha) {
    if (!horarioSelect || !fecha) return;
    fetch(sinCache(CUPOS_API + '?fecha=' + encodeURIComponent(fecha)), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (!data || !data.disponibilidad) return;
        ultimaDisp = data.disponibilidad;
        pintarDisponibilidad();
      })
      .catch(function () {});
  }
  if (fechaInput) {
    fechaInput.addEventListener('change', function () { actualizarDisponibilidad(fechaInput.value); });
  }

  // ---------- Cupos disponibles hoy / mañana ----------
  // La última salida es a las 17:00: pasada esa hora en Chile, "hoy" ya no sirve para reservar, así que el aviso
  // muestra la disponibilidad de mañana. La hora y la fecha se calculan en la zona horaria de Chile explícitamente
  // (no la del navegador del visitante), porque las salidas son en el Cajón del Maipo, no donde esté quien mira el sitio.
  var cuposHoyWidget = document.getElementById('cuposHoyWidget');
  var cuposHoyList = document.getElementById('cuposHoyList');
  var cuposHoyTitulo = document.getElementById('cuposHoyTitulo');
  if (cuposHoyWidget && cuposHoyList) {
    var horaCL = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Santiago', hour: 'numeric', hour12: false }).format(new Date()));
    var esManana = horaCL >= 17;
    var diaStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(new Date(Date.now() + (esManana ? 864e5 : 0)));
    if (cuposHoyTitulo) {
      cuposHoyTitulo.innerHTML = esManana
        ? b3('Cupos disponibles mañana', 'Spots available tomorrow', 'Posti disponibili domani')
        : b3('Cupos disponibles hoy', 'Spots available today', 'Posti disponibili oggi');
    }
    fetch(sinCache(CUPOS_API + '?fecha=' + encodeURIComponent(diaStr)), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (!data || !data.disponibilidad) return;
        var horarios = ['11:00', '14:00', '17:00'];
        var html = '';
        horarios.forEach(function (h) {
          var cupos = data.disponibilidad[h];
          if (typeof cupos !== 'number') return;
          var color = cupos > 0 ? '#25D366' : '#e05555';
          html += '<div style="display:flex;justify-content:space-between;gap:14px;"><span>' + h + ' hrs</span><span style="color:' + color + ';font-weight:800;">' +
            (cupos > 0 ? b3(cupos + ' cupos', cupos + ' spots', cupos + ' posti') : b3('Sin cupo', 'Full', 'Esaurito')) + '</span></div>';
        });
        if (html) {
          cuposHoyList.innerHTML = html;
          cuposHoyWidget.style.display = 'block';
        }
      })
      .catch(function () {});
  }

  // ---------- Formulario de reserva ----------
  var EMAIL = 'maiporiveradventure@gmail.com';
  var WA = '56976437931';
  var sentMsg = document.getElementById('sentMsg');
  var failedMsg = document.getElementById('failedMsg');
  var noCupoMsg = document.getElementById('noCupoMsg');
  var emailBtn = document.getElementById('emailFallbackBtn');
  var emailLabel = document.getElementById('emailFallbackLabel');

  function fields() {
    var f = reservaForm;
    function g(n) { var el = f.elements[n]; return el ? String(el.value || '').trim() : ''; }
    return {
      nombre: g('nombre'), telefono: g('telefono'), correo: g('correo'), fecha: g('fecha'),
      horario: g('horario'), personas: g('personas'), plan: g('plan'), comentarios: g('comentarios') || '-', idioma: lang()
    };
  }

  function buildText() {
    var d = fields();
    return [
      'Hola Maipo River Adventure! Quiero reservar mi aventura de rafting.', '',
      'Nombre: ' + d.nombre, 'Telefono: ' + d.telefono, 'Correo: ' + d.correo,
      'Fecha deseada: ' + d.fecha, 'Horario: ' + d.horario, 'Personas: ' + d.personas,
      'Plan: ' + d.plan, 'Comentarios: ' + d.comentarios, 'Idioma: ' + IDIOMAS[lang()]
    ].join('\n');
  }

  function valid() {
    if (!reservaForm) return false;
    if (!reservaForm.checkValidity()) { reservaForm.reportValidity(); return false; }
    return true;
  }

  // Guarda la reserva en el backend propio (panel admin + ficha QR). Nunca bloquea la reserva.
  // cupoWeb: si este navegador ya restó el cupo en la planilla (ver reservarCupo). El servidor solo intenta restarlo
  // de nuevo si aquí llega false/indefinido, así nunca se descuenta dos veces por la misma reserva.
  function postApi(cupoWeb) {
    try {
      var d = fields();
      d.cupoWeb = cupoWeb === true;
      fetch('/api/reservas', {
        method: 'POST', keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(d)
      }).catch(function () {});
    } catch (e) {}
  }

  function postEmail(cupoWeb) {
    postApi(cupoWeb);
    var d = fields();
    return fetch('https://formsubmit.co/ajax/' + encodeURIComponent(EMAIL), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify({
        _subject: 'Nueva reserva web — ' + d.nombre + ' (' + d.fecha + ')',
        _template: 'table',
        Nombre: d.nombre, Telefono: d.telefono, Correo: d.correo,
        'Fecha deseada': d.fecha, Horario: d.horario, Personas: d.personas,
        Plan: d.plan, Comentarios: d.comentarios, Idioma: IDIOMAS[lang()]
      })
    }).then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); });
  }

  function showSent() {
    if (sentMsg) sentMsg.style.display = 'flex';
    if (failedMsg) failedMsg.style.display = 'none';
  }
  function showFailed() {
    if (failedMsg) failedMsg.style.display = 'block';
  }

  function showSinCupo() {
    if (sentMsg) sentMsg.style.display = 'none';
    if (failedMsg) failedMsg.style.display = 'none';
    if (noCupoMsg) noCupoMsg.style.display = 'block';
  }
  // Resta el cupo directo en la planilla desde el navegador (rápido, y es lo único que valida "sin cupo" antes de
  // enviar). Devuelve { permite, restado }: permite=false SOLO cuando el script confirmó que ya no hay cupo (bloquea
  // la reserva); si la petición falla por cualquier otro motivo (bloqueador de anuncios, red, script caído, CORS) se
  // deja permite=true y restado=false, para no impedir una reserva legítima — el servidor resta como respaldo
  // (ver postApi/cupoWeb) para que la web nunca siga mostrando cupo donde ya no queda.
  function reservarCupo(fecha, horario, personas) {
    return fetch(CUPOS_API, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ fecha: fecha, horario: horario, personas: Number(personas) || 1 })
    })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (res && res.error === 'sin_cupo') {
          showSinCupo();
          actualizarDisponibilidad(fecha);
          return { permite: false, restado: false };
        }
        return { permite: true, restado: true };
      })
      .catch(function () { return { permite: true, restado: false }; });
  }

  // Único camino para confirmar cupo y enviar la reserva; lo usan tanto el botón principal (WhatsApp) como el
  // alterno (por correo). Antes, el botón alterno llamaba a postEmail() directo, sin pasar por reservarCupo(): toda
  // reserva hecha por ahí nunca restaba el cupo en la planilla, y la web seguía mostrando el horario disponible.
  function confirmarCupo() {
    if (!valid()) return Promise.resolve(null);
    var d = fields();
    if (noCupoMsg) noCupoMsg.style.display = 'none';
    return reservarCupo(d.fecha, d.horario, d.personas).then(function (r) { return r.permite ? r : null; });
  }

  // ---------- Abono en línea (se enciende desde la app; ver api/_abono.js) ----------
  var abono = { activo: false, pct: 50 };
  function precioPlan() { var m = reservaForm.elements['plan'].value.match(/\$([\d.]+)/); return m ? Number(m[1].replace(/\./g, '')) : 0; }
  function pintarAbono() {
    if (!reservaForm || !page) return;
    var p = precioPlan(), n = parseInt(reservaForm.elements['personas'].value, 10) || 0;
    page.dataset.abono = abono.activo ? '1' : '';
    // Con abono hay que elegir un plan: "Aún no lo sé" no tiene precio y no se puede reservar.
    Array.prototype.forEach.call(reservaForm.elements['plan'].options, function (o) { if (o.value && o.value.indexOf('$') < 0) { o.hidden = o.disabled = abono.activo; if (abono.activo && o.selected) reservaForm.elements['plan'].value = ''; } });
    var el = document.getElementById('abonoCalc'); if (!el) return;
    el.hidden = !(abono.activo && p && n > 0);
    var f = function (x) { return '<b>$' + x.toLocaleString('es-CL') + '</b>'; }, t = f(p * n), a = f(Math.ceil(p * n * abono.pct / 100));
    document.getElementById('abonoMin').innerHTML = a; document.getElementById('abonoTot').innerHTML = t;
  }
  if (reservaForm) {
    ['plan', 'personas'].forEach(function (k) { reservaForm.elements[k].addEventListener('input', pintarAbono); });
    document.querySelectorAll('.planBtn').forEach(function (b) { b.addEventListener('click', pintarAbono); });
    fetch('/api/reservas?abono=1').then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { if (j && j.activo) { abono = j; pintarAbono(); } }).catch(function () {});
  }
  // Con abono: guarda la reserva y pasa directo a Mercado Pago con el monto exacto. Si el servidor no responde, sigue por WhatsApp como siempre.
  var reservando = false;
  function reservarConAbono() {
    if (reservando) return; reservando = true;
    confirmarCupo().then(function (r) {
      if (!r) { reservando = false; return; }
      var d = fields(); d.cupoWeb = r.restado === true; d.pago = (document.querySelector('[name=pago]:checked') || {}).value;
      return fetch('/api/reservas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) })
        .then(function (x) { if (!x.ok) throw new Error('http ' + x.status); return x.json(); })
        .then(function (j) { if (j.initPoint) { location.href = j.initPoint; } else if (j.pagoUrl) { location.href = '/pago' + new URL(j.pagoUrl).search; } else { reservando = false; showSent(); } });
    }).catch(function () { reservando = false; showFailed(); });
  }

  if (reservaForm) {
    reservaForm.addEventListener('submit', function (e) {
      e.preventDefault();
      if (page && page.dataset.abono === '1') { reservarConAbono(); return; }
      confirmarCupo().then(function (r) {
        if (!r) return;
        window.open('https://wa.me/' + WA + '?text=' + encodeURIComponent(buildText()), '_blank');
        showSent();
        postEmail(r.restado).catch(function () {});
      });
    });
  }

  if (emailBtn) {
    var sending = false;
    emailBtn.addEventListener('click', function () {
      if (sending || !valid()) return;
      sending = true;
      failedMsg && (failedMsg.style.display = 'none');
      if (emailLabel) emailLabel.textContent = tx('Enviando…', 'Sending…', 'Invio in corso…');
      var volver = function () {
        sending = false;
        if (emailLabel) emailLabel.innerHTML = b3('Enviar por correo', 'Send by email', 'Invia per email');
      };
      confirmarCupo().then(function (r) {
        if (!r) { volver(); return; }
        return postEmail(r.restado).then(function () {
          sending = false;
          if (emailLabel) emailLabel.textContent = tx('Enviado ✓', 'Sent ✓', 'Inviato ✓');
          showSent();
        });
      }).catch(function () {
        volver();
        showFailed();
      });
    });
  }
})();

