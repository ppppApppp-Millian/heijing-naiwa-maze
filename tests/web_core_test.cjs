'use strict';
const assert = require('assert');
const Core = require('../web/game.js');

function oddReachableExpected(size) {
  const k = (size - 1) / 2;
  return k * k;
}

let lastSize = 0;
let lastDifficultyScore = 0;
let lastDifficultyRating = 0;
let generated = 0;
for (let level = 1; level <= Core.TOTAL_LEVELS; level++) {
  const data = Core.generateLevel(level);
  generated++;
  assert.strictEqual(data.level, level, 'level number');
  assert.strictEqual(data.size % 2, 1, 'maze size should be odd');
  assert(data.size >= 7 && data.size <= 31, 'size range');
  assert(data.size >= lastSize, 'difficulty size should not decrease');
  lastSize = data.size;
  const difficultyScore = Core.getDifficultyScore(level);
  const difficultyRating = Core.getDifficultyRating(level);
  assert(difficultyScore >= lastDifficultyScore, 'difficulty score should not decrease at level ' + level);
  assert(difficultyRating >= lastDifficultyRating, 'difficulty rating should not decrease at level ' + level);
  assert(difficultyRating >= 1 && difficultyRating <= 10, 'difficulty rating stays on a 1-10 scale');
  lastDifficultyScore = difficultyScore;
  lastDifficultyRating = difficultyRating;
  assert.strictEqual(data.biomeIndex, Math.floor((level - 1) / 20), 'biome chapter');
  assert.strictEqual(data.grid.length, data.size, 'grid rows');
  assert(data.grid.every(row => row.length === data.size), 'grid cols');
  assert.strictEqual(data.grid[0][data.entryCol], 0, 'top entrance open');
  assert.strictEqual(data.grid[data.size - 1][data.exitCol], 0, 'bottom exit open');
  assert.strictEqual(data.grid[1][data.entryCol], 0, 'start interior open');
  assert.strictEqual(data.grid[data.size - 2][data.exitCol], 0, 'goal interior open');
  assert.strictEqual(data.grid[data.start.y][data.start.x], 0, 'start walkable');
  assert.strictEqual(data.grid[data.goal.y][data.goal.x], 0, 'goal walkable');

  const expectedOddCells = oddReachableExpected(data.size);
  let oddCells = 0;
  for (let y = 1; y < data.size - 1; y += 2) {
    for (let x = 1; x < data.size - 1; x += 2) {
      if (data.grid[y][x] === 0) oddCells++;
    }
  }
  assert.strictEqual(oddCells, expectedOddCells, 'all maze cells carved at level ' + level);

  const reachable = Core.getReachableCount(data.grid, data.start, 1, data.size - 2);
  let innerWalkable = 0;
  for (let y = 1; y < data.size - 1; y++) for (let x = 1; x < data.size - 1; x++) if (data.grid[y][x] === 0) innerWalkable++;
  assert.strictEqual(reachable, innerWalkable, 'all inner walkable cells reachable at level ' + level);
  const solved = Core.solvePath(data.grid, data.start, data.goal, 1, data.size - 2);
  assert(reachable >= data.pathLength, 'all cells reachable');
  assert.strictEqual(solved.length, data.path.length, 'stored path is shortest valid path');
  assert.deepStrictEqual(solved[0], data.start, 'path begins at start');
  assert.deepStrictEqual(solved[solved.length - 1], data.goal, 'path ends at goal');
  for (let i = 1; i < solved.length; i++) {
    const dx = Math.abs(solved[i].x - solved[i - 1].x);
    const dy = Math.abs(solved[i].y - solved[i - 1].y);
    assert.strictEqual(dx + dy, 1, 'path moves one orthogonal cell at a time');
    assert.strictEqual(data.grid[solved[i].y][solved[i].x], 0, 'path avoids walls');
  }

  // Difficulty curve: first three levels are easy intro mazes without cannons;
  // later stages use longer routes, larger grids, and stationary cannons.
  const expectedCannons = Core.getCannonCount(level);
  assert.strictEqual(data.cannons.length, expectedCannons, 'cannon count matches difficulty level ' + level);
  if (level <= 3) {
    assert.strictEqual(data.cannons.length, 0, 'levels 1-3 have no cannons');
  } else {
    assert(data.cannons.length >= 1, 'level 4+ has at least one cannon');
    assert(data.pathLength >= 12, 'level 4+ route is longer than the intro mazes at level ' + level);
  }
  const pathKeys = new Set(data.path.map(c => c.x + ',' + c.y));
  const key = (x, y) => x + ',' + y;
  const protectedCells = new Set([key(data.start.x, data.start.y), key(data.goal.x, data.goal.y)]);
  if (data.haybale) {
    assert.strictEqual(data.grid[data.haybale.y][data.haybale.x], 0, 'hay bale starts on a carved branch cell');
    assert.strictEqual(data.grid[data.plate.y][data.plate.x], 0, 'pressure plate is on a walkable cell');
    assert(pathKeys.has(key(data.haybale.pushFrom.x, data.haybale.pushFrom.y)), 'bale push station is on the mandatory route');
    const bdx = data.haybale.x - data.haybale.pushFrom.x;
    const bdy = data.haybale.y - data.haybale.pushFrom.y;
    assert.strictEqual(Math.abs(bdx) + Math.abs(bdy), 1, 'bale is adjacent to its push station');
    assert.strictEqual(data.plate.x, data.haybale.x + bdx, 'pressure plate lies beyond the hay bale');
    assert.strictEqual(data.plate.y, data.haybale.y + bdy, 'pressure plate lies on the push line');
    assert(pathKeys.has(key(data.gate.x, data.gate.y)), 'wooden gate sits on the mandatory route');
    assert(!data.starCells.slice(0, 2).some(s => s.x === data.gate.x && s.y === data.gate.y), 'gate is not on a star cell');
    const blockedGrid = data.grid.map(row => row.slice());
    blockedGrid[data.gate.y][data.gate.x] = 1;
    assert.strictEqual(Core.solvePath(blockedGrid, data.start, data.goal, 1, data.size - 2).length, 0, 'closed gate cannot be bypassed');
    [data.haybale, data.plate, data.gate, data.haybale.pushFrom].forEach(cell => protectedCells.add(key(cell.x, cell.y)));
  } else {
    assert.strictEqual(data.gate, null, 'no bale gate on regular levels');
  }
  if (data.teleports.length) {
    assert.strictEqual(data.teleports.length, 2, 'teleport mushrooms come in a pair');
    const star2Index = data.path.findIndex(c => c.x === data.starCells[1].x && c.y === data.starCells[1].y);
    const seen = new Set();
    data.teleports.forEach((t, ti) => {
      assert(pathKeys.has(key(t.x, t.y)), 'teleport pad sits on the route');
      assert(pathKeys.has(key(t.tx, t.ty)), 'teleport partner sits on the route');
      assert(!data.starCells.slice(0, 2).some(s => s.x === t.x && s.y === t.y), 'teleport pad is not on a star');
      assert(data.path.findIndex(c => c.x === t.x && c.y === t.y) > star2Index, 'teleport pad is after the second star');
      const partner = data.teleports.find(o => o.x === t.tx && o.y === t.ty);
      assert(partner && partner.tx === t.x && partner.ty === t.y, 'teleport partner is reciprocal');
      seen.add(key(t.x, t.y));
      protectedCells.add(key(t.x, t.y));
    });
    assert.strictEqual(seen.size, 2, 'teleport pads are distinct');
  }
  data.cannons.forEach((c, ci) => {
    assert(c.x >= 1 && c.x <= data.size - 2 && c.y >= 1 && c.y <= data.size - 2, 'cannon sits inside maze bounds');
    assert.strictEqual(data.grid[c.y][c.x], 1, 'cannon is mounted on a wall cell');
    assert.strictEqual(Math.abs(c.dx) + Math.abs(c.dy), 1, 'cannon fires in one cardinal direction');
    const targetX = c.x + c.dx;
    const targetY = c.y + c.dy;
    assert.strictEqual(data.grid[targetY][targetX], 0, 'cannon muzzle faces a walkable path cell');
    assert(pathKeys.has(targetX + ',' + targetY), 'cannon is placed beside the mandatory route');
    assert(c.intervalMs >= 1500 && c.intervalMs <= 2800, 'cannon firing interval is fair');
    assert(c.offset >= 0.5 && c.offset <= 4, 'cannon first shot is staggered');
    const dirs = [{ dx: c.dx, dy: c.dy }];
    if (c.double) dirs.push({ dx: -c.dx, dy: -c.dy });
    dirs.forEach(d => {
      let rx = c.x + d.dx;
      let ry = c.y + d.dy;
      for (let step = 0; step < 5 && rx >= 1 && rx <= data.size - 2 && ry >= 1 && ry <= data.size - 2 && data.grid[ry][rx] === 0; step++) {
        assert(!protectedCells.has(key(rx, ry)), 'cannon shot path avoids gates, teleport pads and bale puzzle cells');
        rx += d.dx;
        ry += d.dy;
      }
    });
  });
  assert.strictEqual(data.chickens.length, Core.getChickenCount(level), 'timed chicken count matches level ' + level);
  const chickenCells = new Set();
  data.chickens.forEach(ch => {
    assert(Number.isFinite(ch.x) && Number.isFinite(ch.y), 'timed chicken has a fixed cell');
    assert(pathKeys.has(key(ch.x, ch.y)), 'timed chicken guards the mandatory route');
    assert(!protectedCells.has(key(ch.x, ch.y)), 'timed chicken avoids gates, teleports and bale cells');
    assert(!chickenCells.has(key(ch.x, ch.y)), 'timed chickens do not overlap');
    chickenCells.add(key(ch.x, ch.y));
    assert(ch.intervalMs >= 1650 && ch.intervalMs <= 3200, 'chicken cycle length is fair');
    assert(ch.warnMs >= 140 && ch.warnMs <= 700, 'chicken warning telegraph is readable');
    assert(ch.peckMs >= 180 && ch.peckMs <= 480, 'chicken peck window stays short');
    assert(ch.warnMs + ch.peckMs < ch.intervalMs, 'chicken always leaves a safe gap');
    assert(Number.isFinite(ch.phase) && ch.phase >= 0 && ch.phase < ch.intervalMs / 1000, 'chicken phase is valid');
    const samples = [0, 0.8, 2.2, 5.4].map(t => Core.getChickenCycle(ch, t).state);
    assert(samples.every(s => s === 'safe' || s === 'warn' || s === 'peck'), 'chicken cycle exposes safe/warn/peck states');
  });
  assert.strictEqual(data.treasures.length, Core.getTreasureCount(level), 'hidden straw count matches level ' + level);
  data.treasures.forEach(t => {
    assert.strictEqual(data.grid[t.y][t.x], 0, 'hidden straw sits on a walkable branch cell');
    assert(!pathKeys.has(key(t.x, t.y)), 'hidden straw is off the mandatory path');
    assert(!protectedCells.has(key(t.x, t.y)), 'hidden straw does not overlap puzzle or teleport cells');
  });

  assert.strictEqual(data.starCells.length, 3, 'three stars per level');
  const idx1 = data.path.findIndex(c => c.x === data.starCells[0].x && c.y === data.starCells[0].y);
  const idx2 = data.path.findIndex(c => c.x === data.starCells[1].x && c.y === data.starCells[1].y);
  const idxGoal = data.path.findIndex(c => c.x === data.starCells[2].x && c.y === data.starCells[2].y);
  assert(idx1 > 0 && idx2 > idx1 && idxGoal === data.path.length - 1, 'stars sit on the mandatory path in order at level ' + level);
  assert(idx2 - idx1 >= 1, 'two collectible stars are separated');
  assert(data.pathLength >= 5, 'path is long enough');
}

