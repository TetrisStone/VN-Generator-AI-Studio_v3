// Ability library — abilities are data, not code (Battle System v2)

export type AbilityTarget = 'enemy' | 'all_enemies_front_row' | 'all_enemies' | 'ally' | 'ally_any_living' | 'self' | 'all_allies';

export type AbilityEffect =
  | { type: 'damage'; multiplier: number }
  | { type: 'heal'; percentMaxHp: number } // active allies only
  | { type: 'intercept_guard' } // active Shieldwall: intercepts next attack on chosen ally (block dmg to tank)
  | { type: 'kraft_drain'; amount: number }
  | { type: 'atk_buff'; percent: number }; // until end of turn

export interface AbilityDef {
  id: string;
  name: string;
  description: string;
  apCost: number;
  target: AbilityTarget;
  effects: AbilityEffect[];
  animation: string;
  enemyCooldown?: number;
}

export const ABILITIES: AbilityDef[] = [
  {
    id: 'whirl',
    name: 'Wirbelschlag',
    description: 'Trifft die gesamte vordere Gegnerreihe (Schaden ×1,2).',
    apCost: 3,
    target: 'all_enemies_front_row',
    effects: [{ type: 'damage', multiplier: 1.2 }],
    animation: 'cast',
  },
  {
    id: 'mend',
    name: 'Heilende Hand',
    description: 'Heilt einen aktiven Verbündeten um 35 % seiner max. LP.',
    apCost: 2,
    target: 'ally',
    effects: [{ type: 'heal', percentMaxHp: 35 }],
    animation: 'cast',
  },
  {
    id: 'shieldwall',
    name: 'Schildwall',
    description: 'Schützt einen gewählten Verbündeten vor dem nächsten Treffer (inkl. Finisher). Tank kassiert Block-Schaden; Abfangchance je nach Abstand.',
    apCost: 2,
    target: 'ally_any_living',
    effects: [{ type: 'intercept_guard' }],
    animation: 'block',
  },
  {
    id: 'exhaust',
    name: 'Zermürben',
    description: 'Schaden ×1,0 und 25 Kraft Abzug.',
    apCost: 2,
    target: 'enemy',
    effects: [{ type: 'damage', multiplier: 1.0 }, { type: 'kraft_drain', amount: 25 }],
    animation: 'cast',
  },
  {
    id: 'warcry',
    name: 'Kriegsruf',
    description: 'Alle Verbündeten erhalten +30 % ATK bis Zugende.',
    apCost: 2,
    target: 'all_allies',
    effects: [{ type: 'atk_buff', percent: 30 }],
    animation: 'cast',
  },
];

export function getAbility(id: string | undefined | null): AbilityDef | undefined {
  if (!id) return undefined;
  return ABILITIES.find(a => a.id === id);
}
