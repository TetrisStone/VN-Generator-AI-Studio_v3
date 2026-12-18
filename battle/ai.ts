// Positional probability enemy AI (Battle System v2).
// Deterministic for a given BattleState seed; empty tiles have weight 0,
// and dizzy does NOT alter targeting probabilities (pure positional risk).
import {
  AI_HEAVY_CHANCE, AI_LANE_WEIGHTS_CENTER, AI_LANE_WEIGHTS_EDGE,
  AI_LOW_HP_BLOCK_CHANCE, AI_LOW_HP_RATIO, AI_ROW_WEIGHTS, TAUNT_TARGET_WEIGHT_MULT,
} from './config';
import { Rng } from './rng';
import { abilityOf, attackableTargets, enemyTurnOrder, getCombatant, needsSingleTarget, resolveTargets, validTargets } from './engine';
import type { BattleAction, BattleState, Combatant } from './types';

export interface WeightedTarget {
  target: Combatant;
  weight: number;
  probability: number;
}

/** Lane weight of `targetLane` given `attackerLane` (0=left, 1=center, 2=right). */
export function laneWeightFor(attackerLane: number, targetLane: number): number {
  const a = Math.max(0, Math.min(2, attackerLane));
  const t = Math.max(0, Math.min(2, targetLane));
  if (a === 1) {
    return AI_LANE_WEIGHTS_CENTER[t];
  }
  // Edge attacker (left=0 or right=2): same lane = 55%, center = 30%, far side = 15%
  const dist = Math.abs(a - t);
  return AI_LANE_WEIGHTS_EDGE[dist];
}

/**
 * Computes exact normalized targeting probabilities across all living targets in `pool`.
 * Mathematically identical to re-rolling whenever an empty tile would be picked,
 * without any retry loop.
 */
export function targetWeights(attacker: Pick<Combatant, 'pos'>, pool: ReadonlyArray<Combatant>): WeightedTarget[] {
  if (pool.length === 0) return [];
  const raw = pool.map(target => {
    const rowW = AI_ROW_WEIGHTS[Math.max(0, Math.min(2, target.pos.row))];
    const laneW = laneWeightFor(attacker.pos.lane, target.pos.lane);
    const tauntMult = target.status === 'active' && target.taunting ? TAUNT_TARGET_WEIGHT_MULT : 1;
    return { target, weight: rowW * laneW * tauntMult };
  });
  const total = raw.reduce((acc, x) => acc + x.weight, 0);
  if (total <= 0) {
    const eq = 1 / raw.length;
    return raw.map(x => ({ target: x.target, weight: eq, probability: eq }));
  }
  return raw.map(x => ({ target: x.target, weight: x.weight, probability: x.weight / total }));
}

function pickWeightedTarget(rng: Rng, attacker: Combatant, pool: Combatant[]): Combatant | undefined {
  const weighted = targetWeights(attacker, pool);
  if (weighted.length === 0) return undefined;
  const roll = rng.next();
  let acc = 0;
  for (const w of weighted) {
    acc += w.probability;
    if (roll < acc) return w.target;
  }
  return weighted[weighted.length - 1].target;
}

/**
 * Decides the single action of one active enemy. Returns the action and the
 * state with the advanced RNG (decision randomness is part of the seed).
 */
export function decideEnemyAction(input: BattleState, enemyId: string): { action: BattleAction | null; state: BattleState } {
  const me = getCombatant(input, enemyId);
  if (!me || me.status !== 'active' || me.side !== 'enemy') return { action: null, state: input };
  const rng = new Rng(input.rngState);
  const done = (action: BattleAction | null) => ({ action, state: { ...input, rngState: rng.state } });

  // 0. Pinned (Festgenagelt): restricted to a standard normal_hit this turn
  if (me.statuses?.some(st => st.kind === 'pinned')) {
    const t = pickWeightedTarget(rng, me, attackableTargets(input, 'enemy'));
    if (!t) return done(null);
    return done({ actorId: me.id, actionId: 'normal_hit', targetId: t.id });
  }

  // 1. Low HP, no block active -> chance to block
  if (me.hp < me.stats.maxHp * AI_LOW_HP_RATIO && me.damageFactor >= 1 && rng.chance(AI_LOW_HP_BLOCK_CHANCE)) {
    return done({ actorId: me.id, actionId: 'block' });
  }

  // 2. Ability ready (works for both legacy presets and Modular CustomAbility)
  const ab = abilityOf(me);
  if (ab && me.abilityCooldown <= 0) {
    const isPureTurnAtkBuff = ab.effects.length > 0 && ab.effects.every(e => e.type === 'atk_buff');
    const order = isPureTurnAtkBuff ? enemyTurnOrder(input) : [];
    const myIdx = isPureTurnAtkBuff ? order.indexOf(me.id) : -1;
    const hasFollowerThisTurn = !isPureTurnAtkBuff || (myIdx >= 0 && myIdx < order.length - 1);

    const isPureDebuff = ab.effects.length > 0 && ab.effects.every(e => e.type === 'status') && ab.target !== 'self' && ab.target !== 'ally' && ab.target !== 'all_allies';
    const debuffKinds = isPureDebuff
      ? ab.effects.filter(e => e.type === 'status').map(e => e.kind)
      : [];

    if (hasFollowerThisTurn) {
      if (needsSingleTarget(me, 'ability')) {
        let pool = validTargets(input, me.id, 'ability');
        const offensive = ab.target === 'enemy';
        if (offensive && isPureDebuff) {
          // Prefer active heroes not yet afflicted by all debuffs of this ability
          const fresh = pool.filter(
            c => c.status === 'active' && debuffKinds.some(k => !c.statuses.some(st => st.kind === k))
          );
          pool = fresh;
        }
        const t = offensive
          ? pickWeightedTarget(rng, me, pool)
          : [...pool].sort((a, b) => a.hp / a.stats.maxHp - b.hp / b.stats.maxHp)[0];
        if (t) return done({ actorId: me.id, actionId: 'ability', targetId: t.id });
      } else {
        const targets = resolveTargets(input, me, 'ability');
        if (targets && (!isPureDebuff || targets.some(c => c.status === 'active' && debuffKinds.some(k => !c.statuses.some(st => st.kind === k))))) {
          return done({ actorId: me.id, actionId: 'ability' });
        }
      }
    }
  }

  // 3. Heavy (35 %) or normal hit (65 %) with positional probability target selection
  const actionId = rng.chance(AI_HEAVY_CHANCE) ? 'heavy_hit' : 'normal_hit';
  const t = pickWeightedTarget(rng, me, attackableTargets(input, 'enemy'));
  if (!t) return done(null);
  return done({ actorId: me.id, actionId, targetId: t.id });
}
