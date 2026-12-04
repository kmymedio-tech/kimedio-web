/**
 * C-252 — mapa Leaflet kimedio (iconos ✓/✗, peek+carrusel, filtros).
 * Base C-251. Solo paquete local. Sin Hostinger.
 */
(function () {
  'use strict';

  var PIN_COLORS = { ok: '#157A3C', bad: '#C62828', closed: '#9AA0B0' };
  var ZOOM_DOT_MAX = 13;
  var ZOOM_MIXED_MAX = 15;
  var ZOOM_TAP_MIN = 14;
  var GRID_PX = 70;
  var DRAG_TOL_PX = 10;
  var DEFAULT_CENTER = [40.4168, -3.7038];
  var DEFAULT_ZOOM = 15;
  var MADRID_BOUNDS = [[40.15, -3.95], [40.62, -3.48]];
  var GRAY_CLASS = 'kmap-gray-b';
  var VIEW_KEY = 'kym_map_view';
  var NEAR_KM = 0.9;

  var map = null;
  var layer = null;
  var tileLayer = null;
  var markersById = new Map();
  var focusId = null;
  var leafletPromise = null;
  var inited = false;
  var peekId = null;
  var userMarker = null;
  var suppressTapUntil = 0;
  var lastPointer = null;
  var tileLoadCount = 0;

  var LEAFLET_CSS = [
    { href: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css', integrity: 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=' },
  ];
  var LEAFLET_JS = [
    { src: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js', integrity: 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=' },
  ];

  function loadStylesheet(file) {
    return new Promise(function (resolve, reject) {
      if ([].some.call(document.querySelectorAll('link[rel="stylesheet"]'), function (el) {
        return el.getAttribute('href') === file.href;
      })) return resolve();
      var link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = file.href;
      if (file.integrity) {
        link.integrity = file.integrity;
        link.crossOrigin = '';
      }
      link.onload = function () { resolve(); };
      link.onerror = function () { reject(new Error('css ' + file.href)); };
      document.head.appendChild(link);
    });
  }

  function loadScript(file) {
    return new Promise(function (resolve, reject) {
      if (window.L && file.src.indexOf('leaflet.js') !== -1) return resolve();
      var script = document.createElement('script');
      script.src = file.src;
      script.async = false;
      if (file.integrity) {
        script.integrity = file.integrity;
        script.crossOrigin = '';
      }
      script.onload = function () { resolve(); };
      script.onerror = function () { reject(new Error('js ' + file.src)); };
      document.head.appendChild(script);
    });
  }

  function ensureLeaflet() {
    if (window.L) return Promise.resolve();
    if (leafletPromise) return leafletPromise;
    leafletPromise = Promise.all(LEAFLET_CSS.map(loadStylesheet)).then(function () {
      return LEAFLET_JS.reduce(function (p, f) {
        return p.then(function () { return loadScript(f); });
      }, Promise.resolve());
    }).catch(function (err) {
      leafletPromise = null;
      throw err;
    });
    return leafletPromise;
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function haversineKm(aLat, aLng, bLat, bLng) {
    var R = 6371;
    var toRad = Math.PI / 180;
    var dLat = (bLat - aLat) * toRad;
    var dLng = (bLng - aLng) * toRad;
    var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(aLat * toRad) * Math.cos(bLat * toRad) *
      Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.sqrt(s));
  }

  /** Iconos aprobados April 10:27: círculo ✓ / cuadrado ✗ / punto gris. */
  function statusIconHtml(estado, size) {
    size = size || 18;
    if (window.KymStatusIcon) return window.KymStatusIcon.html(estado, size);
    var e = estado === 'ok' || estado === 'bad' || estado === 'closed' ? estado : 'closed';
    var label = e === 'ok' ? 'Suele haber sitio' : e === 'bad' ? 'No suele haber sitio' : 'Cerrado';
    if (e === 'ok') {
      return '<span class="kico kico--ok" style="width:' + size + 'px;height:' + size + 'px" aria-label="' + label + '" role="img">' +
        '<svg viewBox="0 0 24 24" width="' + size + '" height="' + size + '" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#157A3C"/></svg></span>';
    }
    if (e === 'bad') {
      return '<span class="kico kico--bad" style="width:' + size + 'px;height:' + size + 'px" aria-label="' + label + '" role="img">' +
        '<svg viewBox="0 0 24 24" width="' + size + '" height="' + size + '" aria-hidden="true"><rect x="2" y="2" width="20" height="20" rx="5" fill="#C62828"/></svg></span>';
    }
    var s = Math.max(6, Math.round(size * 0.45));
    return '<span class="kico kico--cl" style="width:' + size + 'px;height:' + size + 'px" aria-label="' + label + '" role="img">' +
      '<span class="kico__dot" style="width:' + s + 'px;height:' + s + 'px;background:#9AA0B0;border-radius:50%;display:block;margin:auto"></span></span>';
  }

  function colorOf(row) {
    if (row.estado === 'closed') return PIN_COLORS.closed;
    return row.estado === 'ok' ? PIN_COLORS.ok : PIN_COLORS.bad;
  }

  function createStatusPinIcon(row, size, focused, withLabel) {
    var e = row.estado === 'ok' ? 'ok' : row.estado === 'closed' ? 'closed' : 'bad';
    var label = e === 'ok' ? 'Suele haber sitio' : e === 'bad' ? 'No suele haber sitio' : 'Cerrado';
    var sz = e === 'closed' ? Math.max(6, Math.round(size * 0.55)) : size;
    var cls = focused ? ' map-pin-focus' : '';
    var iconInner = statusIconHtml(e, sz);
    var html = '<div class="map-status-pin" role="img" aria-label="' + escapeHtml((row[0] || '') + ', ' + label) + '">' +
      (withLabel ? '<div class="map-named-pin__label">' + escapeHtml(row[0] || '') + '</div>' : '') +
      '<span class="map-status-pin__ico" aria-hidden="true">' + iconInner + '</span></div>';
    var w = withLabel ? Math.max(sz + 8, 120) : sz + 4;
    var h = withLabel ? sz + 22 : sz + 4;
    return L.divIcon({
      className: 'map-pin-icon map-pin-icon--status' + cls,
      html: html,
      iconSize: [w, h],
      iconAnchor: [w / 2, h - 2],
    });
  }

  function importanceOf(d) {
    return (Number(d[3]) || 0) * (Number(d[4]) || 0);
  }

  function rowsForMap() {
    var rows;
    var vibes = window.__vibes;
    // C-272 cerca de mí: no usar pool con radio 700 m (vacía el mapa).
    if (nearMode) {
      rows = (window.DD || []).slice();
      if (window.KymEstado && window.KymEstado.applyAll) window.KymEstado.applyAll(rows);
      rows = rows.filter(function (r) {
        if (!(window.KymEstado && window.KymEstado.visibleMapa(r))) return false;
        // mapa: sin filtro de tipo por defecto (diseño B); si el usuario pulsa mfil, sí filtra
        if (vibes && vibes.size && !vibes.has(r.kind)) return false;
        return Number.isFinite(Number(r.lat)) && Number.isFinite(Number(r.lng));
      });
      if (nearCenter) {
        rows = rows.slice().sort(function (a, b) {
          return haversineKm(nearCenter.lat, nearCenter.lng, a.lat, a.lng) -
            haversineKm(nearCenter.lat, nearCenter.lng, b.lat, b.lng);
        }).slice(0, NEAR_N);
      }
      return rows;
    }
    try {
      if (window.__kf && typeof window.__kf.pool === 'function') {
        rows = window.__kf.pool().slice();
      }
    } catch (_) {
      rows = null;
    }
    if (!rows) {
      rows = window.DD || [];
      if (window.KymEstado && window.KymEstado.applyAll) window.KymEstado.applyAll(rows);
      rows = rows.filter(function (r) {
        if (!(window.KymEstado && window.KymEstado.visibleMapa(r))) return false;
        if (vibes && vibes.size && !vibes.has(r.kind)) return false;
        return true;
      });
    } else {
      if (window.KymEstado && window.KymEstado.applyAll) window.KymEstado.applyAll(rows);
      rows = rows.filter(function (r) {
        return window.KymEstado && window.KymEstado.visibleMapa
          ? window.KymEstado.visibleMapa(r)
          : r.estado === 'ok' || r.estado === 'bad';
      });
    }
    return rows.filter(function (r) {
      return Number.isFinite(Number(r.lat)) && Number.isFinite(Number(r.lng));
    });
  }

  function pickModes(data) {
    var result = new Map();
    var zoom = map.getZoom();
    var pinMode = zoom <= ZOOM_DOT_MAX ? 'dot11' : 'dot14';
    data.forEach(function (d) {
      result.set(d.id, (focusId && d.id === focusId) ? 'named' : pinMode);
    });
    return result;
  }

  function inViewport(d, pad) {
    var b = map.getBounds().pad(pad || 0.05);
    return b.contains([d.lat, d.lng]);
  }

  function updateCount(n) {
    var el = document.getElementById('kmap-count');
    if (!el) return;
    el.textContent = n + (n === 1 ? ' local' : ' locales');
    var strip = document.getElementById('kmap-filcount');
    if (strip) strip.textContent = n + (n === 1 ? ' local' : ' locales');
  }

  function nearbyFor(d, limit) {
    limit = limit || 12;
    var pool = rowsForMap().filter(function (x) { return x.id !== d.id; });
    pool.sort(function (a, b) {
      var da = haversineKm(d.lat, d.lng, a.lat, a.lng);
      var db = haversineKm(d.lat, d.lng, b.lat, b.lng);
      var sameA = (a.kind === d.kind) ? 0 : 1;
      var sameB = (b.kind === d.kind) ? 0 : 1;
      return sameA - sameB || da - db;
    });
    return pool.filter(function (x) {
      return haversineKm(d.lat, d.lng, x.lat, x.lng) <= NEAR_KM * 2.2;
    }).slice(0, limit);
  }

  function renderCarousel(d) {
    var wrap = document.getElementById('knear');
    if (!wrap) return;
    var near = nearbyFor(d, 10);
    if (!near.length) {
      wrap.hidden = true;
      wrap.innerHTML = '';
      return;
    }
    wrap.hidden = false;
    wrap.innerHTML =
      '<div class="knear__head">Cerca y con el mismo filtro</div>' +
      '<div class="knear__row" role="list">' +
      near.map(function (x) {
        var st = (window.KymStatusIcon && window.KymStatusIcon.phrase) ? window.KymStatusIcon.phrase(x.estado) : (x.estado === 'ok' ? 'Suele haber sitio' : 'No suele haber sitio');
        return '<button type="button" class="knear__card" role="listitem" data-id="' + escapeHtml(x.id) + '" aria-label="' +
          escapeHtml((x[0] || '') + ', ' + st) + '">' +
          '<span class="knear__ico" aria-hidden="true">' + statusIconHtml(x.estado, 16) + '</span>' +
          '<span class="knear__txt"><b>' + escapeHtml(x[0] || '') + '</b>' +
          '<em>' + escapeHtml(st) + (x.barrio ? ' · ' + escapeHtml(x.barrio) : '') + '</em></span></button>';
      }).join('') +
      '</div>';
    var sh = document.getElementById('msheet');
    if (sh) sh.classList.add('has-knear');
  }

  function hideCarousel() {
    var wrap = document.getElementById('knear');
    if (wrap) {
      wrap.hidden = true;
      wrap.innerHTML = '';
    }
    var sh = document.getElementById('msheet');
    if (sh) sh.classList.remove('has-knear');
  }

  function showPeek(d) {
    peekId = d.id;
    focusId = d.id;
    var card = document.getElementById('kpeek');
    if (!card) return;
    var st = d.estado === 'ok' ? 'Suele haber sitio' : 'No suele haber sitio';
    var stEstado = d.estado === 'ok' ? 'ok' : 'bad';
    card.hidden = false;
    card.dataset.id = d.id;
    card.innerHTML =
      '<span class="kpeek__ico" aria-hidden="true">' + statusIconHtml(stEstado, 22) + '</span>' +
      '<div class="kpeek__body">' +
      '<b class="kpeek__name">' + escapeHtml(d[0] || '') + '</b>' +
      '<span class="kpeek__meta"><span class="kpeek__st">' + escapeHtml(st) + '</span>' +
      (d.barrio ? ' · ' + escapeHtml(d.barrio) : '') +
      (d.kind ? ' · ' + escapeHtml(d.kind === 'Comer' ? 'Restaurantes' : d.kind === 'Dulce' ? 'Pastelerías' : d.kind === 'Copas' ? 'Bares' : d.kind) : '') +
      '</span></div>' +
      '<button type="button" class="kpeek__go" data-go="1">Ver ficha</button>';
    renderCarousel(d);
    try {
      if (window.KymShared) window.KymShared.write({ focusId: d.id });
    } catch (_) {}
    rebuild();
  }

  function hidePeek() {
    peekId = null;
    var card = document.getElementById('kpeek');
    if (card) {
      card.hidden = true;
      card.removeAttribute('data-id');
      card.innerHTML = '';
    }
    hideCarousel();
  }

  function openFichaFromRow(d) {
    hidePeek();
    var sh = document.getElementById('msheet');
    if (sh) {
      sh.hidden = true;
      document.body.style.overflow = '';
    }
    var sc = document.getElementById('scroller');
    if (sc && window.openFicha) {
      var found = null;
      sc.querySelectorAll('.fc').forEach(function (c) {
        var fn = c.querySelector('.fn');
        if (fn && fn.textContent === d[0]) found = c;
      });
      if (!found) {
        sc.insertAdjacentHTML('afterbegin', window.fcard(d, 0, true));
        found = sc.querySelector('.fc');
        if (found) {
          found.dataset.x = '1';
          found.tabIndex = 0;
          found.setAttribute('role', 'button');
        }
      }
      if (found) window.openFicha(found);
    }
  }

  function onPinActivate(d) {
    if (Date.now() < suppressTapUntil) return;
    if (map && map.getZoom() < ZOOM_TAP_MIN) {
      map.setView([d.lat, d.lng], ZOOM_TAP_MIN, { animate: true });
      return;
    }
    showPeek(d);
  }

  function rebuild() {
    if (!map || !layer) return;
    layer.clearLayers();
    markersById.clear();
    var all = rowsForMap();
    var data = all.filter(function (d) { return inViewport(d, 0.08); });
    var modes = pickModes(data);
    var zoom = map.getZoom();
    var tappable = zoom >= ZOOM_TAP_MIN;
    data.forEach(function (d) {
      var mode = modes.get(d.id) || 'dot11';
      if (mode === 'hidden') return;
      var focused = (focusId && d.id === focusId) || (peekId && d.id === peekId);
      var size = mode === 'dot14' ? 18 : 14;
      if (!tappable && mode !== 'named') size = 9;
      if (mode === 'named') size = 20;
      var icon = createStatusPinIcon(d, size, focused, mode === 'named');
      var m = L.marker([d.lat, d.lng], {
        icon: icon,
        keyboard: tappable,
        interactive: true,
        bubblingMouseEvents: false,
        title: (d[0] || '') + (d.estado === 'ok' ? ' — Suele haber sitio' : ' — No suele haber sitio'),
      });
      m.on('click', function (ev) {
        if (ev && ev.originalEvent) {
          L.DomEvent.stopPropagation(ev.originalEvent);
          L.DomEvent.preventDefault(ev.originalEvent);
        }
        onPinActivate(d);
      });
      m.addTo(layer);
      markersById.set(d.id, m);
    });
    updateCount(data.length);
    syncFilterStrip();
    window.__KYM_MAP_STATS = {
      visibles: data.length,
      dibujados: markersById.size,
      focusId: focusId,
      peekId: peekId,
      zoom: zoom,
      tappable: tappable,
      gray: GRAY_CLASS,
      tiles_loaded_session: tileLoadCount,
    };
  }

  function saveView() {
    if (!map) return;
    try {
      var c = map.getCenter();
      sessionStorage.setItem(VIEW_KEY, JSON.stringify({ lat: c.lat, lng: c.lng, z: map.getZoom() }));
    } catch (_) {}
  }

  function loadView() {
    try {
      var raw = sessionStorage.getItem(VIEW_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (_) {
      return null;
    }
  }

  function applyGray(el) {
    el.classList.remove('kmap-gray-a', 'kmap-gray-b', 'kmap-gray-c');
    el.classList.add(GRAY_CLASS);
  }

  function setGrayIntensity(level) {
    if (level === 'a' || level === 'b' || level === 'c') GRAY_CLASS = 'kmap-gray-' + level;
    var el = document.getElementById('kmap');
    if (el) applyGray(el);
  }

  function wireDragGuard() {
    var el = document.getElementById('kmap');
    if (!el || el.dataset.dragGuard) return;
    el.dataset.dragGuard = '1';
    el.addEventListener('pointerdown', function (e) {
      lastPointer = { x: e.clientX, y: e.clientY, moved: false };
    }, { passive: true });
    el.addEventListener('pointermove', function (e) {
      if (!lastPointer) return;
      var dx = e.clientX - lastPointer.x;
      var dy = e.clientY - lastPointer.y;
      if (dx * dx + dy * dy > DRAG_TOL_PX * DRAG_TOL_PX) {
        lastPointer.moved = true;
        suppressTapUntil = Date.now() + 350;
      }
    }, { passive: true });
    el.addEventListener('pointerup', function () {
      if (lastPointer && lastPointer.moved) suppressTapUntil = Date.now() + 350;
      lastPointer = null;
    }, { passive: true });
    el.addEventListener('pointercancel', function () {
      lastPointer = null;
      suppressTapUntil = Date.now() + 350;
    }, { passive: true });
  }

  function ensureMap() {
    if (inited && map) return Promise.resolve(map);
    return ensureLeaflet().then(function () {
      var el = document.getElementById('kmap');
      if (!el) throw new Error('sin #kmap');
      if (map) return map;
      applyGray(el);
      wireDragGuard();
      var saved = loadView();
      map = L.map(el, {
        center: saved ? [saved.lat, saved.lng] : DEFAULT_CENTER,
        zoom: saved && saved.z ? saved.z : DEFAULT_ZOOM,
        minZoom: 13,
        maxBounds: MADRID_BOUNDS,
        maxBoundsViscosity: 0.8,
        zoomControl: true,
        tapTolerance: DRAG_TOL_PX,
      });
      tileLoadCount = 0;
      tileLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        className: 'kmap-tiles',
      }).addTo(map);
      tileLayer.on('tileload', function () { tileLoadCount += 1; });
      layer = L.layerGroup().addTo(map);
      map.on('movestart', function () {
        suppressTapUntil = Date.now() + 400;
      });
      map.on('zoomstart', function () {
        suppressTapUntil = Date.now() + 400;
      });
      map.on('moveend', function () {
        saveView();
        rebuild();
      });
      map.on('zoomend', function () {
        saveView();
        rebuild();
      });
      map.on('click', function () {
        if (Date.now() < suppressTapUntil) return;
        hidePeek();
        focusId = null;
        rebuild();
      });
      inited = true;
      return map;
    });
  }

  var nearMode = false;
  var nearCenter = null;
  var NEAR_N = 40;

  function setUserDot(lat, lng) {
    if (userMarker) map.removeLayer(userMarker);
    userMarker = L.circleMarker([lat, lng], {
      radius: 8,
      color: '#35589B',
      weight: 2,
      fillColor: '#6BA3E8',
      fillOpacity: 0.9,
    }).addTo(map);
  }

  function locateMe() {
    function go(lat, lng) {
      ensureMap().then(function () {
        nearMode = true;
        nearCenter = { lat: lat, lng: lng };
        map.setView([lat, lng], 15, { animate: true });
        setUserDot(lat, lng);
        try {
          if (window.__kf && window.__kf.sel) {
            window.__kf.sel.near = true;
            if (typeof window.__kf.changed === 'function') window.__kf.changed();
          }
        } catch (_) {}
        rebuild();
      });
    }
    if (!navigator.geolocation) {
      go(40.4168, -3.7038);
      return;
    }
    navigator.geolocation.getCurrentPosition(function (pos) {
      go(pos.coords.latitude, pos.coords.longitude);
    }, function () {
      go(40.4168, -3.7038);
    }, { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 });
  }

  function searchHere() {
    if (!map) return;
    rebuild();
    var btn = document.getElementById('kmap-here');
    if (btn) {
      btn.classList.add('on');
      setTimeout(function () { btn.classList.remove('on'); }, 600);
    }
  }

  function open(opts) {
    opts = opts || {};
    focusId = opts.focusId || null;
    if (opts.nearMode) {
      nearMode = true;
      if (opts.center) nearCenter = { lat: opts.center.lat, lng: opts.center.lng };
    }
    if (!opts.focusId) hidePeek();
    ensureMap().then(function () {
      setTimeout(function () {
        map.invalidateSize();
        var rows = rowsForMap();
        if (focusId) {
          var hit = rows.find(function (r) { return r.id === focusId; }) ||
            (window.DD || []).find(function (r) { return r.id === focusId; });
          if (hit && Number.isFinite(Number(hit.lat))) {
            map.setView([hit.lat, hit.lng], Math.max(map.getZoom(), 15), { animate: false });
            showPeek(hit);
            rebuild();
            return;
          }
        } else if (opts.center && opts.center.lat != null) {
          map.setView([opts.center.lat, opts.center.lng], opts.zoom || 15, { animate: false });
          if (opts.nearMode) setUserDot(opts.center.lat, opts.center.lng);
        } else if (!nearMode) {
          map.setView(DEFAULT_CENTER, DEFAULT_ZOOM, { animate: false });
        }
        rebuild();
      }, 60);
    }).catch(function (e) {
      console.error('KymMap', e);
    });
  }

  function onClose() {
    focusId = null;
    hidePeek();
    saveView();
  }

  function syncFilterStrip() {
    var strip = document.getElementById('kmap-filstrip');
    if (!strip || !window.__kf || !window.__kf.sel) return;
    var sel = window.__kf.sel;
    strip.querySelectorAll('[data-fk]').forEach(function (btn) {
      var k = btn.getAttribute('data-fk');
      var on = false;
      if (k === 'free') on = !!sel.free;
      else if (k === 'near') on = !!sel.near;
      else if (k === 'pet') on = !!sel.pet;
      else if (k === 'glu') on = !!sel.glu;
      else if (k === 'val') on = !!sel.valSort;
      else if (k === 'comida') on = !!(sel.comida && sel.comida.size);
      else if (k === 'barrio') on = !!(sel.barrio && sel.barrio.size);
      else if (k === 'tick') on = !!(sel.tick && sel.tick.size);
      else if (k === 'ocasion') on = !!(sel.ocasion && sel.ocasion.size);
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function wireFilterStrip() {
    var strip = document.getElementById('kmap-filstrip');
    if (!strip || strip.dataset.wired) return;
    strip.dataset.wired = '1';
    strip.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-fk]');
      if (!btn || !window.__kf || !window.__kf.sel) return;
      var k = btn.getAttribute('data-fk');
      var sel = window.__kf.sel;
      e.preventDefault();
      if (k === 'clear') {
        Object.keys(sel).forEach(function (key) {
          if (sel[key] && typeof sel[key] === 'object' && sel[key].clear) sel[key].clear();
          else if (typeof sel[key] === 'boolean') sel[key] = false;
          else if (typeof sel[key] === 'number') sel[key] = 0;
        });
        window.__kf.changed();
        rebuild();
        return;
      }
      if (k === 'close') {
        var sh = document.getElementById('msheet');
        if (sh) { sh.hidden = true; document.body.classList.remove('map-on'); document.body.style.overflow = ''; }
        onClose();
        return;
      }
      if (k === 'val') {
        sel.valSort = !sel.valSort;
        window.__kf.changed();
        rebuild();
        return;
      }
      if (k === 'free' || k === 'near' || k === 'pet' || k === 'glu') {
        sel[k] = !sel[k];
        window.__kf.changed();
        rebuild();
        return;
      }
      /* Tipo / Barrio / Ticket → abre panel completo de filtros */
      if (window.__kf.setOpen) window.__kf.setOpen(true);
    });
  }

  function wireUi() {
    wireFilterStrip();
    var peek = document.getElementById('kpeek');
    if (peek && !peek.dataset.wired) {
      peek.dataset.wired = '1';
      peek.addEventListener('click', function (e) {
        var go = e.target.closest('[data-go],.kpeek__go,.kpeek__body,.kpeek__name');
        if (!go) return;
        var id = peek.dataset.id;
        if (!id) return;
        var row = (window.DD || []).find(function (r) { return r.id === id; });
        if (row) openFichaFromRow(row);
      });
    }
    var near = document.getElementById('knear');
    if (near && !near.dataset.wired) {
      near.dataset.wired = '1';
      near.addEventListener('click', function (e) {
        var card = e.target.closest('.knear__card');
        if (!card) return;
        var id = card.getAttribute('data-id');
        var row = (window.DD || []).find(function (r) { return r.id === id; });
        if (!row || !map) return;
        map.setView([row.lat, row.lng], Math.max(map.getZoom(), 16), { animate: true });
        showPeek(row);
      });
    }
    var loc = document.getElementById('kmap-loc');
    if (loc && !loc.dataset.wired) {
      loc.dataset.wired = '1';
      loc.addEventListener('click', function (e) {
        e.preventDefault();
        locateMe();
      });
    }
    var here = document.getElementById('kmap-here');
    if (here && !here.dataset.wired) {
      here.dataset.wired = '1';
      here.addEventListener('click', function (e) {
        e.preventDefault();
        searchHere();
      });
    }
    var home = document.getElementById('mbnav-home');
    if (home && !home.dataset.wired) {
      home.dataset.wired = '1';
      home.addEventListener('click', function () {
        hidePeek();
        var sh = document.getElementById('msheet');
        if (sh) {
          sh.hidden = true;
          document.body.style.overflow = '';
        }
        onClose();
        window.scrollTo(0, 0);
      });
    }
    var fil = document.getElementById('mbnav-fil');
    if (fil && !fil.dataset.wired) {
      fil.dataset.wired = '1';
      fil.addEventListener('click', function () {
        if (window.__kf && window.__kf.setOpen) window.__kf.setOpen(true);
      });
    }
  }

  document.addEventListener('DOMContentLoaded', wireUi);
  if (document.readyState !== 'loading') wireUi();

  var prevOnChange = window.__onChange;
  window.__onChange = function () {
    try { if (typeof prevOnChange === 'function') prevOnChange(); } catch (_) {}
    var sh = document.getElementById('msheet');
    if (sh && !sh.hidden) {
      rebuild();
      if (peekId) {
        var row = (window.DD || []).find(function (r) { return r.id === peekId; });
        if (row && rowsForMap().some(function (r) { return r.id === peekId; })) {
          renderCarousel(row);
        } else {
          hidePeek();
        }
      }
    }
    try {
      if (window.KymShared) {
        var vibes = window.__vibes ? Array.from(window.__vibes) : [];
        var sel = window.__kf && window.__kf.sel;
        window.KymShared.write({
          vibes: vibes,
          filtros: sel ? {
            free: !!sel.free,
            near: !!sel.near,
            pet: !!sel.pet,
            glu: !!sel.glu,
            val: sel.val || 0,
            tick: sel.tick ? Array.from(sel.tick) : [],
            comida: sel.comida ? Array.from(sel.comida) : [],
            barrio: sel.barrio ? Array.from(sel.barrio) : [],
            ocasion: sel.ocasion ? Array.from(sel.ocasion) : [],
          } : null,
        });
      }
    } catch (_) {}
  };

  window.KymMap = {
    open: open,
    onClose: onClose,
    rebuild: rebuild,
    ensureMap: ensureMap,
    hidePeek: hidePeek,
    showPeek: showPeek,
    setGrayIntensity: setGrayIntensity,
    locateMe: locateMe,
    statusIconHtml: statusIconHtml,
    getTileLoadCount: function () { return tileLoadCount; },
    getZoom: function () { return map ? map.getZoom() : null; },
    getMinZoom: function () { return map ? map.getMinZoom() : null; },
  };
})();
