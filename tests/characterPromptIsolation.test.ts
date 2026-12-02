import { describe, expect, it } from 'vitest';
import {
  createCharacterAliasMap,
  formatActiveCharactersPrompt,
  formatPlayerPrompt,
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

  it('maps characterResponses and relationshipUpdates from aliases back to real UUIDs', () => {
    const chars = [
      { id: '11111111-1111-1111-1111-111111111111', name: 'Anna' },
      { id: '22222222-2222-2222-2222-222222222222', name: 'Ben' },
    ];
    const aliasMap = createCharacterAliasMap(chars);
    const activeIds = chars.map(c => c.id);

    const validated = validateAndSanitizeGameTurnResponse(
      {
        characterResponses: [
          { characterId: 'anna', emotion: 'happy', text: 'Hallo!' },
          { characterId: 'ben', emotion: 'invalid_emotion', text: 'Na?' },
          { characterId: 'narrator', emotion: 'idle', text: 'Stille.' },
          { characterId: 'hallucinated', emotion: 'idle', text: 'Ignorieren.' },
        ],
        relationshipUpdates: [
          { characterId: 'anna', change: 5, reason: 'Freundliche Begrüßung' },
          { characterId: 'narrator', change: 10, reason: 'Ungültig für Narrator' },
        ],
        sceneGoalReached: false,
      },
      activeIds,
      aliasMap
    );

    expect(validated).not.toBeNull();
    expect(validated!.characterResponses).toEqual([
      { characterId: '11111111-1111-1111-1111-111111111111', emotion: 'happy', text: 'Hallo!' },
      { characterId: '22222222-2222-2222-2222-222222222222', emotion: 'idle', text: 'Na?' },
      { characterId: 'narrator', emotion: 'idle', text: 'Stille.' },
    ]);
    expect(validated!.relationshipUpdates).toEqual([
      { characterId: '11111111-1111-1111-1111-111111111111', change: 5, reason: 'Freundliche Begrüßung' },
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
});
