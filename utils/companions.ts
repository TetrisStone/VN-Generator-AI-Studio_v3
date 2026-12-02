import type {
  Character,
  CompanionStateEntry,
  DungeonProject,
  FormationSlotPos,
  PlayerFieldRole,
  RPGState,
  SceneEffect,
} from '../types';

export const MAX_PARTY_SIZE = 4;

/**
 * Resolves the player character's role in 3D dungeons & combat:
 * - 'none': player does not appear on the dungeon field (all 4 slots for companions)
 * - 'active': player fights actively in the party (takes 1 of 4 slots)
 * - 'passive': player accompanies passively using Spark mechanics (takes 1 of 4 slots)
 * Legacy compatibility: if a player character has `isSpark: true` and no explicit
 * `playerFieldRole`, it defaults to 'passive'.
 */
export function getPlayerFieldRole(char?: Pick<Character, 'isPlayer' | 'playerFieldRole' | 'isSpark'> | null): PlayerFieldRole {
  if (!char || !char.isPlayer) return 'none';
  if (char.playerFieldRole) return char.playerFieldRole;
  return char.isSpark ? 'passive' : 'none';
}

/** Whether a character acts as a passive Spark-style support figure in combat */
export function isPassivePartyMember(char: Pick<Character, 'isPlayer' | 'playerFieldRole' | 'isSpark'>): boolean {
  if (char.isPlayer) {
    return getPlayerFieldRole(char) === 'passive';
  }
  return !!char.isSpark;
}

/** Returns the project's player character if it occupies a field party slot ('active' | 'passive') */
export function getFieldPlayerCharacter(characters: ReadonlyArray<Character>): Character | null {
  const player = characters.find(c => c.isPlayer);
  if (!player) return null;
  return getPlayerFieldRole(player) === 'none' ? null : player;
}

/**
 * Initializes companion availability and default party for a New Game.
 * - Includes all non-player characters marked `startsAsCompanion: true` as 'available'.
 * - Fills up to 4 slots in `defaultPartyIds` (active companions first + field player if configured).
 */
export function initCompanionState(
  characters: ReadonlyArray<Character>,
  now: number = Date.now()
): { companions: Record<string, CompanionStateEntry>; defaultPartyIds: string[] } {
  const companions: Record<string, CompanionStateEntry> = {};
  const startingCompanionIds: string[] = [];

  for (const c of characters) {
    if (c.isPlayer) continue;
    if (c.startsAsCompanion) {
      companions[c.id] = { status: 'available', joinedAt: now };
      startingCompanionIds.push(c.id);
    }
  }

  const fieldPlayer = getFieldPlayerCharacter(characters);
  const defaultPartyIds: string[] = [];

  // Put active fighters ahead of passive field players in the initial default marching order
  if (fieldPlayer && getPlayerFieldRole(fieldPlayer) === 'active') {
    defaultPartyIds.push(fieldPlayer.id);
  }
  for (const cid of startingCompanionIds) {
    if (defaultPartyIds.length >= MAX_PARTY_SIZE) break;
    if (!defaultPartyIds.includes(cid)) defaultPartyIds.push(cid);
  }
  if (fieldPlayer && getPlayerFieldRole(fieldPlayer) === 'passive' && !defaultPartyIds.includes(fieldPlayer.id)) {
    if (defaultPartyIds.length >= MAX_PARTY_SIZE) {
      defaultPartyIds.pop();
    }
    defaultPartyIds.push(fieldPlayer.id);
  }

  return { companions, defaultPartyIds };
}

/**
 * Sanitizes a party list so it only contains valid, available members (max 4, unique),
 * and ensures an active/passive field player is always included.
 */
export function sanitizePartyIds(
  partyIds: ReadonlyArray<string> | undefined,
  characters: ReadonlyArray<Character>,
  companions: Record<string, CompanionStateEntry> | undefined,
  extraAllowedIds?: ReadonlySet<string>
): string[] {
  const charMap = new Map(characters.map(c => [c.id, c]));
  const fieldPlayer = getFieldPlayerCharacter(characters);
  const result: string[] = [];

  for (const id of partyIds ?? []) {
    if (result.length >= MAX_PARTY_SIZE) break;
    if (result.includes(id)) continue;
    const c = charMap.get(id);
    if (!c) continue;
    if (c.isPlayer) {
      if (getPlayerFieldRole(c) !== 'none') result.push(id);
      continue;
    }
    const status = companions?.[id]?.status;
    if (status === 'available' || extraAllowedIds?.has(id)) {
      result.push(id);
    }
  }

  if (fieldPlayer && !result.includes(fieldPlayer.id)) {
    if (result.length >= MAX_PARTY_SIZE) {
      result.pop();
    }
    result.push(fieldPlayer.id);
  }

  return result;
}

