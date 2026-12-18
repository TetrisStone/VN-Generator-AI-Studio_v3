// Battle system v2 — all tuning constants live here.

export const AP_PER_TURN = 5;
export const STRATEGIST_MAX_CARRYOVER = 2;
export const MAX_AP_WITH_CARRYOVER = AP_PER_TURN + STRATEGIST_MAX_CARRYOVER;
/** Extra AP cost starting from a hero's 2nd combat action in the same turn (move is exempt). */
export const FATIGUE_AP_SURCHARGE = 1;

export const NORMAL_MULT = 1.0;
export const HEAVY_MULT = 2.0;
export const BLOCK_FACTOR = 0.5;
export const COVER_FACTOR = 0.75; // Symmetric body blocking (-25 % dmg, never blocks finishers)
export const DEF_CONSTANT = 50;
export const VARIANCE = 0.1;

/** Manhattan cross-grid melee distance falloff: 100 % at dist 0, -15 %/tile, floor 25 % */
export const MELEE_FALLOFF_PER_TILE = 0.15;
export const MELEE_MIN_FACTOR = 0.25;

/** Critical hits & hard-hit dizzy */
export const CRIT_BASE_CHANCE = 0.1;
export const CRIT_MULT = 1.5;
export const HARD_HIT_DIZZY_RATIO = 0.6;
/** Base total crit chance granted to the next damaging strike on a `crit_mark` (Festnageln) target */
export const PIN_DOWN_CRIT_CHANCE = 0.35;
/** Bad-luck protection: +15 % crit chance per missed Festnageln crit window in the same battle (capped at 80 %, resets on crit) */
export const PIN_DOWN_PITY_STEP = 0.15;
export const PIN_DOWN_CRIT_CAP = 0.8;
/** Target-weight multiplier for a blocking Tank with active Taunt (Wächter-Präsenz) */
export const TAUNT_TARGET_WEIGHT_MULT = 5;

/** Active Shieldwall intercept probability by Manhattan distance on own 3x3 grid (1..4) */
export const SHIELDWALL_CHANCE_BY_DIST: Record<number, number> = {
  1: 0.9,
  2: 0.75,
  3: 0.6,
  4: 0.45,
};

/** Spark 0-AP active actions (1 per player turn) & Spark 2-bar Kraft economy */
export const SPARK_DRAIN = 30;
export const SPARK_HEAL_COST = 20;
export const SPARK_DRAIN_COST = 15;
export const SPARK_POST_BATTLE_REVIVE_COST = 25;
/** Finisher recharge ratio (+30 % of max bar: Finish -> Heal/Revive bar, Execute -> Drain bar) */
export const SPARK_FINISHER_RECHARGE_RATIO = 0.3;
export const SPARK_FINISHER_RECHARGE = 30;
export const SPARK_HEAL_ACTIVE_MIN = 0.2;
export const SPARK_HEAL_ACTIVE_MAX = 0.3;
export const SPARK_HEAL_DIZZY_MIN = 35;
export const SPARK_HEAL_DIZZY_MAX = 60;
export const DIZZY_RECOVERY_TARGET = 100;
export const DIZZY_RECOVERY_HP = 0.35;

/** Wipe persistence: surviving enemies at 0 Kraft recover to a small minimum Kraft */
export const WIPE_MIN_KRAFT_RATIO = 0.15;
export const WIPE_MIN_KRAFT_FLAT = 15;

export const MAX_ENEMIES = 6;
export const ENEMY_GROUP_RADIUS = 4;

/** Default ability cooldown (in own turns) when an ability does not specify one */
export const DEFAULT_ABILITY_COOLDOWN = 3;
export const DEFAULT_ENEMY_COOLDOWN = DEFAULT_ABILITY_COOLDOWN;

/** Enemy AI positional targeting weights (row 0=front..2=back; lane relative to attacker) */
export const AI_ROW_WEIGHTS: readonly [number, number, number] = [0.55, 0.3, 0.15];
export const AI_LANE_WEIGHTS_EDGE: readonly [number, number, number] = [0.55, 0.3, 0.15];
export const AI_LANE_WEIGHTS_CENTER: readonly [number, number, number] = [0.25, 0.5, 0.25];
export const AI_LOW_HP_RATIO = 0.3;
export const AI_LOW_HP_BLOCK_CHANCE = 0.25;
export const AI_HEAVY_CHANCE = 0.35;

/** Breadcrumb trail length of the leader (defeat respawn) */
export const BREADCRUMB_LENGTH = 20;

export const ACTION_AP: Record<'normal_hit' | 'heavy_hit' | 'block' | 'move' | 'spark_heal' | 'spark_drain', number> = {
  normal_hit: 1,
  heavy_hit: 2,
  block: 1,
  move: 1,
  spark_heal: 0,
  spark_drain: 0,
};

/** Default stats — used whenever class / values are missing */
export const DEFAULT_HERO_STATS = { maxHp: 100, atk: 20, def: 18, ini: 4, critChance: CRIT_BASE_CHANCE } as const;
export const DEFAULT_SPARK_STATS = { maxHp: 80, atk: 0, def: 30, ini: 0, critChance: 0, maxKraft: 100 } as const;
export const DEFAULT_ENEMY_STATS = { maxHp: 85, atk: 17, def: 14, ini: 3, maxKraft: 100, kraftResist: 0, critChance: CRIT_BASE_CHANCE } as const;
