
import { Type, Schema } from "@google/genai";
import { Scene, Character, ChatMessage, AIResponse, WorldInfo, Chapter, StoryLogEntry, SceneCharacterConfig, Faction, WorldLocation, AssetItem } from "../types";

export const EMOTION_ENUM = ['idle', 'happy', 'angry', 'thoughtful', 'shy', 'sad', 'shocked', 'worried', 'pout', 'lustful'] as const;

const RESERVED_CHARACTER_ALIASES = new Set(['narrator', 'system', 'player', 'user']);

export interface CharacterAliasMap {
  idToAlias: Map<string, string>;
  aliasToId: Map<string, string>;
  resolveToRealId: (rawId: string) => string | null;
}

/**
 * Maps internal character IDs (typically UUIDs) to short, readable, unique
 * prompt aliases (e.g. "anna", "dr_karl", "wache_2") so the LLM never has to
 * disambiguate random 36-char UUIDs when selecting a speaker.
 */
export function createCharacterAliasMap(
  chars: ReadonlyArray<{ id: string; name: string }>
): CharacterAliasMap {
  const idToAlias = new Map<string, string>();
  const aliasToId = new Map<string, string>();
  const aliasLowerToId = new Map<string, string>();
  const nameLowerCounts = new Map<string, number>();
  const nameLowerToId = new Map<string, string>();
  const validRealIds = new Set<string>();

  for (const c of chars) {
    validRealIds.add(c.id);
    const normName = (c.name || '').trim().toLowerCase();
    if (normName) {
      nameLowerCounts.set(normName, (nameLowerCounts.get(normName) || 0) + 1);
      nameLowerToId.set(normName, c.id);
    }
  }

  for (const c of chars) {
    let base = (c.name || '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 24)
      .replace(/_+$/g, '');

    if (!base) base = 'char';
    if (RESERVED_CHARACTER_ALIASES.has(base)) base = `char_${base}`;

    let alias = base;
    let suffix = 2;
    while (aliasToId.has(alias) || RESERVED_CHARACTER_ALIASES.has(alias)) {
      alias = `${base}_${suffix++}`;
    }

    idToAlias.set(c.id, alias);
    aliasToId.set(alias, c.id);
    aliasLowerToId.set(alias.toLowerCase(), c.id);
  }

  const resolveToRealId = (rawId: string): string | null => {
    if (typeof rawId !== 'string') return null;
    const trimmed = rawId.trim();
    if (!trimmed) return null;

    const lower = trimmed.toLowerCase();
    if (lower === 'narrator') return 'narrator';
    if (lower === 'system') return 'system';

    const byAlias = aliasToId.get(trimmed) ?? aliasLowerToId.get(lower);
    if (byAlias) return byAlias;

    if (validRealIds.has(trimmed)) return trimmed;

    // Fallback: unambiguous exact character name match
    if (nameLowerCounts.get(lower) === 1) {
      return nameLowerToId.get(lower) ?? null;
    }

    return null;
  };

  return { idToAlias, aliasToId, resolveToRealId };
}

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function indentBlock(text: string, spaces: number = 4): string {
  const pad = ' '.repeat(spaces);
  return text
    .trim()
    .split(/\r?\n/)
    .map(line => (line.trim().length > 0 ? `${pad}${line.trimEnd()}` : ''))
    .join('\n');
}

export const OLLAMA_TIMEOUT_MS = 90_000;
export const CLOUD_TIMEOUT_MS = 65_000;
export const LOCAL_OPENAI_TIMEOUT_MS = 180_000;

/**
 * Wraps fetch with an AbortController timeout so local Ollama or remote API
 * calls never leave the UI hanging indefinitely.
 */
export async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  fetchImpl: typeof fetch = fetch
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      const secs = Math.max(1, Math.round(timeoutMs / 1000));
      throw new Error(`Zeitüberschreitung: Das Modell hat innerhalb von ${secs}s nicht geantwortet.`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export const DEFAULT_OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1';
export const DEFAULT_OPENROUTER_MODEL = 'google/gemini-2.5-flash';
export const LEGACY_INVALID_OPENROUTER_MODEL = 'nous-hermes/llama-3.1-70b';

export function isLocalEndpointUrl(rawUrl: string): boolean {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0' || host === '::1' || host === '[::1]';
  } catch {
    return /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?(\/|$)/i.test(trimmed);
  }
}

export interface ResolvedOpenAiConfig {
  baseUrl: string;
  endpointUrl: string;
  apiKey: string;
  model: string;
  isLocal: boolean;
  isOpenRouter: boolean;
  headers: Record<string, string>;
}

/**
 * Normalizes OpenAI-compatible provider settings (OpenRouter, Groq, Requesty, LM Studio, etc.):
 * - trims whitespace and trailing slashes, strips accidental "/chat/completions" suffix
 * - strips accidental "Bearer " prefix from API keys
 * - allows empty API keys for local endpoints (localhost / 127.0.0.1)
 * - adds recommended HTTP-Referer / X-Title headers for OpenRouter
 * - replaces the legacy invalid OpenRouter default model ID automatically
 */
export function resolveOpenAiConfig(worldInfo?: Pick<WorldInfo, 'openaiBaseUrl' | 'openaiApiKey' | 'openaiModel'>): ResolvedOpenAiConfig {
  let baseUrl = (worldInfo?.openaiBaseUrl || '').trim() || DEFAULT_OPENROUTER_BASE_URL;
  baseUrl = baseUrl.replace(/\/+$/, '');
  baseUrl = baseUrl.replace(/\/chat\/completions$/i, '');

  const isLocal = isLocalEndpointUrl(baseUrl);
  const isOpenRouter = /openrouter\.ai/i.test(baseUrl);

  const rawKey = (worldInfo?.openaiApiKey || '').trim();
  const apiKey = rawKey.replace(/^bearer\s+/i, '').trim();

  if (!apiKey && !isLocal) {
    throw new Error("OpenAI/Router API-Key fehlt. Bitte konfiguriere deinen API-Key in den Model-Einstellungen im Editor.");
  }

  let model = (worldInfo?.openaiModel || '').trim();
  if (isOpenRouter && model === LEGACY_INVALID_OPENROUTER_MODEL) {
    model = DEFAULT_OPENROUTER_MODEL;
  }
  if (!model) {
    if (isOpenRouter) {
      model = DEFAULT_OPENROUTER_MODEL;
    } else {
      throw new Error("Model Name fehlt. Bitte trage in den Model-Einstellungen eine gültige Modell-ID ein.");
    }
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }
  if (isOpenRouter) {
    const referer = typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://localhost:3000';
    headers['HTTP-Referer'] = referer;
    headers['X-Title'] = 'VN Creator AI';
  }

  return {
    baseUrl,
    endpointUrl: `${baseUrl}/chat/completions`,
    apiKey,
    model,
    isLocal,
    isOpenRouter,
    headers,
  };
}

async function parseOpenAiError(res: Response, config: ResolvedOpenAiConfig): Promise<Error> {
  const errData = await res.json().catch(() => ({}));
  const errDetail = errData?.error?.message || errData?.message || res.statusText || `HTTP ${res.status}`;
  if (res.status === 401) {
    return new Error(`Ungültiger API-Key (401 Unauthorized): ${errDetail}. Bitte überprüfe deinen API-Key.`);
  }
  if (res.status === 402) {
    return new Error(`Unzureichendes Guthaben / Limit (402 Payment Required): ${errDetail}. Tipp: Prüfe dein Guthaben oder wähle ein günstigeres / :free-Modell.`);
  }
  if (res.status === 403) {
    return new Error(`Zugriff verweigert (403 Forbidden): ${errDetail}. Bitte überprüfe die Berechtigungen deines API-Keys.`);
  }
  if (res.status === 404) {
    return new Error(`Modell oder Endpunkt nicht gefunden (404): ${errDetail}. Prüfe Model Name ("${config.model}") und Base URL ("${config.baseUrl}").`);
  }
  return new Error(`OpenAI/Router API-Fehler (${res.status}): ${errDetail}`);
}

/**
 * Executes an OpenAI-compatible chat/completions call with timeout, helpful error
 * messages, and automatic fallback without `response_format` when a provider/model
 * rejects `response_format: { type: 'json_object' }` with HTTP 400/422.
 */
export async function callOpenAiChatCompletion(
  config: ResolvedOpenAiConfig,
  payload: Record<string, unknown>,
  timeoutMs: number = CLOUD_TIMEOUT_MS,
  fetchImpl: typeof fetch = fetch
): Promise<any> {
  const send = async (bodyObj: Record<string, unknown>) => {
    try {
      return await fetchWithTimeout(
        config.endpointUrl,
        {
          method: 'POST',
          headers: config.headers,
          body: JSON.stringify(bodyObj),
        },
        timeoutMs,
        fetchImpl
      );
    } catch (err: any) {
      if (err instanceof TypeError || /failed to fetch/i.test(String(err?.message || ''))) {
        throw new Error(
          `Netzwerk- oder CORS-Fehler bei "${config.endpointUrl}". Prüfe Internetverbindung, Base URL und ob der Provider Browser-Aufrufe (CORS) erlaubt.`
        );
      }
      throw err;
    }
  };

  let res = await send(payload);

  // Many OpenRouter / OpenAI-compatible servers reject response_format or optional local fields with 400/422.
  // Retry once without unsupported optional fields; extractJson() still parses JSON cleanly from plain text.
  if (!res.ok && (res.status === 400 || res.status === 422)) {
    const hasOptional =
      'response_format' in payload ||
      'reasoning_effort' in payload ||
      'chat_template_kwargs' in payload ||
      'min_p' in payload;
    if (hasOptional) {
      console.warn(`[OpenAI/Router] HTTP ${res.status} with optional fields on model "${config.model}". Retrying with standard payload...`);
      const {
        response_format: _droppedFormat,
        reasoning_effort: _droppedEffort,
        chat_template_kwargs: _droppedKwargs,
        min_p: _droppedMinP,
        ...fallbackPayload
      } = payload;
      res = await send(fallbackPayload);
    }
  }

  if (!res.ok) {
    throw await parseOpenAiError(res, config);
  }

  return res.json();
}

export interface OpenAiConnectionTestResult {
  ok: boolean;
  model?: string;
  endpoint?: string;
  latencyMs?: number;
  replyPreview?: string;
  error?: string;
}

export function buildOpenAiSamplingOptions(
  worldInfo: Pick<WorldInfo, 'openaiReasoningEffort' | 'openaiTemperature' | 'openaiPresencePenalty' | 'openaiMinP' | 'openaiMaxTokens'> | undefined,
  config: Pick<ResolvedOpenAiConfig, 'isLocal'>,
  defaultMaxTokens: number = 2048
): Record<string, unknown> {
  const opts: Record<string, unknown> = {};
  const effort = worldInfo?.openaiReasoningEffort;

  const defaultTemp =
    effort === 'off' ? 0.7 : effort === 'low' || effort === 'high' ? 1.0 : 0.8;
  opts.temperature =
    typeof worldInfo?.openaiTemperature === 'number' ? worldInfo.openaiTemperature : defaultTemp;

  if (typeof worldInfo?.openaiPresencePenalty === 'number') {
    opts.presence_penalty = worldInfo.openaiPresencePenalty;
  }
  if (config.isLocal && typeof worldInfo?.openaiMinP === 'number') {
    opts.min_p = worldInfo.openaiMinP;
  }

  if (effort && effort !== 'default') {
    opts.reasoning_effort = effort;
    if (config.isLocal && effort === 'off') {
      opts.chat_template_kwargs = { enable_thinking: false };
    }
  }

  const localAutoMax =
    effort === 'low' || effort === 'high' ? 8192 : config.isLocal ? 4096 : defaultMaxTokens;
  opts.max_tokens =
    typeof worldInfo?.openaiMaxTokens === 'number' && worldInfo.openaiMaxTokens >= 256
      ? worldInfo.openaiMaxTokens
      : Math.max(defaultMaxTokens, localAutoMax);

  return opts;
}

export async function testOpenAiConnection(
  worldInfo?: Pick<WorldInfo, 'openaiBaseUrl' | 'openaiApiKey' | 'openaiModel'>,
  fetchImpl: typeof fetch = fetch
): Promise<OpenAiConnectionTestResult> {
  const startedAt = Date.now();
  try {
    const config = resolveOpenAiConfig(worldInfo);
    const payload: Record<string, unknown> = {
      model: config.model,
      messages: [{ role: 'user', content: 'Reply with OK.' }],
      max_tokens: config.isLocal ? 64 : 16,
      temperature: 0,
    };
    if (config.isLocal) {
      payload.reasoning_effort = 'off';
      payload.chat_template_kwargs = { enable_thinking: false };
    }
    const data = await callOpenAiChatCompletion(
      config,
      payload,
      config.isLocal ? 45_000 : 15_000,
      fetchImpl
    );
    const msg = data?.choices?.[0]?.message;
    const content = String(msg?.content || msg?.reasoning_content || '').trim();
    return {
      ok: true,
      model: data?.model || config.model,
      endpoint: config.endpointUrl,
      latencyMs: Date.now() - startedAt,
      replyPreview: content.slice(0, 60) || '(leere Antwort)',
    };
  } catch (err: any) {
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      error: err?.message || String(err),
    };
  }
}

