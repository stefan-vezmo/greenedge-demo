/* GreenEdge — hero
   1. Layout is pure CSS: the photo is object-fit: cover, and each .stage is
      the same box, so the lawn outlines (in photo pixels) always line up.
      Desktop and phones have their own photo + stage; JS only keeps line
      widths / handle sizes constant in screen pixels on the visible one.
   2. Load: headline lines rise, the outlines draw themselves, handles +
      labels appear, the m² labels count up.
   3. Scroll (GSAP): the photo zooms into the back lawn, then "210 m²". */

// footer: current year
document.querySelectorAll('.footer__year').forEach((el) => { el.textContent = new Date().getFullYear(); });

(function () {
  const root = document.documentElement;
  const hero = document.querySelector('.hero');
  const media = hero.querySelector('.media');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const parse = (el) => el.getAttribute('d').match(/[\d.]+\s+[\d.]+/g).map((p) => p.split(/\s+/).map(Number));

  const stages = [...hero.querySelectorAll('.stage')].map((el) => {
    const strokes = [...el.querySelectorAll('.lawn__stroke')];
    const shapes = strokes.map(parse);
    const z = shapes[0]; // Zone 01: where the scroll zoom heads
    return {
      el,
      strokes,
      shapes,
      handles: el.querySelector('.lawn__handles'),
      imgW: el.querySelector('svg').viewBox.baseVal.width,
      zoneBox: {
        x0: Math.min(...z.map((p) => p[0])), x1: Math.max(...z.map((p) => p[0])),
        y0: Math.min(...z.map((p) => p[1])), y1: Math.max(...z.map((p) => p[1])),
      },
    };
  });

  // ---------- handles: one per corner, appearing as the stroke reaches it ----------
  stages.forEach(({ shapes, handles }) => shapes.forEach((pts) => {
    const lens = pts.map((p, i) => {
      const q = pts[(i + 1) % pts.length];
      return Math.hypot(q[0] - p[0], q[1] - p[1]);
    });
    const total = lens.reduce((a, b) => a + b, 0);
    let run = 0;
    pts.forEach(([x, y], i) => {
      const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      r.dataset.x = x; r.dataset.y = y;
      r.style.setProperty('--d', (0.35 + 1.2 * (run / total)).toFixed(3) + 's');
      run += lens[i];
      handles.appendChild(r);
    });
  }));

  const copy = hero.querySelector('.hero__copy');
  const logo = hero.querySelector('.logo');

  let scale = 1;            // screen px per photo px
  let zonePx = { w: 1, h: 1 };

  function layout() {
    const S = stages.find((s) => s.el.clientWidth > 0);
    if (!S) return;
    const { el: stage, strokes, handles, zoneBox } = S;
    scale = stage.clientWidth / S.imgW;
    const u = 1 / scale;
    strokes.forEach((s) => s.setAttribute('stroke-width', 2 * u));
    const hs = (hero.clientWidth <= 720 ? 7 : 8) * u;
    handles.querySelectorAll('rect').forEach((r) => {
      r.setAttribute('x', r.dataset.x - hs / 2);
      r.setAttribute('y', r.dataset.y - hs / 2);
      r.setAttribute('width', hs);
      r.setAttribute('height', hs);
      r.setAttribute('stroke-width', 1.5 * u);
    });

    placeCopy(stage);

    // zoom origin = centre of Zone 01 on screen
    const ox = stage.offsetLeft + ((zoneBox.x0 + zoneBox.x1) / 2) * scale;
    const oy = stage.offsetTop + ((zoneBox.y0 + zoneBox.y1) / 2) * scale;
    media.style.transformOrigin = `${ox}px ${oy}px`;
    zonePx = { w: (zoneBox.x1 - zoneBox.x0) * scale, h: (zoneBox.y1 - zoneBox.y0) * scale };
  }

  // ---------- phones: text block inside the plain lawn ----------
  // The mobile stage carries data-copy-box="top,bottom,left,right": the open
  // lawn above the house, in photo pixels. The block starts ~120px below the
  // logo, but is pulled up if needed so it never reaches the roof outline,
  // and is inset from the side outlines.
  function placeCopy(stage) {
    if (!stage.dataset.copyBox) {
      copy.style.removeProperty('--copy-top');
      copy.style.removeProperty('--copy-left');
      copy.style.removeProperty('--copy-right');
      return;
    }
    const [t, b, l, r] = stage.dataset.copyBox.split(',').map(Number);
    const w = hero.clientWidth;
    const gap = 16;
    const pad = parseFloat(getComputedStyle(copy).getPropertyValue('--pad')) || 20;
    const x0 = stage.offsetLeft + l * scale, x1 = stage.offsetLeft + r * scale;
    const y0 = stage.offsetTop + t * scale, y1 = stage.offsetTop + b * scale;

    copy.style.setProperty('--copy-left', Math.max(pad, x0 + gap) + 'px');
    copy.style.setProperty('--copy-right', Math.max(pad, w - x1 + gap) + 'px');

    const logoBottom = logo.getBoundingClientRect().bottom - hero.getBoundingClientRect().top;
    const h = copy.offsetHeight;
    const wanted = logoBottom + 120;
    const latest = y1 - h - gap;                       // last spot clear of the roof line
    const earliest = Math.max(logoBottom + 20, y0 + gap); // clear of logo + top outline
    copy.style.setProperty('--copy-top', Math.max(earliest, Math.min(wanted, latest)) + 'px');
  }

  // ---------- m² counters ----------
  function countUp(el, delay) {
    const to = +el.dataset.to;
    if (reduceMotion.matches) { el.textContent = to; return; }
    el.textContent = '0';
    const dur = 1100;
    setTimeout(() => {
      const t0 = performance.now();
      const tick = (t) => {
        const p = Math.min((t - t0) / dur, 1);
        el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3)));
        if (p < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }, delay);
  }

  layout();
  window.addEventListener('resize', layout);

  // start the load sequence once fonts are in (avoids a reflow mid-reveal)
  const fontsReady = document.fonts
    ? Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1200))])
    : Promise.resolve();
  fontsReady.then(() => {
    layout();
    root.classList.add('is-ready');
    hero.querySelectorAll('.count').forEach((el, i) => countUp(el, 1550 + i * 120));
  });

  // ---------- scroll: zoom into the back lawn, then the total ----------
  if (reduceMotion.matches || !window.gsap || !window.ScrollTrigger) {
    root.classList.add('is-static');
    return;
  }

  gsap.registerPlugin(ScrollTrigger);
  // iPhone Safari: the address bar showing/hiding resizes the viewport; don't
  // recalculate every trigger (and jump the page) for that.
  ScrollTrigger.config({ ignoreMobileResize: true });

  const zoomTo = () => {
    const fill = Math.max(hero.clientWidth / zonePx.w, hero.clientHeight / zonePx.h) * 0.95;
    return Math.min(2.6, Math.max(1.35, fill));
  };

  const tl = gsap.timeline({
    defaults: { ease: 'none' },
    scrollTrigger: {
      trigger: hero,
      start: 'top top',
      end: '+=170%',
      pin: true,
      scrub: 0.6,
      invalidateOnRefresh: true,
    },
  });

  tl
    // survey annotations step aside first
    .to('.notes', { opacity: 0, duration: 0.12 }, 0)
    .to('.survey', { opacity: 0, duration: 0.2 }, 0.05)
    .to('.hero__scroll', { opacity: 0, duration: 0.1 }, 0)
    // headline + CTA fade out as the photo takes over
    // all hero text (headline, subline, buttons) leaves as one group,
    // fully hidden well before the 210 m² moment
    .to('.hero__copy', { autoAlpha: 0, y: -24, duration: 0.3 }, 0.08)
    // the photo grows into the lawn and the green wash lifts
    .fromTo(media, { scale: 1 }, { scale: zoomTo, duration: 0.62, ease: 'power2.in' }, 0)
    .to('.shade', { opacity: 0.35, duration: 0.5 }, 0.05)
    // darken a touch, then the big number
    .to('.scrim', { opacity: 1, duration: 0.15 }, 0.6)
    .fromTo('.reveal',
      { opacity: 0, scale: 0.94 },
      { opacity: 1, scale: 1, duration: 0.2, ease: 'power2.out' }, 0.68)
    .to({}, { duration: 0.12 }); // short hold before unpinning

  // If the user switches reduced-motion on mid-session, drop the effect.
  reduceMotion.addEventListener('change', (e) => {
    if (e.matches) {
      if (tl.scrollTrigger) tl.scrollTrigger.kill(); // hero only; how.js handles its own
      tl.progress(0).kill();
      gsap.set('.media', { clearProps: 'all' });
      root.classList.add('is-static');
    }
  });
})();
