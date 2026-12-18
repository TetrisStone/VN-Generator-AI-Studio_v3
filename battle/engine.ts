// Battle engine v2 — pure, no React, no Three.js.
// Every mutating entry point takes a state and returns { state, events }.
// The input state is never modified (structuredClone).
import {
  ACTION_AP, AP_PER_TURN, BLOCK_FACTOR, COVER_FACTOR, CRIT_MULT, DEF_CONSTANT,
  DEFAULT_ABILITY_COOLDOWN, DIZZY_RECOVERY_HP, DIZZY_RECOVERY_TARGET, FATIGUE_AP_SURCHARGE,
  HARD_HIT_DIZZY_RATIO, HEAVY_MULT, MAX_AP_WITH_CARRYOVER, MELEE_FALLOFF_PER_TILE,
  MELEE_MIN_FACTOR, NORMAL_MULT, PIN_DOWN_CRIT_CAP, PIN_DOWN_CRIT_CHANCE, PIN_DOWN_PITY_STEP,
  SHIELDWALL_CHANCE_BY_DIST, SPARK_DRAIN, SPARK_DRAIN_COST,
  SPARK_FINISHER_RECHARGE_RATIO, SPARK_HEAL_ACTIVE_MAX, SPARK_HEAL_ACTIVE_MIN, SPARK_HEAL_COST,
  SPARK_HEAL_DIZZY_MAX, SPARK_HEAL_DIZZY_MIN, SPARK_POST_BATTLE_REVIVE_COST,
  STRATEGIST_MAX_CARRYOVER, VARIANCE, WIPE_MIN_KRAFT_FLAT, WIPE_MIN_KRAFT_RATIO,
} from './config';
import { resolveAbility, type AbilityDef } from './abilities';
import { Rng } from './rng';
import type {
  ActionId, ActionResult, BattleAction, BattleEvent, BattleState, Combatant, CombatantInit,
  DizzyReason, FinisherChoice, GridPos, Outcome, Side, SparkDrainShape, StatusKind,
} from './types';

export function abilityOf(actor: Pick<Combatant, 'stats' | 'side'>): AbilityDef | undefined {
  return resolveAbility(actor.stats, { isEnemy: actor.side === 'enemy' });
}

// ---------------------------------------------------------------------------
// Grid Distance, Cover & Shieldwall Geometry
// ---------------------------------------------------------------------------

/**
 * Manhattan tile distance between attacker (Side A) and target (Side B) across both 3x3 grids.
 * Row 0 = front (adjacent to enemy front), Row 2 = back.
 * Example: Row 3 outside (row=2, lane=0) -> Enemy Row 2 opposite outside (row=1, lane=2) = 2 + 1 + 2 = 5.
 */
export function crossGridDistance(a: GridPos, b: GridPos): number {
  return Math.max(0, a.row) + Math.max(0, b.row) + Math.abs(a.lane - b.lane);
}

/** Manhattan tile distance on the same 3x3 grid (1..4 for distinct tiles). */
export function sameGridDistance(a: GridPos, b: GridPos): number {
  return Math.abs(a.row - b.row) + Math.abs(a.lane - b.lane);
}

/** Damage multiplier from tile distance: melee drops -15 %/tile (min 25 %), ranged has no falloff. */
export function distanceDamageFactor(
  attacker: Pick<Combatant, 'pos' | 'stats'>,
  target: Pick<Combatant, 'pos'>,
  rangeOverride?: 'melee' | 'ranged'
): number {
  if ((rangeOverride ?? attacker.stats.attackRange) === 'ranged') return 1;
  const dist = crossGridDistance(attacker.pos, target.pos);
  return Math.max(MELEE_MIN_FACTOR, 1 - dist * MELEE_FALLOFF_PER_TILE);
}

/** Scouts ignore symmetric body-blocking cover (Präzision passive). */
export function ignoresCover(attacker: Pick<Combatant, 'stats'>): boolean {
  return attacker.stats.combatClass === 'scout';
}

/**
 * Symmetric Body Blocking (cover): true when any active teammate stands strictly in front
 * of `target` on the same lane (smaller row). Reduces normal damage by 25 %, never blocks finishers.
 */
export function hasCover(s: BattleState, target: Combatant): boolean {
  if (target.pos.row <= 0) return false;
  return s.combatants.some(
    c =>
      c.id !== target.id &&
      c.side === target.side &&
      c.status === 'active' &&
      c.pos.lane === target.pos.lane &&
      c.pos.row < target.pos.row
  );
}

/** Active Shieldwall intercept probability based on Manhattan distance on the own 3x3 grid. */
export function shieldwallInterceptChance(tankPos: GridPos, allyPos: GridPos): number {
  const d = Math.max(1, Math.min(4, sameGridDistance(tankPos, allyPos)));
  return SHIELDWALL_CHANCE_BY_DIST[d] ?? 0.45;
}

export function canSparkAfford(spark: Pick<Combatant, 'kraft' | 'stats'>, cost: number): boolean {
  if (cost <= 0 || spark.stats.maxKraft <= 0) return true;
  return spark.kraft >= cost;
}

export function canSparkAffordDrain(spark: Pick<Combatant, 'drainKraft' | 'stats'>, cost: number): boolean {
  if (cost <= 0 || spark.stats.maxKraft <= 0) return true;
  return spark.drainKraft >= cost;
}

const isSparkDrainable = (e: Combatant, canDrainActive = true): boolean =>
  e.status === 'dizzy' || (canDrainActive && e.status === 'active' && e.stats.maxKraft > 0);

/** Resolves all drainable/finishable enemy targets covered by Spark's kraft drain tile shape. */
export function resolveSparkDrainTargets(
  s: BattleState,
  primaryTarget: Combatant,
  canDrainActive = true
): Combatant[] {
  const candidates = enemiesOf(s).filter(e => isSparkDrainable(e, canDrainActive));
  const byPos = (row: number, lane: number) =>
    candidates.find(e => e.pos.row === row && e.pos.lane === lane);

  const shape: SparkDrainShape = s.sparkDrainShape ?? 'single';
  const picked: Combatant[] = [];
  const add = (c?: Combatant) => {
    if (c && !picked.some(x => x.id === c.id)) picked.push(c);
  };

  add(isSparkDrainable(primaryTarget, canDrainActive) ? primaryTarget : undefined);
  if (shape === 'single') return picked;

  const { row, lane } = primaryTarget.pos;
  if (shape === 'row2') {
    // Primary + adjacent tile in the same row (right, else left)
    add(byPos(row, lane < 2 ? lane + 1 : lane - 1));
  } else if (shape === 'row3') {
    for (let l = 0; l <= 2; l++) add(byPos(row, l));
  } else if (shape === 'cross') {
    add(byPos(row - 1, lane));
    add(byPos(row + 1, lane));
    add(byPos(row, lane - 1));
    add(byPos(row, lane + 1));
  }
  return picked;
}

