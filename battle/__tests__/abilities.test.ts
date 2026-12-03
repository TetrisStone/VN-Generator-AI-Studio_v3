import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  compileCustomAbility,
  evaluateCustomAbility,
  resolveAbility,
  sanitizeCustomAbility,
} from '../abilities';
import {
  applyAction,
  createBattle,
  endTurn,
  getCombatant,
  previewDamage,
  startTurn,
} from '../engine';
import { decideEnemyAction } from '../ai';
import { AP_PER_TURN } from '../config';
import { enemy, hero, patch } from './helpers';
import type { CustomAbility } from '../../types';

test('evaluateCustomAbility computes deterministic AP costs, cooldowns, and prevents AP-gain loops', () => {
  const whirl = evaluateCustomAbility({
    name: 'Sturmhieb',
    category: 'melee_attack',
    targetScope: 'front_row',
    powerTier: 'medium',
    element: 'none',
    modules: [],
  });
  assert.equal(whirl.apCost, 3);
  assert.equal(whirl.enemyCooldown, 3);
  assert.equal(whirl.damageMultiplier, 1.15);
  assert.equal(whirl.approach, 'melee');

  const fireball = evaluateCustomAbility({
    name: 'Feuerball',
    category: 'ranged_attack',
    targetScope: 'front_row',
    powerTier: 'medium',
    element: 'fire',
    modules: ['burn'],
  });
  assert.equal(fireball.apCost, 5);
  assert.equal(fireball.enemyCooldown, 4);
  assert.equal(fireball.damageMultiplier, 1.25); // 1.15 + 0.1 elemental bonus
  assert.equal(fireball.approach, 'ranged');

  // Self buff with gain_ap: must always cost >= 2 AP so net AP cost >= 1 (no infinite AP farm)
  const impulse = evaluateCustomAbility({
    name: 'Impuls',
    category: 'ally_buff',
    targetScope: 'self',
    element: 'none',
    modules: ['gain_ap'],
  });
  assert.ok(impulse.apCost >= 2, `gain_ap ability must cost >= 2 AP, got ${impulse.apCost}`);
});

test('sanitizeCustomAbility caps modules at 2 and strips hero-only modules for enemies', () => {
  const cleaned = sanitizeCustomAbility(
    {
      name: '  Dunkler Stoß  ',
      category: 'ally_buff',
      targetScope: 'ally',
      element: 'fire',
      modules: ['shieldwall', 'gain_ap', 'heal'],
    },
    { isEnemy: true }
  );
  assert.equal(cleaned.name, 'Dunkler Stoß');
  assert.equal(cleaned.element, 'none');
  assert.deepEqual(cleaned.modules, ['heal']);

  const capped = sanitizeCustomAbility({
    name: 'Überladen',
    category: 'ranged_attack',
    targetScope: 'single',
    powerTier: 'light',
    element: 'poison',
    modules: ['poison', 'burn', 'weaken', 'expose'],
  });
  assert.equal(capped.modules.length, 2);
});

test('custom ranged_attack on a melee hero ignores melee distance falloff', () => {
  const customBolt: CustomAbility = {
    name: 'Eisspeer',
    category: 'ranged_attack',
    targetScope: 'single',
    powerTier: 'light',
    element: 'ice',
    modules: [],
  };
  const s0 = createBattle(
    [
      hero('knight', 0, { attackRange: 'melee', atk: 20, critChance: 0, customAbility: customBolt }, 2),
      enemy('farFoe', 2, { def: 0, maxHp: 100 }, 2), // cross-grid distance = 2 + 2 + 2 = 6
    ],
    'hero',
    7
  );
  const s = startTurn(s0).state;
  const meleePreview = previewDamage(s, 'knight', 'farFoe', 1.0, 'melee')!;
  const rangedPreview = previewDamage(s, 'knight', 'farFoe', 1.1, 'ranged')!;
  assert.equal(meleePreview.distFactor, 0.25);
  assert.equal(rangedPreview.distFactor, 1);

  const r = applyAction(s, { actorId: 'knight', actionId: 'ability', targetId: 'farFoe' });
  const dmgEv = r.events.find(e => e.type === 'damage');
  assert.ok(dmgEv && dmgEv.type === 'damage');
  // 20 * 1.1 = 22 (+/- 10% variance) -> way above melee's ~5 damage!
  assert.ok(dmgEv.amount >= 19 && dmgEv.amount <= 25, `expected ~22 ranged dmg, got ${dmgEv.amount}`);
});

