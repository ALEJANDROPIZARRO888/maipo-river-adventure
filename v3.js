/* Río que recorre el costado de la página (escritorio ancho) con una balsa que baja según el scroll.
   Un punto por sección: se pinta naranjo cuando la balsa ya pasó. Solo decorativo (aria-hidden). */
(function () {
  var page = document.getElementById('page');
  var hero = document.querySelector('.hero');
  if (!page || !hero || !window.SVGElement) return;
  var NS = 'http://www.w3.org/2000/svg';
  var quieto = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var svg, camino, balsa, hitos = [], largo = 0, ancho = 84, top0 = 0, alto = 0;

  function el(n, a) { var e = document.createElementNS(NS, n); for (var k in a) e.setAttribute(k, a[k]); return e; }

  function armar() {
    if (window.innerWidth < 1320) { if (svg) svg.style.display = 'none'; return; }
    var pie = document.querySelector('.pie');
    top0 = hero.offsetTop + hero.offsetHeight - 20;
    alto = (pie ? pie.offsetTop : page.scrollHeight) - top0 - 40;
    if (alto < 400) return;
    if (!svg) {
      svg = el('svg', { 'class': 'rio-lateral', 'aria-hidden': 'true', focusable: 'false' });
      page.appendChild(svg);
    }
    svg.style.display = '';
    svg.style.top = top0 + 'px';
    // Centrado en el margen libre a la izquierda del contenido (.wrap mide 1200 px + 36 px de relleno)
    svg.style.left = Math.max(8, Math.round(((window.innerWidth - 1200) / 2 + 36 - ancho) / 2)) + 'px';
    svg.setAttribute('width', ancho); svg.setAttribute('height', alto);
    svg.setAttribute('viewBox', '0 0 ' + ancho + ' ' + alto);
    while (svg.firstChild) svg.removeChild(svg.firstChild);

    // Meandro suave: curvas alternadas cada ~220 px
    var x0 = ancho / 2, amp = 20, paso = 220, d = 'M' + x0 + ' 0';
    for (var y = 0, i = 0; y < alto; y += paso, i++) {
      var y2 = Math.min(alto, y + paso), lado = i % 2 ? -1 : 1;
      d += ' C' + (x0 + lado * amp) + ' ' + (y + paso * 0.35) + ' ' + (x0 + lado * amp) + ' ' + (y + paso * 0.65) + ' ' + x0 + ' ' + y2;
    }
    svg.appendChild(el('path', { d: d, 'class': 'cauce' }));
    camino = el('path', { d: d, 'class': 'corriente' });
    svg.appendChild(camino);
    largo = camino.getTotalLength();

    // Un hito por sección
    hitos = [];
    document.querySelectorAll('#page main > section').forEach(function (s) {
      if (s === hero) return;
      var yy = s.offsetTop - top0 + 40;
      if (yy < 10 || yy > alto - 10) return;
      var p = punto(yy);
      var c = el('circle', { cx: p.x, cy: p.y, r: 7, 'class': 'hito' });
      svg.appendChild(c); hitos.push({ y: yy, c: c });
    });

    // Balsa: casco naranjo con remos
    balsa = el('g', { 'class': 'balsa' });
    balsa.appendChild(el('ellipse', { cx: 0, cy: 0, rx: 9, ry: 16, fill: '#f59200', stroke: '#16181d', 'stroke-width': 2 }));
    balsa.appendChild(el('line', { x1: -18, y1: -3, x2: 18, y2: 3, stroke: '#16181d', 'stroke-width': 2.5, 'stroke-linecap': 'round' }));
    balsa.appendChild(el('circle', { cx: 0, cy: -6, r: 3.2, fill: '#1b5fa8' }));
    balsa.appendChild(el('circle', { cx: 0, cy: 5, r: 3.2, fill: '#1b5fa8' }));
    svg.appendChild(balsa);
    mover();
  }

  // Punto del camino a una altura dada (búsqueda binaria sobre la longitud)
  function punto(yy) {
    var a = 0, b = largo, p;
    for (var k = 0; k < 22; k++) { var m = (a + b) / 2; p = camino.getPointAtLength(m); if (p.y < yy) a = m; else b = m; }
    return camino.getPointAtLength((a + b) / 2);
  }

  function mover() {
    if (!svg || svg.style.display === 'none' || !largo) return;
    var yy = window.scrollY + window.innerHeight * 0.5 - top0;
    yy = Math.max(0, Math.min(alto, yy));
    var p = punto(yy), q = punto(Math.min(alto, yy + 6));
    var ang = Math.atan2(q.y - p.y, q.x - p.x) * 180 / Math.PI - 90;
    balsa.setAttribute('transform', 'translate(' + p.x.toFixed(1) + ' ' + p.y.toFixed(1) + ') rotate(' + ang.toFixed(1) + ') scale(1.35)');
    hitos.forEach(function (h) { h.c.classList.toggle('paso-ok', h.y <= yy); });
  }

  var pend = false;
  window.addEventListener('scroll', function () {
    if (pend) return; pend = true;
    requestAnimationFrame(function () { pend = false; mover(); });
  }, { passive: true });
  var t;
  function rearmar() { clearTimeout(t); t = setTimeout(armar, 150); }
  window.addEventListener('resize', rearmar);
  window.addEventListener('load', rearmar);
  if (window.ResizeObserver) new ResizeObserver(rearmar).observe(document.body);
  armar();
  if (quieto && svg) svg.querySelectorAll('.corriente').forEach(function (c) { c.style.animation = 'none'; });
})();
