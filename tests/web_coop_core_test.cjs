'use strict';
const assert = require('assert');
const Core = require('../web/coop-core.js');

// 1) Fully shuffled 100-level theme deck: no fixed chapter/theme order.
const schedule = Core.getThemeSchedule();
assert.strictEqual(schedule.length, 100, 'coop theme schedule has 100 entries');
for (const id of Core.THEME_IDS) {
  assert.strictEqual(schedule.filter(t => t === id).length, 10, 'every theme appears exactly ten times: ' + id);
}
assert.strictEqual(schedule[0], 'doublePlate', 'level 1 teaches the core double-plate bridge');
assert.strictEqual(schedule[99], 'gauntlet', 'level 100 is the full gauntlet finale');
assert(new Set(schedule.slice(0, 10)).size >= 7, 'first ten levels mix at least seven themes');
assert(schedule.slice(0, 20).includes('gauntlet'), 'gauntlet appears early instead of being held for a fixed chapter');
assert.notDeepStrictEqual(schedule.slice(0, 10), Core.THEME_IDS, 'themes do not follow the authored list order');
assert(schedule.every((t, i) => i === 0 || t !== schedule[i - 1]), 'no adjacent duplicate themes');
for (let band = 0; band < 10; band++) {
  const slice = schedule.slice(band * 10, band * 10 + 10).join(',');
  assert(!/^(doublePlate,colorRoute,keyDoor)/.test(slice), 'no fixed theme chapter order at band ' + band);
}

// 2) All 100 generated levels are structurally valid and solver-verified.
let lastW = 0, lastH = 0, lastRating = 0, lastScore = 0, lastBudget = 0;
let solved = 0;
for (let n = 1; n <= 100; n++) {
  const d = Core.generateLevel(n);
  assert.strictEqual(d.level, n, 'level number');
  assert.strictEqual(d.mode, 'coop', 'coop mode marker');
  assert.strictEqual(d.size.w % 2, 1, 'odd room width');
  assert.strictEqual(d.size.h % 2, 1, 'odd room height');
  assert(d.size.w >= 13 && d.size.w <= 21, 'width range');
  assert(d.size.h >= 9 && d.size.h <= 13, 'height range');
  assert(d.size.w >= lastW && d.size.h >= lastH, 'room never shrinks');
  lastW = d.size.w; lastH = d.size.h;
  const rating = Core.getDifficultyRating(n);
  const score = Core.getDifficultyScore(n);
  const budget = Core.getExtraHazardBudget(n);
  assert(rating >= lastRating && rating >= 1 && rating <= 10, 'difficulty rating never decreases');
  assert(score > lastScore, 'difficulty score strictly increases every level');
  assert(budget >= lastBudget, 'extra hazard budget never drops');
  lastRating = rating; lastScore = score; lastBudget = budget;

  assert(d.grid.length === d.size.h && d.grid.every(row => row.length === d.size.w), 'grid dimensions');
  assert.strictEqual(d.grid[0][0], Core.CELL.WALL, 'outer wall');
  assert(d.gates.some(g => g.id === 'upperBridge'), 'upper bridge exists');
  assert(d.gates.some(g => g.id === 'lowerBridge'), 'lower bridge exists');
  assert(d.grid[d.barY][2] === Core.CELL.GOLD, 'gold passage stays golden');
  assert(d.grid[d.barY][d.mid - 2] === Core.CELL.BLUE, 'blue passage stays blue');
  assert(d.grid[d.barY][d.mid + 1] === Core.CELL.BLUE, 'right blue passage stays blue');
  assert(d.grid[d.barY][d.size.w - 3] === Core.CELL.GOLD, 'right gold passage stays golden');

  const occupied = new Set([d.starts.p1, d.starts.p2, d.goals.p1, d.goals.p2]
    .concat(d.gates, d.plates, d.levers, d.keys, d.boxes, d.breakables, d.portals, d.cannons, d.collectibles)
    .map(o => o.x + ',' + o.y));
  assert.strictEqual(occupied.size, 4 + d.gates.length + d.plates.length + d.levers.length + d.keys.length +
    d.boxes.length + d.breakables.length + d.portals.length + d.cannons.length + d.collectibles.length,
    'interactive objects do not overlap at level ' + n);
  assert.strictEqual(d.collectibles.length, 3, 'every co-op level contains exactly three stars');
  assert(d.collectibles.every(c => c.type === 'star' && c.owner === 'any'), 'all three stars are collectible by either character');
  assert.strictEqual(new Set(d.collectibles.map(c => c.x + ',' + c.y)).size, 3, 'the three stars occupy distinct cells');
  assert(d.flags.doublePlate || d.flags.keyDoor || d.flags.box || d.flags.prank || d.flags.cannon ||
    d.flags.portals || d.flags.mud || d.flags.leverLock || d.themeId === 'colorRoute', 'theme provides its special mechanic');

  const win = Core.solveLevel(n);
  assert.strictEqual(win.won, true, 'solver clears level ' + n + ' (' + d.themeId + ')');
  assert.strictEqual(win.failed, false, 'solver does not fail level ' + n);
  assert(win.steps >= 20, 'coop level requires meaningful two-player work');
  assert.strictEqual(win.collectibles.filter(c => c.type === 'star' && c.collected).length, 3,
    'all three stars are collectable on the verified route at level ' + n);
  assert(d.collectibles.every(c => d.grid[c.y][c.x] < Core.CELL.GOLD), 'no star is hidden under a hazard at level ' + n);
  solved++;
}
assert.strictEqual(solved, 100, 'all 100 coop levels solved');