assert.strictEqual(generated, 100, 'generated 100 levels');
assert.strictEqual(Core.getLevelSize(1), 7, 'level 1 starts at 7x7');
assert.strictEqual(Core.getLevelSize(3), 7, 'level 3 stays easy 7x7');
assert.strictEqual(Core.getLevelSize(4), 9, 'level 4 immediately becomes 9x9');
assert.strictEqual(Core.getLevelSize(12), 11, 'level 12 grows to 11x11');
assert.strictEqual(Core.getLevelSize(92), 31, 'level 92 reaches 31x31');
assert.strictEqual(Core.getLevelSize(100), 31, 'level 100 ends at 31x31');
assert.strictEqual(Core.getCannonCount(1), 0, 'level 1 has no cannons');
assert.strictEqual(Core.getCannonCount(3), 0, 'level 3 has no cannons');
assert.strictEqual(Core.getCannonCount(4), 1, 'level 4 introduces the first cannon');
assert.strictEqual(Core.getCannonCount(10), 2, 'level 10 mini-boss uses two double cannons');
assert.strictEqual(Core.getCannonCount(100), 20, 'late levels keep ramping up to twenty cannons');
assert.strictEqual(Core.getChickenCount(4), 0, 'level 4 has no chicken');
assert.strictEqual(Core.getChickenCount(5), 1, 'level 5 introduces the first timed chicken');
assert.strictEqual(Core.getChickenCount(10), 1, 'level 10 mini-boss keeps one fair chicken while cannons and bale carry the difficulty');
assert.strictEqual(Core.getChickenCount(11), 2, 'level 11 resumes the climbing chicken count');
assert.strictEqual(Core.getChickenCount(100), 11, 'late levels keep ramping up to eleven timed chickens');
assert.strictEqual(Core.getTreasureCount(7), 0, 'level 7 has no hidden straw yet');
assert.strictEqual(Core.getTreasureCount(8), 1, 'level 8 introduces hidden straw');
assert.strictEqual(Core.hasBalePuzzle(5), false, 'level 5 has no bale puzzle');
for (let n = 6; n <= 100; n++) assert.strictEqual(Core.hasBalePuzzle(n), true, 'level ' + n + ' includes the bale puzzle');
assert(Core.generateLevel(9).gate && Core.generateLevel(11).gate, 'seeded levels 9 and 11 also have bale branches');
assert.strictEqual(Core.hasTeleport(8), false, 'level 8 has no teleport mushroom');
assert.strictEqual(Core.hasTeleport(9), true, 'level 9 introduces teleport mushrooms');
assert.strictEqual(Core.hasTeleport(10), false, 'level 10 boss has no teleport mushroom');
const level5 = Core.generateLevel(5);
assert.strictEqual(level5.chickens.length, 1, 'level 5 has one timed chicken');
const level6 = Core.generateLevel(6);
assert(level6.haybale && level6.plate && level6.gate, 'level 6 has a complete hay bale + plate + gate puzzle');
const level7 = Core.generateLevel(7);
assert(level7.cannons.some(c => c.double), 'level 7 introduces the double cannon');
const level8 = Core.generateLevel(8);
assert.strictEqual(level8.treasures.length, 1, 'level 8 hides one golden straw in a side branch');
const level9 = Core.generateLevel(9);
assert.strictEqual(level9.teleports.length, 2, 'level 9 has a pair of teleport mushrooms');
const level10 = Core.generateLevel(10);
assert.strictEqual(level10.cannons.length, 2, 'level 10 boss has a two-cannon double battery');
assert(level10.chickens.length === 1 && level10.haybale && level10.gate, 'level 10 combines cannons, one timed chicken and bale gate');
assert.strictEqual(level10.cannons.filter(c => c.double).length, 2, 'level 10 boss uses two double cannons');
const k10 = (x, y) => x + ',' + y;
const protected10 = new Set([
  k10(level10.start.x, level10.start.y), k10(level10.goal.x, level10.goal.y),
  k10(level10.haybale.x, level10.haybale.y), k10(level10.haybale.pushFrom.x, level10.haybale.pushFrom.y),
  k10(level10.plate.x, level10.plate.y), k10(level10.gate.x, level10.gate.y)
]);
level10.chickens.forEach(ch => assert(!protected10.has(k10(ch.x, ch.y)), 'level 10 chickens never block bale/gate cells'));
const l10PushIdx = level10.path.findIndex(c => c.x === level10.haybale.pushFrom.x && c.y === level10.haybale.pushFrom.y);
const l10ChickenIdx = level10.path.findIndex(c => c.x === level10.chickens[0].x && c.y === level10.chickens[0].y);
assert(l10ChickenIdx > l10PushIdx, 'level 10 chicken is placed only after the bale push station');
assert.strictEqual(level10.chickens[0].intervalMs, 3150, 'level 10 chicken has a forgiving live-play window');
assert(Core.getCannonIntervalMs(100) < Core.getCannonIntervalMs(4), 'cannons fire faster in late levels');
assert(Core.getCannonIntervalMs(100) >= 1500, 'late cannon interval remains dodgeable');
const introAvg = [1, 2, 3].reduce((sum, n) => sum + Core.generateLevel(n).pathLength, 0) / 3;
const earlyHardAvg = [4, 5, 6, 7, 8, 9, 10, 11].reduce((sum, n) => sum + Core.generateLevel(n).pathLength, 0) / 8;
assert(earlyHardAvg > introAvg * 1.5, 'levels 4-11 are clearly more complex than the 1-3 intro');
const chapterDifficultyAverages = [];
for (let chapter = 0; chapter < 10; chapter++) {
  let sum = 0;
  for (let n = chapter * 10 + 1; n <= chapter * 10 + 10; n++) sum += Core.getDifficultyScore(n);
  chapterDifficultyAverages.push(sum / 10);
}
for (let i = 1; i < chapterDifficultyAverages.length; i++) {
  assert(chapterDifficultyAverages[i] > chapterDifficultyAverages[i - 1], 'every 10-level band is harder than the previous band');
}
assert(chapterDifficultyAverages[9] > chapterDifficultyAverages[0] * 8, 'final band is dramatically harder than the intro');
assert.strictEqual(Core.BIOMES.length, 5, 'five pixel farm biomes');
for (let i = 0; i < 5; i++) {
  for (let n = i * 20 + 1; n <= i * 20 + 20; n++) {
    assert.strictEqual(Core.generateLevel(n).biomeIndex, i, 'chapter mapping');
  }
}

