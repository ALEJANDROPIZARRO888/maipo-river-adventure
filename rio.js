// Río Maipo en vivo en la portada: cinta "Rafting habilitado / suspendido" y panel interactivo del caudal.
// Lee /api/app?a=rio (público, el mismo dato y umbrales que la tarjeta de la app) y se actualiza solo cada 5 minutos.
(function () {
  var cinta = document.getElementById('rioCinta'), panel = document.getElementById('rioPanel');
  if (!cinta || !panel) return;
  var REFRESCO = 5 * 60e3;
  var NIV = {
    bajo: { c: '#2fa463', es: 'Bajo', en: 'Low', it: 'Basso', txt_es: 'Río con menos fuerza y olas entretenidas. Ideal para tu primera bajada.', txt_en: 'Less powerful river with fun waves. Perfect for your first trip.', txt_it: 'Fiume con meno forza e onde divertenti. Ideale per la tua prima discesa.' },
    alto: { c: '#f59200', es: 'Alto', en: 'High', it: 'Alto', txt_es: 'Más agua y olas más grandes. Bajamos con nuestros guías de más experiencia y sin menores de edad.', txt_en: 'More water and bigger waves. We run with our most experienced guides and no minors.', txt_it: 'Più acqua e onde più grandi. Scendiamo con le nostre guide più esperte e senza minorenni.' },
    critico: { c: '#c8664f', es: 'Crítico', en: 'Critical', it: 'Critico', txt_es: 'El río viene con mucha agua. Por precaución pausamos las bajadas y volvemos apenas baje.', txt_en: 'The river is running very high. As a precaution we pause trips and resume as soon as it drops.', txt_it: 'Il fiume è molto carico d’acqua. Per precauzione sospendiamo le discese e riprendiamo appena il livello scende.' }
  };
  var ORDEN = ['bajo', 'alto', 'critico'];
  var D = null, est = null, zonaVista = null, verGraf = false;

  var b = function (es, en, it) { return '<span class="lang-es">' + es + '</span><span class="lang-en">' + en + '</span><span class="lang-it">' + it + '</span>'; };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var num = function (v, d) { return v == null ? '–' : Number(v).toLocaleString('es-CL', { maximumFractionDigits: d == null ? 0 : d }); };
  var hora = function (ms) { return new Date(ms).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Santiago' }); };
  function hace(ms) {
    var m = Math.max(0, Math.round((Date.now() - ms) / 60e3));
    if (m < 1) return b('recién', 'just now', 'proprio ora');
    if (m < 60) return b('hace ' + m + ' min', m + ' min ago', m + ' min fa');
    var h = Math.floor(m / 60); return b('hace ' + h + ' h ' + (m % 60) + ' min', h + ' h ' + (m % 60) + ' min ago', h + ' h ' + (m % 60) + ' min fa');
  }
  var TEND = { sube: ['↗', 'subiendo', 'rising', 'in aumento'], baja: ['↘', 'bajando', 'falling', 'in calo'], estable: ['→', 'estable', 'steady', 'stabile'] };

  // El servidor entrega el clima en español (api/_caudal.js, CLIMA): aquí van sus traducciones.
  var CLIMA = {
    'Despejado': ['Clear', 'Sereno'], 'Mayormente despejado': ['Mostly clear', 'Prevalentemente sereno'], 'Parcialmente nublado': ['Partly cloudy', 'Parzialmente nuvoloso'],
    'Nublado': ['Cloudy', 'Nuvoloso'], 'Neblina': ['Fog', 'Nebbia'], 'Llovizna': ['Drizzle', 'Pioviggine'], 'Lluvia débil': ['Light rain', 'Pioggia debole'],
    'Lluvia': ['Rain', 'Pioggia'], 'Lluvia fuerte': ['Heavy rain', 'Pioggia forte'], 'Lluvia helada': ['Freezing rain', 'Pioggia gelata'], 'Nieve débil': ['Light snow', 'Neve debole'],
    'Nieve': ['Snow', 'Neve'], 'Nieve fuerte': ['Heavy snow', 'Neve forte'], 'Chubascos': ['Showers', 'Rovesci'], 'Chubascos fuertes': ['Heavy showers', 'Rovesci forti'],
    'Chubascos de nieve': ['Snow showers', 'Rovesci di neve'], 'Tormenta': ['Thunderstorm', 'Temporale'], 'Tormenta con granizo': ['Thunderstorm with hail', 'Temporale con grandine']
  };
  function clima(t) { var c = CLIMA[t]; return c ? b(t, c[0], c[1]) : esc(t || ''); }

  // ---------- cinta
  function pintarCinta() {
    if (!D || !D.estado) { cinta.hidden = true; return; }
    var ok = D.estado === 'habilitado', n = NIV[D.nivel];
    var frase = ok
      ? b('Rafting habilitado', 'Rafting open', 'Rafting aperto') + ' <i>·</i> ' + b('Río Maipo en nivel ' + n.es.toLowerCase(), 'Maipo River ' + n.en.toLowerCase(), 'Fiume Maipo a livello ' + n.it.toLowerCase()) + (D.valor != null ? ' <i>·</i> ' + num(D.valor) + ' m³/s' : '') + ' <i>·</i> ' + b('Reserva hoy', 'Book today', 'Prenota oggi')
      : b('Rafting suspendido', 'Rafting suspended', 'Rafting sospeso') + ' <i>·</i> ' + (D.motivo === 'jornada' ? b('Hoy no hay bajadas por las condiciones del río', 'No trips today due to river conditions', 'Oggi niente discese per le condizioni del fiume') : b('Volvemos apenas el río baje', 'We are back as soon as the river drops', 'Riprendiamo appena il fiume scende')) + (D.valor != null ? ' <i>·</i> ' + num(D.valor) + ' m³/s' : '');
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
    h += '<div class="rio-top"><span class="rio-vivo"><b></b>' + b('En vivo · Río Maipo', 'Live · Maipo River', 'In diretta · Fiume Maipo') + '</span><span class="rio-hace">' + b('Medido ', 'Measured ', 'Misurato ') + (e.medidoEn ? hace(e.medidoEn) : '–') + (D.viejo ? ' · ' + b('sin conexión con la fuente', 'source offline', 'fonte non raggiungibile') : '') + '</span></div>';
    h += '<p class="rio-est"><b>' + b('Estación ', 'Station ', 'Stazione ') + esc(e.nombre) + '</b> · ' + b(esc(e.donde), 'upstream of San Alfonso', 'a monte di San Alfonso') + '</p>';
    h += '<div class="rio-dato"><div class="rio-num"><strong>' + num(valor) + '</strong><span>m³/s</span>' + (t ? '<em class="rio-t ' + e.tendencia + '" title="Últimas 3 horas">' + t[0] + ' ' + b(t[1], t[2], t[3]) + '</em>' : '') + '</div>';
    if (n) h += '<span class="rio-nivel" style="--c:' + n.c + '">' + b('Nivel ' + n.es, n.en + ' level', 'Livello ' + n.it.toLowerCase()) + '</span>';
    h += '<p class="rio-litros">' + b('≈ ' + num(valor != null ? valor * 1000 : null) + ' litros de agua por segundo', '≈ ' + num(valor != null ? valor * 1000 : null) + ' litres of water per second', '≈ ' + num(valor != null ? valor * 1000 : null) + ' litri d’acqua al secondo') + (esNivel && D.ajustado ? ' · ' + b('corregido hoy por nuestros guías', 'adjusted today by our guides', 'corretto oggi dalle nostre guide') : '') + '</p>';
    h += '</div>';

    // Medidor por zonas (solo en la estación donde se mide el nivel y si hay umbrales)
    var u = D.umbrales;
    if (u && esNivel) {
      var max = u.critico * 1.3, lim = [0, u.alto, u.critico, max];
      var zonas = ORDEN.map(function (k, i) { return { k: k, a: lim[i], z: lim[i + 1] }; }).filter(function (z) { return z.z > z.a; });
      var pos = valor == null ? null : Math.max(0, Math.min(100, valor / max * 100));
      var vista = zonaVista || D.nivel || 'bajo';
      h += '<div class="rio-medidor"><div class="rio-barra">' + zonas.map(function (z) {
        return '<button type="button" class="rio-zona' + (z.k === vista ? ' on' : '') + '" data-zona="' + z.k + '" style="flex:' + (z.z - z.a) + ';--c:' + NIV[z.k].c + '"><span>' + b(NIV[z.k].es, NIV[z.k].en, NIV[z.k].it) + '</span></button>';
      }).join('') + (pos == null ? '' : '<div class="rio-marca" style="--p:' + pos + '%"><b>' + num(valor) + '</b></div>') + '</div>';
      h += '<div class="rio-escala">' + [u.alto, u.critico].map(function (v) { return v ? '<span style="left:' + (v / max * 100) + '%">' + num(v) + '</span>' : ''; }).join('') + '</div>';
      var nz = NIV[vista];
      h += '<p class="rio-expl" style="--c:' + nz.c + '"><b>' + b(nz.es, nz.en, nz.it) + (vista === D.nivel ? b(' · ahora', ' · now', ' · adesso') : '') + '</b> ' + b(nz.txt_es, nz.txt_en, nz.txt_it) + '</p>';
      h += '<p class="rio-ayuda">' + b('Toca cada color para ver qué significa ese nivel.', 'Tap each colour to see what that level means.', 'Tocca ogni colore per vedere cosa significa quel livello.') + '</p></div>';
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
      h += '<button type="button" class="rio-ver" data-graf aria-expanded="' + verGraf + '">' + (verGraf ? b('Ocultar las últimas 24 horas', 'Hide the last 24 hours', 'Nascondi le ultime 24 ore') : b('Ver cómo ha cambiado en las últimas 24 horas', 'See how it changed in the last 24 hours', 'Vedi com’è cambiato nelle ultime 24 ore')) + ' <span aria-hidden="true">' + (verGraf ? '▴' : '▾') + '</span></button>';
      if (verGraf) {
      h += '<div class="rio-graf"><div class="rio-graf-tit">' + b('Últimas 24 horas', 'Last 24 hours', 'Ultime 24 ore') + '<span class="rio-tip" aria-live="polite"></span></div>';
      h += '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" class="rio-svg" role="img" aria-label="Caudal de las últimas 24 horas">';
      h += '<defs><linearGradient id="rioG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7cc4ff" stop-opacity=".45"/><stop offset="1" stop-color="#7cc4ff" stop-opacity="0"/></linearGradient></defs>';
      if (u && esNivel) h += linea(u.alto, NIV.alto.c) + linea(u.critico, NIV.critico.c);
      h += '<path d="' + d + 'L' + W + ' ' + H + 'L0 ' + H + 'Z" fill="url(#rioG)"/><path d="' + d + '" fill="none" stroke="#bfe3ff" stroke-width="2.5" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>';
      h += '<line class="rio-cursor" x1="0" x2="0" y1="0" y2="' + H + '" stroke="#fff" stroke-width="1" vector-effect="non-scaling-stroke" opacity="0"/><circle class="rio-pt" r="5" cx="' + X(s[s.length - 1][0]) + '" cy="' + Y(s[s.length - 1][1]) + '" fill="#fff"/></svg>';
      h += '<div class="rio-ejes"><span>' + b('hace 24 h', '24 h ago', '24 h fa') + '</span><span>' + num(Math.min.apply(null, vs)) + '–' + num(Math.max.apply(null, vs)) + ' m³/s</span><span>' + b('ahora', 'now', 'adesso') + '</span></div></div>';
      panel._serie = { s: s, X: X, Y: Y, W: W };
      } else panel._serie = null;
    } else panel._serie = null;

    h += '<p class="rio-pie">' + b('Datos de la DGA (provisorios) vía ', 'DGA provisional data via ', 'Dati provvisori della DGA tramite ') + '<a href="' + esc(D.web) + '" target="_blank" rel="noopener">chilewaterlevels.com</a> · ' + b('se actualiza solo cada 5 minutos', 'updates every 5 minutes', 'si aggiorna da solo ogni 5 minuti') + (D.clima && D.clima.temp != null ? ' · San Alfonso ' + num(D.clima.temp, 1) + '° ' + clima(D.clima.texto) : '') + '</p>';
    panel.innerHTML = h;
    panel.hidden = false;
  }

  // Interacción: pestañas de estación, zonas del medidor y cursor sobre el gráfico
  panel.addEventListener('click', function (ev) {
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
      .then(function (d) { D = d; D._t = Date.now(); est = 'ingenio'; if (!d.estaciones || !d.estaciones.ingenio) d.estaciones = null; pintarCinta(); pintarPanel(); })
      .catch(function () { if (!D) { cinta.hidden = true; panel.hidden = true; } });
  }
  cargar();
  setInterval(function () { if (!document.hidden) cargar(); }, REFRESCO);
  document.addEventListener('visibilitychange', function () { if (!document.hidden && D && Date.now() - (D._t || 0) > 60e3) cargar(); });
  setInterval(function () { if (D && !document.hidden) pintarPanel(); }, 60e3); // "hace X min" al día
})();
