import type {
  Character,
  DungeonNpcPlacement,
  DungeonPropPlacement,
  DungeonZone,
  RPGState,
  Scene,
} from '../types';

export type DungeonInteractionAction =
  | { kind: 'story_scene'; sceneId: string }
  | {
      kind: 'bark';
      speakerName: string;
      speakerColor?: string;
      portraitSrc?: string | null;
      lines: string[];
    }
  | {
      kind: 'ai_chat';
      npc: DungeonNpcPlacement;
      character?: Character;
      speakerName: string;
      speakerRole?: string;
      speakerColor?: string;
      portraitSrc?: string | null;
    }
  | { kind: 'none' };

/**
 * Canonical playability check for a VN story scene given the current RPGState.
 * Shared across World Map character spots, NPCs, Props, and Event Zones.
 */
export function isScenePlayable(
  scene: Scene | undefined,
  allScenes: Scene[],
  rpgState?: Pick<RPGState, 'completedSceneIds' | 'unlockedIds' | 'hiddenIds'>
): boolean {
  if (!scene) return false;
  if (!rpgState) return true;

  const isCompleted = rpgState.completedSceneIds.includes(scene.id);
  if (isCompleted && !scene.isRepeatable) return false;
  if (rpgState.hiddenIds.includes(scene.id)) return false;

  const isLockedByOthers = allScenes.some(other =>
    other.effects?.some(u => u.type === 'scene' && u.targetId === scene.id && u.action === 'unlock')
  );
  const isUnlocked = rpgState.unlockedIds.includes(scene.id);

  return !isLockedByOthers || isUnlocked;
}

/** Clean non-empty dialogue lines from a raw line array. */
export function normalizeDialogueLines(lines?: string[]): string[] {
  if (!lines || lines.length === 0) return [];
  return lines.map(l => l.trim()).filter(Boolean);
}

/** Resolve the currently playable VN story scene (if any) for a placed NPC or project character. */
export function resolvePlayableSceneForNpc(
  npc: DungeonNpcPlacement,
  scenes: Scene[],
  rpgState?: Pick<RPGState, 'completedSceneIds' | 'unlockedIds' | 'hiddenIds'>
): Scene | null {
  if (npc.kind === 'enemy') return null;

  // Backward compatibility: if sceneTriggerMode is unset, honor legacy npc.sceneId
  const mode = npc.sceneTriggerMode ?? (npc.sceneId ? 'fixed' : 'none');

  if (mode === 'none') return null;

  if (mode === 'fixed') {
    if (!npc.sceneId) return null;
    const sc = scenes.find(s => s.id === npc.sceneId);
    return isScenePlayable(sc, scenes, rpgState) ? sc! : null;
  }

  if (mode === 'auto_character' && npc.characterId) {
    const candidates = scenes.filter(s =>
      s.characters.some(c => c.characterId === npc.characterId)
    );
    const playable = candidates.find(s => isScenePlayable(s, scenes, rpgState));
    return playable ?? null;
  }

  return null;
}

/** Resolve the display identity (name, color, portrait) of a placed NPC or project character. */
export function resolveNpcIdentity(
  npc: DungeonNpcPlacement,
  characters: Character[],
  fallbackName = 'Dorfbewohner'
): {
  character?: Character;
  speakerName: string;
  speakerRole?: string;
  speakerColor: string;
  portraitSrc: string | null;
} {
  const character = npc.characterId ? characters.find(c => c.id === npc.characterId) : undefined;
  if (character) {
    return {
      character,
      speakerName: npc.npcName?.trim() || character.name,
      speakerRole: npc.npcRole?.trim() || undefined,
      speakerColor: character.rpgColor || '#38bdf8',
      portraitSrc: character.imageSrc ?? null,
    };
  }
  return {
    speakerName: npc.npcName?.trim() || fallbackName,
    speakerRole: npc.npcRole?.trim() || undefined,
    speakerColor: '#38bdf8',
    portraitSrc: npc.npcPortraitSrc ?? null,
  };
}

