/* GreenEdge — "How it works"
   The estimator app (.app) has three states, built as one GSAP timeline with
   labels s1 / s2 / s3:
     s1  the search bar types "14 Elm Street", the map zooms onto the house
     s2  the lawn outlines draw, the Zones panel fills in and counts to 210 m²
     s3  the price block appears at the bottom of the panel
   Desktop (≥ 768px): the whole section is pinned for ~80vh of scroll per
   step; scroll progress picks the active step and the timeline tweens to its
   label, so scrolling back up plays everything in reverse.
   Phones: no pinning. Each step gets its own copy of the app, which plays
   just its own state when it scrolls into view. */

(function () {
  const section = document.querySelector('.how');
  if (!section) return;

  const steps = [...section.querySelectorAll('.hstep')];
  const mainApp = section.querySelector('.how__visual .app');
  const QUERY = '14 Elm Street';
  const HOUSE = '1115 300'; // zoom target, photo pixels
  const STEP_VH = 0.8;      // scroll per step while pinned

  // ---------- handles + constant on-screen line widths ----------
  function prepApp(app) {
    const svg = app.querySelector('.app__svg');
    const vb = svg.viewBox.baseVal;
    const handles = app.querySelector('.app__handles');
    const strokes = [...app.querySelectorAll('.app__stroke')];
    handles.replaceChildren();
    strokes.forEach((p) => {
      p.getAttribute('d').match(/[\d.]+\s+[\d.]+/g).forEach((pt) => {
        const [x, y] = pt.split(/\s+/).map(Number);
        const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        r.dataset.x = x; r.dataset.y = y;
        handles.appendChild(r);
      });
    });
    const size = () => {
      const s = Math.max(svg.clientWidth / vb.width, svg.clientHeight / vb.height); // slice
      if (!s) return;
      const u = 1 / s;
      strokes.forEach((p) => p.setAttribute('stroke-width', 2.5 * u));
      const hs = 7 * u;
      handles.querySelectorAll('rect').forEach((r) => {
        r.setAttribute('x', r.dataset.x - hs / 2);
        r.setAttribute('y', r.dataset.y - hs / 2);
        r.setAttribute('width', hs);
        r.setAttribute('height', hs);
        r.setAttribute('stroke-width', 1.5 * u);
      });
    };
    size();
    if (window.ResizeObserver) new ResizeObserver(size).observe(svg);
  }

  prepApp(mainApp);

  // Without GSAP: every copy simply shows the finished state.
  if (!window.gsap || !window.ScrollTrigger) {
    steps.forEach((step) => {
      const a = mainApp.cloneNode(true);
      step.querySelector('.hstep__viz').appendChild(a);
      prepApp(a);
    });
    return;
  }

  gsap.registerPlugin(ScrollTrigger);

  // ---------- the three states as one labelled timeline ----------
  function buildTimeline(app) {
    const q = (s) => app.querySelector(s);
    const qa = (s) => [...app.querySelectorAll(s)];
    const cam = q('.app__cam');
    const query = q('.app__query');
    const pin = q('.app__pin');
    const empty = q('.app__empty');
    const zones = qa('.app__zone');
    const total = q('.app__total');
    const price = q('.app__price');
    const strokes = qa('.app__stroke');
    const fills = qa('.app__fill');
    const rects = qa('.app__handles rect');
    const nums = qa('.app__n'); // back lawn, front lawns, total

    const typed = { n: 0 };
    const showQuery = () => { query.textContent = QUERY.slice(0, Math.round(typed.n)); };
    const counters = nums.map((el) => {
      const c = { v: 0, to: +el.dataset.to };
      c.show = () => { el.textContent = Math.round(c.v); };
      return c;
    });

    // state 0: empty search, overview map, empty Zones panel
    gsap.set(cam, { scale: 1, svgOrigin: HOUSE });
    gsap.set(pin, { opacity: 0, scale: 0.4, transformOrigin: '50% 50%' });
    gsap.set(strokes, { strokeDashoffset: 100 });
    gsap.set([fills, rects], { opacity: 0 });
    gsap.set(empty, { autoAlpha: 1 });
    gsap.set(zones, { autoAlpha: 0, x: -8 });
    gsap.set(total, { opacity: 0.35 });
    gsap.set(price, { autoAlpha: 0, y: 16 });
    showQuery();
    counters.forEach((c) => c.show());

    const [cBack, cFront, cTotal] = counters;
    const count = (c, dur) => ({ v: c.to, duration: dur, ease: 'power1.out', onUpdate: c.show });

    return gsap.timeline({ paused: true })
      // 1 · find your address
      .to(typed, { n: QUERY.length, duration: 1, ease: 'none', onUpdate: showQuery })
      .to(cam, { scale: 1.6, svgOrigin: HOUSE, duration: 0.9, ease: 'power2.inOut' }, '+=0.1')
      .to(pin, { opacity: 1, scale: 1, duration: 0.4, ease: 'back.out(2)' }, '-=0.3')
      .addLabel('s1')
      // 2 · outline your lawn → zones fill in
      .to(pin, { opacity: 0, duration: 0.25 })
      .to(cam, { scale: 1, svgOrigin: HOUSE, duration: 0.7, ease: 'power2.inOut' }, '<')
      .to(empty, { autoAlpha: 0, duration: 0.25 }, '<')
      .to(strokes[0], { strokeDashoffset: 0, duration: 1.1, ease: 'power1.inOut' }, '-=0.1')
      .to(zones[0], { autoAlpha: 1, x: 0, duration: 0.35 }, '<')
      .to(cBack, count(cBack, 1.1), '<')
      .to(total, { opacity: 1, duration: 0.3 }, '<')
      .to(cTotal, count(cTotal, 1.7), '<')
      .to(strokes.slice(1), { strokeDashoffset: 0, duration: 0.6, ease: 'power1.inOut', stagger: 0.1 }, '-=0.5')
      .to(zones[1], { autoAlpha: 1, x: 0, duration: 0.35 }, '<')
      .to(cFront, count(cFront, 0.6), '<')
      .to(fills, { opacity: 1, duration: 0.4 }, '-=0.2')
      .to(rects, { opacity: 1, duration: 0.25, stagger: 0.012 }, '<')
      .addLabel('s2')
      // 3 · get your price
      .to(price, { autoAlpha: 1, y: 0, duration: 0.55, ease: 'power3.out' })
      .addLabel('s3');
  }

  const mm = gsap.matchMedia();

  // ---------- desktop: pin the whole section ----------
  mm.add(
    { desktop: '(min-width: 768px)', reduce: '(prefers-reduced-motion: reduce)' },
    (ctx) => {
      if (!ctx.conditions.desktop) return;
      const reduce = ctx.conditions.reduce;
      const tl = buildTimeline(mainApp);
      let move;
      let current = -1;

      section.classList.add('is-live');
      section.style.setProperty('--p', 0);

      const setActive = (i) => steps.forEach((s, k) => s.classList.toggle('is-active', k === i));
      const go = (label) => {
        if (move) move.kill();
        if (reduce) tl.seek(label, false); // false: run onUpdate (typed text, counters)
        else move = tl.tweenTo(label);
      };
      setActive(0);

      ScrollTrigger.create({
        trigger: section,
        start: 'top top',
        end: () => '+=' + Math.round(window.innerHeight * STEP_VH * steps.length),
        pin: true,
        anticipatePin: 1,
        invalidateOnRefresh: true,
        onUpdate: (self) => {
          const p = self.progress;
          section.style.setProperty('--p', p.toFixed(4));
          const i = Math.min(steps.length - 1, Math.floor(p * steps.length));
          if (i !== current && self.isActive) {
            current = i;
            setActive(i);
            go('s' + (i + 1));
          }
        },
        onEnter: (self) => {
          if (current === -1) { current = 0; setActive(0); go('s1'); }
        },
        // scrolled back above the section: rewind to the empty app
        onLeaveBack: () => { current = -1; setActive(0); go(0); },
      });

      return () => {
        if (move) move.kill();
        section.classList.remove('is-live');
        section.style.removeProperty('--p');
        steps.forEach((s) => s.classList.remove('is-active'));
        tl.progress(1).kill();
      };
    }
  );

  // ---------- phones: stacked cards, each plays its own state ----------
  mm.add(
    { mobile: '(max-width: 767px)', reduce: '(prefers-reduced-motion: reduce)' },
    (ctx) => {
      if (!ctx.conditions.mobile) return;
      const reduce = ctx.conditions.reduce;

      const clones = steps.map((step, i) => {
        const a = mainApp.cloneNode(true);
        step.querySelector('.hstep__viz').appendChild(a);
        // cards 1 and 2 never reach the price state: drop it so the panel stays compact
        if (i < steps.length - 1) a.classList.add('app--no-price');
        prepApp(a);
        const tl = buildTimeline(a);
        const from = i === 0 ? 0 : 's' + i;
        const to = 's' + (i + 1);
        tl.seek(from, false);
        ScrollTrigger.create({
          trigger: a,
          start: 'top 80%',
          once: true,
          onEnter: () => (reduce ? tl.seek(to, false) : tl.tweenFromTo(from, to)),
        });
        return a;
      });

      return () => clones.forEach((a) => a.remove());
    }
  );
})();
