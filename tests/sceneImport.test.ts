import { describe, it, expect } from 'vitest';
import { Chapter, Character, Scene } from '../types';
import {
  buildSceneFromDraft,
  parseSceneImportJson,
  serializeSceneForExport,
} from '../utils/sceneImport';

const MOCK_CHAPTERS: Chapter[] = [
  { id: 'ch_intro', name: 'Prolog', description: 'Anfang', order: 1 },
  { id: 'ch_market', name: 'Marktplatz', description: 'Handel', order: 2 },
];

const MOCK_CHARACTERS: Character[] = [
  {
    id: 'uuid-narrator-1',
    name: 'Chronist',
    defaultDescription: 'Erzähler',
    rpgColor: '#ffffff',
    imageSrc: null,
    mapSpriteSrc: null,
  },
  {
    id: 'uuid-aria-2',
    name: 'Aria',
    defaultDescription: 'Kundschafterin',
    rpgColor: '#00ffaa',
    imageSrc: null,
    mapSpriteSrc: null,
  },
  {
    id: 'uuid-rene-3',
    name: 'René',
    defaultDescription: 'Händler',
    rpgColor: '#ffaa00',
    imageSrc: null,
    mapSpriteSrc: null,
  },
];

const MOCK_EXISTING_SCENES: Scene[] = [
  {
    id: 's_existing_01',
    chapterId: 'ch_intro',
    name: 'Taverne am Abend',
    description: 'Ein ruhiger Abend.',
    goal: 'Mit dem Wirt sprechen',
    characters: [],
    backgroundSrc: null,
  },
];

