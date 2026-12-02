import { describe, expect, it } from 'vitest';
import {
  buildBlockedEdges,
  canStepBetween,
  edgeKey,
  findDungeonPath,
  tileKey,
} from '../utils/dungeonPathfinding';

function makeFloorGrid(cells: Array<[number, number]>): Set<string> {
  const keys = new Set<string>();
  for (const [cx, cz] of cells) {
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        keys.add(tileKey(cx * 3 + i, cz * 3 + j));
      }
    }
  }
  return keys;
}

describe('Dungeon wall-aware pathfinding', () => {
  it('blocks transitions across wall and door edges between adjacent floor chunks', () => {
    // Two adjacent floor chunks: (0,0) and (1,0), separated by an east wall on (0,0) (rot 270)
    const walkable = makeFloorGrid([[0, 0], [1, 0]]);
    const blocked = buildBlockedEdges(
      [{ type: 'wall', cellX: 0, cellZ: 0, rotationY: 270 }],
      'root'
    );

    // Direct step across the wall edge (col 1 -> col 2) must be blocked for all 3 rows
    for (const r of [-1, 0, 1]) {
      expect(canStepBetween({ col: 1, row: r }, { col: 2, row: r }, walkable, blocked)).toBe(false);
    }

    // No path should cross the dividing wall when no detour exists
    const direct = findDungeonPath({ col: 0, row: 0 }, { col: 3, row: 0 }, walkable, blocked);
    expect(direct).toEqual([]);
  });

  it('routes around an interior wall instead of walking straight into it', () => {
    // 2x2 chunk room: (0,0), (1,0), (0,1), (1,1) with a dividing wall between (0,0) and (1,0)
    const walkable = makeFloorGrid([[0, 0], [1, 0], [0, 1], [1, 1]]);
    const blocked = buildBlockedEdges(
      [{ type: 'wall', cellX: 0, cellZ: 0, rotationY: 270 }],
      'root'
    );

    const path = findDungeonPath({ col: 0, row: 0 }, { col: 3, row: 0 }, walkable, blocked);
    expect(path.length).toBeGreaterThan(3);
    expect(path[path.length - 1]).toEqual({ col: 3, row: 0 });

    // Verify every single step along the returned path is valid and never crosses a blocked edge
    let prev = { col: 0, row: 0 };
    for (const step of path) {
      expect(canStepBetween(prev, step, walkable, blocked)).toBe(true);
      expect(blocked.has(edgeKey(prev, step))).toBe(false);
      prev = step;
    }
  });

  it('prefers smooth, low-turn corridor-center paths around an L-bend', () => {
    // L-shaped corridor: (0,0) -> (1,0) -> (1,1)
    const walkable = makeFloorGrid([[0, 0], [1, 0], [1, 1]]);
    const path = findDungeonPath({ col: 0, row: 0 }, { col: 3, row: 3 }, walkable);

    expect(path.length).toBe(6); // Optimal Manhattan distance is 6
    expect(path[path.length - 1]).toEqual({ col: 3, row: 3 });

    // Count direction changes: optimal L-bend through center has only 1 turn (not wall-hugging zig-zags)
    let turns = 0;
    let prev = { col: 0, row: 0 };
    let prevDir: string | null = null;
    for (const step of path) {
      const dir = `${step.col - prev.col},${step.row - prev.row}`;
      if (prevDir && dir !== prevDir) turns++;
      prevDir = dir;
      prev = step;
    }
    expect(turns).toBe(1);
    // Should pass through the corridor center (3, 0) rather than scraping outer wall (4, -1)
    expect(path).toContainEqual({ col: 3, row: 0 });
  });

  it('avoids stationary occupied NPC tiles along the way', () => {
    const walkable = makeFloorGrid([[0, 0], [1, 0]]);
    const occupied = new Set([tileKey(1, 0)]);

    const path = findDungeonPath({ col: 0, row: 0 }, { col: 2, row: 0 }, walkable, new Set(), { occupied });
    expect(path.length).toBeGreaterThan(2);
    expect(path).not.toContainEqual({ col: 1, row: 0 });
    expect(path[path.length - 1]).toEqual({ col: 2, row: 0 });
  });
});
