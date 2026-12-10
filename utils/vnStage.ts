import { Character, ChatMessage, Scene } from '../types';

export const MAX_STAGE_CHARACTERS = 3;

export function hasPortraitImage(
  c: Pick<Character, 'imageSrc' | 'emotions' | 'rig2dSrc'> | null | undefined
): boolean {
  if (!c) return false;
  return !!c.rig2dSrc || !!c.imageSrc || !!(c.emotions && Object.values(c.emotions).some(v => !!v));
}

export function getMaxInitialStageNpcSlots(
  playerCharacter: Pick<Character, 'showPlayerPortraitInScene' | 'imageSrc' | 'emotions' | 'rig2dSrc'> | null | undefined,
  maxSlots: number = MAX_STAGE_CHARACTERS
): number {
  const showPlayer = !!(playerCharacter && playerCharacter.showPlayerPortraitInScene && hasPortraitImage(playerCharacter));
  return showPlayer ? Math.max(0, maxSlots - 1) : maxSlots;
}

export interface StageLayoutInput {
  scene: Pick<Scene, 'characters'> | null | undefined;
  activeNpcCharacters: ReadonlyArray<Character>;
  playerCharacter?: Character | null;
  history: ReadonlyArray<ChatMessage>;
  maxSlots?: number;
}

export interface StageLayoutResult {
  /** Characters currently visible on stage (at most maxSlots, default 3). */
  stageCharacters: Character[];
  /** ID of the currently highlighted speaking character, or null if neutral (narrator/system/no speaker). */
  activeSpeakerId: string | null;
}

/**
 * Deterministically computes which characters (up to `maxSlots`, default 3) are
 * currently visible on the VN stage and which character has foreground speaker focus.
 *
 * Rules:
 * - At scene start: uses NPCs explicitly marked with `startOnStage: true` (up to the
 *   available NPC slot limit). If none are marked, falls back to the first NPCs with portraits.
 * - As dialogue progresses through `history`:
 *   - If an already-visible NPC speaks, they stay in their current slot (no layout jumping).
 *   - If an off-stage NPC speaks and there is an open slot, they join the stage.
 *   - If all NPC slots are full, the off-stage speaker replaces the visible NPC who has
 *     gone the longest without speaking (LRU), keeping other positions stable.
 * - If `playerCharacter.showPlayerPortraitInScene` is enabled and the player has a portrait,
 *   the player keeps 1 dedicated slot while the remaining slots rotate among NPCs.
 */
