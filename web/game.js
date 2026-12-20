(function (global) {
  'use strict';

  const TILE = 16;
  const TOTAL_LEVELS = 100;
  const STORAGE_KEY = 'heijing_naiwa_maze_v1';
  const MOVE_MS = 128;
  // Temporary playtest switch: every level can be opened directly. Set false to restore strict locking.
  const UNLOCK_ALL_FOR_PLAYTEST = true;

  const BIOMES = [
    {
      id: 'meadow', label: '绿野农场', chapterBg: '#f3d990', swatch: '#79ad50', dot: '#7caf5d', chapterRange: '关卡 1–20',
      path: ['#d6a65e', '#c99852', '#f0cb80', '#a7733e'],
      wall: ['#386b3d', '#4d8749', '#7caf63', '#21442d', '#152d21'],
      accent: ['#ffe27b', '#ff9a95', '#fff4d0'], dark: 0.28, miniWall: '#4b7d42', miniPath: '#e4bb70'
    },
    {
      id: 'harvest', label: '金穗牧场', chapterBg: '#f5cc82', swatch: '#e0a23b', dot: '#e1a03e', chapterRange: '关卡 21–40',
      path: ['#e0b96a', '#cfa454', '#f4d68b', '#ae7c3f'],
      wall: ['#7c4b26', '#965e2e', '#e6b447', '#4e2b1b', '#2f1a13'],
      accent: ['#ffd65e', '#e78d32', '#bb5a25'], dark: 0.30, miniWall: '#8e5629', miniPath: '#edc774'
    },
    {
      id: 'river', label: '清泉河岸', chapterBg: '#c9e5d6', swatch: '#55a5b8', dot: '#4f9fb4', chapterRange: '关卡 41–60',
      path: ['#dcc997', '#c8b27e', '#f3e3b6', '#a28f66'],
      wall: ['#2f8299', '#246a83', '#7ad0d3', '#18465b', '#103441'],
      accent: ['#f1deaa', '#78c4d0', '#e7a2a0'], dark: 0.35, miniWall: '#3a8fa5', miniPath: '#e7d4a1'
    },
    {
      id: 'forest', label: '密林深处', chapterBg: '#c5d5ad', swatch: '#397451', dot: '#457d58', chapterRange: '关卡 61–80',
      path: ['#917a53', '#7d6846', '#b29b6e', '#5f4e37'],
      wall: ['#214c38', '#2d6448', '#4c8a5c', '#153325', '#0d241a'],
      accent: ['#e57d62', '#dbc07a', '#93b978'], dark: 0.40, miniWall: '#2d6146', miniPath: '#9e865d'
    },
    {
      id: 'twilight', label: '星夜农庄', chapterBg: '#c7c3e0', swatch: '#43538a', dot: '#4d5c99', chapterRange: '关卡 81–100',
      path: ['#5b5b76', '#4b4d67', '#8584a2', '#38394f'],
      wall: ['#252f50', '#33436d', '#5e74aa', '#161d34', '#0d1224'],
      accent: ['#8ee3ea', '#ffdc7c', '#b58be5'], dark: 0.52, miniWall: '#33426c', miniPath: '#73728f'
    }
  ];

  // Palette sampled from 传播组作业/奶娃形象.jpg:
  // bright yellow pear body, large cream belly, olive-green eyes, orange limbs and small orange mouth.
  const FOREST_PALETTE = {
    outline: '#563921', darkest: '#382619', body: '#f8c83b', highlight: '#ffe36b', shade: '#df9827',
    orange: '#d98620', orangeHi: '#eba83c', orangeDark: '#9f5b1a',
    belly: '#f7e8c8', bellyShade: '#e4d0a8', eyeWhite: '#fff8e4', eyeGreen: '#80a650', eyeHi: '#b2ce78',
    eyeDark: '#4b3922', mouth: '#9a4f22', tongue: '#e8a23e', shadow: 'rgba(43,31,22,.24)'
  };

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function mulberry32(seed) {
    let t = seed >>> 0;
    return function () {
      t += 0x6D2B79F5;
      let r = Math.imul(t ^ (t >>> 15), 1 | t);
      r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hash2(x, y, seed) {
    let h = Math.imul((x + 1013) | 0, 374761393) ^ Math.imul((y + 7919) | 0, 668265263) ^ Math.imul((seed + 31) | 0, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function getBiomeIndex(level) {
    return clamp(Math.floor((clamp(level, 1, TOTAL_LEVELS) - 1) / 20), 0, BIOMES.length - 1);
  }

  function getLevelSize(level) {
    const n = clamp(Math.floor(level), 1, TOTAL_LEVELS);
    if (n <= 3) return 7;
    // 关卡4起立即升到 9×9，之后每 8 关扩大一圈，直到 31×31。
    const step = Math.min(12, 1 + Math.floor((n - 4) / 8));
    return 7 + step * 2;
  }

  // A couple of seeds get a tiny deterministic salt so every level from 6 on
  // has a straight side branch for the hay-bale pressure-plate puzzle.
  const LEVEL_SEED_SALTS = { 9: 1, 11: 8 };

  function getCannonCount(level) {
    const n = clamp(Math.floor(level), 1, TOTAL_LEVELS);
    if (n <= 3) return 0;
    // Both terms only increase with the level, so mobility pressure never falls
    // back after a mini-boss or chapter boundary.
    return Math.min(20, 1 + Math.floor((n - 4) / 5) + (n >= 11 ? 1 : 0));
  }

  function getCannonIntervalMs(level) {
    const n = clamp(Math.floor(level), 1, TOTAL_LEVELS);
    if (n <= 3) return 0;
    return Math.max(1500, 2700 - Math.floor((n - 4) / 3) * 50);
  }

  function getChickenCount(level) {
    const n = clamp(Math.floor(level), 1, TOTAL_LEVELS);
    if (n < 5) return 0;
    // 关卡10用额外炮阵和草垛机关做小Boss，只保留1只机关鸡避免窄道堵路；
    // 过关卡10后机关鸡数量再继续递增，直到100关的11只。
    return Math.min(11, 1 + Math.floor((n - 5) / 10) + (n >= 11 ? 1 : 0));
  }

  function getTreasureCount(level) {
    const n = clamp(Math.floor(level), 1, TOTAL_LEVELS);
    if (n < 8) return 0;
    return Math.min(4, 1 + Math.floor((n - 8) / 25));
  }

  function hasBalePuzzle(level) {
    const n = clamp(Math.floor(level), 1, TOTAL_LEVELS);
    return n >= 6;
  }

  function hasTeleport(level) {
    const n = clamp(Math.floor(level), 1, TOTAL_LEVELS);
    return n >= 9 && (n - 9) % 4 === 0;
  }

  // Continuous threat score used for the level-select difficulty badge and
  // regression tests. Every component is non-decreasing with level number.
  function getDifficultyScore(level) {
    const n = clamp(Math.floor(level), 1, TOTAL_LEVELS);
    if (n <= 3) return n;
    const sizeStep = Math.floor((getLevelSize(n) - 7) / 2);
    const cannon = getCannonCount(n);
    const chicken = getChickenCount(n);
    const rate = Math.floor((2700 - getCannonIntervalMs(n)) / 50);
    const bale = n >= 6 ? 1 : 0;
    const doubleCannon = n >= 7 ? 1 : 0;
    const straw = getTreasureCount(n);
    return 5 + sizeStep * 7 + cannon * 7 + chicken * 5 + rate + bale * 5 + doubleCannon * 4 + straw * 2;
  }

  function getDifficultyRating(level) {
    const n = clamp(Math.floor(level), 1, TOTAL_LEVELS);
    const score = getDifficultyScore(n);
    const maxScore = getDifficultyScore(TOTAL_LEVELS);
    if (maxScore <= 1) return 1;
    return clamp(1 + Math.round(9 * (score - 1) / (maxScore - 1)), 1, 10);
  }

  function isWalkable(grid, x, y, min, max) {
    return y >= min && y <= max && x >= min && x <= max && grid[y] && grid[y][x] === 0;
  }

  function solvePath(grid, start, goal, min, max) {
    const width = grid[0].length;
    const height = grid.length;
    const total = width * height;
    const parent = new Int32Array(total);
    parent.fill(-2);
    const startKey = start.y * width + start.x;
    const goalKey = goal.y * width + goal.x;
    parent[startKey] = -1;
    const queue = new Int32Array(total);
    let head = 0;
    let tail = 0;
    queue[tail++] = startKey;
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    while (head < tail) {
      const key = queue[head++];
      if (key === goalKey) break;
      const x = key % width;
      const y = Math.floor(key / width);
      for (let i = 0; i < dirs.length; i++) {
        const nx = x + dirs[i][0];
        const ny = y + dirs[i][1];
        if (!isWalkable(grid, nx, ny, min, max)) continue;
        const nextKey = ny * width + nx;
        if (parent[nextKey] !== -2) continue;
        parent[nextKey] = key;
        queue[tail++] = nextKey;
      }
    }
    if (parent[goalKey] === -2) return [];
    const path = [];
    let cursor = goalKey;
    while (cursor !== -1) {
      path.push({ x: cursor % width, y: Math.floor(cursor / width) });
      cursor = parent[cursor];
    }
    path.reverse();
    return path;
  }

  const levelCache = new Map();

  function cellKey(x, y) {
    return x + ',' + y;
  }

  function rayCells(grid, size, sx, sy, dx, dy, limit) {
    const cells = [];
    let x = sx;
    let y = sy;
    for (let i = 0; i < limit; i++) {
      if (!isWalkable(grid, x, y, 1, size - 2)) break;
      cells.push({ x: x, y: y });
      x += dx;
      y += dy;
    }
    return cells;
  }

  function buildCannons(level, size, grid, path, rng, avoid) {
    const count = getCannonCount(level);
    if (!count || path.length < 10) return [];
    avoid = avoid || new Set();
    const baseInterval = getCannonIntervalMs(level);
    const minPathIndex = 3;
    const maxPathIndex = path.length - 4;
    if (maxPathIndex <= minPathIndex) return [];
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const candidates = [];
    for (let i = minPathIndex; i <= maxPathIndex; i++) {
      const p = path[i];
      for (let d = 0; d < dirs.length; d++) {
        const back = dirs[d];
        const cx = p.x + back[0];
        const cy = p.y + back[1];
        if (cx < 1 || cx > size - 2 || cy < 1 || cy > size - 2) continue;
        if (!grid[cy] || grid[cy][cx] !== 1) continue;
        const dx = -back[0];
        const dy = -back[1];
        const forwardRay = rayCells(grid, size, p.x, p.y, dx, dy, 5);
        if (!forwardRay.length) continue;
        if (forwardRay.some(function (cell) { return avoid.has(cellKey(cell.x, cell.y)); })) continue;
        let doubleOk = false;
        let backwardRay = [];
        if (level >= 7) {
          const bx = cx - dx;
          const by = cy - dy;
          if (isWalkable(grid, bx, by, 1, size - 2)) {
            backwardRay = rayCells(grid, size, bx, by, -dx, -dy, 5);
            if (backwardRay.length && !backwardRay.some(function (cell) {
              return avoid.has(cellKey(cell.x, cell.y));
            })) {
              doubleOk = true;
            }
          }
        }
        candidates.push({
          x: cx, y: cy, dx: dx, dy: dy, pathIndex: i,
          ray: forwardRay.length, doubleOk: doubleOk
        });
      }
    }
    if (!candidates.length) return [];
    const chosen = [];
    const used = new Set();
    const span = maxPathIndex - minPathIndex + 1;
    for (let slot = 0; slot < count; slot++) {
      const from = minPathIndex + Math.floor(slot * span / count);
      const to = minPathIndex + Math.floor((slot + 1) * span / count) - 1;
      const preferDouble = level >= 7 && (slot % 2 === 0 || (level === 10 && slot === 1));
      const allowed = function (c) {
        if (used.has(cellKey(c.x, c.y))) return false;
        for (let k = 0; k < chosen.length; k++) {
          if (Math.abs(chosen[k].x - c.x) <= 1 && Math.abs(chosen[k].y - c.y) <= 1) return false;
        }
        return true;
      };
      let pool = candidates.filter(function (c) { return c.pathIndex >= from && c.pathIndex <= to && allowed(c); });
      if (!pool.length) pool = candidates.filter(allowed);
      if (!pool.length) break;
      if (preferDouble) {
        const doubles = pool.filter(function (c) { return c.doubleOk; });
        if (doubles.length) pool = doubles;
      }
      pool.sort(function (a, b) {
        const sa = a.ray * 10 + (preferDouble && a.doubleOk ? 18 : 0) - Math.abs(a.pathIndex - (from + to) / 2) * 0.02;
        const sb = b.ray * 10 + (preferDouble && b.doubleOk ? 18 : 0) - Math.abs(b.pathIndex - (from + to) / 2) * 0.02;
        return sb - sa;
      });
      const topN = Math.min(pool.length, Math.max(1, Math.min(4, Math.ceil(pool.length * 0.35))));
      const pick = pool[Math.floor(rng() * topN)];
      used.add(cellKey(pick.x, pick.y));
      const jitter = Math.floor(rng() * 161) - 80;
      const phase = 0.55 + (slot / Math.max(1, count)) * (baseInterval / 1000) + rng() * 0.45;
      chosen.push({
        x: pick.x, y: pick.y, dx: pick.dx, dy: pick.dy,
        double: !!(preferDouble && pick.doubleOk),
        intervalMs: Math.max(1500, baseInterval + jitter),
        offset: Number(phase.toFixed(3))
      });
    }
    return chosen;
  }

  function findBaleBranch(size, grid, path) {
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const pathIndexByKey = new Map();
    for (let i = 0; i < path.length; i++) pathIndexByKey.set(cellKey(path[i].x, path[i].y), i);
    const branches = [];
    for (let y = 1; y <= size - 2; y++) {
      for (let x = 1; x <= size - 2; x++) {
        if (grid[y][x] !== 0 || pathIndexByKey.has(cellKey(x, y))) continue;
        const ns = dirs.map(function (d) { return { x: x + d[0], y: y + d[1] }; })
          .filter(function (n) { return isWalkable(grid, n.x, n.y, 1, size - 2); });
        if (ns.length !== 1) continue;
        const chain = [{ x: x, y: y }];
        let prev = null;
        let cur = { x: x, y: y };
        while (true) {
          const nexts = dirs.map(function (d) { return { x: cur.x + d[0], y: cur.y + d[1] }; })
            .filter(function (n) {
              return isWalkable(grid, n.x, n.y, 1, size - 2) && (!prev || n.x !== prev.x || n.y !== prev.y);
            });
          if (nexts.length !== 1) break;
          prev = cur;
          cur = nexts[0];
          chain.push({ x: cur.x, y: cur.y });
          if (pathIndexByKey.has(cellKey(cur.x, cur.y))) break;
        }
        if (!pathIndexByKey.has(cellKey(cur.x, cur.y))) continue;
        const rev = chain.slice().reverse();
        if (rev.length < 3) continue;
        const dx = rev[1].x - rev[0].x;
        const dy = rev[1].y - rev[0].y;
        if (rev[2].x - rev[1].x !== dx || rev[2].y - rev[1].y !== dy) continue;
        const p0Index = pathIndexByKey.get(cellKey(rev[0].x, rev[0].y));
        if (p0Index < 2 || p0Index > path.length - 5) continue;
        branches.push({
          pushFrom: { x: rev[0].x, y: rev[0].y },
          bale: { x: rev[1].x, y: rev[1].y },
          plate: { x: rev[2].x, y: rev[2].y },
          p0Index: p0Index
        });
      }
    }
    if (!branches.length) return null;
    const target = Math.floor(path.length * 0.32);
    branches.sort(function (a, b) { return Math.abs(a.p0Index - target) - Math.abs(b.p0Index - target); });
    return branches[0];
  }

  function placeBalePuzzle(size, grid, path, starCells) {
    const branch = findBaleBranch(size, grid, path);
    if (!branch) return null;
    const lo = Math.min(path.length - 4, branch.p0Index + 3);
    const hi = Math.min(path.length - 4, branch.p0Index + Math.max(4, Math.floor((path.length - branch.p0Index) * 0.38)));
    const candidates = [];
    for (let j = lo; j <= hi; j++) {
      const c = path[j];
      if (starCells.some(function (s) { return s.x === c.x && s.y === c.y; })) continue;
      candidates.push(j);
    }
    if (!candidates.length) {
      for (let j = branch.p0Index + 2; j <= path.length - 4; j++) {
        const c = path[j];
        if (starCells.some(function (s) { return s.x === c.x && s.y === c.y; })) continue;
        candidates.push(j);
        break;
      }
    }
    if (!candidates.length) return null;
    const gateIndex = candidates[Math.min(candidates.length - 1, Math.floor(candidates.length * 0.45))];
    const prev = path[gateIndex - 1];
    const next = path[gateIndex + 1];
    return {
      haybale: { x: branch.bale.x, y: branch.bale.y, pushFrom: { x: branch.pushFrom.x, y: branch.pushFrom.y } },
      plate: { x: branch.plate.x, y: branch.plate.y },
      gate: { x: path[gateIndex].x, y: path[gateIndex].y, horizontal: prev.y === next.y, pathIndex: gateIndex }
    };
  }

  function buildTeleports(level, path, starCells, avoid) {
    if (!hasTeleport(level) || path.length < 12) return [];
    const star2Index = path.findIndex(function (c) { return c.x === starCells[1].x && c.y === starCells[1].y; });
    const minIndex = Math.max(star2Index + 2, 3);
    const maxIndex = path.length - 2;
    if (minIndex + 2 > maxIndex) return [];
    const candidateIndexes = [];
    for (let i = minIndex; i <= maxIndex; i++) {
      const c = path[i];
      if (avoid.has(cellKey(c.x, c.y))) continue;
      if (starCells.some(function (s) { return s.x === c.x && s.y === c.y; })) continue;
      candidateIndexes.push(i);
    }
    if (candidateIndexes.length < 2) return [];
    const aIdx = candidateIndexes[Math.floor(candidateIndexes.length * 0.2)];
    const bIdx = candidateIndexes[Math.floor(candidateIndexes.length * 0.85)];
    if (aIdx === bIdx) return [];
    const a = path[aIdx];
    const b = path[bIdx];
    return [
      { x: a.x, y: a.y, tx: b.x, ty: b.y },
      { x: b.x, y: b.y, tx: a.x, ty: a.y }
    ];
  }

  function buildTreasures(level, size, grid, path, avoid) {
    const count = getTreasureCount(level);
    if (!count) return [];
    avoid = avoid || new Set();
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const pathKeys = new Set(path.map(function (c) { return cellKey(c.x, c.y); }));
    const deadEnds = [];
    const otherOffPath = [];
    for (let y = 1; y <= size - 2; y++) {
      for (let x = 1; x <= size - 2; x++) {
        if (grid[y][x] !== 0) continue;
        const k = cellKey(x, y);
        if (pathKeys.has(k) || avoid.has(k)) continue;
        let degree = 0;
        for (let d = 0; d < 4; d++) {
          if (isWalkable(grid, x + dirs[d][0], y + dirs[d][1], 1, size - 2)) degree++;
        }
        if (degree === 1) deadEnds.push({ x: x, y: y });
        else otherOffPath.push({ x: x, y: y });
      }
    }
    const pool = deadEnds.concat(otherOffPath.slice().sort(function (a, b) {
      return hash2(a.x, a.y, level * 31 + 7) - hash2(b.x, b.y, level * 31 + 7);
    }));
    const chosen = [];
    const available = pool.slice();
    while (chosen.length < count && available.length) {
      available.sort(function (a, b) {
        return hash2(a.x, a.y, level * 97 + 13) - hash2(b.x, b.y, level * 97 + 13);
      });
      const pick = available.shift();
      chosen.push({ x: pick.x, y: pick.y });
    }
    return chosen;
  }

  function buildChickens(level, size, grid, path, avoid) {
    const count = getChickenCount(level);
    if (!count || path.length < 8) return [];
    avoid = avoid || new Set();
    const candidates = [];
    for (let i = 2; i <= path.length - 3; i++) {
      const c = path[i];
      if (avoid.has(cellKey(c.x, c.y))) continue;
      candidates.push({ x: c.x, y: c.y, index: i });
    }
    if (!candidates.length) return [];
    const chosen = [];
    for (let slot = 0; slot < count; slot++) {
      const target = Math.floor((slot + 0.5) * path.length / count);
      let pool = candidates.filter(function (c) {
        return !chosen.some(function (s) { return s.index === c.index; });
      });
      if (!pool.length) break;
      if (slot > 0) {
        const spaced = pool.filter(function (c) {
          return chosen.every(function (s) { return Math.abs(s.index - c.index) >= 2; });
        });
        if (spaced.length) pool = spaced;
      }
      pool.sort(function (a, b) {
        return Math.abs(a.index - target) - Math.abs(b.index - target);
      });
      chosen.push(pool[0]);
    }
    if (!chosen.length) return [];
    const intervalMs = level === 10 ? 3150 : Math.max(1650, 2900 - Math.floor((level - 5) / 7) * 70);
    const total = Math.max(1, chosen.length);
    const period = intervalMs / 1000;
    const leadSec = 0.75;
    const usable = Math.max(0.35, period - 0.42 - 0.32 - leadSec);
    return chosen.map(function (c, idx) {
      const spread = ((idx + 0.5) / total) * usable;
      const jitter = hash2(level * 31 + idx, 5, 77) * Math.min(0.22, usable / Math.max(2, total * 2));
      return {
        x: c.x,
        y: c.y,
        intervalMs: intervalMs,
        warnMs: 420,
        peckMs: 320,
        phase: Number((leadSec + spread + jitter).toFixed(3))
      };
    });
  }

  function generateLevel(levelNumber) {
    const level = clamp(Math.floor(levelNumber), 1, TOTAL_LEVELS);
    if (levelCache.has(level)) return levelCache.get(level);
    const size = getLevelSize(level);
    const biomeIndex = getBiomeIndex(level);
    const seed = ((Math.imul(level, 0x9E3779B1) ^ 0xA53C9E17) ^ (LEVEL_SEED_SALTS[level] || 0)) >>> 0;
    const rng = mulberry32(seed);
    const grid = Array.from({ length: size }, () => Array(size).fill(1));
    const stack = [{ x: 1, y: 1 }];
    grid[1][1] = 0;
    const carveDirs = [[2, 0], [-2, 0], [0, 2], [0, -2]];
    while (stack.length) {
      const current = stack[stack.length - 1];
      const candidates = [];
      for (let i = 0; i < carveDirs.length; i++) {
        const nx = current.x + carveDirs[i][0];
        const ny = current.y + carveDirs[i][1];
        if (nx > 0 && nx < size - 1 && ny > 0 && ny < size - 1 && grid[ny][nx] === 1) {
          candidates.push({ x: nx, y: ny, dx: carveDirs[i][0], dy: carveDirs[i][1] });
        }
      }
      if (!candidates.length) {
        stack.pop();
        continue;
      }
      const picked = candidates[Math.floor(rng() * candidates.length)];
      grid[current.y + picked.dy / 2][current.x + picked.dx / 2] = 0;
      grid[picked.y][picked.x] = 0;
      stack.push({ x: picked.x, y: picked.y });
    }

    let entryCol;
    let exitCol;
    let start;
    let goal;
    let path;
    if (level <= 3) {
      entryCol = Math.floor(size / 2);
      if (entryCol % 2 === 0) entryCol += 1;
      entryCol = clamp(entryCol, 1, size - 2);
      if (entryCol % 2 === 0) entryCol -= 1;
      const exitChoices = [];
      for (let x = 1; x <= size - 2; x += 2) {
        if (x !== entryCol) exitChoices.push(x);
      }
      exitCol = exitChoices.length ? exitChoices[Math.floor(rng() * exitChoices.length)] : entryCol;
      if (exitCol % 2 === 0) exitCol -= 1;
      exitCol = clamp(exitCol, 1, size - 2);
      start = { x: entryCol, y: 1 };
      goal = { x: exitCol, y: size - 2 };
      path = solvePath(grid, start, goal, 1, size - 2);
    } else {
      // 关卡4起从所有上下入口组合中挑选较长的路线，避免高关仍出现几步直达的简单迷宫。
      const cols = [];
      for (let x = 1; x <= size - 2; x += 2) cols.push(x);
      const pairs = [];
      for (let a = 0; a < cols.length; a++) {
        for (let b = 0; b < cols.length; b++) {
          if (a === b) continue;
          const s = { x: cols[a], y: 1 };
          const g = { x: cols[b], y: size - 2 };
          const p = solvePath(grid, s, g, 1, size - 2);
          if (p.length) pairs.push({ entryCol: cols[a], exitCol: cols[b], path: p });
        }
      }
      if (!pairs.length) throw new Error('Generated maze has no entry/exit pair for level ' + level);
      pairs.sort(function (p1, p2) { return p2.path.length - p1.path.length; });
      let selectablePairs = pairs;
      if (hasBalePuzzle(level)) {
        const eligible = pairs.filter(function (pair) {
          return !!findBaleBranch(size, grid, pair.path);
        });
        if (eligible.length) selectablePairs = eligible;
      }
      const topCount = Math.min(selectablePairs.length, 1);
      const picked = selectablePairs[Math.floor(rng() * topCount)];
      entryCol = picked.entryCol;
      exitCol = picked.exitCol;
      start = { x: entryCol, y: 1 };
      goal = { x: exitCol, y: size - 2 };
      path = picked.path;
    }

    // Decorative gates on the outer border; navigation stays inside rows 1..size-2.
    grid[0][entryCol] = 0;
    grid[size - 1][exitCol] = 0;
    if (!path.length) throw new Error('Generated maze has no solution for level ' + level);

    let idx1 = Math.max(1, Math.floor((path.length - 1) / 3));
    let idx2 = Math.min(path.length - 2, Math.floor(2 * (path.length - 1) / 3));
    if (idx2 <= idx1) idx2 = Math.min(path.length - 2, idx1 + 1);
    if (idx2 <= idx1) {
      idx1 = Math.max(1, path.length - 3);
      idx2 = Math.max(2, path.length - 2);
    }
    const starCells = [path[idx1], path[idx2], goal];

    const avoid = new Set();
    avoid.add(cellKey(start.x, start.y));
    avoid.add(cellKey(goal.x, goal.y));
    const balePuzzle = hasBalePuzzle(level) ? placeBalePuzzle(size, grid, path, starCells) : null;
    if (balePuzzle) {
      avoid.add(cellKey(balePuzzle.haybale.pushFrom.x, balePuzzle.haybale.pushFrom.y));
      avoid.add(cellKey(balePuzzle.haybale.x, balePuzzle.haybale.y));
      avoid.add(cellKey(balePuzzle.plate.x, balePuzzle.plate.y));
      avoid.add(cellKey(balePuzzle.gate.x, balePuzzle.gate.y));
    }
    const teleports = buildTeleports(level, path, starCells, avoid);
    teleports.forEach(function (t) { avoid.add(cellKey(t.x, t.y)); });
    const cannons = buildCannons(level, size, grid, path, rng, avoid);
    const chickenAvoid = new Set(avoid);
    const cannonRayKeys = new Set();
    cannons.forEach(function (c) {
      rayCells(grid, size, c.x + c.dx, c.y + c.dy, c.dx, c.dy, 5).forEach(function (cell) {
        const k = cellKey(cell.x, cell.y);
        cannonRayKeys.add(k);
        chickenAvoid.add(k);
      });
      if (c.double) {
        rayCells(grid, size, c.x - c.dx, c.y - c.dy, -c.dx, -c.dy, 5).forEach(function (cell) {
          const k = cellKey(cell.x, cell.y);
          cannonRayKeys.add(k);
          chickenAvoid.add(k);
        });
      }
    });
    // Never put a bird directly before or after a cannon lane: the only safe
    // waiting tile would otherwise also be under fire, which feels unfair.
    for (let i = 1; i < path.length - 1; i++) {
      if (cannonRayKeys.has(cellKey(path[i - 1].x, path[i - 1].y)) ||
          cannonRayKeys.has(cellKey(path[i + 1].x, path[i + 1].y))) {
        chickenAvoid.add(cellKey(path[i].x, path[i].y));
      }
    }
    const chickens = buildChickens(level, size, grid, path, chickenAvoid);
    const treasures = buildTreasures(level, size, grid, path, avoid);
    const data = {
      level: level,
      size: size,
      biomeIndex: biomeIndex,
      seed: seed,
      grid: grid,
      entryCol: entryCol,
      exitCol: exitCol,
      start: start,
      goal: goal,
      path: path,
      starCells: starCells,
      haybale: balePuzzle ? balePuzzle.haybale : null,
      plate: balePuzzle ? balePuzzle.plate : null,
      gate: balePuzzle ? balePuzzle.gate : null,
      teleports: teleports,
      chickens: chickens,
      treasures: treasures,
      cannons: cannons,
      cannonIntervalMs: getCannonIntervalMs(level),
      chain: '关卡' + level,
      pathLength: path.length
    };
    levelCache.set(level, data);
    return data;
  }

  function getReachableCount(grid, start, min, max) {
    const seen = new Set([start.y * grid[0].length + start.x]);
    const queue = [start];
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    while (queue.length) {
      const current = queue.shift();
      for (let i = 0; i < 4; i++) {
        const nx = current.x + dirs[i][0];
        const ny = current.y + dirs[i][1];
        if (!isWalkable(grid, nx, ny, min, max)) continue;
        const key = ny * grid[0].length + nx;
        if (seen.has(key)) continue;
        seen.add(key);
        queue.push({ x: nx, y: ny });
      }
    }
    return seen.size;
  }

  const CONTROL_DIRS = ['up', 'left', 'down', 'right'];
  const DEFAULT_CONTROLS = { up: 'KeyW', left: 'KeyA', down: 'KeyS', right: 'KeyD' };
  const RESERVED_KEY_CODES = new Set([
    'Escape', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight',
    'MetaLeft', 'MetaRight', 'CapsLock', 'NumLock', 'ScrollLock', 'ContextMenu', 'Unidentified', 'F5', 'F11', 'F12'
  ]);

  function defaultControls() {
    return Object.assign({}, DEFAULT_CONTROLS);
  }

  function isBindableKeyCode(code) {
    if (typeof code !== 'string' || !code || code.length > 32) return false;
    if (RESERVED_KEY_CODES.has(code)) return false;
    return /^[A-Za-z][A-Za-z0-9]*$/.test(code);
  }

  function normalizeControls(raw) {
    const result = defaultControls();
    const used = new Set();
    const rawControls = raw && typeof raw === 'object' ? raw : {};
    for (let i = 0; i < CONTROL_DIRS.length; i++) {
      const dir = CONTROL_DIRS[i];
      let code = rawControls[dir];
      if (!isBindableKeyCode(code) || used.has(code)) {
        code = DEFAULT_CONTROLS[dir];
        if (used.has(code)) {
          const fallback = CONTROL_DIRS.map(function (d) { return DEFAULT_CONTROLS[d]; }).find(function (c) { return !used.has(c); });
          code = fallback || DEFAULT_CONTROLS[dir];
        }
      }
      result[dir] = code;
      used.add(code);
    }
    return result;
  }

  function rebindControl(controls, dir, code) {
    if (!controls || !CONTROL_DIRS.includes(dir) || !isBindableKeyCode(code)) {
      return { ok: false, swapped: null };
    }
    const previous = controls[dir];
    let swapped = null;
    for (let i = 0; i < CONTROL_DIRS.length; i++) {
      const other = CONTROL_DIRS[i];
      if (other !== dir && controls[other] === code) {
        controls[other] = previous;
        swapped = other;
      }
    }
    controls[dir] = code;
    return { ok: true, swapped: swapped };
  }

  function keyLabel(code) {
    const special = {
      ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Space: '空格', Enter: '回车',
      Backspace: '退格', Tab: 'Tab', Delete: 'Del', Insert: 'Ins', Home: 'Home', End: 'End',
      PageUp: 'PgUp', PageDown: 'PgDn', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
      Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backquote: '`',
      NumpadAdd: '小键盘+', NumpadSubtract: '小键盘-', NumpadMultiply: '小键盘*', NumpadDivide: '小键盘/',
      NumpadDecimal: '小键盘.', NumpadEnter: '小键盘回车'
    };
    if (special[code]) return special[code];
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    if (/^Digit[0-9]$/.test(code)) return code.slice(5);
    if (/^Numpad[0-9]$/.test(code)) return '小键盘' + code.slice(6);
    if (/^F[0-9]{1,2}$/.test(code)) return code;
    return String(code || '?').replace(/^(Key|Digit)/, '');
  }

  function controlsSummary(controls) {
    const c = controls || DEFAULT_CONTROLS;
    return CONTROL_DIRS.map(function (dir) { return keyLabel(c[dir]); }).join(' / ');
  }

  function directionForCode(controls, code) {
    const c = controls || DEFAULT_CONTROLS;
    for (let i = 0; i < CONTROL_DIRS.length; i++) {
      if (c[CONTROL_DIRS[i]] === code) return CONTROL_DIRS[i];
    }
    return null;
  }

  function defaultProgress() {
    return { unlocked: 1, completed: {}, soundOn: true, controls: defaultControls(), tutorialSeen: false };
  }

  function sanitizeProgress(raw) {
    const clean = defaultProgress();
    if (!raw || typeof raw !== 'object') return clean;
    clean.soundOn = raw.soundOn !== false;
    clean.controls = normalizeControls(raw.controls);
    clean.tutorialSeen = raw.tutorialSeen === true;
    const rawCompleted = raw.completed && typeof raw.completed === 'object' ? raw.completed : {};
    let unlocked = 1;
    for (let n = 1; n <= TOTAL_LEVELS; n++) {
      const item = rawCompleted[String(n)];
      if (!UNLOCK_ALL_FOR_PLAYTEST && n > unlocked) continue;
      if (!item || typeof item !== 'object') continue;
      const stars = clamp(Math.floor(Number(item.stars) || 0), 0, 3);
      if (stars < 1) continue;
      const time = Math.max(0, Number(item.time) || 0);
      const steps = Math.max(0, Math.floor(Number(item.steps) || 0));
      clean.completed[String(n)] = { stars: stars, time: time, steps: steps };
      if (n < TOTAL_LEVELS) unlocked = Math.max(unlocked, n + 1);
    }
    clean.unlocked = clamp(unlocked, 1, TOTAL_LEVELS);
    if (Object.keys(clean.completed).length > 0 || clean.unlocked > 1) clean.tutorialSeen = true;
    return clean;
  }

  function isUnlocked(progress, level) {
    if (level < 1 || level > TOTAL_LEVELS) return false;
    if (UNLOCK_ALL_FOR_PLAYTEST) return true;
    return level === 1 || level <= progress.unlocked;
  }

  function recordCompletion(progress, level, stars, time, steps) {
    if (!isUnlocked(progress, level)) return progress;
    const key = String(level);
    const old = progress.completed[key];
    const newRecord = {
      stars: clamp(Math.floor(stars), 1, 3),
      time: Math.max(0, Math.round(time)),
      steps: Math.max(0, Math.floor(steps))
    };
    if (!old || newRecord.stars > old.stars || (newRecord.stars === old.stars && newRecord.time < old.time)) {
      progress.completed[key] = newRecord;
    }
    if (level < TOTAL_LEVELS) {
      progress.unlocked = Math.max(progress.unlocked, level + 1);
    }
    return progress;
  }

  function completedCount(progress) {
    return Object.keys(progress.completed).length;
  }

  function getTotalStars(progress) {
    return Object.values(progress.completed).reduce((sum, item) => sum + (Number(item.stars) || 0), 0);
  }

  function getContinueLevel(progress) {
    if (progress.completed[String(TOTAL_LEVELS)]) return TOTAL_LEVELS;
    return clamp(progress.unlocked, 1, TOTAL_LEVELS);
  }

  function getAllCompleted(progress) {
    return completedCount(progress) >= TOTAL_LEVELS;
  }

  function formatTime(ms) {
    const totalSeconds = Math.max(0, Math.floor(ms / 1000));
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return String(minutes).padStart(2, '0') + ':' + String(seconds).padStart(2, '0');
  }

  // ================= Canvas pixel-art rendering =================
  const P = FOREST_PALETTE;
  let naiwaSprite = null;
  let naiwaSpriteFailed = false;
  const STAR_SMALL = [
    '....O....',
    '...OYO...',
    'OOOYYYOOO',
    'OYYYYYYYO',
    '.OYYYYYO.',
    '..OYYYO..',
    '.OYYOYYO.',
    '.OYO.OYO.',
    '..O...O..'
  ];
  const STAR_GOAL = [
    '.....OO.....',
    '....OYYO....',
    '...OYYYYO...',
    'OOOYYYYYYOOO',
    'OYYYYYYYYYYO',
    '.OYYYYYYYYO.',
    '..OYYYYYYO..',
    '.OYYYOOYYYO.',
    '.OYYO..OYYO.',
    '..OO....OO..'
  ];

  function drawFrog(ctx, cx, cy, cs, mode, opts) {
    opts = opts || {};
    const groundY = cy + 8 * cs;
    const shiftX = opts.shiftX || 0;
    const shiftY = opts.shiftY || 0;

    // Primary character art: the real 奶娃 figure extracted from 传播组作业/奶娃形象.jpg,
    // resized to a compact 16x25 maze sprite (14x23 artwork + 1px outline) so it fits one tile width.
    if (naiwaSprite && naiwaSprite.complete && naiwaSprite.naturalWidth > 0) {
      const drawH = Math.max(10, Math.round(25 * cs));
      const drawW = Math.max(7, Math.round(drawH * naiwaSprite.naturalWidth / naiwaSprite.naturalHeight));
      let dx = Math.round(cx - drawW / 2) + shiftX;
      let dy = Math.round(groundY - drawH) + shiftY;
      if (opts.bounce) dy += Math.round(opts.bounce);
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      // Soft pixel ground shadow keeps the character grounded on the path tiles.
      const shadowW = Math.max(7, Math.round(10 * cs));
      const shadowH = Math.max(2, Math.round(2 * cs));
      ctx.fillStyle = 'rgba(35, 23, 18, .28)';
      ctx.fillRect(Math.round(cx - shadowW / 2) + shiftX, Math.round(groundY - shadowH + 1), shadowW, shadowH);
      ctx.drawImage(naiwaSprite, dx, dy, drawW, drawH);
      const u = drawW / 16;
      const up = function (n) { return Math.max(1, Math.round(n * u)); };
      if (mode !== 'laugh') {
        if (opts.danger) {
          // Sweat drop and tiny alert mark when a bullet, cannon or chicken is close.
          ctx.fillStyle = '#8fe7f2';
          ctx.fillRect(Math.round(dx + 14 * u), Math.round(dy + 3 * u), up(1), up(2));
          ctx.fillStyle = '#effcff';
          ctx.fillRect(Math.round(dx + 14 * u), Math.round(dy + 3 * u), up(1), up(1));
          ctx.fillStyle = '#402719';
          ctx.fillRect(Math.round(dx + drawW + up(1)), Math.round(dy + up(1)), up(2), up(4));
          ctx.fillStyle = '#ff5146';
          ctx.fillRect(Math.round(dx + drawW + up(2)), Math.round(dy + up(2)), up(1), up(2));
        }
      }
      if (opts.happy) {
        ctx.fillStyle = '#fff4b8';
        ctx.fillRect(Math.round(dx - up(2)), Math.round(dy + up(4)), up(2), up(2));
        ctx.fillRect(Math.round(dx + drawW + up(1)), Math.round(dy + up(8)), up(2), up(2));
      }
      // Little sparkle while celebrating a cleared level.
      if (mode === 'laugh') {
        const sparkle = Math.floor((opts.laughTick || 0)) % 2 === 0;
        if (sparkle) {
          ctx.fillStyle = '#fff4b8';
          ctx.fillRect(dx - 2, dy + 1, 2, 2);
          ctx.fillRect(dx + drawW, dy + 6, 2, 2);
        }
      }
      ctx.restore();
      return;
    }

    // Minimal loading placeholder only; once the reference PNG is loaded, it is always used.
    const h = 24 * cs;
    const w = Math.max(5, Math.round(h * 0.61));
    const x = Math.round(cx - w / 2) + shiftX;
    const y = Math.round(groundY - h) + shiftY;
    ctx.save();
    ctx.fillStyle = '#563921';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#f8c83b';
    ctx.fillRect(x + 1, y + 1, Math.max(1, w - 2), Math.max(1, h - 2));
    ctx.fillStyle = '#f7e8c8';
    ctx.fillRect(x + Math.round(w * 0.25), y + Math.round(h * 0.38), Math.max(1, Math.round(w * 0.5)), Math.round(h * 0.42));
    ctx.restore();
  }

  function drawPixelStar(ctx, cx, cy, rows, cell, options) {
    options = options || {};
    const palette = options.colors || { outline: '#8d4b1b', fill: '#ffd45c', hi: '#fff5b4' };
    const w = rows[0].length * cell;
    const h = rows.length * cell;
    const ox = Math.round(cx - w / 2);
    const oy = Math.round(cy - h / 2);
    for (let y = 0; y < rows.length; y++) {
      const row = rows[y];
      for (let x = 0; x < row.length; x++) {
        const ch = row[x];
        if (ch === 'O') {
          ctx.fillStyle = palette.outline;
          ctx.fillRect(ox + x * cell, oy + y * cell, cell, cell);
        } else if (ch === 'Y') {
          ctx.fillStyle = palette.fill;
          ctx.fillRect(ox + x * cell, oy + y * cell, cell, cell);
        }
      }
    }
    if (options.highlight !== false) {
      ctx.fillStyle = palette.hi;
      ctx.fillRect(Math.round(cx - cell * 2), Math.round(cy - cell * 2), cell, cell);
      ctx.fillRect(Math.round(cx - cell), Math.round(cy - cell * 3), cell, cell);
    }
  }

  function drawGlowCircle(ctx, cx, cy, radius, color, alpha) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawWallTile(ctx, gx, gy, biome, seed) {
    const px = gx * TILE;
    const py = gy * TILE;
    const h = hash2(gx, gy, seed);
    const h2 = hash2(gx + 37, gy - 19, seed ^ 0x9e37);
    const colors = biome.wall;
    ctx.fillStyle = colors[0];
    ctx.fillRect(px, py, TILE, TILE);
    ctx.fillStyle = colors[2];
    ctx.fillRect(px, py, TILE, 2);
    ctx.fillRect(px, py, 1, TILE);
    ctx.fillStyle = colors[1];
    ctx.fillRect(px + 1, py + 3, TILE - 2, 3);
    ctx.fillStyle = colors[3];
    ctx.fillRect(px, py + TILE - 3, TILE, 3);
    ctx.fillRect(px + TILE - 2, py, 2, TILE);

    if (biome.id === 'meadow' || biome.id === 'forest') {
      ctx.fillStyle = colors[2];
      ctx.fillRect(px + 3 + Math.floor(h * 4), py + 5, 3, 2);
      ctx.fillRect(px + 9, py + 8 + Math.floor(h2 * 2), 3, 2);
      ctx.fillStyle = colors[3];
      ctx.fillRect(px + 6, py + 10, 2, 2);
      if (h2 > 0.72) {
        ctx.fillStyle = colors[1];
        ctx.fillRect(px + 3, py + 8, 2, 2);
        ctx.fillRect(px + 11, py + 4, 2, 2);
      }
    } else if (biome.id === 'harvest') {
      ctx.fillStyle = colors[3];
      ctx.fillRect(px + 3, py + 4, 1, 8);
      ctx.fillRect(px + 8, py + 5, 1, 8);
      ctx.fillRect(px + 12, py + 4, 1, 7);
      ctx.fillStyle = colors[2];
      ctx.fillRect(px + 2, py + 4 + Math.floor(h * 2), 3, 2);
      ctx.fillRect(px + 7, py + 6 + Math.floor(h2 * 2), 3, 2);
      ctx.fillRect(px + 11, py + 3, 3, 2);
    } else if (biome.id === 'river') {
      ctx.fillStyle = colors[2];
      ctx.fillRect(px + 3, py + 5, 4, 1);
      ctx.fillRect(px + 9, py + 5, 2, 1);
      ctx.fillRect(px + 5, py + 10, 5, 1);
      ctx.fillStyle = colors[3];
      ctx.fillRect(px + 2, py + 8, 4, 1);
      ctx.fillRect(px + 10, py + 8, 3, 1);
      if (h > 0.78) ctx.fillRect(px + 11, py + 3, 2, 2);
    } else if (biome.id === 'twilight') {
      ctx.fillStyle = colors[3];
      ctx.fillRect(px + 2, py + 7, TILE - 4, 1);
      ctx.fillRect(px + 6, py + 3, 1, 4);
      ctx.fillRect(px + 11, py + 8, 1, 5);
      if (h > 0.64) {
        ctx.fillStyle = h2 > 0.5 ? biome.accent[0] : biome.accent[1];
        ctx.fillRect(px + 4, py + 9, 2, 2);
      }
    }
  }

  function drawPathTile(ctx, gx, gy, biome, seed) {
    const px = gx * TILE;
    const py = gy * TILE;
    const h = hash2(gx, gy, seed ^ 0x51a7);
    const h2 = hash2(gx + 11, gy + 29, seed ^ 0x2f19);
    const colors = biome.path;
    ctx.fillStyle = colors[0];
    ctx.fillRect(px, py, TILE, TILE);
    ctx.fillStyle = colors[1];
    ctx.fillRect(px, py + TILE - 3, TILE, 3);
    ctx.fillRect(px + TILE - 2, py + 2, 2, TILE - 2);
    ctx.fillStyle = colors[2];
    ctx.fillRect(px + 2 + Math.floor(h * 6), py + 3 + Math.floor(h2 * 4), 3, 1);
    ctx.fillRect(px + 8 + Math.floor(h2 * 4), py + 10, 2, 1);
    ctx.fillStyle = colors[3];
    ctx.fillRect(px + 2 + Math.floor(h2 * 9), py + 12 - Math.floor(h * 3), 2, 1);

    if (h > 0.68) {
      if (biome.id === 'meadow') {
        const flower = biome.accent[Math.floor(h2 * biome.accent.length)];
        ctx.fillStyle = colors[3];
        ctx.fillRect(px + 10, py + 4, 1, 3);
        ctx.fillStyle = flower;
        ctx.fillRect(px + 9, py + 3, 3, 2);
        ctx.fillStyle = '#fff4c2';
        ctx.fillRect(px + 10, py + 3, 1, 1);
      } else if (biome.id === 'harvest') {
        ctx.fillStyle = colors[2];
        ctx.fillRect(px + 4, py + 5, 1, 3);
        ctx.fillRect(px + 6, py + 4, 1, 4);
        ctx.fillStyle = biome.accent[0];
        ctx.fillRect(px + 3, py + 4, 3, 1);
      } else if (biome.id === 'river') {
        ctx.fillStyle = colors[3];
        ctx.fillRect(px + 3, py + 5, 5, 1);
        ctx.fillRect(px + 7, py + 4, 5, 1);
        ctx.fillStyle = biome.accent[1];
        ctx.fillRect(px + 10, py + 5, 2, 1);
      } else if (biome.id === 'forest') {
        ctx.fillStyle = colors[3];
        ctx.fillRect(px + 5, py + 6, 1, 3);
        ctx.fillStyle = biome.accent[0];
        ctx.fillRect(px + 4, py + 4, 3, 2);
        ctx.fillStyle = '#f3dca8';
        ctx.fillRect(px + 6, py + 5, 1, 1);
      } else {
        ctx.fillStyle = colors[2];
        ctx.fillRect(px + 4, py + 5, 3, 2);
        ctx.fillStyle = biome.accent[0];
        ctx.fillRect(px + 10, py + 8, 1, 1);
      }
    }
  }

  function drawGateMarkers(ctx, level, biome) {
    // Entrance arrow at the top gate.
    const sx = level.entryCol * TILE;
    ctx.fillStyle = '#4a2d1c';
    ctx.fillRect(sx + 3, 2, TILE - 6, TILE - 5);
    ctx.fillStyle = biome.accent[0];
    ctx.fillRect(sx + 6, 4, 4, 2);
    ctx.fillRect(sx + 5, 6, 6, 2);
    ctx.fillRect(sx + 7, 8, 2, 4);
    ctx.fillStyle = '#fff5bd';
    ctx.fillRect(sx + 7, 5, 2, 2);

    // Wooden gate posts and a downward arrow on the bottom exit tile.
    const ex = level.exitCol * TILE;
    const ey = (level.size - 1) * TILE;
    ctx.fillStyle = '#4b2d1d';
    ctx.fillRect(ex + 2, ey + 2, 3, TILE - 2);
    ctx.fillRect(ex + TILE - 5, ey + 2, 3, TILE - 2);
    ctx.fillRect(ex + 2, ey + 2, TILE - 4, 3);
    ctx.fillStyle = '#c48242';
    ctx.fillRect(ex + 3, ey + 3, 1, TILE - 4);
    ctx.fillRect(ex + TILE - 4, ey + 3, 1, TILE - 4);
    ctx.fillStyle = biome.accent[0];
    ctx.fillRect(ex + 6, ey + 6, 4, 2);
    ctx.fillRect(ex + 7, ey + 8, 2, 2);
    ctx.fillRect(ex + 8, ey + 10, 1, 2);
  }

  function drawCannon(ctx, cannon, now, clock) {
    const cx = (cannon.x + 0.5) * TILE;
    const cy = (cannon.y + 0.5) * TILE;
    const until = cannon.nextShot - clock;
    const charging = until <= 0.62 && until > 0;
    const pulse = charging ? (Math.sin(now * 0.028) > 0 ? 1 : 0) : 0;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.atan2(cannon.dy, cannon.dx));
    ctx.fillStyle = '#2a1b18';
    ctx.fillRect(-6, -6, 13, 13);
    ctx.fillStyle = '#7a4526';
    ctx.fillRect(-5, -5, 11, 11);
    ctx.fillStyle = '#b56c3c';
    ctx.fillRect(-4, -4, 8, 7);
    // Forward barrel.
    ctx.fillStyle = '#262a34';
    ctx.fillRect(-1, -3, 11, 7);
    ctx.fillStyle = '#5c6577';
    ctx.fillRect(0, -2, 8, 4);
    ctx.fillStyle = '#aab4c2';
    ctx.fillRect(1, -1, 6, 1);
    ctx.fillStyle = '#12151c';
    ctx.fillRect(8, -2, 2, 4);
    // Double cannon: second barrel on the opposite side.
    if (cannon.double) {
      ctx.fillStyle = '#262a34';
      ctx.fillRect(-10, -3, 11, 7);
      ctx.fillStyle = '#5c6577';
      ctx.fillRect(-8, -2, 8, 4);
      ctx.fillStyle = '#aab4c2';
      ctx.fillRect(-7, -1, 6, 1);
      ctx.fillStyle = '#12151c';
      ctx.fillRect(-10, -2, 2, 4);
    }
    ctx.fillStyle = '#2c1c17';
    ctx.fillRect(-5, 5, 4, 3);
    ctx.fillRect(2, 5, 4, 3);
    if (charging) {
      ctx.fillStyle = pulse ? '#ff6d3b' : '#ffd45c';
      ctx.fillRect(11, -2, 2 + pulse, 4);
      ctx.fillStyle = 'rgba(255, 164, 64, .72)';
      ctx.fillRect(13 + pulse, -1, 2, 2);
      if (cannon.double) {
        ctx.fillStyle = pulse ? '#ff6d3b' : '#ffd45c';
        ctx.fillRect(-13 - pulse, -2, 2 + pulse, 4);
        ctx.fillStyle = 'rgba(255, 164, 64, .72)';
        ctx.fillRect(-15 - pulse, -1, 2, 2);
      }
    }
    ctx.restore();
  }

  function drawGate(ctx, gate, open, now) {
    const x = gate.x * TILE;
    const y = gate.y * TILE;
    if (open) {
      ctx.fillStyle = '#3c2418';
      if (gate.horizontal) {
        ctx.fillRect(x + 1, y + 1, 3, TILE - 2);
        ctx.fillRect(x + TILE - 4, y + 1, 3, TILE - 2);
        ctx.fillStyle = '#9a6038';
        ctx.fillRect(x + 2, y + 2, 1, TILE - 4);
        ctx.fillRect(x + TILE - 3, y + 2, 1, TILE - 4);
      } else {
        ctx.fillRect(x + 1, y + 1, TILE - 2, 3);
        ctx.fillRect(x + 1, y + TILE - 4, TILE - 2, 3);
        ctx.fillStyle = '#9a6038';
        ctx.fillRect(x + 2, y + 2, TILE - 4, 1);
        ctx.fillRect(x + 2, y + TILE - 3, TILE - 4, 1);
      }
      ctx.fillStyle = '#4fae61';
      ctx.fillRect(x + 6, y + 6, 4, 4);
      ctx.fillStyle = '#ddffcf';
      ctx.fillRect(x + 7, y + 7, 2, 2);
      return;
    }
    ctx.fillStyle = '#3a2216';
    if (gate.horizontal) {
      ctx.fillRect(x + 2, y, 2, TILE);
      ctx.fillRect(x + 7, y, 2, TILE);
      ctx.fillRect(x + 12, y, 2, TILE);
      ctx.fillStyle = '#a9683c';
      ctx.fillRect(x + 3, y + 1, 1, TILE - 2);
      ctx.fillRect(x + 8, y + 1, 1, TILE - 2);
      ctx.fillRect(x + 13, y + 1, 1, TILE - 2);
      ctx.fillStyle = '#ce8b4e';
      ctx.fillRect(x, y + 6, TILE, 4);
      ctx.fillStyle = '#3a2216';
      ctx.fillRect(x, y + 7, TILE, 1);
    } else {
      ctx.fillRect(x, y + 2, TILE, 2);
      ctx.fillRect(x, y + 7, TILE, 2);
      ctx.fillRect(x, y + 12, TILE, 2);
      ctx.fillStyle = '#a9683c';
      ctx.fillRect(x + 1, y + 3, TILE - 2, 1);
      ctx.fillRect(x + 1, y + 8, TILE - 2, 1);
      ctx.fillRect(x + 1, y + 13, TILE - 2, 1);
      ctx.fillStyle = '#ce8b4e';
      ctx.fillRect(x + 6, y, 4, TILE);
      ctx.fillStyle = '#3a2216';
      ctx.fillRect(x + 7, y, 1, TILE);
    }
    const lockPulse = 0.5 + 0.5 * Math.sin(now * 0.01);
    ctx.fillStyle = '#3a2216';
    ctx.fillRect(x + 5, y + 5, 7, 7);
    ctx.fillStyle = lockPulse > 0.5 ? '#ffd85f' : '#f0b43a';
    ctx.fillRect(x + 6, y + 6, 5, 5);
    ctx.fillStyle = '#8b4a1c';
    ctx.fillRect(x + 8, y + 8, 1, 1);
  }

  function drawPlate(ctx, plate, pressed, active, now) {
    const px = Math.round((plate.x + 0.5) * TILE);
    const py = Math.round((plate.y + 0.5) * TILE);
    if (pressed) {
      drawGlowCircle(ctx, px, py, 11 + Math.sin(now * 0.006) * 1.5, '#72df7a', 0.18);
    } else if (active) {
      drawGlowCircle(ctx, px, py, 9 + Math.sin(now * 0.008) * 1.5, '#ffe27a', 0.16);
    }
    ctx.fillStyle = '#3a2519';
    ctx.fillRect(px - 6, py - 4, 12, 8);
    ctx.fillStyle = pressed ? '#5fc86f' : '#d4a549';
    ctx.fillRect(px - 5, py - 3, 10, 6);
    ctx.fillStyle = pressed ? '#d8ffd0' : '#ffe891';
    ctx.fillRect(px - 3, py - 2, 4, 2);
    ctx.fillStyle = pressed ? '#2f8f4a' : '#9a5b23';
    ctx.fillRect(px + 1, py, 3, 2);
  }

  function drawHaybale(ctx, bale, now) {
    const px = Math.round((bale.rx + 0.5) * TILE);
    const py = Math.round((bale.ry + 0.5) * TILE);
    ctx.fillStyle = 'rgba(35, 23, 18, .25)';
    ctx.fillRect(px - 7, py + 4, 14, 3);
    ctx.fillStyle = '#4a2b19';
    ctx.fillRect(px - 7, py - 6, 14, 12);
    ctx.fillRect(px - 8, py - 5, 16, 10);
    ctx.fillStyle = '#e8b84a';
    ctx.fillRect(px - 6, py - 5, 12, 10);
    ctx.fillRect(px - 7, py - 4, 14, 8);
    ctx.fillStyle = '#ffe37a';
    ctx.fillRect(px - 5, py - 4, 4, 2);
    ctx.fillStyle = '#b87a26';
    ctx.fillRect(px - 3, py - 5, 2, 10);
    ctx.fillRect(px + 2, py - 5, 2, 10);
    ctx.fillStyle = '#f9d568';
    ctx.fillRect(px - 5, py + 2, 10, 2);
    if (bale.pushing) {
      ctx.fillStyle = '#fff2a8';
      ctx.fillRect(px - 8, py - 1, 2, 1);
      ctx.fillRect(px + 7, py + 1, 2, 1);
    }
  }

  function drawTeleport(ctx, pad, now, seed) {
    const px = (pad.x + 0.5) * TILE;
    const py = (pad.y + 0.5) * TILE;
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.006 + (seed || 0));
    drawGlowCircle(ctx, px, py, 8 + pulse * 2.2, '#b697ff', 0.16 + pulse * 0.08);
    ctx.fillStyle = '#34204f';
    ctx.fillRect(px - 6, py - 5, 12, 7);
    ctx.fillRect(px - 4, py - 7, 8, 11);
    ctx.fillStyle = '#9b6ce3';
    ctx.fillRect(px - 5, py - 4, 10, 5);
    ctx.fillRect(px - 3, py - 6, 6, 8);
    ctx.fillStyle = '#c8a8ff';
    ctx.fillRect(px - 3, py - 5, 2, 2);
    ctx.fillStyle = '#9ff3f0';
    ctx.fillRect(px + 2, py - 3, 2, 2);
    ctx.fillRect(px - 1, py - 1, 2, 2);
    ctx.fillStyle = '#fff0bd';
    ctx.fillRect(px - 2, py + 2, 4, 4);
  }

  function drawTreasure(ctx, treasure, now) {
    const px = (treasure.x + 0.5) * TILE;
    const py = (treasure.y + 0.5) * TILE;
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.0055 + treasure.x);
    drawGlowCircle(ctx, px, py, 8 + pulse * 2.4, '#ffe27a', 0.16 + pulse * 0.08);
    ctx.fillStyle = '#5f3a1b';
    ctx.fillRect(px - 5, py - 5, 10, 10);
    ctx.fillStyle = '#f2bf3d';
    ctx.fillRect(px - 4, py - 4, 8, 8);
    ctx.fillStyle = '#fff08d';
    ctx.fillRect(px - 3, py - 3, 3, 4);
    ctx.fillStyle = '#b8751e';
    ctx.fillRect(px - 1, py - 4, 2, 8);
    ctx.fillStyle = '#ffdb60';
    ctx.fillRect(px - 4, py + 2, 8, 2);
    if (pulse > 0.55) {
      ctx.fillStyle = '#fff8c8';
      ctx.fillRect(px - 8, py - 5, 2, 2);
      ctx.fillRect(px + 7, py + 4, 2, 2);
    }
  }

  function getChickenCycle(chicken, clock) {
    const intervalMs = Math.max(900, Number(chicken && chicken.intervalMs) || 2400);
    const period = intervalMs / 1000;
    const warn = Math.min(clamp(Number(chicken && chicken.warnMs) || 420, 140, 700) / 1000, period * 0.36);
    const peck = Math.min(clamp(Number(chicken && chicken.peckMs) || 320, 180, 480) / 1000, period * 0.30);
    const peckStart = period - peck;
    const warnStart = Math.max(0, peckStart - warn);
    const offset = Number(chicken && chicken.phase) || 0;
    let t = ((Number(clock) || 0) + offset) % period;
    if (t < 0) t += period;
    if (t >= peckStart) {
      return { state: 'peck', t: t, period: period, progress: clamp((t - peckStart) / peck, 0, 1) };
    }
    if (t >= warnStart) {
      return { state: 'warn', t: t, period: period, progress: clamp((t - warnStart) / Math.max(0.001, peckStart - warnStart), 0, 1) };
    }
    return { state: 'safe', t: t, period: period, progress: 0 };
  }

  function drawChicken(ctx, chicken, now, game) {
    const cycle = getChickenCycle(chicken, game ? game.clock : 0);
    const cellX = Math.round((chicken.x + 0.5) * TILE);
    const cellY = Math.round((chicken.y + 0.5) * TILE);
    let facing = (chicken.x + chicken.y) % 2 ? 1 : -1;
    if (game && Math.abs(game.renderX - chicken.x) + Math.abs(game.renderY - chicken.y) <= 2) {
      if (game.renderX < chicken.x) facing = -1;
      else if (game.renderX > chicken.x) facing = 1;
    }
    const isWarn = cycle.state === 'warn';
    const isPeck = cycle.state === 'peck';
    let jitterX = 0;
    let bobY = 0;
    if (isWarn) {
      jitterX = Math.round(Math.sin(now * 0.065 + chicken.x) * 1.25);
      bobY = -1;
    } else if (isPeck) {
      jitterX = facing * 2;
      bobY = 2;
    } else {
      bobY = Math.round(Math.sin(now * 0.012 + chicken.x * 1.7) * 0.8);
    }

    ctx.fillStyle = 'rgba(35, 23, 18, .28)';
    ctx.fillRect(cellX - 5, cellY + 5, 10, 2);
    if (isPeck) {
      ctx.fillStyle = 'rgba(255, 76, 52, .28)';
      ctx.fillRect(cellX - 7, cellY - 7, 14, 14);
    }

    ctx.save();
    ctx.translate(cellX + jitterX, cellY + bobY);
    ctx.scale(facing, 1);

    // Feet and wing body, kept in the same warm pixel-farm palette as before.
    ctx.fillStyle = '#b56a22';
    ctx.fillRect(-3, 4, 2, 3);
    ctx.fillRect(2, 4, 2, 3);
    ctx.fillStyle = '#f0a136';
    ctx.fillRect(-4, 6, 3, 1);
    ctx.fillRect(1, 6, 4, 1);
    ctx.fillStyle = '#3f281c';
    ctx.fillRect(-7, -3, 3, 6);
    ctx.fillStyle = '#fff4dc';
    ctx.fillRect(-6, -2, 2, 4);
    ctx.fillStyle = '#3f281c';
    ctx.fillRect(-5, -4, 10, 8);
    ctx.fillRect(-6, -3, 12, 6);
    ctx.fillStyle = '#fff4dc';
    ctx.fillRect(-5, -3, 10, 6);
    ctx.fillRect(-4, -4, 8, 8);
    ctx.fillStyle = '#e5cea5';
    ctx.fillRect(-3, -1, 5, 4);
    ctx.fillStyle = '#fffdf2';
    ctx.fillRect(-2, 0, 3, 1);

    // Head: raised during the warning, lunged low and forward during a peck.
    ctx.save();
    if (isPeck) ctx.translate(2, 5);
    else if (isWarn) ctx.translate(0, -2);
    else ctx.translate(0, Math.round(Math.sin(now * 0.009 + chicken.y) * 0.6));
    ctx.fillStyle = '#3f281c';
    ctx.fillRect(2, -7, 6, 6);
    ctx.fillStyle = '#fff4dc';
    ctx.fillRect(3, -6, 4, 5);
    ctx.fillStyle = '#3f281c';
    ctx.fillRect(3, -9, 4, 2);
    ctx.fillRect(2, -7, 2, 2);
    ctx.fillStyle = '#e34d3d';
    ctx.fillRect(4, -8, 2, 2);
    ctx.fillRect(3, -7, 1, 1);
    ctx.fillStyle = '#3f281c';
    ctx.fillRect(7, -4, 3, 3);
    ctx.fillStyle = '#ffa52e';
    ctx.fillRect(7, -3, 2, 1);
    ctx.fillStyle = '#2f2018';
    if (isWarn) {
      ctx.fillStyle = '#ffdf73';
      ctx.fillRect(5, -6, 1, 1);
    } else {
      ctx.fillRect(5, -5, 1, 1);
    }
    ctx.restore();

    ctx.restore();

    if (isPeck) {
      ctx.fillStyle = '#ff6a42';
      ctx.fillRect(cellX + facing * 8 - 1, cellY - 1, 2, 2);
      ctx.fillRect(cellX + facing * 7 - 1, cellY + 3, 2, 2);
    }
  }

  function drawTeleportFx(ctx, fx, now) {
    if (!fx || now >= fx.until) return;
    const t = clamp(1 - (fx.until - now) / 420, 0, 1);
    const px = (fx.x + 0.5) * TILE;
    const py = (fx.y + 0.5) * TILE;
    const r = 3 + t * 11;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + t * 0.8;
      ctx.fillStyle = i % 2 ? 'rgba(200,168,255,.85)' : 'rgba(159,243,240,.85)';
      ctx.fillRect(Math.round(px + Math.cos(a) * r) - 1, Math.round(py + Math.sin(a) * r) - 1, 3, 3);
    }
  }

  function cannonShotCells(grid, size, cannon, dx, dy) {
    const cells = [];
    let x = cannon.x + dx;
    let y = cannon.y + dy;
    for (let i = 0; i < 5; i++) {
      if (!isWalkable(grid, x, y, 1, size - 2)) break;
      cells.push({ x: x, y: y });
      x += dx;
      y += dy;
    }
    return cells;
  }

  function drawCannonWarnings(ctx, level, g, now) {
    if (!g.cannons || !g.cannons.length) return;
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.024);
    for (let i = 0; i < g.cannons.length; i++) {
      const c = g.cannons[i];
      const until = c.nextShot - (g.clock || 0);
      if (!(until <= 0.68 && until > 0)) continue;
      const dirs = [{ dx: c.dx, dy: c.dy }];
      if (c.double) dirs.push({ dx: -c.dx, dy: -c.dy });
      dirs.forEach(function (d) {
        const cells = cannonShotCells(level.grid, level.size, c, d.dx, d.dy);
        cells.forEach(function (cell) {
          const x = cell.x * TILE;
          const y = cell.y * TILE;
          ctx.fillStyle = 'rgba(255, 82, 54, ' + (0.07 + pulse * 0.1).toFixed(3) + ')';
          ctx.fillRect(x + 1, y + 1, TILE - 2, TILE - 2);
          ctx.fillStyle = 'rgba(255, 198, 124, ' + (0.55 + pulse * 0.32).toFixed(3) + ')';
          const L = 4;
          ctx.fillRect(x + 1, y + 1, L, 1);
          ctx.fillRect(x + 1, y + 1, 1, L);
          ctx.fillRect(x + TILE - 1 - L, y + 1, L, 1);
          ctx.fillRect(x + TILE - 2, y + 1, 1, L);
          ctx.fillRect(x + 1, y + TILE - 2, L, 1);
          ctx.fillRect(x + 1, y + TILE - 1 - L, 1, L);
          ctx.fillRect(x + TILE - 1 - L, y + TILE - 2, L, 1);
          ctx.fillRect(x + TILE - 2, y + TILE - 1 - L, 1, L);
        });
      });
    }
  }

  function drawChickenWarnings(ctx, g, now) {
    if (!g.chickens || !g.chickens.length) return;
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.028);
    for (let i = 0; i < g.chickens.length; i++) {
      const ch = g.chickens[i];
      const cycle = getChickenCycle(ch, g.clock || 0);
      const x = ch.x * TILE;
      const y = ch.y * TILE;
      if (cycle.state === 'safe') {
        // Small green pip: this tile is safe to cross right now.
        ctx.fillStyle = 'rgba(88, 213, 112, .82)';
        ctx.fillRect(x + 11, y + 2, 3, 3);
        continue;
      }
      const pecking = cycle.state === 'peck';
      ctx.fillStyle = pecking
        ? 'rgba(255, 62, 44, .24)'
        : 'rgba(255, 205, 74, ' + (0.11 + pulse * 0.09).toFixed(3) + ')';
      ctx.fillRect(x + 1, y + 1, TILE - 2, TILE - 2);
      ctx.fillStyle = pecking ? '#ff4b35' : (pulse > 0.45 ? '#ffe06a' : '#ff9f43');
      const L = 4;
      ctx.fillRect(x + 1, y + 1, L, 1);
      ctx.fillRect(x + 1, y + 1, 1, L);
      ctx.fillRect(x + TILE - 1 - L, y + 1, L, 1);
      ctx.fillRect(x + TILE - 2, y + 1, 1, L);
      ctx.fillRect(x + 1, y + TILE - 2, L, 1);
      ctx.fillRect(x + 1, y + TILE - 1 - L, 1, L);
      ctx.fillRect(x + TILE - 1 - L, y + TILE - 2, L, 1);
      ctx.fillRect(x + TILE - 2, y + TILE - 1 - L, 1, L);
      // Crisp exclamation badge remains readable even outside the lantern light.
      ctx.fillStyle = '#4b2711';
      ctx.fillRect(x + 10, y + 1, 5, 8);
      ctx.fillStyle = pecking ? '#fff2df' : '#ffe36b';
      ctx.fillRect(x + 12, y + 2, 2, 4);
      ctx.fillRect(x + 12, y + 7, 2, 1);
    }
  }

  function playerInDanger(level, g) {
    const px = g.renderX + 0.5;
    const py = g.renderY + 0.5;
    const cellX = Math.round(g.renderX);
    const cellY = Math.round(g.renderY);
    for (let i = 0; i < g.bullets.length; i++) {
      if (Math.hypot(g.bullets[i].x - px, g.bullets[i].y - py) < 2.5) return true;
    }
    for (let i = 0; i < g.chickens.length; i++) {
      const ch = g.chickens[i];
      const cycle = getChickenCycle(ch, g.clock || 0);
      if (cycle.state === 'safe') continue;
      const dx = Math.abs(g.renderX - ch.x);
      const dy = Math.abs(g.renderY - ch.y);
      if (cycle.state === 'peck' && dx <= 1.05 && dy <= 1.05) return true;
      if (cycle.state === 'warn' && dx <= 0.55 && dy <= 0.55) return true;
    }
    for (let i = 0; i < g.cannons.length; i++) {
      const c = g.cannons[i];
      if (c.nextShot - (g.clock || 0) > 0.68) continue;
      const dirs = [{ dx: c.dx, dy: c.dy }];
      if (c.double) dirs.push({ dx: -c.dx, dy: -c.dy });
      for (let d = 0; d < dirs.length; d++) {
        const cells = cannonShotCells(level.grid, level.size, c, dirs[d].dx, dirs[d].dy);
        if (cells.some(function (cell) { return cell.x === cellX && cell.y === cellY; })) return true;
      }
    }
    return false;
  }

  function drawBullets(ctx, bullets) {
    for (let i = 0; i < bullets.length; i++) {
      const b = bullets[i];
      const px = Math.round(b.x * TILE);
      const py = Math.round(b.y * TILE);
      const tx = Math.round(px - b.dx * 5);
      const ty = Math.round(py - b.dy * 5);
      ctx.fillStyle = 'rgba(255, 121, 45, .45)';
      ctx.fillRect(tx - 2, ty - 2, 4, 4);
      ctx.fillStyle = '#ff8d2d';
      ctx.fillRect(px - 3, py - 3, 6, 6);
      ctx.fillStyle = '#fff0a0';
      ctx.fillRect(px - 2, py - 2, 4, 4);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(px - 1, py - 1, 2, 2);
    }
  }

  function drawMazeScene(ctx, level, g, now) {
    const N = level.size;
    const biome = BIOMES[level.biomeIndex];
    const width = N * TILE;
    const height = N * TILE;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, width, height);

    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        if (level.grid[y][x] === 0) drawPathTile(ctx, x, y, biome, level.seed);
        else drawWallTile(ctx, x, y, biome, level.seed);
      }
    }

    // Pixel edge lines around hedge/water/stone walls to keep passages readable.
    const edge = biome.wall[4];
    ctx.fillStyle = edge;
    for (let y = 1; y < N - 1; y++) {
      for (let x = 1; x < N - 1; x++) {
        if (level.grid[y][x] !== 1) continue;
        const px = x * TILE;
        const py = y * TILE;
        if (level.grid[y - 1] && level.grid[y - 1][x] === 0) ctx.fillRect(px + 1, py, TILE - 2, 2);
        if (level.grid[y + 1] && level.grid[y + 1][x] === 0) ctx.fillRect(px + 1, py + TILE - 2, TILE - 2, 2);
        if (level.grid[y][x - 1] === 0) ctx.fillRect(px, py + 1, 2, TILE - 2);
        if (level.grid[y][x + 1] === 0) ctx.fillRect(px + TILE - 2, py + 1, 2, TILE - 2);
      }
    }

    drawGateMarkers(ctx, level, biome);

    if (g.gate) drawGate(ctx, g.gate, g.gateOpen, now);
    if (g.plate) drawPlate(ctx, g.plate, g.plate.pressed, !!(g.gate && !g.gateOpen), now);
    if (g.teleports && g.teleports.length) {
      for (let i = 0; i < g.teleports.length; i++) drawTeleport(ctx, g.teleports[i], now, level.seed + i);
    }
    if (g.treasures && g.treasures.length) {
      for (let i = 0; i < g.treasures.length; i++) {
        if (!g.treasures[i].collected) drawTreasure(ctx, g.treasures[i], now);
      }
    }

    if (g.cannons && g.cannons.length) {
      for (let i = 0; i < g.cannons.length; i++) drawCannon(ctx, g.cannons[i], now, g.clock || 0);
    }
    if (g.haybales && g.haybales.length) {
      for (let i = 0; i < g.haybales.length; i++) drawHaybale(ctx, g.haybales[i], now);
    }

    const glowPulse = 0.5 + 0.5 * Math.sin(now * 0.0045);
    const starColors = { outline: '#8b4a1c', fill: '#ffd55d', hi: '#fff6b9' };

    // Two mandatory-path stars.
    for (let i = 0; i < 2; i++) {
      if (g.stars[i]) continue;
      const cell = level.starCells[i];
      const cx = (cell.x + 0.5) * TILE;
      const cy = (cell.y + 0.5) * TILE;
      drawGlowCircle(ctx, cx, cy, 8 + glowPulse * 1.5 + i * 0.5, '#ffe27a', 0.12 + glowPulse * 0.06);
      drawPixelStar(ctx, cx, cy + Math.round(Math.sin(now * 0.004 + i * 1.7)), STAR_SMALL, 1, { colors: starColors });
    }

    // Goal star: larger, golden, and gently pulsing until reached.
    const goalCell = level.goal;
    const gx = (goalCell.x + 0.5) * TILE;
    const gy = (goalCell.y + 0.5) * TILE;
    drawGlowCircle(ctx, gx, gy, 11 + glowPulse * 3.0, '#ffcf55', 0.16 + glowPulse * 0.1);
    drawGlowCircle(ctx, gx, gy, 6.5 + glowPulse * 1.2, '#fff3a1', 0.22);
    drawPixelStar(ctx, gx, gy + Math.round(Math.sin(now * 0.0038) * 0.7), STAR_GOAL, 1, { colors: { outline: '#814417', fill: '#ffcf4f', hi: '#fff9c8' } });
    // Tiny cross sparkle when the goal pulses bright.
    if (glowPulse > 0.68) {
      ctx.fillStyle = '#fff7c6';
      ctx.fillRect(gx - 1, gy - 9, 2, 2);
      ctx.fillRect(gx + 8, gy - 1, 2, 2);
      ctx.fillRect(gx - 9, gy, 2, 2);
    }

    if (g.teleportFx) drawTeleportFx(ctx, g.teleportFx, now);
    if (g.bullets && g.bullets.length) drawBullets(ctx, g.bullets);
    if (g.chickens && g.chickens.length) {
      for (let i = 0; i < g.chickens.length; i++) drawChicken(ctx, g.chickens[i], now, g);
    }

    const frogX = Math.round((g.renderX + 0.5) * TILE);
    const frogY = Math.round((g.renderY + 0.5) * TILE);
    const danger = !g.won && !g.failed && playerInDanger(level, g);
    const happy = !g.won && now < (g.happyUntil || 0);
    let frogMode = 'idle';
    let frogOpts = {};
    if (g.won) {
      frogMode = 'laugh';
      const beat = Math.floor(now / 105);
      frogOpts = {
        shiftX: (Math.floor(beat / 2) % 2 ? 1 : -1) * (beat % 2 ? 1 : 0),
        shiftY: beat % 2 ? -1 : 0,
        open: Math.floor(now / 92) % 2 === 0,
        laughTick: Math.floor(now / 140)
      };
    } else if (g.moving) {
      frogMode = 'walk';
      const frame = Math.floor((g.moveT * 1000) / 72) % 2;
      frogOpts = { frame: frame, shiftY: frame ? -1 : 0, danger: danger, happy: happy };
    } else {
      frogOpts = { shiftY: Math.floor(now / 520) % 2 ? -1 : 0, danger: danger, happy: happy };
    }
    let drawX = frogX;
    let drawY = frogY;
    if (!g.won && g.bumpT > 0) {
      const bumpMagnitude = Math.sin((1 - g.bumpT / 0.16) * Math.PI) * 2.2;
      drawX = Math.round(drawX + g.bumpDir.x * bumpMagnitude);
      drawY = Math.round(drawY + g.bumpDir.y * bumpMagnitude);
    }
    drawFrog(ctx, drawX, drawY, 1, frogMode, frogOpts);

    // Warnings and decorative lights stay under the black mask so nothing is visible outside the circle.
    drawCannonWarnings(ctx, level, g, now);
    drawChickenWarnings(ctx, g, now);

    if (biome.id === 'river' || biome.id === 'twilight') {
      const count = biome.id === 'twilight' ? 10 : 6;
      for (let i = 0; i < count; i++) {
        const baseX = 12 + hash2(i, 3, level.seed) * (width - 24);
        const baseY = 12 + hash2(i, 7, level.seed) * (height - 24);
        const fx = Math.round(baseX + Math.sin(now * 0.0015 + i * 1.7) * 8);
        const fy = Math.round(baseY + Math.cos(now * 0.0012 + i * 2.1) * 6);
        const a = 0.35 + 0.45 * (0.5 + 0.5 * Math.sin(now * 0.004 + i));
        ctx.fillStyle = `rgba(255,238,150,${(a * 0.22).toFixed(3)})`;
        ctx.fillRect(fx - 2, fy - 2, 5, 5);
        ctx.fillStyle = `rgba(255,243,168,${a.toFixed(3)})`;
        ctx.fillRect(fx, fy, 2, 2);
      }
    }

    // Two-tile visibility circle: clear inside radius 2*TILE, pure black outside.
    const lightRadius = 2 * TILE;
    const lightX = (g.renderX + 0.5) * TILE;
    const lightY = (g.renderY + 0.5) * TILE;

    // Gentle falloff only near the rim; the hard cut below makes the outside solid black.
    const gradient = ctx.createRadialGradient(lightX, lightY, lightRadius * 0.78, lightX, lightY, lightRadius);
    gradient.addColorStop(0, 'rgba(0,0,0,0)');
    gradient.addColorStop(0.72, 'rgba(0,0,0,0.16)');
    gradient.addColorStop(0.9, 'rgba(0,0,0,0.72)');
    gradient.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);

    // Hard even-odd cut: no glow, warning, firefly, projectile or lantern dot can leak outside.
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, width, height);
    ctx.moveTo(lightX + lightRadius, lightY);
    ctx.arc(lightX, lightY, lightRadius, 0, Math.PI * 2);
    ctx.closePath();
    ctx.fillStyle = '#000000';
    ctx.fill('evenodd');
    ctx.restore();

    // Pixel-dotted golden lantern ring, clipped strictly inside the visible circle.
    ctx.save();
    ctx.beginPath();
    ctx.arc(lightX, lightY, Math.max(0, lightRadius - 0.35), 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    const ringRadius = lightRadius - 2;
    const dots = 44;
    for (let i = 0; i < dots; i++) {
      const angle = (i / dots) * Math.PI * 2;
      const rx = Math.round(lightX + Math.cos(angle) * ringRadius);
      const ry = Math.round(lightY + Math.sin(angle) * ringRadius);
      const twinkle = 0.24 + 0.16 * (0.5 + 0.5 * Math.sin(i * 0.8 + now * 0.0025));
      ctx.fillStyle = `rgba(255,196,92,${(twinkle * 0.38).toFixed(3)})`;
      ctx.fillRect(rx - 3, ry - 1, 7, 3);
      ctx.fillRect(rx - 1, ry - 3, 3, 7);
      ctx.fillStyle = `rgba(255,232,150,${twinkle.toFixed(3)})`;
      ctx.fillRect(rx - 1, ry - 1, 3, 3);
    }
    ctx.restore();
  }

  function drawLaughScene(ctx, now, startedAt) {
    const W = 256;
    const H = 224;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, W, H);
    const t = Math.max(0, now - startedAt);

    // Warm halo and a chunky pixel sunburst behind the laughing frog.
    drawGlowCircle(ctx, 128, 122, 102, '#ffd35c', 0.2);
    drawGlowCircle(ctx, 128, 122, 86, '#ffe78a', 0.2);
    ctx.fillStyle = 'rgba(255, 226, 122, .24)';
    const rays = 12;
    const rayPhase = Math.floor(t / 260) * 0.035;
    for (let i = 0; i < rays; i++) {
      const a = (i / rays) * Math.PI * 2 + rayPhase;
      const x1 = 128 + Math.cos(a) * 88;
      const y1 = 122 + Math.sin(a) * 88;
      const x2 = 128 + Math.cos(a + 0.08) * 115;
      const y2 = 122 + Math.sin(a + 0.08) * 115;
      ctx.fillRect(Math.round(x1), Math.round(y1), Math.max(2, Math.round(x2 - x1)), 4);
      ctx.fillStyle = 'rgba(255, 226, 122, .13)';
      ctx.fillRect(Math.round(x1), Math.round(y1) + 6, Math.max(2, Math.round(x2 - x1)), 3);
      ctx.fillStyle = 'rgba(255, 226, 122, .24)';
    }

    // Falling pixel confetti.
    const confettiColors = ['#f2c94e', '#eb716b', '#7cb85b', '#63b8cf', '#fff1b8', '#b68be0'];
    const seconds = t / 1000;
    for (let i = 0; i < 30; i++) {
      const speed = 26 + (i % 5) * 8;
      const baseX = 7 + hash2(i, 17, 913) * 242;
      const x = (baseX + Math.sin(seconds * (1.2 + (i % 3) * 0.35) + i) * 13 + 256) % 256;
      const y = ((hash2(i, 29, 417) * 260 + seconds * speed) % 258) - 18;
      const size = 3 + (i % 3 === 0 ? 2 : 0);
      ctx.fillStyle = confettiColors[i % confettiColors.length];
      ctx.fillRect(Math.round(x), Math.round(y), size, size + (i % 2));
    }

    // Side pixel stars celebrate around 奶娃.
    const starPulse = 0.5 + 0.5 * Math.sin(t * 0.012);
    drawGlowCircle(ctx, 33, 99, 18 + starPulse * 4, '#ffe27a', 0.15);
    drawGlowCircle(ctx, 223, 92, 18 + starPulse * 4, '#ffe27a', 0.15);
    drawPixelStar(ctx, 33, 98 + Math.round(Math.sin(t * 0.008) * 3), STAR_GOAL, 2, { colors: { outline: '#8b4a1c', fill: '#ffd45c', hi: '#fff6b9' } });
    drawPixelStar(ctx, 223, 91 - Math.round(Math.sin(t * 0.008) * 3), STAR_GOAL, 2, { colors: { outline: '#8b4a1c', fill: '#ffd45c', hi: '#fff6b9' } });

    // 奶娃 belly-laugh animation: head up, eyes squeezed shut, big open mouth, hands on cream belly.
    const beat = Math.floor(t / 108);
    const bouncePattern = [0, -7, -3, 3, 0, -5, 2, 4];
    const shiftY = bouncePattern[beat % bouncePattern.length];
    const shiftX = [0, -3, 0, 3][Math.floor(beat / 2) % 4];
    const mouthOpen = Math.floor(t / 96) % 2 === 0;
    drawFrog(ctx, 128, 132, 10, 'laugh', { shiftX: shiftX, shiftY: shiftY, open: mouthOpen });

    // Tears of joy fly out from the squeezed-shut eyes.
    const tearLoop = ((t % 520) / 520);
    for (let side = -1; side <= 1; side += 2) {
      const tx = Math.round(128 + side * (62 + tearLoop * 28));
      const ty = Math.round(84 + tearLoop * 48);
      ctx.fillStyle = 'rgba(255,255,255,.55)';
      ctx.fillRect(tx - 4, ty - 3, 8, 9);
      ctx.fillStyle = '#8ddbea';
      ctx.fillRect(tx - 3, ty - 2, 6, 7);
      ctx.fillStyle = '#e9fbff';
      ctx.fillRect(tx - 1, ty - 1, 2, 2);
    }

    // Laughing marks around the head (pixel-style “ha-ha” bursts).
    const burst = Math.floor(t / 110) % 2;
    ctx.fillStyle = '#9d4c24';
    const marks = [
      [50, 54, 3, 15], [43, 63, 12, 3],
      [203, 54, 3, 15], [201, 63, 12, 3],
      [66, 34 + burst * 3, 3, 10], [58, 39 + burst * 3, 11, 3],
      [187, 34 + burst * 3, 3, 10], [187, 39 + burst * 3, 11, 3]
    ];
    for (let i = 0; i < marks.length; i++) {
      ctx.fillRect(marks[i][0], marks[i][1], marks[i][2], marks[i][3]);
    }
  }

  // ================= Sound synthesis (Web Audio, no external files) =================
  function createAudioEngine() {
    let ctx = null;
    let master = null;
    let enabled = true;

    function ensure() {
      if (!enabled) return null;
      try {
        const AC = global.AudioContext || global.webkitAudioContext;
        if (!AC) return null;
        if (!ctx) {
          ctx = new AC();
          master = ctx.createGain();
          master.gain.value = 0.55;
          master.connect(ctx.destination);
        }
        if (ctx.state === 'suspended') {
          const p = ctx.resume();
          if (p && typeof p.catch === 'function') p.catch(function () {});
        }
        return ctx;
      } catch (err) {
        return null;
      }
    }

    function tone(freq, when, dur, type, vol, endFreq) {
      const ac = ensure();
      if (!ac) return;
      const start = ac.currentTime + when;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(Math.max(20, freq), start);
      if (endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), start + dur);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), start + Math.min(0.014, dur * 0.3));
      gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      osc.connect(gain);
      gain.connect(master);
      osc.start(start);
      osc.stop(start + dur + 0.03);
    }

    function playStep() {
      if (!enabled) return;
      tone(165, 0, 0.055, 'triangle', 0.055, 110);
      tone(92, 0.015, 0.055, 'square', 0.018, 75);
    }

    function playBump() {
      if (!enabled) return;
      tone(96, 0, 0.11, 'square', 0.075, 56);
      tone(62, 0.02, 0.12, 'triangle', 0.065, 46);
    }

    function playCollect() {
      if (!enabled) return;
      tone(784, 0, 0.12, 'triangle', 0.11, 830);
      tone(1047, 0.055, 0.13, 'triangle', 0.105, 1100);
      tone(1319, 0.11, 0.2, 'sine', 0.095, 1420);
    }

    function playStart() {
      if (!enabled) return;
      tone(392, 0, 0.11, 'triangle', 0.085, 440);
      tone(523, 0.085, 0.12, 'triangle', 0.085, 560);
      tone(659, 0.17, 0.18, 'sine', 0.08, 700);
    }

    function playGo() {
      if (!enabled) return;
      tone(659.25, 0, 0.13, 'triangle', 0.1, 680);
      tone(987.77, 0.09, 0.22, 'sine', 0.1, 1020);
    }

    function playCannon() {
      if (!enabled) return;
      tone(122, 0, 0.085, 'square', 0.075, 58);
      tone(76, 0.012, 0.13, 'triangle', 0.085, 40);
    }

    function playHit() {
      if (!enabled) return;
      tone(196, 0, 0.12, 'sawtooth', 0.105, 82);
      tone(104, 0.07, 0.22, 'square', 0.09, 44);
      tone(58, 0.18, 0.26, 'triangle', 0.1, 34);
    }

    function playPush() {
      if (!enabled) return;
      tone(96, 0, 0.11, 'triangle', 0.055, 66);
      tone(145, 0.015, 0.08, 'square', 0.022, 105);
    }

    function playSwitch() {
      if (!enabled) return;
      tone(523, 0, 0.1, 'triangle', 0.075, 600);
      tone(784, 0.075, 0.14, 'sine', 0.08, 920);
    }

    function playPortal() {
      if (!enabled) return;
      tone(440, 0, 0.08, 'sine', 0.07, 880);
      tone(660, 0.06, 0.09, 'sine', 0.07, 1100);
      tone(990, 0.12, 0.15, 'triangle', 0.065, 1320);
    }

    function haSyllable(start, base, dur, vol, bright) {
      const ac = ensure();
      if (!ac) return;
      const osc = ac.createOscillator();
      const body = ac.createOscillator();
      const filter = ac.createBiquadFilter();
      const gain = ac.createGain();
      const bodyGain = ac.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(base, start);
      osc.frequency.linearRampToValueAtTime(base * 1.16, start + dur * 0.2);
      osc.frequency.exponentialRampToValueAtTime(base * 0.7, start + dur);
      filter.type = 'bandpass';
      filter.Q.value = 2.1;
      filter.frequency.setValueAtTime(880 + bright * 160, start);
      filter.frequency.exponentialRampToValueAtTime(560 + bright * 70, start + dur);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(vol, start + 0.018);
      gain.gain.setValueAtTime(vol * 0.92, start + dur * 0.48);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(master);

      body.type = 'triangle';
      body.frequency.setValueAtTime(base * 0.52, start);
      body.frequency.exponentialRampToValueAtTime(base * 0.36, start + dur);
      bodyGain.gain.setValueAtTime(0.0001, start);
      bodyGain.gain.exponentialRampToValueAtTime(vol * 0.56, start + 0.02);
      bodyGain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      body.connect(bodyGain);
      bodyGain.connect(master);

      osc.start(start);
      osc.stop(start + dur + 0.04);
      body.start(start);
      body.stop(start + dur + 0.04);
    }

    function playSynthesizedLaughFallback() {
      if (!enabled) return;
      const ac = ensure();
      if (!ac) return;
      const t = ac.currentTime + 0.045;
      // Alternating pitch and body resonance create a very recognizable belly-laugh rhythm.
      const pattern = [
        [0.00, 330, 0.155, 0.21], [0.17, 360, 0.14, 0.22], [0.33, 315, 0.16, 0.21],
        [0.51, 370, 0.135, 0.23], [0.66, 300, 0.165, 0.22], [0.84, 345, 0.14, 0.23],
        [1.00, 286, 0.18, 0.235], [1.20, 252, 0.21, 0.245], [1.43, 222, 0.24, 0.25],
        [1.69, 190, 0.30, 0.255]
      ];
      for (let i = 0; i < pattern.length; i++) {
        const p = pattern[i];
        haSyllable(t + p[0], p[1], p[2], p[3], i / pattern.length);
      }
      // A tiny wobbling tail after the final “ha” sells the can't-breathe giggle.
      for (let i = 0; i < 4; i++) {
        haSyllable(t + 2.04 + i * 0.105, 170 - i * 10, 0.085, 0.14 - i * 0.017, 0.2);
      }
    }

    function playLaugh() {
      if (!enabled) return;
      // Fallback only: the victory dialog plays naiwa_laugh_repaired.webm (original motion with filled yellow blocks + original laughter).
      playSynthesizedLaughFallback();
    }

    function getLaughSrc() {
      return (ui && ui.laughVideo) ? (ui.laughVideo.currentSrc || ui.laughVideo.src || '') : '';
    }

    function setEnabled(value) { enabled = !!value; }
    function isEnabled() { return enabled; }
    function isCreated() { return !!ctx; }

    return { ensure, setEnabled, isEnabled, isCreated, playStep, playBump, playCollect, playStart, playGo, playCannon, playHit, playPush, playSwitch, playPortal, playLaugh, getLaughSrc };
  }

  // ================= DOM / persistence / menu UI =================
  const ui = {};
  let progress = defaultProgress();
  let currentScreen = 'cover';
  let currentLevelNumber = 1;
  let currentLevelData = null;
  let game = null;
  let audio = createAudioEngine();
  let toastTimer = 0;
  let lastFrameTime = 0;
  let firstLevelTipTimer = 0;
  const laughState = { active: false, startedAt: 0 };
  const settingsState = { open: false, capturingDir: null };

  function loadProgress() {
    try {
      const raw = global.localStorage ? global.localStorage.getItem(STORAGE_KEY) : null;
      return sanitizeProgress(raw ? JSON.parse(raw) : null);
    } catch (err) {
      return defaultProgress();
    }
  }

  function saveProgress() {
    try {
      if (global.localStorage) global.localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
    } catch (err) {}
  }

  function cacheElements() {
    const ids = [
      'screen-cover', 'screen-levels', 'screen-game', 'btn-continue', 'btn-continue-main', 'btn-continue-sub',
      'btn-open-levels', 'btn-reset-progress', 'cover-progress-label', 'cover-progress-bar', 'cover-next-label',
      'cover-star-total', 'btn-levels-back', 'levels-container', 'levels-progress-title', 'levels-completed',
      'levels-stars', 'levels-progress-bar', 'btn-back-levels', 'game-hud', 'hud-level-name', 'hud-time',
      'hud-steps', 'hud-stars', 'btn-restart-level', 'maze-biome-tag', 'maze-size-tag', 'maze-canvas',
      'frog-speech', 'win-modal', 'win-level-name', 'laugh-video', 'laugh-caption', 'win-stars', 'win-time',
      'win-steps', 'win-star-count', 'btn-next-level', 'btn-replay-level', 'btn-win-levels', 'reset-modal',
      'btn-reset-cancel', 'btn-reset-confirm', 'toast', 'settings-modal', 'btn-settings-close',
      'settings-key-help', 'btn-preset-wasd', 'btn-preset-arrows', 'btn-reset-keys', 'side-controls-text', 'first-level-tip', 'first-level-tip-main',
      'fail-modal', 'fail-level-name', 'fail-reason', 'btn-fail-retry', 'btn-fail-levels',
      'maze-mechanic-tag', 'hud-straw-chip', 'hud-straw', 'win-straw-note', 'win-straw',
      'btn-single-help', 'single-tutorial-modal', 'single-tutorial-keys', 'btn-single-tutorial-confirm',
      'btn-single-tutorial-close', 'btn-single-tutorial-back'
    ];
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      const camel = id.replace(/-([a-z])/g, function (_, c) { return c.toUpperCase(); });
      ui[camel] = document.getElementById(id);
    }
    ui.screens = Array.from(document.querySelectorAll('.screen'));
    ui.soundToggles = Array.from(document.querySelectorAll('.sound-toggle'));
    ui.mazeCtx = ui.mazeCanvas ? ui.mazeCanvas.getContext('2d') : null;
    ui.touchKeys = Array.from(document.querySelectorAll('.touch-key'));
    ui.openSettingsButtons = Array.from(document.querySelectorAll('.open-settings-btn'));
    ui.keybindButtons = Array.from(document.querySelectorAll('#settings-modal .keybind-btn'));
    ui.sideKeyEls = Array.from(document.querySelectorAll('.side-key-grid kbd[data-dir]'));
    ui.sideControlsText = document.getElementById('side-controls-text');
  }

  function updateSoundButtons() {
    if (!ui.soundToggles) return;
    ui.soundToggles.forEach(function (btn) {
      btn.classList.toggle('muted', !progress.soundOn);
      btn.setAttribute('aria-pressed', progress.soundOn ? 'true' : 'false');
      const label = btn.querySelector('.sound-label');
      if (label) label.textContent = btn.classList.contains('compact') ? '音效' : (progress.soundOn ? '音效：开' : '音效：关');
    });
  }

  function setSoundEnabled(value, announce) {
    progress.soundOn = !!value;
    audio.setEnabled(progress.soundOn);
    if (progress.soundOn) audio.ensure();
    if (ui.laughVideo && ui.winModal && !ui.winModal.hidden) ui.laughVideo.muted = !progress.soundOn;
    updateSoundButtons();
    saveProgress();
    if (announce) showToast(progress.soundOn ? '音效已开启' : '音效已关闭', 1400);
  }

  const DIR_LABELS = { up: '向上移动', left: '向左移动', down: '向下移动', right: '向右移动' };

  function updateControlLabels() {
    const controls = progress.controls || DEFAULT_CONTROLS;
    if (ui.coverKeys) {
      ui.coverKeys.innerHTML = CONTROL_DIRS.map(function (dir) { return '<kbd>' + keyLabel(controls[dir]) + '</kbd>'; }).join('');
    }
    if (ui.sideControlsText) ui.sideControlsText.textContent = controlsSummary(controls);
    if (ui.sideKeyEls) ui.sideKeyEls.forEach(function (el) { el.textContent = keyLabel(controls[el.dataset.dir]); });
    if (ui.touchKeys) {
      ui.touchKeys.forEach(function (btn) {
        const label = keyLabel(controls[btn.dataset.dir]);
        btn.textContent = label;
        btn.style.fontSize = label.length >= 4 ? '11px' : (label.length === 3 ? '12px' : (label.length === 2 ? '15px' : '19px'));
      });
    }
  }

  function resetSettingsHelp() {
    if (ui.settingsKeyHelp) ui.settingsKeyHelp.textContent = '点击方向键位后，直接按下你想使用的新按键；按 Escape 可取消。';
  }

  function updateKeybindUI() {
    if (!ui.keybindButtons) return;
    ui.keybindButtons.forEach(function (btn) {
      const dir = btn.dataset.dir;
      const listening = settingsState.capturingDir === dir;
      const label = keyLabel((progress.controls || DEFAULT_CONTROLS)[dir]);
      btn.classList.toggle('listening', listening);
      btn.textContent = listening ? '请按键…' : label;
      btn.setAttribute('aria-label', DIR_LABELS[dir] + '，当前按键 ' + label + '，点击后重新设置');
      btn.setAttribute('aria-pressed', listening ? 'true' : 'false');
    });
  }

  function cancelKeyCapture() {
    settingsState.capturingDir = null;
    updateKeybindUI();
    resetSettingsHelp();
  }

  function beginKeyCapture(dir) {
    if (!DIR_LABELS[dir]) return;
    settingsState.capturingDir = dir;
    updateKeybindUI();
    if (ui.settingsKeyHelp) ui.settingsKeyHelp.textContent = '请按下“' + DIR_LABELS[dir] + '”的新按键；按 Escape 取消。';
  }

  function handleSettingsCapture(event) {
    if (!settingsState.open) return;
    if (settingsState.capturingDir) {
      event.preventDefault();
      event.stopImmediatePropagation();
      const dir = settingsState.capturingDir;
      if (event.code === 'Escape') { cancelKeyCapture(); return; }
      if (event.ctrlKey || event.metaKey || event.altKey || !isBindableKeyCode(event.code)) {
        if (ui.settingsKeyHelp) ui.settingsKeyHelp.textContent = '这个按键不能用于移动，请换一个普通按键；按 Escape 取消。';
        return;
      }
      const result = rebindControl(progress.controls, dir, event.code);
      if (!result.ok) return;
      saveProgress();
      cancelKeyCapture();
      updateControlLabels();
      if (result.swapped) {
        const message = keyLabel(event.code) + ' 已设为' + DIR_LABELS[dir] + '，原按键与' + DIR_LABELS[result.swapped] + '交换';
        if (ui.settingsKeyHelp) ui.settingsKeyHelp.textContent = message + '。';
        showToast(message, 2000);
      } else {
        const message = DIR_LABELS[dir] + ' 已改为 ' + keyLabel(event.code);
        if (ui.settingsKeyHelp) ui.settingsKeyHelp.textContent = message + '，可以继续设置其他方向。';
        showToast(message, 1500);
      }
      return;
    }
    if (event.code === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      closeSettingsModal();
    }
  }

  function openSettingsModal() {
    if (!ui.settingsModal) return;
    hideFirstLevelTip();
    cancelKeyCapture();
    settingsState.open = true;
    clearHeldDirections();
    updateControlLabels();
    updateKeybindUI();
    updateSoundButtons();
    resetSettingsHelp();
    ui.settingsModal.hidden = false;
    setTimeout(function () {
      if (ui.btnSettingsClose && typeof ui.btnSettingsClose.focus === 'function') ui.btnSettingsClose.focus({ preventScroll: true });
    }, 60);
  }

  function closeSettingsModal() {
    cancelKeyCapture();
    settingsState.open = false;
    if (ui.settingsModal) ui.settingsModal.hidden = true;
    clearHeldDirections();
    updateControlLabels();
  }

  function applyControlPreset(kind) {
    progress.controls = kind === 'arrows'
      ? { up: 'ArrowUp', left: 'ArrowLeft', down: 'ArrowDown', right: 'ArrowRight' }
      : defaultControls();
    saveProgress();
    cancelKeyCapture();
    updateControlLabels();
    if (ui.settingsKeyHelp) ui.settingsKeyHelp.textContent = kind === 'arrows' ? '已切换为方向键布局：↑ / ← / ↓ / →。' : '已恢复默认布局：W / A / S / D。';
    showToast(kind === 'arrows' ? '已切换为方向键布局' : '已恢复 WASD 默认按键', 1500);
  }

  function firstLevelTipMainText() {
    const controls = progress.controls || DEFAULT_CONTROLS;
    const isDefault = CONTROL_DIRS.every(function (dir) { return controls[dir] === DEFAULT_CONTROLS[dir]; });
    return isDefault ? 'WASD 迷宫内移动' : (controlsSummary(controls) + ' 迷宫内移动');
  }

  function hideFirstLevelTip() {
    clearTimeout(firstLevelTipTimer);
    firstLevelTipTimer = 0;
    if (ui.firstLevelTip) ui.firstLevelTip.classList.remove('show');
  }

  function showFirstLevelTip(duration) {
    if (!ui.firstLevelTip) return;
    clearTimeout(firstLevelTipTimer);
    if (ui.firstLevelTipMain) ui.firstLevelTipMain.textContent = firstLevelTipMainText();
    ui.firstLevelTip.classList.add('show');
    firstLevelTipTimer = setTimeout(function () {
      if (ui.firstLevelTip) ui.firstLevelTip.classList.remove('show');
      firstLevelTipTimer = 0;
    }, duration || 3000);
  }

  function showToast(message, duration) {
    if (!ui.toast) return;
    clearTimeout(toastTimer);
    ui.toast.textContent = message;
    ui.toast.classList.add('show');
    toastTimer = setTimeout(function () { ui.toast.classList.remove('show'); }, duration || 2200);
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

  function miniMazeHTML(level, biome) {
    const pattern = [0,1,1,1,0, 0,0,0,1,0, 1,1,0,1,1, 1,0,0,0,0, 1,1,1,1,0];
    const shift = (level * 3) % 5;
    let cells = '';
    for (let i = 0; i < 25; i++) {
      const open = pattern[(i + shift) % 25] === 1;
      cells += '<i class="' + (open ? 'open' : '') + '"></i>';
    }
    return '<span class="mini-maze" style="--mini-wall:' + biome.miniWall + ';--mini-path:' + biome.miniPath + '">' + cells + '</span>';
  }

  function updateCoverUI() {
    const done = completedCount(progress);
    const stars = getTotalStars(progress);
    const next = getContinueLevel(progress);
    const allDone = getAllCompleted(progress);
    if (ui.coverProgressLabel) ui.coverProgressLabel.textContent = '已通过 ' + done + ' / ' + TOTAL_LEVELS + ' 关';
    if (ui.coverProgressBar) ui.coverProgressBar.style.width = ((done / TOTAL_LEVELS) * 100).toFixed(1) + '%';
    if (ui.coverNextLabel) ui.coverNextLabel.textContent = '关卡' + next;
    if (ui.coverStarTotal) ui.coverStarTotal.textContent = String(stars);
    if (ui.btnContinue) ui.btnContinue.dataset.level = String(next);
    if (ui.btnContinueMain) ui.btnContinueMain.textContent = allDone ? '百关通关！' : (done > 0 ? '继续冒险' : '开始冒险');
    if (ui.btnContinueSub) ui.btnContinueSub.textContent = allDone ? '重温最终关 · 关卡100' : (done > 0 ? '从关卡' + next + '继续' : '从关卡1开始');
    updateControlLabels();
    updateSoundButtons();
  }

  function updateLevelsHeader() {
    const done = completedCount(progress);
    const stars = getTotalStars(progress);
    const next = getContinueLevel(progress);
    const allDone = getAllCompleted(progress);
    if (ui.levelsProgressTitle) ui.levelsProgressTitle.textContent = allDone ? '全部 100 关已通过！' : '当前进度：关卡' + next;
    if (ui.levelsCompleted) ui.levelsCompleted.textContent = done + ' / ' + TOTAL_LEVELS;
    if (ui.levelsStars) ui.levelsStars.textContent = stars + ' / ' + (TOTAL_LEVELS * 3);
    if (ui.levelsProgressBar) ui.levelsProgressBar.style.width = ((done / TOTAL_LEVELS) * 100).toFixed(1) + '%';
  }

  function renderLevelGrid() {
    if (!ui.levelsContainer) return;
    const next = getContinueLevel(progress);
    let html = '';
    for (let chapter = 0; chapter < BIOMES.length; chapter++) {
      const biome = BIOMES[chapter];
      const start = chapter * 20 + 1;
      const end = start + 19;
      let cards = '';
      for (let n = start; n <= end; n++) {
        const unlocked = isUnlocked(progress, n);
        const record = progress.completed[String(n)];
        const done = !!record;
        const isCurrent = unlocked && !done && n === next;
        const size = getLevelSize(n);
        const cannonCount = getCannonCount(n);
        const difficulty = getDifficultyRating(n);
        const classes = ['level-card', 'biome-' + biome.id];
        if (done) classes.push('completed');
        if (isCurrent) classes.push('current');
        if (!unlocked) classes.push('locked');
        const status = !unlocked ? '未解锁' : (done ? '已通过' : (isCurrent ? '当前关卡' : '可挑战'));
        const stars = [0, 1, 2].map(function (i) { return pixelStarHTML(done && i < record.stars); }).join('');
        const art = !unlocked
          ? '<span class="lock-large">' + lockSVG() + '<span>通过关卡' + (n - 1) + '解锁</span></span>'
          : miniMazeHTML(n, biome);
        const aria = '关卡' + n + '，' + status + '，难度' + difficulty + '，共10级' + (done ? '，获得' + record.stars + '颗星' : '');
        cards += '<button type="button" class="' + classes.join(' ') + '" data-level="' + n + '"' +
          (unlocked ? '' : ' disabled') + ' aria-label="' + aria + '">' +
          '<span class="level-card-top"><span class="level-number">关卡' + n + '</span>' +
          (unlocked ? '<span class="level-biome-dot" style="--dot:' + biome.dot + '"></span>' : lockSVG()) + '</span>' +
          '<span class="level-card-art">' + art + '</span>' +
          '<span class="level-stars-row">' + stars + '</span>' +
          '<span class="level-card-meta"><span>' + size + ' × ' + size + (cannonCount ? ' · <b class="level-cannon-count">炮' + cannonCount + '</b>' : '') + ' · <b class="level-difficulty">难度' + difficulty + '</b></span><span class="level-status">' + status + '</span></span>' +
          '</button>';
      }
      html += '<section class="chapter-block" aria-label="关卡 ' + start + ' 到 ' + end + '">' +
        '<div class="chapter-head"><div class="chapter-title-wrap">' +
        '<span class="chapter-swatch" style="--swatch:' + biome.swatch + '"></span>' +
        '<h3>关卡 ' + start + '–' + end + '</h3><span class="chapter-biome">' + biome.label + '</span></div>' +
        '<span class="chapter-range">' + doneCountForChapter(start, end) + ' / 20 已通过</span></div>' +
        '<div class="levels-grid">' + cards + '</div></section>';
    }
    ui.levelsContainer.innerHTML = html;
    updateLevelsHeader();
  }

  function doneCountForChapter(start, end) {
    let count = 0;
    for (let n = start; n <= end; n++) if (progress.completed[String(n)]) count++;
    return count;
  }

  function showScreen(name) {
    currentScreen = name;
    ui.screens.forEach(function (screen) {
      screen.classList.toggle('active', screen.dataset.screen === name);
    });
    if (name === 'cover') updateCoverUI();
    if (name === 'levels') renderLevelGrid();
    if (name === 'game') requestAnimationFrame(fitMazeCanvas);
    if (ui.screens) {
      const active = ui.screens.find(function (s) { return s.dataset.screen === name; });
      if (active) active.scrollTop = 0;
    }
  }

  // ================= Maze gameplay state =================
  const DIR_DELTA = {
    up: { x: 0, y: -1 },
    down: { x: 0, y: 1 },
    left: { x: -1, y: 0 },
    right: { x: 1, y: 0 }
  };

  let lastHudQuarter = -1;

  function setFrogSpeech(text, duration) {
    if (!ui.frogSpeech || !game) return;
    game.speechText = text;
    game.speechUntil = performance.now() + (duration || 1100);
    ui.frogSpeech.textContent = text;
    ui.frogSpeech.classList.add('show');
  }

  function fitMazeCanvas() {
    if (!currentLevelData || !ui.mazeCanvas) return;
    const logical = currentLevelData.size * TILE;
    ui.mazeCanvas.width = logical;
    ui.mazeCanvas.height = logical;
    const vw = Math.max(320, global.innerWidth || 1280);
    const vh = Math.max(480, global.innerHeight || 800);
    // 单人大地图：说明卡移到地图下方，不再从左右两侧挤压画布。
    const maxW = vw <= 760 ? Math.max(270, vw - 34) : Math.max(420, Math.min(1120, vw - 48));
    const hudHeight = ui.gameHud ? ui.gameHud.offsetHeight : 78;
    const touchHeight = vw <= 760 ? 126 : 12;
    const maxH = Math.max(300, vh - hudHeight - touchHeight);
    const maxDisplay = Math.min(maxW, maxH, 1120);
    let scale = Math.floor((maxDisplay / logical) * 8) / 8;
    scale = Math.max(0.625, Math.min(10, scale));
    let display = Math.round(logical * scale);
    if (display > maxDisplay) display = Math.max(220, Math.floor(maxDisplay));
    ui.mazeCanvas.style.width = display + 'px';
    ui.mazeCanvas.style.height = display + 'px';
    ui.mazeCtx = ui.mazeCanvas.getContext('2d');
    ui.mazeCtx.imageSmoothingEnabled = false;
  }

  function updateHudStars() {
    if (!ui.hudStars || !game) return;
    ui.hudStars.innerHTML = game.stars.map(function (got, i) {
      return pixelStarHTML(got, i === 2 ? 'goal' : '');
    }).join('');
  }

  function updateHudStraw() {
    if (!ui.hudStrawChip || !game) return;
    const total = game.treasures ? game.treasures.length : 0;
    ui.hudStrawChip.hidden = total === 0;
    if (ui.hudStraw) ui.hudStraw.textContent = game.strawCollected + ' / ' + total;
  }

  function levelMechanicLabel(level, data) {
    if (level === 5) return '机关鸡';
    if (level === 6) return '草垛机关';
    if (level === 7) return '炮口预警 · 双向炮';
    if (level === 8) return '隐藏金稻草';
    if (level === 9) return '传送蘑菇';
    const parts = [];
    if (level >= 10 && level % 10 === 0) parts.push('小Boss');
    if (data.cannons && data.cannons.length) parts.push(data.cannons.some(function (c) { return c.double; }) ? '双向炮阵' : '定点大炮');
    if (data.chickens && data.chickens.length) parts.push('机关鸡×' + data.chickens.length);
    if (data.gate) parts.push('草垛机关');
    if (data.teleports && data.teleports.length) parts.push('传送蘑菇');
    if (data.treasures && data.treasures.length) parts.push('金稻草');
    return parts.join(' · ');
  }

  function updateHudTime() {
    if (!ui.hudTime || !game) return;
    ui.hudTime.textContent = formatTime(game.elapsed);
  }

  function updateHudSteps() {
    if (ui.hudSteps && game) ui.hudSteps.textContent = String(game.steps);
  }

  function startLevelNow(levelNumber, options) {
    const n = Math.floor(Number(levelNumber));
    if (!isUnlocked(progress, n)) {
      showToast(n > 1 ? '请先通过关卡' + (n - 1) + '才能解锁' : '关卡不存在');
      return false;
    }
    const forceFirstTip = !!(options && options.forceFirstTip);
    const showNewPlayerTip = n === 1 && (forceFirstTip || !progress.tutorialSeen);
    if (showNewPlayerTip) {
      progress.tutorialSeen = true;
      saveProgress();
    }
    closeWinModal();
    closeFailModal();
    closeResetModal();
    currentLevelNumber = n;
    currentLevelData = generateLevel(n);
    game = {
      level: n,
      data: currentLevelData,
      player: { x: currentLevelData.start.x, y: currentLevelData.start.y },
      from: { x: currentLevelData.start.x, y: currentLevelData.start.y },
      to: { x: currentLevelData.start.x, y: currentLevelData.start.y },
      renderX: currentLevelData.start.x,
      renderY: currentLevelData.start.y,
      moving: false,
      moveT: 0,
      moveDur: MOVE_MS / 1000,
      held: new Set(),
      virtualHeld: new Set(),
      dirStack: [],
      bufferDir: null,
      bufferUntil: 0,
      blockedDir: null,
      lastDir: 'down',
      steps: 0,
      elapsed: 0,
      timerRunning: false,
      stars: [false, false, false],
      won: false,
      failed: false,
      clock: 0,
      cannons: currentLevelData.cannons.map(function (c) {
        return { x: c.x, y: c.y, dx: c.dx, dy: c.dy, double: !!c.double, intervalMs: c.intervalMs, nextShot: c.offset };
      }),
      bullets: [],
      chickens: currentLevelData.chickens.map(function (ch) {
        return {
          x: ch.x, y: ch.y,
          intervalMs: ch.intervalMs, warnMs: ch.warnMs, peckMs: ch.peckMs,
          phase: ch.phase || 0, cycleState: 'safe'
        };
      }),
      haybales: currentLevelData.haybale ? [{
        x: currentLevelData.haybale.x, y: currentLevelData.haybale.y,
        rx: currentLevelData.haybale.x, ry: currentLevelData.haybale.y,
        pushing: false, from: null, to: null
      }] : [],
      plate: currentLevelData.plate ? { x: currentLevelData.plate.x, y: currentLevelData.plate.y, pressed: false } : null,
      gate: currentLevelData.gate ? { x: currentLevelData.gate.x, y: currentLevelData.gate.y, horizontal: currentLevelData.gate.horizontal } : null,
      gateOpen: !currentLevelData.gate,
      teleports: (currentLevelData.teleports || []).map(function (t) { return { x: t.x, y: t.y, tx: t.tx, ty: t.ty }; }),
      teleportLock: false,
      teleportFx: null,
      treasures: (currentLevelData.treasures || []).map(function (t) { return { x: t.x, y: t.y, collected: false }; }),
      strawCollected: 0,
      pushingBale: null,
      happyUntil: 0,
      failCause: '',
      gateHintUntil: 0,
      hazardsFrozen: false,
      bumpT: 0,
      bumpDir: { x: 0, y: 0 },
      speechText: '',
      speechUntil: 0
    };
    lastHudQuarter = -1;
    const biome = BIOMES[currentLevelData.biomeIndex];
    ui.hudLevelName.textContent = '关卡' + n;
    ui.hudSteps.textContent = '0';
    ui.hudTime.textContent = '00:00';
    ui.mazeBiomeTag.textContent = biome.label;
    ui.mazeBiomeTag.style.setProperty('--biome-bg', biome.chapterBg);
    ui.mazeSizeTag.textContent = currentLevelData.size + ' × ' + currentLevelData.size;
    if (ui.mazeMechanicTag) {
      const mech = levelMechanicLabel(n, currentLevelData);
      ui.mazeMechanicTag.textContent = mech;
      ui.mazeMechanicTag.hidden = !mech;
    }
    updateHudStars();
    updateHudStraw();
    showScreen('game');
    fitMazeCanvas();
    audio.ensure();
    audio.playStart();
    const introSpeech = { 5: '等机关鸡啄完再通过！', 6: '把草垛推上机关板！', 7: '小心双向炮的交叉火力！', 8: '找找隐藏金稻草！', 9: '试试传送蘑菇！', 10: '先推草垛开栅栏，等机关鸡啄完再走！' };
    const introText = introSpeech[n] || (n >= 10 && n % 10 === 0 ? '小Boss关：炮阵和机关鸡联动！' : (n === 1 ? '出发咯！' : '继续前进！'));
    const introDuration = n === 10 ? 2600 : (introSpeech[n] || (n >= 10 && n % 10 === 0) ? 1750 : 1250);
    setFrogSpeech(introText, introDuration);
    if (showNewPlayerTip) showFirstLevelTip(3000); else hideFirstLevelTip();
    lastFrameTime = 0;
    return true;
  }

  let pendingSingleTutorialLevel = null;

  function openSingleTutorialModal(review) {
    if (!ui.singleTutorialModal) return;
    const target = review ? null : pendingSingleTutorialLevel;
    if (ui.singleTutorialKeys) ui.singleTutorialKeys.textContent = controlsSummary(progress.controls);
    if (ui.btnSingleTutorialConfirm) {
      ui.btnSingleTutorialConfirm.textContent = target ? '学会了，开始关卡' + target : '知道了，继续游戏';
    }
    ui.singleTutorialModal.hidden = false;
    audio.ensure();
    setTimeout(function () {
      if (ui.btnSingleTutorialConfirm) ui.btnSingleTutorialConfirm.focus({ preventScroll: true });
    }, 80);
  }

  function closeSingleTutorialModal() {
    if (ui.singleTutorialModal) ui.singleTutorialModal.hidden = true;
    pendingSingleTutorialLevel = null;
  }

  function confirmSingleTutorial() {
    const target = pendingSingleTutorialLevel;
    progress.tutorialSeen = true;
    saveProgress();
    if (ui.singleTutorialModal) ui.singleTutorialModal.hidden = true;
    pendingSingleTutorialLevel = null;
    if (target) startLevelNow(target, { forceFirstTip: target === 1 });
  }

  // Every first single-player start goes through the tutorial first.
  function startLevel(levelNumber, options) {
    const n = Math.floor(Number(levelNumber));
    if (!isUnlocked(progress, n)) {
      showToast(n > 1 ? '请先通过关卡' + (n - 1) + '才能解锁' : '关卡不存在');
      return false;
    }
    if (!progress.tutorialSeen && !(options && options.skipTutorial)) {
      pendingSingleTutorialLevel = n;
      openSingleTutorialModal(false);
      return true;
    }
    return startLevelNow(n, options || {});
  }

  function pushDirection(dir, source) {
    if (!game || game.won || game.failed || !DIR_DELTA[dir]) return;
    const targetSet = source === 'touch' ? game.virtualHeld : game.held;
    if (!targetSet.has(dir)) {
      targetSet.add(dir);
      game.dirStack = game.dirStack.filter(function (item) { return item !== dir; });
      game.dirStack.push(dir);
    }
    game.blockedDir = null;
    game.bufferDir = dir;
    game.bufferUntil = performance.now() + 220;
    audio.ensure();
    if (!game.timerRunning) game.timerRunning = true;
  }

  function releaseDirection(dir, source) {
    if (!game) return;
    const targetSet = source === 'touch' ? game.virtualHeld : game.held;
    targetSet.delete(dir);
    if (!game.held.has(dir) && !game.virtualHeld.has(dir)) {
      game.dirStack = game.dirStack.filter(function (item) { return item !== dir; });
      if (game.blockedDir === dir) game.blockedDir = null;
      if (game.bufferDir === dir) game.bufferDir = null;
    }
  }

  function activeDirection(now) {
    if (!game) return null;
    if (game.bufferDir && now <= game.bufferUntil && game.bufferDir !== game.blockedDir) return game.bufferDir;
    for (let i = game.dirStack.length - 1; i >= 0; i--) {
      const dir = game.dirStack[i];
      if (!game.held.has(dir) && !game.virtualHeld.has(dir)) continue;
      if (dir === game.blockedDir) continue;
      return dir;
    }
    return null;
  }

  function tryStartMove(dir) {
    if (!game || !dir || game.moving || game.won || game.failed) return false;
    if (dir === game.blockedDir) return false;
    const delta = DIR_DELTA[dir];
    const tx = game.player.x + delta.x;
    const ty = game.player.y + delta.y;
    const min = 1;
    const max = game.data.size - 2;
    const bump = function () {
      game.blockedDir = dir;
      game.bufferDir = null;
      game.bumpT = 0.16;
      game.bumpDir = delta;
      audio.playBump();
    };
    if (!isWalkable(game.data.grid, tx, ty, min, max)) {
      bump();
      return false;
    }
    if (game.gate && !game.gateOpen && tx === game.gate.x && ty === game.gate.y) {
      bump();
      const nowMs = performance.now();
      if (!game.gateHintUntil || nowMs > game.gateHintUntil) {
        setFrogSpeech('栅栏锁住了！把草垛推上机关', 1900);
        game.gateHintUntil = nowMs + 2200;
      }
      return false;
    }
    const bale = game.haybales.find(function (b) { return b.x === tx && b.y === ty; });
    if (bale) {
      const bx = tx + delta.x;
      const by = ty + delta.y;
      const beyondGate = game.gate && !game.gateOpen && bx === game.gate.x && by === game.gate.y;
      const beyondBale = game.haybales.some(function (b) { return b.x === bx && b.y === by; });
      if (!isWalkable(game.data.grid, bx, by, min, max) || beyondGate || beyondBale) {
        bump();
        setFrogSpeech('草垛推不动…', 900);
        return false;
      }
      game.from = { x: game.player.x, y: game.player.y };
      game.to = { x: tx, y: ty };
      game.moveDur = 0.205;
      bale.from = { x: bale.x, y: bale.y };
      bale.to = { x: bx, y: by };
      bale.pushing = true;
      bale.x = bx;
      bale.y = by;
      game.pushingBale = bale;
      game.moving = true;
      game.moveT = 0;
      game.lastDir = dir;
      game.bufferDir = null;
      audio.playPush();
      return true;
    }
    game.moveDur = MOVE_MS / 1000;
    game.from = { x: game.player.x, y: game.player.y };
    game.to = { x: tx, y: ty };
    game.moving = true;
    game.moveT = 0;
    game.lastDir = dir;
    game.bufferDir = null;
    audio.playStep();
    return true;
  }

  function finishMove() {
    if (!game) return;
    game.player = { x: game.to.x, y: game.to.y };
    game.renderX = game.player.x;
    game.renderY = game.player.y;
    game.moving = false;
    game.moveT = 0;
    game.moveDur = MOVE_MS / 1000;
    game.steps++;
    updateHudSteps();

    if (game.pushingBale) {
      const b = game.pushingBale;
      b.rx = b.x;
      b.ry = b.y;
      b.pushing = false;
      b.from = null;
      b.to = null;
      game.pushingBale = null;
      if (game.plate && !game.plate.pressed && b.x === game.plate.x && b.y === game.plate.y) {
        game.plate.pressed = true;
        if (game.gate) game.gateOpen = true;
        audio.playSwitch();
        setFrogSpeech('机关打开啦！', 1500);
      }
    }

    for (let i = 0; i < 2; i++) {
      if (game.stars[i]) continue;
      const cell = game.data.starCells[i];
      if (game.player.x === cell.x && game.player.y === cell.y) {
        game.stars[i] = true;
        game.happyUntil = performance.now() + 650;
        updateHudStars();
        audio.playCollect();
        setFrogSpeech(i === 0 ? '第一颗星，收好！' : '第二颗星，还差终点！', 1000);
      }
    }

    for (let i = 0; i < game.treasures.length; i++) {
      const tr = game.treasures[i];
      if (tr.collected || game.player.x !== tr.x || game.player.y !== tr.y) continue;
      tr.collected = true;
      game.strawCollected++;
      game.happyUntil = performance.now() + 700;
      updateHudStraw();
      audio.playCollect();
      setFrogSpeech('找到隐藏金稻草！', 1200);
    }

    if (game.teleports.length) {
      const pad = game.teleports.find(function (p) { return p.x === game.player.x && p.y === game.player.y; });
      if (game.teleportLock) {
        if (!pad) game.teleportLock = false;
      } else if (pad) {
        game.player = { x: pad.tx, y: pad.ty };
        game.from = { x: pad.tx, y: pad.ty };
        game.to = { x: pad.tx, y: pad.ty };
        game.renderX = pad.tx;
        game.renderY = pad.ty;
        game.teleportLock = true;
        game.teleportFx = { x: pad.tx, y: pad.ty, until: performance.now() + 420 };
        audio.playPortal();
        setFrogSpeech('蘑菇传送！', 1000);
        if (game.player.x === game.data.goal.x && game.player.y === game.data.goal.y) {
          triggerWin();
          return;
        }
      }
    }

    if (game.player.x === game.data.goal.x && game.player.y === game.data.goal.y) {
      triggerWin();
    }
  }

  function updateCannons(dt) {
    if (!game || game.won || game.failed) return;
    const size = game.data.size;
    for (let i = 0; i < game.cannons.length; i++) {
      const c = game.cannons[i];
      if (game.clock >= c.nextShot) {
        c.nextShot += c.intervalMs / 1000;
        if (c.nextShot <= game.clock) c.nextShot = game.clock + c.intervalMs / 1000;
        game.bullets.push({ x: c.x + 0.5, y: c.y + 0.5, dx: c.dx, dy: c.dy, ttl: 2.4, entered: false });
        if (c.double) {
          game.bullets.push({ x: c.x + 0.5, y: c.y + 0.5, dx: -c.dx, dy: -c.dy, ttl: 2.4, entered: false });
        }
        const dist = Math.hypot((c.x + 0.5) - (game.renderX + 0.5), (c.y + 0.5) - (game.renderY + 0.5));
        if (dist <= 6.5) audio.playCannon();
      }
    }
    const speed = 4.6;
    for (let i = game.bullets.length - 1; i >= 0; i--) {
      const b = game.bullets[i];
      b.ttl -= dt;
      if (b.ttl <= 0) { game.bullets.splice(i, 1); continue; }
      const steps = Math.max(1, Math.ceil((speed * dt) / 0.18));
      const stepDist = (speed * dt) / steps;
      let dead = false;
      for (let s = 0; s < steps; s++) {
        b.x += b.dx * stepDist;
        b.y += b.dy * stepDist;
        const cellX = Math.floor(b.x);
        const cellY = Math.floor(b.y);
        const inside = cellX >= 1 && cellX <= size - 2 && cellY >= 1 && cellY <= size - 2;
        if (!b.entered) {
          if (inside && game.data.grid[cellY][cellX] === 0) b.entered = true;
          else continue;
        } else if (!inside || !isWalkable(game.data.grid, cellX, cellY, 1, size - 2)) {
          dead = true;
          break;
        }
        if (game.gate && !game.gateOpen && cellX === game.gate.x && cellY === game.gate.y) {
          dead = true;
          break;
        }
        const baleIndex = game.haybales.findIndex(function (h) { return h.x === cellX && h.y === cellY; });
        if (baleIndex >= 0) {
          game.haybales.splice(baleIndex, 1);
          dead = true;
          audio.playBump();
          setFrogSpeech('草垛挡住了炮弹！', 1000);
          break;
        }
        const dx = b.x - (game.renderX + 0.5);
        const dy = b.y - (game.renderY + 0.5);
        if (dx * dx + dy * dy <= 0.42 * 0.42) {
          triggerFail('cannon');
          return;
        }
      }
      if (dead) game.bullets.splice(i, 1);
    }
  }

  function updateChickens(dt) {
    if (!game || game.won || game.failed) return;
    for (let i = 0; i < game.chickens.length; i++) {
      const ch = game.chickens[i];
      const cycle = getChickenCycle(ch, game.clock);
      ch.cycleState = cycle.state;
      // Use the actual rendered centre, not Math.round() of a moving cell.
      // This gives the player a clean exit once 奶娃 is visibly outside the tile.
      const dx = Math.abs(game.renderX - ch.x);
      const dy = Math.abs(game.renderY - ch.y);
      if (cycle.state === 'peck' && dx <= 0.34 && dy <= 0.34) {
        triggerFail('chicken');
        return;
      }
    }
  }

  function triggerFail(cause) {
    if (!game || game.won || game.failed) return;
    game.failed = true;
    game.failCause = cause || 'cannon';
    game.timerRunning = false;
    game.moving = false;
    game.bullets.length = 0;
    clearHeldDirections();
    hideFirstLevelTip();
    audio.playHit();
    openFailModal();
  }

  function openFailModal() {
    if (!ui.failModal) return;
    if (ui.failLevelName) ui.failLevelName.textContent = '关卡' + currentLevelNumber;
    if (ui.failReason) {
      const cause = game ? game.failCause : '';
      ui.failReason.textContent = cause === 'chicken'
        ? '被机关鸡啄到了！等它啄完再通过，重新开始吧。'
        : '被大炮的子弹击中了！重新开始吧。';
    }
    if (ui.laughVideo) {
      try { ui.laughVideo.pause(); } catch (err) {}
    }
    ui.failModal.hidden = false;
    setTimeout(function () {
      if (ui.btnFailRetry) ui.btnFailRetry.focus({ preventScroll: true });
    }, 80);
  }

  function closeFailModal() {
    if (ui.failModal) ui.failModal.hidden = true;
  }

  function updateGame(now, dt) {
    if (!game) return;
    if (settingsState.open || (ui.singleTutorialModal && !ui.singleTutorialModal.hidden)) {
      if (ui.frogSpeech) ui.frogSpeech.classList.remove('show');
      return;
    }
    if (!game.won && !game.failed) game.clock += dt;
    if (!game.won && !game.failed && game.timerRunning) {
      game.elapsed += dt * 1000;
      const quarter = Math.floor(game.elapsed / 250);
      if (quarter !== lastHudQuarter) {
        lastHudQuarter = quarter;
        updateHudTime();
      }
    }
    if (game.bumpT > 0) game.bumpT = Math.max(0, game.bumpT - dt);

    if (!game.won && !game.failed) {
      if (game.moving) {
        game.moveT += dt;
        const p = clamp(game.moveT / game.moveDur, 0, 1);
        const eased = p * p * (3 - 2 * p);
        game.renderX = game.from.x + (game.to.x - game.from.x) * eased;
        game.renderY = game.from.y + (game.to.y - game.from.y) * eased;
        if (game.pushingBale && game.pushingBale.pushing) {
          const b = game.pushingBale;
          b.rx = b.from.x + (b.to.x - b.from.x) * eased;
          b.ry = b.from.y + (b.to.y - b.from.y) * eased;
        }
        if (p >= 1) finishMove();
      }
      if (!game.moving && !game.won && !game.failed) {
        const dir = activeDirection(now);
        if (dir) tryStartMove(dir);
      }
      if (!game.won && !game.failed && !game.hazardsFrozen) updateCannons(dt);
      if (!game.won && !game.failed && !game.hazardsFrozen) updateChickens(dt);
    }

    if (ui.frogSpeech) {
      const visible = !game.won && !game.failed && now < game.speechUntil;
      ui.frogSpeech.classList.toggle('show', visible);
    }
  }

  function triggerWin() {
    if (!game || game.won) return;
    game.won = true;
    game.timerRunning = false;
    game.moving = false;
    game.renderX = game.data.goal.x;
    game.renderY = game.data.goal.y;
    game.stars[2] = true;
    updateHudStars();
    updateHudTime();
    const starsEarned = game.stars.filter(Boolean).length;
    progress = recordCompletion(progress, currentLevelNumber, starsEarned, Math.round(game.elapsed), game.steps);
    saveProgress();
    updateCoverUI();
    updateLevelsHeader();
    openWinModal(starsEarned);
  }

  function openWinModal(starsEarned) {
    closeFailModal();
    hideFirstLevelTip();
    ui.winLevelName.textContent = '关卡' + currentLevelNumber;
    ui.laughCaption.textContent = starsEarned >= 3
      ? '哈哈哈哈！三星通关，笑到肚子疼！'
      : (starsEarned === 2 ? '哈哈哈！过关啦，还差一颗星！' : '哈哈！终于找到终点啦！');
    ui.winStars.innerHTML = [0, 1, 2].map(function (i) {
      return pixelStarHTML(!!game.stars[i], 'big');
    }).join('');
    ui.winTime.textContent = formatTime(game.elapsed);
    ui.winSteps.textContent = String(game.steps);
    ui.winStarCount.textContent = starsEarned + ' / 3';
    if (ui.winStrawNote) {
      const totalStraw = game.treasures.length;
      ui.winStrawNote.hidden = totalStraw === 0;
      if (totalStraw) {
        ui.winStraw.textContent = game.strawCollected + ' / ' + totalStraw + (game.strawCollected === totalStraw ? '（全部找到！）' : '（还有隐藏金稻草没找到）');
      }
    }
    if (currentLevelNumber < TOTAL_LEVELS) {
      ui.btnNextLevel.disabled = false;
      ui.btnNextLevel.textContent = '下一关 · 关卡' + (currentLevelNumber + 1);
    } else {
      ui.btnNextLevel.disabled = true;
      ui.btnNextLevel.textContent = '百关全部通关！';
    }
    ui.winModal.hidden = false;
    laughState.active = true;
    laughState.startedAt = performance.now();
    playNaiwaLaughVideo();
    setTimeout(function () {
      const focusTarget = ui.btnNextLevel.disabled ? ui.btnReplayLevel : ui.btnNextLevel;
      if (focusTarget && typeof focusTarget.focus === 'function') focusTarget.focus({ preventScroll: true });
    }, 120);
  }

  function closeWinModal() {
    if (ui.winModal) ui.winModal.hidden = true;
    if (ui.laughVideo) {
      try { ui.laughVideo.pause(); ui.laughVideo.currentTime = 0; } catch (err) {}
    }
    laughState.active = false;
  }

  let pendingVideoUnlock = null;

  function playNaiwaLaughVideo() {
    const video = ui.laughVideo;
    if (!video) {
      audio.playLaugh();
      return;
    }
    try {
      if (pendingVideoUnlock) {
        document.removeEventListener('pointerdown', pendingVideoUnlock);
        document.removeEventListener('keydown', pendingVideoUnlock);
        pendingVideoUnlock = null;
      }
      video.pause();
      video.currentTime = 0;
      video.loop = true;
      video.volume = 0.96;
      video.muted = !progress.soundOn;
      const promise = video.play();
      if (promise && typeof promise.then === 'function') {
        promise.catch(function () {
          // Autoplay with sound may be blocked in rare browsers: start the clip muted,
          // then unmute/restart from the beginning on the next click or key press.
          video.muted = true;
          const mutedPlay = video.play();
          if (mutedPlay && typeof mutedPlay.catch === 'function') mutedPlay.catch(function () {});
          showToast('点击页面即可播放奶娃笑声', 2600);
          pendingVideoUnlock = function () {
            if (!ui.winModal || ui.winModal.hidden) return;
            video.muted = !progress.soundOn;
            video.currentTime = 0;
            const retry = video.play();
            if (retry && typeof retry.catch === 'function') retry.catch(function () { audio.playLaugh(); });
            document.removeEventListener('pointerdown', pendingVideoUnlock);
            document.removeEventListener('keydown', pendingVideoUnlock);
            pendingVideoUnlock = null;
          };
          document.addEventListener('pointerdown', pendingVideoUnlock, { once: true });
          document.addEventListener('keydown', pendingVideoUnlock, { once: true });
        });
      }
    } catch (err) {
      audio.playLaugh();
    }
  }

  function closeResetModal() {
    if (ui.resetModal) ui.resetModal.hidden = true;
  }

  function resetProgressConfirmed() {
    closeFailModal();
    const soundOn = progress.soundOn;
    const controls = Object.assign({}, progress.controls);
    progress = defaultProgress();
    progress.soundOn = soundOn;
    progress.controls = normalizeControls(controls);
    saveProgress();
    closeResetModal();
    renderLevelGrid();
    updateCoverUI();
    showScreen('cover');
    showToast('冒险进度已重置，只有关卡1开放', 2400);
  }

  // ================= Main loop, events and bootstrap =================
  function clearHeldDirections() {
    if (game) {
      if (game.held) game.held.clear();
      if (game.virtualHeld) game.virtualHeld.clear();
      game.dirStack = [];
      game.blockedDir = null;
      game.bufferDir = null;
    }
    if (ui.touchKeys) ui.touchKeys.forEach(function (btn) { btn.classList.remove('is-pressed'); });
  }

  function mainLoop(now) {
    if (!lastFrameTime) lastFrameTime = now;
    let dt = (now - lastFrameTime) / 1000;
    lastFrameTime = now;
    if (!Number.isFinite(dt) || dt < 0) dt = 0;
    dt = Math.min(dt, 0.05);

    if (currentScreen === 'game' && game && currentLevelData && ui.mazeCtx) {
      updateGame(now, dt);
      drawMazeScene(ui.mazeCtx, currentLevelData, game, now);
    }
    global.requestAnimationFrame(mainLoop);
  }

  function openLevelsScreen() {
    showScreen('levels');
    renderLevelGrid();
    const next = getContinueLevel(progress);
    if (next > 1) {
      requestAnimationFrame(function () {
        const target = ui.levelsContainer.querySelector('.level-card[data-level="' + next + '"]');
        if (target && typeof target.scrollIntoView === 'function') target.scrollIntoView({ block: 'center' });
      });
    }
  }

  function leaveGameToLevels() {
    hideFirstLevelTip();
    closeWinModal();
    closeFailModal();
    clearHeldDirections();
    game = null;
    currentLevelData = null;
    openLevelsScreen();
  }

  function bindEvents() {
    if (ui.btnContinue) {
      ui.btnContinue.addEventListener('click', function () {
        audio.ensure();
        startLevel(getContinueLevel(progress));
      });
    }
    if (ui.btnOpenLevels) {
      ui.btnOpenLevels.addEventListener('click', function () {
        audio.ensure();
        openLevelsScreen();
      });
    }
    if (ui.btnLevelsBack) {
      ui.btnLevelsBack.addEventListener('click', function () {
        showScreen('cover');
      });
    }
    if (ui.btnResetProgress) {
      ui.btnResetProgress.addEventListener('click', function () {
        ui.resetModal.hidden = false;
        if (ui.btnResetCancel) ui.btnResetCancel.focus({ preventScroll: true });
      });
    }
    if (ui.btnResetCancel) {
      ui.btnResetCancel.addEventListener('click', closeResetModal);
    }
    if (ui.btnResetConfirm) {
      ui.btnResetConfirm.addEventListener('click', resetProgressConfirmed);
    }
    if (ui.btnBackLevels) {
      ui.btnBackLevels.addEventListener('click', leaveGameToLevels);
    }
    if (ui.btnRestartLevel) {
      ui.btnRestartLevel.addEventListener('click', function () {
        if (!game) return;
        startLevel(currentLevelNumber);
      });
    }
    ui.soundToggles.forEach(function (btn) {
      btn.addEventListener('click', function () {
        setSoundEnabled(!progress.soundOn, true);
      });
    });
    if (ui.openSettingsButtons) {
      ui.openSettingsButtons.forEach(function (btn) {
        btn.addEventListener('click', openSettingsModal);
      });
    }
    if (ui.btnSettingsClose) ui.btnSettingsClose.addEventListener('click', closeSettingsModal);
    if (ui.btnSingleHelp) ui.btnSingleHelp.addEventListener('click', function () { openSingleTutorialModal(true); });
    if (ui.btnSingleTutorialConfirm) ui.btnSingleTutorialConfirm.addEventListener('click', confirmSingleTutorial);
    if (ui.btnSingleTutorialClose) ui.btnSingleTutorialClose.addEventListener('click', closeSingleTutorialModal);
    if (ui.btnSingleTutorialBack) ui.btnSingleTutorialBack.addEventListener('click', closeSingleTutorialModal);
    if (ui.singleTutorialModal) {
      const tutorialBackdrop = ui.singleTutorialModal.querySelector('.modal-backdrop');
      if (tutorialBackdrop) tutorialBackdrop.addEventListener('click', closeSingleTutorialModal);
    }
    if (ui.settingsModal) {
      const settingsBackdrop = ui.settingsModal.querySelector('.modal-backdrop');
      if (settingsBackdrop) settingsBackdrop.addEventListener('click', closeSettingsModal);
    }
    if (ui.keybindButtons) {
      ui.keybindButtons.forEach(function (btn) {
        btn.addEventListener('click', function () { beginKeyCapture(btn.dataset.dir); });
      });
    }
    if (ui.btnPresetWasd) ui.btnPresetWasd.addEventListener('click', function () { applyControlPreset('wasd'); });
    if (ui.btnPresetArrows) ui.btnPresetArrows.addEventListener('click', function () { applyControlPreset('arrows'); });
    if (ui.btnResetKeys) ui.btnResetKeys.addEventListener('click', function () { applyControlPreset('wasd'); });

    if (ui.levelsContainer) {
      ui.levelsContainer.addEventListener('click', function (event) {
        const card = event.target.closest('.level-card');
        if (!card || card.disabled) return;
        const n = Number(card.dataset.level);
        if (!isUnlocked(progress, n)) {
          showToast('请先通过关卡' + (n - 1) + '才能解锁');
          return;
        }
        audio.ensure();
        startLevel(n);
      });
    }
    if (ui.btnNextLevel) {
      ui.btnNextLevel.addEventListener('click', function () {
        if (currentLevelNumber >= TOTAL_LEVELS) return;
        const next = currentLevelNumber + 1;
        if (isUnlocked(progress, next)) {
          audio.ensure();
          startLevel(next);
        }
      });
    }
    if (ui.btnReplayLevel) {
      ui.btnReplayLevel.addEventListener('click', function () {
        audio.ensure();
        startLevel(currentLevelNumber);
      });
    }
    if (ui.btnWinLevels) {
      ui.btnWinLevels.addEventListener('click', leaveGameToLevels);
    }
    if (ui.btnFailRetry) {
      ui.btnFailRetry.addEventListener('click', function () {
        audio.ensure();
        closeFailModal();
        startLevel(currentLevelNumber);
      });
    }
    if (ui.btnFailLevels) {
      ui.btnFailLevels.addEventListener('click', function () {
        closeFailModal();
        leaveGameToLevels();
      });
    }

    global.addEventListener('keydown', handleSettingsCapture, true);

    global.addEventListener('keydown', function (event) {
      const dir = directionForCode(progress.controls, event.code);
      if (!dir) {
        if (event.code === 'Escape' && ui.resetModal && !ui.resetModal.hidden) closeResetModal();
        if (event.code === 'Escape' && ui.singleTutorialModal && !ui.singleTutorialModal.hidden) closeSingleTutorialModal();
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const activeModal = settingsState.open || (ui.singleTutorialModal && !ui.singleTutorialModal.hidden) || (ui.winModal && !ui.winModal.hidden) || (ui.failModal && !ui.failModal.hidden) || (ui.resetModal && !ui.resetModal.hidden);
      if (currentScreen !== 'game' || !game || activeModal) return;
      event.preventDefault();
      if (event.repeat) return;
      pushDirection(dir, 'key');
    }, { passive: false });

    global.addEventListener('keyup', function (event) {
      const dir = directionForCode(progress.controls, event.code);
      if (dir) releaseDirection(dir, 'key');
    });

    global.addEventListener('blur', clearHeldDirections);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) clearHeldDirections();
    });

    if (ui.touchKeys) {
      ui.touchKeys.forEach(function (btn) {
        const dir = btn.dataset.dir;
        const press = function (event) {
          event.preventDefault();
          if (!game || game.won || game.failed || currentScreen !== 'game' || settingsState.open || !ui.winModal.hidden || (ui.failModal && !ui.failModal.hidden)) return;
          btn.classList.add('is-pressed');
          if (btn.setPointerCapture && event.pointerId !== undefined) {
            try { btn.setPointerCapture(event.pointerId); } catch (err) {}
          }
          pushDirection(dir, 'touch');
        };
        const release = function (event) {
          if (event) event.preventDefault();
          btn.classList.remove('is-pressed');
          releaseDirection(dir, 'touch');
        };
        btn.addEventListener('pointerdown', press, { passive: false });
        btn.addEventListener('pointerup', release, { passive: false });
        btn.addEventListener('pointercancel', release, { passive: false });
        btn.addEventListener('lostpointercapture', function () { release(); });
        btn.addEventListener('contextmenu', function (event) { event.preventDefault(); });
      });
    }

    global.addEventListener('resize', function () {
      if (currentScreen === 'game') fitMazeCanvas();
    });
    global.addEventListener('orientationchange', function () {
      setTimeout(function () { if (currentScreen === 'game') fitMazeCanvas(); }, 160);
    });
    document.addEventListener('pointerdown', function () { audio.ensure(); }, { passive: true });
  }

  const runtime = {
    startLevel: startLevel,
    openTutorial: function () { openSingleTutorialModal(true); },
    showScreen: showScreen,
    openLevelsScreen: openLevelsScreen,
    openSettings: openSettingsModal,
    closeSettings: closeSettingsModal,
    fitMazeCanvas: fitMazeCanvas,
    getState: function () {
      return {
        screen: currentScreen,
        level: currentLevelNumber,
        progress: JSON.parse(JSON.stringify(progress)),
        modalOpen: !!(ui.winModal && !ui.winModal.hidden),
        failModalOpen: !!(ui.failModal && !ui.failModal.hidden),
        settingsOpen: settingsState.open,
        capturingDir: settingsState.capturingDir,
        controls: Object.assign({}, progress.controls),
        laughActive: laughState.active,
        game: game ? {
          level: game.level,
          size: game.data.size,
          player: { x: game.player.x, y: game.player.y },
          renderX: game.renderX,
          renderY: game.renderY,
          steps: game.steps,
          elapsed: game.elapsed,
          stars: game.stars.slice(),
          won: game.won,
          failed: game.failed,
          moving: game.moving,
          clock: Number(game.clock.toFixed(3)),
          cannonCount: game.cannons.length,
          cannons: game.cannons.map(function (c) {
            return { x: c.x, y: c.y, dx: c.dx, dy: c.dy, double: !!c.double, intervalMs: c.intervalMs, nextShot: Number(c.nextShot.toFixed(3)) };
          }),
          bullets: game.bullets.map(function (b) {
            return { x: Number(b.x.toFixed(2)), y: Number(b.y.toFixed(2)), dx: b.dx, dy: b.dy };
          }),
          chickens: game.chickens.map(function (ch) {
            const cycle = getChickenCycle(ch, game.clock);
            return {
              x: ch.x, y: ch.y, intervalMs: ch.intervalMs, warnMs: ch.warnMs, peckMs: ch.peckMs,
              phase: Number((ch.phase || 0).toFixed(3)), state: cycle.state, danger: cycle.state === 'peck'
            };
          }),
          haybales: game.haybales.map(function (b) {
            return { x: b.x, y: b.y, rx: Number(b.rx.toFixed(2)), ry: Number(b.ry.toFixed(2)), pushing: b.pushing };
          }),
          plate: game.plate ? { x: game.plate.x, y: game.plate.y, pressed: game.plate.pressed } : null,
          gate: game.gate ? { x: game.gate.x, y: game.gate.y, horizontal: game.gate.horizontal, open: game.gateOpen } : null,
          teleports: game.teleports.map(function (t) { return { x: t.x, y: t.y, tx: t.tx, ty: t.ty }; }),
          teleportLock: game.teleportLock,
          treasures: game.treasures.map(function (t) { return { x: t.x, y: t.y, collected: t.collected }; }),
          strawCollected: game.strawCollected,
          failCause: game.failCause,
          pathLength: game.data.pathLength
        } : null
      };
    },
    debugWin: function () {
      if (!game || game.won) return false;
      game.stars = [true, true, false];
      game.steps = Math.max(game.steps, game.data.pathLength - 1);
      game.elapsed = Math.max(game.elapsed, 12345);
      game.player = { x: game.data.goal.x, y: game.data.goal.y };
      game.renderX = game.player.x;
      game.renderY = game.player.y;
      triggerWin();
      return true;
    },
    debugSpawnBulletOnPlayer: function () {
      if (!game || game.won || game.failed) return false;
      game.bullets.push({ x: game.renderX + 0.5, y: game.renderY + 0.5, dx: 0, dy: 0, ttl: 1.0, entered: true });
      return true;
    },
    debugAdvanceCannonClock: function (seconds) {
      if (!game || game.won || game.failed) return false;
      game.clock += Math.max(0, Number(seconds) || 0);
      return true;
    },
    debugFreezeHazards: function (frozen) {
      if (!game) return false;
      game.hazardsFrozen = !!frozen;
      return true;
    },
    debugMoveChickenToPlayer: function () {
      if (!game || game.won || game.failed || !game.chickens.length) return false;
      const ch = game.chickens[0];
      ch.x = game.player.x;
      ch.y = game.player.y;
      const period = Math.max(0.9, (Number(ch.intervalMs) || 2400) / 1000);
      const peck = Math.min(clamp((Number(ch.peckMs) || 320) / 1000, 0.18, 0.48), period * 0.30);
      const target = period - peck * 0.5;
      let phase = (target - game.clock) % period;
      if (phase < 0) phase += period;
      ch.phase = phase;
      ch.cycleState = 'peck';
      return true;
    },
    debugTeleport: function (x, y) {
      if (!game || !isWalkable(game.data.grid, x, y, 1, game.data.size - 2)) return false;
      game.player = { x: x, y: y };
      game.from = { x: x, y: y };
      game.to = { x: x, y: y };
      game.renderX = x;
      game.renderY = y;
      game.moving = false;
      return true;
    },
    getAudioReady: function () { return audio.isCreated(); },
    getCharacterSpriteState: function () {
      return {
        loaded: !!(naiwaSprite && naiwaSprite.complete && naiwaSprite.naturalWidth > 0),
        width: naiwaSprite ? naiwaSprite.naturalWidth : 0,
        height: naiwaSprite ? naiwaSprite.naturalHeight : 0,
        src: naiwaSprite ? (naiwaSprite.currentSrc || naiwaSprite.src || '') : ''
      };
    },
    getLaughSrc: function () { return audio.getLaughSrc(); },
    getLaughVideoState: function () {
      const el = ui.laughVideo;
      return el ? {
        src: el.currentSrc || el.src || '', paused: el.paused, currentTime: el.currentTime,
        duration: el.duration, videoWidth: el.videoWidth, videoHeight: el.videoHeight,
        muted: el.muted, readyState: el.readyState, error: el.error ? el.error.code : 0
      } : null;
    }
  };

  const Core = {
    TILE: TILE,
    TOTAL_LEVELS: TOTAL_LEVELS,
    UNLOCK_ALL_FOR_PLAYTEST: UNLOCK_ALL_FOR_PLAYTEST,
    STORAGE_KEY: STORAGE_KEY,
    BIOMES: BIOMES,
    getLevelSize: getLevelSize,
    getCannonCount: getCannonCount,
    getCannonIntervalMs: getCannonIntervalMs,
    getChickenCount: getChickenCount,
    getChickenCycle: getChickenCycle,
    getTreasureCount: getTreasureCount,
    getDifficultyScore: getDifficultyScore,
    getDifficultyRating: getDifficultyRating,
    hasBalePuzzle: hasBalePuzzle,
    hasTeleport: hasTeleport,
    getBiomeIndex: getBiomeIndex,
    generateLevel: generateLevel,
    solvePath: solvePath,
    getReachableCount: getReachableCount,
    sanitizeProgress: sanitizeProgress,
    defaultProgress: defaultProgress,
    recordCompletion: recordCompletion,
    isUnlocked: isUnlocked,
    getContinueLevel: getContinueLevel,
    getTotalStars: getTotalStars,
    completedCount: completedCount,
    getAllCompleted: getAllCompleted,
    formatTime: formatTime,
    hash2: hash2,
    CONTROL_DIRS: CONTROL_DIRS,
    DEFAULT_CONTROLS: DEFAULT_CONTROLS,
    defaultControls: defaultControls,
    isBindableKeyCode: isBindableKeyCode,
    normalizeControls: normalizeControls,
    rebindControl: rebindControl,
    keyLabel: keyLabel,
    controlsSummary: controlsSummary,
    directionForCode: directionForCode,
    runtime: runtime
  };

  function bootstrap() {
    cacheElements();
    naiwaSprite = new Image();
    naiwaSprite.onerror = function () { naiwaSpriteFailed = true; };
    naiwaSprite.src = 'assets/naiwa_maze.png?v=20261216-naiwa30';
    progress = loadProgress();
    audio = createAudioEngine();
    audio.setEnabled(progress.soundOn);
    bindEvents();
    updateCoverUI();
    renderLevelGrid();
    showScreen('cover');
    global.requestAnimationFrame(mainLoop);
    document.documentElement.dataset.ready = '1';
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Core;
  }
  global.HeijingGame = Core;
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootstrap);
    else bootstrap();
  }
})(typeof window !== 'undefined' ? window : globalThis);
