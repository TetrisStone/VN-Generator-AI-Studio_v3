import type {
  BattleClipKey,
  DungeonNpcBehaviorMode,
  DungeonNpcPatrolLoop,
  DungeonNpcPatrolWaypoint,
  DungeonNpcPlacement,
} from '../types';
import { autoMapClipNames } from '../battle/animation';
import {
  canStepBetween,
  findDungeonPath,
  tileKey,
  type TileCoord,
} from './dungeonPathfinding';

export const DEFAULT_WANDER_RADIUS = 3;
export const DEFAULT_NPC_MOVE_SPEED = 1.7;
export const DEFAULT_NPC_PAUSE_MIN = 2.0;
export const DEFAULT_NPC_PAUSE_MAX = 4.5;
export const DEFAULT_NPC_SCALE = 1.0;
export const MIN_NPC_SCALE = 0.2;
export const MAX_NPC_SCALE = 4.0;
export const NPC_BLOCKED_RETRY_PAUSE = 0.85;
export const NPC_MAX_BLOCKED_RETRIES = 2;

export interface ResolvedNpcExploreClips {
  /** Resting clip when standing idle (honors idleClipOverride when valid) */
  idle?: string;
  /** Default mapped idle clip (ignoring idleClipOverride, used for wander/patrol pauses) */
  baseIdle?: string;
  /** Seated loop clip when available */
  sit?: string;
  /** Movement loop clip (walk -> run -> idle fallback) */
  move?: string;
  /** True when an explicit or auto-detected sit clip exists */
  hasSitClip: boolean;
  /** True when a dedicated walk or run clip exists */
  hasMoveClip: boolean;
}

export function getNpcBehaviorMode(
  placement: Pick<DungeonNpcPlacement, 'behaviorMode'> | null | undefined
): DungeonNpcBehaviorMode {
  return placement?.behaviorMode ?? 'idle';
}

export function isNpcMobileBehavior(
  placement: Pick<DungeonNpcPlacement, 'behaviorMode'> | null | undefined
): boolean {
  const mode = getNpcBehaviorMode(placement);
  return mode === 'wander' || mode === 'patrol';
}

export function clampWanderRadius(raw?: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return DEFAULT_WANDER_RADIUS;
  return Math.max(1, Math.min(8, Math.round(raw)));
}

export function clampNpcMoveSpeed(raw?: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return DEFAULT_NPC_MOVE_SPEED;
  return Math.max(0.5, Math.min(5.0, Math.round(raw * 10) / 10));
}

export function clampNpcPauseRange(
  minRaw?: number,
  maxRaw?: number
): { min: number; max: number } {
  const min =
    typeof minRaw === 'number' && Number.isFinite(minRaw)
      ? Math.max(0, Math.min(30, minRaw))
      : DEFAULT_NPC_PAUSE_MIN;
  const maxBase =
    typeof maxRaw === 'number' && Number.isFinite(maxRaw)
      ? Math.max(0, Math.min(30, maxRaw))
      : Math.max(min, DEFAULT_NPC_PAUSE_MAX);
  return { min, max: Math.max(min, maxBase) };
}

export function clampNpcScale(raw?: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return DEFAULT_NPC_SCALE;
  return Math.round(Math.max(MIN_NPC_SCALE, Math.min(MAX_NPC_SCALE, raw)) * 100) / 100;
}

/**
 * Clones a placed NPC/enemy configuration onto a fresh target tile with a new ID,
 * preserving appearance, scale, rotation, dialogue, scene link, and behavior settings
 * while resetting tile-bound patrol waypoints so each copy has its own route.
 */