// 3) Friendly-fire and trolling mechanics fail with the culprit called out.
function withLevelTheme(theme, fn) {
  for (let n = 1; n <= 100; n++) if (Core.getThemeForLevel(n) === theme) return fn(n, Core.createState(n));
  throw new Error('missing theme ' + theme);
}

withLevelTheme('doublePlate', (n, st) => {
  const blue = st.plates.find(p => p.id === 'bluePlate');
  const gold = st.plates.find(p => p.id === 'goldPlate');
  const upper = st.gates.find(g => g.id === 'upperBridge');
  const lower = st.gates.find(g => g.id === 'lowerBridge');
  const advance = (state, seconds) => { for (let left = seconds; left > 0; left -= 0.05) Core.tickState(state, Math.min(0.05, left)); };

  st.players.p2.x = blue.x; st.players.p2.y = blue.y;
  Core.recomputeMechanisms(st, null);
  assert.strictEqual(upper.open, true, 'blue plate temporarily opens upper bridge');
  assert.strictEqual(st.doubleBridge.phase, 'idle', 'one plate does not arm the double bridge');
  st.players.p1.x = gold.x; st.players.p1.y = gold.y;
  Core.recomputeMechanisms(st, null);
  assert.strictEqual(st.doubleBridge.phase, 'held', 'standing on both plates holds both bridges open');
  assert.strictEqual(st.doubleBridge.remaining, 0, 'timer does not start while both plates stay held');
  assert.strictEqual(upper.open && lower.open, true, 'both bridges open together while both plates are held');
  assert.strictEqual(upper.latched || lower.latched, false, 'timed bridges are not permanently latched');

  advance(st, 5.0);
  assert.strictEqual(st.doubleBridge.phase, 'held', 'standing on both plates past four seconds keeps the bridges open');
  assert.strictEqual(st.doubleBridge.remaining, 0, 'no countdown runs while the switch is still held');
  assert.strictEqual(st.failed, false, 'no timeout while both plates are held');

  // Leave the switch: this is the moment the four-second countdown begins.
  st.players.p2.x = lower.x; st.players.p2.y = lower.y;
  Core.recomputeMechanisms(st, null);
  assert.strictEqual(st.doubleBridge.phase, 'countdown', 'leaving a plate starts the countdown');
  assert(Math.abs(st.doubleBridge.remaining - 4) < 0.001, 'countdown starts at four seconds after leaving the switch');
  assert.strictEqual(lower.open, true, 'lower bridge remains open during the countdown');
  assert.strictEqual(Core.stepMove(st, 'p1', 'right').ok, true, 'second player can also leave during the countdown');
  assert.strictEqual(st.failed, false, 'partner is safe while the countdown is active');
  advance(st, 3.80);
  assert.strictEqual(st.failed, false, 'bridge is still open just before the countdown ends');
  assert(st.doubleBridge.remaining < 0.25 && st.doubleBridge.remaining > 0, 'countdown decreases only after leaving the switch');
  advance(st, 0.30);
  assert.notStrictEqual(st.doubleBridge.phase, 'countdown', 'countdown is finished after timeout');
  assert.strictEqual(st.gates.find(g => g.id === 'lowerBridge').open, false, 'lower bridge closes when countdown ends');
  assert.strictEqual(st.gates.find(g => g.id === 'upperBridge').open, false, 'upper bridge also closes when countdown ends');
  assert.strictEqual(st.failed, true, 'partner on the bridge falls when the countdown ends');
  assert.strictEqual(st.failCause, 'doubleBridgeTimeout', 'timed bridge uses the timeout failure cause');
  assert.strictEqual(st.victim, 'p2', 'P2 is the one on the closing bridge');
  assert(st.failText.includes('倒计时') && st.failText.includes('奶狗'), 'timeout fail text explains the countdown');
  assert(!st.failText.includes('4 秒'), 'timeout text does not display seconds');

  // Re-entering the plates does not reset an already running countdown.
  const st2 = Core.createState(n);
  const blue2 = st2.plates.find(p => p.id === 'bluePlate');
  const gold2 = st2.plates.find(p => p.id === 'goldPlate');
  st2.players.p2.x = blue2.x; st2.players.p2.y = blue2.y;
  st2.players.p1.x = gold2.x; st2.players.p1.y = gold2.y;
  Core.recomputeMechanisms(st2, null);
  assert.strictEqual(st2.doubleBridge.phase, 'held', 'fresh double press is held without countdown');
  assert.strictEqual(Core.stepMove(st2, 'p1', 'right').ok, true, 'leaving one plate begins countdown');
  assert.strictEqual(st2.doubleBridge.phase, 'countdown', 'countdown phase after leaving');
  assert.strictEqual(Core.stepMove(st2, 'p1', 'left').ok, true, 're-entering plate while countdown runs');
  assert.strictEqual(st2.doubleBridge.phase, 'countdown', 're-entering does not stop the running countdown');
  advance(st2, 4.10);
  assert.strictEqual(st2.doubleBridge.phase, 'locked', 'countdown expires into locked phase even with both plates held');
  assert.strictEqual(st2.gates.find(g => g.id === 'upperBridge').open, false, 'upper bridge closes after timeout');
  assert.strictEqual(st2.gates.find(g => g.id === 'lowerBridge').open, false, 'lower bridge closes after timeout');
  assert.strictEqual(Core.stepMove(st2, 'p1', 'right').ok, true, 'releasing a plate resets the lockout');
  assert.strictEqual(st2.doubleBridge.phase, 'idle', 'releasing a plate returns to idle state');
  assert.strictEqual(Core.stepMove(st2, 'p1', 'left').ok, true, 'stepping back onto the plate re-arms the pair');
  assert.strictEqual(st2.doubleBridge.phase, 'held', 'fresh simultaneous press holds both bridges again');
  assert.strictEqual(st2.doubleBridge.remaining, 0, 're-armed pair waits for a fresh leave before timing');
});

