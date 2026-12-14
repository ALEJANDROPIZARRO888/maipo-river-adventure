// Rediseño v2: sombra del encabezado al bajar, menú que se cierra con Escape y aparición suave de bloques al hacer scroll.
(function () {
  'use strict';
  var hd = document.querySelector('.hd');
  function sombra() { if (hd) hd.classList.toggle('con-sombra', window.pageYOffset > 10); }
  window.addEventListener('scroll', sombra, { passive: true }); sombra();

  var menu = document.getElementById('mobileMenu'), ham = document.getElementById('navHam');
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && menu && menu.style.display === 'flex') { menu.style.display = 'none'; if (ham) ham.setAttribute('aria-expanded', 'false'); }
  });

  if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  document.documentElement.classList.add('js');
  var piezas = document.querySelectorAll('.card, .stats > div, .seg-i, .paso, .pack, .gal figure, .emp-txt, .nos-fotos, .faq details, .titulo, .grad');
  var obs = new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('visto'); obs.unobserve(e.target); } });
  }, { rootMargin: '0px 0px -8% 0px' });
  Array.prototype.forEach.call(piezas, function (el, i) { el.classList.add('sube'); el.style.transitionDelay = (i % 4) * 0.07 + 's'; obs.observe(el); });
})();
