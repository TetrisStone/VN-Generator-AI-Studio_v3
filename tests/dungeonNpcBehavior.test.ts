import { describe, expect, it } from 'vitest';
import type { DungeonNpcPlacement } from '../types';
import { buildBlockedEdges, tileKey } from '../utils/dungeonPathfinding';
import {
  advancePatrolIndex,
  buildDuplicatedNpcPlacement,
  buildPatrolStops,
  clampNpcScale,
  computePatrolPreviewSegments,
  createNpcRuntimeState,
  dampAngle,
  pickWanderPath,
  resolveNpcExploreClips,
  resolveNpcRestingClip,
  stepNpcRuntime,
} from '../utils/dungeonNpcBehavior';

function makeGrid(minCol: number, maxCol: number, minRow: number, maxRow: number): Set<string> {
  const s = new Set<string>();
  for (let c = minCol; c <= maxCol; c++) {
    for (let r = minRow; r <= maxRow; r++) {
      s.add(tileKey(c, r));
    }
  }
  return s;
}

function makeNpc(overrides: Partial<DungeonNpcPlacement> = {}): DungeonNpcPlacement {
  return {
    id: 'npc_1',
    kind: 'npc',
    libraryId: 'lib_1',
    col: 0,
    row: 0,
    rotationY: 0,
    ...overrides,
  };
}

describe('NPC exploration clip resolution', () => {
  it('resolves sit, walk, idle override, and fallbacks cleanly', () => {
    const clips = ['Idle_Stand', 'Sitting_Bench', 'Walk_Casual', 'Run_Sprint', 'Smith_Hammer'];
    const resolved = resolveNpcExploreClips(clips, undefined, { idleClipOverride: 'Smith_Hammer' });

    expect(resolved.hasSitClip).toBe(true);
    expect(resolved.hasMoveClip).toBe(true);
    expect(resolved.sit).toBe('Sitting_Bench');
    expect(resolved.move).toBe('Walk_Casual');
    expect(resolved.idle).toBe('Smith_Hammer');
    expect(resolved.baseIdle).toBe('Idle_Stand');

    expect(resolveNpcRestingClip(resolved, 'idle')).toBe('Smith_Hammer');
    expect(resolveNpcRestingClip(resolved, 'sit')).toBe('Sitting_Bench');
    expect(resolveNpcRestingClip(resolved, 'wander')).toBe('Idle_Stand');
    expect(resolveNpcRestingClip(resolved, 'patrol')).toBe('Idle_Stand');
  });

  it('falls back from walk to run and from missing sit clip to idle', () => {
    const clips = ['Stand', 'Sprint_Run'];
    const resolved = resolveNpcExploreClips(clips);

    expect(resolved.hasSitClip).toBe(false);
    expect(resolved.hasMoveClip).toBe(true);
    expect(resolved.move).toBe('Sprint_Run');
    expect(resolveNpcRestingClip(resolved, 'sit')).toBe('Stand');
  });
});

describe('Wander path selection', () => {
  it('stays within wanderRadius and respects walls and occupied tiles', () => {
    const walkable = makeGrid(-4, 4, -4, 4);
    // Wall on east edge of chunk (0,0) blocks crossing col 1 -> col 2
    const blockedEdges = buildBlockedEdges(
      [{ type: 'wall', cellX: 0, cellZ: 0, rotationY: 270 }],
      'root'
    );
    const occupied = new Set<string>([tileKey(0, 1), tileKey(1, 0)]);

    for (let seed = 0; seed < 20; seed++) {
      let s = seed + 1;
      const rng = () => {
        s = (s * 16807) % 2147483647;
        return (s - 1) / 2147483646;
      };
      const path = pickWanderPath({ col: 0, row: 0 }, { col: 0, row: 0 }, 2, walkable, blockedEdges, occupied, rng);
      expect(path.length).toBeGreaterThan(0);
      const dest = path[path.length - 1];
      expect(Math.hypot(dest.col, dest.row)).toBeLessThanOrEqual(2.06);
      for (const step of path) {
        expect(occupied.has(tileKey(step.col, step.row))).toBe(false);
      }
    }
  });

  it('returns empty path when completely boxed in', () => {
    const walkable = makeGrid(-1, 1, -1, 1);
    const occupied = new Set<string>([
      tileKey(1, 0),
      tileKey(-1, 0),
      tileKey(0, 1),
      tileKey(0, -1),
    ]);
    const path = pickWanderPath({ col: 0, row: 0 }, { col: 0, row: 0 }, 1, walkable, new Set(), occupied);
    expect(path).toEqual([]);
  });
});

