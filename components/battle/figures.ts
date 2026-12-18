// Figure helpers for the battle scene and the marching party:
// battle animation resolution (section 13), procedural stand-in figures and
// the follower chain that walks behind the leader on its breadcrumb trail.
import * as THREE from 'three';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { AssetItem, Character } from '../../types';
import { createGLTFLoader, loadGlbArrayBuffer, type GlbParseCache } from '../../utils/gltfLoader';
import { buildRetargetedClipsForModel, hasCompatibleHumanoidRig } from '../../utils/retargetAnimation';
import { BattleAnimator, computeCharacterBounds, ensureUniqueMaterials, sanitizeCharacterMaterials, setBattleWeaponsVisible, stripRootMotion } from '../../battle/animation';
import { buildRoster, type BuildRosterOptions, type RosterEntry } from '../../battle/roster';
import type { Tile } from '../../battle/detection';
import { BREADCRUMB_LENGTH } from '../../battle/config';

export { BattleAnimator as Animator, type BattleClipKey as ClipKind } from '../../battle/animation';
export { buildRoster, type BuildRosterOptions, type RosterEntry } from '../../battle/roster';

// ---------------------------------------------------------------------------
// Models
// ---------------------------------------------------------------------------
/** Loads the GLB of a project character (model3dSrc). Null when missing/broken. */
export async function loadCharacterGlb(c: Character | undefined): Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] } | null> {
  if (!c?.model3dSrc) return null;
  try {
    const buffer = await loadGlbArrayBuffer(c.model3dSrc);
    if (!buffer) return null;
    return await new Promise(resolve => {
      createGLTFLoader().parse(buffer, '', g => resolve({ scene: g.scene, animations: g.animations || [] }), () => resolve(null));
    });
  } catch {
    return null;
  }
}

function proceduralHero(color: number): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.8, 4, 12), new THREE.MeshStandardMaterial({ color, roughness: 0.72, metalness: 0.08 }));
  body.position.y = 0.75;
  body.castShadow = true;
  body.receiveShadow = true;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), new THREE.MeshStandardMaterial({ color: 0xffe4d6, roughness: 0.75, metalness: 0.02 }));
  head.position.y = 1.55;
  head.castShadow = true;
  head.receiveShadow = true;
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.08, 0.1), new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.4, metalness: 0.3 }));
  visor.position.set(0, 1.57, 0.18);
  visor.castShadow = true;
  visor.receiveShadow = true;
  g.add(body, head, visor);
  return g;
}

export const createProceduralHero = (color = 0x3b82f6): THREE.Group => proceduralHero(color);

function sparkOrb(): THREE.Group {
  const g = new THREE.Group();
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.22, 20, 16), new THREE.MeshBasicMaterial({ color: 0xfff3c4 }));
  const halo = new THREE.Mesh(
    new THREE.SphereGeometry(0.42, 20, 16),
    new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  const light = new THREE.PointLight(0xfbbf24, 2.2, 5);
  g.add(core, halo, light);
  g.position.y = 1.2;
  g.userData.isOrb = true;
  return g;
}

export interface PartyFigure {
  entry: RosterEntry;
  root: THREE.Group;
  /** Holder of the visible model (procedural bob / sink happens here) */
  inner: THREE.Group;
  animator: BattleAnimator;
  tile: Tile;
  target: THREE.Vector3 | null;
  moving: boolean;
  /** Grace window before switching run -> idle between chained tiles */
  idleDelay: number;
  /** Hidden placeholder waiting on async GLB load */
  pendingModel?: boolean;
}