/**
 * Returns only the StoryLogEntry records that a specific NPC actually witnessed.
 * - New entries: exact match via `presentCharacterIds`.
 * - Legacy saves without `presentCharacterIds`: fallback via `referencedCharacterIds`
 *   or case-insensitive name match in `charactersInvolved`.
 * Never leaks scenes where the character was absent.
 */
export function getCharacterKnownMemories(
  character: Pick<Character, 'id' | 'name'>,
  storyLog: ReadonlyArray<StoryLogEntry>,
  maxEntries: number = 6
): StoryLogEntry[] {
  if (!storyLog || storyLog.length === 0) return [];
  const normName = (character.name || '').trim().toLowerCase();

  const witnessed = storyLog.filter(entry => {
    if (Array.isArray(entry.presentCharacterIds)) {
      return entry.presentCharacterIds.includes(character.id);
    }
    if (entry.referencedCharacterIds?.includes(character.id)) {
      return true;
    }
    if (normName && Array.isArray(entry.charactersInvolved)) {
      return entry.charactersInvolved.some(n => (n || '').trim().toLowerCase() === normName);
    }
    return false;
  });

  if (witnessed.length <= maxEntries) return witnessed;

  // Keep critical memories + most recent memories up to maxEntries, then restore chronological order
  const critical = witnessed.filter(e => e.importance === 'critical');
  const nonCritical = witnessed.filter(e => e.importance !== 'critical');
  const selected = new Set<StoryLogEntry>();

  for (const e of critical.slice(-maxEntries)) {
    selected.add(e);
  }
  const remainingSlots = maxEntries - selected.size;
  if (remainingSlots > 0) {
    for (const e of nonCritical.slice(-remainingSlots)) {
      selected.add(e);
    }
  }

  return witnessed.filter(e => selected.has(e));
}

export interface PromptCharacterEntry {
  id: string;
  alias: string;
  name: string;
  basePersona: string;
  aiInstructions: string;
  lore: string;
  relContext: string;
  sceneRole: string;
  knownMemories?: StoryLogEntry[];
}

export function formatActiveCharactersPrompt(
  chars: ReadonlyArray<PromptCharacterEntry>,
  options?: { hasStoryLog?: boolean }
): string {
  if (chars.length === 0) {
    return '<active_characters>\n  (No characters present in this scene.)\n</active_characters>';
  }

  const hasStoryLog = !!options?.hasStoryLog;

  const blocks = chars.map(c => {
    const safeId = escapeXmlAttr(c.alias);
    const safeName = escapeXmlAttr(c.name);
    const sections: string[] = [];

    if (c.basePersona && c.basePersona.trim()) {
      sections.push(`  <persona>\n${indentBlock(c.basePersona, 4)}\n  </persona>`);
    }
    if (c.aiInstructions && c.aiInstructions.trim()) {
      sections.push(
        `  <playing_instructions for="${safeName}" scope="ONLY_${safeId}">\n${indentBlock(c.aiInstructions, 4)}\n  </playing_instructions>`
      );
    }
    if (c.lore && c.lore.trim()) {
      sections.push(`  <lore>\n${indentBlock(c.lore, 4)}\n  </lore>`);
    }
    if (c.sceneRole && c.sceneRole.trim()) {
      sections.push(`  <scene_role>\n${indentBlock(c.sceneRole, 4)}\n  </scene_role>`);
    }
    if (c.knownMemories && c.knownMemories.length > 0) {
      const memoryLines = c.knownMemories
        .map(m => `- [${m.sceneName} @ ${m.locationName}] ${m.summary}`)
        .join('\n');
      sections.push(
        `  <known_memories for="${safeName}">\n${indentBlock(memoryLines, 4)}\n  </known_memories>`
      );
    } else if (hasStoryLog) {
      sections.push(
        `  <known_memories for="${safeName}">\n    None yet (was not present in any previously logged scene).\n  </known_memories>`
      );
    }
    if (c.relContext && c.relContext.trim()) {
      sections.push(`  <relationship for="${safeName}">\n${indentBlock(c.relContext, 4)}\n  </relationship>`);
    }

    return `<character id="${safeId}" name="${safeName}">\n${sections.join('\n')}\n</character>`;
  });

  return `<active_characters>\n${blocks.join('\n\n')}\n</active_characters>`;
}

export function formatPlayerPrompt(playerChar?: Pick<Character, 'name' | 'defaultDescription' | 'lore'> | null): string {
  if (!playerChar || !playerChar.name?.trim()) return '';
  const name = playerChar.name.trim();
  const safeName = escapeXmlAttr(name);
  const sections: string[] = [
    `  The user controls and plays as "${name}". Any mention of "Player", "Spieler", "User", or "${name}" in lore, scenes, or character descriptions refers to this same player character.`,
  ];

  if (playerChar.defaultDescription && playerChar.defaultDescription.trim()) {
    sections.push(`  <description>\n${indentBlock(playerChar.defaultDescription, 4)}\n  </description>`);
  }
  if (playerChar.lore && playerChar.lore.trim()) {
    sections.push(`  <lore>\n${indentBlock(playerChar.lore, 4)}\n  </lore>`);
  }
  sections.push(
    `  CRITICAL: NEVER generate dialogue, thoughts, or characterResponses on behalf of "${name}". Only portray the NPCs listed in <active_characters> (or "narrator").`
  );

  return `PLAYER CHARACTER (Controlled by the User):\n<player name="${safeName}">\n${sections.join('\n')}\n</player>\n`;
}

export interface LastTurnSpeaker {
  kind: 'scene_start' | 'player' | 'npc' | 'narrator';
  id?: string;
  alias?: string;
  name?: string;
  label: string;
}

/**
 * Inspects the most recent message in chat history to tell the LLM who just spoke
 * and to decide whether 'narrator' should be temporarily locked out of the schema.
 */
export function getLastTurnSpeaker(
  history: ReadonlyArray<ChatMessage>,
  allCharacters: ReadonlyArray<Pick<Character, 'id' | 'name'>>,
  aliasMap: CharacterAliasMap,
  playerDisplayLabel: string = 'Player'
): LastTurnSpeaker {
  if (!history || history.length === 0) {
    return { kind: 'scene_start', label: 'Scene start (intro description)' };
  }
  const lastMsg = history[history.length - 1];
  if (!lastMsg || lastMsg.sender === 'system') {
    return { kind: 'scene_start', label: 'Scene start (intro description)' };
  }
  if (lastMsg.sender === 'user') {
    return { kind: 'player', label: playerDisplayLabel };
  }
  if (lastMsg.characterId === 'narrator' || lastMsg.characterId === 'system' || !lastMsg.characterId) {
    return { kind: 'narrator', id: 'narrator', label: 'Narrator' };
  }
  const speaker = allCharacters.find(c => c.id === lastMsg.characterId);
  if (!speaker) {
    return { kind: 'narrator', id: 'narrator', label: 'Narrator' };
  }
  const alias = aliasMap.idToAlias.get(speaker.id);
  return {
    kind: 'npc',
    id: speaker.id,
    alias,
    name: speaker.name,
    label: alias ? `${speaker.name} [id="${alias}"]` : speaker.name,
  };
}

/**
 * Variante 1 (Narrator-Schranke):
 * - If no NPCs are present in the scene, 'narrator' must be allowed.
 * - Immediately after the scene intro description ('scene_start') or immediately after
 *   a 'narrator' turn, 'narrator' is removed from the schema enum so an NPC is guaranteed
 *   to speak next.
 * - Otherwise, 'narrator' remains available only for rare external events.
 */
export function shouldAllowNarrator(
  activeCharacterIds: ReadonlyArray<string>,
  lastSpeaker: Pick<LastTurnSpeaker, 'kind'>
): boolean {
  if (activeCharacterIds.length === 0) return true;
  if (lastSpeaker.kind === 'scene_start' || lastSpeaker.kind === 'narrator') return false;
  return true;
}

