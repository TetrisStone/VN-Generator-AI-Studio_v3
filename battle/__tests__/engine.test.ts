import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  actionUnavailableReason, applyAction, applySparkFinisherChoice, attackableTargets, checkOutcome, computeDamage, createBattle, crossGridDistance,
  distanceDamageFactor, endTurn, enemyPersistence, getCombatant, hasAnyValidAction, hasCover,
  previewDamage, resolvePostBattlePartyState, sameGridDistance, shieldwallInterceptChance, startTurn, validateAction, validMoveTiles,
} from '../engine';
import { decideEnemyAction, laneWeightFor, targetWeights } from '../ai';
import {
  AP_PER_TURN, BLOCK_FACTOR, COVER_FACTOR, DIZZY_RECOVERY_HP, DIZZY_RECOVERY_TARGET,
  SPARK_DRAIN, SPARK_DRAIN_COST, SPARK_FINISHER_RECHARGE, SPARK_HEAL_COST, SPARK_POST_BATTLE_REVIVE_COST,
  STRATEGIST_MAX_CARRYOVER,
} from '../config';
import { Rng } from '../rng';
import { enemy, hero, patch, spark, standardBattle } from './helpers';

const started = (s = standardBattle()) => startTurn(s).state;

// ---------------------------------------------------------------- distance, cover & damage
test('crossGridDistance matches Manhattan steps across both 3x3 grids', () => {
  // Row 1 vs Row 1 same lane -> 0 tiles between
  assert.equal(crossGridDistance({ row: 0, lane: 1 }, { row: 0, lane: 1 }), 0);
  // Row 3 (index 2) outside -> Enemy Row 2 (index 1) center = 2 + 1 + 1 = 4
  assert.equal(crossGridDistance({ row: 2, lane: 0 }, { row: 1, lane: 1 }), 4);
  // Row 3 outside -> Enemy Row 2 opposite outside = 2 + 1 + 2 = 5
  assert.equal(crossGridDistance({ row: 2, lane: 0 }, { row: 1, lane: 2 }), 5);
  assert.equal(sameGridDistance({ row: 0, lane: 0 }, { row: 2, lane: 2 }), 4);
});

test('melee damage falls off per tile while ranged keeps 100 %', () => {
  const meleeBack = hero('m', 0, { attackRange: 'melee' }, 2);
  const rangedBack = hero('r', 0, { attackRange: 'ranged' }, 2);
  const foeFar = enemy('e', 2, {}, 1); // dist = 5

  assert.equal(distanceDamageFactor(meleeBack, foeFar), 0.25); // 1 - 5*0.15 = 0.25
  assert.equal(distanceDamageFactor(rangedBack, foeFar), 1);
  assert.equal(computeDamage(20, 15, 1, 1), 15);
  assert.equal(computeDamage(20, 15, 1, 1, BLOCK_FACTOR), 8);
  assert.equal(computeDamage(20, 15, 1, 1, 1, 1, COVER_FACTOR), 12);
});

test('symmetric body blocking (cover) reduces damage by 25 % for both heroes and enemies, never blocks finishers', () => {
  const s0 = createBattle(
    [
      hero('front', 1, { critChance: 0 }, 0),
      hero('back', 1, { critChance: 0 }, 2),
      enemy('efront', 1, { critChance: 0 }, 0),
      enemy('eback', 1, { critChance: 0 }, 2),
    ],
    'hero',
    10
  );
  let s = startTurn(s0).state;
  assert.equal(hasCover(s, getCombatant(s, 'eback')!), true);
  assert.equal(hasCover(s, getCombatant(s, 'efront')!), false);
  assert.equal(hasCover(s, getCombatant(s, 'back')!), true);

  // Ranged attack on covered back enemy -> covered flag true, front enemy takes 0 damage
  s = patch(s, 'front', { stats: { ...getCombatant(s, 'front')!.stats, attackRange: 'ranged' } });
  const r = applyAction(s, { actorId: 'front', actionId: 'normal_hit', targetId: 'eback' });
  const dmg = r.events.find(e => e.type === 'damage');
  assert.ok(dmg && dmg.type === 'damage');
  assert.equal(dmg.covered, true);
  assert.equal(getCombatant(r.state, 'efront')!.hp, getCombatant(s, 'efront')!.hp);

  // Cover does NOT protect a dizzy target from a finisher
  const sDizzy = patch(s, 'eback', { status: 'dizzy' });
  const fin = applyAction(sDizzy, { actorId: 'front', actionId: 'normal_hit', targetId: 'eback' });
  assert.ok(fin.events.some(e => e.type === 'coup_de_grace'));
  assert.equal(getCombatant(fin.state, 'eback')!.status, 'defeated');
});

