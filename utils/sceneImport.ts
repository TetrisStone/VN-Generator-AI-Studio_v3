import { Chapter, Character, CompanionEffectAction, Scene, SceneCharacterConfig, SceneEffect } from '../types';

export type CharacterMatchSource = 'id' | 'name' | 'unmatched';
export type ChapterMatchSource = 'id' | 'name' | 'missing' | 'none';
export type DuplicateIdStrategy = 'overwrite' | 'new_id';

export interface ImportedCharacterMapping {
  index: number;
  rawCharacterId?: string;
  rawName?: string;
  roleInScene: string;
  startOnStage?: boolean;
  matchedCharacterId: string | null;
  matchedCharacterName: string | null;
  matchSource: CharacterMatchSource;
}

export interface ParsedSceneDraft {
  index: number;
  id: string;
  hasExplicitId: boolean;
  existingSceneIdMatch: boolean;
  existingSceneName?: string;
  name: string;
  rawChapterId?: string;
  matchedChapterId?: string;
  chapterMatchSource: ChapterMatchSource;
  mapId?: string;
  order: number;
  isMainScene: boolean;
  isRepeatable: boolean;
  locationName?: string;
  backgroundSrc: string | null;
  introVideoSrc?: string | null;
  mapIconSrc?: string | null;
  bgmUrl?: string;
  description: string;
  aiInstructions?: string;
  sensoryDetails?: string;
  environmentDetails?: string;
  goal: string;
  characterMappings: ImportedCharacterMapping[];
  effects: SceneEffect[];
  unresolvedEffectTargets: string[];
  relevantFactionIds?: string[];
  relevantLocationIds?: string[];
}

export interface SceneImportParseResult {
  drafts: ParsedSceneDraft[];
  errors: string[];
}

export interface SceneDraftOverrides {
  chapterId?: string;
  duplicateStrategy?: DuplicateIdStrategy;
  /** Map from ImportedCharacterMapping.index -> resolved project Character.id (or '' to skip) */
  characterOverrides?: Record<number, string>;
}

function normalizeLookup(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function stripMarkdownCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/^```(?:json)?\s*\r?\n?([\s\S]*?)\r?\n?```$/i);
  return fenceMatch ? fenceMatch[1].trim() : trimmed;
}

function asOptionalString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  return value;
}

function asStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).map(s => s.trim());
}

function matchCharacter(
  rawId: string | undefined,
  rawName: string | undefined,
  characters: Character[]
): { character: Character | null; source: CharacterMatchSource } {
  if (rawId) {
    const byId = characters.find(c => c.id === rawId);
    if (byId) return { character: byId, source: 'id' };
  }

  if (rawName && rawName.trim()) {
    const trimmedLower = rawName.trim().toLowerCase();
    const exactName = characters.find(c => c.name.trim().toLowerCase() === trimmedLower);
    if (exactName) return { character: exactName, source: 'name' };

    const folded = normalizeLookup(rawName);
    const foldedMatch = characters.find(c => normalizeLookup(c.name) === folded);
    if (foldedMatch) return { character: foldedMatch, source: 'name' };
  }

  return { character: null, source: 'unmatched' };
}

function matchChapter(
  rawChapterId: string | undefined,
  chapters: Chapter[]
): { chapterId: string | undefined; source: ChapterMatchSource } {
  if (!rawChapterId || !rawChapterId.trim()) {
    return { chapterId: chapters[0]?.id, source: 'none' };
  }
  const cleaned = rawChapterId.trim();
  const byId = chapters.find(c => c.id === cleaned);
  if (byId) return { chapterId: byId.id, source: 'id' };

  const folded = normalizeLookup(cleaned);
  const byName = chapters.find(c => normalizeLookup(c.name) === folded);
  if (byName) return { chapterId: byName.id, source: 'name' };

  return { chapterId: undefined, source: 'missing' };
}

const COMPANION_ACTIONS = new Set<CompanionEffectAction>(['join', 'leave', 'unavailable', 'available']);

function parseEffects(raw: Record<string, unknown>): SceneEffect[] {
  const map = new Map<string, SceneEffect>();

  if (Array.isArray(raw.effects)) {
    for (const item of raw.effects) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const targetId = typeof obj.targetId === 'string' ? obj.targetId.trim() : '';
      if (!targetId) continue;

      if (obj.type === 'companion') {
        const action = typeof obj.action === 'string' && COMPANION_ACTIONS.has(obj.action as CompanionEffectAction)
          ? (obj.action as CompanionEffectAction)
          : null;
        if (action) {
          const reason = typeof obj.reason === 'string' ? obj.reason : undefined;
          map.set(`companion:${targetId}`, {
            type: 'companion',
            targetId,
            action,
            ...(reason !== undefined ? { reason } : {}),
          });
        }
        continue;
      }

      const type = obj.type === 'transition' ? 'transition' : obj.type === 'scene' ? 'scene' : null;
      const action = obj.action === 'unlock' || obj.action === 'lock' ? obj.action : null;
      if (type && action) {
        map.set(`${type}:${targetId}`, { type, targetId, action });
      }
    }
  }

  const unlocks = asStringArray(raw.unlocksScenes);
  if (unlocks) {
    for (const targetId of unlocks) {
      map.set(`scene:${targetId}`, { type: 'scene', targetId, action: 'unlock' });
    }
  }

  const locks = asStringArray(raw.locksScenes);
  if (locks) {
    for (const targetId of locks) {
      map.set(`scene:${targetId}`, { type: 'scene', targetId, action: 'lock' });
    }
  }

  return Array.from(map.values());
}