withLevelTheme('mudMaze', (n, st) => {
  const blue = st.plates.find(p => p.id === 'bluePlate');
  const gold = st.plates.find(p => p.id === 'goldPlate');
  const lower = st.gates.find(g => g.id === 'lowerBridge');
  st.players.p2.x = blue.x; st.players.p2.y = blue.y;
  Core.recomputeMechanisms(st, null);
  st.players.p1.x = gold.x; st.players.p1.y = gold.y;
  Core.recomputeMechanisms(st, null);
  assert.strictEqual(lower.open, true, 'ordinary gold plate opens lower bridge while held');
  st.players.p2.x = lower.x; st.players.p2.y = lower.y;
  const res = Core.stepMove(st, 'p1', 'right');
  assert.strictEqual(res.ok, false, 'ordinary bridge closes and drops partner when plate is released');
  assert.strictEqual(st.failed, true, 'bridge-close trap fails a non-latched theme');
  assert.strictEqual(st.failCause, 'gate', 'bridge trap cause');
  assert.strictEqual(st.culprit, 'p1', 'P1 is blamed for releasing plate');
  assert.strictEqual(st.victim, 'p2', 'P2 is the one dropped');
  assert(st.failText.includes('奶娃') && st.failText.includes('奶狗'), 'fail text names both players');
});