test('preview shows range, distance, cover, and coup de grâce', () => {
  let s = started();
  const p = previewDamage(s, 'h1', 'e1', 1)!;
  assert.equal(p.coupDeGrace, false);
  assert.equal(p.distance, 0);
  assert.equal(p.covered, false);
  assert.ok(p.min >= 14 && p.max <= 18);
  s = patch(s, 'e1', { status: 'dizzy' });
  assert.equal(previewDamage(s, 'h1', 'e1', 1)!.coupDeGrace, true);
});

test('same seed -> same result (determinism)', () => {
  const a = applyAction(started(standardBattle('hero', 7)), { actorId: 'h1', actionId: 'heavy_hit', targetId: 'e2' });
  const b = applyAction(started(standardBattle('hero', 7)), { actorId: 'h1', actionId: 'heavy_hit', targetId: 'e2' });
  assert.deepEqual(a.events, b.events);
});

test('rng is seedable and in range', () => {
  const r = new Rng(1);
  for (let i = 0; i < 1000; i++) {
    const v = r.next();
    assert.ok(v >= 0 && v < 1);
  }
  assert.equal(new Rng(99).next(), new Rng(99).next());
});

// ---------------------------------------------------------------- AP, no-duplicate, strategist, move
test('no-duplicate rule and AP deduction work per turn', () => {
  let s = started();
  assert.equal(s.ap, AP_PER_TURN);
  s = applyAction(s, { actorId: 'h1', actionId: 'normal_hit', targetId: 'e1' }).state;
  assert.equal(s.ap, 4);
  assert.match(validateAction(s, { actorId: 'h1', actionId: 'normal_hit', targetId: 'e2' })!, /schon eingesetzt/);
  assert.equal(validateAction(s, { actorId: 'h1', actionId: 'heavy_hit', targetId: 'e2' }), null);
  s = endTurn(s).state;
  assert.equal(s.ap, 0);
  s = endTurn(s).state;
  assert.equal(s.ap, AP_PER_TURN);
  assert.equal(validateAction(s, { actorId: 'h1', actionId: 'normal_hit', targetId: 'e1' }), null);
});

test('strategist passive carries over up to 2 unused AP to the next player turn', () => {
  const s0 = createBattle(
    [hero('strat', 1, { strategist: true }), hero('h2', 0), enemy('e1', 1)],
    'hero',
    5
  );
  let s = startTurn(s0).state;
  // Spend 2 AP -> 3 AP left -> Strategist saves max 2 AP
  s = applyAction(s, { actorId: 'h2', actionId: 'heavy_hit', targetId: 'e1' }).state;
  assert.equal(s.ap, 3);
  const ended = endTurn(s);
  assert.ok(ended.events.some(e => e.type === 'ap_carryover' && e.amount === STRATEGIST_MAX_CARRYOVER));
  s = endTurn(ended.state).state; // back to hero turn
  assert.equal(s.ap, AP_PER_TURN + STRATEGIST_MAX_CARRYOVER);
});

test('grid move costs 1 AP and swaps cleanly when stepping onto an ally tile', () => {
  const s0 = createBattle(
    [hero('scout', 1, {}, 0), hero('tank', 1, {}, 1), spark(), enemy('e1', 1)],
    'hero',
    3
  );
  let s = startTurn(s0).state;
  const tiles = validMoveTiles(s, 'scout');
  assert.ok(tiles.some(t => t.row === 1 && t.lane === 1));

  const res = applyAction(s, { actorId: 'scout', actionId: 'move', targetPos: { row: 1, lane: 1 } });
  assert.equal(res.state.ap, AP_PER_TURN - 1);
  assert.deepEqual(getCombatant(res.state, 'scout')!.pos, { row: 1, lane: 1 });
  assert.deepEqual(getCombatant(res.state, 'tank')!.pos, { row: 0, lane: 1 });
  assert.ok(res.events.some(e => e.type === 'move' && e.swappedId === 'tank'));
});

// ---------------------------------------------------------------- dizzy, hard-hit & finishers
test('hard-hit dizzy triggers immediately when a single hit deals >= 60 % max HP', () => {
  const s0 = createBattle(
    [hero('scout', 1, { maxHp: 60, def: 5 }, 0), enemy('brute', 1, { atk: 45, critChance: 0 }, 0)],
    'enemy',
    12
  );
  let s = startTurn(s0).state;
  const r = applyAction(s, { actorId: 'brute', actionId: 'heavy_hit', targetId: 'scout' });
  const sc = getCombatant(r.state, 'scout')!;
  assert.equal(sc.status, 'dizzy');
  assert.ok(r.events.some(e => e.type === 'dizzy' && e.id === 'scout'));
});