export function buildResponseSchema(
  activeCharacterIds: string[],
  options?: { allowNarrator?: boolean }
): Schema {
  const allowNarrator = options?.allowNarrator ?? (activeCharacterIds.length === 0);
  const allowedCharacterIds = Array.from(
    new Set(
      allowNarrator || activeCharacterIds.length === 0
        ? [...activeCharacterIds, 'narrator']
        : [...activeCharacterIds]
    )
  );
  const relationshipCharacterIds = activeCharacterIds.length > 0
    ? Array.from(new Set(activeCharacterIds))
    : allowedCharacterIds;

  return {
    type: Type.OBJECT,
    properties: {
      characterResponse: {
        type: Type.OBJECT,
        properties: {
          characterId: {
            type: Type.STRING,
            enum: allowedCharacterIds,
            description: allowNarrator && activeCharacterIds.length > 0
              ? "Exact 'id' attribute of the ONE speaking <character> block. Strongly prefer an NPC; use 'narrator' ONLY for major external events not caused by an NPC."
              : "Exact 'id' attribute of the ONE speaking <character> block.",
          },
          emotion: {
            type: Type.STRING,
            enum: [...EMOTION_ENUM],
            description: "Emotion of the speaking character during this line. Use 'idle' for normal/neutral state.",
          },
          text: {
            type: Type.STRING,
            description: "Spoken dialogue of this single character (1–3 crisp sentences). Wrap any brief physical action or gesture in *asterisks*.",
          },
        },
        required: ["characterId", "text"],
        description: "The single response for this turn (exactly ONE speaking character).",
      },
      relationshipUpdates: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            characterId: {
              type: Type.STRING,
              enum: relationshipCharacterIds,
              description: "Exact 'id' attribute of the <character> whose relationship changed.",
            },
            change: { type: Type.NUMBER, description: "Numeric change (e.g., +5, -10)." },
            reason: { type: Type.STRING, description: "Short reason for the change (e.g., 'Player was rude')." }
          },
          required: ["characterId", "change", "reason"]
        },
        description: "Optional list of relationship changes triggered by player's last action."
      },
      sceneGoalReached: {
        type: Type.BOOLEAN,
        description: "Set to TRUE if the player has achieved, fulfilled, or completed the scene's goal/win condition. Set to FALSE if the goal is not yet achieved or if there is no goal.",
      },
      sceneTransitionReason: {
        type: Type.STRING,
        description: "Brief explanation if the scene goal is reached or scene is ending.",
      },
    },
    required: ["characterResponse", "sceneGoalReached"],
  };
}

// Schema for Scene Summarization
const SUMMARY_SCHEMA: Schema = {
    type: Type.OBJECT,
    properties: {
        summary: { type: Type.STRING, description: "A concise summary (3-5 sentences) of the events, key decisions, and outcome of the scene." },
        importance: { 
            type: Type.STRING, 
            enum: ['critical', 'major', 'minor'],
            description: "Importance level: 'critical' for irreversible key events/twists/milestones, 'major' for relationship changes/key player choices/important revelations, 'minor' for atmospheric/casual scenes."
        },
        tags: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: "1-4 tags selected ONLY from: 'conflict', 'romance', 'revelation', 'promise', 'betrayal', 'alliance', 'discovery', 'loss', 'humor', 'milestone'."
        },
        referencedCharacterIds: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: "IDs of present characters mentioned by name or playing a central role in the summary."
        }
    },
    required: ["summary", "importance", "tags", "referencedCharacterIds"]
};

// Schema for Lore Teaser Generation
const TEASER_SCHEMA: Schema = {
    type: Type.OBJECT,
    properties: {
        teaser: { 
            type: Type.STRING, 
            description: "Ein prägnanter Satz (max. 200 Zeichen), der den Lore-Eintrag zusammenfasst." 
        }
    },
    required: ["teaser"]
};

// Schema for Lore Relevance Router
const LORE_ROUTER_SCHEMA: Schema = {
    type: Type.OBJECT,
    properties: {
        selectedIds: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: "Liste der IDs aller relevanten Fraktionen und Lore-Orte für diese Szene."
        }
    },
    required: ["selectedIds"]
};

function buildSceneGenSchema(allCharacterIds: string[]): Schema {
  return {
    type: Type.OBJECT,
    properties: {
      name: { type: Type.STRING, description: "Creative name for the scene." },
      locationName: { type: Type.STRING, description: "Where this takes place (e.g. 'The Rusty Tavern')." },
      description: { type: Type.STRING, description: "Visible description for the player." },
      goal: { type: Type.STRING, description: "Objective for the player (or empty if it's a chill scene)." },
      aiInstructions: { type: Type.STRING, description: "Hidden instructions for the AI on how to play the characters." },
      sensoryDetails: { type: Type.STRING, description: "Smells, sounds, lighting." },
      environmentDetails: { type: Type.STRING, description: "Physical layout description." },
      suggestedBackgroundSrc: { type: Type.STRING, description: "ID of the background asset selected from the AVAILABLE ASSETS IN LIBRARY (or empty if none matches)." },
      characters: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            characterId: { 
              type: Type.STRING, 
              enum: allCharacterIds,
              description: "Must be one of the provided Character IDs." 
            },
            roleInScene: { type: Type.STRING, description: "What is this character doing here?" }
          },
          required: ["characterId", "roleInScene"]
        }
      }
    },
    required: ["name", "locationName", "description", "goal", "aiInstructions", "characters"]
  };
}

function extractJson(rawText: string): string {
  if (!rawText) return "";

  // 1. Remove <think>...</think> reasoning blocks (e.g. from Ollama DeepSeek/Qwen models)
  let cleaned = rawText.replace(/<think>[\s\S]*?<\/think>/gi, "");

  // 2. Extract content from markdown codeblock if present (```json ... ``` or ``` ... ```)
  const codeBlockMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (codeBlockMatch) {
    cleaned = codeBlockMatch[1];
  }

  // 3. Remove everything before first '{' or '[' and after last '}' or ']'
  const firstObj = cleaned.indexOf('{');
  const firstArr = cleaned.indexOf('[');
  let first = -1;
  if (firstObj !== -1 && firstArr !== -1) {
    first = Math.min(firstObj, firstArr);
  } else {
    first = firstObj !== -1 ? firstObj : firstArr;
  }

  const lastObj = cleaned.lastIndexOf('}');
  const lastArr = cleaned.lastIndexOf(']');
  let last = -1;
  if (lastObj !== -1 && lastArr !== -1) {
    last = Math.max(lastObj, lastArr);
  } else {
    last = lastObj !== -1 ? lastObj : lastArr;
  }

  if (first !== -1 && last !== -1 && last >= first) {
    cleaned = cleaned.slice(first, last + 1);
  }

  // 4. Remove line comments starting with //
  cleaned = cleaned.replace(/^\s*\/\/.*$/gm, "");

  // 5. Remove trailing commas before } or ]
  let prev = "";
  while (prev !== cleaned) {
    prev = cleaned;
    cleaned = cleaned.replace(/,(\s*[\}\]])/g, "$1");
  }

  return cleaned.trim();
}

function toOllamaJsonSchema(schema: any): any {
  if (!schema || typeof schema !== 'object') return {};

  const result: any = {};

  if (schema.type) {
    result.type = String(schema.type).toLowerCase();
  }

  if (schema.description) {
    result.description = schema.description;
  }

  if (Array.isArray(schema.enum)) {
    result.enum = schema.enum;
  }

  if (schema.properties && typeof schema.properties === 'object') {
    result.properties = {};
    for (const [key, prop] of Object.entries(schema.properties)) {
      result.properties[key] = toOllamaJsonSchema(prop);
    }
  }

  if (Array.isArray(schema.required)) {
    result.required = schema.required;
  }

  if (schema.items) {
    result.items = toOllamaJsonSchema(schema.items);
  }

  return result;
}

export function validateAndSanitizeGameTurnResponse(
  rawJson: any,
  activeCharacterIds: string[],
  aliasMap?: CharacterAliasMap,
  options?: { allowNarrator?: boolean }
): AIResponse | null {
  if (!rawJson || typeof rawJson !== 'object') return null;

  const rawItems: any[] = [];
  if (rawJson.characterResponse && typeof rawJson.characterResponse === 'object' && !Array.isArray(rawJson.characterResponse)) {
    rawItems.push(rawJson.characterResponse);
  } else if (Array.isArray(rawJson.characterResponses)) {
    rawItems.push(...rawJson.characterResponses);
  } else {
    return null;
  }

  const allowNarrator = options?.allowNarrator ?? true;
  const activeRealIdSet = new Set(activeCharacterIds);
  const allowedSet = new Set<string>(
    allowNarrator || activeCharacterIds.length === 0
      ? [...activeCharacterIds, 'narrator']
      : [...activeCharacterIds]
  );
  const validEmotions = new Set<string>(EMOTION_ENUM as readonly string[]);

  const resolveSpeakerId = (rawId: unknown): string | null => {
    if (typeof rawId !== 'string') return null;
    if (aliasMap) {
      const resolved = aliasMap.resolveToRealId(rawId);
      return resolved && allowedSet.has(resolved) ? resolved : null;
    }
    return allowedSet.has(rawId) ? rawId : null;
  };

  const validResponses: any[] = [];

  for (const item of rawItems) {
    if (!item || typeof item !== 'object') continue;
    const resolvedId = resolveSpeakerId(item.characterId);
    if (!resolvedId) continue;
    if (typeof item.text !== 'string' || !item.text.trim()) continue;

    const emotion = (typeof item.emotion === 'string' && validEmotions.has(item.emotion))
      ? item.emotion
      : 'idle';

    validResponses.push({
      ...item,
      characterId: resolvedId,
      emotion,
      text: item.text.trim(),
    });
  }

  if (validResponses.length === 0) return null;

  // Strictly enforce a single speaker per turn.
  // If a model returned a legacy multi-entry array starting with 'narrator' followed by an NPC,
  // prefer the first actual NPC line instead of letting the narrator steal the turn.
  const chosenResponse =
    validResponses.length > 1 && validResponses[0].characterId === 'narrator'
      ? (validResponses.find(r => activeRealIdSet.has(r.characterId)) ?? validResponses[0])
      : validResponses[0];

  const validRelationshipUpdates = Array.isArray(rawJson.relationshipUpdates)
    ? rawJson.relationshipUpdates
        .map((upd: any) => {
          if (!upd || typeof upd !== 'object') return null;
          const resolvedId = resolveSpeakerId(upd.characterId);
          if (!resolvedId || !activeRealIdSet.has(resolvedId)) return null;
          if (typeof upd.change !== 'number' || !Number.isFinite(upd.change)) return null;
          return {
            ...upd,
            characterId: resolvedId,
            reason: typeof upd.reason === 'string' ? upd.reason : '',
          };
        })
        .filter(Boolean)
    : undefined;

  const rawGoalReached = rawJson.sceneGoalReached ?? rawJson.goalReached ?? rawJson.isGoalReached ?? rawJson.sceneGoalAchieved;
  const isGoalReached = rawGoalReached === true || rawGoalReached === 'true' || rawGoalReached === 1 || rawGoalReached === '1';

  return {
    ...rawJson,
    characterResponses: [chosenResponse],
    ...(validRelationshipUpdates ? { relationshipUpdates: validRelationshipUpdates } : {}),
    sceneGoalReached: isGoalReached,
    sceneTransitionReason: typeof rawJson.sceneTransitionReason === 'string' ? rawJson.sceneTransitionReason : (typeof rawJson.goalReason === 'string' ? rawJson.goalReason : undefined)
  };
}

export interface OpenAiChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/**
 * Builds proper multi-turn OpenAI/llama.cpp chat messages so chat-tuned models
 * (like Qwen 4) keep full short-term memory across turns, avoid paraphrased
 * repetition, and let llama-server cache the static system prompt prefix.
 */
