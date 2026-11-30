/* GreenEdge — estimator, stage 1: find the address, check the service area.
   1. As the section nears the screen: fetch the Maps key from /api/config
      (a Vercel function; the key is never in the repo), then load the Maps
      JavaScript API with libraries=places,geometry. Any failure (no key,
      /api/config missing, script error, key rejected, timeout) swaps the app
      for the "call us instead" message.
   2. Address search is the Places API (New) PlaceAutocompleteElement,
      restricted to Australia and biased to Melbourne.
   3. On select: the camera flies to the house (satellite, tilt 0, zoom 20),
      a lime pin drops, and we check the distance to the Melbourne CBD.
   Stage 2 hooks: section[data-stage] is "outline" (in area) or "outside",
   and an "estimator:address" event carries { address, location, inside }. */

(function () {
  const section = document.getElementById('estimator');
  if (!section) return;

  const app = section.querySelector('.est__app');
  const searchSlot = section.querySelector('.est__search');
  const mapEl = section.querySelector('.est__map');
  const addressEl = section.querySelector('.est__address');
  const areaEl = section.querySelector('.est__area');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');

  const MELBOURNE = { lat: -37.8136, lng: 144.9631 };
  const SERVICE_RADIUS_M = 40000;
  const HOUSE_ZOOM = 20;
  // Advanced markers need a map ID. DEMO_MAP_ID is Google's testing ID;
  // swap in a real one from Cloud Console (Map Management) for production.
  const MAP_ID = 'DEMO_MAP_ID';
  const LOAD_TIMEOUT_MS = 15000;

  // ---------- hero CTA: smooth scroll (the phone bar's CTA is handled in how.js) ----------
  document.querySelectorAll('.hero a[href="#estimator"]').forEach((a) => {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      section.scrollIntoView({ behavior: reduce.matches ? 'auto' : 'smooth', block: 'start' });
    });
  });

  // ---------- failure: friendly message instead of a broken box ----------
  let failed = false;
  function fail(reason) {
    if (failed) return;
    failed = true;
    console.warn('[estimator] map unavailable:', reason);
    app.classList.remove('is-loading', 'is-ready');
    app.classList.add('is-failed');
  }

  // ---------- loading: key first, then the Maps script ----------
  async function fetchKey() {
    const res = await fetch('/api/config', { cache: 'no-store' });
    if (!res.ok) throw new Error('/api/config responded ' + res.status);
    const { mapsKey } = await res.json();
    if (!mapsKey) throw new Error('GOOGLE_MAPS_KEY is not set');
    return mapsKey;
  }

  function loadMapsScript(key) {
    return new Promise((resolve, reject) => {
      if (window.google && google.maps && google.maps.importLibrary) return resolve();
      const cb = '__geMapsReady';
      const timer = setTimeout(() => reject(new Error('Maps script timed out')), LOAD_TIMEOUT_MS);
      window[cb] = () => { clearTimeout(timer); delete window[cb]; resolve(); };
      const params = new URLSearchParams({
        key,
        v: 'weekly',
        libraries: 'places,geometry',
        loading: 'async',
        callback: cb,
        language: 'en-AU',
        region: 'AU',
      });
      const s = document.createElement('script');
      s.src = 'https://maps.googleapis.com/maps/api/js?' + params;
      s.async = true;
      s.onerror = () => { clearTimeout(timer); reject(new Error('Maps script failed to load')); };
      document.head.appendChild(s);
    });
  }

  async function start() {
    // Google calls this when the key is invalid or not allowed on this domain
    window.gm_authFailure = () => fail('key rejected by Google (gm_authFailure)');
    const key = await fetchKey();
    await loadMapsScript(key);
    const [maps, marker, places, geometry] = await Promise.all([
      google.maps.importLibrary('maps'),
      google.maps.importLibrary('marker'),
      google.maps.importLibrary('places'),
      google.maps.importLibrary('geometry'),
    ]);
    if (!failed) build(maps, marker, places, geometry);
  }

  // ---------- the app ----------
  function build({ Map, RenderingType }, { AdvancedMarkerElement }, { PlaceAutocompleteElement }, { spherical }) {
    const map = new Map(mapEl, {
      center: MELBOURNE,
      zoom: 11,
      mapId: MAP_ID,
      renderingType: RenderingType ? RenderingType.VECTOR : undefined, // smooth fractional zoom for the fly-to
      mapTypeId: 'satellite',
      tilt: 0,
      heading: 0,
      disableDefaultUI: true, // no pegman, map type, fullscreen, camera control…
      zoomControl: true,      // …but keep the zoom buttons
      clickableIcons: false,
      gestureHandling: 'cooperative', // one finger still scrolls the page on phones
    });

    // address search
    const ac = new PlaceAutocompleteElement({
      includedRegionCodes: ['au'],
      locationBias: { center: MELBOURNE, radius: 50000 },
    });
    ac.setAttribute('placeholder', 'Start typing your street address');
    ac.setAttribute('aria-label', 'Your street address');
    searchSlot.replaceChildren(ac);

    const choosePlace = async (place) => {
      try {
        await place.fetchFields({ fields: ['formattedAddress', 'displayName', 'location'] });
        choose(place);
      } catch (err) {
        console.warn('[estimator] place details failed:', err);
        showNote("We couldn't look up that address. Try picking it again.");
      }
    };
    // current API: gmp-select with a prediction; older channels: gmp-placeselect with a place
    ac.addEventListener('gmp-select', (e) => { if (e.placePrediction) choosePlace(e.placePrediction.toPlace()); });
    ac.addEventListener('gmp-placeselect', (e) => { if (e.place) choosePlace(e.place); });
    ac.addEventListener('gmp-error', (e) => {
      console.warn('[estimator] autocomplete error:', e);
      showNote("Address search isn't available right now.");
    });

    app.classList.remove('is-loading');
    app.classList.add('is-ready');

    let pin = null;
    let seq = 0; // newest selection wins if several are made quickly
    let flyRaf = 0;
    let flyDone = null;

    map.addListener('dragstart', () => stopFly());

    async function choose(place) {
      const loc = place.location;
      if (!loc) { showNote("We couldn't find that address on the map."); return; }
      const token = ++seq;
      const target = { lat: loc.lat(), lng: loc.lng() };
      const address = tidy(place.formattedAddress || place.displayName || '');

      addressEl.textContent = address;
      addressEl.classList.remove('is-empty');
      showNote('Checking…');
      if (pin) pin.map = null;

      await flyTo(target, HOUSE_ZOOM);
      if (token !== seq) return;

      pin = new AdvancedMarkerElement({ map, position: target, content: pinElement(), title: address });

      const distance = spherical.computeDistanceBetween(target, MELBOURNE);
      const inside = distance <= SERVICE_RADIUS_M;
      renderArea(inside, distance);
      section.dataset.stage = inside ? 'outline' : 'outside';
      section.dispatchEvent(new CustomEvent('estimator:address', {
        bubbles: true,
        detail: { address, location: target, inside, distance },
      }));
    }

    // Camera flight: zoom out enough to see both ends, pan, zoom in.
    // Zoom follows a quadratic curve whose midpoint is the "overview" zoom.
    function flyTo(to, zoom) {
      stopFly();
      const c = map.getCenter();
      const from = { lat: c.lat(), lng: c.lng() };
      const z0 = map.getZoom();
      if (reduce.matches) {
        map.moveCamera({ center: to, zoom, tilt: 0, heading: 0 });
        return Promise.resolve();
      }
      const dist = spherical.computeDistanceBetween(from, to);
      const mPerPxAtZ0 = 156543.03392 * Math.cos((to.lat * Math.PI) / 180);
      const span = Math.max(mapEl.clientWidth, 300);
      const zFit = Math.log2((mPerPxAtZ0 * span) / Math.max(dist * 1.6, 1));
      const zMid = Math.max(3, Math.min(z0, zoom, zFit));
      const zCtl = 2 * zMid - (z0 + zoom) / 2;
      const dur = Math.min(3000, Math.max(1000, 900 + 110 * ((z0 - zMid) + (zoom - zMid))));
      const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

      return new Promise((resolve) => {
        flyDone = resolve;
        const t0 = performance.now();
        const frame = (now) => {
          const t = Math.min((now - t0) / dur, 1);
          const k = ease(t);
          const z = (1 - t) * (1 - t) * z0 + 2 * t * (1 - t) * zCtl + t * t * zoom;
          map.moveCamera({
            center: { lat: from.lat + (to.lat - from.lat) * k, lng: from.lng + (to.lng - from.lng) * k },
            zoom: z,
            tilt: 0,
            heading: 0,
          });
          if (t < 1) flyRaf = requestAnimationFrame(frame);
          else { flyRaf = 0; flyDone = null; resolve(); }
        };
        flyRaf = requestAnimationFrame(frame);
      });
    }

    function stopFly() {
      if (flyRaf) cancelAnimationFrame(flyRaf);
      flyRaf = 0;
      if (flyDone) { const done = flyDone; flyDone = null; done(); }
    }
  }

  // ---------- panel ----------
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function showNote(text) {
    areaEl.replaceChildren(el('p', 'est__muted', text));
  }

  function renderArea(inside, distance) {
    const row = el('div', 'est__result ' + (inside ? 'is-in' : 'is-out'));
    const body = el('div', 'est__result-body');
    row.append(el('span', 'est__dot'), body);
    if (inside) {
      const p = el('p', 'est__result-text');
      p.append(el('strong', null, 'Great, we cover your area.'), ' Next: outline your lawn.');
      body.append(p);
    } else {
      const km = Math.round(distance / 1000);
      body.append(
        el('p', 'est__result-text', null),
        el('p', 'est__muted', `About ${km} km from the CBD. We cover ${SERVICE_RADIUS_M / 1000} km for now.`),
        el('p', 'est__notify', 'Notify me'),
      );
      body.firstChild.append(el('strong', null, "We don't mow there yet"));
    }
    areaEl.replaceChildren(row);
  }

  function tidy(address) {
    return address.replace(/,\s*Australia$/, '');
  }

  function pinElement() {
    const wrap = el('div', 'est-pin' + (reduce.matches ? '' : ' is-dropping'));
    wrap.innerHTML =
      '<svg viewBox="0 0 36 46" width="36" height="46" aria-hidden="true">' +
      '<path class="est-pin__body" d="M18 44.5C18 44.5 4 29 4 18a14 14 0 0 1 28 0c0 11-14 26.5-14 26.5z"/>' +
      '<circle class="est-pin__hole" cx="18" cy="18" r="5.5"/></svg>';
    return wrap;
  }

  // ---------- kick off: only load Maps when the section is close ----------
  const go = () => start().catch((err) => fail(err && err.message ? err.message : err));
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { io.disconnect(); go(); }
    }, { rootMargin: '800px 0px' });
    io.observe(section);
  } else {
    go();
  }
})();