test('both heroes and enemies can finish a dizzy target immediately (no blanket dizzy immunity)', () => {
  let s = endTurn(started()).state; // enemy turn
  s = patch(s, 'h1', { status: 'dizzy', hp: 0 });
  assert.ok(attackableTargets(s, 'enemy').some(c => c.id === 'h1'));
  const r = applyAction(s, { actorId: 'e1', actionId: 'normal_hit', targetId: 'h1' });
  assert.ok(r.events.some(e => e.type === 'coup_de_grace' && e.targetId === 'h1'));
  assert.equal(getCombatant(r.state, 'h1')!.status, 'defeated');
});

// ---------------------------------------------------------------- active Spark 0-AP actions
test('Spark has 1 free (0 AP) action per turn: Heal (active or dizzy) OR Kraft drain', () => {
  const s0 = createBattle([hero('h1', 0), spark(), enemy('e1', 0), enemy('boss', 1, { kraftResist: 0.5 })], 'hero', 7);
  let s = startTurn(s0).state;
  // No automatic drain at turn start!
  assert.equal(getCombatant(s, 'e1')!.kraft, 100);
  assert.equal(s.sparkActionUsed, false);

  // Use Spark drain (0 AP) on single enemy
  const r1 = applyAction(s, { actorId: 'spark', actionId: 'spark_drain', targetId: 'e1' });
  assert.equal(r1.state.ap, AP_PER_TURN, 'Spark action costs 0 AP');
  assert.equal(r1.state.sparkActionUsed, true);
  assert.equal(getCombatant(r1.state, 'e1')!.kraft, 100 - SPARK_DRAIN);
  // Cannot use a second Spark action in the same turn
  assert.match(validateAction(r1.state, { actorId: 'spark', actionId: 'spark_heal', targetId: 'h1' })!, /bereits gehandelt/);

  // Next hero turn -> Spark can heal a dizzy ally over 1-3 turns
  let s2 = endTurn(endTurn(r1.state).state).state;
  s2 = patch(s2, 'h1', { status: 'dizzy', hp: 0, recovery: 0 });
  let turns = 0;
  while (getCombatant(s2, 'h1')!.status === 'dizzy' && turns < 4) {
    s2 = applyAction(s2, { actorId: 'spark', actionId: 'spark_heal', targetId: 'h1' }).state;
    turns++;
    if (getCombatant(s2, 'h1')!.status === 'dizzy') {
      s2 = endTurn(endTurn(s2).state).state;
    }
  }
  assert.ok(turns >= 2 && turns <= 3, `expected 2-3 turns to recover, got ${turns}`);
  assert.equal(getCombatant(s2, 'h1')!.status, 'active');
  assert.equal(getCombatant(s2, 'h1')!.hp, Math.round(100 * DIZZY_RECOVERY_HP));

  // Full-HP active ally cannot be targeted by spark_heal
  let s3 = endTurn(endTurn(s2).state).state;
  s3 = patch(s3, 'h1', { hp: 100, status: 'active' });
  assert.equal(actionUnavailableReason(s3, 'spark', 'spark_heal'), 'Alle Verbündeten haben volle LP.');
  assert.equal(validateAction(s3, { actorId: 'spark', actionId: 'spark_heal', targetId: 'h1' }), 'Ungültiges Ziel.');

  // Injured active ally CAN be healed by spark_heal (20%-30% of maxHp)
  s3 = patch(s3, 'h1', { hp: 50, status: 'active' });
  assert.equal(actionUnavailableReason(s3, 'spark', 'spark_heal'), null);
  const healRes = applyAction(s3, { actorId: 'spark', actionId: 'spark_heal', targetId: 'h1' });
  const healedHp = getCombatant(healRes.state, 'h1')!.hp;
  assert.ok(healedHp >= 70 && healedHp <= 80, `expected active Spark heal to reach 70..80 LP, got ${healedHp}`);

  // Hard-hit dizzy ally with remaining HP (>0) gets BOTH recovery AND immediate HP healing, never losing HP on wake-up
  let s4 = endTurn(endTurn(healRes.state).state).state;
  s4 = patch(patch(s4, 'spark', { kraft: 100 }), 'h1', { status: 'dizzy', hp: 55, recovery: 80 });
  const hardHitHeal = applyAction(s4, { actorId: 'spark', actionId: 'spark_heal', targetId: 'h1' });
  const hAfter = getCombatant(hardHitHeal.state, 'h1')!;
  assert.equal(hAfter.status, 'active');
  assert.ok(hAfter.hp >= 75 && hAfter.hp <= 85, `expected hard-hit dizzy heal to add 20-30 LP on top of 55, got ${hAfter.hp}`);
});

