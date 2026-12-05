/**
 * C-249 — estado por hora (Madrid) desde letras pt (V/A/R/G/.).
 * Umbrales: umbrales_var.json (V/A/R; G=cerrado; .=sin dato).
 * UI kimedio 2 estados: V→ok (verde), A|R→bad (rojo).
 * Visibilidad C-157: mapa sin G ni .; lista: G=closed al final; . no cuenta como color.
 */
(function () {
  'use strict';
  var DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

  function madridNow() {
    var parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Madrid',
      weekday: 'short',
      hour: 'numeric',
      minute: 'numeric',
      hour12: false,
    }).formatToParts(new Date());
    var map = {};
    parts.forEach(function (p) {
      if (p.type !== 'literal') map[p.type] = p.value;
    });
    var wd = (map.weekday || '').slice(0, 3).toLowerCase();
    var dayMap = { sun: 'sun', mon: 'mon', tue: 'tue', wed: 'wed', thu: 'thu', fri: 'fri', sat: 'sat' };
    return {
      dia: dayMap[wd] || 'mon',
      hora: parseInt(map.hour, 10) % 24,
      minuto: parseInt(map.minute, 10) || 0,
    };
  }

  function letraAt(pt, dia, hora) {
    if (!pt || typeof pt !== 'object') return null;
    if (hora >= 0 && hora <= 5) {
      // Sin cola de noche en home (18 celdas 6–23): no inventar.
      return null;
    }
    var fila = pt[dia];
    if (typeof fila !== 'string' || fila.length < 18) return null;
    var idx = hora - 6;
    if (idx < 0 || idx >= 18) return null;
    var ch = fila.charAt(idx);
    if (!ch || ch === '.') return null;
    return ch;
  }

  /** @returns {'ok'|'bad'|'closed'|''} */
  function estadoFromLetra(ch) {
    if (!ch) return '';
    if (ch === 'G') return 'closed';
    if (ch === 'V') return 'ok';
    if (ch === 'A' || ch === 'R') return 'bad';
    return '';
  }

  function estadoDe(row, when) {
    when = when || madridNow();
    var ch = letraAt(row.pt, when.dia, when.hora);
    return estadoFromLetra(ch);
  }

  function applyAll(rows, when) {
    when = when || madridNow();
    (rows || []).forEach(function (r) {
      var st = estadoDe(r, when);
      r[6] = st;
      r.estado = st;
      r.letra = letraAt(r.pt, when.dia, when.hora);
      // C-280: abierto por horario y sin histograma -> 'sin' (Sin informacion aun); de noche (0-5 h) no aplica.
      if (st === '' && r.letra === null && when.hora >= 6 && when.hora <= 23) {
        r[6] = 'sin';
        r.estado = 'sin';
      }
    });
    return rows;
  }

  /** Visible en mapa ahora (C-157): solo ok/bad con coords. */
  function visibleMapa(row, when) {
    when = when || madridNow();
    var st = row.estado != null && row.estado !== '' ? row.estado : estadoDe(row, when);
    if (st !== 'ok' && st !== 'bad' && st !== 'sin') return false;
    return Number.isFinite(Number(row.lat)) && Number.isFinite(Number(row.lng));
  }

  window.KymEstado = {
    madridNow: madridNow,
    letraAt: letraAt,
    estadoDe: estadoDe,
    applyAll: applyAll,
    visibleMapa: visibleMapa,
    DAYS: DAYS,
  };
})();
