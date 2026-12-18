// Battle system v2 — pure data model (no React / Three.js)
import type { AttackRange, CustomAbility, HeroCombatClass } from '../types';

export type Side = 'hero' | 'enemy';
export type CombatantStatus = 'active' | 'dizzy' | 'defeated';
export type StandardActionId = 'normal_hit' | 'heavy_hit' | 'block' | 'move';
export type SparkActionId = 'spark_heal' | 'spark_drain';
export type ActionId = StandardActionId | 'ability' | SparkActionId;
export type Outcome = 'ongoing' | 'victory' | 'defeat';
export type SparkDrainShape = 'single' | 'row2' | 'row3' | 'cross';
export type DizzyReason = 'hp' | 'kraft' | 'hard_hit';
export type StatusKind = 'poison' | 'burn' | 'weaken' | 'expose' | 'empower_next' | 'pinned' | 'crit_mark';

export interface ActiveStatus {
  kind: StatusKind;
  turns: number;
  /** Fraction: DoT % of maxHP (0.08/0.12), ATK/DEF reduction (0.20/0.25), or next-attack bonus (0.35) */
  value: number;
}

/** Resolved, complete stats of one combatant */
export interface ResolvedStats {
  maxHp: number;
  atk: number;
  def: number;
  ini: number;
  attackRange: AttackRange;
  critChance: number; // 0..1
  maxKraft: number; // 0 for heroes / Spark
  kraftResist: number; // 0..1
  abilityId?: string;
  customAbility?: CustomAbility;
  combatClass?: HeroCombatClass;
  strategist?: boolean;
}

/** Grid position in the arena: row 0 = front (shared edge), lane 0..2 */
export interface GridPos {
  row: number;
  lane: number;
}

export interface Combatant {
  id: string;
  name: string;
  side: Side;
  isSpark: boolean;
  stats: ResolvedStats;
  hp: number;
  /** Enemies: remaining Kraft. Spark: Heal & Revive bar (0..maxKraft, +30 % on Finish). */
  kraft: number;
  /** Spark only: Kraft-Drain bar (0..maxKraft, +30 % on Execute). 0 for non-Spark. */
  drainKraft: number;
  status: CombatantStatus;
  pos: GridPos;
  /** Incoming damage factor from own block (1 = none). Expires at own turn start */
  damageFactor: number;
  /** Tank passive: when blocking, draws heavy enemy aggro until own turn start */
  taunting: boolean;
  /** Active Shieldwall target id: intercepts the next attack on this ally, then expires */
  guardingTargetId: string | null;
  /** Additive ATK bonus (0.3 = +30 %). Expires at the end of the own turn */
  atkBuff: number;
  /** Active modular & tactical status effects (poison, burn, weaken, expose, empower_next, pinned, crit_mark) */
  statuses: ActiveStatus[];
  /** Monotonic order stamp when the combatant started to be dizzy */
  dizzySince: number | null;
  /** Spark heal recovery progress (0..100) while dizzy */
  recovery: number;
  /** No-duplicate rule & fatigue tracking: action ids used in the current turn */
  usedActions: ActionId[];
  /** Turns until the special ability may be used again (heroes & enemies) */
  abilityCooldown: number;
  /** Back reference to the dungeon placement (enemies) / character / enemy template */
  placementId?: string;
  characterId?: string;
  enemyTemplateId?: string;
}

export interface BattleState {
  round: number;
  /** Side whose turn it currently is */
  turn: Side;
  /** Side that acts first in each round */
  initiative: Side;
  ap: number;
  /** AP carried over from the previous player turn by an active Strategist */
  carryoverAp: number;
  /** Spark may take exactly 1 free (0 AP) action per player turn */
  sparkActionUsed: boolean;
  /** Tile pattern used by Spark's kraft drain (future upgrade path) */
  sparkDrainShape: SparkDrainShape;
  combatants: Combatant[];
  outcome: Outcome;
  /** Seeded RNG state (mulberry32) */
  rngState: number;
  /** Counter used for dizzySince stamps */
  dizzyCounter: number;
  /** Consecutive missed Festnageln (crit_mark) crit rolls in this battle for bad-luck protection (resets to 0 on crit) */
  pinDownMisses: number;
}

export type FinisherChoice = 'finish' | 'execute' | 'none';

export interface BattleAction {
  actorId: string;
  actionId: ActionId;
  /** Single target id (ignored for self / area / move targets) */
  targetId?: string;
  /** Destination tile on own 3x3 grid (required for actionId === 'move') */
  targetPos?: GridPos;
  /** Optional immediate finisher choice for Spark dizzy kills (else applied via applySparkFinisherChoice) */
  finisherChoice?: FinisherChoice;
}

export type BattleEvent =
  | { type: 'turn_start'; side: Side; round: number }
  | { type: 'turn_end'; side: Side }
  | { type: 'ap_carryover'; amount: number }
  | { type: 'ap_gain'; actorId: string; amount: number; ap: number }
  | { type: 'move'; actorId: string; from: GridPos; to: GridPos; swappedId?: string }
  | { type: 'guard_set'; guardianId: string; targetId: string; chance: number }
  | { type: 'intercept'; guardianId: string; protectedId: string; attackerId: string; success: boolean; chance: number }
  | { type: 'spark_heal'; targetId: string; recovery: number; delta: number; maxRecovery: number }
  | { type: 'spark_kraft'; sparkId: string; bar?: 'heal' | 'drain'; delta: number; kraft: number; maxKraft: number }
  | { type: 'revive'; id: string; hp: number }
  | { type: 'kraft'; targetId: string; amount: number; kraft: number }
  | { type: 'action'; actorId: string; actionId: ActionId; abilityId?: string; targetIds: string[]; animation: string }
  | { type: 'damage'; targetId: string; sourceId: string; amount: number; hp: number; blocked: boolean; crit?: boolean; covered?: boolean; distance?: number }
  | { type: 'coup_de_grace'; targetId: string; sourceId: string }
  | { type: 'heal'; targetId: string; amount: number; hp: number }
  | { type: 'block'; targetId: string; factor: number; taunting?: boolean }
  | { type: 'buff'; targetId: string; percent: number }
  | { type: 'status_applied'; targetId: string; kind: StatusKind; turns: number; value: number }
  | { type: 'status_tick'; targetId: string; kind: 'poison' | 'burn'; amount: number; hp: number }
  | { type: 'dizzy'; id: string; reason: DizzyReason }
  | { type: 'defeated'; id: string }
  | { type: 'ap'; ap: number }
  | { type: 'outcome'; outcome: Outcome };

export interface ActionResult {
  state: BattleState;
  events: BattleEvent[];
}

/** Input to create a combatant */
export interface CombatantInit {
  id: string;
  name: string;
  side: Side;
  isSpark?: boolean;
  stats: ResolvedStats;
  pos: GridPos;
  /** Enemies: starting Kraft. Spark: starting Heal/Revive bar (persisted across fights). Default maxKraft */
  kraft?: number;
  /** Spark only: starting Drain bar (persisted across fights). Default maxKraft */
  drainKraft?: number;
  /** Optional initial status for companions who stayed defeated when Spark lacked revive Kraft */
  initialStatus?: 'active' | 'defeated';
  placementId?: string;
  characterId?: string;
  enemyTemplateId?: string;
}