function buildFigure(
  entry: RosterEntry,
  glb: { scene: THREE.Group; animations: THREE.AnimationClip[] } | null,
  surfaceY: number,
  character?: Character,
  extraClips?: THREE.AnimationClip[]
): PartyFigure {
  const root = new THREE.Group();
  root.name = `Party_${entry.id}`;
  const inner = new THREE.Group();
  let animator = new BattleAnimator(null, [], { characterName: entry.name });
  const userScale = character?.model3dScale ?? 1.0;
  const userOffsetY = character?.model3dOffsetY ?? 0.0;
  const userRotY = ((character?.model3dRotationY ?? 0) * Math.PI) / 180;

  if (glb) {
    const model = cloneSkeleton(glb.scene) as THREE.Group;
    model.traverse((o: any) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        o.frustumCulled = false;
      }
    });
    sanitizeCharacterMaterials(model);
    ensureUniqueMaterials(model);

    const box = computeCharacterBounds(model);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    model.position.set(-center.x, -box.min.y, -center.z);

    const baseScale = size.y > 0.001 ? 1.85 / size.y : 1;

    const scaler = new THREE.Group();
    scaler.add(model);
    scaler.scale.setScalar(baseScale * userScale);
    scaler.position.set(0, userOffsetY, 0);
    scaler.rotation.y = userRotY;
    inner.add(scaler);

    const combinedClips = extraClips && extraClips.length > 0
      ? [...glb.animations, ...extraClips]
      : glb.animations;
    const cleanClips = stripRootMotion(combinedClips, model);
    if (cleanClips.length > 0) {
      animator = new BattleAnimator(new THREE.AnimationMixer(model), cleanClips, {
        characterName: entry.name,
        model3dClips: character?.model3dClips,
        model3dImpactTimes: character?.model3dImpactTimes,
        model3dAbilityAnims: character?.model3dAbilityAnims,
        model3dAnimSpeed: character?.model3dAnimSpeed,
      });
      animator.play('idle');
    }
  } else {
    const fallback = entry.isSpark ? sparkOrb() : proceduralHero(entry.color);
    fallback.scale.setScalar(userScale);
    fallback.position.y += userOffsetY;
    fallback.rotation.y = userRotY;
    inner.add(fallback);
  }
  // root.y = floor surface (follows async floor loads), inner/shadow are local
  root.position.y = surfaceY;
  root.add(inner);
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.42 * Math.max(0.5, Math.min(2.5, userScale)), 20),
    new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: entry.isSpark ? 0.25 : 0.4, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.02;
  root.add(shadow);
  setBattleWeaponsVisible(root, false);
  return { entry, root, inner, animator, tile: { col: 0, row: 0 }, target: null, moving: false, idleDelay: 0 };
}

// ---------------------------------------------------------------------------
// Party: followers behind the leader + breadcrumb trail of the leader
// ---------------------------------------------------------------------------
export class Party {
  readonly roster: RosterEntry[];
  readonly ready: Promise<void>;
  followers: PartyFigure[] = [];
  /** Leader tiles, oldest -> newest (max BREADCRUMB_LENGTH) */
  trail: Tile[] = [];
  lastMoveDir: { x: number; z: number } | null = null;
  private group = new THREE.Group();
  private disposed = false;
  /** Running steps are finished quickly (battle start, ≤ 150 ms) */
  private rush = false;
  /** Prevents double-advancing followers when both onLeaderDepart and onLeaderArrive fire for the same step */
  private lastDepartKey: string | null = null;
  private canStepFn: (from: Tile, to: Tile) => boolean;

  constructor(
    private scene: THREE.Scene,
    characters: Character[],
    private tileToWorld: (col: number, row: number) => THREE.Vector3,
    private isWalkable: (col: number, row: number) => boolean,
    private surfaceY: () => number,
    rosterOptions?: BuildRosterOptions & {
      canStep?: (from: Tile, to: Tile) => boolean;
      prebuiltRoster?: RosterEntry[];
      hidePlaceholdersWhileLoading?: boolean;
      animationAssets?: AssetItem[];
      glbCache?: GlbParseCache;
    }
  ) {
    this.canStepFn = rosterOptions?.canStep ?? ((_from, to) => this.isWalkable(to.col, to.row));
    this.roster = rosterOptions?.prebuiltRoster && rosterOptions.prebuiltRoster.length > 0
      ? rosterOptions.prebuiltRoster
      : buildRoster(characters, rosterOptions);
    this.group.name = 'PartyFollowers';
    scene.add(this.group);
    // Placeholders immediately (optionally hidden when real GLBs are loading), GLBs replace them once loaded
    this.followers = this.roster.slice(1).map(e => {
      const fig = buildFigure(e, null, this.surfaceY());
      const char = characters.find(c => c.id === e.characterId);
      if (rosterOptions?.hidePlaceholdersWhileLoading && char?.model3dSrc) {
        fig.pendingModel = true;
        fig.root.visible = false;
      }
      return fig;
    });
    this.followers.forEach(f => this.group.add(f.root));
    this.ready = this.loadModels(characters, rosterOptions?.animationAssets ?? [], rosterOptions?.glbCache);
  }

