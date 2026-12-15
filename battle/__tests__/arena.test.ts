import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  chunkOfTile, chunksCanCross, classifyTacticalEnemyRole, gridToLocal, gridToWorldTile, hasArenaSpaceAtTile,
  localOf, localToGrid, placeEnemiesTactically, placeSide, selectArena, type Chunk,
} from '../arena';
import {
  bresenhamLine, chooseRespawnTile, detectEncounter, enemySeesHeroes, hasLineOfSight, selectEnemyGroup,
} from '../detection';
import { buildBlockedEdges } from '../../utils/dungeonPathfinding';

const fitsSet = (list: Array<[number, number]>) => {
  const s = new Set(list.map(([x, z]) => `${x},${z}`));
  return (c: Chunk) => s.has(`${c.cx},${c.cz}`);
};
const noWarn = () => {};

// ---------------------------------------------------------------- coordinates
test('chunk / local index convention matches doorApproachTile (cellX*3 + {-1,0,1})', () => {
  assert.deepEqual(chunkOfTile({ col: -1, row: 1 }), { cx: 0, cz: 0 });
  assert.deepEqual(chunkOfTile({ col: 2, row: -2 }), { cx: 1, cz: -1 });
  assert.deepEqual(chunkOfTile({ col: 4, row: 0 }), { cx: 1, cz: 0 });
  assert.deepEqual(localOf({ col: 2, row: 4 }, { cx: 1, cz: 1 }), { i: 0, j: 2 });
});

test('localToGrid / gridToLocal are inverse for every direction', () => {
  const dirs = [{ x: 1, z: 0 }, { x: -1, z: 0 }, { x: 0, z: 1 }, { x: 0, z: -1 }];
  for (const d of dirs) for (const side of ['hero', 'enemy'] as const)
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      assert.deepEqual(gridToLocal(side, localToGrid(side, i, j, d), d), { i, j });
    }
});

test('row 0 of both sides touches the shared edge, lanes are opposite', () => {
  const arena = selectArena({ leaderTile: { col: 0, row: 0 }, enemyTile: { col: 4, row: 0 }, fits: () => true });
  assert.deepEqual(arena.d, { x: 1, z: 0 });
  const h = gridToWorldTile(arena, 'hero', { row: 0, lane: 2 });
  const e = gridToWorldTile(arena, 'enemy', { row: 0, lane: 2 });
  assert.equal(e.col - h.col, 1, 'front tiles are adjacent across the edge');
  assert.equal(h.row, e.row, 'same lane = directly opposite');
});

// ---------------------------------------------------------------- arena selection
test('arena: direct B = A + d', () => {
  const a = selectArena({ leaderTile: { col: 0, row: 0 }, enemyTile: { col: 0, row: 3 }, fits: fitsSet([[0, 0], [0, 1]]) });
  assert.deepEqual([a.a, a.b, a.d, a.method], [{ cx: 0, cz: 0 }, { cx: 0, cz: 1 }, { x: 0, z: 1 }, 'direct']);
});

test('arena: tie on axes -> axis of last movement', () => {
  const a = selectArena({ leaderTile: { col: 0, row: 0 }, enemyTile: { col: 3, row: 3 }, lastMoveDir: { x: 1, z: 0 }, fits: () => true });
  assert.deepEqual(a.d, { x: 1, z: 0 });
  const b = selectArena({ leaderTile: { col: 0, row: 0 }, enemyTile: { col: 3, row: 3 }, lastMoveDir: { x: 0, z: -1 }, fits: () => true });
  assert.deepEqual(b.d, { x: 0, z: 1 });
});

test('arena: v = 0 -> movement direction of the leader', () => {
  const a = selectArena({ leaderTile: { col: 0, row: 0 }, enemyTile: { col: 0, row: 0 }, lastMoveDir: { x: -1, z: 0 }, fits: () => true });
  assert.deepEqual(a.d, { x: -1, z: 0 });
});

test('arena: other axis when direct fails and v != 0 there', () => {
  const a = selectArena({ leaderTile: { col: 0, row: 0 }, enemyTile: { col: 4, row: 2 }, fits: fitsSet([[0, 0], [0, 1]]) });
  assert.equal(a.method, 'other_axis');
  assert.deepEqual(a.b, { cx: 0, cz: 1 });
});

