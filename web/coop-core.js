(function (global) {
  'use strict';

  const TILE = 24;
  const TOTAL_LEVELS = 100;
  const STORAGE_KEY = 'heijing_coop_v1';
  const MOVE_MS = 118;
  // Temporary playtest switch: every co-op level can be opened directly. Set false to restore strict locking.
  const UNLOCK_ALL_FOR_PLAYTEST = true;
  const CELL = { FLOOR: 0, WALL: 1, GOLD: 2, BLUE: 3, MUD: 4, SPIKE: 5 };
  const DIR_DELTA = {
    up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 }
  };
  const CONTROL_DIRS = ['up', 'left', 'down', 'right'];
  const DEFAULT_CONTROLS = {
    p1: { up: 'KeyW', left: 'KeyA', down: 'KeyS', right: 'KeyD' },
    p2: { up: 'ArrowUp', left: 'ArrowLeft', down: 'ArrowDown', right: 'ArrowRight' }
  };

  const THEMES = {
    doublePlate: {
      id: 'doublePlate', label: '双板闸门', short: '双板', shortTip: '离板后双桥再维持4秒',
      tip: '两人同时踩住两块机关板时，上下两座桥一起打开；离开机关板后才开始计时 4 秒，时间到桥会收起。'
    },
    colorRoute: {
      id: 'colorRoute', label: '冷热分色', short: '分色', shortTip: '奶娃碰岩浆，奶狗碰水',
      tip: '奶娃能碰金色岩浆但怕蓝色寒水；奶狗能碰蓝色寒水但怕金色岩浆。'
    },
    keyDoor: {
      id: 'keyDoor', label: '钥匙互换', short: '钥匙', shortTip: '忘拿钥匙会被门卡住',
      tip: '奶娃拿金钥匙，奶狗拿蓝钥匙；没拿钥匙会卡在门前，队友还可能把桥松开。'
    },
    boxWeight: {
      id: 'boxWeight', label: '草垛压板', short: '草垛', shortTip: '草垛再推一步就掉泥里',
      tip: '把草垛推到压力板上；再推一步掉进泥里，机关就再也复位不了。'
    },
    swapMushroom: {
      id: 'swapMushroom', label: '交换蘑菇', short: '交换', shortTip: '踩蘑菇会把两人换位',
      tip: '踩到蘑菇会交换两人位置；队友踩板或过桥时千万别乱踩。'
    },
    friendlyCannon: {
      id: 'friendlyCannon', label: '借炮拆墙', short: '借炮', shortTip: '炮台按太久会轰飞队友',
      tip: '奶狗按住炮台开关，奶娃必须离开炮线；开关按太久会把队友轰飞。'
    },
    prankBridge: {
      id: 'prankBridge', label: '恶作剧拉杆', short: '拉杆', shortTip: '红拉杆会收起下方桥',
      tip: '红拉杆会收起下方桥，队友过桥时踩一下就会把他坑下去。'
    },
    mudMaze: {
      id: 'mudMaze', label: '泥沼危桥', short: '泥沼', shortTip: '泥沼两人都会死',
      tip: '泥沼两人都会死；桥一收，站在桥上的队友就会掉下去。'
    },
    leverLock: {
      id: 'leverLock', label: '双人拉杆', short: '双拉杆', shortTip: '拉杆能被队友再关掉',
      tip: '拉杆打开后会保持常开，但队友可以再关掉——别在过桥时手贱。'
    },
    gauntlet: {
      id: 'gauntlet', label: '友尽综合', short: '友尽', shortTip: '钥匙草垛炮台同时坑人',
      tip: '钥匙、草垛、红拉杆和炮台同时上场；每一步都可能坑死队友。'
    }
  };
  const THEME_IDS = Object.keys(THEMES);

  function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hash2(x, y, seed) {
    let h = Math.imul((x + 1013) | 0, 374761393) ^ Math.imul((y + 7919) | 0, 668265263) ^ Math.imul((seed + 31) | 0, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function cellKey(x, y) { return x + ',' + y; }

  function shuffleInPlace(list, rng) {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = list[i]; list[i] = list[j]; list[j] = t;
    }
    return list;
  }

  let themeScheduleCache = null;
  function buildThemeSchedule() {
    if (themeScheduleCache) return themeScheduleCache.slice();
    const rng = mulberry32(0xC0FFEE17);
    const deck = [];
    for (let copy = 0; copy < 10; copy++) {
      for (let i = 0; i < THEME_IDS.length; i++) deck.push(THEME_IDS[i]);
    }
    shuffleInPlace(deck, rng);
    // Level 1 is the core double-plate tutorial; every later level is drawn from
    // one fully shuffled 100-level deck, so themes never follow chapter order.
    const dp = deck.indexOf('doublePlate');
    let t = deck[0]; deck[0] = deck[dp]; deck[dp] = t;
    const ga = deck.indexOf('gauntlet', 80);
    if (ga >= 0 && ga !== 99) { t = deck[99]; deck[99] = deck[ga]; deck[ga] = t; }
    // Avoid adjacent duplicate themes while keeping level 1 and level 100 fixed.
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 1; i < 99; i++) {
        if (deck[i] !== deck[i - 1] && !(i === 98 && deck[i] === deck[i + 1])) continue;
        for (let j = i + 1; j < 98; j++) {
          if (deck[j] === deck[i - 1] || (i + 1 < 99 && deck[j] === deck[i + 1])) continue;
          t = deck[i]; deck[i] = deck[j]; deck[j] = t;
          break;
        }
      }
    }
    for (let i = 98; i >= 96; i--) {
      if (deck[i] !== 'gauntlet') continue;
      for (let j = 1; j <= 95; j++) {
        if (deck[j] === 'gauntlet' || deck[j - 1] === 'gauntlet' || deck[j + 1] === 'gauntlet') continue;
        const tmp = deck[i]; deck[i] = deck[j]; deck[j] = tmp;
        break;
      }
    }
    themeScheduleCache = deck.slice();
    return deck;
  }
  function getThemeForLevel(level) {
    const n = clamp(Math.floor(level), 1, TOTAL_LEVELS);
    return buildThemeSchedule()[n - 1];
  }

  function getLevelSize(level) {
    const n = clamp(Math.floor(level), 1, TOTAL_LEVELS);
    return {
      w: 13 + 2 * Math.min(4, Math.floor((n - 1) / 20)),
      h: 9 + 2 * Math.min(2, Math.floor((n - 1) / 34))
    };
  }

  function getExtraHazardBudget(level) {
    const n = clamp(Math.floor(level), 1, TOTAL_LEVELS);
    return Math.min(10, Math.floor((n - 1) / 9));
  }

  function getDifficultyRating(level) {
    const n = clamp(Math.floor(level), 1, TOTAL_LEVELS);
    return clamp(1 + Math.floor((n - 1) / 10), 1, 10);
  }

  function getDifficultyScore(level) {
    const n = clamp(Math.floor(level), 1, TOTAL_LEVELS);
    const size = getLevelSize(n);
    return n * 2 + (size.w - 13) * 5 + (size.h - 9) * 6 + getExtraHazardBudget(n) * 3;
  }

  function generateLevel(levelNumber) {
    const level = clamp(Math.floor(levelNumber), 1, TOTAL_LEVELS);
    const themeId = getThemeForLevel(level);
    const theme = THEMES[themeId];
    const size = getLevelSize(level);
    const w = size.w, h = size.h;
    const grid = Array.from({ length: h }, function () { return Array(w).fill(CELL.FLOOR); });
    for (let x = 0; x < w; x++) { grid[0][x] = CELL.WALL; grid[h - 1][x] = CELL.WALL; }
    for (let y = 0; y < h; y++) { grid[y][0] = CELL.WALL; grid[y][w - 1] = CELL.WALL; }

    const mid = Math.floor(w / 2);
    const barY = Math.floor(h / 2);
    const upY = 2;
    const lowY = h - 3;
    const starts = { p1: { x: 1, y: 1 }, p2: { x: w - 2, y: h - 2 } };
    const goals = { p1: { x: w - 2, y: 1 }, p2: { x: 1, y: h - 2 } };

    for (let y = 1; y <= h - 2; y++) {
      if (y !== upY && y !== lowY) grid[y][mid] = CELL.WALL;
    }
    for (let x = 1; x <= mid - 1; x++) grid[barY][x] = CELL.WALL;
    grid[barY][2] = CELL.GOLD;
    grid[barY][mid - 2] = CELL.BLUE;
    for (let x = mid + 1; x <= w - 2; x++) grid[barY][x] = CELL.WALL;
    grid[barY][mid + 1] = CELL.BLUE;
    grid[barY][w - 3] = CELL.GOLD;

    const flags = {
      keyDoor: themeId === 'keyDoor' || themeId === 'gauntlet',
      box: themeId === 'boxWeight' || themeId === 'gauntlet',
      prank: themeId === 'prankBridge' || themeId === 'gauntlet',
      cannon: themeId === 'friendlyCannon' || themeId === 'gauntlet',
      portals: themeId === 'swapMushroom',
      mud: themeId === 'mudMaze' || themeId === 'gauntlet',
      leverLock: themeId === 'leverLock',
      doublePlate: themeId === 'doublePlate'
    };

    const gates = [], plates = [], levers = [], keys = [], boxes = [], breakables = [], portals = [], cannons = [], collectibles = [];

    if (flags.cannon) {
      grid[1][w - 3] = CELL.WALL;
      grid[3][w - 2] = CELL.WALL;
      breakables.push({ id: 'goalCrate', x: w - 2, y: 2, hp: 1 });
    } else {
      grid[2][w - 2] = CELL.WALL;
    }

    let upperBridge = null, lowerBridge = null;
    if (flags.leverLock) {
      levers.push({ id: 'blueLever', x: w - 3, y: 2, owner: 'p2', color: 'blue', defaultOn: false, label: '蓝拉杆' });
      levers.push({ id: 'goldLever', x: w - 3, y: barY + 1, owner: 'p1', color: 'gold', defaultOn: false, label: '金拉杆' });
      upperBridge = { id: 'upperBridge', x: mid, y: upY, type: 'bridge', leversOn: ['blueLever'], label: '上方桥' };
      lowerBridge = { id: 'lowerBridge', x: mid, y: lowY, type: 'bridge', leversOn: ['goldLever'], label: '下方桥' };
    } else {
      plates.push({ id: 'bluePlate', x: w - 3, y: 2, owner: 'p2', label: '奶狗压板' });
      let goldPlateY = barY + 1;
      if (flags.keyDoor) {
        keys.push({ id: 'goldKey', x: 2, y: 3, owner: 'p1', color: 'gold' });
        keys.push({ id: 'blueKey', x: w - 2, y: Math.min(h - 2, barY + 2), owner: 'p2', color: 'blue' });
        gates.push({ id: 'goldDoor', x: w - 3, y: barY + 1, type: 'door', key: 'goldKey', label: '金钥匙门' });
        gates.push({ id: 'blueDoor', x: mid + 1, y: barY - 1, type: 'door', key: 'blueKey', label: '蓝钥匙门' });
        goldPlateY = barY + 2;
      }
      plates.push({ id: 'goldPlate', x: w - 3, y: goldPlateY, owner: 'p1', label: '奶娃压板' });
      const lowerPlates = ['goldPlate'];
      if (flags.box) {
        plates.push({ id: 'boxPlate', x: w - 4, y: h - 2, owner: 'box', label: '重物压板' });
        boxes.push({ id: 'hayBale', x: w - 3, y: h - 2 });
        if (w - 5 >= 1) grid[h - 2][w - 5] = CELL.MUD;
        lowerPlates.push('boxPlate');
      }
      upperBridge = { id: 'upperBridge', x: mid, y: upY, type: 'bridge', plates: ['bluePlate'], label: '上方桥' };
      lowerBridge = { id: 'lowerBridge', x: mid, y: lowY, type: 'bridge', plates: lowerPlates, label: '下方桥' };
    }

    if (flags.prank) {
      levers.push({ id: 'prankLever', x: w - 2, y: barY + 1, owner: 'any', color: 'red', defaultOn: true, blocksGate: 'lowerBridge', label: '恶作剧拉杆' });
      lowerBridge.leversOff = ['prankLever'];
    }
    if (flags.mud) lowerBridge.overMud = true;
    if (flags.doublePlate) {
      // Both bridges are opened together for exactly four seconds when both plates are pressed.
      gates.push({ id: 'vaultGate', x: w - 3, y: 1, type: 'vault', latch: true, plates: ['bluePlate', 'goldPlate'], label: '终点闸门' });
    }
    gates.push(upperBridge);
    gates.push(lowerBridge);

    if (flags.cannon) {
      plates.push({ id: 'cannonSwitch', x: 2, y: h - 3, owner: 'p2', label: '炮台开关', hidden: true });
      cannons.push({ id: 'friendlyCannon', x: w - 2, y: 3, dx: 0, dy: -1, triggerPlate: 'cannonSwitch', owner: 'p2', delay: 0.55, label: '借炮拆墙' });
    }
    if (flags.portals) {
      portals.push({ id: 'portalA', x: mid - 3, y: barY + 1, label: '交换蘑菇' });
      portals.push({ id: 'portalB', x: w - 2, y: barY + 1, label: '交换蘑菇' });
    }
    // Every co-op level contains exactly three collectible stars, collectable by either character.
    // star1 and star3 sit right after the two bridges on the verified cooperative route;
    // star2 sits in the upper-right room on the route to the blue plate. All three are
    // always reachable and are collected naturally while solving the level.
    collectibles.push({ id: 'star1', x: mid + 1, y: 2, owner: 'any', type: 'star' });
    collectibles.push({ id: 'star2', x: w - 3, y: 3, owner: 'any', type: 'star' });
    collectibles.push({ id: 'star3', x: mid - 1, y: lowY, owner: 'any', type: 'star' });
    const reserved = new Set();
    function reserve(x, y) { if (x >= 1 && x <= w - 2 && y >= 1 && y <= h - 2) reserved.add(cellKey(x, y)); }
    for (let x = 1; x <= w - 2; x++) {
      reserve(x, 1); reserve(x, 2); reserve(x, lowY); reserve(x, h - 2); reserve(x, barY);
    }
    for (let y = 1; y <= h - 2; y++) {
      reserve(1, y); reserve(mid - 1, y); reserve(mid, y); reserve(mid + 1, y); reserve(w - 3, y); reserve(w - 2, y);
    }
    for (let x = mid + 1; x <= w - 2; x++) reserve(x, barY + 1);
    for (let y = 1; y <= barY + 1; y++) reserve(2, y);
    for (let y = 4; y <= Math.max(4, barY); y++) reserve(mid - 2, y);
    [starts.p1, starts.p2, goals.p1, goals.p2].forEach(function (p) { reserve(p.x, p.y); });
    [gates, plates, levers, keys, boxes, breakables, portals, cannons, collectibles].forEach(function (list) {
      list.forEach(function (o) { reserve(o.x, o.y); });
    });

    function touchingCells(list, x, y) {
      for (let i = 0; i < list.length; i++) {
        const o = list[i];
        if (o.x === x && o.y === y) return true;
      }
      return false;
    }
    function isFreeForHazard(x, y) {
      if (x < 1 || x > w - 2 || y < 1 || y > h - 2) return false;
      if (grid[y][x] !== CELL.FLOOR) return false;
      if (reserved.has(cellKey(x, y))) return false;
      if (touchingCells(gates, x, y) || touchingCells(plates, x, y) || touchingCells(levers, x, y) ||
          touchingCells(keys, x, y) || touchingCells(boxes, x, y) || touchingCells(breakables, x, y) ||
          touchingCells(portals, x, y) || touchingCells(collectibles, x, y) || touchingCells(cannons, x, y)) return false;
      return true;
    }
    function placeHazards(tiles, kind) {
      let placed = 0;
      for (let i = 0; i < tiles.length; i++) {
        const t = tiles[i];
        if (!isFreeForHazard(t.x, t.y)) continue;
        const code = kind === 'auto' ? ((placed + i) % 2 === 0 ? CELL.GOLD : CELL.BLUE) : kind;
        grid[t.y][t.x] = code;
        placed++;
      }
      return placed;
    }

    if (themeId === 'colorRoute') {
      placeHazards([
        { x: mid + 2, y: barY - 1 }, { x: w - 4, y: barY - 1 },
        { x: mid + 2, y: barY + 1 }, { x: w - 4, y: barY + 1 },
        { x: mid - 3, y: barY - 1 }, { x: 3, y: barY + 1 }
      ], 'auto');
    }
    if (flags.mud) {
      placeHazards([
        { x: mid + 2, y: barY + 1 }, { x: w - 4, y: barY + 1 },
        { x: mid - 3, y: barY + 1 }, { x: 3, y: barY + 1 },
        { x: mid + 2, y: barY - 1 }, { x: w - 4, y: barY - 1 },
        { x: mid - 3, y: barY - 1 }, { x: 3, y: barY - 1 }
      ], CELL.MUD);
    }
    if (themeId === 'gauntlet') {
      placeHazards([
        { x: mid - 3, y: barY - 1 }, { x: 3, y: barY - 1 },
        { x: mid + 2, y: barY - 1 }, { x: w - 4, y: barY - 1 },
        { x: mid - 3, y: barY + 1 }, { x: 3, y: barY + 1 }
      ], 'auto');
    }

    const extraBudget = getExtraHazardBudget(level);
    if (extraBudget > 0) {
      const rng = mulberry32((Math.imul(level, 0x9E3779B1) ^ 0x51F15EED) >>> 0);
      const pool = [];
      for (let y = 3; y <= h - 3; y++) {
        for (let x = 3; x <= w - 4; x++) {
          if (isFreeForHazard(x, y)) pool.push({ x: x, y: y });
        }
      }
      shuffleInPlace(pool, rng);
      const placedNow = [];
      for (let i = 0; i < pool.length && placedNow.length < extraBudget; i++) {
        const p = pool[i];
        if (placedNow.some(function (q) { return Math.abs(q.x - p.x) + Math.abs(q.y - p.y) <= 1; })) continue;
        const idx = placedNow.length + level;
        let code = idx % 2 === 0 ? CELL.GOLD : CELL.BLUE;
        if (level >= 60 && idx % 5 === 0) code = CELL.SPIKE;
        grid[p.y][p.x] = code;
        placedNow.push(p);
      }
    }

    [starts.p1, starts.p2, goals.p1, goals.p2, gates, plates, levers, keys, boxes, breakables, portals, collectibles].forEach(function (item) {
      if (Array.isArray(item)) {
        item.forEach(function (o) { if (grid[o.y] && grid[o.y][o.x] && grid[o.y][o.x] >= CELL.GOLD) grid[o.y][o.x] = CELL.FLOOR; });
      } else if (grid[item.y] && grid[item.y][item.x] >= CELL.GOLD) {
        grid[item.y][item.x] = CELL.FLOOR;
      }
    });
    grid[barY][2] = CELL.GOLD;
    grid[barY][mid - 2] = CELL.BLUE;
    grid[barY][mid + 1] = CELL.BLUE;
    grid[barY][w - 3] = CELL.GOLD;

    return {
      level: level, mode: 'coop', themeId: themeId, theme: theme,
      size: { w: w, h: h }, mid: mid, barY: barY, upY: upY, lowY: lowY,
      grid: grid, starts: starts, goals: goals, gates: gates, plates: plates,
      levers: levers, keys: keys, boxes: boxes, breakables: breakables,
      portals: portals, cannons: cannons, collectibles: collectibles,
      flags: flags, extraHazards: extraBudget, chain: '合作' + level, tip: theme.tip, tipShort: theme.shortTip
    };
  }

  const levelCache = new Map();
  function getLevel(level) {
    const n = clamp(Math.floor(level), 1, TOTAL_LEVELS);
    if (!levelCache.has(n)) levelCache.set(n, generateLevel(n));
    return levelCache.get(n);
  }

  function getGate(state, x, y) {
    for (let i = 0; i < state.gates.length; i++) if (state.gates[i].x === x && state.gates[i].y === y) return state.gates[i];
    return null;
  }
  function getPlate(state, x, y) {
    for (let i = 0; i < state.plates.length; i++) if (state.plates[i].x === x && state.plates[i].y === y) return state.plates[i];
    return null;
  }
  function getPlateById(state, id) {
    for (let i = 0; i < state.plates.length; i++) if (state.plates[i].id === id) return state.plates[i];
    return null;
  }
  function getLever(state, x, y) {
    for (let i = 0; i < state.levers.length; i++) if (state.levers[i].x === x && state.levers[i].y === y) return state.levers[i];
    return null;
  }
  function getLeverById(state, id) {
    for (let i = 0; i < state.levers.length; i++) if (state.levers[i].id === id) return state.levers[i];
    return null;
  }
  function getBox(state, x, y) {
    for (let i = 0; i < state.boxes.length; i++) if (state.boxes[i].x === x && state.boxes[i].y === y) return state.boxes[i];
    return null;
  }
  function getBreakable(state, x, y) {
    for (let i = 0; i < state.breakables.length; i++) {
      const b = state.breakables[i];
      if (b.x === x && b.y === y && !b.destroyed) return b;
    }
    return null;
  }
  function getPortal(state, x, y) {
    for (let i = 0; i < state.portals.length; i++) if (state.portals[i].x === x && state.portals[i].y === y) return state.portals[i];
    return null;
  }
  function getKeyAt(state, x, y, who) {
    for (let i = 0; i < state.keys.length; i++) {
      const k = state.keys[i];
      if (k.x === x && k.y === y && !k.collected && k.owner === who) return k;
    }
    return null;
  }
  function getCollectibleAt(state, x, y, who) {
    for (let i = 0; i < state.collectibles.length; i++) {
      const c = state.collectibles[i];
      if (c.x === x && c.y === y && !c.collected && (c.owner === who || c.owner === 'any')) return c;
    }
    return null;
  }

  function createState(levelNumber) {
    const n = clamp(Math.floor(levelNumber), 1, TOTAL_LEVELS);
    const data = getLevel(n);
    const state = {
      level: n, data: data, clock: 0, elapsed: 0, steps: 0,
      lastMover: null, lastAction: '', portalLock: 0, portalFx: null, beamFx: [],
      doubleBridge: { phase: 'idle', remaining: 0, duration: 4 },
      won: false, failed: false, failCause: '', failText: '', culprit: null, victim: null,
      players: {
        p1: { id: 'p1', x: data.starts.p1.x, y: data.starts.p1.y, atGoal: false },
        p2: { id: 'p2', x: data.starts.p2.x, y: data.starts.p2.y, atGoal: false }
      },
      gates: data.gates.map(function (g) { return Object.assign({}, g, { open: false, latched: false, anim: 0 }); }),
      plates: data.plates.map(function (p) { return Object.assign({}, p, { pressed: false }); }),
      levers: data.levers.map(function (l) { return Object.assign({}, l, { on: !!l.defaultOn }); }),
      keys: data.keys.map(function (k) { return Object.assign({}, k, { collected: false }); }),
      boxes: data.boxes.map(function (b) { return Object.assign({}, b); }),
      breakables: data.breakables.map(function (b) { return Object.assign({}, b, { destroyed: false }); }),
      portals: data.portals.map(function (p) { return Object.assign({}, p); }),
      cannons: data.cannons.map(function (c) { return Object.assign({}, c, { charge: 0, firing: false }); }),
      collectibles: data.collectibles.map(function (c) { return Object.assign({}, c, { collected: false }); })
    };
    recomputeMechanisms(state, null);
    return state;
  }

  function playerAt(state, x, y) {
    if (state.players.p1.x === x && state.players.p1.y === y) return state.players.p1;
    if (state.players.p2.x === x && state.players.p2.y === y) return state.players.p2;
    return null;
  }

  function isPlatePressed(state, plate) {
    if (!plate) return false;
    if (plate.owner === 'box') return state.boxes.some(function (b) { return b.x === plate.x && b.y === plate.y; });
    if (plate.owner === 'any') {
      return state.boxes.some(function (b) { return b.x === plate.x && b.y === plate.y; }) || playerAt(state, plate.x, plate.y) !== null;
    }
    const p = state.players[plate.owner];
    return !!p && p.x === plate.x && p.y === plate.y;
  }

  function gateShouldOpen(state, gate) {
    if (gate.latched) return true;
    if (state.data.flags.doublePlate && state.doubleBridge &&
        (gate.id === 'upperBridge' || gate.id === 'lowerBridge')) {
      if (state.doubleBridge.phase === 'held' || state.doubleBridge.phase === 'countdown') return true;
      if (state.doubleBridge.phase === 'locked') return false;
    }
    if (gate.plates && gate.plates.length) {
      for (let i = 0; i < gate.plates.length; i++) {
        const pl = getPlateById(state, gate.plates[i]);
        if (!pl || !pl.pressed) return false;
      }
    }
    if (gate.leversOn && gate.leversOn.length) {
      for (let i = 0; i < gate.leversOn.length; i++) {
        const lv = getLeverById(state, gate.leversOn[i]);
        if (!lv || !lv.on) return false;
      }
    }
    if (gate.leversOff && gate.leversOff.length) {
      for (let i = 0; i < gate.leversOff.length; i++) {
        const lv = getLeverById(state, gate.leversOff[i]);
        if (lv && lv.on) return false;
      }
    }
    if (gate.key) {
      const key = state.keys.find(function (k) { return k.id === gate.key; });
      if (!key || !key.collected) return false;
    }
    return true;
  }

  function triggerFail(state, cause, opts) {
    if (!state || state.won || state.failed) return;
    opts = opts || {};
    const names = { p1: '奶娃', p2: '奶狗' };
    state.failed = true;
    state.failCause = cause;
    state.victim = opts.victim || null;
    state.culprit = opts.culprit || opts.victim || null;
    const victim = opts.victim, culprit = opts.culprit || opts.victim;
    if (cause === 'gate') {
      state.failText = culprit && victim && culprit !== victim
        ? names[culprit] + '松开了机关，' + names[victim] + '掉进桥底了！'
        : (victim ? names[victim] + '自己松开了机关，掉进桥底了！' : '机关桥突然收起，有人掉下去了！');
    } else if (cause === 'cannon') {
      state.failText = culprit && victim && culprit !== victim
        ? names[culprit] + '按着炮台不放，把' + names[victim] + '轰飞了！'
        : (victim ? names[victim] + '自己站在炮线上被轰飞了！' : '有人被借来的大炮轰飞了！');
    } else if (cause === 'doubleBridgeTimeout') {
      state.failText = victim
        ? '双桥倒计时结束，' + names[victim] + '没来得及过桥，掉进桥底了！'
        : '双桥倒计时结束，两座桥一起收起来了！';
    } else if (cause === 'boxHazard') {
      state.failText = names[culprit || 'p1'] + '把草垛推进了危险区，机关再也复位不了！';
    } else if (cause === 'mud') {
      state.failText = victim ? names[victim] + '踩进了泥沼！' : '有人踩进了泥沼！';
    } else if (cause === 'spike') {
      state.failText = victim ? names[victim] + '踩中了尖刺！' : '有人踩中了尖刺！';
    } else if (cause === 'gold') {
      state.failText = victim === 'p2' ? '奶狗碰到金色热浪，被烫得原地重开！' : '有人碰到金色热浪！';
    } else if (cause === 'blue') {
      state.failText = victim === 'p1' ? '奶娃碰到蓝色寒水，被冻得原地重开！' : '有人碰到蓝色寒水！';
    } else {
      state.failText = '合作失败，重新来过吧！';
    }
  }

  function recomputeMechanisms(state, culprit, timedOut) {
    if (!state || state.won || state.failed) return;
    state.plates.forEach(function (p) { p.pressed = isPlatePressed(state, p); });

    if (state.data.flags.doublePlate && state.doubleBridge) {
      const blue = getPlateById(state, 'bluePlate');
      const gold = getPlateById(state, 'goldPlate');
      const both = !!(blue && blue.pressed && gold && gold.pressed);
      const db = state.doubleBridge;
      if (db.phase === 'idle') {
        // Standing on both plates opens both bridges, but does NOT start the timer.
        if (both) db.phase = 'held';
      } else if (db.phase === 'held') {
        // The four-second countdown starts only once someone leaves a plate.
        if (!both) {
          db.phase = 'countdown';
          db.remaining = db.duration;
        }
      } else if (db.phase === 'locked') {
        // After a timeout both bridges stay closed until a plate is released.
        if (!both) db.phase = 'idle';
      }
    }

    state.gates.forEach(function (g) {
      const wasOpen = g.open;
      const open = gateShouldOpen(state, g);
      if (g.latch && open) g.latched = true;
      g.open = open;
      if (wasOpen && !open) {
        const occupants = ['p1', 'p2'].filter(function (who) {
          const p = state.players[who];
          return p && p.x === g.x && p.y === g.y && !p.atGoal;
        });
        if (occupants.length) {
          triggerFail(state, timedOut ? 'doubleBridgeTimeout' : 'gate', {
            victim: occupants[0],
            culprit: timedOut ? null : (culprit || occupants[0])
          });
        }
      }
    });
  }

  function hazardEffect(cell, who) {
    if (cell === CELL.MUD) return 'mud';
    if (cell === CELL.SPIKE) return 'spike';
    if (cell === CELL.GOLD && who === 'p2') return 'gold';
    if (cell === CELL.BLUE && who === 'p1') return 'blue';
    return '';
  }  function checkHazards(state, culprit) {
    if (!state || state.won || state.failed) return;
    for (let i = 0; i < 2; i++) {
      const who = i === 0 ? 'p1' : 'p2';
      const p = state.players[who];
      const g = state.data.grid[p.y] && state.data.grid[p.y][p.x];
      const effect = hazardEffect(g, who);
      if (effect) {
        triggerFail(state, effect, { victim: who, culprit: culprit || who });
        return;
      }
      const gate = getGate(state, p.x, p.y);
      if (gate && !gate.open && !p.atGoal) {
        triggerFail(state, 'gate', { victim: who, culprit: culprit || who });
        return;
      }
    }
  }

  function isInside(data, x, y) { return x >= 1 && x <= data.size.w - 2 && y >= 1 && y <= data.size.h - 2; }

  function isCellBlocked(state, x, y) {
    if (!isInside(state.data, x, y)) return true;
    if (state.data.grid[y][x] === CELL.WALL) return true;
    if (getBreakable(state, x, y)) return true;
    const gate = getGate(state, x, y);
    if (gate && !gate.open) return true;
    if (getBox(state, x, y)) return true;
    return false;
  }

  function collectAtCurrentCells(state, who) {
    const p = state.players[who];
    const key = getKeyAt(state, p.x, p.y, who);
    if (key) key.collected = true;
    const item = getCollectibleAt(state, p.x, p.y, who);
    if (item) item.collected = true;
  }

  function markGoals(state) {
    state.players.p1.atGoal = state.players.p1.x === state.data.goals.p1.x && state.players.p1.y === state.data.goals.p1.y;
    state.players.p2.atGoal = state.players.p2.x === state.data.goals.p2.x && state.players.p2.y === state.data.goals.p2.y;
  }

  function checkWin(state) {
    if (state.won || state.failed) return;
    markGoals(state);
    if (state.players.p1.atGoal && state.players.p2.atGoal) state.won = true;
  }

  function stepMove(state, who, dirOrDx, dyOrNull) {
    if (!state || state.won || state.failed) return { ok: false, reason: 'over' };
    const p = state.players[who];
    if (!p || p.atGoal) return { ok: false, reason: 'goal' };
    let dx, dy, dirName = '';
    if (typeof dirOrDx === 'string') {
      dirName = dirOrDx;
      const d = DIR_DELTA[dirName];
      if (!d) return { ok: false, reason: 'dir' };
      dx = d.x; dy = d.y;
    } else {
      dx = dirOrDx; dy = dyOrNull;
      if (dx === 0 && dy === -1) dirName = 'up';
      else if (dx === 0 && dy === 1) dirName = 'down';
      else if (dx === -1 && dy === 0) dirName = 'left';
      else if (dx === 1 && dy === 0) dirName = 'right';
    }
    const tx = p.x + dx, ty = p.y + dy;
    if (!isInside(state.data, tx, ty)) return { ok: false, reason: 'bounds' };
    if (state.data.grid[ty][tx] === CELL.WALL) return { ok: false, reason: 'wall' };
    if (getBreakable(state, tx, ty)) return { ok: false, reason: 'breakable' };
    const gateAtTarget = getGate(state, tx, ty);
    if (gateAtTarget && !gateAtTarget.open) return { ok: false, reason: 'gate' };
    const box = getBox(state, tx, ty);
    if (box) {
      const bx = tx + dx, by = ty + dy;
      if (!isInside(state.data, bx, by) || state.data.grid[by][bx] === CELL.WALL ||
          getBreakable(state, bx, by) || (getGate(state, bx, by) && !getGate(state, bx, by).open) ||
          getBox(state, bx, by)) return { ok: false, reason: 'boxBlocked' };
      const beyondCell = state.data.grid[by][bx];
      if (beyondCell >= CELL.GOLD) {
        box.x = bx; box.y = by;
        state.steps++; state.lastMover = who;
        triggerFail(state, 'boxHazard', { victim: who, culprit: who });
        return { ok: false, reason: 'boxHazard' };
      }
      box.x = bx; box.y = by;
    }
    p.x = tx; p.y = ty;
    state.steps++;
    state.lastMover = who;
    state.lastAction = 'move';

    const lever = getLever(state, tx, ty);
    if (lever && (lever.owner === 'any' || lever.owner === who)) {
      lever.on = !lever.on;
      state.lastAction = 'lever';
    }
    collectAtCurrentCells(state, who);

    const portal = getPortal(state, tx, ty);
    if (portal && state.portalLock <= 0) {
      const other = who === 'p1' ? 'p2' : 'p1';
      const a = state.players[who], b = state.players[other];
      const ax = a.x, ay = a.y, bx = b.x, by = b.y;
      a.x = bx; a.y = by; b.x = ax; b.y = ay;
      state.portalLock = 0.55;
      state.portalFx = { x: tx, y: ty, until: state.clock + 0.45 };
      state.lastAction = 'portal';
      collectAtCurrentCells(state, who);
      collectAtCurrentCells(state, other);
    }

    markGoals(state);
    recomputeMechanisms(state, who);
    if (!state.failed) checkHazards(state, who);
    if (!state.failed) checkWin(state);
    return { ok: !state.failed, dir: dirName, portal: state.lastAction === 'portal' };
  }

  function fireCannon(state, cannon) {
    const cells = [];
    let x = cannon.x + cannon.dx, y = cannon.y + cannon.dy;
    const data = state.data;
    for (let i = 0; i < 8; i++) {
      if (!isInside(data, x, y) || data.grid[y][x] === CELL.WALL) break;
      const br = getBreakable(state, x, y);
      if (br) {
        br.destroyed = true;
        cells.push({ x: x, y: y });
        break;
      }
      cells.push({ x: x, y: y });
      for (let k = 0; k < 2; k++) {
        const who = k === 0 ? 'p1' : 'p2';
        const p = state.players[who];
        if (p.x === x && p.y === y) {
          triggerFail(state, 'cannon', { victim: who, culprit: cannon.owner || who });
          state.beamFx.push({ cells: cells.slice(), until: state.clock + 0.24, hit: true });
          return;
        }
      }
      x += cannon.dx; y += cannon.dy;
    }
    state.beamFx.push({ cells: cells, until: state.clock + 0.24, hit: false });
  }

  function tickState(state, dt) {
    if (!state || state.won || state.failed) return;
    const step = Math.max(0, Math.min(0.25, Number(dt) || 0));
    state.clock += step;
    state.elapsed += step;
    state.portalLock = Math.max(0, state.portalLock - step);
    state.beamFx = state.beamFx.filter(function (fx) { return fx.until > state.clock; });
    if (state.portalFx && state.portalFx.until <= state.clock) state.portalFx = null;
    if (state.data.flags.doublePlate && state.doubleBridge && state.doubleBridge.phase === 'countdown') {
      state.doubleBridge.remaining = Math.max(0, state.doubleBridge.remaining - step);
      if (state.doubleBridge.remaining <= 0) {
        state.doubleBridge.phase = 'locked';
        recomputeMechanisms(state, state.lastMover, true);
        if (state.failed || state.won) return;
      }
    }
    for (let i = 0; i < state.cannons.length; i++) {
      const c = state.cannons[i];
      const plate = getPlateById(state, c.triggerPlate);
      const active = !!(plate && plate.pressed);
      c.firing = active;
      if (!active) { c.charge = 0; continue; }
      c.charge += step;
      if (c.charge >= c.delay) {
        c.charge = 0;
        fireCannon(state, c);
        if (state.failed || state.won) return;
      }
    }
  }

  function findSafePath(state, who, targetX, targetY) {
    const data = state.data;
    const start = state.players[who];
    if (start.x === targetX && start.y === targetY) return [];
    const width = data.size.w, height = data.size.h;
    const startKey = start.y * width + start.x;
    const goalKey = targetY * width + targetX;
    const parent = new Int32Array(width * height);
    parent.fill(-2);
    parent[startKey] = -1;
    const dirs = [
      { x: 0, y: -1 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 0 }
    ];
    const q = new Int32Array(width * height);
    let head = 0, tail = 0;
    q[tail++] = startKey;
    while (head < tail) {
      const key = q[head++];
      if (key === goalKey) break;
      const x = key % width, y = Math.floor(key / width);
      for (let i = 0; i < 4; i++) {
        const nx = x + dirs[i].x, ny = y + dirs[i].y;
        if (!isInside(data, nx, ny)) continue;
        if (data.grid[ny][nx] === CELL.WALL) continue;
        if (getBreakable(state, nx, ny)) continue;
        if (hazardEffect(data.grid[ny][nx], who)) continue;
        const gate = getGate(state, nx, ny);
        if (gate && !gate.open) continue;
        if (getBox(state, nx, ny)) continue;
        const isTarget = nx === targetX && ny === targetY;
        if (!isTarget) {
          if (getPortal(state, nx, ny)) continue;
        }
        const nk = ny * width + nx;
        if (parent[nk] !== -2) continue;
        parent[nk] = key;
        q[tail++] = nk;
      }
    }
    if (parent[goalKey] === -2) return [];
    const steps = [];
    let cursor = goalKey;
    while (cursor !== startKey) {
      const px = cursor % width, py = Math.floor(cursor / width);
      const prev = parent[cursor];
      const vx = prev % width, vy = Math.floor(prev / width);
      steps.push({ x: vx, y: vy, dx: px - vx, dy: py - vy });
      cursor = prev;
    }
    steps.reverse();
    return steps;
  }  function solveLevel(levelNumber) {
    const state = createState(levelNumber);
    const d = state.data, w = d.size.w, h = d.size.h;
    const mid = d.mid, lowY = d.lowY;
    function assertAlive(where) {
      if (state.failed) throw new Error('Coop solver failed at level ' + state.level + ' (' + where + '): ' + state.failText);
    }
    function go(who, x, y) {
      const steps = findSafePath(state, who, x, y);
      const p = state.players[who];
      if (!steps.length && (p.x !== x || p.y !== y)) {
        throw new Error('Coop solver found no path at level ' + state.level + ' for ' + who + ' to ' + x + ',' + y + ' (' + d.themeId + ')');
      }
      for (let i = 0; i < steps.length; i++) {
        const res = stepMove(state, who, steps[i].dx, steps[i].dy);
        assertAlive('go ' + who + ' ' + x + ',' + y);
        if (!res.ok) throw new Error('Coop solver move rejected at level ' + state.level + ' ' + who + ' ' + JSON.stringify(steps[i]) + ' ' + res.reason);
      }
    }
    function step(who, dir) {
      const res = stepMove(state, who, dir);
      assertAlive('step ' + who + ' ' + dir);
      if (!res.ok) throw new Error('Coop solver step rejected at level ' + state.level + ' ' + who + ' ' + dir + ' ' + res.reason);
    }
    function wait(seconds) {
      for (let left = seconds; left > 0; left -= 0.05) tickState(state, Math.min(0.05, left));
      assertAlive('wait');
    }

    if (d.flags.box) step('p2', 'left');
    if (d.flags.keyDoor) {
      const goldKey = state.keys.find(function (k) { return k.id === 'goldKey'; });
      const blueKey = state.keys.find(function (k) { return k.id === 'blueKey'; });
      go('p1', goldKey.x, goldKey.y);
      go('p2', blueKey.x, blueKey.y);
    }

    if (d.flags.leverLock) {
      const blueLever = state.levers.find(function (l) { return l.id === 'blueLever'; });
      const goldLever = state.levers.find(function (l) { return l.id === 'goldLever'; });
      go('p2', blueLever.x, blueLever.y);
      go('p1', mid - 1, 2);
      step('p1', 'right'); step('p1', 'right');
      go('p1', goldLever.x, goldLever.y);
      go('p2', mid + 1, lowY);
      step('p2', 'left'); step('p2', 'left');
      go('p1', d.goals.p1.x, d.goals.p1.y);
      go('p2', d.goals.p2.x, d.goals.p2.y);
    } else {
      const bluePlate = state.plates.find(function (p) { return p.id === 'bluePlate'; });
      const goldPlate = state.plates.find(function (p) { return p.id === 'goldPlate'; });
      go('p2', bluePlate.x, bluePlate.y);
      go('p1', mid - 1, 2);
      step('p1', 'right'); step('p1', 'right');
      if (d.flags.prank) {
        const prank = state.levers.find(function (l) { return l.id === 'prankLever'; });
        if (prank.on) go('p1', prank.x, prank.y);
      }
      go('p1', goldPlate.x, goldPlate.y);
      go('p2', mid + 1, lowY);
      step('p2', 'left'); step('p2', 'left');
      if (d.flags.cannon) {
        go('p1', w - 4, 2);
        const sw = state.plates.find(function (p) { return p.id === 'cannonSwitch'; });
        go('p2', sw.x, sw.y);
        wait(0.70);
        go('p2', 1, h - 3);
        wait(0.25);
        go('p1', d.goals.p1.x, d.goals.p1.y);
        go('p2', d.goals.p2.x, d.goals.p2.y);
      } else {
        go('p1', d.goals.p1.x, d.goals.p1.y);
        go('p2', d.goals.p2.x, d.goals.p2.y);
      }
    }
    if (!state.won) throw new Error('Coop solver did not win at level ' + state.level + ' (' + d.themeId + ')');
    return state;
  }

  function defaultControls() {
    return { p1: Object.assign({}, DEFAULT_CONTROLS.p1), p2: Object.assign({}, DEFAULT_CONTROLS.p2) };
  }

  function isBindableKeyCode(code) {
    if (!code || typeof code !== 'string') return false;
    if (/^(Shift|Control|Alt|Meta|OS)(Left|Right)?$/.test(code)) return false;
    if (['Escape', 'Tab', 'Enter', 'NumpadEnter'].indexOf(code) >= 0) return false;
    return /^(Key[A-Z]|Digit[0-9]|Arrow(Up|Down|Left|Right)|Space|Numpad[0-9])$/.test(code);
  }

  function normalizeControls(raw) {
    const out = { p1: {}, p2: {} };
    const used = new Set();
    ['p1', 'p2'].forEach(function (who) {
      const src = raw && raw[who] ? raw[who] : {};
      CONTROL_DIRS.forEach(function (dir) {
        let code = src[dir];
        if (!isBindableKeyCode(code) || used.has(code)) {
          code = DEFAULT_CONTROLS[who][dir];
          if (used.has(code)) {
            const all = ['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowLeft','ArrowDown','ArrowRight','KeyI','KeyJ','KeyK','KeyL','Digit1','Digit2','Digit3','Digit4'];
            code = all.find(function (c) { return isBindableKeyCode(c) && !used.has(c); }) || 'KeyZ';
          }
        }
        out[who][dir] = code;
        used.add(code);
      });
    });
    return out;
  }

  function defaultProgress() {
    return { unlocked: 1, completed: {}, controls: defaultControls(), tutorialSeen: false, soundOn: true };
  }

  function sanitizeProgress(raw) {
    const p = defaultProgress();
    if (!raw || typeof raw !== 'object') return p;
    const completed = raw.completed && typeof raw.completed === 'object' ? raw.completed : {};
    let unlocked = 1;
    for (let n = 1; n <= TOTAL_LEVELS; n++) {
      const rec = completed[String(n)];
      if (!rec || typeof rec !== 'object') continue;
      const stars = clamp(Math.floor(Number(rec.stars) || 0), 0, 3);
      if (stars < 1) continue;
      if (!UNLOCK_ALL_FOR_PLAYTEST && n !== unlocked) continue;
      p.completed[String(n)] = {
        stars: stars,
        time: Math.max(0, Number(rec.time) || 0),
        steps: Math.max(0, Math.floor(Number(rec.steps) || 0))
      };
      if (n < TOTAL_LEVELS) unlocked = Math.max(unlocked, n + 1);
    }
    p.unlocked = unlocked;
    p.controls = normalizeControls(raw.controls);
    p.tutorialSeen = !!raw.tutorialSeen;
    p.soundOn = raw.soundOn !== false;
    return p;
  }

  function isUnlocked(progress, level) {
    const n = Math.floor(Number(level));
    if (!Number.isFinite(n) || n < 1 || n > TOTAL_LEVELS) return false;
    if (UNLOCK_ALL_FOR_PLAYTEST) return true;
    return n <= (progress.unlocked || 1);
  }

  function recordCompletion(progress, level, stars, time, steps) {
    const n = Math.floor(Number(level));
    if (!isUnlocked(progress, n)) return progress;
    const s = clamp(Math.floor(Number(stars) || 0), 1, 3);
    const old = progress.completed[String(n)];
    const rec = { stars: s, time: Math.max(0, Math.round(Number(time) || 0)), steps: Math.max(0, Math.floor(Number(steps) || 0)) };
    if (!old || rec.stars > old.stars || (rec.stars === old.stars && rec.time < old.time)) {
      progress.completed[String(n)] = rec;
    }
    if (n < TOTAL_LEVELS && (UNLOCK_ALL_FOR_PLAYTEST || n === progress.unlocked)) {
      progress.unlocked = Math.max(progress.unlocked, n + 1);
    }
    return progress;
  }

  function getContinueLevel(progress) {
    let last = 0;
    for (let n = 1; n <= TOTAL_LEVELS; n++) if (progress.completed[String(n)]) last = n;
    if (!last) return 1;
    return Math.min(TOTAL_LEVELS, Math.max(last, progress.unlocked || 1));
  }
  function completedCount(progress) {
    let count = 0;
    for (let n = 1; n <= TOTAL_LEVELS; n++) if (progress.completed[String(n)]) count++;
    return count;
  }
  function getTotalStars(progress) {
    let total = 0;
    for (let n = 1; n <= TOTAL_LEVELS; n++) if (progress.completed[String(n)]) total += progress.completed[String(n)].stars || 0;
    return total;
  }
  function getAllCompleted(progress) { return completedCount(progress) === TOTAL_LEVELS; }
  function formatTime(ms) {
    const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
  }
  function keyLabel(code) {
    if (!code) return '?';
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    if (/^Digit[0-9]$/.test(code)) return code.slice(5);
    if (/^Numpad[0-9]$/.test(code)) return '小键盘' + code.slice(6);
    return ({ ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Space: '空格' })[code] || code;
  }
  function directionForCode(controls, code) {
    if (!controls || !code) return null;
    for (let i = 0; i < 2; i++) {
      const who = i === 0 ? 'p1' : 'p2';
      for (let j = 0; j < CONTROL_DIRS.length; j++) {
        const dir = CONTROL_DIRS[j];
        if (controls[who] && controls[who][dir] === code) return { who: who, dir: dir };
      }
    }
    return null;
  }
  function rebindControl(controls, who, dir, code) {
    if (!controls || !controls[who] || !DIR_DELTA[dir] || !isBindableKeyCode(code)) return { ok: false, swapped: null };
    let swapped = null;
    for (let i = 0; i < 2; i++) {
      const w = i === 0 ? 'p1' : 'p2';
      for (let j = 0; j < CONTROL_DIRS.length; j++) {
        const d = CONTROL_DIRS[j];
        if (w === who && d === dir) continue;
        if (controls[w][d] === code) {
          controls[w][d] = controls[who][dir];
          swapped = w === who ? d : w + ':' + d;
        }
      }
    }
    controls[who][dir] = code;
    return { ok: true, swapped: swapped };
  }

  const Core = {
    TILE: TILE, TOTAL_LEVELS: TOTAL_LEVELS, STORAGE_KEY: STORAGE_KEY, MOVE_MS: MOVE_MS,
    UNLOCK_ALL_FOR_PLAYTEST: UNLOCK_ALL_FOR_PLAYTEST,
    CELL: CELL, DIR_DELTA: DIR_DELTA, CONTROL_DIRS: CONTROL_DIRS, DEFAULT_CONTROLS: DEFAULT_CONTROLS,
    THEMES: THEMES, THEME_IDS: THEME_IDS,
    getThemeSchedule: buildThemeSchedule, getThemeForLevel: getThemeForLevel,
    getLevelSize: getLevelSize, getExtraHazardBudget: getExtraHazardBudget,
    getDifficultyRating: getDifficultyRating, getDifficultyScore: getDifficultyScore,
    generateLevel: generateLevel, getLevel: getLevel,
    createState: createState, stepMove: stepMove, tickState: tickState,
    recomputeMechanisms: recomputeMechanisms, findSafePath: findSafePath, solveLevel: solveLevel,
    isPlatePressed: isPlatePressed, getGate: getGate, getPlate: getPlate, getPlateById: getPlateById,
    getLever: getLever, getLeverById: getLeverById, getBox: getBox, getBreakable: getBreakable,
    getPortal: getPortal, getKeyAt: getKeyAt, getCollectibleAt: getCollectibleAt,
    defaultProgress: defaultProgress, sanitizeProgress: sanitizeProgress, isUnlocked: isUnlocked,
    recordCompletion: recordCompletion, getContinueLevel: getContinueLevel, completedCount: completedCount,
    getTotalStars: getTotalStars, getAllCompleted: getAllCompleted, formatTime: formatTime,
    defaultControls: defaultControls, isBindableKeyCode: isBindableKeyCode, normalizeControls: normalizeControls,
    directionForCode: directionForCode, rebindControl: rebindControl, keyLabel: keyLabel
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = Core;
  global.HeijingCoopCore = Core;
  global.HeijingCoop = global.HeijingCoop || Core;
})(typeof window !== 'undefined' ? window : globalThis);