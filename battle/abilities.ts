// Ability library & Modular Ability Builder compiler (Battle System v2/v3).
// Kraft drain is strictly Spark-only and never part of regular abilities.
import type {
  AbilityElement,
  CustomAbility,
  CustomAbilityCategory,
  CustomAbilityModuleId,
  CustomAbilityPowerTier,
  CustomAbilityTargetScope,
} from '../types';
import type { StatusKind } from './types';
import { PIN_DOWN_CRIT_CHANCE } from './config';

export type AbilityTarget =
  | 'enemy'
  | 'all_enemies_front_row'
  | 'all_enemies'
  | 'ally'
  | 'ally_any_living'
  | 'self'
  | 'all_allies';

export type AbilityEffect =
  | { type: 'damage'; multiplier: number; element?: AbilityElement }
  | { type: 'heal'; percentMaxHp: number } // active allies only
  | { type: 'intercept_guard' } // active Shieldwall: intercepts next attack on chosen ally (block dmg to tank)
  | { type: 'atk_buff'; percent: number } // until end of turn
  | { type: 'status'; kind: StatusKind; turns: number; value: number }
  | { type: 'gain_ap'; amount: number }; // hero only

export interface AbilityDef {
  id: string;
  name: string;
  description: string;
  apCost: number;
  target: AbilityTarget;
  effects: AbilityEffect[];
  animation: string;
  /** Optional explicit attack/cast approach ('melee' applies melee distance falloff; 'ranged' has no falloff) */
  approach?: 'melee' | 'ranged';
  element?: AbilityElement;
  /** Optional explicit GLB clip name override from the Modular Ability Builder */
  animClip?: string;
  /** Ability cooldown in own turns (applies to heroes & enemies) */
  cooldown?: number;
  enemyCooldown?: number;
}

// ---------------------------------------------------------------------------
// Legacy / Default Presets (backward compatible fallback when customAbility is unset)
// ---------------------------------------------------------------------------
export const ABILITIES: AbilityDef[] = [
  {
    id: 'whirl',
    name: 'Wirbelschlag',
    description: 'Trifft die gesamte vordere Gegnerreihe (Schaden ×1,2 · 4 Rd. Abklingzeit).',
    apCost: 3,
    target: 'all_enemies_front_row',
    effects: [{ type: 'damage', multiplier: 1.2 }],
    animation: 'cast',
    approach: 'melee',
    cooldown: 4,
    enemyCooldown: 4,
  },
  {
    id: 'pin_down',
    name: 'Festnageln',
    description: 'Präziser Schuss (×1,0 Schaden, ignoriert Deckung als Späher): Ziel darf im nächsten Zug nur Standard-Angriff nutzen; nächster Treffer in derselben Runde hat 35 % Crit-Chance (3 Rd. Abklingzeit).',
    apCost: 3,
    target: 'enemy',
    effects: [
      { type: 'damage', multiplier: 1.0 },
      { type: 'status', kind: 'pinned', turns: 1, value: 1 },
      { type: 'status', kind: 'crit_mark', turns: 1, value: PIN_DOWN_CRIT_CHANCE },
    ],
    animation: 'cast',
    approach: 'ranged',
    cooldown: 3,
    enemyCooldown: 3,
  },
  {
    id: 'mend',
    name: 'Heilende Hand',
    description: 'Heilt einen aktiven Verbündeten um 35 % seiner max. LP (2 Rd. Abklingzeit).',
    apCost: 2,
    target: 'ally',
    effects: [{ type: 'heal', percentMaxHp: 35 }],
    animation: 'cast',
    approach: 'ranged',
    cooldown: 2,
    enemyCooldown: 2,
  },
  {
    id: 'shieldwall',
    name: 'Schildwall',
    description: 'Schützt einen gewählten Verbündeten vor dem nächsten Treffer (inkl. Finisher). Tank kassiert Block-Schaden; Abfangchance je nach Abstand (2 Rd. Abklingzeit).',
    apCost: 2,
    target: 'ally_any_living',
    effects: [{ type: 'intercept_guard' }],
    animation: 'block',
    approach: 'ranged',
    cooldown: 2,
    enemyCooldown: 2,
  },
  {
    id: 'warcry',
    name: 'Kriegsruf',
    description: 'Alle Verbündeten erhalten +30 % ATK bis Zugende (2 Rd. Abklingzeit).',
    apCost: 2,
    target: 'all_allies',
    effects: [{ type: 'atk_buff', percent: 30 }],
    animation: 'cast',
    approach: 'ranged',
    cooldown: 2,
    enemyCooldown: 2,
  },
];

