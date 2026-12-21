/* Petit moteur d'échecs (0x88) : génération de coups, évaluation, recherche alpha-bêta.
   Sert à l'adversaire et aux explications du prof. Les règles de la partie restent gérées par chess.js. */
var Engine = (function () {
  var P = 1, Nt = 2, B = 3, R = 4, Q = 5, K = 6;
  var VAL = [0, 100, 320, 330, 500, 900, 0];
  var NAME = ['', 'pion', 'cavalier', 'fou', 'tour', 'dame', 'roi'];
  var KN = [-33, -31, -18, -14, 14, 18, 31, 33];
  var DI = [-17, -15, 15, 17];
  var OR = [-16, -1, 1, 16];
  var ALL = DI.concat(OR);
  var INF = 1e9, MATE = 100000;

  // Tables de position (vue des Blancs, ligne 0 = 8e rangée)
  var PST = {
    1: [0,0,0,0,0,0,0,0, 50,50,50,50,50,50,50,50, 10,10,20,30,30,20,10,10, 5,5,10,25,25,10,5,5, 0,0,0,20,20,0,0,0, 5,-5,-10,0,0,-10,-5,5, 5,10,10,-20,-20,10,10,5, 0,0,0,0,0,0,0,0],
    2: [-50,-40,-30,-30,-30,-30,-40,-50, -40,-20,0,0,0,0,-20,-40, -30,0,10,15,15,10,0,-30, -30,5,15,20,20,15,5,-30, -30,0,15,20,20,15,0,-30, -30,5,10,15,15,10,5,-30, -40,-20,0,5,5,0,-20,-40, -50,-40,-30,-30,-30,-30,-40,-50],
    3: [-20,-10,-10,-10,-10,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,10,10,5,0,-10, -10,5,5,10,10,5,5,-10, -10,0,10,10,10,10,0,-10, -10,10,10,10,10,10,10,-10, -10,5,0,0,0,0,5,-10, -20,-10,-10,-10,-10,-10,-10,-20],
    4: [0,0,0,0,0,0,0,0, 5,10,10,10,10,10,10,5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, 0,0,0,5,5,0,0,0],
    5: [-20,-10,-10,-5,-5,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,5,5,5,0,-10, -5,0,5,5,5,5,0,-5, 0,0,5,5,5,5,0,-5, -10,5,5,5,5,5,0,-10, -10,0,5,0,0,0,0,-10, -20,-10,-10,-5,-5,-10,-10,-20],
    6: [-30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -20,-30,-30,-40,-40,-30,-30,-20, -10,-20,-20,-20,-20,-20,-20,-10, 20,20,0,0,0,0,20,20, 20,30,10,0,0,10,30,20],
    7: [-50,-40,-30,-20,-20,-30,-40,-50, -30,-20,-10,0,0,-10,-20,-30, -30,-10,20,30,30,20,-10,-30, -30,-10,30,40,40,30,-10,-30, -30,-10,30,40,40,30,-10,-30, -30,-10,20,30,30,20,-10,-30, -30,-30,0,0,0,0,-30,-30, -50,-30,-30,-30,-30,-30,-30,-50]
  };

  function sqName(s) { return 'abcdefgh'[s & 7] + (8 - (s >> 4)); }
  function sqIdx(n) { return (8 - parseInt(n[1], 10)) * 16 + 'abcdefgh'.indexOf(n[0]); }

  function fromFEN(fen) {
    var parts = fen.split(' ');
    var b = new Int8Array(128), kings = {};
    var rows = parts[0].split('/');
    for (var r = 0; r < 8; r++) {
      var c = 0;
      for (var i = 0; i < rows[r].length; i++) {
        var ch = rows[r][i];
        if (ch >= '1' && ch <= '8') { c += +ch; continue; }
        var t = 'pnbrqk'.indexOf(ch.toLowerCase()) + 1;
        var col = ch === ch.toUpperCase() ? 1 : -1;
        b[r * 16 + c] = t * col;
        if (t === K) kings[col] = r * 16 + c;
        c++;
      }
    }
    var cast = 0, cs = parts[2] || '-';
    if (cs.indexOf('K') >= 0) cast |= 1;
    if (cs.indexOf('Q') >= 0) cast |= 2;
    if (cs.indexOf('k') >= 0) cast |= 4;
    if (cs.indexOf('q') >= 0) cast |= 8;
    return { b: b, side: parts[1] === 'b' ? -1 : 1, cast: cast, ep: parts[3] && parts[3] !== '-' ? sqIdx(parts[3]) : -1, kings: kings };
  }

  // Liste des cases des pièces de couleur `by` qui attaquent `sq`
  function attackers(pos, sq, by, first) {
    var b = pos.b, out = [], i, s, d, p;
    var pd = by === 1 ? [15, 17] : [-15, -17];
    for (i = 0; i < 2; i++) { s = sq + pd[i]; if (!(s & 0x88) && b[s] === P * by) { out.push(s); if (first) return out; } }
    for (i = 0; i < 8; i++) { s = sq + KN[i]; if (!(s & 0x88) && b[s] === Nt * by) { out.push(s); if (first) return out; } }
    for (i = 0; i < 8; i++) { s = sq + ALL[i]; if (!(s & 0x88) && b[s] === K * by) { out.push(s); if (first) return out; } }
    for (i = 0; i < 8; i++) {
      d = ALL[i]; s = sq + d;
      var diag = i < 4;
      while (!(s & 0x88)) {
        p = b[s];
        if (p) {
          if (p * by > 0) { var t = p * by; if (t === Q || (diag && t === B) || (!diag && t === R)) { out.push(s); if (first) return out; } }
          break;
        }
        s += d;
      }
    }
    return out;
  }
  function attacked(pos, sq, by) { return attackers(pos, sq, by, true).length > 0; }
  function inCheck(pos, col) { return attacked(pos, pos.kings[col], -col); }

  function pseudo(pos, capsOnly) {
    var b = pos.b, us = pos.side, mv = [], s, t, p, i, d, to;
    for (s = 0; s < 128; s++) {
      if (s & 0x88) { s += 7; continue; }
      p = b[s];
      if (!p || (p > 0) !== (us > 0)) continue;
      t = p * us;
      if (t === P) {
        var fwd = us === 1 ? -16 : 16, row = s >> 4;
        var startRow = us === 1 ? 6 : 1, promoRow = us === 1 ? 1 : 6;
        to = s + fwd;
        if (!b[to]) {
          if (row === promoRow) { mv.push({ f: s, t: to, pc: p, cap: 0, pr: Q }); if (!capsOnly) { mv.push({ f: s, t: to, pc: p, cap: 0, pr: Nt }); mv.push({ f: s, t: to, pc: p, cap: 0, pr: R }); mv.push({ f: s, t: to, pc: p, cap: 0, pr: B }); } }
          else if (!capsOnly) {
            mv.push({ f: s, t: to, pc: p, cap: 0 });
            if (row === startRow && !b[to + fwd]) mv.push({ f: s, t: to + fwd, pc: p, cap: 0, dbl: 1 });
          }
        }
        for (i = -1; i <= 1; i += 2) {
          to = s + fwd + i;
          if (to & 0x88) continue;
          if (b[to] && (b[to] > 0) !== (us > 0)) {
            if (row === promoRow) { mv.push({ f: s, t: to, pc: p, cap: b[to], pr: Q }); if (!capsOnly) { mv.push({ f: s, t: to, pc: p, cap: b[to], pr: Nt }); mv.push({ f: s, t: to, pc: p, cap: b[to], pr: R }); mv.push({ f: s, t: to, pc: p, cap: b[to], pr: B }); } }
            else mv.push({ f: s, t: to, pc: p, cap: b[to] });
          } else if (to === pos.ep) mv.push({ f: s, t: to, pc: p, cap: -us * P, ep: 1 });
        }
      } else if (t === Nt || t === K) {
        var offs = t === Nt ? KN : ALL;
        for (i = 0; i < 8; i++) {
          to = s + offs[i];
          if (to & 0x88) continue;
          if (!b[to]) { if (!capsOnly) mv.push({ f: s, t: to, pc: p, cap: 0 }); }
          else if ((b[to] > 0) !== (us > 0)) mv.push({ f: s, t: to, pc: p, cap: b[to] });
        }
        if (t === K && !capsOnly) {
          var home = us === 1 ? 116 : 4;
          if (s === home && !attacked(pos, s, -us)) {
            var kb = us === 1 ? 1 : 4, qb = us === 1 ? 2 : 8;
            if ((pos.cast & kb) && !b[s + 1] && !b[s + 2] && b[s + 3] === R * us && !attacked(pos, s + 1, -us) && !attacked(pos, s + 2, -us))
              mv.push({ f: s, t: s + 2, pc: p, cap: 0, cs: 1 });
            if ((pos.cast & qb) && !b[s - 1] && !b[s - 2] && !b[s - 3] && b[s - 4] === R * us && !attacked(pos, s - 1, -us) && !attacked(pos, s - 2, -us))
              mv.push({ f: s, t: s - 2, pc: p, cap: 0, cs: 1 });
          }
        }
      } else {
        var dirs = t === B ? DI : t === R ? OR : ALL;
        for (i = 0; i < dirs.length; i++) {
          d = dirs[i]; to = s + d;
          while (!(to & 0x88)) {
            if (!b[to]) { if (!capsOnly) mv.push({ f: s, t: to, pc: p, cap: 0 }); }
            else { if ((b[to] > 0) !== (us > 0)) mv.push({ f: s, t: to, pc: p, cap: b[to] }); break; }
            to += d;
          }
        }
      }
    }
    return mv;
  }

  var CASTLE_MASK = new Int8Array(128).fill(15);
  CASTLE_MASK[116] = 15 & ~3; CASTLE_MASK[119] = 15 & ~1; CASTLE_MASK[112] = 15 & ~2;
  CASTLE_MASK[4] = 15 & ~12; CASTLE_MASK[7] = 15 & ~4; CASTLE_MASK[0] = 15 & ~8;

  function make(pos, m) {
    var b = pos.b, us = pos.side;
    var u = { cast: pos.cast, ep: pos.ep, capSq: m.t, capPc: b[m.t] };
    b[m.t] = m.pr ? m.pr * us : m.pc;
    b[m.f] = 0;
    if (m.ep) { u.capSq = m.t + (us === 1 ? 16 : -16); u.capPc = b[u.capSq]; b[u.capSq] = 0; }
    if (m.cs) {
      if (m.t > m.f) { b[m.f + 1] = b[m.f + 3]; b[m.f + 3] = 0; }
      else { b[m.f - 1] = b[m.f - 4]; b[m.f - 4] = 0; }
    }
    if (m.pc * us === K) pos.kings[us] = m.t;
    pos.cast &= CASTLE_MASK[m.f] & CASTLE_MASK[m.t];
    pos.ep = m.dbl ? (m.f + m.t) >> 1 : -1;
    pos.side = -us;
    return u;
  }
  function unmake(pos, m, u) {
    var b = pos.b, us = -pos.side;
    pos.side = us;
    b[m.f] = m.pc;
    b[m.t] = 0;
    b[u.capSq] = u.capPc;
    if (m.cs) {
      if (m.t > m.f) { b[m.f + 3] = b[m.f + 1]; b[m.f + 1] = 0; }
      else { b[m.f - 4] = b[m.f - 1]; b[m.f - 1] = 0; }
    }
    if (m.pc * us === K) pos.kings[us] = m.f;
    pos.cast = u.cast; pos.ep = u.ep;
  }

  function legal(pos, capsOnly) {
    var ps = pseudo(pos, capsOnly), out = [], us = pos.side;
    for (var i = 0; i < ps.length; i++) {
      var u = make(pos, ps[i]);
      if (!attacked(pos, pos.kings[us], -us)) out.push(ps[i]);
      unmake(pos, ps[i], u);
    }
    return out;
  }

  // Évaluation du point de vue du camp au trait
  function evaluate(pos) {
    var b = pos.b, sc = 0, mat = 0, s, p, t, idx;
    for (s = 0; s < 128; s++) {
      if (s & 0x88) { s += 7; continue; }
      p = b[s]; if (!p) continue;
      t = p > 0 ? p : -p;
      if (t !== P && t !== K) mat += VAL[t];
    }
    var endgame = mat <= 2600;
    for (s = 0; s < 128; s++) {
      if (s & 0x88) { s += 7; continue; }
      p = b[s]; if (!p) continue;
      t = p > 0 ? p : -p;
      idx = p > 0 ? (s >> 4) * 8 + (s & 7) : (7 - (s >> 4)) * 8 + (s & 7);
      var tab = t === K && endgame ? PST[7] : PST[t];
      var v = VAL[t] + tab[idx];
      sc += p > 0 ? v : -v;
    }
    return sc * pos.side;
  }

  function order(ms) {
    for (var i = 0; i < ms.length; i++) {
      var m = ms[i];
      m.o = (m.cap ? 10 * VAL[Math.abs(m.cap)] - VAL[Math.abs(m.pc)] + 1000 : 0) + (m.pr ? VAL[m.pr] : 0);
    }
    ms.sort(function (a, b) { return b.o - a.o; });
    return ms;
  }

  var nodes = 0;
  function qs(pos, alpha, beta, qd) {
    nodes++;
    var stand = evaluate(pos);
    if (stand >= beta) return stand;
    if (stand > alpha) alpha = stand;
    if (qd > 8) return stand;
    var ms = order(legal(pos, true));
    for (var i = 0; i < ms.length; i++) {
      var u = make(pos, ms[i]);
      var sc = -qs(pos, -beta, -alpha, qd + 1);
      unmake(pos, ms[i], u);
      if (sc >= beta) return sc;
      if (sc > alpha) alpha = sc;
    }
    return alpha;
  }

  function search(pos, depth, alpha, beta, ply) {
    if (depth <= 0) return qs(pos, alpha, beta, 0);
    nodes++;
    var ms = legal(pos, false);
    if (!ms.length) return inCheck(pos, pos.side) ? -MATE + ply : 0;
    order(ms);
    var best = -INF;
    for (var i = 0; i < ms.length; i++) {
      var u = make(pos, ms[i]);
      var sc = -search(pos, depth - 1, -beta, -alpha, ply + 1);
      unmake(pos, ms[i], u);
      if (sc > best) best = sc;
      if (sc > alpha) alpha = sc;
      if (alpha >= beta) break;
    }
    return best;
  }

  // Note chaque coup légal (fenêtre étroite autour du meilleur pour aller vite, précision dans `margin`)
  function rootScores(pos, depth, margin) {
    var ms = order(legal(pos, false)), out = [], best = -INF;
    margin = margin || 400;
    for (var i = 0; i < ms.length; i++) {
      var u = make(pos, ms[i]);
      var lo = best > -INF ? best - margin : -INF;
      var sc = -search(pos, depth - 1, -INF, -lo, 1);
      unmake(pos, ms[i], u);
      out.push({ m: ms[i], s: sc });
      if (sc > best) best = sc;
    }
    out.sort(function (a, b) { return b.s - a.s; });
    return out;
  }

  function moveInfo(m) {
    return { from: sqName(m.f), to: sqName(m.t), promotion: m.pr ? ' pnbrqk'[m.pr] : undefined };
  }

  return {
    fromFEN: fromFEN, legal: legal, make: make, unmake: unmake, evaluate: evaluate, attackers: attackers,
    inCheck: inCheck, search: search, qs: qs, rootScores: rootScores, sqName: sqName, sqIdx: sqIdx,
    moveInfo: moveInfo, VAL: VAL, NAME: NAME, MATE: MATE,
    nodes: function () { return nodes; }, resetNodes: function () { nodes = 0; }
  };
})();
if (typeof module !== 'undefined') module.exports = Engine;