test('Spark drain shapes support future row2 / row3 / cross upgrades', () => {
  const s0 = createBattle(
    [hero('h1', 0), spark(), enemy('e0', 0, {}, 0), enemy('e1', 1, {}, 0), enemy('e2', 2, {}, 0)],
    'hero',
    1,
    { sparkDrainShape: 'row3' }
  );
  const s = startTurn(s0).state;
  const r = applyAction(s, { actorId: 'spark', actionId: 'spark_drain', targetId: 'e1' });
  for (const id of ['e0', 'e1', 'e2']) {
    assert.equal(getCombatant(r.state, id)!.kraft, 100 - SPARK_DRAIN);
  }
});

// ---------------------------------------------------------------- Shieldwall intercept & irony rule
test('Shieldwall intercept chance scales by Manhattan distance on own grid', () => {
  assert.equal(shieldwallInterceptChance({ row: 0, lane: 1 }, { row: 0, lane: 0 }), 0.9);
  assert.equal(shieldwallInterceptChance({ row: 0, lane: 1 }, { row: 1, lane: 0 }), 0.75);
  assert.equal(shieldwallInterceptChance({ row: 0, lane: 0 }, { row: 2, lane: 1 }), 0.6);
  assert.equal(shieldwallInterceptChance({ row: 0, lane: 0 }, { row: 2, lane: 2 }), 0.45);
});

test('Shieldwall intercepts 1 strike (saving a dizzy ally with block damage to tank) and then expires', () => {
  const s0 = createBattle(
    [
      hero('tank', 1, { abilityId: 'shieldwall', def: 30, maxHp: 140 }, 0),
      hero('mage', 1, { maxHp: 70 }, 1), // distance 1 -> 90 % intercept chance
      enemy('e1', 1, { atk: 24, critChance: 0 }, 0),
      enemy('e2', 0, { atk: 24, critChance: 0 }, 0),
    ],
    'hero',
    100
  );
  let s = startTurn(s0).state;
  s = patch(s, 'mage', { status: 'dizzy', hp: 0 });
  s = applyAction(s, { actorId: 'tank', actionId: 'ability', targetId: 'mage' }).state;
  assert.equal(getCombatant(s, 'tank')!.guardingTargetId, 'mage');
  // Irony rule: Tank does NOT get self damageFactor block when guarding an ally
  assert.equal(getCombatant(s, 'tank')!.damageFactor, 1);

  s = endTurn(s).state; // enemy turn
  // Find a seed where the 90 % intercept succeeds
  let interceptedRes = null;
  for (let seed = 1; seed < 50; seed++) {
    const r = applyAction({ ...s, rngState: seed }, { actorId: 'e1', actionId: 'normal_hit', targetId: 'mage' });
    if (r.events.some(e => e.type === 'intercept' && e.success)) {
      interceptedRes = r;
      break;
    }
  }
  assert.ok(interceptedRes, 'expected intercept success');
  assert.equal(getCombatant(interceptedRes.state, 'mage')!.status, 'dizzy', 'mage saved from finisher');
  assert.equal(getCombatant(interceptedRes.state, 'tank')!.guardingTargetId, null, 'consumed after 1 strike');
  const dmgEv = interceptedRes.events.find(e => e.type === 'damage');
  assert.ok(dmgEv && dmgEv.type === 'damage' && dmgEv.targetId === 'tank' && dmgEv.blocked === true);
});

test('Shieldwall irony rule: direct attack on guarding tank deals full unblocked damage', () => {
  const s0 = createBattle(
    [
      hero('tank', 1, { abilityId: 'shieldwall', def: 20, maxHp: 140 }, 0),
      hero('mage', 1, { maxHp: 70 }, 1),
      enemy('e1', 1, { atk: 20, critChance: 0 }, 0),
    ],
    'hero',
    10
  );
  let s = startTurn(s0).state;
  s = applyAction(s, { actorId: 'tank', actionId: 'ability', targetId: 'mage' }).state;
  s = endTurn(s).state;
  const r = applyAction(s, { actorId: 'e1', actionId: 'normal_hit', targetId: 'tank' });
  const dmg = r.events.find(e => e.type === 'damage');
  assert.ok(dmg && dmg.type === 'damage');
  assert.equal(dmg.blocked, false, 'tank takes full damage when directly attacked while guarding ally');
});

