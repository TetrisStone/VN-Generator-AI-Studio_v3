
export interface SceneCharacterConfig {
  characterId: string;
  roleInScene?: string;
  /** If true, this character starts visible on the VN stage (up to 3 total stage portraits). */
  startOnStage?: boolean;
}

export type CompanionEffectAction = 'join' | 'leave' | 'unavailable' | 'available';

export interface SceneEffect {
  type: 'scene' | 'transition' | 'companion';
  targetId: string;
  action: 'unlock' | 'lock' | CompanionEffectAction;
  /** Optional story reason shown in Companion menu when action === 'unavailable' */
  reason?: string;
}

export interface RelationshipTrigger {
    id: string;
    description: string;
    valueChange: number;
}

export interface RelationshipThreshold {
    id: string;
    label: string;
    valueStart: number;
    description: string;
    roadmapNotes?: string;  // NEU: erzählerischer Leitfaden NUR für diese Stufe
}

export interface RelationshipKeyMoment {
    id: string;
    timestamp: number;
    description: string;   // reason aus relationshipUpdates
    impact: number;        // der change-Wert
    emotionalTone: 'positive' | 'negative' | 'neutral';
    sceneName?: string;
}

export interface RelationshipConfig {
    enabled: boolean;
    currentValue: number;
    startValue: number;
    triggers: RelationshipTrigger[];
    thresholds: RelationshipThreshold[];
    keyMoments?: RelationshipKeyMoment[];
}

export type AttackRange = 'melee' | 'ranged';
export type HeroCombatClass = 'tank' | 'fighter' | 'scout' | 'mage' | 'strategist';
export type EnemyArchetype = 'scout' | 'brawler' | 'guard' | 'ranged' | 'elite' | 'boss';

export type CustomAbilityCategory = 'melee_attack' | 'ranged_attack' | 'ally_buff' | 'enemy_debuff';
export type CustomAbilityTargetScope = 'single' | 'front_row' | 'all' | 'self' | 'ally' | 'all_allies';
export type CustomAbilityPowerTier = 'light' | 'medium' | 'heavy';
export type AbilityElement = 'none' | 'fire' | 'ice' | 'lightning' | 'shadow' | 'poison';
export type CustomAbilityModuleId =
  | 'poison'
  | 'burn'
  | 'weaken'
  | 'expose'
  | 'heal'
  | 'empower_next'
  | 'atk_buff'
  | 'shieldwall'
  | 'gain_ap';

export interface CustomAbility {
  name: string;
  category: CustomAbilityCategory;
  targetScope: CustomAbilityTargetScope;
  powerTier?: CustomAbilityPowerTier;
  element?: AbilityElement;
  modules: CustomAbilityModuleId[];
  /** Optional GLB clip name override (falls back to character's special animation / 'cast') */
  animClip?: string;
}

export interface FormationSlotPos {
  row: number;  // 0 = Front (Reihe 1), 1 = Mitte (Reihe 2), 2 = Hinten (Reihe 3)
  lane: number; // 0 = Links, 1 = Mitte, 2 = Rechts
}

/**
 * Battle values of the turn-based 3x3 battle system (v2).
 * Missing values fall back to the defaults in battle/config.ts or battle/classes.ts.
 */
export interface BattleStats {
  maxHp: number;
  atk: number;
  def: number;
  ini: number;          // sight range in sub-tiles
  combatClass?: HeroCombatClass;
  attackRange?: AttackRange;
  critChance?: number;  // 0..1
  maxKraft?: number;    // enemies only
  kraftResist?: number; // 0..1, enemies only (e.g. bosses 0.4)
  abilityId?: string;
  customAbility?: CustomAbility;
}

export type VideoContentRating = 'normal' | 'rg18' | 'explicit';

export interface BattleVideoRoleLists {
  executer?: string[];
  victim?: string[];
}

export interface BattleVideoConfig {
  /** Execute finisher videos (RG 18) */
  rg18?: BattleVideoRoleLists;
  /** Finish finisher videos (Explicit) */
  explicit?: BattleVideoRoleLists;
}

