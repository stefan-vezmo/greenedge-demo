/* GreenEdge — estimator
   Stage 1: find the address, check the service area.
   1. As the section nears the screen: fetch the Maps key from /api/config
      (a Vercel function; the key is never in the repo), then load the Maps
      JavaScript API with libraries=places,geometry. Any failure (no key,
      /api/config missing, script error, key rejected, timeout) swaps the app
      for the "call us instead" message.
   2. Address search is the Places API (New) PlaceAutocompleteElement,
      restricted to Australia and biased to Melbourne.
   3. On select: the camera flies to the house (satellite, tilt 0, zoom 20),
      a lime pin drops, and we check the distance to the Melbourne CBD.
   Stage 2: drawing the lawn (only inside the service area).
   4. "Draw zone" on the map starts a zone: each tap/click on the map adds a
      corner (map click events, so one finger still scrolls the page and two
      fingers move the map: cooperative gestures). Tapping the first corner
      or "Finish zone" closes it (3+ corners). Zoom is locked to 19–21 while
      drawing. The area (spherical.computeArea) shows live on the map.
   5. Finished zones are listed in the panel with a delete button and a lime
      total; their corners can be dragged and the areas update live.
   Stage 3: price + request.
   6. With at least one zone the panel shows the price (PRICING below):
      frequency, extras, live total per mow. "Book this mow" opens a short
      form that POSTs to /api/quote (Resend email + AI reply draft there).
   Events: "estimator:address" { address, location, inside, distance },
   "estimator:zones" { zones: [{ area, path }], total }. */