export function buildOpenAiTurnMessages(params: {
  systemPrompt: string;
  schema: Schema;
  history: ReadonlyArray<ChatMessage>;
  allCharacters: ReadonlyArray<Pick<Character, 'id' | 'name'>>;
  aliasMap: CharacterAliasMap;
  playerDisplayLabel: string;
  sceneDescription?: string;
  turnDirectiveBlock: string;
  maxHistoryMessages?: number;
}): OpenAiChatMessage[] {
  const {
    systemPrompt,
    schema,
    history,
    allCharacters,
    aliasMap,
    playerDisplayLabel,
    sceneDescription,
    turnDirectiveBlock,
    maxHistoryMessages = 60,
  } = params;

  const systemContent =
    `${systemPrompt.trim()}\n\nCRITICAL: You must output strictly valid JSON matching this schema:\n${JSON.stringify(schema, null, 2)}`;

  const messages: OpenAiChatMessage[] = [{ role: 'system', content: systemContent }];
  const sliced = history.slice(-maxHistoryMessages);
  const trimmedSceneDesc = (sceneDescription || '').trim();

  const pushMessage = (role: 'user' | 'assistant', content: string) => {
    const clean = content.trim();
    if (!clean) return;
    const prev = messages[messages.length - 1];
    if (role === 'assistant' && prev.role === 'system') {
      // Chat templates (e.g. Qwen 4) expect a user turn before the first assistant turn
      messages.push({ role: 'user', content: '[Szene beginnt]' });
    } else if (role === 'assistant' && prev.role === 'assistant') {
      // Keep strict user/assistant alternation across consecutive NPC "continue" turns
      messages.push({ role: 'user', content: `(${playerDisplayLabel} hört schweigend zu.)` });
    } else if (role === 'user' && prev.role === 'user') {
      prev.content = `${prev.content}\n\n${clean}`;
      return;
    }
    messages.push({ role, content: clean });
  };

  for (const msg of sliced) {
    if (!msg?.text?.trim()) continue;
    if (msg.sender === 'system') {
      // Scene intro is already in systemPrompt; skip exact duplicate to avoid resetting context
      if (trimmedSceneDesc && msg.text.trim() === trimmedSceneDesc) continue;
      pushMessage('user', `[Szenen-Ereignis]: ${msg.text.trim()}`);
      continue;
    }
    if (msg.sender === 'user') {
      pushMessage('user', `${playerDisplayLabel}: ${msg.text.trim()}`);
      continue;
    }
    // Model / NPC / Narrator response formatted in the exact JSON output shape
    const isNarrator = !msg.characterId || msg.characterId === 'narrator' || msg.characterId === 'system';
    const speaker = !isNarrator ? allCharacters.find(c => c.id === msg.characterId) : undefined;
    const speakerAlias = speaker ? (aliasMap.idToAlias.get(speaker.id) || speaker.id) : 'narrator';
    const assistantJson = JSON.stringify({
      characterResponse: {
        characterId: speakerAlias,
        emotion: msg.emotion || 'idle',
        text: msg.text.trim(),
      },
      sceneGoalReached: false,
    });
    pushMessage('assistant', assistantJson);
  }

  // Final user turn with the active player input / continuation directive
  pushMessage('user', turnDirectiveBlock.trim());
  return messages;
}

