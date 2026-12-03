// Pure functions: initiative range, line of sight, initiative decision,
// enemy group selection and defeat respawn tile (sections 2 + 12).
import { ENEMY_GROUP_RADIUS, MAX_ENEMIES } from './config';
import type { Side } from './types';

export interface Tile {
  col: number;
  row: number;
}

/** Walkability predicate, already scoped to the current section */
export type WalkableFn = (col: number, row: number) => boolean;

export interface EnemyCandidate extends Tile {
  id: string;
  ini: number;
  groupId?: string;
}

export function tileDist(a: Tile, b: Tile): number {
  return Math.hypot(a.col - b.col, a.row - b.row);
}

/** All tiles on the Bresenham line from a to b (both inclusive) */
export function bresenhamLine(a: Tile, b: Tile): Tile[] {
  const out: Tile[] = [];
  let x0 = a.col;
  let y0 = a.row;
  const x1 = b.col;
  const y1 = b.row;
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  // guard against non-integer input
  for (let guard = 0; guard < 10000; guard++) {
    out.push({ col: x0, row: y0 });
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x0 += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y0 += sy;
    }
  }
  return out;
}

import { edgeKey } from '../utils/dungeonPathfinding';

function stepBlocked(a: Tile, b: Tile, walkable: WalkableFn, blockedEdges?: ReadonlySet<string>): boolean {
  if (!walkable(b.col, b.row)) return true;
  if (!blockedEdges || blockedEdges.size === 0) return false;
  const dc = b.col - a.col;
  const dr = b.row - a.row;
  if (Math.abs(dc) + Math.abs(dr) === 1) {
    return blockedEdges.has(edgeKey(a, b));
  }
  if (Math.abs(dc) === 1 && Math.abs(dr) === 1) {
    // Diagonal Bresenham step: blocked if both orthogonal corner passages are blocked by walls/doors
    const mid1 = { col: a.col + dc, row: a.row };
    const mid2 = { col: a.col, row: a.row + dr };
    const path1Clear = walkable(mid1.col, mid1.row) && !blockedEdges.has(edgeKey(a, mid1)) && !blockedEdges.has(edgeKey(mid1, b));
    const path2Clear = walkable(mid2.col, mid2.row) && !blockedEdges.has(edgeKey(a, mid2)) && !blockedEdges.has(edgeKey(mid2, b));
    return !path1Clear && !path2Clear;
  }
  return false;
}

export function hasLineOfSight(
  a: Tile,
  b: Tile,
  walkable: WalkableFn,
  blockedEdges?: ReadonlySet<string>
): boolean {
  const line = bresenhamLine(a, b);
  if (line.length === 0 || !walkable(line[0].col, line[0].row)) return false;
  for (let i = 1; i < line.length; i++) {
    if (stepBlocked(line[i - 1], line[i], walkable, blockedEdges)) return false;
  }
  return true;
}

export function heroesSeeEnemy(
  leader: Tile,
  leaderIni: number,
  enemy: Tile,
  walkable: WalkableFn,
  blockedEdges?: ReadonlySet<string>
): boolean {
  return tileDist(leader, enemy) <= leaderIni && hasLineOfSight(leader, enemy, walkable, blockedEdges);
}

/** True when ANY party member is within `enemyIni` and has unobstructed line of sight */
export function enemySeesHeroes(
  enemy: Tile,
  enemyIni: number,
  members: Tile[],
  walkable: WalkableFn,
  blockedEdges?: ReadonlySet<string>
): boolean {
  return members.some(
    m => tileDist(enemy, m) <= enemyIni && hasLineOfSight(enemy, m, walkable, blockedEdges)
  );
}

export interface EncounterInput {
  leader: Tile;
  leaderIni: number;
  /** All party members incl. leader and Spark */
  members: Tile[];
  /** Only enemies of the current section that are not defeated */
  enemies: EnemyCandidate[];
  walkable: WalkableFn;
  /** Wall/door impassable tile edges in the current section */
  blockedEdges?: ReadonlySet<string>;
}