// Playtest unlock-all mode and persistence safety.
assert.strictEqual(Core.UNLOCK_ALL_FOR_PLAYTEST, true, 'single-player playtest unlock-all mode is active');
let p = Core.defaultProgress();
for (let n = 1; n <= 100; n++) assert.strictEqual(Core.isUnlocked(p, n), true, 'all single-player levels are open for playtesting: ' + n);
assert.strictEqual(Core.isUnlocked(p, 0), false, 'level 0 is invalid');
assert.strictEqual(Core.isUnlocked(p, 101), false, 'level 101 is invalid');
Core.recordCompletion(p, 50, 1, 9000, 20);
assert(p.completed['50'], 'any playtest level can be recorded directly');
assert.strictEqual(p.unlocked, 51, 'recording a playtest level advances the continue pointer');
Core.recordCompletion(p, 50, 3, 7000, 15);
assert.strictEqual(p.completed['50'].stars, 3, 'better star result replaces old record');
assert.strictEqual(p.completed['50'].time, 7000, 'better run replaces old time');
Core.recordCompletion(p, 50, 2, 1000, 5);
assert.strictEqual(p.completed['50'].stars, 3, 'worse run does not replace best stars');

let all = Core.defaultProgress();
for (let n = 1; n <= 100; n++) {
  assert.strictEqual(Core.isUnlocked(all, n), true, 'playtest unlock level ' + n);
  Core.recordCompletion(all, n, 3, 1000 + n, n * 10);
}
assert.strictEqual(Core.completedCount(all), 100, 'all 100 completed');
assert.strictEqual(Core.getAllCompleted(all), true, 'all complete flag');
assert.strictEqual(Core.getTotalStars(all), 300, 'total stars 300');
assert.strictEqual(Core.getContinueLevel(all), 100, 'continue points to 100 after full clear');

