import type { AssetItem, DungeonBaseGLB, DungeonProject } from '../types';

/**
 * Keeps only chunks whose 3D model actually mounted in the scene and clears
 * dangling portal links on surviving doors whose partner chunk was dropped
 * (while preserving valid links to portal zones).
 */
export function pruneUnmountedChunks<
  T extends { id: string; portalId?: string; pairColorIndex?: number }
>(stored: T[], mountedIds: ReadonlySet<string>): { kept: T[]; dropped: T[] } {
  const dropped: T[] = [];
  const droppedIds = new Set<string>();
  for (const item of stored) {
    if (!mountedIds.has(item.id)) {
      dropped.push(item);
      droppedIds.add(item.id);
    }
  }
  const kept: T[] = [];
  for (const item of stored) {
    if (mountedIds.has(item.id)) {
      kept.push(
        item.portalId && droppedIds.has(item.portalId)
          ? { ...item, portalId: undefined, pairColorIndex: undefined }
          : item
      );
    }
  }
  return { kept, dropped };
}

function matchesRemovedKey(ref: string | undefined, removedKeys: ReadonlySet<string>): boolean {
  return !!ref && removedKeys.has(ref);
}

function clearBaseIfRemoved(
  base: DungeonBaseGLB | null | undefined,
  removedKeys: ReadonlySet<string>
): DungeonBaseGLB | null | undefined {
  if (!base) return base;
  if (matchesRemovedKey(base.assetId, removedKeys)) return null;
  return base;
}

/**
 * Removes placements (chunks, props, base chunks, local library entries) that
 * reference deleted project-wide 3D assets across all dungeons so no invisible
 * phantom chunks can remain and permanently block grid cells.
 */
export function pruneDeletedAssetsFromDungeons(
  dungeons: DungeonProject[],
  removedAssets: Array<Pick<AssetItem, 'id' | 'fileUrl'>>
): { dungeons: DungeonProject[]; changed: boolean } {
  if (removedAssets.length === 0 || dungeons.length === 0) {
    return { dungeons, changed: false };
  }

  const removedKeys = new Set<string>();
  for (const asset of removedAssets) {
    if (asset.id) {
      removedKeys.add(asset.id);
      removedKeys.add(`asset_${asset.id}`);
    }
    if (asset.fileUrl) {
      removedKeys.add(asset.fileUrl);
    }
  }

  let anyChanged = false;
  const nextDungeons = dungeons.map((dungeon) => {
    const removedChunkIds = new Set<string>();
    const survivingChunks = dungeon.placedChunks.filter((c) => {
      if (matchesRemovedKey(c.libraryId, removedKeys)) {
        removedChunkIds.add(c.id);
        return false;
      }
      return true;
    });
    const chunksChanged = removedChunkIds.size > 0;
    const cleanedChunks = chunksChanged
      ? survivingChunks.map((c) =>
          c.portalId && removedChunkIds.has(c.portalId)
            ? { ...c, portalId: undefined, pairColorIndex: undefined }
            : c
        )
      : dungeon.placedChunks;

    const origZones = dungeon.placedZones;
    let zonesChanged = false;
    const cleanedZones =
      origZones && removedChunkIds.size > 0
        ? origZones.map((z) => {
            if (z.portalId && removedChunkIds.has(z.portalId)) {
              zonesChanged = true;
              return { ...z, portalId: undefined, pairColorIndex: undefined };
            }
            return z;
          })
        : origZones;

    const origProps = dungeon.placedProps ?? [];
    const cleanedProps = origProps.filter(
      (p) => !matchesRemovedKey(p.libraryId, removedKeys)
    );
    const propsChanged = cleanedProps.length !== origProps.length;

    const cleanedLibrary = dungeon.chunkLibrary.filter(
      (e) =>
        !matchesRemovedKey(e.id, removedKeys) &&
        !matchesRemovedKey(e.assetId, removedKeys)
    );
    const libChanged = cleanedLibrary.length !== dungeon.chunkLibrary.length;

    const nextBaseFloor = clearBaseIfRemoved(dungeon.baseFloor, removedKeys);
    const nextBaseWall = clearBaseIfRemoved(dungeon.baseWall, removedKeys);
    const nextBaseDoor = clearBaseIfRemoved(dungeon.baseDoor, removedKeys);
    const baseChanged =
      nextBaseFloor !== dungeon.baseFloor ||
      nextBaseWall !== dungeon.baseWall ||
      nextBaseDoor !== dungeon.baseDoor;

    if (!chunksChanged && !zonesChanged && !propsChanged && !libChanged && !baseChanged) {
      return dungeon;
    }

    anyChanged = true;
    return {
      ...dungeon,
      placedChunks: cleanedChunks,
      placedZones: cleanedZones,
      placedProps: dungeon.placedProps !== undefined ? cleanedProps : undefined,
      chunkLibrary: cleanedLibrary,
      baseFloor: nextBaseFloor,
      baseWall: nextBaseWall,
      baseDoor: nextBaseDoor,
      updatedAt: Date.now(),
    };
  });

  return { dungeons: anyChanged ? nextDungeons : dungeons, changed: anyChanged };
}
