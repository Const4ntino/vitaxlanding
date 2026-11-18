/* =========================================================
   VITAX — Landing page · interacciones
   ========================================================= */
(() => {
  'use strict';

  /* ---------- Configuración ----------
     TODO: reemplazar por el número real de WhatsApp Business
     (código de país + número, sin "+" ni espacios). */
  const CONFIG = {
    whatsappNumber: '51900000000',
  };

  const $ = (sel, ctx = document) => ctx.querySelector(sel);
  const $$ = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- Enlaces de WhatsApp ---------- */
  $$('[data-wa]').forEach((a) => {
    const msg = a.dataset.wa.trim();
    a.href = `https://wa.me/${CONFIG.whatsappNumber}${msg ? `?text=${encodeURIComponent(msg)}` : ''}`;
    a.target = '_blank';
    a.rel = 'noopener';
  });

  /* ---------- Navbar: estado al hacer scroll + botón flotante ---------- */
  const nav = $('#nav');
  const hero = $('.hero');
  const fab = $('.fab');

  const onScroll = () => {
    const y = window.scrollY;
    nav.classList.toggle('is-scrolled', y > 8);
    if (fab) fab.classList.toggle('is-visible', y > (hero ? hero.offsetHeight * 0.6 : 500));
  };
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });

  /* ---------- Menú móvil ---------- */
  const toggle = $('.nav__toggle');
  const menu = $('#mobile-menu');

  const setMenu = (open) => {
    nav.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Cerrar menú' : 'Abrir menú');
    $('use', toggle).setAttribute('href', open ? '#i-close' : '#i-menu');
  };

  toggle.addEventListener('click', () => setMenu(!nav.classList.contains('is-open')));
  menu.addEventListener('click', (e) => { if (e.target.closest('a')) setMenu(false); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && nav.classList.contains('is-open')) {
      setMenu(false);
      toggle.focus();
    }
  });
  document.addEventListener('click', (e) => {
    if (nav.classList.contains('is-open') && !nav.contains(e.target)) setMenu(false);
  });
  window.matchMedia('(min-width: 901px)').addEventListener('change', (e) => { if (e.matches) setMenu(false); });

  /* ---------- Enlace activo según la sección visible ---------- */
  const navLinks = $$('.nav__links a[href^="#"]');
  if ('IntersectionObserver' in window) {
    const spy = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const id = `#${entry.target.id}`;
        navLinks.forEach((l) => l.classList.toggle('is-active', l.getAttribute('href') === id));
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    $$('main > section[id]').forEach((s) => spy.observe(s));
  }

  /* ---------- Filtros de demos ---------- */
  const filterBtns = $$('.filter');
  const demos = $$('.demo');
  const status = $('#demo-status');
  const countFor = (f) => (f === 'all' ? demos.length : demos.filter((d) => d.dataset.category === f).length);

  filterBtns.forEach((btn) => {
    const count = $('.filter__count', btn);
    if (count) count.textContent = countFor(btn.dataset.filter);

    btn.addEventListener('click', () => {
      const f = btn.dataset.filter;
      filterBtns.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));

      let i = 0;
      demos.forEach((d) => {
        const show = f === 'all' || d.dataset.category === f;
        d.hidden = !show;
        d.classList.remove('is-entering');
        if (show && !reduceMotion) {
          d.style.animationDelay = `${i++ * 70}ms`;
          void d.offsetWidth; // reinicia la animación
          d.classList.add('is-entering');
        }
      });

      const n = countFor(f);
      status.textContent = `Mostrando ${n} ${n === 1 ? 'demo' : 'demos'}${f === 'all' ? '' : ` de ${btn.firstChild.textContent.trim()}`}.`;
    });
  });

  /* ---------- Copiar credenciales (1-click) ---------- */
  const toast = $('#toast');
  const toastText = $('span', toast);
  let toastTimer;

  const showToast = (msg, ok = true) => {
    toastText.textContent = msg;
    $('use', toast).setAttribute('href', ok ? '#i-check' : '#i-close');
    toast.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('is-visible'), 2200);
  };

  const copyText = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Respaldo para contextos sin Clipboard API (p. ej. file:// en algunos navegadores)
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;';
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      ta.remove();
      return ok;
    }
  };

  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-copy]');
    if (!btn) return;
    const value = btn.dataset.copy;
    const ok = await copyText(value);
    if (!ok) {
      showToast('No se pudo copiar. Selecciona el texto manualmente.', false);
      return;
    }
    const use = $('use', btn);
    btn.classList.add('is-copied');
    use.setAttribute('href', '#i-check');
    showToast(`${btn.dataset.copyLabel || 'Texto'} copiado: ${value}`);
    setTimeout(() => {
      btn.classList.remove('is-copied');
      use.setAttribute('href', '#i-copy');
    }, 1600);
  });

  /* ---------- FAQ (acordeón, uno abierto a la vez) ---------- */
  const faqItems = $$('.faq__item');
  const setFaq = (item, open) => {
    item.classList.toggle('is-open', open);
    $('.faq__trigger', item).setAttribute('aria-expanded', String(open));
  };
  faqItems.forEach((item) => {
    $('.faq__trigger', item).addEventListener('click', () => {
      const open = !item.classList.contains('is-open');
      faqItems.forEach((other) => { if (other !== item) setFaq(other, false); });
      setFaq(item, open);
    });
  });

  /* ---------- Aparición al hacer scroll ---------- */
  const revealEls = $$('[data-reveal]');
  if ('IntersectionObserver' in window && !reduceMotion) {
    const reveal = new IntersectionObserver((entries, obs) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-visible');
        obs.unobserve(entry.target);
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.05 });
    revealEls.forEach((el) => reveal.observe(el));
  } else {
    revealEls.forEach((el) => el.classList.add('is-visible'));
  }

  /* ---------- Año del footer ---------- */
  const year = $('#year');
  if (year) year.textContent = new Date().getFullYear();
})();