withLevelTheme('boxWeight', (n, st) => {
  assert.strictEqual(Core.stepMove(st, 'p2', 'left').ok, true, 'first push lands hay on weight plate');
  const res = Core.stepMove(st, 'p2', 'left');
  assert.strictEqual(res.ok, false, 'second push sends hay into mud');
  assert.strictEqual(st.failCause, 'boxHazard', 'hay-in-mud fails level');
  assert(st.failText.includes('奶狗') && st.failText.includes('草垛'), 'box fail text blames pusher');
});

withLevelTheme('friendlyCannon', (n, st) => {
  const sw = st.plates.find(p => p.id === 'cannonSwitch');
  const goal = st.data.goals.p1;
  st.players.p2.x = sw.x; st.players.p2.y = sw.y;
  st.players.p1.x = goal.x; st.players.p1.y = goal.y;
  Core.recomputeMechanisms(st, null);
  const advance = seconds => { for (let left = seconds; left > 0; left -= 0.05) Core.tickState(st, Math.min(0.05, left)); };
  advance(0.60); // destroys the crate wall
  assert.strictEqual(st.failed, false, 'first cannon shot breaks crate without hitting goal');
  advance(0.60); // second shot goes through and hits P1 at the goal
  assert.strictEqual(st.failed, true, 'holding the cannon switch kills P1 at the goal');
  assert.strictEqual(st.failCause, 'cannon', 'friendly-fire cause');
  assert.strictEqual(st.culprit, 'p2', 'P2 is blamed for holding cannon');
  assert.strictEqual(st.victim, 'p1', 'P1 is the cannon victim');
  assert(st.failText.includes('奶狗') && st.failText.includes('奶娃'), 'cannon fail text names both players');
});

withLevelTheme('colorRoute', (n, st) => {
  let target = null;
  for (let y = 1; y < st.data.size.h - 1 && !target; y++) {
    for (let x = 1; x < st.data.size.w - 1; x++) {
      if (st.data.grid[y][x] !== Core.CELL.BLUE) continue;
      for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
        if (st.data.grid[y + dy] && st.data.grid[y + dy][x + dx] === Core.CELL.FLOOR) {
          target = { x: x - dx, y: y - dy, dir: dx === 1 ? 'right' : dx === -1 ? 'left' : dy === 1 ? 'down' : 'up' };
          break;
        }
      }
      if (target) break;
    }
  }
  assert(target, 'color route exposes a walkable blue hazard');
  st.players.p1.x = target.x; st.players.p1.y = target.y;
  const res = Core.stepMove(st, 'p1', target.dir);
  assert.strictEqual(res.ok, false, 'P1 cannot enter blue cold water');
  assert.strictEqual(st.failCause, 'blue', 'P1 dies to blue hazard');
  assert(st.failText.includes('奶娃'), 'color hazard names P1');
});

withLevelTheme('swapMushroom', (n, st) => {
  const pa = st.portals[0];
  const adjacency = [[0,-1],[-1,0],[0,1],[1,0]].map(d => ({ x: pa.x + d[0], y: pa.y + d[1] }))
    .find(p => st.data.grid[p.y] && st.data.grid[p.y][p.x] === Core.CELL.FLOOR);
  assert(adjacency, 'portal has walkable approach');
  st.players.p1.x = adjacency.x; st.players.p1.y = adjacency.y;
  const oldP2 = { x: st.players.p2.x, y: st.players.p2.y };
  const dir = adjacency.x === pa.x - 1 ? 'right' : adjacency.x === pa.x + 1 ? 'left' : adjacency.y === pa.y - 1 ? 'down' : 'up';
  Core.stepMove(st, 'p1', dir);
  assert.deepStrictEqual({ x: st.players.p1.x, y: st.players.p1.y }, oldP2, 'portal swaps P1 to P2 position');
  assert.deepStrictEqual({ x: st.players.p2.x, y: st.players.p2.y }, { x: pa.x, y: pa.y }, 'portal moves P2 to portal cell');
});

