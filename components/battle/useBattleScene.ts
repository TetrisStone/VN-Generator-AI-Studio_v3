// Binds the pure battle engine to the existing Three.js dungeon scene:
// detection, arena grids, camera, figure movement and animated event playback.
// DungeonTestView only provides a BattleBridge and forwards input / ticks.
import * as THREE from 'three';
import { useCallback, useMemo, useRef, useState } from 'react';
import type { AbilityAnimConfig, AbilityElement, AssetItem, BattleClipKey, BattleVideoConfig, Character, EnemyTemplate, FormationSlotPos } from '../../types';
import { matchBattleFinisherVideos } from '../../utils/assetUtils';
import { chooseRespawnTile, detectEncounter, hasLineOfSight, selectEnemyGroup, tileDist, type EnemyCandidate, type Encounter, type Tile } from '../../battle/detection';
import { chunksCanCross, gridToWorldTile, placeEnemiesTactically, placeSide, selectArena, type Arena, type Chunk } from '../../battle/arena';
import {
  abilityOf, actionUnavailableReason, actorHasOptions, applyAction, applySparkFinisherChoice, canAct, createBattle, endTurn, enemyTurnOrder, getCombatant,
  hasAnyValidAction, needsSingleTarget, resolvePostBattlePartyState, startTurn, validMoveTiles, validTargets, enemyPersistence,
  type PostBattlePartyState,
} from '../../battle/engine';
import { decideEnemyAction } from '../../battle/ai';
import { resolveEnemyStats } from '../../battle/stats';
import { randomSeed } from '../../battle/rng';
import { elementColorHex } from '../../battle/abilities';
import {
  BATTLE_WEAPON_RE,
  BattleAnimator,
  BattleEventQueue,
  ensureUniqueMaterials,
  setBattleWeaponsVisible,
  setObjectOpacity,
  setObjectRedEmissive,
} from '../../battle/animation';
import type { ActionId, BattleAction, BattleEvent, BattleState, Combatant, CombatantInit, FinisherChoice, GridPos, Outcome, Side } from '../../battle/types';
import type { Party } from './figures';
import { BattleVfxManager } from './battleVfx';
import { playBattleSfx, preloadBattleSfx, type BattleWeaponStyle } from './battleAudio';

// ---------------------------------------------------------------------------
// Bridge & UI types
// ---------------------------------------------------------------------------
export interface PlacedFigureLike {
  id: string;
  kind: 'npc' | 'enemy';
  libraryId: string;
  col: number;
  row: number;
  rotationY: number;
  sectionId?: string;
  characterId?: string;
  enemyTemplateId?: string;
  groupId?: string;
}

export type EnemyStateMap = Record<string, { kraft?: number; defeated?: boolean }>;

export interface BattleBridge {
  scene: THREE.Scene;
  camera: THREE.OrthographicCamera;
  camTarget: THREE.Vector3;
  container: HTMLElement;
  getFrustum(): number;
  setFrustum(f: number): void;
  tileSize: number;
  /** World position of a sub-tile (y = floor surface) */
  tileToWorld(col: number, row: number): THREE.Vector3;
  /** Walkable sub-tile of the CURRENT section */
  isWalkable(col: number, row: number): boolean;
  /** Wall/door blocked edges of the CURRENT section for wall-aware line of sight */
  blockedEdges?: () => ReadonlySet<string>;
  section(): string;
  dungeonId(): string;
  characters(): Character[];
  enemies?: () => EnemyTemplate[];
  assets?: () => AssetItem[];
  partyFormation?: () => Record<string, FormationSlotPos> | undefined;
  party(): Party | null;
  npcLibrary(): Array<{
    id: string;
    model3dClips?: Partial<Record<BattleClipKey, string>>;
    model3dImpactTimes?: Partial<Record<BattleClipKey, number>>;
    model3dAbilityAnims?: Record<string, AbilityAnimConfig>;
    model3dAnimSpeed?: number;
  }>;
  figures(): PlacedFigureLike[];
  figureHolder(id: string): THREE.Object3D | undefined;
  figureName(f: PlacedFigureLike): string;
  leaderRoot(): THREE.Object3D | null;
  leaderTile(): Tile;
  leaderAnimator(): BattleAnimator;
  leaderStop(): void;
  /** Sync the movement engine after the battle moved / teleported the leader */
  leaderSync(tile: Tile, facing: number): void;
  enemyState(): EnemyStateMap;
  persistEnemyState(patch: EnemyStateMap): void;
  /** Dungeon-run Spark Heal & Drain bars & unrevived companions */
  sparkKraft?: () => number | undefined;
  sparkDrainKraft?: () => number | undefined;
  defeatedHeroIds?: () => ReadonlySet<string>;
  persistPartyState?: (post: PostBattlePartyState) => void;
  onFinished(): void;
}

export interface BattleFinisherPrompt {
  actorName: string;
  targetName: string;
  isSpark: boolean;
  hasFinishVideo: boolean;
  hasExecuteVideo: boolean;
}

export interface BattleFloater {
  id: number;
  x: number;
  y: number;
  text: string;
  kind: 'damage' | 'crit' | 'heal' | 'coup' | 'kraft' | 'info' | 'block';
}

export interface BattleUi {
  active: boolean;
  inputEnabled: boolean;
  state: BattleState | null;
  banner: { text: string; tone: 'hero' | 'enemy' | 'victory' | 'defeat' } | null;
  selectedId: string | null;
  actionId: ActionId | null;
  /** Combatant currently hovered on the 3D grid OR on a HUD card (bidirectional highlight) */
  hoveredId: string | null;
  hoverTargetId: string | null;
  validTargetIds: string[];
  validMoveTiles: GridPos[];
  floaters: BattleFloater[];
  anchors: Record<string, { x: number; y: number }>;
  message: string | null;
  defeatText: string | null;
  finisherPrompt: BattleFinisherPrompt | null;
  activeVideoSrc: string | null;
}

export const INITIAL_BATTLE_UI: BattleUi = {
  active: false,
  inputEnabled: false,
  state: null,
  banner: null,
  selectedId: null,
  actionId: null,
  hoveredId: null,
  hoverTargetId: null,
  validTargetIds: [],
  validMoveTiles: [],
  floaters: [],
  anchors: {},
  message: null,
  defeatText: null,
  finisherPrompt: null,
  activeVideoSrc: null,
};

// ---------------------------------------------------------------------------
// Internal types
// ---------------------------------------------------------------------------
interface Fighter {
  id: string;
  side: Side;
  isLeader: boolean;
  persistentAnimator: boolean;
  root: THREE.Object3D;
  baseY: number;
  anim: () => BattleAnimator;
  home: THREE.Vector3;
  /** Enemies: dungeon start transform (defeat reset) */
  origin?: { x: number; z: number; rotY: number; tile: Tile };
  /** Fallback figure created for the battle only (removed afterwards) */
  temp?: boolean;
  stars: THREE.Group;
  shield: THREE.Group;
  shownStatus: 'active' | 'dizzy' | 'defeated';
}

interface GridTile {
  side: Side;
  pos: GridPos;
  fill: THREE.Mesh;
  border: THREE.Mesh;
  phase: number;
}

interface Tween {
  t: number;
  dur: number;
  fn: (k: number) => void;
  resolve: () => void;
}

const HERO_GRID = new THREE.Color(0x22d3ee);
const ENEMY_GRID = new THREE.Color(0xf97316);
const TARGET_HERO = new THREE.Color(0x4ade80);
const TARGET_ENEMY = new THREE.Color(0xfde047);
const SELECTED = new THREE.Color(0x93c5fd);
const INVALID = new THREE.Color(0x475569);
const WHITE = new THREE.Color(0xffffff);

const ease = (k: number) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);

// ---------------------------------------------------------------------------
// Director
// ---------------------------------------------------------------------------
export class BattleDirector {
  ui: BattleUi = { ...INITIAL_BATTLE_UI };
  active = false;
  /** Detection paused after a defeat until the first movement input */
  paused = false;
  /** Leader walks during the battle (procedural run pose in the host loop) */
  leaderMoving = false;

  private state: BattleState | null = null;
  private arena: Arena | null = null;
  private fighters = new Map<string, Fighter>();
  private hidden: THREE.Object3D[] = [];
  private grid: GridTile[] = [];
  private gridGroup: THREE.Group | null = null;
  private gridAlpha = 0;
  private fx = new THREE.Group();
  private tweens: Tween[] = [];
  private savedCam: { pos: THREE.Vector3; target: THREE.Vector3; frustum: number } | null = null;
  private arenaCamPos: THREE.Vector3 | null = null;
  private hoverKey: string | null = null;
  private floaterSeq = 1;
  private floaterStack = new Map<string, { time: number; count: number }>();
  private elapsed = 0;
  private disposed = false;
  private raycaster = new THREE.Raycaster();
  private involvedEnemyOrigins: Array<Tile & { ini: number }> = [];
  private preBattleLeaderTile: Tile | null = null;
  private queue = new BattleEventQueue();
  private vfx: BattleVfxManager;
  private finisherChoiceResolve: ((choice: FinisherChoice) => void) | null = null;
  private videoDoneResolve: (() => void) | null = null;
  private onResize = () => this.computeAnchors();

  constructor(private b: BattleBridge, private pushUi: (ui: BattleUi) => void) {
    this.fx.name = 'BattleFx';
    b.scene.add(this.fx);
    this.vfx = new BattleVfxManager(this.fx);
    window.addEventListener('resize', this.onResize);
  }

  dispose() {
    this.disposed = true;
    this.finisherChoiceResolve?.('none');
    this.finisherChoiceResolve = null;
    this.videoDoneResolve?.();
    this.videoDoneResolve = null;
    window.removeEventListener('resize', this.onResize);
    this.queue.clear();
    this.vfx.dispose();
    for (const tw of [...this.tweens]) tw.resolve();
    this.tweens = [];
    for (const f of this.fighters.values()) {
      f.anim().cancelPending();
      if (!f.persistentAnimator) f.anim().dispose();
      if (f.temp) this.b.scene.remove(f.root);
    }
    this.removeGrid();
    this.b.scene.remove(this.fx);
  }

  private emit(patch: Partial<BattleUi>) {
    this.ui = { ...this.ui, ...patch };
    if (!this.disposed) this.pushUi(this.ui);
  }

  // ------------------------------------------------------------- timing
  private tween(dur: number, fn: (k: number) => void): Promise<void> {
    return new Promise(resolve => {
      if (dur <= 0 || this.disposed) {
        try { fn(1); } catch { /* noop */ }
        resolve();
        return;
      }
      this.tweens.push({ t: 0, dur, fn, resolve });
    });
  }
  private wait(s: number) {
    return this.tween(s, () => {});
  }