/**
 * Applies all `type === 'companion'` SceneEffects on scene completion.
 * Returns updated `companions` map and cleaned `defaultPartyIds`.
 */
export function applyCompanionSceneEffects(
  rpgState: Pick<RPGState, 'companions' | 'defaultPartyIds'>,
  effects: ReadonlyArray<SceneEffect> | undefined,
  characters: ReadonlyArray<Character>,
  now: number = Date.now()
): { companions: Record<string, CompanionStateEntry>; defaultPartyIds: string[] } {
  const companions: Record<string, CompanionStateEntry> = { ...(rpgState.companions || {}) };
  let party = [...(rpgState.defaultPartyIds || [])];
  const charMap = new Map(characters.map(c => [c.id, c]));

  for (const eff of effects ?? []) {
    if (eff.type !== 'companion') continue;
    const target = charMap.get(eff.targetId);
    if (!target || target.isPlayer) continue;

    if (eff.action === 'join') {
      const existing = companions[eff.targetId];
      companions[eff.targetId] = {
        status: 'available',
        joinedAt: existing?.joinedAt ?? now,
      };
      if (!party.includes(eff.targetId) && party.length < MAX_PARTY_SIZE) {
        party.push(eff.targetId);
      }
    } else if (eff.action === 'available') {
      const existing = companions[eff.targetId];
      companions[eff.targetId] = {
        status: 'available',
        joinedAt: existing?.joinedAt ?? now,
      };
    } else if (eff.action === 'unavailable') {
      const existing = companions[eff.targetId];
      companions[eff.targetId] = {
        status: 'unavailable',
        unavailableReason: eff.reason?.trim() || existing?.unavailableReason,
        joinedAt: existing?.joinedAt ?? now,
      };
      party = party.filter(id => id !== eff.targetId);
    } else if (eff.action === 'leave') {
      delete companions[eff.targetId];
      party = party.filter(id => id !== eff.targetId);
    }
  }

  return {
    companions,
    defaultPartyIds: sanitizePartyIds(party, characters, companions),
  };
}

/**
 * Returns ONLY characters visible in the Map Companion Menu:
 * - Field player character (if playerFieldRole !== 'none')
 * - Recruited companions (status 'available' or 'unavailable')
 * Unrecruited characters are strictly excluded.
 */
export function getRecruitedMenuCharacters(
  characters: ReadonlyArray<Character>,
  companions: Record<string, CompanionStateEntry> | undefined
): Character[] {
  const fieldPlayer = getFieldPlayerCharacter(characters);
  const recruited = characters.filter(c => !c.isPlayer && !!companions?.[c.id]);
  return fieldPlayer ? [fieldPlayer, ...recruited] : recruited;
}

/**
 * Computes the pre-populated party and locked slots when opening a dungeon:
 * - Locked: field player (if active/passive) + dungeon.requiredCharacterIds (existing chars)
 * - Preserves relative order from defaultPartyIds, fills remaining free slots up to 4.
 */