export function getAbility(id: string | undefined | null): AbilityDef | undefined {
  if (!id) return undefined;
  return ABILITIES.find(a => a.id === id);
}

// ---------------------------------------------------------------------------
// Modular Ability Builder — Metadata, Sanitizer, Cost Formula & Compiler
// ---------------------------------------------------------------------------

export interface ElementMeta {
  id: AbilityElement;
  label: string;
  colorHex: number;
}

export const ABILITY_ELEMENTS: ReadonlyArray<ElementMeta> = [
  { id: 'none', label: 'Physisch / Neutral', colorHex: 0xc084fc },
  { id: 'fire', label: 'Feuer', colorHex: 0xf97316 },
  { id: 'ice', label: 'Eis', colorHex: 0x38bdf8 },
  { id: 'lightning', label: 'Blitz', colorHex: 0xfacc15 },
  { id: 'shadow', label: 'Schatten', colorHex: 0xa855f7 },
  { id: 'poison', label: 'Gift', colorHex: 0x22c55e },
];

export function elementColorHex(el?: AbilityElement): number {
  return ABILITY_ELEMENTS.find(e => e.id === el)?.colorHex ?? 0xc084fc;
}

export interface ModuleMeta {
  id: CustomAbilityModuleId;
  label: string;
  shortDesc: string;
  categories: ReadonlyArray<CustomAbilityCategory>;
  /** Optional restriction to specific target scopes */
  scopes?: ReadonlyArray<CustomAbilityTargetScope>;
  heroOnly?: boolean;
  apWeight: number;
  apWeightAllAllies?: number;
}

export const CUSTOM_ABILITY_MODULES: ReadonlyArray<ModuleMeta> = [
  {
    id: 'poison',
    label: 'Vergiftung',
    shortDesc: '8 % max. LP Schaden/Zug (3 Züge)',
    categories: ['melee_attack', 'ranged_attack', 'enemy_debuff'],
    apWeight: 1.0,
  },
  {
    id: 'burn',
    label: 'Verbrennung',
    shortDesc: '12 % max. LP Schaden/Zug (2 Züge)',
    categories: ['melee_attack', 'ranged_attack', 'enemy_debuff'],
    apWeight: 1.0,
  },
  {
    id: 'weaken',
    label: 'Schwächen',
    shortDesc: 'Ziel −20 % ATK (2 Züge)',
    categories: ['melee_attack', 'ranged_attack', 'enemy_debuff'],
    apWeight: 0.75,
  },
  {
    id: 'expose',
    label: 'Rüstungsbruch',
    shortDesc: 'Ziel −25 % DEF (2 Züge)',
    categories: ['melee_attack', 'ranged_attack', 'enemy_debuff'],
    apWeight: 0.75,
  },
  {
    id: 'heal',
    label: 'Heilung',
    shortDesc: '+30 % max. LP (Gruppe: +20 %)',
    categories: ['ally_buff'],
    apWeight: 1.0,
    apWeightAllAllies: 1.5,
  },
  {
    id: 'empower_next',
    label: 'Aufladen',
    shortDesc: 'Nächster Angriff +35 % Schaden',
    categories: ['ally_buff'],
    apWeight: 1.0,
    apWeightAllAllies: 1.5,
  },
  {
    id: 'atk_buff',
    label: 'Schlachtruf',
    shortDesc: '+25 % ATK bis Zugende',
    categories: ['ally_buff'],
    apWeight: 0.75,
    apWeightAllAllies: 1.0,
  },
  {
    id: 'shieldwall',
    label: 'Schildwall',
    shortDesc: 'Fängt nächsten Treffer auf Verbündeten ab',
    categories: ['ally_buff'],
    scopes: ['ally'],
    heroOnly: true,
    apWeight: 1.0,
  },
  {
    id: 'gain_ap',
    label: 'Taktik-Impuls (+1 AP)',
    shortDesc: 'Gibt sofort +1 Bonus-AP zurück',
    categories: ['melee_attack', 'ranged_attack', 'ally_buff', 'enemy_debuff'],
    heroOnly: true,
    apWeight: 1.5,
  },
];

