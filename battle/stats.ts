// Resolves BattleStats of project characters & enemy templates to complete v2 ResolvedStats.
import { CRIT_BASE_CHANCE, DEFAULT_ENEMY_STATS, DEFAULT_HERO_STATS, DEFAULT_SPARK_STATS } from './config';
import { getHeroClassDef } from './classes';
import type { AttackRange, CustomAbility, HeroCombatClass } from '../types';
import type { ResolvedStats } from './types';

export interface BattleStatsLike {
  maxHp?: number;
  atk?: number;
  def?: number;
  ini?: number;
  combatClass?: HeroCombatClass;
  attackRange?: AttackRange;
  critChance?: number;
  maxKraft?: number;
  kraftResist?: number;
  abilityId?: string;
  customAbility?: CustomAbility;
}

const num = (v: unknown, fb: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fb);

export function resolveHeroStats(bs?: BattleStatsLike | null): ResolvedStats {
  const cls = getHeroClassDef(bs?.combatClass);
  const baseHp = cls?.baseStats.maxHp ?? DEFAULT_HERO_STATS.maxHp;
  const baseAtk = cls?.baseStats.atk ?? DEFAULT_HERO_STATS.atk;
  const baseDef = cls?.baseStats.def ?? DEFAULT_HERO_STATS.def;
  const baseIni = cls?.baseStats.ini ?? DEFAULT_HERO_STATS.ini;
  const attackRange: AttackRange = bs?.attackRange ?? cls?.attackRange ?? 'melee';
  const critChance = Math.max(0, Math.min(1, num(bs?.critChance, cls?.critChance ?? CRIT_BASE_CHANCE)));

  return {
    maxHp: Math.max(1, num(bs?.maxHp, baseHp)),
    atk: Math.max(0, num(bs?.atk, baseAtk)),
    def: Math.max(0, num(bs?.def, baseDef)),
    ini: Math.max(0, num(bs?.ini, baseIni)),
    attackRange,
    critChance,
    maxKraft: 0,
    kraftResist: 0,
    abilityId: bs?.abilityId !== undefined ? (bs.abilityId || undefined) : cls?.defaultAbilityId,
    customAbility: bs?.customAbility ? structuredClone(bs.customAbility) : undefined,
    combatClass: bs?.combatClass,
    strategist: !!cls?.strategist,
  };
}

export function resolveSparkStats(bs?: BattleStatsLike | null): ResolvedStats {
  return {
    maxHp: Math.max(1, num(bs?.maxHp, DEFAULT_SPARK_STATS.maxHp)),
    atk: 0,
    def: Math.max(0, num(bs?.def, DEFAULT_SPARK_STATS.def)),
    ini: Math.max(0, num(bs?.ini, DEFAULT_SPARK_STATS.ini)),
    attackRange: 'ranged',
    critChance: 0,
    maxKraft: Math.max(1, num(bs?.maxKraft, DEFAULT_SPARK_STATS.maxKraft)),
    kraftResist: 0,
  };
}

export function resolveEnemyStats(bs?: BattleStatsLike | null): ResolvedStats {
  return {
    maxHp: Math.max(1, num(bs?.maxHp, DEFAULT_ENEMY_STATS.maxHp)),
    atk: Math.max(0, num(bs?.atk, DEFAULT_ENEMY_STATS.atk)),
    def: Math.max(0, num(bs?.def, DEFAULT_ENEMY_STATS.def)),
    ini: Math.max(0, num(bs?.ini, DEFAULT_ENEMY_STATS.ini)),
    attackRange: bs?.attackRange ?? 'melee',
    critChance: Math.max(0, Math.min(1, num(bs?.critChance, DEFAULT_ENEMY_STATS.critChance))),
    maxKraft: Math.max(0, num(bs?.maxKraft, DEFAULT_ENEMY_STATS.maxKraft)),
    kraftResist: Math.max(0, Math.min(1, num(bs?.kraftResist, DEFAULT_ENEMY_STATS.kraftResist))),
    abilityId: bs?.abilityId || undefined,
    customAbility: bs?.customAbility ? structuredClone(bs.customAbility) : undefined,
  };
}