// ---------------------------------------------------------------- positional AI weights
test('enemy AI uses exact positional weights (55/30/15 rows & lanes), empty tiles = 0, dizzy does not alter weights', () => {
  assert.equal(laneWeightFor(0, 0), 0.55);
  assert.equal(laneWeightFor(0, 1), 0.3);
  assert.equal(laneWeightFor(0, 2), 0.15);
  assert.equal(laneWeightFor(1, 0), 0.25);
  assert.equal(laneWeightFor(1, 1), 0.5);
  assert.equal(laneWeightFor(1, 2), 0.25);

  const s0 = createBattle(
    [
      hero('tank', 1, {}, 0),   // row 0 (0.55), lane 1 (0.50) -> 0.275
      hero('scout', 0, {}, 1),  // row 1 (0.30), lane 0 (0.25) -> 0.075
      hero('mage', 2, {}, 2),   // row 2 (0.15), lane 2 (0.25) -> 0.0375
      enemy('eCenter', 1, {}, 0),
    ],
    'enemy',
    1
  );
  const attacker = getCombatant(s0, 'eCenter')!;
  const pool = attackableTargets(s0, 'enemy');
  const weights = targetWeights(attacker, pool);
  const tankProb = weights.find(w => w.target.id === 'tank')!.probability;
  const mageProb = weights.find(w => w.target.id === 'mage')!.probability;
  assert.ok(tankProb > 0.7 && tankProb < 0.72, `expected ~71% for front center tank, got ${tankProb}`);
  assert.ok(mageProb > 0.09 && mageProb < 0.105, `expected ~9.7% for back corner mage, got ${mageProb}`);

  // Making mage dizzy must NOT change the probability distribution!
  const sDizzy = patch(s0, 'mage', { status: 'dizzy' });
  const weightsDizzy = targetWeights(attacker, attackableTargets(sDizzy, 'enemy'));
  assert.equal(weightsDizzy.find(w => w.target.id === 'mage')!.probability, mageProb);

  // AI runs deterministically
  const d = decideEnemyAction(s0, 'eCenter');
  assert.ok(d.action !== null);
});

// ---------------------------------------------------------------- wipe persistence & residual Kraft
test('after defeat: defeated enemies stay gone; surviving 0-Kraft enemies recover small residual Kraft', () => {
  const s0 = createBattle(
    [hero('h1', 0), spark(), enemy('eDead', 0, {}, 0, 0), enemy('eDizzy', 1, { maxKraft: 200 }, 0, 0), enemy('eHalf', 2, { maxKraft: 100 }, 0, 45)],
    'hero',
    3
  );
  let s = patch(s0, 'eDead', { status: 'defeated', hp: 0 });
  s = patch(s, 'eDizzy', { status: 'dizzy', kraft: 0 });
  const persist = enemyPersistence(s, 'defeat');
  assert.equal(persist.eDead.defeated, true);
  assert.equal(persist.eDizzy.defeated, false);
  assert.equal(persist.eDizzy.kraft, 30, '15 % of 200 maxKraft residual Kraft');
  assert.equal(persist.eHalf.kraft, 45, 'reduced positive Kraft is preserved as-is');
});

test('hasAnyValidAction stays true while Spark still has its free action even at 0 AP', () => {
  const s0 = createBattle([hero('h1', 0), spark(), enemy('e1', 0)], 'hero', 2);
  let s = startTurn(s0).state;
  s = { ...s, ap: 0 };
  assert.equal(hasAnyValidAction(s), true, 'Spark still has 0-AP action');
  s = applyAction(s, { actorId: 'spark', actionId: 'spark_drain', targetId: 'e1' }).state;
  assert.equal(hasAnyValidAction(s), false);
});

test('applyAction does not mutate the input state', () => {
  const s = started();
  const snap = JSON.stringify(s);
  applyAction(s, { actorId: 'h1', actionId: 'normal_hit', targetId: 'e1' });
  assert.equal(JSON.stringify(s), snap);
});

test('defeat rule: with Spark only Spark KO loses; without Spark all heroes defeated loses', () => {
  // With Spark: Spark at 0 HP -> immediate defeat even while companions live
  let s = endTurn(started()).state;
  s = patch(s, 'spark', { hp: 1 });
  const r = applyAction(s, { actorId: 'e1', actionId: 'normal_hit', targetId: 'spark' });
  assert.equal(r.state.outcome, 'defeat');

  // With Spark: all companions defeated while Spark still stands -> battle stays ongoing!
  let s2 = started();
  for (const h of ['h1', 'h2', 'h3']) s2 = patch(s2, h, { status: 'defeated', hp: 0 });
  assert.equal(checkOutcome(s2), 'ongoing');

  // Without Spark: all heroes defeated -> defeat
  const sNoSpark = createBattle([hero('h1', 0), enemy('e1', 0)], 'hero', 4);
  const sAllDead = patch(startTurn(sNoSpark).state, 'h1', { status: 'defeated', hp: 0 });
  assert.equal(checkOutcome(sAllDead), 'defeat');
});

