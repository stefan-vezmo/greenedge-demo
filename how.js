/* GreenEdge — "How it works"
   The estimator app (.app) has three states, built as one GSAP timeline with
   labels s1 / s2 / s3:
     s1  the search bar types "14 Elm Street", the map zooms onto the house
     s2  the lawn outlines draw, the Zones panel fills in and counts to 210 m²
     s3  the price block appears at the bottom of the panel
   Desktop (≥ 768px): the whole section is pinned for ~80vh of scroll per
   step; scroll progress picks the active step and the timeline tweens to its
   label, so scrolling back up plays everything in reverse.
   Phones: no GSAP pin. The same single app sits in a solid band that sticks
   to the top with CSS (position: sticky); the steps scroll underneath, each
   step's text sticking just below the band. Step 1 activates when its top
   reaches 16px below the band; steps 2 and 3 activate when their top reaches
   the bottom of the active text (the moment they start pushing it out), so
   the active text is never under the band. All lines are measured from the
   real heights; the same triggers run in reverse when scrolling up. While
   step 3 is active a bottom bar with the price slides up (.how-bar). */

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

  // Without GSAP the app simply shows its finished state (the default markup).
  if (!window.gsap || !window.ScrollTrigger) return;

  gsap.registerPlugin(ScrollTrigger);
  ScrollTrigger.config({ ignoreMobileResize: true }); // see main.js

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

  // ---------- phones: sticky app, steps scroll underneath ----------
  mm.add(
    { mobile: '(max-width: 767px)', reduce: '(prefers-reduced-motion: reduce)' },
    (ctx) => {
      if (!ctx.conditions.mobile) return;
      const reduce = ctx.conditions.reduce;
      const tl = buildTimeline(mainApp);
      const band = section.querySelector('.how__visual');
      const texts = steps.map((st) => st.querySelector('.hstep__text'));
      const bar = document.querySelector('.how-bar');
      const barBtn = bar && bar.querySelector('.how-bar__btn');
      const GAP = 16;  // step 1 activates 16px below the band
      const FADE = 24; // the fade under the band; step text sticks below it
      const LAST = steps.length - 1;
      let move;
      let bandH = 0;
      let textH = [];
      let viewH = 0;   // small-viewport height in px, measured once
      let viewW = 0;
      let step3 = false;
      let settled = false; // step 3's text has reached its spot under the band
      let inSection = false;

      section.classList.add('is-live');

      // 100svh in px, measured once (and again only if the WIDTH changes, i.e.
      // rotation), so Safari's address bar never changes any of our numbers.
      const measureView = () => {
        const probe = document.createElement('div');
        probe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:100svh;visibility:hidden;pointer-events:none';
        document.body.appendChild(probe);
        viewH = probe.offsetHeight || window.innerHeight;
        probe.remove();
        viewW = window.innerWidth;
      };
      measureView();

      // activation line (px from the top of the viewport) for step i
      const lineFor = (i) => (i === 0 ? bandH + GAP : bandH + FADE + textH[i - 1]);

      // Real heights feed the CSS (sticky text, spacer) and the trigger lines.
      const measure = () => {
        const h = Math.round(band.offsetHeight);
        const th = texts.map((t) => Math.round(t.offsetHeight));
        const spacer = Math.max(0, viewH - h - FADE - th[LAST] + 16);
        if (h === bandH && th.join() === textH.join() && section.style.getPropertyValue('--spacer-h') === spacer + 'px') return false;
        bandH = h;
        textH = th;
        section.style.setProperty('--band-h', h + 'px');
        // after the last step: enough room for step 3's top to rise to its
        // sticky spot under the band, which pushes step 2 fully out of view
        section.style.setProperty('--spacer-h', spacer + 'px');
        return true;
      };
      measure();
      let raf = 0;
      const ro = new ResizeObserver(() => {
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(() => { if (measure()) ScrollTrigger.refresh(); });
      });
      ro.observe(band);
      texts.forEach((t) => ro.observe(t));
      // only a width change (rotation) counts; height-only = address bar
      const onResize = () => {
        if (window.innerWidth === viewW) return;
        measureView();
        if (measure()) ScrollTrigger.refresh();
      };
      window.addEventListener('resize', onResize);

      // ---- bottom bar: shown while step 3 is active (once its text has settled
      // under the band, so the bar never covers it) and the section is on screen
      const syncBar = () => {
        if (!bar) return;
        const show = step3 && settled && inSection;
        bar.classList.toggle('is-shown', show);
        bar.setAttribute('aria-hidden', show ? 'false' : 'true');
        barBtn.tabIndex = show ? 0 : -1;
      };
      // CTA: the estimator (#estimator) if the page has one, else the hero CTA
      const onBarClick = (e) => {
        const target = document.getElementById('estimator');
        e.preventDefault();
        const behavior = reduce ? 'auto' : 'smooth';
        if (target) target.scrollIntoView({ behavior, block: 'start' });
        else window.scrollTo({ top: 0, behavior });
        bar.classList.remove('is-shown');
      };
      if (barBtn) barBtn.addEventListener('click', onBarClick);

      const go = (label, active) => {
        steps.forEach((s, k) => s.classList.toggle('is-active', k === active));
        step3 = active === LAST && label === 's' + (LAST + 1);
        syncBar();
        if (move) move.kill();
        move = null;
        // The app must always match the active step, even when scrolling fast:
        // - more than one state away (another step's label lies between where
        //   the timeline is now and the target): jump straight there
        // - one state away: play it quickly, max 0.4s
        const to = typeof label === 'number' ? label : tl.labels[label];
        const from = tl.time();
        const lo = Math.min(from, to), hi = Math.max(from, to);
        const skips = Object.values(tl.labels).some((t) => t > lo + 1e-3 && t < hi - 1e-3);
        if (reduce || skips) tl.seek(to, false); // false: still update text + counters
        else if (Math.abs(to - from) > 1e-3) {
          move = tl.tweenTo(to, { duration: Math.min(0.4, Math.abs(to - from)), ease: 'power2.out' });
        }
      };
      steps[0].classList.add('is-active');

      steps.forEach((step, i) => {
        ScrollTrigger.create({
          trigger: step,
          start: () => 'top ' + lineFor(i) + 'px',
          end: 'max',
          invalidateOnRefresh: true,
          onEnter: () => go('s' + (i + 1), i),
          // scrolling back up past this line: back to the previous step
          // (above step 1: rewind to the empty app)
          onLeaveBack: () => (i === 0 ? go(0, 0) : go('s' + i, i - 1)),
        });
      });

      ScrollTrigger.create({
        trigger: steps[LAST],
        start: () => 'top ' + (bandH + FADE + 1) + 'px',
        end: 'max',
        invalidateOnRefresh: true,
        // (enter/leave-back, not onToggle: at the very bottom of the page a
        // trigger ending at 'max' counts as left)
        onEnter: () => { settled = true; syncBar(); },
        onLeaveBack: () => { settled = false; syncBar(); },
      });

      // the bar leaves once the section's end has scrolled up past the band
      ScrollTrigger.create({
        trigger: section,
        start: 'top bottom',
        end: () => 'bottom ' + (bandH + FADE) + 'px',
        invalidateOnRefresh: true,
        onToggle: (self) => { inSection = self.isActive; syncBar(); },
      });

      return () => {
        ro.disconnect();
        window.removeEventListener('resize', onResize);
        section.style.removeProperty('--spacer-h');
        if (barBtn) barBtn.removeEventListener('click', onBarClick);
        step3 = false;
        syncBar();
        cancelAnimationFrame(raf);
        if (move) move.kill();
        section.classList.remove('is-live');
        section.style.removeProperty('--band-h');
        steps.forEach((s) => s.classList.remove('is-active'));
        tl.progress(1).kill();
      };
    }
  );
})();