test('arena: other axis skipped when v = 0 there, retreat instead', () => {
  const a = selectArena({ leaderTile: { col: 0, row: 0 }, enemyTile: { col: 4, row: 0 }, fits: fitsSet([[0, 0], [-1, 0], [0, 1]]) });
  assert.equal(a.method, 'retreat');
  assert.deepEqual([a.a, a.b], [{ cx: -1, cz: 0 }, { cx: 0, cz: 0 }]);
});

test('arena: any neighbour pair, B closest to the enemy', () => {
  // direct (1,0) / other axis (0,1) / retreat (-1,0) all fail; candidates: A+(0,-1) and A-(0,1)=(0,-1) as A'
  const a = selectArena({ leaderTile: { col: 0, row: 0 }, enemyTile: { col: 5, row: 1 }, fits: fitsSet([[0, 0], [0, -1]]) });
  assert.equal(a.method, 'any_neighbor');
  assert.deepEqual(a.b, { cx: 0, cz: 0 }, 'B = A is closer to the enemy than (0,-1)');
});

test('arena: forced fallback never fails and warns', () => {
  let warned = '';
  const a = selectArena({ leaderTile: { col: 0, row: 0 }, enemyTile: { col: 0, row: -4 }, fits: () => false, warn: m => (warned = m) });
  assert.equal(a.method, 'forced');
  assert.deepEqual(a.b, { cx: 0, cz: -1 });
  assert.ok(warned.length > 0);
});

test('arena: wall between chunk A and B prevents crossing and falls back to open chunk pair', () => {
  // Wall on East edge of (0,0) -> blocks (0,0) <-> (1,0) even though both chunks are walkable
  const blocked = buildBlockedEdges([{ type: 'wall', cellX: 0, cellZ: 0, rotationY: 270, sectionId: 'root' }], 'root');
  assert.equal(chunksCanCross({ cx: 0, cz: 0 }, { cx: 1, cz: 0 }, blocked), false);
  assert.equal(chunksCanCross({ cx: 0, cz: 0 }, { cx: 0, cz: 1 }, blocked), true);

  const a = selectArena({
    leaderTile: { col: 0, row: 0 },
    enemyTile: { col: 4, row: 2 },
    fits: fitsSet([[0, 0], [1, 0], [0, 1]]),
    canCross: (c1, c2) => chunksCanCross(c1, c2, blocked),
  });
  assert.equal(a.method, 'other_axis');
  assert.deepEqual(a.b, { cx: 0, cz: 1 }, 'must not cross the east wall into (1,0)');
});

