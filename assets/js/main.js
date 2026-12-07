'use strict';

// Native scrolling handles touch and trackpads; controls only choose a destination.
const projectCarousel = document.querySelector('.project-carousel');
if (projectCarousel) {
  const track = projectCarousel.querySelector('.projects-grid');
  const cards = [...track.querySelectorAll('.project-card')];
  const controls = projectCarousel.querySelector('.carousel-controls');
  const previous = projectCarousel.querySelector('.carousel-prev');
  const next = projectCarousel.querySelector('.carousel-next');
  const pagination = projectCarousel.querySelector('.carousel-pagination');
  const status = projectCarousel.querySelector('.carousel-status');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let pages = [];
  let activePage = 0;
  let visibleCount = 1;
  let hovered = false;
  let focused = false;
  let visible = false;
  let timer = 0;
  let scrollFrame = 0;
  let touching = false;

  const schedule = () => {
    clearTimeout(timer);
    const playing = !reduced.matches && !hovered && !focused && !touching && visible && !document.hidden && pages.length > 1;
    projectCarousel.dataset.autoplay = playing ? 'playing' : 'paused';
    status.setAttribute('aria-live', playing ? 'off' : 'polite');
    if (playing) timer = setTimeout(() => goTo((activePage + 1) % pages.length, { automatic: true }), 6000);
  };
  const render = () => {
    previous.disabled = activePage === 0;
    next.disabled = activePage === pages.length - 1;
    [...pagination.children].forEach((dot, index) => {
      if (index === activePage) dot.setAttribute('aria-current', 'true');
      else dot.removeAttribute('aria-current');
    });
    const first = pages[activePage]?.index || 0;
    const message = `Projects ${first + 1} to ${Math.min(first + visibleCount, cards.length)} of ${cards.length}`;
    if (status.textContent !== message) status.textContent = message;
    const dot = pagination.children[activePage];
    if (dot) pagination.scrollTo({ left: dot.offsetLeft - pagination.offsetLeft - (pagination.clientWidth - dot.offsetWidth) / 2, behavior: 'auto' });
  };
  const goTo = (index, { automatic = false, smooth = true } = {}) => {
    activePage = Math.max(0, Math.min(index, pages.length - 1));
    track.scrollTo({ left: pages[activePage].left, behavior: reduced.matches || !smooth || (automatic && activePage === 0) ? 'auto' : 'smooth' });
    render();
    schedule();
  };
  const rebuild = () => {
    if (!cards.length) return;
    const style = getComputedStyle(track);
    const gap = parseFloat(style.columnGap);
    const width = track.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const cardWidth = cards[0].getBoundingClientRect().width;
    const oldIndex = pages[activePage]?.index || 0;
    visibleCount = Math.max(1, Math.min(cards.length, Math.round((width + gap) / (cardWidth + gap))));
    pages = [];
    for (let index = 0; index < cards.length; index += visibleCount) {
      const start = Math.min(index, cards.length - visibleCount);
      if (pages.at(-1)?.index !== start) pages.push({ index: start, left: cards[start].offsetLeft - cards[0].offsetLeft });
    }
    pagination.replaceChildren();
    pages.forEach((page, index) => {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'carousel-dot';
      dot.setAttribute('aria-controls', track.id);
      dot.setAttribute('aria-label', `Show projects ${page.index + 1} to ${Math.min(page.index + visibleCount, cards.length)} of ${cards.length}`);
      dot.addEventListener('click', event => goTo(index, { smooth: event.detail > 0 }));
      pagination.append(dot);
    });
    controls.hidden = pages.length < 2;
    goTo(pages.reduce((best, page, index) => Math.abs(page.index - oldIndex) < Math.abs(pages[best].index - oldIndex) ? index : best, 0), { smooth: false });
  };
  previous.addEventListener('click', event => goTo(activePage - 1, { smooth: event.detail > 0 }));
  next.addEventListener('click', event => goTo(activePage + 1, { smooth: event.detail > 0 }));
  projectCarousel.addEventListener('pointerdown', schedule);
  projectCarousel.addEventListener('wheel', schedule, { passive: true });
  projectCarousel.addEventListener('keydown', () => { focused = true; schedule(); });
  projectCarousel.addEventListener('pointerenter', event => { if (event.pointerType === 'mouse') { hovered = true; schedule(); } });
  projectCarousel.addEventListener('pointerleave', event => { if (event.pointerType === 'mouse') { hovered = false; schedule(); } });
  projectCarousel.addEventListener('focusin', event => { focused = event.target.matches(':focus-visible'); schedule(); });
  projectCarousel.addEventListener('focusout', event => { if (!projectCarousel.contains(event.relatedTarget)) { focused = false; schedule(); } });
  track.addEventListener('touchstart', () => { touching = true; schedule(); }, { passive: true });
  const releaseTouch = event => {
    touching = event.touches.length > 0;
    schedule();
  };
  track.addEventListener('touchend', releaseTouch, { passive: true });
  track.addEventListener('touchcancel', releaseTouch, { passive: true });
  track.addEventListener('keydown', event => {
    if (event.target !== track) return;
    const destinations = { ArrowLeft: activePage - 1, ArrowRight: activePage + 1, Home: 0, End: pages.length - 1 };
    if (event.key in destinations) { event.preventDefault(); goTo(destinations[event.key], { smooth: false }); }
  });
  track.addEventListener('scroll', () => {
    schedule();
    if (scrollFrame) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = 0;
      activePage = pages.reduce((best, page, index) => Math.abs(page.left - track.scrollLeft) < Math.abs(pages[best].left - track.scrollLeft) ? index : best, 0);
      render();
    });
  }, { passive: true });
  reduced.addEventListener('change', schedule);
  document.addEventListener('visibilitychange', schedule);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(entries => { visible = entries[0].isIntersecting; schedule(); }, { threshold: .2 }).observe(track);
  } else visible = true;
  projectCarousel.classList.add('is-enhanced');
  rebuild();
  let lastTrackWidth = track.clientWidth;
  if ('ResizeObserver' in window) new ResizeObserver(() => {
    if (track.clientWidth === lastTrackWidth) return;
    lastTrackWidth = track.clientWidth;
    rebuild();
  }).observe(track);
  else window.addEventListener('resize', rebuild);
}

