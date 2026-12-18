import { describe, it, expect } from 'vitest';
import { HERO_CLASSES, ENEMY_ARCHETYPES, buildEnemyStatsForTier } from '../battle/classes';
import { resolveHeroStats } from '../battle/stats';
import { detectEncounter, hasLineOfSight } from '../battle/detection';
import { buildBlockedEdges } from '../utils/dungeonPathfinding';

describe('combat classes & enemy archetype tier scaling', () => {
  it('resolves hero class mechanical defaults (range, crit, strategist, INI spread)', () => {
    const tank = resolveHeroStats({ combatClass: 'tank' });
    const scout = resolveHeroStats({ combatClass: 'scout' });
    const mage = resolveHeroStats({ combatClass: 'mage' });
    const strategist = resolveHeroStats({ combatClass: 'strategist' });

    expect(tank.attackRange).toBe('melee');
    expect(tank.ini).toBeLessThan(3); // Tank INI < standard enemy INI so tank cannot auto-win scouting
    expect(tank.abilityId).toBe('shieldwall');

    expect(scout.ini).toBeGreaterThanOrEqual(7);
    expect(scout.attackRange).toBe('ranged');
    expect(scout.critChance).toBe(0.15);
    expect(scout.abilityId).toBe('pin_down');

    expect(mage.attackRange).toBe('ranged');
    expect(strategist.strategist).toBe(true);
    expect(HERO_CLASSES.length).toBe(5);
    expect(ENEMY_ARCHETYPES.length).toBe(6);
  });

  it('scales enemy archetype stats smoothly across tiers 1..5', () => {
    const brawler1 = buildEnemyStatsForTier('brawler', 1);
    const brawler5 = buildEnemyStatsForTier('brawler', 5);
    const scout1 = buildEnemyStatsForTier('scout', 1);
    const boss3 = buildEnemyStatsForTier('boss', 3);

    expect(brawler1.ini).toBeGreaterThan(resolveHeroStats({ combatClass: 'tank' }).ini);
    expect(scout1.ini).toBeGreaterThan(brawler1.ini);
    expect(brawler5.maxHp).toBeGreaterThan(brawler1.maxHp);
    expect(brawler5.atk).toBeGreaterThan(brawler1.atk);
    expect(boss3.maxKraft).toBeGreaterThan(200);
    expect(boss3.kraftResist).toBeLessThanOrEqual(0.65);
  });
});

describe('wall-aware line of sight in battle detection', () => {
  it('blocks sight across a thin wall between two adjacent walkable dungeon rooms', () => {
    // Two walkable cells side by side: cell (0,0) and cell (1,0) -> cols -1..4, rows -1..1
    const walkableSet = new Set<string>();
    for (let c = -1; c <= 4; c++) {
      for (let r = -1; r <= 1; r++) {
        walkableSet.add(`${c},${r}`);
      }
    }
    const walkable = (c: number, r: number) => walkableSet.has(`${c},${r}`);

    // East wall on cell (0,0) -> rot 270 blocks col 1 <-> col 2 across rows -1..1
    const blocked = buildBlockedEdges(
      [{ type: 'wall', cellX: 0, cellZ: 0, rotationY: 270, sectionId: 'root' }],
      'root'
    );

    const heroTile = { col: 0, row: 0 };
    const enemyTile = { col: 2, row: 0 };

    // Without blockedEdges, both tiles are walkable -> sees through wall
    expect(hasLineOfSight(heroTile, enemyTile, walkable)).toBe(true);
    // With blockedEdges, wall cleanly blocks sight & prevents encounter
    expect(hasLineOfSight(heroTile, enemyTile, walkable, blocked)).toBe(false);
    expect(
      detectEncounter({
        leader: heroTile,
        leaderIni: 7,
        members: [heroTile],
        enemies: [{ id: 'e1', col: enemyTile.col, row: enemyTile.row, ini: 5 }],
        walkable,
        blockedEdges: blocked,
      })
    ).toBeNull();

    // Diagonal sight across the same wall is also blocked
    expect(hasLineOfSight({ col: 1, row: 0 }, { col: 2, row: 1 }, walkable, blocked)).toBe(false);
  });
});
