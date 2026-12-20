'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9241;
const ROOT = __dirname;
const PROFILE = path.join(ROOT, '..', '.chrome-coop-e2e-profile');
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

function codeMeta(code) {
  if (/^Key[A-Z]$/.test(code)) { const ch = code.slice(3); return { code, key: ch.toLowerCase(), vk: ch.charCodeAt(0) }; }
  if (/^Digit[0-9]$/.test(code)) { const d = code.slice(5); return { code, key: d, vk: 48 + Number(d) }; }
  const arrows = { ArrowUp: ['ArrowUp', 38], ArrowDown: ['ArrowDown', 40], ArrowLeft: ['ArrowLeft', 37], ArrowRight: ['ArrowRight', 39] };
  if (arrows[code]) return { code, key: arrows[code][0], vk: arrows[code][1] };
  return { code, key: code, vk: 0 };
}

(async () => {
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
  assert(target, 'Chrome target started');
  const cdp = new CDP(target.webSocketDebuggerUrl);
  const errors = [];
  cdp.on('Runtime.exceptionThrown', p => errors.push('exception: ' + (p.exceptionDetails.exception?.description || p.exceptionDetails.text)));
  cdp.on('Log.entryAdded', p => { if (p.entry.level === 'error') errors.push('log: ' + p.entry.text); });
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await cdp.send('Log.enable');

  async function evalJS(expression) {
    const result = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (result.exceptionDetails) throw new Error('Page eval failed: ' + (result.exceptionDetails.exception?.description || result.exceptionDetails.text));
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
  async function sendKey(code, holdMs = 28, settleMs = 180) {
    const k = codeMeta(code);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', code: k.code, key: k.key, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk });
    if (holdMs) await sleep(holdMs);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', code: k.code, key: k.key, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk });
    if (settleMs) await sleep(settleMs);
  }

  await waitFor("document.documentElement.dataset.ready === '1' && document.documentElement.dataset.coopReady === '1'", 8000);
  await sleep(300);
  assert.strictEqual(await evalJS("document.querySelector('#screen-cover').classList.contains('active')"), true, 'cover active');
  assert.strictEqual(await evalJS("document.querySelector('#btn-open-coop strong').textContent"), '双人合作', 'cover has co-op entry');
  assert((await evalJS("document.querySelector('#btn-coop-sub').textContent")).includes('奶娃 × 奶狗'), 'cover co-op entry names both characters');
  const coverLayout = await evalJS(`(() => {
    const c = document.querySelector('#screen-cover').getBoundingClientRect();
    const b = document.querySelector('#btn-open-coop').getBoundingClientRect();
    return { visible: b.width > 200 && b.height >= 60, fits: b.left >= c.left - 1 && b.right <= c.right + 1, top: b.top, bottom: b.bottom };
  })()`);
  assert.strictEqual(coverLayout.visible, true, 'co-op entry button is visible on cover');
  assert.strictEqual(coverLayout.fits, true, 'co-op entry button fits cover width');

  // Open co-op level select.
  await evalJS("document.querySelector('#btn-open-coop').click()");
  await waitFor("document.querySelector('#screen-coop-levels').classList.contains('active')");
  await sleep(160);
  const levels = await evalJS(`(() => {
    const cards = [...document.querySelectorAll('.coop-level-card')];
    return {
      count: cards.length,
      enabled: cards.filter(c => !c.disabled).length,
      locked: cards.filter(c => c.disabled).length,
      names: cards.map(c => c.querySelector('.level-number').textContent),
      themes: cards.map(c => (c.getAttribute('aria-label').match(/主题([^，]+)/) || [])[1] || ''),
      bands: document.querySelectorAll('.coop-band').length,
      firstTheme: cards[0].querySelector('.coop-theme-chip').textContent
    };
  })()`);
  assert.strictEqual(levels.count, 100, '100 co-op level cards');
  assert.strictEqual(levels.enabled, 100, 'playtest mode opens all 100 co-op levels');
  assert.strictEqual(levels.locked, 0, 'no co-op levels are locked during playtest');
  assert.strictEqual(levels.bands, 10, 'co-op cards grouped into 10 difficulty bands');
  assert(levels.names.every((n, i) => n === '合作' + (i + 1)), 'all co-op names are 合作N');
  assert(levels.themes.slice(0, 10).filter(Boolean).length === 10, 'all initial cards expose their theme in aria labels');
  assert(levels.firstTheme.includes('双板'), 'coop 1 introduces double-plate bridge');
  assert(new Set(levels.themes.slice(0, 10)).size >= 7, 'first ten co-op levels mix themes without fixed order');
  assert(levels.themes.includes('友尽综合') && levels.themes.indexOf('友尽综合') < 20, 'gauntlet appears early rather than in a fixed chapter');

  // Co-op key rebinding, duplicate swap and defaults.
  await evalJS("document.querySelector('#btn-coop-settings').click()");
  await waitFor("!document.querySelector('#coop-settings-modal').hidden");
  const defaultKeys = await evalJS("[...document.querySelectorAll('.coop-keybind-btn')].map(b => b.textContent)");
  assert.deepStrictEqual(defaultKeys, ['W', 'A', 'S', 'D', '↑', '←', '↓', '→'], 'co-op default keys are WASD + arrows');
  await evalJS("document.querySelector('.coop-keybind-btn[data-who=\"p1\"][data-dir=\"up\"]').click()");
  assert.strictEqual(await evalJS("window.HeijingCoop.runtime.getState().capturing.who"), 'p1', 'capturing P1 key');
  await sendKey('KeyI', 24, 100);
  assert.strictEqual(await evalJS("window.HeijingCoop.runtime.getState().controls.p1.up"), 'KeyI', 'P1 up rebound to I');
  await evalJS("document.querySelector('.coop-keybind-btn[data-who=\"p2\"][data-dir=\"up\"]').click()");
  await sendKey('KeyI', 24, 100);
  const swappedControls = await evalJS("window.HeijingCoop.runtime.getState().controls");
  assert.strictEqual(swappedControls.p2.up, 'KeyI', 'P2 receives requested key I');
  assert.strictEqual(swappedControls.p1.up, 'ArrowUp', 'duplicate cross-player key swaps to P1');
  await evalJS("document.querySelector('#btn-coop-preset-default').click()");
  await sleep(80);
  assert.deepStrictEqual(await evalJS("window.HeijingCoop.runtime.getState().controls.p1"), { up: 'KeyW', left: 'KeyA', down: 'KeyS', right: 'KeyD' }, 'preset restores P1');
  assert.deepStrictEqual(await evalJS("window.HeijingCoop.runtime.getState().controls.p2"), { up: 'ArrowUp', left: 'ArrowLeft', down: 'ArrowDown', right: 'ArrowRight' }, 'preset restores P2');
  await evalJS("document.querySelector('#btn-coop-settings-close').click()");
  await waitFor("document.querySelector('#coop-settings-modal').hidden");

  // First co-op start: the tutorial must appear before the maze begins.
  await evalJS("document.querySelector('.coop-level-card[data-coop-level=\"1\"]').click()");
  await waitFor("window.HeijingCoop.runtime.getState().tutorialModalOpen === true");
  const coopTutorial = await evalJS(`(() => {
    const m = document.querySelector('#coop-tutorial-modal');
    const txt = m.innerText;
    return {
      title: document.querySelector('#coop-tutorial-title').textContent,
      naiwaKeys: document.querySelector('#coop-tutorial-naiwa-keys').textContent,
      naigouKeys: document.querySelector('#coop-tutorial-naigou-keys').textContent,
      confirm: document.querySelector('#btn-coop-tutorial-confirm').textContent,
      hasRoles: txt.includes('奶娃') && txt.includes('奶狗'),
      hasCoop: txt.includes('出口') && txt.includes('机关板') && txt.includes('拉杆'),
      hasTroll: txt.includes('摔进桥底') && txt.includes('炮台') && txt.includes('泥'),
      hasLavaWater: txt.includes('奶娃能碰金色岩浆') && txt.includes('奶狗能碰蓝色寒水') && txt.includes('不能碰蓝色寒水') && txt.includes('不能碰金色岩浆'),
      hasP1P2: /\b[12]P\b|\bP[12]\b/i.test(txt)
    };
  })()`);
  assert.strictEqual(coopTutorial.title, '双人合作怎么玩', 'co-op tutorial opens before gameplay');
  assert.strictEqual(coopTutorial.naiwaKeys, 'W / A / S / D', 'co-op tutorial shows 奶娃 keys');
  assert.strictEqual(coopTutorial.naigouKeys, '↑ / ← / ↓ / →', 'co-op tutorial shows 奶狗 keys');
  assert.strictEqual(coopTutorial.confirm, '学会了，开始合作1', 'co-op tutorial confirm names coop 1');
  assert.strictEqual(coopTutorial.hasRoles, true, 'co-op tutorial uses 奶娃 and 奶狗 names');
  assert.strictEqual(coopTutorial.hasCoop, true, 'co-op tutorial explains exits, plates and levers');
  assert.strictEqual(coopTutorial.hasTroll, true, 'co-op tutorial explains bridge/cannon/mud trolling');
  assert.strictEqual(coopTutorial.hasLavaWater, true, 'co-op tutorial explicitly says 奶娃 touches lava and 奶狗 touches water');
  assert.strictEqual(coopTutorial.hasP1P2, false, 'co-op tutorial never writes P1/P2');
  assert.strictEqual(await evalJS("window.HeijingCoop.runtime.getState().screen"), 'coop-levels', 'maze waits while co-op tutorial is open');
  await evalJS("document.querySelector('#btn-coop-tutorial-confirm').click()");
  await waitFor("window.HeijingCoop.runtime.getState().screen === 'coop-game' && window.HeijingCoop.runtime.getState().level === 1");
  await sleep(260);
  const visibleCoopText = await evalJS("document.body.innerText");
  assert.strictEqual(/\b[12]P\b|\bP[12]\b/i.test(visibleCoopText), false, 'visible co-op UI never writes P1/P2');
  assert.strictEqual(await evalJS("window.HeijingCoop.runtime.getState().progress.tutorialSeen"), true, 'co-op tutorial is recorded after confirm');
  const startState = await evalJS("window.HeijingCoop.runtime.getState()");
  assert.strictEqual(startState.game.themeId, 'doublePlate', 'coop 1 theme');
  assert.deepStrictEqual(startState.game.players.p1, { x: 1, y: 1, renderX: 1, renderY: 1, atGoal: false, moving: false }, 'P1 starts top-left');
  assert.deepStrictEqual(startState.game.players.p2, { x: 11, y: 7, renderX: 11, renderY: 7, atGoal: false, moving: false }, 'P2 starts bottom-right');
  const canvasLayout = await evalJS(`(() => {
    const c = document.querySelector('#coop-canvas'), r = c.getBoundingClientRect();
    return { w: c.width, h: c.height, displayW: r.width, displayH: r.height, left: r.left, right: r.right, sw: document.documentElement.scrollWidth, iw: innerWidth };
  })()`);
  assert.strictEqual(canvasLayout.w, 13 * 24, 'coop canvas logical width 13 tiles');
  assert.strictEqual(canvasLayout.h, 9 * 24, 'coop canvas logical height 9 tiles');
  assert(canvasLayout.displayW >= 900, 'coop map is displayed large (>=900px wide): ' + JSON.stringify(canvasLayout));
  assert(canvasLayout.left >= 0 && canvasLayout.right <= canvasLayout.iw + 1, 'coop canvas fits desktop viewport');
  const sprites = await evalJS("window.HeijingCoop.runtime.getSprites()");
  assert(sprites.naiwa.loaded && sprites.naiwa.width === 16 && sprites.naiwa.height === 25, 'original naiwa maze sprite loaded');
  assert(sprites.naigou.loaded && sprites.naigou.width === 20 && sprites.naigou.height === 24, 'original naigou maze sprite loaded');
  const dogAsset = await evalJS("(() => { const i = document.querySelector('#coop-celebrate-dog'); return { complete:i.complete, w:i.naturalWidth, h:i.naturalHeight, src:i.src }; })()");
  assert(dogAsset.src.includes('naigou_character.png') && dogAsset.w > 250, 'original naigou cutout loaded for celebration');
  const spawnAndDoorColors = await evalJS(`(() => {
    const ctx = document.querySelector('#coop-canvas').getContext('2d');
    const px = (x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data);
    return {
      naiwaSpawn: px(25, 36),
      naigouSpawn: px(265, 180),
      naiwaDoor: px(268, 28),
      naigouDoor: px(28, 172)
    };
  })()`);
  assert(spawnAndDoorColors.naiwaSpawn[0] > spawnAndDoorColors.naiwaSpawn[2], '奶娃 spawn tile is colored gold: ' + JSON.stringify(spawnAndDoorColors.naiwaSpawn));
  assert(spawnAndDoorColors.naigouSpawn[2] > spawnAndDoorColors.naigouSpawn[0], '奶狗 spawn tile is colored blue: ' + JSON.stringify(spawnAndDoorColors.naigouSpawn));
  assert(spawnAndDoorColors.naiwaDoor[0] > spawnAndDoorColors.naiwaDoor[2], '奶娃 exit is a gold door: ' + JSON.stringify(spawnAndDoorColors.naiwaDoor));
  assert(spawnAndDoorColors.naigouDoor[2] > spawnAndDoorColors.naigouDoor[0], '奶狗 exit is a blue door: ' + JSON.stringify(spawnAndDoorColors.naigouDoor));
  // Real simultaneous-style keyboard movement for both players.
  await sendKey('KeyS', 28, 200);
  assert.strictEqual(await evalJS("window.HeijingCoop.runtime.getState().game.players.p1.y"), 2, 'WASD moves P1 independently');
  await sendKey('ArrowUp', 28, 200);
  assert.strictEqual(await evalJS("window.HeijingCoop.runtime.getState().game.players.p2.y"), 6, 'arrow keys move P2 independently');

  // Co-op settings pause the clock.
  await evalJS("document.querySelector('#btn-coop-settings-game').click()");
  await waitFor("window.HeijingCoop.runtime.getState().settingsOpen === true");
  const elapsedPaused = await evalJS("window.HeijingCoop.runtime.getState().game.elapsed");
  await sleep(360);
  const elapsedPaused2 = await evalJS("window.HeijingCoop.runtime.getState().game.elapsed");
  assert(Math.abs(elapsedPaused2 - elapsedPaused) < 0.02, 'coop settings pauses the timer');
  await evalJS("document.querySelector('#btn-coop-settings-close').click()");
  await waitFor("window.HeijingCoop.runtime.getState().settingsOpen === false");
  await evalJS("document.querySelector('#btn-coop-help-game').click()");
  await waitFor("window.HeijingCoop.runtime.getState().tutorialModalOpen === true");
  assert.strictEqual(await evalJS("document.querySelector('#btn-coop-tutorial-confirm').textContent"), '知道了，继续游戏', 'in-game help opens tutorial in review mode');
  await evalJS("document.querySelector('#btn-coop-tutorial-back').click()");
  await waitFor("window.HeijingCoop.runtime.getState().tutorialModalOpen === false");

  // Trolling failure: P1 leaves gold plate while P2 stands on lower bridge.
  await evalJS("document.querySelector('#btn-coop-restart').click()");
  await waitFor("window.HeijingCoop.runtime.getState().game.steps === 0 && window.HeijingCoop.runtime.getState().game.failed === false");
  await evalJS(`(() => {
    const st = window.HeijingCoop.runtime.getState().game;
    const gold = st.plates.find(p => p.id === 'goldPlate');
    const lower = st.gates.find(g => g.id === 'lowerBridge');
    window.HeijingCoop.runtime.debugTeleport('p1', gold.x, gold.y);
    window.HeijingCoop.runtime.debugTeleport('p2', lower.x, lower.y);
    return window.HeijingCoop.runtime.debugMove('p1', 'left');
  })()`);
  await waitFor("window.HeijingCoop.runtime.getState().failModalOpen === true", 2500);
  const failed = await evalJS("window.HeijingCoop.runtime.getState()");
  assert.strictEqual(failed.game.failed, true, 'bridge trolling fails level');
  assert.strictEqual(failed.game.failCause, 'gate', 'bridge trap fail cause');
  assert.strictEqual(failed.game.culprit, 'p1', 'P1 blamed');
  assert.strictEqual(failed.game.victim, 'p2', 'P2 falls');
  const failText = await evalJS("document.querySelector('#coop-fail-reason').textContent");
  assert(failText.includes('奶娃') && failText.includes('奶狗') && failText.includes('桥'), 'co-op failure names the culprit and victim');
  assert.strictEqual(await evalJS("document.querySelector('#coop-fail-modal').querySelector('video') === null"), true, 'co-op fail modal has no video');
  assert.strictEqual(await evalJS("document.querySelector('#coop-laugh-video').paused"), true, 'laugh video does not play on failure');
  await evalJS("document.querySelector('#btn-coop-fail-retry').click()");
  await waitFor("window.HeijingCoop.runtime.getState().failModalOpen === false && window.HeijingCoop.runtime.getState().game.failed === false");
  await sleep(100);

  // Double-plate rule: both plates held keeps bridges open; leaving starts the four-second countdown.
  const heldResult = await evalJS(`(() => {
    const rt = window.HeijingCoop.runtime;
    const st = rt.getState().game;
    const blue = st.plates.find(p => p.id === 'bluePlate');
    const gold = st.plates.find(p => p.id === 'goldPlate');
    rt.debugTeleport('p2', blue.x, blue.y);
    rt.debugTeleport('p1', gold.x, gold.y);
    const held = rt.getState().game;
    return {
      phase: held.doubleBridge.phase,
      remaining: held.doubleBridge.remaining,
      upperOpen: held.gates.find(g => g.id === 'upperBridge').open,
      lowerOpen: held.gates.find(g => g.id === 'lowerBridge').open,
      upperLatched: held.gates.find(g => g.id === 'upperBridge').latched,
      lowerLatched: held.gates.find(g => g.id === 'lowerBridge').latched,
      timerChipExists: !!document.querySelector('#coop-bridge-timer')
    };
  })()`);
  assert.strictEqual(heldResult.phase, 'held', 'both plates held keeps both bridges open');
  assert.strictEqual(heldResult.remaining, 0, 'timer does not start while both plates stay held');
  assert.strictEqual(heldResult.upperOpen && heldResult.lowerOpen, true, 'both bridges open while both plates are held');
  assert.strictEqual(heldResult.upperLatched || heldResult.lowerLatched, false, 'timed bridges are not permanent');
  assert.strictEqual(heldResult.timerChipExists, false, 'no numeric bridge timer element is rendered');
  await sleep(900);
  const stillHeld = await evalJS("window.HeijingCoop.runtime.getState().game");
  assert.strictEqual(stillHeld.doubleBridge.phase, 'held', 'standing on the plates does not start the timer');
  assert.strictEqual(stillHeld.doubleBridge.remaining, 0, 'remaining stays zero while switch is held');
  assert.strictEqual(stillHeld.failed, false, 'standing on plates never times out');

  const leaveResult = await evalJS(`(() => {
    const rt = window.HeijingCoop.runtime;
    const st = rt.getState().game;
    const lower = st.gates.find(g => g.id === 'lowerBridge');
    rt.debugTeleport('p2', lower.x, lower.y);
    const afterLeave = rt.getState().game;
    rt.debugMove('p1', 'right');
    const afterMove = rt.getState().game;
    return {
      afterLeavePhase: afterLeave.doubleBridge.phase,
      afterLeaveRemaining: afterLeave.doubleBridge.remaining,
      afterLeaveLowerOpen: afterLeave.gates.find(g => g.id === 'lowerBridge').open,
      afterFailed: afterMove.failed,
      afterLowerOpen: afterMove.gates.find(g => g.id === 'lowerBridge').open,
      afterPhase: afterMove.doubleBridge.phase,
      numericTimerShown: /\b[0-9]+\.[0-9]+s\b/.test(document.body.innerText)
    };
  })()`);
  assert.strictEqual(leaveResult.afterLeavePhase, 'countdown', 'leaving a plate starts the countdown');
  assert(Math.abs(leaveResult.afterLeaveRemaining - 4) < 0.01, 'leaving starts the four-second countdown: ' + leaveResult.afterLeaveRemaining);
  assert.strictEqual(leaveResult.afterLeaveLowerOpen, true, 'lower bridge stays open as the countdown begins');
  assert.strictEqual(leaveResult.afterPhase, 'countdown', 'second player leaving keeps the same countdown running');
  assert.strictEqual(leaveResult.afterFailed, false, 'partner is safe while countdown runs');
  assert.strictEqual(leaveResult.afterLowerOpen, true, 'lower bridge remains open during countdown');
  assert.strictEqual(leaveResult.numericTimerShown, false, 'no seconds counter is shown in the UI');
  await waitFor("window.HeijingCoop.runtime.getState().failModalOpen === true", 6000);
  const timeoutFail = await evalJS("window.HeijingCoop.runtime.getState()");
  assert.strictEqual(timeoutFail.game.failCause, 'doubleBridgeTimeout', 'bridge closes with timeout failure after leaving');
  assert.strictEqual(timeoutFail.game.victim, 'p2', 'partner still on bridge is the timeout victim');
  const timeoutText = await evalJS("document.querySelector('#coop-fail-reason').textContent");
  assert(timeoutText.includes('倒计时') && timeoutText.includes('奶狗'), 'timeout failure explains the countdown rule');
  assert(!timeoutText.includes('4 秒'), 'failure text does not display the numeric countdown');
  await evalJS("document.querySelector('#btn-coop-fail-retry').click()");
  await waitFor("window.HeijingCoop.runtime.getState().failModalOpen === false && window.HeijingCoop.runtime.getState().game.failed === false");
  await sleep(100);

  // Solve level 1 and validate record/unlock + win video + dog.
  await evalJS("window.HeijingCoop.runtime.debugSolveCurrent()");
  await waitFor("window.HeijingCoop.runtime.getState().winModalOpen === true", 3000);
  await sleep(550);
  const won = await evalJS("window.HeijingCoop.runtime.getState()");
  assert.strictEqual(won.game.won, true, 'coop 1 can be cleared');
  assert.strictEqual(won.progress.unlocked, 2, 'coop 2 unlocks after coop 1');
  assert(won.progress.completed['1'].stars >= 1 && won.progress.completed['1'].stars <= 3, 'co-op clear records a 1-3 star rating');
  const coopRecordStars = won.progress.completed['1'].stars;
  const wonAgain = await evalJS("window.HeijingCoop.runtime.getState()");
  assert.strictEqual(wonAgain.game.won, true, 'win modal stays open');
  assert.strictEqual(await evalJS("window.HeijingCoop.runtime.getState().progress.unlocked"), 2, 'win recorded');
  const laugh = await evalJS("window.HeijingCoop.runtime.getLaughVideoState()");
  assert(laugh && laugh.src.includes('naiwa_laugh_alpha.webm'), 'coop win keeps the original naiwa laughter audio track');
  assert.strictEqual(laugh.paused, false, 'coop win laughter audio plays');
  assert.strictEqual(laugh.muted, false, 'coop win keeps original sound');
  assert(laugh.duration > 5.0 && laugh.error === 0, 'coop win laughter audio loaded');
  await waitFor("window.HeijingNaiwaMotion && window.HeijingNaiwaMotion.getState().entries[1].sourceReady && window.HeijingNaiwaMotion.getState().entries[1].framesDrawn >= 3", 3500);
  const coopMotion = await evalJS("window.HeijingNaiwaMotion.getState().entries[1]");
  const coopWinCanvas = await evalJS(`(() => {
    const cv = document.querySelector('#coop-win-naiwa-motion');
    const st = getComputedStyle(cv);
    const dog = document.querySelector('#coop-celebrate-dog');
    const vid = getComputedStyle(document.querySelector('#coop-laugh-video'));
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    let solid = 0, edgeOpaque = 0;
    for (let y = 0; y < cv.height; y++) for (let x = 0; x < cv.width; x++) {
      const i = (y * cv.width + x) * 4, a = d[i + 3];
      if (a > 24) solid++;
      if ((x === 0 || y === 0 || x === cv.width - 1 || y === cv.height - 1) && a > 0) edgeOpaque++;
    }
    return { display: st.display, opacity: st.opacity, bg: st.backgroundColor, animation: st.animationName, width: cv.width, height: cv.height, cssHeight: Math.round(cv.getBoundingClientRect().height), solid, edgeOpaque, dogVisible: !!dog && getComputedStyle(dog).display !== 'none', videoOpacity: vid.opacity };
  })()`);
  assert(coopMotion.open && coopMotion.sourceReady && coopMotion.naturalWidth === 641 && coopMotion.naturalHeight === 1226 && coopMotion.framesDrawn >= 3 && coopMotion.lastFrame >= 0, 'coop win runs the original-clip motion on the complete 奶娃照片 cutout: ' + JSON.stringify(coopMotion));
  assert(coopWinCanvas.display === 'block' && coopWinCanvas.opacity === '1' && coopWinCanvas.bg === 'rgba(0, 0, 0, 0)' && coopWinCanvas.animation === 'none' && coopWinCanvas.width === 380 && coopWinCanvas.height === 480 && coopWinCanvas.cssHeight >= 195 && coopWinCanvas.cssHeight <= 290, 'coop settlement shows the opaque-free motion canvas at a complete visible size: ' + JSON.stringify(coopWinCanvas));
  assert(coopWinCanvas.solid > 18000 && coopWinCanvas.edgeOpaque === 0, 'coop canvas paints the full golden 奶娃 without clipping any edge: ' + JSON.stringify({ solid: coopWinCanvas.solid, edgeOpaque: coopWinCanvas.edgeOpaque }));
  assert(coopWinCanvas.dogVisible && coopWinCanvas.videoOpacity === '0', '奶狗 still celebrates beside the repaired 奶娃, while the old video picture stays hidden');
  assert.strictEqual(await evalJS("document.querySelectorAll('#coop-win-stars .pixel-star.filled').length"), coopRecordStars, 'win modal shows actual earned star count');

  // Next level button opens coop 2, then back to level list.
  await evalJS("document.querySelector('#btn-coop-next').click()");
  await waitFor("window.HeijingCoop.runtime.getState().screen === 'coop-game' && window.HeijingCoop.runtime.getState().level === 2");
  await sleep(140);
  assert.strictEqual(await evalJS("document.querySelector('#coop-hud-level-name').textContent"), '合作2', 'next button starts coop 2');
  await evalJS("document.querySelector('#btn-coop-back-levels').click()");
  await waitFor("document.querySelector('#screen-coop-levels').classList.contains('active')");
  await sleep(120);
  const afterWinCards = await evalJS(`(() => {
    const cards = [...document.querySelectorAll('.coop-level-card')];
    return { enabled: cards.filter(c => !c.disabled).length, l1done: cards[0].classList.contains('completed'), l2current: cards[1].classList.contains('current'), l3locked: cards[2].disabled };
  })()`);
  assert.strictEqual(afterWinCards.enabled, 100, 'all co-op levels stay open in playtest mode after clearing level 1');
  assert.strictEqual(afterWinCards.l1done, true, 'coop 1 card completed');
  assert.strictEqual(afterWinCards.l2current, true, 'coop 2 highlighted');
  assert.strictEqual(afterWinCards.l3locked, false, 'coop 3 is directly available in playtest mode');

  // Reload persistence and separate co-op storage.
  await cdp.send('Page.reload', { ignoreCache: true });
  await waitFor("document.documentElement.dataset.ready === '1' && document.documentElement.dataset.coopReady === '1'", 8000);
  await sleep(200);
  assert((await evalJS("document.querySelector('#btn-coop-sub').textContent")).includes('合作2'), 'cover co-op sub remembers coop 2');
  const coopRaw = await evalJS("JSON.parse(localStorage.getItem('heijing_coop_v1'))");
  assert.strictEqual(coopRaw.unlocked, 2, 'co-op progress persists separately');
  assert.strictEqual(await evalJS("localStorage.getItem('heijing_naiwa_maze_v1') === null"), true, 'co-op progress does not touch single-player save');
  await evalJS("document.querySelector('#btn-open-coop').click()");
  await waitFor("document.querySelector('#screen-coop-levels').classList.contains('active')");
  await sleep(120);
  assert.strictEqual(await evalJS("[...document.querySelectorAll('.coop-level-card')].filter(c => !c.disabled).length"), 100, 'all co-op levels remain open after reload in playtest mode');
  assert.strictEqual(await evalJS("window.HeijingCoop.UNLOCK_ALL_FOR_PLAYTEST === true"), true, 'co-op unlock-all playtest switch is active');
  await evalJS("document.querySelector('#btn-coop-levels-back').click()");
  await waitFor("document.querySelector('#screen-cover').classList.contains('active')");

  await sleep(160);
  assert.strictEqual(errors.length, 0, 'no browser runtime errors: ' + errors.join(' | '));
  console.log('PASS: co-op cover entry, 100 open playtest level cards, shuffled themes and ten difficulty bands validated');
  console.log('PASS: 奶狗原始照片抠像 (20x24 maze sprite + cover/win cutout) and 奶娃 sprite loaded');
  console.log('PASS: WASD + arrow keys move both players independently; co-op key rebind, cross-player swap and preset validated');
  console.log('PASS: co-op large canvas, settings pause, bridge trolling failure without video and culprit text validated');
  console.log('PASS: co-op win video/sound, star settlement, next-level unlock, persistence and save isolation validated');
  console.log('PASS: console/runtime errors: 0');
  cdp.close();
  chrome.kill();
})().catch(err => {
  console.error('COOP E2E FAILED:', err.stack || err);
  try { process.kill(0); } catch (_) {}
  process.exit(1);
});