test('Spark drain finishes any dizzy enemy (hp / kraft / hard_hit) and lets solo Spark win', () => {
  // 1. Dizzy enemy for any reason -> spark_drain executes coup_de_grace
  const s0 = createBattle(
    [
      hero('h1', 0),
      spark(),
      enemy('eHpDizzy', 0, { maxKraft: 100 }),
      enemy('eHardHitDizzy', 1, { maxKraft: 0 }), // even without maxKraft, dizzy is finishable
    ],
    'hero',
    9
  );
  let s = startTurn(s0).state;
  s = patch(s, 'h1', { status: 'defeated', hp: 0 });
  s = patch(s, 'eHpDizzy', { status: 'dizzy', hp: 0 });
  s = patch(s, 'eHardHitDizzy', { status: 'dizzy', hp: 30 });
  assert.equal(checkOutcome(s), 'ongoing');

  const r1 = applyAction(s, { actorId: 'spark', actionId: 'spark_drain', targetId: 'eHpDizzy' });
  assert.ok(r1.events.some(e => e.type === 'coup_de_grace' && e.targetId === 'eHpDizzy'));
  assert.equal(getCombatant(r1.state, 'eHpDizzy')!.status, 'defeated');
  assert.equal(r1.state.outcome, 'ongoing');

  // Next hero turn: Spark finishes the remaining dizzy enemy -> victory!
  const nextHeroTurn = endTurn(endTurn(r1.state).state).state;
  const r2 = applyAction(nextHeroTurn, { actorId: 'spark', actionId: 'spark_drain', targetId: 'eHardHitDizzy' });
  assert.ok(r2.events.some(e => e.type === 'coup_de_grace' && e.targetId === 'eHardHitDizzy'));
  assert.equal(r2.state.outcome, 'victory');

  // 2. Solo Spark drains an active enemy to 0 Kraft (dizzy) then finishes it next turn
  const sSolo0 = createBattle([hero('h1', 0), spark(), enemy('eSolo', 0, { maxKraft: 30, atk: 1 })], 'hero', 15);
  let sSolo = patch(startTurn(sSolo0).state, 'h1', { status: 'defeated', hp: 0 });
  sSolo = applyAction(sSolo, { actorId: 'spark', actionId: 'spark_drain', targetId: 'eSolo' }).state;
  assert.equal(getCombatant(sSolo, 'eSolo')!.status, 'dizzy');
  assert.equal(sSolo.outcome, 'ongoing');
  sSolo = endTurn(endTurn(sSolo).state).state;
  const fin = applyAction(sSolo, { actorId: 'spark', actionId: 'spark_drain', targetId: 'eSolo' });
  assert.equal(fin.state.outcome, 'victory');
});

test('pure heal ability (mend) excludes full-HP allies and enemy AI skips warcry when acting last', () => {
  const s0 = createBattle(
    [
      hero('healer', 0, { abilityId: 'mend' }),
      hero('ally', 1),
      enemy('eHealer', 0, { abilityId: 'mend' }, 0),
      enemy('eWarcryLast', 2, { abilityId: 'warcry' }, 1),
    ],
    'hero',
    11
  );
  let s = startTurn(s0).state;
  // All heroes full HP -> mend cannot target full-HP ally
  assert.equal(validateAction(s, { actorId: 'healer', actionId: 'ability', targetId: 'ally' }), 'Ungültiges Ziel.');
  // Injured hero -> mend is allowed
  s = patch(s, 'ally', { hp: 50 });
  assert.equal(validateAction(s, { actorId: 'healer', actionId: 'ability', targetId: 'ally' }), null);

  // Enemy turn: eHealer skips mend when all enemies are full HP; eWarcryLast skips warcry because nobody acts after it
  const eTurn = endTurn(s).state;
  const dHeal = decideEnemyAction(eTurn, 'eHealer');
  assert.notEqual(dHeal.action?.actionId, 'ability', 'AI must not waste mend at 100 % HP');
  const dCryLast = decideEnemyAction(eTurn, 'eWarcryLast');
  assert.notEqual(dCryLast.action?.actionId, 'ability', 'AI must not waste warcry as last actor');

  // If warcry actor acts BEFORE another enemy, AI DOES use warcry
  const sCryFirst = createBattle(
    [hero('h1', 0), enemy('eCryFirst', 0, { abilityId: 'warcry' }, 0), enemy('eBrawler', 1, {}, 1)],
    'enemy',
    11
  );
  const dCryFirst = decideEnemyAction(startTurn(sCryFirst).state, 'eCryFirst');
  assert.equal(dCryFirst.action?.actionId, 'ability');
});

