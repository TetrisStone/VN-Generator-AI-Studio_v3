import { describe, expect, it } from 'vitest';
import type { Character, ChatMessage, Scene } from '../types';
import {
  buildResponseSchema,
  createCharacterAliasMap,
  getLastTurnSpeaker,
  shouldAllowNarrator,
  validateAndSanitizeGameTurnResponse,
} from '../services/geminiService';
import {
  computeStageLayout,
  getMaxInitialStageNpcSlots,
  parseDialogueSegments,
} from '../utils/vnStage';

function makeChar(id: string, name: string, overrides: Partial<Character> = {}): Character {
  return {
    id,
    name,
    defaultDescription: '',
    rpgColor: '#444444',
    imageSrc: `img-${id}`,
    mapSpriteSrc: null,
    ...overrides,
  };
}

describe('Single-speaker VN turn & narrator restraint (Variante 1)', () => {
  it('locks narrator out of schema after scene_start and after narrator turns, but allows after NPC/player turns', () => {
    const activeIds = ['elara', 'bram'];

    expect(shouldAllowNarrator(activeIds, { kind: 'scene_start' })).toBe(false);
    expect(shouldAllowNarrator(activeIds, { kind: 'narrator' })).toBe(false);
    expect(shouldAllowNarrator(activeIds, { kind: 'npc' })).toBe(true);
    expect(shouldAllowNarrator(activeIds, { kind: 'player' })).toBe(true);

    // Solo scene (no NPCs present): narrator is always allowed
    expect(shouldAllowNarrator([], { kind: 'scene_start' })).toBe(true);
    expect(shouldAllowNarrator([], { kind: 'narrator' })).toBe(true);
  });

  it('builds a single-object characterResponse schema without system and respects allowNarrator', () => {
    const lockedSchema = buildResponseSchema(['elara', 'bram'], { allowNarrator: false });
    expect(lockedSchema.required).toEqual(['characterResponse', 'sceneGoalReached']);
    const lockedEnum = lockedSchema.properties?.characterResponse?.properties?.characterId?.enum;
    expect(lockedEnum).toEqual(['elara', 'bram']);
    expect(lockedEnum).not.toContain('narrator');
    expect(lockedEnum).not.toContain('system');

    const openSchema = buildResponseSchema(['elara', 'bram'], { allowNarrator: true });
    const openEnum = openSchema.properties?.characterResponse?.properties?.characterId?.enum;
    expect(openEnum).toEqual(['elara', 'bram', 'narrator']);
    expect(openEnum).not.toContain('system');
  });

  it('rejects narrator when allowNarrator is false and prefers NPC over leading narrator in legacy arrays', () => {
    const chars = [
      { id: 'u1', name: 'Elara' },
      { id: 'u2', name: 'Bram' },
    ];
    const aliasMap = createCharacterAliasMap(chars);
    const activeIds = chars.map(c => c.id);

    // Narrator disallowed -> single narrator response returns null (triggers re-prompt)
    const blocked = validateAndSanitizeGameTurnResponse(
      {
        characterResponse: { characterId: 'narrator', emotion: 'idle', text: 'Elara blickt auf.' },
        sceneGoalReached: false,
      },
      activeIds,
      aliasMap,
      { allowNarrator: false }
    );
    expect(blocked).toBeNull();

    // Even when narrator is allowed, a legacy multi-entry array starting with narrator + NPC picks the NPC
    const preferredNpc = validateAndSanitizeGameTurnResponse(
      {
        characterResponses: [
          { characterId: 'narrator', emotion: 'idle', text: 'Elara runzelt die Stirn.' },
          { characterId: 'elara', emotion: 'thoughtful', text: 'Bist du sicher?' },
        ],
        sceneGoalReached: false,
      },
      activeIds,
      aliasMap,
      { allowNarrator: true }
    );
    expect(preferredNpc?.characterResponses).toEqual([
      { characterId: 'u1', emotion: 'thoughtful', text: 'Bist du sicher?' },
    ]);
  });

  it('detects last turn speaker accurately from chat history', () => {
    const chars = [
      { id: 'u1', name: 'Elara' },
      { id: 'u2', name: 'Bram' },
    ];
    const aliasMap = createCharacterAliasMap(chars);

    expect(getLastTurnSpeaker([], chars, aliasMap, 'Spark (Player)').kind).toBe('scene_start');
    expect(
      getLastTurnSpeaker(
        [{ sender: 'system', text: 'Du betrittst die Halle.', timestamp: 1 }],
        chars,
        aliasMap,
        'Spark (Player)'
      ).kind
    ).toBe('scene_start');

    const npcLast = getLastTurnSpeaker(
      [{ sender: 'model', characterId: 'u1', text: 'Willkommen.', timestamp: 2 }],
      chars,
      aliasMap,
      'Spark (Player)'
    );
    expect(npcLast).toMatchObject({ kind: 'npc', id: 'u1', alias: 'elara', name: 'Elara' });

    const narratorLast = getLastTurnSpeaker(
      [{ sender: 'model', characterId: 'narrator', text: 'Ein Donner grollt.', timestamp: 3 }],
      chars,
      aliasMap,
      'Spark (Player)'
    );
    expect(narratorLast.kind).toBe('narrator');
  });
});

