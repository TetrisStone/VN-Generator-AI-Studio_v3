import { describe, expect, it } from 'vitest';
import type {
  Character,
  DungeonChunkPlacement,
  DungeonNpcPlacement,
  DungeonPropPlacement,
  DungeonZone,
  RPGState,
  Scene,
} from '../types';
import {
  DUNGEON_SUBTILE_SIZE,
  checkWalkInZones,
  findPortalPartner,
  getZoneApproachTile,
  getZoneExitSpawn,
  getZoneSurfaceDistanceMeters,
  isPointInsideZone,
  pairPortalEndpoints,
  unlinkPortalEndpoint,
} from '../utils/dungeonZones';
import {
  buildVillageChatContext,
  isScenePlayable,
  resolveNpcInteraction,
  resolvePlayableSceneForNpc,
  resolvePropInteraction,
  resolveZoneEvent,
} from '../utils/dungeonEvents';
import { inferDungeonAssetType } from '../utils/assetUtils';

function makeRpgState(overrides: Partial<RPGState> = {}): RPGState {
  return {
    currentMapId: 'map1',
    completedSceneIds: [],
    unlockedIds: [],
    hiddenIds: [],
    ongoingScenes: {},
    storyLog: [],
    ...overrides,
  };
}

describe('dungeonZones: geometry, spawning & unified portal pairing', () => {
  it('checks oriented bounding box membership at 0°, 90°, and 45°', () => {
    const zone0: DungeonZone = {
      id: 'z1',
      kind: 'portal',
      worldX: 0,
      worldZ: 0,
      rotationY: 0,
      width: 4,
      depth: 1,
      height: 2.8,
      triggerMode: 'both',
    };
    expect(isPointInsideZone(1.8, 0.4, zone0)).toBe(true);
    expect(isPointInsideZone(0.0, 0.8, zone0)).toBe(false);
    expect(getZoneSurfaceDistanceMeters(0, 1.5, zone0)).toBeCloseTo(1.0, 4);

    // Rotated 90°: long axis (width=4) now aligns along Z, depth=1 along X
    const zone90: DungeonZone = { ...zone0, rotationY: 90 };
    expect(isPointInsideZone(0.4, 1.8, zone90)).toBe(true);
    expect(isPointInsideZone(1.8, 0.0, zone90)).toBe(false);

    // Rotated 45°: point along diagonal (1.2, -1.2) lies along local X
    const zone45: DungeonZone = { ...zone0, rotationY: 45 };
    expect(isPointInsideZone(1.0, -1.0, zone45)).toBe(true);
    expect(isPointInsideZone(1.0, 1.0, zone45)).toBe(false);
  });

  it('spawns arriving players outside the destination portal zone along its exit arrow and suppresses ping-pong', () => {
    const t = DUNGEON_SUBTILE_SIZE;
    const walkable = new Set<string>();
    for (let c = -3; c <= 3; c++) {
      for (let r = -3; r <= 3; r++) {
        walkable.add(`${c},${r}`);
      }
    }

    const portalZone: DungeonZone = {
      id: 'z_north_gate',
      kind: 'portal',
      sectionId: 'sec_village',
      worldX: 0,
      worldZ: 0,
      rotationY: 0, // Exit arrow points +Z (south into the village)
      width: 3.0,
      depth: 1.6,
      height: 2.8,
      triggerMode: 'walk_in',
      portalId: 'z_south_road',
    };

    const spawn = getZoneExitSpawn(portalZone, walkable, t);
    expect(spawn).not.toBeNull();
    expect(spawn!.insideZone).toBe(false);
    expect(spawn!.row).toBeGreaterThan(0); // +Z side of zone
    expect(spawn!.facingAngle).toBeCloseTo(0, 5);

    const approach = getZoneApproachTile(portalZone, walkable, { col: 0, row: 2 }, t);
    expect(approach).not.toBeNull();

    // Anti-ping-pong: suppressed while standing inside, clears once stepping out, triggers again on re-entry
    const suppressed = new Set<string>(['z_north_gate']);
    const insideFirst = checkWalkInZones(0, 0, 'sec_village', [portalZone], suppressed);
    expect(insideFirst.portalZone).toBeNull();
    expect(suppressed.has('z_north_gate')).toBe(true);

    const outside = checkWalkInZones(0, t * 2, 'sec_village', [portalZone], suppressed);
    expect(outside.portalZone).toBeNull();
    expect(suppressed.has('z_north_gate')).toBe(false);

    const reenter = checkWalkInZones(0, 0, 'sec_village', [portalZone], suppressed);
    expect(reenter.portalZone?.id).toBe('z_north_gate');
  });

  it('pairs and unlinks portals across 3D doors AND invisible portal zones seamlessly', () => {
    const doors: DungeonChunkPlacement[] = [
      { id: 'door_1', type: 'door', libraryId: 'd_lib', cellX: 0, cellZ: 0, rotationY: 0, sectionId: 'interior_tavern' },
    ];
    const zones: DungeonZone[] = [
      {
        id: 'zone_tavern_ext',
        kind: 'portal',
        sectionId: 'root',
        label: 'Taverne Eingang',
        worldX: 4,
        worldZ: 2,
        rotationY: 180,
        width: 2.2,
        depth: 1.2,
        height: 2.8,
        triggerMode: 'interact',
      },
      {
        id: 'zone_road_a',
        kind: 'portal',
        sectionId: 'root',
        worldX: 12,
        worldZ: 0,
        rotationY: 270,
        width: 1.5,
        depth: 6,
        height: 3,
        triggerMode: 'walk_in',
      },
      {
        id: 'zone_road_b',
        kind: 'portal',
        sectionId: 'sec_forest',
        worldX: -12,
        worldZ: 0,
        rotationY: 90,
        width: 1.5,
        depth: 6,
        height: 3,
        triggerMode: 'walk_in',
      },
    ];

    // Pair exterior portal zone <-> interior 3D door
    const paired1 = pairPortalEndpoints('zone_tavern_ext', 'door_1', doors, zones)!;
    expect(paired1.colorIndex).toBe(0);
    expect(findPortalPartner(paired1.placedZones[0], paired1.placedChunks, paired1.placedZones)?.kind).toBe('door');
    expect(findPortalPartner(paired1.placedChunks[0], paired1.placedChunks, paired1.placedZones)?.kind).toBe('zone');

    // Pair road zone A <-> road zone B -> gets next free color index 1
    const paired2 = pairPortalEndpoints('zone_road_a', 'zone_road_b', paired1.placedChunks, paired1.placedZones)!;
    expect(paired2.colorIndex).toBe(1);
    const partnerOfA = findPortalPartner(paired2.placedZones[1], paired2.placedChunks, paired2.placedZones);
    expect(partnerOfA?.kind).toBe('zone');
    if (partnerOfA?.kind === 'zone') expect(partnerOfA.zone.id).toBe('zone_road_b');

    // Unlinking the 3D door clears the paired portal zone too
    const unlinked = unlinkPortalEndpoint('door_1', paired2.placedChunks, paired2.placedZones);
    expect(unlinked.placedChunks[0].portalId).toBeUndefined();
    expect(unlinked.placedZones[0].portalId).toBeUndefined();
    // Road pair remains untouched
    expect(unlinked.placedZones[1].portalId).toBe('zone_road_b');
    expect(unlinked.placedZones[2].portalId).toBe('zone_road_a');
  });
});