/**
 * Determine what happens when the player talks to a neutral NPC or character in Play Mode:
 * 1. Active playable Story Scene -> VN Scene
 * 2. Fallback dialogueMode === 'ai_chat' -> In-World RPG AI Chat
 * 3. Fallback bark lines -> In-World RPG Bark Box
 * 4. Otherwise -> 'none'
 */
export function resolveNpcInteraction(
  npc: DungeonNpcPlacement,
  scenes: Scene[],
  characters: Character[],
  rpgState?: Pick<RPGState, 'completedSceneIds' | 'unlockedIds' | 'hiddenIds'>,
  fallbackName = 'Dorfbewohner'
): DungeonInteractionAction {
  const storyScene = resolvePlayableSceneForNpc(npc, scenes, rpgState);
  if (storyScene) {
    return { kind: 'story_scene', sceneId: storyScene.id };
  }

  const identity = resolveNpcIdentity(npc, characters, fallbackName);
  const lines = normalizeDialogueLines(npc.barkLines);
  const dialogueMode = npc.dialogueMode ?? (lines.length > 0 ? 'bark' : 'none');

  if (dialogueMode === 'ai_chat') {
    return {
      kind: 'ai_chat',
      npc,
      character: identity.character,
      speakerName: identity.speakerName,
      speakerRole: identity.speakerRole,
      speakerColor: identity.speakerColor,
      portraitSrc: identity.portraitSrc,
    };
  }

  if (dialogueMode === 'bark' && lines.length > 0) {
    return {
      kind: 'bark',
      speakerName: identity.speakerName,
      speakerColor: identity.speakerColor,
      portraitSrc: identity.portraitSrc,
      lines,
    };
  }

  return { kind: 'none' };
}

/** Resolve interaction for a placed building or prop (active story scene first, then inspectLines). */
export function resolvePropInteraction(
  prop: DungeonPropPlacement,
  scenes: Scene[],
  rpgState?: Pick<RPGState, 'completedSceneIds' | 'unlockedIds' | 'hiddenIds'>,
  fallbackLabel = 'Objekt'
): DungeonInteractionAction {
  if (prop.sceneId) {
    const sc = scenes.find(s => s.id === prop.sceneId);
    if (isScenePlayable(sc, scenes, rpgState)) {
      return { kind: 'story_scene', sceneId: sc!.id };
    }
  }
  const lines = normalizeDialogueLines(prop.inspectLines);
  if (lines.length > 0) {
    return {
      kind: 'bark',
      speakerName: prop.label?.trim() || fallbackLabel,
      speakerColor: '#fbbf24',
      portraitSrc: null,
      lines,
    };
  }
  return { kind: 'none' };
}

/** Resolve an event zone trigger (active story scene first, then optional once-per-visit bark). */
export function resolveZoneEvent(
  zone: DungeonZone,
  scenes: Scene[],
  characters: Character[],
  rpgState?: Pick<RPGState, 'completedSceneIds' | 'unlockedIds' | 'hiddenIds'>,
  triggeredBarkZoneIds?: Set<string>
): DungeonInteractionAction {
  if (zone.kind !== 'event') return { kind: 'none' };

  if (zone.sceneId) {
    const sc = scenes.find(s => s.id === zone.sceneId);
    if (isScenePlayable(sc, scenes, rpgState)) {
      return { kind: 'story_scene', sceneId: sc!.id };
    }
  }

  const lines = normalizeDialogueLines(zone.barkLines);
  if (lines.length > 0) {
    const once = zone.eventOncePerVisit !== false;
    if (once && triggeredBarkZoneIds?.has(zone.id)) {
      return { kind: 'none' };
    }
    const char = zone.barkCharacterId
      ? characters.find(c => c.id === zone.barkCharacterId)
      : undefined;
    return {
      kind: 'bark',
      speakerName: zone.barkSpeakerName?.trim() || char?.name || zone.label?.trim() || 'Hinweis',
      speakerColor: char?.rpgColor || '#fbbf24',
      portraitSrc: char?.imageSrc ?? null,
      lines,
    };
  }

  return { kind: 'none' };
}