describe('Patrol stops and traversal order', () => {
  it('deduplicates consecutive stops and supports loop and pingpong modes', () => {
    const stops = buildPatrolStops({ col: 0, row: 0 }, [
      { col: 0, row: 0 },
      { col: 2, row: 0 },
      { col: 2, row: 0 },
      { col: 2, row: 2 },
      { col: 0, row: 0 },
    ]);
    expect(stops).toEqual([
      { col: 0, row: 0 },
      { col: 2, row: 0, pauseSec: undefined },
      { col: 2, row: 2, pauseSec: undefined },
    ]);

    // Circular loop: 0 -> 1 -> 2 -> 0
    expect(advancePatrolIndex(0, 1, 3, 'loop')).toEqual({ nextIndex: 1, nextDir: 1 });
    expect(advancePatrolIndex(2, 1, 3, 'loop')).toEqual({ nextIndex: 0, nextDir: 1 });

    // Pingpong: 0 -> 1 -> 2 -> 1 -> 0 -> 1
    expect(advancePatrolIndex(0, 1, 3, 'pingpong')).toEqual({ nextIndex: 1, nextDir: 1 });
    expect(advancePatrolIndex(2, 1, 3, 'pingpong')).toEqual({ nextIndex: 1, nextDir: -1 });
    expect(advancePatrolIndex(0, -1, 3, 'pingpong')).toEqual({ nextIndex: 1, nextDir: 1 });
  });

  it('computes A* preview segments for patrol routes in editor', () => {
    const walkable = makeGrid(0, 3, 0, 3);
    const loopSegs = computePatrolPreviewSegments(
      { col: 0, row: 0 },
      [{ col: 2, row: 0 }, { col: 2, row: 2 }],
      'loop',
      walkable,
      new Set()
    );
    expect(loopSegs).toHaveLength(3);
    expect(loopSegs.every(s => s.reachable)).toBe(true);

    const ppSegs = computePatrolPreviewSegments(
      { col: 0, row: 0 },
      [{ col: 2, row: 0 }, { col: 2, row: 2 }],
      'pingpong',
      walkable,
      new Set()
    );
    expect(ppSegs).toHaveLength(2);
  });
});