// ---------------------------------------------------------------------------
// Creation
// ---------------------------------------------------------------------------

export function createCombatant(init: CombatantInit): Combatant {
  const isSpark = !!init.isSpark;
  const maxKraft = init.side === 'enemy' || isSpark ? init.stats.maxKraft : 0;
  const kraft = maxKraft > 0 ? Math.max(0, Math.min(maxKraft, init.kraft ?? maxKraft)) : 0;
  const drainKraft = isSpark && maxKraft > 0 ? Math.max(0, Math.min(maxKraft, init.drainKraft ?? maxKraft)) : 0;
  const preDefeated = !isSpark && init.initialStatus === 'defeated';
  return {
    id: init.id,
    name: init.name,
    side: init.side,
    isSpark,
    stats: { ...init.stats, maxKraft },
    hp: preDefeated ? 0 : init.stats.maxHp,
    kraft,
    drainKraft,
    status: preDefeated ? 'defeated' : (init.side === 'enemy' && maxKraft > 0 && kraft <= 0 ? 'dizzy' : 'active'),
    pos: { ...init.pos },
    damageFactor: 1,
    taunting: false,
    guardingTargetId: null,
    atkBuff: 0,
    statuses: [],
    dizzySince: null,
    recovery: 0,
    usedActions: [],
    abilityCooldown: 0,
    placementId: init.placementId,
    characterId: init.characterId,
    enemyTemplateId: init.enemyTemplateId,
  };
}

/** Creates a battle. The first turn is NOT started yet — call startTurn(). */
export function createBattle(
  inits: CombatantInit[],
  initiative: Side,
  seed: number,
  options?: { sparkDrainShape?: SparkDrainShape }
): BattleState {
  return {
    round: 1,
    turn: initiative,
    initiative,
    ap: 0,
    carryoverAp: 0,
    sparkActionUsed: false,
    sparkDrainShape: options?.sparkDrainShape ?? 'single',
    combatants: inits.map(createCombatant),
    outcome: 'ongoing',
    rngState: seed >>> 0,
    dizzyCounter: 0,
    pinDownMisses: 0,
  };
}