export function buildDuplicatedNpcPlacement(
  source: DungeonNpcPlacement,
  target: {
    id: string;
    col: number;
    row: number;
    rotationY: number;
    scale?: number;
    sectionId?: string;
  }
): DungeonNpcPlacement {
  const { patrolWaypoints: _omitWaypoints, ...rest } = source;
  const scale = clampNpcScale(target.scale ?? source.scale);
  return {
    ...rest,
    barkLines: source.barkLines ? [...source.barkLines] : undefined,
    id: target.id,
    col: target.col,
    row: target.row,
    rotationY: target.rotationY,
    scale,
    sectionId: target.sectionId ?? source.sectionId,
  };
}

/**
 * Resolves the exploration clips (idle, sit, walk/run) for a placed NPC/enemy.
 */
export function resolveNpcExploreClips(
  clipNames: ReadonlyArray<string>,
  model3dClips?: Partial<Record<BattleClipKey, string>>,
  placement?: Pick<DungeonNpcPlacement, 'idleClipOverride' | 'sitClipOverride'>
): ResolvedNpcExploreClips {
  const list = [...clipNames];
  if (list.length === 0) {
    return { hasSitClip: false, hasMoveClip: false };
  }
  const available = new Set(list);
  const mapped = autoMapClipNames(list, { model3dClips });
  const baseIdle = mapped.idle || list[0];
  const explicitIdle =
    placement?.idleClipOverride && available.has(placement.idleClipOverride)
      ? placement.idleClipOverride
      : undefined;
  const idle = explicitIdle || baseIdle;
  const explicitSit =
    placement?.sitClipOverride && available.has(placement.sitClipOverride)
      ? placement.sitClipOverride
      : undefined;
  const sit = explicitSit || (mapped.sit && available.has(mapped.sit) ? mapped.sit : undefined);
  const move = mapped.walk || mapped.run || baseIdle;
  return {
    idle,
    baseIdle,
    sit,
    move,
    hasSitClip: !!sit,
    hasMoveClip: Boolean(mapped.walk || mapped.run),
  };
}

/**
 * Returns the clip name that should play while the NPC is resting (not walking).
 */
export function resolveNpcRestingClip(
  clips: ResolvedNpcExploreClips,
  mode: DungeonNpcBehaviorMode
): string | undefined {
  if (mode === 'sit') {
    return clips.sit || clips.baseIdle || clips.idle;
  }
  if (mode === 'wander' || mode === 'patrol') {
    return clips.baseIdle || clips.idle;
  }
  return clips.idle || clips.baseIdle;
}

/**
 * Shortest-arc exponential angle interpolation so turning across -PI/+PI never spins backward.
 */
export function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  const t = 1 - Math.exp(-lambda * Math.max(0, dt));
  return current + diff * t;
}

/**
 * Builds the full ordered patrol stop list starting with the home tile (index 0),
 * followed by deduplicated consecutive waypoints.
 */
export function buildPatrolStops(
  home: TileCoord,
  waypoints?: ReadonlyArray<DungeonNpcPatrolWaypoint>
): DungeonNpcPatrolWaypoint[] {
  const stops: DungeonNpcPatrolWaypoint[] = [{ col: home.col, row: home.row }];
  if (!waypoints || waypoints.length === 0) return stops;
  for (const wp of waypoints) {
    if (!Number.isFinite(wp.col) || !Number.isFinite(wp.row)) continue;
    const col = Math.round(wp.col);
    const row = Math.round(wp.row);
    const prev = stops[stops.length - 1];
    if (prev.col === col && prev.row === row) continue;
    stops.push({ col, row, pauseSec: wp.pauseSec });
  }
  // If loop closes right back onto home as the last entry, keep stops clean without trailing duplicate
  if (
    stops.length > 1 &&
    stops[stops.length - 1].col === home.col &&
    stops[stops.length - 1].row === home.row
  ) {
    stops.pop();
  }
  return stops;
}

/**
 * Computes the next patrol stop index and traversal direction for 'loop' or 'pingpong'.
 */
