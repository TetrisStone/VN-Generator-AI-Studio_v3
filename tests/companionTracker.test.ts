import { describe, it, expect } from 'vitest';
import type { Character, SceneEffect } from '../types';
import {
  MAX_PARTY_SIZE,
  getPlayerFieldRole,
  isPassivePartyMember,
  getFieldPlayerCharacter,
  initCompanionState,
  sanitizePartyIds,
  applyCompanionSceneEffects,
  getRecruitedMenuCharacters,
  buildInitialDungeonParty,
  hasActiveFighter,
  movePartySlot,
  ensurePartyFormation,
  placeInFormation,
  deriveMarchingOrderFromFormation,
} from '../utils/companions';

function mkChar(overrides: Partial<Character> & { id: string; name: string }): Character {
  return {
    defaultDescription: '',
    rpgColor: '#ffffff',
    imageSrc: null,
    mapSpriteSrc: null,
    ...overrides,
  };
}

describe('player field role & passive detection', () => {
  it('resolves explicit playerFieldRole and falls back to passive for legacy isSpark players', () => {
    const nonePlayer = mkChar({ id: 'p1', name: 'Hero', isPlayer: true });
    const activePlayer = mkChar({ id: 'p2', name: 'Hero', isPlayer: true, playerFieldRole: 'active' });
    const passivePlayer = mkChar({ id: 'p3', name: 'Spark', isPlayer: true, playerFieldRole: 'passive' });
    const legacySparkPlayer = mkChar({ id: 'p4', name: 'Spark', isPlayer: true, isSpark: true });
    const npc = mkChar({ id: 'c1', name: 'Elara' });

    expect(getPlayerFieldRole(nonePlayer)).toBe('none');
    expect(getPlayerFieldRole(activePlayer)).toBe('active');
    expect(getPlayerFieldRole(passivePlayer)).toBe('passive');
    expect(getPlayerFieldRole(legacySparkPlayer)).toBe('passive');
    expect(getPlayerFieldRole(npc)).toBe('none');

    expect(isPassivePartyMember(activePlayer)).toBe(false);
    expect(isPassivePartyMember(passivePlayer)).toBe(true);
    expect(isPassivePartyMember(legacySparkPlayer)).toBe(true);
    expect(getFieldPlayerCharacter([nonePlayer, npc])).toBeNull();
    expect(getFieldPlayerCharacter([activePlayer, npc])?.id).toBe('p2');
  });
});

