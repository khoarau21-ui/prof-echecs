/* Le prof : analyse les coups et explique en français simple. Dépend de Engine et Chess. */
var Coach = (function () {
  var E = Engine, VAL = E.VAL;
  var GENRE = ['', 'm', 'm', 'm', 'f', 'f', 'm'];
  function nm(t) { return E.NAME[Math.abs(t)]; }
  function ton(t) { return (GENRE[Math.abs(t)] === 'f' ? 'ta ' : 'ton ') + nm(t); }
  function son(t) { return (GENRE[Math.abs(t)] === 'f' ? 'sa ' : 'son ') + nm(t); }
  function un(t) { return (GENRE[Math.abs(t)] === 'f' ? 'une ' : 'un ') + nm(t); }
  function uci(m) { return E.sqName(m.f) + E.sqName(m.t) + (m.pr ? ' pnbrqk'[m.pr] : ''); }
  function sanOf(fen, m) {
    try { var c = new Chess(fen); var r = c.move(E.moveInfo(m)); return r ? fr(r.san) : uci(m); } catch (e) { return uci(m); }
  }
  var FR = { K: 'R', Q: 'D', R: 'T', B: 'F', N: 'C' };
  function fr(san) { return san.replace(/[KQRBN]/g, function (c) { return FR[c]; }); }
  function isMate(s) { return Math.abs(s) > E.MATE - 100; }
  function mateIn(s) { return Math.ceil((E.MATE - Math.abs(s)) / 2); }
  function pawns(cp) { var p = Math.round(cp / 100); return p <= 1 ? 'environ un pion' : 'environ ' + p + ' points'; }
  function lostText(cp) {
    if (cp >= 800) return "l'équivalent d'une dame";
    if (cp >= 450) return "l'équivalent d'une tour";
    if (cp >= 250) return "l'équivalent d'une pièce mineure (cavalier ou fou)";
    return pawns(cp);
  }

  function nullPos(pos) { return { b: pos.b, side: -pos.side, cast: pos.cast, ep: -1, kings: pos.kings }; }
  function flipFen(fen) {
    var p = fen.split(' '); p[1] = p[1] === 'w' ? 'b' : 'w'; p[3] = '-'; return p.join(' ');
  }

  // Pièces de `col` (hors roi) qui peuvent être prises avec gain par l'adversaire
  function hanging(pos, col) {
    var np = pos.side === col ? nullPos(pos) : pos; // l'adversaire au trait
    var out = [], b = np.b;
    var base = E.evaluate(np);
    for (var s = 0; s < 128; s++) {
      if (s & 0x88) { s += 7; continue; }
      var p = b[s];
      if (!p || p * col <= 0 || Math.abs(p) === 6) continue;
      var att = E.attackers(np, s, -col);
      if (!att.length) continue;
      var def = E.attackers(np, s, col);
      var caps = E.legal(np, true).filter(function (m) { return m.t === s; });
      var gain = -1e9;
      caps.forEach(function (m) {
        var u = E.make(np, m);
        var sc = -E.qs(np, -1e9, 1e9, 0);
        E.unmake(np, m, u);
        if (sc > gain) gain = sc;
      });
      var minAtt = Math.min.apply(null, att.map(function (a) { var t = Math.abs(b[a]); return t === 6 ? 2000 : VAL[t]; }));
      if (gain - base >= 80) out.push({ sq: s, t: p, def: def.length, att: att, cheap: minAtt < VAL[Math.abs(p)], gain: gain - base });
    }
    out.sort(function (a, b) { return VAL[Math.abs(b.t)] - VAL[Math.abs(a.t)]; });
    return out;
  }

  // Après un coup, la pièce arrivée en m.t attaque-t-elle plusieurs cibles intéressantes ?
  function forkTargets(pos, m) {
    var col = -pos.side; // camp qui vient de jouer
    var piece = pos.b[m.t], pv = VAL[Math.abs(piece)] || 0;
    var targets = [];
    for (var s = 0; s < 128; s++) {
      if (s & 0x88) { s += 7; continue; }
      var p = pos.b[s];
      if (!p || p * col >= 0) continue;
      var att = E.attackers(pos, s, col);
      if (att.indexOf(m.t) < 0) continue;
      var t = Math.abs(p);
      var def = E.attackers(pos, s, -col).length;
      if (t === 6 || VAL[t] > pv || !def) targets.push({ sq: s, t: p });
    }
    return targets.length >= 2 ? targets : null;
  }

  function describeFork(targets, mine) {
    var names = targets.map(function (x) { return (Math.abs(x.t) === 6 ? (mine ? 'ton roi' : 'son roi') : (mine ? ton(x.t) : son(x.t))) + ' en ' + E.sqName(x.sq); });
    return names.slice(0, -1).join(', ') + ' et ' + names[names.length - 1];
  }

  // Explique pourquoi le coup adverse `r` (dans pos, adversaire au trait) fait mal
  function explainReply(pos, r, fen) {
    var san = sanOf(fen, r.m), out = { san: san, arrow: [r.m.f, r.m.t], squares: [] };
    if (isMate(r.s) && r.s > 0) {
      var n = mateIn(r.s);
      out.cat = 'mat_subi'; out.text = n <= 1 ? 'Il peut faire échec et mat avec ' + san + ' !' : 'Il a une attaque gagnante qui mène au mat, en commençant par ' + san + '.';
      return out;
    }
    var m = r.m;
    if (m.cap) {
      var def = E.attackers(pos, m.t, -pos.side).length;
      out.squares.push(m.t);
      out.cat = def ? 'echange_perdant' : 'prise'; out.text = 'Il peut prendre ' + ton(m.cap) + ' en ' + E.sqName(m.t) + ' (' + san + ')' + (def ? ". Même s'" + (GENRE[Math.abs(m.cap)] === 'f' ? 'elle est défendue' : 'il est défendu') + ", l'échange te coûte du matériel." : ", qui n'est défendu" + (GENRE[Math.abs(m.cap)] === 'f' ? 'e' : '') + ' par rien.');
      return out;
    }
    var u = E.make(pos, m);
    var fork = forkTargets(pos, m);
    var chk = E.inCheck(pos, pos.side);
    E.unmake(pos, m, u);
    if (fork) {
      out.squares = fork.map(function (x) { return x.sq; });
      out.cat = 'fourchette_subie'; out.text = 'Il a une fourchette avec ' + san + ' : ' + son(m.pc) + ' attaque ' + describeFork(fork, true) + ' en même temps.';
      return out;
    }
    if (chk) { out.cat = 'echec_subi'; out.text = 'Il joue ' + san + ' avec échec, et tu ne pourras pas tout sauver ensuite.'; return out; }
    out.cat = 'autre'; out.text = 'Il répond ' + san + ' et tu perds du matériel juste après.';
    return out;
  }

  function describeBest(pos, best, fen, playedScore) {
    var san = sanOf(fen, best.m), m = best.m, gain = best.s - playedScore;
    var out = { san: san, arrow: [m.f, m.t] };
    if (isMate(best.s) && best.s > 0) {
      out.cat = 'mat_rate'; out.text = mateIn(best.s) <= 1 ? 'Tu avais échec et mat avec ' + san + ' !' : 'Tu avais une attaque qui menait au mat : ' + san + '.';
      return out;
    }
    var u = E.make(pos, m);
    var fork = forkTargets(pos, m);
    var chk = E.inCheck(pos, pos.side);
    E.unmake(pos, m, u);
    if (m.cap && !m.ep && hanging(pos, -pos.side).some(function (h) { return h.sq === m.t; })) { out.cat = 'gain_rate'; out.text = 'Tu pouvais gagner ' + un(m.cap) + ' avec ' + san + " : il n'était pas assez défendu."; return out; }
    if (fork) { out.cat = 'fourchette_ratee'; out.text = 'Tu avais une fourchette avec ' + san + ' : ' + (GENRE[Math.abs(m.pc)] === 'f' ? 'ta ' : 'ton ') + nm(m.pc) + ' attaquait ' + describeFork(fork, false) + ' en même temps.'; return out; }
    if (isMate(playedScore) && playedScore < 0) { out.cat = 'mat_evitable'; out.text = 'Tu avais ' + san + ', qui évitait le mat.'; return out; }
    if (m.cap) { out.cat = 'echange_rate'; out.text = 'Tu avais ' + san + ', un échange qui te faisait gagner ' + lostText(gain) + '.'; return out; }
    if (chk) { out.cat = 'echec_rate'; out.text = "Tu avais l'échec " + san + ', qui gagnait ' + lostText(gain) + '.'; return out; }
    out.generic = true; out.cat = 'calme';
    out.text = gain >= 200 ? 'Un coup tranquille comme ' + san + ' était plus sûr : il ne perdait rien.' : 'Tu avais ' + san + ', qui te rapportait ' + lostText(gain) + ' de plus.';
    return out;
  }


  // Pourquoi un coup est utile. `mine` = true si c'est le coup du joueur (« ton »), false pour l'adversaire (« son »).
  function poss(t, own, mine) { var f = GENRE[Math.abs(t)] === 'f'; return ((own === mine) ? (f ? 'ta ' : 'ton ') : (f ? 'sa ' : 'son ')) + nm(t); }
  function reasons(pos, m, mine) {
    var me = pos.side, t = Math.abs(m.pc), r = [];
    var fromRow = m.f >> 4, toRow = m.t >> 4, toCol = m.t & 7;
    var oppHang = hanging(pos, -me).map(function (h) { return h.sq; });
    var myHang = hanging(pos, me);
    var u = E.make(pos, m);
    var chk = E.inCheck(pos, pos.side);
    if (!E.legal(pos).length) { E.unmake(pos, m, u); return [chk ? 'c\'est échec et mat' : 'c\'est pat'] ; }
    var fork = forkTargets(pos, m);
    var nowHang = hanging(pos, me).map(function (h) { return h.sq; });
    var afterHangOpp = hanging(pos, -me);
    if (m.cs) r.push('il met ' + (mine ? 'ton' : 'son') + ' roi à l\'abri et rapproche ' + (mine ? 'ta' : 'sa') + ' tour du centre');
    if (m.pr) r.push('il fait une nouvelle ' + nm(m.pr));
    if (m.cap) {
      if (oppHang.indexOf(m.ep ? -1 : m.t) >= 0) r.push('il gagne ' + poss(m.cap, false, mine) + ' qui n\'était pas assez défendu' + (GENRE[Math.abs(m.cap)] === 'f' ? 'e' : ''));
      else if (VAL[Math.abs(m.cap)] >= VAL[t] - 20) r.push('il prend ' + poss(m.cap, false, mine) + (VAL[Math.abs(m.cap)] > VAL[t] + 20 ? ', qui vaut plus que la pièce qui prend' : ' : échange équilibré'));
      else r.push('il prend ' + poss(m.cap, false, mine));
    }
    if (chk) r.push('il donne échec');
    if (fork) r.push('il attaque ' + describeFork(fork, !mine) + ' en même temps (fourchette)');
    else {
      var newT = afterHangOpp.filter(function (h) { return h.att.indexOf(m.t) >= 0 && oppHang.indexOf(h.sq) < 0; })[0];
      if (newT) r.push('il attaque ' + poss(newT.t, false, mine) + ' en ' + E.sqName(newT.sq) + ', mal défendu' + (GENRE[Math.abs(newT.t)] === 'f' ? 'e' : ''));
    }
    myHang.forEach(function (h) {
      if (nowHang.indexOf(h.sq === m.f ? m.t : h.sq) >= 0) return;
      if (h.sq === m.f) r.push('il met ' + poss(h.t, true, mine) + ' à l\'abri');
      else if (!m.cap || m.t !== h.att[0]) r.push('il protège ' + poss(h.t, true, mine) + ' en ' + E.sqName(h.sq));
    });
    var back = me === 1 ? 7 : 0;
    var center = toCol >= 2 && toCol <= 5 && toRow >= 2 && toRow <= 5;
    var core = (toCol === 3 || toCol === 4) && (toRow === 3 || toRow === 4);
    var dev = (t === 2 || t === 3) && fromRow === back;
    if (dev) r.push('il développe ' + poss(t, true, mine) + (center && !m.cap ? ' vers le centre' : ''));
    else if ((t === 2 || t === 3) && center && !m.cap) r.push(poss(t, true, mine) + ' se place au centre');
    if (t === 1 && core) r.push('il prend de la place au centre');
    // Renforce la défense d'une pièce attaquée
    if (!m.cap) {
      for (var sq = 0; sq < 128 && r.length < 4; sq++) {
        if (sq & 0x88) { sq += 7; continue; }
        var q = pos.b[sq];
        if (!q || q * me <= 0 || sq === m.t || Math.abs(q) === 6) continue;
        if (!E.attackers(pos, sq, -me, true).length) continue;
        if (r.some(function (x) { return x.indexOf('en ' + E.sqName(sq)) >= 0; })) continue;
        if (E.attackers(pos, sq, me).indexOf(m.t) >= 0) {
          E.unmake(pos, m, u);
          var before = E.attackers(pos, sq, me).length;
          u = E.make(pos, m);
          if (E.attackers(pos, sq, me).length > before) { r.push('il défend ' + poss(q, true, mine) + ' en ' + E.sqName(sq) + ', qui était attaqué' + (GENRE[Math.abs(q)] === 'f' ? 'e' : '')); break; }
        }
      }
    }
    if (t === 4 && !m.cap) {
      var open = true;
      for (var rr = 0; rr < 8; rr++) if (pos.b[rr * 16 + toCol] === me) open = false;
      if (open && (m.f & 7) !== toCol) r.push('la tour prend une colonne sans pion à ' + (mine ? 'toi' : 'lui'));
    }
    if (!m.cap && nowHang.indexOf(m.t) >= 0 && mine) r.push('attention, la pièce jouée peut être prise');
    E.unmake(pos, m, u);
    return r;
  }
  function joinR(r) { return r.length <= 1 ? (r[0] || '') : r.slice(0, -1).join(', ') + ' et ' + r[r.length - 1]; }
  function cap1(x) { return x.charAt(0).toUpperCase() + x.slice(1); }

  // Analyse le coup du joueur. Renvoie une liste de remarques.
  function analyzeMove(fenBefore, playedUci, depth) {
    depth = depth || 3;
    var pos = E.fromFEN(fenBefore), me = pos.side;
    var scores = E.rootScores(pos, depth, 3000);
    var played = scores.filter(function (x) { return uci(x.m) === playedUci; })[0];
    if (!played) return { notes: [] };
    var best = scores[0];
    var loss = best.s - played.s;
    if (isMate(best.s) && best.s > 0 && !(isMate(played.s) && played.s > 0)) loss = Math.max(loss, 1000);
    var res = { bestSan: sanOf(fenBefore, best.m), loss: loss, notes: [], arrows: [], squares: [], bestUci: uci(best.m), kind: 'ok' };

    var u = E.make(pos, played.m);
    var fenAfter = (function () { var c = new Chess(fenBefore); c.move(E.moveInfo(played.m)); return c.fen(); })();
    var oppTurnMate = !E.legal(pos).length;
    if (oppTurnMate) {
      var mate = E.inCheck(pos, pos.side);
      E.unmake(pos, played.m, u);
      if (mate) res.notes.push({ tone: 'good', title: 'Échec et mat', text: 'Pourquoi : son roi est attaqué et ne peut ni fuir, ni prendre, ni être protégé. Bravo !' });
      return res;
    }

    if (loss >= 100) {
      res.kind = loss >= 200 ? 'gaffe' : 'erreur';
      var reply = E.rootScores(pos, Math.max(2, depth - 1), 3000)[0];
      var ex = explainReply(pos, reply, fenAfter);
      res.notes.push({ tone: 'bad', title: loss >= 200 ? 'Gaffe' : 'Erreur', text: 'Pourquoi c\'est mauvais : ' + ex.text.charAt(0).toLowerCase() + ex.text.slice(1) });
      res.arrows.push({ a: ex.arrow, c: 'bad' });
      res.cat = ex.cat; res.replySan = ex.san;
      res.squares = res.squares.concat(ex.squares);
    }
    E.unmake(pos, played.m, u);

    if (loss >= 100 && best.m !== played.m) {
      var bd = describeBest(pos, best, fenBefore, played.s);
      var rb2 = reasons(pos, best.m, true).filter(function (x) { return x.indexOf('attention') !== 0; });
      res.notes.push({ tone: 'tip', title: 'Il y avait mieux', text: bd.text + (rb2.length && bd.generic ? ' Pourquoi : ' + joinR(rb2.slice(0, 3)) + '.' : '') });
      res.arrows.push({ a: bd.arrow, c: 'good' });
      res.missed = bd.cat;
    } else if (loss < 60) {
      var rs = reasons(pos, played.m, true).filter(function (x) { return x.indexOf('attention') !== 0; });
      var top = played === best || best.s - played.s < 15;
      var why = rs.length ? joinR(rs.slice(0, 3)) + '.' : "c'est un coup solide : il ne laisse rien en prise et garde ta position en ordre.";
      res.notes.push({ tone: 'good', title: top ? 'Très bon coup' : 'Bon coup', text: 'Pourquoi : ' + why });
    } else {
      res.kind = 'imprecision';
      var rp = reasons(pos, played.m, true), rb = reasons(pos, best.m, true);
      res.notes.push({ tone: 'tip', title: 'Correct, mais il y avait mieux', text: (rp.length ? 'Ton coup est jouable (' + joinR(rp.slice(0, 2)) + '). ' : 'Ton coup ne perd rien. ') + 'Mais ' + sanOf(fenBefore, best.m) + ' était plus utile' + (rb.length ? ' : ' + joinR(rb.slice(0, 3)) : '') + '.' });
      res.arrows.push({ a: [best.m.f, best.m.t], c: 'good' });
    }
    return res;
  }

  // Après le coup du bot : ce qui menace le joueur maintenant (le joueur est au trait)
  function threats(fen) {
    var pos = E.fromFEN(fen), me = pos.side;
    var res = { notes: [], squares: [], arrows: [] };
    if (E.inCheck(pos, me)) {
      res.notes.push({ tone: 'warn', title: 'Échec', text: 'Tu es en échec. Trois façons de sortir : bouger le roi, prendre la pièce qui donne échec, ou mettre une pièce entre les deux.' });
      res.squares.push(pos.kings[me]);
      return res;
    }
    var hs = hanging(pos, me);
    var np0 = nullPos(pos), b0 = E.rootScores(np0, 2, 3000)[0];
    if (b0 && isMate(b0.s) && b0.s > 0) hs = hs.filter(function (h) { return h.sq !== b0.m.t; });
    hs.slice(0, 2).forEach(function (h) {
      res.squares.push(h.sq);
      var f = GENRE[Math.abs(h.t)] === 'f', e = f ? 'e' : '';
      res.notes.push({ tone: 'warn', title: 'Pièce en prise', text: (f ? 'Ta ' : 'Ton ') + nm(h.t) + ' en ' + E.sqName(h.sq) + (!h.def ? ' est attaqué' + e + " et n'est pas défendu" + e + '.' : h.cheap ? ' est attaqué' + e + ' par une pièce qui vaut moins ' + (f ? "qu'elle" : 'que lui') + '.' : ' est attaqué' + e + " plus de fois qu'" + (f ? 'elle' : 'il') + " n'est défendu" + e + '.') });
    });
    // Menace « si je passais mon tour »
    var np = nullPos(pos);
    var base = E.evaluate(np);
    var best = E.rootScores(np, 2, 3000)[0];
    if (best) {
      var already = !(isMate(best.s) && best.s > 0) && hs.some(function (h) { return h.sq === best.m.t; });
      if (!already) {
        var nfen = flipFen(fen), san = sanOf(nfen, best.m);
        if (isMate(best.s) && best.s > 0 && mateIn(best.s) <= 2) {
          res.notes.push({ tone: 'warn', title: 'Menace de mat', text: 'Attention, il menace ' + san + (mateIn(best.s) <= 1 ? ' qui serait mat.' : ' avec une attaque de mat.') });
          res.arrows.push({ a: [best.m.f, best.m.t], c: 'bad' });
        } else if (best.s - base >= 200) {
          var u = E.make(np, best.m);
          var fork = forkTargets(np, best.m);
          E.unmake(np, best.m, u);
          res.notes.push({ tone: 'warn', title: 'Menace', text: fork ? 'Il menace une fourchette avec ' + san + ' (' + describeFork(fork, true) + ').' : 'Il menace ' + san + ', qui lui ferait gagner du matériel.' });
          res.arrows.push({ a: [best.m.f, best.m.t], c: 'bad' });
        }
      }
    }
    return res;
  }

  // Pourquoi l'adversaire a joué ce coup (fen avant son coup)
  function botWhy(fenBefore, m) {
    var pos = E.fromFEN(fenBefore);
    var rs = reasons(pos, m, false).filter(function (x) { return x.indexOf('attention') !== 0; });
    return rs.length ? cap1(joinR(rs.slice(0, 3))) + '.' : 'Coup d\'attente : il améliore un peu sa position.';
  }

  // ---------- Générateur d'exercices par thème ----------
  // Joue des parties rapides entre deux bots faibles et s'arrête sur une position qui illustre le thème.
  function detect(fen, theme, lastWasCapture) {
    var pos = E.fromFEN(fen), me = pos.side;
    if (E.inCheck(pos, me)) return null;
    var sc = E.rootScores(pos, 2, 3000);
    if (sc.length < 3) return null;
    var b = sc[0], gap = b.s - sc[1].s;
    var mate = isMate(b.s) && b.s > 0;
    if (theme === 'mat') return mate && mateIn(b.s) <= 2 ? { best: b.m } : null;
    if (mate) return null;
    if (theme === 'gain') {
      if (lastWasCapture || gap < 200 || !b.m.cap) return null;
      return hanging(pos, -me).some(function (h) { return h.sq === b.m.t; }) ? { best: b.m } : null;
    }
    if (theme === 'fourchette') {
      if (gap < 150 || b.m.cap) return null;
      var u = E.make(pos, b.m); var f = forkTargets(pos, b.m); E.unmake(pos, b.m, u);
      return f ? { best: b.m } : null;
    }
    if (theme === 'defense') {
      var hs = hanging(pos, me).filter(function (h) { return VAL[Math.abs(h.t)] >= 300; });
      if (!hs.length || lastWasCapture) return null;
      var losing = sc.filter(function (x) { return b.s - x.s >= 200; }).length;
      return losing / sc.length >= 0.6 ? { best: b.m } : null;
    }
    if (theme === 'menace') {
      if (hanging(pos, me).length) return null;
      var np = nullPos(pos), base = E.evaluate(np), t = E.rootScores(np, 2, 3000)[0];
      if (!t || t.s - base < 250) return null;
      var losing2 = sc.filter(function (x) { return b.s - x.s >= 200; }).length;
      return losing2 / sc.length >= 0.4 ? { best: b.m, threat: t.m } : null;
    }
    return null;
  }
  function makeGen(theme) {
    var c = null, k = 0, games = 0;
    return function step() {
      if (!c || c.game_over() || k > 80) { c = new Chess(); k = 0; games++; }
      var fen = c.fen();
      if (k >= 8) {
        var h = c.history({ verbose: true }), last = h[h.length - 1];
        var d = detect(fen, theme, last && /c|e/.test(last.flags));
        if (d) {
          var pos = E.fromFEN(fen);
          var check = E.rootScores(pos, 3, 3000);
          if (check.length && uci(check[0].m) === uci(d.best)) return { fen: fen, theme: theme, best: sanOf(fen, d.best), bestUci: uci(d.best), games: games };
        }
      }
      var m = botMove(fen, 900 + Math.floor(Math.random() * 400));
      c.move(E.moveInfo(m)); k++;
      return null;
    };
  }

  // Vérification anti-gaffe : échecs, captures, menaces
  function checklist(fen) {
    var pos = E.fromFEN(fen), me = pos.side, ms = E.legal(pos), checks = 0, caps = 0;
    ms.forEach(function (m) {
      if (m.cap) caps++;
      var u = E.make(pos, m);
      if (E.inCheck(pos, pos.side)) checks++;
      E.unmake(pos, m, u);
    });
    return { checks: checks, caps: caps, threats: hanging(pos, me).length };
  }

  // Indice en deux temps
  function hint(fen) {
    var pos = E.fromFEN(fen);
    var sc = E.rootScores(pos, 3, 3000), best = sc[0];
    var res = { from: best.m.f, to: best.m.t, san: sanOf(fen, best.m) };
    var opp = hanging(pos, -pos.side);
    var mine = hanging(pos, pos.side);
    if (isMate(best.s) && best.s > 0) res.text = 'Il y a un mat à trouver ! Cherche les échecs.';
    else if (mine.length && best.m.f === mine[0].sq) res.text = 'Une de tes pièces est en danger. Laquelle ?';
    else if (best.m.cap && opp.some(function (h) { return h.sq === best.m.t; })) res.text = "Une pièce adverse n'est pas assez défendue. Regarde toutes les captures.";
    else if (sc.length > 1 && best.s - sc[1].s >= 150) res.text = 'Il y a un coup bien plus fort que les autres. Regarde les échecs, puis les captures, puis les menaces.';
    else res.text = 'Pas de tactique ici : améliore ta pièce la moins active.';
    return res;
  }

  // Choix du coup du bot selon le niveau (elo approximatif)
  function botMove(fen, elo) {
    var pos = E.fromFEN(fen);
    var depth = elo < 900 ? 1 : elo < 1350 ? 2 : elo < 1750 ? 3 : 4;
    var noise = Math.max(5, (1900 - elo) / 10);
    var blunder = Math.max(0, (1600 - elo) / 4000);
    var sc = E.rootScores(pos, depth, 600);
    if (!sc.length) return null;
    if (isMate(sc[0].s) && sc[0].s > 0 && elo >= 1000) return sc[0].m;
    if (Math.random() < blunder) {
      var floor = elo < 1000 ? -1e9 : sc[0].s - 350;
      var pool = sc.filter(function (x) { return x.s >= floor; });
      return pool[Math.floor(Math.random() * pool.length)].m;
    }
    var bestM = null, bestV = -1e9;
    sc.forEach(function (x) { var v = x.s + Math.random() * noise; if (v > bestV) { bestV = v; bestM = x.m; } });
    return bestM;
  }

  function evalWhite(fen) {
    var pos = E.fromFEN(fen);
    var sc = E.rootScores(pos, 2, 3000);
    var s = sc.length ? sc[0].s : (E.inCheck(pos, pos.side) ? -E.MATE : 0);
    return s * pos.side;
  }

  return { makeGen: makeGen, botWhy: botWhy, analyzeMove: analyzeMove, threats: threats, checklist: checklist, hint: hint, botMove: botMove, hanging: hanging, evalWhite: evalWhite, uci: uci };
})();
if (typeof module !== 'undefined') module.exports = Coach;
