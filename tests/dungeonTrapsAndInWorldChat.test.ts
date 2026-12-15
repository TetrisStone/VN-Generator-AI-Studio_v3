import { describe, expect, it } from 'vitest';
import type { AssetItem, Character, DungeonZone, Scene } from '../types';
import type { RosterEntry } from '../battle/roster';
import {
  computePostTrapParty,
  isZoneTrapActive,
  pickTrapVictims,
  resolveTrapVideo,
} from '../utils/dungeonTraps';
import { buildZoneChatContext, resolveZoneEvent } from '../utils/dungeonEvents';
import { checkWalkInZones } from '../utils/dungeonZones';

function makeRosterEntry(overrides: Partial<RosterEntry> & { id: string; name: string }): RosterEntry {
  return {
    characterId: overrides.id,
    isSpark: false,
    color: 0x38bdf8,
    stats: {
      maxHp: 100,
      atk: 20,
      def: 10,
      ini: 4,
      critChance: 0.1,
      attackRange: 'melee',
      combatClass: 'fighter',
      abilityId: 'whirl',
      maxKraft: 0,
      kraftResist: 0,
    },
    ...overrides,
  };
}

function makeCharacter(overrides: Partial<Character> & { id: string; name: string }): Character {
  return {
    defaultDescription: `${overrides.name} description`,
    rpgColor: '#38bdf8',
    imageSrc: `img_${overrides.id}`,
    mapSpriteSrc: null,
    ...overrides,
  };
}

function makeEventZone(overrides: Partial<DungeonZone> = {}): DungeonZone {
  return {
    id: 'zone_1',
    kind: 'event',
    worldX: 0,
    worldZ: 0,
    rotationY: 0,
    width: 3,
    depth: 3,
    height: 3,
    triggerMode: 'walk_in',
    ...overrides,
  };
}

describe('Dungeon trap victim selection and leader promotion', () => {
  const scout = makeRosterEntry({ id: 'elara', name: 'Elara', stats: { maxHp: 90, atk: 22, def: 8, ini: 6, critChance: 0.15, attackRange: 'melee', combatClass: 'scout', abilityId: 'whirl', maxKraft: 0, kraftResist: 0 } });
  const tank = makeRosterEntry({ id: 'marcus', name: 'Marcus', stats: { maxHp: 150, atk: 18, def: 16, ini: 2, critChance: 0.05, attackRange: 'melee', combatClass: 'tank', abilityId: 'guard', maxKraft: 0, kraftResist: 0 } });
  const spark = makeRosterEntry({ id: 'spark', name: 'Spark', isSpark: true });
  const roster = [scout, tank, spark];

  it('hits the front leader on targetMode=leader and promotes the next living follower', () => {
    const victims = pickTrapVictims(roster, new Set(), {
      outcome: 'defeat_run',
      targetMode: 'leader',
    });
    expect(victims.map(v => v.id)).toEqual(['elara']);

    const post = computePostTrapParty(roster, new Set(), victims);
    expect(post.leaderFell).toBe(true);
    expect(post.partyWiped).toBe(false);
    expect(post.nextLeaderEntry?.id).toBe('marcus');
    expect(post.nextLeaderEntry?.stats.ini).toBe(2);
    expect(post.nextDefeatedIds.has('elara')).toBe(true);
  });

  it('picks a random living active hero without hitting passive Spark or already defeated heroes', () => {
    const defeated = new Set<string>(['elara']);
    const victims = pickTrapVictims(
      roster,
      defeated,
      { outcome: 'defeat_run', targetMode: 'random' },
      () => 0.99
    );
    expect(victims.map(v => v.id)).toEqual(['marcus']);
  });

  it('detects party wipe when the last active hero falls (even if Spark is still present)', () => {
    const post = computePostTrapParty(roster, new Set(['elara']), [tank]);
    expect(post.partyWiped).toBe(true);
    expect(post.nextLeaderEntry).toBeNull();
    expect(post.remainingActiveCount).toBe(0);
  });

  it('supports specific target and all-party trap modes', () => {
    const specific = pickTrapVictims(roster, new Set(), {
      outcome: 'companion_unavailable',
      targetMode: 'specific',
      targetCharacterId: 'marcus',
    });
    expect(specific.map(v => v.id)).toEqual(['marcus']);

    const all = pickTrapVictims(roster, new Set(), {
      outcome: 'defeat_run',
      targetMode: 'all',
    });
    expect(all.map(v => v.id)).toEqual(['elara', 'marcus']);
  });

  it('reports inactive trap when outcome is none', () => {
    expect(isZoneTrapActive(makeEventZone({ trapConfig: { outcome: 'none', targetMode: 'leader' } }))).toBe(false);
    expect(isZoneTrapActive(makeEventZone({ trapConfig: { outcome: 'defeat_run', targetMode: 'leader' } }))).toBe(true);
  });
});