withLevelTheme('leverLock', (n, st) => {
  const blue = st.levers.find(l => l.id === 'blueLever');
  const gold = st.levers.find(l => l.id === 'goldLever');
  st.players.p2.x = blue.x - 1; st.players.p2.y = blue.y;
  Core.stepMove(st, 'p2', 'right');
  assert.strictEqual(blue.on, true, 'P2 toggles blue lever on');
  st.players.p1.x = gold.x - 1; st.players.p1.y = gold.y;
  const before = blue.on;
  Core.stepMove(st, 'p1', 'right');
  assert.strictEqual(blue.on, before, 'P1 cannot toggle P2 lever');
  assert.strictEqual(gold.on, true, 'P1 toggles own gold lever');
});

// 4) Coop playtest unlock-all mode, persistence and dual key bindings.
assert.strictEqual(Core.UNLOCK_ALL_FOR_PLAYTEST, true, 'co-op playtest unlock-all mode is active');
let p = Core.defaultProgress();
assert.deepStrictEqual(p.controls.p1, { up: 'KeyW', left: 'KeyA', down: 'KeyS', right: 'KeyD' }, '奶娃 defaults to WASD');
assert.deepStrictEqual(p.controls.p2, { up: 'ArrowUp', left: 'ArrowLeft', down: 'ArrowDown', right: 'ArrowRight' }, '奶狗 defaults to arrows');
for (let n = 1; n <= 100; n++) assert.strictEqual(Core.isUnlocked(p, n), true, 'all co-op levels are open for playtesting: ' + n);
assert.strictEqual(Core.isUnlocked(p, 0), false, 'coop level 0 is invalid');
assert.strictEqual(Core.isUnlocked(p, 101), false, 'coop level 101 is invalid');
Core.recordCompletion(p, 50, 1, 9000, 30);
assert(p.completed['50'], 'any coop playtest level can be recorded directly');
assert.strictEqual(p.unlocked, 51, 'recording a coop playtest level advances continue pointer');
Core.recordCompletion(p, 50, 3, 8000, 25);
assert.strictEqual(p.completed['50'].stars, 3, 'better coop stars replace record');
Core.recordCompletion(p, 50, 1, 1000, 1);
assert.strictEqual(p.completed['50'].stars, 3, 'worse coop result does not overwrite best');

let controls = Core.defaultControls();
let rebound = Core.rebindControl(controls, 'p1', 'up', 'ArrowUp');
assert(rebound.ok && controls.p1.up === 'ArrowUp' && controls.p2.up === 'KeyW', 'cross-player duplicate keys swap');
assert.strictEqual(Core.rebindControl(controls, 'p2', 'left', 'Escape').ok, false, 'Escape is reserved');
const sanitized = Core.sanitizeProgress({
  unlocked: 100,
  completed: { '1': { stars: 3, time: 5000, steps: 20 }, '3': { stars: 3, time: 10, steps: 1 }, '50': { stars: 3, time: 7000, steps: 30 } },
  controls: { p1: { up: 'KeyA', left: 'KeyA', down: 'KeyS', right: 'KeyD' }, p2: { up: 'ArrowUp', left: 'ArrowLeft', down: 'ArrowDown', right: 'ArrowRight' } }
});
assert.strictEqual(sanitized.unlocked, 51, 'coop sanitize keeps the highest saved playtest level plus one');
assert.strictEqual(sanitized.completed['3'].stars, 3, 'nonsequential coop playtest record kept');
assert.strictEqual(sanitized.completed['50'].stars, 3, 'high coop playtest record kept');
assert.strictEqual(new Set([].concat(Object.values(sanitized.controls.p1), Object.values(sanitized.controls.p2))).size, 8, 'all eight coop keys stay unique');

console.log('PASS: 100 co-op levels generated with a fully shuffled theme deck and monotonically increasing difficulty');
console.log('PASS: every co-op level is solver-verified with both players, bridges, keys, boxes, cannons and levers');
console.log('PASS: trolling failures (bridge drop, hay-in-mud, friendly cannon, cold water, portals, owner levers) validated');
console.log('PASS: separate co-op progress, playtest unlock-all mode and eight customizable keys validated');