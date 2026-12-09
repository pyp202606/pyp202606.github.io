/* Daniel Pan — frisbee mini game
   Click where the disc should land; thread it through the moving hoop.
   Vanilla canvas, no dependencies. */
(function () {
  'use strict';

  var canvas = document.getElementById('frisbee-game');
  if (!canvas) return;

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
  var MUTED = '#5a564c';

  var ROUND_MS = 30000;
  var THROW_MS = 620;

  var state = 'idle';      // idle | playing | over
  var score = 0;
  var streak = 0;
  var timeLeft = ROUND_MS;
  var best = Number(window.localStorage.getItem('dp-frisbee-best') || 0);

  var hoop = { x: 960, y: 240, r: 46, dir: 1, speed: 0.075 };
  var disc = null;         // { t0, from, to, ctrl, target }
  var effects = [];
  var last = 0;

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

  function thrower() {
    return { x: 120, y: H - 86 };
  }

  function reset() {
    score = 0;
    streak = 0;
    timeLeft = ROUND_MS;
    hoop.x = 960;
    hoop.y = 240;
    hoop.speed = 0.075;
    hoop.dir = 1;
    disc = null;
    effects = [];
  }

  function startGame() {
    reset();
    state = 'playing';
    last = performance.now();
  }

  function throwDisc(px, py) {
    if (disc) return;
    var from = thrower();
    var midX = (from.x + px) / 2;
    var midY = (from.y + py) / 2;
    var lift = 150 + Math.min(Math.abs(px - from.x), 600) * 0.22;
    disc = {
      t0: performance.now(),
      from: from,
      to: { x: px, y: py },
      ctrl: { x: midX, y: midY - lift },
      target: { x: px, y: py }
    };
  }

  function bezier(p0, p1, p2, t) {
    var u = 1 - t;
    return {
      x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
      y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y
    };
  }

  function settleThrow() {
    var tgt = disc.target;
    var d = Math.hypot(tgt.x - hoop.x, tgt.y - hoop.y);
    if (d <= hoop.r) {
      score += 1;
      streak += 1;
      effects.push({ type: 'hit', x: hoop.x, y: hoop.y, t0: performance.now(), r: hoop.r });
      effects.push({ type: 'text', x: hoop.x, y: hoop.y - 20, text: '+1', t0: performance.now() });
      hoop.speed = Math.min(hoop.speed + 0.012, 0.2);
      hoop.y = 110 + Math.random() * 230;
      if (streak >= 3) {
        effects.push({ type: 'text', x: hoop.x, y: hoop.y - 54, text: streak + ' IN A ROW', t0: performance.now() });
      }
    } else {
      streak = 0;
      effects.push({ type: 'miss', x: tgt.x, y: tgt.y, t0: performance.now() });
    }
    disc = null;
  }

  /* ---------- drawing ---------- */
  function drawHoop() {
    ctx.save();
    ctx.translate(hoop.x, hoop.y);
    ctx.rotate(-0.12);
    ctx.lineWidth = 3;
    ctx.strokeStyle = INK;
    ctx.beginPath();
    ctx.ellipse(0, 0, hoop.r, hoop.r * 0.62, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(2, 1, hoop.r * 0.94, hoop.r * 0.56, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([5, 6]);
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = RED;
    ctx.beginPath();
    ctx.ellipse(0, 0, hoop.r * 0.72, hoop.r * 0.42, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  function drawDiscAt(x, y, angle, radius) {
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
    ctx.strokeStyle = RED;
    ctx.beginPath();
    ctx.ellipse(0, 0, radius * 0.6, radius * 0.4, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  function drawThrower() {
    var p = thrower();
    ctx.save();
    // dashed arc hinting the throw direction
    ctx.setLineDash([6, 7]);
    ctx.strokeStyle = 'rgba(28,26,22,.35)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(p.x + 26, p.y - 18);
    ctx.quadraticCurveTo(p.x + 90, p.y - 90, p.x + 150, p.y - 120);
    ctx.stroke();
    ctx.setLineDash([]);

    drawDiscAt(p.x, p.y, -0.18, 26);

    ctx.fillStyle = MUTED;
    ctx.font = 'bold 11px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('YOU / 你', p.x, p.y + 48);
    ctx.restore();
  }

  function drawHud(now) {
    ctx.save();
    ctx.fillStyle = INK;
    ctx.font = 'bold 40px Georgia, serif';
    ctx.textAlign = 'left';
    ctx.fillText(String(score), 34, 58);

    ctx.font = 'bold 11px Arial, sans-serif';
    ctx.fillStyle = MUTED;
    ctx.fillText('SCORE / 得分', 36, 78);

    ctx.textAlign = 'right';
    ctx.fillStyle = INK;
    ctx.font = 'bold 40px Georgia, serif';
    ctx.fillText((timeLeft / 1000).toFixed(1), W - 34, 58);
    ctx.font = 'bold 11px Arial, sans-serif';
    ctx.fillStyle = MUTED;
    ctx.fillText('SECONDS / 剩余', W - 34, 78);

    ctx.textAlign = 'center';
    ctx.fillStyle = MUTED;
    ctx.font = 'bold 11px Arial, sans-serif';
    ctx.fillText('BEST / 最佳 ' + best, W / 2, 34);

    // time bar
    var w = W - 68;
    var ratio = Math.max(timeLeft / ROUND_MS, 0);
    ctx.fillStyle = 'rgba(28,26,22,.10)';
    ctx.fillRect(34, 92, w, 4);
    ctx.fillStyle = ratio < 0.25 ? RED : GREEN;
    ctx.fillRect(34, 92, w * ratio, 4);
    ctx.restore();
  }

  function drawCover() {
    ctx.save();
    ctx.fillStyle = 'rgba(250,246,234,.86)';
    ctx.fillRect(0, 0, W, H);

    ctx.textAlign = 'center';
    ctx.fillStyle = INK;
    ctx.font = 'bold 46px Georgia, serif';
    ctx.fillText(state === 'over' ? 'Round over.' : 'Ready to throw?', W / 2, H / 2 - 30);

    ctx.font = '17px Georgia, serif';
    ctx.fillStyle = MUTED;
    var sub = state === 'over'
      ? 'You scored ' + score + ' · best ' + best + ' / 本轮 ' + score + ' 分，最佳 ' + best + ' 分'
      : 'Click where you want the disc to land, right through the hoop. 30 seconds. / 点落点，把飞盘穿过圆环，30 秒';
    ctx.fillText(sub, W / 2, H / 2 + 8);

    ctx.font = 'bold 13px Arial, sans-serif';
    ctx.fillStyle = RED;
    ctx.fillText(state === 'over' ? 'CLICK TO PLAY AGAIN / 点击再玩一次' : 'CLICK TO START / 点击开始', W / 2, H / 2 + 52);
    ctx.restore();
  }

  function drawEffects(now) {
    for (var i = effects.length - 1; i >= 0; i--) {
      var e = effects[i];
      var p = (now - e.t0) / 620;
      if (p >= 1) { effects.splice(i, 1); continue; }
      ctx.save();
      ctx.globalAlpha = 1 - p;
      if (e.type === 'hit') {
        ctx.strokeStyle = GREEN;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(e.x, e.y, e.r + p * 60, (e.r + p * 60) * 0.62, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (e.type === 'miss') {
        ctx.strokeStyle = RED;
        ctx.lineWidth = 2.5;
        var s = 9;
        ctx.beginPath();
        ctx.moveTo(e.x - s, e.y - s); ctx.lineTo(e.x + s, e.y + s);
        ctx.moveTo(e.x + s, e.y - s); ctx.lineTo(e.x - s, e.y + s);
        ctx.stroke();
      } else {
        ctx.fillStyle = INK;
        ctx.font = 'bold 15px Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(e.text, e.x, e.y - p * 34);
      }
      ctx.restore();
    }
  }

  function frame(now) {
    var dt = last ? Math.max(0, Math.min(now - last, 50)) : 16;
    last = now;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#fdfaf1';
    ctx.fillRect(0, 0, W, H);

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
      timeLeft -= dt;
      if (timeLeft <= 0) {
        timeLeft = 0;
        state = 'over';
        if (score > best) {
          best = score;
          window.localStorage.setItem('dp-frisbee-best', String(best));
        }
      }

      // hoop motion
      hoop.x += hoop.dir * hoop.speed * dt;
      if (hoop.x > 1130) { hoop.x = 1130; hoop.dir = -1; }
      if (hoop.x < 740) { hoop.x = 740; hoop.dir = 1; }
    }

    if (state !== 'idle') {
      drawEffects(now);
    }
    drawHoop();
    drawThrower();

    if (disc) {
      var t = Math.min((now - disc.t0) / THROW_MS, 1);
      var eased = 1 - Math.pow(1 - t, 2.2);
      var pos = bezier(disc.from, disc.ctrl, disc.to, eased);
      drawDiscAt(pos.x, pos.y, t * 14, 24 - t * 6);
      if (t >= 1) settleThrow();
    }

    drawHud(now);

    if (state === 'idle' || state === 'over') drawCover();

    requestAnimationFrame(frame);
  }

  canvas.addEventListener('click', function (e) {
    var rect = canvas.getBoundingClientRect();
    var x = (e.clientX - rect.left) * (W / rect.width);
    var y = (e.clientY - rect.top) * (H / rect.height);

    if (state === 'idle') { startGame(); return; }
    if (state === 'over') { startGame(); return; }
    if (disc) return;
    if (y < 110) return;
    throwDisc(x, y);
  });

  canvas.addEventListener('mousemove', function (e) {
    if (state !== 'playing' || disc) {
      canvas.style.cursor = 'default';
      return;
    }
    canvas.style.cursor = 'crosshair';
  });

  requestAnimationFrame(frame);
})();
