import { describe, it, expect } from 'vitest';
import { pruneDeletedAssetsFromDungeons, pruneUnmountedChunks } from '../utils/dungeonCleanup';
import type { DungeonProject } from '../types';

function makeDungeon(overrides: Partial<DungeonProject> = {}): DungeonProject {
  return {
    id: 'd1',
    name: 'Dungeon 3',
    sections: [{ id: 'root', name: 'Abschnitt 1' }],
    chunkLibrary: [],
    placedChunks: [],
    placedProps: [],
    placedZones: [],
    npcLibrary: [],
    placedNpcs: [],
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

describe('dungeonCleanup', () => {
  it('prunes unmounted phantom chunks, clears dropped door links, and preserves valid door-to-zone links', () => {
    const stored = [
      { id: 'floor_ok', type: 'floor' as const, libraryId: 'a1', cellX: 0, cellZ: 0, rotationY: 0, sectionId: 'root' },
      { id: 'floor_phantom', type: 'floor' as const, libraryId: 'missing', cellX: 1, cellZ: 0, rotationY: 0, sectionId: 'root' },
      { id: 'door_a', type: 'door' as const, libraryId: 'd_ok', cellX: 2, cellZ: 0, rotationY: 0, sectionId: 'root', portalId: 'door_b', pairColorIndex: 0 },
      { id: 'door_b', type: 'door' as const, libraryId: 'd_missing', cellX: 0, cellZ: 0, rotationY: 0, sectionId: 'sec_2', portalId: 'door_a', pairColorIndex: 0 },
      { id: 'door_zone_linked', type: 'door' as const, libraryId: 'd_ok', cellX: 3, cellZ: 0, rotationY: 0, sectionId: 'root', portalId: 'zone_1', pairColorIndex: 1 },
    ];

    const mountedIds = new Set(['floor_ok', 'door_a', 'door_zone_linked']);
    const { kept, dropped } = pruneUnmountedChunks(stored, mountedIds);

    expect(dropped.map(d => d.id)).toEqual(['floor_phantom', 'door_b']);
    expect(kept).toHaveLength(3);
    expect(kept.find(c => c.id === 'floor_ok')).toBeDefined();
    const survivingDoor = kept.find(c => c.id === 'door_a');
    expect(survivingDoor?.portalId).toBeUndefined();
    expect(survivingDoor?.pairColorIndex).toBeUndefined();
    const zoneLinkedDoor = kept.find(c => c.id === 'door_zone_linked');
    expect(zoneLinkedDoor?.portalId).toBe('zone_1');
    expect(zoneLinkedDoor?.pairColorIndex).toBe(1);
  });

  it('prunes deleted 3D assets from placedChunks, placedZones portal links, placedProps, chunkLibrary, and base chunks across dungeons', () => {
    const d1 = makeDungeon({
      id: 'd1',
      baseFloor: { fileName: 'old.glb', assetId: 'model3d_deleted', scale: 1, offsetX: 0, offsetY: 0, offsetZ: 0, rotationY: 0 },
      chunkLibrary: [
        { id: 'model3d_deleted', type: 'floor', fileName: 'old.glb', fileSize: 100, assetId: 'model3d_deleted' },
        { id: 'model3d_keep', type: 'floor', fileName: 'path.glb', fileSize: 100, assetId: 'model3d_keep' },
      ],
      placedChunks: [
        { id: 'c1', type: 'floor', libraryId: 'model3d_deleted', cellX: 0, cellZ: 0, rotationY: 0, sectionId: 'root' },
        { id: 'c2', type: 'floor', libraryId: 'model3d_keep', cellX: 1, cellZ: 0, rotationY: 0, sectionId: 'root' },
        { id: 'door1', type: 'door', libraryId: 'model3d_deleted', cellX: 2, cellZ: 0, rotationY: 0, sectionId: 'root', portalId: 'door2', pairColorIndex: 1 },
        { id: 'door2', type: 'door', libraryId: 'model3d_keep', cellX: 3, cellZ: 0, rotationY: 0, sectionId: 'sec2', portalId: 'door1', pairColorIndex: 1 },
        { id: 'door3', type: 'door', libraryId: 'model3d_deleted', cellX: 4, cellZ: 0, rotationY: 0, sectionId: 'root', portalId: 'zone_p1', pairColorIndex: 2 },
      ],
      placedZones: [
        { id: 'zone_p1', kind: 'portal', triggerMode: 'walk_in', worldX: 0, worldZ: 0, width: 2, depth: 2, height: 2.5, rotationY: 0, sectionId: 'sec2', portalId: 'door3', pairColorIndex: 2 },
      ],
      placedProps: [
        { id: 'p1', kind: 'building', libraryId: 'model3d_deleted', worldX: 0, worldZ: 0, rotationY: 0, scale: 1, sectionId: 'root' },
        { id: 'p2', kind: 'prop', libraryId: 'model3d_keep', worldX: 1, worldZ: 1, rotationY: 0, scale: 1, sectionId: 'root' },
      ],
    });
    const d2 = makeDungeon({
      id: 'd2',
      placedChunks: [
        { id: 'c_other', type: 'floor', libraryId: 'model3d_keep', cellX: 0, cellZ: 0, rotationY: 0, sectionId: 'root' },
      ],
    });

    const { dungeons, changed } = pruneDeletedAssetsFromDungeons([d1, d2], [
      { id: 'model3d_deleted', fileUrl: 'model3d_deleted' },
    ]);

    expect(changed).toBe(true);
    expect(dungeons[1]).toBe(d2);
    expect(dungeons[0].baseFloor).toBeNull();
    expect(dungeons[0].chunkLibrary.map(e => e.id)).toEqual(['model3d_keep']);
    expect(dungeons[0].placedChunks.map(c => c.id)).toEqual(['c2', 'door2']);
    expect(dungeons[0].placedChunks.find(c => c.id === 'door2')?.portalId).toBeUndefined();
    expect(dungeons[0].placedZones?.[0].portalId).toBeUndefined();
    expect(dungeons[0].placedZones?.[0].pairColorIndex).toBeUndefined();
    expect(dungeons[0].placedProps?.map(p => p.id)).toEqual(['p2']);
  });
});
