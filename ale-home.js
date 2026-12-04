/* C-268: chat Ale con diseño del prototipo + POST /chat (0 USD si MODELO=simulado). */
(function () {
  "use strict";

  var p = document.getElementById("iap");
  var bk = document.getElementById("iabk");
  var chat = document.getElementById("iach");
  var inp = document.getElementById("iain");
  var frow = document.getElementById("iafrow");
  var scrim = document.getElementById("iascrim");
  var sheet = document.getElementById("iasheet");
  var legal = document.getElementById("ialg");
  var micBtn = document.getElementById("iamic");
  var rstBtn = document.getElementById("iarst");

  if (!p || !chat) return;

  var sessionId = null;
  var slots = {};
  var busy = false;
  var started = false;
  var lastTarjetas = [];
  var geo = { lat: null, lon: null };
  var apeteceOn = {};
  var filtrosLocal = { tipo: [], precio: [], otros: [] };
  var avisoCache = null;

  var FALLBACK_AVISO =
    "al escribir aceptas nuestras condiciones y la política de privacidad; guardamos las conversaciones 30 días para mejorar";
  /* /condiciones/ y /privacidad/ no están en el paquete: enlaces al ancla Privacidad del footer. */
  var FALLBACK_COND = "#";
  var FALLBACK_PRIV = "#";

  var IC = {
    beer: '<path d="M6 7h9v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1zM15 9h2.5a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 1-1.5 1.5H15M6 7c0-2 1.5-3 3-2 1-1.5 4-1 4 2"/>',
    cup: '<path d="M5 8h11v6a5 5 0 0 1-5 5H10a5 5 0 0 1-5-5zM16 9.5h1.5a2 2 0 0 1 0 4H16M8 3.5c0 1 .8 1.2.8 2.2M12 3.5c0 1 .8 1.2.8 2.2"/>',
    fork: '<path d="M7 3v7a2 2 0 0 0 2 2v9M11 3v7a2 2 0 0 1-2 2M7 3v5M11 3v5M16 21V3c-2 1-3 4-3 7 0 2 1 3 3 3"/>',
    cake: '<path d="M5 14h14v6H5zM5 14c0-2 1.5-3 3-3h8c1.5 0 3 1 3 3M12 11V8M12 8c-1 0-1.5-1-1-2s1-1.5 1-3c1 1.5 2 2 1 3s0 2-1 2"/>',
    cock: '<path d="M4 5h16l-8 9zM12 14v6M8 20h8M16 5l3-2"/>',
    pin: '<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>'
  };

  /* Valores exactos del CONTRATO_API / franjas.py (extractor). */
  var OPTS = [
    { k: "comer", label: "Comer", ic: "fork", valor: "me apetece comer", off: "no me apetece comer", slot: "comer" },
    { k: "birra_vino", label: "Cerveza o vino", ic: "beer", valor: "me apetece cerveza o vino", off: "no me apetece cerveza o vino", slot: "birra_vino" },
    { k: "cafe", label: "Café", ic: "cup", valor: "me apetece café", off: "no me apetece café", slot: "cafe" },
    { k: "dulce", label: "Dulce", ic: "cake", valor: "me apetece dulce", off: "no me apetece dulce", slot: "dulce" },
    { k: "copas", label: "Copas", ic: "cock", valor: "me apetece copas", off: "no me apetece copas", slot: "copas" }
  ];

  var FILT = {
    tipo: {
      t: "Tipo",
      multi: false,
      o: [
        ["comida española", "Española"],
        ["comida italiana", "Italiana"],
        ["comida japonesa", "Japonesa"],
        ["comida mexicana", "Mexicana"],
        ["comida asiática", "Asiática"],
        ["comida americana", "Americana"],
        ["comida latina", "Latina"],
        ["comida mediterránea", "Mediterránea"],
        ["vegetariano", "Vegetariana"]
      ]
    },
    precio: {
      t: "Precio",
      multi: false,
      o: [
        ["precio €", "€"],
        ["precio €€", "€€"],
        ["precio €€€", "€€€"]
      ]
    },
    otros: {
      t: "Otros",
      multi: true,
      o: [
        ["mejor valorados", "Mejor valorados"],
        ["con perro", "Con perro"],
        ["sin gluten", "Sin gluten"]
      ]
    }
  };

  var mapIc =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="#F39A2B"/><path d="M6.5 8.5l3.7-1.5 3.6 1.5 3.7-1.5v8.5l-3.7 1.5-3.6-1.5-3.7 1.5zM10.2 7v8.5M13.8 8.5V17" fill="none" stroke="#2D2260" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/></svg>';
  var telIc =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="#2D2260"/><path d="M8.2 6.8l1.7-.5 1.1 2.6-1.2.9a7 7 0 0 0 3.4 3.4l.9-1.2 2.6 1.1-.5 1.7c-.2.6-.8 1-1.4 1A9.7 9.7 0 0 1 7.2 8.2c0-.6.4-1.2 1-1.4z" fill="#fff"/></svg>';
  var chev = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5L6 8l3.5-3.5"/></svg>';
  var chk = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.3l2.4 2.4 4.6-5"/></svg>';

  function base() {
    return String(window.ALE_BASE || "").replace(/\/$/, "");
  }

  function svg(k) {
    return '<svg viewBox="0 0 24 24" aria-hidden="true">' + (IC[k] || "") + "</svg>";
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function scrollChat() {
    chat.scrollTop = chat.scrollHeight;
  }

  function persistSession() {
    try {
      sessionStorage.setItem(
        "kym_ale_session",
        JSON.stringify({ session_id: sessionId, slots: slots })
      );
      if (window.KymShared && window.KymShared.write) {
        window.KymShared.write({ ale_session_id: sessionId });
      }
    } catch (_) {}
  }

  function loadSession() {
    try {
      var raw = sessionStorage.getItem("kym_ale_session");
      if (!raw) return;
      var j = JSON.parse(raw);
      if (j && j.session_id) sessionId = j.session_id;
      if (j && j.slots) slots = j.slots;
    } catch (_) {}
  }

  function msg(cls, html) {
    var d = document.createElement("div");
    d.className = "m " + cls;
    d.innerHTML = html;
    chat.appendChild(d);
    scrollChat();
    return d;
  }

  function msgText(cls, text) {
    var d = document.createElement("div");
    d.className = "m " + cls;
    d.textContent = text;
    chat.appendChild(d);
    scrollChat();
    return d;
  }

  function showTyping() {
    var t = document.createElement("div");
    t.className = "typ";
    t.setAttribute("aria-hidden", "true");
    t.innerHTML = "<i></i><i></i><i></i>";
    chat.appendChild(t);
    scrollChat();
    return t;
  }

  function fail(text) {
    msgText("a", text || "La guía no responde ahora. El mapa y las fichas siguen funcionando.");
  }

  function findHome(id) {
    var rows = window.DD || [];
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].id === id) return rows[i];
    }
    return null;
  }

  function thumbFor(t) {
    if (t.foto) return t.foto;
    var h = findHome(t.id);
    if (h && h.fotos && h.fotos[0]) return h.fotos[0];
    return null;
  }

  function colorClass(t) {
    /* live_estado null → solo color + texto_sitio; nunca inventar «ahora». */
    if (t.live_estado) {
      /* reservado: aún no llega live en producto */
    }
    if (t.color === "verde") return "g";
    if (t.color === "rojo") return "r";
    return "g";
  }

  function openFichaId(id) {
    try {
      var d = findHome(id);
      closePanel();
      if (d && window.openFicha) {
        window.openFicha(d);
        return;
      }
      if (window.KymShared && window.KymShared.write) window.KymShared.write({ focusId: id });
      if (window.openMap) window.openMap({ focusId: id });
    } catch (_) {}
  }

  function openMaps(t) {
    var lat = t.lat;
    var lng = t.lng;
    if (lat == null || lng == null) {
      var h = findHome(t.id);
      if (h) {
        lat = h.lat;
        lng = h.lng;
      }
    }
    if (lat == null || lng == null) return;
    window.open(
      "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(lat + "," + lng),
      "_blank",
      "noopener"
    );
  }

  function telHref(t) {
    var tel = t.telefono;
    if (!tel) {
      var h = findHome(t.id);
      if (h && h.tel) tel = h.tel;
    }
    if (!tel) return null;
    var digits = String(tel).replace(/[^\d+]/g, "");
    return digits ? "tel:" + digits : null;
  }

  function fmtRating(r) {
    if (r == null || r === "") return "";
    return String(r).replace(".", ",");
  }

  function fmtReviews(n) {
    if (n == null) return "";
    try {
      return Number(n).toLocaleString("es-ES");
    } catch (_) {
      return String(n);
    }
  }

  function cardHtml(t) {
    var thumb = thumbFor(t);
    var hue = 200;
    try {
      var s = String(t.id || t.nombre || "");
      for (var i = 0; i < s.length; i++) hue = (hue + s.charCodeAt(i) * 3) % 360;
    } catch (_) {}
    var th = thumb
      ? '<div class="th" style="background-image:url(\'' +
        esc(thumb) +
        "');background-size:cover;background-position:center\"></div>"
      : '<div class="th" style="--h:' + hue + '">' + svg("fork") + "</div>";
    var ad = esc(t.direccion || t.barrio || "");
    if (t.ticket) ad += (ad ? " · " : "") + esc(t.ticket);
    var rate = "";
    if (t.rating != null) {
      rate =
        '<div class="rt">★ ' +
        esc(fmtRating(t.rating)) +
        " en Google (" +
        esc(fmtReviews(t.reviews || 0)) +
        " reseñas)</div>";
    }
    var ds = t.resumen ? '<p class="ds">' + esc(t.resumen) + "</p>" : "";
    var sm =
      '<div class="sm ' +
      colorClass(t) +
      '"><i></i>' +
      esc(t.texto_sitio || "Suele haber sitio a esta hora") +
      "</div>";
    var tel = telHref(t);
    var ac =
      '<div class="ac"><button type="button" class="ia-map" data-id="' +
      esc(t.id) +
      '">' +
      mapIc +
      "Mapa</button>" +
      (tel
        ? '<a class="ia-tel" href="' +
          esc(tel) +
          '">' +
          telIc +
          "Llamar</a>"
        : "") +
      "</div>";
    return (
      '<article class="fc" role="button" tabindex="0" data-id="' +
      esc(t.id) +
      '" aria-label="Abrir ficha de ' +
      esc(t.nombre || "") +
      '">' +
      th +
      '<div class="fb"><h4>' +
      esc(t.nombre || "") +
      "</h4><div class=\"ad\">" +
      ad +
      "</div>" +
      ds +
      rate +
      sm +
      ac +
      "</div></article>"
    );
  }

  function bindCards(root) {
    root.querySelectorAll(".fc").forEach(function (el) {
      el.addEventListener("click", function (e) {
        if (e.target.closest(".ia-map") || e.target.closest(".ia-tel")) return;
        openFichaId(el.getAttribute("data-id"));
      });
      el.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openFichaId(el.getAttribute("data-id"));
        }
      });
    });
    root.querySelectorAll(".ia-map").forEach(function (b) {
      b.addEventListener("click", function (e) {
        e.stopPropagation();
        var id = b.getAttribute("data-id");
        var t = lastTarjetas.find(function (x) {
          return x.id === id;
        });
        if (t) openMaps(t);
        else openFichaId(id);
      });
    });
  }

  function renderOpts() {
    var wrap = document.createElement("div");
    wrap.className = "opts";
    wrap.setAttribute("aria-label", "Qué te apetece");
    OPTS.forEach(function (o) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "op" + (apeteceOn[o.slot] ? " on" : "");
      b.dataset.k = o.k;
      b.innerHTML = '<span class="c">' + svg(o.ic) + "</span>" + esc(o.label);
      b.addEventListener("click", function () {
        if (busy) return;
        say(apeteceOn[o.slot] ? o.off : o.valor, { hideUser: false });
      });
      wrap.appendChild(b);
    });
    return wrap;
  }

  function syncApeteceFromSlots() {
    apeteceOn = {};
    var list = (slots && slots.apetece) || [];
    list.forEach(function (k) {
      apeteceOn[k] = true;
    });
    chat.querySelectorAll(".op").forEach(function (b) {
      var o = OPTS.find(function (x) {
        return x.k === b.dataset.k;
      });
      if (!o) return;
      b.classList.toggle("on", !!apeteceOn[o.slot]);
    });
  }

  function syncFiltrosFromSlots() {
    filtrosLocal = { tipo: [], precio: [], otros: [] };
    if (slots && slots.tipo) {
      var tipoMap = {
        espanola: "comida española",
        italiana: "comida italiana",
        japonesa: "comida japonesa",
        mexicana: "comida mexicana",
        asiatica: "comida asiática",
        americana: "comida americana",
        latina: "comida latina",
        mediterranea: "comida mediterránea",
        vegetariano: "vegetariano",
        vegetariana: "vegetariano"
      };
      var tv = String(slots.tipo);
      var mapped = tipoMap[tv] || null;
      FILT.tipo.o.forEach(function (pair) {
        if (pair[0] === mapped || pair[0].indexOf(tv) >= 0) filtrosLocal.tipo = [pair[0]];
      });
      if (!filtrosLocal.tipo.length && mapped) filtrosLocal.tipo = [mapped];
    }
    if (slots && slots.precio_ticket) {
      filtrosLocal.precio = ["precio " + slots.precio_ticket];
    }
    if (slots && slots.valorados) filtrosLocal.otros.push("mejor valorados");
    var rest = (slots && slots.restricciones) || [];
    if (rest.indexOf("perro") >= 0) filtrosLocal.otros.push("con perro");
    if (rest.indexOf("gluten") >= 0) filtrosLocal.otros.push("sin gluten");
    renderChips();
  }

  function renderChips() {
    if (!frow) return;
    frow.innerHTML = "";
    Object.keys(FILT).forEach(function (k) {
      var F = FILT[k];
      var n = (filtrosLocal[k] || []).length;
      var b = document.createElement("button");
      b.type = "button";
      b.className = "chip" + (n ? " on" : "");
      b.innerHTML = esc(F.t) + (n ? "<em>" + n + "</em>" : "") + chev;
      b.addEventListener("click", function () {
        openSheet(k);
      });
      frow.appendChild(b);
    });
  }

  function closeSheet() {
    if (scrim) scrim.classList.remove("on");
  }

  function openSheet(k) {
    if (!sheet || !scrim) return;
    var F = FILT[k];
    function draw() {
      var html =
        "<h3>" +
        esc(F.t) +
        "</h3>" +
        F.o
          .map(function (pair) {
            var on = (filtrosLocal[k] || []).indexOf(pair[0]) >= 0;
            return (
              '<button type="button" class="row' +
              (on ? " on" : "") +
              '" data-v="' +
              esc(pair[0]) +
              '">' +
              esc(pair[1]) +
              '<span class="ck">' +
              chk +
              "</span></button>"
            );
          })
          .join("") +
        '<button type="button" class="done">Listo</button>';
      sheet.innerHTML = html;
      sheet.querySelectorAll(".row").forEach(function (b) {
        b.addEventListener("click", function () {
          var v = b.getAttribute("data-v");
          var cur = filtrosLocal[k].slice();
          if (F.multi) {
            filtrosLocal[k] = cur.indexOf(v) >= 0 ? cur.filter(function (x) {
              return x !== v;
            }) : cur.concat([v]);
          } else {
            filtrosLocal[k] = cur.indexOf(v) >= 0 ? [] : [v];
          }
          draw();
          renderChips();
        });
      });
      sheet.querySelector(".done").addEventListener("click", function () {
        closeSheet();
        applyFiltroKey(k);
      });
    }
    draw();
    scrim.classList.add("on");
  }

  function applyFiltroKey(k) {
    var selected = filtrosLocal[k] || [];
    if (!selected.length) {
      if (k === "tipo" && slots.tipo) say("quitar filtro tipo");
      else if (k === "precio" && slots.precio_ticket) say("quitar filtro precio");
      /* Otros: sin frase única de «quitar todos»; se quita al Empezar de nuevo o con el mensaje concreto. */
      return;
    }
    /* Un valor por turno (el extractor suele guardar uno). */
    say(selected[selected.length - 1]);
  }

  function clearFiltrosUi() {
    filtrosLocal = { tipo: [], precio: [], otros: [] };
    renderChips();
    if (slots.precio_ticket) say("quitar filtro precio");
    else if (slots.tipo) say("quitar filtro tipo");
    else if (slots.valorados || ((slots.restricciones || []).length)) {
      /* Sin botón «quitar todos los otros»: reinicio de sesión limpio. */
      resetChat();
    }
  }

  function paintRespuesta(R) {
    if (R.mensaje) msgText("a", R.mensaje);

    var tarjetas = R.tarjetas || [];
    lastTarjetas = tarjetas;

    if (tarjetas.length) {
      var wide = document.createElement("div");
      wide.className = "m wide";
      var lab = [];
      (filtrosLocal.tipo || []).forEach(function (v) {
        var hit = FILT.tipo.o.find(function (x) {
          return x[0] === v;
        });
        if (hit) lab.push(hit[1]);
      });
      (filtrosLocal.precio || []).forEach(function (v) {
        var hit = FILT.precio.o.find(function (x) {
          return x[0] === v;
        });
        if (hit) lab.push(hit[1]);
      });
      (filtrosLocal.otros || []).forEach(function (v) {
        var hit = FILT.otros.o.find(function (x) {
          return x[0] === v;
        });
        if (hit) lab.push(hit[1]);
      });
      var h = "";
      if (lab.length) {
        h +=
          '<div class="fil">Con filtros: <b>' +
          esc(lab.join(" · ")) +
          '</b><button type="button" class="ia-clear">Quitar</button></div>';
      }
      h += '<div class="cards">' + tarjetas.map(cardHtml).join("") + "</div>";
      wide.innerHTML = h;
      chat.appendChild(wide);
      bindCards(wide);
      var clr = wide.querySelector(".ia-clear");
      if (clr) clr.addEventListener("click", clearFiltrosUi);
      scrollChat();
    } else if (R.busqueda && R.busqueda.total === 0) {
      var empty = document.createElement("div");
      empty.className = "m wide";
      empty.innerHTML =
        '<div class="empty">Con eso no me sale nada por aquí. ¿Quito algún filtro o probamos otra cosa?<br><button type="button" class="ia-clear">Quitar filtros</button></div>';
      chat.appendChild(empty);
      empty.querySelector(".ia-clear").addEventListener("click", clearFiltrosUi);
      scrollChat();
    }

    var ops = R.opciones || [];
    if (ops.length) {
      var qr = document.createElement("div");
      qr.className = "qr";
      ops.forEach(function (o) {
        var b = document.createElement("button");
        b.type = "button";
        b.textContent = o.texto || o.valor || "";
        if ((o.valor || "") === "dame más" || /más opciones/i.test(o.texto || "")) {
          b.className = "more";
        }
        b.addEventListener("click", function () {
          say(o.valor || o.texto || "");
        });
        qr.appendChild(b);
      });
      chat.appendChild(qr);
      scrollChat();
    }

    /* Círculos «¿Qué te apetece?» al final (multi; estado desde slots). */
    chat.querySelectorAll(".opts").forEach(function (el) {
      el.remove();
    });
    chat.appendChild(renderOpts());
    syncApeteceFromSlots();
    scrollChat();
  }

  function say(text, opts) {
    opts = opts || {};
    if (!text || busy) return;
    busy = true;
    if (!opts.hideUser) msgText("u", text);

    var u = base();
    if (!u) {
      busy = false;
      fail();
      return;
    }

    var body = {
      mensaje: text,
      session_id: sessionId,
      slots: slots
    };
    if (text === "__ubicacion__") {
      body.lat = geo.lat;
      body.lon = geo.lon;
    } else if (geo.lat != null && geo.lon != null) {
      body.lat = geo.lat;
      body.lon = geo.lon;
    }

    var typ = showTyping();
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var to = setTimeout(function () {
      try {
        if (ctrl) ctrl.abort();
      } catch (e) {}
    }, 12000);

    fetch(u + "/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: ctrl ? ctrl.signal : undefined
    })
      .then(function (r) {
        clearTimeout(to);
        if (r.status === 402) throw Object({ kind: "tope" });
        if (r.status === 429) throw Object({ kind: "rate" });
        if (r.status >= 500) throw Object({ kind: "5xx" });
        if (!r.ok) throw Object({ kind: "http", status: r.status });
        return r.json();
      })
      .then(function (j) {
        typ.remove();
        sessionId = j.session_id || sessionId;
        slots = j.slots || slots;
        persistSession();
        syncFiltrosFromSlots();
        syncApeteceFromSlots();
        paintRespuesta(j.respuesta || {});
        busy = false;
      })
      .catch(function (e) {
        clearTimeout(to);
        typ.remove();
        busy = false;
        var kind = e && e.kind;
        if (kind === "tope") fail("Hoy hemos llegado al tope de la guía. Vuelve mañana.");
        else if (kind === "rate") fail("Demasiadas peticiones seguidas. Espera un momento y prueba otra vez.");
        else if (kind === "5xx") fail("La guía está justita ahora. Prueba en un rato; el mapa sigue.");
        else fail("No he podido hablar con la guía. Prueba más tarde; la web no se ha caído.");
      });
  }

  function paintLegal(a) {
    if (!legal) return;
    var cond = (a && a.enlace_condiciones) || FALLBACK_COND;
    var priv = (a && a.enlace_privacidad) || FALLBACK_PRIV;
    /* Si las rutas del aviso no existen en el paquete, caen al # del footer. */
    if (cond === "/condiciones/") cond = FALLBACK_COND;
    if (priv === "/privacidad/") priv = FALLBACK_PRIV;
    /* Línea fina (D-20261130-16): sin bloqueo; enlaces dentro del texto de aviso.json. */
    legal.innerHTML =
      'No me des datos personales · al escribir aceptas nuestras <a href="' +
      esc(cond) +
      '">condiciones</a> y la <a href="' +
      esc(priv) +
      '">política de privacidad</a>; guardamos las conversaciones 30 días para mejorar';
  }

  function loadAviso() {
    var u = base();
    paintLegal(null);
    if (!u) return;
    fetch(u + "/aviso")
      .then(function (r) {
        return r.ok ? r.json() : null;
      })
      .then(function (a) {
        if (!a) return;
        avisoCache = a;
        paintLegal(a);
      })
      .catch(function () {});
  }

  function resetChat() {
    sessionId = null;
    slots = {};
    lastTarjetas = [];
    apeteceOn = {};
    filtrosLocal = { tipo: [], precio: [], otros: [] };
    try {
      sessionStorage.removeItem("kym_ale_session");
    } catch (_) {}
    chat.innerHTML = "";
    renderChips();
    msgText("a", "¡Hola! Soy Ale, dime en qué te ayudo.");
    chat.appendChild(renderOpts());
    started = true;
  }

  function openPanel() {
    p.classList.add("on");
    if (bk) bk.classList.add("on");
    p.setAttribute("aria-hidden", "false");
    if (!started) {
      resetChat();
      loadAviso();
    }
    setTimeout(function () {
      try {
        inp && inp.focus();
      } catch (_) {}
    }, 200);
  }

  function closePanel() {
    p.classList.remove("on");
    if (bk) bk.classList.remove("on");
    p.setAttribute("aria-hidden", "true");
    closeSheet();
  }

  function useLocation() {
    if (!navigator.geolocation) {
      fail("Tu navegador no puede compartir la ubicación. Escribe un barrio o una calle.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      function (pos) {
        geo.lat = pos.coords.latitude;
        geo.lon = pos.coords.longitude;
        say("__ubicacion__");
      },
      function () {
        fail("No he podido usar tu ubicación. Escribe un barrio o una calle, sin problema.");
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 }
    );
  }

  function setupMic() {
    if (!micBtn) return;
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      micBtn.hidden = true;
      return;
    }
    var rec = new SR();
    rec.lang = "es-ES";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    var listening = false;
    micBtn.addEventListener("click", function () {
      if (listening) {
        try {
          rec.stop();
        } catch (_) {}
        return;
      }
      listening = true;
      micBtn.classList.add("on");
      try {
        rec.start();
      } catch (_) {
        listening = false;
        micBtn.classList.remove("on");
      }
    });
    rec.onresult = function (ev) {
      var t = ev.results[0] && ev.results[0][0] && ev.results[0][0].transcript;
      if (t && inp) inp.value = t;
    };
    rec.onend = function () {
      listening = false;
      micBtn.classList.remove("on");
    };
    rec.onerror = function () {
      listening = false;
      micBtn.classList.remove("on");
    };
  }

  var nia = document.getElementById("nia");
  if (nia) nia.addEventListener("click", openPanel);
  var iax = document.getElementById("iax");
  if (iax) iax.addEventListener("click", closePanel);
  if (bk) bk.addEventListener("click", closePanel);
  if (rstBtn) rstBtn.addEventListener("click", resetChat);
  if (scrim) scrim.addEventListener("click", closeSheet);

  var form = document.getElementById("iaf");
  if (form) {
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var v = (inp && inp.value.trim()) || "";
      if (!v) return;
      inp.value = "";
      say(v);
    });
  }

  var locBtn = document.getElementById("ialoc");
  if (locBtn) locBtn.addEventListener("click", useLocation);

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      closeSheet();
      if (p.classList.contains("on")) closePanel();
    }
  });

  renderChips();
  setupMic();
  /* Cache-bust hint for tests */
  window.__ALE_HOME_C268 = true;
})();
