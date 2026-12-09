import { describe, expect, it } from 'vitest';
import {
  buildBlockedEdges,
  canStepBetween,
  collectFigureBlockedTiles,
  computePropBlockedTiles,
  edgeKey,
  findApproachPathToTile,
  findDungeonPath,
  tileKey,
} from '../utils/dungeonPathfinding';
import { getEffectiveAssignment, inferDungeonAssetType } from '../utils/assetUtils';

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

describe('Free-placed 3D buildings & props collision and classification', () => {
  it('blocks overlapped tiles for a centered cottage while keeping outer walkway tiles walkable', () => {
    const walkable = makeFloorGrid([[0, 0]]);
    // Cottage ~4.15m x 4.17m centered on (0,0) -> halfX=2.08, halfZ=2.08
    const blocked = computePropBlockedTiles(
      [{ worldX: 0, worldZ: 0, halfX: 2.08, halfZ: 2.08, rotationY: 0, blocksMovement: true }],
      walkable
    );
    expect(blocked.has(tileKey(0, 0))).toBe(true);
    expect(blocked.has(tileKey(1, 0))).toBe(false);
    expect(blocked.has(tileKey(-1, 0))).toBe(false);
    expect(blocked.has(tileKey(0, 1))).toBe(false);
    expect(blocked.has(tileKey(0, -1))).toBe(false);

    // Path routes cleanly around the cottage from (-1, 0) to (1, 0)
    const path = findDungeonPath({ col: -1, row: 0 }, { col: 1, row: 0 }, walkable, new Set(), { occupied: blocked });
    expect(path.length).toBeGreaterThan(2);
    expect(path).not.toContainEqual({ col: 0, row: 0 });
    expect(path[path.length - 1]).toEqual({ col: 1, row: 0 });
  });

  it('respects rotated OBB footprints and non-blocking props', () => {
    const walkable = makeFloorGrid([[0, 0], [1, 0]]);
    const tileSize = 8.0 / 3;
    // Long rectangular obstacle oriented along Z after 90° rotation
    const blocked = computePropBlockedTiles(
      [
        { worldX: tileSize, worldZ: 0, halfX: 2.8, halfZ: 0.4, rotationY: 90, blocksMovement: true },
        { worldX: 0, worldZ: 0, halfX: 1.5, halfZ: 1.5, rotationY: 0, blocksMovement: false },
      ],
      walkable,
      tileSize
    );
    expect(blocked.has(tileKey(1, 0))).toBe(true);
    expect(blocked.has(tileKey(1, 1))).toBe(true);
    expect(blocked.has(tileKey(1, -1))).toBe(true);
    // Should not spill into (0, 0) or (2, 0) since narrow dimension is along X after 90° rotation
    expect(blocked.has(tileKey(0, 0))).toBe(false);
    expect(blocked.has(tileKey(2, 0))).toBe(false);
  });

  it('classifies building and prop GLB filenames accurately and detects dungeon prop assignments', () => {
    expect(inferDungeonAssetType('medieval cottage 3d model.glb')).toBe('building');
    expect(inferDungeonAssetType('treasure chest 3d model.glb')).toBe('prop');
    expect(inferDungeonAssetType('stone_wall_8m.glb')).toBe('wall');
    expect(inferDungeonAssetType('wooden_door.glb')).toBe('door');
    expect(inferDungeonAssetType('dungeon_floor_8x8.glb')).toBe('floor');

    const asset = {
      id: 'model3d_cottage',
      name: 'medieval cottage 3d model',
      category: 'dungeon_3d' as const,
      fileUrl: 'model3d_cottage',
      assetType: 'model' as const,
      dungeonChunkType: 'building' as const,
      createdAt: 1,
    };
    const dungeon = {
      id: 'd1',
      name: 'Dorfplatz',
      sections: [{ id: 'root', name: 'Abschnitt 1' }],
      chunkLibrary: [],
      placedChunks: [],
      placedProps: [{
        id: 'ppl_1',
        kind: 'building' as const,
        libraryId: 'model3d_cottage',
        worldX: 0,
        worldZ: 0,
        rotationY: 0,
      }],
      npcLibrary: [],
      placedNpcs: [],
      createdAt: 1,
      updatedAt: 1,
    };
    const assigned = getEffectiveAssignment(asset, [], [], [], [], [dungeon]);
    expect(assigned).toEqual({
      type: 'dungeon_chunk',
      targetId: 'd1',
      targetName: 'Dorfplatz',
    });
  });
});

