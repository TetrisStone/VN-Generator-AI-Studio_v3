export interface TileCoord {
  col: number;
  row: number;
}

export interface WallOrDoorChunk {
  type: 'floor' | 'wall' | 'door';
  cellX: number;
  cellZ: number;
  rotationY: number;
  sectionId?: string;
}

export interface BaseWallFlags {
  left: boolean;  // north edge of root cell (0,0) -> rot 0
  upper: boolean; // east edge of root cell (0,0) -> rot 270 (-90)
}

export const tileKey = (col: number, row: number): string => `${col},${row}`;

/** Canonical undirected edge key between two orthogonally adjacent tiles */
export function edgeKey(a: TileCoord, b: TileCoord): string {
  const ka = tileKey(a.col, a.row);
  const kb = tileKey(b.col, b.row);
  return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
}

function addChunkEdgeBlocked(
  edges: Set<string>,
  cellX: number,
  cellZ: number,
  rotDeg: number
): void {
  const rot = ((Math.round(rotDeg) % 360) + 360) % 360;
  const cx = cellX * 3;
  const cz = cellZ * 3;

  if (rot === 0) {
    // North edge: between row (cz - 1) and (cz - 2) across all 3 columns of the cell
    for (let i = -1; i <= 1; i++) {
      edges.add(edgeKey({ col: cx + i, row: cz - 1 }, { col: cx + i, row: cz - 2 }));
    }
  } else if (rot === 90) {
    // West edge: between col (cx - 1) and (cx - 2) across all 3 rows of the cell
    for (let j = -1; j <= 1; j++) {
      edges.add(edgeKey({ col: cx - 1, row: cz + j }, { col: cx - 2, row: cz + j }));
    }
  } else if (rot === 180) {
    // South edge: between row (cz + 1) and (cz + 2) across all 3 columns of the cell
    for (let i = -1; i <= 1; i++) {
      edges.add(edgeKey({ col: cx + i, row: cz + 1 }, { col: cx + i, row: cz + 2 }));
    }
  } else if (rot === 270) {
    // East edge: between col (cx + 1) and (cx + 2) across all 3 rows of the cell
    for (let j = -1; j <= 1; j++) {
      edges.add(edgeKey({ col: cx + 1, row: cz + j }, { col: cx + 2, row: cz + j }));
    }
  }
}

/**
 * Builds the set of impassable edges created by wall and door chunks in the active section
 * (including the root cell's base wall / base door).
 */
export function buildBlockedEdges(
  placedChunks: ReadonlyArray<WallOrDoorChunk>,
  section: string,
  baseWalls?: BaseWallFlags,
  baseDoors?: BaseWallFlags
): Set<string> {
  const edges = new Set<string>();

  if (section === 'root') {
    if (baseWalls?.left || baseDoors?.left) {
      addChunkEdgeBlocked(edges, 0, 0, 0);
    }
    if (baseWalls?.upper || baseDoors?.upper) {
      addChunkEdgeBlocked(edges, 0, 0, 270);
    }
  }

  for (const chunk of placedChunks) {
    if (chunk.type !== 'wall' && chunk.type !== 'door') continue;
    if ((chunk.sectionId ?? 'root') !== section) continue;
    addChunkEdgeBlocked(edges, chunk.cellX, chunk.cellZ, chunk.rotationY);
  }

  return edges;
}

export function canStepBetween(
  a: TileCoord,
  b: TileCoord,
  walkable: ReadonlySet<string>,
  blockedEdges?: ReadonlySet<string>
): boolean {
  if (!walkable.has(tileKey(b.col, b.row))) return false;
  if (Math.abs(a.col - b.col) + Math.abs(a.row - b.row) !== 1) return false;
  if (blockedEdges && blockedEdges.has(edgeKey(a, b))) return false;
  return true;
}

const CARDINAL_DIRS: ReadonlyArray<{ dx: number; dz: number }> = [
  { dx: 1, dz: 0 },
  { dx: -1, dz: 0 },
  { dx: 0, dz: 1 },
  { dx: 0, dz: -1 },
];

export interface FindPathOptions {
  occupied?: ReadonlySet<string>;
  initialDir?: { dx: number; dz: number } | null;
}

/**
 * Weighted A* pathfinder on the dungeon sub-tile grid:
 * - Strictly respects walkable tiles and wall/door blockedEdges.
 * - Avoids tiles occupied by stationary figures (unless the target itself is occupied).
 * - Applies a small turn penalty so paths stay straight and natural around corners
 *   instead of hugging walls with sharp L-shaped zig-zags.
 * - Applies a tiny wall-proximity penalty so paths prefer corridor centers.
 */