test('builder helper hasArenaSpaceAtTile rejects 1-chunk rooms boxed in by walls', () => {
  const blocked = buildBlockedEdges([
    { type: 'wall', cellX: 0, cellZ: 0, rotationY: 0, sectionId: 'root' },
    { type: 'wall', cellX: 0, cellZ: 0, rotationY: 90, sectionId: 'root' },
    { type: 'wall', cellX: 0, cellZ: 0, rotationY: 180, sectionId: 'root' },
    { type: 'wall', cellX: 0, cellZ: 0, rotationY: 270, sectionId: 'root' },
  ], 'root');
  const allFit = fitsSet([[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]);
  assert.equal(hasArenaSpaceAtTile({ col: 0, row: 0 }, allFit, blocked), false);

  const openSouth = buildBlockedEdges([
    { type: 'wall', cellX: 0, cellZ: 0, rotationY: 0, sectionId: 'root' },
    { type: 'wall', cellX: 0, cellZ: 0, rotationY: 90, sectionId: 'root' },
    { type: 'wall', cellX: 0, cellZ: 0, rotationY: 270, sectionId: 'root' },
  ], 'root');
  assert.equal(hasArenaSpaceAtTile({ col: 0, row: 0 }, allFit, openSouth), true);
});

// ---------------------------------------------------------------- placement
test('placement: follows the walking order (front walker stands in front)', () => {
  const arena = selectArena({ leaderTile: { col: 1, row: 0 }, enemyTile: { col: 4, row: 0 }, fits: () => true, warn: noWarn });
  const res = placeSide([
    { id: 'leader', col: 1, row: 0 },
    { id: 'f1', col: 0, row: 0 },
    { id: 'f2', col: -1, row: 0 },
  ], 'hero', arena);
  assert.deepEqual(res.get('leader'), { row: 0, lane: 1 });
  assert.deepEqual(res.get('f1'), { row: 1, lane: 1 });
  assert.deepEqual(res.get('f2'), { row: 2, lane: 1 });
});

test('placement: out-of-chunk tiles are clamped', () => {
  const arena = selectArena({ leaderTile: { col: 1, row: 0 }, enemyTile: { col: 4, row: 0 }, fits: () => true, warn: noWarn });
  const res = placeSide([{ id: 'x', col: -5, row: 9 }], 'hero', arena);
  assert.deepEqual(res.get('x'), { row: 2, lane: 2 });
});

test('placement collisions: hero -> same lane, further back on ties', () => {
  const arena = selectArena({ leaderTile: { col: 1, row: 0 }, enemyTile: { col: 4, row: 0 }, fits: () => true, warn: noWarn });
  const res = placeSide([
    { id: 'a', col: 0, row: 0 }, // row 1 lane 1
    { id: 'b', col: 0, row: 0 }, // collides -> row 2 lane 1 (same lane, further back)
    { id: 'c', col: 0, row: 0 }, // collides -> row 0 lane 1 (same lane, dist 1)
    { id: 'd', col: 0, row: 0 }, // -> dist 1 other lanes: (1,0) / (1,2) -> lane 0 first
  ], 'hero', arena);
  assert.deepEqual(res.get('a'), { row: 1, lane: 1 });
  assert.deepEqual(res.get('b'), { row: 2, lane: 1 });
  assert.deepEqual(res.get('c'), { row: 0, lane: 1 });
  assert.deepEqual(res.get('d'), { row: 1, lane: 0 });
});

test('placement collisions: enemy -> same lane, further front on ties', () => {
  const arena = selectArena({ leaderTile: { col: 1, row: 0 }, enemyTile: { col: 4, row: 0 }, fits: () => true, warn: noWarn });
  const res = placeSide([
    { id: 'a', col: 3, row: 0 }, // B local i=1 -> row 1
    { id: 'b', col: 3, row: 0 }, // -> row 0 lane 1 (front wins tie)
  ], 'enemy', arena);
  assert.deepEqual(res.get('a'), { row: 1, lane: 1 });
  assert.deepEqual(res.get('b'), { row: 0, lane: 1 });
});

test('placement: unique tiles for 6 enemies on the same spot', () => {
  const arena = selectArena({ leaderTile: { col: 1, row: 0 }, enemyTile: { col: 4, row: 0 }, fits: () => true, warn: noWarn });
  const res = placeSide(Array.from({ length: 6 }, (_, k) => ({ id: `e${k}`, col: 3, row: 0 })), 'enemy', arena);
  const keys = new Set([...res.values()].map(p => `${p.row},${p.lane}`));
  assert.equal(keys.size, 6);
});

// ---------------------------------------------------------------- detection
test('bresenham line endpoints and line of sight', () => {
  const line = bresenhamLine({ col: 0, row: 0 }, { col: 3, row: 1 });
  assert.deepEqual(line[0], { col: 0, row: 0 });
  assert.deepEqual(line[line.length - 1], { col: 3, row: 1 });
  const walk = (c: number, r: number) => !(c === 1 && r === 0);
  assert.equal(hasLineOfSight({ col: 0, row: 0 }, { col: 3, row: 0 }, walk), false);
  assert.equal(hasLineOfSight({ col: 0, row: 1 }, { col: 3, row: 1 }, walk), true);
});

test('enemySeesHeroes checks all party members (no wall blindspot from closer blocked ally)', () => {
  // Wall on East edge of (0,0) blocks col 1 <-> col 2 across rows -1..1
  const blocked = buildBlockedEdges([{ type: 'wall', cellX: 0, cellZ: 0, rotationY: 270, sectionId: 'root' }], 'root');
  const walk = () => true;
  const enemyPos = { col: 2, row: 0 };
  const closerBehindWall = { col: 1, row: 0 }; // dist 1, blocked by wall
  const furtherInSight = { col: 4, row: 0 };   // dist 2, open line of sight
  assert.equal(enemySeesHeroes(enemyPos, 3, [closerBehindWall], walk, blocked), false);
  assert.equal(enemySeesHeroes(enemyPos, 3, [closerBehindWall, furtherInSight], walk, blocked), true);
});

test('detection: first strike / ambush / tie resolution / fast distant scout ambush', () => {
  const walk = () => true;
  const base = { leader: { col: 0, row: 0 }, members: [{ col: 0, row: 0 }, { col: 0, row: -1 }], walkable: walk };
  // Hero INI 4 sees enemy at dist 4; enemy INI 3 doesn't
  assert.deepEqual(detectEncounter({ ...base, leaderIni: 4, enemies: [{ id: 'e', col: 4, row: 0, ini: 3 }] }),
    { triggerId: 'e', initiative: 'hero', kind: 'first_strike' });
  // Enemy behind the party sees the last member (ambush from behind)
  assert.deepEqual(detectEncounter({ ...base, leaderIni: 2, enemies: [{ id: 'e', col: 0, row: -4, ini: 3 }] }),
    { triggerId: 'e', initiative: 'enemy', kind: 'ambush' });
  // Both see -> higher INI wins, tie -> players
  assert.equal(detectEncounter({ ...base, leaderIni: 3, enemies: [{ id: 'e', col: 2, row: 0, ini: 5 }] })!.initiative, 'enemy');
  assert.equal(detectEncounter({ ...base, leaderIni: 5, enemies: [{ id: 'e', col: 2, row: 0, ini: 5 }] })!.initiative, 'hero');
  assert.equal(detectEncounter({ ...base, leaderIni: 4, enemies: [{ id: 'e', col: 9, row: 0, ini: 3 }] }), null);

  // Closer slow guard (seen by hero, INI 2) must NOT override a faster scout (INI 6) spotting the party
  const ambush = detectEncounter({
    ...base,
    leaderIni: 4,
    enemies: [
      { id: 'guard', col: 3, row: 0, ini: 2 },
      { id: 'scout', col: 5, row: 0, ini: 6 },
    ],
  });
  assert.deepEqual(ambush, { triggerId: 'scout', initiative: 'enemy', kind: 'ambush' });
});

test('enemy group: pure radius + wall-aware LOS, capped at 6, nearest first', () => {
  const pool = [
    { id: 't', col: 0, row: 0, ini: 3 },
    { id: 'near', col: 2, row: 0, ini: 3 },
    { id: 'far', col: 9, row: 0, ini: 3 },
  ];
  assert.deepEqual(selectEnemyGroup(pool[0], pool).map(e => e.id), ['t', 'near']);

  // Wall between col 1 and col 2 prevents pulling 'near' through the wall
  const blocked = buildBlockedEdges([{ type: 'wall', cellX: 0, cellZ: 0, rotationY: 270, sectionId: 'root' }], 'root');
  assert.deepEqual(
    selectEnemyGroup(pool[0], pool, { walkable: () => true, blockedEdges: blocked }).map(e => e.id),
    ['t']
  );

  const many = Array.from({ length: 9 }, (_, k) => ({ id: `e${k}`, col: k % 3, row: Math.floor(k / 3), ini: 3 }));
  assert.equal(selectEnemyGroup(many[0], many).length, 6);
});

test('respawn: newest breadcrumb outside all sight ranges, else oldest', () => {
  const trail = [{ col: -10, row: 0 }, { col: -6, row: 0 }, { col: -2, row: 0 }, { col: 0, row: 0 }];
  assert.deepEqual(chooseRespawnTile(trail, [{ col: 2, row: 0, ini: 4 }]), { col: -6, row: 0 });
  assert.deepEqual(chooseRespawnTile(trail, [{ col: 2, row: 0, ini: 50 }]), { col: -10, row: 0 });
});

// ---------------------------------------------------------------- tactical enemy formation
test('classifyTacticalEnemyRole maps archetypes, combat classes, ranged overrides, and tank stats', () => {
  assert.equal(classifyTacticalEnemyRole({ id: 'g', archetype: 'guard', attackRange: 'melee', def: 26, atk: 14 }), 'tank');
  assert.equal(classifyTacticalEnemyRole({ id: 'b', archetype: 'boss', attackRange: 'melee', def: 24, atk: 24 }), 'tank');
  assert.equal(classifyTacticalEnemyRole({ id: 't', combatClass: 'tank', attackRange: 'melee' }), 'tank');
  assert.equal(classifyTacticalEnemyRole({ id: 'm', archetype: 'brawler', attackRange: 'melee', def: 14, atk: 18 }), 'melee');
  assert.equal(classifyTacticalEnemyRole({ id: 's', archetype: 'scout', attackRange: 'melee', def: 10, atk: 15 }), 'melee');
  assert.equal(classifyTacticalEnemyRole({ id: 'r', archetype: 'ranged', attackRange: 'ranged' }), 'ranged');
  assert.equal(classifyTacticalEnemyRole({ id: 'mg', combatClass: 'mage', attackRange: 'ranged' }), 'ranged');
  assert.equal(classifyTacticalEnemyRole({ id: 'rb', archetype: 'boss', attackRange: 'ranged' }), 'ranged');
});

test('placeEnemiesTactically puts tanks front-center then flanks, melees in front when no tank, and ranged in back', () => {
  // 1 tank + 2 melees + 2 ranged: tank dead center front, melees flanking front, ranged in back row
  const mixed = placeEnemiesTactically([
    { id: 'archer1', archetype: 'ranged', attackRange: 'ranged', atk: 19 },
    { id: 'brawler1', archetype: 'brawler', attackRange: 'melee', maxHp: 90, def: 14, atk: 18 },
    { id: 'guard1', archetype: 'guard', attackRange: 'melee', maxHp: 115, def: 26, atk: 14 },
    { id: 'mage1', combatClass: 'mage', attackRange: 'ranged', atk: 22 },
    { id: 'scout1', archetype: 'scout', attackRange: 'melee', maxHp: 60, def: 10, atk: 15 },
  ]);
  assert.deepEqual(mixed.get('guard1'), { row: 0, lane: 1 });
  assert.deepEqual(mixed.get('brawler1'), { row: 0, lane: 0 });
  assert.deepEqual(mixed.get('scout1'), { row: 0, lane: 2 });
  assert.deepEqual(mixed.get('mage1'), { row: 2, lane: 1 });
  assert.deepEqual(mixed.get('archer1'), { row: 2, lane: 0 });

  // Multiple tanks fill front center -> left -> right
  const threeTanks = placeEnemiesTactically([
    { id: 't_low', archetype: 'guard', def: 24, maxHp: 100 },
    { id: 't_high', archetype: 'guard', def: 32, maxHp: 140 },
    { id: 't_mid', archetype: 'guard', def: 28, maxHp: 120 },
  ]);
  assert.deepEqual(threeTanks.get('t_high'), { row: 0, lane: 1 });
  assert.deepEqual(threeTanks.get('t_mid'), { row: 0, lane: 0 });
  assert.deepEqual(threeTanks.get('t_low'), { row: 0, lane: 2 });

  // No tank -> melee attackers step into front row, ranged stay in back row
  const noTank = placeEnemiesTactically([
    { id: 'r1', archetype: 'ranged', attackRange: 'ranged', atk: 17 },
    { id: 'e1', archetype: 'elite', attackRange: 'melee', maxHp: 140, def: 20, atk: 21 },
    { id: 'b1', archetype: 'brawler', attackRange: 'melee', maxHp: 85, def: 14, atk: 18 },
  ]);
  assert.deepEqual(noTank.get('e1'), { row: 0, lane: 1 });
  assert.deepEqual(noTank.get('b1'), { row: 0, lane: 0 });
  assert.deepEqual(noTank.get('r1'), { row: 2, lane: 1 });

  // Full 6-enemy group: zero collisions, overflow melee takes middle center behind tank
  const fullSix = placeEnemiesTactically([
    { id: 'tank', archetype: 'guard', def: 30, maxHp: 130 },
    { id: 'm1', archetype: 'elite', maxHp: 140, def: 20, atk: 22 },
    { id: 'm2', archetype: 'brawler', maxHp: 90, def: 14, atk: 18 },
    { id: 'm3', archetype: 'scout', maxHp: 60, def: 10, atk: 15 },
    { id: 'r1', archetype: 'ranged', attackRange: 'ranged', atk: 20 },
    { id: 'r2', archetype: 'ranged', attackRange: 'ranged', atk: 16 },
  ]);
  assert.equal(new Set([...fullSix.values()].map(p => `${p.row},${p.lane}`)).size, 6);
  assert.deepEqual(fullSix.get('tank'), { row: 0, lane: 1 });
  assert.deepEqual(fullSix.get('m1'), { row: 0, lane: 0 });
  assert.deepEqual(fullSix.get('m2'), { row: 0, lane: 2 });
  assert.deepEqual(fullSix.get('m3'), { row: 1, lane: 1 });
  assert.deepEqual(fullSix.get('r1'), { row: 2, lane: 1 });
  assert.deepEqual(fullSix.get('r2'), { row: 2, lane: 0 });
});