describe('Dynamic VN stage casting (max 3 portraits, startOnStage, LRU rotation & speaker focus)', () => {
  const c1 = makeChar('c1', 'Elara');
  const c2 = makeChar('c2', 'Bram');
  const c3 = makeChar('c3', 'Nira');
  const c4 = makeChar('c4', 'Dorian');
  const c5 = makeChar('c5', 'Sera');
  const noPortrait = makeChar('c6', 'Unsichtbar', { imageSrc: null });

  const allNpcs = [c1, c2, c3, c4, c5, noPortrait];

  it('shows at most 3 portraits initially (auto fallback) and keeps neutral focus at scene start', () => {
    const scene: Pick<Scene, 'characters'> = {
      characters: allNpcs.map(c => ({ characterId: c.id })),
    };

    const result = computeStageLayout({
      scene,
      activeNpcCharacters: allNpcs,
      history: [{ sender: 'system', text: 'Intro', timestamp: 1 }],
    });

    expect(result.stageCharacters.map(c => c.id)).toEqual(['c1', 'c2', 'c3']);
    expect(result.activeSpeakerId).toBeNull();
  });

  it('respects explicit startOnStage selection and fills open slots before evicting', () => {
    const scene: Pick<Scene, 'characters'> = {
      characters: [
        { characterId: 'c1' },
        { characterId: 'c2', startOnStage: true },
        { characterId: 'c3' },
        { characterId: 'c4', startOnStage: true },
        { characterId: 'c5' },
      ],
    };

    // Scene start: only the 2 explicitly marked characters appear
    const startResult = computeStageLayout({
      scene,
      activeNpcCharacters: [c1, c2, c3, c4, c5],
      history: [],
    });
    expect(startResult.stageCharacters.map(c => c.id)).toEqual(['c2', 'c4']);

    // c5 speaks -> enters the 3rd open slot without evicting c2 or c4
    const afterC5 = computeStageLayout({
      scene,
      activeNpcCharacters: [c1, c2, c3, c4, c5],
      history: [{ sender: 'model', characterId: 'c5', text: 'Wartet!', timestamp: 2 }],
    });
    expect(afterC5.stageCharacters.map(c => c.id)).toEqual(['c2', 'c4', 'c5']);
    expect(afterC5.activeSpeakerId).toBe('c5');
  });

  it('keeps already-visible speaker in place and replaces least-recently-spoken NPC when an off-stage NPC speaks', () => {
    const scene: Pick<Scene, 'characters'> = {
      characters: [c1, c2, c3, c4, c5].map(c => ({ characterId: c.id })),
    };

    const history: ChatMessage[] = [
      { sender: 'system', text: 'Intro', timestamp: 1 },
      { sender: 'model', characterId: 'c3', text: 'Hey!', timestamp: 2 }, // c3 stays at index 2
      { sender: 'model', characterId: 'c1', text: 'Hallo.', timestamp: 3 }, // c1 stays at index 0
      { sender: 'model', characterId: 'c4', text: 'Ich bin auch hier!', timestamp: 4 }, // c2 never spoke -> replaced at index 1
    ];

    const result = computeStageLayout({
      scene,
      activeNpcCharacters: [c1, c2, c3, c4, c5],
      history,
    });

    expect(result.stageCharacters.map(c => c.id)).toEqual(['c1', 'c4', 'c3']);
    expect(result.activeSpeakerId).toBe('c4');

    // Now c5 speaks -> among [c1(step 2), c4(step 3), c3(step 1)], c3 is least recently spoken -> replaced at index 2
    const nextResult = computeStageLayout({
      scene,
      activeNpcCharacters: [c1, c2, c3, c4, c5],
      history: [
        ...history,
        { sender: 'model', characterId: 'c5', text: 'Und ich erst!', timestamp: 5 },
      ],
    });
    expect(nextResult.stageCharacters.map(c => c.id)).toEqual(['c1', 'c4', 'c5']);
    expect(nextResult.activeSpeakerId).toBe('c5');
  });

  it('reserves 1 of 3 slots for player when showPlayerPortraitInScene is enabled and resets focus on narrator', () => {
    const player = makeChar('player-1', 'Spark', {
      isPlayer: true,
      showPlayerPortraitInScene: true,
    });
    expect(getMaxInitialStageNpcSlots(player)).toBe(2);

    const scene: Pick<Scene, 'characters'> = {
      characters: [c1, c2, c3].map(c => ({ characterId: c.id })),
    };

    const userTurn = computeStageLayout({
      scene,
      activeNpcCharacters: [c1, c2, c3],
      playerCharacter: player,
      history: [{ sender: 'user', text: 'Los gehts.', timestamp: 1 }],
    });
    expect(userTurn.stageCharacters.map(c => c.id)).toEqual(['c1', 'c2', 'player-1']);
    expect(userTurn.activeSpeakerId).toBe('player-1');

    const narratorTurn = computeStageLayout({
      scene,
      activeNpcCharacters: [c1, c2, c3],
      playerCharacter: player,
      history: [
        { sender: 'user', text: 'Los gehts.', timestamp: 1 },
        { sender: 'model', characterId: 'narrator', text: 'Die Tür schlägt zu.', timestamp: 2 },
      ],
    });
    expect(narratorTurn.activeSpeakerId).toBeNull();
  });
});