  tick(delta: number, elapsed: number) {
    this.elapsed = elapsed;
    if (this.tweens.length) {
      for (const tw of [...this.tweens]) {
        tw.t += delta;
        const k = Math.min(1, tw.t / tw.dur);
        try { tw.fn(k); } catch (err) { console.warn('[battle] tween failed:', err); }
        if (k >= 1) {
          this.tweens.splice(this.tweens.indexOf(tw), 1);
          tw.resolve();
        }
      }
    }
    this.vfx.update(delta);
    if (!this.active) return;
    this.updateGridVisuals();
    const surface = this.surfaceY();
    for (const f of this.fighters.values()) {
      const p = f.root.position;
      f.stars.position.set(p.x, surface + 2.15, p.z);
      f.stars.rotation.y = elapsed * 3;
      // Position translucent barrier in front of the figure facing outward
      const fwdX = Math.sin(f.root.rotation.y);
      const fwdZ = Math.cos(f.root.rotation.y);
      f.shield.position.set(p.x + fwdX * 0.62, surface + 1.0, p.z + fwdZ * 0.62);
      f.shield.rotation.y = f.root.rotation.y;
      const pulseOp = 0.28 + Math.sin(elapsed * 4) * 0.08;
      f.shield.children.forEach((ch: any) => {
        if (ch.material) ch.material.opacity = ch.userData?.edge ? pulseOp * 1.9 : pulseOp;
      });
    }
  }

  private surfaceY(): number {
    return this.b.tileToWorld(0, 0).y;
  }

  // ------------------------------------------------------------- detection
  private enemyPool(): Array<EnemyCandidate & { fig: PlacedFigureLike }> {
    const section = this.b.section();
    const es = this.b.enemyState();
    const did = this.b.dungeonId();
    return this.b
      .figures()
      .filter(n => n.kind === 'enemy' && (n.sectionId ?? 'root') === section && !es[`${did}:${n.id}`]?.defeated)
      .map(n => ({ id: n.id, col: n.col, row: n.row, ini: this.enemyStats(n).ini, groupId: n.groupId || undefined, fig: n }));
  }

  private resolveEnemyTemplateId(n: PlacedFigureLike): string | undefined {
    return n.enemyTemplateId ??
      (n.libraryId?.startsWith('enemy_tpl_') ? n.libraryId.slice('enemy_tpl_'.length) : undefined);
  }

  private resolveEnemyTemplate(n: PlacedFigureLike): EnemyTemplate | undefined {
    const tplId = this.resolveEnemyTemplateId(n);
    return tplId ? this.b.enemies?.().find(x => x.id === tplId) : undefined;
  }

  private enemyStats(n: PlacedFigureLike) {
    const tpl = this.resolveEnemyTemplate(n);
    if (tpl) return resolveEnemyStats(tpl.battleStats);
    const c = n.characterId ? this.b.characters().find(x => x.id === n.characterId) : undefined;
    return resolveEnemyStats(c?.battleStats);
  }

  /** Called whenever the leader (and with it the chain) reached a new tile */
  checkEncounter() {
    if (this.active || this.paused) return;
    const party = this.b.party();
    if (!party) return;
    const leader = this.b.leaderTile();
    const enc = detectEncounter({
      leader,
      leaderIni: party.leaderEntry.stats.ini,
      members: party.memberTiles(leader),
      enemies: this.enemyPool(),
      walkable: (c, r) => this.b.isWalkable(c, r),
      blockedEdges: this.b.blockedEdges?.(),
    });
    if (enc) this.startBattle(enc);
  }

  /** E on an adjacent enemy: the heroes strike first */
  engage(enemyId: string) {
    if (this.active) return;
    this.paused = false;
    if (this.enemyPool().some(e => e.id === enemyId)) {
      this.startBattle({ triggerId: enemyId, initiative: 'hero', kind: 'first_strike' });
    }
  }

  resumeDetection() {
    this.paused = false;
  }