(function () {
  // ===================================================================
  // PRICING — DEMO VALUES, not real prices. All pricing lives here.
  // api/quote.js recomputes the price with a copy of these numbers
  // (keep both in sync; the owner email flags any difference).
  //   per mow = max(minimum, minimum + (m² − includedM2) × perExtraM2)
  //             × (1 − frequency discount)   + extras (full price)
  //   rounded to whole dollars.
  // ===================================================================
  const PRICING = {
    symbol: 'A$',
    minimum: 45,       // A$45 covers up to 150 m²…
    includedM2: 150,
    perExtraM2: 0.18,  // …then A$0.18 per extra m²
    frequencies: [
      { id: 'once', label: 'Once-off', discount: 0 },
      { id: 'fortnightly', label: 'Fortnightly', discount: 0.10 },
      { id: 'weekly', label: 'Weekly', discount: 0.15 },
    ],
    extras: [
      { id: 'edging', label: 'Edging & whipper snipping', price: 10 },
      { id: 'greenwaste', label: 'Green waste removal', price: 15 },
    ],
  };

  const section = document.getElementById('estimator');
  if (!section) return;

  const app = section.querySelector('.est__app');
  const searchSlot = section.querySelector('.est__search');
  const mapEl = section.querySelector('.est__map');
  const addressEl = section.querySelector('.est__address');
  const areaEl = section.querySelector('.est__area');
  const hintEl = section.querySelector('.est__hint');
  const toolsEl = section.querySelector('.est__tools');
  const tool = (act) => toolsEl.querySelector(`[data-act="${act}"]`);
  const zonesList = section.querySelector('.est__zones');
  const zonesEmpty = section.querySelector('.est__zones-empty');
  const totalEl = section.querySelector('.est__total');
  const chipEl = section.querySelector('.est__chip');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');

  const MELBOURNE = { lat: -37.8136, lng: 144.9631 };
  const SERVICE_RADIUS_M = 40000;
  const HOUSE_ZOOM = 20;
  const DRAW_ZOOM = { min: 19, max: 21 };
  const CLOSE_PX = 18; // a tap this close to the first corner closes the zone
  // Advanced markers need a map ID. DEMO_MAP_ID is Google's testing ID;
  // swap in a real one from Cloud Console (Map Management) for production.
  const MAP_ID = 'DEMO_MAP_ID';
  const LOAD_TIMEOUT_MS = 15000;
  const LIME = '#c6f432';

  // ---------- links to the estimator: smooth scroll (the phone bar's CTA is handled in how.js) ----------
  document.querySelectorAll('a[href="#estimator"]:not(.how-bar__btn)').forEach((a) => {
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
    app.classList.remove('is-loading', 'is-ready', 'is-drawing');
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
  function build({ Map, RenderingType, Polygon, Polyline }, { AdvancedMarkerElement }, { PlaceAutocompleteElement }, { spherical }) {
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
      zoomControlOptions: { position: google.maps.ControlPosition.RIGHT_TOP }, // drawing tools sit at the bottom
      clickableIcons: false,
      gestureHandling: 'cooperative', // one finger scrolls the page, two move the map; taps still click
    });

    // address search
    const ac = new PlaceAutocompleteElement({
      includedRegionCodes: ['au'],
      locationBias: { center: MELBOURNE, radius: 50000 },
    });
    ac.setAttribute('placeholder', 'Your street address');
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
    let house = null;    // the chosen address, { lat, lng }
    let inArea = false;  // drawing is only possible inside the service area
    let seq = 0;         // newest selection wins if several are made quickly
    let flyRaf = 0;
    let flyDone = null;

    map.addListener('dragstart', () => stopFly());

    async function choose(place) {
      const loc = place.location;
      if (!loc) { showNote("We couldn't find that address on the map."); return; }
      const token = ++seq;
      const target = { lat: loc.lat(), lng: loc.lng() };
      const address = tidy(place.formattedAddress || place.displayName || '');

      // a new address starts over: zones belong to the previous one
      clearDrawing();
      inArea = false;
      house = target;
      syncTools();

      addressEl.textContent = address;
      addressEl.classList.remove('is-empty');
      job.address = address;
      job.location = target;
      resetRequest();
      showNote('Checking…');
      if (pin) pin.map = null;

      await flyTo(target, HOUSE_ZOOM);
      if (token !== seq) return;

      pin = new AdvancedMarkerElement({ map, position: target, content: pinElement(), title: address });

      const distance = spherical.computeDistanceBetween(target, MELBOURNE);
      inArea = distance <= SERVICE_RADIUS_M;
      renderArea(inArea, distance);
      section.dataset.stage = inArea ? 'outline' : 'outside';
      syncTools();
      section.dispatchEvent(new CustomEvent('estimator:address', {
        bubbles: true,
        detail: { address, location: target, inside: inArea, distance },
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

    // =====================================================================
    // Stage 2: drawing zones
    // =====================================================================
    const zones = [];  // { points, polygon, handles, label, li }
    let draft = null;  // the zone being drawn: { points, handles, line, fill, rubber, label }

    const shapeStyle = { strokeColor: LIME, strokeOpacity: 1, strokeWeight: 2, fillColor: LIME, fillOpacity: 0.15, clickable: false };
    const toLit = (ll) => (typeof ll.lat === 'function' ? { lat: ll.lat(), lng: ll.lng() } : { lat: ll.lat, lng: ll.lng });
    const areaOf = (pts) => (pts.length >= 3 ? spherical.computeArea(pts) : 0);
    const centroid = (pts) => ({
      lat: pts.reduce((s, p) => s + p.lat, 0) / pts.length,
      lng: pts.reduce((s, p) => s + p.lng, 0) / pts.length,
    });
    const nearPx = (a, b, px) => {
      const mPerPx = (156543.03392 * Math.cos((a.lat * Math.PI) / 180)) / Math.pow(2, map.getZoom());
      return spherical.computeDistanceBetween(a, b) < px * mPerPx;
    };

    // -- map clicks add corners; mouse users also get a guide line to the cursor
    map.addListener('click', (e) => { if (draft && e.latLng) addPoint(toLit(e.latLng)); });
    map.addListener('mousemove', (e) => {
      if (!draft || !draft.points.length || !e.latLng) return;
      draft.rubber.setPath([draft.points[draft.points.length - 1], e.latLng]);
    });
    map.addListener('mouseout', () => { if (draft) draft.rubber.setPath([]); });

    // -- tools over the map
    tool('draw').addEventListener('click', startDraw);
    tool('undo').addEventListener('click', undoPoint);
    tool('cancel').addEventListener('click', cancelDraw);
    tool('finish').addEventListener('click', finishDraw);
    document.addEventListener('keydown', (e) => {
      if (!draft) return;
      const t = e.target;
      if (t && t.closest && t.closest('input, textarea, gmp-place-autocomplete')) return;
      if (e.key === 'Escape') { e.preventDefault(); cancelDraw(); }
      else if (e.key === 'Enter' && draft.points.length >= 3) { e.preventDefault(); finishDraw(); }
      else if ((e.key === 'z' || e.key === 'Z') && (e.metaKey || e.ctrlKey)) { e.preventDefault(); undoPoint(); }
    });

    function startDraw() {
      if (!inArea || draft) return;
      draft = {
        points: [],
        handles: [],
        line: new Polyline({ map, path: [], ...shapeStyle, zIndex: 3 }),
        fill: new Polygon({ map, paths: [], ...shapeStyle, strokeOpacity: 0, zIndex: 2 }),
        rubber: new Polyline({ map, path: [], strokeColor: LIME, strokeOpacity: 0.5, strokeWeight: 1.5, clickable: false, zIndex: 3 }),
        label: new AdvancedMarkerElement({ content: tagElement(), zIndex: 20 }),
      };
      app.classList.add('is-drawing');
      zones.forEach((z) => z.handles.forEach((h) => { h.gmpDraggable = false; }));
      lockZoom(true);
      renderDraft();
      syncTools();
      // keyboard users land on the next useful control
      if (document.activeElement === tool('draw')) tool('cancel').focus();
    }

    function addPoint(p) {
      // tapping the first corner closes the zone
      if (draft.points.length >= 3 && nearPx(p, draft.points[0], CLOSE_PX)) { finishDraw(); return; }
      draft.points.push(p);
      const first = draft.points.length === 1;
      draft.handles.push(new AdvancedMarkerElement({
        map,
        position: p,
        content: handleElement(first ? 'est-handle--draft est-handle--first' : 'est-handle--draft'),
        zIndex: first ? 12 : 11,
      }));
      renderDraft();
    }

    function undoPoint() {
      if (!draft || !draft.points.length) return;
      draft.points.pop();
      draft.handles.pop().map = null;
      draft.rubber.setPath([]);
      renderDraft();
    }

    function finishDraw() {
      if (!draft || draft.points.length < 3) return;
      const pts = draft.points.slice();
      teardownDraft();
      addZone(pts);
      endDraw();
    }

    function cancelDraw() {
      if (!draft) return;
      teardownDraft();
      endDraw();
    }

    function teardownDraft() {
      draft.handles.forEach((h) => { h.map = null; });
      draft.line.setMap(null);
      draft.fill.setMap(null);
      draft.rubber.setMap(null);
      draft.label.map = null;
      draft = null;
    }

    function endDraw() {
      const hadFocus = toolsEl.contains(document.activeElement);
      app.classList.remove('is-drawing');
      zones.forEach((z) => z.handles.forEach((h) => { h.gmpDraggable = true; }));
      lockZoom(false);
      syncTools();
      if (hadFocus) tool('draw').focus();
    }

    function renderDraft() {
      const pts = draft.points;
      draft.line.setPath(pts);
      draft.fill.setPaths(pts.length >= 3 ? [pts] : []);
      if (pts.length >= 3) {
        draft.label.position = centroid(pts);
        draft.label.map = map;
        setTag(draft.label.content, zones.length + 1, areaOf(pts));
      } else {
        draft.label.map = null;
      }
      if (draft.handles[0]) draft.handles[0].content.classList.toggle('is-closable', pts.length >= 3);
      tool('undo').disabled = pts.length === 0;
      tool('finish').disabled = pts.length < 3;
      hintEl.textContent = pts.length >= 3
        ? 'Tap the first corner or Finish zone to close it'
        : 'Tap each corner of your lawn';
    }

    // While drawing, zoom stays at 19–21 so corners land precisely.
    function lockZoom(on) {
      if (on) {
        const z = map.getZoom();
        if (z < DRAW_ZOOM.min || z > DRAW_ZOOM.max) {
          map.moveCamera({
            center: z < DRAW_ZOOM.min && house ? house : map.getCenter(),
            zoom: Math.min(DRAW_ZOOM.max, Math.max(DRAW_ZOOM.min, z)),
          });
        }
        map.setOptions({ minZoom: DRAW_ZOOM.min, maxZoom: DRAW_ZOOM.max, disableDoubleClickZoom: true });
      } else {
        map.setOptions({ minZoom: null, maxZoom: null, disableDoubleClickZoom: false });
      }
    }

    // -- finished zones
    function addZone(points) {
      const zone = {
        points,
        polygon: new Polygon({ map, paths: [points], ...shapeStyle, zIndex: 2 }),
        handles: [],
        label: new AdvancedMarkerElement({ map, position: centroid(points), content: tagElement(), zIndex: 20 }),
        li: null,
      };
      points.forEach((p, i) => {
        const h = new AdvancedMarkerElement({
          map,
          position: p,
          content: handleElement('est-handle--edit'),
          gmpDraggable: true,
          zIndex: 10,
          title: 'Drag to adjust',
        });
        const move = (e) => {
          const ll = e && e.latLng ? e.latLng : h.position;
          if (!ll) return;
          zone.points[i] = toLit(ll);
          updateZone(zone);
        };
        h.addListener('drag', move);
        h.addListener('dragend', move);
        zone.handles.push(h);
      });
      zones.push(zone);
      renderList();
    }

    function removeZone(zone) {
      zone.polygon.setMap(null);
      zone.handles.forEach((h) => { h.map = null; });
      zone.label.map = null;
      zones.splice(zones.indexOf(zone), 1);
      renderList();
    }

    function clearDrawing() {
      if (draft) { teardownDraft(); endDraw(); }
      zones.slice().forEach(removeZone);
    }

    function updateZone(zone) {
      zone.polygon.setPaths([zone.points]);
      zone.label.position = centroid(zone.points);
      updateAreas();
    }

    // -- side panel
    function renderList() {
      zonesList.replaceChildren(...zones.map((zone, i) => {
        const li = el('li', 'est__zone');
        const name = el('span', 'est__zone-name');
        name.append(`Zone ${i + 1} · `, el('b'));
        const del = el('button', 'est__zone-del', '×');
        del.type = 'button';
        del.setAttribute('aria-label', `Delete zone ${i + 1}`);
        del.addEventListener('click', () => {
          const next = zones[i + 1] || zones[i - 1];
          removeZone(zone);
          // keep focus in the list (or on the draw button) after deleting
          (next && next.li ? next.li.querySelector('button') : tool('draw')).focus();
        });
        li.append(el('span', 'est__swatch'), name, del);
        zone.li = li;
        return li;
      }));
      updateAreas();
      syncTools();
    }

    function updateAreas() {
      let total = 0;
      zones.forEach((zone, i) => {
        const a = areaOf(zone.points);
        total += a;
        zone.li.querySelector('b').textContent = m2(a);
        setTag(zone.label.content, i + 1, a);
      });
      if (draft && draft.points.length >= 3) setTag(draft.label.content, zones.length + 1, areaOf(draft.points));
      zonesEmpty.hidden = zones.length > 0;
      totalEl.hidden = zones.length === 0;
      totalEl.querySelector('b').textContent = m2(total);
      const detail = { zones: zones.map((z) => ({ area: areaOf(z.points), path: z.points.slice() })), total };
      onZones(detail);
      section.dispatchEvent(new CustomEvent('estimator:zones', { bubbles: true, detail }));
    }

    // which tools show: "Draw zone" when idle inside the area; undo / cancel / finish while drawing
    function syncTools() {
      const drawing = !!draft;
      toolsEl.hidden = !inArea && !drawing;
      hintEl.hidden = !drawing;
      tool('draw').hidden = drawing || !inArea;
      tool('draw').textContent = zones.length ? 'Draw another zone' : 'Draw zone';
      ['undo', 'cancel', 'finish'].forEach((a) => { tool(a).hidden = !drawing; });
    }
  }

  // =====================================================================
  // Stage 3: price + request
  // =====================================================================
  const job = { address: '', location: null, zones: [], total: 0 };
  const priceEl = section.querySelector('.est__price');
  const freqEl = section.querySelector('.est__freq');
  const extrasEl = section.querySelector('.est__extras');
  const amountEl = section.querySelector('.est__amount-val');
  const breakdownEl = section.querySelector('.est__breakdown');
  const bookBtn = section.querySelector('.est__book');
  const form = section.querySelector('.est__form');
  const sendBtn = form.querySelector('.est__send');
  const sendLabel = form.querySelector('.est__send-label');
  const failEl = form.querySelector('.est__fail');
  const failText = form.querySelector('.est__fail-text');
  const sentEl = section.querySelector('.est__sent');
  const money = (n) => PRICING.symbol + n.toLocaleString('en-AU');

  // frequency (radio chips) and extras (switches), built from PRICING
  PRICING.frequencies.forEach((f, i) => {
    const label = el('label', 'est__seg');
    const input = el('input');
    input.type = 'radio';
    input.name = 'est-frequency';
    input.value = f.id;
    input.checked = i === 0;
    const text = el('span', null, f.label);
    if (f.discount) text.append(el('small', null, '−' + Math.round(f.discount * 100) + '%'));
    label.append(input, text);
    freqEl.append(label);
  });
  PRICING.extras.forEach((x) => {
    const label = el('label', 'est__extra');
    const input = el('input');
    input.type = 'checkbox';
    input.name = 'est-extra';
    input.value = x.id;
    label.append(input, el('span', 'est__switch'), el('span', 'est__extra-name', x.label), el('b', null, '+' + money(x.price)));
    extrasEl.append(label);
  });
  freqEl.addEventListener('change', renderPrice);
  extrasEl.addEventListener('change', renderPrice);

  const selection = () => ({
    frequency: PRICING.frequencies.find((f) => f.id === (freqEl.querySelector('input:checked') || {}).value) || PRICING.frequencies[0],
    extras: PRICING.extras.filter((x) => extrasEl.querySelector(`input[value="${x.id}"]`).checked),
  });

  function priceFor(totalM2, frequency, extras) {
    const area = Math.round(totalM2);
    const mowing = PRICING.minimum + Math.max(0, area - PRICING.includedM2) * PRICING.perExtraM2;
    const extrasSum = extras.reduce((s, x) => s + x.price, 0);
    return Math.round(mowing * (1 - frequency.discount) + extrasSum);
  }

  function renderPrice() {
    const { frequency, extras } = selection();
    amountEl.textContent = money(priceFor(job.total, frequency, extras));
    const parts = [m2(job.total), frequency.label + (frequency.discount ? ' −' + Math.round(frequency.discount * 100) + '%' : '')];
    if (extras.length) parts.push(extras.length === 1 ? '1 extra' : extras.length + ' extras');
    breakdownEl.textContent = parts.join(' · ');
  }

  function onZones({ zones, total }) {
    job.zones = zones;
    job.total = total;
    chipEl.hidden = zones.length === 0;
    chipEl.querySelector('b').textContent = m2(total);
    priceEl.hidden = zones.length === 0;
    if (zones.length) renderPrice();
  }

  // a new address: back to the price with the "Book" button (typed details are kept)
  function resetRequest() {
    form.hidden = true;
    failEl.hidden = true;
    sentEl.hidden = true;
    bookBtn.hidden = false;
  }

  bookBtn.addEventListener('click', () => {
    bookBtn.hidden = true;
    form.hidden = false;
    form.elements.name.focus({ preventScroll: true });
    form.scrollIntoView({ behavior: reduce.matches ? 'auto' : 'smooth', block: 'nearest' });
  });

  // ---- validation (the server checks again)
  const rules = {
    name: (v) => (v.trim().length >= 2 ? '' : 'Please enter your name.'),
    phone: (v) => (/^[\d\s+\-()]+$/.test(v.trim()) && v.replace(/\D/g, '').length >= 8 ? '' : 'Please enter a valid phone number.'),
    email: (v) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) ? '' : 'Please enter a valid email address.'),
    day: () => (form.querySelector('input[name="day"]:checked') ? '' : 'Please choose a preferred day.'),
  };
  function showError(name, msg) {
    const err = section.querySelector(`#est-${name}-err`);
    err.textContent = msg;
    err.hidden = !msg;
    const field = name === 'day' ? null : form.elements[name];
    if (field) field.setAttribute('aria-invalid', msg ? 'true' : 'false');
  }
  form.addEventListener('input', (e) => {
    const name = e.target.name;
    if (!rules[name]) return;
    const err = section.querySelector(`#est-${name}-err`);
    if (!err.hidden) showError(name, rules[name](e.target.value)); // clear errors as they're fixed
  });

  let sending = false;
  function setSending(on) {
    sending = on;
    sendBtn.disabled = on;
    sendLabel.textContent = on ? 'Sending…' : 'Send request';
    form.setAttribute('aria-busy', String(on));
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (sending) return;
    failEl.hidden = true;

    let firstBad = null;
    Object.keys(rules).forEach((name) => {
      const msg = rules[name](name === 'day' ? '' : form.elements[name].value);
      showError(name, msg);
      if (msg && !firstBad) firstBad = name;
    });
    if (firstBad) {
      (firstBad === 'day' ? form.querySelector('input[name="day"]') : form.elements[firstBad]).focus();
      return;
    }

    const { frequency, extras } = selection();
    const payload = {
      address: job.address,
      location: job.location,
      zones: job.zones.map((z) => ({ path: z.path })),
      totalM2: Math.round(job.total),
      frequency: frequency.id,
      extras: extras.map((x) => x.id),
      price: priceFor(job.total, frequency, extras),
      name: form.elements.name.value.trim(),
      phone: form.elements.phone.value.trim(),
      email: form.elements.email.value.trim(),
      day: form.querySelector('input[name="day"]:checked').value,
      notes: form.elements.notes.value.trim(),
      company: form.elements.company.value, // honeypot
    };

    setSending(true);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      const res = await fetch('/api/quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      let body = null;
      try { body = await res.json(); } catch { /* not JSON, e.g. a 404 page */ }
      if (res.ok && body && body.ok) {
        form.hidden = true;
        sentEl.hidden = false;
        sentEl.focus({ preventScroll: true });
        sentEl.scrollIntoView({ behavior: reduce.matches ? 'auto' : 'smooth', block: 'nearest' });
      } else {
        showFail(res.status === 400 && body && body.error ? body.error : null);
      }
    } catch {
      showFail(null);
    } finally {
      clearTimeout(timer);
      setSending(false);
    }
  });

  function showFail(message) {
    failText.textContent = message || "We couldn't send your request.";
    failEl.hidden = false;
  }
  form.querySelector('.est__retry').addEventListener('click', () => {
    if (form.requestSubmit) form.requestSubmit();
    else form.dispatchEvent(new Event('submit', { cancelable: true }));
  });

  // ---------- small DOM helpers ----------
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function m2(a) {
    return Math.round(a).toLocaleString('en-AU') + ' m²';
  }

  // square corner handle, like the hero's (hit area bigger than the square)
  function handleElement(cls) {
    const n = el('div', 'est-handle ' + cls);
    n.append(el('span'));
    return n;
  }

  // on-map label: "ZONE 2" + area in lime
  function tagElement() {
    const n = el('div', 'est-tag');
    n.append(el('span', 'est-tag__name'), el('b', 'est-tag__area'));
    return n;
  }
  function setTag(node, n, a) {
    node.querySelector('.est-tag__name').textContent = 'Zone ' + n;
    node.querySelector('.est-tag__area').textContent = m2(a);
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
      const p = el('p', 'est__result-text');
      p.append(el('strong', null, "We don't mow there yet"));
      body.append(
        p,
        el('p', 'est__muted', `About ${km} km from the CBD. We cover ${SERVICE_RADIUS_M / 1000} km for now.`),
        el('p', 'est__notify', 'Notify me'),
      );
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