export function findDungeonPath(
  start: TileCoord,
  end: TileCoord,
  walkable: ReadonlySet<string>,
  blockedEdges: ReadonlySet<string> = new Set(),
  options?: FindPathOptions
): TileCoord[] {
  const startKey = tileKey(start.col, start.row);
  const endKey = tileKey(end.col, end.row);
  if (startKey === endKey) return [];
  if (!walkable.has(endKey)) return [];

  const occupied = options?.occupied;

  // Count impassable neighbors of a tile (0..4) to gently favor corridor centers
  const wallTouchCount = (c: number, r: number): number => {
    let blocked = 0;
    const here = { col: c, row: r };
    for (const d of CARDINAL_DIRS) {
      const nb = { col: c + d.dx, row: r + d.dz };
      if (!canStepBetween(here, nb, walkable, blockedEdges)) blocked++;
    }
    return blocked;
  };

  const initialDirIdx = options?.initialDir
    ? CARDINAL_DIRS.findIndex(d => d.dx === Math.sign(options.initialDir!.dx) && d.dz === Math.sign(options.initialDir!.dz))
    : -1;

  interface Node {
    col: number;
    row: number;
    dir: number; // -1 for start, 0..3 for cardinal direction entered with
    g: number;
    f: number;
    stateKey: string;
  }

  const stateKeyOf = (c: number, r: number, dir: number) => `${c},${r}:${dir}`;
  const heuristic = (c: number, r: number) => Math.abs(c - end.col) + Math.abs(r - end.row);

  const startStateKey = stateKeyOf(start.col, start.row, initialDirIdx);
  const gScore = new Map<string, number>([[startStateKey, 0]]);
  const cameFrom = new Map<string, { prevStateKey: string; col: number; row: number }>();

  const open: Node[] = [{
    col: start.col,
    row: start.row,
    dir: initialDirIdx,
    g: 0,
    f: heuristic(start.col, start.row),
    stateKey: startStateKey,
  }];
  const closed = new Set<string>();

  let goalStateKey: string | null = null;
  const MAX_ITERATIONS = 16000;
  let iterations = 0;

  while (open.length > 0 && iterations++ < MAX_ITERATIONS) {
    // Pick lowest f-score node (tie-break by lower g-score)
    let bestIdx = 0;
    for (let i = 1; i < open.length; i++) {
      if (open[i].f < open[bestIdx].f || (open[i].f === open[bestIdx].f && open[i].g < open[bestIdx].g)) {
        bestIdx = i;
      }
    }
    const cur = open[bestIdx];
    open[bestIdx] = open[open.length - 1];
    open.pop();

    if (closed.has(cur.stateKey)) continue;
    closed.add(cur.stateKey);

    if (cur.col === end.col && cur.row === end.row) {
      goalStateKey = cur.stateKey;
      break;
    }

    const curTile = { col: cur.col, row: cur.row };

    for (let dirIdx = 0; dirIdx < CARDINAL_DIRS.length; dirIdx++) {
      const d = CARDINAL_DIRS[dirIdx];
      const nxt = { col: cur.col + d.dx, row: cur.row + d.dz };
      const nk = tileKey(nxt.col, nxt.row);

      if (!canStepBetween(curTile, nxt, walkable, blockedEdges)) continue;
      if (occupied && nk !== endKey && occupied.has(nk)) continue;

      const turnPenalty = cur.dir !== -1 && cur.dir !== dirIdx ? 0.18 : 0;
      const wallPenalty = nk === endKey ? 0 : wallTouchCount(nxt.col, nxt.row) * 0.04;
      const tentativeG = cur.g + 1 + turnPenalty + wallPenalty;

      const nxtStateKey = stateKeyOf(nxt.col, nxt.row, dirIdx);
      const existingG = gScore.get(nxtStateKey);
      if (existingG !== undefined && tentativeG >= existingG - 1e-9) continue;

      gScore.set(nxtStateKey, tentativeG);
      cameFrom.set(nxtStateKey, { prevStateKey: cur.stateKey, col: nxt.col, row: nxt.row });
      open.push({
        col: nxt.col,
        row: nxt.row,
        dir: dirIdx,
        g: tentativeG,
        f: tentativeG + heuristic(nxt.col, nxt.row),
        stateKey: nxtStateKey,
      });
    }
  }

  if (!goalStateKey) return [];

  const path: TileCoord[] = [];
  let cursor = goalStateKey;
  while (cursor !== startStateKey) {
    const step = cameFrom.get(cursor);
    if (!step) break;
    path.push({ col: step.col, row: step.row });
    cursor = step.prevStateKey;
  }
  path.reverse();
  return path;
}

export interface PropFootprintObstacle {
  worldX: number;
  worldZ: number;
  /** Unrotated horizontal half-extent along local X (already scaled) */
  halfX: number;
  /** Unrotated horizontal half-extent along local Z (already scaled) */
  halfZ: number;
  /** Rotation around Y axis in degrees */
  rotationY: number;
  blocksMovement?: boolean;
}