/** Dedicated enemy template managed in the Editor's Bestiary / Enemies tab */
export interface EnemyTemplate {
  id: string;
  name: string;
  description?: string;
  archetype: EnemyArchetype;
  tier: number; // 1..5
  portraitSrc?: string | null;
  battleStats: BattleStats;
  model3dSrc?: string | null;
  model3dScale?: number;
  model3dOffsetY?: number;
  model3dRotationY?: number;
  model3dClips?: Partial<Record<BattleClipKey, string>>;
  model3dImpactTimes?: Partial<Record<BattleClipKey, number>>;
  model3dAbilityAnims?: Record<string, AbilityAnimConfig>;
  /** Playback speed multiplier for one-shot combat animations (0.5..3.0, default 1.25) */
  model3dAnimSpeed?: number;
  /** Finisher videos (RG 18 = Execute, Explicit = Finish) as Executer or Victim */
  battleVideos?: BattleVideoConfig;
  updatedAt?: number;
}

export type BattleClipKey =
  | 'idle'
  | 'sit'
  | 'walk'
  | 'combat_idle'
  | 'run'
  | 'attack'
  | 'attack_heavy'
  | 'block'
  | 'cast'
  | 'hit'
  | 'dizzy'
  | 'defeat'
  | 'victory';

export interface AbilityAnimConfig {
  clip?: string;
  impactTime?: number;
  approach?: 'melee' | 'ranged';
}

export interface CharacterImagePrompts {
    trigger?: string;      // z.B. "lstsprk_elr_bs" (LoRA-Triggerwort)
    face?: string;         // z.B. "red_hair, long_hair, blue_eyes"
    hair?: string;         // z.B. "hair_down" oder "ponytail"
    clothes?: string;      // z.B. "silver_blue_armor, gauntlets"
    bodyType?: string;     // z.B. "athletic, tall" (optional)
    loraFileName?: string;       // Auswahl aus Dropdown (z.B. Dateiname des LoRA-Modells)
    checkpointFileName?: string; // Auswahl aus Dropdown (optional, z.B. Dateiname des Checkpoints)
}

export type CharacterImportance = 'main' | 'side';
export type CharacterAlignment = 'gut' | 'boese' | 'neutral';
export type PlayerFieldRole = 'none' | 'active' | 'passive';

export interface Character {
  id: string;
  name: string;
  defaultDescription: string;
  aiInstructions?: string; // Roleplay / behavioral instructions for the AI
  lore?: string;
  aiImagePrompt?: string; // Fallback field for ComfyUI generation
  imagePrompts?: CharacterImagePrompts; // Structured prompt parts
  
  // Categorization & Structure
  importance?: CharacterImportance;
  alignment?: CharacterAlignment;
  /** Marks this character as the player's own character (protagonist, max 1 per project) */
  isPlayer?: boolean;
  /** Optional: show the player character's portrait on stage during VN scenes */
  showPlayerPortraitInScene?: boolean;
  /** Role of the player character in 3D dungeons & combat (none / active fighter / passive Spark support) */
  playerFieldRole?: PlayerFieldRole;
  /** If true, this companion starts recruited & available on New Game */
  startsAsCompanion?: boolean;
  
  // Visuals
  rpgColor: string;
  imageSrc: string | null; // Idle / Standard
  emotions?: {
    happy?: string | null;
    angry?: string | null;
    thoughtful?: string | null;
    shy?: string | null;
    sad?: string | null;
    shocked?: string | null;
    worried?: string | null;
    pout?: string | null;
    lustful?: string | null;
  };
  mapSpriteSrc: string | null;
  bubbleColor?: string;
  isItalic?: boolean;
  
  // Relationships
  playerRelation?: string;
  relationship?: RelationshipConfig;

  // Battle (new system). Old fields (stats, battle sprites/SFX) of legacy
  // projects are ignored and stripped on load.
  battleStats?: BattleStats;
  /** Marks the Spark companion (cannot act, heals / drains Kraft) */
  isSpark?: boolean;

