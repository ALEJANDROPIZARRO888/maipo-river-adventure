// Río Maipo en vivo en la portada: cinta "Rafting habilitado / suspendido" y panel interactivo del caudal.
// Lee /api/app?a=rio (público, el mismo dato y umbrales que la tarjeta de la app) y se actualiza solo cada 5 minutos.
(function () {
  var cinta = document.getElementById('rioCinta'), panel = document.getElementById('rioPanel');
  if (!cinta || !panel) return;
  var REFRESCO = 5 * 60e3;
  var NIV = {
    bajo: { c: '#3b8fd6', es: 'Bajo', en: 'Low', txt_es: 'Río tranquilo y con menos fuerza. Ideal para tu primera bajada.', txt_en: 'Calm river with less power. Perfect for your first trip.' },
    normal: { c: '#2fa463', es: 'Normal', en: 'Normal', txt_es: 'Condiciones normales: olas entretenidas y rápidos clase III–IV.', txt_en: 'Normal conditions: fun waves and class III–IV rapids.' },
    alto: { c: '#f59200', es: 'Alto', en: 'High', txt_es: 'Más agua y olas más grandes. Bajamos con nuestros guías de más experiencia y sin menores de edad.', txt_en: 'More water and bigger waves. We run with our most experienced guides and no minors.' },
    critico: { c: '#e23b2e', es: 'Crítico', en: 'Critical', txt_es: 'El río supera nuestro límite de seguridad. Suspendemos las bajadas hasta que baje.', txt_en: 'The river is over our safety limit. Trips are suspended until it drops.' }
  };
  var ORDEN = ['bajo', 'normal', 'alto', 'critico'];
  var D = null, est = null, zonaVista = null, verGraf = false;

  var b = function (es, en) { return '<span class="lang-es">' + es + '</span><span class="lang-en">' + en + '</span>'; };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var num = function (v, d) { return v == null ? '–' : Number(v).toLocaleString('es-CL', { maximumFractionDigits: d == null ? 0 : d }); };
  var hora = function (ms) { return new Date(ms).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Santiago' }); };
  function hace(ms) {
    var m = Math.max(0, Math.round((Date.now() - ms) / 60e3));
    if (m < 1) return b('recién', 'just now');
    if (m < 60) return b('hace ' + m + ' min', m + ' min ago');
    var h = Math.floor(m / 60); return b('hace ' + h + ' h ' + (m % 60) + ' min', h + ' h ' + (m % 60) + ' min ago');
  }
  var TEND = { sube: ['↗', 'subiendo', 'rising'], baja: ['↘', 'bajando', 'falling'], estable: ['→', 'estable', 'steady'] };

  // ---------- cinta
  function pintarCinta() {
    if (!D || !D.estado) { cinta.hidden = true; return; }
    var ok = D.estado === 'habilitado', n = NIV[D.nivel];
    var frase = ok
      ? b('Rafting habilitado', 'Rafting open') + ' <i>·</i> ' + b('Río Maipo en nivel ' + n.es.toLowerCase(), 'Maipo River ' + n.en.toLowerCase()) + (D.valor != null ? ' <i>·</i> ' + num(D.valor) + ' m³/s' : '') + ' <i>·</i> ' + b('Reserva hoy', 'Book today')
      : b('Rafting suspendido', 'Rafting suspended') + ' <i>·</i> ' + (D.motivo === 'jornada' ? b('Hoy no hay bajadas por las condiciones del río', 'No trips today due to river conditions') : b('El río supera el límite seguro', 'The river is over the safe limit')) + (D.valor != null ? ' <i>·</i> ' + num(D.valor) + ' m³/s' : '');
    var item = '<span class="rio-cinta-it"><b class="rio-punto"></b>' + frase + '</span>';
    cinta.className = 'rio-cinta ' + (ok ? 'ok' : 'stop');
    cinta.innerHTML = '<a href="' + (ok ? '#reserva' : '#rioPanel') + '" class="rio-cinta-pista" aria-label="' + (ok ? 'Rafting habilitado' : 'Rafting suspendido') + '"><span class="rio-cinta-mov">' + item + item + item + item + '</span><span class="rio-cinta-mov" aria-hidden="true">' + item + item + item + item + '</span></a>';
    cinta.hidden = false;
  }

  // ---------- panel
  function pintarPanel() {
    if (!D || !D.estaciones) { panel.hidden = true; return; }
    var e = D.estaciones[est] || D.estaciones[D.estacion];
    var esNivel = est === D.estacion;
    var valor = esNivel ? D.valor : e.caudal;
    var t = TEND[e.tendencia];
    var n = esNivel && D.nivel ? NIV[D.nivel] : null;
    var h = '';
    h += '<div class="rio-top"><span class="rio-vivo"><b></b>' + b('En vivo · Río Maipo', 'Live · Maipo River') + '</span><span class="rio-hace">' + b('Medido ', 'Measured ') + (e.medidoEn ? hace(e.medidoEn) : '–') + (D.viejo ? ' · ' + b('sin conexión con la fuente', 'source offline') : '') + '</span></div>';
    h += '<div class="rio-tabs" role="tablist">' + Object.keys(D.estaciones).map(function (k) {
      var s = D.estaciones[k];
      return '<button type="button" role="tab" aria-selected="' + (k === est) + '" data-est="' + k + '"><b>' + esc(s.nombre) + '</b><small>' + esc(s.donde) + '</small></button>';
    }).join('') + '</div>';
    h += '<div class="rio-dato"><div class="rio-num"><strong>' + num(valor) + '</strong><span>m³/s</span>' + (t ? '<em class="rio-t ' + e.tendencia + '" title="Últimas 3 horas">' + t[0] + ' ' + b(t[1], t[2]) + '</em>' : '') + '</div>';
    if (n) h += '<span class="rio-nivel" style="--c:' + n.c + '">' + b('Nivel ' + n.es, n.en + ' level') + '</span>';
    h += '<p class="rio-litros">' + b('≈ ' + num(valor != null ? valor * 1000 : null) + ' litros de agua por segundo', '≈ ' + num(valor != null ? valor * 1000 : null) + ' litres of water per second') + (esNivel && D.ajustado ? ' · ' + b('corregido hoy por nuestros guías', 'adjusted today by our guides') : '') + '</p>';
    h += '</div>';

    // Medidor por zonas (solo en la estación donde se mide el nivel y si hay umbrales)
    var u = D.umbrales;
    if (u && esNivel) {
      var max = u.critico * 1.3, lim = [0, u.bajo || 0, u.alto, u.critico, max];
      var zonas = ORDEN.map(function (k, i) { return { k: k, a: lim[i], z: lim[i + 1] }; }).filter(function (z) { return z.z > z.a; });
      var pos = valor == null ? null : Math.max(0, Math.min(100, valor / max * 100));
      var vista = zonaVista || D.nivel || 'normal';
      h += '<div class="rio-medidor"><div class="rio-barra">' + zonas.map(function (z) {
        return '<button type="button" class="rio-zona' + (z.k === vista ? ' on' : '') + '" data-zona="' + z.k + '" style="flex:' + (z.z - z.a) + ';--c:' + NIV[z.k].c + '"><span>' + b(NIV[z.k].es, NIV[z.k].en) + '</span></button>';
      }).join('') + (pos == null ? '' : '<div class="rio-marca" style="--p:' + pos + '%"><b>' + num(valor) + '</b></div>') + '</div>';
      h += '<div class="rio-escala">' + [u.bajo, u.alto, u.critico].map(function (v) { return v ? '<span style="left:' + (v / max * 100) + '%">' + num(v) + '</span>' : ''; }).join('') + '</div>';
      var nz = NIV[vista];
      h += '<p class="rio-expl" style="--c:' + nz.c + '"><b>' + b(nz.es, nz.en) + (vista === D.nivel ? b(' · ahora', ' · now') : '') + '</b> ' + b(nz.txt_es, nz.txt_en) + '</p>';
      h += '<p class="rio-ayuda">' + b('Toca cada color para ver qué significa ese nivel.', 'Tap each colour to see what that level means.') + '</p></div>';
    }

    // Últimas 24 horas
    var s = (e.serie || []).filter(function (p) { return p[1] != null; });
    if (s.length > 1) {
      var vs = s.map(function (p) { return p[1]; }), mn = Math.min.apply(null, vs), mx = Math.max.apply(null, vs);
      if (u && esNivel) { mx = Math.max(mx, u.alto); }
      var pad = (mx - mn) * 0.15 || 5; mn -= pad; mx += pad;
      var W = 600, H = 120, t0 = s[0][0], t1 = s[s.length - 1][0];
      var X = function (tt) { return (tt - t0) / (t1 - t0 || 1) * W; }, Y = function (v) { return H - (v - mn) / (mx - mn) * H; };
      var d = s.map(function (p, i) { return (i ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1); }).join('');
      var linea = function (v, c) { return v > mn && v < mx ? '<line x1="0" x2="' + W + '" y1="' + Y(v).toFixed(1) + '" y2="' + Y(v).toFixed(1) + '" stroke="' + c + '" stroke-dasharray="5 5" stroke-width="1.5" opacity=".9"/>' : ''; };
      h += '<button type="button" class="rio-ver" data-graf aria-expanded="' + verGraf + '">' + (verGraf ? b('Ocultar las últimas 24 horas', 'Hide the last 24 hours') : b('Ver cómo ha cambiado en las últimas 24 horas', 'See how it changed in the last 24 hours')) + ' <span aria-hidden="true">' + (verGraf ? '▴' : '▾') + '</span></button>';
      if (verGraf) {
      h += '<div class="rio-graf"><div class="rio-graf-tit">' + b('Últimas 24 horas', 'Last 24 hours') + '<span class="rio-tip" aria-live="polite"></span></div>';
      h += '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" class="rio-svg" role="img" aria-label="Caudal de las últimas 24 horas">';
      h += '<defs><linearGradient id="rioG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7cc4ff" stop-opacity=".45"/><stop offset="1" stop-color="#7cc4ff" stop-opacity="0"/></linearGradient></defs>';
      if (u && esNivel) h += linea(u.alto, NIV.alto.c) + linea(u.critico, NIV.critico.c);
      h += '<path d="' + d + 'L' + W + ' ' + H + 'L0 ' + H + 'Z" fill="url(#rioG)"/><path d="' + d + '" fill="none" stroke="#bfe3ff" stroke-width="2.5" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>';
      h += '<line class="rio-cursor" x1="0" x2="0" y1="0" y2="' + H + '" stroke="#fff" stroke-width="1" vector-effect="non-scaling-stroke" opacity="0"/><circle class="rio-pt" r="5" cx="' + X(s[s.length - 1][0]) + '" cy="' + Y(s[s.length - 1][1]) + '" fill="#fff"/></svg>';
      h += '<div class="rio-ejes"><span>' + b('hace 24 h', '24 h ago') + '</span><span>' + num(Math.min.apply(null, vs)) + '–' + num(Math.max.apply(null, vs)) + ' m³/s</span><span>' + b('ahora', 'now') + '</span></div></div>';
      panel._serie = { s: s, X: X, Y: Y, W: W };
      } else panel._serie = null;
    } else panel._serie = null;

    h += '<p class="rio-pie">' + b('Datos de la DGA (provisorios) vía ', 'DGA provisional data via ') + '<a href="' + esc(D.web) + '" target="_blank" rel="noopener">chilewaterlevels.com</a> · ' + b('se actualiza solo cada 5 minutos', 'updates every 5 minutes') + (D.clima && D.clima.temp != null ? ' · San Alfonso ' + num(D.clima.temp, 1) + '° ' + esc(D.clima.texto || '') : '') + '</p>';
    panel.innerHTML = h;
    panel.hidden = false;
  }

  // Interacción: pestañas de estación, zonas del medidor y cursor sobre el gráfico
  panel.addEventListener('click', function (ev) {
    var t = ev.target.closest('[data-est]'); if (t) { est = t.getAttribute('data-est'); zonaVista = null; pintarPanel(); return; }
    if (ev.target.closest('[data-graf]')) { verGraf = !verGraf; pintarPanel(); return; }
    var z = ev.target.closest('[data-zona]'); if (z) { zonaVista = z.getAttribute('data-zona'); pintarPanel(); }
  });
  function cursor(ev) {
    var g = panel._serie, svg = panel.querySelector('.rio-svg'); if (!g || !svg) return;
    var r = svg.getBoundingClientRect(), cx = (ev.touches ? ev.touches[0].clientX : ev.clientX) - r.left;
    var tt = g.s[0][0] + (cx / r.width) * (g.s[g.s.length - 1][0] - g.s[0][0]);
    var p = g.s.reduce(function (a, c) { return Math.abs(c[0] - tt) < Math.abs(a[0] - tt) ? c : a; });
    var x = g.X(p[0]), y = g.Y(p[1]);
    var c = svg.querySelector('.rio-cursor'); c.setAttribute('x1', x); c.setAttribute('x2', x); c.setAttribute('opacity', '.6');
    var pt = svg.querySelector('.rio-pt'); pt.setAttribute('cx', x); pt.setAttribute('cy', y);
    panel.querySelector('.rio-tip').innerHTML = ' · ' + hora(p[0]) + ' → <b>' + num(p[1]) + ' m³/s</b>';
  }
  panel.addEventListener('mousemove', function (ev) { if (ev.target.closest('.rio-svg')) cursor(ev); });
  panel.addEventListener('touchmove', function (ev) { if (ev.target.closest('.rio-svg')) cursor(ev); }, { passive: true });

  // ---------- datos
  function cargar() {
    fetch('/api/app?a=rio', { headers: { accept: 'application/json' } })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (d) { D = d; D._t = Date.now(); if (!est || !d.estaciones || !d.estaciones[est]) est = d.estacion; pintarCinta(); pintarPanel(); })
      .catch(function () { if (!D) { cinta.hidden = true; panel.hidden = true; } });
  }
  cargar();
  setInterval(function () { if (!document.hidden) cargar(); }, REFRESCO);
  document.addEventListener('visibilitychange', function () { if (!document.hidden && D && Date.now() - (D._t || 0) > 60e3) cargar(); });
  setInterval(function () { if (D && !document.hidden) pintarPanel(); }, 60e3); // "hace X min" al día
})();