describe('companion tracker lifecycle', () => {
  const playerPassive = mkChar({ id: 'spark', name: 'Spark', isPlayer: true, playerFieldRole: 'passive' });
  const elara = mkChar({ id: 'elara', name: 'Elara', startsAsCompanion: true });
  const peripe = mkChar({ id: 'peripe', name: 'Peripè', startsAsCompanion: true });
  const kyra = mkChar({ id: 'kyra', name: 'Kyra', startsAsCompanion: false });
  const lunett = mkChar({ id: 'lunett', name: 'Lunett' });
  const allChars = [playerPassive, elara, peripe, kyra, lunett];

  it('initializes only startsAsCompanion characters and includes field player in default party', () => {
    const { companions, defaultPartyIds } = initCompanionState(allChars, 1000);
    expect(Object.keys(companions)).toEqual(['elara', 'peripe']);
    expect(companions.elara).toEqual({ status: 'available', joinedAt: 1000 });
    expect(companions.kyra).toBeUndefined();
    // Active companions placed ahead of passive player
    expect(defaultPartyIds).toEqual(['elara', 'peripe', 'spark']);
  });

  it('hides unrecruited characters completely from getRecruitedMenuCharacters', () => {
    const { companions } = initCompanionState(allChars, 1000);
    const menuChars = getRecruitedMenuCharacters(allChars, companions);
    expect(menuChars.map(c => c.id)).toEqual(['spark', 'elara', 'peripe']);
    expect(menuChars.some(c => c.id === 'kyra' || c.id === 'lunett')).toBe(false);
  });

  it('handles join, unavailable (with reason), available, and leave scene effects', () => {
    let state = initCompanionState(allChars, 1000);

    // Kyra joins -> recruited & auto-added to free slot in default party
    const joinEffects: SceneEffect[] = [{ type: 'companion', targetId: 'kyra', action: 'join' }];
    state = applyCompanionSceneEffects(state, joinEffects, allChars, 2000);
    expect(state.companions.kyra?.status).toBe('available');
    expect(state.defaultPartyIds).toEqual(['elara', 'peripe', 'spark', 'kyra']);

    // Elara becomes unavailable on a story mission -> stays in tracker with reason, removed from defaultPartyIds
    const unavailEffects: SceneEffect[] = [
      { type: 'companion', targetId: 'elara', action: 'unavailable', reason: 'Auf Mission im Norden' },
    ];
    state = applyCompanionSceneEffects(state, unavailEffects, allChars, 3000);
    expect(state.companions.elara?.status).toBe('unavailable');
    expect(state.companions.elara?.unavailableReason).toBe('Auf Mission im Norden');
    expect(state.defaultPartyIds).not.toContain('elara');
    // Still visible in Companion Menu (recruited, temporarily unavailable)
    expect(getRecruitedMenuCharacters(allChars, state.companions).map(c => c.id)).toContain('elara');

    // Elara returns -> available again, reason cleared
    const returnEffects: SceneEffect[] = [{ type: 'companion', targetId: 'elara', action: 'available' }];
    state = applyCompanionSceneEffects(state, returnEffects, allChars, 4000);
    expect(state.companions.elara?.status).toBe('available');
    expect(state.companions.elara?.unavailableReason).toBeUndefined();

    // Peripè leaves permanently -> removed from tracker and menu completely
    const leaveEffects: SceneEffect[] = [{ type: 'companion', targetId: 'peripe', action: 'leave' }];
    state = applyCompanionSceneEffects(state, leaveEffects, allChars, 5000);
    expect(state.companions.peripe).toBeUndefined();
    expect(state.defaultPartyIds).not.toContain('peripe');
    expect(getRecruitedMenuCharacters(allChars, state.companions).map(c => c.id)).not.toContain('peripe');
  });

  it('caps party size at MAX_PARTY_SIZE (4) and allows 4 companions when playerFieldRole is none', () => {
    const playerNone = mkChar({ id: 'p', name: 'Player', isPlayer: true, playerFieldRole: 'none' });
    const c1 = mkChar({ id: 'c1', name: 'C1', startsAsCompanion: true });
    const c2 = mkChar({ id: 'c2', name: 'C2', startsAsCompanion: true });
    const c3 = mkChar({ id: 'c3', name: 'C3', startsAsCompanion: true });
    const c4 = mkChar({ id: 'c4', name: 'C4', startsAsCompanion: true });
    const c5 = mkChar({ id: 'c5', name: 'C5', startsAsCompanion: true });
    const chars = [playerNone, c1, c2, c3, c4, c5];

    const state = initCompanionState(chars);
    expect(state.defaultPartyIds).toHaveLength(MAX_PARTY_SIZE);
    expect(state.defaultPartyIds).toEqual(['c1', 'c2', 'c3', 'c4']);
    expect(getRecruitedMenuCharacters(chars, state.companions).map(c => c.id)).not.toContain('p');
  });
});