  // 3D Model Visuals (GLB)
  model3dSrc?: string | null;
  model3dScale?: number;
  model3dOffsetY?: number;
  model3dRotationY?: number;
  model3dClips?: Partial<Record<BattleClipKey, string>>;
  model3dImpactTimes?: Partial<Record<BattleClipKey, number>>;
  model3dAbilityAnims?: Record<string, AbilityAnimConfig>;
  /** Playback speed multiplier for one-shot combat animations (0.5..3.0, default 1.25) */
  model3dAnimSpeed?: number;

  // 2D Live Skeletal Rig (.rigby) for Visual Novel & Village Dialogues
  rig2dSrc?: string | null;
  rig2dScale?: number;
  rig2dOffsetY?: number;
  rig2dEmotionMap?: Partial<Record<CharacterEmotion, string>>;
  rig2dTalkAnim?: string;

  /** Finisher videos (RG 18 = Execute, Explicit = Finish) as Executer or Victim */
  battleVideos?: BattleVideoConfig;
}

export interface Scene {
  id: string;
  chapterId?: string;
  mapId?: string; // Mapped WorldMap ID
  name: string;
  order?: number; // Order within the chapter
  isMainScene?: boolean; // true = Hauptszene (Story), false = Nebenszene (Optional)
  
  locationName?: string; 
  backgroundSrc: string | null; 
  introVideoSrc?: string | null;
  description: string; 
  aiInstructions?: string; 
  sensoryDetails?: string; 
  environmentDetails?: string;
  
  goal: string; 
  characters: SceneCharacterConfig[];
  effects?: SceneEffect[]; 
  
  mapIconSrc?: string | null; 
  isRepeatable?: boolean;
  bgmUrl?: string;
  
  // NEU: Szenen-spezifisches Lore-Scoping
  relevantFactionIds?: string[];      // IDs aus WorldInfo.factions
  relevantLocationIds?: string[];     // IDs aus WorldInfo.loreLocations
}

export type CharacterEmotion = 'idle' | 'happy' | 'angry' | 'thoughtful' | 'shy' | 'sad' | 'shocked' | 'worried' | 'pout' | 'lustful';

export interface ChatMessage {
  sender: 'user' | 'model' | 'system';
  characterId?: string;
  emotion?: CharacterEmotion;
  text: string;
  timestamp: number;
}

