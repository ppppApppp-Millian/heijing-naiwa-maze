(function (global) {
  'use strict';
  const Core = global.HeijingCoopCore;
  if (!Core) throw new Error('coop-core.js must load before coop-ui.js');

  const TILE = Core.TILE;
  const ASSET_VERSION = '20261216-naiwa31';
  const THEME_COLORS = {
    doublePlate: { wall: '#4b7d42', path: '#e4bb70', accent: '#ffcf56' },
    colorRoute: { wall: '#3e7d86', path: '#e7c985', accent: '#7bdcf0' },
    keyDoor: { wall: '#80613a', path: '#efcf8a', accent: '#ffd65e' },
    boxWeight: { wall: '#7b512c', path: '#e8bd6e', accent: '#f5d26f' },
    swapMushroom: { wall: '#6c4e86', path: '#d8bc8e', accent: '#c59bff' },
    friendlyCannon: { wall: '#7c4036', path: '#e3b775', accent: '#ff825c' },
    prankBridge: { wall: '#713c3a', path: '#e2b575', accent: '#ff6a5c' },
    mudMaze: { wall: '#48563a', path: '#cdb478', accent: '#a8b46d' },
    leverLock: { wall: '#3e6961', path: '#dfc184', accent: '#83d9c4' },
    gauntlet: { wall: '#5e3d66', path: '#dfb57c', accent: '#ff78bb' }
  };

  let progress = Core.defaultProgress();
  let currentLevel = 0;
  let state = null;
  let visual = null;
  let activeScreen = 'cover';
  let settingsOpen = false;
  let capturing = null;
  let held = { p1: new Set(), p2: new Set() };
  let dirStack = { p1: [], p2: [] };
  let lastFrame = 0;
  let lastHudQuarter = -1;
  let speechUntil = 0;
  let toastTimer = 0;
  let naiwaSprite = null;
  let naigouSprite = null;
  let audioCtx = null;
  let learnTipShown = false;
  const ui = {};
  const $ = function (id) { return document.getElementById(id); };

  function loadProgress() {
    try {
      const raw = JSON.parse(localStorage.getItem(Core.STORAGE_KEY) || 'null');
      return Core.sanitizeProgress(raw);
    } catch (err) {
      return Core.defaultProgress();
    }
  }
  function saveProgress() {
    try { localStorage.setItem(Core.STORAGE_KEY, JSON.stringify(progress)); } catch (err) {}
  }

  function pixelStarHTML(filled, extra) {
    return '<i class="pixel-star ' + (filled ? 'filled ' : '') + (extra || '') + '" aria-hidden="true"></i>';
  }
  function lockSVG() {
    return '<svg class="lock-icon" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">' +
      '<path fill="currentColor" d="M5 1h6v2h2v2h1v3h-2V5h-1V3H5v2H4v3H2V5h1V3h2z"/>' +
      '<path fill="currentColor" d="M2 7h12v7h-2v1H4v-1H2z"/>' +
      '<rect x="7" y="9" width="2" height="3" fill="#f7dfa3"/></svg>';
  }
  function showToast(text, duration) {
    if (!ui.toast) return;
    ui.toast.textContent = text;
    ui.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { ui.toast.classList.remove('show'); }, duration || 1800);
  }
  function showSpeech(text, duration) {
    if (!ui.coopSpeech) return;
    ui.coopSpeech.textContent = text;
    ui.coopSpeech.classList.add('show');
    speechUntil = performance.now() + (duration || 1800);
  }
  function hideSpeech() {
    if (ui.coopSpeech) ui.coopSpeech.classList.remove('show');
  }

  function setActiveScreen(name) {
    activeScreen = name;
    const targetId = name === 'cover' ? 'screen-cover' : name === 'coop-levels' ? 'screen-coop-levels' : 'screen-coop-game';
    document.querySelectorAll('.screen').forEach(function (el) {
      const on = el.id === targetId;
      el.classList.toggle('active', on);
      if (on) el.scrollTop = 0;
    });
  }
  function returnToCover() {
    closeCoopModals();
    clearHeld();
    setActiveScreen('cover');
    if (global.HeijingGame && global.HeijingGame.runtime && global.HeijingGame.runtime.showScreen) {
      global.HeijingGame.runtime.showScreen('cover');
    }
    updateCoverCoopSub();
  }
  function updateCoverCoopSub() {
    if (!ui.btnCoopSub) return;
    const done = Core.completedCount(progress);
    const next = Core.getContinueLevel(progress);
    ui.btnCoopSub.textContent = done >= Core.TOTAL_LEVELS
      ? '奶娃 × 奶狗 · 100 关全部通过！'
      : '奶娃 × 奶狗 · 从合作' + next + '开始';
  }

  function themeMiniMazeHTML(level, themeId) {
    const color = THEME_COLORS[themeId] || THEME_COLORS.doublePlate;
    let cells = '';
    for (let i = 0; i < 25; i++) {
      const x = i % 5, y = Math.floor(i / 5);
      const open = i === 0 || i === 24 || hashCell(x, y, level) > 0.43;
      cells += '<i class="' + (open ? 'open' : '') + '"></i>';
    }
    return '<span class="mini-maze coop-mini-maze" style="--mini-wall:' + color.wall + ';--mini-path:' + color.path + '">' + cells + '</span>';
  }
  function hashCell(x, y, seed) {
    let h = Math.imul((x + 13) | 0, 374761393) ^ Math.imul((y + 29) | 0, 668265263) ^ Math.imul((seed + 17) | 0, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function renderCoopLevels() {
    if (!ui.coopLevelsContainer) return;
    const next = Core.getContinueLevel(progress);
    let html = '';
    for (let band = 0; band < 10; band++) {
      const start = band * 10 + 1;
      const end = band * 10 + 10;
      const difficulty = band + 1;
      let cards = '';
      let doneInBand = 0;
      for (let n = start; n <= end; n++) {
        const data = Core.getLevel(n);
        const unlocked = Core.isUnlocked(progress, n);
        const rec = progress.completed[String(n)];
        const done = !!rec;
        if (done) doneInBand++;
        const isCurrent = unlocked && !done && n === next;
        const classes = ['level-card', 'coop-level-card'];
        if (done) classes.push('completed');
        if (isCurrent) classes.push('current');
        if (!unlocked) classes.push('locked');
        const color = THEME_COLORS[data.themeId] || THEME_COLORS.doublePlate;
        const status = !unlocked ? '未解锁' : done ? '已通过' : isCurrent ? '当前关卡' : '可挑战';
        const stars = [0, 1, 2].map(function (i) { return pixelStarHTML(done && i < rec.stars); }).join('');
        const art = unlocked ? themeMiniMazeHTML(n, data.themeId)
          : '<span class="coop-lock-art">' + lockSVG() + '<span>通过合作' + (n - 1) + '解锁</span></span>';
        const aria = '合作' + n + '，主题' + data.theme.label + '，' + status + '，难度' + difficulty + (done ? '，获得' + rec.stars + '颗星' : '');
        cards += '<button type="button" class="' + classes.join(' ') + '" data-coop-level="' + n + '"' +
          (unlocked ? '' : ' disabled') + ' aria-label="' + aria + '" style="--coop-accent:' + color.accent + ';--coop-wall:' + color.wall + ';--coop-path:' + color.path + '">' +
          '<span class="level-card-top"><span class="level-number">合作' + n + '</span>' +
          (unlocked ? '<span class="coop-theme-chip">主题 · ' + data.theme.short + '</span>' : lockSVG()) + '</span>' +
          '<span class="level-card-art">' + art + '</span>' +
          '<span class="coop-card-tip">' + (unlocked ? data.theme.label : data.theme.label + ' · 通过合作' + (n - 1) + '解锁') + '</span>' +
          '<span class="level-stars-row">' + stars + '</span>' +
          '<span class="level-card-meta"><span>' + data.tipShort + '</span></span>' +
          '<span class="level-card-meta coop-card-meta"><span>' + data.size.w + ' × ' + data.size.h + ' · 双人 · 难度' + difficulty + '</span><span class="level-status">' + status + '</span></span>' +
          '</button>';
      }
      html += '<section class="chapter-block coop-band" aria-label="合作关卡 ' + start + ' 到 ' + end + '">' +
        '<div class="chapter-head"><div class="chapter-title-wrap">' +
        '<span class="chapter-swatch" style="--swatch:' + (THEME_COLORS[Core.getThemeForLevel(start)].accent || '#79ad50') + '"></span>' +
        '<h3>合作关卡 ' + start + '–' + end + '</h3><span class="chapter-biome">混合主题 · 难度 ' + difficulty + '</span></div>' +
        '<span class="chapter-range">' + doneInBand + ' / 10 已通过</span></div>' +
        '<div class="levels-grid coop-levels-grid">' + cards + '</div></section>';
    }
    ui.coopLevelsContainer.innerHTML = html;
    updateCoopLevelsHeader();
  }

  function updateCoopLevelsHeader() {
    if (!ui.coopProgressTitle) return;
    const done = Core.completedCount(progress);
    const stars = Core.getTotalStars(progress);
    const next = Core.getContinueLevel(progress);
    const allDone = Core.getAllCompleted(progress);
    ui.coopProgressTitle.textContent = allDone ? '双人 100 关全部通过！' : '当前进度：合作' + next;
    ui.coopLevelsCompleted.textContent = done + ' / ' + Core.TOTAL_LEVELS;
    ui.coopLevelsStars.textContent = stars + ' / ' + (Core.TOTAL_LEVELS * 3);
    ui.coopLevelsProgressBar.style.width = ((done / Core.TOTAL_LEVELS) * 100).toFixed(1) + '%';
  }

  function openCoopLevels() {
    clearHeld();
    closeCoopModals();
    renderCoopLevels();
    setActiveScreen('coop-levels');
  }

  function closeCoopModals() {
    ['coopWinModal', 'coopFailModal', 'coopSettingsModal', 'coopResetModal', 'coopTutorialModal'].forEach(function (key) {
      if (ui[key]) ui[key].hidden = true;
    });
    settingsOpen = false;
    capturing = null;
    pendingCoopTutorialLevel = null;
    if (ui.coopLaughVideo) {
      try { ui.coopLaughVideo.pause(); ui.coopLaughVideo.currentTime = 0; } catch (err) {}
    }
  }

  function syncKeybindButtons() {
    document.querySelectorAll('.coop-keybind-btn').forEach(function (btn) {
      const who = btn.dataset.who, dir = btn.dataset.dir;
      const code = progress.controls[who] && progress.controls[who][dir];
      btn.textContent = Core.keyLabel(code);
      btn.classList.toggle('capturing', !!(capturing && capturing.who === who && capturing.dir === dir));
      if (capturing && capturing.who === who && capturing.dir === dir) btn.textContent = '请按键…';
    });
  }
  function openCoopSettings() {
    if (!ui.coopSettingsModal) return;
    clearHeld();
    settingsOpen = true;
    capturing = null;
    syncKeybindButtons();
    ui.coopSettingsModal.hidden = false;
  }
  function closeCoopSettings() {
    if (ui.coopSettingsModal) ui.coopSettingsModal.hidden = true;
    settingsOpen = false;
    capturing = null;
  }
  function openCoopReset() {
    if (ui.coopResetModal) ui.coopResetModal.hidden = false;
  }
  function closeCoopReset() {
    if (ui.coopResetModal) ui.coopResetModal.hidden = true;
  }  function clearHeld() {
    held.p1.clear(); held.p2.clear();
    dirStack.p1.length = 0; dirStack.p2.length = 0;
  }

  function ensureAudio() {
    if (!progress.soundOn) return null;
    try {
      if (!audioCtx) {
        const Ctx = global.AudioContext || global.webkitAudioContext;
        if (Ctx) audioCtx = new Ctx();
      }
      if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
    } catch (err) {}
    return audioCtx;
  }
  function beep(freq, dur, type, vol) {
    const ctx = ensureAudio();
    if (!ctx) return;
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type || 'square';
      osc.frequency.value = freq;
      gain.gain.value = vol || 0.035;
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + (dur || 0.08));
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(); osc.stop(ctx.currentTime + (dur || 0.08));
    } catch (err) {}
  }
  function playCoopSound(name) {
    if (!progress.soundOn) return;
    if (name === 'step') beep(190, 0.035, 'square', 0.018);
    else if (name === 'bump') beep(92, 0.07, 'square', 0.03);
    else if (name === 'switch') { beep(330, 0.06, 'square', 0.035); setTimeout(function () { beep(440, 0.07, 'square', 0.03); }, 70); }
    else if (name === 'collect') { beep(660, 0.07, 'square', 0.04); setTimeout(function () { beep(880, 0.09, 'square', 0.035); }, 75); }
    else if (name === 'portal') beep(520, 0.15, 'sine', 0.04);
    else if (name === 'fail') { beep(150, 0.16, 'sawtooth', 0.045); setTimeout(function () { beep(95, 0.22, 'sawtooth', 0.04); }, 120); }
    else if (name === 'start') beep(440, 0.08, 'square', 0.035);
  }

  function updateSoundButtons() {
    if (!ui.btnCoopSound) return;
    ui.btnCoopSound.setAttribute('aria-pressed', progress.soundOn ? 'true' : 'false');
    ui.btnCoopSound.textContent = progress.soundOn ? '♪ 音效' : '♪ 静音';
    ui.btnCoopSound.classList.toggle('is-muted', !progress.soundOn);
  }

  function initVisual() {
    visual = {
      p1: { rx: state.players.p1.x, ry: state.players.p1.y, moving: false, fromX: 0, fromY: 0, toX: 0, toY: 0, t: 0, dur: Core.MOVE_MS / 1000, dir: null, bumpT: 0, bumpDx: 0, bumpDy: 0 },
      p2: { rx: state.players.p2.x, ry: state.players.p2.y, moving: false, fromX: 0, fromY: 0, toX: 0, toY: 0, t: 0, dur: Core.MOVE_MS / 1000, dir: null, bumpT: 0, bumpDx: 0, bumpDy: 0 }
    };
  }
  function snapVisual(who) {
    if (!visual || !state) return;
    const p = state.players[who];
    const v = visual[who];
    v.moving = false; v.t = 0; v.rx = p.x; v.ry = p.y;
  }
  function snapAllVisual() {
    if (!visual || !state) return;
    snapVisual('p1'); snapVisual('p2');
  }

  function canAttemptMove(who, dx, dy) {
    const p = state.players[who];
    if (!p || p.atGoal) return false;
    const d = state.data;
    const tx = p.x + dx, ty = p.y + dy;
    if (tx < 1 || tx > d.size.w - 2 || ty < 1 || ty > d.size.h - 2) return false;
    if (d.grid[ty][tx] === Core.CELL.WALL) return false;
    if (Core.getBreakable(state, tx, ty)) return false;
    const gate = Core.getGate(state, tx, ty);
    if (gate && !gate.open) return false;
    const box = Core.getBox(state, tx, ty);
    if (box) {
      const bx = tx + dx, by = ty + dy;
      if (bx < 1 || bx > d.size.w - 2 || by < 1 || by > d.size.h - 2) return false;
      if (d.grid[by][bx] === Core.CELL.WALL) return false;
      if (Core.getBreakable(state, bx, by)) return false;
      const bg = Core.getGate(state, bx, by);
      if (bg && !bg.open) return false;
      if (Core.getBox(state, bx, by)) return false;
    }
    return true;
  }

  function isGameplayBlocked() {
    return activeScreen !== 'coop-game' || !state || !visual || settingsOpen ||
      (ui.coopTutorialModal && !ui.coopTutorialModal.hidden) ||
      (ui.coopWinModal && !ui.coopWinModal.hidden) ||
      (ui.coopFailModal && !ui.coopFailModal.hidden) ||
      (ui.coopResetModal && !ui.coopResetModal.hidden) ||
      state.won || state.failed;
  }

  function pushDirection(who, dir) {
    if (isGameplayBlocked()) return;
    const set = held[who];
    set.add(dir);
    const stack = dirStack[who];
    const idx = stack.indexOf(dir);
    if (idx >= 0) stack.splice(idx, 1);
    stack.push(dir);
    tryStartMove(who, dir);
  }
  function releaseDirection(who, dir) {
    held[who].delete(dir);
    const stack = dirStack[who];
    const idx = stack.indexOf(dir);
    if (idx >= 0) stack.splice(idx, 1);
  }
  function tryStartMove(who, dir) {
    if (isGameplayBlocked()) return false;
    const v = visual[who];
    if (v.moving) return false;
    const delta = Core.DIR_DELTA[dir];
    if (!delta) return false;
    if (!canAttemptMove(who, delta.x, delta.y)) {
      v.bumpT = 0.14; v.bumpDx = delta.x; v.bumpDy = delta.y;
      playCoopSound('bump');
      return false;
    }
    const p = state.players[who];
    v.fromX = p.x; v.fromY = p.y;
    v.toX = p.x + delta.x; v.toY = p.y + delta.y;
    v.rx = v.fromX; v.ry = v.fromY;
    v.dir = dir; v.t = 0; v.moving = true;
    return true;
  }
  function activeHeldDir(who) {
    const stack = dirStack[who];
    for (let i = stack.length - 1; i >= 0; i--) if (held[who].has(stack[i])) return stack[i];
    return null;
  }

  let winRecorded = false;
  function handleWin() {
    if (!state || !state.won || winRecorded) return;
    winRecorded = true;
    clearHeld();
    const collectedStars = state.collectibles.filter(function (c) { return c.type === 'star' && c.collected; }).length;
    const count = Math.max(1, Math.min(3, collectedStars));
    const resultStars = [count >= 1, count >= 2, count >= 3];
    Core.recordCompletion(progress, currentLevel, count, Math.round(state.elapsed * 1000), state.steps);
    saveProgress();
    updateCoverCoopSub();
    updateCoopHud();
    if (ui.coopWinLevel) ui.coopWinLevel.textContent = '合作' + currentLevel;
    if (ui.coopWinStars) ui.coopWinStars.innerHTML = resultStars.map(function (v) { return pixelStarHTML(v); }).join('');
    if (ui.coopWinTime) ui.coopWinTime.textContent = Core.formatTime(Math.round(state.elapsed * 1000));
    if (ui.coopWinSteps) ui.coopWinSteps.textContent = String(state.steps);
    if (ui.coopWinStarCount) ui.coopWinStarCount.textContent = count + ' / 3';
    if (ui.btnCoopNext) {
      if (currentLevel < Core.TOTAL_LEVELS) {
        ui.btnCoopNext.disabled = false;
        ui.btnCoopNext.textContent = '下一关 · 合作' + (currentLevel + 1);
      } else {
        ui.btnCoopNext.disabled = true;
        ui.btnCoopNext.textContent = '100 关全部通关！';
      }
    }
    if (ui.coopLaughVideo) {
      try {
        ui.coopLaughVideo.currentTime = 0;
        ui.coopLaughVideo.muted = false;
        const p = ui.coopLaughVideo.play();
        if (p && p.catch) p.catch(function () {});
      } catch (err) {}
    }
    if (ui.coopWinModal) ui.coopWinModal.hidden = false;
    playCoopSound('collect');
    setTimeout(function () { if (ui.btnCoopNext && !ui.btnCoopNext.disabled) ui.btnCoopNext.focus({ preventScroll: true }); }, 100);
  }

  function handleFail() {
    if (!state || !state.failed) return;
    clearHeld();
    if (ui.coopFailLevel) ui.coopFailLevel.textContent = '合作' + currentLevel;
    if (ui.coopFailReason) ui.coopFailReason.textContent = state.failText || '合作失败，重新来过吧！';
    if (ui.coopLaughVideo) { try { ui.coopLaughVideo.pause(); } catch (err) {} }
    if (ui.coopFailModal) ui.coopFailModal.hidden = false;
    playCoopSound('fail');
    setTimeout(function () { if (ui.btnCoopFailRetry) ui.btnCoopFailRetry.focus({ preventScroll: true }); }, 80);
  }

  function finishMove(who) {
    const v = visual[who];
    if (!v.moving) return;
    const dir = v.dir;
    v.moving = false; v.t = 0;
    const starsBefore = state.collectibles.filter(function (c) { return c.type === 'star' && c.collected; }).length;
    const goldKeyBefore = (state.keys.find(function (k) { return k.id === 'goldKey'; }) || {}).collected;
    const blueKeyBefore = (state.keys.find(function (k) { return k.id === 'blueKey'; }) || {}).collected;
    const res = Core.stepMove(state, who, dir);
    const starsNow = state.collectibles.filter(function (c) { return c.type === 'star' && c.collected; }).length;
    const goldKeyNow = (state.keys.find(function (k) { return k.id === 'goldKey'; }) || {}).collected;
    const blueKeyNow = (state.keys.find(function (k) { return k.id === 'blueKey'; }) || {}).collected;
    if (res.portal) {
      snapAllVisual();
      showSpeech('交换蘑菇：两人换位！', 1400);
      playCoopSound('portal');
    } else {
      snapVisual(who);
      if (res.ok) playCoopSound('step');
    }
    if (state.failed) { handleFail(); return; }
    if (state.won) { handleWin(); return; }
    if (res.ok && state.lastAction === 'lever') {
      showSpeech('拉杆已切换——小心桥突然收起！', 1500);
      playCoopSound('switch');
    } else if (res.ok) {
      if (starsNow > starsBefore) { showSpeech('找到一颗星！' + starsNow + ' / 3', 1400); playCoopSound('collect'); }
      else if (!goldKeyBefore && goldKeyNow) { showSpeech('奶娃拿到了金钥匙！', 1300); playCoopSound('collect'); }
      else if (!blueKeyBefore && blueKeyNow) { showSpeech('奶狗拿到了蓝钥匙！', 1300); playCoopSound('collect'); }
    }
    updateCoopHud();
  }

  function updateCoopHud() {
    if (!state) return;
    const data = state.data;
    if (ui.coopHudLevelName) ui.coopHudLevelName.textContent = '合作' + currentLevel;
    if (ui.coopHudTime) ui.coopHudTime.textContent = Core.formatTime(Math.round(state.elapsed * 1000));
    if (ui.coopHudSteps) ui.coopHudSteps.textContent = String(state.steps);
    const collectedStars = state.collectibles.filter(function (c) { return c.type === 'star' && c.collected; }).length;
    const shownStars = state.won ? Math.max(1, Math.min(3, collectedStars)) : collectedStars;
    if (ui.coopHudStars) ui.coopHudStars.innerHTML =
      [shownStars >= 1, shownStars >= 2, shownStars >= 3].map(function (v) { return pixelStarHTML(v); }).join('');
    if (ui.coopThemeTag) ui.coopThemeTag.textContent = '主题：' + data.theme.label;
    if (ui.coopTipTag) ui.coopTipTag.textContent = '坑点：' + data.theme.tip;
    if (ui.coopSizeTag) ui.coopSizeTag.textContent = data.size.w + ' × ' + data.size.h;
    const goldKey = state.keys.find(function (k) { return k.id === 'goldKey'; });
    const blueKey = state.keys.find(function (k) { return k.id === 'blueKey'; });
    if (ui.coopP1Star) ui.coopP1Star.textContent = collectedStars + ' / 3';
    if (ui.coopP2Bone) ui.coopP2Bone.textContent = collectedStars + ' / 3';
    if (ui.coopP1Key) ui.coopP1Key.textContent = !goldKey ? '无' : goldKey.collected ? '金钥匙 ✓' : '未拿到';
    if (ui.coopP2Key) ui.coopP2Key.textContent = !blueKey ? '无' : blueKey.collected ? '蓝钥匙 ✓' : '未拿到';
    if (ui.coopP1Goal) ui.coopP1Goal.textContent = state.players.p1.atGoal ? '已到出口' : '未到出口';
    if (ui.coopP2Goal) ui.coopP2Goal.textContent = state.players.p2.atGoal ? '已到出口' : '未到出口';
    if (ui.coopP1Card) ui.coopP1Card.classList.toggle('at-goal', state.players.p1.atGoal);
    if (ui.coopP2Card) ui.coopP2Card.classList.toggle('at-goal', state.players.p2.atGoal);
    const p1Keys = Core.CONTROL_DIRS.map(function (d) { return Core.keyLabel(progress.controls.p1[d]); }).join(' ');
    const p2Keys = Core.CONTROL_DIRS.map(function (d) { return Core.keyLabel(progress.controls.p2[d]); }).join(' ');
    if (ui.coopP1KeySummary) ui.coopP1KeySummary.textContent = p1Keys;
    if (ui.coopP2KeySummary) ui.coopP2KeySummary.textContent = p2Keys;
  }

  let pendingCoopTutorialLevel = null;

  function startCoopLevelNow(levelNumber) {
    const n = Math.floor(Number(levelNumber));
    if (!Core.isUnlocked(progress, n)) {
      showToast(n > 1 ? '请先通过合作' + (n - 1) + '才能解锁' : '合作关卡不存在');
      return false;
    }
    closeCoopModals();
    clearHeld();
    currentLevel = n;
    state = Core.createState(n);
    initVisual();
    winRecorded = false;
    lastFrame = 0;
    lastHudQuarter = -1;
    setActiveScreen('coop-game');
    updateCoopHud();
    updateSoundButtons();
    fitCoopCanvas();
    playCoopSound('start');
    showSpeech('主题：' + state.data.theme.label + '｜' + state.data.theme.tip, 2800);
    return true;
  }

  function openCoopTutorial(review) {
    if (!ui.coopTutorialModal) return;
    const target = review ? null : pendingCoopTutorialLevel;
    if (ui.coopTutorialNaiwaKeys) {
      ui.coopTutorialNaiwaKeys.textContent = Core.CONTROL_DIRS.map(function (d) { return Core.keyLabel(progress.controls.p1[d]); }).join(' / ');
    }
    if (ui.coopTutorialNaigouKeys) {
      ui.coopTutorialNaigouKeys.textContent = Core.CONTROL_DIRS.map(function (d) { return Core.keyLabel(progress.controls.p2[d]); }).join(' / ');
    }
    if (ui.btnCoopTutorialConfirm) ui.btnCoopTutorialConfirm.textContent = target ? '学会了，开始合作' + target : '知道了，继续游戏';
    clearHeld();
    ui.coopTutorialModal.hidden = false;
    setTimeout(function () { if (ui.btnCoopTutorialConfirm) ui.btnCoopTutorialConfirm.focus({ preventScroll: true }); }, 80);
  }

  function closeCoopTutorial() {
    if (ui.coopTutorialModal) ui.coopTutorialModal.hidden = true;
    pendingCoopTutorialLevel = null;
  }

  function confirmCoopTutorial() {
    const target = pendingCoopTutorialLevel;
    progress.tutorialSeen = true;
    saveProgress();
    if (ui.coopTutorialModal) ui.coopTutorialModal.hidden = true;
    pendingCoopTutorialLevel = null;
    if (target) startCoopLevelNow(target);
  }

  // First co-op entry always goes through the tutorial before the maze starts.
  function startCoopLevel(levelNumber, options) {
    const n = Math.floor(Number(levelNumber));
    if (!Core.isUnlocked(progress, n)) {
      showToast(n > 1 ? '请先通过合作' + (n - 1) + '才能解锁' : '合作关卡不存在');
      return false;
    }
    if (!progress.tutorialSeen && !(options && options.skipTutorial)) {
      pendingCoopTutorialLevel = n;
      openCoopTutorial(false);
      return true;
    }
    return startCoopLevelNow(n);
  }

  function fitCoopCanvas() {
    if (!state || !ui.coopCanvas) return;
    const logicalW = state.data.size.w * TILE;
    const logicalH = state.data.size.h * TILE;
    ui.coopCanvas.width = logicalW;
    ui.coopCanvas.height = logicalH;
    const vw = Math.max(320, global.innerWidth || 1280);
    const vh = Math.max(480, global.innerHeight || 800);
    const stageW = ui.coopStage ? (ui.coopStage.clientWidth || vw - 28) : vw - 28;
    const maxW = Math.max(300, Math.min(1180, stageW - 34, vw - 42));
    const hudH = ui.coopHud ? ui.coopHud.offsetHeight : 70;
    // Player cards sit under the map, so do not reserve their height here:
    // let the map itself fill the viewport instead of squeezing it.
    const maxH = Math.max(360, vh - hudH - 48);
    const scale = Math.max(0.7, Math.min(maxW / logicalW, maxH / logicalH, 10));
    const displayW = Math.floor(logicalW * scale);
    const displayH = Math.floor(logicalH * scale);
    ui.coopCanvas.style.width = displayW + 'px';
    ui.coopCanvas.style.height = displayH + 'px';
    if (ui.coopCaptionRow) ui.coopCaptionRow.style.width = displayW + 'px';
    if (ui.coopPlayersBar) ui.coopPlayersBar.style.width = displayW + 'px';
    ui.coopContext = ui.coopCanvas.getContext('2d');
    ui.coopContext.imageSmoothingEnabled = false;
  }

  function drawCoopFloor(ctx, x, y, data, now) {
    const px = x * TILE, py = y * TILE;
    const cell = data.grid[y][x];
    const colors = THEME_COLORS[data.themeId] || THEME_COLORS.doublePlate;
    const checker = (x + y) % 2 === 0;
    ctx.fillStyle = checker ? colors.path : '#d2a45f';
    ctx.fillRect(px, py, TILE, TILE);
    ctx.fillStyle = 'rgba(93, 62, 34, .12)';
    ctx.fillRect(px + 3, py + 4, 2, 2);
    ctx.fillRect(px + TILE - 6, py + TILE - 7, 2, 2);
    if (cell === Core.CELL.GOLD) {
      const pulse = 0.5 + 0.5 * Math.sin(now * 0.006 + x * 0.8 + y * 0.6);
      ctx.fillStyle = '#a93820'; ctx.fillRect(px, py, TILE, TILE);
      ctx.fillStyle = '#e56529'; ctx.fillRect(px + 1, py + 1, TILE - 2, TILE - 2);
      ctx.fillStyle = '#ff9c35';
      const wave = Math.round(Math.sin(now * 0.008 + x * 1.4 + y) * 2);
      ctx.fillRect(px + 3, py + 7 + wave, TILE - 6, 3);
      ctx.fillRect(px + 6, py + 13 - wave, TILE - 11, 2);
      ctx.fillStyle = 'rgba(255, 236, 142, ' + (0.45 + pulse * 0.45).toFixed(2) + ')';
      ctx.fillRect(px + 5, py + 4, 2, 2);
      ctx.fillRect(px + TILE - 8, py + 15, 2, 2);
    } else if (cell === Core.CELL.BLUE) {
      const pulse = 0.5 + 0.5 * Math.sin(now * 0.005 + x * 1.1 + y * 0.4);
      ctx.fillStyle = '#163f5c'; ctx.fillRect(px, py, TILE, TILE);
      ctx.fillStyle = '#256f96'; ctx.fillRect(px + 1, py + 1, TILE - 2, TILE - 2);
      ctx.fillStyle = '#50a9ca';
      const wave = Math.round(Math.cos(now * 0.007 + x + y * 1.3) * 2);
      ctx.fillRect(px + 3, py + 8 + wave, TILE - 6, 2);
      ctx.fillRect(px + 5, py + 14 - wave, TILE - 10, 2);
      ctx.fillStyle = 'rgba(182, 241, 252, ' + (0.42 + pulse * 0.45).toFixed(2) + ')';
      ctx.fillRect(px + 5, py + 4, 2, 2);
      ctx.fillRect(px + TILE - 7, py + 16, 2, 2);
    } else if (cell === Core.CELL.MUD) {
      ctx.fillStyle = '#4b451f'; ctx.fillRect(px, py, TILE, TILE);
      ctx.fillStyle = '#665c2e'; ctx.fillRect(px + 1, py + 1, TILE - 2, TILE - 2);
      const bub = Math.floor((now * 0.003 + x * 0.7 + y * 0.5) % 3);
      ctx.fillStyle = '#918243';
      ctx.fillRect(px + 5, py + 6 + bub, 5, 3);
      ctx.fillRect(px + 14, py + 13 - bub, 4, 3);
      ctx.fillStyle = '#2f2c17';
      ctx.fillRect(px + 10, py + 17, 3, 2);
    } else if (cell === Core.CELL.SPIKE) {
      ctx.fillStyle = '#3f343b'; ctx.fillRect(px, py, TILE, TILE);
      ctx.fillStyle = '#d8d2cb';
      for (let i = 0; i < 3; i++) {
        const sx = px + 3 + i * 7;
        ctx.fillRect(sx, py + 12, 2, 7);
        ctx.fillRect(sx + 2, py + 8, 2, 5);
        ctx.fillRect(sx + 4, py + 12, 2, 7);
      }
      ctx.fillStyle = '#77717a'; ctx.fillRect(px + 2, py + 18, TILE - 4, 3);
    }
  }

  function drawCoopWall(ctx, x, y, data) {
    const px = x * TILE, py = y * TILE;
    const colors = THEME_COLORS[data.themeId] || THEME_COLORS.doublePlate;
    ctx.fillStyle = '#16261b'; ctx.fillRect(px, py, TILE, TILE);
    ctx.fillStyle = colors.wall; ctx.fillRect(px + 1, py + 1, TILE - 2, TILE - 2);
    ctx.fillStyle = 'rgba(255,255,255,.13)'; ctx.fillRect(px + 2, py + 2, TILE - 4, 3);
    ctx.fillStyle = 'rgba(0,0,0,.2)'; ctx.fillRect(px + 2, py + TILE - 5, TILE - 4, 3);
    ctx.fillStyle = 'rgba(18,28,20,.35)';
    ctx.fillRect(px + 7, py + 7, 3, 3); ctx.fillRect(px + 15, py + 13, 3, 3);
  }

  function drawGate(ctx, gate, state, now) {
    const px = gate.x * TILE, py = gate.y * TILE;
    if (gate.open) {
      if (gate.type === 'bridge') {
        ctx.fillStyle = gate.overMud ? '#4b451f' : '#242d26';
        ctx.fillRect(px, py, TILE, TILE);
        ctx.fillStyle = '#9a6335'; ctx.fillRect(px, py + 4, TILE, TILE - 8);
        ctx.fillStyle = '#d39a57'; ctx.fillRect(px, py + 5, TILE, 3);
        ctx.fillStyle = '#6a4024';
        ctx.fillRect(px + 5, py + 4, 2, TILE - 8);
        ctx.fillRect(px + 16, py + 4, 2, TILE - 8);
        const timed = state.doubleBridge && (state.doubleBridge.phase === 'held' || state.doubleBridge.phase === 'countdown') && (gate.id === 'upperBridge' || gate.id === 'lowerBridge');
        if (gate.latched || timed) {
          // Green = permanent latch, gold = active double-bridge window.
          ctx.fillStyle = timed ? '#ffe36b' : '#8cff8e';
          ctx.fillRect(px + 2, py + 2, 3, 3); ctx.fillRect(px + TILE - 5, py + 2, 3, 3);
          ctx.fillRect(px + 2, py + TILE - 5, 3, 3); ctx.fillRect(px + TILE - 5, py + TILE - 5, 3, 3);
        }
      } else {
        ctx.fillStyle = 'rgba(83, 203, 113, .2)'; ctx.fillRect(px + 1, py + 1, TILE - 2, TILE - 2);
        ctx.fillStyle = '#6fe07f';
        ctx.fillRect(px + 2, py + 2, 4, 2); ctx.fillRect(px + 2, py + 2, 2, 4);
        ctx.fillRect(px + TILE - 6, py + TILE - 4, 4, 2); ctx.fillRect(px + TILE - 4, py + TILE - 6, 2, 4);
      }
      return;
    }
    if (gate.type === 'bridge') {
      ctx.fillStyle = '#20251f'; ctx.fillRect(px, py, TILE, TILE);
      ctx.fillStyle = gate.overMud ? '#5e542b' : '#252b26'; ctx.fillRect(px + 1, py + 1, TILE - 2, TILE - 2);
      ctx.fillStyle = '#7c4829';
      ctx.fillRect(px + 3, py + 2, 3, TILE - 4);
      ctx.fillRect(px + 10, py + 2, 3, TILE - 4);
      ctx.fillRect(px + 17, py + 2, 3, TILE - 4);
      ctx.fillStyle = '#ffb84d'; ctx.fillRect(px + 4, py + 3, 1, 3); ctx.fillRect(px + 18, py + TILE - 6, 1, 3);
    } else {
      const isVault = gate.type === 'vault';
      const key = gate.key ? state.keys.find(function (k) { return k.id === gate.key; }) : null;
      const base = isVault ? '#c99232' : gate.key === 'blueKey' ? '#2c79a0' : '#b97828';
      const hi = isVault ? '#ffe07b' : gate.key === 'blueKey' ? '#7dd5ef' : '#ffd45c';
      ctx.fillStyle = '#372318'; ctx.fillRect(px + 1, py + 1, TILE - 2, TILE - 2);
      ctx.fillStyle = base; ctx.fillRect(px + 3, py + 2, TILE - 6, TILE - 4);
      ctx.fillStyle = hi; ctx.fillRect(px + 4, py + 3, TILE - 8, 3);
      ctx.fillStyle = '#3a2418';
      ctx.fillRect(px + TILE / 2 - 2, py + 10, 4, 6);
      if (isVault) {
        const b = state.plates.find(function (p) { return p.id === 'bluePlate'; });
        const g = state.plates.find(function (p) { return p.id === 'goldPlate'; });
        ctx.fillStyle = b && b.pressed ? '#70d8f1' : '#43606a'; ctx.fillRect(px + 4, py + 16, 4, 4);
        ctx.fillStyle = g && g.pressed ? '#ffdf60' : '#6a5d3c'; ctx.fillRect(px + 16, py + 16, 4, 4);
      } else if (key) {
        ctx.fillStyle = key.collected ? '#86ed83' : hi; ctx.fillRect(px + 5, py + 4, 3, 3);
      }
    }
  }

  function drawPlate(ctx, plate, now) {
    const px = plate.x * TILE, py = plate.y * TILE;
    const cx = px + TILE / 2, cy = py + TILE / 2;
    const col = plate.owner === 'p1' ? '#ffd057' : plate.owner === 'p2' ? '#58bfe5' : plate.owner === 'box' ? '#d3ae62' : '#d7d2c5';
    const dark = plate.owner === 'p1' ? '#8b5b17' : plate.owner === 'p2' ? '#1e5f7d' : '#69542e';
    const off = plate.pressed ? 2 : 0;
    ctx.fillStyle = '#3b281a'; ctx.fillRect(px + 3, py + 4, TILE - 6, TILE - 8);
    ctx.fillStyle = plate.pressed ? dark : col; ctx.fillRect(px + 5, py + 6 + off, TILE - 10, TILE - 12 - off);
    ctx.fillStyle = plate.pressed ? col : 'rgba(255,255,255,.35)';
    ctx.fillRect(px + 7, py + 7 + off, TILE - 14, 3);
    if (plate.owner === 'p1') {
      ctx.fillStyle = '#fff0a0'; ctx.fillRect(cx - 2, cy - 2 + off, 4, 4);
    } else if (plate.owner === 'p2') {
      ctx.fillStyle = '#d5f5ff'; ctx.fillRect(cx - 2, cy - 2 + off, 4, 4);
    } else if (plate.hidden) {
      ctx.fillStyle = '#2b3138'; ctx.fillRect(px + 6, py + 7, 4, 3); ctx.fillRect(px + 13, py + 12, 5, 3); ctx.fillRect(px + 8, py + 12, 5, 5);
    } else {
      ctx.fillStyle = '#fff1b7'; ctx.fillRect(cx - 3, cy - 1 + off, 6, 2);
    }
  }

  function drawLever(ctx, lever) {
    const px = lever.x * TILE, py = lever.y * TILE;
    const col = lever.color === 'red' ? '#f05a45' : lever.color === 'blue' ? '#56bfe5' : '#ffd158';
    ctx.fillStyle = '#342319'; ctx.fillRect(px + 6, py + 17, 12, 4);
    ctx.fillStyle = '#8a8173'; ctx.fillRect(px + 9, py + 12, 6, 6);
    ctx.fillStyle = col;
    if (lever.on) {
      ctx.fillRect(px + 12, py + 6, 3, 8); ctx.fillRect(px + 14, py + 4, 5, 5);
    } else {
      ctx.fillRect(px + 7, py + 7, 3, 8); ctx.fillRect(px + 5, py + 5, 5, 5);
    }
    ctx.fillStyle = '#fff0c0'; ctx.fillRect(px + 10, py + 13, 2, 2);
  }

  function drawHayBox(ctx, box) {
    const px = box.x * TILE, py = box.y * TILE;
    ctx.fillStyle = '#472a17'; ctx.fillRect(px + 3, py + 3, TILE - 6, TILE - 6);
    ctx.fillStyle = '#d8a044'; ctx.fillRect(px + 5, py + 5, TILE - 10, TILE - 10);
    ctx.fillStyle = '#f3cd70'; ctx.fillRect(px + 6, py + 6, TILE - 12, 3);
    ctx.fillStyle = '#9c6428';
    ctx.fillRect(px + 7, py + 12, TILE - 14, 2); ctx.fillRect(px + 9, py + 16, TILE - 18, 2);
    ctx.fillStyle = '#6b3e1e'; ctx.fillRect(px + 11, py + 5, 2, TILE - 10);
  }

  function drawKey(ctx, key, now) {
    if (key.collected) return;
    const px = key.x * TILE, py = key.y * TILE + Math.round(Math.sin(now * 0.005 + key.x) * 1.5);
    const col = key.color === 'blue' ? '#64d3f4' : '#ffd65c';
    const dark = key.color === 'blue' ? '#1e607d' : '#79521a';
    ctx.fillStyle = dark; ctx.fillRect(px + 6, py + 6, 8, 8); ctx.fillRect(px + 13, py + 8, 7, 3); ctx.fillRect(px + 17, py + 10, 3, 5); ctx.fillRect(px + 14, py + 10, 2, 4);
    ctx.fillStyle = col; ctx.fillRect(px + 8, py + 8, 4, 4); ctx.fillRect(px + 14, py + 9, 4, 1);
  }

  function drawPortal(ctx, portal, now) {
    const cx = (portal.x + 0.5) * TILE, cy = (portal.y + 0.5) * TILE;
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.008 + portal.x);
    ctx.fillStyle = 'rgba(165, 111, 235, .25)'; ctx.fillRect(cx - 10 - pulse * 2, cy - 10 - pulse * 2, 20 + pulse * 4, 20 + pulse * 4);
    ctx.fillStyle = '#713f99'; ctx.fillRect(cx - 8, cy - 2, 16, 5); ctx.fillRect(cx - 5, cy - 7, 10, 15);
    ctx.fillStyle = '#cf9bff'; ctx.fillRect(cx - 4, cy - 5, 8, 4); ctx.fillRect(cx + 1, cy, 3, 4);
    ctx.fillStyle = '#8ef0e9'; ctx.fillRect(cx - 6, cy + 5, 3, 3); ctx.fillRect(cx + 4, cy - 6, 3, 3);
  }

  function drawCannon(ctx, cannon) {
    const px = cannon.x * TILE, py = cannon.y * TILE;
    ctx.fillStyle = '#2e2420'; ctx.fillRect(px + 4, py + 5, TILE - 8, TILE - 8);
    ctx.fillStyle = '#675b50'; ctx.fillRect(px + 6, py + 7, TILE - 12, TILE - 12);
    ctx.fillStyle = '#e4533f'; ctx.fillRect(px + 9, py + 10, TILE - 18, TILE - 18);
    ctx.fillStyle = cannon.firing ? '#ffe36d' : '#ff9b4c';
    ctx.fillRect(px + TILE / 2 - 2, py + TILE / 2 - 2, 4, 4);
  }

  function drawBreakable(ctx, br) {
    if (br.destroyed) return;
    const px = br.x * TILE, py = br.y * TILE;
    ctx.fillStyle = '#4a2b18'; ctx.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
    ctx.fillStyle = '#b9793e'; ctx.fillRect(px + 4, py + 4, TILE - 8, TILE - 8);
    ctx.fillStyle = '#ffd28a'; ctx.fillRect(px + 5, py + 5, TILE - 10, 2);
    ctx.fillStyle = '#6f4325';
    ctx.fillRect(px + 7, py + 7, 2, 10); ctx.fillRect(px + 12, py + 12, 5, 2); ctx.fillRect(px + 9, py + 12, 2, 5);
  }

  function drawCollectible(ctx, item, now) {
    if (item.collected) return;
    const cx = (item.x + 0.5) * TILE, cy = (item.y + 0.5) * TILE + Math.round(Math.sin(now * 0.005 + item.x * 1.3) * 1.5);
    if (item.type === 'star') {
      ctx.fillStyle = '#7b4318'; ctx.fillRect(cx - 2, cy - 8, 4, 16); ctx.fillRect(cx - 8, cy - 2, 16, 4); ctx.fillRect(cx - 5, cy - 5, 10, 10);
      ctx.fillStyle = '#ffd84e'; ctx.fillRect(cx - 2, cy - 6, 4, 12); ctx.fillRect(cx - 6, cy - 2, 12, 4); ctx.fillRect(cx - 4, cy - 4, 8, 8);
      ctx.fillStyle = '#fff5b5'; ctx.fillRect(cx - 1, cy - 2, 2, 4);
    } else {
      ctx.fillStyle = '#573b25'; ctx.fillRect(cx - 8, cy - 3, 16, 6); ctx.fillRect(cx - 8, cy - 6, 5, 5); ctx.fillRect(cx + 3, cy + 1, 5, 5);
      ctx.fillStyle = '#f5e9c7'; ctx.fillRect(cx - 7, cy - 2, 13, 4); ctx.fillRect(cx - 7, cy - 5, 4, 4); ctx.fillRect(cx + 3, cy + 1, 4, 4);
    }
  }

  function drawStartPad(ctx, x, y, who, now) {
    const px = x * TILE, py = y * TILE;
    const gold = who === 'p1';
    const base = gold ? '#f0cc6d' : '#86cde0';
    const dark = gold ? '#8d5a1b' : '#225e78';
    const light = gold ? '#fff0a2' : '#d5f6ff';
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.005 + (gold ? 0 : 1.7));
    // Color the entire spawn tile; the original character sprite sits on top.
    ctx.fillStyle = base; ctx.fillRect(px, py, TILE, TILE);
    ctx.fillStyle = 'rgba(255,255,255,' + (0.08 + pulse * 0.07).toFixed(2) + ')';
    ctx.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
    ctx.fillStyle = dark;
    ctx.fillRect(px + 3, py + 3, TILE - 6, 1); ctx.fillRect(px + 3, py + TILE - 4, TILE - 6, 1);
    ctx.fillRect(px + 3, py + 3, 1, TILE - 6); ctx.fillRect(px + TILE - 4, py + 3, 1, TILE - 6);
    ctx.fillStyle = light;
    ctx.fillRect(px + 2, py + 2, 4, 2); ctx.fillRect(px + 2, py + 2, 2, 4);
    ctx.fillRect(px + TILE - 6, py + 2, 4, 2); ctx.fillRect(px + TILE - 4, py + 2, 2, 4);
    ctx.fillRect(px + 2, py + TILE - 4, 4, 2); ctx.fillRect(px + 2, py + TILE - 6, 2, 4);
    ctx.fillRect(px + TILE - 6, py + TILE - 4, 4, 2); ctx.fillRect(px + TILE - 4, py + TILE - 6, 2, 4);
  }

  function drawExitDoor(ctx, x, y, who, reached, now) {
    const px = x * TILE, py = y * TILE;
    const gold = who === 'p1';
    const frameDark = gold ? '#6f471c' : '#1d526c';
    const frame = gold ? '#e8aa37' : '#3d94ba';
    const door = gold ? '#ffd45b' : '#72d8f2';
    const shade = gold ? '#c98527' : '#2f7898';
    const hi = gold ? '#fff2a6' : '#d6f8ff';
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.006 + (gold ? 0 : 1.8));
    ctx.fillStyle = 'rgba(255,255,255,' + (0.05 + pulse * 0.07).toFixed(2) + ')';
    ctx.fillRect(px + 1, py + 1, TILE - 2, TILE - 2);
    // Same door silhouette for both characters; only the palette changes.
    ctx.fillStyle = frameDark; ctx.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
    ctx.fillStyle = frame; ctx.fillRect(px + 3, py + 3, TILE - 6, TILE - 6);
    ctx.fillStyle = shade; ctx.fillRect(px + 5, py + 6, TILE - 10, TILE - 8);
    ctx.fillStyle = door; ctx.fillRect(px + 6, py + 7, TILE - 12, TILE - 10);
    ctx.fillStyle = frameDark; ctx.fillRect(px + TILE / 2 - 1, py + 7, 2, TILE - 10);
    ctx.fillStyle = hi;
    ctx.fillRect(px + 7, py + 5, 2, 5); ctx.fillRect(px + 9, py + 4, 6, 2); ctx.fillRect(px + 15, py + 5, 2, 5);
    ctx.fillRect(px + 7, py + 8, 2, 2);
    ctx.fillStyle = frameDark;
    ctx.fillRect(px + TILE / 2 - 3, py + 13, 2, 2); ctx.fillRect(px + TILE / 2 + 1, py + 13, 2, 2);
    ctx.fillStyle = hi; ctx.fillRect(px + 5, py + TILE - 5, TILE - 10, 2);
    if (reached) { ctx.fillStyle = '#8cff8e'; ctx.fillRect(px + 16, py + 3, 4, 4); }
  }

  function drawPlayerSprite(ctx, who, rx, ry, now) {
    const v = visual[who];
    let bumpX = 0, bumpY = 0;
    if (v && v.bumpT > 0) {
      const mag = Math.sin((1 - v.bumpT / 0.14) * Math.PI) * 2;
      bumpX = Math.round(v.bumpDx * mag); bumpY = Math.round(v.bumpDy * mag);
    }
    const cx = Math.round((rx + 0.5) * TILE) + bumpX;
    const cy = Math.round((ry + 0.5) * TILE) + bumpY;
    // Only the original character artwork and a neutral ground shadow are drawn.
    // No colored halo, corner lights or name plate above either character's head.
    ctx.fillStyle = 'rgba(22, 17, 18, .24)';
    ctx.fillRect(cx - 7, cy + 8, 14, 3);
    const sprite = who === 'p1' ? naiwaSprite : naigouSprite;
    if (sprite && sprite.complete && sprite.naturalWidth > 0) {
      const h = who === 'p1' ? 27 : 24;
      const w = h * (sprite.naturalWidth / sprite.naturalHeight);
      ctx.drawImage(sprite, Math.round(cx - w / 2), Math.round(cy - h / 2 - 1), Math.round(w), h);
    } else {
      ctx.fillStyle = who === 'p1' ? '#f4c841' : '#c8aa68';
      ctx.fillRect(cx - 7, cy - 8, 14, 16);
      ctx.fillStyle = who === 'p1' ? '#fff3cd' : '#f2e7c7'; ctx.fillRect(cx - 4, cy - 2, 8, 8);
      ctx.fillStyle = '#3a2a1d'; ctx.fillRect(cx - 4, cy - 5, 2, 2); ctx.fillRect(cx + 2, cy - 5, 2, 2);
    }
  }

  function renderCoop(now) {
    if (!state || !ui.coopCanvas) return;
    if (!ui.coopContext) ui.coopContext = ui.coopCanvas.getContext('2d');
    const ctx = ui.coopContext;
    const data = state.data;
    const width = data.size.w * TILE, height = data.size.h * TILE;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, width, height);
    for (let y = 0; y < data.size.h; y++) {
      for (let x = 0; x < data.size.w; x++) {
        if (data.grid[y][x] === Core.CELL.WALL) drawCoopWall(ctx, x, y, data);
        else drawCoopFloor(ctx, x, y, data, now);
      }
    }
    drawStartPad(ctx, data.starts.p1.x, data.starts.p1.y, 'p1', now);
    drawStartPad(ctx, data.starts.p2.x, data.starts.p2.y, 'p2', now);
    // Alarm lane for active player-triggered cannons.
    state.cannons.forEach(function (c) {
      const plate = Core.getPlateById(state, c.triggerPlate);
      if (!plate || !plate.pressed) return;
      const col = '#ff8a45';
      let x = c.x + c.dx, y = c.y + c.dy;
      for (let i = 0; i < 8; i++) {
        if (x < 1 || x > data.size.w - 2 || y < 1 || y > data.size.h - 2 || data.grid[y][x] === Core.CELL.WALL) break;
        ctx.fillStyle = 'rgba(255, 96, 58, ' + (0.11 + 0.07 * Math.sin(now * 0.025 + i)).toFixed(2) + ')';
        ctx.fillRect(x * TILE + 1, y * TILE + 1, TILE - 2, TILE - 2);
        if (Core.getBreakable(state, x, y)) break;
        x += c.dx; y += c.dy;
      }
    });
    // Open/closed gates first, then all objects.
    state.gates.forEach(function (g) { drawGate(ctx, g, state, now); });
    state.breakables.forEach(function (b) { drawBreakable(ctx, b); });
    state.collectibles.forEach(function (c) { drawCollectible(ctx, c, now); });
    state.keys.forEach(function (k) { drawKey(ctx, k, now); });
    state.portals.forEach(function (p) { drawPortal(ctx, p, now); });
    state.plates.forEach(function (p) { drawPlate(ctx, p, now); });
    state.levers.forEach(function (l) { drawLever(ctx, l); });
    state.boxes.forEach(function (b) { drawHayBox(ctx, b); });
    state.cannons.forEach(function (c) { drawCannon(ctx, c); });
    drawExitDoor(ctx, data.goals.p1.x, data.goals.p1.y, 'p1', state.players.p1.atGoal, now);
    drawExitDoor(ctx, data.goals.p2.x, data.goals.p2.y, 'p2', state.players.p2.atGoal, now);

    if (state.beamFx && state.beamFx.length) {
      state.beamFx.forEach(function (fx) {
        fx.cells.forEach(function (cell) {
          ctx.fillStyle = fx.hit ? 'rgba(255, 66, 46, .78)' : 'rgba(255, 177, 62, .48)';
          ctx.fillRect(cell.x * TILE + 3, cell.y * TILE + 3, TILE - 6, TILE - 6);
          ctx.fillStyle = 'rgba(255, 248, 205, .85)';
          ctx.fillRect(cell.x * TILE + TILE / 2 - 2, cell.y * TILE + 2, 4, TILE - 4);
        });
      });
    }
    if (state.portalFx) {
      const fx = state.portalFx;
      const t = Math.max(0, Math.min(1, 1 - (fx.until - state.clock) / 0.45));
      ctx.fillStyle = 'rgba(203, 155, 255, ' + (0.75 - t * 0.5).toFixed(2) + ')';
      const cx = (fx.x + 0.5) * TILE, cy = (fx.y + 0.5) * TILE, r = 5 + t * 12;
      ctx.fillRect(cx - r, cy - 2, r * 2, 4); ctx.fillRect(cx - 2, cy - r, 4, r * 2);
    }
    if (visual) {
      const p1 = visual.p1, p2 = visual.p2;
      drawPlayerSprite(ctx, 'p1', p1.rx, p1.ry, now);
      drawPlayerSprite(ctx, 'p2', p2.rx, p2.ry, now);
    }
  }  function updateCoopGameFrame(now, dt) {
    if (activeScreen !== 'coop-game' || !state || !visual) return;
    if (settingsOpen) return;
    if ((ui.coopTutorialModal && !ui.coopTutorialModal.hidden) ||
        (ui.coopWinModal && !ui.coopWinModal.hidden) ||
        (ui.coopFailModal && !ui.coopFailModal.hidden) ||
        (ui.coopResetModal && !ui.coopResetModal.hidden)) return;
    if (!state.won && !state.failed) {
      if (dt > 0) Core.tickState(state, dt);
      if (state.failed) { handleFail(); return; }
      if (state.won) { handleWin(); return; }
      for (let i = 0; i < 2; i++) {
        const who = i === 0 ? 'p1' : 'p2';
        const v = visual[who];
        if (v.bumpT > 0) v.bumpT = Math.max(0, v.bumpT - dt);
        if (v.moving) {
          v.t += dt / v.dur;
          if (v.t >= 1) {
            finishMove(who);
            if (state.won || state.failed) break;
          } else {
            const p = Math.max(0, Math.min(1, v.t));
            const eased = p * p * (3 - 2 * p);
            v.rx = v.fromX + (v.toX - v.fromX) * eased;
            v.ry = v.fromY + (v.toY - v.fromY) * eased;
          }
        } else if (!state.won && !state.failed) {
          const dir = activeHeldDir(who);
          if (dir) tryStartMove(who, dir);
        }
      }
      const quarter = Math.floor(state.elapsed * 4);
      if (quarter !== lastHudQuarter) {
        lastHudQuarter = quarter;
        if (ui.coopHudTime) ui.coopHudTime.textContent = Core.formatTime(Math.round(state.elapsed * 1000));
      }
    }
    if (speechUntil && now > speechUntil) hideSpeech();
    renderCoop(now);
  }

  function coopLoop(now) {
    const dt = lastFrame ? Math.min(0.05, Math.max(0, (now - lastFrame) / 1000)) : 0;
    lastFrame = now;
    if (activeScreen === 'coop-game') updateCoopGameFrame(now, dt);
    global.requestAnimationFrame(coopLoop);
  }

  function onCoopKeyDown(event) {
    if (capturing) {
      event.preventDefault();
      event.stopPropagation();
      if (event.code === 'Escape') {
        capturing = null; syncKeybindButtons(); return;
      }
      if (!Core.isBindableKeyCode(event.code)) {
        showToast('这个按键不能用于移动');
        return;
      }
      const target = capturing;
      const res = Core.rebindControl(progress.controls, target.who, target.dir, event.code);
      capturing = null;
      if (res.ok) {
        saveProgress();
        syncKeybindButtons();
        updateCoopHud();
        showToast(res.swapped ? '按键重复，已自动交换' : '按键已保存');
      }
      return;
    }
    if (settingsOpen) {
      if (event.code === 'Escape') { closeCoopSettings(); event.preventDefault(); event.stopPropagation(); }
      return;
    }
    if (ui.coopTutorialModal && !ui.coopTutorialModal.hidden) {
      if (event.code === 'Escape') { closeCoopTutorial(); event.preventDefault(); event.stopPropagation(); }
      return;
    }
    if (isGameplayBlocked()) return;
    const hit = Core.directionForCode(progress.controls, event.code);
    if (!hit) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    pushDirection(hit.who, hit.dir);
  }

  function onCoopKeyUp(event) {
    if (activeScreen !== 'coop-game') return;
    const hit = Core.directionForCode(progress.controls, event.code);
    if (!hit) return;
    event.preventDefault();
    event.stopPropagation();
    releaseDirection(hit.who, hit.dir);
  }

  function cacheCoopUi() {
    ui.toast = $('toast');
    ui.btnOpenCoop = $('btn-open-coop');
    ui.btnCoopSub = $('btn-coop-sub');
    ui.coopLevelsContainer = $('coop-levels-container');
    ui.btnCoopLevelsBack = $('btn-coop-levels-back');
    ui.btnCoopSettings = $('btn-coop-settings');
    ui.btnCoopReset = $('btn-coop-reset');
    ui.coopProgressTitle = $('coop-progress-title');
    ui.coopLevelsCompleted = $('coop-levels-completed');
    ui.coopLevelsStars = $('coop-levels-stars');
    ui.coopLevelsProgressBar = $('coop-levels-progress-bar');
    ui.coopHud = $('coop-hud');
    ui.coopStage = document.querySelector('.coop-stage');
    ui.coopCaptionRow = document.querySelector('.coop-caption-row');
    ui.coopPlayersBar = document.querySelector('.coop-players-bar');
    ui.btnCoopBackLevels = $('btn-coop-back-levels');
    ui.coopHudLevelName = $('coop-hud-level-name');
    ui.coopHudTime = $('coop-hud-time');
    ui.coopHudSteps = $('coop-hud-steps');
    ui.coopHudStars = $('coop-hud-stars');
    ui.btnCoopSettingsGame = $('btn-coop-settings-game');
    ui.btnCoopSound = $('btn-coop-sound');
    ui.btnCoopRestart = $('btn-coop-restart');
    ui.coopThemeTag = $('coop-theme-tag');
    ui.coopTipTag = $('coop-tip-tag');
    ui.coopSizeTag = $('coop-size-tag');
    ui.coopCanvas = $('coop-canvas');
    ui.coopSpeech = $('coop-speech');
    ui.coopP1KeySummary = $('coop-p1-key-summary');
    ui.coopP2KeySummary = $('coop-p2-key-summary');
    ui.coopP1Star = $('coop-p1-star');
    ui.coopP2Bone = $('coop-p2-bone');
    ui.coopP1Key = $('coop-p1-key');
    ui.coopP2Key = $('coop-p2-key');
    ui.coopP1Goal = $('coop-p1-goal');
    ui.coopP2Goal = $('coop-p2-goal');
    ui.coopP1Card = document.querySelector('.coop-player-card.p1-card');
    ui.coopP2Card = document.querySelector('.coop-player-card.p2-card');
    ui.coopWinModal = $('coop-win-modal');
    ui.coopWinLevel = $('coop-win-level');
    ui.coopWinStars = $('coop-win-stars');
    ui.coopWinTime = $('coop-win-time');
    ui.coopWinSteps = $('coop-win-steps');
    ui.coopWinStarCount = $('coop-win-star-count');
    ui.btnCoopNext = $('btn-coop-next');
    ui.btnCoopReplay = $('btn-coop-replay');
    ui.btnCoopWinLevels = $('btn-coop-win-levels');
    ui.coopLaughVideo = $('coop-laugh-video');
    ui.coopFailModal = $('coop-fail-modal');
    ui.coopFailLevel = $('coop-fail-level');
    ui.coopFailReason = $('coop-fail-reason');
    ui.btnCoopFailRetry = $('btn-coop-fail-retry');
    ui.btnCoopFailLevels = $('btn-coop-fail-levels');
    ui.coopSettingsModal = $('coop-settings-modal');
    ui.btnCoopSettingsClose = $('btn-coop-settings-close');
    ui.btnCoopPresetDefault = $('btn-coop-preset-default');
    ui.btnCoopResetKeys = $('btn-coop-reset-keys');
    ui.coopResetModal = $('coop-reset-modal');
    ui.btnCoopResetCancel = $('btn-coop-reset-cancel');
    ui.btnCoopResetConfirm = $('btn-coop-reset-confirm');
    ui.btnCoopHowto = $('btn-coop-howto');
    ui.btnCoopHelpGame = $('btn-coop-help-game');
    ui.coopTutorialModal = $('coop-tutorial-modal');
    ui.coopTutorialNaiwaKeys = $('coop-tutorial-naiwa-keys');
    ui.coopTutorialNaigouKeys = $('coop-tutorial-naigou-keys');
    ui.btnCoopTutorialConfirm = $('btn-coop-tutorial-confirm');
    ui.btnCoopTutorialBack = $('btn-coop-tutorial-back');
    ui.btnCoopTutorialClose = $('btn-coop-tutorial-close');
  }

  function bindCoopEvents() {
    if (ui.btnOpenCoop) ui.btnOpenCoop.addEventListener('click', function () {
      if (global.HeijingGame && global.HeijingGame.runtime && global.HeijingGame.runtime.getState &&
          global.HeijingGame.runtime.getState().screen === 'game') {
        global.HeijingGame.runtime.showScreen('cover');
      }
      openCoopLevels();
    });
    if (ui.btnCoopLevelsBack) ui.btnCoopLevelsBack.addEventListener('click', returnToCover);
    if (ui.btnCoopBackLevels) ui.btnCoopBackLevels.addEventListener('click', openCoopLevels);
    if (ui.btnCoopRestart) ui.btnCoopRestart.addEventListener('click', function () {
      if (currentLevel) startCoopLevel(currentLevel);
    });
    if (ui.coopLevelsContainer) ui.coopLevelsContainer.addEventListener('click', function (event) {
      const card = event.target.closest ? event.target.closest('.coop-level-card') : null;
      if (!card || card.disabled) return;
      startCoopLevel(Number(card.dataset.coopLevel));
    });
    if (ui.btnCoopSettings) ui.btnCoopSettings.addEventListener('click', openCoopSettings);
    if (ui.btnCoopSettingsGame) ui.btnCoopSettingsGame.addEventListener('click', openCoopSettings);
    if (ui.btnCoopHowto) ui.btnCoopHowto.addEventListener('click', function () { openCoopTutorial(true); });
    if (ui.btnCoopHelpGame) ui.btnCoopHelpGame.addEventListener('click', function () { openCoopTutorial(true); });
    if (ui.btnCoopTutorialConfirm) ui.btnCoopTutorialConfirm.addEventListener('click', confirmCoopTutorial);
    if (ui.btnCoopTutorialBack) ui.btnCoopTutorialBack.addEventListener('click', closeCoopTutorial);
    if (ui.btnCoopTutorialClose) ui.btnCoopTutorialClose.addEventListener('click', closeCoopTutorial);
    if (ui.coopTutorialModal) {
      const coopTutorialBackdrop = ui.coopTutorialModal.querySelector('.modal-backdrop');
      if (coopTutorialBackdrop) coopTutorialBackdrop.addEventListener('click', closeCoopTutorial);
    }
    if (ui.btnCoopSettingsClose) ui.btnCoopSettingsClose.addEventListener('click', closeCoopSettings);
    if (ui.btnCoopPresetDefault) ui.btnCoopPresetDefault.addEventListener('click', function () {
      progress.controls = Core.defaultControls(); saveProgress(); syncKeybindButtons(); updateCoopHud();
      showToast('已恢复 WASD + 方向键');
    });
    if (ui.btnCoopResetKeys) ui.btnCoopResetKeys.addEventListener('click', function () {
      progress.controls = Core.defaultControls(); saveProgress(); syncKeybindButtons(); updateCoopHud();
      showToast('双人按键已恢复默认');
    });
    document.querySelectorAll('.coop-keybind-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        capturing = { who: btn.dataset.who, dir: btn.dataset.dir };
        syncKeybindButtons();
      });
    });
    if (ui.btnCoopSound) ui.btnCoopSound.addEventListener('click', function () {
      progress.soundOn = !progress.soundOn;
      saveProgress(); updateSoundButtons();
      if (progress.soundOn) playCoopSound('collect');
    });
    if (ui.btnCoopReset) ui.btnCoopReset.addEventListener('click', openCoopReset);
    if (ui.btnCoopResetCancel) ui.btnCoopResetCancel.addEventListener('click', closeCoopReset);
    if (ui.btnCoopResetConfirm) ui.btnCoopResetConfirm.addEventListener('click', function () {
      const controls = JSON.parse(JSON.stringify(progress.controls));
      const soundOn = progress.soundOn;
      progress = Core.defaultProgress();
      progress.controls = controls; progress.soundOn = soundOn;
      saveProgress(); closeCoopReset(); updateCoverCoopSub(); renderCoopLevels();
      showToast('双人进度已重置');
    });
    if (ui.btnCoopNext) ui.btnCoopNext.addEventListener('click', function () {
      if (currentLevel < Core.TOTAL_LEVELS) startCoopLevel(currentLevel + 1);
    });
    if (ui.btnCoopReplay) ui.btnCoopReplay.addEventListener('click', function () { startCoopLevel(currentLevel); });
    if (ui.btnCoopWinLevels) ui.btnCoopWinLevels.addEventListener('click', openCoopLevels);
    if (ui.btnCoopFailRetry) ui.btnCoopFailRetry.addEventListener('click', function () { startCoopLevel(currentLevel); });
    if (ui.btnCoopFailLevels) ui.btnCoopFailLevels.addEventListener('click', openCoopLevels);
    global.addEventListener('keydown', onCoopKeyDown, true);
    global.addEventListener('keyup', onCoopKeyUp, true);
    global.addEventListener('blur', clearHeld);
    global.addEventListener('resize', function () {
      if (activeScreen === 'coop-game') { fitCoopCanvas(); renderCoop(performance.now()); }
    });
    global.addEventListener('orientationchange', function () {
      setTimeout(function () { if (activeScreen === 'coop-game') { fitCoopCanvas(); renderCoop(performance.now()); } }, 150);
    });
  }

  function getPlayerSnapshot(who) {
    if (!state || !visual) return null;
    const p = state.players[who], v = visual[who];
    return {
      x: p.x, y: p.y, renderX: Number(v.rx.toFixed(3)), renderY: Number(v.ry.toFixed(3)),
      atGoal: p.atGoal, moving: v.moving
    };
  }

  function getCoopStateSnapshot() {
    if (!state) return null;
    return {
      level: state.level,
      themeId: state.data.themeId,
      themeLabel: state.data.theme.label,
      size: { w: state.data.size.w, h: state.data.size.h },
      grid: state.data.grid.map(function (row) { return row.slice(); }),
      players: { p1: getPlayerSnapshot('p1'), p2: getPlayerSnapshot('p2') },
      starts: state.data.starts,
      goals: state.data.goals,
      steps: state.steps,
      elapsed: Number(state.elapsed.toFixed(3)),
      clock: Number(state.clock.toFixed(3)),
      won: state.won,
      failed: state.failed,
      failCause: state.failCause,
      failText: state.failText,
      culprit: state.culprit,
      victim: state.victim,
      gates: state.gates.map(function (g) { return { id: g.id, x: g.x, y: g.y, type: g.type, open: g.open, latched: g.latched, plates: g.plates || [], leversOn: g.leversOn || [], leversOff: g.leversOff || [], key: g.key || null }; }),
      plates: state.plates.map(function (p) { return { id: p.id, x: p.x, y: p.y, owner: p.owner, pressed: p.pressed, hidden: !!p.hidden }; }),
      levers: state.levers.map(function (l) { return { id: l.id, x: l.x, y: l.y, owner: l.owner, color: l.color, on: l.on }; }),
      keys: state.keys.map(function (k) { return { id: k.id, x: k.x, y: k.y, owner: k.owner, collected: k.collected }; }),
      boxes: state.boxes.map(function (b) { return { id: b.id, x: b.x, y: b.y }; }),
      breakables: state.breakables.map(function (b) { return { id: b.id, x: b.x, y: b.y, destroyed: b.destroyed }; }),
      collectibles: state.collectibles.map(function (c) { return { id: c.id, x: c.x, y: c.y, owner: c.owner, type: c.type, collected: c.collected }; }),
      portals: state.portals.map(function (p) { return { id: p.id, x: p.x, y: p.y }; }),
      cannons: state.cannons.map(function (c) { return { id: c.id, x: c.x, y: c.y, dx: c.dx, dy: c.dy, owner: c.owner, triggerPlate: c.triggerPlate, charge: Number(c.charge.toFixed(3)), firing: c.firing }; }),
      beamFx: state.beamFx.map(function (fx) { return { cells: fx.cells.map(function (c) { return { x: c.x, y: c.y }; }), until: fx.until, hit: fx.hit }; }),
      doubleBridge: state.doubleBridge ? { phase: state.doubleBridge.phase, active: state.doubleBridge.phase === 'held' || state.doubleBridge.phase === 'countdown', remaining: Number(state.doubleBridge.remaining.toFixed(3)), duration: state.doubleBridge.duration, locked: state.doubleBridge.phase === 'locked' } : null,
      portalLock: Number(state.portalLock.toFixed(3)),
      portalFx: state.portalFx ? { x: state.portalFx.x, y: state.portalFx.y, until: state.portalFx.until } : null
    };
  }

  const runtime = {
    openLevels: openCoopLevels,
    startLevel: startCoopLevel,
    openSettings: openCoopSettings,
    openTutorial: function () { openCoopTutorial(true); },
    closeSettings: closeCoopSettings,
    fitCanvas: fitCoopCanvas,
    restartLevel: function () { return startCoopLevel(currentLevel); },
    getState: function () {
      return {
        screen: activeScreen,
        level: currentLevel,
        progress: JSON.parse(JSON.stringify(progress)),
        controls: JSON.parse(JSON.stringify(progress.controls)),
        settingsOpen: settingsOpen,
        capturing: capturing ? { who: capturing.who, dir: capturing.dir } : null,
        modalOpen: !!((ui.coopTutorialModal && !ui.coopTutorialModal.hidden) || (ui.coopWinModal && !ui.coopWinModal.hidden) || (ui.coopFailModal && !ui.coopFailModal.hidden) || (ui.coopResetModal && !ui.coopResetModal.hidden)),
        tutorialModalOpen: !!(ui.coopTutorialModal && !ui.coopTutorialModal.hidden),
        winModalOpen: !!(ui.coopWinModal && !ui.coopWinModal.hidden),
        failModalOpen: !!(ui.coopFailModal && !ui.coopFailModal.hidden),
        resetModalOpen: !!(ui.coopResetModal && !ui.coopResetModal.hidden),
        game: getCoopStateSnapshot()
      };
    },
    getSprites: function () {
      return {
        naiwa: { loaded: !!(naiwaSprite && naiwaSprite.complete && naiwaSprite.naturalWidth > 0), width: naiwaSprite ? naiwaSprite.naturalWidth : 0, height: naiwaSprite ? naiwaSprite.naturalHeight : 0 },
        naigou: { loaded: !!(naigouSprite && naigouSprite.complete && naigouSprite.naturalWidth > 0), width: naigouSprite ? naigouSprite.naturalWidth : 0, height: naigouSprite ? naigouSprite.naturalHeight : 0 }
      };
    },
    debugMove: function (who, dir) {
      if (!state || state.won || state.failed) return { ok: false, reason: 'over' };
      const res = Core.stepMove(state, who, dir);
      snapAllVisual();
      if (state.failed) handleFail(); else if (state.won) handleWin(); else updateCoopHud();
      return res;
    },
    debugTeleport: function (who, x, y) {
      if (!state || !state.players[who] || state.won || state.failed) return false;
      state.players[who].x = x; state.players[who].y = y;
      snapAllVisual();
      Core.recomputeMechanisms(state, who);
      if (!state.failed) Core.getPlate ? null : null;
      const g = state.data.grid[y] && state.data.grid[y][x];
      if (g === Core.CELL.GOLD && who === 'p2') Core.tickState(state, 0);
      updateCoopHud();
      if (state.won) handleWin(); else if (state.failed) handleFail();
      return true;
    },
    debugSolveCurrent: function () {
      if (!currentLevel) return false;
      state = Core.solveLevel(currentLevel);
      initVisual(); snapAllVisual(); winRecorded = false;
      updateCoopHud();
      handleWin();
      return true;
    },
    getLaughVideoState: function () {
      const el = ui.coopLaughVideo;
      return el ? { src: el.currentSrc || el.src || '', paused: el.paused, currentTime: el.currentTime, duration: el.duration, videoWidth: el.videoWidth, videoHeight: el.videoHeight, muted: el.muted, readyState: el.readyState, error: el.error ? el.error.code : 0 } : null;
    }
  };

  function bootstrapCoop() {
    cacheCoopUi();
    progress = loadProgress();
    naiwaSprite = new Image();
    naiwaSprite.src = 'assets/naiwa_maze.png?v=' + ASSET_VERSION;
    naigouSprite = new Image();
    naigouSprite.src = 'assets/naigou_maze.png?v=' + ASSET_VERSION;
    bindCoopEvents();
    updateCoverCoopSub();
    updateSoundButtons();
    renderCoopLevels();
    setActiveScreen(activeScreen);
    global.requestAnimationFrame(coopLoop);
    document.documentElement.dataset.coopReady = '1';
  }

  Core.runtime = runtime;
  global.HeijingCoop = Core;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootstrapCoop);
  else bootstrapCoop();
})(typeof window !== 'undefined' ? window : globalThis);