// ---------------------------------------------------------------- Spark 2-bar Kraft economy
test('Spark uses separate Heal/Revive and Drain bars, blocks when empty, and recharges +30 % on Finish/Execute', () => {
  const s0 = createBattle(
    [hero('h1', 0), spark(), enemy('e1', 0), enemy('e2', 1)],
    'hero',
    21
  );
  let s = startTurn(s0).state;
  const maxK = getCombatant(s, 'spark')!.stats.maxKraft;
  assert.equal(getCombatant(s, 'spark')!.kraft, maxK);
  assert.equal(getCombatant(s, 'spark')!.drainKraft, maxK);
  assert.ok(maxK >= 100);

  // 1. Heal costs SPARK_HEAL_COST from Heal bar (kraft) without touching drainKraft
  s = patch(s, 'h1', { hp: 50 });
  const rHeal = applyAction(s, { actorId: 'spark', actionId: 'spark_heal', targetId: 'h1' });
  assert.equal(getCombatant(rHeal.state, 'spark')!.kraft, maxK - SPARK_HEAL_COST);
  assert.equal(getCombatant(rHeal.state, 'spark')!.drainKraft, maxK);
  assert.ok(rHeal.events.some(e => e.type === 'spark_kraft' && e.bar === 'heal' && e.delta === -SPARK_HEAL_COST));

  // 2. Drain on active enemy costs SPARK_DRAIN_COST from Drain bar (drainKraft) without touching Heal bar
  let s2 = endTurn(endTurn(rHeal.state).state).state;
  const beforeHeal = getCombatant(s2, 'spark')!.kraft;
  const beforeDrain = getCombatant(s2, 'spark')!.drainKraft;
  const rDrain = applyAction(s2, { actorId: 'spark', actionId: 'spark_drain', targetId: 'e1' });
  assert.equal(getCombatant(rDrain.state, 'spark')!.kraft, beforeHeal);
  assert.equal(getCombatant(rDrain.state, 'spark')!.drainKraft, beforeDrain - SPARK_DRAIN_COST);
  assert.ok(rDrain.events.some(e => e.type === 'spark_kraft' && e.bar === 'drain' && e.delta === -SPARK_DRAIN_COST));

  // 3. When both Spark bars are 0: heal & active drain are blocked, Spark does NOT become dizzy
  let sEmpty = endTurn(endTurn(rDrain.state).state).state;
  sEmpty = patch(patch(sEmpty, 'spark', { kraft: 0, drainKraft: 0 }), 'h1', { hp: 50 });
  assert.equal(getCombatant(sEmpty, 'spark')!.status, 'active');
  assert.match(actionUnavailableReason(sEmpty, 'spark', 'spark_heal')!, /Heil-Kraft/);
  assert.match(actionUnavailableReason(sEmpty, 'spark', 'spark_drain')!, /Entzugs-Kraft/);
  assert.match(validateAction(sEmpty, { actorId: 'spark', actionId: 'spark_heal', targetId: 'h1' })!, /Heil-Kraft/);
  assert.match(validateAction(sEmpty, { actorId: 'spark', actionId: 'spark_drain', targetId: 'e1' })!, /Entzugs-Kraft/);

  // At 0 AP with 0 Spark bars and no dizzy enemies -> hasAnyValidAction is false (no turn deadlock)
  const sNoAp = { ...sEmpty, ap: 0 };
  assert.equal(hasAnyValidAction(sNoAp), false);

  // 4. Even at 0 bars, finishing a dizzy enemy is FREE:
  //    Finish -> +30 % Heal/Revive bar, Execute -> +30 % Drain bar
  const sFin = patch(sNoAp, 'e1', { status: 'dizzy', hp: 0 });
  assert.equal(hasAnyValidAction(sFin), true);
  assert.equal(actionUnavailableReason(sFin, 'spark', 'spark_drain'), null);
  assert.match(validateAction(sFin, { actorId: 'spark', actionId: 'spark_drain', targetId: 'e2' })!, /Entzugs-Kraft/);
  assert.equal(validateAction(sFin, { actorId: 'spark', actionId: 'spark_drain', targetId: 'e1' }), null);

  const rFin = applyAction(sFin, { actorId: 'spark', actionId: 'spark_drain', targetId: 'e1', finisherChoice: 'finish' });
  assert.ok(rFin.events.some(e => e.type === 'coup_de_grace' && e.targetId === 'e1'));
  assert.ok(rFin.events.some(e => e.type === 'spark_kraft' && e.bar === 'heal' && e.delta === SPARK_FINISHER_RECHARGE));
  assert.equal(getCombatant(rFin.state, 'spark')!.kraft, SPARK_FINISHER_RECHARGE);
  assert.equal(getCombatant(rFin.state, 'spark')!.drainKraft, 0);

  // 5. Execute via applySparkFinisherChoice recharges Drain bar (+30 %, capped at maxKraft)
  let sCap = endTurn(endTurn(rFin.state).state).state;
  sCap = patch(patch(sCap, 'spark', { drainKraft: maxK - 10 }), 'e2', { status: 'dizzy', hp: 0 });
  const rCap = applyAction(sCap, { actorId: 'spark', actionId: 'spark_drain', targetId: 'e2' });
  assert.equal(getCombatant(rCap.state, 'spark')!.drainKraft, maxK - 10);
  const rExec = applySparkFinisherChoice(rCap.state, 'spark', 'execute');
  assert.equal(getCombatant(rExec.state, 'spark')!.drainKraft, maxK);
  assert.ok(rExec.events.some(e => e.type === 'spark_kraft' && e.bar === 'drain' && e.delta === 10));
});