export interface TokenStats {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface AIResponse {
  characterResponses: {
    characterId: string;
    emotion?: CharacterEmotion;
    text: string;
  }[];
  relationshipUpdates?: {
    characterId: string;
    change: number;
    reason: string;
  }[];
  sceneGoalReached: boolean;
  sceneTransitionReason?: string;
  tokenStats?: TokenStats;
  /** True when the turn failed (timeout, network, or parse error) so the UI can offer retry */
  isError?: boolean;
  errorMessage?: string;
}

export interface Faction {
    id: string;
    name: string;
    description: string;
    teaser?: string;
}

export interface WorldLocation {
    id: string;
    name: string;
    description: string;
    teaser?: string;
}

/** Descriptive project data shown on the Home screen. No technical effect on the game. */
export interface ProjectMeta {
  title: string;
  tagline?: string;
  genre?: string;
  tone?: string;
  targetLength?: string;
  /** Image id (images store) used for hero background, card and emblem */
  coverImageId?: string | null;
  lastEdited?: number;
}

export type EditorTab = 'home' | 'settings' | 'world' | 'chapters' | 'chars' | 'enemies' | 'scenes' | 'maps' | 'dungeons' | 'assets';

export interface WorldInfo {
  projectMeta?: ProjectMeta;
  description: string;
  factions: Faction[];
  loreLocations: WorldLocation[];
  systemInstruction?: string;
  llmProvider?: 'gemini' | 'ollama' | 'openai';
  llmModel?: string;
  ollamaUrl?: string;
  ollamaNumCtx?: number;
  ollamaTemperature?: number;
  ollamaRepeatPenalty?: number;
  openaiApiKey?: string;
  openaiBaseUrl?: string;
  openaiModel?: string;
  openaiReasoningEffort?: 'default' | 'off' | 'low' | 'high';
  openaiTemperature?: number;
  openaiPresencePenalty?: number;
  openaiMinP?: number;
  openaiMaxTokens?: number;
  comfyUrl?: string;
  comfyEnabled?: boolean;
  comfyWorkflow?: string;
}

export interface Chapter {
  id: string;
  name: string;
  description: string;
  order?: number; // Chronological chapter number / position
}

export interface MapSpot {
  id: string;
  x: number;
  y: number;
  type: 'scene' | 'character' | 'transition' | 'dungeon';
  sceneId?: string;
  characterId?: string;
  targetMapId?: string;
  dungeonId?: string;
  visualCharacterId?: string;
}

export interface WorldMap {
  id: string;
  name: string;
  backgroundSrc: string | null;
  bgmUrl?: string;
  spots: MapSpot[];
}

export interface StoryLogEntry {
    id: string;
    sceneName: string;
    locationName: string;
    charactersInvolved: string[]; // Names
    /** IDs of all NPC characters present in the scene (exact witness list for memory isolation) */
    presentCharacterIds?: string[];
    summary: string;
    timestamp: number;
    importance?: 'critical' | 'major' | 'minor';
    tags?: string[];
    referencedCharacterIds?: string[];
}

export type CompanionAvailability = 'available' | 'unavailable';

export interface CompanionStateEntry {
    status: CompanionAvailability;
    unavailableReason?: string;
    joinedAt?: number;
}

export interface RPGState {
    currentMapId: string;
    currentChapterId?: string;
    completedSceneIds: string[];
    unlockedIds: string[];
    hiddenIds: string[];
    ongoingScenes: Record<string, ChatMessage[]>;
    storyLog: StoryLogEntry[]; // New history field
    /** Persistent dungeon enemy state, key `${dungeonId}:${placementId}` */
    dungeonEnemyState?: Record<string, { kraft?: number; defeated?: boolean }>;
    /** Recruited companions & whether they are currently available in the story */
    companions?: Record<string, CompanionStateEntry>;
    /** Ordered default party member IDs (max 4; slot 0 is the 3D dungeon leader) */
    defaultPartyIds?: string[];
    /** Custom 3x3 battle formation per character id (row 0..2, lane 0..2) */
    partyFormation?: Record<string, FormationSlotPos>;
    /** Preferred leader id when two frontmost party members share the same row (left vs right) */
    formationLeaderTieBreak?: string;
}

export interface GameState {
  currentSceneIndex: number;
  history: ChatMessage[];
  isProcessing: boolean;
  gameOver: boolean;
  timestamp?: number;
  rpgState?: RPGState;
  vnState?: any;
}

export interface GameSaveData {
    rpgState: RPGState;
    vnState: any | null;
    characterState?: Record<string, Partial<Character>>;
    timestamp: number;
}

// ==================== ASSET LIBRARY TYPES ====================
export type AssetCategory = 'maps' | 'scene_bg' | 'characters' | 'dungeon_3d' | 'animation_3d' | 'loading_screen' | 'audio' | 'video';

export interface Animation3dAssetMeta {
  format?: 'fbx' | 'glb' | 'gltf';
  durationSec?: number;
  boneCount?: number;
  clipNames?: string[];
}

export interface VideoAssetMeta {
  rating: VideoContentRating;
  tags?: string[];
}

export interface CharacterAssetMeta {
  alignment?: 'gut' | 'neutral' | 'boese' | string;
  species?: 'mensch' | 'furry' | 'anthro' | 'modifiziert' | string;
  gender?: 'maennlich' | 'weiblich' | 'diverse' | string;
  archetype?: 'adel' | 'buerger' | 'arm' | 'ritter' | 'magier' | 'soeldner' | string;
}

export interface LocationAssetMeta {
  environment?: 'indoor' | 'outdoor' | 'dungeon' | string;
  tags: string[];
}

export interface AssetItem {
  id: string;
  name: string;
  category: AssetCategory;
  fileUrl: string | null; // Image/Audio/Video/Model ID or DataURL in IndexedDB
  assetType?: 'image' | 'audio' | 'video' | 'model';
  /** Chunk/prop role for category === 'dungeon_3d' (floor 8x8m, wall 8m, door, building, prop) */
  dungeonChunkType?: DungeonChunkType;
  fileSize?: number;
  characterMeta?: CharacterAssetMeta;
  locationMeta?: LocationAssetMeta;
  videoMeta?: VideoAssetMeta;
  animationMeta?: Animation3dAssetMeta;
  assignedTo?: {
    type:
      | 'character_idle'
      | 'character_emotion'
      | 'character_sprite'
      | 'character_map'
      | 'scene_bg'
      | 'map_bg'
      | 'dungeon_chunk'
      | 'scene_bgm'
      | 'map_bgm'
      | 'dungeon_bgm'
      | 'dungeon_battle_bgm'
      | 'scene_intro_video'
      | 'dungeon_event_video'
      | 'character_battle_video'
      | 'enemy_battle_video';
    targetId: string;
    targetName?: string;
    emotionName?: string;
  };
  createdAt: number;
}

// ==========================================================================
// 3D Dungeons — the "Build Yourself" GLB sandbox integrated as project data
// (DungeonEditor tab). Exact chunk/figure semantics live in the editor view.
// ==========================================================================

export type DungeonAtmospherePresetId =
  | 'sunny_village'
  | 'golden_hour'
  | 'moonlit_night'
  | 'torch_dungeon'
  | 'misty_forest'
  | 'studio_classic';

export type DungeonParticleStyle =
  | 'auto'
  | 'none'
  | 'pollen'
  | 'fireflies'
  | 'embers'
  | 'spores';

export interface DungeonAtmosphereValues {
  /** Renderer toneMappingExposure (0.4 - 1.8) */
  exposure?: number;
  /** Sun / key light azimuth angle in degrees (0 - 360) */
  sunAzimuth?: number;
  /** Sun / key light elevation angle in degrees (15 - 80) */
  sunElevation?: number;
  /** Real-time soft shadows enabled */
  shadowsEnabled?: boolean;
  /** IBL environment reflection intensity (0 - 1.5) */
  envIntensity?: number;
  /** Atmospheric fog / distance haze intensity (0 - 1) */
  fogStrength?: number;
  /** Warm flickering point light following the hero (ideal for dungeons & nights) */
  playerTorch?: boolean;
  /** Optional custom backdrop hex color (#rrggbb) overriding the preset sky gradient */
  customBgColor?: string;
  /** Atmospheric floating particle style ('auto' follows the active preset) */
  particleStyle?: DungeonParticleStyle;
  /** Atmospheric particle density (0 - 1) */
  particleDensity?: number;
  /** Subtle HDR bloom glow strength (0 - 1) */
  bloomStrength?: number;
}

export interface DungeonSectionAtmosphere extends DungeonAtmosphereValues {
  preset: DungeonAtmospherePresetId;
  /** Remembered user tweaks per preset so switching presets to compare never loses edits */
  presetOverrides?: Partial<Record<DungeonAtmospherePresetId, DungeonAtmosphereValues>>;
}

export type DungeonLightKind = 'lantern' | 'torch' | 'campfire' | 'arcane' | 'crystal';

/** Freely placed 3D point light source (lantern, torch, campfire, magic glow) in a dungeon/village section */
export interface DungeonLightPlacement {
  id: string;
  kind: DungeonLightKind;
  sectionId?: string; // undefined = root section
  worldX: number;
  worldZ: number;
  /** Height above floor plane in meters */
  heightY: number;
  /** Hex color (#rrggbb) */
  color: string;
  /** PointLight intensity (0.5 - 25) */
  intensity: number;
  /** Light attenuation distance in meters (2 - 24) */
  distance: number;
  /** Organic flicker / pulse amount (0 - 1) */
  flicker: number;
  /** Show visible glowing core + halo in play mode (false = hidden light tucked inside a 3D lamp/window) */
  showGlow: boolean;
  /** Optional custom name in editor */
  label?: string;
}

export interface DungeonSection {
  id: string;
  name: string;
  atmosphere?: DungeonSectionAtmosphere;
}

export type DungeonStructuralChunkType = 'floor' | 'wall' | 'door';
export type DungeonPropKind = 'building' | 'prop';
export type DungeonChunkType = DungeonStructuralChunkType | DungeonPropKind | 'npc';
export type DungeonNpcKind = 'npc' | 'enemy';

export type DungeonZoneKind = 'portal' | 'event';
export type DungeonZoneTriggerMode = 'walk_in' | 'interact' | 'both';
export type DungeonNpcSceneTriggerMode = 'none' | 'fixed' | 'auto_character';
export type DungeonNpcDialogueMode = 'none' | 'bark' | 'ai_chat';

/** Return position saved when a VN story scene is launched from 3D Dungeon/Village play mode */
export interface DungeonReturnPoint {
  dungeonId: string;
  sectionId: string;
  col: number;
  row: number;
  facingAngle: number;
}

/** One uploaded chunk/prop/NPC GLB file, reusable for arbitrarily many placements */
export interface DungeonChunkLibraryEntry {
  id: string;
  type: DungeonChunkType;
  fileName: string;
  fileSize: number;
  assetId?: string;
  dataBase64?: string; // Legacy Data URL fallback
}

/** One placed structural chunk copy on the 8m chunk grid (base copies excluded) */
export interface DungeonChunkPlacement {
  id: string;
  type: DungeonStructuralChunkType;
  libraryId: string;
  cellX: number;
  cellZ: number;
  rotationY: number; // degrees, multiple of 90
  sectionId?: string; // undefined = root section
  portalId?: string; // paired door or portal-zone instance (section transition)
  pairColorIndex?: number;
}

/** One freely placed 3D building or prop standing on floor tiles */
export interface DungeonPropPlacement {
  id: string;
  kind: DungeonPropKind;
  libraryId: string;
  /** World X coordinate on the floor plane (meters) */
  worldX: number;
  /** World Z coordinate on the floor plane (meters) */
  worldZ: number;
  /** Vertical offset above floor surface (meters, default 0) */
  offsetY?: number;
  /** Rotation around Y axis in degrees (0..360) */
  rotationY: number;
  /** Scale multiplier relative to category-normalized default size (default 1.0) */
  scale?: number;
  /** Dungeon section id; undefined = root section */
  sectionId?: string;
  /** Whether overlapping walkable sub-tiles block movement (default true) */
  blocksMovement?: boolean;
  /** Optional scene opened when pressing E near this building/prop in Play Mode */
  sceneId?: string;
  /** Optional 1..N in-world inspection lines shown when no active story scene triggers */
  inspectLines?: string[];
  /** Optional custom label shown in Play Mode interaction HUD */
  label?: string;
}

export type DungeonTrapTargetMode = 'leader' | 'random' | 'specific' | 'all';
export type DungeonTrapOutcome = 'none' | 'defeat_run' | 'companion_unavailable' | 'companion_leave';

export interface DungeonZoneTrapConfig {
  /** Consequence applied to the hit party member(s) after the trap triggers */
  outcome: DungeonTrapOutcome;
  /** Who gets hit: current leader (front), random alive member, specific character, or whole party */
  targetMode: DungeonTrapTargetMode;
  /** Target character id when targetMode === 'specific' */
  targetCharacterId?: string;
  /** Optional narrative/death reason shown in HUD and Companion menu */
  reason?: string;
  /** Optional multi-select pool of trap videos matched against the hit character's victim videos */
  trapVideos?: string[];
  /** When true, Spark cannot automatically revive a hero defeated by this trap during the run */
  preventSparkRevive?: boolean;
}

export type DungeonZoneDialogueMode = 'none' | 'bark' | 'ai_chat';
export type DungeonZoneAiParticipants = 'party' | 'selected' | 'custom_npc';

/** One freely placed invisible collider volume for section portals or location-based story events */
export interface DungeonZone {
  id: string;
  kind: DungeonZoneKind;
  sectionId?: string;
  label?: string;
  /** World X coordinate on the floor plane (meters) */
  worldX: number;
  /** World Z coordinate on the floor plane (meters) */
  worldZ: number;
  /** Vertical offset above floor surface (meters, default 0) */
  offsetY?: number;
  /** Rotation around Y axis in degrees (0..360); arrow indicates exit/spawn direction for portals */
  rotationY: number;
  /** Box width along local X axis (meters) */
  width: number;
  /** Box depth along local Z axis (meters) */
  depth: number;
  /** Box height along Y axis (meters) */
  height: number;
  /** Trigger behavior: walk_in (auto on enter), interact (click/E like doors), or both */
  triggerMode: DungeonZoneTriggerMode;
  /** For kind === 'portal': paired portal zone or 3D door chunk id (within the same project) */
  portalId?: string;
  /** Shared pair highlight color index across paired doors & portal zones */
  pairColorIndex?: number;
  /** For kind === 'event': optional VN story scene launched when playable */
  sceneId?: string;
  /** When true, play the linked story scene directly in the 3D dungeon overlay instead of switching to full VN view */
  sceneInWorld?: boolean;
  /** For kind === 'event': optional video asset played when this event zone triggers */
  videoSrc?: string | null;
  /** For kind === 'event': optional trap/consequence config (hit target, video matching, defeat/companion removal) */
  trapConfig?: DungeonZoneTrapConfig;
  /** For kind === 'event': direct in-world dialogue mode ('none' | 'bark' | 'ai_chat') */
  eventDialogueMode?: DungeonZoneDialogueMode;
  /** For kind === 'event': optional 1..N in-world bark lines shown when no active story scene triggers */
  barkLines?: string[];
  /** Optional speaker name for event zone barks or custom_npc AI chat */
  barkSpeakerName?: string;
  /** Optional project character id for portrait display during event zone barks */
  barkCharacterId?: string;
  /** Optional image asset URL/ID for custom event NPC portrait in barks or custom_npc AI chat */
  barkPortraitSrc?: string | null;
  /** For eventDialogueMode === 'ai_chat': who participates in the in-world AI conversation */
  aiParticipantMode?: DungeonZoneAiParticipants;
  /** For aiParticipantMode === 'selected': 1..N project character IDs participating */
  aiCharacterIds?: string[];
  /** For aiParticipantMode === 'custom_npc': role label of the standalone event NPC */
  aiNpcRole?: string;
  /** For eventDialogueMode === 'ai_chat': short situation description shown to the AI */
  aiSituation?: string;
  /** For eventDialogueMode === 'ai_chat': optional director/roleplay instructions */
  aiInstructions?: string;
  /** For eventDialogueMode === 'ai_chat': optional conversation goal */
  aiGoal?: string;
  /** For event zones: trigger only once per village/dungeon visit (default true) */
  eventOncePerVisit?: boolean;
}

/** One uploaded character GLB (neutral NPC or enemy), re-placable */
export interface DungeonNpcLibraryEntry {
  id: string;
  kind: DungeonNpcKind;
  fileName: string;
  fileSize: number;
  assetId?: string;
  dataBase64?: string; // Legacy Data URL fallback
  model3dClips?: Partial<Record<BattleClipKey, string>>;
  model3dImpactTimes?: Partial<Record<BattleClipKey, number>>;
  model3dAbilityAnims?: Record<string, AbilityAnimConfig>;
  model3dAnimSpeed?: number;
}

export type DungeonNpcBehaviorMode = 'idle' | 'sit' | 'wander' | 'patrol';
export type DungeonNpcPatrolLoop = 'loop' | 'pingpong';

export interface DungeonNpcPatrolWaypoint {
  col: number;
  row: number;
  pauseSec?: number;
}

/** One placed character standing on a walkable sub-tile */
export interface DungeonNpcPlacement {
  id: string;
  kind: DungeonNpcKind;
  libraryId: string;
  col: number;
  row: number;
  rotationY: number;
  /** Optional per-placement scale multiplier on top of the normalized character height (default: 1.0) */
  scale?: number;
  sectionId?: string;
  /** Phase 2: project character bound to this figure (GLB + stats) */
  characterId?: string;
  /** Bestiary v2: dedicated enemy template bound to this figure (GLB + stats) */
  enemyTemplateId?: string;
  /** Phase 3: scene id opened when interacting with a neutral figure */
  sceneId?: string;
  /** How VN story scenes trigger on interaction ('none' | 'fixed' | 'auto_character') */
  sceneTriggerMode?: DungeonNpcSceneTriggerMode;
  /** Fallback in-world RPG dialogue when no playable VN story scene is active */
  dialogueMode?: DungeonNpcDialogueMode;
  /** 1..N fixed in-world RPG dialogue lines (bark mode) */
  barkLines?: string[];
  /** Custom profile fields for standalone village NPCs (not in the Characters menu) */
  npcName?: string;
  npcRole?: string;
  npcDescription?: string;
  npcAiInstructions?: string;
  npcPortraitSrc?: string | null;
  /** Battle: enemies sharing a groupId fight together */
  groupId?: string;
  /** Exploration behavior mode (applies equally to enemies and neutral NPCs; default: 'idle') */
  behaviorMode?: DungeonNpcBehaviorMode;
  /** Optional explicit GLB/global clip name used as resting/pose clip in 'idle' mode */
  idleClipOverride?: string;
  /** Optional explicit GLB/global clip name used in 'sit' mode (e.g. Sitting Idle vs Sitting Idle_female) */
  sitClipOverride?: string;
  /** Optional fine-tuning world offset (meters) applied in 'sit' mode to align onto chairs/benches */
  sitOffsetX?: number;
  sitOffsetY?: number;
  sitOffsetZ?: number;
  /** Radius in sub-tiles around (col, row) for 'wander' mode (default: 3) */
  wanderRadius?: number;
  /** Ordered sub-tile waypoints for 'patrol' mode (visited from/around home tile) */
  patrolWaypoints?: DungeonNpcPatrolWaypoint[];
  /** Patrol traversal order: 'loop' (circular) or 'pingpong' (back-and-forth); default: 'loop' */
  patrolLoop?: DungeonNpcPatrolLoop;
  /** Movement speed in meters/second for 'wander' / 'patrol' (default: 1.7) */
  moveSpeed?: number;
  /** Minimum pause duration (seconds) between wander/patrol legs (default: 2.0) */
  pauseMinSec?: number;
  /** Maximum pause duration (seconds) between wander/patrol legs (default: 4.5) */
  pauseMaxSec?: number;
}

/** Base chunk/character GLB mounted at the grid origin (incl. user config) */
export interface DungeonBaseGLB {
  fileName: string;
  characterId?: string;
  fileSize?: number;
  assetId?: string;
  dataBase64?: string;
  scale?: number;
  offsetX?: number;
  offsetY?: number;
  offsetZ?: number;
  rotationY?: number;
  useRawScale?: boolean; // character only
  idleClipName?: string; // character only
  runClipName?: string;  // character only
  model3dClips?: Partial<Record<BattleClipKey, string>>;
  model3dImpactTimes?: Partial<Record<BattleClipKey, number>>;
  model3dAbilityAnims?: Record<string, AbilityAnimConfig>;
  model3dAnimSpeed?: number;
  showLeftWall?: boolean; // wall/door layout toggles
  showUpperWall?: boolean;
  showLeftDoor?: boolean;
  showUpperDoor?: boolean;
}

export interface DungeonProject {
  id: string;
  name: string;
  sections: DungeonSection[]; // first entry is always the root section
  baseFloor?: DungeonBaseGLB | null;
  baseWall?: DungeonBaseGLB | null;
  baseDoor?: DungeonBaseGLB | null;
  baseCharacter?: DungeonBaseGLB | null;
  chunkLibrary: DungeonChunkLibraryEntry[];
  placedChunks: DungeonChunkPlacement[];
  placedProps?: DungeonPropPlacement[];
  placedZones?: DungeonZone[];
  placedLights?: DungeonLightPlacement[];
  npcLibrary: DungeonNpcLibraryEntry[];
  placedNpcs: DungeonNpcPlacement[];
  /** Fixed / mandatory character IDs for this dungeon */
  requiredCharacterIds?: string[];
  /** Whether the player can pick/reorder companions before entering (default: true) */
  allowPartySelection?: boolean;
  /** Background music asset ID / URL while exploring this dungeon (looped) */
  bgmUrl?: string;
  /** Background music asset ID / URL during battles in this dungeon (looped; falls back to bgmUrl if unset) */
  battleBgmUrl?: string;
  createdAt: number;
  updatedAt: number;
}
