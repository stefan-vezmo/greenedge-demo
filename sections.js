/* GreenEdge — closing sections
   1. Reveals: elements with [data-reveal] get .is-in once they're well in
      view (survey markers pop in one by one, the 40 km ring and the CTA's
      lawn outline draw themselves). Without JS everything is simply shown.
   2. What's included: hovering (or tapping) a marker highlights its list
      item and the other way round, linked by data-spot.
   3. Where we mow: hovering, focusing or tapping a suburb chip highlights
      its dot on the map (and hovering a dot highlights the chip).
   4. CTA: keeps the lawn outline ~2.5px on screen whatever the crop. */

(function () {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');

  // ---------- 1. reveals ----------
  const targets = document.querySelectorAll('[data-reveal]');
  if ('IntersectionObserver' in window && !reduce.matches) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (!e.isIntersecting) return;
        e.target.classList.add('is-in');
        io.unobserve(e.target);
      });
    }, { threshold: 0.35 });
    targets.forEach((el) => io.observe(el));
  } else {
    targets.forEach((el) => el.classList.add('is-in'));
  }

  // ---------- linked highlight: every element sharing the key lights up together ----------
  function linkGroup(root, attr) {
    if (!root) return;
    const all = [...root.querySelectorAll(`[${attr}]`)];
    let pinned = null; // set by a tap/click, so touch screens keep the highlight
    const show = (key) => all.forEach((el) => el.classList.toggle('is-active', key != null && el.getAttribute(attr) === key));
    all.forEach((el) => {
      const key = el.getAttribute(attr);
      el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') show(key); });
      el.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') show(pinned); });
      el.addEventListener('focus', () => show(key));
      el.addEventListener('blur', () => show(pinned));
      el.addEventListener('click', () => {
        pinned = pinned === key ? null : key;
        show(pinned);
        all.filter((n) => n.tagName === 'BUTTON').forEach((b) => b.setAttribute('aria-pressed', String(b.getAttribute(attr) === pinned)));
      });
    });
  }
  linkGroup(document.querySelector('.incl__grid'), 'data-spot');
  linkGroup(document.querySelector('.area'), 'data-suburb');

  // ---------- 4. CTA: crop + constant outline width ----------
  // Wide screens: the whole photo, sliced like object-fit: cover. Screens
  // taller than the photo: crop to the screen's shape, centred on the back
  // lawn (photo x ≈ 437) so the outline is what you see, not the fence.
  const cta = document.querySelector('.cta__media');
  if (cta) {
    const W = 1536, H = 1024, LAWN_X = 437;
    const strokes = cta.querySelectorAll('.cta__stroke');
    const size = () => {
      const w = cta.clientWidth, h = cta.clientHeight;
      if (!w || !h) return;
      if (w / h < W / H) {
        const vw = H * (w / h);
        const x0 = Math.min(W - vw, Math.max(0, LAWN_X - vw / 2));
        cta.setAttribute('viewBox', `${x0.toFixed(1)} 0 ${vw.toFixed(1)} ${H}`);
      } else {
        cta.setAttribute('viewBox', `0 0 ${W} ${H}`);
      }
      const s = Math.max(w / W, h / H);
      strokes.forEach((p) => p.setAttribute('stroke-width', (2.5 / s).toFixed(2)));
    };
    size();
    if (window.ResizeObserver) new ResizeObserver(size).observe(cta);
  }
})();