  get leaderEntry(): RosterEntry {
    return this.roster[0];
  }

  private async loadModels(characters: Character[], animationAssets: AssetItem[], glbCache?: GlbParseCache) {
    await Promise.all(
      this.followers.map(async (initialFig, k) => {
        const char = characters.find(c => c.id === initialFig.entry.characterId);
        const glb = char?.model3dSrc && glbCache
          ? await glbCache.get(char.model3dSrc)
          : await loadCharacterGlb(char);
        if (this.disposed) return;
        const f = this.followers[k];
        if (!f || f.entry.id !== initialFig.entry.id) return;
        if (!glb) {
          f.pendingModel = false;
          f.root.visible = true;
          return;
        }
        let extraClips: THREE.AnimationClip[] = [];
        if (animationAssets.length > 0 && hasCompatibleHumanoidRig(glb.scene)) {
          try {
            extraClips = await buildRetargetedClipsForModel(glb.scene, animationAssets);
          } catch (err) {
            console.warn('[Party] Failed to retarget global animations:', err);
          }
          if (this.disposed) return;
        }
        const latest = this.followers[k];
        if (!latest || latest.entry.id !== initialFig.entry.id) return;
        latest.animator.dispose();
        const nf = buildFigure(latest.entry, glb, this.surfaceY(), char, extraClips);
        nf.tile = latest.tile;
        nf.target = latest.target;
        nf.moving = latest.moving;
        nf.idleDelay = latest.idleDelay;
        nf.pendingModel = false;
        nf.root.position.copy(latest.root.position);
        nf.root.rotation.y = latest.root.rotation.y;
        nf.root.visible = true;
        if (nf.moving) {
          nf.animator.play('run');
        }
        this.group.remove(latest.root);
        this.group.add(nf.root);
        this.followers[k] = nf;
      })
    );
  }

  dispose() {
    this.disposed = true;
    for (const f of this.followers) f.animator.dispose();
    this.scene.remove(this.group);
  }

  setVisible(v: boolean) {
    this.group.visible = v;
  }

  /**
   * Promotes a surviving follower (identified by `characterId ?? id`) to `roster[0]`
   * when the current leader is taken out by a dungeon trap.
   * Removes the promoted follower's duplicate 3D figure from the follower chain because
   * the main player root in DungeonTestView takes over rendering the new leader.
   */
  promoteLeader(nextLeaderKey: string): RosterEntry | null {
    const nextIdx = this.roster.findIndex(
      (e, idx) => idx > 0 && (e.characterId ?? e.id) === nextLeaderKey
    );
    if (nextIdx === -1) return null;

    const prevLeader = this.roster[0];
    const nextLeader = this.roster[nextIdx];
    this.roster[0] = nextLeader;
    this.roster[nextIdx] = prevLeader;

    const folIdx = this.followers.findIndex(
      f => (f.entry.characterId ?? f.entry.id) === nextLeaderKey
    );
    if (folIdx !== -1) {
      const [promotedFol] = this.followers.splice(folIdx, 1);
      promotedFol.animator.dispose();
      this.group.remove(promotedFol.root);
    }

    return nextLeader;
  }