/**
 * Computes all walkable sub-tile keys ("col,row") blocked by placed 3D buildings/props
 * using exact 2D oriented bounding box (OBB) overlap against each tile's center.
 */
export function computePropBlockedTiles(
  obstacles: ReadonlyArray<PropFootprintObstacle>,
  walkable: ReadonlySet<string>,
  tileSize: number = 8.0 / 3,
  characterPadding: number = 0.22
): Set<string> {
  const blocked = new Set<string>();
  if (obstacles.length === 0 || walkable.size === 0) return blocked;

  const active = obstacles.filter(o => o.blocksMovement !== false);
  if (active.length === 0) return blocked;

  const prepped = active.map(o => {
    const rad = -(o.rotationY * Math.PI) / 180;
    return {
      worldX: o.worldX,
      worldZ: o.worldZ,
      cos: Math.cos(rad),
      sin: Math.sin(rad),
      extX: Math.max(0.15, o.halfX) + characterPadding,
      extZ: Math.max(0.15, o.halfZ) + characterPadding,
    };
  });

  for (const key of walkable) {
    const comma = key.indexOf(',');
    if (comma === -1) continue;
    const col = Number(key.slice(0, comma));
    const row = Number(key.slice(comma + 1));
    const tx = col * tileSize;
    const tz = row * tileSize;

    for (const o of prepped) {
      const dx = tx - o.worldX;
      const dz = tz - o.worldZ;
      const localX = dx * o.cos + dz * o.sin;
      const localZ = -dx * o.sin + dz * o.cos;
      if (Math.abs(localX) < o.extX && Math.abs(localZ) < o.extZ) {
        blocked.add(key);
        break;
      }
    }
  }

  return blocked;
}

export interface BlockingFigurePlacement {
  kind: 'npc' | 'character' | 'enemy';
  col: number;
  row: number;
  sectionId?: string;
}

/**
 * Returns the set of sub-tile keys ("col,row") occupied by non-hostile stationary figures
 * (village NPCs and placed story characters) in the given section.
 * Enemies are intentionally excluded here because they engage combat on sight/contact.
 */
export function collectFigureBlockedTiles(
  figures: ReadonlyArray<BlockingFigurePlacement>,
  section: string
): Set<string> {
  const blocked = new Set<string>();
  for (const fig of figures) {
    if ((fig.sectionId ?? 'root') !== section) continue;
    if (fig.kind === 'npc' || fig.kind === 'character') {
      blocked.add(tileKey(fig.col, fig.row));
    }
  }
  return blocked;
}

export interface ApproachPathResult {
  alreadyAdjacent: boolean;
  approachTile: TileCoord;
  path: TileCoord[];
}

/**
 * Finds the shortest collision-safe path from `start` to an unobstructed orthogonal neighbor
 * of an occupied `target` tile (e.g. clicking directly on a village NPC or story character).
 * Ensures there is no wall/door edge between the chosen neighbor and `target`.
 */
export function findApproachPathToTile(
  start: TileCoord,
  target: TileCoord,
  walkable: ReadonlySet<string>,
  blockedEdges: ReadonlySet<string> = new Set(),
  blockedTiles: ReadonlySet<string> = new Set(),
  options?: { initialDir?: { dx: number; dz: number } | null }
): ApproachPathResult | null {
  const startKey = tileKey(start.col, start.row);

  // Already standing directly beside the target on the same side of any wall/door
  if (
    Math.abs(start.col - target.col) + Math.abs(start.row - target.row) === 1 &&
    !blockedEdges.has(edgeKey(start, target)) &&
    walkable.has(startKey)
  ) {
    return { alreadyAdjacent: true, approachTile: { ...start }, path: [] };
  }

  let best: ApproachPathResult | null = null;
  let bestDistSq = Infinity;

  for (const d of CARDINAL_DIRS) {
    const nb: TileCoord = { col: target.col + d.dx, row: target.row + d.dz };
    const nk = tileKey(nb.col, nb.row);
    if (!walkable.has(nk)) continue;
    if (blockedTiles.has(nk)) continue;
    if (blockedEdges.has(edgeKey(nb, target))) continue;

    if (nb.col === start.col && nb.row === start.row) {
      return { alreadyAdjacent: true, approachTile: nb, path: [] };
    }

    const path = findDungeonPath(start, nb, walkable, blockedEdges, {
      occupied: blockedTiles,
      initialDir: options?.initialDir ?? null,
    });
    if (path.length === 0) continue;

    const distSq = (nb.col - start.col) ** 2 + (nb.row - start.row) ** 2;
    if (
      !best ||
      path.length < best.path.length ||
      (path.length === best.path.length && distSq < bestDistSq)
    ) {
      best = { alreadyAdjacent: false, approachTile: nb, path };
      bestDistSq = distSq;
    }
  }

  return best;
}