export function advancePatrolIndex(
  currentIndex: number,
  currentDir: 1 | -1,
  stopCount: number,
  loopMode: DungeonNpcPatrolLoop = 'loop'
): { nextIndex: number; nextDir: 1 | -1 } {
  if (stopCount <= 1) return { nextIndex: 0, nextDir: 1 };
  const clamped = Math.max(0, Math.min(stopCount - 1, currentIndex));

  if (loopMode === 'pingpong') {
    let dir: 1 | -1 = currentDir;
    let next = clamped + dir;
    if (next >= stopCount) {
      dir = -1;
      next = Math.max(0, stopCount - 2);
    } else if (next < 0) {
      dir = 1;
      next = Math.min(stopCount - 1, 1);
    }
    return { nextIndex: next, nextDir: dir };
  }

  // Circular loop: 0 -> 1 -> ... -> n-1 -> 0
  return { nextIndex: (clamped + 1) % stopCount, nextDir: 1 };
}

/**
 * Computes A* preview segments between consecutive patrol stops for 3D editor visualization.
 */
export function computePatrolPreviewSegments(
  home: TileCoord,
  waypoints: ReadonlyArray<DungeonNpcPatrolWaypoint> | undefined,
  loopMode: DungeonNpcPatrolLoop,
  walkable: ReadonlySet<string>,
  blockedEdges: ReadonlySet<string>,
  blockedTiles?: ReadonlySet<string>
): Array<{ from: TileCoord; to: TileCoord; tiles: TileCoord[]; reachable: boolean }> {
  const stops = buildPatrolStops(home, waypoints);
  if (stops.length < 2) return [];

  const pairs: Array<[TileCoord, TileCoord]> = [];
  for (let i = 0; i < stops.length - 1; i++) {
    pairs.push([stops[i], stops[i + 1]]);
  }
  if (loopMode === 'loop' && stops.length >= 2) {
    pairs.push([stops[stops.length - 1], stops[0]]);
  }

  return pairs.map(([from, to]) => {
    const path = findDungeonPath(from, to, walkable, blockedEdges, {
      occupied: blockedTiles,
    });
    if (path.length === 0) {
      return { from, to, tiles: [from, to], reachable: false };
    }
    return { from, to, tiles: [from, ...path], reachable: true };
  });
}

/**
 * Picks a random reachable wander destination within `radius` sub-tiles of `home`
 * and returns the A* path from `current` to that destination (empty if boxed in).
 */
export function pickWanderPath(
  home: TileCoord,
  current: TileCoord,
  radius: number,
  walkable: ReadonlySet<string>,
  blockedEdges: ReadonlySet<string>,
  occupied: ReadonlySet<string>,
  rng: () => number = Math.random
): TileCoord[] {
  const r = clampWanderRadius(radius);
  const candidates: TileCoord[] = [];
  const rSq = (r + 0.05) * (r + 0.05);

  for (let dc = -r; dc <= r; dc++) {
    for (let dr = -r; dr <= r; dr++) {
      if (dc * dc + dr * dr > rSq) continue;
      const col = home.col + dc;
      const row = home.row + dr;
      if (col === current.col && row === current.row) continue;
      const k = tileKey(col, row);
      if (!walkable.has(k)) continue;
      if (occupied.has(k)) continue;
      candidates.push({ col, row });
    }
  }

  if (candidates.length === 0) return [];

  // Fisher-Yates partial shuffle up to 12 attempts so unreachable islands are skipped quickly
  const attempts = Math.min(candidates.length, 12);
  for (let i = 0; i < attempts; i++) {
    const j = i + Math.floor(rng() * (candidates.length - i));
    const chosen = candidates[j];
    candidates[j] = candidates[i];
    candidates[i] = chosen;

    const path = findDungeonPath(current, chosen, walkable, blockedEdges, { occupied });
    if (path.length > 0) return path;
  }

  return [];
}