export function buildInitialDungeonParty(
  dungeon: Pick<DungeonProject, 'requiredCharacterIds' | 'allowPartySelection'>,
  characters: ReadonlyArray<Character>,
  rpgState: Pick<RPGState, 'companions' | 'defaultPartyIds'>
): { partyIds: string[]; lockedIds: Set<string> } {
  const charMap = new Map(characters.map(c => [c.id, c]));
  const fieldPlayer = getFieldPlayerCharacter(characters);
  const lockedIds = new Set<string>();

  if (fieldPlayer) {
    lockedIds.add(fieldPlayer.id);
  }
  for (const reqId of dungeon.requiredCharacterIds ?? []) {
    const c = charMap.get(reqId);
    if (!c) continue;
    if (c.isPlayer && getPlayerFieldRole(c) === 'none') continue;
    if (lockedIds.size < MAX_PARTY_SIZE) {
      lockedIds.add(reqId);
    }
  }

  // Fixed-party dungeon (allowPartySelection === false): if the locked set already contains
  // an active fighter, use ONLY the locked members (ordered by defaultPartyIds preference).
  if (dungeon.allowPartySelection === false && lockedIds.size > 0 && hasActiveFighter([...lockedIds], characters)) {
    const orderedLocked: string[] = [];
    for (const id of rpgState.defaultPartyIds ?? []) {
      if (lockedIds.has(id) && !orderedLocked.includes(id)) {
        orderedLocked.push(id);
      }
    }
    for (const lid of lockedIds) {
      if (!orderedLocked.includes(lid)) {
        orderedLocked.push(lid);
      }
    }
    return { partyIds: orderedLocked.slice(0, MAX_PARTY_SIZE), lockedIds };
  }

  // Start from the player's default party order, keeping members that are allowed
  const baseParty = sanitizePartyIds(rpgState.defaultPartyIds, characters, rpgState.companions, lockedIds);

  // Ensure every locked member is present
  const finalParty = [...baseParty];
  for (const lid of lockedIds) {
    if (!finalParty.includes(lid)) {
      if (finalParty.length >= MAX_PARTY_SIZE) {
        // Evict the last non-locked member
        const evictIdx = [...finalParty].reverse().findIndex(id => !lockedIds.has(id));
        if (evictIdx !== -1) {
          finalParty.splice(finalParty.length - 1 - evictIdx, 1);
        } else {
          continue;
        }
      }
      finalParty.push(lid);
    }
  }

  return { partyIds: finalParty.slice(0, MAX_PARTY_SIZE), lockedIds };
}

/** True when the party has at least one active combatant (non-passive) */
export function hasActiveFighter(
  partyIds: ReadonlyArray<string>,
  characters: ReadonlyArray<Character>
): boolean {
  const charMap = new Map(characters.map(c => [c.id, c]));
  return partyIds.some(id => {
    const c = charMap.get(id);
    return !!c && !isPassivePartyMember(c);
  });
}