  // ------------------------------------------------------------- start
  private chunkFits(c: Chunk): boolean {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      if (!this.b.isWalkable(c.cx * 3 + i, c.cz * 3 + j)) return false;
    }
    return true;
  }

  private gridWorld(side: Side, pos: GridPos): THREE.Vector3 {
    const t = gridToWorldTile(this.arena!, side, pos);
    const p = this.b.tileToWorld(t.col, t.row);
    return new THREE.Vector3(p.x, 0, p.z);
  }

  private makeStatusFx(): { stars: THREE.Group; shield: THREE.Group } {
    const stars = new THREE.Group();
    for (let k = 0; k < 3; k++) {
      const s = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.09),
        new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      const a = (k / 3) * Math.PI * 2;
      s.position.set(Math.cos(a) * 0.38, Math.sin(a * 2) * 0.05, Math.sin(a) * 0.38);
      stars.add(s);
    }
    stars.visible = false;

    const shield = new THREE.Group();
    const plate = new THREE.Mesh(
      new THREE.CircleGeometry(0.55, 6),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.28,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    const rim = new THREE.Mesh(
      new THREE.RingGeometry(0.49, 0.56, 6),
      new THREE.MeshBasicMaterial({
        color: 0x7dd3fc,
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    rim.userData.edge = true;
    shield.add(plate, rim);
    shield.visible = false;
    this.fx.add(stars, shield);
    return { stars, shield };
  }

  private fallbackEnemyFigure(): THREE.Group {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.8, 4, 12), new THREE.MeshLambertMaterial({ color: 0xb91c1c }));
    body.position.y = this.surfaceY() + 0.75;
    g.add(body);
    this.b.scene.add(g);
    return g;
  }

  private startBattle(enc: Encounter) {
    const party = this.b.party();
    const pool = this.enemyPool();
    const trigger = pool.find(p => p.id === enc.triggerId);
    if (!party || !trigger) return;
    this.active = true;
    preloadBattleSfx();
    this.queue.clear();
    this.queue = new BattleEventQueue();
    this.b.leaderStop();
    party.hurry();

    const blockedEdges = this.b.blockedEdges?.();
    const walkable = (c: number, r: number) => this.b.isWalkable(c, r);
    const group = selectEnemyGroup(trigger, pool, { walkable, blockedEdges }) as Array<EnemyCandidate & { fig: PlacedFigureLike }>;
    const leaderTile = this.b.leaderTile();
    this.preBattleLeaderTile = { ...leaderTile };
    const arena = selectArena({
      leaderTile,
      enemyTile: trigger,
      lastMoveDir: party.lastMoveDir,
      fits: c => this.chunkFits(c),
      canCross: (a, b) => chunksCanCross(a, b, blockedEdges),
    });
    this.arena = arena;

    // --- placement: honor explicit 3x3 party formation when available, else fallback to placeSide
    const heroOrder = [{ entry: party.roster[0], tile: leaderTile }, ...party.followers.map(f => ({ entry: f.entry, tile: f.tile }))];
    const fallbackHeroPos = placeSide(heroOrder.map(h => ({ id: h.entry.id, col: h.tile.col, row: h.tile.row })), 'hero', arena);
    const customFormation = this.b.partyFormation?.();
    const heroPos = new Map<string, GridPos>();
    const usedHeroTiles = new Set<string>();
    for (const h of heroOrder) {
      const fpos = h.entry.characterId ? customFormation?.[h.entry.characterId] : undefined;
      if (fpos && fpos.row >= 0 && fpos.row <= 2 && fpos.lane >= 0 && fpos.lane <= 2) {
        const key = `${fpos.row}:${fpos.lane}`;
        if (!usedHeroTiles.has(key)) {
          heroPos.set(h.entry.id, { row: fpos.row, lane: fpos.lane });
          usedHeroTiles.add(key);
        }
      }
    }
    for (const h of heroOrder) {
      if (heroPos.has(h.entry.id)) continue;
      const fb = fallbackHeroPos.get(h.entry.id);
      if (fb && !usedHeroTiles.has(`${fb.row}:${fb.lane}`)) {
        heroPos.set(h.entry.id, fb);
        usedHeroTiles.add(`${fb.row}:${fb.lane}`);
      } else {
        outer: for (let r = 0; r <= 2; r++) {
          for (let l = 0; l <= 2; l++) {
            if (!usedHeroTiles.has(`${r}:${l}`)) {
              heroPos.set(h.entry.id, { row: r, lane: l });
              usedHeroTiles.add(`${r}:${l}`);
              break outer;
            }
          }
        }
      }
    }

    const members = party.memberTiles(leaderTile);
    const nearest = (t: Tile) => Math.min(...members.map(m => tileDist(m, t)));
    const enemiesSorted = [...group].sort((a, b) => nearest(a) - nearest(b) || a.id.localeCompare(b.id));
    const enemyResolved = enemiesSorted.map(e => {
      const tpl = this.resolveEnemyTemplate(e.fig);
      const stats = this.enemyStats(e.fig);
      return { e, tpl, stats };
    });
    const enemyPos = placeEnemiesTactically(
      enemyResolved.map(({ e, tpl, stats }) => ({
        id: e.id,
        archetype: tpl?.archetype,
        combatClass: stats.combatClass,
        attackRange: stats.attackRange,
        abilityId: stats.abilityId,
        def: stats.def,
        maxHp: stats.maxHp,
        atk: stats.atk,
      }))
    );

    // --- engine state
    const es = this.b.enemyState();
    const did = this.b.dungeonId();
    const persistedSparkKraft = this.b.sparkKraft?.();
    const persistedSparkDrainKraft = this.b.sparkDrainKraft?.();
    const defeatedHeroes = this.b.defeatedHeroIds?.();
    const inits: CombatantInit[] = [];
    for (const h of heroOrder) {
      const heroKey = h.entry.characterId ?? h.entry.id;
      const preDefeated = !h.entry.isSpark && !!defeatedHeroes?.has(heroKey);
      inits.push({
        id: h.entry.id, name: h.entry.name, side: 'hero', isSpark: h.entry.isSpark, stats: h.entry.stats,
        pos: heroPos.get(h.entry.id) ?? { row: 2, lane: 1 }, characterId: h.entry.characterId,
        kraft: h.entry.isSpark ? persistedSparkKraft : undefined,
        drainKraft: h.entry.isSpark ? persistedSparkDrainKraft : undefined,
        initialStatus: preDefeated ? 'defeated' : 'active',
      });
    }
    this.involvedEnemyOrigins = [];
    for (const { e, stats } of enemyResolved) {
      this.involvedEnemyOrigins.push({ col: e.col, row: e.row, ini: stats.ini });
      const resolvedEnemyTplId = this.resolveEnemyTemplateId(e.fig);
      inits.push({
        id: e.id, name: this.b.figureName(e.fig), side: 'enemy', stats, pos: enemyPos.get(e.id) ?? { row: 0, lane: 1 },
        kraft: es[`${did}:${e.id}`]?.kraft, placementId: e.id, characterId: e.fig.characterId, enemyTemplateId: resolvedEnemyTplId,
      });
    }
    this.state = createBattle(inits, enc.initiative, randomSeed());

    // --- fighters (reusing existing scene objects + single AnimationMixer per figure)
    this.fighters.clear();
    const leaderRoot = this.b.leaderRoot();
    const leaderAnimator = this.b.leaderAnimator();
    for (const h of heroOrder) {
      const isLeader = h.entry.id === party.roster[0].id;
      const fol = party.followers.find(f => f.entry.id === h.entry.id);
      const root = isLeader ? leaderRoot : fol?.root;
      if (!root) continue;
      const cState = getCombatant(this.state, h.entry.id);
      const startsDefeated = cState?.status === 'defeated';
      ensureUniqueMaterials(root);
      setObjectOpacity(root, startsDefeated ? 0 : 1);
      setObjectRedEmissive(root, 0);
      setBattleWeaponsVisible(root, !startsDefeated);
      root.visible = !startsDefeated;
      const { stars, shield } = this.makeStatusFx();
      const animator = isLeader
        ? leaderAnimator
        : fol?.animator ?? new BattleAnimator(null, [], { characterName: h.entry.name });
      this.fighters.set(h.entry.id, {
        id: h.entry.id, side: 'hero', isLeader, persistentAnimator: !isLeader, root, baseY: root.position.y,
        anim: () => animator,
        home: this.gridWorld('hero', heroPos.get(h.entry.id)!), stars, shield,
        shownStatus: startsDefeated ? 'defeated' : 'active',
      });
    }
    const chars = this.b.characters();
    const npcLib = this.b.npcLibrary();
    for (const { e, tpl: linkedEnemyTpl } of enemyResolved) {
      let root = this.b.figureHolder(e.id);
      let temp = false;
      if (!root) {
        root = this.fallbackEnemyFigure();
        const p = this.b.tileToWorld(e.col, e.row);
        root.position.set(p.x, 0, p.z);
        temp = true;
      }
      ensureUniqueMaterials(root);
      setObjectOpacity(root, 1);
      setObjectRedEmissive(root, 0);
      setBattleWeaponsVisible(root, true);
      const ud = root.userData ?? {};
      // Clear any seated fine-tuning offset so sitting enemies stand cleanly in the battle arena
      if (ud.innerAdjuster && ud.baseInnerPos) {
        ud.innerAdjuster.position.set(ud.baseInnerPos.x, ud.baseInnerPos.y, ud.baseInnerPos.z);
      }
      const libEntry = npcLib.find(x => x.id === e.fig.libraryId);
      const linkedChar = e.fig.characterId ? chars.find(c => c.id === e.fig.characterId) : undefined;
      const mergedClips =
        libEntry?.model3dClips || linkedChar?.model3dClips || linkedEnemyTpl?.model3dClips
          ? { ...libEntry?.model3dClips, ...linkedChar?.model3dClips, ...linkedEnemyTpl?.model3dClips }
          : undefined;
      const mergedImpacts =
        libEntry?.model3dImpactTimes || linkedChar?.model3dImpactTimes || linkedEnemyTpl?.model3dImpactTimes
          ? { ...libEntry?.model3dImpactTimes, ...linkedChar?.model3dImpactTimes, ...linkedEnemyTpl?.model3dImpactTimes }
          : undefined;
      const mergedAbilities =
        libEntry?.model3dAbilityAnims || linkedChar?.model3dAbilityAnims || linkedEnemyTpl?.model3dAbilityAnims
          ? { ...libEntry?.model3dAbilityAnims, ...linkedChar?.model3dAbilityAnims, ...linkedEnemyTpl?.model3dAbilityAnims }
          : undefined;
      const mergedAnimSpeed =
        linkedEnemyTpl?.model3dAnimSpeed ?? linkedChar?.model3dAnimSpeed ?? libEntry?.model3dAnimSpeed;
      const animator = new BattleAnimator(ud.mixer ?? null, ud.clips ?? [], {
        characterName: this.b.figureName(e.fig),
        model3dClips: mergedClips,
        model3dImpactTimes: mergedImpacts,
        model3dAbilityAnims: mergedAbilities,
        model3dAnimSpeed: mergedAnimSpeed,
        current: ud.idleAction ?? null,
        onChange: (a) => { ud.idleAction = a; },
      });
      const { stars, shield } = this.makeStatusFx();
      this.fighters.set(e.id, {
        id: e.id, side: 'enemy', isLeader: false, persistentAnimator: false, root, baseY: root.position.y,
        anim: () => animator,
        home: this.gridWorld('enemy', enemyPos.get(e.id)!), stars, shield, shownStatus: 'active', temp,
        origin: { x: root.position.x, z: root.position.z, rotY: root.rotation.y, tile: { col: e.col, row: e.row } },
      });
    }

    this.emit({
      ...INITIAL_BATTLE_UI,
      active: true,
      state: this.state,
      banner: { text: enc.kind === 'first_strike' ? 'Erstschlag!' : 'Hinterhalt!', tone: enc.initiative },
    });
    void this.queue.enqueue(() => this.intro()).catch(err => {
      console.error('[battle] intro failed:', err);
    });
  }

  private hideBystanders() {
    const a = this.arena!;
    const inArena = (t: Tile) => {
      const cx = Math.floor((t.col + 1) / 3);
      const cz = Math.floor((t.row + 1) / 3);
      return (cx === a.a.cx && cz === a.a.cz) || (cx === a.b.cx && cz === a.b.cz);
    };
    const section = this.b.section();
    this.hidden = [];
    for (const n of this.b.figures()) {
      if ((n.sectionId ?? 'root') !== section || this.fighters.has(n.id) || !inArena(n)) continue;
      const h = this.b.figureHolder(n.id);
      if (h && h.visible) {
        h.visible = false;
        this.hidden.push(h);
      }
    }
  }

  private async intro() {
    const s0 = this.state!;
    void this.wait(1.1).then(() => this.emit({ banner: null }));
    this.hideBystanders();
    await this.cameraToArena(0.6);
    this.buildGrid();
    const walks: Promise<void>[] = [this.fadeGrid(1, 0.3)];
    for (const f of this.fighters.values()) {
      if (f.shownStatus === 'defeated') continue;
      walks.push(this.moveTo(f, f.home, 7, 0.6));
    }
    await Promise.all(walks);
    for (const f of this.fighters.values()) {
      if (f.shownStatus === 'defeated') continue;
      this.faceEnemy(f);
    }
    this.computeAnchors();
    // Enemies that enter with 0 Kraft are dizzy from the start
    this.syncStatusVisuals();
    const r = startTurn(s0);
    this.state = r.state;
    await this.play(r.events);
    await this.advance();
  }

  // ------------------------------------------------------------- camera
  private async cameraToArena(dur: number) {
    const { camera, camTarget } = this.b;
    const a = this.arena!;
    this.savedCam = { pos: camera.position.clone(), target: camTarget.clone(), frustum: this.b.getFrustum() };
    const ca = this.b.tileToWorld(a.a.cx * 3, a.a.cz * 3);
    const cb = this.b.tileToWorld(a.b.cx * 3, a.b.cz * 3);
    const center = new THREE.Vector3((ca.x + cb.x) / 2, 0.45, (ca.z + cb.z) / 2);
    const offset = camera.position.clone().sub(camTarget);

    // Required frustum: project the arena box (16 m x 8 m, 0..2.4 m high)
    const half = (this.b.tileSize * 3) / 2;
    const minX = Math.min(ca.x, cb.x) - half;
    const maxX = Math.max(ca.x, cb.x) + half;
    const minZ = Math.min(ca.z, cb.z) - half;
    const maxZ = Math.max(ca.z, cb.z) + half;
    const probe = camera.clone();
    probe.position.copy(center).add(offset);
    probe.lookAt(center);
    probe.updateMatrixWorld(true);
    const inv = probe.matrixWorldInverse;
    const c0 = center.clone().applyMatrix4(inv);
    let mx = 0;
    let my = 0;
    for (const x of [minX, maxX]) for (const z of [minZ, maxZ]) for (const y of [ca.y, ca.y + 2.4]) {
      const v = new THREE.Vector3(x, y, z).applyMatrix4(inv);
      mx = Math.max(mx, Math.abs(v.x - c0.x));
      my = Math.max(my, Math.abs(v.y - c0.y));
    }
    const aspect = this.b.container.clientWidth / Math.max(1, this.b.container.clientHeight);
    // extra room for the HUD at the bottom/top of the screen
    const targetFrustum = Math.max(2 * my, (2 * mx) / aspect) * 1.32;

    const fromT = camTarget.clone();
    const fromF = this.b.getFrustum();
    await this.tween(dur, k => {
      const e = ease(k);
      camTarget.lerpVectors(fromT, center, e);
      camera.position.copy(camTarget).add(offset);
      camera.lookAt(camTarget);
      this.b.setFrustum(fromF + (targetFrustum - fromF) * e);
    });
    this.arenaCamPos = camera.position.clone();
  }

  private async shakeCamera(intensity = 0.2, dur = 0.22) {
    const base = this.arenaCamPos;
    if (!base || !this.active || this.disposed) return;
    const { camera, camTarget } = this.b;
    await this.tween(dur, k => {
      if (!this.active || this.disposed) return;
      const damp = 1 - k;
      const sx = Math.sin(k * Math.PI * 10) * intensity * damp;
      const sy = Math.cos(k * Math.PI * 8) * intensity * 0.7 * damp;
      camera.position.set(base.x + sx, base.y + sy, base.z - sx * 0.5);
      camera.lookAt(camTarget);
    });
    if (this.active && !this.disposed && this.arenaCamPos) {
      camera.position.copy(this.arenaCamPos);
      camera.lookAt(camTarget);
    }
  }

  private async cameraBack(dur: number, focus: THREE.Vector3) {
    const saved = this.savedCam;
    if (!saved) return;
    const { camera, camTarget } = this.b;
    const offset = camera.position.clone().sub(camTarget);
    const fromT = camTarget.clone();
    const toT = new THREE.Vector3(focus.x, 0.45, focus.z);
    const fromF = this.b.getFrustum();
    await this.tween(dur, k => {
      const e = ease(k);
      camTarget.lerpVectors(fromT, toT, e);
      camera.position.copy(camTarget).add(offset);
      camera.lookAt(camTarget);
      this.b.setFrustum(fromF + (saved.frustum - fromF) * e);
    });
    this.savedCam = null;
    this.arenaCamPos = null;
  }

  private project(p: THREE.Vector3): { x: number; y: number } {
    const v = p.clone().project(this.b.camera);
    return {
      x: ((v.x + 1) / 2) * this.b.container.clientWidth,
      y: ((1 - v.y) / 2) * this.b.container.clientHeight,
    };
  }

  private computeAnchors() {
    if (!this.active) return;
    const anchors: Record<string, { x: number; y: number }> = {};
    const y = this.surfaceY() + 2.35;
    for (const f of this.fighters.values()) anchors[f.id] = this.project(new THREE.Vector3(f.home.x, y, f.home.z));
    this.emit({ anchors });
  }

  // ------------------------------------------------------------- grid
  private buildGrid() {
    this.removeGrid();
    const g = new THREE.Group();
    g.name = 'BattleGrid';
    const size = this.b.tileSize - 0.16;
    const y = this.surfaceY() + 0.02;
    const band = 0.05;
    for (const side of ['hero', 'enemy'] as Side[]) {
      for (let row = 0; row < 3; row++) for (let lane = 0; lane < 3; lane++) {
        const pos = { row, lane };
        const w = this.gridWorld(side, pos);
        const color = side === 'hero' ? HERO_GRID : ENEMY_GRID;
        const fill = new THREE.Mesh(
          new THREE.PlaneGeometry(size, size),
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
        );
        fill.rotation.x = -Math.PI / 2;
        fill.position.set(w.x, y, w.z);
        fill.userData = { side, row, lane };
        const shape = new THREE.Shape();
        const o = size / 2;
        shape.moveTo(-o, -o); shape.lineTo(o, -o); shape.lineTo(o, o); shape.lineTo(-o, o); shape.lineTo(-o, -o);
        const hole = new THREE.Path();
        const ii = o - band;
        hole.moveTo(-ii, -ii); hole.lineTo(-ii, ii); hole.lineTo(ii, ii); hole.lineTo(ii, -ii); hole.lineTo(-ii, -ii);
        shape.holes.push(hole);
        const border = new THREE.Mesh(
          new THREE.ShapeGeometry(shape),
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
        );
        border.rotation.x = -Math.PI / 2;
        border.position.set(w.x, y + 0.002, w.z);
        g.add(fill, border);
        this.grid.push({ side, pos, fill, border, phase: (row * 3 + lane) * 0.4 });
      }
    }
    this.b.scene.add(g);
    this.gridGroup = g;
    this.gridAlpha = 0;
  }

  private removeGrid() {
    if (!this.gridGroup) return;
    this.b.scene.remove(this.gridGroup);
    this.gridGroup.traverse((o: any) => {
      if (o.isMesh) {
        o.geometry.dispose();
        o.material.dispose();
      }
    });
    this.gridGroup = null;
    this.grid = [];
  }

  private fadeGrid(to: number, dur: number) {
    const from = this.gridAlpha;
    return this.tween(dur, k => { this.gridAlpha = from + (to - from) * k; });
  }

  private occupantAt(side: Side, pos: GridPos): string | null {
    const c = this.state?.combatants.find(x => x.side === side && x.pos.row === pos.row && x.pos.lane === pos.lane && x.status !== 'defeated');
    return c ? c.id : null;
  }

  private isValidMoveTile(side: Side, pos: GridPos): boolean {
    if (side !== 'hero' || this.ui.actionId !== 'move') return false;
    return this.ui.validMoveTiles.some(m => m.row === pos.row && m.lane === pos.lane);
  }

  private updateGridVisuals() {
    if (!this.grid.length) return;
    const s = this.state;
    const selectedId = this.ui.selectedId;
    const targets = new Set(this.ui.validTargetIds);
    for (const t of this.grid) {
      const key = `${t.side}:${t.pos.row}:${t.pos.lane}`;
      const occ = this.occupantAt(t.side, t.pos);
      const occC = occ && s ? getCombatant(s, occ) : undefined;
      let state: 'normal' | 'hover' | 'target' | 'selected' | 'invalid' = 'normal';
      if (occC && occC.status === 'dizzy' && occC.side === 'hero') state = 'invalid';
      if (occ && targets.has(occ)) state = 'target';
      if (this.isValidMoveTile(t.side, t.pos)) state = 'target';
      if (occ && occ === selectedId) state = 'selected';
      if ((this.hoverKey === key && this.ui.inputEnabled) || (occ && occ === this.ui.hoveredId)) state = 'hover';
      const base = t.side === 'hero' ? HERO_GRID : ENEMY_GRID;
      const bMat = t.border.material as THREE.MeshBasicMaterial;
      const fMat = t.fill.material as THREE.MeshBasicMaterial;
      let bo = 0.5;
      let fo = 0.035;
      switch (state) {
        case 'hover':
          bMat.color.copy(base).lerp(WHITE, 0.55); fMat.color.copy(bMat.color); bo = 1; fo = 0.16; break;
        case 'target':
          bMat.color.copy(t.side === 'hero' ? TARGET_HERO : TARGET_ENEMY); fMat.color.copy(bMat.color); bo = 0.95; fo = 0.14; break;
        case 'selected':
          bMat.color.copy(SELECTED); fMat.color.copy(SELECTED); bo = 1; fo = 0.18; break;
        case 'invalid':
          bMat.color.copy(INVALID); fMat.color.copy(INVALID); bo = 0.3; fo = 0.02; break;
        default:
          bMat.color.copy(base); fMat.color.copy(base);
      }
      const pulse = state === 'target' ? 0.75 + 0.25 * Math.sin(this.elapsed * 6) : 0.86 + 0.14 * Math.sin(this.elapsed * 2.2 + t.phase);
      bMat.opacity = bo * pulse * this.gridAlpha;
      fMat.opacity = fo * pulse * this.gridAlpha;
    }
  }

  // ------------------------------------------------------------- input
  private pick(ndc: { x: number; y: number }): { side: Side; pos: GridPos; key: string } | null {
    if (!this.grid.length) return null;
    this.raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), this.b.camera);
    const hit = this.raycaster.intersectObjects(this.grid.map(g => g.fill), false)[0];
    if (!hit) return null;
    const { side, row, lane } = hit.object.userData as { side: Side; row: number; lane: number };
    return { side, pos: { row, lane }, key: `${side}:${row}:${lane}` };
  }

  /** Returns the cursor style */
  pointerMove(ndc: { x: number; y: number }): string {
    const p = this.pick(ndc);
    this.hoverKey = p?.key ?? null;
    const occ = p ? this.occupantAt(p.side, p.pos) : null;
    const hoverTarget = occ && this.ui.validTargetIds.includes(occ) ? occ : null;
    if (occ !== this.ui.hoveredId || hoverTarget !== this.ui.hoverTargetId) {
      this.emit({ hoveredId: occ, hoverTargetId: hoverTarget });
    }
    if (!this.ui.inputEnabled) return 'default';
    if (p && this.isValidMoveTile(p.side, p.pos)) return 'pointer';
    if (hoverTarget) return 'crosshair';
    if (occ && this.isSelectableHero(occ)) return 'pointer';
    return 'default';
  }

  pointerDown(ndc: { x: number; y: number }) {
    if (!this.ui.inputEnabled) return;
    const p = this.pick(ndc);
    if (!p) return;
    if (this.isValidMoveTile(p.side, p.pos)) {
      this.chooseMoveTile(p.pos);
      return;
    }
    const occ = this.occupantAt(p.side, p.pos);
    if (!occ) return;
    if (this.ui.actionId && this.ui.validTargetIds.includes(occ)) {
      this.chooseTarget(occ);
      return;
    }
    if (this.isSelectableHero(occ)) this.selectActor(occ);
  }

  private isSelectableHero(id: string): boolean {
    const s = this.state;
    const c = s ? getCombatant(s, id) : undefined;
    if (!c || c.side !== 'hero' || !s) return false;
    return canAct(c, s);
  }

  selectActor(id: string) {
    if (!this.ui.inputEnabled || !this.isSelectableHero(id)) return;
    this.emit({ selectedId: id, actionId: null, validTargetIds: [], validMoveTiles: [], hoverTargetId: null, message: null });
  }

  selectAction(actionId: ActionId) {
    const s = this.state;
    const actorId = this.ui.selectedId;
    if (!s || !actorId || !this.ui.inputEnabled) return;
    const reason = actionUnavailableReason(s, actorId, actionId);
    if (reason) {
      this.emit({ message: reason });
      return;
    }
    if (actionId === 'move') {
      this.emit({
        actionId: 'move',
        validTargetIds: [],
        validMoveTiles: validMoveTiles(s, actorId),
        hoverTargetId: null,
        message: null,
      });
      return;
    }
    const actor = getCombatant(s, actorId)!;
    if (!needsSingleTarget(actor, actionId)) {
      void this.perform({ actorId, actionId });
      return;
    }
    this.emit({
      actionId,
      validTargetIds: validTargets(s, actorId, actionId).map(c => c.id),
      validMoveTiles: [],
      message: null,
    });
  }

  hoverCombatant(id: string | null) {
    const target = id && this.ui.validTargetIds.includes(id) ? id : null;
    if (id !== this.ui.hoveredId || target !== this.ui.hoverTargetId) {
      this.emit({ hoveredId: id, hoverTargetId: target });
    }
  }

  hoverTarget(id: string | null) {
    this.hoverCombatant(id);
  }

  chooseTarget(id: string) {
    const actorId = this.ui.selectedId;
    const actionId = this.ui.actionId;
    if (!actorId || !actionId || !this.ui.validTargetIds.includes(id)) return;
    void this.perform({ actorId, actionId, targetId: id });
  }

  chooseMoveTile(pos: GridPos) {
    const actorId = this.ui.selectedId;
    if (!actorId || this.ui.actionId !== 'move') return;
    if (!this.isValidMoveTile('hero', pos)) return;
    void this.perform({ actorId, actionId: 'move', targetPos: pos });
  }

  cancel() {
    if (this.ui.actionId) this.emit({ actionId: null, validTargetIds: [], validMoveTiles: [], hoverTargetId: null });
  }

  endTurnClicked() {
    if (!this.ui.inputEnabled || !this.state || this.state.turn !== 'hero') return;
    this.setInput(false);
    void this.queue.enqueue(async () => {
      if (!this.state || this.disposed) return;
      const r = endTurn(this.state);
      this.state = r.state;
      await this.play(r.events);
      await this.advance();
    });
  }

  private setInput(on: boolean) {
    if (!on) {
      this.emit({ inputEnabled: false, actionId: null, validTargetIds: [], validMoveTiles: [], hoverTargetId: null, state: this.state });
      return;
    }
    const s = this.state!;
    let sel = this.ui.selectedId;
    if (!sel || !this.isSelectableHero(sel) || !actorHasOptions(s, sel)) {
      sel =
        s.combatants.find(c => c.side === 'hero' && !c.isSpark && canAct(c, s) && actorHasOptions(s, c.id))?.id ??
        s.combatants.find(c => c.side === 'hero' && canAct(c, s) && actorHasOptions(s, c.id))?.id ??
        null;
    }
    this.emit({ inputEnabled: true, selectedId: sel, actionId: null, validTargetIds: [], validMoveTiles: [], hoverTargetId: null, state: s });
  }

  private perform(action: BattleAction) {
    if (!this.state || !this.ui.inputEnabled) return;
    let r: ReturnType<typeof applyAction>;
    try {
      r = applyAction(this.state, action);
    } catch (err) {
      this.emit({ message: (err as Error).message });
      return;
    }
    this.setInput(false);
    this.state = r.state;
    void this.queue.enqueue(async () => {
      if (this.disposed) return;
      await this.play(r.events);
      await this.advance();
    });
  }

  // ------------------------------------------------------------- flow
  private async advance() {
    for (let guard = 0; guard < 400 && !this.disposed; guard++) {
      const s = this.state!;
      if (s.outcome !== 'ongoing') {
        await this.finish(s.outcome);
        return;
      }
      if (s.turn === 'enemy') {
        this.emit({ state: s });
        await this.enemyTurn();
        if (this.state!.outcome !== 'ongoing') continue;
        const r = endTurn(this.state!);
        this.state = r.state;
        await this.play(r.events);
        continue;
      }
      if (!hasAnyValidAction(s)) {
        await this.wait(0.35);
        const r = endTurn(s);
        this.state = r.state;
        await this.play(r.events);
        continue;
      }
      this.setInput(true);
      return;
    }
  }

  private async enemyTurn() {
    await this.wait(0.3);
    for (const id of enemyTurnOrder(this.state!)) {
      if (this.disposed || this.state!.outcome !== 'ongoing') return;
      const c = getCombatant(this.state!, id);
      if (!c || c.status !== 'active') continue;
      const d = decideEnemyAction(this.state!, id);
      this.state = d.state;
      if (!d.action) continue;
      let r;
      try {
        r = applyAction(this.state, d.action);
      } catch (err) {
        console.warn('[battle] enemy action rejected:', err);
        continue;
      }
      this.state = r.state;
      await this.play(r.events);
      await this.wait(0.12);
    }
  }

  // ------------------------------------------------------------- playback
  private async play(events: BattleEvent[]) {
    let k = 0;
    while (k < events.length && !this.disposed) {
      const ev = events[k++];
      switch (ev.type) {
        case 'turn_start':
          this.emit({ state: this.state, banner: { text: ev.side === 'hero' ? `Runde ${ev.round} · Dein Zug` : `Runde ${ev.round} · Gegnerzug`, tone: ev.side } });
          for (const f of this.fighters.values()) this.playRest(f);
          void this.wait(0.9).then(() => { if (this.ui.banner && !['Sieg!', 'Niederlage'].includes(this.ui.banner.text)) this.emit({ banner: null }); });
          await this.wait(0.35);
          break;
        case 'ap_carryover': {
          const strat = this.state?.combatants.find(c => c.side === 'hero' && c.status === 'active' && c.stats.strategist);
          const f = strat ? this.fighters.get(strat.id) : undefined;
          if (f) this.floater(f, `+${ev.amount} AP übertragen`, 'info');
          this.emit({ state: this.state });
          await this.wait(0.25);
          break;
        }
        case 'action': {
          const effects: BattleEvent[] = [];
          while (k < events.length && !['action', 'turn_start', 'turn_end', 'ap', 'ap_carryover', 'outcome'].includes(events[k].type)) {
            effects.push(events[k++]);
          }
          await this.choreograph(ev, effects);
          break;
        }
        case 'status_tick': {
          const tf = this.fighters.get(ev.targetId);
          if (tf) {
            const label = ev.kind === 'poison' ? `−${ev.amount} Gift` : `−${ev.amount} Brand`;
            this.vfx.spawnStatusBurst(tf.root.position, this.surfaceY(), ev.kind);
            playBattleSfx(ev.kind === 'poison' ? 'status_poison' : 'status_burn');
            this.floater(tf, label, 'damage');
            this.hitReaction(tf);
          }
          this.emit({ state: this.state });
          this.syncStatusVisuals();
          await this.wait(0.28);
          break;
        }
        case 'dizzy':
        case 'defeated':
          this.emit({ state: this.state });
          this.syncStatusVisuals();
          await this.wait(0.2);
          break;
        case 'ap':
        case 'turn_end':
        case 'outcome':
          this.emit({ state: this.state });
          break;
        default:
          break;
      }
    }
    this.emit({ state: this.state });
    this.syncStatusVisuals();
  }

  private sparkFighter(): Fighter | undefined {
    const sp = this.state?.combatants.find(c => c.isSpark);
    return sp ? this.fighters.get(sp.id) : undefined;
  }

  private edgePoint(side: Side, lane: number): THREE.Vector3 {
    const a = this.arena!;
    const w = this.gridWorld(side, { row: 0, lane });
    const sgn = side === 'hero' ? 1 : -1;
    const shift = this.b.tileSize / 2 - 0.42;
    return new THREE.Vector3(w.x + a.d.x * sgn * shift, 0, w.z + a.d.z * sgn * shift);
  }

  private faceEnemy(f: Fighter) {
    const d = this.arena!.d;
    const sgn = f.side === 'hero' ? 1 : -1;
    f.root.rotation.y = Math.atan2(d.x * sgn, d.z * sgn);
  }

  private faceTarget(f: Fighter, targetId?: string) {
    const t = targetId ? this.fighters.get(targetId) : undefined;
    if (!t || t === f) {
      this.faceEnemy(f);
      return;
    }
    const dx = t.root.position.x - f.root.position.x;
    const dz = t.root.position.z - f.root.position.z;
    if (Math.hypot(dx, dz) > 0.05) {
      f.root.rotation.y = Math.atan2(dx, dz);
    } else {
      this.faceEnemy(f);
    }
  }

  private async moveTo(f: Fighter, to: THREE.Vector3, speed: number, maxDur: number) {
    const from = f.root.position.clone();
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.02) return;
    f.root.rotation.y = Math.atan2(dx, dz);
    const anim = f.anim();
    const dur = Math.max(0.15, Math.min(maxDur, dist / speed));
    const effectiveSpeed = dist / dur;
    const hasRun = anim.play('run', { timeScale: anim.runTimeScale(effectiveSpeed) }) > 0;
    if (f.isLeader) this.leaderMoving = true;
    await this.tween(dur, k => {
      f.root.position.x = from.x + dx * k;
      f.root.position.z = from.z + dz * k;
      if (!hasRun && !f.isLeader) f.root.position.y = f.baseY + Math.abs(Math.sin(k * Math.PI * 4)) * 0.06;
    });
    f.root.position.y = f.baseY;
    if (f.isLeader) this.leaderMoving = false;
    this.playRest(f);
  }

  private statusOf(id: string) {
    return this.state ? getCombatant(this.state, id)?.status ?? 'active' : 'active';
  }

  private playRest(f: Fighter) {
    const c = this.state ? getCombatant(this.state, f.id) : undefined;
    if (c?.status === 'defeated') return;
    const anim = f.anim();
    if (c?.status === 'dizzy') {
      if (!anim.play('dizzy')) anim.play('idle', { timeScale: 0.5 });
      return;
    }
    if (c && (c.damageFactor < 1 || c.guardingTargetId)) {
      if (!anim.play('block') && !anim.play('combat_idle')) anim.play('idle');
      return;
    }
    if (!anim.play('combat_idle')) anim.play('idle');
  }

  /** Procedural lunge fallback (0.4 m forward & back with slight forward lean, section 13.5). */
  private async proceduralLunge(
    f: Fighter,
    dist: number,
    dur: number,
    tilt: number,
    onImpact: () => Promise<void>
  ) {
    const dir = new THREE.Vector3(Math.sin(f.root.rotation.y), 0, Math.cos(f.root.rotation.y));
    const from = f.root.position.clone();
    let hitDone = false;
    let hitPromise: Promise<void> | null = null;
    await this.tween(dur, k => {
      const o = Math.sin(k * Math.PI) * dist;
      f.root.position.set(from.x + dir.x * o, from.y, from.z + dir.z * o);
      f.root.rotation.x = Math.sin(k * Math.PI) * tilt;
      if (!hitDone && k >= 0.5) {
        hitDone = true;
        hitPromise = onImpact().catch(err => console.warn('[battle] fallback onImpact failed:', err));
      }
    });
    f.root.position.copy(from);
    f.root.rotation.x = 0;
    if (!hitDone) {
      await onImpact();
    } else if (hitPromise) {
      await hitPromise;
    }
  }

  private weaponStyleOf(f: Fighter, c: Combatant): BattleWeaponStyle {
    if (c.stats.attackRange === 'ranged') return 'ranged';
    let hasWeapon = false;
    f.root.traverse((obj) => {
      if (!hasWeapon && obj.visible && obj.name && BATTLE_WEAPON_RE.test(obj.name)) {
        hasWeapon = true;
      }
    });
    if (hasWeapon) return 'sword';
    return c.side === 'enemy' ? 'claw' : 'sword';
  }

  chooseFinisher(choice: FinisherChoice) {
    const resolve = this.finisherChoiceResolve;
    this.finisherChoiceResolve = null;
    this.emit({ finisherPrompt: null });
    resolve?.(choice);
  }

  finishVideo() {
    const resolve = this.videoDoneResolve;
    this.videoDoneResolve = null;
    this.emit({ activeVideoSrc: null });
    resolve?.();
  }

  private lookupBattleVideos(combatantId: string): BattleVideoConfig | undefined {
    const c = this.state ? getCombatant(this.state, combatantId) : undefined;
    if (!c) return undefined;

    const chars = this.b.characters();
    const enemies = this.b.enemies?.() ?? [];
    const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

    if (c.characterId) {
      const ch = chars.find(x => x.id === c.characterId);
      if (ch?.battleVideos) return ch.battleVideos;
    }
    if (c.enemyTemplateId) {
      const en = enemies.find(x => x.id === c.enemyTemplateId);
      if (en?.battleVideos) return en.battleVideos;
    }

    // Fallback: resolve via placed figure's libraryId (enemy_tpl_... / proj_...) or normalized display name
    const fig = c.placementId ? this.b.figures().find(f => f.id === c.placementId) : undefined;
    if (fig?.libraryId?.startsWith('enemy_tpl_')) {
      const tplId = fig.libraryId.slice('enemy_tpl_'.length);
      const en = enemies.find(x => x.id === tplId);
      if (en?.battleVideos) return en.battleVideos;
    }
    if (fig?.libraryId?.startsWith('proj_')) {
      const chId = fig.libraryId.slice('proj_'.length);
      const ch = chars.find(x => x.id === chId);
      if (ch?.battleVideos) return ch.battleVideos;
    }

    const targetName = norm(c.name || '');
    if (targetName) {
      if (c.side === 'enemy') {
        const byEnemyName = enemies.find(e => norm(e.name) === targetName && e.battleVideos);
        if (byEnemyName?.battleVideos) return byEnemyName.battleVideos;
        const byEnemyPartial = enemies.find(
          e => e.battleVideos && (targetName.includes(norm(e.name)) || norm(e.name).includes(targetName))
        );
        if (byEnemyPartial?.battleVideos) return byEnemyPartial.battleVideos;
      }
      const byCharName = chars.find(ch => norm(ch.name) === targetName && ch.battleVideos);
      if (byCharName?.battleVideos) return byCharName.battleVideos;
    }

    return undefined;
  }

  private requestFinisherChoice(prompt: BattleFinisherPrompt): Promise<FinisherChoice> {
    if (this.disposed) return Promise.resolve('none');
    return new Promise<FinisherChoice>(resolve => {
      this.finisherChoiceResolve = resolve;
      this.emit({ finisherPrompt: prompt, inputEnabled: false });
    });
  }

  private playBattleVideo(src: string): Promise<void> {
    if (this.disposed) return Promise.resolve();
    return new Promise<void>(resolve => {
      this.videoDoneResolve = resolve;
      this.emit({ activeVideoSrc: src, inputEnabled: false });
    });
  }

  /**
   * Handles Finish (Explicit) / Execute (RG 18) / None when a dizzy combatant is KO'd.
   * Returns true if a Finish or Execute sequence handled the choreograph (including push-forward,
   * optional video playback, victim removal, and Spark +30 % bar recharge).
   */
  private async handleDizzyFinisher(
    actor: Fighter,
    actorC: Combatant,
    coupEvents: Array<Extract<BattleEvent, { type: 'coup_de_grace' }>>,
    allEffects: BattleEvent[]
  ): Promise<boolean> {
    const primaryCoup = coupEvents[0];
    const victim = this.fighters.get(primaryCoup.targetId);
    const victimC = this.state ? getCombatant(this.state, primaryCoup.targetId) : undefined;
    if (!victim || !victimC) return false;

    const assets = this.b.assets?.() ?? [];
    const execVideos = this.lookupBattleVideos(actorC.id);
    const victimVideos = this.lookupBattleVideos(victimC.id);
    const finishPool = matchBattleFinisherVideos(execVideos, victimVideos, 'finish', assets);
    const executePool = matchBattleFinisherVideos(execVideos, victimVideos, 'execute', assets);

    let choice: FinisherChoice = 'none';
    if (actorC.side === 'hero') {
      const shouldPrompt = actorC.isSpark || finishPool.length > 0 || executePool.length > 0;
      if (shouldPrompt) {
        choice = await this.requestFinisherChoice({
          actorName: actorC.name,
          targetName: victimC.name,
          isSpark: actorC.isSpark,
          hasFinishVideo: finishPool.length > 0,
          hasExecuteVideo: executePool.length > 0,
        });
      }
    } else {
      // Enemy AI: 40 % Finish, 40 % Execute, 20 % None.
      // When only one of the two categories has a playable video match, use the full 80 % finisher
      // budget for the available category (20 % still None); if neither matches, skip cleanly.
      const hasFinish = finishPool.length > 0;
      const hasExecute = executePool.length > 0;
      const roll = Math.random();
      if (hasFinish && hasExecute) {
        choice = roll < 0.4 ? 'finish' : roll < 0.8 ? 'execute' : 'none';
      } else if (hasFinish) {
        choice = roll < 0.8 ? 'finish' : 'none';
      } else if (hasExecute) {
        choice = roll < 0.8 ? 'execute' : 'none';
      } else {
        choice = 'none';
      }
    }

    if (this.disposed) return true;

    // Spark +30 % bar recharge: Finish -> Heal/Revive bar, Execute -> Drain bar
    if (actorC.isSpark && choice !== 'none' && this.state) {
      for (let i = 0; i < coupEvents.length; i++) {
        const res = applySparkFinisherChoice(this.state, actorC.id, choice);
        this.state = res.state;
        for (const se of res.events) {
          if (se.type === 'spark_kraft' && se.delta > 0) {
            const label =
              se.bar === 'drain' ? `+${se.delta} Entzugs-Kraft` : `+${se.delta} Heil-Kraft`;
            this.floater(actor, label, se.bar === 'drain' ? 'kraft' : 'heal');
          }
        }
      }
      this.emit({ state: this.state });
    }

    if (choice === 'none') {
      return false;
    }

    const pool = choice === 'finish' ? finishPool : executePool;
    const chosenVideo =
      pool.length > 0 ? pool[Math.floor(Math.random() * pool.length)] : null;

    // Push forward toward the victim in the 3D arena
    this.faceTarget(actor, victim.id);
    const toVictim = new THREE.Vector3().subVectors(victim.root.position, actor.root.position);
    toVictim.y = 0;
    const dist = toVictim.length();
    if (dist > 0.65) {
      const pushPos = actor.root.position
        .clone()
        .addScaledVector(toVictim.normalize(), Math.max(0.25, dist - 0.65));
      await this.moveTo(actor, pushPos, 11.5, 0.36);
    }

    if (this.disposed) return true;

    const coupIds = new Set(coupEvents.map(c => c.targetId));
    const nonCoupEffects = allEffects.filter(
      e => !(e.type === 'coup_de_grace' && coupIds.has(e.targetId)) && !(e.type === 'defeated' && coupIds.has(e.id))
    );

    if (chosenVideo) {
      // Hide defeated victim(s) immediately so they are simply gone upon returning from the video
      for (const cid of coupIds) {
        const vf = this.fighters.get(cid);
        if (vf) {
          vf.shownStatus = 'defeated';
          vf.stars.visible = false;
          vf.root.visible = false;
          setObjectOpacity(vf.root, 0);
          setBattleWeaponsVisible(vf.root, false);
        }
      }
      await this.playBattleVideo(chosenVideo);
      if (this.disposed) return true;

      if (nonCoupEffects.length > 0) {
        await this.applyEffects(nonCoupEffects, actor);
      }
      // Return attacker cleanly to their home tile
      actor.root.position.set(actor.home.x, actor.baseY, actor.home.z);
      this.faceEnemy(actor);
      this.playRest(actor);
      this.emit({ state: this.state });
      this.syncStatusVisuals();
      this.computeAnchors();
      await this.wait(0.2);
      return true;
    }

    // No playable video (e.g., toggle off or no shared video, such as Spark picking Finish/Execute for +30 %)
    await this.applyEffects(allEffects, actor);
    await this.wait(0.22);
    await this.moveTo(actor, actor.home, 10.5, 0.34);
    this.faceEnemy(actor);
    this.playRest(actor);
    this.emit({ state: this.state });
    return true;
  }

  private async choreograph(ev: Extract<BattleEvent, { type: 'action' }>, effects: BattleEvent[]) {
    const actor = this.fighters.get(ev.actorId);
    const s = this.state!;
    const actorC = getCombatant(s, ev.actorId);
    if (!actor || !actorC) {
      await this.applyEffects(effects, null);
      return;
    }
    const ab = ev.actionId === 'ability' ? abilityOf(actorC) : undefined;
    const anim = actor.anim();
    const weaponStyle = this.weaponStyleOf(actor, actorC);

    // Check for dizzy execution (coup_de_grace) -> Finish / Execute / None flow
    const coupEvents = effects.filter(
      (e): e is Extract<BattleEvent, { type: 'coup_de_grace' }> => e.type === 'coup_de_grace'
    );
    if (coupEvents.length > 0) {
      const handled = await this.handleDizzyFinisher(actor, actorC, coupEvents, effects);
      if (handled) return;
    }

    // 0. Grid Move / Ally Swap (1 AP)
    if (ev.actionId === 'move') {
      const moveEv = effects.find(e => e.type === 'move');
      if (moveEv && moveEv.type === 'move') {
        const destWorld = this.gridWorld(actor.side, moveEv.to);
        actor.home.copy(destWorld);
        const swapped = moveEv.swappedId ? this.fighters.get(moveEv.swappedId) : undefined;
        this.vfx.spawnMoveDust(actor.root.position, this.surfaceY());
        if (swapped) this.vfx.spawnMoveDust(swapped.root.position, this.surfaceY());
        playBattleSfx('move');
        const waits: Promise<void>[] = [this.moveTo(actor, destWorld, 9.5, 0.3)];
        if (swapped) {
          const swapDest = this.gridWorld(swapped.side, moveEv.from);
          swapped.home.copy(swapDest);
          waits.push(this.moveTo(swapped, swapDest, 9.5, 0.3));
        }
        await Promise.all(waits);
        this.faceEnemy(actor);
        if (swapped) this.faceEnemy(swapped);
        this.computeAnchors();
      }
      this.emit({ state: this.state });
      return;
    }

    // 0b. Active Spark 0-AP Actions (Heal or Kraft Drain / Finisher)
    if (ev.actionId === 'spark_heal' || ev.actionId === 'spark_drain') {
      const isFinisher = effects.some(e => e.type === 'coup_de_grace');
      const color = ev.actionId === 'spark_heal' ? 0x4ade80 : isFinisher ? 0xf43f5e : 0xfbbf24;
      if (ev.targetIds[0]) this.faceTarget(actor, ev.targetIds[0]);
      anim.play('cast');
      this.vfx.spawnCastAura(actor.root.position, this.surfaceY(), color, 0.55);
      playBattleSfx(ev.actionId === 'spark_heal' ? 'cast_start' : 'spark_drain');
      for (const tid of ev.targetIds) {
        const tf = this.fighters.get(tid);
        if (tf) this.vfx.spawnEnergyBeam(actor.root.position, tf.root.position, this.surfaceY(), color, 0.52);
      }
      await this.wait(0.28);
      await this.applyEffects(effects, actor);
      await this.wait(0.2);
      this.faceEnemy(actor);
      this.playRest(actor);
      return;
    }

    // 1. Block (section 13.3 + 13.5): stay in blocking loop until block ends
    if (ev.actionId === 'block') {
      const hasTaunt = effects.some(e => e.type === 'block' && e.taunting);
      anim.play('block');
      this.vfx.spawnShieldFlash(actor.root.position, this.surfaceY(), actor.root.rotation.y, hasTaunt ? 0xfbbf24 : 0x38bdf8);
      playBattleSfx('block');
      this.floater(actor, hasTaunt ? 'Block + Spott!' : 'Block', 'block');
      await this.wait(0.42);
      await this.applyEffects(effects, actor);
      this.playRest(actor);
      return;
    }

    // 2. Ability (modular & preset: per-ability clip + element color + melee/ranged approach)
    if (ev.actionId === 'ability') {
      const firstTargetId = ev.targetIds[0];
      const firstTargetC = firstTargetId ? getCombatant(s, firstTargetId) : undefined;
      const isOffensive = !!firstTargetC && firstTargetC.side !== actorC.side;
      const approach = isOffensive
        ? (ab?.approach ?? anim.getAbilityApproach(ev.abilityId))
        : 'ranged';
      const element = ab?.element;
      const fxColor = isOffensive ? elementColorHex(element) : 0x86efac;
      const isAoe = ev.targetIds.length > 1 || ab?.target === 'all_enemies_front_row' || ab?.target === 'all_enemies';
      const lanes = ev.targetIds.map(id => getCombatant(s, id)?.pos.lane ?? 1);
      const lane = lanes.length === 1 ? lanes[0] : 1;

      if (approach === 'melee') {
        await this.moveTo(actor, this.edgePoint(actor.side, lane), 10.5, 0.34);
      }
      if (firstTargetId && firstTargetId !== actor.id) {
        this.faceTarget(actor, firstTargetId);
      } else {
        this.faceEnemy(actor);
      }
      this.vfx.spawnCastAura(actor.root.position, this.surfaceY(), fxColor, 0.62);
      playBattleSfx('cast_start', { element });
      if (isOffensive && approach === 'melee') {
        this.vfx.startWeaponTrail(actor.root, { color: fxColor, duration: 0.5 });
      }

      const onCastImpact = async () => {
        if (isOffensive) {
          const targetFighters = ev.targetIds
            .map(id => this.fighters.get(id))
            .filter((f): f is Fighter => !!f);
          if (approach === 'melee') {
            this.vfx.spawnSlashArc({
              origin: actor.root.position,
              surfaceY: this.surfaceY(),
              rotY: actor.root.rotation.y,
              color: fxColor,
              heavy: true,
              aoe: isAoe,
            });
            playBattleSfx('swing_heavy', { weaponStyle });
          } else {
            playBattleSfx('ranged_shoot');
            if (element === 'lightning') {
              for (const tf of targetFighters) {
                this.vfx.spawnLightning(actor.root.position, tf.root.position, this.surfaceY(), fxColor);
              }
            } else if (targetFighters.length > 0) {
              await Promise.all(
                targetFighters.map(tf =>
                  this.vfx.spawnProjectile(actor.root.position, tf.root.position, this.surfaceY(), {
                    color: fxColor,
                    element,
                    dur: 0.24,
                  })
                )
              );
            }
          }
          for (const tf of targetFighters) {
            this.vfx.spawnImpactSparks(tf.root.position, this.surfaceY(), { color: fxColor, heavy: true });
            this.flash(tf.root.position, fxColor);
          }
          playBattleSfx('element_impact', { element });
          if (isAoe) void this.shakeCamera(0.16, 0.18);
        }
        await this.applyEffects(effects, actor, { isAbility: true, element, weaponStyle });
      };

      const res = await anim.playAbilityOnceAndWait(ev.abilityId, {
        onImpact: onCastImpact,
        clipOverride: ab?.animClip,
      });
      if (!res.played) {
        if (approach === 'melee') {
          await this.proceduralLunge(actor, 0.45, 0.4, 0.18, onCastImpact);
        } else {
          await this.wait(0.32);
          await onCastImpact();
          await this.wait(0.3);
        }
      }
      if (approach === 'melee') {
        await this.moveTo(actor, actor.home, 10.5, 0.34);
      }
      this.faceEnemy(actor);
      this.playRest(actor);
      return;
    }

    // 3. Attack (normal_hit / heavy_hit): ranged shoots from home, melee runs to chunk edge
    const lanes = ev.targetIds.map(id => getCombatant(s, id)?.pos.lane ?? 1);
    const lane = lanes.length === 1 ? lanes[0] : 1;
    const isHeavy = ev.actionId === 'heavy_hit';
    const isRanged = actorC.stats.attackRange === 'ranged';

    if (!isRanged) {
      await this.moveTo(actor, this.edgePoint(actor.side, lane), 10.5, 0.34);
    }
    this.faceTarget(actor, ev.targetIds[0]);
    if (!isRanged) {
      this.vfx.startWeaponTrail(actor.root, {
        color: isHeavy ? 0xfb923c : 0xe0f2fe,
        duration: isHeavy ? 0.55 : 0.42,
      });
    }

    const onAttackImpact = async () => {
      const targetFighters = ev.targetIds
        .map(id => this.fighters.get(id))
        .filter((f): f is Fighter => !!f);
      if (!isRanged) {
        this.vfx.spawnSlashArc({
          origin: actor.root.position,
          surfaceY: this.surfaceY(),
          rotY: actor.root.rotation.y,
          color: isHeavy ? 0xfb923c : 0xe0f2fe,
          heavy: isHeavy,
        });
        playBattleSfx(isHeavy ? 'swing_heavy' : 'swing', { weaponStyle });
      } else {
        playBattleSfx('ranged_shoot');
        if (targetFighters.length > 0) {
          await Promise.all(
            targetFighters.map(tf =>
              this.vfx.spawnProjectile(actor.root.position, tf.root.position, this.surfaceY(), {
                color: isHeavy ? 0xfb923c : 0x38bdf8,
                dur: 0.22,
                scale: isHeavy ? 1.3 : 1.0,
              })
            )
          );
        }
      }
      if (isHeavy) {
        void this.shakeCamera(0.22, 0.22);
      }
      await this.applyEffects(effects, actor, { isHeavy, weaponStyle });
    };

    const res = isHeavy
      ? await anim.playOnceAndWait('attack_heavy', {
          fallbackKeys: [{ key: 'attack', timeScale: 0.8 }],
          onImpact: onAttackImpact,
        })
      : await anim.playOnceAndWait('attack', { onImpact: onAttackImpact });

    if (!res.played) {
      if (isRanged) {
        await this.wait(0.22);
        await onAttackImpact();
        await this.wait(0.22);
      } else {
        await this.proceduralLunge(
          actor,
          isHeavy ? 0.55 : 0.4,
          isHeavy ? 0.48 : 0.36,
          isHeavy ? 0.22 : 0.16,
          onAttackImpact
        );
      }
    }

    if (!isRanged) {
      await this.moveTo(actor, actor.home, 10.5, 0.34);
    }
    this.faceEnemy(actor);
    this.playRest(actor);
    void ab;
  }

  private async applyEffects(
    effects: BattleEvent[],
    actor: Fighter | null,
    ctx?: { isHeavy?: boolean; isAbility?: boolean; element?: AbilityElement; weaponStyle?: BattleWeaponStyle }
  ) {
    let reacted = false;
    for (const e of effects) {
      switch (e.type) {
        case 'guard_set': {
          const g = this.fighters.get(e.guardianId);
          const t = this.fighters.get(e.targetId);
          const tc = this.state ? getCombatant(this.state, e.targetId) : undefined;
          if (g) {
            this.vfx.spawnShieldFlash(g.root.position, this.surfaceY(), g.root.rotation.y, 0x38bdf8);
            this.floater(g, `Schildwall → ${tc?.name ?? ''} (${Math.round(e.chance * 100)} %)`, 'block');
          }
          if (t && g) {
            this.vfx.spawnEnergyBeam(g.root.position, t.root.position, this.surfaceY(), 0x38bdf8, 0.48);
          }
          playBattleSfx('shieldwall');
          break;
        }
        case 'intercept': {
          const g = this.fighters.get(e.guardianId);
          if (g) {
            if (e.success) {
              this.vfx.spawnShieldFlash(g.root.position, this.surfaceY(), g.root.rotation.y, 0x38bdf8);
              playBattleSfx('intercept');
              this.floater(g, 'ABGEFANGEN!', 'block');
            } else {
              this.floater(g, 'ZU SPÄT!', 'info');
            }
          }
          break;
        }
        case 'damage': {
          const t = this.fighters.get(e.targetId);
          if (t) {
            const tags: string[] = [];
            if (e.blocked) tags.push('Block');
            else if (e.covered) tags.push('Deckung');
            const label = e.crit
              ? `★ ${e.amount} KRIT!${tags.length ? ` (${tags.join(' · ')})` : ''}`
              : tags.length
                ? `${e.amount} (${tags.join(' · ')})`
                : String(e.amount);
            if (e.blocked) {
              playBattleSfx('hit_blocked');
              this.vfx.spawnShieldFlash(t.root.position, this.surfaceY(), t.root.rotation.y, 0x7dd3fc);
            } else if (e.crit) {
              playBattleSfx('hit_crit', { weaponStyle: ctx?.weaponStyle });
            } else if (ctx?.isHeavy) {
              playBattleSfx('hit_heavy', { weaponStyle: ctx?.weaponStyle });
            } else if (!ctx?.isAbility) {
              playBattleSfx('hit_melee', { weaponStyle: ctx?.weaponStyle });
            }
            this.vfx.spawnImpactSparks(t.root.position, this.surfaceY(), {
              color: e.crit ? 0xfde047 : e.blocked ? 0x7dd3fc : ctx?.isHeavy ? 0xfb923c : 0xfff1f2,
              crit: !!e.crit,
              heavy: !!ctx?.isHeavy,
            });
            if (e.crit) {
              void this.shakeCamera(0.2, 0.2);
              this.flash(t.root.position, 0xfde047);
            }
            this.floater(t, label, e.crit ? 'crit' : 'damage');
            this.hitReaction(t);
            reacted = true;
          }
          break;
        }
        case 'coup_de_grace': {
          const t = this.fighters.get(e.targetId);
          if (t) {
            this.floater(t, 'GNADENSTOSS', 'coup');
            this.vfx.spawnImpactSparks(t.root.position, this.surfaceY(), {
              color: 0xf43f5e,
              count: 26,
              heavy: true,
              crit: true,
            });
            this.flash(t.root.position, 0xf43f5e);
            void this.shakeCamera(0.26, 0.25);
            playBattleSfx('coup_de_grace');
          }
          break;
        }
        case 'dizzy': {
          const t = this.fighters.get(e.id);
          if (t) {
            playBattleSfx('dizzy');
            this.floater(t, e.reason === 'hard_hit' ? 'SCHWERER TREFFER! WANKT!' : 'WANKT!', 'coup');
          }
          break;
        }
        case 'spark_heal': {
          const t = this.fighters.get(e.targetId);
          if (t) {
            this.floater(t, `Spark ✚ +${e.delta}% (${e.recovery}/${e.maxRecovery})`, 'heal');
            this.vfx.spawnHealPillar(t.root.position, this.surfaceY(), 0x4ade80, 0.6);
            playBattleSfx('heal');
          }
          this.emit({ state: this.state });
          break;
        }
        case 'revive': {
          const t = this.fighters.get(e.id);
          if (t) {
            this.floater(t, `Steht auf! ${e.hp} LP`, 'heal');
            this.vfx.spawnHealPillar(t.root.position, this.surfaceY(), 0xfde047, 0.8);
            playBattleSfx('revive');
          }
          this.emit({ state: this.state });
          break;
        }
        case 'heal': {
          const t = this.fighters.get(e.targetId);
          if (t) {
            this.floater(t, `+${e.amount} LP`, 'heal');
            this.vfx.spawnHealPillar(t.root.position, this.surfaceY(), 0x4ade80, 0.6);
            playBattleSfx('heal');
          }
          this.emit({ state: this.state });
          break;
        }
        case 'block': {
          const t = this.fighters.get(e.targetId);
          if (t && t !== actor) {
            this.floater(t, 'Geschützt', 'block');
            this.playRest(t);
          }
          break;
        }
        case 'buff': {
          const t = this.fighters.get(e.targetId);
          if (t) {
            this.vfx.spawnStatusBurst(t.root.position, this.surfaceY(), 'empower_next');
            playBattleSfx('buff');
            this.floater(t, `ATK +${e.percent} %`, 'info');
          }
          break;
        }
        case 'kraft': {
          const t = this.fighters.get(e.targetId);
          if (t) this.floater(t, `−${e.amount} Kraft`, 'kraft');
          break;
        }
        case 'spark_kraft': {
          const sp = this.fighters.get(e.sparkId);
          if (sp) {
            const barName = e.bar === 'drain' ? 'Entzug' : 'Heil-Kraft';
            const label = e.delta > 0 ? `+${e.delta} ${barName}` : `−${Math.abs(e.delta)} ${barName}`;
            this.floater(sp, label, e.delta > 0 ? 'heal' : 'kraft');
          }
          this.emit({ state: this.state });
          break;
        }
        case 'status_applied': {
          const t = this.fighters.get(e.targetId);
          if (t) {
            const labels: Record<typeof e.kind, string> = {
              poison: 'Vergiftet',
              burn: 'Brennt',
              weaken: `−${Math.round(e.value * 100)} % ATK`,
              expose: `−${Math.round(e.value * 100)} % DEF`,
              empower_next: `Aufgeladen +${Math.round(e.value * 100)} %`,
              pinned: 'Festgenagelt!',
              crit_mark: `${Math.round(e.value * 100)} % Crit!`,
            };
            this.vfx.spawnStatusBurst(t.root.position, this.surfaceY(), e.kind);
            if (e.kind === 'empower_next') playBattleSfx('buff');
            else if (e.kind === 'poison') playBattleSfx('status_poison');
            else if (e.kind === 'burn') playBattleSfx('status_burn');
            this.floater(t, labels[e.kind], e.kind === 'empower_next' ? 'heal' : 'info');
          }
          break;
        }
        case 'ap_gain': {
          const f = this.fighters.get(e.actorId);
          if (f) this.floater(f, `+${e.amount} AP`, 'heal');
          this.emit({ state: this.state });
          break;
        }
        default:
          break;
      }
    }
    this.emit({ state: this.state });
    this.syncStatusVisuals();
    if (reacted) await this.wait(0.1);
  }

  private hitReaction(t: Fighter) {
    const st = this.statusOf(t.id);
    if (st === 'defeated') return;
    this.flash(t.root.position, 0xff2222);

    if (st === 'active' && t.anim().has('hit')) {
      void t.anim().playOnceAndWait('hit').then(() => {
        if (this.active && !this.disposed) this.playRest(t);
      });
      return;
    }

    // Procedural hit fallback (section 13.5): 0.15 s kickback wobble + red emissive flash
    const from = t.root.position.clone();
    const backX = -Math.sin(t.root.rotation.y);
    const backZ = -Math.cos(t.root.rotation.y);
    void this.tween(0.16, k => {
      const kick = Math.sin(k * Math.PI) * 0.16;
      const shake = Math.sin(k * Math.PI * 5) * 0.04 * (1 - k);
      t.root.position.x = from.x + backX * kick + shake;
      t.root.position.z = from.z + backZ * kick;
      setObjectRedEmissive(t.root, 0.85 * (1 - k));
    }).then(() => {
      t.root.position.x = from.x;
      t.root.position.z = from.z;
      setObjectRedEmissive(t.root, 0);
    });
  }

  private syncStatusVisuals() {
    const s = this.state;
    if (!s) return;
    for (const c of s.combatants) {
      const f = this.fighters.get(c.id);
      if (!f) continue;
      f.shield.visible = c.status === 'active' && (c.damageFactor < 1 || !!c.guardingTargetId);
      f.stars.visible = c.status === 'dizzy';
      if (f.shownStatus === c.status) continue;
      const prev = f.shownStatus;
      f.shownStatus = c.status;
      if (c.status === 'defeated') {
        playBattleSfx('defeat');
        f.shield.visible = false;
        f.stars.visible = false;
        const baseY = f.baseY;
        const anim = f.anim();
        if (anim.has('defeat')) {
          void (async () => {
            await anim.playOnceAndWait('defeat', { clampWhenFinished: true });
            await this.wait(1.0);
            await this.tween(0.8, k => setObjectOpacity(f.root, 1 - ease(k)));
            if (this.statusOf(f.id) === 'defeated') f.root.visible = false;
          })();
        } else {
          // Section 13.5 fallback: sink 0.5 m and fade out over 0.8 s
          void this.tween(0.8, k => {
            const e = ease(k);
            f.root.position.y = baseY - 0.5 * e;
            setObjectOpacity(f.root, 1 - e);
          }).then(() => {
            if (this.statusOf(f.id) === 'defeated') f.root.visible = false;
          });
        }
      } else {
        if (prev === 'defeated') {
          f.root.visible = true;
          f.root.position.y = f.baseY;
          setObjectOpacity(f.root, 1);
          setObjectRedEmissive(f.root, 0);
        }
        this.playRest(f);
      }
    }
  }

  // ------------------------------------------------------------- fx
  private flash(at: THREE.Vector3, color: number) {
    const light = new THREE.PointLight(color, 0, 3.5);
    light.position.set(at.x, this.surfaceY() + 1.2, at.z);
    this.fx.add(light);
    void this.tween(0.3, k => { light.intensity = 6 * Math.sin(k * Math.PI); }).then(() => this.fx.remove(light));
  }

  private floater(f: Fighter, text: string, kind: BattleFloater['kind']) {
    const p = this.project(new THREE.Vector3(f.root.position.x, this.surfaceY() + 2.0, f.root.position.z));
    const id = this.floaterSeq++;
    const now = performance.now();
    const prev = this.floaterStack.get(f.id);
    const stackIdx = prev && now - prev.time < 650 ? (prev.count + 1) % 4 : 0;
    this.floaterStack.set(f.id, { time: now, count: stackIdx });
    const jitter = stackIdx === 0 ? 0 : ((stackIdx % 2 === 1 ? -1 : 1) * 10);
    const yOffset = stackIdx * 28;
    this.emit({ floaters: [...this.ui.floaters, { id, x: p.x + jitter, y: p.y - yOffset, text, kind }] });
    window.setTimeout(() => {
      if (this.disposed) return;
      this.emit({ floaters: this.ui.floaters.filter(x => x.id !== id) });
    }, kind === 'crit' ? 1650 : 1350);
  }

  // ------------------------------------------------------------- end
  private restoreHeroes(defeatedIds?: ReadonlySet<string>) {
    const leaderId = this.b.party()?.roster[0]?.id;
    for (const f of this.fighters.values()) {
      if (f.side !== 'hero') continue;
      const heroKey = (this.state ? getCombatant(this.state, f.id)?.characterId : undefined) ?? f.id;
      const staysHidden = !!defeatedIds && f.id !== leaderId && defeatedIds.has(heroKey);
      f.root.visible = !staysHidden;
      f.root.position.y = f.baseY;
      f.root.rotation.x = 0;
      setObjectOpacity(f.root, 1);
      setObjectRedEmissive(f.root, 0);
      setBattleWeaponsVisible(f.root, false);
      f.anim().play('idle');
    }
  }

  private cleanupScene() {
    this.vfx.clear();
    for (const f of this.fighters.values()) {
      f.anim().cancelPending();
      if (!f.persistentAnimator) f.anim().dispose();
      this.fx.remove(f.stars, f.shield);
      f.stars.traverse((o: any) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
      f.shield.traverse((o: any) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
      if (f.temp) this.b.scene.remove(f.root);
    }
    for (const h of this.hidden) h.visible = true;
    this.hidden = [];
    this.removeGrid();
  }

  private gridTileOfLeader(): { tile: Tile; facing: number } | null {
    const party = this.b.party();
    const s = this.state;
    if (!party || !s || !this.arena) return null;
    const c = getCombatant(s, party.roster[0].id);
    if (!c) return null;
    const d = this.arena.d;
    const facing = Math.atan2(d.x, d.z);
    const candidate = gridToWorldTile(this.arena, 'hero', c.pos);
    const walkable = (col: number, row: number) => this.b.isWalkable(col, row);
    const blocked = this.b.blockedEdges?.();
    const safeCandidate =
      walkable(candidate.col, candidate.row) &&
      (!this.preBattleLeaderTile || hasLineOfSight(this.preBattleLeaderTile, candidate, walkable, blocked));
    const tile = safeCandidate ? candidate : (this.preBattleLeaderTile ?? candidate);
    return { tile, facing };
  }

  private async finish(outcome: Outcome) {
    this.setInput(false);
    playBattleSfx(outcome === 'victory' ? 'victory' : 'battle_defeat');
    const s = this.state!;
    const did = this.b.dungeonId();
    const party = this.b.party();
    const postParty = resolvePostBattlePartyState(s, outcome);
    if (outcome === 'victory') {
      this.emit({ banner: { text: 'Sieg!', tone: 'victory' } });

      // Section 13.3/13.4: active heroes celebrate with `victory` clip, then return to `idle`
      const celebrationWaits: Promise<unknown>[] = [this.wait(1.2)];
      for (const c of s.combatants) {
        if (c.side !== 'hero' || c.status !== 'active') continue;
        const f = this.fighters.get(c.id);
        if (!f) continue;
        const anim = f.anim();
        if (anim.has('victory')) {
          celebrationWaits.push(
            anim.playOnceAndWait('victory').then(() => {
              if (this.active && !this.disposed) anim.play('idle');
            })
          );
        }
      }
      await Promise.all(celebrationWaits);

      const patch: EnemyStateMap = {};
      for (const [pid, v] of Object.entries(enemyPersistence(s, 'victory'))) patch[`${did}:${pid}`] = { kraft: v.kraft, defeated: true };
      this.b.persistEnemyState(patch);
      this.b.persistPartyState?.(postParty);
      for (const f of this.fighters.values()) if (f.side === 'enemy') f.root.visible = false;
      await this.fadeGrid(0, 0.3);
      this.restoreHeroes(new Set(postParty.defeatedHeroIds));
      const lt = this.gridTileOfLeader();
      if (lt) this.b.leaderSync(lt.tile, lt.facing);
      this.cleanupScene();
      this.active = false;
      if (party && lt) party.regroup(lt.tile);
      this.emit({ ...INITIAL_BATTLE_UI, banner: null });
      const root = this.b.leaderRoot();
      await this.cameraBack(0.6, root ? root.position : this.b.camTarget);
    } else {
      const hasSpark = s.combatants.some(c => c.isSpark);
      this.emit({
        banner: null,
        defeatText: hasSpark
          ? 'Spark verglüht, um euch zu retten … Die Gruppe erwacht an einem sicheren Ort (Sparks Kraft ist leer).'
          : 'Die Gruppe wurde überwältigt und zieht sich an einen sicheren Ort zurück.',
      });
      await this.wait(1.6);
      // Defeated enemies stay gone; surviving enemies at 0 Kraft recover residual Kraft
      const patch: EnemyStateMap = {};
      for (const [pid, v] of Object.entries(enemyPersistence(s, 'defeat'))) patch[`${did}:${pid}`] = { kraft: v.kraft, defeated: v.defeated || undefined };
      this.b.persistEnemyState(patch);
      this.b.persistPartyState?.(postParty);
      for (const f of this.fighters.values()) {
        if (f.side !== 'enemy' || !f.origin) continue;
        const defeated = this.statusOf(f.id) === 'defeated';
        f.root.position.set(f.origin.x, f.baseY, f.origin.z);
        f.root.rotation.set(0, f.origin.rotY, 0);
        setObjectOpacity(f.root, 1);
        setObjectRedEmissive(f.root, 0);
        setBattleWeaponsVisible(f.root, false);
        f.root.visible = !defeated && !f.temp;
        f.anim().play('idle');
      }
      this.restoreHeroes();
      const trail = party ? party.trail : [];
      const respawn = chooseRespawnTile(trail, this.involvedEnemyOrigins) ?? this.b.leaderTile();
      this.b.leaderSync(respawn, this.b.leaderRoot()?.rotation.y ?? 0);
      if (party) party.resetAround(respawn);
      this.cleanupScene();
      this.active = false;
      this.paused = true;
      const root = this.b.leaderRoot();
      await this.cameraBack(0.01, root ? root.position : this.b.camTarget);
      await this.wait(0.6);
      this.emit({ ...INITIAL_BATTLE_UI });
    }
    this.fighters.clear();
    this.state = null;
    this.arena = null;
    this.preBattleLeaderTile = null;
    this.b.onFinished();
  }
}

// ---------------------------------------------------------------------------
// React hook
// ---------------------------------------------------------------------------
export interface BattleApi {
  selectActor(id: string): void;
  selectAction(id: ActionId): void;
  chooseTarget(id: string): void;
  chooseMoveTile(pos: GridPos): void;
  hoverCombatant(id: string | null): void;
  hoverTarget(id: string | null): void;
  cancel(): void;
  endTurn(): void;
  chooseFinisher(choice: FinisherChoice): void;
  finishVideo(): void;
}

export function useBattleScene() {
  const [ui, setUi] = useState<BattleUi>(INITIAL_BATTLE_UI);
  const directorRef = useRef<BattleDirector | null>(null);

  const attach = useCallback((bridge: BattleBridge) => {
    directorRef.current?.dispose();
    const d = new BattleDirector(bridge, next => setUi(next));
    directorRef.current = d;
    return d;
  }, []);

  const detach = useCallback(() => {
    directorRef.current?.dispose();
    directorRef.current = null;
    setUi(INITIAL_BATTLE_UI);
  }, []);

  const api = useMemo<BattleApi>(() => ({
    selectActor: id => directorRef.current?.selectActor(id),
    selectAction: id => directorRef.current?.selectAction(id),
    chooseTarget: id => directorRef.current?.chooseTarget(id),
    chooseMoveTile: pos => directorRef.current?.chooseMoveTile(pos),
    hoverCombatant: id => directorRef.current?.hoverCombatant(id),
    hoverTarget: id => directorRef.current?.hoverTarget(id),
    cancel: () => directorRef.current?.cancel(),
    endTurn: () => directorRef.current?.endTurnClicked(),
    chooseFinisher: choice => directorRef.current?.chooseFinisher(choice),
    finishVideo: () => directorRef.current?.finishVideo(),
  }), []);

  return { ui, api, attach, detach, directorRef };
}
