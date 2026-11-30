/* GreenEdge — "How it works"
   One visual card (.viz) with three states, built as a single GSAP timeline
   with labels s1 / s2 / s3:
     s1  the search bar types "14 Elm Street", the photo zooms onto the house
     s2  the lawn outlines draw themselves, the counter runs 0 → 210 m²
     s3  the price card slides up
   Desktop (≥ 768px): the card is pinned while the steps scroll past; the
   active step tweens the timeline to its label, so scrolling back up plays
   everything in reverse.
   Phones: no pinning. Each step gets its own copy of the card, which plays
   just its own state when it scrolls into view. */

(function () {
  const section = document.querySelector('.how');
  if (!section) return;

  const steps = [...section.querySelectorAll('.hstep')];
  const mainViz = section.querySelector('.how__visual .viz');
  const QUERY = '14 Elm Street';
  const AREA = 210;
  const VB_W = 1280; // viewBox width of the card's SVG
  const HOUSE = '1115 300'; // zoom target, photo pixels

  // ---------- handles + constant on-screen line widths ----------
  function prepViz(viz) {
    const svg = viz.querySelector('.viz__svg');
    const handles = viz.querySelector('.viz__handles');
    const strokes = [...viz.querySelectorAll('.viz__stroke')];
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
      const s = svg.clientWidth / VB_W;
      if (!s) return;
      const u = 1 / s;
      strokes.forEach((p) => p.setAttribute('stroke-width', 2.5 * u));
      const hs = 8 * u;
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

  prepViz(mainViz);

  // Without GSAP: every card simply shows the finished state.
  if (!window.gsap || !window.ScrollTrigger) {
    steps.forEach((step) => {
      const v = mainViz.cloneNode(true);
      step.querySelector('.hstep__viz').appendChild(v);
      prepViz(v);
    });
    return;
  }

  gsap.registerPlugin(ScrollTrigger);

  // ---------- the three states as one labelled timeline ----------
  function buildTimeline(viz) {
    const q = (s) => viz.querySelector(s);
    const qa = (s) => viz.querySelectorAll(s);
    const cam = q('.viz__cam');
    const query = q('.viz__query');
    const count = q('.viz__count');
    const pin = q('.viz__pin');
    const meter = q('.viz__meter');
    const price = q('.viz__price');
    const strokes = qa('.viz__stroke');
    const fills = qa('.viz__fill');
    const rects = qa('.viz__handles rect');

    const typed = { n: 0 };
    const area = { v: 0 };
    const showQuery = () => { query.textContent = QUERY.slice(0, Math.round(typed.n)); };
    const showCount = () => { count.textContent = Math.round(area.v); };

    // state 0: empty search, plain photo
    gsap.set(cam, { scale: 1, svgOrigin: HOUSE });
    gsap.set(pin, { opacity: 0, scale: 0.4, transformOrigin: '50% 50%' });
    gsap.set(strokes, { strokeDashoffset: 100 });
    gsap.set([fills, rects], { opacity: 0 });
    gsap.set(meter, { autoAlpha: 0, y: 10 });
    gsap.set(price, { autoAlpha: 0, yPercent: 120 });
    showQuery();
    showCount();

    return gsap.timeline({ paused: true })
      // 1 · find your address
      .to(typed, { n: QUERY.length, duration: 1, ease: 'none', onUpdate: showQuery })
      .to(cam, { scale: 1.3, svgOrigin: HOUSE, duration: 0.9, ease: 'power2.inOut' }, '+=0.1')
      .to(pin, { opacity: 1, scale: 1, duration: 0.4, ease: 'back.out(2)' }, '-=0.3')
      .addLabel('s1')
      // 2 · outline your lawn
      .to(pin, { opacity: 0, duration: 0.25 })
      .to(cam, { scale: 1, svgOrigin: HOUSE, duration: 0.7, ease: 'power2.inOut' }, '<')
      .to(meter, { autoAlpha: 1, y: 0, duration: 0.35 }, '-=0.2')
      .to(strokes, { strokeDashoffset: 0, duration: 1.2, ease: 'power1.inOut', stagger: 0.15 }, '<')
      .to(area, { v: AREA, duration: 1.4, ease: 'power1.out', onUpdate: showCount }, '<')
      .to(fills, { opacity: 1, duration: 0.5 }, '-=0.5')
      .to(rects, { opacity: 1, duration: 0.3, stagger: 0.015 }, '<')
      .addLabel('s2')
      // 3 · get your price
      .to(meter, { autoAlpha: 0, y: 10, duration: 0.3 })
      .to(price, { autoAlpha: 1, yPercent: 0, duration: 0.6, ease: 'power3.out' }, '<')
      .addLabel('s3');
  }

  const mm = gsap.matchMedia();

  // ---------- desktop: pinned card, steps scroll past ----------
  mm.add(
    { desktop: '(min-width: 768px)', reduce: '(prefers-reduced-motion: reduce)' },
    (ctx) => {
      if (!ctx.conditions.desktop) return;
      const reduce = ctx.conditions.reduce;
      const tl = buildTimeline(mainViz);
      let move;

      section.classList.add('is-live');

      const go = (label, active) => {
        steps.forEach((s, k) => s.classList.toggle('is-active', k === active));
        if (move) move.kill();
        if (reduce) tl.seek(label, false); // false: run onUpdate (typed text, counter)
        else move = tl.tweenTo(label);
      };

      ScrollTrigger.create({
        trigger: '.how__body',
        start: 'top top',
        end: 'bottom bottom',
        pin: '.how__visual',
        pinSpacing: false,
      });

      steps.forEach((step, i) => {
        ScrollTrigger.create({
          trigger: step,
          start: 'top 55%',
          end: 'bottom 55%',
          onEnter: () => go('s' + (i + 1), i),
          onEnterBack: () => go('s' + (i + 1), i),
          // above the first step: rewind to the empty card
          onLeaveBack: i === 0 ? () => go(0, 0) : undefined,
        });
      });
      steps[0].classList.add('is-active');

      return () => {
        if (move) move.kill();
        section.classList.remove('is-live');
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
        const v = mainViz.cloneNode(true);
        step.querySelector('.hstep__viz').appendChild(v);
        prepViz(v);
        const tl = buildTimeline(v);
        const from = i === 0 ? 0 : 's' + i;
        const to = 's' + (i + 1);
        tl.seek(from, false);
        ScrollTrigger.create({
          trigger: v,
          start: 'top 80%',
          once: true,
          onEnter: () => (reduce ? tl.seek(to, false) : tl.tweenFromTo(from, to)),
        });
        return v;
      });

      return () => clones.forEach((v) => v.remove());
    }
  );
})();
