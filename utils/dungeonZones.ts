import type { DungeonChunkPlacement, DungeonZone } from '../types';

export const DUNGEON_SUBTILE_SIZE = 8.0 / 3; // ~2.6667m (3x3 sub-tiles per 8m chunk)

export type PortalEndpoint =
  | { kind: 'door'; door: DungeonChunkPlacement }
  | { kind: 'zone'; zone: DungeonZone };

export interface ZoneExitSpawn {
  col: number;
  row: number;
  facingAngle: number;
  insideZone: boolean;
}

/** Convert world offset (dx, dz) relative to zone center into the zone's local (X, Z) space. */
export function worldToZoneLocal(
  worldX: number,
  worldZ: number,
  zone: Pick<DungeonZone, 'worldX' | 'worldZ' | 'rotationY'>
): { localX: number; localZ: number } {
  const rad = (zone.rotationY * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = worldX - zone.worldX;
  const dz = worldZ - zone.worldZ;
  return {
    localX: dx * cos - dz * sin,
    localZ: dx * sin + dz * cos,
  };
}

/** Unit forward/exit direction vector on the XZ plane matching Three.js rotation.y = rotationY deg. */
export function zoneForwardVector(rotationY: number): { x: number; z: number } {
  const rad = (rotationY * Math.PI) / 180;
  return { x: Math.sin(rad), z: Math.cos(rad) };
}

/** True when (worldX, worldZ) lies inside the oriented 2D footprint of the zone (with optional margin). */
export function isPointInsideZone(
  worldX: number,
  worldZ: number,
  zone: Pick<DungeonZone, 'worldX' | 'worldZ' | 'rotationY' | 'width' | 'depth'>,
  marginMeters = 0
): boolean {
  const { localX, localZ } = worldToZoneLocal(worldX, worldZ, zone);
  const halfW = Math.max(0.1, zone.width / 2) + marginMeters;
  const halfD = Math.max(0.1, zone.depth / 2) + marginMeters;
  return Math.abs(localX) <= halfW && Math.abs(localZ) <= halfD;
}

/** Shortest Euclidean distance in meters from (worldX, worldZ) to the zone's 2D footprint (0 if inside). */
export function getZoneSurfaceDistanceMeters(
  worldX: number,
  worldZ: number,
  zone: Pick<DungeonZone, 'worldX' | 'worldZ' | 'rotationY' | 'width' | 'depth'>
): number {
  const { localX, localZ } = worldToZoneLocal(worldX, worldZ, zone);
  const halfW = Math.max(0.1, zone.width / 2);
  const halfD = Math.max(0.1, zone.depth / 2);
  const cx = Math.max(-halfW, Math.min(halfW, localX));
  const cz = Math.max(-halfD, Math.min(halfD, localZ));
  return Math.hypot(localX - cx, localZ - cz);
}

/**
 * Pick the best walkable sub-tile to walk to when clicking a portal zone.
 * Prefers a walkable tile directly on the zone's entry/exit side or inside the zone.
 */
export function getZoneApproachTile(
  zone: Pick<DungeonZone, 'worldX' | 'worldZ' | 'rotationY' | 'width' | 'depth'>,
  walkableKeys: Set<string>,
  fromTile?: { col: number; row: number },
  tileSize = DUNGEON_SUBTILE_SIZE
): { col: number; row: number } | null {
  if (walkableKeys.size === 0) return null;

  const fwd = zoneForwardVector(zone.rotationY);
  const halfD = Math.max(0.2, zone.depth / 2);
  // Ideal stand point: slightly on the forward (outside) face of the zone
  const idealX = zone.worldX + fwd.x * (halfD * 0.55);
  const idealZ = zone.worldZ + fwd.z * (halfD * 0.55);

  let best: { col: number; row: number } | null = null;
  let bestScore = Infinity;

  for (const key of walkableKeys) {
    const [col, row] = key.split(',').map(Number);
    const tx = col * tileSize;
    const tz = row * tileSize;
    const surfDist = getZoneSurfaceDistanceMeters(tx, tz, zone);
    const toIdeal = Math.hypot(tx - idealX, tz - idealZ);
    const fromPenalty = fromTile ? Math.hypot(col - fromTile.col, row - fromTile.row) * 0.08 : 0;
    // Strongly prefer tiles inside or touching the zone, then closest to ideal face
    const score = surfDist * 4.0 + toIdeal + fromPenalty;
    if (score < bestScore) {
      bestScore = score;
      best = { col, row };
    }
  }

  return best;
}

/**
 * Pick the walkable spawn tile when exiting through a destination portal zone.
 * Prefers a walkable tile just OUTSIDE the zone along its forward arrow (+localZ)
 * so the player does not immediately re-trigger a walk_in portal.
 */
export function getZoneExitSpawn(
  zone: Pick<DungeonZone, 'worldX' | 'worldZ' | 'rotationY' | 'width' | 'depth'>,
  walkableKeys: Set<string>,
  tileSize = DUNGEON_SUBTILE_SIZE
): ZoneExitSpawn | null {
  const facingAngle = (zone.rotationY * Math.PI) / 180;
  if (walkableKeys.size === 0) return null;

  const fwd = zoneForwardVector(zone.rotationY);
  const halfD = Math.max(0.2, zone.depth / 2);
  // Target point one step in front of the exit arrow, outside the box
  const targetX = zone.worldX + fwd.x * (halfD + tileSize * 0.65);
  const targetZ = zone.worldZ + fwd.z * (halfD + tileSize * 0.65);

  let bestOutside: { col: number; row: number; score: number } | null = null;
  let bestFallback: { col: number; row: number; score: number } | null = null;

  for (const key of walkableKeys) {
    const [col, row] = key.split(',').map(Number);
    const tx = col * tileSize;
    const tz = row * tileSize;
    const inside = isPointInsideZone(tx, tz, zone, 0.05);
    const { localZ } = worldToZoneLocal(tx, tz, zone);
    const distToTarget = Math.hypot(tx - targetX, tz - targetZ);
    // Prefer tiles on the forward (+localZ) side of the zone
    const sidePenalty = localZ >= 0 ? 0 : 1.5;
    const score = distToTarget + sidePenalty;

    if (!inside) {
      if (!bestOutside || score < bestOutside.score) {
        bestOutside = { col, row, score };
      }
    }
    if (!bestFallback || score < bestFallback.score) {
      bestFallback = { col, row, score };
    }
  }

  if (bestOutside && bestOutside.score <= Math.max(zone.width, zone.depth) + tileSize * 2.5) {
    return { col: bestOutside.col, row: bestOutside.row, facingAngle, insideZone: false };
  }
  if (bestOutside) {
    return { col: bestOutside.col, row: bestOutside.row, facingAngle, insideZone: false };
  }
  if (bestFallback) {
    return { col: bestFallback.col, row: bestFallback.row, facingAngle, insideZone: true };
  }
  return null;
}

/** Find a portal endpoint (either a 3D door chunk or a portal DungeonZone) by id. */
export function findPortalEndpoint(
  id: string | undefined,
  placedChunks: DungeonChunkPlacement[],
  placedZones: DungeonZone[]
): PortalEndpoint | null {
  if (!id) return null;
  const door = placedChunks.find(c => c.type === 'door' && c.id === id);
  if (door) return { kind: 'door', door };
  const zone = placedZones.find(z => z.kind === 'portal' && z.id === id);
  if (zone) return { kind: 'zone', zone };
  return null;
}

/** Find the paired partner of a door or portal zone across both collections. */
export function findPortalPartner(
  source: Pick<DungeonChunkPlacement | DungeonZone, 'portalId'>,
  placedChunks: DungeonChunkPlacement[],
  placedZones: DungeonZone[]
): PortalEndpoint | null {
  return findPortalEndpoint(source.portalId, placedChunks, placedZones);
}

/**
 * Bidirectionally pair two portal endpoints (door <-> door, zone <-> zone, or door <-> zone)
 * with strict 1:1 pairing and the smallest unused pairColorIndex.
 * Returns cloned arrays without mutating the inputs.
 */
export function pairPortalEndpoints(
  idA: string,
  idB: string,
  placedChunks: DungeonChunkPlacement[],
  placedZones: DungeonZone[]
): { placedChunks: DungeonChunkPlacement[]; placedZones: DungeonZone[]; colorIndex: number } | null {
  if (!idA || !idB || idA === idB) return null;

  const chunks = placedChunks.map(c => ({ ...c }));
  const zones = placedZones.map(z => ({ ...z }));

  const a = findPortalEndpoint(idA, chunks, zones);
  const b = findPortalEndpoint(idB, chunks, zones);
  if (!a || !b) return null;

  const aObj = a.kind === 'door' ? a.door : a.zone;
  const bObj = b.kind === 'door' ? b.door : b.zone;

  // Release any existing partners of A or B
  const oldPartnerIds = new Set<string>();
  if (aObj.portalId) oldPartnerIds.add(aObj.portalId);
  if (bObj.portalId) oldPartnerIds.add(bObj.portalId);

  for (const c of chunks) {
    if (c.id === idA || c.id === idB) continue;
    if (oldPartnerIds.has(c.id) || c.portalId === idA || c.portalId === idB) {
      c.portalId = undefined;
      c.pairColorIndex = undefined;
    }
  }
  for (const z of zones) {
    if (z.id === idA || z.id === idB) continue;
    if (oldPartnerIds.has(z.id) || z.portalId === idA || z.portalId === idB) {
      z.portalId = undefined;
      z.pairColorIndex = undefined;
    }
  }

  // Pick smallest unused color index across both doors and portal zones
  const used = new Set<number>();
  for (const c of chunks) {
    if (c.id !== idA && c.id !== idB && c.pairColorIndex !== undefined) used.add(c.pairColorIndex);
  }
  for (const z of zones) {
    if (z.id !== idA && z.id !== idB && z.pairColorIndex !== undefined) used.add(z.pairColorIndex);
  }
  let idx = 0;
  while (used.has(idx)) idx++;

  aObj.portalId = bObj.id;
  bObj.portalId = aObj.id;
  aObj.pairColorIndex = idx;
  bObj.pairColorIndex = idx;

  return { placedChunks: chunks, placedZones: zones, colorIndex: idx };
}

/**
 * Unlink a door or portal zone from its partner across both collections.
 * Returns cloned arrays without mutating the inputs.
 */
export function unlinkPortalEndpoint(
  id: string,
  placedChunks: DungeonChunkPlacement[],
  placedZones: DungeonZone[]
): { placedChunks: DungeonChunkPlacement[]; placedZones: DungeonZone[] } {
  const chunks = placedChunks.map(c => ({ ...c }));
  const zones = placedZones.map(z => ({ ...z }));

  const target = findPortalEndpoint(id, chunks, zones);
  const targetObj = target ? (target.kind === 'door' ? target.door : target.zone) : null;
  const partnerId = targetObj?.portalId;

  if (targetObj) {
    targetObj.portalId = undefined;
    targetObj.pairColorIndex = undefined;
  }

  for (const c of chunks) {
    if (c.id === partnerId || c.portalId === id) {
      c.portalId = undefined;
      c.pairColorIndex = undefined;
    }
  }
  for (const z of zones) {
    if (z.id === partnerId || z.portalId === id) {
      z.portalId = undefined;
      z.pairColorIndex = undefined;
    }
  }

  return { placedChunks: chunks, placedZones: zones };
}

/**
 * Evaluate walk-in zone triggers at the player's current world position.
 * Updates `suppressedZoneIds` in-place: any zone the player has stepped outside of is
 * removed from suppression so it can trigger again upon future re-entry.
 */
export function checkWalkInZones(
  worldX: number,
  worldZ: number,
  activeSectionId: string,
  placedZones: DungeonZone[],
  suppressedZoneIds: Set<string>
): { portalZone: DungeonZone | null; eventZones: DungeonZone[] } {
  const activeZones = placedZones.filter(z => (z.sectionId ?? 'root') === activeSectionId);

  // Release suppression for zones the player is no longer standing in
  for (const id of [...suppressedZoneIds]) {
    const z = activeZones.find(item => item.id === id);
    if (!z || !isPointInsideZone(worldX, worldZ, z, 0.1)) {
      suppressedZoneIds.delete(id);
    }
  }

  let portalZone: DungeonZone | null = null;
  const eventZones: DungeonZone[] = [];

  for (const z of activeZones) {
    if (suppressedZoneIds.has(z.id)) continue;
    const allowsWalkIn = z.triggerMode === 'walk_in' || z.triggerMode === 'both';
    if (!allowsWalkIn) continue;
    if (!isPointInsideZone(worldX, worldZ, z)) continue;

    if (z.kind === 'portal') {
      if (!portalZone && z.portalId) {
        portalZone = z;
      }
    } else if (z.kind === 'event') {
      eventZones.push(z);
    }
  }

  return { portalZone, eventZones };
}
