{
  const $ = id => document.getElementById(id);
  const GLYPH = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
  const FR = { K: 'R', Q: 'D', R: 'T', B: 'F', N: 'C' };
  const fr = san => san.replace(/[KQRBN]/g, c => FR[c]);
  const FILES = 'abcdefgh';

  let game = new Chess();
  let me = 'w';
  let settings = { elo: 1300, color: 'w', coach: true, warn: true, evalbar: true };
  let feed = [];
  let stats = { gaffes: 0, erreurs: 0, ratees: 0, evitees: 0 };
  let marks = { arrows: [], squares: [] };
  let selected = null, busy = false, pending = null, hintStep = 0, viewFen = null, ended = false;
  let record = [], lastThreat = 0, result = null, train = null, lesson = null, bubbleFrom = 0;
  const cur = () => (lesson && lesson.g) || (train && train.g) || game;
  const side = () => (lesson && lesson.g) ? lesson.side : (train && train.g) ? train.side : me;
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') || d; } catch (e) { return d; } };
  const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };

  try { Object.assign(settings, JSON.parse(localStorage.getItem('prof-echecs-settings') || '{}')); } catch (e) {}
  const saveSettings = () => { try { localStorage.setItem('prof-echecs-settings', JSON.stringify(settings)); } catch (e) {} };

  const idx = sq => Engine.sqIdx(sq);
  const name = i => Engine.sqName(i);

  function say(tone, title, text, extra) { feed.push(Object.assign({ tone, title, text }, extra || {})); renderFeed(); }

  // ---------- Rendu ----------
  function renderBoard() {
    const g = viewFen ? new Chess(viewFen) : cur();
    const flip = side() === 'b';
    const legalTo = selected && !viewFen ? cur().moves({ square: selected, verbose: true }) : [];
    const hist = cur().history({ verbose: true });
    const last = viewFen ? null : hist[hist.length - 1];
    const danger = new Set(marks.squares.map(name));
    const inChk = g.in_check() ? findKing(g, g.turn()) : null;
    let html = '';
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const file = flip ? 7 - c : c, rank = flip ? r + 1 : 8 - r;
      const sq = FILES[file] + rank;
      const p = g.get(sq);
      const light = (file + rank) % 2 === 1;
      const cls = ['sq', light ? 'l' : 'd'];
      if (last && (last.from === sq || last.to === sq)) cls.push('last');
      if (selected === sq) cls.push('sel');
      if (danger.has(sq)) cls.push('danger');
      if (inChk === sq) cls.push('chk');
      const lm = legalTo.find(m => m.to === sq || (m.flags.includes('k') && sq === 'h' + m.from[1]) || (m.flags.includes('q') && sq === 'a' + m.from[1]));
      html += `<button class="${cls.join(' ')}" data-sq="${sq}" aria-label="${sq}${p ? ' ' + p.color + p.type : ''}">` +
        (c === 0 ? `<span class="coord r">${rank}</span>` : '') +
        (r === 7 ? `<span class="coord f">${FILES[file]}</span>` : '') +
        (p ? `<span class="pc ${p.color}">${GLYPH[p.type]}\uFE0E</span>` : '') +
        (lm ? `<span class="dot${p ? ' cap' : ''}"></span>` : '') + '</button>';
    }
    $('squares').innerHTML = html;
    renderArrows(flip);
  }
  function findKing(g, col) {
    for (const f of FILES) for (let r = 1; r <= 8; r++) { const p = g.get(f + r); if (p && p.type === 'k' && p.color === col) return f + r; }
  }
  function renderArrows(flip) {
    const col = { bad: '#ff5a47', good: '#5fc77f', hint: '#f3b84b' };
    const pt = i => { const f = i & 7, r = i >> 4; return flip ? [7 - f + 0.5, 7 - r + 0.5] : [f + 0.5, r + 0.5]; };
    let s = '<defs>' + Object.entries(col).map(([k, v]) => `<marker id="h-${k}" viewBox="0 0 4 4" refX="2" refY="2" markerWidth="2.4" markerHeight="2.4" orient="auto"><path d="M0,0 L4,2 L0,4 z" fill="${v}"/></marker>`).join('') + '</defs>';
    for (const a of marks.arrows) {
      const [x1, y1] = pt(a.a[0]), [x2, y2] = pt(a.a[1]);
      const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1;
      const ex = x2 - dx / L * 0.35, ey = y2 - dy / L * 0.35;
      s += `<line x1="${x1}" y1="${y1}" x2="${ex}" y2="${ey}" stroke="${col[a.c]}" stroke-width="0.16" stroke-linecap="round" opacity="0.85" marker-end="url(#h-${a.c})"/>`;
    }
    $('arrows').innerHTML = s;
  }
  function noteHtml(n, i) {
    return `<div class="note ${n.tone}"><b>${esc(n.title)}${n.mv ? ` <span class="mv">· ${esc(n.mv)}</span>` : ''}</b><p>${esc(n.text)}</p>${n.fen ? `<button data-i="${i}">Voir sur l'échiquier</button>` : ''}</div>`;
  }
  function renderFeed() {
    $('bubbleNotes').innerHTML = feed.slice(bubbleFrom).map((n, k) => noteHtml(n, bubbleFrom + k)).join('');
    const f = $('feed');
    f.innerHTML = feed.map((n, i) => `<div class="note ${n.tone}"><b>${esc(n.title)}${n.mv ? ` <span class="mv">· ${esc(n.mv)}</span>` : ''}</b><p>${esc(n.text)}</p>${n.fen ? `<button data-i="${i}">Voir sur l'échiquier</button>` : ''}</div>`).join('');
    f.scrollTop = f.scrollHeight;
  }
  function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
  function renderMoves() {
    const h = game.history();
    let s = '';
    for (let i = 0; i < h.length; i += 2) s += `<span>${i / 2 + 1}.</span><span>${fr(h[i])}</span><span>${h[i + 1] ? fr(h[i + 1]) : ''}</span>`;
    $('moves').innerHTML = s;
    $('moves').scrollTop = 1e6;
  }
  function renderStats() {
    $('sGaffes').textContent = stats.gaffes; $('sErreurs').textContent = stats.erreurs;
    $('sRatees').textContent = stats.ratees; $('sEvitees').textContent = stats.evitees;
  }
  function renderChecklist() {
    const set = (id, v) => { const el = $(id); el.querySelector('strong').textContent = v; el.classList.toggle('hot', id === 'cThreats' && v > 0); };
    if (game.turn() !== me || game.game_over()) { set('cChecks', '–'); set('cCaps', '–'); set('cThreats', '–'); return; }
    const c = Coach.checklist(game.fen());
    set('cChecks', c.checks); set('cCaps', c.caps); set('cThreats', c.threats);
  }
  function renderEval() {
    $('evalbar').classList.toggle('hide', !settings.evalbar);
    if (!settings.evalbar) return;
    let s = Coach.evalWhite(game.fen());
    if (game.in_checkmate()) s = game.turn() === 'w' ? -1e5 : 1e5;
    const pct = Math.max(4, Math.min(96, 50 + 50 * Math.tanh(s / 600)));
    const forMe = me === 'w' ? pct : 100 - pct;
    $('evalfill').style.height = forMe + '%';
    $('evalfill').style.background = me === 'w' ? '#f4eadb' : '#1d1714';
    $('evalbar').style.background = me === 'w' ? '#1d1714' : '#f4eadb';
    const sc = Math.abs(s) > 9e4 ? 'mat' : (s / 100).toFixed(1);
    $('evalbar').title = 'Évaluation : ' + (s > 0 && sc !== 'mat' ? '+' : '') + sc + ' (pour les Blancs)';
  }
  function setStatus() {
    let t = '';
    if (train || lesson) t = '';
    else if (viewFen) t = 'Position passée';
    else if (game.in_checkmate()) t = game.turn() === me ? 'Échec et mat, tu as perdu' : 'Échec et mat, tu as gagné !';
    else if (game.in_draw() || game.in_stalemate()) t = 'Partie nulle';
    else if (pending) t = 'Ton coup attend ta décision';
    else if (busy) t = "L'adversaire réfléchit…";
    else t = game.turn() === me ? (game.history().length ? 'À toi de jouer' : 'À toi de jouer : touche une pièce, puis sa case d’arrivée') : '';
    $('status').textContent = t || ' ';
    const inGame = !ended && record.length > 0;
    $('resignBtn').disabled = !inGame || busy || !!pending;
    $('undoBtn').disabled = busy || !!pending || game.history().length < (me === 'w' ? 1 : 2) || !!viewFen;
    $('hintBtn').disabled = !train && (busy || !!pending || ended || game.turn() !== me);
    document.body.classList.toggle('nosession', !train);
    $('review').classList.toggle('on', !!viewFen);
    $('ask').classList.toggle('on', !!pending);
  }
  function renderAll() { renderBoard(); renderMoves(); renderStats(); setStatus(); snapshot(); }

  // ---------- Déroulement ----------
  function newGame() {
    game = new Chess();
    me = settings.color === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : settings.color;
    feed = []; stats = { gaffes: 0, erreurs: 0, ratees: 0, evitees: 0 };
    marks = { arrows: [], squares: [] }; selected = null; pending = null; viewFen = null; ended = false; hintStep = 0; busy = false;
    record = []; lastThreat = 0; result = null; train = null; bubbleFrom = 0; $('report').classList.remove('on');
    say('tip', 'Nouvelle partie', `Tu joues les ${me === 'w' ? 'Blancs' : 'Noirs'} contre un adversaire d'environ ${settings.elo}. Avant chaque coup, pose-toi trois questions : quels échecs ? quelles captures ? que menace-t-il ?`);
    renderAll(); renderChecklist(); renderEval();
    if (game.turn() !== me) botTurn();
  }

  function tryMove(from, to, promotion) {
    if (lesson) return lessonMove(from, to, promotion);
    if (train) return trainMove(from, to, promotion);
    if (document.body.classList.contains('work') || document.body.classList.contains('lesson')) return false;
    if (busy || pending || viewFen || ended || game.turn() !== me) return false;
    const fenBefore = game.fen();
    const mv = game.move({ from, to, promotion: promotion || 'q' });
    if (!mv) return false;
    selected = null; hintStep = 0;
    marks = { arrows: [], squares: [] };
    busy = true; bubbleFrom = feed.length;
    renderAll();
    setTimeout(() => afterPlayerMove(fenBefore, mv), 30);
    return true;
  }

  function afterPlayerMove(fenBefore, mv) {
    const label = moveLabel(fenBefore, mv);
    let an = null;
    an = Coach.analyzeMove(fenBefore, mv.from + mv.to + (mv.promotion || ''), 3);
    if (settings.warn && an && an.kind === 'gaffe' && !game.game_over()) {
      pending = { fenBefore, mv, an, label };
      busy = false; renderAll();
      if (innerWidth < 860) $('ask').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }
    commit(fenBefore, mv, an, label);
  }

  function moveLabel(fenBefore, mv) {
    const n = +fenBefore.split(' ')[5];
    return n + (mv.color === 'w' ? '. ' : '... ') + fr(mv.san);
  }

  function commit(fenBefore, mv, an, label) {
    pending = null;
    if (an) {
      record.push({ label, ply: game.history().length, fenBefore, fenAfter: game.fen(), san: fr(mv.san), bestSan: an.bestSan, loss: an.loss, kind: an.kind, cat: an.cat || null, missed: an.missed || null, threatened: lastThreat > 0, good: an.notes.filter(n => n.tone === 'good').map(n => n.text).join(' '), bad: an.notes.filter(n => n.tone === 'bad').map(n => n.text).join(' '), arrows: an.arrows });
      lastThreat = 0;
      if (an.kind === 'gaffe') stats.gaffes++;
      if (an.kind === 'erreur') stats.erreurs++;
      if (an.notes.some(n => n.tone === 'tip')) stats.ratees++;
      if (settings.coach) {
        an.notes.forEach(n => say(n.tone, n.title, n.text, { mv: label, fen: n.tone === 'bad' ? game.fen() : n.tone === 'tip' ? fenBefore : null, arrows: an.arrows.filter(a => a.c === (n.tone === 'bad' ? 'bad' : 'good')), squares: n.tone === 'bad' ? an.squares : [] }));
        marks = { arrows: an.arrows.filter(a => a.c === 'bad'), squares: an.squares };
      }
    }
    if (checkEnd()) { busy = false; renderAll(); renderEval(); return; }
    botTurn();
  }

  function botTurn() {
    busy = true; renderAll();
    const t0 = performance.now();
    setTimeout(() => {
      const fen = game.fen();
      const m = Coach.botMove(fen, settings.elo);
      const wait = Math.max(0, 450 - (performance.now() - t0));
      setTimeout(() => {
        const why = settings.coach ? Coach.botWhy(fen, m) : '';
        const mv = game.move(Engine.moveInfo(m));
        busy = false;
        marks = { arrows: [], squares: [] };
        if (!checkEnd() && settings.coach) {
          const th = Coach.threats(game.fen());
          const label = moveLabel(fen, mv);
          say('info', 'Son coup', 'Pourquoi il a joué ça : ' + why.charAt(0).toLowerCase() + why.slice(1), { mv: label });
          th.notes.forEach(n => say(n.tone, n.title, n.text, { mv: label }));
          lastThreat = th.notes.length;
          marks = { arrows: th.arrows, squares: th.squares };
        }
        renderAll(); renderChecklist(); renderEval();
      }, wait);
    }, 60);
  }

  function checkEnd() {
    if (!game.game_over()) return false;
    ended = true;
    let msg;
    if (game.in_checkmate()) msg = game.turn() === me ? "Échec et mat. Pas grave : regarde les notes rouges du prof, c'est là que la partie a basculé." : 'Échec et mat, bravo !';
    else if (game.in_stalemate()) msg = 'Pat : le camp au trait ne peut plus bouger mais n\'est pas en échec. Partie nulle.';
    else if (game.insufficient_material()) msg = 'Plus assez de matériel pour mater. Partie nulle.';
    else if (game.in_threefold_repetition()) msg = 'Même position répétée trois fois. Partie nulle.';
    else msg = 'Partie nulle.';
    say(game.in_checkmate() && game.turn() !== me ? 'good' : 'tip', 'Fin de partie', msg);
    result = game.in_checkmate() ? (game.turn() === me ? 'perdu' : 'gagné') : 'nulle';
    say('tip', 'Analyse prête', "L'analyse complète de la partie est en haut à droite (ou au-dessus du prof sur téléphone).");
    finishGame();
    renderChecklist();
    return true;
  }

  function undo() {
    if (busy || viewFen || train) return;
    if (pending) { retry(); return; }
    if (game.history().length === 0) return;
    game.undo();
    if (game.turn() !== me && game.history().length) game.undo();
    if (game.turn() !== me) { renderAll(); return; }
    ended = false; result = null; selected = null; marks = { arrows: [], squares: [] }; hintStep = 0;
    record = record.filter(r => r.ply <= game.history().length); $('report').classList.remove('on');
    say('tip', 'Coup annulé', 'On reprend. Prends le temps de vérifier échecs, captures et menaces.');
    renderAll(); renderChecklist(); renderEval();
  }

  function retry() {
    if (!pending) return;
    game.undo();
    stats.evitees++;
    pending = null; busy = false; marks = { arrows: [], squares: [] };
    say('good', 'Bonne décision', 'Cherche ce que l\'adversaire pourrait jouer après ton coup : ses échecs, ses captures, ses attaques sur tes pièces.');
    renderAll(); renderChecklist();
  }
  function anyway() {
    if (!pending) return;
    const p = pending;
    busy = true;
    commit(p.fenBefore, p.mv, p.an, p.label);
  }

  function hint() {
    if (train) { trainHint(); return; }
    if (busy || pending || viewFen || ended || game.turn() !== me) return;
    const h = Coach.hint(game.fen());
    if (hintStep === 0) {
      say('tip', 'Indice', h.text + ' (position sauvegardée dans « Mes indices » pour la retravailler)'); hintStep = 1;
      stats.indices = (stats.indices || 0) + 1;
      addToBank({ fen: game.fen(), best: h.san, played: '', label: 'coup ' + game.fen().split(' ')[5], cat: 'indice' });
    }
    else { say('tip', 'Indice', `Le coup que je jouerais : ${h.san}.`); marks = { arrows: [{ a: [h.from, h.to], c: 'hint' }], squares: [] }; hintStep = 2; renderBoard(); }
    snapshot();
  }

  function review(i) {
    const n = feed[i];
    if (!n || !n.fen) return;
    viewFen = n.fen; selected = null;
    marks = { arrows: n.arrows || [], squares: n.squares || [] };
    $('reviewText').textContent = n.mv ? `Position au coup ${n.mv}.` : 'Position passée.';
    renderBoard(); setStatus();
    if (innerWidth < 860) $('board').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function back() { viewFen = null; marks = { arrows: [], squares: [] }; renderBoard(); setStatus(); }


  // ---------- Analyse de fin de partie ----------
  const CATS = {
    prise: { label: 'Pièce laissée en prise', fix: "Avant de lâcher une pièce, regarde sa case d'arrivée : combien de pièces adverses l'attaquent, combien des tiennes la défendent ? Si c'est plus d'attaquants, ou si un attaquant vaut moins qu'elle, ne la mets pas là.", drill: 'À chaque coup de ta prochaine partie, dis-toi à voix basse : « qui attaque cette case, qui la défend ? »' },
    echange_perdant: { label: 'Échange mal calculé', fix: "Compte la valeur avant d'échanger : pion 1, cavalier et fou 3, tour 5, dame 9. N'échange pas une pièce contre une plus petite sans raison.", drill: 'Avant chaque capture, fais le compte de tout l’échange, jusqu’à la dernière prise.' },
    fourchette_subie: { label: 'Fourchette subie', fix: "Repère les cases d'où une pièce adverse (surtout un cavalier) attaquerait deux de tes pièces à la fois, en particulier roi + dame ou roi + tour.", drill: 'Puzzles chess.com, thème « Fourchette » : 10 par jour pendant une semaine.' },
    mat_subi: { label: 'Mat ou attaque de mat pas vu', fix: 'Après chaque coup adverse, regarde tous ses échecs possibles, même ceux qui sacrifient une pièce, et les cases autour de ton roi.', drill: 'Puzzles chess.com, thèmes « Mat en 1 » et « Mat en 2 ».' },
    echec_subi: { label: 'Échec adverse pas anticipé', fix: 'Avant de jouer, liste les échecs que ton adversaire pourra donner après ton coup.', drill: 'Vérification anti-gaffe complète à chaque coup : échecs, captures, menaces.' },
    autre: { label: 'Coup qui perd du matériel', fix: "Avant de valider, imagine la meilleure réponse de l'adversaire, pas celle que tu espères.", drill: 'Joue en cadence lente (15+10 minimum) pour avoir le temps de vérifier.' },
    gain_rate: { label: 'Pièce gratuite pas prise', fix: 'Commence chaque réflexion par la liste de toutes tes captures. Une pièce adverse qui n’est pas défendue, c’est un cadeau.', drill: 'À chaque coup, compte tes captures possibles (le compteur « Avant de jouer » t’aide).' },
    tactique_ratee: { label: 'Tactique gagnante pas vue', fix: 'Cherche dans l’ordre : échecs, captures, menaces. Les tactiques se cachent souvent dans un échec ou une capture qui a l’air risquée.', drill: 'Puzzles chess.com : 15 minutes par jour, en prenant ton temps plutôt qu’en Puzzle Rush.' },
    menace_ignoree: { label: 'Menace signalée mais pas parée', fix: "Après chaque coup adverse, demande-toi : « qu'est-ce qu'il veut faire ? » avant de penser à ton propre plan.", drill: 'Désactive les commentaires du prof pour une partie et essaie de trouver toi-même les menaces.' }
  };
  const MISSED = { mat_rate: 'tactique_ratee', fourchette_ratee: 'tactique_ratee', echec_rate: 'tactique_ratee', echange_rate: 'tactique_ratee', gain_rate: 'gain_rate' };

  function finishGame() {
    const rep = buildReport();
    // historique
    const hist = load('prof-echecs-historique', []);
    hist.push({ d: new Date().toLocaleDateString('fr-FR'), elo: settings.elo, res: result, gaffes: stats.gaffes, erreurs: stats.erreurs, ratees: rep.missedCount, solid: rep.solidPct, n: record.length, cats: Object.fromEntries(rep.weak.map(w => [w.c, w.k])), indices: stats.indices || 0 });
    store('prof-echecs-historique', hist.slice(-30));
    // banque d'erreurs
    record.filter(r => r.loss >= 100).forEach(r => addToBank({ fen: r.fenBefore, best: r.bestSan, played: r.san, label: r.label, cat: (r.threatened && (r.cat === 'prise' || r.cat === 'echange_perdant')) ? 'menace_ignoree' : (r.cat || MISSED[r.missed] || 'autre') }));
    renderBankBtn();
    renderReport(buildReport());
  }

  function buildReport() {
    const n = record.length;
    const solid = record.filter(r => r.loss < 60);
    const top = record.filter(r => r.loss < 15);
    const bad = record.filter(r => r.loss >= 100);
    const counts = {};
    bad.forEach(r => {
      let c = r.cat || 'autre';
      if (r.threatened && (c === 'prise' || c === 'echange_perdant')) c = 'menace_ignoree';
      counts[c] = (counts[c] || 0) + 1;
      const m = MISSED[r.missed];
      if (m && m !== c) counts[m] = (counts[m] || 0) + 1;
    });
    const missedCount = bad.filter(r => MISSED[r.missed]).length;
    const tacticsFound = record.filter(r => /gagne|fourchette|mat/.test(r.good));
    // ouverture
    const mine = game.history({ verbose: true }).filter(m => m.color === me);
    const castleAt = mine.findIndex(m => m.flags.includes('k') || m.flags.includes('q'));
    const first10 = mine.slice(0, 10);
    const minorsHome = me === 'w' ? ['b1', 'g1', 'c1', 'f1'] : ['b8', 'g8', 'c8', 'f8'];
    const developed = minorsHome.filter(sq => first10.some(m => m.from === sq)).length;
    const earlyQueen = mine.slice(0, 5).filter(m => m.piece === 'q').length;
    const kingWalk = mine.slice(0, 12).some(m => m.piece === 'k' && !m.flags.includes('k') && !m.flags.includes('q')) && castleAt < 0;
    const phase = (a, b) => { const r = record.filter(x => { const mv = Math.ceil(x.ply / 2); return mv >= a && mv <= b; }); return r.length ? { pct: Math.round(100 * r.filter(x => x.loss < 60).length / r.length), n: r.length } : null; };
    const phases = [['Ouverture (coups 1 à 10)', phase(1, 10)], ['Milieu de partie (11 à 25)', phase(11, 25)], ['Fin de partie (26 et plus)', phase(26, 999)]].filter(p => p[1]);

    const goods = [];
    if (n) goods.push(`${solid.length} coups solides sur ${n} (${Math.round(100 * solid.length / n)} %), dont ${top.length} ${top.length > 1 ? 'meilleurs coups' : 'meilleur coup'}.`);
    if (tacticsFound.length) goods.push(`Tu as trouvé ${tacticsFound.length} coup(s) tactique(s) : ${tacticsFound.slice(0, 3).map(r => r.label).join(', ')}.`);
    if (castleAt >= 0 && castleAt < 10) goods.push(`Tu as roqué tôt (coup ${castleAt + 1}) : ton roi était à l'abri.`);
    if (developed >= 3 && mine.length >= 10) goods.push(`Bon développement : ${developed} pièces mineures sorties dans les 10 premiers coups.`);
    if (stats.evitees) goods.push(`Tu as repris ${stats.evitees} gaffe(s) quand le prof t'a arrêté : c'est le bon réflexe, il faut maintenant le faire sans lui.`);
    if (!bad.length && n >= 10) goods.push('Aucune erreur grave de toute la partie. Excellent !');
    if (stats.indices) goods.push(`Tu as demandé ${stats.indices} indice(s) : ces positions sont dans « Mes indices », à refaire sans aide dans le mode Travailler.`);

    const weak = [];
    Object.entries(counts).sort((a, b) => b[1] - a[1]).forEach(([c, k]) => weak.push({ c, k, ex: bad.filter(r => (r.cat === c) || (MISSED[r.missed] === c) || (c === 'menace_ignoree' && r.threatened && (r.cat === 'prise' || r.cat === 'echange_perdant'))).slice(0, 3) }));
    const opening = [];
    if (mine.length >= 12 && castleAt < 0) opening.push("Tu n'as pas roqué dans les 12 premiers coups : ton roi est resté au centre, là où les colonnes s'ouvrent.");
    else if (castleAt >= 10) opening.push(`Roque tardif (coup ${castleAt + 1}). Essaie de roquer avant le 10e coup.`);
    if (mine.length >= 10 && developed < 3) opening.push(`Seulement ${developed} pièce(s) mineure(s) développée(s) en 10 coups. Sors cavaliers et fous avant de lancer une attaque.`);
    if (earlyQueen >= 2) opening.push(`Ta dame a bougé ${earlyQueen} fois dans les 5 premiers coups : elle se fait chasser et tu perds du temps.`);
    if (kingWalk) opening.push('Ton roi a bougé sans roquer : tu perds le droit de roquer.');

    const prios = weak.slice(0, 2).map(w => ({ title: CATS[w.c].label, fix: CATS[w.c].fix, drill: CATS[w.c].drill }));
    if (prios.length < 3 && opening.length) prios.push({ title: 'Ouverture', fix: 'Trois règles : un ou deux pions au centre, cavaliers et fous dehors, roque avant le coup 10. Pas de dame trop tôt.', drill: 'Choisis une seule ouverture avec les Blancs (par ex. 1.e4 puis Cf3, Fc4, roque) et joue-la à chaque partie.' });
    if (!prios.length) prios.push({ title: 'Monter de niveau', fix: 'Ta partie était propre. Augmente le niveau de 100 points pour que l’adversaire te pose plus de problèmes.', drill: 'Continue la vérification échecs, captures, menaces à chaque coup.' });
    const key = bad.slice().sort((a, b) => b.loss - a.loss).slice(0, 3);
    return { n, solidPct: n ? Math.round(100 * solid.length / n) : 0, goods, weak, opening, prios, phases, key, missedCount };
  }

  function renderReport(r) {
    const head = { 'gagné': 'Victoire !', perdu: 'Défaite', nulle: 'Partie nulle', abandon: 'Abandon' }[result] || 'Fin de partie';
    const hist = load('prof-echecs-historique', []).slice(-8);
    const maxG = Math.max(1, ...hist.map(h => h.gaffes + h.erreurs));
    $('report').innerHTML = `<h2>Analyse de la partie : ${esc(head)}</h2>
      <p class="big">${r.solidPct} % de coups solides</p>
      ${r.phases.map(([t, p]) => `<div class="bar"><span>${esc(t)}</span><i><b style="width:${p.pct}%"></b></i><em>${p.pct} %</em></div>`).join('')}
      <h3>Ce qui était bien</h3><ul>${(r.goods.length ? r.goods : ['Tu as tenu la partie jusqu’au bout, on va construire à partir de là.']).map(g => `<li>${esc(g)}</li>`).join('')}</ul>
      <h3>Ce qui n'allait pas</h3>${r.weak.length || r.opening.length ? `<ul>${r.weak.map(w => `<li><strong>${esc(CATS[w.c].label)}</strong> × ${w.k}${w.ex.length ? ` (${w.ex.map(x => esc(x.label)).join(', ')})` : ''}</li>`).join('')}${r.opening.map(o => `<li>${esc(o)}</li>`).join('')}</ul>` : '<p>Rien de grave à signaler.</p>'}
      ${r.key.length ? `<h3>Les moments clés</h3>${r.key.map(k => `<div class="key"><p><strong>${esc(k.label)}</strong> : ${esc(k.bad || '')} Il fallait ${esc(k.bestSan)}.</p><button class="b sm" data-fen="${esc(k.fenBefore)}" data-lab="${esc(k.label)}" data-k="${record.indexOf(k)}">Voir la position</button></div>`).join('')}` : ''}
      <h3>Comment t'améliorer</h3><ol>${r.prios.map(p => `<li><strong>${esc(p.title)}</strong>. ${esc(p.fix)}<br><span class="drill">Exercice : ${esc(p.drill.charAt(0).toLowerCase() + p.drill.slice(1))}</span></li>`).join('')}</ol>
      <p class="goal">Objectif pour la prochaine partie : ${esc(r.prios[0].title === 'Monter de niveau' ? 'garder zéro gaffe à ' + (settings.elo + 100) : 'zéro « ' + r.prios[0].title.toLowerCase() + ' »')}.</p>
      ${hist.length > 1 ? `<h3>Ta progression (dernières parties)</h3><div class="trend">${hist.map(h => `<div title="${esc(h.d)}"><i style="height:${Math.round(100 * (h.gaffes + h.erreurs) / maxG)}%"></i><span>${h.gaffes + h.erreurs}</span></div>`).join('')}</div><p class="small">Nombre de gaffes et erreurs par partie, la plus récente à droite. Le but : que les barres baissent.</p>` : ''}
      <div class="row"><button class="b main" id="trainBtn2">Travailler mes points faibles</button><button class="b" id="newBtn2">Nouvelle partie</button></div>`;
    $('report').classList.add('on');
    if (innerWidth < 860) $('report').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function resign() {
    if (ended || train || busy || pending || !record.length) return;
    ended = true; result = 'abandon';
    say('tip', 'Abandon', "Partie abandonnée. Voici l'analyse.");
    finishGame(); renderAll(); renderChecklist();
  }

  // ---------- Mode « Travailler mes points faibles » ----------
  const THEMES = {
    gain: { label: 'Pièce gratuite', ask: 'Une pièce adverse est mal défendue. Trouve-la et prends-la.' },
    fourchette: { label: 'Fourchette', ask: 'Tu peux attaquer deux cibles à la fois. Trouve le coup.' },
    mat: { label: 'Mat', ask: 'Il y a un mat en 1 ou 2 coups. Commence par regarder les échecs.' },
    defense: { label: 'Défense', ask: 'Une de tes pièces est en danger. Trouve un coup qui ne perd rien.' },
    menace: { label: 'Voir la menace', ask: "L'adversaire prépare quelque chose. Trouve sa menace, puis le coup qui la pare." },
    erreurs: { label: 'Mes erreurs', ask: '' },
    indices: { label: 'Mes indices', ask: '' }
  };
  // quel thème travailler pour chaque type d'erreur
  const CAT2THEME = { prise: 'defense', echange_perdant: 'defense', menace_ignoree: 'menace', echec_subi: 'menace', autre: 'defense', fourchette_subie: 'menace', mat_subi: 'menace', gain_rate: 'gain', tactique_ratee: 'fourchette', indice: 'indices' };

  function bankItems() { return load('prof-echecs-erreurs', []); }
  function themeStats() { return load('prof-echecs-themes', {}); }

  // Profil : erreurs des 10 dernières parties + positions en attente
  function weakProfile() {
    const hist = load('prof-echecs-historique', []).slice(-10);
    const score = {};
    hist.forEach(h => Object.entries(h.cats || {}).forEach(([c, k]) => { const t = CAT2THEME[c] || 'defense'; if (t !== 'indices') score[t] = (score[t] || 0) + k; }));
    bankItems().forEach(b => { const t = CAT2THEME[b.cat] || 'defense'; if (t !== 'indices') score[t] = (score[t] || 0) + 0.5; });
    const ts = themeStats();
    Object.entries(ts).forEach(([t, v]) => { if (v.n >= 3 && v.ok / v.n < 0.5) score[t] = (score[t] || 0) + 1; });
    return Object.entries(score).sort((a, b) => b[1] - a[1]);
  }

  function renderWork() {
    const prof = weakProfile(), ts = themeStats(), bank = bankItems();
    const nErr = bank.filter(b => b.cat !== 'indice').length, nInd = bank.filter(b => b.cat === 'indice').length;
    const games = load('prof-echecs-historique', []).length;
    const max = Math.max(1, ...prof.map(p => p[1]));
    $('workProfile').innerHTML = prof.length
      ? prof.slice(0, 4).map(([t, v]) => `<div class="bar"><span>${esc(THEMES[t].label)}</span><i><b style="width:${Math.round(100 * v / max)}%;background:var(--bad)"></b></i><em>${Math.round(v)}</em></div>`).join('') + `<p class="small">D'après tes ${Math.min(games, 10)} dernière(s) partie(s) et tes positions à revoir. Plus la barre est longue, plus c'est à travailler.</p>`
      : `<p class="small">Pas encore assez de parties analysées. Joue une partie en mode « Jouer avec le prof » : je repérerai tes points faibles. En attendant, une séance mélange tous les thèmes.</p>`;
    $('workThemes').innerHTML = ['gain', 'fourchette', 'mat', 'defense', 'menace'].map(t => {
      const v = ts[t]; return `<button class="b theme" data-t="${t}">${esc(THEMES[t].label)}${v && v.n ? ` <span>${Math.round(100 * v.ok / v.n)} %</span>` : ''}</button>`;
    }).join('') + `<button class="b theme" data-t="erreurs" ${nErr ? '' : 'disabled'}>Mes erreurs <span>${nErr}</span></button><button class="b theme" data-t="indices" ${nInd ? '' : 'disabled'}>Mes indices <span>${nInd}</span></button>`;
  }

  function setMode(m) {
    if (m !== 'play' && (busy || pending)) return;
    document.body.classList.toggle('work', m === 'work');
    document.body.classList.toggle('lesson', m === 'lesson');
    $('tabPlay').setAttribute('aria-selected', m === 'play'); $('tabWork').setAttribute('aria-selected', m === 'work'); $('tabLesson').setAttribute('aria-selected', m === 'lesson');
    if (m !== 'lesson') lesson = null;
    if (m === 'lesson') { train = null; viewFen = null; selected = null; renderLessonList(); if (!lesson) openLesson(nextLessonIndex()); return; }
    if (m === 'work') { viewFen = null; selected = null; renderWork(); if (!train) { $('trainText').textContent = 'Choisis « Séance ciblée » ou un thème ci-dessous.'; $('trainNext').style.display = 'none'; } }
    else if (m === 'play') { train = null; marks = { arrows: [], squares: [] }; selected = null; }
    renderAll(); renderChecklist();
  }

  // ---------- Leçons ----------
  const lessonsDone = () => load('prof-echecs-lecons', {});
  function nextLessonIndex() { const d = lessonsDone(); const i = LESSONS.findIndex(l => !d[l.id]); return i < 0 ? 0 : i; }
  function renderLessonList() {
    const d = lessonsDone();
    $('lessonList').innerHTML = LESSONS.map((l, i) => `<button class="lesson-item${lesson && lesson.i === i ? ' cur' : ''}" data-i="${i}"><span class="num">${d[l.id] ? '✓' : i + 1}</span>${esc(l.title)}</button>`).join('');
    $('lessonDone').textContent = `${Object.keys(d).filter(k => LESSONS.some(l => l.id === k)).length} leçon(s) terminée(s) sur ${LESSONS.length}`;
  }
  function openLesson(i) { lesson = { i, step: 0 }; showStep(); renderLessonList(); if (innerWidth < 860) $('board').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  function lastFen(L, k) { for (let j = k; j >= 0; j--) if (L.steps[j].fen) return L.steps[j].fen; return new Chess().fen(); }
  function showStep() {
    const L = LESSONS[lesson.i], st = L.steps[lesson.step];
    lesson.fen = lastFen(L, lesson.step);
    lesson.g = new Chess(lesson.fen); lesson.side = lesson.g.turn();
    lesson.task = st.task || null; lesson.quiz = st.quiz || null; lesson.done = !lesson.task && !lesson.quiz; lesson.tries = 0;
    selected = null;
    marks = { arrows: (st.arrows || []).map(a => ({ a: [idx(a[0]), idx(a[1])], c: a[2] || 'hint' })), squares: [] };
    $('lessonTitle').textContent = L.title;
    $('lessonStep').textContent = `Étape ${lesson.step + 1} sur ${L.steps.length}`;
    $('lessonText').innerHTML = st.text;
    let q = '';
    if (st.task) q = `<p class="ask"><b>À toi :</b> ${esc(st.task.prompt)}</p>`;
    if (st.quiz) q = `<p class="ask"><b>Question :</b> ${esc(st.quiz.q)}</p><div class="choices">${st.quiz.choices.map((c, k) => `<button class="b choice" data-k="${k}">${esc(c)}</button>`).join('')}</div>`;
    $('lessonTask').innerHTML = q;
    $('lessonFb').textContent = ''; $('lessonFb').className = 'fb';
    $('lessonPrev').disabled = lesson.step === 0;
    updateNext();
    renderBoard(); setStatus();
  }
  function updateNext() {
    const L = LESSONS[lesson.i], last = lesson.step === L.steps.length - 1;
    $('lessonNext').textContent = last ? 'Terminer la leçon' : (lesson.done ? 'Suivant' : 'Passer');
    $('lessonNext').classList.toggle('main', lesson.done);
  }
  function feedback(ok, txt) { $('lessonFb').textContent = txt; $('lessonFb').className = 'fb ' + (ok ? 'ok' : 'no'); }
  function lessonMove(from, to, promotion) {
    if (!lesson.task || lesson.done) return false;
    const fen = lesson.g.fen();
    const mv = lesson.g.move({ from, to, promotion: promotion || 'q' });
    if (!mv) return false;
    selected = null;
    const a = lesson.task.accept, san = fr(mv.san).replace(/[+#]/g, '');
    let ok = false, why = '';
    if (a === 'any') ok = true;
    else if (a === 'mate') ok = lesson.g.in_checkmate();
    else if (a === 'check') ok = lesson.g.in_check();
    else if (typeof a === 'string' && a.startsWith('piece:')) ok = mv.piece === a.slice(6);
    else if (a === 'best') { const an = Coach.analyzeMove(fen, mv.from + mv.to + (mv.promotion || ''), 3); ok = an.loss < 80; why = (an.notes.find(n => n.tone === 'bad') || {}).text || ''; }
    else ok = a.includes(san);
    renderBoard();
    if (ok) {
      lesson.done = true;
      feedback(true, `Bravo, ${fr(mv.san)} ! ` + (a === 'mate' ? "C'est mat." : ''));
      updateNext();
    } else {
      lesson.tries++;
      setTimeout(() => { lesson.g.undo(); renderBoard(); }, 700);
      let help = why || 'Ce n’est pas ce qui est demandé.';
      if (lesson.tries >= 2 && Array.isArray(a)) help += ` Réponse possible : ${a[0]}.`;
      else if (lesson.tries >= 2 && (a === 'best' || a === 'mate')) { const h = Coach.hint(fen); help += ` Réponse possible : ${h.san}.`; marks = { arrows: [{ a: [h.from, h.to], c: 'good' }], squares: [] }; }
      feedback(false, `${fr(mv.san)} : pas tout à fait. ${help} Réessaie.`);
    }
    return true;
  }
  function lessonChoice(k) {
    const qz = LESSONS[lesson.i].steps[lesson.step].quiz;
    if (!qz || lesson.done) return;
    if (k === qz.answer) { lesson.done = true; feedback(true, 'Exact ! ' + qz.why); updateNext(); document.querySelectorAll('.choice')[k].classList.add('main'); }
    else feedback(false, 'Non, réfléchis encore. Indice : relis le texte au-dessus.');
  }
  function lessonNav(d) {
    const L = LESSONS[lesson.i];
    if (d > 0 && lesson.step === L.steps.length - 1) {
      const done = lessonsDone(); done[L.id] = Date.now(); store('prof-echecs-lecons', done);
      renderLessonList();
      const nx = nextLessonIndex();
      $('lessonText').innerHTML = `<b>Leçon terminée !</b> ` + (lessonsDone()[LESSONS[nx].id] ? 'Tu as fait toutes les leçons. Passe à « Travailler mes points faibles » pour t’entraîner.' : `Prochaine leçon : « ${esc(LESSONS[nx].title)} ».`);
      $('lessonTask').innerHTML = `<div class="choices"><button class="b main" id="lessonGo" data-i="${nx}">${lessonsDone()[LESSONS[nx].id] ? 'Revoir la première leçon' : 'Commencer la leçon suivante'}</button></div>`;
      $('lessonFb').textContent = ''; $('lessonNext').style.display = 'none'; $('lessonPrev').disabled = true;
      return;
    }
    lesson.step = Math.max(0, Math.min(L.steps.length - 1, lesson.step + d));
    $('lessonNext').style.display = '';
    showStep();
  }

  // Compose une séance : positions perso dues + exercices générés sur les thèmes faibles
  function startSession(kind) {
    const bank = bankItems().slice().sort((a, b) => a.solved - b.solved || a.d - b.d);
    let items = [];
    if (kind === 'erreurs') items = bank.filter(b => b.cat !== 'indice').slice(0, 10).map(pz => ({ src: 'bank', pz }));
    else if (kind === 'indices') items = bank.filter(b => b.cat === 'indice').slice(0, 10).map(pz => ({ src: 'bank', pz }));
    else if (THEMES[kind]) items = Array.from({ length: 6 }, () => ({ src: 'gen', theme: kind }));
    else {
      items = bank.slice(0, 4).map(pz => ({ src: 'bank', pz }));
      const prof = weakProfile().map(p => p[0]);
      const order = prof.length ? prof : ['gain', 'defense', 'fourchette', 'mat', 'menace'];
      const weights = [3, 2, 1, 1, 1];
      order.forEach((t, i) => { for (let k = 0; k < (weights[i] || 1) && items.length < 10; k++) items.push({ src: 'gen', theme: t }); });
      ['gain', 'defense', 'mat', 'fourchette'].forEach(t => { if (items.length < 10) items.push({ src: 'gen', theme: t }); });
      // mélange léger pour ne pas enchaîner le même thème
      items = items.slice(0, Math.min(4, items.length)).concat(items.slice(4).sort(() => Math.random() - 0.5));
    }
    if (!items.length) return;
    train = { items, i: 0, ok: 0, kind, results: {} };
    pregen = {};
    loadPuzzle();
    if (innerWidth < 860) $('board').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // génération en tâche de fond, par petits pas pour ne pas bloquer l'écran
  let pregen = {}, genJob = 0;
  function generate(theme, cb) {
    if (pregen[theme] && pregen[theme].length) { cb(pregen[theme].shift()); return; }
    const step = Coach.makeGen(theme), job = ++genJob, t0 = Date.now();
    const tick = () => {
      if (job !== genJob && cb !== null) { /* une nouvelle demande a pris la main */ }
      const end = performance.now() + 25;
      let r = null;
      while (!r && performance.now() < end) r = step();
      if (r) cb(r);
      else if (Date.now() - t0 > 25000 && theme !== 'gain') generate('gain', cb);
      else setTimeout(tick, 0);
    };
    tick();
  }
  function pregenerateNext() {
    const nx = train && train.items[train.i + 1];
    if (!nx || nx.src !== 'gen' || (pregen[nx.theme] && pregen[nx.theme].length)) return;
    const step = Coach.makeGen(nx.theme);
    const tick = () => { if (!train) return; const end = performance.now() + 12; let r = null; while (!r && performance.now() < end) r = step(); if (r) (pregen[nx.theme] = pregen[nx.theme] || []).push(r); else setTimeout(tick, 30); };
    setTimeout(tick, 400);
  }

  function loadPuzzle() {
    const it = train.items[train.i];
    marks = { arrows: [], squares: [] }; selected = null;
    $('trainNext').style.display = 'none';
    $('trainCount').textContent = `Exercice ${train.i + 1} sur ${train.items.length}`;
    if (it.src === 'bank') { showPuzzle({ fen: it.pz.fen, theme: CAT2THEME[it.pz.cat] || 'defense', bank: it.pz }); return; }
    train.g = null; train.done = true;
    $('trainText').textContent = `Je prépare un exercice « ${THEMES[it.theme].label} »…`;
    renderBoard();
    generate(it.theme, r => { if (train && train.items[train.i] === it) showPuzzle({ fen: r.fen, theme: r.theme }); });
  }
  function showPuzzle(pz) {
    train.pz = pz;
    train.g = new Chess(pz.fen); train.side = train.g.turn(); train.tries = 0; train.done = false; train.hint = 0;
    const col = train.side === 'w' ? 'Blancs' : 'Noirs';
    let txt;
    if (pz.bank && pz.bank.cat === 'indice') txt = `Position où tu avais demandé un indice (${pz.bank.label}). Trouve le bon coup sans aide. Tu joues les ${col}.`;
    else if (pz.bank) txt = `Position tirée de ta partie (${pz.bank.label}). Tu avais joué ${pz.bank.played} (${(CATS[pz.bank.cat] || CATS.autre).label.toLowerCase()}). Trouve mieux. Tu joues les ${col}.`;
    else txt = `${THEMES[pz.theme].label}. ${THEMES[pz.theme].ask} Tu joues les ${col}.`;
    $('trainText').textContent = txt;
    renderBoard(); setStatus();
    pregenerateNext();
  }
  function trainMove(from, to, promotion) {
    if (!train.g || train.done) return false;
    const fen = train.g.fen();
    const mv = train.g.move({ from, to, promotion: promotion || 'q' });
    if (!mv) return false;
    selected = null; renderBoard();
    setTimeout(() => {
      const an = Coach.analyzeMove(fen, mv.from + mv.to + (mv.promotion || ''), 3);
      const pz = train.pz, limit = pz.theme === 'defense' || pz.theme === 'menace' ? 80 : 50;
      if (an.loss < limit) {
        train.done = true;
        const first = train.tries === 0;
        if (first) train.ok++;
        const why = (an.notes.find(n => n.tone === 'good') || {}).text || '';
        $('trainText').textContent = `Bravo, ${fr(mv.san)} est juste ! ${why}`;
        recordResult(pz, first);
        $('trainNext').style.display = '';
      } else {
        train.tries++;
        train.g.undo();
        const badTxt = (an.notes.find(n => n.tone === 'bad') || {}).text || 'Ce coup ne règle pas le problème.';
        if (train.tries >= 2) {
          train.done = true;
          const sc = Coach.hint(fen);
          marks = { arrows: [{ a: [sc.from, sc.to], c: 'good' }], squares: [] };
          $('trainText').textContent = `Pas encore. ${badTxt} La solution était ${sc.san}.` + (pz.bank ? ' Cette position reviendra plus tard.' : ' Je la garde dans « Mes erreurs » pour la revoir.');
          if (!pz.bank) addToBank({ fen, best: sc.san, played: fr(mv.san), label: 'exercice ' + THEMES[pz.theme].label.toLowerCase(), cat: Object.keys(CAT2THEME).find(c => CAT2THEME[c] === pz.theme) || 'autre' });
          recordResult(pz, false); renderWork();
          $('trainNext').style.display = '';
        } else $('trainText').textContent = `Pas tout à fait (${fr(mv.san)}). ${badTxt} Essaie encore.`;
      }
      renderBoard(); setStatus();
    }, 30);
    return true;
  }
  function recordResult(pz, ok) {
    const ts = themeStats(); const t = pz.theme;
    ts[t] = ts[t] || { ok: 0, n: 0 }; ts[t].n++; if (ok) ts[t].ok++;
    store('prof-echecs-themes', ts);
    const r = train.results[t] = train.results[t] || { ok: 0, n: 0 }; r.n++; if (ok) r.ok++;
    if (pz.bank) bump(pz.bank.fen, ok ? 1 : 0);
  }
  function addToBank(item) {
    const bank = bankItems();
    if (bank.some(b => b.fen === item.fen)) return;
    bank.push(Object.assign({ solved: 0, d: Date.now() }, item));
    store('prof-echecs-erreurs', bank.slice(-100));
  }
  function bump(fen, inc) {
    let bank = bankItems();
    bank = bank.map(b => b.fen === fen ? Object.assign(b, { solved: b.solved + inc, d: Date.now() }) : b).filter(b => b.solved < 2);
    store('prof-echecs-erreurs', bank);
  }
  function trainHint() {
    if (!train || !train.g || train.done) return;
    const h = Coach.hint(train.g.fen());
    if (!train.hint) { $('trainText').textContent = h.text; train.hint = 1; }
    else { marks = { arrows: [{ a: [h.from, h.to], c: 'hint' }], squares: [] }; renderBoard(); }
  }
  function nextPuzzle() {
    if (!train) return;
    train.i++;
    if (train.i >= train.items.length) {
      const res = Object.entries(train.results).map(([t, r]) => `${THEMES[t].label} ${r.ok}/${r.n}`).join(', ');
      $('trainText').textContent = `Séance finie : ${train.ok} sur ${train.items.length} trouvés du premier coup (${res}). Une position perso réussie deux fois du premier coup sort de ta liste.`;
      $('trainCount').textContent = 'Séance terminée';
      $('trainNext').style.display = 'none'; train.done = true; renderWork(); return;
    }
    loadPuzzle();
  }
  function renderBankBtn() { if (document.body.classList.contains('work')) renderWork(); }
  function startTraining() { setMode('work'); startSession('erreurs'); }

  // ---------- Saisie : clic ou glisser ----------
  let drag = null;
  $('squares').addEventListener('pointerdown', e => {
    const el = e.target.closest('.sq'); if (!el) return;
    const sq = el.dataset.sq;
    if (viewFen) return;
    const g = cur(), mine = side();
    const p = g.get(sq);
    const castleTap = selected && p && p.color === mine && p.type === 'r' && (g.get(selected) || {}).type === 'k';
    if (selected && selected !== sq && (!(p && p.color === mine) || castleTap)) {
      attempt(selected, sq); return;
    }
    const can = lesson ? !!lesson.task && !lesson.done : train ? !train.done : (!busy && !pending && !ended);
    if (p && p.color === mine && g.turn() === mine && can) {
      const wasSel = selected === sq;
      selected = sq; renderBoard();
      document.querySelectorAll('.drag').forEach(g => g.remove());
      try { $('squares').setPointerCapture(e.pointerId); } catch (err) {}
      drag = { from: sq, p, ghost: null, wasSel, moved: false, x: e.clientX, y: e.clientY };
      e.preventDefault();
    } else { selected = null; renderBoard(); }
  });
  $('squares').addEventListener('pointermove', e => {
    if (!drag) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) return;
    if (!drag.ghost) {
      const src = $('squares').querySelector(`[data-sq="${drag.from}"] .pc`);
      const g = document.createElement('span');
      g.className = 'pc drag ' + drag.p.color; g.textContent = GLYPH[drag.p.type] + '\uFE0E';
      if (src) { g.style.fontSize = getComputedStyle(src).fontSize; src.style.opacity = '0.3'; }
      document.body.appendChild(g); drag.ghost = g;
    }
    drag.moved = true;
    drag.ghost.style.left = e.clientX + 'px'; drag.ghost.style.top = e.clientY + 'px';
  });
  const endDrag = e => {
    if (!drag) return;
    const d = drag; drag = null;
    document.querySelectorAll('.drag').forEach(g => g.remove());
    if (e.type === 'pointercancel') { renderBoard(); return; }
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const t = el && el.closest && el.closest('.sq');
    if (t && t.dataset.sq !== d.from) { if (!attempt(d.from, t.dataset.sq)) renderBoard(); }
    else { if (d.wasSel && !d.moved) selected = null; renderBoard(); }
  };
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) $('squares').addEventListener(t, endDrag);

  function attempt(from, to) {
    // Roque aussi en touchant le roi puis la tour (comme sur chess.com)
    const g = cur();
    const pf = g.get(from), pt = g.get(to);
    if (pf && pt && pf.type === 'k' && pt.type === 'r' && pf.color === pt.color) to = (to[0] > from[0] ? 'g' : 'c') + from[1];
    const ms = g.moves({ square: from, verbose: true }).filter(m => m.to === to);
    if (!ms.length) { selected = null; renderBoard(); return false; }
    if (ms[0].flags.includes('p')) { askPromo(from, to); return true; }
    return tryMove(from, to);
  }
  function askPromo(from, to) {
    const box = $('promoBtns');
    box.innerHTML = ['q', 'r', 'b', 'n'].map(t => `<button data-t="${t}" aria-label="${t}"><span class="pc ${side()}" style="font-size:46px">${GLYPH[t]}\uFE0E</span></button>`).join('');
    $('promo').classList.add('on');
    box.onclick = e => { const b = e.target.closest('button'); if (!b) return; $('promo').classList.remove('on'); tryMove(from, to, b.dataset.t); };
  }

  // ---------- Contrôles ----------
  const openSheet = id => { $(id).classList.add('on'); };
  const closeSheet = id => { $(id).classList.remove('on'); };
  $('newBtn').onclick = () => { if (!busy) openSheet('newSheet'); };
  $('startBtn').onclick = () => { closeSheet('newSheet'); newGame(); };
  $('closeSheet').onclick = () => closeSheet('newSheet');
  $('newSheet').addEventListener('click', e => { if (e.target.id === 'newSheet') closeSheet('newSheet'); });
  $('trainStop').onclick = () => { train = null; marks = { arrows: [], squares: [] }; renderWork(); renderAll(); };
  // Guide de premier lancement
  const GUIDE = [
    ['Bienvenue !', "Cette appli t'aide à progresser aux échecs avec un prof qui t'explique tout en français. Elle a trois parties, accessibles en bas de l'écran sur téléphone."],
    ['Jouer', "Tu joues contre un adversaire au niveau réglable. Pour bouger une pièce : touche-la, puis touche sa case d'arrivée (ou fais-la glisser). Après chaque coup, le prof te dit, juste sous l'échiquier, pourquoi c'était bon ou mauvais. S'il voit une gaffe, il t'arrête avant que l'adversaire réponde. À la fin, tu reçois une analyse complète."],
    ["S'entraîner", "Tes erreurs et les positions où tu as demandé un indice sont gardées. Ici, tu les refais, avec des exercices sur tes points faibles : pièces en prise, fourchettes, mats, menaces…"],
    ['Leçons', 'Des cours courts pour les bases : la notation (dxc6, Cf3…), les priorités à chaque coup, l’ouverture, les erreurs à éviter, les tactiques. Tu peux revoir ce guide avec le bouton « ? » en haut.']
  ];
  let gi = 0;
  function showGuide(i) {
    gi = i; const [t, x] = GUIDE[i];
    $('guideStep').textContent = `${i + 1} / ${GUIDE.length}`; $('guideTitle').textContent = t; $('guideText').textContent = x;
    $('guideNext').textContent = i === GUIDE.length - 1 ? "C'est parti" : 'Suivant';
    openSheet('guide');
  }
  $('guideNext').onclick = () => { if (gi < GUIDE.length - 1) showGuide(gi + 1); else { closeSheet('guide'); store('prof-echecs-guide', 1); } };
  $('guideSkip').onclick = () => { closeSheet('guide'); store('prof-echecs-guide', 1); };
  $('helpBtn').onclick = () => showGuide(0);
  $('bubbleNotes').addEventListener('click', e => { const b = e.target.closest('button[data-i]'); if (b) review(+b.dataset.i); });
  $('undoBtn').onclick = undo;
  $('hintBtn').onclick = hint;
  $('retryBtn').onclick = retry;
  $('anywayBtn').onclick = anyway;
  $('backBtn').onclick = back;
  $('resignBtn').onclick = resign;
  $('tabPlay').onclick = () => setMode('play');
  $('tabWork').onclick = () => setMode('work');
  $('tabLesson').onclick = () => setMode('lesson');
  $('lessonList').addEventListener('click', e => { const b = e.target.closest('button[data-i]'); if (b) { $('lessonNext').style.display = ''; openLesson(+b.dataset.i); } });
  $('lessonPrev').onclick = () => lessonNav(-1);
  $('lessonNext').onclick = () => lessonNav(1);
  $('lessonTask').addEventListener('click', e => { const c = e.target.closest('.choice'); if (c) lessonChoice(+c.dataset.k); const g = e.target.closest('#lessonGo'); if (g) { $('lessonNext').style.display = ''; openLesson(+g.dataset.i); } });
  $('sessionBtn').onclick = () => startSession('mix');
  $('workThemes').addEventListener('click', e => { const b = e.target.closest('button[data-t]'); if (b && !b.disabled) startSession(b.dataset.t); });
  $('trainNext').onclick = nextPuzzle;
  $('report').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'trainBtn2') { setMode('work'); startSession('mix'); }
    else if (b.id === 'newBtn2') newGame();
    else if (b.dataset.fen) { const k = record[+b.dataset.k]; viewFen = b.dataset.fen; marks = { arrows: (k && k.arrows || []).filter(a => a.c === 'good'), squares: [] }; $('reviewText').textContent = `Position avant ${b.dataset.lab}. La flèche verte montre le bon coup.`; renderBoard(); setStatus(); $('board').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  });
  $('feed').addEventListener('click', e => { const b = e.target.closest('button[data-i]'); if (b) review(+b.dataset.i); });
  $('elo').oninput = () => { settings.elo = +$('elo').value; $('eloOut').textContent = '≈' + settings.elo; saveSettings(); snapshot(); };
  addEventListener('keydown', e => { if (e.key === 'Escape') { closeSheet('newSheet'); closeSheet('guide'); } });
  $('color').onchange = () => { settings.color = $('color').value; saveSettings(); snapshot(); };
  $('optCoach').onchange = () => { settings.coach = $('optCoach').checked; saveSettings(); snapshot(); };
  $('optWarn').onchange = () => { settings.warn = $('optWarn').checked; saveSettings(); snapshot(); };
  $('optEval').onchange = () => { settings.evalbar = $('optEval').checked; saveSettings(); renderEval(); snapshot(); };

  function syncControls() {
    $('elo').value = settings.elo; $('eloOut').textContent = '≈' + settings.elo;
    $('color').value = settings.color; $('optCoach').checked = settings.coach;
    $('optWarn').checked = settings.warn; $('optEval').checked = settings.evalbar;
  }

  // ---------- Sauvegarde lors d'une mise à jour de la page ----------
  // État de la partie : gardé à chaque coup sur le téléphone, pour la retrouver si Android ferme l'appli en arrière-plan
  function gameState() {
    let pgn = game.pgn();
    if (pending) { const g = new Chess(); g.load_pgn(pgn); g.undo(); pgn = g.pgn(); } // coup pas encore confirmé
    return { pgn, me, settings, feed: feed.slice(-150), stats, ended, record, result };
  }
  function snapshot() {
    try { window.claude?.hot?.snapshot(gameState); } catch (e) {}
    store('prof-echecs-partie', gameState());
  }
  for (const ev of ['pagehide', 'visibilitychange']) addEventListener(ev, () => { if (ev === 'pagehide' || document.visibilityState === 'hidden') snapshot(); });
  function start(d) {
    syncControls(); renderBankBtn();
    if (!(d && d.pgn !== undefined && d.me)) d = load('prof-echecs-partie', null);
    if (d && d.pgn !== undefined && d.me) {
      game = new Chess();
      if (d.pgn) game.load_pgn(d.pgn);
      me = d.me; Object.assign(settings, d.settings || {}); feed = d.feed || []; stats = d.stats || stats; ended = !!d.ended; record = d.record || []; result = d.result || null;
      if (ended && record.length) renderReport(buildReport());
      syncControls(); renderFeed(); renderAll(); renderChecklist(); renderEval();
      bubbleFrom = Math.max(0, feed.length - 2);
      if (game.history().length && !ended) { bubbleFrom = feed.length; say('tip', 'Partie reprise', 'On reprend ta partie là où tu l’avais laissée.'); }
      if (!ended && game.turn() !== me) botTurn();
    } else newGame();
    if (!load('prof-echecs-guide', 0)) showGuide(0);
  }
  window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data ?? {});
}