function parseCharacterEntries(
  raw: Record<string, unknown>,
  projectCharacters: Character[]
): ImportedCharacterMapping[] {
  const combined: unknown[] = [];
  if (Array.isArray(raw.characters)) combined.push(...raw.characters);
  if (Array.isArray(raw.characterInstructions)) combined.push(...raw.characterInstructions);

  const mappings: ImportedCharacterMapping[] = [];
  for (let i = 0; i < combined.length; i++) {
    const entry = combined[i];
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const rawCharacterId = asOptionalString(obj.characterId) ?? asOptionalString(obj.id);
    const rawName = asOptionalString(obj.name) ?? asOptionalString(obj.characterName);
    const roleInScene =
      asOptionalString(obj.roleInScene) ??
      asOptionalString(obj.role) ??
      asOptionalString(obj.instructions) ??
      '';
    const startOnStage = typeof obj.startOnStage === 'boolean' ? obj.startOnStage : undefined;

    const { character, source } = matchCharacter(rawCharacterId, rawName, projectCharacters);
    mappings.push({
      index: mappings.length,
      rawCharacterId: rawCharacterId?.trim() || undefined,
      rawName: rawName?.trim() || undefined,
      roleInScene,
      ...(startOnStage !== undefined ? { startOnStage } : {}),
      matchedCharacterId: character?.id ?? null,
      matchedCharacterName: character?.name ?? null,
      matchSource: source,
    });
  }

  return mappings;
}

export function parseSceneImportJson(
  rawInput: string,
  context: {
    existingScenes: Scene[];
    characters: Character[];
    chapters: Chapter[];
  }
): SceneImportParseResult {
  const cleaned = stripMarkdownCodeFence(rawInput);
  if (!cleaned) {
    return { drafts: [], errors: ['Kein JSON-Inhalt vorhanden.'] };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { drafts: [], errors: [`Ungültiges JSON: ${msg}`] };
  }

  let rawItems: unknown[];
  if (Array.isArray(parsed)) {
    rawItems = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.scenes)) {
      rawItems = obj.scenes;
    } else {
      rawItems = [obj];
    }
  } else {
    return { drafts: [], errors: ['JSON muss ein Szenen-Objekt oder ein Array aus Szenen sein.'] };
  }

  if (rawItems.length === 0) {
    return { drafts: [], errors: ['Das JSON enthält keine Szenen.'] };
  }

  const errors: string[] = [];
  const drafts: ParsedSceneDraft[] = [];

  // Pre-collect all explicit IDs in this batch so cross-references within the same import aren't flagged as unresolved
  const batchIds = new Set<string>();
  for (const item of rawItems) {
    if (item && typeof item === 'object') {
      const id = asOptionalString((item as Record<string, unknown>).id)?.trim();
      if (id) batchIds.add(id);
    }
  }
  const existingSceneById = new Map(context.existingScenes.map(s => [s.id, s]));

  rawItems.forEach((item, idx) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      errors.push(`Eintrag #${idx + 1} ist kein gültiges Objekt.`);
      return;
    }

    const obj = item as Record<string, unknown>;
    const name = asOptionalString(obj.name)?.trim();
    if (!name) {
      errors.push(`Eintrag #${idx + 1} hat keinen gültigen Namen ("name").`);
      return;
    }

    const explicitId = asOptionalString(obj.id)?.trim();
    const id = explicitId || crypto.randomUUID();
    const existingScene = existingSceneById.get(id);

    const rawChapterId = asOptionalString(obj.chapterId)?.trim();
    const chapterMatch = matchChapter(rawChapterId, context.chapters);
    const effects = parseEffects(obj);

    const unresolvedEffectTargets = effects
      .filter(e => e.type === 'scene' && !existingSceneById.has(e.targetId) && !batchIds.has(e.targetId))
      .map(e => e.targetId);

    const orderVal = typeof obj.order === 'number' && Number.isFinite(obj.order)
      ? obj.order
      : context.existingScenes.length + drafts.length + 1;

    drafts.push({
      index: drafts.length,
      id,
      hasExplicitId: Boolean(explicitId),
      existingSceneIdMatch: Boolean(existingScene),
      existingSceneName: existingScene?.name,
      name,
      rawChapterId,
      matchedChapterId: chapterMatch.chapterId,
      chapterMatchSource: chapterMatch.source,
      mapId: asOptionalString(obj.mapId)?.trim() || undefined,
      order: orderVal,
      isMainScene: typeof obj.isMainScene === 'boolean' ? obj.isMainScene : true,
      isRepeatable: typeof obj.isRepeatable === 'boolean' ? obj.isRepeatable : false,
      locationName: asOptionalString(obj.locationName),
      backgroundSrc: typeof obj.backgroundSrc === 'string' ? obj.backgroundSrc : null,
      introVideoSrc: typeof obj.introVideoSrc === 'string' ? obj.introVideoSrc : null,
      mapIconSrc: typeof obj.mapIconSrc === 'string' ? obj.mapIconSrc : null,
      bgmUrl: asOptionalString(obj.bgmUrl),
      description: asOptionalString(obj.description) ?? '',
      aiInstructions: asOptionalString(obj.aiInstructions),
      sensoryDetails: asOptionalString(obj.sensoryDetails),
      environmentDetails: asOptionalString(obj.environmentDetails),
      goal: asOptionalString(obj.goal) ?? '',
      characterMappings: parseCharacterEntries(obj, context.characters),
      effects,
      unresolvedEffectTargets,
      relevantFactionIds: asStringArray(obj.relevantFactionIds),
      relevantLocationIds: asStringArray(obj.relevantLocationIds),
    });
  });

  return { drafts, errors };
}