describe('dungeonEvents: story priority, golden ! markers, fallbacks & village chat context', () => {
  const elara: Character = {
    id: 'char_elara',
    name: 'Elara',
    defaultDescription: 'Kriegerin aus dem Dorf',
    rpgColor: '#38bdf8',
    imageSrc: 'img_elara',
    mapSpriteSrc: null,
    relationship: {
      enabled: true,
      currentValue: 15,
      startValue: 10,
      triggers: [],
      thresholds: [],
    },
  };

  const sceneIntro: Scene = {
    id: 'sc_intro',
    name: 'Treffen am Brunnen',
    backgroundSrc: null,
    description: 'Intro',
    goal: 'Reden',
    characters: [{ characterId: 'char_elara' }],
    effects: [{ type: 'scene', targetId: 'sc_followup', action: 'unlock' }],
  };

  const sceneFollowup: Scene = {
    id: 'sc_followup',
    name: 'Geheime Nachricht',
    backgroundSrc: null,
    description: 'Nachfolge',
    goal: 'Hinweis erhalten',
    characters: [{ characterId: 'char_elara' }],
  };

  const scenes = [sceneIntro, sceneFollowup];

  it('evaluates isScenePlayable with unlock chains, hiddenIds, completedSceneIds, and isRepeatable', () => {
    expect(isScenePlayable(sceneIntro, scenes, makeRpgState())).toBe(true);
    // Locked until sc_intro unlocks it
    expect(isScenePlayable(sceneFollowup, scenes, makeRpgState())).toBe(false);
    // Unlocked once in unlockedIds
    expect(isScenePlayable(sceneFollowup, scenes, makeRpgState({ unlockedIds: ['sc_followup'] }))).toBe(true);
    // Completed non-repeatable is no longer playable
    expect(isScenePlayable(sceneIntro, scenes, makeRpgState({ completedSceneIds: ['sc_intro'] }))).toBe(false);
    // Hidden scene is never playable
    expect(isScenePlayable(sceneIntro, scenes, makeRpgState({ hiddenIds: ['sc_intro'] }))).toBe(false);
    // Repeatable scene stays playable after completion
    const repeatable: Scene = { ...sceneIntro, isRepeatable: true };
    expect(isScenePlayable(repeatable, [repeatable], makeRpgState({ completedSceneIds: ['sc_intro'] }))).toBe(true);
  });

  it('prioritizes playable Story Scene (showing !) and falls back to In-World AI Chat or Bark afterwards', () => {
    const npcElara: DungeonNpcPlacement = {
      id: 'n_elara',
      kind: 'npc',
      libraryId: 'proj_char_elara',
      characterId: 'char_elara',
      col: 1,
      row: 1,
      rotationY: 0,
      sceneTriggerMode: 'auto_character',
      dialogueMode: 'ai_chat',
    };

    // Before intro completed -> story scene triggers (and golden '!' is active)
    const stateStart = makeRpgState();
    expect(resolvePlayableSceneForNpc(npcElara, scenes, stateStart)?.id).toBe('sc_intro');
    expect(resolveNpcInteraction(npcElara, scenes, [elara], stateStart)).toEqual({
      kind: 'story_scene',
      sceneId: 'sc_intro',
    });

    // After intro completed (and followup unlocked) -> auto_character advances to sc_followup
    const stateMid = makeRpgState({ completedSceneIds: ['sc_intro'], unlockedIds: ['sc_followup'] });
    expect(resolvePlayableSceneForNpc(npcElara, scenes, stateMid)?.id).toBe('sc_followup');

    // After all scenes completed -> no '!' marker, falls back to In-World RPG AI chat!
    const stateDone = makeRpgState({
      completedSceneIds: ['sc_intro', 'sc_followup'],
      unlockedIds: ['sc_followup'],
    });
    expect(resolvePlayableSceneForNpc(npcElara, scenes, stateDone)).toBeNull();
    const fallbackAction = resolveNpcInteraction(npcElara, scenes, [elara], stateDone);
    expect(fallbackAction.kind).toBe('ai_chat');
    if (fallbackAction.kind === 'ai_chat') {
      expect(fallbackAction.character?.id).toBe('char_elara');
    }
  });

  it('resolves Prop inspectLines and Event Zone once-per-visit barks when no active story scene applies', () => {
    const signProp: DungeonPropPlacement = {
      id: 'p_sign',
      kind: 'prop',
      libraryId: 'sign_lib',
      worldX: 0,
      worldZ: 0,
      rotationY: 0,
      label: 'Wegweiser',
      sceneId: 'sc_intro',
      inspectLines: ['Norden: Schmiede', 'Süden: Taverne'],
    };

    // Active story scene wins
    expect(resolvePropInteraction(signProp, scenes, makeRpgState())).toEqual({
      kind: 'story_scene',
      sceneId: 'sc_intro',
    });
    // Completed story scene falls back to in-world inspectLines
    const propBark = resolvePropInteraction(signProp, scenes, makeRpgState({ completedSceneIds: ['sc_intro'] }));
    expect(propBark.kind).toBe('bark');
    if (propBark.kind === 'bark') {
      expect(propBark.lines).toEqual(['Norden: Schmiede', 'Süden: Taverne']);
    }

    const eventZone: DungeonZone = {
      id: 'z_plaza',
      kind: 'event',
      worldX: 0,
      worldZ: 0,
      rotationY: 0,
      width: 4,
      depth: 4,
      height: 3,
      triggerMode: 'walk_in',
      barkCharacterId: 'char_elara',
      barkLines: ['Hier riecht es nach frischem Brot.'],
      eventOncePerVisit: true,
    };

    const triggered = new Set<string>();
    const first = resolveZoneEvent(eventZone, scenes, [elara], makeRpgState(), triggered);
    expect(first.kind).toBe('bark');
    triggered.add('z_plaza');
    const second = resolveZoneEvent(eventZone, scenes, [elara], makeRpgState(), triggered);
    expect(second.kind).toBe('none');
  });

  it('builds synthetic village chat context for both project characters and standalone village NPCs', () => {
    const villageSmith: DungeonNpcPlacement = {
      id: 'n_smith',
      kind: 'npc',
      libraryId: 'asset_smith_glb',
      col: 0,
      row: 0,
      rotationY: 0,
      npcName: 'Bram',
      npcRole: 'Dorfschmied',
      npcDescription: 'Bärtiger, gutmütiger Schmied',
      npcAiInstructions: 'Spricht knapp und fachsimpelt über Stahl.',
      dialogueMode: 'ai_chat',
    };

    const smithCtx = buildVillageChatContext({
      npc: villageSmith,
      allCharacters: [elara],
      dungeonName: 'Eichenhain',
      sectionName: 'Marktplatz',
    });
    expect(smithCtx.scene.locationName).toBe('Eichenhain — Marktplatz');
    expect(smithCtx.characters).toHaveLength(2);
    const synthChar = smithCtx.characters.find(c => c.id === smithCtx.activeCharacterId);
    expect(synthChar?.name).toBe('Bram');
    expect(synthChar?.defaultDescription).toContain('Dorfschmied');
    expect(synthChar?.aiInstructions).toContain('Stahl');

    const elaraNpc: DungeonNpcPlacement = {
      id: 'n_elara',
      kind: 'npc',
      libraryId: 'proj_char_elara',
      characterId: 'char_elara',
      col: 1,
      row: 1,
      rotationY: 0,
      dialogueMode: 'ai_chat',
    };
    const elaraCtx = buildVillageChatContext({
      npc: elaraNpc,
      allCharacters: [elara],
      dungeonName: 'Eichenhain',
      sectionName: 'Marktplatz',
    });
    expect(elaraCtx.activeCharacterId).toBe('char_elara');
    expect(elaraCtx.characters).toHaveLength(1);
    expect(elaraCtx.characters[0].relationship?.enabled).toBe(true);
  });

  it('infers Dorf-NPC 3D asset filenames in inferDungeonAssetType', () => {
    expect(inferDungeonAssetType('dorfschmied.glb')).toBe('npc');
    expect(inferDungeonAssetType('villager_woman.glb')).toBe('npc');
    expect(inferDungeonAssetType('stadt_wache.glb')).toBe('npc');
    expect(inferDungeonAssetType('tavern_house.glb')).toBe('building');
  });
});