export interface Encounter {
  triggerId: string;
  initiative: Side;
  kind: 'first_strike' | 'ambush';
}

/** Section 2.2/2.3. Returns null when nobody sees anybody. */
export function detectEncounter(input: EncounterInput): Encounter | null {
  const { leader, leaderIni, members, enemies, walkable, blockedEdges } = input;
  const seenByHeroes: EnemyCandidate[] = [];
  const seeingHeroes: EnemyCandidate[] = [];
  for (const e of enemies) {
    if (heroesSeeEnemy(leader, leaderIni, e, walkable, blockedEdges)) seenByHeroes.push(e);
    if (enemySeesHeroes(e, e.ini, members, walkable, blockedEdges)) seeingHeroes.push(e);
  }
  if (seenByHeroes.length === 0 && seeingHeroes.length === 0) return null;

  const nearest = (list: EnemyCandidate[]) =>
    [...list].sort((a, b) => tileDist(leader, a) - tileDist(leader, b) || a.id.localeCompare(b.id))[0];

  if (seeingHeroes.length === 0) {
    return { triggerId: nearest(seenByHeroes).id, initiative: 'hero', kind: 'first_strike' };
  }
  if (seenByHeroes.length === 0) {
    return { triggerId: nearest(seeingHeroes).id, initiative: 'enemy', kind: 'ambush' };
  }
  // Both sides see enemies in the same step: compare leaderIni against the fastest enemy
  // that actually spotted the party (ties -> players win first strike).
  const fastestAmbusher = [...seeingHeroes].sort(
    (a, b) => b.ini - a.ini || tileDist(leader, a) - tileDist(leader, b) || a.id.localeCompare(b.id)
  )[0];
  const heroesWin = leaderIni >= fastestAmbusher.ini;
  if (heroesWin) {
    return {
      triggerId: nearest(seenByHeroes).id,
      initiative: 'hero',
      kind: 'first_strike',
    };
  }
  return {
    triggerId: fastestAmbusher.id,
    initiative: 'enemy',
    kind: 'ambush',
  };
}

export interface EnemyGroupOptions {
  walkable?: WalkableFn;
  blockedEdges?: ReadonlySet<string>;
}

/**
 * Section 2.4: participating enemies. `pool` = enemies of the same section
 * that are not defeated. Always radius-based (`ENEMY_GROUP_RADIUS`) with
 * optional wall/LOS check so enemies behind walls are never pulled in.
 * Result is sorted nearest-to-trigger first and capped at MAX_ENEMIES.
 */
export function selectEnemyGroup(
  trigger: EnemyCandidate,
  pool: EnemyCandidate[],
  options?: EnemyGroupOptions
): EnemyCandidate[] {
  const all = pool.some(p => p.id === trigger.id) ? pool : [trigger, ...pool];
  const members = all.filter(e => {
    if (e.id === trigger.id) return true;
    if (tileDist(e, trigger) > ENEMY_GROUP_RADIUS) return false;
    if (options?.walkable) {
      return hasLineOfSight(trigger, e, options.walkable, options.blockedEdges);
    }
    return true;
  });
  return members
    .sort((a, b) => tileDist(a, trigger) - tileDist(b, trigger) || a.id.localeCompare(b.id))
    .slice(0, MAX_ENEMIES);
}

/**
 * Section 12 (defeat): the most recent breadcrumb outside the sight range of
 * all involved enemies; otherwise the oldest tile of the trail.
 * `trail` is ordered oldest -> newest.
 */
export function chooseRespawnTile(trail: Tile[], enemies: Array<Tile & { ini: number }>): Tile | null {
  if (trail.length === 0) return null;
  for (let k = trail.length - 1; k >= 0; k--) {
    const t = trail[k];
    if (enemies.every(e => tileDist(t, e) > e.ini)) return t;
  }
  return trail[0];
}