  /**
   * Builds a contiguous, wall-safe chain of `count` tiles behind the leader.
   * Prefers existing trail tiles, then extends as a single connected chain away
   * from `lastMoveDir` (falling back to BFS only in tight dead-ends).
   */
  private tilesAround(leader: Tile, count: number): Tile[] {
    const out: Tile[] = [];
    const used = new Set([`${leader.col},${leader.row}`]);
    let anchor: Tile = leader;

    for (let k = this.trail.length - 2; k >= 0 && out.length < count; k--) {
      const t = this.trail[k];
      const key = `${t.col},${t.row}`;
      if (used.has(key) || !this.canStepFn(anchor, t)) continue;
      used.add(key);
      out.push(t);
      anchor = t;
    }

    // Prefer extending in a contiguous chain behind the leader (opposite of lastMoveDir first)
    const dir = this.lastMoveDir;
    const hasDir = dir !== null && (dir.x !== 0 || dir.z !== 0);
    const backX = hasDir ? -Math.sign(dir.x) : 0;
    const backZ = hasDir ? -Math.sign(dir.z) : -1;
    const preferredDirs: Tile[] = [
      { col: backX, row: backZ },
      { col: -backZ, row: backX },
      { col: backZ, row: -backX },
      { col: -backX, row: -backZ },
    ].filter(d => Math.abs(d.col) + Math.abs(d.row) === 1);
    const fallbackDirs: Tile[] = [
      { col: 0, row: -1 },
      { col: -1, row: 0 },
      { col: 1, row: 0 },
      { col: 0, row: 1 },
    ];
    const dirs = preferredDirs.length === 4 ? preferredDirs : fallbackDirs;

    while (out.length < count) {
      let extended = false;
      for (const d of dirs) {
        const nxt = { col: anchor.col + d.col, row: anchor.row + d.row };
        const key = `${nxt.col},${nxt.row}`;
        if (used.has(key) || !this.canStepFn(anchor, nxt)) continue;
        used.add(key);
        out.push(nxt);
        anchor = nxt;
        extended = true;
        break;
      }
      if (!extended) break;
    }

    // Fallback BFS if a dead-end prevented a straight chain
    if (out.length < count) {
      const queue: Tile[] = [leader, ...out];
      const seen = new Set(queue.map(t => `${t.col},${t.row}`));
      for (let head = 0; head < queue.length && out.length < count && head < 400; head++) {
        const cur = queue[head];
        for (const d of dirs) {
          const n = { col: cur.col + d.col, row: cur.row + d.row };
          const key = `${n.col},${n.row}`;
          if (seen.has(key) || !this.canStepFn(cur, n)) continue;
          seen.add(key);
          queue.push(n);
          if (!used.has(key) && out.length < count) {
            used.add(key);
            out.push(n);
          }
        }
      }
    }

    while (out.length < count) out.push({ ...leader });
    return out;
  }

  /** Instantly re-forms the chain around the leader (spawn, teleport, respawn) */
  resetAround(leader: Tile, keepTrail = false) {
    this.lastDepartKey = null;
    if (!keepTrail) this.trail = [{ ...leader }];
    const tiles = this.tilesAround(leader, this.followers.length);
    this.followers.forEach((f, k) => {
      f.tile = tiles[k];
      f.target = null;
      f.moving = false;
      f.idleDelay = 0;
      const p = this.tileToWorld(f.tile.col, f.tile.row);
      f.root.position.set(p.x, this.surfaceY(), p.z);
      if (!f.pendingModel) f.root.visible = true;
      f.animator.play('idle');
    });
  }

  /** Followers walk to chain tiles behind the leader (after a victory) */
  regroup(leader: Tile) {
    this.lastDepartKey = null;
    const tiles = this.tilesAround(leader, this.followers.length);
    this.followers.forEach((f, k) => this.walkTo(f, tiles[k]));
    this.pushTrail(leader);
  }

  private walkTo(f: PartyFigure, t: Tile) {
    f.tile = { ...t };
    f.idleDelay = 0;
    const p = this.tileToWorld(t.col, t.row);
    f.target = new THREE.Vector3(p.x, 0, p.z);
  }

  private pushTrail(t: Tile) {
    const last = this.trail[this.trail.length - 1];
    if (last && last.col === t.col && last.row === t.row) return;
    this.trail.push({ ...t });
    if (this.trail.length > BREADCRUMB_LENGTH) this.trail.shift();
  }

