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
  var DEFAULT_ZOOM = 16;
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
    if (row.estado === 'closed' || row.estado === 'sin') return PIN_COLORS.closed;
    return row.estado === 'ok' ? PIN_COLORS.ok : PIN_COLORS.bad;
  }

  /** C-273 mapa final: circulo verde / cuadrado rojo LISOS (sin glifos), borde blanco; seleccionado x1,4 con aro azul y nombre al lado. */
  function createStatusPinIcon(row, size, focused) {
    var e = row.estado === 'ok' ? 'ok' : row.estado === 'sin' ? 'sin' : 'bad';
    var label = e === 'ok' ? 'suele haber sitio' : e === 'sin' ? 'sin información aún' : 'no suele haber sitio';
    var side = 'r';
    try {
      var pt = map.latLngToContainerPoint([row.lat, row.lng]);
      if (pt.x > map.getSize().x * 0.58) side = 'l';
    } catch (_) {}
    var html = '<div class="kpin' + (focused ? ' kpin--sel' : '') + '">' +
      '<span class="kpin__dot kpin__dot--' + e + '" style="width:' + size + 'px;height:' + size + 'px" role="img" aria-label="' +
      escapeHtml((row[0] || '') + ', ' + label) + '"></span>' +
      (focused ? '<span class="kpin__lb kpin__lb--' + side + '">' + escapeHtml(row[0] || '') + '</span>' : '') +
      '</div>';
    return L.divIcon({
      className: 'map-pin-icon' + (focused ? ' map-pin-focus' : ''),
      html: html,
      iconSize: [44, 44],
      iconAnchor: [22, 22],
    });
  }

  function importanceOf(d) {
    return (Number(d[3]) || 0) * (Number(d[4]) || 0);
  }

  /** Pines que se dibujan: los del encuadre, los mas valorados primero; el tope sube con el zoom (limpia el mapa como en el diseno). */
  function pinCap() {
    var z = map ? map.getZoom() : 16;
    return z >= 18 ? 400 : z >= 17 ? 90 : z >= 16 ? 45 : 30;
  }

  function shownRows(pad) {
    var rows = rowsForMap().filter(function (d) { return inViewport(d, pad); });
    if (nearMode) return rows;
    var cap = pinCap();
    if (rows.length <= cap) return rows;
    rows = rows.slice().sort(function (a, b) { return importanceOf(b) - importanceOf(a); }).slice(0, cap);
    if (focusId && !rows.some(function (r) { return r.id === focusId; })) {
      var f = (window.DD || []).find(function (r) { return r.id === focusId; });
      if (f) rows.push(f);
    }
    return rows;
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

  var carRows = [];
  var carProg = false, carProgT = null, mapProg = false, mapProgT = null, swT = null;
  var CAR_MAX = 24;

  function progCar(ms) { carProg = true; clearTimeout(carProgT); carProgT = setTimeout(function () { carProg = false; }, ms || 650); }
  function progMap(ms) { mapProg = true; clearTimeout(mapProgT); mapProgT = setTimeout(function () { mapProg = false; }, ms || 750); }

  function findRow(id) {
    for (var i = 0; i < carRows.length; i++) if (carRows[i].id === id) return carRows[i];
    return (window.DD || []).find(function (r) { return r.id === id; }) || null;
  }

  function cocinaOf(x) {
    var t = (x.tipos || []).filter(function (v) { return v && v !== 'Comer' && v !== 'Restaurante'; });
    if (t.length) return t[0];
    return x.kind === 'Dulce' ? 'Pastelería' : x.kind === 'Copas' ? 'Bar' : 'Restaurante';
  }

  function minOf(x) {
    var m = Number(x.m);
    if (!Number.isFinite(m)) return '';
    return Math.max(1, Math.round(m / 80)) + ' min';
  }

  function phraseOf(x) { return x.estado === 'ok' ? 'Suele haber sitio' : 'No suele haber sitio'; }

  /** Tarjetas = locales visibles en el mapa, los mas cercanos al centro primero. */
  function computeCarRows(keep) {
    if (!map) return [];
    var c = (nearMode && nearCenter) ? { lat: nearCenter.lat, lng: nearCenter.lng } : map.getCenter();
    var rows = nearMode ? rowsForMap() : shownRows(0);
    rows.sort(function (a, b) {
      return haversineKm(c.lat, c.lng, a.lat, a.lng) - haversineKm(c.lat, c.lng, b.lat, b.lng);
    });
    rows = rows.slice(0, CAR_MAX);
    if (keep && !rows.some(function (r) { return r.id === keep.id; })) rows.unshift(keep);
    return rows;
  }

  function renderCarousel() {
    var wrap = document.getElementById('knear');
    if (!wrap) return;
    var sh = document.getElementById('msheet');
    if (!carRows.length) {
      wrap.hidden = true;
      wrap.innerHTML = '';
      if (sh) sh.classList.remove('has-knear');
      return;
    }
    wrap.hidden = false;
    if (sh) sh.classList.add('has-knear');
    wrap.innerHTML = '<div class="knear__row" role="list" aria-label="Locales en el mapa">' +
      carRows.map(function (x, i) {
        var st = phraseOf(x);
        var mn = minOf(x);
        var sel = x.id === peekId;
        var inner = '';
        try { inner = window.fcard(x, i, false); } catch (_) {}
        if (mn) inner = inner.replace(/<div class="fs">/, '<div class="fs"><span class="kmin">' + escapeHtml(mn) + '</span>');
        return '<div class="kcard' + (sel ? ' kcard--sel' : '') + '" role="listitem" tabindex="0" data-id="' + escapeHtml(x.id) +
          '" aria-current="' + (sel ? 'true' : 'false') + '" aria-label="' + escapeHtml((x[0] || '') + ', ' + st) + '">' + inner + '</div>';
      }).join('') + '</div>';
  }

  function markSelected() {
    var wrap = document.getElementById('knear');
    if (!wrap) return;
    wrap.querySelectorAll('.kcard').forEach(function (c) {
      var on = c.getAttribute('data-id') === peekId;
      c.classList.toggle('kcard--sel', on);
      c.setAttribute('aria-current', on ? 'true' : 'false');
    });
  }

  function cardEl(id) {
    var wrap = document.getElementById('knear');
    if (!wrap) return null;
    var list = wrap.querySelectorAll('.kcard');
    for (var i = 0; i < list.length; i++) if (list[i].getAttribute('data-id') === id) return list[i];
    return null;
  }

  function centerCard(id, smooth) {
    var wrap = document.getElementById('knear');
    var row = wrap && wrap.querySelector('.knear__row');
    var card = cardEl(id);
    if (!row || !card) return;
    progCar(smooth ? 750 : 200);
    var left = card.offsetLeft - (row.clientWidth - card.offsetWidth) / 2;
    if (row.scrollTo) row.scrollTo({ left: left, behavior: smooth ? 'smooth' : 'auto' });
    else row.scrollLeft = left;
  }

  function cardAtCenter() {
    var wrap = document.getElementById('knear');
    var row = wrap && wrap.querySelector('.knear__row');
    if (!row) return null;
    var mid = row.getBoundingClientRect().left + row.clientWidth / 2, best = null, bd = 1e9;
    row.querySelectorAll('.kcard').forEach(function (c) {
      var r = c.getBoundingClientRect();
      var d = Math.abs(r.left + r.width / 2 - mid);
      if (d < bd) { bd = d; best = c; }
    });
    return best;
  }

  function refreshCarousel() {
    carRows = computeCarRows(null);
    renderCarousel();
  }

  function selectRow(d, from) {
    peekId = d.id;
    focusId = d.id;
    if (!carRows.some(function (r) { return r.id === d.id; })) {
      carRows = [d].concat(carRows).slice(0, CAR_MAX);
      renderCarousel();
    } else {
      markSelected();
    }
    if (from !== 'swipe') centerCard(d.id, true);
    if (from === 'card' || from === 'swipe') {
      progMap();
      try { map.panTo([d.lat, d.lng], { animate: true, duration: 0.35 }); } catch (_) {}
    }
    try { if (window.KymShared) window.KymShared.write({ focusId: d.id }); } catch (_) {}
    rebuild();
  }

  function showPeek(d) { selectRow(d, 'pin'); }

  function hidePeek() {
    peekId = null;
    focusId = null;
    markSelected();
  }

  function openFichaFromRow(d, fromEl) {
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
      if (found) {
        /* la ficha se estira desde la tarjeta del carrusel; el mapa y el pin quedan debajo */
        if (fromEl) found.getBoundingClientRect = function () { return fromEl.getBoundingClientRect(); };
        window.openFicha(found);
      }
    }
  }

  function onPinActivate(d) {
    if (Date.now() < suppressTapUntil) return;
    if (map && map.getZoom() < ZOOM_TAP_MIN) {
      progMap(900);
      map.setView([d.lat, d.lng], ZOOM_TAP_MIN, { animate: true });
      setTimeout(function () { refreshCarousel(); selectRow(d, 'pin'); }, 450);
      return;
    }
    selectRow(d, 'pin');
  }

  function rebuild() {
    if (!map || !layer) return;
    layer.clearLayers();
    markersById.clear();
    var data = shownRows(0.08);
    var zoom = map.getZoom();
    var tappable = zoom >= ZOOM_TAP_MIN;
    data.forEach(function (d) {
      var focused = !!(focusId && d.id === focusId);
      var size = tappable ? 24 : 18;
      var icon = createStatusPinIcon(d, size, focused);
      var m = L.marker([d.lat, d.lng], {
        icon: icon,
        keyboard: tappable,
        interactive: true,
        bubblingMouseEvents: false,
        title: (d[0] || '') + (d.estado === 'ok' ? ', suele haber sitio' : ', no suele haber sitio'),
        zIndexOffset: (focusId && d.id === focusId) ? 1000 : 0,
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
        zoomControl: false,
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
      function afterMove() {
        saveView();
        if (!mapProg) {
          /* el usuario movio el mapa: se quita la seleccion y las tarjetas pasan a los locales de la nueva zona */
          peekId = null; focusId = null;
          refreshCarousel();
        }
        rebuild();
      }
      map.on('moveend', afterMove);
      map.on('zoomend', afterMove);
      map.on('click', function () {
        if (Date.now() < suppressTapUntil) return;
        hidePeek();
        rebuild();
      });
      inited = true;
      return map;
    });
  }

  var nearMode = false;
  var nearCenter = null;
  var NEAR_N = 10;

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

  var prevView = null;

  function toast(msg) {
    var sh = document.getElementById('msheet');
    if (!sh) return;
    var t = document.getElementById('kmap-toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'kmap-toast';
      t.setAttribute('role', 'status');
      sh.appendChild(t);
    }
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(t._t);
    t._t = setTimeout(function () { t.classList.remove('on'); }, 4200);
  }

  function setNear(on) {
    try {
      if (window.__kf && window.__kf.sel) {
        window.__kf.sel.near = !!on;
        if (typeof window.__kf.setOpen === 'function') window.__kf.setOpen(false);
        if (typeof window.__kf.changed === 'function') window.__kf.changed();
      }
    } catch (_) {}
  }

  /** «Cerca de mi» desde el abanico de Filtros (diseno 5-dic, §4). */
  function nearToggle() {
    if (nearMode) {
      nearMode = false;
      nearCenter = null;
      if (userMarker && map) { map.removeLayer(userMarker); userMarker = null; }
      peekId = null; focusId = null;
      if (map && prevView) { progMap(900); map.setView([prevView.lat, prevView.lng], prevView.z, { animate: true }); }
      setNear(false);
      syncNearBtn();
      refreshCarousel();
      rebuild();
      return;
    }
    function fail() {
      setNear(false);
      toast('No podemos ver dónde estás. Busca un barrio o una calle.');
      var sb = document.getElementById('mbnav-search');
      if (sb) setTimeout(function () { sb.click(); }, 900);
    }
    if (!navigator.geolocation) { fail(); return; }
    navigator.geolocation.getCurrentPosition(function (pos) {
      var lat = pos.coords.latitude, lng = pos.coords.longitude;
      ensureMap().then(function () {
        try { var c = map.getCenter(); prevView = { lat: c.lat, lng: c.lng, z: map.getZoom() }; } catch (_) {}
        if (window.kymSetPos) window.kymSetPos(lat, lng);
        nearMode = true;
        nearCenter = { lat: lat, lng: lng };
        peekId = null; focusId = null;
        progMap(900);
        map.setView([lat, lng], 15, { animate: true });
        setUserDot(lat, lng);
        setNear(true);
        syncNearBtn();
        carRows = computeCarRows(null);
        renderCarousel();
        rebuild();
      });
    }, fail, { enableHighAccuracy: true, timeout: 9000, maximumAge: 30000 });
  }

  function syncNearBtn() {
    var b = document.getElementById('mnear');
    if (!b) return;
    b.classList.toggle('on', !!nearMode);
    b.setAttribute('aria-pressed', nearMode ? 'true' : 'false');
  }

  function normQ(t) { return String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim(); }

  function closeSearch() {
    var d = document.getElementById('msearch'), sc = document.getElementById('msqs');
    if (d) d.hidden = true;
    if (sc) sc.hidden = true;
    var q = document.getElementById('msq');
    if (q) q.blur();
  }

  function barriosList() {
    var cnt = {};
    (window.DD || []).forEach(function (r) { if (r.barrio) cnt[r.barrio] = (cnt[r.barrio] || 0) + 1; });
    return Object.keys(cnt).sort(function (a, b) { return cnt[b] - cnt[a]; });
  }

  function qRow(kind, id, title, sub, icon) {
    return '<button type="button" class="msq-row' + (kind === 'near' ? ' msq-row--near' : '') + '" role="option" data-k="' + kind + '" data-id="' + escapeHtml(id) + '"><i>' + icon + '</i><span><b>' + escapeHtml(title) + '</b>' + (sub ? '<small>' + escapeHtml(sub) + '</small>' : '') + '</span></button>';
  }

  var ICN_NEAR = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2D2260" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>';
  var ICN_PIN = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2D2260" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>';
  var ICN_FORK = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2D2260" stroke-width="2" stroke-linecap="round"><path d="M7 3v7a2 2 0 0 0 2 2v9M11 3v7a2 2 0 0 1-2 2M7 3v5M11 3v5M16 21V3c-2 1-3 4-3 7 0 2 1 3 3 3"/></svg>';

  function renderSearch() {
    var list = document.getElementById('msql'), q = normQ((document.getElementById('msq') || {}).value);
    if (!list) return;
    var h = '';
    if (!q) {
      h += qRow('near', 'near', nearMode ? 'Quitar «cerca de mí»' : 'Cerca de mí', nearMode ? 'Ahora solo ves lo cercano' : 'Ver lo que hay libre ahora a tu alrededor', ICN_NEAR);
      h += '<div class="msearch__h">Barrios</div>' + barriosList().slice(0, 8).map(function (b) { return qRow('barrio', b, b, 'Barrio', ICN_PIN); }).join('');
    } else {
      var bs = barriosList().filter(function (b) { return normQ(b).indexOf(q) !== -1; }).slice(0, 3);
      var ls = (window.DD || []).filter(function (r) { return normQ(r[0]).indexOf(q) !== -1 && Number.isFinite(Number(r.lat)); })
        .sort(function (a, b) { return importanceOf(b) - importanceOf(a); }).slice(0, 6);
      h += bs.map(function (b) { return qRow('barrio', b, b, 'Barrio', ICN_PIN); }).join('');
      h += ls.map(function (r) { return qRow('local', r.id, r[0], [r.barrio, cocinaOf(r)].filter(Boolean).join(' · '), ICN_FORK); }).join('');
      if (!h) h = '<div class="msearch__h">Nada con «' + escapeHtml(((document.getElementById('msq') || {}).value) || '') + '»</div>';
    }
    list.innerHTML = h;
  }

  function openSearch() {
    var d = document.getElementById('msearch'), sc = document.getElementById('msqs'), q = document.getElementById('msq');
    if (!d) return;
    d.hidden = false; sc.hidden = false;
    if (q) { q.value = ''; }
    renderSearch();
    if (q) setTimeout(function () { q.focus(); }, 60);
  }

  function pickSearch(kind, id) {
    closeSearch();
    if (kind === 'near') { nearToggle(); return; }
    ensureMap().then(function () {
      if (nearMode) { nearMode = false; nearCenter = null; if (userMarker) { map.removeLayer(userMarker); userMarker = null; } setNear(false); syncNearBtn(); }
      progMap(1000);
      if (kind === 'barrio') {
        var rs = (window.DD || []).filter(function (r) { return r.barrio === id && Number.isFinite(Number(r.lat)); });
        if (!rs.length) return;
        var la = rs.reduce(function (a, r) { return a + Number(r.lat); }, 0) / rs.length;
        var lo = rs.reduce(function (a, r) { return a + Number(r.lng); }, 0) / rs.length;
        peekId = null; focusId = null;
        map.setView([la, lo], 16, { animate: false });
        refreshCarousel(); rebuild();
      } else {
        var r = (window.DD || []).find(function (x) { return x.id === id; });
        if (!r) return;
        map.setView([r.lat, r.lng], 17, { animate: false });
        peekId = r.id; focusId = r.id;
        carRows = computeCarRows(r);
        renderCarousel(); centerCard(r.id, false);
        rebuild();
      }
    });
  }

  function initSearch() {
    var d = document.getElementById('msearch');
    if (!d || d.dataset.wired) return;
    d.dataset.wired = '1';
    var q = document.getElementById('msq');
    q.addEventListener('input', renderSearch);
    q.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeSearch(); });
    document.getElementById('msqx').addEventListener('click', closeSearch);
    document.getElementById('msqs').addEventListener('click', closeSearch);
    document.getElementById('msql').addEventListener('click', function (e) {
      var b = e.target.closest('.msq-row');
      if (b) pickSearch(b.getAttribute('data-k'), b.getAttribute('data-id'));
    });
    var nb = document.getElementById('mnear');
    if (nb) nb.addEventListener('click', nearToggle);
  }

  function open(opts) {
    opts = opts || {};
    focusId = opts.focusId || null;
    peekId = null;
    if (opts.nearMode) {
      nearMode = true;
      if (opts.center) nearCenter = { lat: opts.center.lat, lng: opts.center.lng };
    }
    ensureMap().then(function () {
      syncNearBtn();
      setTimeout(function () {
        map.invalidateSize();
        progMap(900);
        var rows = rowsForMap();
        if (focusId) {
          var hit = rows.find(function (r) { return r.id === focusId; }) ||
            (window.DD || []).find(function (r) { return r.id === focusId; });
          if (hit && Number.isFinite(Number(hit.lat))) {
            map.setView([hit.lat, hit.lng], Math.max(map.getZoom(), 15), { animate: false });
            carRows = computeCarRows(hit);
            peekId = hit.id; focusId = hit.id;
            renderCarousel();
            centerCard(hit.id, false);
            rebuild();
            return;
          }
          focusId = null;
        } else if (opts.center && opts.center.lat != null) {
          map.setView([opts.center.lat, opts.center.lng], opts.zoom || 15, { animate: false });
          if (opts.nearMode) setUserDot(opts.center.lat, opts.center.lng);
        } else if (!nearMode) {
          map.setView(DEFAULT_CENTER, DEFAULT_ZOOM, { animate: false });
        }
        refreshCarousel();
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
    initSearch();
    var near = document.getElementById('knear');
    if (near && !near.dataset.wired) {
      near.dataset.wired = '1';
      near.addEventListener('click', function (e) {
        if (e.target.closest('.heart')) return;
        var card = e.target.closest('.kcard');
        if (!card) return;
        var row = findRow(card.getAttribute('data-id'));
        if (!row) return;
        if (peekId === row.id) openFichaFromRow(row, card);
        else selectRow(row, 'card');
      });
      near.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { var c = e.target.closest && e.target.closest('.kcard'); if (c && e.target === c) { e.preventDefault(); c.click(); } }
      });
      near.addEventListener('scroll', function (e) {
        if (!e.target.classList || !e.target.classList.contains('knear__row')) return;
        if (carProg) return;
        clearTimeout(swT);
        swT = setTimeout(function () {
          var c = cardAtCenter();
          if (!c || c.getAttribute('data-id') === peekId) return;
          var row = findRow(c.getAttribute('data-id'));
          if (row) selectRow(row, 'swipe');
        }, 120);
      }, true);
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
      var keep = peekId ? (window.DD || []).find(function (r) { return r.id === peekId; }) : null;
      var still = keep && rowsForMap().some(function (r) { return r.id === keep.id; });
      if (!still) { peekId = null; focusId = null; keep = null; }
      carRows = computeCarRows(keep);
      renderCarousel();
      rebuild();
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
    nearToggle: nearToggle,
    openSearch: openSearch,
    statusIconHtml: statusIconHtml,
    getTileLoadCount: function () { return tileLoadCount; },
    getZoom: function () { return map ? map.getZoom() : null; },
    getMinZoom: function () { return map ? map.getMinZoom() : null; },
  };
})();