/** Effective Festnageln (crit_mark) crit chance including bad-luck protection (35% -> 50% -> 65% -> 80%). */
export function currentPinDownCritChance(s: Pick<BattleState, 'pinDownMisses'>): number {
  const misses = Math.max(0, s.pinDownMisses ?? 0);
  return Math.min(PIN_DOWN_CRIT_CAP, Math.round((PIN_DOWN_CRIT_CHANCE + misses * PIN_DOWN_PITY_STEP) * 100) / 100);
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export const getCombatant = (s: BattleState, id: string) => s.combatants.find(c => c.id === id);
export const heroesOf = (s: BattleState) => s.combatants.filter(c => c.side === 'hero' && !c.isSpark);
export const sparkOf = (s: BattleState) => s.combatants.find(c => c.side === 'hero' && c.isSpark);
export const enemiesOf = (s: BattleState) => s.combatants.filter(c => c.side === 'enemy');

/** Combat actions that trigger / suffer from per-hero fatigue (move & Spark actions are exempt). */
export function isFatiguingAction(actionId: ActionId): boolean {
  return actionId === 'normal_hit' || actionId === 'heavy_hit' || actionId === 'block' || actionId === 'ability';
}

/** True when a hero has already used at least one combat action this turn (+1 AP on further combat actions). */
export function isHeroFatigued(actor: Pick<Combatant, 'side' | 'isSpark' | 'usedActions'>): boolean {
  return actor.side === 'hero' && !actor.isSpark && actor.usedActions.some(isFatiguingAction);
}

/** Base AP cost of an action before any per-hero fatigue surcharge. */
export function baseActionApCost(actor: Combatant, actionId: ActionId): number {
  if (actionId === 'ability') return abilityOf(actor)?.apCost ?? Infinity;
  return ACTION_AP[actionId];
}

/** Effective AP cost including the +1 AP fatigue surcharge from the 2nd combat action of the same hero. */
export function actionApCost(actor: Combatant, actionId: ActionId): number {
  const base = baseActionApCost(actor, actionId);
  if (!Number.isFinite(base)) return base;
  if (isFatiguingAction(actionId) && isHeroFatigued(actor)) {
    return base + FATIGUE_AP_SURCHARGE;
  }
  return base;
}

export function canAct(c: Combatant, state?: BattleState): boolean {
  if (c.status !== 'active') return false;
  if (c.isSpark) {
    return state ? state.turn === 'hero' && !state.sparkActionUsed : true;
  }
  return true;
}

/**
 * Every non-defeated enemy of `attackerSide` may be targeted — including dizzy targets (coup de grâce)
 * and Spark (governed by positional probability for AI, never unconditionally shielded).
 */
export function attackableTargets(s: BattleState, attackerSide: Side): Combatant[] {
  const foeSide: Side = attackerSide === 'hero' ? 'enemy' : 'hero';
  return s.combatants.filter(c => c.side === foeSide && c.status !== 'defeated');
}

function frontRowOf(list: Combatant[]): Combatant[] {
  if (list.length === 0) return [];
  const minRow = Math.min(...list.map(c => c.pos.row));
  return list.filter(c => c.pos.row === minRow);
}

/** Orthogonally adjacent tiles on the actor's own 3x3 grid (empty or occupied by a living teammate for swap). */
export function validMoveTiles(s: BattleState, actorId: string): GridPos[] {
  const actor = getCombatant(s, actorId);
  if (!actor || actor.status !== 'active' || actor.isSpark) return [];
  const dirs: GridPos[] = [
    { row: -1, lane: 0 },
    { row: 1, lane: 0 },
    { row: 0, lane: -1 },
    { row: 0, lane: 1 },
  ];
  const out: GridPos[] = [];
  for (const d of dirs) {
    const r = actor.pos.row + d.row;
    const l = actor.pos.lane + d.lane;
    if (r >= 0 && r <= 2 && l >= 0 && l <= 2) {
      out.push({ row: r, lane: l });
    }
  }
  return out;
}

/** Targets an action resolves to. `targetId` selects the single target. */
export function resolveTargets(s: BattleState, actor: Combatant, actionId: ActionId, targetId?: string): Combatant[] | null {
  const activeAllies = s.combatants.filter(c => c.side === actor.side && c.status === 'active');
  const livingAllies = s.combatants.filter(c => c.side === actor.side && c.status !== 'defeated');
  const pickOne = (pool: Combatant[]) => {
    const t = pool.find(c => c.id === targetId);
    return t ? [t] : null;
  };

  if (actionId === 'normal_hit' || actionId === 'heavy_hit') return pickOne(attackableTargets(s, actor.side));
  if (actionId === 'block') return [actor];
  if (actionId === 'move') return [actor];
  if (actionId === 'spark_heal') {
    if (!canSparkAfford(actor, SPARK_HEAL_COST)) return null;
    const pool = livingAllies.filter(c => !c.isSpark && (c.status === 'dizzy' || (c.status === 'active' && c.hp < c.stats.maxHp)));
    return pickOne(pool);
  }
  if (actionId === 'spark_drain') {
    const canDrainActive = canSparkAffordDrain(actor, SPARK_DRAIN_COST);
    const drainable = enemiesOf(s).filter(e => isSparkDrainable(e, canDrainActive));
    const primary = drainable.find(e => e.id === targetId);
    if (!primary) return null;
    const targets = resolveSparkDrainTargets(s, primary, canDrainActive);
    return targets.length > 0 ? targets : null;
  }

  const ab = abilityOf(actor);
  if (!ab) return null;
  switch (ab.target) {
    case 'enemy':
      return pickOne(attackableTargets(s, actor.side));
    case 'all_enemies_front_row': {
      const r = frontRowOf(attackableTargets(s, actor.side));
      return r.length ? r : null;
    }
    case 'all_enemies': {
      const r = attackableTargets(s, actor.side);
      return r.length ? r : null;
    }
    case 'ally': {
      const pureHeal = ab.effects.every(e => e.type === 'heal');
      return pickOne(pureHeal ? activeAllies.filter(c => c.hp < c.stats.maxHp) : activeAllies);
    }
    case 'ally_any_living':
      // Shieldwall must protect another living ally (not self)
      return pickOne(livingAllies.filter(c => c.id !== actor.id));
    case 'self': {
      const pureHeal = ab.effects.every(e => e.type === 'heal');
      if (pureHeal && actor.hp >= actor.stats.maxHp) return null;
      return [actor];
    }
    case 'all_allies': {
      const pureHeal = ab.effects.every(e => e.type === 'heal');
      const r = activeAllies.filter(c => !c.isSpark);
      if (pureHeal && !r.some(c => c.hp < c.stats.maxHp)) return null;
      return r.length ? r : null;
    }
  }
  return null;
}

/** Whether the action needs the player to click a single combatant target */
export function needsSingleTarget(actor: Combatant, actionId: ActionId): boolean {
  if (actionId === 'normal_hit' || actionId === 'heavy_hit' || actionId === 'spark_heal' || actionId === 'spark_drain') return true;
  if (actionId === 'block' || actionId === 'move') return false;
  const ab = abilityOf(actor);
  return !!ab && (ab.target === 'enemy' || ab.target === 'ally' || ab.target === 'ally_any_living');
}

/** Candidate combatant targets for the UI / AI */
export function validTargets(s: BattleState, actorId: string, actionId: ActionId): Combatant[] {
  const actor = getCombatant(s, actorId);
  if (!actor) return [];
  if (actionId === 'normal_hit' || actionId === 'heavy_hit') return attackableTargets(s, actor.side);
  if (actionId === 'block' || actionId === 'move') return [actor];
  if (actionId === 'spark_heal') {
    if (!canSparkAfford(actor, SPARK_HEAL_COST)) return [];
    return s.combatants.filter(c => c.side === actor.side && !c.isSpark && (c.status === 'dizzy' || (c.status === 'active' && c.hp < c.stats.maxHp)));
  }
  if (actionId === 'spark_drain') {
    const canDrainActive = canSparkAffordDrain(actor, SPARK_DRAIN_COST);
    return enemiesOf(s).filter(e => isSparkDrainable(e, canDrainActive));
  }
  const ab = abilityOf(actor);
  if (!ab) return [];
  if (ab.target === 'enemy') return attackableTargets(s, actor.side);
  if (ab.target === 'ally') {
    const activeAllies = s.combatants.filter(c => c.side === actor.side && c.status === 'active');
    const pureHeal = ab.effects.every(e => e.type === 'heal');
    return pureHeal ? activeAllies.filter(c => c.hp < c.stats.maxHp) : activeAllies;
  }
  if (ab.target === 'ally_any_living') return s.combatants.filter(c => c.side === actor.side && c.status !== 'defeated' && c.id !== actor.id);
  return resolveTargets(s, actor, actionId) ?? [];
}

/** Returns null if the action is allowed, otherwise a human readable reason */
export function validateAction(s: BattleState, action: BattleAction): string | null {
  if (s.outcome !== 'ongoing') return 'Der Kampf ist vorbei.';
  const actor = getCombatant(s, action.actorId);
  if (!actor) return 'Unbekannte Figur.';
  if (actor.side !== s.turn) return 'Diese Seite ist nicht am Zug.';
  if (actor.status !== 'active') return 'Wankende oder besiegte Figuren können nicht handeln.';

  const isSparkAction = action.actionId === 'spark_heal' || action.actionId === 'spark_drain';
  if (actor.isSpark) {
    if (!isSparkAction) return 'Spark kann nur Heilen oder Kraft entziehen.';
    if (s.sparkActionUsed) return 'Spark hat in diesem Zug bereits gehandelt.';
    if (action.actionId === 'spark_heal' && !canSparkAfford(actor, SPARK_HEAL_COST)) {
      return `Nicht genug Heil-Kraft (${actor.kraft}/${SPARK_HEAL_COST}) — Gegner mit Finish besiegen lädt +30 % auf.`;
    }
    if (action.actionId === 'spark_drain' && !canSparkAffordDrain(actor, SPARK_DRAIN_COST)) {
      const t = action.targetId ? getCombatant(s, action.targetId) : undefined;
      if (!t || t.status !== 'dizzy') {
        return `Nicht genug Entzugs-Kraft (${actor.drainKraft}/${SPARK_DRAIN_COST}) — nur wankende Gegner können gefinished werden.`;
      }
    }
    if (!resolveTargets(s, actor, action.actionId, action.targetId)) return 'Ungültiges Ziel.';
    return null;
  }

  if (isSparkAction) return 'Nur Spark kann diese Aktion ausführen.';
  if (actor.usedActions.includes(action.actionId)) return 'Diese Aktion wurde in diesem Zug schon eingesetzt.';
  if (actor.side === 'enemy' && actor.usedActions.length > 0) return 'Gegner führen nur eine Aktion pro Zug aus.';
  if (action.actionId === 'ability' && !abilityOf(actor)) return 'Keine Fähigkeit vorhanden.';
  if (action.actionId === 'ability' && actor.abilityCooldown > 0) {
    return `Abklingzeit: noch ${actor.abilityCooldown} ${actor.abilityCooldown === 1 ? 'Runde' : 'Runden'}.`;
  }
  if (actor.side === 'hero' && actionApCost(actor, action.actionId) > s.ap) return 'Nicht genug AP.';

  if (action.actionId === 'move') {
    if (!action.targetPos) return 'Zielkachel für Bewegung fehlt.';
    const legal = validMoveTiles(s, actor.id);
    if (!legal.some(t => t.row === action.targetPos!.row && t.lane === action.targetPos!.lane)) {
      return 'Ungültige Zielkachel (nur 1 Feld orthogonal).';
    }
    return null;
  }

  if (!resolveTargets(s, actor, action.actionId, action.targetId)) return 'Ungültiges Ziel.';
  return null;
}

export const ALL_HERO_ACTION_IDS: ActionId[] = ['normal_hit', 'heavy_hit', 'block', 'move', 'ability'];
export const ALL_SPARK_ACTION_IDS: ActionId[] = ['spark_heal', 'spark_drain'];
export const ALL_ACTION_IDS: ActionId[] = [...ALL_HERO_ACTION_IDS];

/** null = the action can be chosen now (some valid target exists); otherwise the reason */
export function actionUnavailableReason(s: BattleState, actorId: string, actionId: ActionId): string | null {
  const actor = getCombatant(s, actorId);
  if (!actor) return 'Unbekannte Figur.';
  if (s.outcome !== 'ongoing') return 'Der Kampf ist vorbei.';
  if (actor.side !== s.turn) return 'Nicht am Zug.';
  if (actor.status !== 'active') return actor.status === 'dizzy' ? 'Wankt.' : 'Besiegt.';

  const isSparkAction = actionId === 'spark_heal' || actionId === 'spark_drain';
  if (actor.isSpark) {
    if (!isSparkAction) return 'Nur für Kämpfer.';
    if (s.sparkActionUsed) return 'Spark-Aktion in diesem Zug bereits genutzt.';
    if (actionId === 'spark_heal' && !canSparkAfford(actor, SPARK_HEAL_COST)) {
      return `Nicht genug Heil-Kraft (${actor.kraft}/${SPARK_HEAL_COST}) — Finish lädt +30 % auf.`;
    }
    const pool = validTargets(s, actor.id, actionId);
    if (pool.length === 0) {
      if (actionId === 'spark_heal') return 'Alle Verbündeten haben volle LP.';
      if (!canSparkAffordDrain(actor, SPARK_DRAIN_COST)) {
        return `Nicht genug Entzugs-Kraft (${actor.drainKraft}/${SPARK_DRAIN_COST}) — Execute lädt +30 % auf.`;
      }
      return 'Kein gültiges Ziel.';
    }
    return null;
  }

  if (isSparkAction) return 'Nur für Spark.';
  if (actionId === 'ability' && !abilityOf(actor)) return 'Keine Fähigkeit.';
  if (actionId === 'ability' && actor.abilityCooldown > 0) {
    return `Abklingzeit: noch ${actor.abilityCooldown} ${actor.abilityCooldown === 1 ? 'Rd.' : 'Rd.'}`;
  }
  if (actor.usedActions.includes(actionId)) return 'In diesem Zug schon eingesetzt.';
  if (actor.side === 'hero' && actionApCost(actor, actionId) > s.ap) return 'Nicht genug AP.';
  if (actionId === 'move') {
    return validMoveTiles(s, actor.id).length > 0 ? null : 'Keine freie Bewegung möglich.';
  }
  const pool = needsSingleTarget(actor, actionId) ? validTargets(s, actor.id, actionId) : resolveTargets(s, actor, actionId) ?? [];
  if (pool.length === 0) return 'Kein gültiges Ziel.';
  return null;
}

export function actorHasOptions(s: BattleState, actorId: string): boolean {
  const actor = getCombatant(s, actorId);
  if (!actor) return false;
  const ids = actor.isSpark ? ALL_SPARK_ACTION_IDS : ALL_HERO_ACTION_IDS;
  return ids.some(a => actionUnavailableReason(s, actorId, a) === null);
}

/** Whether the current player turn still has any valid action (including Spark's free action) */
export function hasAnyValidAction(s: BattleState): boolean {
  if (s.outcome !== 'ongoing' || s.turn !== 'hero') return false;
  return s.combatants.some(c => c.side === 'hero' && canAct(c, s) && actorHasOptions(s, c.id));
}

// ---------------------------------------------------------------------------
// Damage
// ---------------------------------------------------------------------------

function statusValue(c: Pick<Combatant, 'statuses'>, kind: StatusKind): number {
  const st = c.statuses?.find(s => s.kind === kind);
  return st ? st.value : 0;
}

export function baseDamage(attacker: Combatant, target: Combatant, multiplier: number): number {
  const weaken = statusValue(attacker, 'weaken');
  const empower = statusValue(attacker, 'empower_next');
  const expose = statusValue(target, 'expose');
  const atkMult = Math.max(0.25, 1 + attacker.atkBuff - weaken);
  const atk = attacker.stats.atk * atkMult * (1 + empower);
  const effectiveDef = Math.max(0, target.stats.def * (1 - expose));
  return (atk * multiplier * DEF_CONSTANT) / (DEF_CONSTANT + effectiveDef);
}

/** Pure damage formula — exported for tests */
export function computeDamage(
  atk: number,
  def: number,
  multiplier: number,
  roll: number,
  blockFactor = 1,
  distFactor = 1,
  coverFactor = 1,
  critFactor = 1
): number {
  const base = (atk * multiplier * DEF_CONSTANT) / (DEF_CONSTANT + def);
  return Math.max(1, Math.round(base * distFactor * coverFactor * critFactor * roll * blockFactor));
}

export interface DamagePreview {
  min: number;
  max: number;
  coupDeGrace: boolean;
  distance: number;
  distFactor: number;
  covered: boolean;
  hardHitRisk: boolean;
  critChance: number;
  critMarked: boolean;
}

export function previewDamage(
  s: BattleState,
  attackerId: string,
  targetId: string,
  multiplier: number,
  rangeOverride?: 'melee' | 'ranged'
): DamagePreview | null {
  const a = getCombatant(s, attackerId);
  const t = getCombatant(s, targetId);
  if (!a || !t) return null;
  const distance = crossGridDistance(a.pos, t.pos);
  const distFactor = distanceDamageFactor(a, t, rangeOverride);
  const covered = !ignoresCover(a) && hasCover(s, t);
  const critMarkVal = statusValue(t, 'crit_mark');
  const critMarked = critMarkVal > 0;
  const critChance = critMarked ? Math.max(a.stats.critChance, critMarkVal) : a.stats.critChance;
  if (t.status === 'dizzy') {
    return { min: 0, max: 0, coupDeGrace: true, distance, distFactor, covered, hardHitRisk: false, critChance: 0, critMarked: false };
  }
  const coverFactor = covered ? COVER_FACTOR : 1;
  const base = baseDamage(a, t, multiplier) * distFactor * coverFactor * t.damageFactor;
  const min = Math.max(1, Math.round(base * (1 - VARIANCE)));
  const max = Math.max(1, Math.round(base * (1 + VARIANCE)));
  const hardHitRisk = !t.isSpark && max >= t.stats.maxHp * HARD_HIT_DIZZY_RATIO;
  return { min, max, coupDeGrace: false, distance, distFactor, covered, hardHitRisk, critChance, critMarked };
}

/** Damage multiplier of an action (null = no damage) */
export function actionMultiplier(actor: Combatant, actionId: ActionId): number | null {
  if (actionId === 'normal_hit') return NORMAL_MULT;
  if (actionId === 'heavy_hit') return HEAVY_MULT;
  if (actionId === 'ability') {
    const eff = abilityOf(actor)?.effects.find(e => e.type === 'damage');
    return eff && eff.type === 'damage' ? eff.multiplier : null;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Internal mutators (operate on a cloned state)
// ---------------------------------------------------------------------------

function setDizzy(s: BattleState, c: Combatant, reason: DizzyReason, ev: BattleEvent[]) {
  if (c.isSpark || c.status !== 'active') return;
  c.status = 'dizzy';
  c.dizzySince = s.dizzyCounter++;
  c.recovery = 0;
  c.damageFactor = 1;
  c.taunting = false;
  c.guardingTargetId = null;
  ev.push({ type: 'dizzy', id: c.id, reason });
}

function setDefeated(c: Combatant, ev: BattleEvent[]) {
  c.status = 'defeated';
  c.hp = 0;
  c.damageFactor = 1;
  c.taunting = false;
  c.guardingTargetId = null;
  c.atkBuff = 0;
  c.statuses = [];
  c.dizzySince = null;
  c.recovery = 0;
  ev.push({ type: 'defeated', id: c.id });
}

function applyStatus(t: Combatant, kind: StatusKind, turns: number, value: number, ev: BattleEvent[]) {
  if (t.status !== 'active') return;
  const existing = t.statuses.find(s => s.kind === kind);
  if (existing) {
    existing.turns = Math.max(existing.turns, turns);
    existing.value = Math.max(existing.value, value);
  } else {
    t.statuses.push({ kind, turns, value });
  }
  ev.push({ type: 'status_applied', targetId: t.id, kind, turns, value });
}

function consumeEmpower(actor: Combatant) {
  if (actor.statuses.length === 0) return;
  actor.statuses = actor.statuses.filter(s => s.kind !== 'empower_next');
}

/**
 * Resolves an offensive strike against `intendedTarget`, checking active Shieldwall intercept,
 * coup de grâce on dizzy, Manhattan distance falloff, symmetric body blocking, crit, and hard-hit dizzy.
 */
function dealDamage(
  s: BattleState,
  rng: Rng,
  src: Combatant,
  intendedTarget: Combatant,
  mult: number,
  ev: BattleEvent[],
  rangeOverride?: 'melee' | 'ranged'
) {
  if (intendedTarget.status === 'defeated') return;

  let target = intendedTarget;
  let intercepted = false;

  // 1. Check active Shieldwall guarding `intendedTarget`
  const guardian = s.combatants.find(
    c =>
      c.side === intendedTarget.side &&
      c.status === 'active' &&
      c.guardingTargetId === intendedTarget.id
  );
  if (guardian) {
    const chance = shieldwallInterceptChance(guardian.pos, intendedTarget.pos);
    guardian.guardingTargetId = null; // Consumed on the first attack toward the protected ally
    const success = rng.chance(chance);
    ev.push({
      type: 'intercept',
      guardianId: guardian.id,
      protectedId: intendedTarget.id,
      attackerId: src.id,
      success,
      chance,
    });
    if (success) {
      target = guardian;
      intercepted = true;
    }
  }

  // 2. Dizzy target -> immediate Finisher (body blocking does NOT save from a finisher)
  if (target.status === 'dizzy') {
    ev.push({ type: 'coup_de_grace', targetId: target.id, sourceId: src.id });
    setDefeated(target, ev);
    return;
  }

  // 3. Normal / Crit damage with Manhattan distance, symmetric cover (ignored by Scouts) & crit_mark
  const distance = crossGridDistance(src.pos, target.pos);
  const distFactor = distanceDamageFactor(src, target, rangeOverride);
  const covered = !intercepted && !ignoresCover(src) && hasCover(s, target);
  const coverFactor = covered ? COVER_FACTOR : 1;
  const critMark = target.statuses?.find(st => st.kind === 'crit_mark');
  const effectiveCritChance = critMark
    ? Math.max(src.stats.critChance, Math.max(0, Math.min(1, critMark.value)))
    : src.stats.critChance;
  if (critMark) {
    // Consumed immediately on the next damaging strike, whether or not the crit procs
    target.statuses = target.statuses.filter(st => st.kind !== 'crit_mark');
  }
  const crit = effectiveCritChance > 0 && rng.chance(effectiveCritChance);
  if (critMark) {
    s.pinDownMisses = crit ? 0 : (s.pinDownMisses ?? 0) + 1;
  }
  const critFactor = crit ? CRIT_MULT : 1;
  const roll = rng.range(1 - VARIANCE, 1 + VARIANCE);
  const effectiveBlockFactor = intercepted ? Math.min(target.damageFactor, BLOCK_FACTOR) : target.damageFactor;
  const blocked = effectiveBlockFactor < 1;

  const amount = Math.max(
    1,
    Math.round(baseDamage(src, target, mult) * distFactor * coverFactor * critFactor * roll * effectiveBlockFactor)
  );
  target.hp = Math.max(0, target.hp - amount);
  ev.push({
    type: 'damage',
    targetId: target.id,
    sourceId: src.id,
    amount,
    hp: target.hp,
    blocked,
    crit,
    covered,
    distance,
  });

  if (target.hp <= 0) {
    if (target.isSpark) return; // Spark never wankt — defeat is detected by checkOutcome
    setDizzy(s, target, 'hp', ev);
  } else if (!target.isSpark && amount >= target.stats.maxHp * HARD_HIT_DIZZY_RATIO) {
    setDizzy(s, target, 'hard_hit', ev);
  }
}

function drainKraft(s: BattleState, t: Combatant, amount: number, ev: BattleEvent[]) {
  if (t.side !== 'enemy' || t.status !== 'active' || t.stats.maxKraft <= 0) return;
  const real = Math.max(0, Math.round(amount * (1 - t.stats.kraftResist)));
  t.kraft = Math.max(0, t.kraft - real);
  ev.push({ type: 'kraft', targetId: t.id, amount: real, kraft: t.kraft });
  if (t.kraft <= 0) setDizzy(s, t, 'kraft', ev);
}

function applyAbility(s: BattleState, rng: Rng, actor: Combatant, ab: AbilityDef, targets: Combatant[], ev: BattleEvent[]) {
  let apGained = false;
  const hasDamage = ab.effects.some(e => e.type === 'damage');
  for (const t of targets) {
    for (const eff of ab.effects) {
      switch (eff.type) {
        case 'damage':
          dealDamage(s, rng, actor, t, eff.multiplier, ev, ab.approach);
          break;
        case 'heal':
          if (t.status === 'active') {
            const before = t.hp;
            t.hp = Math.min(t.stats.maxHp, t.hp + Math.round((t.stats.maxHp * eff.percentMaxHp) / 100));
            if (t.hp > before) {
              ev.push({ type: 'heal', targetId: t.id, amount: t.hp - before, hp: t.hp });
            }
          }
          break;
        case 'intercept_guard':
          if (t.status !== 'defeated' && t.id !== actor.id) {
            actor.guardingTargetId = t.id;
            const chance = shieldwallInterceptChance(actor.pos, t.pos);
            ev.push({ type: 'guard_set', guardianId: actor.id, targetId: t.id, chance });
          }
          break;
        case 'atk_buff':
          if (t.status === 'active') {
            t.atkBuff += eff.percent / 100;
            ev.push({ type: 'buff', targetId: t.id, percent: eff.percent });
          }
          break;
        case 'status': {
          const val = eff.kind === 'crit_mark' ? Math.max(eff.value, currentPinDownCritChance(s)) : eff.value;
          applyStatus(t, eff.kind, eff.turns, val, ev);
          break;
        }
        case 'gain_ap':
          if (!apGained && actor.side === 'hero') {
            apGained = true;
            const before = s.ap;
            s.ap = Math.min(MAX_AP_WITH_CARRYOVER, s.ap + eff.amount);
            const delta = s.ap - before;
            if (delta > 0) {
              ev.push({ type: 'ap_gain', actorId: actor.id, amount: delta, ap: s.ap });
            }
          }
          break;
      }
    }
  }
  if (hasDamage) {
    consumeEmpower(actor);
  }
}

function finish(s: BattleState, ev: BattleEvent[]): ActionResult {
  const o = checkOutcome(s);
  if (o !== 'ongoing' && s.outcome === 'ongoing') {
    s.outcome = o;
    ev.push({ type: 'outcome', outcome: o });
  }
  return { state: s, events: ev };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Victory = all enemies defeated.
 * Defeat = Spark at 0 HP when Spark is in the party (Spark may fight on alone if companions fall);
 *          otherwise all heroes defeated.
 */
export function checkOutcome(s: BattleState): Outcome {
  const spark = sparkOf(s);
  if (spark) {
    if (spark.hp <= 0) return 'defeat';
    if (enemiesOf(s).every(e => e.status === 'defeated')) return 'victory';
    return 'ongoing';
  }
  const heroes = heroesOf(s);
  if (heroes.length === 0 || heroes.every(h => h.status === 'defeated')) return 'defeat';
  if (enemiesOf(s).every(e => e.status === 'defeated')) return 'victory';
  return 'ongoing';
}

/** Starts the turn of `state.turn` (processes DoT ticks; Spark acts freely in player turn) */
export function startTurn(input: BattleState): ActionResult {
  const s = structuredClone(input);
  const ev: BattleEvent[] = [{ type: 'turn_start', side: s.turn, round: s.round }];
  if (s.outcome !== 'ongoing') return { state: s, events: ev };

  if (s.turn === 'hero') {
    s.sparkActionUsed = false;
    s.ap = Math.min(MAX_AP_WITH_CARRYOVER, AP_PER_TURN + s.carryoverAp);
    s.carryoverAp = 0;
    ev.push({ type: 'ap', ap: s.ap });
  } else {
    s.ap = 0;
  }

  for (const c of s.combatants) {
    if (c.side !== s.turn) continue;
    c.damageFactor = 1;
    c.taunting = false;
    c.guardingTargetId = null;
    c.usedActions = [];
    if (c.abilityCooldown > 0) c.abilityCooldown -= 1;

    // Damage-over-time ticks (poison / burn) for active combatants
    if (c.status === 'active' && c.statuses.length > 0) {
      for (const st of c.statuses) {
        if (st.kind !== 'poison' && st.kind !== 'burn') continue;
        const dmg = Math.max(1, Math.round(c.stats.maxHp * st.value));
        c.hp = Math.max(0, c.hp - dmg);
        ev.push({ type: 'status_tick', targetId: c.id, kind: st.kind, amount: dmg, hp: c.hp });
        if (c.hp <= 0) {
          if (!c.isSpark) setDizzy(s, c, 'hp', ev);
          break;
        }
      }
    }
  }
  return finish(s, ev);
}

/**
 * Ends the current turn: ATK buffs end; status durations tick down; unused AP expire UNLESS
 * an active Strategist is present (carries over up to STRATEGIST_MAX_CARRYOVER AP).
 */
export function endTurn(input: BattleState): ActionResult {
  const s = structuredClone(input);
  const ev: BattleEvent[] = [{ type: 'turn_end', side: s.turn }];
  for (const c of s.combatants) {
    if (c.side !== s.turn) {
      // Single-round crit windows (Festnageln) expire at the end of the attacking side's turn
      if (c.statuses.length > 0 && c.statuses.some(st => st.kind === 'crit_mark')) {
        c.statuses = c.statuses.filter(st => st.kind !== 'crit_mark');
      }
      continue;
    }
    c.atkBuff = 0;
    if (c.statuses.length > 0) {
      c.statuses = c.statuses
        .map(st => ({ ...st, turns: st.turns - 1 }))
        .filter(st => st.turns > 0);
    }
  }

  if (s.turn === 'hero' && s.outcome === 'ongoing') {
    const hasStrategist = heroesOf(s).some(h => h.status === 'active' && h.stats.strategist);
    if (hasStrategist && s.ap > 0) {
      s.carryoverAp = Math.min(STRATEGIST_MAX_CARRYOVER, s.ap);
      ev.push({ type: 'ap_carryover', amount: s.carryoverAp });
    } else {
      s.carryoverAp = 0;
    }
  }
  s.ap = 0;
  if (s.outcome !== 'ongoing') return { state: s, events: ev };
  s.turn = s.turn === 'hero' ? 'enemy' : 'hero';
  if (s.turn === s.initiative) s.round += 1;
  const st = startTurn(s);
  return { state: st.state, events: [...ev, ...st.events] };
}

/** Executes one action immediately. Throws on invalid actions. */
export function applyAction(input: BattleState, action: BattleAction): ActionResult {
  const err = validateAction(input, action);
  if (err) throw new Error(err);
  const s = structuredClone(input);
  const rng = new Rng(s.rngState);
  const ev: BattleEvent[] = [];
  const actor = getCombatant(s, action.actorId)!;

  // --- Grid Move / Ally Swap (1 AP) ---
  if (action.actionId === 'move') {
    const dest = action.targetPos!;
    const from = { ...actor.pos };
    const occupant = s.combatants.find(
      c => c.id !== actor.id && c.side === actor.side && c.status !== 'defeated' && c.pos.row === dest.row && c.pos.lane === dest.lane
    );
    if (actor.side === 'hero') s.ap -= actionApCost(actor, 'move');
    actor.usedActions.push('move');
    actor.pos = { ...dest };
    if (occupant) {
      occupant.pos = from;
    }
    ev.push({
      type: 'action',
      actorId: actor.id,
      actionId: 'move',
      targetIds: occupant ? [occupant.id] : [actor.id],
      animation: 'run',
    });
    ev.push({ type: 'move', actorId: actor.id, from, to: dest, swappedId: occupant?.id });
    s.rngState = rng.state;
    if (actor.side === 'hero') ev.push({ type: 'ap', ap: s.ap });
    return finish(s, ev);
  }

  const targets = resolveTargets(s, actor, action.actionId, action.targetId)!;
  const ab = action.actionId === 'ability' ? abilityOf(actor) : undefined;

  // --- Spark 0-AP active actions (1 per player turn) ---
  if (action.actionId === 'spark_heal' || action.actionId === 'spark_drain') {
    s.sparkActionUsed = true;
    actor.usedActions.push(action.actionId);
    ev.push({
      type: 'action',
      actorId: actor.id,
      actionId: action.actionId,
      targetIds: targets.map(t => t.id),
      animation: 'cast',
    });

    if (action.actionId === 'spark_heal') {
      if (actor.stats.maxKraft > 0) {
        const beforeK = actor.kraft;
        actor.kraft = Math.max(0, actor.kraft - SPARK_HEAL_COST);
        if (actor.kraft !== beforeK) {
          ev.push({
            type: 'spark_kraft',
            sparkId: actor.id,
            bar: 'heal',
            delta: actor.kraft - beforeK,
            kraft: actor.kraft,
            maxKraft: actor.stats.maxKraft,
          });
        }
      }
      const t = targets[0];
      if (t.status === 'dizzy') {
        const delta = Math.round(rng.range(SPARK_HEAL_DIZZY_MIN, SPARK_HEAL_DIZZY_MAX));
        t.recovery = Math.min(DIZZY_RECOVERY_TARGET, t.recovery + delta);
        ev.push({ type: 'spark_heal', targetId: t.id, recovery: t.recovery, delta, maxRecovery: DIZZY_RECOVERY_TARGET });
        if (t.hp > 0 && t.hp < t.stats.maxHp) {
          const ratio = rng.range(SPARK_HEAL_ACTIVE_MIN, SPARK_HEAL_ACTIVE_MAX);
          const before = t.hp;
          t.hp = Math.min(t.stats.maxHp, t.hp + Math.max(1, Math.round(t.stats.maxHp * ratio)));
          ev.push({ type: 'heal', targetId: t.id, amount: t.hp - before, hp: t.hp });
        }
        if (t.recovery >= DIZZY_RECOVERY_TARGET) {
          t.status = 'active';
          t.hp = Math.max(t.hp, Math.max(1, Math.round(t.stats.maxHp * DIZZY_RECOVERY_HP)));
          t.recovery = 0;
          t.dizzySince = null;
          ev.push({ type: 'revive', id: t.id, hp: t.hp });
        }
      } else if (t.status === 'active') {
        const ratio = rng.range(SPARK_HEAL_ACTIVE_MIN, SPARK_HEAL_ACTIVE_MAX);
        const before = t.hp;
        t.hp = Math.min(t.stats.maxHp, t.hp + Math.max(1, Math.round(t.stats.maxHp * ratio)));
        ev.push({ type: 'heal', targetId: t.id, amount: t.hp - before, hp: t.hp });
      }
    } else {
      const beforeDrain = actor.drainKraft;
      const beforeHeal = actor.kraft;
      const drainsActive = targets.some(e => e.status !== 'dizzy');
      if (drainsActive && actor.stats.maxKraft > 0) {
        actor.drainKraft = Math.max(0, actor.drainKraft - SPARK_DRAIN_COST);
      }
      let finisherKills = 0;
      for (const e of targets) {
        if (e.status === 'dizzy') {
          ev.push({ type: 'coup_de_grace', targetId: e.id, sourceId: actor.id });
          setDefeated(e, ev);
          finisherKills++;
        } else {
          drainKraft(s, e, SPARK_DRAIN, ev);
        }
      }
      if (finisherKills > 0 && action.finisherChoice && actor.stats.maxKraft > 0) {
        const recharge = Math.round(actor.stats.maxKraft * SPARK_FINISHER_RECHARGE_RATIO) * finisherKills;
        if (action.finisherChoice === 'finish') {
          actor.kraft = Math.min(actor.stats.maxKraft, actor.kraft + recharge);
        } else if (action.finisherChoice === 'execute') {
          actor.drainKraft = Math.min(actor.stats.maxKraft, actor.drainKraft + recharge);
        }
      }
      if (actor.stats.maxKraft > 0 && actor.drainKraft !== beforeDrain) {
        ev.push({
          type: 'spark_kraft',
          sparkId: actor.id,
          bar: 'drain',
          delta: actor.drainKraft - beforeDrain,
          kraft: actor.drainKraft,
          maxKraft: actor.stats.maxKraft,
        });
      }
      if (actor.stats.maxKraft > 0 && actor.kraft !== beforeHeal) {
        ev.push({
          type: 'spark_kraft',
          sparkId: actor.id,
          bar: 'heal',
          delta: actor.kraft - beforeHeal,
          kraft: actor.kraft,
          maxKraft: actor.stats.maxKraft,
        });
      }
    }

    s.rngState = rng.state;
    return finish(s, ev);
  }

  // --- Standard Hero / Enemy actions ---
  if (actor.side === 'hero') {
    s.ap -= actionApCost(actor, action.actionId);
  }
  actor.usedActions.push(action.actionId);
  ev.push({
    type: 'action',
    actorId: actor.id,
    actionId: action.actionId,
    abilityId: ab?.id,
    targetIds: targets.map(t => t.id),
    animation: ab ? ab.animation : action.actionId === 'heavy_hit' ? 'attack_heavy' : action.actionId === 'block' ? 'block' : 'attack',
  });

  if (action.actionId === 'normal_hit') {
    dealDamage(s, rng, actor, targets[0], NORMAL_MULT, ev);
    consumeEmpower(actor);
  } else if (action.actionId === 'heavy_hit') {
    dealDamage(s, rng, actor, targets[0], HEAVY_MULT, ev);
    consumeEmpower(actor);
  } else if (action.actionId === 'block') {
    actor.damageFactor = Math.min(actor.damageFactor, BLOCK_FACTOR);
    const isTankTaunt = actor.stats.combatClass === 'tank';
    if (isTankTaunt) {
      actor.taunting = true;
    }
    ev.push({ type: 'block', targetId: actor.id, factor: actor.damageFactor, taunting: isTankTaunt || undefined });
  } else if (ab) {
    applyAbility(s, rng, actor, ab, targets, ev);
    actor.abilityCooldown = ab.cooldown ?? ab.enemyCooldown ?? DEFAULT_ABILITY_COOLDOWN;
  }

  s.rngState = rng.state;
  if (actor.side === 'hero') ev.push({ type: 'ap', ap: s.ap });
  return finish(s, ev);
}

/** Enemy turn order: front row first, lane 0 -> 2 */
export function enemyTurnOrder(s: BattleState): string[] {
  return enemiesOf(s)
    .filter(e => e.status === 'active')
    .sort((a, b) => a.pos.row - b.pos.row || a.pos.lane - b.pos.lane)
    .map(e => e.id);
}

/**
 * Per-placement persistence after a fight:
 * - Defeated enemies remain defeated even after a party wipe.
 * - Surviving enemies keep their reduced Kraft, EXCEPT enemies left at 0 Kraft (dizzy, not finished)
 *   recover a small residual Kraft (`max(15, 15% maxKraft)`) so they must be actively broken again.
 */
export function enemyPersistence(
  s: BattleState,
  outcome: Outcome = s.outcome
): Record<string, { kraft: number; defeated: boolean }> {
  const out: Record<string, { kraft: number; defeated: boolean }> = {};
  for (const e of enemiesOf(s)) {
    if (!e.placementId) continue;
    const defeated = outcome === 'victory' || e.status === 'defeated';
    let kraft = e.kraft;
    if (!defeated && e.stats.maxKraft > 0 && kraft <= 0) {
      kraft = Math.min(
        e.stats.maxKraft,
        Math.max(WIPE_MIN_KRAFT_FLAT, Math.round(e.stats.maxKraft * WIPE_MIN_KRAFT_RATIO))
      );
    }
    out[e.placementId] = { kraft, defeated };
  }
  return out;
}

export interface PostBattlePartyState {
  /** Remaining Spark Heal/Revive bar for the current dungeon run (undefined if Spark is not in party) */
  sparkKraft: number | undefined;
  /** Remaining Spark Drain bar for the current dungeon run (undefined if Spark is not in party) */
  sparkDrainKraft: number | undefined;
  /** Companion characterIds (or combatant ids) who stay defeated because Spark lacked Kraft to revive them */
  defeatedHeroIds: string[];
  /** Companions automatically revived by Spark after victory */
  revivedHeroIds: string[];
  /** Total Spark Heal/Revive Kraft spent on automatic post-battle revivals */
  reviveCostTotal: number;
}

/**
 * Applies Spark's +30 % bar recharge after a dizzy finisher choice:
 * - 'finish'  -> +30 % Heal / Revive bar (`kraft`)
 * - 'execute' -> +30 % Drain bar (`drainKraft`)
 * - 'none'    -> no recharge
 */
export function applySparkFinisherChoice(
  state: BattleState,
  sparkId: string,
  choice: FinisherChoice
): ActionResult {
  const s = structuredClone(state);
  const ev: BattleEvent[] = [];
  if (choice === 'none') return { state: s, events: ev };

  const spark = getCombatant(s, sparkId);
  if (!spark || !spark.isSpark || spark.stats.maxKraft <= 0) return { state: s, events: ev };

  const recharge = Math.round(spark.stats.maxKraft * SPARK_FINISHER_RECHARGE_RATIO);
  if (choice === 'finish') {
    const before = spark.kraft;
    spark.kraft = Math.min(spark.stats.maxKraft, spark.kraft + recharge);
    if (spark.kraft !== before) {
      ev.push({
        type: 'spark_kraft',
        sparkId: spark.id,
        bar: 'heal',
        delta: spark.kraft - before,
        kraft: spark.kraft,
        maxKraft: spark.stats.maxKraft,
      });
    }
  } else if (choice === 'execute') {
    const before = spark.drainKraft;
    spark.drainKraft = Math.min(spark.stats.maxKraft, spark.drainKraft + recharge);
    if (spark.drainKraft !== before) {
      ev.push({
        type: 'spark_kraft',
        sparkId: spark.id,
        bar: 'drain',
        delta: spark.drainKraft - before,
        kraft: spark.drainKraft,
        maxKraft: spark.stats.maxKraft,
      });
    }
  }
  return { state: s, events: ev };
}

/**
 * Resolves Spark's remaining Heal & Drain bars and fallen companion status after a fight:
 * - Defeat (Spark died -> full party respawn): ALWAYS revives all companions; both Spark bars reset to 0.
 * - Victory: Spark automatically spends `SPARK_POST_BATTLE_REVIVE_COST` from its Heal/Revive bar per defeated companion.
 */
export function resolvePostBattlePartyState(
  s: BattleState,
  outcome: Outcome = s.outcome
): PostBattlePartyState {
  const spark = sparkOf(s);
  if (!spark) {
    return {
      sparkKraft: undefined,
      sparkDrainKraft: undefined,
      defeatedHeroIds: [],
      revivedHeroIds: [],
      reviveCostTotal: 0,
    };
  }
  if (outcome === 'defeat') {
    return {
      sparkKraft: 0,
      sparkDrainKraft: 0,
      defeatedHeroIds: [],
      revivedHeroIds: [],
      reviveCostTotal: 0,
    };
  }
  let kraft = spark.kraft;
  const revivedHeroIds: string[] = [];
  const defeatedHeroIds: string[] = [];
  let reviveCostTotal = 0;

  for (const h of heroesOf(s)) {
    if (h.status !== 'defeated') continue;
    const key = h.characterId ?? h.id;
    if (spark.stats.maxKraft <= 0 || kraft >= SPARK_POST_BATTLE_REVIVE_COST) {
      if (spark.stats.maxKraft > 0) {
        kraft = Math.max(0, kraft - SPARK_POST_BATTLE_REVIVE_COST);
        reviveCostTotal += SPARK_POST_BATTLE_REVIVE_COST;
      }
      revivedHeroIds.push(key);
    } else {
      defeatedHeroIds.push(key);
    }
  }
  return {
    sparkKraft: kraft,
    sparkDrainKraft: spark.drainKraft,
    defeatedHeroIds,
    revivedHeroIds,
    reviveCostTotal,
  };
}

/** Draws a float from the state RNG (for the AI); returns the new state */
export function drawRandom(s: BattleState): { value: number; state: BattleState } {
  const rng = new Rng(s.rngState);
  const value = rng.next();
  return { value, state: { ...s, rngState: rng.state } };
}