export const MAX_CUSTOM_MODULES = 2;

const OFFENSIVE_SCOPES: ReadonlyArray<CustomAbilityTargetScope> = ['single', 'front_row', 'all'];
const BUFF_SCOPES: ReadonlyArray<CustomAbilityTargetScope> = ['self', 'ally', 'all_allies'];

export function validScopesForCategory(category: CustomAbilityCategory): ReadonlyArray<CustomAbilityTargetScope> {
  return category === 'ally_buff' ? BUFF_SCOPES : OFFENSIVE_SCOPES;
}

export function validModulesFor(
  category: CustomAbilityCategory,
  scope: CustomAbilityTargetScope,
  isEnemy = false
): ModuleMeta[] {
  return CUSTOM_ABILITY_MODULES.filter(m => {
    if (!m.categories.includes(category)) return false;
    if (m.scopes && !m.scopes.includes(scope)) return false;
    if (isEnemy && m.heroOnly) return false;
    return true;
  });
}

const DAMAGE_MULT_TABLE: Record<'single' | 'front_row' | 'all', Record<CustomAbilityPowerTier, number>> = {
  single: { light: 1.0, medium: 1.35, heavy: 1.7 },
  front_row: { light: 0.85, medium: 1.15, heavy: 1.4 },
  all: { light: 0.7, medium: 0.95, heavy: 1.15 },
};

const BASE_SCORE_TABLE: Record<CustomAbilityCategory, Partial<Record<CustomAbilityTargetScope, number>>> = {
  melee_attack: { single: 1.0, front_row: 2.0, all: 2.5 },
  ranged_attack: { single: 1.5, front_row: 2.5, all: 3.0 },
  ally_buff: { self: 0.5, ally: 1.0, all_allies: 1.5 },
  enemy_debuff: { single: 0.5, front_row: 1.25, all: 2.0 },
};

const POWER_SCORE_TABLE: Record<CustomAbilityPowerTier, number> = {
  light: 0,
  medium: 0.5,
  heavy: 1.0,
};

/** Normalizes a CustomAbility so category, targetScope, element, and modules are always mutually valid. */
export function sanitizeCustomAbility(raw: CustomAbility, opts?: { isEnemy?: boolean }): CustomAbility {
  const isEnemy = !!opts?.isEnemy;
  const category: CustomAbilityCategory = raw.category;
  const allowedScopes = validScopesForCategory(category);
  const targetScope: CustomAbilityTargetScope = allowedScopes.includes(raw.targetScope)
    ? raw.targetScope
    : allowedScopes[0];
  const isAttack = category === 'melee_attack' || category === 'ranged_attack';
  const powerTier: CustomAbilityPowerTier | undefined = isAttack ? (raw.powerTier ?? 'medium') : undefined;
  const element: AbilityElement = category === 'ally_buff' ? 'none' : (raw.element ?? 'none');

  const allowedModIds = new Set(validModulesFor(category, targetScope, isEnemy).map(m => m.id));
  const modules: CustomAbilityModuleId[] = [];
  for (const mod of raw.modules ?? []) {
    if (allowedModIds.has(mod) && !modules.includes(mod) && modules.length < MAX_CUSTOM_MODULES) {
      modules.push(mod);
    }
  }
  // Pure buff/debuff needs at least one active module to have an effect
  if (!isAttack && modules.length === 0) {
    const fallback = validModulesFor(category, targetScope, isEnemy)[0]?.id;
    if (fallback) modules.push(fallback);
  }

  return {
    name: (raw.name ?? '').trim() || 'Spezialfähigkeit',
    category,
    targetScope,
    powerTier,
    element,
    modules,
    animClip: raw.animClip?.trim() || undefined,
  };
}

export interface EvaluatedCustomAbility {
  sanitized: CustomAbility;
  apCost: number;
  enemyCooldown: number;
  damageMultiplier: number | null;
  target: AbilityTarget;
  approach: 'melee' | 'ranged';
  effects: AbilityEffect[];
  description: string;
}

function mapScopeToTarget(ab: CustomAbility): AbilityTarget {
  if (ab.category === 'ally_buff') {
    if (ab.targetScope === 'self') return 'self';
    if (ab.targetScope === 'all_allies') return 'all_allies';
    return ab.modules.includes('shieldwall') ? 'ally_any_living' : 'ally';
  }
  if (ab.targetScope === 'front_row') return 'all_enemies_front_row';
  if (ab.targetScope === 'all') return 'all_enemies';
  return 'enemy';
}