test('poison / burn DoTs tick at turn start, trigger dizzy at 0 HP, and expire after their duration', () => {
  const poisonShot: CustomAbility = {
    name: 'Giftpfeil',
    category: 'ranged_attack',
    targetScope: 'single',
    powerTier: 'light',
    element: 'poison',
    modules: ['poison'],
  };
  const s0 = createBattle(
    [
      hero('archer', 1, { atk: 10, critChance: 0, customAbility: poisonShot }),
      enemy('ogre', 1, { maxHp: 100, def: 10 }),
    ],
    'hero',
    42
  );
  let s = startTurn(s0).state;
  const castRes = applyAction(s, { actorId: 'archer', actionId: 'ability', targetId: 'ogre' });
  assert.ok(castRes.events.some(e => e.type === 'status_applied' && e.kind === 'poison'));
  const hpAfterHit = getCombatant(castRes.state, 'ogre')!.hp;
  assert.equal(getCombatant(castRes.state, 'ogre')!.statuses[0].turns, 3);

  // End hero turn -> starts enemy turn -> poison ticks for 8 % of 100 = 8 HP
  const eTurn1 = endTurn(castRes.state);
  assert.ok(eTurn1.events.some(e => e.type === 'status_tick' && e.kind === 'poison' && e.amount === 8));
  assert.equal(getCombatant(eTurn1.state, 'ogre')!.hp, hpAfterHit - 8);

  // Tick down across 3 enemy turns -> poison expires after enemy turn 3
  let cur = endTurn(eTurn1.state).state; // hero turn 2 (enemy turns 3 -> 2)
  assert.equal(getCombatant(cur, 'ogre')!.statuses[0].turns, 2);
  cur = endTurn(cur).state; // enemy turn 2 (tick 2)
  cur = endTurn(cur).state; // hero turn 3 (turns 2 -> 1)
  assert.equal(getCombatant(cur, 'ogre')!.statuses[0].turns, 1);
  cur = endTurn(cur).state; // enemy turn 3 (tick 3)
  cur = endTurn(cur).state; // hero turn 4 (turns 1 -> 0 -> expired!)
  assert.equal(getCombatant(cur, 'ogre')!.statuses.length, 0);

  // Poison tick dropping HP to 0 triggers dizzy (not instant defeated)
  let low = patch(castRes.state, 'ogre', { hp: 5 });
  const lethalTick = endTurn(low);
  assert.equal(getCombatant(lethalTick.state, 'ogre')!.status, 'dizzy');
  assert.ok(lethalTick.events.some(e => e.type === 'dizzy' && e.id === 'ogre'));
});