test('post-battle party state: Victory auto-revives fallen companions using Spark Kraft; Defeat respawns all with 0 Kraft', () => {
  const s0 = createBattle(
    [hero('h1', 0), hero('h2', 1), hero('h3', 2), spark(), enemy('e1', 0)],
    'hero',
    31
  );
  // 1. Victory with 2 defeated companions and enough Kraft for only 1 (30 Kraft, cost = 25 each)
  let sPartial = patch(patch(patch(s0, 'spark', { kraft: SPARK_POST_BATTLE_REVIVE_COST + 5 }), 'h1', { status: 'defeated', hp: 0 }), 'h2', { status: 'defeated', hp: 0 });
  const postPartial = resolvePostBattlePartyState(sPartial, 'victory');
  assert.deepEqual(postPartial.revivedHeroIds, ['h1']);
  assert.deepEqual(postPartial.defeatedHeroIds, ['h2']);
  assert.equal(postPartial.reviveCostTotal, SPARK_POST_BATTLE_REVIVE_COST);
  assert.equal(postPartial.sparkKraft, 5);

  // 2. Victory with plenty of Kraft revives both fallen companions
  const sFull = patch(sPartial, 'spark', { kraft: SPARK_POST_BATTLE_REVIVE_COST * 2 + 10 });
  const postFull = resolvePostBattlePartyState(sFull, 'victory');
  assert.deepEqual(postFull.revivedHeroIds, ['h1', 'h2']);
  assert.deepEqual(postFull.defeatedHeroIds, []);
  assert.equal(postFull.reviveCostTotal, SPARK_POST_BATTLE_REVIVE_COST * 2);
  assert.equal(postFull.sparkKraft, 10);

  // 3. Unrevived companion carries into the next battle via initialStatus: 'defeated' and persisted Spark Kraft
  const sNext = createBattle(
    [
      hero('h1', 0),
      { ...hero('h2', 1), initialStatus: 'defeated' },
      { ...spark(), kraft: postPartial.sparkKraft },
      enemy('eNext', 0),
    ],
    'hero',
    32
  );
  assert.equal(getCombatant(sNext, 'h2')!.status, 'defeated');
  assert.equal(getCombatant(sNext, 'h2')!.hp, 0);
  assert.equal(getCombatant(sNext, 'spark')!.kraft, 5);

  // 4. Defeat (Spark KO): full party respawn ALWAYS revives everyone, and Spark Kraft resets to 0
  const sDefeat = patch(patch(s0, 'spark', { status: 'defeated', hp: 0, kraft: 80 }), 'h1', { status: 'defeated', hp: 0 });
  const postDefeat = resolvePostBattlePartyState(sDefeat, 'defeat');
  assert.equal(postDefeat.sparkKraft, 0);
  assert.deepEqual(postDefeat.defeatedHeroIds, []);
  assert.deepEqual(postDefeat.revivedHeroIds, []);
  assert.equal(postDefeat.reviveCostTotal, 0);
});