export function computeStageLayout({
  scene,
  activeNpcCharacters,
  playerCharacter,
  history,
  maxSlots = MAX_STAGE_CHARACTERS,
}: StageLayoutInput): StageLayoutResult {
  const showPlayer = !!(
    playerCharacter &&
    playerCharacter.showPlayerPortraitInScene &&
    hasPortraitImage(playerCharacter)
  );
  const npcSlotLimit = showPlayer ? Math.max(0, maxSlots - 1) : maxSlots;

  const portraitNpcs = activeNpcCharacters.filter(hasPortraitImage);
  const npcById = new Map<string, Character>(portraitNpcs.map(c => [c.id, c]));

  const sceneCharConfigs = scene?.characters || [];
  const explicitlyMarkedIds = sceneCharConfigs
    .filter(sc => sc.startOnStage && npcById.has(sc.characterId))
    .map(sc => sc.characterId);

  const initialNpcIds: string[] = [];
  if (explicitlyMarkedIds.length > 0) {
    for (const id of explicitlyMarkedIds) {
      if (!initialNpcIds.includes(id) && initialNpcIds.length < npcSlotLimit) {
        initialNpcIds.push(id);
      }
    }
  } else {
    for (const npc of portraitNpcs) {
      if (initialNpcIds.length < npcSlotLimit) {
        initialNpcIds.push(npc.id);
      }
    }
  }

  // Track slots and last-spoken order (-1 for initial lineup, increasing >= 0 as they speak)
  const slots: string[] = [...initialNpcIds];
  const lastSpokenStep = new Map<string, number>();
  // Give earlier initial lineup members slightly higher priority if none have spoken yet,
  // so the last initial character rotates out first when a new speaker enters.
  initialNpcIds.forEach((id, idx) => {
    lastSpokenStep.set(id, -(idx + 1));
  });

  if (npcSlotLimit > 0) {
    history.forEach((msg, stepIdx) => {
      if (msg.sender !== 'model' || !msg.characterId) return;
      const speakerId = msg.characterId;
      if (!npcById.has(speakerId)) return;

      const existingIdx = slots.indexOf(speakerId);
      if (existingIdx !== -1) {
        lastSpokenStep.set(speakerId, stepIdx);
        return;
      }

      if (slots.length < npcSlotLimit) {
        slots.push(speakerId);
        lastSpokenStep.set(speakerId, stepIdx);
        return;
      }

      // Replace the least-recently-spoken character on stage
      let replaceIdx = 0;
      let oldestStep = Infinity;
      for (let i = 0; i < slots.length; i++) {
        const s = lastSpokenStep.get(slots[i]) ?? -Infinity;
        if (s < oldestStep) {
          oldestStep = s;
          replaceIdx = i;
        }
      }
      slots[replaceIdx] = speakerId;
      lastSpokenStep.set(speakerId, stepIdx);
    });
  }

  const stageCharacters: Character[] = slots
    .map(id => npcById.get(id))
    .filter((c): c is Character => !!c);

  if (showPlayer && playerCharacter) {
    stageCharacters.push(playerCharacter);
  }

  // Determine foreground speaker focus from the most recent chat message
  let activeSpeakerId: string | null = null;
  const lastMsg = history.length > 0 ? history[history.length - 1] : null;
  if (lastMsg) {
    if (lastMsg.sender === 'model' && lastMsg.characterId) {
      if (stageCharacters.some(c => c.id === lastMsg.characterId)) {
        activeSpeakerId = lastMsg.characterId;
      }
    } else if (lastMsg.sender === 'user' && showPlayer && playerCharacter) {
      activeSpeakerId = playerCharacter.id;
    }
  }

  return {
    stageCharacters,
    activeSpeakerId,
  };
}

export type DialogueSegmentType = 'speech' | 'action' | 'thought';

export interface DialogueSegment {
  type: DialogueSegmentType;
  text: string;
}

/**
 * Splits dialogue text into spoken speech, `*physical actions/stage directions*`,
 * and optionally `(silent thoughts)` (for player messages) so the UI can render
 * stage directions and silent thoughts visually distinct from spoken dialogue.
 */
export function parseDialogueSegments(
  text: string,
  options?: { parseThoughts?: boolean }
): DialogueSegment[] {
  if (!text) return [];
  const parseThoughts = !!options?.parseThoughts;

  // Match *action* (non-empty, single asterisk pair without leading/trailing spaces right inside)
  // and optionally (thought) when parseThoughts is enabled.
  const pattern = parseThoughts
    ? /\*([^*\n]+?)\*|\(([^()\n]+?)\)/g
    : /\*([^*\n]+?)\*/g;

  const segments: DialogueSegment[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(pattern)) {
    const matchIndex = match.index ?? 0;
    const actionContent = match[1];
    const thoughtContent = parseThoughts ? match[2] : undefined;

    const rawContent = actionContent ?? thoughtContent ?? '';
    if (!rawContent.trim()) {
      continue;
    }

    if (matchIndex > lastIndex) {
      segments.push({ type: 'speech', text: text.slice(lastIndex, matchIndex) });
    }

    if (actionContent !== undefined) {
      segments.push({ type: 'action', text: actionContent.trim() });
    } else if (thoughtContent !== undefined) {
      segments.push({ type: 'thought', text: thoughtContent.trim() });
    }

    lastIndex = matchIndex + match[0].length;
  }

  if (lastIndex < text.length) {
    segments.push({ type: 'speech', text: text.slice(lastIndex) });
  }

  return segments.length > 0 ? segments : [{ type: 'speech', text }];
}