export interface NpcRuntimeState {
  id: string;
  home: TileCoord;
  tile: TileCoord;
  worldX: number;
  worldZ: number;
  facingAngle: number;
  targetFacingAngle: number;
  phase: 'idle_wait' | 'moving';
  waitRemaining: number;
  path: TileCoord[];
  nextStep: TileCoord | null;
  patrolIndex: number;
  patrolDir: 1 | -1;
  blockedRetries: number;
}

export function createNpcRuntimeState(
  placement: Pick<DungeonNpcPlacement, 'id' | 'col' | 'row' | 'rotationY' | 'pauseMinSec' | 'pauseMaxSec'>,
  tileSize: number,
  rng: () => number = Math.random
): NpcRuntimeState {
  const home = { col: placement.col, row: placement.row };
  const angle = (placement.rotationY * Math.PI) / 180;
  // Stagger initial start delay so multiple mobile NPCs feel organic instead of marching in lockstep
  const initialWait = 0.4 + rng() * 1.8;
  return {
    id: placement.id,
    home,
    tile: { ...home },
    worldX: home.col * tileSize,
    worldZ: home.row * tileSize,
    facingAngle: angle,
    targetFacingAngle: angle,
    phase: 'idle_wait',
    waitRemaining: initialWait,
    path: [],
    nextStep: null,
    patrolIndex: 0,
    patrolDir: 1,
    blockedRetries: 0,
  };
}

export interface StepNpcRuntimeContext {
  delta: number;
  tileSize: number;
  walkable: ReadonlySet<string>;
  blockedEdges: ReadonlySet<string>;
  /** All tiles blocked by props, player, and OTHER NPCs (must not contain this NPC's own current tile) */
  occupiedTiles: ReadonlySet<string>;
  /** True while battle is active or this NPC is engaged in dialogue */
  paused?: boolean;
  /** Optional world position to face while talking (ignored when sit mode) */
  faceTargetWorld?: { x: number; z: number } | null;
  rng?: () => number;
}

export interface StepNpcRuntimeResult {
  /** True on the frame the NPC finished stepping onto a new tile (triggers enemy encounter checks) */
  movedTile: boolean;
  /** True while the NPC is actively walking between tiles (drives walk/run clip vs idle clip) */
  isMoving: boolean;
  /** True when the NPC completed a wander or patrol leg */
  arrivedAtStop: boolean;
}

function samplePause(
  placement: Pick<DungeonNpcPlacement, 'pauseMinSec' | 'pauseMaxSec'>,
  rng: () => number,
  overrideSec?: number
): number {
  if (typeof overrideSec === 'number' && Number.isFinite(overrideSec) && overrideSec >= 0) {
    return overrideSec;
  }
  const { min, max } = clampNpcPauseRange(placement.pauseMinSec, placement.pauseMaxSec);
  return min + rng() * (max - min);
}

/**
 * Advances one mobile NPC ('wander' or 'patrol') by `delta` seconds.
 * Mutates `state` in place for zero-allocation 60fps animation loops.
 */
