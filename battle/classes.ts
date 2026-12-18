// Combat class definitions for heroes & enemy archetypes (Battle System v2).
// Classes define real mechanical properties (attackRange, base crit, strategist passive, default stats & ability)
// without restricting where the player places the character on the 3x3 formation grid.
import type { AttackRange, EnemyArchetype, HeroCombatClass } from '../types';

export interface HeroClassDef {
  id: HeroCombatClass;
  label: string;
  weaponHint: string;
  description: string;
  attackRange: AttackRange;
  allowRangeToggle?: boolean;
  critChance: number;
  strategist?: boolean;
  defaultAbilityId?: string;
  baseStats: {
    maxHp: number;
    atk: number;
    def: number;
    ini: number;
  };
}

export const HERO_CLASSES: HeroClassDef[] = [
  {
    id: 'tank',
    label: 'Tank',
    weaponHint: 'Schild & Schwert',
    description: 'Hohe LP & DEF, niedrige INI. Schützt Verbündete mit Schildwall; Blocken löst Spott aus.',
    attackRange: 'melee',
    critChance: 0.08,
    defaultAbilityId: 'shieldwall',
    baseStats: { maxHp: 135, atk: 15, def: 35, ini: 2 },
  },
  {
    id: 'fighter',
    label: 'Kämpfer',
    weaponHint: 'Zweihänder / Doppelwaffen',
    description: 'Hoher Nahkampfschaden an der Front, mittlere Defensive.',
    attackRange: 'melee',
    critChance: 0.12,
    defaultAbilityId: 'whirl',
    baseStats: { maxHp: 110, atk: 26, def: 18, ini: 4 },
  },
  {
    id: 'scout',
    label: 'Späher',
    weaponHint: 'Armbrust / Bogen oder Dolche',
    description: 'Fernkampf-Präzision (ignoriert Deckung), höchste INI, 15 % Crit. Nagelt Gegner fest (nur Standard-Angriff + 35 % Crit für nächsten Treffer).',
    attackRange: 'ranged',
    allowRangeToggle: true,
    critChance: 0.15,
    defaultAbilityId: 'pin_down',
    baseStats: { maxHp: 75, atk: 21, def: 10, ini: 7 },
  },
  {
    id: 'mage',
    label: 'Magier / Fernkämpfer',
    weaponHint: 'Stab / Bogen',
    description: 'Fernkampf ohne Distanzverlust über alle Kacheln, aber verwundbar im Nahbereich.',
    attackRange: 'ranged',
    critChance: 0.1,
    baseStats: { maxHp: 80, atk: 19, def: 12, ini: 4 },
  },
  {
    id: 'strategist',
    label: 'Stratege',
    weaponHint: 'Taktiker / Magie',
    description: 'Passiv: Nimmt bis zu 2 ungenutzte AP in die nächste Runde mit. Stärkt die Gruppe.',
    attackRange: 'ranged',
    critChance: 0.1,
    strategist: true,
    defaultAbilityId: 'warcry',
    baseStats: { maxHp: 90, atk: 16, def: 15, ini: 5 },
  },
];

export function getHeroClassDef(id?: HeroCombatClass | null): HeroClassDef | undefined {
  if (!id) return undefined;
  return HERO_CLASSES.find(c => c.id === id);
}

export interface EnemyArchetypeDef {
  id: EnemyArchetype;
  label: string;
  description: string;
  attackRange: AttackRange;
  critChance: number;
  defaultAbilityId?: string;
  /** Tier-1 baseline stats; scaled smoothly for tiers 1..5 */
  tier1: {
    maxHp: number;
    atk: number;
    def: number;
    ini: number;
    maxKraft: number;
    kraftResist: number;
  };
}

export const ENEMY_ARCHETYPES: EnemyArchetypeDef[] = [
  {
    id: 'scout',
    label: 'Späher',
    description: 'Hohe Initiative (großer Sichtradius -> Hinterhalt-Gefahr!), wenig LP.',
    attackRange: 'melee',
    critChance: 0.18,
    tier1: { maxHp: 60, atk: 15, def: 10, ini: 5, maxKraft: 75, kraftResist: 0 },
  },
  {
    id: 'brawler',
    label: 'Schläger',
    description: 'Klassischer Nahkämpfer an der Frontlinie.',
    attackRange: 'melee',
    critChance: 0.1,
    defaultAbilityId: 'whirl',
    tier1: { maxHp: 85, atk: 18, def: 14, ini: 3, maxKraft: 100, kraftResist: 0 },
  },
  {
    id: 'guard',
    label: 'Wächter',
    description: 'Zäher Front-Tank mit viel DEF und hoher Kraft.',
    attackRange: 'melee',
    critChance: 0.08,
    tier1: { maxHp: 115, atk: 14, def: 26, ini: 3, maxKraft: 130, kraftResist: 0.15 },
  },
  {
    id: 'ranged',
    label: 'Schütze / Magier',
    description: 'Fernkämpfer ohne Distanzverlust — gefährlich für hintere Reihen.',
    attackRange: 'ranged',
    critChance: 0.12,
    tier1: { maxHp: 70, atk: 17, def: 10, ini: 4, maxKraft: 90, kraftResist: 0.05 },
  },
  {
    id: 'elite',
    label: 'Elite',
    description: 'Starker Gegner mit Kraft-Resistenz und gefährlicher Spezialfähigkeit.',
    attackRange: 'melee',
    critChance: 0.14,
    defaultAbilityId: 'whirl',
    tier1: { maxHp: 140, atk: 21, def: 20, ini: 4, maxKraft: 165, kraftResist: 0.25 },
  },
  {
    id: 'boss',
    label: 'Boss',
    description: 'Dungeon-Boss mit hoher Kraft, starker Resistenz und wuchtigen Angriffen.',
    attackRange: 'melee',
    critChance: 0.15,
    defaultAbilityId: 'whirl',
    tier1: { maxHp: 220, atk: 24, def: 24, ini: 4, maxKraft: 240, kraftResist: 0.4 },
  },
];

export function getEnemyArchetypeDef(id?: EnemyArchetype | null): EnemyArchetypeDef | undefined {
  if (!id) return undefined;
  return ENEMY_ARCHETYPES.find(a => a.id === id);
}

/** Computes balanced enemy stats for a given archetype and tier (1..5). */
export function buildEnemyStatsForTier(archetype: EnemyArchetype, tier: number) {
  const def = getEnemyArchetypeDef(archetype) ?? ENEMY_ARCHETYPES[1];
  const clampedTier = Math.max(1, Math.min(5, Math.round(tier)));
  const step = clampedTier - 1;
  const hpMult = 1 + step * 0.22;
  const atkMult = 1 + step * 0.18;
  const defMult = 1 + step * 0.16;
  const kraftMult = 1 + step * 0.2;
  const iniBonus = Math.floor(step / 2); // +0, +0, +1, +1, +2 (keeps scout/tank spread clean)
  const resistBonus = Math.min(0.65, def.tier1.kraftResist + step * 0.04);

  return {
    maxHp: Math.round(def.tier1.maxHp * hpMult),
    atk: Math.round(def.tier1.atk * atkMult),
    def: Math.round(def.tier1.def * defMult),
    ini: def.tier1.ini + iniBonus,
    maxKraft: Math.round(def.tier1.maxKraft * kraftMult),
    kraftResist: Math.round(resistBonus * 100) / 100,
    attackRange: def.attackRange,
    critChance: def.critChance,
    abilityId: def.defaultAbilityId,
  };
}