/** Moves an entry in an ordered party array up/down (slot 0 = 3D dungeon leader) */
export function movePartySlot(partyIds: ReadonlyArray<string>, index: number, delta: -1 | 1): string[] {
  const target = index + delta;
  if (index < 0 || index >= partyIds.length || target < 0 || target >= partyIds.length) {
    return [...partyIds];
  }
  const next = [...partyIds];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

// ---------------------------------------------------------------------------
// 3x3 Battle Formation Grid & Derived Marching Order
// ---------------------------------------------------------------------------

const ACTIVE_DEFAULT_TILES: ReadonlyArray<FormationSlotPos> = [
  { row: 0, lane: 1 }, // Reihe 1 Mitte (Vorhut)
  { row: 0, lane: 0 }, // Reihe 1 Links
  { row: 1, lane: 2 }, // Reihe 2 Rechts
  { row: 1, lane: 1 }, // Reihe 2 Mitte
  { row: 0, lane: 2 }, // Reihe 1 Rechts
  { row: 1, lane: 0 }, // Reihe 2 Links
  { row: 2, lane: 1 }, // Reihe 3 Mitte
  { row: 2, lane: 0 }, // Reihe 3 Links
  { row: 2, lane: 2 }, // Reihe 3 Rechts
];

const PASSIVE_DEFAULT_TILES: ReadonlyArray<FormationSlotPos> = [
  { row: 2, lane: 1 }, // Reihe 3 Mitte (sicher ganz hinten)
  { row: 2, lane: 0 },
  { row: 2, lane: 2 },
  { row: 1, lane: 1 },
  { row: 1, lane: 0 },
  { row: 1, lane: 2 },
  { row: 0, lane: 1 },
  { row: 0, lane: 0 },
  { row: 0, lane: 2 },
];

const posKey = (p: FormationSlotPos) => `${p.row}:${p.lane}`;
const isValidPos = (p?: FormationSlotPos | null): p is FormationSlotPos =>
  !!p && Number.isInteger(p.row) && Number.isInteger(p.lane) && p.row >= 0 && p.row <= 2 && p.lane >= 0 && p.lane <= 2;

/**
 * Ensures every member of `partyIds` occupies a unique valid tile on the 3x3 formation grid.
 * Preserves existing saved coordinates and places newcomers on sensible defaults (Spark in row 3).
 */
export function ensurePartyFormation(
  partyIds: ReadonlyArray<string>,
  characters: ReadonlyArray<Character>,
  currentFormation?: Record<string, FormationSlotPos>
): Record<string, FormationSlotPos> {
  const charMap = new Map(characters.map(c => [c.id, c]));
  const result: Record<string, FormationSlotPos> = {};
  const used = new Set<string>();

  for (const id of partyIds) {
    const existing = currentFormation?.[id];
    if (isValidPos(existing) && !used.has(posKey(existing))) {
      result[id] = { row: existing.row, lane: existing.lane };
      used.add(posKey(existing));
    }
  }

  for (const id of partyIds) {
    if (result[id]) continue;
    const c = charMap.get(id);
    const passive = c ? isPassivePartyMember(c) : false;
    const prefs = passive ? PASSIVE_DEFAULT_TILES : ACTIVE_DEFAULT_TILES;
    const free = prefs.find(p => !used.has(posKey(p))) ?? { row: 0, lane: 0 };
    result[id] = { row: free.row, lane: free.lane };
    used.add(posKey(free));
  }

  return result;
}

/**
 * Moves `charId` to `targetPos` on the 3x3 formation grid.
 * If another party member already stands on `targetPos`, both swap tiles.
 */
export function placeInFormation(
  formation: Record<string, FormationSlotPos>,
  partyIds: ReadonlyArray<string>,
  charId: string,
  targetPos: FormationSlotPos
): Record<string, FormationSlotPos> {
  if (!isValidPos(targetPos) || !partyIds.includes(charId)) return { ...formation };
  const next: Record<string, FormationSlotPos> = { ...formation };
  const prevPos = next[charId];
  const occupantId = partyIds.find(
    id => id !== charId && next[id]?.row === targetPos.row && next[id]?.lane === targetPos.lane
  );
  next[charId] = { row: targetPos.row, lane: targetPos.lane };
  if (occupantId && prevPos) {
    next[occupantId] = { row: prevPos.row, lane: prevPos.lane };
  }
  return next;
}

/**
 * Derives the 3D dungeon marching order (Slot 0 = scouting leader) directly from the 3x3 formation:
 * 1) Smallest row first (Row 1 front -> Row 2 mid -> Row 3 back)
 * 2) Center lane (lane 1) ahead of side lanes (lane 0 / 2)
 * 3) If two characters share the same row on Left & Right, `leaderTieBreak` breaks the tie.
 * Also reports `tiedFrontIds` when the frontmost row has both Left & Right occupied (and Center empty).
 */
export function deriveMarchingOrderFromFormation(
  partyIds: ReadonlyArray<string>,
  formation: Record<string, FormationSlotPos>,
  leaderTieBreak?: string | null
): { orderedIds: string[]; tiedFrontIds: string[] } {
  if (partyIds.length === 0) return { orderedIds: [], tiedFrontIds: [] };

  const rankOf = (id: string): [number, number, number, number] => {
    const pos = formation[id] ?? { row: 2, lane: 2 };
    const laneTier = pos.lane === 1 ? 0 : 1; // Center (1) before sides (0 / 2)
    const tieRank = laneTier === 1 && leaderTieBreak === id ? 0 : 1;
    return [pos.row, laneTier, tieRank, pos.lane];
  };

  const orderedIds = [...partyIds].sort((a, b) => {
    const ra = rankOf(a);
    const rb = rankOf(b);
    for (let i = 0; i < ra.length; i++) {
      if (ra[i] !== rb[i]) return ra[i] - rb[i];
    }
    return 0;
  });

  const frontRow = Math.min(...orderedIds.map(id => formation[id]?.row ?? 2));
  const frontMembers = orderedIds.filter(id => (formation[id]?.row ?? 2) === frontRow);
  const hasCenter = frontMembers.some(id => formation[id]?.lane === 1);
  const tiedFrontIds = !hasCenter && frontMembers.length >= 2 ? frontMembers : [];

  return { orderedIds, tiedFrontIds };
}