describe('Trap victim video matching and content rating filtering', () => {
  const assets: AssetItem[] = [
    { id: 'v1', name: 'Elara Mimic', category: 'video', assetType: 'video', fileUrl: 'vid_elara_mimic', videoMeta: { rating: 'rg18' }, createdAt: 1 },
    { id: 'v2', name: 'Marcus Mimic', category: 'video', assetType: 'video', fileUrl: 'vid_marcus_mimic', videoMeta: { rating: 'explicit' }, createdAt: 2 },
    { id: 'v3', name: 'Generic Trap', category: 'video', assetType: 'video', fileUrl: 'vid_generic', videoMeta: { rating: 'normal' }, createdAt: 3 },
  ];
  const elara = makeCharacter({
    id: 'elara',
    name: 'Elara',
    battleVideos: { rg18: { victim: ['vid_elara_mimic'] } },
  });
  const marcus = makeCharacter({
    id: 'marcus',
    name: 'Marcus',
    battleVideos: { explicit: { victim: ['vid_marcus_mimic'] } },
  });

  const zone = makeEventZone({
    videoSrc: 'vid_generic',
    trapConfig: {
      outcome: 'defeat_run',
      targetMode: 'leader',
      trapVideos: ['vid_elara_mimic', 'vid_marcus_mimic'],
    },
  });

  it('matches the hit character victim video inside trapVideos when rating is allowed', () => {
    const res = resolveTrapVideo(zone, elara, assets, { rg18Enabled: true, explicitEnabled: false });
    expect(res).toEqual({ videoSrc: 'vid_elara_mimic', matchedCharacter: true });
  });

  it('falls back to fixed zone.videoSrc when the matched victim video is blocked by content settings', () => {
    const res = resolveTrapVideo(zone, marcus, assets, { rg18Enabled: true, explicitEnabled: false });
    expect(res).toEqual({ videoSrc: 'vid_generic', matchedCharacter: false });

    const allowed = resolveTrapVideo(zone, marcus, assets, { rg18Enabled: true, explicitEnabled: true });
    expect(allowed).toEqual({ videoSrc: 'vid_marcus_mimic', matchedCharacter: true });
  });
});

describe('Interactive vs automatic event zones and in-world AI conversations', () => {
  const chars: Character[] = [
    makeCharacter({ id: 'hero', name: 'Spieler', isPlayer: true }),
    makeCharacter({ id: 'elara', name: 'Elara' }),
    makeCharacter({ id: 'marcus', name: 'Marcus' }),
  ];

  it('does not auto-trigger interact-only event zones on walk_in', () => {
    const chestZone = makeEventZone({ id: 'chest_mimic', triggerMode: 'interact', label: 'Alte Truhe' });
    const floorTrap = makeEventZone({ id: 'floor_trap', triggerMode: 'walk_in', label: 'Bodenfalle' });
    const { eventZones } = checkWalkInZones(0, 0, 'root', [chestZone, floorTrap], new Set());
    expect(eventZones.map(z => z.id)).toEqual(['floor_trap']);
  });

  it('resolves sceneInWorld, zone_ai_chat, and custom portrait barks cleanly', () => {
    const scene: Scene = {
      id: 'sc_shrine',
      name: 'Der vergessene Schrein',
      backgroundSrc: null,
      description: 'Ein leuchtender Schrein im Gewölbe.',
      goal: 'Die Inschrift entschlüsseln.',
      characters: [{ characterId: 'elara', startOnStage: true }],
    };

    const inWorldSceneZone = makeEventZone({ sceneId: 'sc_shrine', sceneInWorld: true });
    const act1 = resolveZoneEvent(inWorldSceneZone, [scene], chars);
    expect(act1).toEqual({ kind: 'story_scene', sceneId: 'sc_shrine', inWorld: true });

    const aiZone = makeEventZone({
      id: 'z_ai',
      eventDialogueMode: 'ai_chat',
      aiParticipantMode: 'custom_npc',
      barkSpeakerName: 'Steinwächter',
      aiNpcRole: 'Uralter Geist',
      barkPortraitSrc: 'img_ghost_portrait',
      aiSituation: 'Ein uralter Geist erscheint vor der Gruppe.',
    });
    const act2 = resolveZoneEvent(aiZone, [], chars);
    expect(act2.kind).toBe('zone_ai_chat');

    const ctx = buildZoneChatContext({
      zone: aiZone,
      allCharacters: chars,
      dungeonName: 'Krypta',
      sectionName: 'Halle',
    });
    expect(ctx.isStoryScene).toBe(false);
    expect(ctx.headerTitle).toBe('Steinwächter');
    const synthChar = ctx.characters.find(c => c.id === ctx.primaryCharacterId);
    expect(synthChar?.imageSrc).toBe('img_ghost_portrait');
    expect(synthChar?.name).toBe('Steinwächter');

    // Party mode picks active non-player living companions
    const partyZone = makeEventZone({
      id: 'z_party',
      eventDialogueMode: 'ai_chat',
      aiParticipantMode: 'party',
      aiSituation: 'Die Gruppe blickt in den Abgrund.',
    });
    const partyCtx = buildZoneChatContext({
      zone: partyZone,
      allCharacters: chars,
      activePartyCharacterIds: ['hero', 'elara', 'marcus'],
      dungeonName: 'Krypta',
      sectionName: 'Tiefe',
    });
    expect(partyCtx.scene.characters.map(c => c.characterId)).toEqual(['elara', 'marcus']);

    // Custom portrait fallback on fixed barks without barkCharacterId
    const barkZone = makeEventZone({
      id: 'z_bark',
      eventDialogueMode: 'bark',
      barkSpeakerName: 'Flüsternde Stimme',
      barkPortraitSrc: 'img_voice',
      barkLines: ['Kehrt um, solange ihr noch könnt!'],
    });
    const act3 = resolveZoneEvent(barkZone, [], chars);
    expect(act3).toEqual({
      kind: 'bark',
      speakerName: 'Flüsternde Stimme',
      speakerColor: '#fbbf24',
      portraitSrc: 'img_voice',
      lines: ['Kehrt um, solange ihr noch könnt!'],
    });
  });
});