// Pointer-only depth enriches the continuous CSS layers without resetting their animations.
const portraitStage = document.querySelector('.portrait-stage');
if (portraitStage) {
  const surface = portraitStage.closest('.portrait');
  const finePointer = matchMedia('(hover: hover) and (pointer: fine)');
  const reducedPortraitMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let frame = 0;
  let bounds = null;
  let pointerX = 0;
  let pointerY = 0;

  const resetPortrait = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    bounds = null;
    portraitStage.classList.remove('is-active');
    portraitStage.style.removeProperty('transform');
  };
  surface.addEventListener('pointerenter', event => {
    if (event.pointerType === 'touch' || !finePointer.matches || reducedPortraitMotion.matches) return;
    bounds = surface.getBoundingClientRect();
    portraitStage.classList.add('is-active');
  });
  surface.addEventListener('pointermove', event => {
    if (!bounds || event.pointerType === 'touch') return;
    pointerX = event.clientX;
    pointerY = event.clientY;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (!bounds) return;
      const clamp = value => Math.max(-1, Math.min(1, value));
      const rotateY = clamp((pointerX - bounds.left - bounds.width / 2) / (bounds.width / 2)) * 3.2;
      const rotateX = -clamp((pointerY - bounds.top - bounds.height / 2) / (bounds.height / 2)) * 3.2;
      portraitStage.style.transform = `translateY(-4px) scale(1.02) rotateX(${rotateX.toFixed(2)}deg) rotateY(${rotateY.toFixed(2)}deg)`;
    });
  });
  surface.addEventListener('pointerleave', resetPortrait);
  finePointer.addEventListener('change', resetPortrait);
  reducedPortraitMotion.addEventListener('change', resetPortrait);
  window.addEventListener('blur', resetPortrait);
  document.addEventListener('visibilitychange', () => { if (document.hidden) resetPortrait(); });
}

// Native navigation also works without JavaScript.
const menu = document.querySelector('.mobile-menu');
if (menu) {
  menu.querySelectorAll('a').forEach(link => link.addEventListener('click', () => { menu.open = false; }));
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && menu.open) { menu.open = false; menu.querySelector('summary').focus(); }
  });
  document.addEventListener('click', event => { if (menu.open && !menu.contains(event.target)) menu.open = false; });
  matchMedia('(min-width: 761px)').addEventListener('change', event => { if (event.matches) menu.open = false; });
}
const navLinks = [...document.querySelectorAll('.desktop-nav a[href^="#"]')];
if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      navLinks.forEach(link => {
        if (link.hash === `#${entry.target.id}`) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
      });
    });
  }, { rootMargin: '-10% 0px -65% 0px', threshold: 0 });
  navLinks.forEach(link => { const target = document.getElementById(link.hash.slice(1)); if (target) observer.observe(target); });
}
const footer = document.querySelector('.site-footer');
const catToggle = document.querySelector('.cat-toggle');
if (footer && catToggle) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let paused = false;
  let visible = !('IntersectionObserver' in window);
  const update = () => {
    footer.classList.toggle('motion-paused', paused || reduced.matches || document.hidden || !visible);
    catToggle.disabled = reduced.matches;
    catToggle.setAttribute('aria-pressed', String(!paused && !reduced.matches));
  };
  catToggle.addEventListener('click', () => { paused = !paused; update(); });
  reduced.addEventListener('change', update);
  document.addEventListener('visibilitychange', update);
  if ('IntersectionObserver' in window) new IntersectionObserver(entries => { visible = entries[0].isIntersecting; update(); }, { rootMargin: '120px' }).observe(footer);
  update();
}