  private advanceFollowers(fromTile: Tile) {
    const prev = [fromTile, ...this.followers.map(f => ({ ...f.tile }))];
    this.followers.forEach((f, k) => {
      const t = prev[k];
      if (t.col !== f.tile.col || t.row !== f.tile.row) {
        this.walkTo(f, t);
      }
    });
  }

  /**
   * Leader just STARTED stepping from `fromTile` to `toTile`:
   * every follower begins moving immediately in the same frame so the party marches as one unit.
   */
  onLeaderDepart(fromTile: Tile, toTile: Tile) {
    if (fromTile.col === toTile.col && fromTile.row === toTile.row) return;
    const key = `${fromTile.col},${fromTile.row}->${toTile.col},${toTile.row}`;
    if (this.lastDepartKey === key) return;
    this.lastDepartKey = key;
    this.lastMoveDir = { x: toTile.col - fromTile.col, z: toTile.row - fromTile.row };
    this.pushTrail(fromTile);
    this.advanceFollowers(fromTile);
  }

  /** Leader reached a new tile: record trail, and advance followers if depart was skipped */
  onLeaderArrive(newTile: Tile, prevTile: Tile) {
    const key = `${prevTile.col},${prevTile.row}->${newTile.col},${newTile.row}`;
    this.lastMoveDir = { x: newTile.col - prevTile.col, z: newTile.row - prevTile.row };
    this.pushTrail(newTile);
    if (this.lastDepartKey === key) {
      this.lastDepartKey = null;
      return;
    }
    this.advanceFollowers(prevTile);
  }

  memberTiles(leader: Tile): Tile[] {
    return [leader, ...this.followers.map(f => f.tile)];
  }

  /** Finish running steps quickly (battle start, ≤ 150 ms) */
  hurry() {
    this.rush = this.followers.some(f => !!f.target);
  }

  tick(delta: number, elapsed: number, speed: number, frozen: boolean) {
    const surface = this.surfaceY();
    let anyTarget = false;
    for (const f of this.followers) {
      f.animator.mixer?.update(delta);
      if (f.entry.isSpark) {
        const orb = f.inner.children[0];
        if (orb?.userData?.isOrb) orb.position.y = 1.2 + Math.sin(elapsed * 2.2) * 0.08;
      }
      // While frozen (battle) the battle director owns position and height
      if (!frozen) f.root.position.y = surface;
      if (!f.target || (frozen && !this.rush)) {
        if (f.moving && !f.target) {
          if (frozen) {
            f.moving = false;
            f.idleDelay = 0;
            f.inner.position.y = 0;
            f.animator.play('idle');
          } else {
            f.idleDelay -= delta;
            if (f.idleDelay <= 0) {
              f.moving = false;
              f.idleDelay = 0;
              f.inner.position.y = 0;
              f.animator.play('idle');
            }
          }
        }
        continue;
      }
      anyTarget = true;
      const pos = f.root.position;
      const dx = f.target.x - pos.x;
      const dz = f.target.z - pos.z;
      const dist = Math.hypot(dx, dz);
      // Match leader pace closely; only catch up slightly faster if lagging behind >1 tile
      const stepSpeed = this.rush
        ? Math.max(speed * 6, dist / 0.15)
        : dist > 3.2 ? speed * 1.25 : speed * 1.03;
      const step = stepSpeed * delta;
      if (!f.moving) {
        f.moving = true;
        f.idleDelay = 0;
        f.animator.play('run', { timeScale: f.animator.runTimeScale(stepSpeed) });
      }
      if (dist > 0.001) f.root.rotation.y = Math.atan2(dx, dz);
      if (dist <= step) {
        pos.x = f.target.x;
        pos.z = f.target.z;
        f.target = null;
        f.idleDelay = 0.18;
      } else {
        pos.x += (dx / dist) * step;
        pos.z += (dz / dist) * step;
      }
      if (!f.animator.has('run') && !f.entry.isSpark) f.inner.position.y = Math.abs(Math.sin(elapsed * 12)) * 0.05;
    }
    if (!anyTarget) this.rush = false;
  }
}