/**
 * Build a synthetic Scene + Character list for In-World RPG AI Chat via generateGameTurn().
 * - For project characters: preserves their real Character entry (personality, lore, relationship, storyLog memory).
 * - For standalone village NPCs: creates a temporary Character entry from npcName/npcRole/npcDescription/npcAiInstructions.
 */
export function buildVillageChatContext(params: {
  npc: DungeonNpcPlacement;
  allCharacters: Character[];
  dungeonName: string;
  sectionName: string;
  fallbackName?: string;
}): { scene: Scene; characters: Character[]; activeCharacterId: string } {
  const { npc, allCharacters, dungeonName, sectionName, fallbackName = 'Dorfbewohner' } = params;
  const realChar = npc.characterId ? allCharacters.find(c => c.id === npc.characterId) : undefined;

  const locationLabel = sectionName && sectionName !== dungeonName
    ? `${dungeonName} — ${sectionName}`
    : dungeonName || 'Dorf';

  if (realChar) {
    const roleHint = npc.npcRole?.trim() || `Begegnet dem Spieler vor Ort (${locationLabel})`;
    const scene: Scene = {
      id: `village_chat_${npc.id}`,
      name: `Gespräch in ${locationLabel}`,
      locationName: locationLabel,
      backgroundSrc: null,
      description: `Der Spieler spricht direkt vor Ort in ${locationLabel} mit ${realChar.name}.`,
      aiInstructions:
        'Dies ist ein lockeres, direktes In-World-RPG-Gespräch vor Ort (keine große Story-Szene). ' +
        'Antworte prägnant und natürlich in 1–3 Sätzen im Charakter. Setze sceneGoalReached immer auf false.',
      goal: 'Freies Gespräch im Dorf ohne festen Szenenabschluss.',
      characters: [{ characterId: realChar.id, roleInScene: roleHint, startOnStage: true }],
    };
    return { scene, characters: allCharacters, activeCharacterId: realChar.id };
  }

  // Standalone village NPC
  const syntheticId = `village_npc_${npc.id}`;
  const npcName = npc.npcName?.trim() || fallbackName;
  const npcRole = npc.npcRole?.trim();
  const descParts = [
    npcRole ? `Rolle: ${npcRole}.` : '',
    npc.npcDescription?.trim() || `${npcName} hält sich in ${locationLabel} auf und unterhält sich mit Reisenden.`,
  ].filter(Boolean);

  const syntheticChar: Character = {
    id: syntheticId,
    name: npcName,
    defaultDescription: descParts.join(' '),
    aiInstructions: npc.npcAiInstructions?.trim() || undefined,
    rpgColor: '#38bdf8',
    imageSrc: npc.npcPortraitSrc ?? null,
    mapSpriteSrc: null,
  };

  const scene: Scene = {
    id: `village_chat_${npc.id}`,
    name: `Gespräch mit ${npcName}`,
    locationName: locationLabel,
    backgroundSrc: null,
    description: `Der Spieler spricht in ${locationLabel} mit ${npcName}${npcRole ? ` (${npcRole})` : ''}.`,
    aiInstructions:
      'Dies ist ein direktes RPG-Dorfgespräch vor Ort. Antworte kurz, lebendig und passend zur Rolle des Dorf-NPCs (1–3 Sätze). ' +
      'Setze sceneGoalReached immer auf false.',
    goal: 'Freies Dorfgespräch ohne festen Szenenabschluss.',
    characters: [{ characterId: syntheticId, roleInScene: npcRole || 'Dorfbewohner', startOnStage: true }],
  };

  return {
    scene,
    characters: [...allCharacters, syntheticChar],
    activeCharacterId: syntheticId,
  };
}