describe('NPC runtime state machine', () => {
  it('walks along patrol waypoints, triggers movedTile on arrivals, and pauses during dialogue/battle', () => {
    const walkable = makeGrid(0, 4, 0, 2);
    const npc = makeNpc({
      kind: 'enemy',
      behaviorMode: 'patrol',
      patrolWaypoints: [{ col: 2, row: 0 }],
      patrolLoop: 'pingpong',
      moveSpeed: 2.0,
      pauseMinSec: 0.5,
      pauseMaxSec: 0.5,
    });
    const tileSize = 2.0;
    const rt = createNpcRuntimeState(npc, tileSize, () => 0);
    rt.waitRemaining = 0;

    // Step 1: starts moving toward (1, 0)
    const startRes = stepNpcRuntime(rt, npc, {
      delta: 0.1,
      tileSize,
      walkable,
      blockedEdges: new Set(),
      occupiedTiles: new Set(),
      rng: () => 0,
    });
    expect(startRes.isMoving).toBe(true);

    // Pause mid-walk (dialogue/battle) -> stays still & turns toward player
    const pausedRes = stepNpcRuntime(rt, npc, {
      delta: 0.1,
      tileSize,
      walkable,
      blockedEdges: new Set(),
      occupiedTiles: new Set(),
      paused: true,
      faceTargetWorld: { x: 0, z: 4 },
    });
    expect(pausedRes.isMoving).toBe(false);
    expect(pausedRes.movedTile).toBe(false);

    // Advance until NPC reaches waypoint (2, 0)
    let tileMoves = 0;
    let arrived = false;
    for (let i = 0; i < 60; i++) {
      const r = stepNpcRuntime(rt, npc, {
        delta: 0.1,
        tileSize,
        walkable,
        blockedEdges: new Set(),
        occupiedTiles: new Set(),
        rng: () => 0,
      });
      if (r.movedTile) tileMoves++;
      if (r.arrivedAtStop) {
        arrived = true;
        break;
      }
    }
    expect(arrived).toBe(true);
    expect(tileMoves).toBe(2);
    expect(rt.tile).toEqual({ col: 2, row: 0 });
    expect(rt.phase).toBe('idle_wait');
  });

  it('waits cleanly when the next tile becomes occupied mid-walk instead of clipping through', () => {
    const walkable = makeGrid(0, 3, 0, 0);
    const npc = makeNpc({
      behaviorMode: 'patrol',
      patrolWaypoints: [{ col: 2, row: 0 }],
      moveSpeed: 2.0,
      pauseMinSec: 0,
      pauseMaxSec: 0,
    });
    const rt = createNpcRuntimeState(npc, 1.0, () => 0);
    rt.waitRemaining = 0;

    // Start moving from (0,0) -> (1,0) -> (2,0)
    stepNpcRuntime(rt, npc, {
      delta: 0.05,
      tileSize: 1.0,
      walkable,
      blockedEdges: new Set(),
      occupiedTiles: new Set(),
    });
    // Now block (2,0) right as the NPC arrives on (1,0)
    let lastRes = { movedTile: false, isMoving: false, arrivedAtStop: false };
    for (let i = 0; i < 20; i++) {
      lastRes = stepNpcRuntime(rt, npc, {
        delta: 0.1,
        tileSize: 1.0,
        walkable,
        blockedEdges: new Set(),
        occupiedTiles: new Set([tileKey(2, 0)]),
      });
      if (lastRes.movedTile) break;
    }
    expect(rt.tile).toEqual({ col: 1, row: 0 });
    expect(rt.phase).toBe('idle_wait');
    expect(lastRes.isMoving).toBe(false);
  });

  it('interpolates angles along the shortest arc across +/-PI', () => {
    const nearPosPi = Math.PI - 0.1;
    const nearNegPi = -Math.PI + 0.1;
    const mid = dampAngle(nearPosPi, nearNegPi, 10, 0.05);
    // Should step slightly above +PI (crossing boundary) rather than spinning backward through 0
    expect(mid).toBeGreaterThan(nearPosPi);
  });

  it('clamps NPC/enemy placement scale cleanly into [0.2, 4.0] with 1.0 default', () => {
    expect(clampNpcScale(undefined)).toBe(1.0);
    expect(clampNpcScale(Number.NaN)).toBe(1.0);
    expect(clampNpcScale(0.05)).toBe(0.2);
    expect(clampNpcScale(9.5)).toBe(4.0);
    expect(clampNpcScale(1.356)).toBe(1.36);
  });

  it('duplicates an NPC/enemy placement preserving scale, behavior, dialogue & offsets while resetting patrol waypoints', () => {
    const src: DungeonNpcPlacement = makeNpc({
      id: 'npc_orig',
      kind: 'enemy',
      enemyTemplateId: 'tpl_bandit',
      col: 1,
      row: 2,
      rotationY: 135,
      scale: 1.45,
      behaviorMode: 'sit',
      sitOffsetX: 0.1,
      sitOffsetY: -0.2,
      sitOffsetZ: 0.3,
      npcName: 'Wache',
      barkLines: ['Halt!', 'Weitergehen.'],
      patrolWaypoints: [{ col: 3, row: 2 }],
    });
    const dup = buildDuplicatedNpcPlacement(src, {
      id: 'npc_copy',
      col: 5,
      row: 6,
      rotationY: 225,
      scale: 1.6,
      sectionId: 'tavern',
    });
    expect(dup.id).toBe('npc_copy');
    expect(dup.col).toBe(5);
    expect(dup.row).toBe(6);
    expect(dup.rotationY).toBe(225);
    expect(dup.scale).toBe(1.6);
    expect(dup.sectionId).toBe('tavern');
    expect(dup.kind).toBe('enemy');
    expect(dup.enemyTemplateId).toBe('tpl_bandit');
    expect(dup.behaviorMode).toBe('sit');
    expect(dup.sitOffsetY).toBe(-0.2);
    expect(dup.npcName).toBe('Wache');
    expect(dup.barkLines).toEqual(['Halt!', 'Weitergehen.']);
    expect(dup.barkLines).not.toBe(src.barkLines);
    expect(dup.patrolWaypoints).toBeUndefined();
  });
});
