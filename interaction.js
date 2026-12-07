/* Daniel Pan — shared interaction layer
   1. Custom frisbee cursor (fine pointers only)
   2. Card hover lift
   3. Click-to-spawn flying frisbee burst
   Vanilla JS, no dependencies. Works on index.html and help.html. */

(function () {
  'use strict';

  var finePointer = window.matchMedia('(pointer: fine)');

  /* ---------- injected styles ---------- */
  var style = document.createElement('style');
  style.textContent = [
    'html.dp-custom-cursor, html.dp-custom-cursor * { cursor: none !important; }',
    '.disc-cursor {',
    '  position: fixed; top: 0; left: 0; z-index: 9999;',
    '  width: 22px; height: 22px; border-radius: 50%;',
    '  background: #faf6ea; border: 2px solid #1c1a16;',
    '  pointer-events: none; transform: translate(-50%, -50%);',
    '  transition: width .18s ease, height .18s ease, background .18s ease;',
    '}',
    '.disc-cursor::after {',
    '  content: ""; position: absolute; inset: 5px; border-radius: 50%;',
    '  border: 1.5px dashed #e0574a;',
    '}',
    '.disc-cursor.dp-hover { width: 32px; height: 32px; background: #e9f7bd; }',
    '.card, .help-card { transition: transform .25s ease, box-shadow .25s ease; }',
    '.card:hover, .help-card:hover {',
    '  transform: translateY(-6px);',
    '  box-shadow: 0 12px 24px rgba(28, 26, 22, .12);',
    '}',
    '.burst-disc {',
    '  position: fixed; z-index: 9998; pointer-events: none;',
    '  width: 14px; height: 14px; border-radius: 50%;',
    '  background: #faf6ea; border: 2px solid #e0574a;',
    '}'
  ].join('\n');
  document.head.appendChild(style);

  /* ---------- custom frisbee cursor ---------- */
  var cursor = null;
  if (finePointer.matches) {
    document.documentElement.classList.add('dp-custom-cursor');
    cursor = document.createElement('div');
    cursor.className = 'disc-cursor';
    document.body.appendChild(cursor);

    var targetX = window.innerWidth / 2;
    var targetY = window.innerHeight / 2;
    var curX = targetX;
    var curY = targetY;
    var lastX = targetX;
    var lastY = targetY;
    var angle = 0;

    document.addEventListener('pointermove', function (e) {
      targetX = e.clientX;
      targetY = e.clientY;
      var dx = e.clientX - lastX;
      var dy = e.clientY - lastY;
      if (Math.hypot(dx, dy) > 1) {
        angle = Math.atan2(dy, dx) * 180 / Math.PI;
      }
      lastX = e.clientX;
      lastY = e.clientY;

      var over = e.target.closest('a, .card, .help-card, img, .tag');
      cursor.classList.toggle('dp-hover', !!over);
    });

    document.addEventListener('pointerleave', function () {
      cursor.style.opacity = '0';
    });
    document.addEventListener('pointerenter', function () {
      cursor.style.opacity = '1';
    });

    function tick() {
      curX += (targetX - curX) * 0.18;
      curY += (targetY - curY) * 0.18;
      cursor.style.transform =
        'translate(-50%, -50%) rotate(' + angle + 'deg)';
      cursor.style.left = curX + 'px';
      cursor.style.top = curY + 'px';
      requestAnimationFrame(tick);
    }
    tick();
  }

  /* ---------- click burst: a small frisbee flies out ---------- */
  function spawnDisc(x, y) {
    var d = document.createElement('div');
    d.className = 'burst-disc';
    d.style.left = x + 'px';
    d.style.top = y + 'px';
    document.body.appendChild(d);

    var vx = (Math.random() - 0.5) * 5;
    var vy = -(2.5 + Math.random() * 2.5);
    var life = 1;

    function move() {
      x += vx;
      y += vy;
      vy += 0.08;
      life -= 0.025;
      d.style.left = x + 'px';
      d.style.top = y + 'px';
      d.style.opacity = Math.max(life, 0);
      if (life > 0) {
        requestAnimationFrame(move);
      } else {
        d.remove();
      }
    }
    requestAnimationFrame(move);
  }

  document.addEventListener('click', function (e) {
    var targetEl = e.target && typeof e.target.closest === 'function' ? e.target : null;
    if (targetEl && targetEl.closest('a, button, input, textarea')) return;
    spawnDisc(e.clientX, e.clientY);
  });
})();