const tampered = Core.sanitizeProgress({ unlocked: 100, completed: { '50': { stars: 3, time: 1 }, '1': { stars: 2, time: 1000 }, '3': { stars: 3, time: 1 } } });
assert.strictEqual(tampered.unlocked, 51, 'sanitize keeps the highest saved playtest level plus one');
assert.strictEqual(tampered.completed['1'].stars, 2, 'valid first record kept');
assert.strictEqual(tampered.completed['3'].stars, 3, 'valid skipped playtest record kept');
assert.strictEqual(tampered.completed['50'].stars, 3, 'valid high playtest record kept');
assert.strictEqual(Core.formatTime(0), '00:00', 'format 0');
assert.strictEqual(Core.formatTime(65123), '01:05', 'format minute boundary');

// Configurable controls and persistence normalization.
assert.deepStrictEqual(Core.defaultProgress().controls, { up: 'KeyW', left: 'KeyA', down: 'KeyS', right: 'KeyD' }, 'default controls are WASD');
assert.deepStrictEqual(Core.sanitizeProgress({}).controls, { up: 'KeyW', left: 'KeyA', down: 'KeyS', right: 'KeyD' }, 'old saves receive default controls');
const custom = Core.sanitizeProgress({ controls: { up: 'KeyI', left: 'KeyJ', down: 'KeyK', right: 'KeyL' } });
assert.deepStrictEqual(custom.controls, { up: 'KeyI', left: 'KeyJ', down: 'KeyK', right: 'KeyL' }, 'custom controls survive sanitize');
const duplicateControls = Core.sanitizeProgress({ controls: { up: 'KeyA', left: 'KeyA', down: 'KeyS', right: 'KeyD' } }).controls;
assert.strictEqual(new Set(Object.values(duplicateControls)).size, 4, 'duplicate saved keys are normalized');
assert(!Object.values(duplicateControls).includes('Escape'), 'reserved Escape is rejected');
const arrows = Core.sanitizeProgress({ controls: { up: 'ArrowUp', left: 'ArrowLeft', down: 'ArrowDown', right: 'ArrowRight' } }).controls;
assert.strictEqual(Core.controlsSummary(arrows), '↑ / ← / ↓ / →', 'arrow preset labels');
let editable = Core.defaultControls();
let rebound = Core.rebindControl(editable, 'up', 'KeyI');
assert(rebound.ok && !rebound.swapped && editable.up === 'KeyI', 'single key rebind');
rebound = Core.rebindControl(editable, 'left', 'KeyI');
assert(rebound.ok && rebound.swapped === 'up', 'duplicate key binding swaps directions');
assert.strictEqual(editable.left, 'KeyI', 'new direction receives requested key');
assert.strictEqual(editable.up, 'KeyA', 'previous key moves to swapped direction');
assert.strictEqual(Core.rebindControl(editable, 'up', 'Escape').ok, false, 'Escape cannot be bound');
assert.strictEqual(Core.rebindControl(editable, 'up', 'ShiftLeft').ok, false, 'modifier-only key cannot be bound');
assert.strictEqual(Core.keyLabel('KeyI'), 'I', 'letter key label');
assert.strictEqual(Core.keyLabel('ArrowUp'), '↑', 'arrow key label');
assert.strictEqual(Core.keyLabel('Space'), '空格', 'space label');
assert.strictEqual(Core.keyLabel('Numpad5'), '小键盘5', 'numpad label');
assert.strictEqual(Core.directionForCode(arrows, 'ArrowDown'), 'down', 'arrow key maps to direction');
assert.strictEqual(Core.directionForCode(custom.controls, 'KeyJ'), 'left', 'custom key maps to direction');

console.log('PASS: 100 procedural pixel-farm levels validated with score stars, side-branch straw and a monotonic 1-10 difficulty curve');
console.log('PASS: timed pecking chickens, all-level bale gates, double cannons and periodic teleport mushrooms validated');
console.log('PASS: levels 5-10 introduce mechanics in order; level 10 mini-boss regression and every 10-level difficulty band validated');
console.log('PASS: playtest unlock-all mode, arbitrary-level records, best-score replacement and sanitize cleanup validated');
console.log('PASS: customizable key bindings, arrow preset, duplicate-key swap and persistence normalization validated');