describe('sceneImport', () => {
  it('parses external AI JSON schema (characterInstructions, unlocksScenes, locksScenes) and matches characters by ID and name', () => {
    const json = JSON.stringify({
      id: 's_guild_01',
      name: 'Die Gildenhalle',
      chapterId: 'ch_new_arc',
      unlocksScenes: ['s_guild_02'],
      locksScenes: ['s_existing_01'],
      description: 'Die Gruppe betritt die große Halle.',
      goal: 'Den Auftrag annehmen.',
      characterInstructions: [
        { characterId: 'uuid-narrator-1', name: 'Chronist', roleInScene: 'Führt durch die Halle.' },
        { characterId: 'aria_placeholder', name: 'Aria', roleInScene: 'Beobachtet die Ausgänge.' },
        { characterId: 'rene_placeholder', name: 'Rene', roleInScene: 'Handelt den Preis aus.' },
        { characterId: 'unknown_id', name: 'Unbekannt', roleInScene: 'Wartet am Tor.' },
      ],
    });

    const result = parseSceneImportJson(json, {
      existingScenes: MOCK_EXISTING_SCENES,
      characters: MOCK_CHARACTERS,
      chapters: MOCK_CHAPTERS,
    });

    expect(result.errors).toEqual([]);
    expect(result.drafts).toHaveLength(1);

    const draft = result.drafts[0];
    expect(draft.id).toBe('s_guild_01');
    expect(draft.chapterMatchSource).toBe('missing');
    expect(draft.rawChapterId).toBe('ch_new_arc');
    expect(draft.effects).toEqual([
      { type: 'scene', targetId: 's_guild_02', action: 'unlock' },
      { type: 'scene', targetId: 's_existing_01', action: 'lock' },
    ]);
    expect(draft.unresolvedEffectTargets).toEqual(['s_guild_02']);

    expect(draft.characterMappings[0]).toMatchObject({
      matchedCharacterId: 'uuid-narrator-1',
      matchSource: 'id',
    });
    expect(draft.characterMappings[1]).toMatchObject({
      matchedCharacterId: 'uuid-aria-2',
      matchSource: 'name',
    });
    expect(draft.characterMappings[2]).toMatchObject({
      matchedCharacterId: 'uuid-rene-3',
      matchSource: 'name',
    });
    expect(draft.characterMappings[3]).toMatchObject({
      matchedCharacterId: null,
      matchSource: 'unmatched',
    });

    const built = buildSceneFromDraft(draft, {
      chapterId: 'ch_market',
      characterOverrides: { 3: 'uuid-aria-2' },
    });
    expect(built.chapterId).toBe('ch_market');
    expect(built.characters).toHaveLength(3);
    const ariaEntry = built.characters.find(c => c.characterId === 'uuid-aria-2');
    expect(ariaEntry?.roleInScene).toContain('Beobachtet die Ausgänge.');
    expect(ariaEntry?.roleInScene).toContain('Wartet am Tor.');
  });

  it('strips markdown code fences and parses arrays of scenes', () => {
    const fenced = '```json\n' + JSON.stringify([
      { id: 's_a', name: 'Szene A', unlocksScenes: ['s_b'], description: 'A', goal: 'G1', characters: [] },
      { id: 's_b', name: 'Szene B', description: 'B', goal: 'G2', characters: [] },
    ]) + '\n```';

    const result = parseSceneImportJson(fenced, {
      existingScenes: MOCK_EXISTING_SCENES,
      characters: MOCK_CHARACTERS,
      chapters: MOCK_CHAPTERS,
    });

    expect(result.errors).toEqual([]);
    expect(result.drafts).toHaveLength(2);
    // s_b is in the same batch, so it should not be marked unresolved
    expect(result.drafts[0].unresolvedEffectTargets).toEqual([]);
  });

  it('detects duplicate scene IDs and supports generating a new ID on build', () => {
    const json = JSON.stringify({
      id: 's_existing_01',
      name: 'Taverne (Update)',
      description: 'Neu',
      goal: 'Ziel',
      characters: [],
    });

    const result = parseSceneImportJson(json, {
      existingScenes: MOCK_EXISTING_SCENES,
      characters: MOCK_CHARACTERS,
      chapters: MOCK_CHAPTERS,
    });

    expect(result.drafts[0].existingSceneIdMatch).toBe(true);
    expect(result.drafts[0].existingSceneName).toBe('Taverne am Abend');

    const overwritten = buildSceneFromDraft(result.drafts[0], { duplicateStrategy: 'overwrite' });
    expect(overwritten.id).toBe('s_existing_01');

    const cloned = buildSceneFromDraft(result.drafts[0], { duplicateStrategy: 'new_id' });
    expect(cloned.id).not.toBe('s_existing_01');
  });

  it('returns clear errors for invalid JSON or missing name', () => {
    const badJson = parseSceneImportJson('{ broken', {
      existingScenes: [],
      characters: [],
      chapters: [],
    });
    expect(badJson.drafts).toHaveLength(0);
    expect(badJson.errors[0]).toMatch(/Ungültiges JSON/);

    const missingName = parseSceneImportJson(JSON.stringify({ description: 'Ohne Name' }), {
      existingScenes: [],
      characters: [],
      chapters: [],
    });
    expect(missingName.drafts).toHaveLength(0);
    expect(missingName.errors[0]).toMatch(/keinen gültigen Namen/);
  });

  it('round-trips via serializeSceneForExport', () => {
    const exported = serializeSceneForExport(
      {
        id: 's_rt_1',
        chapterId: 'ch_intro',
        name: 'Roundtrip Szene',
        description: 'Beschreibung',
        goal: 'Ziel',
        characters: [{ characterId: 'uuid-aria-2', roleInScene: 'Hilft dem Spieler' }],
        effects: [
          { type: 'scene', targetId: 's_existing_01', action: 'unlock' },
          { type: 'companion', targetId: 'uuid-aria-2', action: 'join' },
          { type: 'companion', targetId: 'uuid-rene-3', action: 'unavailable', reason: 'Auf Reisen' },
        ],
        backgroundSrc: null,
      },
      MOCK_CHARACTERS
    );

    const parsed = parseSceneImportJson(exported, {
      existingScenes: MOCK_EXISTING_SCENES,
      characters: MOCK_CHARACTERS,
      chapters: MOCK_CHAPTERS,
    });

    expect(parsed.errors).toEqual([]);
    expect(parsed.drafts[0].name).toBe('Roundtrip Szene');
    expect(parsed.drafts[0].characterMappings[0].matchedCharacterId).toBe('uuid-aria-2');
    expect(parsed.drafts[0].effects).toEqual([
      { type: 'scene', targetId: 's_existing_01', action: 'unlock' },
      { type: 'companion', targetId: 'uuid-aria-2', action: 'join' },
      { type: 'companion', targetId: 'uuid-rene-3', action: 'unavailable', reason: 'Auf Reisen' },
    ]);
  });
});