describe('dungeon party builder, reordering & fighter check', () => {
  const playerPassive = mkChar({ id: 'spark', name: 'Spark', isPlayer: true, playerFieldRole: 'passive' });
  const elara = mkChar({ id: 'elara', name: 'Elara', startsAsCompanion: true });
  const peripe = mkChar({ id: 'peripe', name: 'Peripè', startsAsCompanion: true });
  const kyra = mkChar({ id: 'kyra', name: 'Kyra', startsAsCompanion: true });
  const lunett = mkChar({ id: 'lunett', name: 'Lunett', startsAsCompanion: true });
  const chars = [playerPassive, elara, peripe, kyra, lunett];

  it('locks field player and dungeon requiredCharacterIds while preserving default marching order', () => {
    const rpgState = {
      companions: {
        elara: { status: 'available' as const },
        peripe: { status: 'available' as const },
        kyra: { status: 'available' as const },
        lunett: { status: 'available' as const },
      },
      // Player customized order: peripe walks in Slot 0!
      defaultPartyIds: ['peripe', 'elara', 'kyra', 'spark'],
    };

    const { partyIds, lockedIds } = buildInitialDungeonParty(
      { requiredCharacterIds: ['lunett'] },
      chars,
      rpgState
    );

    expect(lockedIds.has('spark')).toBe(true);
    expect(lockedIds.has('lunett')).toBe(true);
    expect(partyIds).toHaveLength(4);
    expect(partyIds[0]).toBe('peripe'); // preserved Slot 0 leader
    expect(partyIds).toContain('spark');
    expect(partyIds).toContain('lunett');
    // Non-locked last companion ('kyra') was evicted to make room for required 'lunett'
    expect(partyIds).not.toContain('kyra');
  });

  it('supports free slot reordering and validates at least one active fighter', () => {
    const reordered = movePartySlot(['elara', 'peripe', 'spark'], 1, -1);
    expect(reordered).toEqual(['peripe', 'elara', 'spark']);

    expect(hasActiveFighter(['spark'], chars)).toBe(false);
    expect(hasActiveFighter(['spark', 'elara'], chars)).toBe(true);
    expect(sanitizePartyIds(['elara', 'elara', 'unknown'], chars, { elara: { status: 'available' } })).toEqual([
      'elara',
      'spark',
    ]);
  });

  it('uses only locked members in preferred order when allowPartySelection is false', () => {
    const rpgState = {
      companions: {
        elara: { status: 'available' as const },
        peripe: { status: 'available' as const },
        kyra: { status: 'available' as const },
        lunett: { status: 'available' as const },
      },
      defaultPartyIds: ['peripe', 'elara', 'kyra', 'spark'],
    };

    const { partyIds, lockedIds } = buildInitialDungeonParty(
      { requiredCharacterIds: ['elara'], allowPartySelection: false },
      chars,
      rpgState
    );

    expect(lockedIds.has('spark')).toBe(true);
    expect(lockedIds.has('elara')).toBe(true);
    // Should NOT pull in non-locked companions ('peripe', 'kyra') when selection is disabled
    expect(partyIds).toEqual(['elara', 'spark']);
  });
});

describe('3x3 battle formation grid & derived marching order', () => {
  const spark = mkChar({ id: 'spark', name: 'Spark', isPlayer: true, playerFieldRole: 'passive' });
  const elara = mkChar({ id: 'elara', name: 'Elara' });
  const peripe = mkChar({ id: 'peripe', name: 'Peripè' });
  const kyra = mkChar({ id: 'kyra', name: 'Kyra' });
  const chars = [spark, elara, peripe, kyra];

  it('assigns unique valid tiles by default (Spark in back center) and swaps on occupied clicks', () => {
    const partyIds = ['elara', 'peripe', 'spark'];
    const form = ensurePartyFormation(partyIds, chars);
    expect(form.spark).toEqual({ row: 2, lane: 1 });
    expect(form.elara).toEqual({ row: 0, lane: 1 });

    // Place peripe onto elara's tile -> they swap!
    const swapped = placeInFormation(form, partyIds, 'peripe', { row: 0, lane: 1 });
    expect(swapped.peripe).toEqual({ row: 0, lane: 1 });
    expect(swapped.elara).toEqual(form.peripe);
  });

  it('derives leader from Row 1 Center first, and exposes Left/Right tie-break when Center is empty', () => {
    const partyIds = ['elara', 'peripe', 'kyra', 'spark'];
    const formCenter = {
      elara: { row: 0, lane: 0 },
      peripe: { row: 0, lane: 1 }, // Row 1 Center -> Leader!
      kyra: { row: 1, lane: 1 },
      spark: { row: 2, lane: 1 },
    };
    const res1 = deriveMarchingOrderFromFormation(partyIds, formCenter);
    expect(res1.orderedIds[0]).toBe('peripe');
    expect(res1.tiedFrontIds).toEqual([]);

    // Front row has Left + Right occupied, Center empty -> tie-break picks chosen leader
    const formTie = {
      elara: { row: 0, lane: 0 },
      peripe: { row: 0, lane: 2 },
      kyra: { row: 1, lane: 1 },
      spark: { row: 2, lane: 1 },
    };
    const resDefault = deriveMarchingOrderFromFormation(partyIds, formTie);
    expect(resDefault.tiedFrontIds).toEqual(['elara', 'peripe']);
    expect(resDefault.orderedIds[0]).toBe('elara');

    const resChosen = deriveMarchingOrderFromFormation(partyIds, formTie, 'peripe');
    expect(resChosen.orderedIds[0]).toBe('peripe');
  });
});