describe('NPC & character tile collision and click-to-approach', () => {
  it('blocks village NPCs and placed story characters in the active section, but not enemies or other sections', () => {
    const blocked = collectFigureBlockedTiles(
      [
        { kind: 'npc', col: 1, row: 0, sectionId: 'root' },
        { kind: 'character', col: 2, row: 1, sectionId: 'root' },
        { kind: 'enemy', col: 3, row: 0, sectionId: 'root' },
        { kind: 'npc', col: 0, row: 1, sectionId: 'sec_2' },
      ],
      'root'
    );
    expect(blocked.has(tileKey(1, 0))).toBe(true);
    expect(blocked.has(tileKey(2, 1))).toBe(true);
    expect(blocked.has(tileKey(3, 0))).toBe(false);
    expect(blocked.has(tileKey(0, 1))).toBe(false);
  });

  it('walks to the nearest free adjacent tile when clicking directly on an NPC or character', () => {
    const walkable = makeFloorGrid([[0, 0], [1, 0]]);
    const blockedTiles = collectFigureBlockedTiles(
      [
        { kind: 'npc', col: 3, row: 0, sectionId: 'root' },
        { kind: 'character', col: 1, row: 0, sectionId: 'root' },
      ],
      'root'
    );

    const res = findApproachPathToTile(
      { col: -1, row: 0 },
      { col: 3, row: 0 },
      walkable,
      new Set(),
      blockedTiles
    );
    expect(res).not.toBeNull();
    expect(res!.alreadyAdjacent).toBe(false);
    // Must stop on (2, 0) directly in front of the NPC without ever stepping onto (1, 0) or (3, 0)
    expect(res!.approachTile).toEqual({ col: 2, row: 0 });
    expect(res!.path[res!.path.length - 1]).toEqual({ col: 2, row: 0 });
    expect(res!.path).not.toContainEqual({ col: 1, row: 0 });
    expect(res!.path).not.toContainEqual({ col: 3, row: 0 });
  });

  it('reports alreadyAdjacent when standing beside the NPC and never picks a tile behind a wall', () => {
    const walkable = makeFloorGrid([[0, 0], [1, 0]]);
    // Dividing wall between col 1 and col 2
    const blockedEdges = buildBlockedEdges(
      [{ type: 'wall', cellX: 0, cellZ: 0, rotationY: 270 }],
      'root'
    );
    const blockedTiles = new Set([tileKey(2, 0)]);

    // Standing at (1, 0) across the wall from NPC at (2, 0): NOT adjacent across the wall and unreachable
    const acrossWall = findApproachPathToTile(
      { col: 1, row: 0 },
      { col: 2, row: 0 },
      walkable,
      blockedEdges,
      blockedTiles
    );
    expect(acrossWall).toBeNull();

    // Standing at (3, 0) on the same side of the wall as NPC at (2, 0): alreadyAdjacent
    const sameSide = findApproachPathToTile(
      { col: 3, row: 0 },
      { col: 2, row: 0 },
      walkable,
      blockedEdges,
      blockedTiles
    );
    expect(sameSide).toEqual({
      alreadyAdjacent: true,
      approachTile: { col: 3, row: 0 },
      path: [],
    });
  });

  it('skips blocked neighbor tiles around an NPC and picks an unobstructed side', () => {
    const walkable = makeFloorGrid([[0, 0]]);
    // NPC at (0, 0), front tile (-1, 0) blocked by a prop
    const blockedTiles = new Set([tileKey(0, 0), tileKey(-1, 0)]);
    const res = findApproachPathToTile(
      { col: -1, row: -1 },
      { col: 0, row: 0 },
      walkable,
      new Set(),
      blockedTiles
    );
    expect(res).not.toBeNull();
    expect(res!.approachTile).toEqual({ col: 0, row: -1 });
    expect(res!.path).toEqual([{ col: 0, row: -1 }]);
  });
});
