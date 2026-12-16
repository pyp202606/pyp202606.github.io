/* Daniel Pan — Frisbee Rally (v4)
   Pong-style frisbee duel on one keyboard: P1 W/S, P2 arrows. First to 7.
   Solo mode plays the CPU (mouse or W/S). Vanilla canvas, no dependencies. */
(function () {
  'use strict';

  var canvas = document.getElementById('frisbee-game');
  if (!canvas) return;

  var GAMES = window.FrisbeeGames;              // shared game switcher
  var active = GAMES ? GAMES.isActive('rally') : true;

  var W = 1300;
  var H = 520;
  var ctx = canvas.getContext('2d');

  var dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.scale(dpr, dpr);
  canvas.style.touchAction = 'none';

  var INK = '#1c1a16';
  var CREAM = '#faf6ea';
  var RED = '#e0574a';
  var BLUE = '#3b82f6';
  var GREEN = '#7fae4c';
  var MUTED = '#5a564c';
  var HIGHLIGHT = '#f3f6c4';

  var WIN_SCORE = 7;
  var PADDLE_H = 112;
  var PADDLE_W = 16;
  var PADDLE_X = 74;
  var DISC_R = 17;
  var BASE_SPEED = 0.40;      // px per ms
  var MAX_SPEED = 0.95;
  var KEY_SPEED = 0.62;       // px per ms
  var AI_SPEED = 0.30;
  var AI_ERROR = 78;

  var state = 'idle';        // idle | countdown | playing | over
  var mode = 'duo';          // solo | duo
  var score = [0, 0];
  var paddles = [
    { x: PADDLE_X, y: H / 2, tint: RED, label: 'P1' },
    { x: W - PADDLE_X, y: H / 2, tint: BLUE, label: 'P2' }
  ];
  var disc = null;
  var trail = [];
  var particles = [];
  var flash = 0;
  var flashTint = RED;
  var shake = 0;
  var countdown = 0;
  var serveTimer = 0;
  var serveDir = 1;
  var banner = null;
  var mouseY = null;
  var hoverBtn = -1;
  var keys = {};
  var last = 0;

  /* ---------- pencil background strokes ---------- */
  var strokes = [];
  (function buildStrokes() {
    var palette = ['rgba(224,138,60,.20)', 'rgba(91,155,213,.18)', 'rgba(28,26,22,.07)'];
    for (var i = 0; i < 55; i++) {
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

  function sfxHit() { tone(540, 0.07, 'square', 0.05, 320); }
  function sfxWall() { tone(300, 0.05, 'sine', 0.035, 240); }
  function sfxScore(up) { tone(up ? 420 : 520, 0.22, 'triangle', 0.07, up ? 760 : 180); }
  function sfxTick() { tone(700, 0.05, 'sine', 0.04, 700); }
  function sfxGo() { tone(520, 0.16, 'sine', 0.06, 1040); }
  function sfxWin() { tone(520, 0.12, 'sine', 0.06, 660); tone(660, 0.18, 'sine', 0.06, 990, 0.12); }

  /* ---------- match flow ---------- */
  function startMatch(m) {
    mode = m;
    score = [0, 0];
    paddles[0].y = H / 2;
    paddles[1].y = H / 2;
    disc = null;
    trail = [];
    particles = [];
    flash = 0;
    shake = 0;
    banner = null;
    mouseY = null;
    serveDir = Math.random() < 0.5 ? 1 : -1;
    countdown = 3000;
    state = 'countdown';
    last = 0;
  }

  function serve() {
    var speed = BASE_SPEED + (score[0] + score[1]) * 0.008;
    var ang = (0.22 + Math.random() * 0.3) * (Math.random() < 0.5 ? 1 : -1);
    disc = {
      x: W / 2,
      y: H / 2 + (Math.random() - 0.5) * 120,
      vx: serveDir * Math.cos(ang) * speed,
      vy: Math.sin(ang) * speed,
      spin: 0
    };
    trail = [];
  }

  function pointTo(who) {
    score[who] += 1;
    flash = 1;
    flashTint = who === 0 ? RED : BLUE;
    shake = 10;
    burst(who === 0 ? 30 : W - 30, H / 2, who === 0 ? RED : BLUE);
    disc = null;
    trail = [];

    if (score[who] >= WIN_SCORE) {
      state = 'over';
      sfxWin();
      return;
    }

    serveDir = who === 0 ? 1 : -1;   // serve towards the player who conceded
    banner = {
      text: (mode === 'solo' ? (who === 0 ? 'YOU' : 'CPU') : 'PLAYER ' + (who + 1)) + ' SCORES / 得分',
      t0: performance.now(),
      tint: who === 0 ? RED : BLUE
    };
    sfxScore(who === 0);
    serveTimer = 900;
  }

  function burst(x, y, tint) {
    for (var i = 0; i < 18; i++) {
      var a = Math.random() * Math.PI * 2;
      var sp = 1.2 + Math.random() * 3.2;
      particles.push({
        x: x, y: y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        t0: performance.now(), life: 480 + Math.random() * 240,
        c: Math.random() < 0.5 ? tint : INK,
        r: 1.6 + Math.random() * 2.2
      });
    }
  }

  /* ---------- physics ---------- */
  function paddleMove(i, dt) {
    var p = paddles[i];

    if (mode === 'solo' && i === 1) { aiMove(dt); return; }

    var dir = 0;
    if (i === 0) { if (keys.w || keys.s) dir = (keys.w ? -1 : 0) + (keys.s ? 1 : 0); }
    else { if (keys.up || keys.down) dir = (keys.up ? -1 : 0) + (keys.down ? 1 : 0); }

    if (dir !== 0) {
      p.y += dir * KEY_SPEED * dt;
    } else if (mode === 'solo' && i === 0 && mouseY !== null) {
      var diff = mouseY - p.y;
      var step = Math.min(Math.abs(diff), 0.85 * dt);
      p.y += (diff > 0 ? step : -step);
    }

    clampPaddle(p);
  }

  function clampPaddle(p) {
    var half = PADDLE_H / 2;
    if (p.y < half + 18) p.y = half + 18;
    if (p.y > H - half - 14) p.y = H - half - 14;
  }

  var aiTarget = H / 2;
  var aiTimer = 0;

  function aiMove(dt) {
    var p = paddles[1];
    aiTimer -= dt;
    if (aiTimer <= 0) {
      aiTimer = 260;
      if (disc && disc.vx > 0) {
        var t = (p.x - DISC_R - disc.x) / disc.vx;
        var pred = disc.y + disc.vy * Math.max(t, 0);
        var span = H - 2 * DISC_R;
        pred = ((pred - DISC_R) % (2 * span) + 2 * span) % (2 * span);
        if (pred > span) pred = 2 * span - pred;
        aiTarget = pred + DISC_R + (Math.random() - 0.5) * 2 * AI_ERROR;
      } else {
        aiTarget = H / 2 + (Math.random() - 0.5) * 60;
      }
    }
    var diff = aiTarget - p.y;
    var step = Math.min(Math.abs(diff), AI_SPEED * dt);
    p.y += diff > 0 ? step : -step;
    clampPaddle(p);
  }

  function bounce(i) {
    var p = paddles[i];
    var rel = (disc.y - p.y) / (PADDLE_H / 2);
    if (rel > 1) rel = 1;
    if (rel < -1) rel = -1;

    var speed = Math.min(Math.hypot(disc.vx, disc.vy) * 1.045, MAX_SPEED);
    var vy = rel * 0.42;
    if (Math.abs(vy) > speed * 0.86) vy = (vy > 0 ? 1 : -1) * speed * 0.86;
    var vx = Math.sqrt(speed * speed - vy * vy) * (i === 0 ? 1 : -1);

    disc.vx = vx;
    disc.vy = vy;
    sfxHit();
  }

  function stepDisc(dt) {
    if (!disc) return;
    var prevX = disc.x;
    disc.x += disc.vx * dt;
    disc.y += disc.vy * dt;
    disc.spin += disc.vx * dt * 0.012;

    trail.push({ x: disc.x, y: disc.y });
    if (trail.length > 14) trail.shift();

    // walls
    if (disc.y - DISC_R < 12) { disc.y = 12 + DISC_R; disc.vy = Math.abs(disc.vy); sfxWall(); }
    if (disc.y + DISC_R > H - 12) { disc.y = H - 12 - DISC_R; disc.vy = -Math.abs(disc.vy); sfxWall(); }

    // paddles (swept along x so fast discs cannot tunnel through)
    var p0 = paddles[0], p1 = paddles[1];
    if (disc.vx < 0 && prevX - DISC_R >= p0.x + PADDLE_W / 2 && disc.x - DISC_R < p0.x + PADDLE_W / 2) {
      if (Math.abs(disc.y - p0.y) < PADDLE_H / 2 + DISC_R) {
        disc.x = p0.x + PADDLE_W / 2 + DISC_R;
        bounce(0);
      }
    }
    if (disc.vx > 0 && prevX + DISC_R <= p1.x - PADDLE_W / 2 && disc.x + DISC_R > p1.x - PADDLE_W / 2) {
      if (Math.abs(disc.y - p1.y) < PADDLE_H / 2 + DISC_R) {
        disc.x = p1.x - PADDLE_W / 2 - DISC_R;
        bounce(1);
      }
    }

    // out of bounds
    if (disc.x < -50) pointTo(1);
    else if (disc.x > W + 50) pointTo(0);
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

  function drawCourt() {
    ctx.save();
    ctx.lineCap = 'round';

    ctx.strokeStyle = 'rgba(28,26,22,.55)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(20, 10); ctx.lineTo(W - 20, 10);
    ctx.moveTo(20, H - 10); ctx.lineTo(W - 20, H - 10);
    ctx.stroke();

    ctx.setLineDash([10, 12]);
    ctx.strokeStyle = 'rgba(28,26,22,.30)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(W / 2, 26); ctx.lineTo(W / 2, H - 26);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(W / 2, H / 2, 90, 90 * 0.62, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  function drawPaddle(i) {
    var p = paddles[i];
    var label = mode === 'solo' ? (i === 0 ? 'YOU / 你' : 'CPU / 电脑') : 'P' + (i + 1);
    ctx.save();
    ctx.translate(p.x, p.y);

    ctx.fillStyle = 'rgba(28,26,22,.10)';
    roundRect(-PADDLE_W / 2 + 4, -PADDLE_H / 2 + 5, PADDLE_W, PADDLE_H, 8);
    ctx.fill();

    ctx.fillStyle = CREAM;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5;
    roundRect(-PADDLE_W / 2, -PADDLE_H / 2, PADDLE_W, PADDLE_H, 8);
    ctx.fill();
    ctx.stroke();

    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = p.tint;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -PADDLE_H / 2 + 10);
    ctx.lineTo(0, PADDLE_H / 2 - 10);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = p.tint;
    ctx.font = 'bold 11px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, 0, PADDLE_H / 2 + 24);
    ctx.restore();
  }

  function drawDisc() {
    for (var i = 0; i < trail.length; i++) {
      var tp = trail[i];
      ctx.save();
      ctx.globalAlpha = (i / trail.length) * 0.28;
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.arc(tp.x, tp.y, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    if (!disc) return;

    ctx.save();
    ctx.translate(disc.x, disc.y);
    ctx.rotate(disc.spin);
    ctx.fillStyle = CREAM;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(0, 0, DISC_R, DISC_R * 0.7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([4, 5]);
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = RED;
    ctx.beginPath();
    ctx.ellipse(0, 0, DISC_R * 0.6, DISC_R * 0.4, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  function drawHud(now) {
    ctx.save();
    ctx.textAlign = 'left';
    ctx.fillStyle = RED;
    ctx.font = 'bold 46px Georgia, serif';
    ctx.fillText(String(score[0]), 46, 66);
    ctx.font = 'bold 11px Arial, sans-serif';
    ctx.fillStyle = MUTED;
    ctx.fillText(mode === 'solo' ? 'YOU / 你' : 'P1 · W / S', 48, 88);

    ctx.textAlign = 'right';
    ctx.fillStyle = BLUE;
    ctx.font = 'bold 46px Georgia, serif';
    ctx.fillText(String(score[1]), W - 46, 66);
    ctx.font = 'bold 11px Arial, sans-serif';
    ctx.fillStyle = MUTED;
    ctx.fillText(mode === 'solo' ? 'CPU / 电脑' : 'P2 · ↑ / ↓', W - 48, 88);

    ctx.textAlign = 'center';
    ctx.fillStyle = MUTED;
    ctx.font = 'bold 11px Arial, sans-serif';
    ctx.fillText('FIRST TO 7 / 先得 7 分', W / 2, 66);

    if (banner && (now - banner.t0) < 1100) {
      var bp = (now - banner.t0) / 1100;
      ctx.globalAlpha = 1 - bp;
      ctx.fillStyle = banner.tint;
      ctx.font = 'bold 26px Georgia, serif';
      ctx.fillText(banner.text, W / 2, H / 2 - 110);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  function drawParticles(now) {
    for (var j = particles.length - 1; j >= 0; j--) {
      var q = particles[j];
      var k = (now - q.t0) / q.life;
      if (k >= 1) { particles.splice(j, 1); continue; }
      q.x += q.vx;
      q.y += q.vy;
      q.vy += 0.14;
      ctx.save();
      ctx.globalAlpha = 1 - k;
      ctx.fillStyle = q.c;
      ctx.beginPath();
      ctx.arc(q.x, q.y, q.r * (1 - k * 0.5), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawCountdown() {
    if (state !== 'countdown') return;
    var n = Math.ceil(countdown / 1000);
    ctx.save();
    ctx.textAlign = 'center';
    ctx.fillStyle = INK;
    if (n > 0) {
      var frac = (countdown % 1000) / 1000;
      ctx.globalAlpha = 0.35 + frac * 0.65;
      ctx.font = 'bold 110px Georgia, serif';
      ctx.fillText(String(n), W / 2, H / 2 + 38);
    } else {
      ctx.font = 'bold 64px Georgia, serif';
      ctx.fillText('GO!', W / 2, H / 2 + 22);
    }
    ctx.globalAlpha = 1;
    ctx.font = 'bold 12px Arial, sans-serif';
    ctx.fillStyle = MUTED;
    ctx.fillText(mode === 'solo' ? 'YOU: W / S OR MOUSE · CPU ON THE RIGHT / 电脑在右侧' : 'P1: W / S · P2: ↑ / ↓', W / 2, H - 44);
    ctx.restore();
  }

  function coverButtons() {
    var w1 = 210, w2 = 300, h = 48, gap = 22, y = 296;
    var x0 = (W - (w1 + gap + w2)) / 2;
    return [
      { x: x0, y: y, w: w1, h: h, mode: 'solo', label: 'SOLO · VS CPU' },
      { x: x0 + w1 + gap, y: y, w: w2, h: h, mode: 'duo', label: '2 PLAYERS · ONE KEYBOARD' }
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
      var p1Wins = score[0] > score[1];
      ctx.fillStyle = INK;
      ctx.font = 'bold 36px Georgia, serif';
      ctx.fillText('Match over.', W / 2, 104);

      ctx.font = 'bold 64px Georgia, serif';
      ctx.fillStyle = RED;
      ctx.fillText(String(score[0]), W / 2 - 96, 186);
      ctx.font = 'bold 34px Georgia, serif';
      ctx.fillStyle = MUTED;
      ctx.fillText('—', W / 2, 180);
      ctx.font = 'bold 64px Georgia, serif';
      ctx.fillStyle = BLUE;
      ctx.fillText(String(score[1]), W / 2 + 96, 186);

      ctx.font = 'bold 11px Arial, sans-serif';
      ctx.fillStyle = MUTED;
      ctx.fillText(mode === 'solo' ? 'YOU / 你' : 'PLAYER 1', W / 2 - 96, 208);
      ctx.fillText(mode === 'solo' ? 'CPU / 电脑' : 'PLAYER 2', W / 2 + 96, 208);

      ctx.font = 'bold 17px Arial, sans-serif';
      if (score[0] === score[1]) {
        ctx.fillStyle = MUTED;
        ctx.fillText('DRAW / 平局', W / 2, 246);
      } else {
        ctx.fillStyle = p1Wins ? INK : BLUE;
        var winner = mode === 'solo'
          ? (p1Wins ? 'YOU WIN / 你赢了' : 'CPU WINS / 电脑获胜')
          : (p1Wins ? 'PLAYER 1 WINS / 玩家 1 获胜' : 'PLAYER 2 WINS / 玩家 2 获胜');
        ctx.fillText(winner, W / 2, 246);
      }
    } else {
      ctx.fillStyle = INK;
      ctx.font = 'bold 46px Georgia, serif';
      ctx.fillText('Keep it flying.', W / 2, 128);

      ctx.font = '17px Georgia, serif';
      ctx.fillStyle = MUTED;
      ctx.fillText('W / S on the left, ↑ / ↓ on the right — one keyboard, both at once.', W / 2, 176);
      ctx.fillText('The disc speeds up with every hit. First to 7 wins. 左边 W/S，右边 ↑ / ↓，', W / 2, 202);
      ctx.fillText('同一键盘两人同时玩；每次击打飞盘都会加速，先得 7 分获胜。', W / 2, 228);
      ctx.fillText('SOLO: you against the CPU, mouse or W / S. 单人：对战电脑，鼠标或 W/S。', W / 2, 258);
    }

    drawButtons();

    ctx.font = 'bold 10px Arial, sans-serif';
    ctx.fillStyle = 'rgba(90,86,76,.7)';
    ctx.fillText('PRESS M FOR SOUND · M 键静音 · TOUCH: DRAG YOUR HALF / 触屏拖动半场', W / 2, 388);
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

    if (state === 'countdown') {
      var before = Math.ceil(countdown / 1000);
      countdown -= dt;
      var after = Math.ceil(countdown / 1000);
      if (after !== before && after > 0) sfxTick();
      if (countdown <= 0 && before === 1) sfxGo();
      if (countdown <= -450) {
        state = 'playing';
        serve();
      }
      paddleMove(0, dt);
      paddleMove(1, dt);
    }

    if (state === 'playing') {
      paddleMove(0, dt);
      paddleMove(1, dt);
      if (disc) {
        stepDisc(dt);
      } else if (serveTimer > 0) {
        serveTimer -= dt;
        if (serveTimer <= 0) serve();
      } else {
        serve();
      }
    }

    if (flash > 0) {
      ctx.save();
      ctx.globalAlpha = flash * 0.10;
      ctx.fillStyle = flashTint;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
      flash -= dt / 260;
      if (flash < 0) flash = 0;
    }

    drawCourt();
    drawParticles(now);
    drawPaddle(0);
    drawPaddle(1);
    drawDisc();
    drawHud(now);
    drawCountdown();

    if (state === 'idle' || state === 'over') drawCover();

    ctx.restore();
    requestAnimationFrame(frame);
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

  function startMode(m) {
    keys = {};
    startMatch(m);
  }

  window.addEventListener('keydown', function (e) {
    var k = (e.key || '').toLowerCase();
    if (k === 'm') {
      if (!active) return;
      muted = !muted;
      if (!muted) { ensureAudio(); tone(660, 0.08, 'sine', 0.04, 880); }
      return;
    }
    if ((state === 'playing' || state === 'countdown') && active) {
      if (k === 'w' || k === 's' || k === 'arrowup' || k === 'arrowdown') {
        e.preventDefault();
        if (k === 'w') keys.w = true;
        if (k === 's') keys.s = true;
        if (k === 'arrowup') keys.up = true;
        if (k === 'arrowdown') keys.down = true;
        ensureAudio();
      }
    }
  });

  window.addEventListener('keyup', function (e) {
    var k = (e.key || '').toLowerCase();
    if (k === 'w') keys.w = false;
    if (k === 's') keys.s = false;
    if (k === 'arrowup') keys.up = false;
    if (k === 'arrowdown') keys.down = false;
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

    if (e.pointerType === 'touch') {
      var side = p.x < W / 2 ? 0 : 1;
      if (mode === 'solo' && side === 1) return;
      paddles[side].y = Math.max(PADDLE_H / 2 + 18, Math.min(H - PADDLE_H / 2 - 14, p.y));
      return;
    }

    if (mode === 'solo') mouseY = p.y;
    canvas.style.cursor = 'default';
  });

  canvas.addEventListener('pointerdown', function (e) {
    ensureAudio();
    var p = pos(e);

    if (state === 'idle' || state === 'over') {
      var b = hitButton(p);
      startMode(b ? b.mode : (state === 'over' ? mode : 'duo'));
      return;
    }

    if (e.pointerType === 'touch') {
      var side = p.x < W / 2 ? 0 : 1;
      if (mode === 'solo' && side === 1) return;
      paddles[side].y = Math.max(PADDLE_H / 2 + 18, Math.min(H - PADDLE_H / 2 - 14, p.y));
    }
  });

  if (GAMES) {
    GAMES.register('rally', function (on) {
      active = on;
      keys = {};            // forget held keys, otherwise a paddle keeps sliding after the switch
      mouseY = null;
      hoverBtn = -1;
      canvas.style.cursor = 'default';
      last = 0;
    });
  }

  requestAnimationFrame(frame);
})();