/**
 * Deterministic, predictable cost & effect calculator for the Modular Ability Builder.
 * Always yields AP in [1, 5] (min 2 if `gain_ap` is included so net cost is always >= 1 AP).
 */
export function evaluateCustomAbility(raw: CustomAbility, opts?: { isEnemy?: boolean }): EvaluatedCustomAbility {
  const ab = sanitizeCustomAbility(raw, opts);
  const isAttack = ab.category === 'melee_attack' || ab.category === 'ranged_attack';
  const approach: 'melee' | 'ranged' = ab.category === 'melee_attack' ? 'melee' : 'ranged';
  const target = mapScopeToTarget(ab);

  let score = BASE_SCORE_TABLE[ab.category][ab.targetScope] ?? 1.0;
  let damageMultiplier: number | null = null;
  const effects: AbilityEffect[] = [];
  const descParts: string[] = [];

  if (isAttack) {
    const scopeKey = ab.targetScope === 'front_row' || ab.targetScope === 'all' ? ab.targetScope : 'single';
    const tier = ab.powerTier ?? 'medium';
    const baseMult = DAMAGE_MULT_TABLE[scopeKey][tier];
    const hasElement = ab.element && ab.element !== 'none';
    damageMultiplier = Math.round((baseMult + (hasElement ? 0.1 : 0)) * 100) / 100;
    score += POWER_SCORE_TABLE[tier] + (hasElement ? 0.5 : 0);
    effects.push({ type: 'damage', multiplier: damageMultiplier, element: ab.element });

    const scopeLabel =
      scopeKey === 'all' ? 'alle Gegner' : scopeKey === 'front_row' ? 'vordere Reihe' : '1 Gegner';
    const elLabel = hasElement ? ` (${ABILITY_ELEMENTS.find(e => e.id === ab.element)?.label})` : '';
    descParts.push(
      `${approach === 'melee' ? 'Nahkampf' : 'Fernkampf'} auf ${scopeLabel}: ×${damageMultiplier.toFixed(2).replace('.', ',')} Schaden${elLabel}`
    );
  } else if (ab.category === 'enemy_debuff') {
    const scopeLabel =
      ab.targetScope === 'all' ? 'Alle Gegner' : ab.targetScope === 'front_row' ? 'Vordere Reihe' : '1 Gegner';
    descParts.push(`Debuff (${scopeLabel})`);
  } else {
    const scopeLabel =
      ab.targetScope === 'all_allies' ? 'Alle Verbündeten' : ab.targetScope === 'self' ? 'Selbst' : '1 Verbündeter';
    descParts.push(`Buff (${scopeLabel})`);
  }

  for (const modId of ab.modules) {
    const meta = CUSTOM_ABILITY_MODULES.find(m => m.id === modId);
    if (!meta) continue;
    score += ab.targetScope === 'all_allies' && meta.apWeightAllAllies !== undefined
      ? meta.apWeightAllAllies
      : meta.apWeight;

    switch (modId) {
      case 'poison':
        effects.push({ type: 'status', kind: 'poison', turns: 3, value: 0.08 });
        descParts.push('Gift (8 % LP/Zug, 3 Züge)');
        break;
      case 'burn':
        effects.push({ type: 'status', kind: 'burn', turns: 2, value: 0.12 });
        descParts.push('Brand (12 % LP/Zug, 2 Züge)');
        break;
      case 'weaken':
        effects.push({ type: 'status', kind: 'weaken', turns: 2, value: 0.2 });
        descParts.push('−20 % ATK (2 Züge)');
        break;
      case 'expose':
        effects.push({ type: 'status', kind: 'expose', turns: 2, value: 0.25 });
        descParts.push('−25 % DEF (2 Züge)');
        break;
      case 'heal': {
        const pct = ab.targetScope === 'all_allies' ? 20 : 30;
        effects.push({ type: 'heal', percentMaxHp: pct });
        descParts.push(`Heilt +${pct} % max. LP`);
        break;
      }
      case 'empower_next':
        effects.push({ type: 'status', kind: 'empower_next', turns: 2, value: 0.35 });
        descParts.push('Nächster Angriff +35 % Schaden');
        break;
      case 'atk_buff':
        effects.push({ type: 'atk_buff', percent: 25 });
        descParts.push('+25 % ATK bis Zugende');
        break;
      case 'shieldwall':
        effects.push({ type: 'intercept_guard' });
        descParts.push('Fängt nächsten Treffer ab');
        break;
      case 'gain_ap':
        effects.push({ type: 'gain_ap', amount: 1 });
        descParts.push('+1 Bonus-AP');
        break;
    }
  }

  const minAp = ab.modules.includes('gain_ap') ? 2 : 1;
  const apCost = Math.max(minAp, Math.min(5, Math.round(score)));
  const enemyCooldown = apCost <= 2 ? 2 : apCost === 3 ? 3 : 4;

  return {
    sanitized: ab,
    apCost,
    enemyCooldown,
    damageMultiplier,
    target,
    approach,
    effects,
    description: descParts.join(' · '),
  };
}

