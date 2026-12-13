import { describe, expect, it } from 'vitest';
import type { StoryLogEntry } from '../types';
import {
  buildOpenAiTurnMessages,
  createCharacterAliasMap,
  fetchWithTimeout,
  formatActiveCharactersPrompt,
  formatPlayerPrompt,
  getCharacterKnownMemories,
  validateAndSanitizeGameTurnResponse,
} from '../services/geminiService';

describe('Character alias mapping and prompt isolation', () => {
  it('generates readable, unique, non-reserved aliases from character names', () => {
    const chars = [
      { id: 'uuid-1', name: 'Peripè' },
      { id: 'uuid-2', name: 'Wache' },
      { id: 'uuid-3', name: 'Wache' },
      { id: 'uuid-4', name: 'Narrator' },
      { id: 'uuid-5', name: 'Dr. Karl-Heinz' },
    ];

    const map = createCharacterAliasMap(chars);

    expect(map.idToAlias.get('uuid-1')).toBe('peripe');
    expect(map.idToAlias.get('uuid-2')).toBe('wache');
    expect(map.idToAlias.get('uuid-3')).toBe('wache_2');
    expect(map.idToAlias.get('uuid-4')).toBe('char_narrator');
    expect(map.idToAlias.get('uuid-5')).toBe('dr_karl_heinz');

    expect(map.resolveToRealId('peripe')).toBe('uuid-1');
    expect(map.resolveToRealId('PERIPE')).toBe('uuid-1');
    expect(map.resolveToRealId('wache_2')).toBe('uuid-3');
    expect(map.resolveToRealId('narrator')).toBe('narrator');
    expect(map.resolveToRealId('char_narrator')).toBe('uuid-4');
    // Fallback to real UUID or unambiguous exact name
    expect(map.resolveToRealId('uuid-5')).toBe('uuid-5');
    expect(map.resolveToRealId('Dr. Karl-Heinz')).toBe('uuid-5');
    // Ambiguous duplicate name does not guess
    expect(map.resolveToRealId('unknown_char')).toBeNull();
  });

  it('formats each character in a clearly delimited XML block with scoped playing instructions', () => {
    const output = formatActiveCharactersPrompt([
      {
        id: 'u1',
        alias: 'elara',
        name: 'Elara',
        basePersona: 'Ruhige Strategin.',
        aiInstructions: 'Spricht immer knapp.\nVerrät das Geheimnis nicht.',
        lore: '',
        relContext: 'Relation to Player: Neutral',
        sceneRole: 'Beobachtet den Raum',
      },
      {
        id: 'u2',
        alias: 'marcus',
        name: 'Marcus "Der Fuchs"',
        basePersona: 'Sarkastischer Händler.',
        aiInstructions: 'Nutzt ständig Sprichwörter.',
        lore: 'Kommt aus dem Hafen.',
        relContext: 'Relation to Player: Friendly',
        sceneRole: 'Steht am Tresen',
      },
    ]);

    expect(output).toContain('<active_characters>');
    expect(output).toContain('</active_characters>');
    expect(output).toContain('<character id="elara" name="Elara">');
    expect(output).toContain('<playing_instructions for="Elara" scope="ONLY_elara">');
    expect(output).toContain('    Spricht immer knapp.\n    Verrät das Geheimnis nicht.');
    expect(output).toContain('</character>\n\n<character id="marcus" name="Marcus &quot;Der Fuchs&quot;">');
    expect(output).not.toContain('<lore>\n\n  </lore>');
  });

  it('maps single-speaker characterResponse and caps legacy multi-entry arrays to 1 speaker', () => {
    const chars = [
      { id: '11111111-1111-1111-1111-111111111111', name: 'Anna' },
      { id: '22222222-2222-2222-2222-222222222222', name: 'Ben' },
    ];
    const aliasMap = createCharacterAliasMap(chars);
    const activeIds = chars.map(c => c.id);

    // Primary single-speaker object schema
    const singleValidated = validateAndSanitizeGameTurnResponse(
      {
        characterResponse: { characterId: 'ben', emotion: 'invalid_emotion', text: '  Na?  ' },
        relationshipUpdates: [
          { characterId: 'anna', change: 5, reason: 'Freundliche Begrüßung' },
          { characterId: 'narrator', change: 10, reason: 'Ungültig für Narrator' },
        ],
        sceneGoalReached: false,
      },
      activeIds,
      aliasMap
    );

    expect(singleValidated).not.toBeNull();
    expect(singleValidated!.characterResponses).toEqual([
      { characterId: '22222222-2222-2222-2222-222222222222', emotion: 'idle', text: 'Na?' },
    ]);
    expect(singleValidated!.relationshipUpdates).toEqual([
      { characterId: '11111111-1111-1111-1111-111111111111', change: 5, reason: 'Freundliche Begrüßung' },
    ]);

    // Legacy array fallback is strictly capped to 1 speaker and skips hallucinated entries
    const legacyValidated = validateAndSanitizeGameTurnResponse(
      {
        characterResponses: [
          { characterId: 'hallucinated', emotion: 'idle', text: 'Ignorieren.' },
          { characterId: 'anna', emotion: 'happy', text: 'Hallo!' },
          { characterId: 'ben', emotion: 'angry', text: 'Zweiter Sprecher wird abgeschnitten.' },
        ],
        sceneGoalReached: false,
      },
      activeIds,
      aliasMap
    );

    expect(legacyValidated).not.toBeNull();
    expect(legacyValidated!.characterResponses).toEqual([
      { characterId: '11111111-1111-1111-1111-111111111111', emotion: 'happy', text: 'Hallo!' },
    ]);
  });

  it('formats a dedicated <player> prompt block and returns empty string when unset', () => {
    expect(formatPlayerPrompt(null)).toBe('');
    expect(formatPlayerPrompt(undefined)).toBe('');
    expect(formatPlayerPrompt({ name: '   ', defaultDescription: 'x' })).toBe('');

    const block = formatPlayerPrompt({
      name: 'Spark',
      defaultDescription: 'Ein geheimnisvoller Wanderer.',
      lore: 'Trägt ein blaues Amulett.',
    });

    expect(block).toContain('<player name="Spark">');
    expect(block).toContain('</player>');
    expect(block).toContain('"Player", "Spieler", "User", or "Spark"');
    expect(block).toContain('<description>\n    Ein geheimnisvoller Wanderer.\n  </description>');
    expect(block).toContain('<lore>\n    Trägt ein blaues Amulett.\n  </lore>');
    expect(block).toContain('NEVER generate dialogue, thoughts, or characterResponses on behalf of "Spark"');
  });

  it('isolates storyLog memories strictly to witnesses (presentCharacterIds + legacy fallback)', () => {
    const log: StoryLogEntry[] = [
      {
        id: 'e1',
        sceneName: 'Geheimes Treffen',
        locationName: 'Keller',
        charactersInvolved: ['Anna'],
        presentCharacterIds: ['id-anna'],
        summary: 'Anna verriet Spark das Passwort.',
        importance: 'critical',
        timestamp: 1,
      },
      {
        id: 'e2',
        sceneName: 'Marktplatz',
        locationName: 'Zentrum',
        charactersInvolved: ['Ben'],
        presentCharacterIds: ['id-ben'],
        summary: 'Ben kaufte eine Karte.',
        importance: 'major',
        timestamp: 2,
      },
      {
        id: 'e3',
        sceneName: 'Alte Taverne (Legacy Save)',
        locationName: 'Hafen',
        charactersInvolved: ['Anna', 'Clara'],
        summary: 'Legacy-Szene ohne presentCharacterIds.',
        importance: 'major',
        timestamp: 3,
      },
    ];

    const annaMemories = getCharacterKnownMemories({ id: 'id-anna', name: 'Anna (Umbenannt)' }, log);
    // e1 matched via presentCharacterIds even though name changed; e2 excluded; e3 excluded because renamed & no refId
    expect(annaMemories.map(m => m.id)).toEqual(['e1']);

    const claraMemories = getCharacterKnownMemories({ id: 'id-clara', name: 'Clara' }, log);
    // Legacy fallback via charactersInvolved name match
    expect(claraMemories.map(m => m.id)).toEqual(['e3']);

    const benMemories = getCharacterKnownMemories({ id: 'id-ben', name: 'Ben' }, log);
    expect(benMemories.map(m => m.id)).toEqual(['e2']);
    expect(benMemories.some(m => m.id === 'e1')).toBe(false);
  });

  it('prioritizes critical memories and preserves chronological order when capped', () => {
    const log: StoryLogEntry[] = Array.from({ length: 8 }, (_, idx) => ({
      id: `e${idx + 1}`,
      sceneName: `Szene ${idx + 1}`,
      locationName: 'Ort',
      charactersInvolved: ['Anna'],
      presentCharacterIds: ['id-anna'],
      summary: `Event ${idx + 1}`,
      importance: idx === 0 || idx === 2 ? 'critical' : 'major',
      timestamp: idx + 1,
    }));

    const memories = getCharacterKnownMemories({ id: 'id-anna', name: 'Anna' }, log, 4);
    expect(memories.map(m => m.id)).toEqual(['e1', 'e3', 'e7', 'e8']);
  });

  it('renders per-character <known_memories> blocks and explicit empty marker when storyLog exists', () => {
    const output = formatActiveCharactersPrompt(
      [
        {
          id: 'id-anna',
          alias: 'anna',
          name: 'Anna',
          basePersona: 'Aufmerksam.',
          aiInstructions: '',
          lore: '',
          relContext: '',
          sceneRole: '',
          knownMemories: [
            {
              id: 'e1',
              sceneName: 'Keller',
              locationName: 'Burg',
              charactersInvolved: ['Anna'],
              presentCharacterIds: ['id-anna'],
              summary: 'Anna fand den Schlüssel.',
              timestamp: 1,
            },
          ],
        },
        {
          id: 'id-ben',
          alias: 'ben',
          name: 'Ben',
          basePersona: 'Skeptisch.',
          aiInstructions: '',
          lore: '',
          relContext: '',
          sceneRole: '',
          knownMemories: [],
        },
      ],
      { hasStoryLog: true }
    );

    expect(output).toContain('<known_memories for="Anna">\n    - [Keller @ Burg] Anna fand den Schlüssel.\n  </known_memories>');
    expect(output).toContain('<known_memories for="Ben">\n    None yet (was not present in any previously logged scene).\n  </known_memories>');
  });

  it('aborts slow requests in fetchWithTimeout with a clear timeout error', async () => {
    const hangingFetch: typeof fetch = (_url, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('The operation was aborted.');
          err.name = 'AbortError';
          reject(err);
        });
      });

    await expect(fetchWithTimeout('http://localhost:11434/api/generate', { method: 'POST' }, 25, hangingFetch))
      .rejects.toThrow(/Zeitüberschreitung/);

    const okFetch: typeof fetch = async () => new Response('{"ok":true}', { status: 200 });
    const res = await fetchWithTimeout('http://localhost:11434/api/generate', { method: 'POST' }, 1000, okFetch);
    expect(res.ok).toBe(true);
  });

  it('builds strictly alternating multi-turn OpenAI/llama.cpp messages with full scene history', () => {
    const chars = [
      { id: 'u1', name: 'Elara' },
      { id: 'u2', name: 'Marcus' },
    ];
    const aliasMap = createCharacterAliasMap(chars);
    const msgs = buildOpenAiTurnMessages({
      systemPrompt: 'SYSTEM WORLD & RULES',
      schema: { type: 'OBJECT' as any, properties: {} },
      sceneDescription: 'Ihr steht im Gasthaus.',
      allCharacters: chars,
      aliasMap,
      playerDisplayLabel: 'Spark (Player)',
      history: [
        { sender: 'system', text: 'Ihr steht im Gasthaus.', timestamp: 1 },
        { sender: 'user', text: 'Ich lege den Schlüssel auf den Tisch.', timestamp: 2 },
        { sender: 'model', characterId: 'u1', emotion: 'shocked', text: 'Woher hast du den?', timestamp: 3 },
        { sender: 'model', characterId: 'u2', emotion: 'thoughtful', text: 'Das ist der alte Kellerschlüssel.', timestamp: 4 },
      ],
      turnDirectiveBlock: 'CURRENT PLAYER INPUT (Spark (Player)):\n"Ich habe ihn im Brunnen gefunden."',
    });

    expect(msgs[0].role).toBe('system');
    expect(msgs[0].content).toContain('SYSTEM WORLD & RULES');
    expect(msgs[0].content).toContain('strictly valid JSON');
    // Strict alternation after system: user -> assistant -> user (inserted between consecutive NPCs) -> assistant -> user
    expect(msgs.map(m => m.role)).toEqual(['system', 'user', 'assistant', 'user', 'assistant', 'user']);
    expect(msgs[1].content).toContain('Ich lege den Schlüssel auf den Tisch.');
    expect(JSON.parse(msgs[2].content).characterResponse).toEqual({
      characterId: 'elara',
      emotion: 'shocked',
      text: 'Woher hast du den?',
    });
    expect(JSON.parse(msgs[4].content).characterResponse.characterId).toBe('marcus');
    expect(msgs[5].content).toContain('Ich habe ihn im Brunnen gefunden.');
  });
});