export function buildSceneFromDraft(
  draft: ParsedSceneDraft,
  overrides: SceneDraftOverrides = {}
): Scene {
  const finalId =
    draft.existingSceneIdMatch && overrides.duplicateStrategy === 'new_id'
      ? crypto.randomUUID()
      : draft.id;

  const resolvedChars: SceneCharacterConfig[] = [];
  const seenCharIds = new Set<string>();

  for (const mapping of draft.characterMappings) {
    const overrideCharId = overrides.characterOverrides?.[mapping.index];
    const resolvedId =
      overrideCharId !== undefined
        ? overrideCharId.trim() || null
        : mapping.matchedCharacterId;

    if (!resolvedId) continue;

    if (seenCharIds.has(resolvedId)) {
      const existing = resolvedChars.find(c => c.characterId === resolvedId);
      if (existing && mapping.roleInScene) {
        existing.roleInScene = existing.roleInScene
          ? `${existing.roleInScene}\n\n${mapping.roleInScene}`
          : mapping.roleInScene;
      }
      if (existing && mapping.startOnStage) {
        existing.startOnStage = true;
      }
      continue;
    }

    seenCharIds.add(resolvedId);
    resolvedChars.push({
      characterId: resolvedId,
      roleInScene: mapping.roleInScene,
      ...(mapping.startOnStage !== undefined ? { startOnStage: mapping.startOnStage } : {}),
    });
  }

  const finalChapterId =
    overrides.chapterId !== undefined
      ? overrides.chapterId || undefined
      : draft.matchedChapterId ?? draft.rawChapterId;

  const scene: Scene = {
    id: finalId,
    chapterId: finalChapterId,
    mapId: draft.mapId,
    name: draft.name,
    order: draft.order,
    isMainScene: draft.isMainScene,
    locationName: draft.locationName,
    backgroundSrc: draft.backgroundSrc,
    introVideoSrc: draft.introVideoSrc,
    description: draft.description,
    aiInstructions: draft.aiInstructions,
    sensoryDetails: draft.sensoryDetails,
    environmentDetails: draft.environmentDetails,
    goal: draft.goal,
    characters: resolvedChars,
    effects: draft.effects,
    mapIconSrc: draft.mapIconSrc,
    isRepeatable: draft.isRepeatable,
    bgmUrl: draft.bgmUrl,
    relevantFactionIds: draft.relevantFactionIds,
    relevantLocationIds: draft.relevantLocationIds,
  };

  return scene;
}

export function serializeSceneForExport(scene: Scene, characters: Character[]): string {
  const charById = new Map(characters.map(c => [c.id, c]));
  const unlocksScenes = (scene.effects || [])
    .filter(e => e.type === 'scene' && e.action === 'unlock')
    .map(e => e.targetId);
  const locksScenes = (scene.effects || [])
    .filter(e => e.type === 'scene' && e.action === 'lock')
    .map(e => e.targetId);

  const exportPayload = {
    id: scene.id,
    name: scene.name,
    chapterId: scene.chapterId ?? '',
    order: scene.order,
    isMainScene: scene.isMainScene !== false,
    isRepeatable: Boolean(scene.isRepeatable),
    locationName: scene.locationName ?? '',
    unlocksScenes,
    locksScenes,
    effects: scene.effects ?? [],
    description: scene.description,
    aiInstructions: scene.aiInstructions ?? '',
    sensoryDetails: scene.sensoryDetails ?? '',
    environmentDetails: scene.environmentDetails ?? '',
    goal: scene.goal,
    characterInstructions: (scene.characters || []).map(sc => ({
      characterId: sc.characterId,
      name: charById.get(sc.characterId)?.name ?? '',
      roleInScene: sc.roleInScene ?? '',
      ...(sc.startOnStage ? { startOnStage: true } : {}),
    })),
  };

  return JSON.stringify(exportPayload, null, 2);
}
