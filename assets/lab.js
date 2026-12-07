/* PPGA Interativo · comportamento comum das páginas do site (cabeçalho, menu, revelação) */
(() => {
  const hdr = document.getElementById('hdr');
  if (!hdr) return;
  const hero = document.querySelector('.hero, .page-hero');
  if (!hdr.classList.contains('bar')) {
    const onScroll = () => hdr.classList.toggle('solid', scrollY > (hero ? hero.offsetHeight - 90 : -1));
    addEventListener('scroll', onScroll, {passive: true}); onScroll();
  }
  const en = document.documentElement.lang === 'en';
  const btn = document.getElementById('menuBtn');
  btn.addEventListener('click', () => {
    const o = hdr.classList.toggle('open');
    btn.setAttribute('aria-expanded', o);
    btn.textContent = o ? (en ? 'Close' : 'Fechar') : 'Menu';
  });
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), {threshold: .12});
  document.querySelectorAll('.reveal').forEach((el, i) => { el.style.transitionDelay = (i % 3) * 90 + 'ms'; io.observe(el); });
})();