export function compileCustomAbility(raw: CustomAbility, opts?: { isEnemy?: boolean }): AbilityDef {
  const ev = evaluateCustomAbility(raw, opts);
  const anim = ev.sanitized.modules.includes('shieldwall') ? 'block' : 'cast';
  return {
    id: 'custom',
    name: ev.sanitized.name,
    description: ev.description,
    apCost: ev.apCost,
    target: ev.target,
    effects: ev.effects,
    animation: anim,
    approach: ev.approach,
    element: ev.sanitized.element,
    animClip: ev.sanitized.animClip,
    cooldown: ev.enemyCooldown,
    enemyCooldown: ev.enemyCooldown,
  };
}

/**
 * Resolves a combatant's active ability: prefers modular `customAbility`,
 * falling back to legacy preset `abilityId` for full backward compatibility.
 */
export function resolveAbility(
  stats: { abilityId?: string; customAbility?: CustomAbility } | undefined | null,
  opts?: { isEnemy?: boolean }
): AbilityDef | undefined {
  if (!stats) return undefined;
  if (stats.customAbility) {
    return compileCustomAbility(stats.customAbility, opts);
  }
  return getAbility(stats.abilityId);
}

/** Ready-made starting templates for the Modular Ability Builder UI (fully editable). */
export const CUSTOM_ABILITY_TEMPLATES: ReadonlyArray<{ label: string; heroOnly?: boolean; ability: CustomAbility }> = [
  {
    label: 'Wirbelschlag',
    ability: { name: 'Wirbelschlag', category: 'melee_attack', targetScope: 'front_row', powerTier: 'medium', element: 'none', modules: [] },
  },
  {
    label: 'Giftpfeil',
    ability: { name: 'Giftpfeil', category: 'ranged_attack', targetScope: 'single', powerTier: 'light', element: 'poison', modules: ['poison'] },
  },
  {
    label: 'Feuerball',
    ability: { name: 'Feuerball', category: 'ranged_attack', targetScope: 'front_row', powerTier: 'medium', element: 'fire', modules: ['burn'] },
  },
  {
    label: 'Eissplitter',
    ability: { name: 'Eissplitter', category: 'ranged_attack', targetScope: 'single', powerTier: 'medium', element: 'ice', modules: ['weaken'] },
  },
  {
    label: 'Rüstungsbrecher',
    ability: { name: 'Rüstungsbrecher', category: 'melee_attack', targetScope: 'single', powerTier: 'medium', element: 'none', modules: ['expose'] },
  },
  {
    label: 'Heilende Hand',
    ability: { name: 'Heilende Hand', category: 'ally_buff', targetScope: 'ally', element: 'none', modules: ['heal'] },
  },
  {
    label: 'Schildwall',
    heroOnly: true,
    ability: { name: 'Schildwall', category: 'ally_buff', targetScope: 'ally', element: 'none', modules: ['shieldwall'] },
  },
  {
    label: 'Kriegsruf',
    ability: { name: 'Kriegsruf', category: 'ally_buff', targetScope: 'all_allies', element: 'none', modules: ['atk_buff'] },
  },
  {
    label: 'Fokus-Impuls',
    heroOnly: true,
    ability: { name: 'Fokus-Impuls', category: 'ally_buff', targetScope: 'ally', element: 'none', modules: ['empower_next', 'gain_ap'] },
  },
];
