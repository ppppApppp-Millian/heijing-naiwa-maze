/* Pixel chickens strolling and pecking on the Minecraft meadow cover. */
(function () {
  'use strict';

  const canvas = document.getElementById('cover-chicken-canvas');
  const cover = document.getElementById('screen-cover');
  if (!canvas || !cover) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const PIXEL_SCALE = 2;
  const PECK_DURATION = 0.68;
  const STEP_MS = 1000 / 60;
  const COLORS = {
    outline: '#39402a', body: '#fff8df', shade: '#ead9b3', wing: '#e7d5a6', wingDark: '#cdb781',
    comb: '#dd4f3f', combDark: '#6f2b24', beak: '#f3aa3d', beakDark: '#cb7b29', beakOutline: '#5f431e',
    eye: '#28231c', leg: '#e8a33a', foot: '#c4802c'
  };

  let clock = 0;
  let lastNow = 0;
  let lastCssW = 0;
  let lastCssH = 0;
  let logicalW = 0;
  let logicalH = 0;
  let rngState = 0x51A7C0DE;

  function random() {
    rngState = (Math.imul(rngState, 1664525) + 1013904223) >>> 0;
    return rngState / 4294967296;
  }
  function range(min, max) { return min + random() * (max - min); }

  // Hand-placed across the grassy front of the meadow; they slowly wander around
  // these lanes, sometimes walking behind the opaque pixel panels and back out.
  const chickens = [
    { xf: 0.064, yf: 0.842, dir: 1, speed: 8.2, initial: 0.72 },
    { xf: 0.154, yf: 0.902, dir: -1, speed: 7.0, initial: 1.48 },
    { xf: 0.254, yf: 0.866, dir: 1, speed: 9.0, initial: 2.08 },
    { xf: 0.742, yf: 0.858, dir: -1, speed: 8.4, initial: 1.08 },
    { xf: 0.842, yf: 0.904, dir: 1, speed: 7.4, initial: 1.78 },
    { xf: 0.930, yf: 0.838, dir: -1, speed: 9.4, initial: 2.58 }
  ].map(function (spec, index) {
    return {
      id: index, xf: spec.xf, yf: spec.yf, dir: spec.dir, speed: spec.speed, initial: spec.initial,
      x: 0, y: 0, placed: false, state: 'walk', timer: spec.initial, peckT: 0, peckCount: 0,
      headDrop: 0, stepClock: index * 0.37, walkFrame: 0
    };
  });

  function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }

  function ensureSize() {
    const cssW = cover.clientWidth || window.innerWidth || 390;
    const cssH = cover.clientHeight || window.innerHeight || 844;
    const wantW = Math.max(160, Math.round(cssW / PIXEL_SCALE));
    const wantH = Math.max(140, Math.round(cssH / PIXEL_SCALE));
    if (cssW === lastCssW && cssH === lastCssH && canvas.width === wantW && canvas.height === wantH) return;
    const oldW = logicalW || wantW;
    lastCssW = cssW;
    lastCssH = cssH;
    logicalW = wantW;
    logicalH = wantH;
    canvas.width = logicalW;
    canvas.height = logicalH;
    ctx.imageSmoothingEnabled = false;
    for (let i = 0; i < chickens.length; i++) {
      const ch = chickens[i];
      if (!ch.placed) { ch.x = logicalW * ch.xf; ch.placed = true; }
      else { ch.x = ch.x * logicalW / oldW; }
      ch.x = clamp(ch.x, 16, Math.max(16, logicalW - 16));
      ch.y = logicalH * ch.yf;
    }
  }

  function peckDrop(t) {
    if (t < 0.16) return 0;
    if (t < 0.30) return Math.round(((t - 0.16) / 0.14) * 7);
    if (t < 0.44) return 7;
    if (t < 0.62) return Math.round(((0.62 - t) / 0.18) * 7);
    return 0;
  }

  function startWalk(ch, duration) {
    ch.state = 'walk';
    ch.timer = duration === undefined ? range(2.7, 6.2) : duration;
    ch.peckT = 0;
    ch.peckCount = 0;
    ch.headDrop = 0;
  }

  function update(dt) {
    clock += dt;
    for (let i = 0; i < chickens.length; i++) {
      const ch = chickens[i];
      ch.headDrop = 0;
      if (ch.state === 'walk') {
        ch.x += ch.dir * ch.speed * dt;
        ch.stepClock += dt * (5.7 + ch.speed * 0.14);
        ch.walkFrame = Math.floor(ch.stepClock) % 2;
        const minX = 17, maxX = Math.max(17, logicalW - 17);
        if (ch.x <= minX) { ch.x = minX; ch.dir = 1; }
        if (ch.x >= maxX) { ch.x = maxX; ch.dir = -1; }
        ch.timer -= dt;
        if (ch.timer <= 0) { ch.state = 'idle'; ch.timer = range(0.45, 1.55); ch.headDrop = 0; }
      } else if (ch.state === 'idle') {
        ch.stepClock += dt * 1.5;
        ch.timer -= dt;
        if (ch.timer <= 0) {
          if (random() < 0.9) {
            ch.state = 'peck';
            ch.peckT = 0;
            ch.peckCount = 1 + Math.floor(random() * 3);
          } else {
            startWalk(ch);
          }
        }
      } else if (ch.state === 'peck') {
        ch.peckT += dt;
        ch.headDrop = peckDrop(ch.peckT);
        if (ch.peckT >= PECK_DURATION) {
          ch.peckT -= PECK_DURATION;
          ch.peckCount -= 1;
          ch.headDrop = 0;
          if (ch.peckCount <= 0) {
            startWalk(ch);
            if (random() < 0.32) ch.dir *= -1;
          }
        }
      }
    }
  }

  function drawChicken(ch) {
    const x = Math.round(ch.x);
    const y = Math.round(ch.y);
    const facing = ch.dir >= 0 ? 1 : -1;
    const walking = ch.state === 'walk';
    const bob = walking && ch.walkFrame ? -1 : 0;
    const drop = ch.state === 'peck' ? ch.headDrop : 0;
    const hx = drop > 0 ? Math.min(3, Math.floor(drop / 2.2)) : 0;
    const hy = drop;

    function part(lx, ly, w, h, color) {
      const sx = facing > 0 ? x + lx : x - lx - w;
      ctx.fillStyle = color;
      ctx.fillRect(Math.round(sx), Math.round(y + ly + bob), w, h);
    }

    // Soft pixel shadow on the grass.
    ctx.fillStyle = 'rgba(25, 44, 29, .24)';
    ctx.fillRect(x - 6, y, 12, 1);
    ctx.fillRect(x - 4, y + 1, 8, 1);

    // Alternating yellow legs while strolling.
    const liftA = walking && ch.walkFrame === 0 ? -1 : 0;
    const liftB = walking && ch.walkFrame === 1 ? -1 : 0;
    part(-3, -3 + liftA, 1, 3 - liftA, COLORS.leg);
    part(-2, -1 + liftA, 2, 1, COLORS.foot);
    part(0, -3 + liftB, 1, 3 - liftB, COLORS.leg);
    part(1, -1 + liftB, 2, 1, COLORS.foot);

    // Dark pixel silhouette keeps the cream chicken readable on every grass tile.
    part(-5, -9, 10, 7, COLORS.outline);
    part(-7, -9, 2, 5, COLORS.outline);
    part(0, -13, 7, 6, COLORS.outline);
    part(0, -9, 7, 4, COLORS.outline);
    part(2, -15, 3, 2, COLORS.combDark);
    part(6 + hx, -11 + hy, 3, 3, COLORS.beakOutline);
    part(5 + hx, -8 + hy, 2, 3, COLORS.combDark);

    // Cream body, belly shade, fluffy tail and wing.
    part(-4, -8, 8, 5, COLORS.body);
    part(-6, -8, 2, 4, COLORS.body);
    part(-4, -4, 8, 1, COLORS.shade);
    part(-2, -7, 4, 3, COLORS.wing);
    part(-1, -6, 2, 1, COLORS.wingDark);

    // Head follows the peck arc: stretch forward and dip until the beak taps the ground.
    part(1 + hx, -12 + hy, 5, 4, COLORS.body);
    part(1 + hx, -9 + hy, 5, 3, COLORS.body);
    part(0 + hx, -9 + hy, 1, 2, COLORS.body);
    part(6 + hx, -10 + hy, 2, 2, COLORS.beak);
    part(8 + hx, -10 + hy, 1, 1, COLORS.beakDark);
    part(2 + hx, -14 + hy, 2, 2, COLORS.comb);
    part(5 + hx, -8 + hy, 1, 2, COLORS.comb);
    part(4 + hx, -11 + hy, 1, 1, COLORS.eye);

    // A single pale feather glint.
    part(-3, -8, 1, 1, '#ffffff');
  }

  function draw() {
    ctx.clearRect(0, 0, logicalW, logicalH);
    for (let i = 0; i < chickens.length; i++) drawChicken(chickens[i]);
  }

  function frame(now) {
    window.requestAnimationFrame(frame);
    if (!cover.classList.contains('active')) { lastNow = now; return; }
    ensureSize();
    if (!lastNow) lastNow = now;
    const dt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000));
    lastNow = now;
    update(dt);
    draw();
  }

  window.HeijingCoverChickens = {
    getState: function () {
      return {
        active: cover.classList.contains('active'),
        width: logicalW,
        height: logicalH,
        pixelScale: PIXEL_SCALE,
        moving: chickens.filter(function (c) { return c.state === 'walk'; }).length,
        pecking: chickens.filter(function (c) { return c.state === 'peck'; }).length,
        maxHeadDrop: Math.max.apply(null, chickens.map(function (c) { return c.headDrop; })),
        chickens: chickens.map(function (c) {
          return { x: Number(c.x.toFixed(2)), y: c.y, dir: c.dir, state: c.state, headDrop: c.headDrop, timer: Number(c.timer.toFixed(2)) };
        })
      };
    }
  };

  window.requestAnimationFrame(frame);
})();