describe('Dialogue segment parser (*actions* and (silent thoughts))', () => {
  it('separates *actions* from spoken text in NPC dialogue while leaving parentheses as speech', () => {
    const segments = parseDialogueSegments('*runzelt die Stirn* »Das (glaube ich) nicht.« *tritt zurück*');
    expect(segments).toEqual([
      { type: 'action', text: 'runzelt die Stirn' },
      { type: 'speech', text: ' »Das (glaube ich) nicht.« ' },
      { type: 'action', text: 'tritt zurück' },
    ]);
  });

  it('parses both *actions* and (silent thoughts) for player input without dropping unclosed tokens', () => {
    const segments = parseDialogueSegments('(Ich traue ihm nicht.) *nickt langsam* Alles klar!', {
      parseThoughts: true,
    });
    expect(segments).toEqual([
      { type: 'thought', text: 'Ich traue ihm nicht.' },
      { type: 'speech', text: ' ' },
      { type: 'action', text: 'nickt langsam' },
      { type: 'speech', text: ' Alles klar!' },
    ]);

    const unclosed = parseDialogueSegments('Hallo *unfertig (auch offen', { parseThoughts: true });
    expect(unclosed).toEqual([{ type: 'speech', text: 'Hallo *unfertig (auch offen' }]);
  });
});
