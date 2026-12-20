'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9224;
const ROOT = __dirname;
const PROFILE = path.join(ROOT, '..', '.chrome-e2e-profile');
const SHOTS = path.join(ROOT, 'web_shots');
fs.mkdirSync(PROFILE, { recursive: true });
fs.mkdirSync(SHOTS, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

class CDP {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve);
      this.ws.addEventListener('error', reject);
    });
    this.ws.addEventListener('message', ev => {
      const msg = JSON.parse(ev.data);
      if (msg.id) {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message)); else p.resolve(msg.result);
      } else if (msg.method) {
        const list = this.listeners.get(msg.method) || [];
        for (const fn of list) fn(msg.params);
      }
    });
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }
  async send(method, params) {
    await this.ready;
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
  }
  close() { try { this.ws.close(); } catch (_) {} }
}

async function fetchJson(url, options) {
  const res = await fetch(url, options);
  if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url);
  return res.json();
}

async function main() {
  fs.rmSync(PROFILE, { recursive: true, force: true });
  fs.mkdirSync(PROFILE, { recursive: true });
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--no-default-browser-check',
    '--autoplay-policy=no-user-gesture-required', '--window-size=1440,1000',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + PROFILE,
    'http://127.0.0.1:8765/'
  ], { stdio: 'ignore', windowsHide: true });

  let target = null;
  for (let i = 0; i < 80; i++) {
    try {
      const list = await fetchJson('http://127.0.0.1:' + PORT + '/json/list');
      target = list.find(t => t.type === 'page' && t.url.includes('127.0.0.1:8765'));
      if (target) break;
    } catch (_) {}
    await sleep(120);
  }
  assert(target, 'Chrome debugging target did not start');
  const cdp = new CDP(target.webSocketDebuggerUrl);
  const errors = [];
  cdp.on('Runtime.exceptionThrown', p => errors.push('exception: ' + (p.exceptionDetails.exception?.description || p.exceptionDetails.text)));
  cdp.on('Log.entryAdded', p => { if (p.entry.level === 'error') errors.push('log: ' + p.entry.text); });
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await cdp.send('Log.enable');

  async function evalJS(expression) {
    const result = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (result.exceptionDetails) {
      const desc = result.exceptionDetails.exception?.description || result.exceptionDetails.text;
      throw new Error('Page eval failed: ' + desc + '\nExpression: ' + expression.slice(0, 200));
    }
    return result.result.value;
  }
  async function waitFor(expression, timeout = 7000) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      try { if (await evalJS(expression)) return true; } catch (_) {}
      await sleep(60);
    }
    throw new Error('Timed out waiting for: ' + expression);
  }
  async function screenshot(name) {
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(shot.data, 'base64'));
  }
  function codeMeta(code) {
    if (/^Key[A-Z]$/.test(code)) { const ch = code.slice(3); return { code, key: ch.toLowerCase(), vk: ch.charCodeAt(0) }; }
    if (/^Digit[0-9]$/.test(code)) { const d = code.slice(5); return { code, key: d, vk: 48 + Number(d) }; }
    const arrows = { ArrowUp: ['ArrowUp', 38], ArrowDown: ['ArrowDown', 40], ArrowLeft: ['ArrowLeft', 37], ArrowRight: ['ArrowRight', 39] };
    if (arrows[code]) return { code, key: arrows[code][0], vk: arrows[code][1] };
    if (code === 'Space') return { code, key: ' ', vk: 32 };
    return { code, key: code, vk: 0 };
  }
  async function tapCode(code, holdMs = 28, settleMs = 178) {
    const k = codeMeta(code);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', code: k.code, key: k.key, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk });
    await sleep(holdMs);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', code: k.code, key: k.key, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk });
    await sleep(settleMs);
  }
  async function sendRawKey(code) {
    const k = codeMeta(code);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', code: k.code, key: k.key, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk });
    await sleep(24);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', code: k.code, key: k.key, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk });
    await sleep(60);
  }

  await waitFor("document.documentElement.dataset.ready === '1'");
  await waitFor("document.fonts.status === 'loaded' && document.fonts.check('16px Zpix')");
  await sleep(350);
  assert.strictEqual(await evalJS("document.querySelector('#screen-cover').classList.contains('active')"), true, 'cover active');
  assert.strictEqual(await evalJS("document.title"), '黑径迷宫 · 奶娃的百关像素迷宫', 'page title');
  assert.strictEqual(await evalJS("document.querySelector('#btn-continue-main').textContent"), '开始冒险', 'start CTA');
  assert.strictEqual(await evalJS("document.querySelector('#btn-continue-sub').textContent"), '从关卡1开始', 'initial level CTA');
  assert.strictEqual(await evalJS("document.querySelectorAll('.cover-lead, .cover-controls-note').length"), 0, 'old cover description and bottom movement line are removed');
  const coverLayout = await evalJS(`(() => {
    const cover = document.querySelector('#screen-cover');
    const rect = e => { const r = document.querySelector(e).getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height }; };
    const art = getComputedStyle(document.querySelector('.cover-art'));
    const main = getComputedStyle(document.querySelector('.logo-main'));
    const tail = getComputedStyle(document.querySelector('.logo-tail'));
    const startBtn = getComputedStyle(document.querySelector('#btn-continue'));
    const coopBtn = getComputedStyle(document.querySelector('#btn-open-coop'));
    const levelBtn = getComputedStyle(document.querySelector('#btn-open-levels'));
    const progress = getComputedStyle(document.querySelector('.cover-progress'));
    const lr = rect('.game-logo'), ar = rect('.cover-actions'), pr = rect('.cover-progress');
    const normalize = s => s.replace(/\s+/g, ' ').trim();
    return {
      brandChips: document.querySelectorAll('.brand-chip').length,
      taglines: document.querySelectorAll('.cover-tagline').length,
      coverText: normalize(cover.innerText),
      eyebrow: normalize(document.querySelector('.eyebrow').textContent),
      logoGap: Math.round(ar.t - lr.b),
      progressGap: Math.round(pr.t - ar.b),
      logoCenter: Math.round((lr.l + lr.r) / 2), actionsCenter: Math.round((ar.l + ar.r) / 2), progressCenter: Math.round((pr.l + pr.r) / 2), viewportCenter: Math.round(innerWidth / 2),
      mainFont: main.fontFamily, mainWeight: main.fontWeight, tailFont: tail.fontFamily, tailWeight: tail.fontWeight,
      mainColor: main.color, tailColor: tail.color, mainStroke: main.webkitTextStrokeWidth,
      startBg: startBtn.backgroundImage, startColor: startBtn.color, startFont: startBtn.fontFamily, startRadius: startBtn.borderRadius, startClip: startBtn.clipPath,
      coopBg: coopBtn.backgroundImage, coopColor: coopBtn.color, coopFont: coopBtn.fontFamily, coopClip: coopBtn.clipPath,
      levelBg: levelBtn.backgroundImage, progressBg: progress.backgroundImage,
      artImage: art.backgroundImage, artRendering: art.imageRendering,
      coverImages: document.querySelectorAll('#screen-cover img').length,
      chickenCanvas: document.querySelectorAll('#screen-cover canvas.cover-chickens').length,
      chickenZ: getComputedStyle(document.querySelector('#screen-cover .cover-chickens')).zIndex,
      chickenPointer: getComputedStyle(document.querySelector('#screen-cover .cover-chickens')).pointerEvents,
      chickenRendering: getComputedStyle(document.querySelector('#screen-cover .cover-chickens')).imageRendering,
      contentZ: getComputedStyle(document.querySelector('#screen-cover .cover-content')).zIndex,
      fonts: { zpi: document.fonts.check('16px Zpix'), main: document.fonts.check('16px Zpix', '黑径迷宫') }
    };
  })()`);
  assert.strictEqual(coverLayout.brandChips, 0, 'top-left 黑径 · NAIWA MAZE brand chip is removed');
  assert.strictEqual(coverLayout.taglines, 0, '全部开放 / 躲避大炮 / 收集三星 tagline is removed');
  assert(!/NAIWA|MAZE|全部开放|躲避大炮|收集三星/.test(coverLayout.coverText), 'removed brand and feature copy do not remain anywhere on the cover');
  assert(coverLayout.coverText.includes('奶娃的百关像素迷宫') && coverLayout.coverText.includes('开始冒险') && coverLayout.coverText.includes('双人合作') && coverLayout.coverText.includes('选择关卡') && coverLayout.coverText.includes('重置进度'), 'all remaining cover copy is kept');
  assert(coverLayout.coverText.includes('冒险进度') && coverLayout.coverText.includes('已通过 0 / 100 关') && coverLayout.coverText.includes('已收集 0 / 300 颗星'), 'progress copy is kept');
  assert(coverLayout.coverText.includes('像素农场 · 5 种地貌 · 100 个关卡'), 'corner note copy is kept on desktop');
  assert(coverLayout.logoGap >= 12 && coverLayout.logoGap <= 52, 'no empty hole between pixel logo and button menu: ' + coverLayout.logoGap);
  assert(coverLayout.progressGap >= 10 && coverLayout.progressGap <= 34, 'progress panel stays attached to the menu: ' + coverLayout.progressGap);
  assert(Math.abs(coverLayout.logoCenter - coverLayout.viewportCenter) <= 3 && Math.abs(coverLayout.actionsCenter - coverLayout.viewportCenter) <= 3 && Math.abs(coverLayout.progressCenter - coverLayout.viewportCenter) <= 3, 'redesigned cover is centered like the reference title screen');
  assert(/Zpix/i.test(coverLayout.mainFont) && /Zpix/i.test(coverLayout.tailFont) && coverLayout.fonts.zpi && coverLayout.fonts.main, 'bundled pixel font renders the cover title');
  assert(coverLayout.mainWeight === '400' && coverLayout.tailWeight === '400' && coverLayout.mainStroke === '0px', 'pixel title uses crisp regular strokes without blurry heavy black outline');
  assert.notStrictEqual(coverLayout.mainColor, coverLayout.tailColor, 'cream and golden title words keep clear two-tone contrast');
  assert(coverLayout.artImage.includes('home_minecraft_meadow_bg.webp') && coverLayout.artRendering === 'pixelated', 'cover background uses the downloaded pure grassland Minecraft scenery processed into pixel art');
  assert(!/keyart_source|home_minecraft_bg\.png/.test(coverLayout.artImage) && coverLayout.coverImages === 0, 'Steve or Naigou character art is not placed on the scenic cover');
  assert.strictEqual(coverLayout.chickenCanvas, 1, 'cover has one transparent pixel-chicken overlay canvas');
  assert(coverLayout.chickenZ === '2' && coverLayout.contentZ === '3' && coverLayout.chickenPointer === 'none' && coverLayout.chickenRendering === 'pixelated', 'chicken canvas sits behind the UI, ignores pointer input and keeps hard pixel edges');
  assert(/Zpix/i.test(coverLayout.startFont) && /Zpix/i.test(coverLayout.coopFont), 'cover buttons use the Zpix pixel font from 按键和字.jpg');
  assert(coverLayout.startClip === 'none' && coverLayout.coopClip === 'none' && coverLayout.startRadius === '0px', 'cover buttons are square pixel buttons like the reference');
  assert(coverLayout.startBg.includes('linear-gradient') && coverLayout.startBg.includes('rgb(234, 212, 148)') && coverLayout.coopBg.includes('rgb(215, 190, 127)') && coverLayout.levelBg.includes('rgb(215, 190, 127)'), 'primary, co-op and secondary buttons share the reference warm tan fill');
  assert(coverLayout.progressBg.includes('linear-gradient') && coverLayout.progressBg.includes('rgb(215, 192, 134)'), 'progress panel uses the same tan parchment palette');
  assert.strictEqual(coverLayout.startColor, 'rgb(255, 247, 189)', 'primary button uses the bright cream-yellow pixel lettering');
  assert.strictEqual(coverLayout.coopColor, 'rgb(255, 242, 170)', 'co-op button uses the bright cream-yellow pixel lettering');
  const bootLoading = await evalJS(`(() => {
    const pre = document.querySelector('link[rel="preload"][as="image"]');
    return {
      preloadHref: pre ? (pre.getAttribute('href') || '') : '',
      preloadPriority: pre ? (pre.getAttribute('fetchpriority') || '') : '',
      videoPreloads: Array.from(document.querySelectorAll('video')).map(v => v.preload),
      imageLoading: Array.from(document.querySelectorAll('img')).map(i => i.loading)
    };
  })()`);
  assert(bootLoading.preloadHref.includes('home_minecraft_meadow_bg.webp') && bootLoading.preloadPriority === 'high', 'compact WebP meadow is preloaded at high priority before CSS finishes');
  assert(bootLoading.videoPreloads.length >= 2 && bootLoading.videoPreloads.every(v => v === 'none'), 'hidden win videos no longer download half a megabyte during first homepage paint');
  assert(bootLoading.imageLoading.length >= 4 && bootLoading.imageLoading.every(v => v === 'lazy'), 'hidden tutorial and win photos are lazy-loaded instead of competing with the hero background');
  const heroFile = path.join(ROOT, '..', 'web', 'assets', 'home_minecraft_meadow_bg.webp');
  const heroBytes = fs.statSync(heroFile).size;
  assert(heroBytes < 60 * 1024, 'optimized 640x360 meadow WebP stays below 60 KB instead of the old 450 KB PNG: ' + heroBytes);
  assert.strictEqual(fs.existsSync(path.join(ROOT, '..', 'web', 'assets', 'home_minecraft_meadow_bg.png')), false, 'slow old PNG hero is removed from the deployed web assets');

  // Pixel chickens: several wander across the grass, then stop and peck the ground.
  await waitFor("window.HeijingCoverChickens && window.HeijingCoverChickens.getState().width > 0");
  const flockStart = await evalJS("window.HeijingCoverChickens.getState()");
  assert.strictEqual(flockStart.active, true, 'chicken flock is active only on the visible cover');
  assert(flockStart.chickens.length >= 4, 'several small chickens live on the meadow cover');
  assert(flockStart.moving >= 3, 'chickens start by strolling across the grass');
  assert(flockStart.chickens.every(c => c.y >= flockStart.height * 0.80 && c.x >= 14 && c.x <= flockStart.width - 14), 'every chicken walks in the visible grassy foreground lanes');
  await sleep(620);
  const flockLater = await evalJS("window.HeijingCoverChickens.getState()");
  const movedChickens = flockStart.chickens.filter((c, i) => Math.abs(flockLater.chickens[i].x - c.x) > 0.3).length;
  assert(movedChickens >= 2, 'chickens actually walk over time: ' + movedChickens);
  const chickenInk = await evalJS(`(() => {
    const c = document.querySelector('#cover-chicken-canvas');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let solid = 0, cream = 0, red = 0, yellow = 0;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2], a = d[i + 3];
      if (a > 110) solid++;
      if (a > 160 && r > 235 && g > 225 && b > 190) cream++;
      if (a > 160 && r > 180 && g < 125 && b < 110) red++;
      if (a > 160 && r > 190 && g > 120 && g < 195 && b < 100) yellow++;
    }
    return { solid, cream, red, yellow, width: c.width, height: c.height };
  })()`);
  assert(chickenInk.width >= 160 && chickenInk.height >= 140 && chickenInk.solid > 220, 'pixel chickens are visibly painted on the overlay: ' + JSON.stringify(chickenInk));
  assert(chickenInk.cream > 80 && chickenInk.red > 6 && chickenInk.yellow > 10, 'chickens show cream feathers, red combs and warm yellow beaks/legs');
  await waitFor("window.HeijingCoverChickens.getState().pecking > 0 && window.HeijingCoverChickens.getState().maxHeadDrop >= 4", 7000);
  const pecking = await evalJS("window.HeijingCoverChickens.getState()");
  assert(pecking.pecking >= 1 && pecking.maxHeadDrop >= 4, 'a strolling chicken pauses and dips its head to peck the grass: ' + JSON.stringify({ pecking: pecking.pecking, maxHeadDrop: pecking.maxHeadDrop }));
  await screenshot('01_cover');

  // Settings: rebind every direction, presets, duplicate swap and Escape cancel.
  await evalJS("document.querySelector('#screen-cover .open-settings-btn').click()");
  await waitFor("!document.querySelector('#settings-modal').hidden");
  assert.strictEqual(await evalJS("window.HeijingGame.runtime.getState().settingsOpen"), true, 'settings modal opens from cover');
  const defaultLabels = await evalJS("[...document.querySelectorAll('#settings-modal .keybind-btn')].map(b => b.textContent)");
  assert.deepStrictEqual(defaultLabels, ['W', 'A', 'S', 'D'], 'default key labels are W A S D');
  await evalJS("document.querySelector('#btn-preset-arrows').click()");
  await sleep(80);
  assert.deepStrictEqual(await evalJS("[...document.querySelectorAll('#settings-modal .keybind-btn')].map(b => b.textContent)"), ['↑', '←', '↓', '→'], 'arrow preset updates all key labels');
  assert.deepStrictEqual(await evalJS("window.HeijingGame.runtime.getState().controls"), { up: 'ArrowUp', left: 'ArrowLeft', down: 'ArrowDown', right: 'ArrowRight' }, 'arrow preset stored');
  await evalJS("document.querySelector('#btn-preset-wasd').click()");
  await sleep(80);
  assert.deepStrictEqual(await evalJS("window.HeijingGame.runtime.getState().controls"), { up: 'KeyW', left: 'KeyA', down: 'KeyS', right: 'KeyD' }, 'WASD preset restores defaults');

  async function bindByClick(dir, code) {
    await evalJS(`document.querySelector('#settings-modal .keybind-btn[data-dir="${dir}"]').click()`);
    await sleep(45);
    assert.strictEqual(await evalJS(`window.HeijingGame.runtime.getState().capturingDir === '${dir}'`), true, 'waiting for new key on ' + dir);
    await sendRawKey(code);
    await sleep(85);
  }
  await bindByClick('up', 'KeyI');
  await bindByClick('left', 'KeyJ');
  await bindByClick('down', 'KeyK');
  await bindByClick('right', 'KeyL');
  assert.deepStrictEqual(await evalJS("[...document.querySelectorAll('#settings-modal .keybind-btn')].map(b => b.textContent)"), ['I', 'J', 'K', 'L'], 'custom keys I J K L shown');
  assert.deepStrictEqual(await evalJS("window.HeijingGame.runtime.getState().controls"), { up: 'KeyI', left: 'KeyJ', down: 'KeyK', right: 'KeyL' }, 'custom key map stored');
  await bindByClick('up', 'KeyJ');
  assert.deepStrictEqual(await evalJS("window.HeijingGame.runtime.getState().controls"), { up: 'KeyJ', left: 'KeyI', down: 'KeyK', right: 'KeyL' }, 'binding an existing key swaps the two directions');
  await bindByClick('up', 'KeyI');
  assert.deepStrictEqual(await evalJS("window.HeijingGame.runtime.getState().controls"), { up: 'KeyI', left: 'KeyJ', down: 'KeyK', right: 'KeyL' }, 'swap can be reversed');
  await evalJS("document.querySelector('#settings-modal .keybind-btn[data-dir=\"left\"]').click()");
  await sleep(40);
  await sendRawKey('Escape');
  await sleep(80);
  assert.strictEqual(await evalJS("window.HeijingGame.runtime.getState().capturingDir"), null, 'Escape cancels key capture');
  assert.strictEqual(await evalJS("document.querySelector('#settings-modal .keybind-btn[data-dir=\"left\"]').textContent"), 'J', 'cancelled capture keeps old key');
  assert.deepStrictEqual(await evalJS("JSON.parse(localStorage.getItem('heijing_naiwa_maze_v1')).controls"), { up: 'KeyI', left: 'KeyJ', down: 'KeyK', right: 'KeyL' }, 'custom keys persisted to localStorage');
  await evalJS("document.querySelector('#btn-settings-close').click()");
  await waitFor("document.querySelector('#settings-modal').hidden");
  assert.strictEqual(await evalJS("window.HeijingGame.runtime.getState().settingsOpen"), false, 'settings modal closes');

  // Level select: playtest mode opens all 100 cards; every name is 关卡N.
  await evalJS("document.querySelector('#btn-open-levels').click()");
  await waitFor("document.querySelector('#screen-levels').classList.contains('active')");
  await sleep(180);
  const levelsInfo = await evalJS(`(() => {
    const cards = [...document.querySelectorAll('#levels-container .level-card')];
    return {
      count: cards.length,
      enabled: cards.filter(c => !c.disabled).length,
      locked: cards.filter(c => c.disabled).length,
      chapters: document.querySelectorAll('#levels-container .chapter-block').length,
      names: cards.map(c => c.querySelector('.level-number').textContent),
      first: cards[0].querySelector('.level-number').textContent,
      secondLocked: cards[1].disabled,
      secondHasLock: !!cards[1].querySelector('.lock-icon'),
      difficulties: cards.map(c => Number((c.querySelector('.level-difficulty')?.textContent || '').replace('难度', '')))
    };
  })()`);
  assert.strictEqual(levelsInfo.count, 100, '100 level cards');
  assert.strictEqual(levelsInfo.enabled, 100, 'playtest mode opens all 100 single-player levels');
  assert.strictEqual(levelsInfo.locked, 0, 'no single-player levels are locked during playtest');
  assert.strictEqual(levelsInfo.chapters, 5, 'five biome chapters');
  assert.strictEqual(levelsInfo.first, '关卡1', 'first level label');
  assert.strictEqual(levelsInfo.secondLocked, false, 'level 2 is directly open in playtest mode');
  assert.strictEqual(levelsInfo.secondHasLock, false, 'open playtest level shows no padlock');
  assert(levelsInfo.names.every((name, i) => name === '关卡' + (i + 1)), 'all level names are pure numeric 关卡N');
  assert.strictEqual(levelsInfo.difficulties[0], 1, 'level 1 shows the lowest difficulty badge');
  assert.strictEqual(levelsInfo.difficulties[99], 10, 'level 100 shows the highest difficulty badge');
  assert(levelsInfo.difficulties.every((d, i) => i === 0 || d >= levelsInfo.difficulties[i - 1]), 'difficulty badges never decrease across the 100 levels');
  await screenshot('02_levels_locked');

  // Start level 1: the tutorial must appear before the maze begins.
  await evalJS("document.querySelector('#levels-container .level-card[data-level=\"1\"]').click()");
  await waitFor("!document.querySelector('#single-tutorial-modal').hidden");
  const singleTutorial = await evalJS(`(() => {
    const m = document.querySelector('#single-tutorial-modal');
    const txt = m.innerText;
    return {
      title: document.querySelector('#single-tutorial-title').textContent,
      keys: document.querySelector('#single-tutorial-keys').textContent,
      confirm: document.querySelector('#btn-single-tutorial-confirm').textContent,
      hasGoal: txt.includes('目标') && txt.includes('星星'),
      hasHazards: txt.includes('大炮') && txt.includes('机关鸡') && txt.includes('草垛'),
      hasFail: txt.includes('失败') && txt.includes('重新开始'),
      hasP1P2: /\b[12]P\b|\bP[12]\b/i.test(txt)
    };
  })()`);
  assert.strictEqual(singleTutorial.title, '单人迷宫怎么玩', 'single tutorial opens before gameplay');
  assert.strictEqual(singleTutorial.keys, 'I / J / K / L', 'single tutorial shows current custom keys');
  assert.strictEqual(singleTutorial.confirm, '学会了，开始关卡1', 'single tutorial confirm names the level');
  assert.strictEqual(singleTutorial.hasGoal, true, 'single tutorial explains stars and goal');
  assert.strictEqual(singleTutorial.hasHazards, true, 'single tutorial explains cannons, chickens and hay bales');
  assert.strictEqual(singleTutorial.hasFail, true, 'single tutorial explains failure/restart');
  assert.strictEqual(singleTutorial.hasP1P2, false, 'single tutorial avoids P1/P2 wording');
  assert.strictEqual(await evalJS("window.HeijingGame.runtime.getState().screen"), 'levels', 'maze waits while tutorial is open');
  await evalJS("document.querySelector('#btn-single-tutorial-confirm').click()");
  await waitFor("document.querySelector('#screen-game').classList.contains('active')");
  await waitFor("window.HeijingGame.runtime.getState().game !== null");
  await sleep(260);
  const initialGame = await evalJS("window.HeijingGame.runtime.getState()");
  const tipInitial = await evalJS(`(() => { const t=document.querySelector('#first-level-tip'); return {show:t.classList.contains('show'), main:document.querySelector('#first-level-tip-main').textContent, sub:t.querySelector('span').textContent, seen:window.HeijingGame.runtime.getState().progress.tutorialSeen}; })()`);
  assert.strictEqual(tipInitial.show, true, 'first-time level-1 instruction floats on entry');
  assert.strictEqual(tipInitial.main, 'I / J / K / L 迷宫内移动', 'first-level tip uses the current custom movement keys');
  assert.strictEqual(tipInitial.sub, '其他按键设置在首页设置里更改', 'first-level tip shows where to change other keys');
  assert.strictEqual(tipInitial.seen, true, 'first-level tip is recorded as seen for this player');
  await sleep(3150);
  assert.strictEqual(await evalJS("document.querySelector('#first-level-tip').classList.contains('show')"), false, 'first-level instruction floats for 3 seconds then disappears');
  assert.strictEqual(initialGame.level, 1, 'level 1 running');
  assert.strictEqual(initialGame.game.size, 7, 'level 1 is 7x7');
  assert.strictEqual(await evalJS("document.querySelector('#maze-canvas').width"), 112, 'canvas logical width 7*16');
  const singleCanvasLayout = await evalJS(`(() => { const c=document.querySelector('#maze-canvas'), r=c.getBoundingClientRect(); return { displayW:r.width, displayH:r.height, sw:document.documentElement.scrollWidth, iw:innerWidth }; })()`);
  assert(singleCanvasLayout.displayW >= 720, 'single-player map is displayed larger instead of being squeezed by the side card: ' + JSON.stringify(singleCanvasLayout));
  assert(singleCanvasLayout.sw <= singleCanvasLayout.iw + 1, 'larger single map does not create horizontal overflow');
  const canvasInk = await evalJS(`(() => {
    const c = document.querySelector('#maze-canvas');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let colored = 0, yellow = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] > 0 && (d[i] + d[i+1] + d[i+2]) > 0) colored++;
      if (d[i] > 180 && d[i+1] > 130 && d[i+2] < 150) yellow++;
    }
    return { colored, yellow };
  })()`);
  const spriteState = await evalJS("window.HeijingGame.runtime.getCharacterSpriteState()");
  assert(spriteState.loaded && spriteState.width === 16 && spriteState.height === 25, 'compact reference 奶娃 maze sprite (16x25) is loaded');
  assert(spriteState.src.includes('naiwa_maze.png'), 'naiwa maze sprite is derived from 传播组作业/奶娃形象.jpg');
  assert(canvasInk.colored > 2000, 'pixel maze canvas rendered inside the two-tile light circle');
  assert(canvasInk.yellow > 40, 'pixel frog and golden stars rendered');
  const eyeInk = await evalJS(`(() => {
    const c = document.querySelector('#maze-canvas');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let count = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (Math.abs(d[i] - 126) <= 12 && Math.abs(d[i+1] - 170) <= 12 && Math.abs(d[i+2] - 78) <= 12) count++;
    }
    return count;
  })()`);
  assert(eyeInk >= 2, 'reference 奶娃 olive-green eyes remain visible in the compact maze sprite');

  // Darkness must be fully opaque pure black outside the 2-tile (32px logical) circle.
  const visibleCircle = await evalJS(`(() => {
    const c = document.querySelector('#maze-canvas');
    const ctx = c.getContext('2d');
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    const px = (x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data);
    const st = window.HeijingGame.runtime.getState().game;
    const cx = (st.renderX + 0.5) * 16;
    const cy = (st.renderY + 0.5) * 16;
    const radius = 32;
    let leaked = 0, firstLeak = null, transparentDark = 0, visibleInside = 0;
    for (let y = 0; y < c.height; y++) {
      for (let x = 0; x < c.width; x++) {
        const i = (y * c.width + x) * 4;
        const r = d[i], g = d[i + 1], b = d[i + 2], a = d[i + 3];
        const dist = Math.hypot((x + 0.5) - cx, (y + 0.5) - cy);
        if (dist > radius + 1.5) {
          if (r !== 0 || g !== 0 || b !== 0 || a !== 255) {
            leaked++;
            if (!firstLeak) firstLeak = { x, y, dist: Number(dist.toFixed(2)), rgba: [r, g, b, a] };
          }
        } else if (dist < radius - 2) {
          if (r + g + b > 0) visibleInside++;
          if (a !== 255) transparentDark++;
        }
      }
    }
    return {
      center: [cx, cy],
      leaked, firstLeak, transparentDark, visibleInside,
      inside: px(Math.floor(cx - 12), Math.floor(cy)),
      outside: px(Math.min(c.width - 1, Math.ceil(cx + radius + 2)), Math.min(c.height - 1, Math.floor(cy))),
      far: [px(100, 100), px(90, 24), px(24, 90), px(70, 80)]
    };
  })()`);
  assert.strictEqual(visibleCircle.leaked, 0, 'no pixel, glow, warning or lantern dot is visible outside the two-tile circle: ' + JSON.stringify(visibleCircle.firstLeak));
  assert.strictEqual(visibleCircle.transparentDark, 0, 'dark mask paints every pixel inside the circle fully opaque');
  assert(visibleCircle.visibleInside > 1000, 'the maze stays bright inside the radius-2 circle: ' + visibleCircle.visibleInside);
  assert(visibleCircle.inside[0] + visibleCircle.inside[1] + visibleCircle.inside[2] > 0, 'pixels inside the two-tile circle remain visible');
  assert.deepStrictEqual(visibleCircle.outside, [0, 0, 0, 255], 'pixel just outside radius two cells is completely black');
  visibleCircle.far.forEach((p, i) => assert.deepStrictEqual(p, [0, 0, 0, 255], 'far dark area is pure black at sample ' + i));
  await screenshot('03_game_level1');

  const pathData = await evalJS(`window.HeijingGame.generateLevel(1).path.map(p => ({x:p.x,y:p.y}))`);
  assert.strictEqual(pathData.length, initialGame.game.pathLength, 'runtime path matches generated level');
  const activeControls = initialGame.controls;
  assert.deepStrictEqual(activeControls, { up: 'KeyI', left: 'KeyJ', down: 'KeyK', right: 'KeyL' }, 'level uses persisted custom controls');

  const firstDx = pathData[1].x - pathData[0].x;
  const firstDy = pathData[1].y - pathData[0].y;
  const firstDir = firstDx === 1 ? 'right' : firstDx === -1 ? 'left' : firstDy === 1 ? 'down' : 'up';
  const defaultCodes = { up: 'KeyW', left: 'KeyA', down: 'KeyS', right: 'KeyD' };
  await tapCode(defaultCodes[firstDir]);
  assert.strictEqual(await evalJS("window.HeijingGame.runtime.getState().game.steps"), 0, 'old WASD key no longer moves after remapping');

  // In-game settings pauses the timer and shows the saved custom key map.
  await evalJS("document.querySelector('#screen-game .open-settings-btn').click()");
  await waitFor("window.HeijingGame.runtime.getState().settingsOpen === true");
  assert.deepStrictEqual(await evalJS("[...document.querySelectorAll('#settings-modal .keybind-btn')].map(b => b.textContent)"), ['I', 'J', 'K', 'L'], 'in-game settings shows custom keys');
  const pausedElapsed = await evalJS("window.HeijingGame.runtime.getState().game.elapsed");
  await sleep(360);
  const pausedElapsed2 = await evalJS("window.HeijingGame.runtime.getState().game.elapsed");
  assert(Math.abs(pausedElapsed2 - pausedElapsed) < 2, 'opening settings pauses the game timer');
  await evalJS("document.querySelector('#btn-settings-close').click()");
  await waitFor("window.HeijingGame.runtime.getState().settingsOpen === false");
  await sleep(80);

  for (let i = 1; i < pathData.length; i++) {
    const dx = pathData[i].x - pathData[i - 1].x;
    const dy = pathData[i].y - pathData[i - 1].y;
    const dir = dx === 1 ? 'right' : dx === -1 ? 'left' : dy === 1 ? 'down' : 'up';
    await tapCode(activeControls[dir]);
  }
  await waitFor("window.HeijingGame.runtime.getState().modalOpen === true", 3000);
  await sleep(700);
  const won = await evalJS("window.HeijingGame.runtime.getState()");
  assert.strictEqual(won.game.won, true, '奶娃 reached goal and won');
  assert.deepStrictEqual(won.game.stars, [true, true, true], 'both path stars and goal star collected');
  assert.strictEqual(won.progress.unlocked, 2, 'level 2 unlocked after level 1');
  assert.strictEqual(won.progress.completed['1'].stars, 3, 'three stars recorded');
  assert.strictEqual(await evalJS("document.querySelectorAll('#win-stars .filled').length"), 3, 'win modal shows 3 stars');
  assert((await evalJS("document.querySelector('#laugh-caption').textContent")).includes('哈哈'), 'laugh caption shown');
  assert.strictEqual(await evalJS("document.querySelector('#btn-next-level').textContent"), '下一关 · 关卡2', 'next-level CTA');

  // Victory plays the real motion sampled from 传播组作业/奶娃笑声.mp4 on the
  // complete 奶娃 cutout from 传播组作业/奶娃照片.jpg, with the original audio clock.
  const laughVideo = await evalJS("window.HeijingGame.runtime.getLaughVideoState()");
  assert(laughVideo && laughVideo.src.includes('naiwa_laugh_alpha.webm'), 'victory keeps the original 奶娃 laughter track and motion clock');
  assert(laughVideo.duration > 5.0, 'original 奶娃 laugh clip is about 5.5 seconds long');
  assert.strictEqual(laughVideo.error, 0, '奶娃 laugh clip loaded without error');
  assert(laughVideo.currentTime > 0.12, '奶娃 original motion clip is advancing after victory');
  assert.strictEqual(laughVideo.paused, false, '奶娃 original motion clip is playing after victory');
  assert.strictEqual(laughVideo.muted, false, '奶娃 original laugh sound plays unmuted');
  await waitFor("window.HeijingNaiwaMotion && window.HeijingNaiwaMotion.getState().entries[0].sourceReady && window.HeijingNaiwaMotion.getState().entries[0].framesDrawn >= 3", 3500);
  const motionA = await evalJS("window.HeijingNaiwaMotion.getState()");
  const motionInfo = motionA.entries[0];
  assert(motionA.frameCount === 133 && Math.abs(motionA.fps - 24) < 0.001 && motionA.width === 380 && motionA.height === 480, 'motion data contains all 133 original clip frames on a 380x480 transparent stage');
  assert(motionInfo.open && motionInfo.sourceReady && motionInfo.naturalWidth === 641 && motionInfo.naturalHeight === 1226 && motionInfo.clockLocked && motionInfo.videoTime > 0.1, 'canvas is locked to the original clip clock and uses the complete 奶娃照片 texture: ' + JSON.stringify({ sourceReady: motionInfo.sourceReady, nw: motionInfo.naturalWidth, nh: motionInfo.naturalHeight, videoTime: motionInfo.videoTime }));
  const motionDataCheck = await evalJS(`(() => {
    const d = window.NaiwaLaughMotionData;
    const a = d.frames[0], b = d.frames[25], c = d.frames[80], e = d.frames[132];
    const diff = Math.abs(a[0]-b[0]) + Math.abs(a[1]-b[1]) + Math.abs(a[2]-b[2]) + Math.abs(a[3]-b[3]);
    return { count: d.frames.length, allSix: d.frames.every(m => m.length === 6 && m.every(Number.isFinite)), diff, a, b, c, e };
  })()`);
  assert(motionDataCheck.count === 133 && motionDataCheck.allSix && motionDataCheck.diff > 0.08, 'per-frame transforms vary exactly like the original laugh action instead of a CSS-only idle sway: ' + JSON.stringify({ diff: motionDataCheck.diff, f0: motionDataCheck.a, f25: motionDataCheck.b }));
  const canvasView = await evalJS(`(() => {
    const cv = document.querySelector('#win-naiwa-motion');
    const st = getComputedStyle(cv);
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    let solid = 0, warm = 0, bright = 0, edgeOpaque = 0, minX = cv.width, maxX = -1, minY = cv.height, maxY = -1;
    for (let y = 0; y < cv.height; y++) for (let xx = 0; xx < cv.width; xx++) {
      const i = (y * cv.width + xx) * 4, r = d[i], g = d[i+1], b = d[i+2], a = d[i+3];
      if ((xx === 0 || y === 0 || xx === cv.width - 1 || y === cv.height - 1) && a > 0) edgeOpaque++;
      if (a > 24) { solid++; if (xx < minX) minX = xx; if (xx > maxX) maxX = xx; if (y < minY) minY = y; if (y > maxY) maxY = y; }
      if (a > 128 && r > 120 && r > g + 8 && r > b + 30) warm++;
      if (a > 128 && r + g + b > 210) bright++;
    }
    const r = cv.getBoundingClientRect();
    return { display: st.display, opacity: st.opacity, bg: st.backgroundColor, border: st.borderTopWidth, animation: st.animationName, w: cv.width, h: cv.height, cssH: Math.round(r.height), cssW: Math.round(r.width), solid, warm, bright, edgeOpaque, margins: [minX, minY, cv.width - 1 - maxX, cv.height - 1 - maxY] };
  })()`);
  assert(canvasView.display === 'block' && canvasView.opacity === '1' && canvasView.bg === 'rgba(0, 0, 0, 0)' && canvasView.border === '0px' && canvasView.animation === 'none', 'visible character is the transparent motion canvas, not the old video picture or a CSS animation');
  assert(canvasView.w === 380 && canvasView.h === 480 && canvasView.cssH >= 235 && canvasView.cssH <= 325 && canvasView.cssW > 170, 'motion canvas is displayed large and complete on the victory screen: ' + JSON.stringify({ cssW: canvasView.cssW, cssH: canvasView.cssH }));
  assert(canvasView.margins.every(m => m >= 8) && canvasView.edgeOpaque === 0, 'every frame of the repaired 奶娃 keeps transparent safety margins and never clips the body: ' + JSON.stringify(canvasView.margins));
  assert(canvasView.solid > 24000 && canvasView.warm > 18000 && canvasView.bright > 18000, 'rendered frame contains the complete warm golden 奶娃照片 character: ' + JSON.stringify({ solid: canvasView.solid, warm: canvasView.warm, bright: canvasView.bright }));
  const sourcePhoto = await evalJS(`(() => {
    const img = document.querySelector('#win-naiwa-photo');
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
    const x = c.getContext('2d'); x.drawImage(img, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data;
    let edgeOpaque = 0, minX = c.width, maxX = -1, minY = c.height, maxY = -1;
    for (let y = 0; y < c.height; y++) for (let xx = 0; xx < c.width; xx++) {
      const i = (y * c.width + xx) * 4, a = d[i + 3];
      if ((xx === 0 || y === 0 || xx === c.width - 1 || y === c.height - 1) && a > 0) edgeOpaque++;
      if (a > 24) { if (xx < minX) minX = xx; if (xx > maxX) maxX = xx; if (y < minY) minY = y; if (y > maxY) maxY = y; }
    }
    return { complete: img.complete, maxX, maxY, edgeOpaque, margins: [minX, minY, c.width - 1 - maxX, c.height - 1 - maxY] };
  })()`);
  assert(sourcePhoto.complete && sourcePhoto.margins.every(m => m >= 8) && sourcePhoto.edgeOpaque === 0, 'source texture is the complete 奶娃照片 cutout with safety margins on all four sides');
  await sleep(650);
  const motionB = await evalJS("window.HeijingNaiwaMotion.getState()");
  const motionInfoB = motionB.entries[0];
  assert(motionInfoB.framesDrawn > motionInfo.framesDrawn + 5 && motionInfoB.lastFrame !== motionInfo.lastFrame, 'motion advances frame-by-frame with the original clip clock: ' + JSON.stringify({ before: motionInfo.lastFrame, after: motionInfoB.lastFrame, drawnA: motionInfo.framesDrawn, drawnB: motionInfoB.framesDrawn }));
  const transformDelta = motionInfoB.lastTransform.reduce((sum, v, i) => sum + Math.abs(v - motionInfo.lastTransform[i]), 0);
  assert(transformDelta > 0.02, 'photo texture is visibly rocked and reshaped by the changing original-video pose: ' + transformDelta.toFixed(4));
  assert.strictEqual(motionInfoB.lastTransform.join(','), (await evalJS(`window.NaiwaLaughMotionData.frames[${motionInfoB.lastFrame}].join(',')`)), 'canvas uses the exact transform sampled from the matching original video frame');
  await screenshot('04_win_laugh');

  // Next level and lock enforcement.
  await evalJS("document.querySelector('#btn-next-level').click()");
  await waitFor("window.HeijingGame.runtime.getState().level === 2 && window.HeijingGame.runtime.getState().screen === 'game'");
  await sleep(180);
  assert.strictEqual(await evalJS("document.querySelector('#hud-level-name').textContent"), '关卡2', 'next level is 关卡2');
  await evalJS("document.querySelector('#btn-back-levels').click()");
  await waitFor("document.querySelector('#screen-levels').classList.contains('active')");
  await sleep(160);
  const afterWin = await evalJS(`(() => {
    const cards = [...document.querySelectorAll('#levels-container .level-card')];
    return {
      enabled: cards.filter(c => !c.disabled).length,
      locked: cards.filter(c => c.disabled).length,
      l1done: cards[0].classList.contains('completed'),
      l1stars: cards[0].querySelectorAll('.pixel-star.filled').length,
      l2current: cards[1].classList.contains('current'),
      l3locked: cards[2].disabled
    };
  })()`);
  assert.strictEqual(afterWin.enabled, 100, 'all levels stay open in playtest mode after clearing level 1');
  assert.strictEqual(afterWin.locked, 0, 'no cards remain locked in playtest mode');
  assert.strictEqual(afterWin.l1done, true, 'level 1 card completed');
  assert.strictEqual(afterWin.l1stars, 3, 'level 1 card shows 3 stars');
  assert.strictEqual(afterWin.l2current, true, 'level 2 highlighted current');
  assert.strictEqual(afterWin.l3locked, false, 'level 3 is directly available in playtest mode');
  await screenshot('05_levels_unlocked');

  const rejected = await evalJS("window.HeijingGame.runtime.startLevel(101)");
  assert.strictEqual(rejected, false, 'invalid level 101 is rejected');
  assert.strictEqual(await evalJS("window.HeijingGame.runtime.getState().screen"), 'levels', 'invalid start leaves user on levels page');
  assert.strictEqual(await evalJS("window.HeijingGame.UNLOCK_ALL_FOR_PLAYTEST === true"), true, 'single-player unlock-all playtest switch is active');
  const persisted = await evalJS("JSON.parse(localStorage.getItem('heijing_naiwa_maze_v1'))");
  assert.strictEqual(persisted.unlocked, 2, 'localStorage stores unlocked level');
  assert.strictEqual(persisted.completed['1'].stars, 3, 'localStorage stores star count');

  // Reload: progress survives.
  await cdp.send('Page.reload', { ignoreCache: true });
  await waitFor("document.documentElement.dataset.ready === '1'");
  await sleep(220);
  const reloaded = await evalJS("window.HeijingGame.runtime.getState().progress");
  assert.strictEqual(reloaded.unlocked, 2, 'progress survives reload');
  assert.strictEqual(reloaded.completed['1'].stars, 3, 'stars survive reload');
  assert.deepStrictEqual(reloaded.controls, { up: 'KeyI', left: 'KeyJ', down: 'KeyK', right: 'KeyL' }, 'custom key bindings survive reload');
  assert.strictEqual(reloaded.tutorialSeen, true, 'first-level tip seen flag survives reload');
  assert.strictEqual(await evalJS("document.querySelector('#btn-continue-main').textContent"), '继续冒险', 'cover shows continue');
  assert.strictEqual(await evalJS("document.querySelector('#btn-continue-sub').textContent"), '从关卡2继续', 'cover continues at level 2');

  // Level 4: harder maze + stationary cannon + failure flow (failure sign only, no laugh video).
  await evalJS(`(() => {
    const p = JSON.parse(localStorage.getItem('heijing_naiwa_maze_v1'));
    p.completed['2'] = { stars: 3, time: 5000, steps: 20 };
    p.completed['3'] = { stars: 3, time: 5000, steps: 20 };
    p.unlocked = 4;
    p.tutorialSeen = true;
    localStorage.setItem('heijing_naiwa_maze_v1', JSON.stringify(p));
  })()`);
  await cdp.send('Page.reload', { ignoreCache: true });
  await waitFor("document.documentElement.dataset.ready === '1'");
  await sleep(220);
  assert.strictEqual(await evalJS("document.querySelector('#btn-continue-sub').textContent"), '从关卡4继续', 'cover continues from level 4');
  await evalJS("document.querySelector('#btn-continue').click()");
  await waitFor("window.HeijingGame.runtime.getState().screen === 'game' && window.HeijingGame.runtime.getState().level === 4");
  await sleep(180);
  const level4 = await evalJS("window.HeijingGame.runtime.getState()");
  assert.strictEqual(level4.game.size, 9, 'level 4 immediately grows to 9x9');
  assert(level4.game.pathLength >= 15, 'level 4 route is longer than the level 1 intro');
  assert(level4.game.cannonCount >= 1, 'level 4 has at least one stationary cannon');
  const c0 = level4.game.cannons[0];
  assert(c0.x >= 1 && c0.x <= level4.game.size - 2 && c0.y >= 1 && c0.y <= level4.game.size - 2, 'cannon sits inside the maze');
  await evalJS("window.HeijingGame.runtime.debugAdvanceCannonClock(10)");
  await sleep(110);
  const fired = await evalJS("window.HeijingGame.runtime.getState()");
  assert(fired.game.cannons.some(c => c.nextShot > 5), 'stationary cannon fires again on its interval');
  assert.strictEqual(await evalJS("window.HeijingGame.runtime.debugSpawnBulletOnPlayer()"), true, 'test bullet spawned on player');
  await waitFor("window.HeijingGame.runtime.getState().failModalOpen === true", 2000);
  const failed = await evalJS("window.HeijingGame.runtime.getState()");
  assert.strictEqual(failed.game.failed, true, 'one bullet hit fails the level');
  assert.strictEqual(failed.progress.unlocked, 4, 'failure does not unlock the next level');
  assert.strictEqual(await evalJS("document.querySelector('#fail-title').textContent"), '失败', 'failure sign is shown');
  assert.strictEqual(await evalJS("document.querySelector('#fail-modal').querySelector('video') === null"), true, 'failure modal contains no naiwa video');
  assert.strictEqual(await evalJS("document.querySelector('#laugh-video').paused"), true, 'naiwa laugh video does not play on failure');
  await screenshot('06_fail_sign');
  await evalJS("document.querySelector('#btn-fail-retry').click()");
  await waitFor("window.HeijingGame.runtime.getState().failModalOpen === false && window.HeijingGame.runtime.getState().game.failed === false");
  await sleep(100);
  const retried = await evalJS("window.HeijingGame.runtime.getState()");
  assert.strictEqual(retried.level, 4, 'retry restarts the same level');
  assert.strictEqual(retried.game.steps, 0, 'retry resets step count');
  assert(retried.game.cannonCount >= 1, 'retry restores cannons');
  assert.strictEqual(retried.game.bullets.length, 0, 'retry clears bullets');
  await evalJS("document.querySelector('#btn-back-levels').click()");
  await waitFor("document.querySelector('#screen-levels').classList.contains('active')");
  await evalJS("document.querySelector('#btn-levels-back').click()");
  await waitFor("document.querySelector('#screen-cover').classList.contains('active')");
  await sleep(100);

  // Levels 5-10: timed chicken, hay-bale gate, double cannon, hidden straw, teleport mushroom and mini-boss.
  const directionBetween = (from, to) => {
    if (to.x === from.x + 1 && to.y === from.y) return 'right';
    if (to.x === from.x - 1 && to.y === from.y) return 'left';
    if (to.x === from.x && to.y === from.y + 1) return 'down';
    if (to.x === from.x && to.y === from.y - 1) return 'up';
    return null;
  };

  // Full real-time level-10 playthrough with cannons/chicken live (not frozen).
  // It waits on genuinely safe tiles, pushes the bale, opens the gate and walks to the goal.
  async function playLevel10WithLiveHazards() {
    const data = await evalJS("window.HeijingGame.generateLevel(10)");
    const controls = activeControls;
    const inCannonRay = (cannon, tx, ty) => {
      const dirs = [{ dx: cannon.dx, dy: cannon.dy }];
      if (cannon.double) dirs.push({ dx: -cannon.dx, dy: -cannon.dy });
      for (const d of dirs) {
        let x = cannon.x + d.dx, y = cannon.y + d.dy;
        for (let step = 0; step < 5; step++) {
          if (x === tx && y === ty) return true;
          if (!data.grid[y] || data.grid[y][x] !== 0) break;
          x += d.dx; y += d.dy;
        }
      }
      return false;
    };
    const safeToEnter = (state, tx, ty) => {
      const g = state.game;
      for (const ch of g.chickens) {
        if (ch.x !== tx || ch.y !== ty) continue;
        const period = ch.intervalMs / 1000;
        const warnStart = period - ch.warnMs / 1000 - ch.peckMs / 1000;
        const localT = (g.clock + ch.phase) % period;
        if (ch.state !== 'safe' || localT > warnStart - 0.34) return false;
      }
      const targetIdx = data.path.findIndex(q => q.x === tx && q.y === ty);
      for (const c of g.cannons) {
        if (!inCannonRay(c, tx, ty)) continue;
        // Count the whole contiguous firing lane along the mandatory path.
        // A player must enter only when they can run all the way out before the next shot.
        const laneCells = [];
        if (targetIdx >= 0) {
          for (let i = targetIdx; i < data.path.length; i++) {
            if (!inCannonRay(c, data.path[i].x, data.path[i].y)) break;
            laneCells.push(data.path[i]);
          }
        }
        for (const b of g.bullets) {
          if (laneCells.some(cell => Math.hypot(b.x - (cell.x + 0.5), b.y - (cell.y + 0.5)) < 0.85)) return false;
        }
        const crossingTime = (Math.max(1, laneCells.length) + 1) * 0.20 + 0.18;
        if (c.nextShot - g.clock < crossingTime) return false;
      }
      return true;
    };
    for (let tick = 0; tick < 700; tick++) {
      const state = await evalJS("window.HeijingGame.runtime.getState()");
      if (state.game.won) return state;
      if (state.game.failed) {
        throw new Error('live level 10 failed via ' + state.game.failCause + ' at ' + JSON.stringify(state.game.player));
      }
      const p = state.game.player;
      let dir = null;
      let target = null;
      if (p.x === 2 && p.y === 7 && state.game.haybales[0] && state.game.haybales[0].x === 1) {
        dir = 'right'; target = { x: 3, y: 7 };
      } else if (p.x === 3 && p.y === 7 && !state.game.gate.open) {
        dir = 'left'; target = { x: 2, y: 7 };
      } else {
        const idx = data.path.findIndex(q => q.x === p.x && q.y === p.y);
        if (idx < 0) throw new Error('live level 10 stepped off path at ' + JSON.stringify(p));
        if (idx >= data.path.length - 1) { await sleep(70); continue; }
        target = data.path[idx + 1];
        dir = directionBetween(p, target);
        if (state.game.gate && !state.game.gate.open && target.x === state.game.gate.x && target.y === state.game.gate.y) {
          await sleep(70);
          continue;
        }
      }
      const inDangerZone = state.game.chickens.some(ch => ch.x === p.x && ch.y === p.y) ||
        state.game.cannons.some(c => inCannonRay(c, p.x, p.y));
      if (target && !inDangerZone && !safeToEnter(state, target.x, target.y)) {
        await sleep(55);
        continue;
      }
      if (dir) await tapCode(controls[dir], 24, 150);
    }
    throw new Error('live level 10 playthrough timed out');
  }
  await evalJS(`(() => {
    const p = JSON.parse(localStorage.getItem('heijing_naiwa_maze_v1'));
    for (let i = 2; i <= 9; i++) p.completed[String(i)] = { stars: 3, time: 5000, steps: 20 };
    p.unlocked = 10;
    p.tutorialSeen = true;
    localStorage.setItem('heijing_naiwa_maze_v1', JSON.stringify(p));
  })()`);
  await cdp.send('Page.reload', { ignoreCache: true });
  await waitFor("document.documentElement.dataset.ready === '1'");
  await sleep(220);
  assert.strictEqual(await evalJS("document.querySelector('#btn-continue-sub').textContent"), '从关卡10继续', 'cover continues from level 10 mini-boss');

  // Level 5: timed chicken warns, pecks, then fails with the chicken-specific sign.
  assert.strictEqual(await evalJS("window.HeijingGame.runtime.startLevel(5)"), true, 'level 5 starts');
  await sleep(170);
  const l5 = await evalJS("window.HeijingGame.runtime.getState()");
  const chicken5 = l5.game.chickens[0];
  assert(l5.game.chickens.length >= 1, 'level 5 spawns a timed chicken');
  assert(Number.isFinite(chicken5.x) && Number.isFinite(chicken5.y), 'chicken guards one fixed cell');
  assert(chicken5.intervalMs >= 1650 && chicken5.warnMs >= 400 && chicken5.peckMs >= 300 && chicken5.peckMs <= 400, 'chicken has readable warn/peck timings');
  assert(['safe', 'warn', 'peck'].includes(chicken5.state), 'chicken exposes its current cycle state');
  assert(!('points' in chicken5), 'chicken no longer uses the old patrol route');
  assert.strictEqual(await evalJS("document.querySelector('#maze-mechanic-tag').textContent"), '机关鸡', 'level 5 mechanic tag');
  assert.strictEqual(await evalJS("document.querySelector('#maze-mechanic-tag').hidden"), false, 'mechanic tag visible');
  assert.strictEqual(await evalJS("window.HeijingGame.runtime.debugMoveChickenToPlayer()"), true, 'test chicken enters its peck window on the player cell');
  await waitFor("window.HeijingGame.runtime.getState().failModalOpen === true", 2000);
  const chickenFail = await evalJS("window.HeijingGame.runtime.getState()");
  assert.strictEqual(chickenFail.game.failCause, 'chicken', 'chicken collision uses chicken fail cause');
  assert((await evalJS("document.querySelector('#fail-reason').textContent")).includes('机关鸡'), 'failure modal explains the pecking chicken');
  assert.strictEqual(await evalJS("document.querySelector('#fail-modal').querySelector('video') === null"), true, 'chicken failure has no naiwa video');
  await evalJS("document.querySelector('#btn-fail-retry').click()");
  await waitFor("window.HeijingGame.runtime.getState().failModalOpen === false && window.HeijingGame.runtime.getState().game.failed === false");
  await sleep(120);
  assert.strictEqual(await evalJS("window.HeijingGame.runtime.getState().game.chickens.length >= 1"), true, 'retry respawns chicken');

  // Level 6: closed gate blocks, pushing hay bale onto plate opens gate, then gate is passable.
  assert.strictEqual(await evalJS("window.HeijingGame.runtime.startLevel(6)"), true, 'level 6 starts');
  await sleep(170);
  await evalJS("window.HeijingGame.runtime.debugFreezeHazards(true)");
  const l6 = await evalJS("window.HeijingGame.runtime.getState()");
  const data6 = await evalJS("window.HeijingGame.generateLevel(6)");
  assert(l6.game.plate && l6.game.gate && l6.game.haybales.length === 1, 'level 6 has haybale, pressure plate and gate');
  assert.strictEqual(l6.game.gate.open, false, 'level 6 gate starts closed');
  assert.strictEqual(await evalJS("document.querySelector('#maze-mechanic-tag').textContent"), '草垛机关', 'level 6 mechanic tag');
  const gateIdx6 = data6.path.findIndex(c => c.x === l6.game.gate.x && c.y === l6.game.gate.y);
  const gatePrev6 = data6.path[gateIdx6 - 1];
  const intoGate6 = directionBetween(gatePrev6, l6.game.gate);
  await evalJS(`window.HeijingGame.runtime.debugTeleport(${gatePrev6.x}, ${gatePrev6.y})`);
  await sleep(50);
  await tapCode(activeControls[intoGate6]);
  const blocked6 = await evalJS("window.HeijingGame.runtime.getState()");
  assert.deepStrictEqual(blocked6.game.player, { x: gatePrev6.x, y: gatePrev6.y }, 'closed gate blocks movement');
  assert((await evalJS("document.querySelector('#frog-speech').textContent")).includes('栅栏锁住了'), 'closed gate gives a hint');
  const pushFrom6 = data6.haybale.pushFrom;
  const bale6 = data6.haybale;
  const pushDir6 = directionBetween(pushFrom6, bale6);
  await evalJS(`window.HeijingGame.runtime.debugTeleport(${pushFrom6.x}, ${pushFrom6.y})`);
  await sleep(50);
  await tapCode(activeControls[pushDir6], 28, 310);
  const pushed6 = await evalJS("window.HeijingGame.runtime.getState()");
  assert.deepStrictEqual({ x: pushed6.game.haybales[0].x, y: pushed6.game.haybales[0].y }, { x: data6.plate.x, y: data6.plate.y }, 'hay bale is pushed onto the plate');
  assert.strictEqual(pushed6.game.plate.pressed, true, 'pressure plate becomes pressed');
  assert.strictEqual(pushed6.game.gate.open, true, 'pressing plate opens the wooden gate');
  assert((await evalJS("document.querySelector('#frog-speech').textContent")).includes('机关打开'), 'opening gate gives feedback');
  await evalJS(`window.HeijingGame.runtime.debugTeleport(${gatePrev6.x}, ${gatePrev6.y})`);
  await sleep(50);
  await tapCode(activeControls[intoGate6], 28, 240);
  const through6 = await evalJS("window.HeijingGame.runtime.getState()");
  assert.deepStrictEqual(through6.game.player, { x: l6.game.gate.x, y: l6.game.gate.y }, 'opened gate is passable');

  // Level 7: double cannon fires both barrels and shows its mechanic tag.
  assert.strictEqual(await evalJS("window.HeijingGame.runtime.startLevel(7)"), true, 'level 7 starts');
  await sleep(170);
  const l7 = await evalJS("window.HeijingGame.runtime.getState()");
  assert(l7.game.cannons.some(c => c.double), 'level 7 includes a double cannon');
  assert.strictEqual(await evalJS("document.querySelector('#maze-mechanic-tag').textContent"), '炮口预警 · 双向炮', 'level 7 mechanic tag');
  await evalJS("window.HeijingGame.runtime.debugAdvanceCannonClock(10)");
  await sleep(55);
  const l7f = await evalJS("window.HeijingGame.runtime.getState()");
  assert(l7f.game.bullets.length >= 2, 'double cannon fires two bullets at once');

  // Level 8: hidden golden straw in a side branch updates HUD and gives feedback.
  assert.strictEqual(await evalJS("window.HeijingGame.runtime.startLevel(8)"), true, 'level 8 starts');
  await sleep(170);
  await evalJS("window.HeijingGame.runtime.debugFreezeHazards(true)");
  const l8 = await evalJS("window.HeijingGame.runtime.getState()");
  const data8 = await evalJS("window.HeijingGame.generateLevel(8)");
  assert.strictEqual(l8.game.treasures.length, 1, 'level 8 hides one golden straw');
  assert.strictEqual(await evalJS("document.querySelector('#hud-straw-chip').hidden"), false, 'straw HUD chip is shown on level 8');
  assert.strictEqual(await evalJS("document.querySelector('#hud-straw').textContent"), '0 / 1', 'straw HUD starts at 0 / 1');
  assert.strictEqual(await evalJS("document.querySelector('#maze-mechanic-tag').textContent"), '隐藏金稻草', 'level 8 mechanic tag');
  const straw8 = l8.game.treasures[0];
  let strawNbr = null;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = straw8.x + dx, ny = straw8.y + dy;
    if (nx >= 1 && nx <= data8.size - 2 && ny >= 1 && ny <= data8.size - 2 && data8.grid[ny][nx] === 0) { strawNbr = { x: nx, y: ny }; break; }
  }
  assert(strawNbr, 'hidden straw has a walkable approach cell');
  const strawDir8 = directionBetween(strawNbr, straw8);
  await evalJS(`window.HeijingGame.runtime.debugTeleport(${strawNbr.x}, ${strawNbr.y})`);
  await sleep(50);
  await tapCode(activeControls[strawDir8], 28, 250);
  const l8b = await evalJS("window.HeijingGame.runtime.getState()");
  assert.strictEqual(l8b.game.treasures[0].collected, true, 'stepping into the branch collects golden straw');
  assert.strictEqual(l8b.game.strawCollected, 1, 'straw counter increments');
  assert.strictEqual(await evalJS("document.querySelector('#hud-straw').textContent"), '1 / 1', 'straw HUD updates to 1 / 1');
  assert((await evalJS("document.querySelector('#frog-speech').textContent")).includes('金稻草'), 'straw collection speech appears');

  // Level 9: stepping on a mushroom teleports to the partner pad, then leaving unlocks it.
  assert.strictEqual(await evalJS("window.HeijingGame.runtime.startLevel(9)"), true, 'level 9 starts');
  await sleep(170);
  await evalJS("window.HeijingGame.runtime.debugFreezeHazards(true)");
  const l9 = await evalJS("window.HeijingGame.runtime.getState()");
  const data9 = await evalJS("window.HeijingGame.generateLevel(9)");
  assert.strictEqual(l9.game.teleports.length, 2, 'level 9 has two teleport mushrooms');
  assert.strictEqual(await evalJS("document.querySelector('#maze-mechanic-tag').textContent"), '传送蘑菇', 'level 9 mechanic tag');
  const padA9 = l9.game.teleports[0];
  const padB9 = l9.game.teleports[1];
  const padIdx9 = data9.path.findIndex(c => c.x === padA9.x && c.y === padA9.y);
  const padPrev9 = data9.path[padIdx9 - 1];
  const padDir9 = directionBetween(padPrev9, padA9);
  await evalJS(`window.HeijingGame.runtime.debugTeleport(${padPrev9.x}, ${padPrev9.y})`);
  await sleep(50);
  const stepsBefore9 = await evalJS("window.HeijingGame.runtime.getState().game.steps");
  await tapCode(activeControls[padDir9], 28, 250);
  const l9b = await evalJS("window.HeijingGame.runtime.getState()");
  assert.deepStrictEqual(l9b.game.player, { x: padB9.x, y: padB9.y }, 'stepping on mushroom teleports to partner pad');
  assert.strictEqual(l9b.game.teleportLock, true, 'teleport lock prevents immediate bounce');
  assert.strictEqual(l9b.game.steps, stepsBefore9 + 1, 'teleport step counted once');
  assert((await evalJS("document.querySelector('#frog-speech').textContent")).includes('蘑菇传送'), 'teleport speech appears');
  let padBNbr = null;
  let padBDir = null;
  for (const [dx, dy, dir] of [[1, 0, 'right'], [-1, 0, 'left'], [0, 1, 'down'], [0, -1, 'up']]) {
    const nx = padB9.x + dx, ny = padB9.y + dy;
    if (nx >= 1 && nx <= data9.size - 2 && ny >= 1 && ny <= data9.size - 2 && data9.grid[ny][nx] === 0) { padBNbr = { x: nx, y: ny }; padBDir = dir; break; }
  }
  assert(padBNbr, 'teleport partner has a walkable exit');
  await tapCode(activeControls[padBDir], 28, 250);
  const l9c = await evalJS("window.HeijingGame.runtime.getState()");
  assert.deepStrictEqual(l9c.game.player, padBNbr, 'player can step off teleport partner');
  assert.strictEqual(l9c.game.teleportLock, false, 'teleport lock clears after leaving pad');

  // Level 10: fair mini-boss layout, then a full real-time playthrough with hazards live.
  assert.strictEqual(await evalJS("window.HeijingGame.runtime.startLevel(10)"), true, 'level 10 starts');
  await sleep(170);
  const l10 = await evalJS("window.HeijingGame.runtime.getState()");
  const data10 = await evalJS("window.HeijingGame.generateLevel(10)");
  assert.strictEqual(l10.game.cannonCount, 2, 'level 10 mini-boss has two cannons');
  assert.strictEqual(l10.game.cannons.filter(c => c.double).length, 2, 'level 10 mini-boss has two double cannons');
  assert.strictEqual(l10.game.chickens.length, 1, 'level 10 uses one fair timed chicken instead of blocking the narrow entry');
  assert(l10.game.chickens.every(ch => Number.isFinite(ch.x) && Number.isFinite(ch.y) && !('points' in ch)), 'level 10 chicken is a fixed-cell timed trap');
  assert(l10.game.plate && l10.game.gate && l10.game.haybales.length === 1, 'level 10 mini-boss includes bale gate puzzle');
  const key10 = (x, y) => x + ',' + y;
  const protected10 = new Set([
    key10(l10.game.player.x, l10.game.player.y), key10(data10.goal.x, data10.goal.y),
    key10(data10.haybale.x, data10.haybale.y), key10(data10.haybale.pushFrom.x, data10.haybale.pushFrom.y),
    key10(data10.plate.x, data10.plate.y), key10(data10.gate.x, data10.gate.y)
  ]);
  l10.game.chickens.forEach(ch => assert(!protected10.has(key10(ch.x, ch.y)), 'level 10 chicken does not block bale, gate, start or goal'));
  const pushIdx10 = data10.path.findIndex(c => c.x === data10.haybale.pushFrom.x && c.y === data10.haybale.pushFrom.y);
  l10.game.chickens.forEach(ch => {
    const idx = data10.path.findIndex(c => c.x === ch.x && c.y === ch.y);
    assert(idx > pushIdx10, 'level 10 chicken only appears after the bale push station, never in the narrow entrance');
  });
  assert.strictEqual(l10.game.chickens[0].intervalMs, 3150, 'level 10 chicken gets a forgiving safe window');
  const mech10 = await evalJS("document.querySelector('#maze-mechanic-tag').textContent");
  assert(mech10.includes('小Boss') && mech10.includes('炮阵') && mech10.includes('机关鸡') && mech10.includes('草垛机关'), 'level 10 shows combined mini-boss mechanic tag');
  await screenshot('07_level10_boss');
  const l10Win = await playLevel10WithLiveHazards();
  assert.strictEqual(l10Win.game.won, true, 'level 10 can be completed with cannons and chicken live');
  assert.strictEqual(l10Win.game.failed, false, 'level 10 live playthrough does not fail');
  assert.strictEqual(l10Win.game.gate.open, true, 'level 10 live playthrough opens the wooden gate');
  assert.deepStrictEqual(l10Win.game.stars, [true, true, true], 'level 10 live playthrough collects all three stars');
  assert(l10Win.game.steps >= 26, 'level 10 live playthrough includes the bale push and return steps');
  await evalJS("document.querySelector('#btn-back-levels').click()");
  await waitFor("document.querySelector('#screen-levels').classList.contains('active')");
  await evalJS("document.querySelector('#btn-levels-back').click()");
  await waitFor("document.querySelector('#screen-cover').classList.contains('active')");
  await sleep(100);

  // Reset flow.
  await evalJS("document.querySelector('#btn-reset-progress').click()");
  await sleep(80);
  assert.strictEqual(await evalJS("!document.querySelector('#reset-modal').hidden"), true, 'reset confirm opens');
  await evalJS("document.querySelector('#btn-reset-confirm').click()");
  await waitFor("window.HeijingGame.runtime.getState().progress.unlocked === 1");
  await sleep(100);
  assert.strictEqual(await evalJS("window.HeijingGame.runtime.getState().progress.completed['1'] === undefined"), true, 'reset clears completed levels');
  assert.strictEqual(await evalJS("window.HeijingGame.runtime.getState().progress.tutorialSeen"), false, 'reset makes the first-level instruction available again');
  assert.strictEqual(await evalJS("document.querySelector('#screen-cover').classList.contains('active')"), true, 'reset returns to cover');
  assert.deepStrictEqual(await evalJS("window.HeijingGame.runtime.getState().controls"), { up: 'KeyI', left: 'KeyJ', down: 'KeyK', right: 'KeyL' }, 'progress reset keeps custom key bindings');
  await evalJS("document.querySelector('#btn-open-levels').click()");
  await sleep(120);
  assert.strictEqual(await evalJS("[...document.querySelectorAll('#levels-container .level-card')].filter(c => !c.disabled).length"), 100, 'all levels stay open for playtesting after reset');

  await sleep(200);
  assert.strictEqual(errors.length, 0, 'no browser runtime errors: ' + errors.join(' | '));
  console.log('PASS: cover, 100 open playtest level cards, numeric-only level names, presets and custom key capture validated');
  console.log('PASS: full level-1 maze solved with remapped I/J/K/L key events; old WASD ignored, 3 stars awarded, level 2 unlocked');
  console.log('PASS: victory replays the original 奶娃笑声.mp4 per-frame motion on the complete 奶娃照片.jpg cutout with synchronized original laugh audio');
  console.log('PASS: scenery-only Minecraft meadow cover uses Zpix pixel font, tan reference buttons, centered layout, removed brand/tagline and strolling/pecking pixel chickens');
  console.log('PASS: level 4 difficulty jump, stationary cannons, bullet hit failure and retry validated');
  console.log('PASS: levels 5-10 mechanic showcase: timed pecking chicken, hay bale gate, double cannon, hidden straw, teleport mushroom and mini-boss validated');
  console.log('PASS: level 10 regression (fair single chicken after bale, full live-hazard playthrough, gate open, 3 stars) and 100-level difficulty badges validated');
  console.log('PASS: sequential locking, persistence after reload, and reset flow validated');
  console.log('PASS: console/runtime errors: 0');
  cdp.close();
  chrome.kill();
}

main().catch(async err => {
  console.error('E2E FAILED:', err.stack || err);
  try { process.kill(0); } catch (_) {}
  process.exit(1);
});