test('weaken, expose, empower_next, and gain_ap work accurately in combat', () => {
  const exposeDebuff: CustomAbility = {
    name: 'Rüstungsbruch',
    category: 'enemy_debuff',
    targetScope: 'single',
    element: 'none',
    modules: ['expose', 'weaken'],
  };
  const empowerBuf: CustomAbility = {
    name: 'Fokus-Impuls',
    category: 'ally_buff',
    targetScope: 'ally',
    element: 'none',
    modules: ['empower_next', 'gain_ap'],
  };
  const s0 = createBattle(
    [
      hero('tactician', 0, { customAbility: empowerBuf }),
      hero('breaker', 1, { atk: 20, critChance: 0, customAbility: exposeDebuff }),
      enemy('tankFoe', 1, { maxHp: 200, def: 40, atk: 20 }),
    ],
    'hero',
    10
  );
  let s = startTurn(s0).state;
  const basePrev = previewDamage(s, 'breaker', 'tankFoe', 1.0)!;

  // Apply expose + weaken to tankFoe (2 AP)
  s = applyAction(s, { actorId: 'breaker', actionId: 'ability', targetId: 'tankFoe' }).state;
  const exposedPrev = previewDamage(s, 'breaker', 'tankFoe', 1.0)!;
  assert.ok(exposedPrev.max > basePrev.max, 'expose should increase damage against target');

  // Apply empower_next + gain_ap on breaker (costs 4 AP? check exact AP: 1.0 + 1.0 + 1.5 = 3.5 -> 4 AP; let's grant AP first)
  s = { ...s, ap: AP_PER_TURN };
  const apCost = compileCustomAbility(empowerBuf).apCost;
  const empRes = applyAction(s, { actorId: 'tactician', actionId: 'ability', targetId: 'breaker' });
  assert.ok(empRes.events.some(e => e.type === 'ap_gain' && e.amount === 1));
  assert.equal(empRes.state.ap, AP_PER_TURN - apCost + 1);
  assert.ok(getCombatant(empRes.state, 'breaker')!.statuses.some(st => st.kind === 'empower_next'));

  const empoweredPrev = previewDamage(empRes.state, 'breaker', 'tankFoe', 1.0)!;
  assert.ok(empoweredPrev.max > exposedPrev.max, 'empower_next should stack on top of expose');

  // Normal hit consumes empower_next
  const hitRes = applyAction(empRes.state, { actorId: 'breaker', actionId: 'normal_hit', targetId: 'tankFoe' });
  assert.equal(getCombatant(hitRes.state, 'breaker')!.statuses.some(st => st.kind === 'empower_next'), false);
});

test('gain_ap on an AoE custom ability only grants +1 AP once per action', () => {
  const aoePulse: CustomAbility = {
    name: 'Taktik-Welle',
    category: 'enemy_debuff',
    targetScope: 'all',
    element: 'none',
    modules: ['expose', 'gain_ap'],
  };
  const s0 = createBattle(
    [hero('h1', 0, { customAbility: aoePulse }), enemy('e1', 0), enemy('e2', 1), enemy('e3', 2)],
    'hero',
    3
  );
  const s = startTurn(s0).state;
  const cost = compileCustomAbility(aoePulse).apCost;
  const r = applyAction(s, { actorId: 'h1', actionId: 'ability' });
  assert.equal(r.events.filter(e => e.type === 'ap_gain').length, 1);
  assert.equal(r.state.ap, AP_PER_TURN - cost + 1);
});

test('enemy AI uses modular debuffs on fresh heroes and skips re-applying when already afflicted', () => {
  const curse: CustomAbility = {
    name: 'Fluch',
    category: 'enemy_debuff',
    targetScope: 'single',
    element: 'shadow',
    modules: ['weaken'],
  };
  const s0 = createBattle(
    [hero('h1', 0), enemy('witch', 0, { customAbility: curse })],
    'enemy',
    5
  );
  let s = startTurn(s0).state;
  const d1 = decideEnemyAction(s, 'witch');
  assert.equal(d1.action?.actionId, 'ability');

  // Apply the curse -> h1 already has weaken; reset cooldown and verify AI attacks instead of wasting turn
  s = applyAction(d1.state, d1.action!).state;
  s = patch(s, 'witch', { abilityCooldown: 0, usedActions: [] });
  const d2 = decideEnemyAction(s, 'witch');
  assert.notEqual(d2.action?.actionId, 'ability', 'AI should not re-cast pure debuff on already afflicted target');
});

test('resolveAbility remains backward compatible with legacy abilityId presets', () => {
  const legacy = resolveAbility({ abilityId: 'whirl' });
  assert.equal(legacy?.id, 'whirl');
  assert.equal(legacy?.apCost, 3);
});