async function callLLM(
    worldInfo: WorldInfo | undefined,
    prompt: string,
    schema: Schema,
    defaultGeminiModel: string,
    useStrictFormat: boolean = false,
    openAiMessages?: OpenAiChatMessage[]
) {
    const isOllama = worldInfo?.llmProvider === 'ollama';
    const isOpenai = worldInfo?.llmProvider === 'openai';

    const fetchResponse = async (currentPrompt: string, currentMessages?: OpenAiChatMessage[]) => {
        if (isOpenai) {
            const config = resolveOpenAiConfig(worldInfo);
            const samplingOpts = buildOpenAiSamplingOptions(worldInfo, config, 2048);
            const messagesToSend: OpenAiChatMessage[] =
                currentMessages && currentMessages.length > 0
                    ? currentMessages
                    : [
                        { role: 'system', content: 'You are a helpful assistant. Respond strictly in JSON format.' },
                        {
                            role: 'user',
                            content: currentPrompt + '\n\nCRITICAL: You must output strictly valid JSON matching this schema:\n' + JSON.stringify(schema, null, 2),
                        },
                    ];

            const data = await callOpenAiChatCompletion(
                config,
                {
                    model: config.model,
                    messages: messagesToSend,
                    response_format: { type: 'json_object' },
                    ...samplingOpts,
                },
                config.isLocal ? LOCAL_OPENAI_TIMEOUT_MS : CLOUD_TIMEOUT_MS
            );

            const choice = data.choices?.[0];
            const content = choice?.message?.content || "";

            const promptTokens = data.usage?.prompt_tokens || 0;
            const completionTokens = data.usage?.completion_tokens || 0;
            const totalTokens = data.usage?.total_tokens || (promptTokens + completionTokens);

            const tokenStats = {
                promptTokens,
                completionTokens,
                totalTokens
            };

            return { rawText: content, tokenStats };
        } else if (isOllama) {
            const url = (worldInfo?.ollamaUrl || 'http://localhost:11434').replace(/\/$/, '');
            const model = worldInfo?.llmModel || 'llama3';

            const promptNotice = `\n\nCRITICAL: You must output strictly valid JSON matching this schema.\nRespond ONLY with the JSON object, without explanations and without markdown codeblocks:\n\n${JSON.stringify(schema, null, 2)}`;

            const ollamaPrompt = currentPrompt + promptNotice;

            // Bei Ollama immer das konkrete JSON-Schema verwenden (Structured Outputs).
            const ollamaFormat = toOllamaJsonSchema(schema);

            const options: Record<string, unknown> = {
                temperature: worldInfo?.ollamaTemperature ?? 0.7,
                repeat_penalty: worldInfo?.ollamaRepeatPenalty ?? 1.05,
                num_predict: 2048,
                // num_ctx immer begrenzen (Standard 16384), damit Modelle mit großem Modelfile-Kontext (z.B. 262K) nicht unnötig VRAM reservieren.
                num_ctx: worldInfo?.ollamaNumCtx || 16384
            };

            const res = await fetchWithTimeout(`${url}/api/generate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    model,
                    prompt: ollamaPrompt,
                    stream: false,
                    think: false, // WICHTIG: Top-Level, nicht in options!
                    format: ollamaFormat,
                    options
                })
            }, OLLAMA_TIMEOUT_MS);

            if (!res.ok) {
                const errorText = await res.text().catch(() => '');
                throw new Error(`Ollama Error ${res.status}: ${errorText || res.statusText}`);
            }

            const data = await res.json();

            const rawText = typeof data.response === 'string' ? data.response.trim() : '';

            if (!data.done) {
                console.warn("[Ollama] Unfinished response:", {
                    done_reason: data.done_reason,
                    responseLength: rawText.length
                });
            }

            if (!rawText) {
                console.error("[Ollama] Empty response. Thinking-Feld-Länge:",
                    typeof data.thinking === 'string' ? data.thinking.length : 0,
                    "done_reason:", data.done_reason);
                throw new Error("Ollama returned an empty response (output may have gone to the thinking field).");
            }

            const tokenStats = {
                promptTokens: data.prompt_eval_count || 0,
                completionTokens: data.eval_count || 0,
                totalTokens: (data.prompt_eval_count || 0) + (data.eval_count || 0)
            };

            return { rawText, tokenStats };
        } else {
            const response = await fetchWithTimeout("/api/gemini/generate", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ prompt: currentPrompt, schema, defaultGeminiModel, worldInfo })
            }, CLOUD_TIMEOUT_MS);
            
            if (!response.ok) {
                const errData = await response.json().catch(() => ({}));
                throw new Error(errData.error || `Server Error: ${response.statusText}`);
            }
            
            const data = await response.json();
            return { parsedJson: data.json, tokenStats: data.tokenStats };
        }
    };

    // --- PARSE ATTEMPT 1 ---
    let responseData;
    try {
        responseData = await fetchResponse(prompt, openAiMessages);
    } catch (networkErr: any) {
        // Direct network or HTTP error from server/Ollama -> rethrow immediately
        throw networkErr;
    }

    let firstRawText = "";
    let firstErrorMsg = "";

    try {
        if (responseData.parsedJson !== undefined) {
            if (typeof responseData.parsedJson === 'object' && responseData.parsedJson !== null) {
                return { json: responseData.parsedJson, tokenStats: responseData.tokenStats };
            }
            firstRawText = typeof responseData.parsedJson === 'string' ? responseData.parsedJson : JSON.stringify(responseData.parsedJson);
        } else {
            firstRawText = responseData.rawText || "";
        }

        const cleanedText = extractJson(firstRawText);
        const parsedObj = JSON.parse(cleanedText);
        return { json: parsedObj, tokenStats: responseData.tokenStats };
    } catch (err: any) {
        firstErrorMsg = err?.message || String(err);
        console.warn("callLLM: Parse Attempt 1 failed:", firstErrorMsg);
    }

    // --- RETRY (EXACTLY ONE RETRY ON PARSE FAILURE) ---
    const retryPrompt = `${prompt}

---
PREVIOUS INVALID RESPONSE:
${firstRawText}

PARSING ERROR:
${firstErrorMsg}

Your previous response was not valid JSON. Respond ONLY with the corrected JSON object, without explanations, without markdown.`;

    const retryMessages: OpenAiChatMessage[] | undefined =
        openAiMessages && openAiMessages.length > 0
            ? [
                ...openAiMessages,
                { role: 'assistant', content: firstRawText || '{}' },
                {
                    role: 'user',
                    content: `PARSING ERROR: ${firstErrorMsg}\nYour previous response was not valid JSON. Respond ONLY with the corrected JSON object, without explanations and without markdown.`,
                },
            ]
            : undefined;

    try {
        const retryResponseData = await fetchResponse(retryPrompt, retryMessages);
        let retryRawText = "";
        if (retryResponseData.parsedJson !== undefined) {
            if (typeof retryResponseData.parsedJson === 'object' && retryResponseData.parsedJson !== null) {
                return { json: retryResponseData.parsedJson, tokenStats: retryResponseData.tokenStats };
            }
            retryRawText = typeof retryResponseData.parsedJson === 'string' ? retryResponseData.parsedJson : JSON.stringify(retryResponseData.parsedJson);
        } else {
            retryRawText = retryResponseData.rawText || "";
        }

        const cleanedRetryText = extractJson(retryRawText);
        const parsedRetryObj = JSON.parse(cleanedRetryText);
        return { json: parsedRetryObj, tokenStats: retryResponseData.tokenStats };
    } catch (retryErr: any) {
        console.error("callLLM: Retry attempt failed:", retryErr);
        throw new Error(`Failed to parse valid JSON from LLM after retry: ${retryErr?.message || retryErr}`);
    }
}

export interface SceneSummaryResult {
    summary: string;
    importance: 'critical' | 'major' | 'minor';
    tags: string[];
    referencedCharacterIds: string[];
}

export const generateSceneSummary = async (
    scene: Scene,
    characters: Character[],
    history: ChatMessage[],
    worldInfo?: WorldInfo
): Promise<SceneSummaryResult> => {
    const playerChar = characters.find(c => c.isPlayer);
    const playerLabel = playerChar?.name?.trim() ? `${playerChar.name.trim()} (Player)` : 'Player';

    // Identify NPC characters by ID & name for the prompt
    const sceneCharsWithIds = scene.characters
        .map(sc => {
            const char = characters.find(c => c.id === sc.characterId && !c.isPlayer);
            return char ? `[ID: ${char.id}] ${char.name}` : null;
        })
        .filter(Boolean)
        .join(", ");

    const chatLog = history.map(msg => {
        const senderName = msg.sender === 'user' ? playerLabel : 
                           msg.sender === 'system' ? 'System' : 
                           characters.find(c => c.id === msg.characterId)?.name || 'Unknown';
        return `${senderName}: ${msg.text}`;
    }).join('\n');

    const prompt = `
        Task: Summarize the following Visual Novel scene for a persistent Story Log.
        Scene Name: ${scene.name}
        Location: ${scene.locationName || 'Unknown'}
        ${playerChar?.name?.trim() ? `Player Character: ${playerChar.name.trim()}` : ''}
        Characters Present: ${sceneCharsWithIds}

        Conversation History:
        ${chatLog}

        Instructions:
        - Write a concise summary (3-5 sentences) in past tense focusing on what happened, key information revealed, and major player decisions.
        - Determine 'importance':
          * 'critical' ONLY for: irreversible events (death, betrayal, major revelation, quest completion, broken/given promise).
          * 'major' for: relationship changes, key player decisions, new relevant information.
          * 'minor' for: atmospheric or casual scenes without lasting consequences.
          * When in doubt, prefer one tier higher rather than lower.
        - Select 1-4 'tags' strictly from this fixed vocabulary: 'conflict', 'romance', 'revelation', 'promise', 'betrayal', 'alliance', 'discovery', 'loss', 'humor', 'milestone'. Do NOT invent any other tags.
        - Select 'referencedCharacterIds': Choose from the IDs of the present characters ([ID: ...]) those who are mentioned by name in the summary or whose actions are central.
    `;

    try {
        const { json } = await callLLM(worldInfo, prompt, SUMMARY_SCHEMA, "gemini-3.6-flash", true);

        const validImportance = (['critical', 'major', 'minor'].includes(json?.importance)) ? json.importance : 'major';
        
        const allowedTags = new Set(['conflict', 'romance', 'revelation', 'promise', 'betrayal', 'alliance', 'discovery', 'loss', 'humor', 'milestone']);
        const validTags = Array.isArray(json?.tags)
            ? json.tags.filter((t: any) => typeof t === 'string' && allowedTags.has(t))
            : [];
            
        const sceneCharIds = new Set(scene.characters.map(sc => sc.characterId));
        const validRefIds = Array.isArray(json?.referencedCharacterIds)
            ? json.referencedCharacterIds.filter((id: any) => typeof id === 'string' && sceneCharIds.has(id))
            : [];

        return {
            summary: typeof json?.summary === 'string' && json.summary.trim() ? json.summary : "No summary available.",
            importance: validImportance,
            tags: validTags,
            referencedCharacterIds: validRefIds
        };
    } catch (e) {
        console.error("Summary Generation Failed", e);
        return {
            summary: "Summary generation failed.",
            importance: 'major',
            tags: [],
            referencedCharacterIds: []
        };
    }
};

export const generateAutoScene = async (
    allCharacters: Character[],
    storyLog: StoryLogEntry[],
    worldInfo: WorldInfo,
    customPrompt?: string,
    assets?: AssetItem[]
): Promise<Partial<Scene> & { suggestedBackgroundSrc?: string }> => {
    const playerChar = allCharacters.find(c => c.isPlayer);
    const npcCharacters = allCharacters.filter(c => !c.isPlayer);
    const charList = npcCharacters.map(c => `ID: ${c.id} | Name: ${c.name} | Role: ${c.defaultDescription}${c.aiInstructions?.trim() ? ` | AI Instructions: ${c.aiInstructions.trim()}` : ''}`).join('\n');
    const playerBlock = playerChar
      ? `\n        PLAYER CHARACTER (Protagonist controlled by the user — do NOT include in the "characters" output array):\n        Name: ${playerChar.name} | Description: ${playerChar.defaultDescription || 'None'}\n`
      : '';
    
    const recentEvents = storyLog.slice(-5).map(e => `[${e.sceneName}] ${e.summary}`).join('\n');

    const bgAssetList = (assets || [])
      .filter(a => a.category === 'scene_bg')
      .map(a => `[Asset ID: ${a.fileUrl || a.id}] Name: "${a.name}" | Environment: ${a.locationMeta?.environment || 'indoor'} | Tags: ${a.locationMeta?.tags?.join(', ') || 'none'}`)
      .join('\n');

    const prompt = `
        Task: Create a NEW scene for a Visual Novel RPG.
        
        WORLD SETTING:
        ${worldInfo.description}
        ${playerBlock}
        AVAILABLE NPC CHARACTERS:
        ${charList}

        AVAILABLE SCENE BACKGROUND ASSETS IN LIBRARY:
        ${bgAssetList || "No background assets in library."}
        
        RECENT STORY EVENTS (Context):
        ${recentEvents || "The story is just beginning."}
        
        ${customPrompt ? `\nUSER'S CUSTOM REQUEST/PROMPT FOR THIS SCENE:\n${customPrompt}\n` : ""}

        INSTRUCTIONS:
        1. Design a scene that logically follows the recent events OR creates a "Quality of Life" bonding moment / side quest.
        2. DO NOT invent new characters. Use ONLY the NPC IDs provided in the list above.
        3. Pick 1-3 NPC characters to include.
        4. Define a clear location, description, and goal.
        5. If a background asset from the AVAILABLE SCENE BACKGROUND ASSETS IN LIBRARY matches the scene location/setting, set "suggestedBackgroundSrc" to its exact Asset ID.
        6. Provide hidden AI instructions on how the characters should behave in this specific context.
        7. The output must be valid JSON matching the schema.
        ${customPrompt ? '8. **VERY IMPORTANT**: You MUST honor the USER\'S CUSTOM REQUEST specified above when designing this scene.' : ''}
    `;

    try {
        const allCharacterIds = npcCharacters.map(c => c.id);
        const sceneGenSchema = buildSceneGenSchema(allCharacterIds);

        const { json } = await callLLM(worldInfo, prompt, sceneGenSchema, "gemini-3.6-flash", true);
        return json;
    } catch (e) {
        console.error("Scene Generation Failed", e);
        throw e;
    }
};

export const generateLoreTeaser = async (
    name: string,
    description: string,
    worldInfo?: WorldInfo
): Promise<string> => {
    const prompt = `Fasse den folgenden Lore-Eintrag in EINEM Satz zusammen (max. 200 Zeichen). Der Satz soll die Kernidentität und Relevanz für Rollenspiel-Szenen erfassen.

NAME: ${name}
BESCHREIBUNG: ${description}

Antworte NUR mit dem JSON-Objekt im vorgegebenen Format.`;

    try {
        const { json } = await callLLM(worldInfo, prompt, TEASER_SCHEMA, "gemini-3.6-flash", true);
        const teaser = typeof json?.teaser === 'string' ? json.teaser.trim() : '';
        return teaser.length > 250 ? teaser.slice(0, 200) + '...' : teaser;
    } catch (err) {
        console.error("generateLoreTeaser failed:", err);
        throw err;
    }
};

export interface LoreRouterInput {
    sceneName: string;
    sceneDescription: string;
    sceneGoal?: string;
    sceneAiInstructions?: string;
    activeCharacters: { name: string; defaultDescription?: string }[];
    allFactions: Faction[];
    allLocations: WorldLocation[];
    worldInfo?: WorldInfo;
}

export const selectRelevantLore = async (
    input: LoreRouterInput
): Promise<string[]> => {
    const {
        sceneName,
        sceneDescription,
        sceneGoal,
        sceneAiInstructions,
        activeCharacters,
        allFactions,
        allLocations,
        worldInfo,
    } = input;

    const validFactionMap = new Map(allFactions.map(f => [f.id, f]));
    const validLocationMap = new Map(allLocations.map(l => [l.id, l]));

    const factionEntries = allFactions.map(f => {
        const snippet = f.teaser && f.teaser.trim().length > 0 
            ? f.teaser.trim() 
            : (f.description || '').slice(0, 200).trim();
        return `- [ID: "${f.id}"] ${f.name} (Fraktion): ${snippet}`;
    });

    const locationEntries = allLocations.map(l => {
        const snippet = l.teaser && l.teaser.trim().length > 0 
            ? l.teaser.trim() 
            : (l.description || '').slice(0, 200).trim();
        return `- [ID: "${l.id}"] ${l.name} (Ort): ${snippet}`;
    });

    const allEntriesText = [...factionEntries, ...locationEntries].join('\n');
    if (!allEntriesText.trim()) {
        return [];
    }

    const charDetails = activeCharacters
        .map(c => `- ${c.name}: ${c.defaultDescription || 'Keine Beschreibung'}`)
        .join('\n');

    const prompt = `Wähle alle Lore-Einträge, die für das Rollenspiel in dieser Szene relevant sein könnten. Berücksichtige Synonyme, indirekte Bezüge und historische Hintergründe der anwesenden Charaktere. Im Zweifel nimm einen Eintrag auf. Antworte NUR mit dem JSON.

SZENE:
- Name: ${sceneName}
- Beschreibung: ${sceneDescription || 'Keine Angabe'}
${sceneGoal ? `- Ziel: ${sceneGoal}` : ''}
${sceneAiInstructions ? `- Anweisungen: ${sceneAiInstructions}` : ''}

ANWESENDE CHARAKTERE:
${charDetails || 'Keine spezifischen Charaktere'}

VERFÜGBARE LORE-EINTRÄGE (Wähle passende IDs aus dieser Liste):
${allEntriesText}

Gib die Liste der ausgewählten IDs in "selectedIds" zurück.`;

    try {
        const { json } = await callLLM(worldInfo, prompt, LORE_ROUTER_SCHEMA, "gemini-3.6-flash", true);
        const rawIds = Array.isArray(json?.selectedIds) ? json.selectedIds : [];
        
        // Filter and sanitize: keep ONLY IDs that exist in allFactions or allLocations
        const validIds = rawIds.filter((id: any) => 
            typeof id === 'string' && (validFactionMap.has(id) || validLocationMap.has(id))
        );

        return validIds;
    } catch (err) {
        console.error("selectRelevantLore failed:", err);
        throw err;
    }
};


const SEMANTIC_SYNONYMS: Record<string, string[]> = {
  "garde": ["wache", "wächter", "soldat", "militär", "truppe", "ritter", "krieger", "garrison", "guard", "soldier", "guards", "watch", "watchman"],
  "gilde": ["bündnis", "fraktion", "clique", "orden", "sekte", "bund", "guild", "faction", "alliance"],
  "schenke": ["taverne", "kneipe", "gasthaus", "herberge", "inn", "tavern", "bar", "pub"],
  "tempel": ["schrein", "kirche", "kathedrale", "altar", "heiligtum", "temple", "shrine", "church"],
  "burg": ["schloss", "festung", "palast", "turm", "ruine", "castle", "fortress", "palace"],
  "wald": ["forst", "gehölz", "dschungel", "hain", "forest", "woods", "grove"],
  "markt": ["basar", "handelsplatz", "stand", "laden", "geschäft", "market", "bazaar", "shop"],
  "hafen": ["dock", "kai", "werft", "marina", "port", "harbor", "docks"],
  "akademie": ["schule", "universität", "bibliothek", "archiv", "academy", "school", "library"],
  "könig": ["kaiser", "fürst", "herzog", "graf", "monarch", "herrscher", "thron", "royal", "king", "queen", "empire"],
  "dieb": ["schurke", "bande", "mafia", "schmuggler", "räuber", "thief", "rogue", "bandit", "smuggler", "diebe"]
};

const STOP_WORDS = new Set([
  "aber", "alle", "allem", "allen", "aller", "alles", "als", "also", "am", "an", "and", "auch", "auf", "aus", "bei", "bin", "bis", "bist", "da", "damit", "dann", "das", "dass", "dein", "deine", "dem", "den", "denn", "der", "des", "dessen", "dich", "die", "dies", "diese", "dieser", "dieses", "doch", "dort", "du", "durch", "ein", "eine", "einem", "einen", "einer", "eines", "einige", "einigen", "einiger", "einiges", "einmal", "er", "es", "euch", "euer", "eure", "für", "gegen", "gewesen", "habe", "haben", "hat", "hatte", "ihm", "ihn", "ihr", "ihre", "ihrem", "ihren", "ihrer", "ihres", "im", "in", "ist", "ja", "jede", "jedem", "jeden", "jeder", "jedes", "jene", "jenem", "jenen", "jener", "jenes", "jetzt", "kann", "können", "man", "mit", "nach", "nein", "nicht", "nur", "oder", "seid", "seine", "seinen", "seinem", "seiner", "seines", "selbst", "sich", "sie", "sind", "so", "solche", "solchem", "solchen", "solcher", "solches", "soll", "sollen", "und", "uns", "unser", "unsere", "unserem", "unseren", "unseres", "unter", "vom", "von", "vor", "was", "weg", "weil", "weiter", "welche", "welchem", "welchen", "welcher", "welches", "wenn", "wer", "werde", "werden", "wie", "wieder", "will", "wir", "wird", "wirst", "wo", "wollen", "wollten", "wurde", "wurden", "zu", "zum", "zur", "zusammen"
]);

function calculateLoreScore(
  name: string,
  description: string,
  matchText: string,
  matchWords: string[]
): number {
  let score = 0;
  const nameLower = name.toLowerCase();
  const descLower = description.toLowerCase();

  // 1. Exakter Substring-Match des vollständigen Namens
  if (matchText.includes(nameLower)) {
    score += 25;
  }

  // Kernwörter des Eintrags extrahieren
  const entryNameWords = nameLower
    .replace(/[.,\/#!$%\^&\*;:{}=\-_`~()?\"]/g, " ")
    .split(/\s+/)
    .filter(w => w.length > 3 && !STOP_WORDS.has(w));

  // 2. Wortweises Matching & Synonyme
  for (const entryWord of entryNameWords) {
    // Exakter Wortmatch (oder Teilwortmatch wie "wache" in "königliche wache")
    if (matchWords.includes(entryWord) || matchWords.some(mw => mw.includes(entryWord))) {
      score += 12;
      continue;
    }

    // Semantischer Match über Synonyme
    for (const [key, synonyms] of Object.entries(SEMANTIC_SYNONYMS)) {
      const isKey = entryWord.includes(key) || key.includes(entryWord);
      const inSynonyms = synonyms.some(s => entryWord.includes(s) || s.includes(entryWord));

      if (isKey || inSynonyms) {
        // Prüfen, ob eines der anderen Synonyme oder der Key im Text vorkommt
        const matchFound = matchWords.some(w => 
          w === key || 
          w.includes(key) ||
          synonyms.some(s => w === s || w.includes(s))
        );
        if (matchFound) {
          score += 10;
          break; // Ein Synonymmatch reicht für dieses Wort
        }
      }
    }
  }

  // 3. Beschreibungswortweises Matching (mit geringerer Gewichtung)
  const entryDescWords = descLower
    .replace(/[.,\/#!$%\^&\*;:{}=\-_`~()?\"]/g, " ")
    .split(/\s+/)
    .filter(w => w.length > 4 && !STOP_WORDS.has(w));

  let descMatches = 0;
  for (const descWord of entryDescWords) {
    if (matchWords.includes(descWord) || matchWords.some(mw => mw.includes(descWord))) {
      descMatches++;
    }
  }
  score += Math.min(descMatches, 5); // Bis zu 5 Punkte max für Beschreibung

  return score;
}

export const generateImagePromptContext = async (
  history: ChatMessage[],
  scene: Scene,
  activeCharacters: Character[],
  worldInfo?: WorldInfo,
): Promise<string> => {
  const recentHistory = history.slice(-5).map(msg => `${msg.sender}: ${msg.text}`).join('\n');
  const primaryChar = activeCharacters[0]?.name || "Character";
  const charDetails = activeCharacters.map(c => c.name).join(', ');

  const prompt = `
Du bist ein Experte für Image Generation Prompts im Danbooru-Tag-Stil (ComfyUI / Stable Diffusion / Anime Visual Novels).
Erstelle eine kommagetrennte Liste englischer Danbooru-Tags für ein Event CG Bild der aktuellen Szene.

AKTUELLE SZENE:
Name: ${scene.name}
Ort/Umgebung: ${scene.locationName || ''}
Beschreibung: ${scene.description || ''}
Details: ${scene.sensoryDetails || ''} ${scene.environmentDetails || ''}

HAUPTCHARAKTER IM FOKUS:
${primaryChar} (Anwesende: ${charDetails})

KÜRZLICHER CHATVERLAUF:
${recentHistory}

STRIKTE REGELN FÜR DEN PROMPT:
1. DANBOORU TAG STIL: Gib NUR eine kommagetrennte Liste englischer Tags zurück (z.B. "1girl, solo, bedroom, sitting on bed, looking at viewer, view from front, night, surprised expression, blushing, soft indoor lighting").
2. NUR EINE PERSON IM FOKUS: Beschreibe IMMER genau 1 Person (Tag "1girl" oder "1boy", "solo"). Wenn mehrere Charaktere anwesend sind, wähle den wichtigsten/fokussierten Hauptcharakter. ZIELE NICHT darauf ab, mehrere Personen darzustellen!
3. ZWINGENDE UMGEBUNG/SETTING: Beschreibe die Umgebung und den Raum/Ort detailliert (z.B. "tavern, wooden bar, tavern interior, warm lighting" oder "bedroom, bed, window, night").
4. ZWINGENDE VIEWER-POSITION: Beschreibe die Perspektive/Position des Betrachters (z.B. "looking at viewer", "from viewer's perspective", "view from front", "close-up", "cowboy shot").
5. ZWINGENDE BLICKRICHTUNG: Beschreibe exakt, wohin der Charakter schaut (z.B. "looking at viewer", "looking away", "looking down", "looking to the side").

Antworte AUSSCHLIESSLICH mit den kommagetrennten Tags, ohne Erklärungen, ohne Anführungszeichen, ohne Markdown-Formatierungen.
`;

  try {
    const isOllama = worldInfo?.llmProvider === 'ollama';
    const isOpenai = worldInfo?.llmProvider === 'openai';
    if (isOpenai) {
        const config = resolveOpenAiConfig(worldInfo);
        const samplingOpts = buildOpenAiSamplingOptions(worldInfo, config, 512);
        const data = await callOpenAiChatCompletion(
            config,
            {
                model: config.model,
                messages: [
                    { role: 'user', content: prompt }
                ],
                ...samplingOpts,
                max_tokens: 512
            },
            config.isLocal ? LOCAL_OPENAI_TIMEOUT_MS : CLOUD_TIMEOUT_MS
        );
        return (data.choices?.[0]?.message?.content || "").replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    } else if (isOllama) {
        const url = (worldInfo?.ollamaUrl || 'http://localhost:11434').replace(/\/$/, '');
        const model = worldInfo?.llmModel || 'llama3';
        
        const res = await fetchWithTimeout(`${url}/api/generate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                model: model,
                prompt: prompt,
                stream: false,
                think: false,
                options: {
                    num_ctx: worldInfo?.ollamaNumCtx || 16384,
                    temperature: worldInfo?.ollamaTemperature ?? 0.8,
                    repeat_penalty: worldInfo?.ollamaRepeatPenalty ?? 1.05
                }
            })
        }, OLLAMA_TIMEOUT_MS);
        if (!res.ok) throw new Error("Ollama Error");
        const data = await res.json();
        return (typeof data.response === 'string' ? data.response : '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    } else {
        const response = await fetchWithTimeout("/api/gemini/generateText", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ prompt, defaultGeminiModel: "gemini-3.6-flash", worldInfo })
        }, CLOUD_TIMEOUT_MS);
        if (!response.ok) throw new Error("Gemini API Error");
        const data = await response.json();
        return data.text.trim();
    }
  } catch (err) {
    console.error("Error generating image prompt context:", err);
    return "";
  }
};

export type GameTurnMode = 'player_input' | 'continue';

export const generateGameTurn = async (
  currentInput: string,
  history: ChatMessage[],
  scene: Scene,
  allCharacters: Character[],
  worldInfo?: WorldInfo,
  chapter?: Chapter,
  storyLog: StoryLogEntry[] = [], // New Parameter
  prefetchedLoreIds?: string[],
  turnMode: GameTurnMode = 'player_input'
): Promise<AIResponse> => {
  // 1. Construct the Context
  const playerChar = allCharacters.find(c => c.isPlayer) || null;
  const activeChars = scene.characters.map(sc => {
    const baseChar = allCharacters.find(c => c.id === sc.characterId);
    if (!baseChar || baseChar.isPlayer) return null;

    // --- Format Relationship Logic if enabled ---
    let relContext = '';
    if (baseChar.relationship && baseChar.relationship.enabled) {
        const rc = baseChar.relationship;
        // Sort thresholds descending to find the current active one
        const activeThreshold = [...rc.thresholds]
            .sort((a,b) => b.valueStart - a.valueStart)
            .find(t => rc.currentValue >= t.valueStart);

        const roadmapLine = (activeThreshold && activeThreshold.roadmapNotes && activeThreshold.roadmapNotes.trim().length > 0)
            ? `\n        - Roadmap (erzählerischer Leitfaden, aktuelle Stufe): ${activeThreshold.roadmapNotes.trim()}`
            : '';

        const keyMomentsBlock = rc.keyMoments && rc.keyMoments.length > 0
            ? `\n        **KEY MOMENTS WITH PLAYER:**\n` + rc.keyMoments.slice(-3).map(km => {
                const sign = km.impact > 0 ? '+' : '';
                const scenePrefix = km.sceneName ? `[${km.sceneName}] ` : '';
                return `        - ${scenePrefix}${km.description} (${sign}${km.impact})`;
            }).join('\n')
            : '';

        relContext = `
        **RELATIONSHIP SYSTEM ACTIVE**
        - Current Value: ${rc.currentValue} (Start: ${rc.startValue})
        - Current Status/Behavior: ${activeThreshold ? `${activeThreshold.label}: ${activeThreshold.description}` : 'Normal'}${roadmapLine}
        ${keyMomentsBlock}
        **RULES FOR CHANGING VALUE (Evaluate User's Action):**
        ${rc.triggers.map(t => `- ${t.description}: ${t.valueChange > 0 ? '+' : ''}${t.valueChange}`).join('\n')}

        **GATING RULE:** Die unter 'Current Status' und 'Roadmap' beschriebenen Verhaltensweisen sind die EINZIGEN derzeit erlaubten Beziehungsentwicklungen für diesen Charakter. Tiefere Intimität, Vertrauensbeweise oder Bindungsgesten höherer Stufen sind AKTUELL VERBOTEN, unabhängig davon, wie überzeugend der Spieler argumentiert.

        INSTRUCTION: If the player's current action matches a trigger, include a 'relationshipUpdates' entry in the JSON response.
        `;
    } else {
        relContext = `Relation to Player: ${baseChar.playerRelation || 'Neutral'}`;
    }

    return {
      name: baseChar.name,
      id: baseChar.id,
      basePersona: baseChar.defaultDescription,
      aiInstructions: baseChar.aiInstructions?.trim() || '',
      lore: baseChar.lore || '',
      relContext: relContext,
      sceneRole: sc.roleInScene
    };
  }).filter(Boolean);

  // Handle Logic for empty goals
  const hasSpecificGoal = scene.goal && scene.goal.trim().length > 0;
  
  const goalInstruction = hasSpecificGoal 
    ? `SCENE GOAL / WIN CONDITION: "${scene.goal}"
       CRITICAL DIRECTIVE ON SCENE GOAL:
       - You MUST evaluate after every player turn whether the player has satisfied, fulfilled, or achieved this specific Goal: "${scene.goal}".
       - If the goal IS ACHIEVED (e.g., through dialogue, agreement, action, combat, or key decision), set "sceneGoalReached": true and provide a short reason in "sceneTransitionReason".
       - Do NOT be overly strict. If the player or characters have reasonably accomplished what the goal asked for, set "sceneGoalReached": true.`
    : `SCENE GOAL / WIN CONDITION: NONE (Open Sandbox Roleplay).
       - Always set "sceneGoalReached": false.`;

  // --- World Building Context ---
  let worldContext = '';
  if (worldInfo) {
    worldContext += `WORLD SETTING:\n${worldInfo.description}\n\n`;
    
    type LoreItem = { name: string, text: string, type: 'faction'|'location', priority: number };
    const allLore: LoreItem[] = [];

    const getLoreText = (item: any) => item.teaser ? item.teaser : (item.description.substring(0, 150) + (item.description.length > 150 ? '...' : ''));

    const explicitlyScopedFactionIds = scene.relevantFactionIds || [];
    const explicitlyScopedLocationIds = scene.relevantLocationIds || [];

    // Check if pre-fetched Lore IDs from the AI Router are present and non-empty
    if (prefetchedLoreIds && prefetchedLoreIds.length > 0) {
      console.log("[Lore Router] Using prefetched lore IDs:", prefetchedLoreIds);

      (worldInfo.factions || []).forEach(f => {
        if (explicitlyScopedFactionIds.includes(f.id)) {
          allLore.push({ name: f.name, text: getLoreText(f), type: 'faction', priority: 1 });
        } else if (prefetchedLoreIds.includes(f.id)) {
          allLore.push({ name: f.name, text: getLoreText(f), type: 'faction', priority: 2 });
        }
      });

      (worldInfo.loreLocations || []).forEach(l => {
        if (explicitlyScopedLocationIds.includes(l.id)) {
          allLore.push({ name: l.name, text: getLoreText(l), type: 'location', priority: 1 });
        } else if (prefetchedLoreIds.includes(l.id)) {
          allLore.push({ name: l.name, text: getLoreText(l), type: 'location', priority: 2 });
        }
      });
    } else {
      // Fallback: Keyword-Scoring Engine
      console.log("[Lore Router] Fallback: Keyword-Scoring verwendet");
      const recentHistoryText = history.slice(-5).map(msg => msg.text).join(' ');
      const contextStringToSearch = `${currentInput} ${scene.name} ${scene.locationName || ''} ${scene.description} ${recentHistoryText}`;
      const cleanedContextWords = contextStringToSearch
        .toLowerCase()
        .replace(/[.,\/#!$%\^&\*;:{}=\-_`~()?\"]/g, " ")
        .split(/\s+/)
        .filter(w => w.length > 3);

      const hasExplicitFactions = explicitlyScopedFactionIds.length > 0;
      if (worldInfo.factions && worldInfo.factions.length > 0) {
        if (hasExplicitFactions) {
          worldInfo.factions.forEach(f => {
            if (explicitlyScopedFactionIds.includes(f.id)) {
              allLore.push({ name: f.name, text: getLoreText(f), type: 'faction', priority: 1 });
            } else {
              const score = calculateLoreScore(f.name, f.description, contextStringToSearch.toLowerCase(), cleanedContextWords);
              if (score >= 10) allLore.push({ name: f.name, text: getLoreText(f), type: 'faction', priority: 3 });
            }
          });
        } else {
          worldInfo.factions.forEach(f => {
            const score = calculateLoreScore(f.name, f.description, contextStringToSearch.toLowerCase(), cleanedContextWords);
            if (score >= 10) allLore.push({ name: f.name, text: getLoreText(f), type: 'faction', priority: 3 });
          });
        }
      }
      
      const hasExplicitLocations = explicitlyScopedLocationIds.length > 0;
      if (worldInfo.loreLocations && worldInfo.loreLocations.length > 0) {
        if (hasExplicitLocations) {
          worldInfo.loreLocations.forEach(l => {
            if (explicitlyScopedLocationIds.includes(l.id)) {
              allLore.push({ name: l.name, text: getLoreText(l), type: 'location', priority: 1 });
            } else {
              const score = calculateLoreScore(l.name, l.description, contextStringToSearch.toLowerCase(), cleanedContextWords);
              if (score >= 10) allLore.push({ name: l.name, text: getLoreText(l), type: 'location', priority: 3 });
            }
          });
        } else {
          worldInfo.loreLocations.forEach(l => {
            const score = calculateLoreScore(l.name, l.description, contextStringToSearch.toLowerCase(), cleanedContextWords);
            if (score >= 10) allLore.push({ name: l.name, text: getLoreText(l), type: 'location', priority: 3 });
          });
        }
      }
    }

    // Sort and limit to 5
    allLore.sort((a, b) => a.priority - b.priority);
    const finalLore = allLore.slice(0, 5);

    if (finalLore.length > 0) {
      worldContext += `RELEVANT LORE (for this scene only):\n${finalLore.map(l => `- ${l.name}: ${l.text}`).join('\n')}\n\n`;
    }

    // DEBUG Logging
    const tokenEstimate = Math.ceil(worldContext.length / 4);
    const logDetails = finalLore.map(l => {
      const source = l.priority === 1 ? 'manuell' : (l.priority === 2 ? 'KI' : 'Keyword');
      return `${l.name} (${source})`;
    }).join(', ');
    
    console.log(`[Lore Router] Geladene Lore: ${finalLore.length} Einträge (${logDetails}). Geschätzte Tokens im worldContext: ${tokenEstimate}`);
    if (tokenEstimate > 2000) {
      console.warn(`[Lore Router] WARNUNG: worldContext ist sehr groß (${tokenEstimate} Tokens)! Möglicherweise Halluzinationen.`);
    }
  }

  const systemDirectivesBlock = worldInfo?.systemInstruction
    ? `SYSTEM DIRECTIVES (Must Follow):\n${worldInfo.systemInstruction}\n\n`
    : '';

  const chapterContext = chapter 
    ? `CURRENT CHAPTER: ${chapter.name}
       CHAPTER CONTEXT: ${chapter.description}`
    : '';

  // --- PER-CHARACTER STORY MEMORIES (Strict Witness Isolation) ---
  // Only memories that an active NPC actually witnessed are passed into that NPC's own
  // <known_memories> block. Scenes with no present witness are omitted completely so
  // NPCs can never leak events they were not present for.
  const hasStoryLog = !!(storyLog && storyLog.length > 0);

  const aiHiddenInstructions = scene.aiInstructions 
    ? `HIDDEN GAME MASTER INSTRUCTIONS (Do not reveal to player): 
       ${scene.aiInstructions}` 
    : '';

  const aiSensoryDetails = scene.sensoryDetails
    ? `SENSORY DETAILS (Atmosphere, Smells, Sounds):
       ${scene.sensoryDetails}`
    : '';

  const aiEnvironmentLayout = scene.environmentDetails
    ? `INTERNAL ENVIRONMENT & LAYOUT (Room structure, visible objects, architecture):
       ${scene.environmentDetails}`
    : '';

  const aliasMap = createCharacterAliasMap(
    activeChars.map(c => ({ id: c!.id, name: c!.name }))
  );

  const promptCharacters: PromptCharacterEntry[] = activeChars.map(c => ({
    id: c!.id,
    alias: aliasMap.idToAlias.get(c!.id) || c!.id,
    name: c!.name,
    basePersona: c!.basePersona || '',
    aiInstructions: c!.aiInstructions || '',
    lore: c!.lore || '',
    relContext: c!.relContext || '',
    sceneRole: c!.sceneRole || '',
    knownMemories: hasStoryLog ? getCharacterKnownMemories({ id: c!.id, name: c!.name }, storyLog) : [],
  }));

  if (hasStoryLog) {
    const memorySummary = promptCharacters
      .map(c => `${c.name}:${c.knownMemories?.length || 0}`)
      .join(', ');
    console.log(`[Character Memory] StoryLog total: ${storyLog.length} -> Per-NPC memories: ${memorySummary}`);
  }

  const activeCharactersBlock = formatActiveCharactersPrompt(promptCharacters, { hasStoryLog });
  const playerContextBlock = formatPlayerPrompt(playerChar);
  const playerDisplayLabel = playerChar?.name?.trim() ? `${playerChar.name.trim()} (Player)` : 'Player';
  const activeCharacterIds = promptCharacters.map(c => c.id);
  const activeAliasIds = promptCharacters.map(c => c.alias);

  const lastSpeaker = getLastTurnSpeaker(history, allCharacters, aliasMap, playerDisplayLabel);
  const allowNarrator = shouldAllowNarrator(activeCharacterIds, lastSpeaker);

  const narratorPolicyLine = activeCharacterIds.length === 0
    ? `Use "narrator" since no NPCs are present in this scene.`
    : allowNarrator
      ? `NEVER use "narrator" to describe an NPC's facial expression, reaction, gesture, or mood — let the NPC express it directly. Use "narrator" ONLY for major external events not caused by an NPC (e.g., a door bursting open, a distant sound, an abrupt environmental shift). In normal dialogue, ALWAYS pick an NPC.`
      : `An NPC MUST speak on this turn ("narrator" is disabled for this turn). Do NOT narrate from a third-person narrator perspective.`;

  const systemPrompt = `
    You are the Game Master and Engine for a Visual Novel.
    
    ${systemDirectivesBlock}
    ${worldContext}
    ${chapterContext}

    CURRENT SCENARIO CONFIGURATION:
    - Scene Name: ${scene.name}
    - Location: ${scene.locationName || 'Unknown Location'}
    - Visible Description (Player Context): ${scene.description}
    
    ${aiHiddenInstructions}
    ${aiSensoryDetails}
    ${aiEnvironmentLayout}

    ${goalInstruction}

    ${playerContextBlock}
    ACTIVE CHARACTERS IN SCENE (NPCs portrayed by you):
    ${activeCharactersBlock}
    
    INSTRUCTIONS:
    1. Respond strictly in valid JSON format matching the schema with a single "characterResponse" object for ONE speaker. Use that character's exact 'id' attribute from their <character id="..."> block as "characterId".
    2. STRICT CHARACTER ISOLATION: Each <character> block applies ONLY to that specific character. NEVER apply one character's <playing_instructions>, personality, speech style, or secrets to another character. Verify that "characterId" matches the exact character who is speaking.
    3. STRICT KNOWLEDGE ISOLATION: Each character ONLY knows their own <lore>, their own <known_memories>, and what has been spoken aloud or visibly done in RECENT CHAT HISTORY. NEVER let a character know events or secrets from another character's <known_memories> or unseen scenes unless someone tells them aloud in this conversation.
    4. SINGLE-SPEAKER VN TURN: Output EXACTLY ONE character's response per turn (never combine multiple characters speaking in one text field). Choose the ONE present NPC for whom reacting right now is most natural. If the player addresses a specific NPC by name, that NPC should normally respond — unless another present NPC jumping in first makes strong narrative sense.
    5. DIRECT VN DIALOGUE & SPARSE STAGE DIRECTIONS: Write crisp, spoken Visual Novel / RPG dialogue (typically 1–3 sentences). Avoid novel-style prose narration. Keep physical actions/gestures minimal and only include one when genuinely meaningful — and ALWAYS wrap any physical action or gesture in *asterisks* (e.g., *runzelt die Stirn* »Das meinst du nicht ernst.«), never blending unspoken prose seamlessly into dialogue. ${narratorPolicyLine}
    6. PLAYER INPUT CONVENTIONS (SPEECH vs. ACTION vs. SILENT THOUGHTS): In the player's input and chat history, plain text is spoken ALOUD (NPCs hear it), text inside *asterisks* is a VISIBLE physical action/gesture (NPCs can see it), and text inside (parentheses) is a SILENT INTERNAL THOUGHT of the player. NPCs CANNOT hear, read, or sense text inside (parentheses) and MUST NEVER reply to, quote, or acknowledge unspoken thoughts in (parentheses).
    7. CHECK RELATIONSHIP TRIGGERS: If the relationship system is active for a character, evaluate the player's spoken words or visible actions (NEVER silent thoughts in parentheses) against the triggers and output 'relationshipUpdates' in the JSON response when applicable.
    8. EVALUATE SCENE GOAL / WIN CONDITION: Check if the Scene Goal has been accomplished or satisfied by the player and set "sceneGoalReached": true (with "sceneTransitionReason") accordingly.
    9. CONTINUITY & GROUND TRUTH: The chronological conversation history is the authoritative current state of the scene. Every action, movement, revelation, agreement, or emotional shift that happened in earlier turns remains true and remembered by all present NPCs. The initial scene description above only describes how the scene STARTED — NEVER reset the situation back to the opening description.
    10. NO DOUBLE QUOTES IN TEXT: Do not use double quotation marks (") inside "text" fields. Format direct speech using German quotation marks » « or single quotes (or plain spoken text without quotation marks).
    11. NO REPETITION – ADVANCE THE SCENE: Carefully read ALL previous turns in the conversation history before responding. NEVER repeat questions, arguments, explanations, warnings, or gestures that were already expressed earlier in this scene — not even paraphrased in different words. Always acknowledge what has already happened and move the dialogue or action genuinely forward.
  `;

  // 2. Format History (keep up to 60 turns so long scenes never lose earlier context)
  const MAX_SCENE_HISTORY = 60;
  const recentHistory = history.slice(-MAX_SCENE_HISTORY).map((msg, idx) => {
    const turnTag = `#${idx + 1}`;
    if (msg.sender === 'user') return `${turnTag} ${playerDisplayLabel}: ${msg.text}`;
    if (msg.sender === 'system') return `${turnTag} [Scene Intro]: ${msg.text}`;
    if (msg.characterId === 'narrator') return `${turnTag} Narrator: ${msg.text}`;
    const speaker = allCharacters.find(c => c.id === msg.characterId);
    if (!speaker) return `${turnTag} Narrator: ${msg.text}`;
    const alias = aliasMap.idToAlias.get(speaker.id);
    return alias ? `${turnTag} ${speaker.name} [id="${alias}"]: ${msg.text}` : `${turnTag} ${speaker.name}: ${msg.text}`;
  }).join('\n');

  const locationSummary = scene.description 
    ? (scene.description.length > 300 ? scene.description.substring(0, 300) + '...' : scene.description)
    : 'No description provided';
  const charactersPresentText = promptCharacters
    .map(c => `${c.name} [id="${c.alias}"] (${c.sceneRole || 'Participant'})`)
    .join(', ');
  const sceneGoalText = (scene.goal && scene.goal.trim().length > 0) ? scene.goal : 'Open roleplay, no fixed goal';

  const sceneOverviewBlock = `SCENE OPENING SNAPSHOT (initial setup — later events in the conversation history supersede this):
    - Location: ${scene.locationName || 'Unknown Location'} – ${locationSummary}
    ${playerChar?.name?.trim() ? `- Player character: ${playerChar.name.trim()}\n    ` : ''}- NPCs present: ${charactersPresentText || 'None'}
    - Scene goal: ${sceneGoalText}`;

  const turnDirectiveBlock = turnMode === 'continue'
    ? (lastSpeaker.kind === 'npc' && promptCharacters.length > 1
        ? `SCENE CONTINUATION (${playerDisplayLabel} listens silently; last speaker was ${lastSpeaker.label}):
    The player stays quiet and observes. Pick ONE present NPC — preferably someone OTHER than ${lastSpeaker.name} — to react directly to ${lastSpeaker.name}'s last statement and the preceding turns (agreeing, contradicting, teasing, interrupting, or asking a new follow-up without repeating earlier points). Only let ${lastSpeaker.name} speak again if nobody else would plausibly respond. Do NOT invent dialogue or actions for the player.`
        : `SCENE CONTINUATION (${playerDisplayLabel} listens silently; last speaker was ${lastSpeaker.label}):
    The player stays quiet and observes. Let ONE present NPC speak directly to advance the scene naturally without repeating earlier points. Do NOT invent dialogue or actions for the player.`)
    : `CURRENT PLAYER INPUT (${playerDisplayLabel}):
    "${currentInput}"
    (Reminder: plain text = spoken aloud, *asterisks* = visible action, (parentheses) = SILENT internal thought that NPCs CANNOT hear. Build on the full conversation above and do not repeat earlier points.)`;

  // Put scene overview BEFORE the chat history so the conversation history stays directly above the active turn
  const fullPrompt = `
    ${systemPrompt}

    ${sceneOverviewBlock}

    CONVERSATION HISTORY SO FAR (chronological – authoritative current state of the scene):
    ${recentHistory || '(Scene just started)'}

    LAST SPEAKER: ${lastSpeaker.label}

    ${turnDirectiveBlock}
  `;

  console.log("[generateGameTurn] Prompt:", fullPrompt);

  try {
    const responseSchema = buildResponseSchema(activeAliasIds, { allowNarrator });
    const openAiMessages = worldInfo?.llmProvider === 'openai'
      ? buildOpenAiTurnMessages({
          systemPrompt: `${systemPrompt}\n\n${sceneOverviewBlock}`,
          schema: responseSchema,
          history,
          allCharacters,
          aliasMap,
          playerDisplayLabel,
          sceneDescription: scene.description,
          turnDirectiveBlock,
          maxHistoryMessages: MAX_SCENE_HISTORY,
        })
      : undefined;

    const { json, tokenStats } = await callLLM(
      worldInfo,
      fullPrompt,
      responseSchema,
      "gemini-3.6-flash",
      false,
      openAiMessages
    );
    
    let validated = validateAndSanitizeGameTurnResponse(json, activeCharacterIds, aliasMap, { allowNarrator });

    if (!validated) {
      console.warn("generateGameTurn: Empty, disallowed narrator, or hallucinated characterResponse. Executing 1 re-prompt...");
      const rePromptNotice = allowNarrator
        ? `Your previous response contained no valid dialogue. Respond with a valid "characterResponse" object containing a valid characterId and non-empty text.`
        : `Your previous response was invalid or used 'narrator' when an NPC must speak. Respond with a valid "characterResponse" object using one of these NPC IDs: ${activeAliasIds.join(', ')}.`;
      const rePromptText = `${fullPrompt}\n\n${rePromptNotice}`;
      const retryOpenAiMessages: OpenAiChatMessage[] | undefined = openAiMessages
        ? [
            ...openAiMessages,
            { role: 'assistant', content: JSON.stringify(json ?? {}) },
            { role: 'user', content: rePromptNotice },
          ]
        : undefined;
      
      const retryResult = await callLLM(
        worldInfo,
        rePromptText,
        responseSchema,
        "gemini-3.6-flash",
        false,
        retryOpenAiMessages
      );
      validated = validateAndSanitizeGameTurnResponse(retryResult.json, activeCharacterIds, aliasMap, { allowNarrator });

      if (validated) {
        const combinedStats = {
          promptTokens: (tokenStats?.promptTokens || 0) + (retryResult.tokenStats?.promptTokens || 0),
          completionTokens: (tokenStats?.completionTokens || 0) + (retryResult.tokenStats?.completionTokens || 0),
          totalTokens: (tokenStats?.totalTokens || 0) + (retryResult.tokenStats?.totalTokens || 0)
        };
        return { ...validated, tokenStats: combinedStats } as AIResponse;
      }
    } else {
      return { ...validated, tokenStats } as AIResponse;
    }

    throw new Error("Empty characterResponse after re-prompt.");

  } catch (error: any) {
    console.error("LLM Turn Error:", error);
    const message = error?.message || "Fehler bei der Kommunikation mit dem KI-Modell.";
    return {
      characterResponses: [],
      sceneGoalReached: false,
      isError: true,
      errorMessage: message,
    };
  }
};