export function stepNpcRuntime(
  state: NpcRuntimeState,
  placement: DungeonNpcPlacement,
  ctx: StepNpcRuntimeContext
): StepNpcRuntimeResult {
  const mode = getNpcBehaviorMode(placement);
  const delta = Math.max(0, Math.min(ctx.delta, 0.15));
  const rng = ctx.rng ?? Math.random;

  // Stationary modes never move
  if (mode !== 'wander' && mode !== 'patrol') {
    state.phase = 'idle_wait';
    state.path = [];
    state.nextStep = null;
    return { movedTile: false, isMoving: false, arrivedAtStop: false };
  }

  // Paused (dialogue or battle): freeze movement, optionally turn to face player during dialogue
  if (ctx.paused) {
    if (ctx.faceTargetWorld) {
      const dx = ctx.faceTargetWorld.x - state.worldX;
      const dz = ctx.faceTargetWorld.z - state.worldZ;
      if (dx * dx + dz * dz > 1e-4) {
        state.targetFacingAngle = Math.atan2(dx, dz);
        state.facingAngle = dampAngle(state.facingAngle, state.targetFacingAngle, 12, delta);
      }
    }
    return { movedTile: false, isMoving: false, arrivedAtStop: false };
  }

  const speed = clampNpcMoveSpeed(placement.moveSpeed);
  let movedTile = false;
  let arrivedAtStop = false;

  if (state.phase === 'idle_wait') {
    state.waitRemaining -= delta;
    state.facingAngle = dampAngle(state.facingAngle, state.targetFacingAngle, 10, delta);

    if (state.waitRemaining <= 0) {
      // Resume an existing queued path if we only paused briefly for an obstacle
      if (state.path.length > 0) {
        const candidateStep = state.path[0];
        const stepOk =
          canStepBetween(state.tile, candidateStep, ctx.walkable, ctx.blockedEdges) &&
          !ctx.occupiedTiles.has(tileKey(candidateStep.col, candidateStep.row));

        if (stepOk) {
          state.nextStep = state.path.shift()!;
          state.blockedRetries = 0;
          state.phase = 'moving';
          state.targetFacingAngle = Math.atan2(
            state.nextStep.col - state.tile.col,
            state.nextStep.row - state.tile.row
          );
          return { movedTile: false, isMoving: true, arrivedAtStop: false };
        }

        state.blockedRetries += 1;
        if (state.blockedRetries <= NPC_MAX_BLOCKED_RETRIES) {
          state.waitRemaining = NPC_BLOCKED_RETRY_PAUSE;
          return { movedTile: false, isMoving: false, arrivedAtStop: false };
        }
        // Too many retries: drop stale path and re-plan cleanly below
        state.path = [];
        state.blockedRetries = 0;
      }

      if (mode === 'wander') {
        const path = pickWanderPath(
          state.home,
          state.tile,
          clampWanderRadius(placement.wanderRadius),
          ctx.walkable,
          ctx.blockedEdges,
          ctx.occupiedTiles,
          rng
        );
        if (path.length > 0 && !ctx.occupiedTiles.has(tileKey(path[0].col, path[0].row))) {
          state.nextStep = path.shift()!;
          state.path = path;
          state.phase = 'moving';
          state.blockedRetries = 0;
          state.targetFacingAngle = Math.atan2(
            state.nextStep.col - state.tile.col,
            state.nextStep.row - state.tile.row
          );
          return { movedTile: false, isMoving: true, arrivedAtStop: false };
        }
        state.waitRemaining = samplePause(placement, rng);
        return { movedTile: false, isMoving: false, arrivedAtStop: false };
      }

      // Patrol mode
      const stops = buildPatrolStops(state.home, placement.patrolWaypoints);
      if (stops.length < 2) {
        state.waitRemaining = samplePause(placement, rng);
        return { movedTile: false, isMoving: false, arrivedAtStop: false };
      }

      const loopMode: DungeonNpcPatrolLoop = placement.patrolLoop ?? 'loop';
      // Try advancing to the next reachable stop (up to stops.length attempts in case one waypoint is blocked)
      let cursor = state.patrolIndex;
      let dir = state.patrolDir;
      for (let attempt = 0; attempt < stops.length; attempt++) {
        const { nextIndex, nextDir } = advancePatrolIndex(cursor, dir, stops.length, loopMode);
        cursor = nextIndex;
        dir = nextDir;
        const targetStop = stops[cursor];
        if (targetStop.col === state.tile.col && targetStop.row === state.tile.row) {
          continue;
        }
        const targetKey = tileKey(targetStop.col, targetStop.row);
        if (ctx.occupiedTiles.has(targetKey)) {
          // Wait briefly if the next patrol stop itself is temporarily occupied (e.g. by the player)
          if (attempt === 0 && state.blockedRetries < NPC_MAX_BLOCKED_RETRIES) {
            state.blockedRetries += 1;
            state.waitRemaining = NPC_BLOCKED_RETRY_PAUSE;
            return { movedTile: false, isMoving: false, arrivedAtStop: false };
          }
          continue;
        }
        const path = findDungeonPath(state.tile, targetStop, ctx.walkable, ctx.blockedEdges, {
          occupied: ctx.occupiedTiles,
        });
        if (path.length > 0 && !ctx.occupiedTiles.has(tileKey(path[0].col, path[0].row))) {
          state.patrolIndex = cursor;
          state.patrolDir = dir;
          state.nextStep = path.shift()!;
          state.path = path;
          state.phase = 'moving';
          state.blockedRetries = 0;
          state.targetFacingAngle = Math.atan2(
            state.nextStep.col - state.tile.col,
            state.nextStep.row - state.tile.row
          );
          return { movedTile: false, isMoving: true, arrivedAtStop: false };
        }
      }

      // Every stop currently unreachable/occupied -> wait and retry
      state.blockedRetries = 0;
      state.waitRemaining = samplePause(placement, rng);
      return { movedTile: false, isMoving: false, arrivedAtStop: false };
    }

    return { movedTile: false, isMoving: false, arrivedAtStop: false };
  }

  // phase === 'moving'
  if (!state.nextStep) {
    state.phase = 'idle_wait';
    state.waitRemaining = samplePause(placement, rng);
    return { movedTile: false, isMoving: false, arrivedAtStop: false };
  }

  const targetX = state.nextStep.col * ctx.tileSize;
  const targetZ = state.nextStep.row * ctx.tileSize;
  const dx = targetX - state.worldX;
  const dz = targetZ - state.worldZ;
  const dist = Math.hypot(dx, dz);
  const stepDist = speed * delta;

  if (dist > 1e-4) {
    state.targetFacingAngle = Math.atan2(dx, dz);
  }
  state.facingAngle = dampAngle(state.facingAngle, state.targetFacingAngle, 14, delta);

  if (dist <= stepDist) {
    // Arrived at nextStep tile
    state.worldX = targetX;
    state.worldZ = targetZ;
    state.tile = { col: state.nextStep.col, row: state.nextStep.row };
    state.nextStep = null;
    movedTile = true;

    if (state.path.length > 0) {
      const upcoming = state.path[0];
      const canContinue =
        canStepBetween(state.tile, upcoming, ctx.walkable, ctx.blockedEdges) &&
        !ctx.occupiedTiles.has(tileKey(upcoming.col, upcoming.row));

      if (canContinue) {
        state.nextStep = state.path.shift()!;
        state.blockedRetries = 0;
        state.targetFacingAngle = Math.atan2(
          state.nextStep.col - state.tile.col,
          state.nextStep.row - state.tile.row
        );
        return { movedTile, isMoving: true, arrivedAtStop: false };
      }

      // Next tile became blocked mid-walk -> pause cleanly on current tile & retry soon
      state.phase = 'idle_wait';
      state.waitRemaining = NPC_BLOCKED_RETRY_PAUSE;
      state.blockedRetries = 1;
      return { movedTile, isMoving: false, arrivedAtStop: false };
    }

    // Completed full path to stop
    arrivedAtStop = true;
    state.phase = 'idle_wait';
    let stopPauseOverride: number | undefined;
    if (mode === 'patrol') {
      const stops = buildPatrolStops(state.home, placement.patrolWaypoints);
      stopPauseOverride = stops[state.patrolIndex]?.pauseSec;
    }
    state.waitRemaining = samplePause(placement, rng, stopPauseOverride);
    return { movedTile, isMoving: false, arrivedAtStop };
  }

  // Advance smoothly toward nextStep
  const inv = 1 / dist;
  state.worldX += dx * inv * stepDist;
  state.worldZ += dz * inv * stepDist;
  return { movedTile: false, isMoving: true, arrivedAtStop: false };
}
