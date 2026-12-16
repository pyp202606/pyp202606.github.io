/* Daniel Pan — Disc Throw (v3, the original throwing game)
   SOLO: 30 seconds against the clock.
   DUEL: two players, one hoop — same position, same wind, same defender.
   Press & hold to charge, release to throw. Vanilla canvas, no dependencies.
   Shown alongside Frisbee Rally through the switcher in index.html. */
(function () {
  'use strict';

  var canvas = document.getElementById('throw-game');
  if (!canvas) return;

  var GAMES = window.FrisbeeGames;              // shared game switcher
  var active = GAMES ? GAMES.isActive('throw') : true;

  var W = 1300;
  var H = 520;
  var ctx = canvas.getContext('2d');

  var dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.scale(dpr, dpr);

  var INK = '#1c1a16';
  var CREAM = '#faf6ea';
  var RED = '#e0574a';
  var BLUE = '#3b82f6';
  var GREEN = '#7fae4c';
  var GOLD = '#d9a536';
  var MUTED = '#5a564c';
  var HIGHLIGHT = '#f3f6c4';

  var ROUND_MS = 30000;
  var CHARGE_MS = 620;
  var ROUNDS = 6;

  var state = 'idle';        // idle | playing | over
  var mode = 'solo';         // solo | duo
  var turn = 0;              // 0 = player one, 1 = player two
  var round = 1;
  var thrown = 0;

  function newPlayer() { return { score: 0, hits: 0, misses: 0, streak: 0, best: 0, mult: 1 }; }
  var pl = [newPlayer(), newPlayer()];

  var timeLeft = ROUND_MS;
  var best = Number(window.localStorage.getItem('dp-frisbee-best') || 0);

  var hoop = { x: 980, y: 250, r: 46, dir: 1, speed: 0.075, gold: false };
  var blk = { x: 632, y: 345, halfH: 55, dir: 1, speed: 0.09 };
  var disc = null;
  var effects = [];
  var particles = [];
  var charging = null;
  var shake = 0;
  var wind = 0;
  var windOn = false;
  var snap = null;
  var last = 0;
  var ticked = false;
  var hoverBtn = -1;

  function cur() { return pl[turn]; }

  function accent() { return mode === 'duo' && turn === 1 ? BLUE : RED; }

  /* ---------- pencil background strokes ---------- */
  var strokes = [];
  (function buildStrokes() {
    var palette = ['rgba(224,138,60,.22)', 'rgba(91,155,213,.20)', 'rgba(28,26,22,.08)'];
    for (var i = 0; i < 60; i++) {
      var x = Math.random() * W;
      var y = Math.random() * H;
      var a = (-0.5 + Math.random()) * 1.1;
      var len = 30 + Math.random() * 90;
      strokes.push({
        x: x, y: y,
        dx: Math.cos(a) * len,
        dy: Math.sin(a) * len,
        c: palette[i % palette.length],
        w: 1 + Math.random() * 2
      });
    }
  })();

  /* ---------- sound (synthesised, no files) ---------- */
  var ac = null;
  var muted = false;

  function ensureAudio() {
    if (!ac) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (AC) ac = new AC();
    }
    if (ac && ac.state === 'suspended') ac.resume();
  }

  function tone(freq, dur, type, gain, toFreq, delay) {
    if (!ac || muted) return;
    var t = ac.currentTime + (delay || 0);
    var o = ac.createOscillator();
    var g = ac.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t);
    if (toFreq) o.frequency.exponentialRampToValueAtTime(Math.max(40, toFreq), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain || 0.07, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(ac.destination);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  function sfxThrow() { tone(430, 0.16, 'triangle', 0.05, 170); }
  function sfxHit(s) {
    var base = 620 + Math.min(s, 8) * 45;
    tone(base, 0.11, 'sine', 0.07, base * 1.35);
    tone(base * 1.5, 0.16, 'sine', 0.05, base * 1.9, 0.07);
  }
  function sfxBlock() { tone(160, 0.18, 'square', 0.055, 85); }
  function sfxMiss() { tone(220, 0.14, 'sine', 0.045, 130); }
  function sfxTick() { tone(880, 0.05, 'sine', 0.03, 880); }
  function sfxTurn() { tone(520, 0.09, 'sine', 0.04, 660); }

  /* ---------- geometry ---------- */
  function throwerPos() { return { x: 120, y: H - 88 }; }

  function resetAll(m) {
    mode = m;
    pl = [newPlayer(), newPlayer()];
    turn = 0;
    round = 1;
    thrown = 0;
    timeLeft = ROUND_MS;
    disc = null; effects = []; particles = []; charging = null; shake = 0;
    wind = 0; windOn = false;
    snap = null;
    ticked = false;
    hoop = { x: 980, y: 250, r: 46, dir: 1, speed: 0.075, gold: false };
    blk = { x: 632, y: 345, halfH: 55, dir: 1, speed: 0.09 };
    if (mode === 'duo') beginTurn(true);
  }

  function startMode(m) {
    resetAll(m);
    state = 'playing';
    last = 0;
    if (mode === 'duo') sfxTurn();
  }

  /* Build (or restore) the goal so both players face exactly the same throw. */
  function beginTurn(first) {
    hoop.speed = 0.082;
    if (!first) return;
    if (turn === 0) {
      var gold = Math.random() < 0.3;
      snap = {
        x: 860 + Math.random() * 230,
        y: 160 + Math.random() * 190,
        gold: gold,
        r: gold ? 33 : 46,
        dir: Math.random() < 0.5 ? 1 : -1,
        blkY: 305 + Math.random() * 80,
        wind: round >= 2 ? (Math.random() < 0.5 ? -1 : 1) * (0.25 + Math.random() * 0.75) : 0
      };
    }
    hoop.x = snap.x;
    hoop.y = snap.y;
    hoop.gold = snap.gold;
    hoop.r = snap.r;
    hoop.dir = snap.dir;
    blk.y = snap.blkY;
    blk.dir = 1;
    wind = snap.wind;
    windOn = round >= 2;
  }

  function respawnHoop() {
    hoop.y = 150 + Math.random() * 205;
    hoop.gold = Math.random() < 0.28;
    hoop.r = hoop.gold ? 33 : 46;
    hoop.dir = Math.random() < 0.5 ? 1 : -1;
  }

  function nextTurn() {
    thrown += 1;
    if (mode === 'solo') {
      respawnHoop();
      return;
    }
    if (thrown >= ROUNDS * 2) { endRound(); return; }
    turn = 1 - turn;
    if (turn === 0) round += 1;
    beginTurn(true);
    effects.push({
      type: 'text', x: W / 2, y: 250,
      text: 'PLAYER ' + (turn + 1) + ' / 玩家 ' + (turn + 1),
      t0: performance.now(), color: turn === 0 ? RED : BLUE, big: true
    });
    sfxTurn();
  }

  function endRound() {
    state = 'over';
    disc = null;
    charging = null;
    if (mode === 'solo' && pl[0].score > best) {
      best = pl[0].score;
      window.localStorage.setItem('dp-frisbee-best', String(best));
    }
  }

  function launch(px, py, power) {
    if (mode === 'solo') {
      if (thrown + 1 >= 3) {
        windOn = true;
        var mag = 0.25 + Math.random() * 0.75;
        wind = mag * (Math.random() < 0.5 ? -1 : 1);
      } else {
        wind = 0;
        windOn = false;
      }
    }

    var from = throwerPos();
    var to = { x: px + wind * 46, y: py };
    var lift = 70 + power * 200;

    disc = {
      t0: performance.now(),
      from: from,
      to: to,
      ctrl: {
        x: (from.x + to.x) / 2 + wind * 45,
        y: (from.y + to.y) / 2 - lift
      },
      flight: 560 + power * 300,
      blocked: false,
      prev: { x: from.x, y: from.y },
      trail: []
    };
    sfxThrow();
  }

  function onHit() {
    var p = cur();
    var points = (hoop.gold ? 3 : 1) * p.mult;
    p.score += points;
    p.hits += 1;
    p.streak += 1;
    if (p.streak > p.best) p.best = p.streak;
    p.mult = Math.min(4, 1 + Math.floor(p.streak / 3));

    var tint = hoop.gold ? GOLD : (mode === 'duo' && turn === 1 ? BLUE : GREEN);
    effects.push({ type: 'ring', x: hoop.x, y: hoop.y, r: hoop.r, t0: performance.now(), color: tint });
    effects.push({
      type: 'text', x: hoop.x, y: hoop.y - 26,
      text: '+' + points + (p.mult > 1 ? ' ×' + p.mult : ''),
      t0: performance.now(), color: tint
    });

    for (var i = 0; i < 16; i++) {
      var a = Math.random() * Math.PI * 2;
      var sp = 1.4 + Math.random() * 3.4;
      particles.push({
        x: hoop.x, y: hoop.y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1,
        t0: performance.now(), life: 520 + Math.random() * 260,
        c: Math.random() < 0.5 ? tint : INK,
        r: 1.6 + Math.random() * 2.2
      });
    }

    if (p.streak >= 3 && p.streak % 3 === 0) {
      effects.push({
        type: 'text', x: hoop.x, y: hoop.y - 62,
        text: p.streak + ' IN A ROW', t0: performance.now(), color: RED
      });
    }

    sfxHit(p.streak);
    if (mode === 'solo') hoop.speed = Math.min(hoop.speed + 0.012, 0.2);
    disc = null;
    nextTurn();
  }

  function onMiss(x, y, blocked) {
    var p = cur();
    p.misses += 1;
    p.streak = 0;
    p.mult = 1;
    effects.push({ type: 'cross', x: x, y: y, t0: performance.now() });
    if (blocked) {
      effects.push({ type: 'text', x: x, y: y - 26, text: 'BLOCKED / 被拦下', t0: performance.now(), color: RED });
      shake = 14;
      sfxBlock();
    } else {
      sfxMiss();
    }
    disc = null;
    nextTurn();
  }

  /* ---------- drawing ---------- */
  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function drawHoop(now) {
    var pulse = hoop.gold ? 1 + Math.sin(now / 180) * 0.05 : 1;
    ctx.save();
    ctx.translate(hoop.x, hoop.y);
    ctx.rotate(-0.12 + Math.sin(now / 900) * 0.03);
    ctx.scale(pulse, pulse);

    if (hoop.gold) {
      ctx.fillStyle = 'rgba(217,165,54,.10)';
      ctx.beginPath();
      ctx.ellipse(0, 0, hoop.r + 10, (hoop.r + 10) * 0.66, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.lineWidth = 3;
    ctx.strokeStyle = hoop.gold ? GOLD : INK;
    ctx.beginPath();
    ctx.ellipse(0, 0, hoop.r, hoop.r * 0.62, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(2, 1, hoop.r * 0.94, hoop.r * 0.56, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([5, 6]);
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = hoop.gold ? INK : RED;
    ctx.beginPath();
    ctx.ellipse(0, 0, hoop.r * 0.72, hoop.r * 0.42, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    if (hoop.gold) {
      ctx.fillStyle = GOLD;
      ctx.font = 'bold 12px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('×3', 0, -hoop.r * 0.62 - 12);
    }
    ctx.restore();
  }

  function drawDefender(now) {
    ctx.save();
    ctx.translate(blk.x, blk.y);
    ctx.rotate(Math.sin(now / 700) * 0.05);

    ctx.fillStyle = 'rgba(28,26,22,.07)';
    ctx.fillRect(-10, -blk.halfH, 20, blk.halfH * 2);

    ctx.fillStyle = CREAM;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5;
    roundRect(-10, -blk.halfH, 20, blk.halfH * 2, 7);
    ctx.fill();
    ctx.stroke();

    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = RED;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(0, -blk.halfH + 9);
    ctx.lineTo(0, blk.halfH - 9);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.save();
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = MUTED;
    ctx.font = 'bold 9px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('DEFENDER', 0, 3.4);
    ctx.restore();

    ctx.restore();
  }

  function drawDiscAt(x, y, angle, radius, ring) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = CREAM;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(0, 0, radius, radius * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([4, 5]);
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = ring || RED;
    ctx.beginPath();
    ctx.ellipse(0, 0, radius * 0.6, radius * 0.4, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  function drawThrower() {
    var p = throwerPos();
    var tint = accent();
    var label = mode === 'duo' ? 'P' + (turn + 1) + ' / 玩家 ' + (turn + 1) : 'YOU / 你';

    ctx.save();
    ctx.setLineDash([6, 7]);
    ctx.strokeStyle = 'rgba(28,26,22,.30)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(p.x + 26, p.y - 18);
    ctx.quadraticCurveTo(p.x + 90, p.y - 90, p.x + 150, p.y - 120);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = 'rgba(28,26,22,.10)';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + 30, 42, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    drawDiscAt(p.x, p.y, -0.18, 26, tint);

    ctx.fillStyle = mode === 'duo' ? tint : MUTED;
    ctx.font = 'bold 11px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, p.x, p.y + 52);
    ctx.restore();
  }

  function drawCharge(now) {
    if (!charging) return;
    var p = Math.min((now - charging.t0) / CHARGE_MS, 1);
    var from = throwerPos();
    var to = { x: charging.x, y: charging.y };
    var lift = 70 + p * 200;

    ctx.save();
    ctx.setLineDash([5, 7]);
    ctx.strokeStyle = 'rgba(28,26,22,.32)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.quadraticCurveTo((from.x + to.x) / 2, (from.y + to.y) / 2 - lift, to.x, to.y);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = p >= 0.999 ? RED : accent();
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.arc(charging.x, charging.y, 30, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(28,26,22,.45)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(charging.x - 38, charging.y);
    ctx.lineTo(charging.x - 12, charging.y);
    ctx.moveTo(charging.x + 12, charging.y);
    ctx.lineTo(charging.x + 38, charging.y);
    ctx.moveTo(charging.x, charging.y - 38);
    ctx.lineTo(charging.x, charging.y - 12);
    ctx.moveTo(charging.x, charging.y + 12);
    ctx.lineTo(charging.x, charging.y + 38);
    ctx.stroke();

    ctx.fillStyle = p >= 0.999 ? RED : MUTED;
    ctx.font = 'bold 10px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(p >= 0.999 ? 'MAX ARC / 最高' : 'POWER ' + Math.round(p * 100) + '%', charging.x, charging.y + 52);
    ctx.restore();
  }

  function drawWind() {
    if (!windOn) return;
    var cx = W / 2, cy = 40;
    var s = wind >= 0 ? 1 : -1;
    var len = 30 + Math.abs(wind) * 46;

    ctx.save();
    ctx.textAlign = 'center';
    ctx.fillStyle = MUTED;
    ctx.font = 'bold 10px Arial, sans-serif';
    ctx.fillText('WIND / 风', cx, cy - 22);

    ctx.strokeStyle = Math.abs(wind) > 0.68 ? RED : INK;
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - s * len / 2, cy);
    ctx.lineTo(cx + s * len / 2, cy);
    ctx.moveTo(cx + s * len / 2, cy);
    ctx.lineTo(cx + s * (len / 2 - 10), cy - 7);
    ctx.moveTo(cx + s * len / 2, cy);
    ctx.lineTo(cx + s * (len / 2 - 10), cy + 7);
    ctx.stroke();

    ctx.fillStyle = MUTED;
    ctx.font = 'bold 10px Arial, sans-serif';
    ctx.fillText(Math.round(Math.abs(wind) * 10) + ' / 10', cx, cy + 22);
    ctx.restore();
  }

  function drawScoreBlock(p, x, right, active) {
    ctx.save();
    ctx.textAlign = right ? 'right' : 'left';
    ctx.globalAlpha = active ? 1 : 0.3;
    ctx.fillStyle = right ? BLUE : INK;
    ctx.font = 'bold 40px Georgia, serif';
    ctx.fillText(String(p.score), x, 58);

    var w = ctx.measureText(String(p.score)).width;
    if (p.mult > 1) {
      ctx.fillStyle = RED;
      ctx.font = 'bold 15px Arial, sans-serif';
      ctx.fillText('×' + p.mult, right ? x - w - 8 : x + w + 8, 54);
    }

    ctx.font = 'bold 11px Arial, sans-serif';
    ctx.fillStyle = MUTED;
    ctx.fillText(right ? 'P2 · PLAYER TWO' : 'P1 · PLAYER ONE', x, 80);

    if (active) {
      ctx.fillStyle = right ? BLUE : RED;
      ctx.fillText(right ? 'TO THROW / 该你投' : 'TO THROW / 该你投', x, 100);
    }
    ctx.restore();
  }

  function drawHudSolo(now) {
    var p = pl[0];
    ctx.save();
    ctx.fillStyle = INK;
    ctx.font = 'bold 40px Georgia, serif';
    ctx.textAlign = 'left';
    ctx.fillText(String(p.score), 34, 58);

    var w0 = ctx.measureText(String(p.score)).width;
    if (p.mult > 1) {
      ctx.fillStyle = RED;
      ctx.font = 'bold 16px Arial, sans-serif';
      ctx.fillText('×' + p.mult, 34 + w0 + 10, 54);
    }

    ctx.font = 'bold 11px Arial, sans-serif';
    ctx.fillStyle = MUTED;
    ctx.fillText('SCORE / 得分', 36, 78);
    ctx.fillText('BEST / 最佳 ' + best + '  ·  HITS ' + p.hits + ' / ' + p.misses, 36, 100);

    ctx.textAlign = 'right';
    ctx.fillStyle = INK;
    ctx.font = 'bold 40px Georgia, serif';
    ctx.fillText((timeLeft / 1000).toFixed(1), W - 34, 58);
    ctx.font = 'bold 11px Arial, sans-serif';
    ctx.fillStyle = MUTED;
    ctx.fillText('SECONDS / 剩余', W - 34, 78);

    var barW = W - 68;
    var ratio = Math.max(timeLeft / ROUND_MS, 0);
    ctx.fillStyle = 'rgba(28,26,22,.10)';
    ctx.fillRect(34, 110, barW, 4);
    ctx.fillStyle = ratio < 0.25 ? RED : GREEN;
    ctx.fillRect(34, 110, barW * ratio, 4);
    ctx.restore();
  }

  function drawHudDuo() {
    drawScoreBlock(pl[0], 34, false, turn === 0);
    drawScoreBlock(pl[1], W - 34, true, turn === 1);

    ctx.save();
    ctx.textAlign = 'center';
    ctx.fillStyle = MUTED;
    ctx.font = 'bold 11px Arial, sans-serif';
    ctx.fillText('ROUND ' + Math.min(round, ROUNDS) + ' / ' + ROUNDS, W / 2, 108);

    var barW = W - 68;
    var ratio = Math.min(thrown / (ROUNDS * 2), 1);
    ctx.fillStyle = 'rgba(28,26,22,.08)';
    ctx.fillRect(34, 116, barW, 3);
    ctx.fillStyle = turn === 0 ? RED : BLUE;
    ctx.fillRect(34, 116, barW * ratio, 3);
    ctx.restore();
  }

  function drawHint(now) {
    if (state !== 'playing' || thrown > 1) return;
    ctx.save();
    ctx.globalAlpha = Math.max(0.12, 0.35 + Math.sin(now / 420) * 0.25);
    ctx.textAlign = 'center';
    ctx.fillStyle = INK;
    ctx.font = 'bold 12px Arial, sans-serif';
    ctx.fillText('PRESS & HOLD TO CHARGE, RELEASE TO THROW · 按住蓄力，松手投出', W / 2, H - 34);
    ctx.restore();
  }

  function drawEffects(now) {
    for (var i = effects.length - 1; i >= 0; i--) {
      var e = effects[i];
      var p = (now - e.t0) / (e.big ? 1100 : 700);
      if (p >= 1) { effects.splice(i, 1); continue; }
      ctx.save();
      ctx.globalAlpha = 1 - p;
      if (e.type === 'ring') {
        ctx.strokeStyle = e.color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(e.x, e.y, e.r + p * 70, (e.r + p * 70) * 0.62, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (e.type === 'cross') {
        ctx.strokeStyle = RED;
        ctx.lineWidth = 2.5;
        var s = 9;
        ctx.beginPath();
        ctx.moveTo(e.x - s, e.y - s); ctx.lineTo(e.x + s, e.y + s);
        ctx.moveTo(e.x + s, e.y - s); ctx.lineTo(e.x - s, e.y + s);
        ctx.stroke();
      } else if (e.big) {
        ctx.fillStyle = e.color;
        ctx.font = 'bold 26px Georgia, serif';
        ctx.textAlign = 'center';
        ctx.fillText(e.text, e.x, e.y - 40 - p * 26);
      } else {
        ctx.fillStyle = e.color || INK;
        ctx.font = 'bold 15px Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(e.text, e.x, e.y - p * 36);
      }
      ctx.restore();
    }

    for (var j = particles.length - 1; j >= 0; j--) {
      var q = particles[j];
      var k = (now - q.t0) / q.life;
      if (k >= 1) { particles.splice(j, 1); continue; }
      q.x += q.vx;
      q.y += q.vy;
      q.vy += 0.14;
      q.vx *= 0.985;
      ctx.save();
      ctx.globalAlpha = 1 - k;
      ctx.fillStyle = q.c;
      ctx.beginPath();
      ctx.arc(q.x, q.y, q.r * (1 - k * 0.5), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function coverButtons() {
    var w1 = 200, w2 = 280, h = 48, gap = 22, y = 296;
    var x0 = (W - (w1 + gap + w2)) / 2;
    return [
      { x: x0, y: y, w: w1, h: h, mode: 'solo', label: 'SOLO · 30s' },
      { x: x0 + w1 + gap, y: y, w: w2, h: h, mode: 'duo', label: '2 PLAYERS · 6 ROUNDS' }
    ];
  }

  function drawButtons() {
    var bs = coverButtons();
    for (var i = 0; i < bs.length; i++) {
      var b = bs[i];
      ctx.save();
      ctx.fillStyle = hoverBtn === i ? HIGHLIGHT : CREAM;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      roundRect(b.x, b.y, b.w, b.h, b.h / 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = INK;
      ctx.font = 'bold 13px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2 + 1);
      ctx.restore();
    }
    ctx.textBaseline = 'alphabetic';
  }

  function drawCover() {
    ctx.save();
    ctx.fillStyle = 'rgba(250,246,234,.94)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';

    if (state === 'over') {
      if (mode === 'duo') {
        ctx.fillStyle = INK;
        ctx.font = 'bold 36px Georgia, serif';
        ctx.fillText('Full time.', W / 2, 104);

        ctx.font = 'bold 64px Georgia, serif';
        ctx.fillStyle = INK;
        ctx.fillText(String(pl[0].score), W / 2 - 96, 184);
        ctx.font = 'bold 34px Georgia, serif';
        ctx.fillStyle = MUTED;
        ctx.fillText('—', W / 2, 178);
        ctx.font = 'bold 64px Georgia, serif';
        ctx.fillStyle = BLUE;
        ctx.fillText(String(pl[1].score), W / 2 + 96, 184);

        ctx.font = 'bold 11px Arial, sans-serif';
        ctx.fillStyle = MUTED;
        ctx.fillText('PLAYER 1', W / 2 - 96, 204);
        ctx.fillText('PLAYER 2', W / 2 + 96, 204);

        ctx.font = 'bold 16px Arial, sans-serif';
        var draw = pl[0].score === pl[1].score;
        ctx.fillStyle = draw ? MUTED : (pl[0].score > pl[1].score ? INK : BLUE);
        ctx.fillText(
          draw ? 'DRAW / 平局' :
            (pl[0].score > pl[1].score ? 'PLAYER 1 WINS / 玩家 1 获胜' : 'PLAYER 2 WINS / 玩家 2 获胜'),
          W / 2, 244);

        ctx.font = '12px Georgia, serif';
        ctx.fillStyle = MUTED;
        ctx.fillText(
          'HITS ' + pl[0].hits + ' vs ' + pl[1].hits + '  ·  BEST STREAK ' + pl[0].best + ' vs ' + pl[1].best,
          W / 2, 268);
      } else {
        var p0 = pl[0];
        ctx.fillStyle = INK;
        ctx.font = 'bold 36px Georgia, serif';
        ctx.fillText('Round over.', W / 2, 104);

        ctx.font = 'bold 64px Georgia, serif';
        ctx.fillText(String(p0.score), W / 2, 182);

        var acc = p0.hits + p0.misses > 0 ? Math.round((p0.hits / (p0.hits + p0.misses)) * 100) : 0;
        ctx.font = 'bold 12px Arial, sans-serif';
        ctx.fillStyle = MUTED;
        ctx.fillText('HITS ' + p0.hits + ' · MISSES ' + p0.misses + ' · ACCURACY ' + acc + '% · BEST STREAK ' + p0.best, W / 2, 210);

        ctx.font = '16px Georgia, serif';
        ctx.fillStyle = INK;
        ctx.fillText(p0.score >= best && p0.score > 0 ? 'NEW BEST / 新纪录 ' + best : 'BEST / 最佳 ' + best, W / 2, 244);
      }
    } else {
      ctx.fillStyle = INK;
      ctx.font = 'bold 46px Georgia, serif';
      ctx.fillText('Ready to throw?', W / 2, 128);

      ctx.font = '17px Georgia, serif';
      ctx.fillStyle = MUTED;
      ctx.fillText('Press and hold to charge, release to throw. 按住蓄力，松手投出。', W / 2, 174);
      ctx.fillText('High arc clears the defender — the wind pushes your disc. 高弧线越过防守，注意风向。', W / 2, 200);
      ctx.fillText('SOLO: 30 seconds, score as much as you can. 单人：30 秒冲刺，尽量多得分。', W / 2, 232);
      ctx.fillText('2P: same hoop, same wind, take turns. 双人：轮流投同一目标，风向与防守完全相同。', W / 2, 258);
    }

    drawButtons();

    ctx.font = 'bold 10px Arial, sans-serif';
    ctx.fillStyle = 'rgba(90,86,76,.7)';
    ctx.fillText('PRESS M FOR SOUND · M 键静音', W / 2, 388);
    ctx.restore();
  }

  /* ---------- loop ---------- */
  function frame(now) {
    if (!active) { last = 0; requestAnimationFrame(frame); return; }
    var dt = last ? Math.max(0, Math.min(now - last, 50)) : 16;
    last = now;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#fdfaf1';
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    if (shake > 0.5) {
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
      shake *= 0.88;
    }

    ctx.save();
    ctx.lineCap = 'round';
    for (var i = 0; i < strokes.length; i++) {
      var s = strokes[i];
      ctx.strokeStyle = s.c;
      ctx.lineWidth = s.w;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x + s.dx, s.y + s.dy);
      ctx.stroke();
    }
    ctx.restore();

    if (state === 'playing') {
      if (mode === 'solo') {
        timeLeft -= dt;
        if (timeLeft < 3000 && timeLeft > 0 && !ticked) { ticked = true; sfxTick(); }
        if (timeLeft <= 0) {
          timeLeft = 0;
          endRound();
        }
      }

      hoop.x += hoop.dir * hoop.speed * dt;
      if (hoop.x > 1150) { hoop.x = 1150; hoop.dir = -1; }
      if (hoop.x < 780) { hoop.x = 780; hoop.dir = 1; }

      blk.y += blk.dir * blk.speed * dt;
      if (blk.y > 395) { blk.y = 395; blk.dir = -1; }
      if (blk.y < 300) { blk.y = 300; blk.dir = 1; }
    }

    drawWind();

    if (state !== 'idle') drawEffects(now);

    drawDefender(now);
    drawHoop(now);
    drawThrower();

    if (disc) {
      var t = Math.min((now - disc.t0) / disc.flight, 1);
      var eased = 1 - Math.pow(1 - t, 2.2);
      var pos = bezier(disc.from, disc.ctrl, disc.to, eased);

      disc.trail.push({ x: pos.x, y: pos.y });
      if (disc.trail.length > 11) disc.trail.shift();

      for (var k = 0; k < disc.trail.length; k++) {
        var tp = disc.trail[k];
        ctx.save();
        ctx.globalAlpha = (k / disc.trail.length) * 0.3;
        ctx.fillStyle = INK;
        ctx.beginPath();
        ctx.arc(tp.x, tp.y, 2.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      if (!disc.blocked && disc.prev.x < blk.x && pos.x >= blk.x) {
        if (Math.abs(pos.y - blk.y) < blk.halfH + 8) {
          disc.blocked = true;
          onMiss(blk.x, pos.y, true);
        }
      }

      if (disc) {
        drawDiscAt(pos.x, pos.y, t * 14, 24 - t * 6, accent());
        disc.prev = pos;
        if (t >= 1) {
          var d = Math.hypot(disc.to.x - hoop.x, disc.to.y - hoop.y);
          if (d <= hoop.r) onHit();
          else onMiss(disc.to.x, disc.to.y, false);
        }
      }
    }

    drawCharge(now);
    if (mode === 'duo') drawHudDuo(); else drawHudSolo(now);
    drawHint(now);

    if (state === 'idle' || state === 'over') drawCover();

    ctx.restore();
    requestAnimationFrame(frame);
  }

  function bezier(p0, p1, p2, t) {
    var u = 1 - t;
    return {
      x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
      y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y
    };
  }

  /* ---------- input ---------- */
  function pos(e) {
    var rect = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) * (W / rect.width),
      y: (e.clientY - rect.top) * (H / rect.height)
    };
  }

  function hitButton(p) {
    var bs = coverButtons();
    for (var i = 0; i < bs.length; i++) {
      var b = bs[i];
      if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) return b;
    }
    return null;
  }

  canvas.addEventListener('pointerdown', function (e) {
    ensureAudio();
    var p = pos(e);

    if (state === 'idle' || state === 'over') {
      var b = hitButton(p);
      startMode(b ? b.mode : (state === 'over' ? mode : 'solo'));
      return;
    }

    if (disc || charging) return;
    if (p.y < 125) return;
    charging = { x: p.x, y: p.y, t0: performance.now() };
    if (canvas.setPointerCapture) {
      try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
    }
  });

  canvas.addEventListener('pointermove', function (e) {
    var p = pos(e);
    if (state === 'idle' || state === 'over') {
      var b = hitButton(p);
      hoverBtn = b ? (b.mode === 'solo' ? 0 : 1) : -1;
      canvas.style.cursor = b ? 'pointer' : 'default';
      return;
    }
    hoverBtn = -1;
    if (charging) {
      charging.x = Math.max(40, Math.min(W - 40, p.x));
      charging.y = Math.max(125, Math.min(H - 40, p.y));
      return;
    }
    canvas.style.cursor = state === 'playing' && !disc ? 'crosshair' : 'default';
  });

  function release() {
    if (!charging) return;
    var now = performance.now();
    var power = Math.min(1, Math.max(0.08, (now - charging.t0) / CHARGE_MS));
    var c = charging;
    charging = null;
    if (state === 'playing' && !disc) launch(c.x, c.y, power);
  }

  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', function () { charging = null; });
  window.addEventListener('pointerup', release);

  window.addEventListener('keydown', function (e) {
    var k = (e.key || '').toLowerCase();
    if (k === 'm' && active) {
      muted = !muted;
      if (!muted) { ensureAudio(); tone(660, 0.08, 'sine', 0.04, 880); }
    }
  });

  if (GAMES) {
    GAMES.register('throw', function (on) {
      active = on;
      charging = null;       // never fire a disc from a press that started before the switch
      disc = null;          // the flight is timed on the wall clock, so drop it when leaving
      hoverBtn = -1;
      last = 0;
    });
  }

  requestAnimationFrame(frame);
})();
