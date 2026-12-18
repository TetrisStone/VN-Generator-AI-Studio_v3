import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import * as THREE from 'three';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { 
  ArrowLeft, RotateCcw, Upload, Compass, Shield, User, 
  ChevronDown, ChevronUp, ChevronRight, Footprints, Sparkles, Check, 
  Trash2, Sliders, Film, HelpCircle, Layers, Box, Grid, Square, DoorClosed, Layers as LayersIcon, Move, X,
  Users, Swords, Eye, Skull, Zap, PanelLeftClose, PanelLeftOpen, Plus,
  Home, Package, Copy, Magnet, Scan, Link2, Unlink, MessageSquare, UserRound, Sun, Heart, SkipForward,
  Armchair, MapPin, Route, Volume2, VolumeX
} from 'lucide-react';
import {
  AbilityAnimConfig, AssetItem, BattleClipKey, Chapter, Character, ChatMessage,
  EnemyTemplate, FormationSlotPos, RPGState, Scene, WorldInfo,
  DungeonProject, DungeonBaseGLB, DungeonChunkType, DungeonPropKind, DungeonPropPlacement,
  DungeonStructuralChunkType, DungeonNpcPlacement, DungeonNpcDialogueMode, DungeonNpcSceneTriggerMode,
  DungeonNpcBehaviorMode, DungeonNpcPatrolLoop, DungeonNpcPatrolWaypoint,
  DungeonSection, DungeonSectionAtmosphere, DungeonLightKind, DungeonLightPlacement,
  DungeonZone, DungeonZoneKind, DungeonZoneTriggerMode, DungeonReturnPoint,
  DungeonTrapOutcome, DungeonTrapTargetMode, DungeonZoneTrapConfig,
  DungeonZoneDialogueMode, DungeonZoneAiParticipants
} from '../types';
import { isPassivePartyMember } from '../utils/companions';
import { getItem, setItem as setKeyvalItem } from '../utils/db';
import { Party, createProceduralHero } from './battle/figures';
import { Model3dAnimationModal, type AnimationConfigPatch } from './battle/CharacterModel3dAnimations';
import { BattleAnimator, autoMapClipNames, computeCharacterBounds, ensureUniqueMaterials, sanitizeCharacterMaterials, setBattleWeaponsVisible, stripRootMotion } from '../battle/animation';
import { buildPartyRoster, resolveLeaderModel } from '../battle/roster';
import { resolveEnemyStats, resolveSparkStats } from '../battle/stats';
import { ENEMY_GROUP_RADIUS, SPARK_DRAIN_COST, SPARK_HEAL_COST } from '../battle/config';
import { hasLineOfSight, tileDist } from '../battle/detection';
import { hasArenaSpaceAtTile } from '../battle/arena';
import { useBattleScene, type BattleBridge, type EnemyStateMap } from './battle/useBattleScene';
import { BattleOverlay } from './battle/BattleOverlay';
import { DungeonBuilderSidebar } from './DungeonBuilderSidebar';
import { DungeonAtmospherePanel } from './DungeonAtmospherePanel';
import { DungeonLightInspector } from './DungeonLightInspector';
import { VillageDialogueOverlay, type VillageDialogueSession } from './VillageDialogueOverlay';
import { AssetSelectorModal } from './AssetSelectorModal';
import { AsyncVideo } from './ui/AsyncVideo';
import { DungeonLoadingScreen } from './DungeonLoadingScreen';
import { isVideoAssetPlayable } from '../utils/contentSettings';
import { saveAsset } from '../utils/assetStore';
import { createGLTFLoader, createGlbParseCache, loadGlbArrayBuffer, type GlbParseCache } from '../utils/gltfLoader';
import {
  buildRetargetedClipsForModel,
  getClipDisplayLabel,
  hasCompatibleHumanoidRig,
  isGlobalAnimClipName,
} from '../utils/retargetAnimation';
import { optimizeGlbBlob, GlbOptimizationReport, formatBytes } from '../utils/optimizeGlb';
import {
  buildBlockedEdges,
  canStepBetween,
  collectFigureBlockedTiles,
  computePropBlockedTiles,
  findApproachPathToTile,
  findDungeonPath,
  tileKey,
  type PropFootprintObstacle,
} from '../utils/dungeonPathfinding';
import {
  buildDuplicatedNpcPlacement,
  buildPatrolStops,
  clampNpcMoveSpeed,
  clampNpcPauseRange,
  clampNpcScale,
  clampWanderRadius,
  computePatrolPreviewSegments,
  createNpcRuntimeState,
  DEFAULT_NPC_MOVE_SPEED,
  DEFAULT_NPC_PAUSE_MAX,
  DEFAULT_NPC_PAUSE_MIN,
  DEFAULT_WANDER_RADIUS,
  getNpcBehaviorMode,
  isNpcMobileBehavior,
  resolveNpcExploreClips,
  resolveNpcRestingClip,
  stepNpcRuntime,
  type NpcRuntimeState,
  type ResolvedNpcExploreClips,
} from '../utils/dungeonNpcBehavior';
import {
  computePostTrapParty,
  isZoneTrapActive,
  pickTrapVictims,
  resolveTrapVideo,
  rosterEntryKey,
} from '../utils/dungeonTraps';
import { getVideoAssetRating, inferDungeonAssetType, resolveVideoAssetName } from '../utils/assetUtils';
import {
  checkWalkInZones,
  findPortalEndpoint,
  findPortalPartner,
  getZoneApproachTile,
  getZoneExitSpawn,
  getZoneSurfaceDistanceMeters,
  isPointInsideZone,
  pairPortalEndpoints,
  unlinkPortalEndpoint,
  type PortalEndpoint,
} from '../utils/dungeonZones';
import {
  buildZoneChatContext,
  isScenePlayable,
  normalizeDialogueLines,
  resolveNpcIdentity,
  resolveNpcInteraction,
  resolvePlayableSceneForNpc,
  resolvePropInteraction,
  resolveZoneEvent,
} from '../utils/dungeonEvents';
import { pruneUnmountedChunks } from '../utils/dungeonCleanup';
import {
  LIGHT_PRESETS,
  MAX_ACTIVE_PLACED_LIGHTS,
  cloneAtmosphere,
  computeOrthoFogRange,
  computeSunOffset,
  createLightPlacementFromKind,
  createSkyGradientTexture,
  evaluateLightFlicker,
  mergeStoredSections,
  resolveAtmosphere,
  selectNearestLightsForPool,
  type ResolvedDungeonAtmosphere,
} from '../utils/dungeonAtmosphere';
import {
  buildLightVisualGroup,
  createAtmosphereParticleSystem,
  hashStringPhase,
} from '../utils/dungeonEffects';

interface DungeonTestViewProps {
  onExit: () => void;
  characters?: Character[];
  enemies?: EnemyTemplate[];
  scenes?: Scene[];
  /** Project-wide assets (used for shared 3D floor/wall/door/building/prop/npc dungeon assets) */
  assets?: AssetItem[];
  onUpdateAssets?: (assets: AssetItem[]) => void;
  /** World metadata & chapters for in-world RPG AI chat */
  worldInfo?: WorldInfo;
  chapters?: Chapter[];
  /** Current RPG progression state (used for story-scene playability & golden '!' markers) */
  rpgState?: RPGState;
  /** Persist relationship updates triggered during in-world RPG AI chat */
  onCharacterUpdate?: (updatedChar: Character) => void;
  /** Phase 2: when given, the builder loads this project and saves changes back */
  dungeonProject?: DungeonProject;
  onSaveProject?: (patch: Partial<DungeonProject>) => void;
  /** Phase 3: play mode — no builder UI, walk & interact with E */
  playMode?: boolean;
  /** Ordered party character IDs chosen before entering the dungeon (slot 0 = 3D leader) */
  partyCharacterIds?: string[];
  /** Custom 3x3 battle formation per character id */
  partyFormation?: Record<string, FormationSlotPos>;
  /** Saved position restored when returning from a VN story scene launched inside this village/dungeon */
  initialSpawn?: DungeonReturnPoint;
  /** Phase 3: fired when a playable VN story scene starts (includes return point to resume here) */
  onSceneStart?: (sceneId: string, returnPoint?: DungeonReturnPoint) => void;
  /** Battle: persistent enemy state (RPGState.dungeonEnemyState) */
  enemyState?: EnemyStateMap;
  onEnemyStateChange?: (patch: EnemyStateMap) => void;
  /** Trap consequence: permanently mark a companion unavailable or removed from the party */
  onCompanionStateChange?: (characterId: string, action: 'unavailable' | 'leave', reason?: string) => void;
  /** In-world Story Scene (`sceneInWorld`) completed its goal without leaving the 3D dungeon view */
  onInWorldSceneComplete?: (sceneId: string, history: ChatMessage[]) => void;
  /** Fired whenever a dungeon battle starts or ends (e.g., to switch BGM) */
  onBattleActiveChange?: (active: boolean) => void;
  /** Fired when the initial 3D dungeon scene starts or finishes loading (delays BGM during loading screen) */
  onLoadingChange?: (loading: boolean) => void;
  /** Builder-only: whether background music is currently muted while building */
  builderBgmMuted?: boolean;
  onToggleBuilderBgmMuted?: () => void;
}

interface TileCoord {
  col: number; // 0, 1, 2 (West to East)
  row: number; // 0, 1, 2 (North to South)
}

type Direction = 'NORTH' | 'EAST' | 'SOUTH' | 'WEST';

const TILE_SIZE = 2.4; // Default procedural world units per tile (total 7.2m)
const BLENDER_CHUNK_SIZE = 8.0; // Blender Floor Chunk is 8m x 8m
const BLENDER_TILE_SIZE = 8.0 / 3; // ~2.6667m per tile for 3x3 grid
const PLATFORM_HALF = (3 * TILE_SIZE) / 2; // 3.6 units from center to edge
const WALL_HEIGHT = 3.8;
const WALL_THICKNESS = 0.55;

const STORAGE_KEY_CHAR_GLB = 'dungeon_custom_glb_config';
const STORAGE_KEY_FLOOR_GLB = 'dungeon_custom_floor_glb';
const STORAGE_KEY_WALL_GLB = 'dungeon_custom_wall_glb';
const STORAGE_KEY_DOOR_GLB = 'dungeon_custom_door_glb';

interface StoredGLBConfig {
  fileName: string;
  characterId?: string;
  fileSize: number;
  assetId?: string;
  dataBase64?: string;
  scale?: number;
  useRawScale?: boolean;
  offsetY?: number;
  rotationY?: number;
  idleClipName?: string;
  runClipName?: string;
  model3dClips?: Partial<Record<BattleClipKey, string>>;
  model3dImpactTimes?: Partial<Record<BattleClipKey, number>>;
  model3dAbilityAnims?: Record<string, AbilityAnimConfig>;
  model3dAnimSpeed?: number;
}

interface StoredEnvironmentGLBConfig {
  fileName: string;
  fileSize: number;
  assetId?: string;
  dataBase64?: string;
  scale?: number;
  offsetX?: number;
  offsetY?: number;
  offsetZ?: number;
  rotationY?: number;
  showLeftWall?: boolean;
  showUpperWall?: boolean;
  showSecondWall?: boolean;
  showLeftDoor?: boolean;
  showUpperDoor?: boolean;
  wallLayout?: 'diorama' | 'single' | 'three' | 'four';
}

// =========================================================================
// CHUNK LIBRARY & MULTI-PLACEMENT (Grid-Snapping Editor)
// =========================================================================

type StructuralChunkType = DungeonStructuralChunkType;
type ChunkType = DungeonChunkType;

const isPropKind = (t: string): t is DungeonPropKind => t === 'building' || t === 'prop';
const isCharKind = (t: string): t is NpcKind => t === 'npc' || t === 'enemy';

/** Target normalized max dimension (meters) at scale=1.0 for freely placed 3D props/buildings */
const PROP_DEFAULT_TARGET_SIZE: Record<DungeonPropKind, number> = {
  building: 4.6,
  prop: 1.2,
};

// One uploaded GLB file, reusable for arbitrarily many placements
interface ChunkLibraryEntry {
  id: string;
  type: ChunkType;
  fileName: string;
  fileSize: number;
  assetId?: string;
  dataBase64?: string; // Legacy Data URL fallback
}

// One placed copy in the chunk grid (1 chunk = 1 cell of 8m x 8m)
interface PlacedChunkInstance {
  id: string;
  type: StructuralChunkType;
  libraryId: string;
  cellX: number; // Chunk-grid cell, base chunk = (0, 0)
  cellZ: number;
  rotationY: number; // degrees, multiple of 90 (mouse wheel)
  sectionId?: string; // dungeon section; undefined = root section
  portalId?: string; // id of the paired door or portal-zone instance (section transition)
  pairColorIndex?: number; // shared color of the portal pair in link mode
}

type PlacedPropInstance = DungeonPropPlacement;
type PlacedZoneInstance = DungeonZone;
type PlacedLightInstance = DungeonLightPlacement;

type SectionInfo = DungeonSection;

interface PlacementSession {
  type: PlacementType;
  libId: string;
  fileName: string;
  rotationY: number;
  /** Scale multiplier for freely placed buildings/props */
  scale?: number;
  /** Set while an existing placed instance is being moved (id of that instance) */
  moveInstanceId?: string;
  /** Set while an existing placed building/prop is being moved (id of that instance) */
  movePropId?: string;
  /** Set while an existing placed character is being moved (id of that instance) */
  moveNpcId?: string;
  /** Set while an existing placed invisible zone is being moved (id of that instance) */
  moveZoneId?: string;
  /** Set while an existing placed light source is being moved (id of that instance) */
  moveLightId?: string;
}

type ChunkEditMode = 'move' | 'delete' | 'link' | null;

// ---------------------------------------------------------------------------
// NPC & Enemy characters: GLB figures placed on walkable sub-tiles. Enemies
// will trigger combat later, neutral characters will become interactable.
// ---------------------------------------------------------------------------

type NpcKind = 'npc' | 'enemy';

// Placement scope: chunks snap to the 8m chunk grid, characters to sub-tiles, props, zones & lights free-placed
type PlacementType = ChunkType | NpcKind | 'zone' | 'light';

// One uploaded character GLB file, reusable for arbitrarily many placements
interface NpcLibraryEntry {
  id: string;
  kind: NpcKind;
  fileName: string;
  fileSize: number;
  assetId?: string;
  dataBase64?: string; // Legacy Data URL fallback
  model3dClips?: Partial<Record<BattleClipKey, string>>;
  model3dImpactTimes?: Partial<Record<BattleClipKey, number>>;
  model3dAbilityAnims?: Record<string, AbilityAnimConfig>;
  model3dAnimSpeed?: number;
}

// One placed NPC/enemy copy standing on a walkable sub-tile of a section
type PlacedNpcInstance = DungeonNpcPlacement;

const CHUNK_LIBRARY_KEY = 'dungeon_chunk_library';
const CHUNK_PLACEMENTS_KEY = 'dungeon_chunk_placements';
const PROP_PLACEMENTS_KEY = 'dungeon_prop_placements';
const ZONE_PLACEMENTS_KEY = 'dungeon_zone_placements';
const LIGHT_PLACEMENTS_KEY = 'dungeon_light_placements';
const CHUNK_SECTIONS_KEY = 'dungeon_sections';
const NPC_LIBRARY_KEY = 'dungeon_npc_library';
const NPC_PLACEMENTS_KEY = 'dungeon_npc_placements';

function makePlacementId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`;
}

// Ids for placing chunk copies (used by the pointerdown handler)
// — shared helper so chunk, prop, npc, zone and light placements use the same format
const PLACEMENT_ID_PREFIX = { chunk: 'plt', prop: 'ppl', npc: 'npl', zone: 'zon', light: 'lgt' } as const;

// Rotation -> which cell edge the door mesh sits on (left = north at 0,
// upper = east at -90/270) and its interior approach tile offsets
const DOOR_EDGE_BY_ROT: Record<number, { i: number; j: number }> = {
  0: { i: 0, j: -1 },   // north edge  -> tile just inside (south of door)
  90: { i: -1, j: 0 },  // west edge   -> tile just inside (east of door)
  180: { i: 0, j: 1 },  // south edge  -> tile just inside (north of door)
  270: { i: 1, j: 0 }   // east edge   -> tile just inside (west of door)
};
// Character facing (radians) while standing IN FRONT of, i.e. with the back
// towards, a door with that rotation (pointing away from the door into the room)
const DOOR_BACK_FACING_BY_ROT: Record<number, number> = {
  0: 0,               // door at north edge, character faces south (into room)
  90: Math.PI / 2,    // door at west edge, character faces east
  180: Math.PI,       // door at south edge, character faces north
  270: -Math.PI / 2   // door at east edge, character faces west
};

// The walkable sub-tile a door leads to: cell interior tile adjacent to the door
function doorApproachTile(inst: PlacedChunkInstance): { col: number; row: number } {
  const rot = ((Math.round(inst.rotationY) % 360) + 360) % 360;
  const off = DOOR_EDGE_BY_ROT[rot] ?? DOOR_EDGE_BY_ROT[0];
  return { col: inst.cellX * 3 + off.i, row: inst.cellZ * 3 + off.j };
}

function doorBackFacingAngle(inst: PlacedChunkInstance): number {
  const rot = ((Math.round(inst.rotationY) % 360) + 360) % 360;
  return DOOR_BACK_FACING_BY_ROT[rot] ?? 0;
}

// Chunk grid cell size: one chunk = 8m x 8m, neighbors share an edge
const CHUNK_CELL = BLENDER_CHUNK_SIZE;

// Convert tile coordinate to world coordinates with dynamic tile size & surface height
function tileToWorld(col: number, row: number, tileSize: number = TILE_SIZE, surfaceY: number = 0.05): THREE.Vector3 {
  const x = (col - 1) * tileSize;
  const z = (row - 1) * tileSize;
  return new THREE.Vector3(x, surfaceY, z);
}

// Material & shadow tuning for static environment chunks and props
function prepareChunkModel(
  root: THREE.Object3D,
  opts?: { castShadow?: boolean; receiveShadow?: boolean; anisotropy?: number }
) {
  const castShadow = opts?.castShadow ?? true;
  const receiveShadow = opts?.receiveShadow ?? true;
  const anisotropy = opts?.anisotropy ?? 4;
  root.traverse((child: any) => {
    if (child.isMesh) {
      child.castShadow = castShadow;
      child.receiveShadow = receiveShadow;
      child.frustumCulled = false;
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      mats.forEach((m: any) => {
        if (!m) return;
        if (m.map) {
          m.map.colorSpace = THREE.SRGBColorSpace;
          m.map.anisotropy = Math.max(m.map.anisotropy || 1, anisotropy);
          m.map.needsUpdate = true;
        }
        if (m.normalMap) {
          m.normalMap.anisotropy = Math.max(m.normalMap.anisotropy || 1, anisotropy);
        }
        if (m.roughnessMap) {
          m.roughnessMap.anisotropy = Math.max(m.roughnessMap.anisotropy || 1, anisotropy);
        }
      });
    }
  });
}


// =========================================================================
// TEXTURE GENERATORS (Matching the Stylized Anime Character from image.png)
// =========================================================================

function createStylizedFloorCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;

  const bgGrad = ctx.createRadialGradient(512, 512, 100, 512, 512, 700);
  bgGrad.addColorStop(0, '#989793');
  bgGrad.addColorStop(0.6, '#86847f');
  bgGrad.addColorStop(1, '#6c6a66');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, 1024, 1024);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
  for (let i = 0; i < 600; i++) {
    const rx = Math.random() * 1024;
    const ry = Math.random() * 1024;
    ctx.beginPath();
    ctx.arc(rx, ry, 12 + Math.random() * 24, 0, Math.PI * 2);
    ctx.fill();
  }

  const borderWidth = 64;
  const innerSize = 1024 - borderWidth * 2;
  const tileSize = innerSize / 3;

  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const tx = borderWidth + c * tileSize;
      const ty = borderWidth + r * tileSize;

      const subPaver = tileSize / 2;
      for (let sr = 0; sr < 2; sr++) {
        for (let sc = 0; sc < 2; sc++) {
          const px = tx + sc * subPaver;
          const py = ty + sr * subPaver;

          const tint = ((c * 7 + r * 13 + sc * 3 + sr * 5) % 9) - 4;
          const pGrad = ctx.createLinearGradient(px, py, px + subPaver, py + subPaver);
          pGrad.addColorStop(0, `rgb(${145 + tint * 2}, ${143 + tint * 2}, ${138 + tint})`);
          pGrad.addColorStop(1, `rgb(${125 + tint * 2}, ${123 + tint * 2}, ${118 + tint})`);

          const pad = 4;
          const radius = 8;
          ctx.fillStyle = pGrad;
          ctx.beginPath();
          ctx.roundRect(px + pad, py + pad, subPaver - pad * 2, subPaver - pad * 2, radius);
          ctx.fill();

          ctx.strokeStyle = 'rgba(240, 238, 230, 0.45)';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(px + pad + radius, py + pad);
          ctx.lineTo(px + subPaver - pad - radius, py + pad);
          ctx.moveTo(px + pad, py + pad + radius);
          ctx.lineTo(px + pad, py + subPaver - pad - radius);
          ctx.stroke();

          ctx.strokeStyle = 'rgba(40, 38, 35, 0.45)';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(px + subPaver - pad, py + pad + radius);
          ctx.lineTo(px + subPaver - pad, py + subPaver - pad - radius);
          ctx.moveTo(px + pad + radius, py + subPaver - pad);
          ctx.lineTo(px + subPaver - pad - radius, py + subPaver - pad);
          ctx.stroke();
        }
      }

      ctx.strokeStyle = 'rgba(45, 42, 38, 0.65)';
      ctx.lineWidth = 4;
      ctx.strokeRect(tx + 2, ty + 2, tileSize - 4, tileSize - 4);

      ctx.strokeStyle = 'rgba(190, 165, 120, 0.35)';
      ctx.lineWidth = 2;
      const cornerL = 20;
      ctx.beginPath();
      ctx.moveTo(tx + 12, ty + 12 + cornerL);
      ctx.lineTo(tx + 12, ty + 12);
      ctx.lineTo(tx + 12 + cornerL, ty + 12);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(tx + tileSize - 12 - cornerL, ty + 12);
      ctx.lineTo(tx + tileSize - 12, ty + 12);
      ctx.lineTo(tx + tileSize - 12, ty + 12 + cornerL);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(tx + tileSize - 12, ty + tileSize - 12 - cornerL);
      ctx.lineTo(tx + tileSize - 12, ty + tileSize - 12);
      ctx.lineTo(tx + tileSize - 12 - cornerL, ty + tileSize - 12);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(tx + 12 + cornerL, ty + tileSize - 12);
      ctx.lineTo(tx + 12, ty + tileSize - 12);
      ctx.lineTo(tx + 12, ty + tileSize - 12 - cornerL);
      ctx.stroke();
    }
  }

  const cx = 512;
  const cy = 512;
  ctx.save();
  ctx.strokeStyle = 'rgba(195, 175, 130, 0.4)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(cx, cy, 70, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(195, 175, 130, 0.25)';
  ctx.beginPath();
  ctx.arc(cx, cy, 84, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = 'rgba(195, 175, 130, 0.45)';
  [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2].forEach(angle => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(0, -96);
    ctx.lineTo(8, -80);
    ctx.lineTo(0, -72);
    ctx.lineTo(-8, -80);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  });
  ctx.restore();

  ctx.fillStyle = '#6e6b66';
  ctx.fillRect(0, 0, 1024, borderWidth);
  ctx.fillRect(0, 1024 - borderWidth, 1024, borderWidth);
  ctx.fillRect(0, 0, borderWidth, 1024);
  ctx.fillRect(1024 - borderWidth, 0, borderWidth, 1024);

  ctx.strokeStyle = 'rgba(40, 38, 35, 0.6)';
  ctx.lineWidth = 3;
  for (let i = 0; i <= 3; i++) {
    const pos = borderWidth + i * tileSize;
    ctx.beginPath();
    ctx.moveTo(pos, 0);
    ctx.lineTo(pos, borderWidth);
    ctx.moveTo(pos, 1024 - borderWidth);
    ctx.lineTo(pos, 1024);
    ctx.moveTo(0, pos);
    ctx.lineTo(borderWidth, pos);
    ctx.moveTo(1024 - borderWidth, pos);
    ctx.lineTo(1024, pos);
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(borderWidth, borderWidth);
  ctx.moveTo(1024, 0);
  ctx.lineTo(1024 - borderWidth, borderWidth);
  ctx.moveTo(1024, 1024);
  ctx.lineTo(1024 - borderWidth, 1024 - borderWidth);
  ctx.moveTo(0, 1024);
  ctx.lineTo(borderWidth, 1024 - borderWidth);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(230, 225, 215, 0.4)';
  ctx.lineWidth = 3;
  ctx.strokeRect(3, 3, 1018, 1018);

  return canvas;
}

function createStylizedWallCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 1024);
  grad.addColorStop(0, '#555452');
  grad.addColorStop(0.3, '#6f6c68');
  grad.addColorStop(0.8, '#62605b');
  grad.addColorStop(1, '#4d4b47');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 1024);

  const numRows = 7;
  const rowHeight = 1024 / numRows;

  for (let r = 0; r < numRows; r++) {
    const y = r * rowHeight;
    const numCols = 4;
    const colWidth = 1024 / numCols;
    const offset = r % 2 === 0 ? 0 : colWidth / 2;

    for (let c = -1; c <= numCols; c++) {
      const x = c * colWidth + offset;
      const toneOffset = ((r * 11 + c * 17) % 7) - 3;

      const pad = 5;
      const bGrad = ctx.createLinearGradient(x, y, x, y + rowHeight);
      bGrad.addColorStop(0, `rgb(${118 + toneOffset * 2}, ${115 + toneOffset * 2}, ${110 + toneOffset})`);
      bGrad.addColorStop(1, `rgb(${98 + toneOffset * 2}, ${95 + toneOffset * 2}, ${90 + toneOffset})`);

      ctx.fillStyle = bGrad;
      ctx.beginPath();
      ctx.roundRect(x + pad, y + pad, colWidth - pad * 2, rowHeight - pad * 2, 6);
      ctx.fill();

      ctx.strokeStyle = 'rgba(235, 230, 220, 0.28)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x + pad + 6, y + pad);
      ctx.lineTo(x + colWidth - pad - 6, y + pad);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(30, 28, 25, 0.4)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x + pad + 6, y + rowHeight - pad);
      ctx.lineTo(x + colWidth - pad - 6, y + rowHeight - pad);
      ctx.stroke();
    }
  }

  ctx.strokeStyle = 'rgba(35, 33, 30, 0.6)';
  ctx.lineWidth = 4;
  for (let r = 1; r < numRows; r++) {
    const y = r * rowHeight;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(1024, y);
    ctx.stroke();
  }

  return canvas;
}

function createStylizedDoorCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 768;
  const ctx = canvas.getContext('2d')!;

  const woodGrad = ctx.createLinearGradient(0, 0, 512, 0);
  woodGrad.addColorStop(0, '#3f2518');
  woodGrad.addColorStop(0.5, '#4e2f1f');
  woodGrad.addColorStop(1, '#3a2114');
  ctx.fillStyle = woodGrad;
  ctx.fillRect(0, 0, 512, 768);

  const numPlanks = 4;
  const plankW = 512 / numPlanks;
  for (let i = 0; i < numPlanks; i++) {
    const px = i * plankW;
    const tone = 75 + (i % 2) * 8;

    const pGrad = ctx.createLinearGradient(px, 0, px + plankW, 0);
    pGrad.addColorStop(0, `rgb(${tone + 8}, ${Math.floor(tone * 0.65)}, ${Math.floor(tone * 0.45)})`);
    pGrad.addColorStop(0.5, `rgb(${tone + 20}, ${Math.floor(tone * 0.75)}, ${Math.floor(tone * 0.5)})`);
    pGrad.addColorStop(1, `rgb(${tone}, ${Math.floor(tone * 0.6)}, ${Math.floor(tone * 0.4)})`);

    ctx.fillStyle = pGrad;
    ctx.beginPath();
    ctx.roundRect(px + 3, 4, plankW - 6, 760, 4);
    ctx.fill();

    ctx.strokeStyle = 'rgba(25, 12, 6, 0.25)';
    ctx.lineWidth = 1.5;
    for (let k = 0; k < 4; k++) {
      const gx = px + 12 + k * 18;
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.bezierCurveTo(gx - 6, 250, gx + 6, 500, gx, 768);
      ctx.stroke();
    }
  }

  ctx.strokeStyle = 'rgba(20, 10, 5, 0.7)';
  ctx.lineWidth = 4;
  for (let i = 1; i < numPlanks; i++) {
    ctx.beginPath();
    ctx.moveTo(i * plankW, 0);
    ctx.lineTo(i * plankW, 768);
    ctx.stroke();
  }

  const drawOrnateStrap = (yPos: number) => {
    const strapGrad = ctx.createLinearGradient(0, yPos, 0, yPos + 36);
    strapGrad.addColorStop(0, '#e2e8f0');
    strapGrad.addColorStop(0.5, '#cbd5e1');
    strapGrad.addColorStop(1, '#94a3b8');
    ctx.fillStyle = strapGrad;
    ctx.beginPath();
    ctx.roundRect(24, yPos, 464, 36, 8);
    ctx.fill();

    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.strokeStyle = '#3b82f6';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(80, yPos + 18, 10, 0, Math.PI * 2);
    ctx.moveTo(80, yPos + 18);
    ctx.bezierCurveTo(120, yPos + 6, 160, yPos + 30, 200, yPos + 18);
    ctx.arc(256, yPos + 18, 10, 0, Math.PI * 2);
    ctx.moveTo(256, yPos + 18);
    ctx.bezierCurveTo(296, yPos + 6, 336, yPos + 30, 376, yPos + 18);
    ctx.arc(432, yPos + 18, 10, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#fbbf24';
    [40, 140, 256, 370, 472].forEach(rx => {
      ctx.beginPath();
      ctx.arc(rx, yPos + 18, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    });
  };

  drawOrnateStrap(120);
  drawOrnateStrap(600);

  const kx = 180;
  const ky = 380;
  ctx.fillStyle = '#cbd5e1';
  ctx.beginPath();
  ctx.arc(kx, ky, 28, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.strokeStyle = '#3b82f6';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(kx, ky, 18, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(kx, ky + 42, 34, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(kx - 3, ky + 39, 32, -Math.PI / 2, Math.PI / 4);
  ctx.stroke();

  return canvas;
}

const DOOR_PAIR_COLORS_HEX = [
  0x22d3ee, 0xfb7185, 0x4ade80, 0xfacc15, 0xa78bfa, 0x38bdf8,
  0xfb923c, 0x34d399, 0xe879f9, 0xf87171, 0x2dd4bf, 0x818cf8,
];

let cachedStoryQuestTexture: THREE.CanvasTexture | null = null;
function getStoryQuestMarkerTexture(): THREE.CanvasTexture {
  if (cachedStoryQuestTexture) return cachedStoryQuestTexture;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  // Soft golden aura
  const glow = ctx.createRadialGradient(64, 64, 14, 64, 64, 60);
  glow.addColorStop(0, 'rgba(250, 204, 21, 0.95)');
  glow.addColorStop(0.55, 'rgba(245, 158, 11, 0.45)');
  glow.addColorStop(1, 'rgba(245, 158, 11, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(64, 64, 60, 0, Math.PI * 2);
  ctx.fill();

  // Dark ornate badge disc with gold rim
  ctx.fillStyle = '#1c1406';
  ctx.beginPath();
  ctx.arc(64, 64, 36, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#fbbf24';
  ctx.stroke();

  // Crisp golden exclamation mark
  ctx.fillStyle = '#fef08a';
  ctx.font = '900 58px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('!', 64, 67);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedStoryQuestTexture = tex;
  return tex;
}

function createStoryQuestMarkerSprite(): THREE.Sprite {
  const mat = new THREE.SpriteMaterial({
    map: getStoryQuestMarkerTexture(),
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.name = 'StoryQuestMarker';
  sprite.scale.set(0.75, 0.75, 1);
  sprite.renderOrder = 25;
  sprite.visible = false;
  return sprite;
}

/** Build the 3D representation of an invisible portal/event zone (translucent box + wireframe + exit arrow in Builder; invisible raycast hitbox in Play Mode). */
function buildZoneVisualGroup(
  zone: Pick<DungeonZone, 'kind' | 'width' | 'depth' | 'height' | 'pairColorIndex' | 'portalId' | 'triggerMode'>,
  opts: { isPlayMode: boolean; isSelected?: boolean; isLinkPick?: boolean }
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'ZoneVisualInner';

  const w = Math.max(0.4, zone.width);
  const d = Math.max(0.4, zone.depth);
  const h = Math.max(0.8, zone.height);

  const baseColor = opts.isLinkPick
    ? 0xfbbf24
    : zone.kind === 'event'
      ? 0xf59e0b
      : zone.portalId && zone.pairColorIndex !== undefined
        ? DOOR_PAIR_COLORS_HEX[zone.pairColorIndex % DOOR_PAIR_COLORS_HEX.length]
        : 0xd946ef;

  const boxGeo = new THREE.BoxGeometry(w, h, d);
  const boxMat = new THREE.MeshBasicMaterial({
    color: baseColor,
    transparent: true,
    opacity: opts.isPlayMode ? 0 : (opts.isSelected ? 0.34 : 0.22),
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const boxMesh = new THREE.Mesh(boxGeo, boxMat);
  boxMesh.name = 'ZoneHitMesh';
  boxMesh.position.y = h / 2;
  boxMesh.renderOrder = 6;
  group.add(boxMesh);

  if (!opts.isPlayMode) {
    const edgesGeo = new THREE.EdgesGeometry(boxGeo);
    const edgesMat = new THREE.LineBasicMaterial({
      color: opts.isSelected ? 0xffffff : baseColor,
      transparent: true,
      opacity: opts.isSelected ? 0.95 : 0.82,
    });
    const wire = new THREE.LineSegments(edgesGeo, edgesMat);
    wire.name = 'ZoneWireframe';
    wire.position.y = h / 2;
    wire.renderOrder = 7;
    group.add(wire);

    // Direction arrow on the floor pointing along +localZ (spawn/exit facing direction)
    const arrowLen = Math.min(1.6, Math.max(0.7, d * 0.55));
    const arrowGroup = new THREE.Group();
    arrowGroup.name = 'ZoneDirectionArrow';
    const shaftGeo = new THREE.BoxGeometry(0.14, 0.04, arrowLen);
    const arrowMat = new THREE.MeshBasicMaterial({
      color: opts.isSelected ? 0xffffff : baseColor,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    const shaft = new THREE.Mesh(shaftGeo, arrowMat);
    shaft.position.set(0, 0.06, d / 2 + arrowLen / 2);
    arrowGroup.add(shaft);

    const headGeo = new THREE.ConeGeometry(0.28, 0.45, 4);
    const head = new THREE.Mesh(headGeo, arrowMat);
    head.rotation.x = Math.PI / 2;
    head.position.set(0, 0.06, d / 2 + arrowLen + 0.18);
    arrowGroup.add(head);
    group.add(arrowGroup);
  }

  return group;
}

export const DungeonTestView: React.FC<DungeonTestViewProps> = ({
  onExit,
  characters = [],
  enemies = [],
  scenes = [],
  assets = [],
  onUpdateAssets,
  worldInfo,
  chapters = [],
  rpgState,
  onCharacterUpdate,
  dungeonProject,
  onSaveProject,
  playMode,
  partyCharacterIds,
  partyFormation,
  initialSpawn,
  onSceneStart,
  enemyState,
  onEnemyStateChange,
  onCompanionStateChange,
  onInWorldSceneComplete,
  onBattleActiveChange,
  onLoadingChange,
  builderBgmMuted = false,
  onToggleBuilderBgmMuted,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const charFileInputRef = useRef<HTMLInputElement>(null);
  const floorFileInputRef = useRef<HTMLInputElement>(null);
  const wallFileInputRef = useRef<HTMLInputElement>(null);
  const doorFileInputRef = useRef<HTMLInputElement>(null);
  const buildingFileInputRef = useRef<HTMLInputElement>(null);
  const propFileInputRef = useRef<HTMLInputElement>(null);

  // ---- Phase 2: project binding ----------------------------------------
  // The bound DungeonProject is the data source in project mode; the raw
  // sandbox keyval store then stays untouched (changes go to the project
  // via a debounced snapshot save instead).
  const dungeonProjectRef = useRef<DungeonProject | null>(dungeonProject ?? null);
  const isProjectModeRef = useRef<boolean>(!!dungeonProject);
  const charactersRef = useRef<Character[]>(characters);
  useEffect(() => {
    charactersRef.current = characters;
  }, [characters]);
  const enemiesRef = useRef<EnemyTemplate[]>(enemies);
  useEffect(() => {
    enemiesRef.current = enemies;
  }, [enemies]);
  const scenesRef = useRef<Scene[]>(scenes);
  useEffect(() => {
    scenesRef.current = scenes;
  }, [scenes]);
  const rpgStateRef = useRef<RPGState | undefined>(rpgState);
  useEffect(() => {
    rpgStateRef.current = rpgState;
  }, [rpgState]);
  const initialSpawnRef = useRef<DungeonReturnPoint | undefined>(initialSpawn);
  useEffect(() => {
    initialSpawnRef.current = initialSpawn;
  }, [initialSpawn]);
  const assetsRef = useRef<AssetItem[]>(assets);
  useEffect(() => {
    assetsRef.current = assets;
  }, [assets]);
  const globalAnimAssets = useMemo(
    () => assets.filter((a) => a.category === 'animation_3d' && !!a.fileUrl),
    [assets]
  );
  const globalAnimAssetsRef = useRef<AssetItem[]>(globalAnimAssets);
  useEffect(() => {
    globalAnimAssetsRef.current = globalAnimAssets;
  }, [globalAnimAssets]);
  const [, setNpcClipsRevision] = useState(0);
  const onUpdateAssetsRef = useRef(onUpdateAssets);
  useEffect(() => {
    onUpdateAssetsRef.current = onUpdateAssets;
  }, [onUpdateAssets]);

  const toProjectChunkEntries = useCallback((list: AssetItem[]): Array<ChunkLibraryEntry & { fromProjectAssets: true }> => {
    return list
      .filter((a): a is AssetItem & { fileUrl: string; dungeonChunkType: ChunkType } =>
        a.category === 'dungeon_3d' && !!a.fileUrl && !!a.dungeonChunkType
      )
      .map(a => ({
        id: a.id,
        type: a.dungeonChunkType,
        fileName: /\.(glb|gltf)$/i.test(a.name) ? a.name : `${a.name}.glb`,
        fileSize: a.fileSize ?? 0,
        assetId: a.fileUrl,
        fromProjectAssets: true as const,
      }));
  }, []);

  const findChunkEntry = useCallback((libraryId: string, fallbackLocal?: ChunkLibraryEntry[]): ChunkLibraryEntry | undefined => {
    const projectEntries = toProjectChunkEntries(assetsRef.current);
    const fromProj = projectEntries.find(e => e.id === libraryId || e.assetId === libraryId || `asset_${e.id}` === libraryId);
    if (fromProj) return fromProj;
    const localList = fallbackLocal ?? chunkLibraryRef.current;
    return localList.find(e => e.id === libraryId || e.assetId === libraryId);
  }, [toProjectChunkEntries]);

  const partyCharacterIdsRef = useRef<string[] | undefined>(partyCharacterIds);
  useEffect(() => {
    partyCharacterIdsRef.current = partyCharacterIds;
  }, [partyCharacterIds]);
  const partyFormationRef = useRef<Record<string, FormationSlotPos> | undefined>(partyFormation);
  useEffect(() => {
    partyFormationRef.current = partyFormation;
  }, [partyFormation]);

  // ---- Battle system (stage 1): party chain + battle director -----------
  const partyRef = useRef<Party | null>(null);
  const { ui: battleUi, api: battleApi, attach: attachBattle, detach: detachBattle, directorRef: battleRef } = useBattleScene();
  const enemyStateRef = useRef<EnemyStateMap>(enemyState ?? {});
  /** Dungeon-run persistence for Spark's Heal & Drain bars and unrevived companions. Resets when leaving the dungeon. */
  const sparkKraftRef = useRef<number | undefined>(undefined);
  const sparkDrainKraftRef = useRef<number | undefined>(undefined);
  const defeatedHeroIdsRef = useRef<Set<string>>(new Set());
  /** Heroes defeated by a trap with `preventSparkRevive` stay defeated even if Spark revives others after battle */
  const trapUnrevivableIdsRef = useRef<Set<string>>(new Set());
  const [sparkRunHud, setSparkRunHud] = useState<{
    kraft: number;
    drainKraft: number;
    maxKraft: number;
    defeatedCount: number;
  } | null>(null);
  const [zoneVideoPickerZoneId, setZoneVideoPickerZoneId] = useState<string | null>(null);
  const [zoneTrapVideosPickerZoneId, setZoneTrapVideosPickerZoneId] = useState<string | null>(null);
  const [activeEventVideo, setActiveEventVideo] = useState<{ src: string; onAfter?: () => void } | null>(null);
  const triggerEventZoneRef = useRef<(ez: PlacedZoneInstance) => boolean>(() => false);
  const swapLeaderModelRef = useRef<(charId: string | undefined) => Promise<void>>(async () => {});
  const onEnemyStateChangeRef = useRef(onEnemyStateChange);
  useEffect(() => {
    onEnemyStateChangeRef.current = onEnemyStateChange;
  });
  const onCompanionStateChangeRef = useRef(onCompanionStateChange);
  useEffect(() => {
    onCompanionStateChangeRef.current = onCompanionStateChange;
  });
  const onInWorldSceneCompleteRef = useRef(onInWorldSceneComplete);
  useEffect(() => {
    onInWorldSceneCompleteRef.current = onInWorldSceneComplete;
  });
  const onBattleActiveChangeRef = useRef(onBattleActiveChange);
  onBattleActiveChangeRef.current = onBattleActiveChange;
  useEffect(() => {
    onBattleActiveChangeRef.current?.(battleUi.active);
  }, [battleUi.active]);
  useEffect(() => {
    return () => {
      onBattleActiveChangeRef.current?.(false);
    };
  }, []);
  const dungeonIdOf = () => dungeonProjectRef.current?.id ?? 'sandbox';
  // Defeated enemies stay gone permanently (play mode only)
  const isEnemyGone = (n: { id: string; kind: string }) =>
    playModeRef.current && n.kind === 'enemy' && !!enemyStateRef.current[`${dungeonIdOf()}:${n.id}`]?.defeated;
  // Wraps the keyval writer: no sandbox writes while bound to a project
  const setItem = useCallback((key: string, value: unknown) => {
    if (isProjectModeRef.current) return Promise.resolve();
    return setKeyvalItem(key, value as any);
  }, []);

  // Base chunk/character GLB file data (incl. config) for the project snapshot
  const [baseDataState, setBaseDataState] = useState<{ floor: DungeonBaseGLB | null; wall: DungeonBaseGLB | null; door: DungeonBaseGLB | null; char: DungeonBaseGLB | null }>({ floor: null, wall: null, door: null, char: null });
  const baseDataStateRef = useRef(baseDataState);
  const baseDataCharRef = useRef<DungeonBaseGLB | null>(null);
  const userEditedBaseRef = useRef<{ floor: boolean; wall: boolean; door: boolean; char: boolean }>({ floor: false, wall: false, door: false, char: false });
  const dirtyProjectSaveRef = useRef<boolean>(false);
  useEffect(() => {
    baseDataStateRef.current = baseDataState;
    baseDataCharRef.current = baseDataState.char;
  }, [baseDataState]);
  const setBaseData = useCallback((part: 'floor' | 'wall' | 'door' | 'char', data: DungeonBaseGLB | null) => {
    userEditedBaseRef.current[part] = true;
    dirtyProjectSaveRef.current = true;
    baseDataStateRef.current = { ...baseDataStateRef.current, [part]: data };
    if (part === 'char') {
      baseDataCharRef.current = data;
      if (dungeonProjectRef.current) {
        dungeonProjectRef.current = { ...dungeonProjectRef.current, baseCharacter: data };
      }
    }
    setBaseDataState(prev => ({ ...prev, [part]: data }));
  }, []);

  // Unified Battle Animation Mapping Modal target (base character GLB or npcLibrary entry)
  const [animModalTarget, setAnimModalTarget] = useState<{ kind: 'baseChar' } | { kind: 'npcLib'; entryId: string } | null>(null);

  const updateBaseCharAnims = useCallback((patch: AnimationConfigPatch) => {
    setBaseDataState(prev => {
      if (!prev.char) return prev;
      const nextChar: DungeonBaseGLB = {
        ...prev.char,
        model3dClips: patch.model3dClips,
        model3dImpactTimes: patch.model3dImpactTimes,
        model3dAbilityAnims: patch.model3dAbilityAnims,
        model3dAnimSpeed: patch.model3dAnimSpeed,
      };
      baseDataCharRef.current = nextChar;
      if (!isProjectModeRef.current) {
        getItem<StoredGLBConfig>(STORAGE_KEY_CHAR_GLB).then(stored => {
          if (stored) {
            setKeyvalItem(STORAGE_KEY_CHAR_GLB, {
              ...stored,
              model3dClips: patch.model3dClips,
              model3dImpactTimes: patch.model3dImpactTimes,
              model3dAbilityAnims: patch.model3dAbilityAnims,
              model3dAnimSpeed: patch.model3dAnimSpeed,
            });
          }
        }).catch(err => console.warn('Could not save base char animation mapping:', err));
      }
      return { ...prev, char: nextChar };
    });
    if (patch.model3dClips?.idle) {
      setSelectedIdleClip(patch.model3dClips.idle);
      selectedIdleClipRef.current = patch.model3dClips.idle;
    }
    if (patch.model3dClips?.run) {
      setSelectedRunClip(patch.model3dClips.run);
      selectedRunClipRef.current = patch.model3dClips.run;
    }
  }, []);

  const updateNpcLibAnims = useCallback((entryId: string, patch: AnimationConfigPatch) => {
    const next = npcLibraryRef.current.map(entry =>
      entry.id === entryId
        ? {
            ...entry,
            model3dClips: patch.model3dClips,
            model3dImpactTimes: patch.model3dImpactTimes,
            model3dAbilityAnims: patch.model3dAbilityAnims,
            model3dAnimSpeed: patch.model3dAnimSpeed,
          }
        : entry
    );
    npcLibraryRef.current = next;
    setNpcLibrary(next);
    setItem(NPC_LIBRARY_KEY, next).catch(err => console.warn('Could not save npc library animations:', err));
    syncAllNpcBehaviorVisualsRef.current();
  }, [setItem]);

  // Restore helper: in project mode every dungeon field comes from the
  // project bundle; standalone sandbox reads its classic keyval keys
  const loadDungeonData = useCallback(async <T,>(key: string, projKey: keyof DungeonProject): Promise<T | undefined> => {
    const proj = dungeonProjectRef.current;
    if (proj) {
      const v = proj[projKey];
      return (v === undefined ? undefined : v) as T | undefined;
    }
    return getItem<T>(key);
  }, []);

  // Set once initEnvironment finished restoring (guards the save-back effect)
  const restoredInitRef = useRef<boolean>(false);

  // Phase 3: pick the nearest interactable figure, prop/building, or interactive portal zone
  // in the active section (NPCs within ~1.5 sub-tiles, Props & Portal Zones within ~1.15 sub-tiles of edge)
  const updateInteractable = useCallback(() => {
    if (!playModeRef.current) return;
    if (activeDialogueRef.current) {
      if (interactTargetRef.current) {
        interactTargetRef.current = null;
        setInteractTargetLabel(null);
      }
      return;
    }
    const cur = currentTileRef.current;
    const sect = activeSectionRef.current;
    const walkable = (c: number, r: number) => walkableKeysRef.current.has(`${c},${r}`);
    const blocked = blockedEdgesRef.current;
    const px = cur.col * BLENDER_TILE_SIZE;
    const pz = cur.row * BLENDER_TILE_SIZE;

    let bestNpc: PlacedNpcInstance | null = null;
    let bestNpcD = Infinity;
    for (const n of placedNpcsRef.current) {
      if ((n.sectionId ?? 'root') !== sect) continue;
      if (isEnemyGone(n) || battleRef.current?.active) continue;
      const rt = npcRuntimeMapRef.current.get(n.id);
      const nCol = rt ? rt.tile.col : n.col;
      const nRow = rt ? rt.tile.row : n.row;
      const d = Math.hypot(nCol - cur.col, nRow - cur.row);
      if (d <= 1.5 && d < bestNpcD && hasLineOfSight(cur, { col: nCol, row: nRow }, walkable, blocked)) {
        bestNpcD = d;
        bestNpc = n;
      }
    }

    let bestProp: PlacedPropInstance | null = null;
    let bestPropTileDist = Infinity;
    if (!battleRef.current?.active) {
      const propsGroup = placedPropsGroupRef.current;
      for (const p of placedPropsRef.current) {
        if ((p.sectionId ?? 'root') !== sect) continue;
        const propAction = resolvePropInteraction(p, scenesRef.current, rpgStateRef.current);
        if (propAction.kind === 'none') continue;
        const holder = propsGroup?.children.find(c => c.userData?.propId === p.id);
        const scale = p.scale ?? 1.0;
        const halfX = (holder?.userData?.baseHalfX ?? (p.kind === 'building' ? 2.0 : 0.55)) * scale;
        const halfZ = (holder?.userData?.baseHalfZ ?? (p.kind === 'building' ? 2.0 : 0.55)) * scale;
        const rad = -(p.rotationY * Math.PI) / 180;
        const dx = px - p.worldX;
        const dz = pz - p.worldZ;
        const localX = dx * Math.cos(rad) + dz * Math.sin(rad);
        const localZ = -dx * Math.sin(rad) + dz * Math.cos(rad);
        const cx = Math.max(-halfX, Math.min(halfX, localX));
        const cz = Math.max(-halfZ, Math.min(halfZ, localZ));
        const surfDistMeters = Math.hypot(localX - cx, localZ - cz);
        const surfDistTiles = surfDistMeters / BLENDER_TILE_SIZE;
        if (surfDistTiles <= 1.15 && surfDistTiles < bestPropTileDist) {
          bestPropTileDist = surfDistTiles;
          bestProp = p;
        }
      }
    }

    let bestZone: PlacedZoneInstance | null = null;
    let bestZoneTileDist = Infinity;
    if (!battleRef.current?.active) {
      for (const z of placedZonesRef.current) {
        if ((z.sectionId ?? 'root') !== sect) continue;
        if (z.triggerMode !== 'interact' && z.triggerMode !== 'both') continue;
        if (z.kind === 'portal') {
          if (!z.portalId) continue;
        } else if (z.kind === 'event') {
          const spentOnce = z.eventOncePerVisit !== false && triggeredBarkZoneIdsRef.current.has(z.id);
          const action = resolveZoneEvent(
            z,
            scenesRef.current,
            charactersRef.current,
            rpgStateRef.current,
            triggeredBarkZoneIdsRef.current
          );
          const hasVideo =
            !spentOnce &&
            ((!!z.videoSrc && isVideoAssetPlayable(z.videoSrc, assetsRef.current)) ||
              (z.trapConfig?.trapVideos ?? []).some(v => isVideoAssetPlayable(v, assetsRef.current)));
          const hasTrap = !spentOnce && isZoneTrapActive(z);
          if (action.kind === 'none' && !hasVideo && !hasTrap) continue;
        } else {
          continue;
        }
        const surfDistMeters = getZoneSurfaceDistanceMeters(px, pz, z);
        const surfDistTiles = surfDistMeters / BLENDER_TILE_SIZE;
        if (surfDistTiles <= 1.15 && surfDistTiles < bestZoneTileDist) {
          bestZoneTileDist = surfDistTiles;
          bestZone = z;
        }
      }
    }

    // Pick closest candidate among NPC, Prop, and Portal/Event Zone
    const minDist = Math.min(bestNpcD, bestPropTileDist, bestZoneTileDist);
    if (bestNpc && bestNpcD === minDist) {
      const hasStoryEvent = bestNpc.kind !== 'enemy' && resolvePlayableSceneForNpc(bestNpc, scenesRef.current, rpgStateRef.current) !== null;
      const fallbackLibName =
        findChunkEntry(bestNpc.libraryId)?.fileName?.replace(/\.(glb|gltf)$/i, '')
        ?? npcLibraryRef.current.find(e => e.id === bestNpc.libraryId)?.fileName?.replace(/\.(glb|gltf)$/i, '')
        ?? 'Figur';
      const name = bestNpc.kind === 'enemy'
        ? ((bestNpc.enemyTemplateId ? enemiesRef.current.find(e => e.id === bestNpc.enemyTemplateId)?.name : undefined) ?? fallbackLibName)
        : resolveNpcIdentity(bestNpc, charactersRef.current, fallbackLibName).speakerName;
      interactTargetRef.current = { id: bestNpc.id, kind: bestNpc.kind, sceneId: bestNpc.sceneId };
      setInteractTargetLabel(prev =>
        prev && prev.id === bestNpc!.id && prev.name === name && prev.hasStoryEvent === hasStoryEvent
          ? prev
          : { id: bestNpc!.id, kind: bestNpc!.kind, name, hasStoryEvent }
      );
      return;
    }

    if (bestZone && bestZoneTileDist === minDist) {
      const isEventZone = bestZone.kind === 'event';
      const kind = isEventZone ? 'event_zone' : 'portal_zone';
      const name = bestZone.label?.trim() || (isEventZone ? 'Untersuchen' : 'Eingang');
      const hasStoryEvent =
        isEventZone &&
        !!bestZone.sceneId &&
        isScenePlayable(scenesRef.current.find(s => s.id === bestZone!.sceneId), scenesRef.current, rpgStateRef.current);
      interactTargetRef.current = { id: bestZone.id, kind };
      setInteractTargetLabel(prev =>
        prev && prev.id === bestZone!.id && prev.kind === kind && prev.name === name && prev.hasStoryEvent === hasStoryEvent
          ? prev
          : { id: bestZone!.id, kind, name, hasStoryEvent }
      );
      return;
    }

    if (bestProp) {
      const hasStoryEvent = !!(bestProp.sceneId && isScenePlayable(scenesRef.current.find(s => s.id === bestProp!.sceneId), scenesRef.current, rpgStateRef.current));
      interactTargetRef.current = { id: bestProp.id, kind: bestProp.kind, sceneId: bestProp.sceneId };
      const entry = findChunkEntry(bestProp.libraryId);
      const name = bestProp.label?.trim()
        || entry?.fileName?.replace(/\.(glb|gltf)$/i, '')
        || (bestProp.kind === 'building' ? 'Gebäude' : 'Objekt');
      setInteractTargetLabel(prev =>
        prev && prev.id === bestProp!.id && prev.name === name && prev.hasStoryEvent === hasStoryEvent
          ? prev
          : { id: bestProp!.id, kind: bestProp!.kind, name, hasStoryEvent }
      );
      return;
    }

    if (interactTargetRef.current) {
      interactTargetRef.current = null;
      setInteractTargetLabel(null);
    }
  }, [findChunkEntry]);

  useEffect(() => {
    updateInteractableRef.current = updateInteractable;
  });


  // Resolve the GLB of a placed character: live Bestiary / project character first,
  // then project-wide Dorf-NPC 3D assets, falling back to the sandbox library snapshot
  const resolveNpcSourceData = useCallback(async (libraryId: string, characterId?: string, enemyTemplateId?: string): Promise<{ assetRef: string; fileName: string } | null> => {
    const etid = enemyTemplateId ?? (libraryId.startsWith('enemy_tpl_') ? libraryId.slice('enemy_tpl_'.length) : null);
    if (etid) {
      const tpl = enemiesRef.current.find(e => e.id === etid);
      if (tpl?.model3dSrc) {
        return { assetRef: tpl.model3dSrc, fileName: `${tpl.name}.glb` };
      }
    }
    const cid = characterId ?? (libraryId.startsWith('proj_') ? libraryId.slice('proj_'.length) : null);
    if (cid) {
      const char = charactersRef.current.find(c => c.id === cid);
      if (char?.model3dSrc) {
        return { assetRef: char.model3dSrc, fileName: `${char.name}.glb` };
      }
    }
    const projEntry = findChunkEntry(libraryId);
    const projRef = projEntry?.assetId || projEntry?.dataBase64;
    if (projEntry && projRef) {
      return { assetRef: projRef, fileName: projEntry.fileName };
    }
    const entry = npcLibraryRef.current.find(e => e.id === libraryId);
    const entryRef = entry?.assetId || entry?.dataBase64;
    if (entry && entryRef) return { assetRef: entryRef, fileName: entry.fileName };
    return null;
  }, [findChunkEntry]);

  // Active Asset Tab (still used for drag-and-drop fallback)
  const [activeTab, setActiveTab] = useState<'character' | 'floor' | 'wall' | 'door' | 'building' | 'prop'>('floor');

  // Builder Test-Gruppe: 1–3 active characters + optional Spark walking together in builder mode
  const [builderPartyHeroIds, setBuilderPartyHeroIds] = useState<string[]>([]);
  const [builderIncludeSpark, setBuilderIncludeSpark] = useState<boolean>(false);

  // Gameplay state (col/row = sub-tile indices on the chunk grid, center = [0,0])
  const [characterCoord, setCharacterCoord] = useState<TileCoord>({ col: 0, row: 0 });
  const [hoveredCoord, setHoveredCoord] = useState<TileCoord | null>(null);
  const [facingDir, setFacingDir] = useState<Direction>('SOUTH');
  const [animState, setAnimState] = useState<'IDLE' | 'RUN'>('IDLE');
  const [moveSpeed, setMoveSpeed] = useState<number>(4.8);
  const [isInitialLoading, setIsInitialLoading] = useState<boolean>(true);
  const [initLoadProgress, setInitLoadProgress] = useState<{ done: number; total: number } | null>(null);
  const glbCacheRef = useRef<GlbParseCache | null>(null);
  const onLoadingChangeRef = useRef(onLoadingChange);
  useEffect(() => {
    onLoadingChangeRef.current = onLoadingChange;
  }, [onLoadingChange]);
  useEffect(() => {
    onLoadingChangeRef.current?.(isInitialLoading);
  }, [isInitialLoading]);
  useEffect(() => {
    return () => {
      onLoadingChangeRef.current?.(false);
    };
  }, []);
  const [isDockCollapsed, setIsDockCollapsed] = useState<boolean>(false);

  // GLB Custom Model state
  const [customModelLoaded, setCustomModelLoaded] = useState<boolean>(false);
  const [customModelName, setCustomModelName] = useState<string>('');
  const [customModelSize, setCustomModelSize] = useState<number>(0);
  const [charGlbHighRes, setCharGlbHighRes] = useState<boolean>(true);
  const [glbReport, setGlbReport] = useState<GlbOptimizationReport | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);
  const [dragHoverTarget, setDragHoverTarget] = useState<'character' | 'floor' | 'wall' | 'door' | null>(null);
  const [isLoadingModel, setIsLoadingModel] = useState<boolean>(false);
  const [loadingMessage, setLoadingMessage] = useState<string>('3D-Modell wird geladen...');

  // Character Fine-Tuning state (normalized to standard 1.85m height by default so leader matches party/NPCs)
  const [useRawCharacterScale, setUseRawCharacterScale] = useState<boolean>(false);
  const [modelScale, setModelScale] = useState<number>(1.0);
  const [modelOffsetY, setModelOffsetY] = useState<number>(0.0);
  const [modelRotationY, setModelRotationY] = useState<number>(0); // in degrees: 0, 90, 180, 270

  // Floor Chunk GLB state (8m x 8m in Blender, center pivot)
  const [customFloorLoaded, setCustomFloorLoaded] = useState<boolean>(false);
  const [customFloorName, setCustomFloorName] = useState<string>('');
  const [customFloorSize, setCustomFloorSize] = useState<number>(0);
  const [floorScale, setFloorScale] = useState<number>(1.0);
  const [floorOffsetX, setFloorOffsetX] = useState<number>(0.0);
  const [floorOffsetY, setFloorOffsetY] = useState<number>(0.0);
  const [floorOffsetZ, setFloorOffsetZ] = useState<number>(0.0);
  const [floorRotationY, setFloorRotationY] = useState<number>(0);

  // Wall GLB state (8m x 0.5m x 4m in Blender, center-floor pivot)
  const [customWallLoaded, setCustomWallLoaded] = useState<boolean>(false);
  const [customWallName, setCustomWallName] = useState<string>('');
  const [customWallSize, setCustomWallSize] = useState<number>(0);
  const [wallScale, setWallScale] = useState<number>(1.0);
  const [wallOffsetX, setWallOffsetX] = useState<number>(0.0);
  const [wallOffsetY, setWallOffsetY] = useState<number>(0.0);
  const [wallOffsetZ, setWallOffsetZ] = useState<number>(0.0);
  const [wallRotationY, setWallRotationY] = useState<number>(0);
  const [showLeftWall, setShowLeftWall] = useState<boolean>(true);
  const [showUpperWall, setShowUpperWall] = useState<boolean>(true);

  // Door GLB state (center of left wall at 0°, center of upper wall at -90°)
  const [customDoorLoaded, setCustomDoorLoaded] = useState<boolean>(false);
  const [customDoorName, setCustomDoorName] = useState<string>('');
  const [customDoorSize, setCustomDoorSize] = useState<number>(0);
  const [doorScale, setDoorScale] = useState<number>(1.0);
  const [doorOffsetX, setDoorOffsetX] = useState<number>(0.0);
  const [doorOffsetY, setDoorOffsetY] = useState<number>(0.0);
  const [doorOffsetZ, setDoorOffsetZ] = useState<number>(0.0);
  const [doorRotationY, setDoorRotationY] = useState<number>(0);
  const [showLeftDoor, setShowLeftDoor] = useState<boolean>(true);
  const [showUpperDoor, setShowUpperDoor] = useState<boolean>(false);

  const customFloorLoadedRef = useRef<boolean>(false);
  useEffect(() => {
    customFloorLoadedRef.current = customFloorLoaded;
  }, [customFloorLoaded]);

  const floorOffsetYRef = useRef<number>(0.0);
  useEffect(() => {
    floorOffsetYRef.current = floorOffsetY;
  }, [floorOffsetY]);

  // ---- Chunk library & multi-placement state ----
  const [chunkLibrary, setChunkLibrary] = useState<ChunkLibraryEntry[]>([]);
  const chunkLibraryRef = useRef<ChunkLibraryEntry[]>([]);
  const [placedChunks, setPlacedChunks] = useState<PlacedChunkInstance[]>([]);
  const placedChunksRef = useRef<PlacedChunkInstance[]>([]);
  // ---- Freely placed buildings & props ----
  const [placedProps, setPlacedProps] = useState<PlacedPropInstance[]>([]);
  const placedPropsRef = useRef<PlacedPropInstance[]>([]);
  const placedPropsGroupRef = useRef<THREE.Group | null>(null);
  const [selectedPropId, setSelectedPropId] = useState<string | null>(null);
  // ---- Freely placed invisible zones (portals & story/event triggers) ----
  const [placedZones, setPlacedZones] = useState<PlacedZoneInstance[]>([]);
  const placedZonesRef = useRef<PlacedZoneInstance[]>([]);
  const placedZonesGroupRef = useRef<THREE.Group | null>(null);
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);
  const selectedZoneIdRef = useRef<string | null>(null);
  useEffect(() => {
    selectedZoneIdRef.current = selectedZoneId;
  }, [selectedZoneId]);
  // ---- Freely placed 3D light sources (lanterns, torches, campfires, magic glows) ----
  const [placedLights, setPlacedLights] = useState<PlacedLightInstance[]>([]);
  const placedLightsRef = useRef<PlacedLightInstance[]>([]);
  const placedLightsGroupRef = useRef<THREE.Group | null>(null);
  const [selectedLightId, setSelectedLightId] = useState<string | null>(null);
  const selectedLightIdRef = useRef<string | null>(null);
  useEffect(() => {
    selectedLightIdRef.current = selectedLightId;
  }, [selectedLightId]);
  const [propGridSnap, setPropGridSnap] = useState<boolean>(false);
  const propGridSnapRef = useRef<boolean>(false);
  useEffect(() => {
    propGridSnapRef.current = propGridSnap;
  }, [propGridSnap]);
  const [placementMode, setPlacementMode] = useState<PlacementSession | null>(null);
  const placementSceneRef = useRef<{
    type: PlacementType;
    libId: string;
    gltfScene: THREE.Group;
    animations?: THREE.AnimationClip[];
    characterId?: string;
    enemyTemplateId?: string;
    moveNpcId?: string;
    movePropId?: string;
    moveZoneId?: string;
    moveLightId?: string;
    zoneKind?: DungeonZoneKind;
    zoneWidth?: number;
    zoneDepth?: number;
    zoneHeight?: number;
    zoneTriggerMode?: DungeonZoneTriggerMode;
    lightKind?: DungeonLightKind;
    lightConfig?: Partial<PlacedLightInstance>;
    propNormScale?: number;
    propBaseHalfX?: number;
    propBaseHalfZ?: number;
    charNormScale?: number;
    duplicateNpcSource?: PlacedNpcInstance;
  } | null>(null);
  const [showBalanceOverlay, setShowBalanceOverlay] = useState<boolean>(false);
  const showBalanceOverlayRef = useRef<boolean>(false);
  const balanceOverlayGroupRef = useRef<THREE.Group | null>(null);
  const refreshBalanceOverlayRef = useRef<() => void>(() => {});
  useEffect(() => {
    showBalanceOverlayRef.current = showBalanceOverlay;
    refreshBalanceOverlayRef.current();
  }, [showBalanceOverlay]);
  const placementRequestSeqRef = useRef<number>(0);
  const ghostRotationRef = useRef<number>(0);
  const ghostScaleRef = useRef<number>(1.0);
  const ghostOffsetYRef = useRef<number>(0.0);

  // ---- NPC & enemy figures ----
  const [npcLibrary, setNpcLibrary] = useState<NpcLibraryEntry[]>([]);
  const npcLibraryRef = useRef<NpcLibraryEntry[]>([]);
  const [placedNpcs, setPlacedNpcs] = useState<PlacedNpcInstance[]>([]);
  const placedNpcsRef = useRef<PlacedNpcInstance[]>([]);
  // Idle-Animation mixer per placed instance (cleanup entries when deleted)
  const npcMixersRef = useRef<Array<{ id: string; mixer: THREE.AnimationMixer }>>([]);
  const placedNpcsGroupRef = useRef<THREE.Group | null>(null);
  const npcFileInputRef = useRef<HTMLInputElement>(null);
  const enemyFileInputRef = useRef<HTMLInputElement>(null);

  // Edit modes for already placed chunks (move / delete)
  const [editMode, setEditMode] = useState<ChunkEditMode>(null);
  const editModeRef = useRef<ChunkEditMode>(null);
  useEffect(() => {
    editModeRef.current = editMode;
    if (editMode && patrolEditNpcIdRef.current) {
      patrolEditNpcIdRef.current = null;
      patrolHoverTileRef.current = null;
      setPatrolEditNpcId(null);
    }
  }, [editMode]);

  // Dungeon sections: the player is always inside one section; links between
  // paired doors switch sections during play
  const [sections, setSections] = useState<SectionInfo[]>([{ id: 'root', name: 'Abschnitt 1' }]);
  const sectionsRef = useRef<SectionInfo[]>([{ id: 'root', name: 'Abschnitt 1' }]);
  useEffect(() => {
    sectionsRef.current = sections;
  }, [sections]);
  const [activeSection, setActiveSection] = useState<string>('root');
  const activeSectionRef = useRef<string>('root');
  const [showAtmospherePanel, setShowAtmospherePanel] = useState<boolean>(false);
  const applySectionAtmosphereRef = useRef<(sectionId?: string) => void>(() => {});
  // File name of the first door picked while linking two doors
  const [linkPickName, setLinkPickName] = useState<string | null>(null);
  // Transient purple info pill (e.g. "door leads nowhere")
  const [portalHint, setPortalHint] = useState<string | null>(null);
  const portalHintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showPortalHint = useCallback((text: string) => {
    if (portalHintTimerRef.current) clearTimeout(portalHintTimerRef.current);
    setPortalHint(text);
    portalHintTimerRef.current = setTimeout(() => setPortalHint(null), 4500);
  }, []);

  // Confirm dialog before unlinking a door pair
  const [unlinkAsk, setUnlinkAsk] = useState<{ doorId: string; label: string } | null>(null);
  const askUnlinkRef = useRef<(doorId: string, label: string) => void>(() => {});

  // ---- Phase 3: play mode ------------------------------------------------
  const playModeRef = useRef<boolean>(!!playMode);
  const onExitRef = useRef<() => void>(onExit);
  const onSceneStartRef = useRef<((sceneId: string, returnPoint?: DungeonReturnPoint) => void) | null>(onSceneStart ?? null);
  useEffect(() => {
    onSceneStartRef.current = onSceneStart ?? null;
  });

  // In-world RPG dialogue overlay (Bark 1..N & Free AI Chat directly in the 3D village/dungeon view)
  const [activeDialogue, setActiveDialogue] = useState<VillageDialogueSession | null>(null);
  const activeDialogueRef = useRef<VillageDialogueSession | null>(null);
  const talkingNpcIdRef = useRef<string | null>(null);
  useEffect(() => {
    activeDialogueRef.current = activeDialogue;
    if (!activeDialogue) {
      talkingNpcIdRef.current = null;
    }
    updateInteractableRef.current();
  }, [activeDialogue]);
  const villageChatHistoryRef = useRef<Record<string, ChatMessage[]>>({});
  // Anti-ping-pong suppression for walk-in zones + once-per-visit tracking for event-zone barks
  const suppressedZoneIdsRef = useRef<Set<string>>(new Set());
  const triggeredBarkZoneIdsRef = useRef<Set<string>>(new Set());

  const launchStorySceneRef = useRef<(sceneId: string) => void>(() => {});
  const launchStoryScene = useCallback((sceneId: string) => {
    const projectId = dungeonProjectRef.current?.id;
    const returnPoint: DungeonReturnPoint | undefined = projectId
      ? {
          dungeonId: projectId,
          sectionId: activeSectionRef.current,
          col: currentTileRef.current.col,
          row: currentTileRef.current.row,
          facingAngle: currentFacingAngleRef.current,
        }
      : undefined;
    onSceneStartRef.current?.(sceneId, returnPoint);
  }, []);
  useEffect(() => {
    launchStorySceneRef.current = launchStoryScene;
  }, [launchStoryScene]);

  // The figure, interactive building/prop, or portal/event zone currently close enough to interact with
  const interactTargetRef = useRef<{ id: string; kind: NpcKind | DungeonPropKind | 'portal_zone' | 'event_zone'; sceneId?: string } | null>(null);
  const [interactTargetLabel, setInteractTargetLabel] = useState<{
    id: string;
    kind: NpcKind | DungeonPropKind | 'portal_zone' | 'event_zone';
    name: string;
    hasStoryEvent?: boolean;
  } | null>(null);
  const updateInteractableRef = useRef<() => void>(() => {});
  const refreshStoryMarkersRef = useRef<() => void>(() => {});
  // NPC behavior runtime states (Play Mode wander/patrol), visual pose sync, & Patrol Waypoint editor
  const npcRuntimeMapRef = useRef<Map<string, NpcRuntimeState>>(new Map());
  const syncNpcBehaviorVisualRef = useRef<(inst: PlacedNpcInstance) => void>(() => {});
  const syncAllNpcBehaviorVisualsRef = useRef<() => void>(() => {});
  const resetNpcRuntimesRef = useRef<() => void>(() => {});
  const restoreNpcBehaviorsAfterBattleRef = useRef<() => void>(() => {});
  const npcBehaviorOverlayGroupRef = useRef<THREE.Group | null>(null);
  const refreshNpcBehaviorOverlayRef = useRef<() => void>(() => {});
  // The figure selected in the builder for quick settings
  const [selectedNpcId, setSelectedNpcId] = useState<string | null>(null);
  const selectedNpcIdRef = useRef<string | null>(null);
  const [patrolEditNpcId, setPatrolEditNpcId] = useState<string | null>(null);
  const patrolEditNpcIdRef = useRef<string | null>(null);
  const patrolHoverTileRef = useRef<TileCoord | null>(null);
  useEffect(() => {
    selectedNpcIdRef.current = selectedNpcId;
    if (patrolEditNpcIdRef.current && patrolEditNpcIdRef.current !== selectedNpcId) {
      patrolEditNpcIdRef.current = null;
      patrolHoverTileRef.current = null;
      setPatrolEditNpcId(null);
    }
    refreshNpcBehaviorOverlayRef.current();
  }, [selectedNpcId]);
  useEffect(() => {
    patrolEditNpcIdRef.current = patrolEditNpcId;
    if (!patrolEditNpcId) patrolHoverTileRef.current = null;
    refreshNpcBehaviorOverlayRef.current();
  }, [patrolEditNpcId]);
  const removePlacedNpcByIdRef = useRef<(id: string) => void>(() => {});
  const startNpcMoveByIdRef = useRef<(id: string) => void>(() => {});
  const startNpcDuplicateByIdRef = useRef<(id: string) => void>(() => {});
  const removePlacedPropByIdRef = useRef<(id: string) => void>(() => {});
  const startPropMoveByIdRef = useRef<(id: string) => void>(() => {});
  const updatePropLiveTransformRef = useRef<(inst: PlacedPropInstance) => void>(() => {});
  const removePlacedZoneByIdRef = useRef<(id: string) => void>(() => {});
  const startZoneMoveByIdRef = useRef<(id: string) => void>(() => {});
  const updateZoneLiveVisualRef = useRef<(inst: PlacedZoneInstance) => void>(() => {});
  const mountZoneInstanceRef = useRef<(inst: PlacedZoneInstance) => void>(() => {});
  const removePlacedLightByIdRef = useRef<(id: string) => void>(() => {});
  const startLightMoveByIdRef = useRef<(id: string) => void>(() => {});
  const updateLightLiveVisualRef = useRef<(inst: PlacedLightInstance) => void>(() => {});
  const syncLightsGroupRef = useRef<(list: PlacedLightInstance[]) => void>(() => {});
  const refreshLightVisualSelectionRef = useRef<() => void>(() => {});
  const updateGhostScaleVisualRef = useRef<() => void>(() => {});

  const runInteractRef = useRef<() => void>(() => {});
  useEffect(() => {
    onExitRef.current = onExit;
    runInteractRef.current = () => {
      if (activeDialogueRef.current) return;
      const t = interactTargetRef.current;
      if (!t) return;
      if (t.kind === 'enemy') {
        // E next to an enemy: the heroes strike first
        battleRef.current?.engage(t.id);
        return;
      }
      if (t.kind === 'portal_zone') {
        doorArrivalRef.current(t.id);
        return;
      }
      if (t.kind === 'event_zone') {
        const ez = placedZonesRef.current.find(z => z.id === t.id && z.kind === 'event');
        if (ez) {
          triggerEventZoneRef.current(ez);
          updateInteractableRef.current();
        }
        return;
      }
      if (t.kind === 'npc') {
        const npc = placedNpcsRef.current.find(n => n.id === t.id);
        if (!npc) return;
        const fallbackName =
          findChunkEntry(npc.libraryId)?.fileName?.replace(/\.(glb|gltf)$/i, '')
          ?? npcLibraryRef.current.find(e => e.id === npc.libraryId)?.fileName?.replace(/\.(glb|gltf)$/i, '')
          ?? 'Dorfbewohner';
        const action = resolveNpcInteraction(npc, scenesRef.current, charactersRef.current, rpgStateRef.current, fallbackName);
        if (action.kind === 'story_scene') {
          launchStorySceneRef.current(action.sceneId);
          return;
        }
        if (action.kind === 'bark') {
          talkingNpcIdRef.current = npc.id;
          setActiveDialogue({
            kind: 'bark',
            speakerName: action.speakerName,
            speakerColor: action.speakerColor,
            portraitSrc: action.portraitSrc,
            lines: action.lines,
          });
          return;
        }
        if (action.kind === 'ai_chat') {
          talkingNpcIdRef.current = npc.id;
          setActiveDialogue({
            kind: 'ai_chat',
            npc: action.npc,
            character: action.character,
            speakerName: action.speakerName,
            speakerRole: action.speakerRole,
            speakerColor: action.speakerColor,
            portraitSrc: action.portraitSrc,
          });
          return;
        }
        showPortalHint('Diese Figur hat aktuell kein Gespräch oder Ereignis — im Bauen-Modus die Figur anklicken.');
        return;
      }
      if (t.kind === 'building' || t.kind === 'prop') {
        const prop = placedPropsRef.current.find(p => p.id === t.id);
        if (!prop) return;
        const entry = findChunkEntry(prop.libraryId);
        const fallbackLabel = prop.label?.trim() || entry?.fileName?.replace(/\.(glb|gltf)$/i, '') || (prop.kind === 'building' ? 'Gebäude' : 'Objekt');
        const action = resolvePropInteraction(prop, scenesRef.current, rpgStateRef.current, fallbackLabel);
        if (action.kind === 'story_scene') {
          launchStorySceneRef.current(action.sceneId);
          return;
        }
        if (action.kind === 'bark') {
          setActiveDialogue({
            kind: 'bark',
            speakerName: action.speakerName,
            speakerColor: action.speakerColor,
            portraitSrc: action.portraitSrc,
            lines: action.lines,
          });
          return;
        }
        showPortalHint('Dieses Objekt hat aktuell kein aktives Ereignis.');
        return;
      }
    };
  });

  const unlinkDoorRef = useRef<(doorId: string) => void>(() => {});
  useEffect(() => {
    askUnlinkRef.current = (doorId, label) => setUnlinkAsk({ doorId, label });
  }, []);
  const resolveUnlink = (accepted: boolean) => {
    const ask = unlinkAsk;
    setUnlinkAsk(null);
    if (ask && accepted) unlinkDoorRef.current(ask.doorId);
  };

  // Phase 3 (builder): quick settings for the selected placed figure
  const selectedNpc = placedNpcs.find(p => p.id === selectedNpcId) ?? null;
  useEffect(() => {
    refreshBalanceOverlayRef.current();
    refreshStoryMarkersRef.current();
    refreshNpcBehaviorOverlayRef.current();
  }, [placedNpcs, activeSection, enemies, characters, scenes, rpgState]);

  const updateSelectedNpc = useCallback((npcId: string, patch: Partial<PlacedNpcInstance>) => {
    let updatedNpc: PlacedNpcInstance | null = null;
    const next = placedNpcsRef.current.map(p => {
      if (p.id !== npcId) return p;
      updatedNpc = { ...p, ...patch };
      return updatedNpc;
    });
    placedNpcsRef.current = next;
    setPlacedNpcs(next);
    if (updatedNpc) syncNpcBehaviorVisualRef.current(updatedNpc);
    setItem(NPC_PLACEMENTS_KEY, next).catch(err => console.warn('npc update save failed:', err));
    refreshBalanceOverlayRef.current();
    refreshStoryMarkersRef.current();
    refreshNpcBehaviorOverlayRef.current();
    if (interactTargetRef.current?.id === npcId) updateInteractableRef.current();
  }, [setItem]);
  const updateSelectedNpcRef = useRef(updateSelectedNpc);
  updateSelectedNpcRef.current = updateSelectedNpc;

  const applyNpcScene = useCallback((npcId: string, sceneId: string | undefined) => {
    updateSelectedNpc(npcId, {
      sceneId,
      sceneTriggerMode: sceneId ? 'fixed' : 'none',
    });
  }, [updateSelectedNpc]);

  const applyNpcEnemyTemplate = useCallback((npcId: string, enemyTemplateId: string | undefined) => {
    updateSelectedNpc(npcId, { enemyTemplateId });
  }, [updateSelectedNpc]);

  const removeSelectedNpc = useCallback(() => {
    if (!selectedNpcId) return;
    if (patrolEditNpcIdRef.current === selectedNpcId) {
      patrolEditNpcIdRef.current = null;
      setPatrolEditNpcId(null);
    }
    removePlacedNpcByIdRef.current(selectedNpcId);
    setSelectedNpcId(null);
  }, [selectedNpcId]);

  // Builder: selected freely placed building/prop quick inspector actions
  const selectedProp = placedProps.find(p => p.id === selectedPropId) ?? null;
  const updateSelectedProp = useCallback((propId: string, patch: Partial<PlacedPropInstance>) => {
    let updatedInst: PlacedPropInstance | null = null;
    const next = placedPropsRef.current.map(p => {
      if (p.id !== propId) return p;
      updatedInst = { ...p, ...patch };
      return updatedInst;
    });
    placedPropsRef.current = next;
    setPlacedProps(next);
    if (updatedInst) updatePropLiveTransformRef.current(updatedInst);
    setItem(PROP_PLACEMENTS_KEY, next).catch(err => console.warn('prop update save failed:', err));
  }, [setItem]);

  const removeSelectedProp = useCallback(() => {
    if (!selectedPropId) return;
    removePlacedPropByIdRef.current(selectedPropId);
    setSelectedPropId(null);
  }, [selectedPropId]);

  // Builder: selected invisible zone (portal / event) quick inspector actions
  const selectedZone = placedZones.find(z => z.id === selectedZoneId) ?? null;
  const updateSelectedZone = useCallback((zoneId: string, patch: Partial<PlacedZoneInstance>) => {
    let updatedInst: PlacedZoneInstance | null = null;
    const next = placedZonesRef.current.map(z => {
      if (z.id !== zoneId) return z;
      updatedInst = { ...z, ...patch };
      return updatedInst;
    });
    placedZonesRef.current = next;
    setPlacedZones(next);
    if (updatedInst) updateZoneLiveVisualRef.current(updatedInst);
    setItem(ZONE_PLACEMENTS_KEY, next).catch(err => console.warn('zone update save failed:', err));
  }, [setItem]);

  const removeSelectedZone = useCallback(() => {
    if (!selectedZoneId) return;
    removePlacedZoneByIdRef.current(selectedZoneId);
    setSelectedZoneId(null);
  }, [selectedZoneId]);

  // Builder: selected placed 3D light source quick inspector actions
  const selectedLight = placedLights.find(l => l.id === selectedLightId) ?? null;
  const updateSelectedLight = useCallback((lightId: string, patch: Partial<PlacedLightInstance>) => {
    let updatedInst: PlacedLightInstance | null = null;
    const next = placedLightsRef.current.map(l => {
      if (l.id !== lightId) return l;
      updatedInst = { ...l, ...patch };
      return updatedInst;
    });
    placedLightsRef.current = next;
    setPlacedLights(next);
    if (updatedInst) updateLightLiveVisualRef.current(updatedInst);
    setItem(LIGHT_PLACEMENTS_KEY, next).catch(err => console.warn('light update save failed:', err));
  }, [setItem]);

  const removeSelectedLight = useCallback(() => {
    if (!selectedLightId) return;
    removePlacedLightByIdRef.current(selectedLightId);
    setSelectedLightId(null);
  }, [selectedLightId]);

  const adjustGhostScale = useCallback((delta: number) => {
    const placement = placementSceneRef.current;
    if (!placement || (!isPropKind(placement.type) && !isCharKind(placement.type))) return;
    const nextScale = Math.round(Math.max(0.2, Math.min(4.0, ghostScaleRef.current + delta)) * 100) / 100;
    ghostScaleRef.current = nextScale;
    setPlacementMode(prev => (prev ? { ...prev, scale: nextScale } : prev));
    updateGhostScaleVisualRef.current();
  }, []);

  // Compute all sub-tiles blocked by solid placed buildings/props in the active section
  const getPropBlockedTiles = useCallback((section?: string): Set<string> => {
    const sec = section ?? activeSectionRef.current;
    const propsGroup = placedPropsGroupRef.current;
    const obstacles: PropFootprintObstacle[] = [];
    for (const p of placedPropsRef.current) {
      if ((p.sectionId ?? 'root') !== sec) continue;
      if (p.blocksMovement === false) continue;
      const holder = propsGroup?.children.find(c => c.userData?.propId === p.id);
      const scale = p.scale ?? 1.0;
      const baseHalfX = holder?.userData?.baseHalfX ?? (p.kind === 'building' ? 2.0 : 0.55);
      const baseHalfZ = holder?.userData?.baseHalfZ ?? (p.kind === 'building' ? 2.0 : 0.55);
      obstacles.push({
        worldX: p.worldX,
        worldZ: p.worldZ,
        halfX: baseHalfX * scale,
        halfZ: baseHalfZ * scale,
        rotationY: p.rotationY,
        blocksMovement: p.blocksMovement,
      });
    }
    return computePropBlockedTiles(obstacles, walkableKeysRef.current, BLENDER_TILE_SIZE);
  }, []);

  // Compute all sub-tiles occupied by non-hostile figures (village NPCs & story characters),
  // using live runtime positions when figures are wandering or patrolling in Play Mode
  const getFigureBlockedTiles = useCallback((section?: string): Set<string> => {
    const sec = section ?? activeSectionRef.current;
    if (!playModeRef.current || npcRuntimeMapRef.current.size === 0) {
      return collectFigureBlockedTiles(placedNpcsRef.current, sec);
    }
    const effective = placedNpcsRef.current.map(p => {
      const rt = npcRuntimeMapRef.current.get(p.id);
      return rt ? { ...p, col: rt.tile.col, row: rt.tile.row } : p;
    });
    return collectFigureBlockedTiles(effective, sec);
  }, []);

  // Combined solid obstacle tiles (buildings, solid props, village NPCs, story characters)
  const getSolidBlockedTiles = useCallback((section?: string): Set<string> => {
    const combined = getPropBlockedTiles(section);
    for (const k of getFigureBlockedTiles(section)) {
      combined.add(k);
    }
    return combined;
  }, [getPropBlockedTiles, getFigureBlockedTiles]);

  const getSolidBlockedTilesRef = useRef(getSolidBlockedTiles);
  getSolidBlockedTilesRef.current = getSolidBlockedTiles;

  // Phase 2: debounced write-back of the whole dungeon bundle to the bound
  // project (fires after init restore, on every persisted edit)
  const onSaveProjectRef = useRef<((patch: Partial<DungeonProject>) => void) | null>(onSaveProject ?? null);
  useEffect(() => {
    onSaveProjectRef.current = onSaveProject ?? null;
  });
  const flushProjectSave = useCallback(() => {
    if (!dungeonProjectRef.current || !onSaveProjectRef.current) return;
    if (!restoredInitRef.current) return;
    dirtyProjectSaveRef.current = false;
    const bd = baseDataStateRef.current;
    onSaveProjectRef.current({
      sections: sectionsRef.current.map(s => ({
        ...s,
        ...(s.atmosphere ? { atmosphere: cloneAtmosphere(s.atmosphere) } : {}),
      })),
      chunkLibrary: chunkLibraryRef.current,
      placedChunks: placedChunksRef.current,
      placedProps: placedPropsRef.current,
      placedZones: placedZonesRef.current,
      placedLights: placedLightsRef.current,
      npcLibrary: npcLibraryRef.current,
      placedNpcs: placedNpcsRef.current,
      baseFloor: bd.floor,
      baseWall: bd.wall,
      baseDoor: bd.door,
      baseCharacter: bd.char,
      updatedAt: Date.now()
    });
  }, []);
  useEffect(() => {
    if (!dungeonProjectRef.current || !onSaveProjectRef.current) return;
    if (!restoredInitRef.current) return;
    dirtyProjectSaveRef.current = true;
    const t = setTimeout(() => {
      flushProjectSave();
    }, 800);
    return () => clearTimeout(t);
  }, [chunkLibrary, placedChunks, placedProps, placedZones, placedLights, npcLibrary, placedNpcs, sections, baseDataState, flushProjectSave]);
  useEffect(() => {
    return () => {
      if (dirtyProjectSaveRef.current) {
        flushProjectSave();
      }
    };
  }, [flushProjectSave]);

  // Camera look-at target, mutable outside the mount effect (section teleport)
  const camTargetRef = useRef<THREE.Vector3 | null>(null);
  // Effect <-> component bridges for section focus & portal walks (doors AND portal zones)
  const focusSectionRef = useRef<(sectionId: string, endpoint?: PortalEndpoint) => void>(() => {});
  const beginDoorWalkRef = useRef<(door: PlacedChunkInstance) => boolean>(() => false);
  const beginZoneWalkRef = useRef<(zone: PlacedZoneInstance) => boolean>(() => false);
  // Handle click on a door or portal zone while in link mode (effect scope)
  const handlePortalLinkClickRef = useRef<(endpoint: PortalEndpoint) => void>(() => {});
  const handleLinkModeChangedRef = useRef<(active: boolean) => void>(() => {});
  // Rebuild the door/zone link glow highlights (e.g. after deleting or pairing)
  const refreshLinkHighlightsRef = useRef<() => void>(() => {});
  // Called by the movement engine when the character arrives at a clicked door or portal zone
  const doorArrivalRef = useRef<(portalSourceId: string) => void>(() => {});
  // Tile (sub-tile key) where the character is walking to traverse a door or portal zone
  const pendingPortalTileRef = useRef<{ col: number; row: number; doorId: string } | null>(null);

  // Three.js mutable references for the placement system (assigned inside mount effect)
  const ghostGroupRef = useRef<THREE.Group | null>(null);
  const ghostModelHolderRef = useRef<THREE.Group | null>(null);
  const ghostMatRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const ghostFootprintMatRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const ghostBorderMatRef = useRef<THREE.LineBasicMaterial | null>(null);
  const placedChunksGroupRef = useRef<THREE.Group | null>(null);

  const syncPlacedGroupRef = useRef<(list: PlacedChunkInstance[]) => void>(null);
  const syncPropsGroupRef = useRef<(list: PlacedPropInstance[]) => void>(null);
  const syncZonesGroupRef = useRef<(list: PlacedZoneInstance[]) => void>(null);
  const syncNpcGroupRef = useRef<(list: PlacedNpcInstance[]) => void>(null);
  const applyGhostRef = useRef<() => void>(null);
  const hideGhostRef = useRef<() => void>(() => {});
  // Restores a carried chunk to its original cell when a move is aborted
  const restoreMoveRef = useRef<() => void>(() => {});

  // Base chunk occupancy mirrors (scene handlers can't read React state directly)
  const baseWallFlagsRef = useRef<{ left: boolean; upper: boolean }>({ left: false, upper: false });
  const baseDoorFlagsRef = useRef<{ left: boolean; upper: boolean }>({ left: false, upper: false });
  const blockedEdgesRef = useRef<Set<string>>(new Set());
  const refreshBlockedEdges = useCallback((section?: string) => {
    const sec = section ?? activeSectionRef.current;
    blockedEdgesRef.current = buildBlockedEdges(
      placedChunksRef.current,
      sec,
      baseWallFlagsRef.current,
      baseDoorFlagsRef.current
    );
  }, []);
  useEffect(() => {
    baseWallFlagsRef.current = {
      left: customWallLoaded && showLeftWall,
      upper: customWallLoaded && showUpperWall
    };
    refreshBlockedEdges();
  }, [customWallLoaded, showLeftWall, showUpperWall, refreshBlockedEdges]);
  useEffect(() => {
    baseDoorFlagsRef.current = {
      left: customDoorLoaded && showLeftDoor,
      upper: customDoorLoaded && showUpperDoor
    };
    refreshBlockedEdges();
  }, [customDoorLoaded, showLeftDoor, showUpperDoor, refreshBlockedEdges]);


  // Animation clips found in GLB
  const [availableClips, setAvailableClips] = useState<string[]>([]);
  const [selectedIdleClip, setSelectedIdleClip] = useState<string>('');
  const [selectedRunClip, setSelectedRunClip] = useState<string>('');
  const selectedIdleClipRef = useRef<string>('');
  const selectedRunClipRef = useRef<string>('');
  const moveSpeedRef = useRef<number>(4.8);

  useEffect(() => {
    moveSpeedRef.current = moveSpeed;
  }, [moveSpeed]);

  // Dynamic Tile and Surface parameters (one chunk = 3x3 sub-tiles of 8/3m)
  const currentTileSizeRef = useRef<number>(BLENDER_TILE_SIZE);
  const currentSurfaceYRef = useRef<number>(0.05);

  useEffect(() => {
    currentTileSizeRef.current = BLENDER_TILE_SIZE;
    const sY = customFloorLoaded ? (0.25 + floorOffsetY) : 0.05;
    currentSurfaceYRef.current = sY;
    // Keep mounted buildings/props and invisible zones flush on the floor surface when floor offset changes
    if (placedPropsGroupRef.current) {
      for (const holder of placedPropsGroupRef.current.children) {
        const inst = placedPropsRef.current.find(p => p.id === holder.userData?.propId);
        const inner = holder.getObjectByName('PropInnerAdjuster');
        if (inner && inst) {
          inner.position.y = sY + (inst.offsetY ?? 0);
        }
      }
    }
    if (placedZonesGroupRef.current) {
      for (const holder of placedZonesGroupRef.current.children) {
        const inst = placedZonesRef.current.find(z => z.id === holder.userData?.zoneId);
        const inner = holder.getObjectByName('ZoneVisualInner');
        if (inner && inst) {
          inner.position.y = sY + (inst.offsetY ?? 0);
        }
      }
    }
  }, [customFloorLoaded, floorOffsetY]);

  // Three.js mutable references
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.OrthographicCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const characterRootRef = useRef<THREE.Group | null>(null);
  const customModelInnerRef = useRef<THREE.Group | null>(null);
  const characterNaturalHeightRef = useRef<number>(1.85);
  const tileMeshesRef = useRef<THREE.Mesh[]>([]);
  const hoverIndicatorRef = useRef<THREE.Group | null>(null);
  // Walkable sub-tile keys ("x,z") across the whole dungeon + rebuild trigger
  const walkableKeysRef = useRef<Set<string>>(new Set(['0,0']));
  const refreshWalkableTilesRef = useRef<(opts?: { baseFloor?: boolean; section?: string }) => void>(null);

  // Scene Group References (prefab diorama removed - scene starts empty)
  const customFloorGroupRef = useRef<THREE.Group | null>(null);
  const customWallGroupRef = useRef<THREE.Group | null>(null);
  const customDoorGroupRef = useRef<THREE.Group | null>(null);
  const floorGltfSceneRef = useRef<THREE.Group | null>(null);
  const wallGltfSceneRef = useRef<THREE.Group | null>(null);
  const doorGltfSceneRef = useRef<THREE.Group | null>(null);

  // Animation mixer & clips
  const animationMixerRef = useRef<THREE.AnimationMixer | null>(null);
  const gltfClipsMapRef = useRef<Map<string, THREE.AnimationClip>>(new Map());
  const activeActionRef = useRef<THREE.AnimationAction | null>(null);
  const activeActionNameRef = useRef<'idle' | 'run'>('idle');

  // Movement queue & navigation
  const moveQueueRef = useRef<TileCoord[]>([]);
  const currentTileRef = useRef<TileCoord>({ col: 0, row: 0 });
  const characterPosRef = useRef<THREE.Vector3>(new THREE.Vector3(0, 0, 0));
  const targetWorldPosRef = useRef<THREE.Vector3 | null>(null);
  const currentFacingAngleRef = useRef<number>(0);
  const targetFacingAngleRef = useRef<number>(0);

  // Sound Synthesizer for tactile feedback (silenced to remove retro oscillator beeps)
  const playTactileSfx = useCallback((_type: 'click' | 'step' | 'hover' | 'success') => {
    // Silenced: removed retro oscillator beeps during dungeon load/figure placement/UI clicks
  }, []);

  // Update Procedural Character Kinematics
  const updateCharacterPose = useCallback((delta: number, elapsed: number, moving: boolean) => {
    // If using GLTF AnimationMixer
    if (animationMixerRef.current) {
      animationMixerRef.current.update(delta);
      return;
    }

    // If GLB loaded but has no skeletal animation: apply gentle procedural walk/idle bob to model
    if (customModelInnerRef.current) {
      if (moving) {
        customModelInnerRef.current.position.y = modelOffsetY + Math.abs(Math.sin(elapsed * 12)) * 0.06;
        customModelInnerRef.current.rotation.z = Math.sin(elapsed * 12) * 0.04;
      } else {
        customModelInnerRef.current.position.y = modelOffsetY + Math.sin(elapsed * 2.4) * 0.015;
        customModelInnerRef.current.rotation.z = 0;
      }
      return;
    }
  }, [modelOffsetY]);

  // Set Character Animation Clip
  const playAnimationClip = useCallback((clipName: string, fadeDuration: number = 0.25, timeScale: number = 1) => {
    if (!animationMixerRef.current || !clipName) return;
    const clip = gltfClipsMapRef.current.get(clipName);
    if (!clip) return;

    const nextAction = animationMixerRef.current.clipAction(clip);
    const currentAction = activeActionRef.current;

    if (currentAction === nextAction) {
      nextAction.setEffectiveTimeScale(timeScale);
      if (!currentAction.isRunning()) {
        currentAction.reset().play();
      }
      return;
    }

    if (currentAction) {
      currentAction.fadeOut(fadeDuration);
    }

    nextAction.reset().setEffectiveTimeScale(timeScale).fadeIn(fadeDuration).play();
    activeActionRef.current = nextAction;
  }, []);

  // Switch animation between Idle and Run using always-fresh clip refs
  const updateMovementAnimation = useCallback((moving: boolean) => {
    if (!animationMixerRef.current) return;
    const clipName = moving ? selectedRunClipRef.current : selectedIdleClipRef.current;
    if (clipName) {
      playAnimationClip(clipName, 0.25, moving ? moveSpeedRef.current / 3.6 : 1);
    }
  }, [playAnimationClip]);

  const updateMovementAnimationRef = useRef(updateMovementAnimation);
  useEffect(() => {
    updateMovementAnimationRef.current = updateMovementAnimation;
  }, [updateMovementAnimation]);

  // Instantiate and mount GLB Scene into Three.js
  const mountGLBModel = useCallback((gltf: any, config?: Partial<StoredGLBConfig>) => {
    if (!sceneRef.current) return;

    // Clear existing character
    if (characterRootRef.current && sceneRef.current) {
      sceneRef.current.remove(characterRootRef.current);
    }

    const model = gltf.scene;
    model.name = 'UserCustomGLB';

    // Normalize materials and skinning
    model.traverse((child: any) => {
      if (child.isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
        child.frustumCulled = false;

        const mats = Array.isArray(child.material) ? child.material : [child.material];
        mats.forEach((m: any) => {
          if (m) {
            if ('roughness' in m) m.roughness = 0.72;
            if ('metalness' in m) m.metalness = 0.08;
          }
        });
      }
    });
    sanitizeCharacterMaterials(model);
    ensureUniqueMaterials(model);

    // Compute bounding box (excluding attached battle/explore weapons) and normalize scale & pivot to bottom-center
    const box = computeCharacterBounds(model);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());

    // Standard character height ~1.85m or true 1:1 Blender scale
    const naturalHeight = size.y || 1;
    characterNaturalHeightRef.current = naturalHeight;
    const isRawScale = config?.useRawScale !== undefined ? config.useRawScale : useRawCharacterScale;
    const baseScale = isRawScale ? 1.0 : (1.85 / naturalHeight);

    // Center model at its feet
    model.position.set(-center.x, -box.min.y, -center.z);

    // Inner wrapper for user scale, offset, and rotation adjustments
    const innerWrapper = new THREE.Group();
    innerWrapper.name = 'GLBInnerAdjuster';
    innerWrapper.add(model);

    const userScale = config?.scale ?? modelScale;
    const userOffsetY = config?.offsetY ?? modelOffsetY;
    const userRotY = (config?.rotationY ?? modelRotationY) * (Math.PI / 180);

    innerWrapper.scale.set(baseScale * userScale, baseScale * userScale, baseScale * userScale);
    innerWrapper.position.set(0, userOffsetY, 0);
    innerWrapper.rotation.y = userRotY;
    customModelInnerRef.current = innerWrapper;

    // Root wrapper for dungeon tile navigation and cardinal directions
    const root = new THREE.Group();
    root.name = 'CharacterRoot';
    root.add(innerWrapper);

    // Soft grounded contact shadow beneath character
    const shadowGeo = new THREE.CircleGeometry(0.42, 24);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x111111,
      transparent: true,
      opacity: 0.28,
      depthWrite: false
    });
    const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.rotation.x = -Math.PI / 2;
    shadowMesh.position.y = 0.01;
    root.add(shadowMesh);
    setBattleWeaponsVisible(root, false);

    // Apply current position and facing angle
    root.position.copy(characterPosRef.current);
    root.rotation.y = currentFacingAngleRef.current;

    sceneRef.current.add(root);
    characterRootRef.current = root;

    // Capture clean bind-pose reference before mixer starts playing embedded clips
    const animAssets = globalAnimAssetsRef.current;
    const bindPoseClone =
      animAssets.length > 0 && hasCompatibleHumanoidRig(model)
        ? (cloneSkeleton(model) as THREE.Group)
        : null;

    // Process Animations (strip X/Z root motion so characters stay on their tile)
    const clips = stripRootMotion(gltf.animations || [], model);
    gltfClipsMapRef.current.clear();
    const clipNames: string[] = [];

    clips.forEach((clip: THREE.AnimationClip) => {
      gltfClipsMapRef.current.set(clip.name, clip);
      clipNames.push(clip.name);
    });

    setAvailableClips(clipNames);

    if (clips.length > 0) {
      const mixer = new THREE.AnimationMixer(model);
      animationMixerRef.current = mixer;

      // Auto-detect Idle & Run clips or use config
      let idleName = (config?.idleClipName && gltfClipsMapRef.current.has(config.idleClipName) ? config.idleClipName : '')
        || clipNames.find(n => /idle|stand|wait|pose/i.test(n))
        || clipNames[0];
      let runName = (config?.runClipName && gltfClipsMapRef.current.has(config.runClipName) ? config.runClipName : '')
        || clipNames.find(n => /run|walk|move|jog/i.test(n))
        || clipNames[1]
        || clipNames[0];

      setSelectedIdleClip(idleName);
      setSelectedRunClip(runName);
      selectedIdleClipRef.current = idleName;
      selectedRunClipRef.current = runName;

      const idleClip = gltfClipsMapRef.current.get(idleName);
      if (idleClip) {
        const action = mixer.clipAction(idleClip);
        action.play();
        activeActionRef.current = action;
        activeActionNameRef.current = 'idle';
      }
    } else {
      animationMixerRef.current = null;
      activeActionRef.current = null;
      setSelectedIdleClip('');
      setSelectedRunClip('');
      selectedIdleClipRef.current = '';
      selectedRunClipRef.current = '';
    }

    // Async retargeting of global 3D Animation Library assets (non-blocking)
    if (bindPoseClone && animAssets.length > 0) {
      void buildRetargetedClipsForModel(bindPoseClone, animAssets)
        .then((rawGlobalClips) => {
          if (characterRootRef.current !== root || rawGlobalClips.length === 0) return;
          const cleanGlobal = stripRootMotion(rawGlobalClips, model);
          const mergedNames = [...gltfClipsMapRef.current.keys()];
          let added = false;
          for (const clip of cleanGlobal) {
            if (!gltfClipsMapRef.current.has(clip.name)) {
              gltfClipsMapRef.current.set(clip.name, clip);
              mergedNames.push(clip.name);
              added = true;
            }
          }
          if (!added) return;
          setAvailableClips(mergedNames);

          let mixer = animationMixerRef.current;
          if (!mixer) {
            mixer = new THREE.AnimationMixer(model);
            animationMixerRef.current = mixer;
          }

          const mapped = autoMapClipNames(mergedNames, {
            idleClipName: config?.idleClipName,
            runClipName: config?.runClipName,
          });
          const nextIdle =
            config?.idleClipName && gltfClipsMapRef.current.has(config.idleClipName)
              ? config.idleClipName
              : (selectedIdleClipRef.current || mapped.idle || mergedNames[0] || '');
          const nextRun =
            config?.runClipName && gltfClipsMapRef.current.has(config.runClipName)
              ? config.runClipName
              : (selectedRunClipRef.current || mapped.run || mergedNames[1] || mergedNames[0] || '');

          if (nextIdle !== selectedIdleClipRef.current) {
            setSelectedIdleClip(nextIdle);
            selectedIdleClipRef.current = nextIdle;
            if (!activeActionRef.current || activeActionNameRef.current === 'idle') {
              const nextIdleClip = gltfClipsMapRef.current.get(nextIdle);
              if (nextIdleClip) {
                activeActionRef.current?.stop();
                const action = mixer.clipAction(nextIdleClip);
                action.play();
                activeActionRef.current = action;
                activeActionNameRef.current = 'idle';
              }
            }
          }
          if (nextRun !== selectedRunClipRef.current) {
            setSelectedRunClip(nextRun);
            selectedRunClipRef.current = nextRun;
          }
        })
        .catch((err) => console.warn('[Leader] Global animation retargeting failed:', err));
    }

    setCustomModelLoaded(true);
    playTactileSfx('success');
  }, [modelScale, modelOffsetY, modelRotationY, useRawCharacterScale, playTactileSfx]);

  // Mount Custom Floor GLB (Blender 8m x 8m, center pivot)
  const mountFloorGLB = useCallback((gltf: any, config?: Partial<StoredEnvironmentGLBConfig>) => {
    if (!sceneRef.current || !customFloorGroupRef.current) return;

    while (customFloorGroupRef.current.children.length > 0) {
      customFloorGroupRef.current.remove(customFloorGroupRef.current.children[0]);
    }

    const model = gltf.scene;
    model.name = 'UserCustomFloorScene';
    floorGltfSceneRef.current = model;

    const aniso = Math.min(8, rendererRef.current?.capabilities.getMaxAnisotropy() || 4);
    prepareChunkModel(model, { castShadow: false, receiveShadow: true, anisotropy: aniso });

    customFloorGroupRef.current.add(model);
    customFloorGroupRef.current.visible = true;

    const posX = config?.offsetX ?? floorOffsetX;
    const posY = config?.offsetY ?? floorOffsetY;
    const posZ = config?.offsetZ ?? floorOffsetZ;
    const rotY = ((config?.rotationY ?? floorRotationY) * Math.PI) / 180;
    const scale = config?.scale ?? floorScale;

    customFloorGroupRef.current.position.set(posX, posY, posZ);
    customFloorGroupRef.current.rotation.y = rotY;
    customFloorGroupRef.current.scale.setScalar(scale);

    // Base chunk floor defines walkable grid origin
    setCustomFloorLoaded(true);
    refreshWalkableTilesRef.current?.({ baseFloor: true });
    playTactileSfx('success');
  }, [floorOffsetX, floorOffsetY, floorOffsetZ, floorRotationY, floorScale, playTactileSfx]);
  // Mount Custom Wall GLB (Blender 8m x 0.5m x 4m, floor-center pivot)
  const mountWallGLB = useCallback((gltf: any, config?: Partial<StoredEnvironmentGLBConfig>) => {
    if (!sceneRef.current || !customWallGroupRef.current) return;

    while (customWallGroupRef.current.children.length > 0) {
      customWallGroupRef.current.remove(customWallGroupRef.current.children[0]);
    }

    const baseModel = gltf.scene;
    baseModel.name = 'UserCustomWallBase';
    wallGltfSceneRef.current = baseModel;

    const aniso = Math.min(8, rendererRef.current?.capabilities.getMaxAnisotropy() || 4);
    prepareChunkModel(baseModel, { castShadow: true, receiveShadow: true, anisotropy: aniso });

    const posX = config?.offsetX ?? wallOffsetX;
    const posY = config?.offsetY ?? wallOffsetY;
    const posZ = config?.offsetZ ?? wallOffsetZ;
    const baseRotY = ((config?.rotationY ?? wallRotationY) * Math.PI) / 180;
    const scale = config?.scale ?? wallScale;
    const leftActive = config?.showLeftWall !== undefined ? config.showLeftWall : showLeftWall;
    const upperActive = config?.showUpperWall !== undefined ? config.showUpperWall : showUpperWall;

    // 1. Left_Wall: stands on the left side (rotation 0)
    if (leftActive) {
      const leftWall = baseModel.clone(true);
      leftWall.name = 'Left_Wall';
      leftWall.position.set(0, 0, 0);
      leftWall.rotation.set(0, 0, 0);
      customWallGroupRef.current.add(leftWall);
    }

    // 2. Upper_Wall: rotated -90° (-Math.PI / 2) around floor center pivot to stand on the upper side
    if (upperActive) {
      const upperWall = baseModel.clone(true);
      upperWall.name = 'Upper_Wall';
      upperWall.position.set(0, 0, 0);
      upperWall.rotation.set(0, -Math.PI / 2, 0);
      customWallGroupRef.current.add(upperWall);
    }

    customWallGroupRef.current.position.set(posX, posY, posZ);
    customWallGroupRef.current.rotation.y = baseRotY;
    customWallGroupRef.current.scale.setScalar(scale);
    customWallGroupRef.current.visible = true;

    setCustomWallLoaded(true);
    playTactileSfx('success');
  }, [wallOffsetX, wallOffsetY, wallOffsetZ, wallRotationY, wallScale, showLeftWall, showUpperWall, playTactileSfx]);

  const mountFloorGLBRef = useRef(mountFloorGLB);
  useEffect(() => {
    mountFloorGLBRef.current = mountFloorGLB;
  }, [mountFloorGLB]);

  const mountWallGLBRef = useRef(mountWallGLB);
  useEffect(() => {
    mountWallGLBRef.current = mountWallGLB;
  }, [mountWallGLB]);

  // Mount Custom Door GLB (in center of left wall at 0°, rotated -90° for upper wall)
  const mountDoorGLB = useCallback((gltf: any, config?: Partial<StoredEnvironmentGLBConfig>) => {
    if (!sceneRef.current || !customDoorGroupRef.current) return;

    while (customDoorGroupRef.current.children.length > 0) {
      customDoorGroupRef.current.remove(customDoorGroupRef.current.children[0]);
    }

    const baseModel = gltf.scene;
    baseModel.name = 'UserCustomDoorBase';
    doorGltfSceneRef.current = baseModel;

    const aniso = Math.min(8, rendererRef.current?.capabilities.getMaxAnisotropy() || 4);
    prepareChunkModel(baseModel, { castShadow: true, receiveShadow: true, anisotropy: aniso });

    const posX = config?.offsetX ?? doorOffsetX;
    const posY = config?.offsetY ?? doorOffsetY;
    const posZ = config?.offsetZ ?? doorOffsetZ;
    const baseRotY = ((config?.rotationY ?? doorRotationY) * Math.PI) / 180;
    const scale = config?.scale ?? doorScale;
    const leftActive = config?.showLeftDoor !== undefined ? config.showLeftDoor : showLeftDoor;
    const upperActive = config?.showUpperDoor !== undefined ? config.showUpperDoor : showUpperDoor;

    // 1. Left_Door: positioned in the center of the left wall (rotation 0)
    if (leftActive) {
      const leftDoor = baseModel.clone(true);
      leftDoor.name = 'Left_Door';
      leftDoor.position.set(0, 0, 0);
      leftDoor.rotation.set(0, 0, 0);
      customDoorGroupRef.current.add(leftDoor);
    }

    // 2. Upper_Door: rotated -90° around floor center pivot to appear in the center of the upper wall
    if (upperActive) {
      const upperDoor = baseModel.clone(true);
      upperDoor.name = 'Upper_Door';
      upperDoor.position.set(0, 0, 0);
      upperDoor.rotation.set(0, -Math.PI / 2, 0);
      customDoorGroupRef.current.add(upperDoor);
    }

    customDoorGroupRef.current.position.set(posX, posY, posZ);
    customDoorGroupRef.current.rotation.y = baseRotY;
    customDoorGroupRef.current.scale.setScalar(scale);
    customDoorGroupRef.current.visible = true;

    setCustomDoorLoaded(true);
    playTactileSfx('success');
  }, [doorOffsetX, doorOffsetY, doorOffsetZ, doorRotationY, doorScale, showLeftDoor, showUpperDoor, playTactileSfx]);

  const mountDoorGLBRef = useRef(mountDoorGLB);
  useEffect(() => {
    mountDoorGLBRef.current = mountDoorGLB;
  }, [mountDoorGLB]);

  // =========================================================================
  // CHUNK LIBRARY & MULTI-PLACEMENT (Grid-Snapping Editor)
  // =========================================================================

  // Register an uploaded GLB file in project-wide Assets (available in all dungeons),
  // falling back to the dungeon-local chunkLibrary in standalone sandbox mode.
  const addChunkLibraryEntry = useCallback(async (type: ChunkType, fileName: string, fileSize: number, assetId: string): Promise<ChunkLibraryEntry> => {
    if (onUpdateAssetsRef.current) {
      const cleanName = fileName.replace(/\.(glb|gltf)$/i, '') || 'Dungeon-Teil';
      const newAsset: AssetItem = {
        id: assetId,
        name: cleanName,
        category: 'dungeon_3d',
        fileUrl: assetId,
        assetType: 'model',
        dungeonChunkType: type,
        fileSize,
        createdAt: Date.now(),
      };
      const nextAssets = [newAsset, ...assetsRef.current.filter(a => a.id !== assetId)];
      assetsRef.current = nextAssets;
      onUpdateAssetsRef.current(nextAssets);
      return {
        id: assetId,
        type,
        fileName,
        fileSize,
        assetId,
      };
    }

    const entry: ChunkLibraryEntry = {
      id: `chunk_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`,
      type,
      fileName,
      fileSize,
      assetId
    };
    const next = [...chunkLibraryRef.current, entry];
    chunkLibraryRef.current = next;
    setChunkLibrary(next);
    try {
      await setItem(CHUNK_LIBRARY_KEY, next);
    } catch (e) {
      console.warn('Could not save chunk library:', e);
    }
    return entry;
  }, []);

  // Remove a library entry (and every placed copy that used it)
  const removeChunkLibraryEntry = useCallback(async (id: string, isProjectAsset = false) => {
    if (isProjectAsset) {
      const projAsset = assetsRef.current.find(a => a.id === id);
      const label = projAsset?.name || id;
      if (!window.confirm(`Projektweites 3D-Asset "${label}" wirklich entfernen?\nEs wird aus dem Assets-Tab sowie allen platzierten Kopien in diesem Dungeon entfernt.`)) {
        return;
      }
    }

    const entry = findChunkEntry(id);
    // Exit placement mode if the removed file was being placed
    if (placementSceneRef.current?.libId === id) {
      placementSceneRef.current = null;
      placementRequestSeqRef.current += 1;
      setPlacementMode(null);
      hideGhostRef.current?.();
    }

    const matchPlacement = (p: PlacedChunkInstance) =>
      p.libraryId === id || (entry?.assetId && p.libraryId === entry.assetId);
    const matchPropPlacement = (p: PlacedPropInstance) =>
      p.libraryId === id || (entry?.assetId && p.libraryId === entry.assetId);

    const removed = placedChunksRef.current.filter(matchPlacement);
    // Free portal partners (doors OR portal zones) of removed linked doors
    let nextChunksForRemove = placedChunksRef.current;
    let nextZonesForRemove = placedZonesRef.current;
    let zonesChangedOnRemove = false;
    removed.forEach(p => {
      if (!p.portalId) return;
      const unlinked = unlinkPortalEndpoint(p.id, nextChunksForRemove, nextZonesForRemove);
      nextChunksForRemove = unlinked.placedChunks;
      if (unlinked.placedZones.some((z, i) => z.portalId !== nextZonesForRemove[i]?.portalId)) {
        zonesChangedOnRemove = true;
      }
      nextZonesForRemove = unlinked.placedZones;
    });
    const remaining = nextChunksForRemove.filter(p => !matchPlacement(p));
    placedChunksRef.current = remaining;
    setPlacedChunks(remaining);
    if (zonesChangedOnRemove) {
      placedZonesRef.current = nextZonesForRemove;
      setPlacedZones(nextZonesForRemove);
      setItem(ZONE_PLACEMENTS_KEY, nextZonesForRemove).catch(e => console.warn('Could not save zone placements:', e));
      refreshLinkHighlightsRef.current?.();
    }
    try {
      await setItem(CHUNK_PLACEMENTS_KEY, remaining);
    } catch (e) {
      console.warn('Could not save chunk placements:', e);
    }
    syncPlacedGroupRef.current?.(remaining);
    refreshWalkableTilesRef.current?.();

    // Also remove any freely placed buildings/props that referenced this library entry
    const remainingProps = placedPropsRef.current.filter(p => !matchPropPlacement(p));
    if (remainingProps.length !== placedPropsRef.current.length) {
      placedPropsRef.current = remainingProps;
      setPlacedProps(remainingProps);
      setSelectedPropId(prev => (prev && !remainingProps.some(p => p.id === prev) ? null : prev));
      try {
        await setItem(PROP_PLACEMENTS_KEY, remainingProps);
      } catch (e) {
        console.warn('Could not save prop placements:', e);
      }
      syncPropsGroupRef.current?.(remainingProps);
    }

    if (isProjectAsset && onUpdateAssetsRef.current) {
      const nextAssets = assetsRef.current.filter(a => a.id !== id);
      assetsRef.current = nextAssets;
      onUpdateAssetsRef.current(nextAssets);
    }

    const nextLib = chunkLibraryRef.current.filter(e => e.id !== id && (!entry?.assetId || e.assetId !== entry.assetId));
    if (nextLib.length !== chunkLibraryRef.current.length) {
      chunkLibraryRef.current = nextLib;
      setChunkLibrary(nextLib);
      try {
        await setItem(CHUNK_LIBRARY_KEY, nextLib);
      } catch (e) {
        console.warn('Could not save chunk library:', e);
      }
    }
    playTactileSfx('click');
    if (entry) console.info(`Chunk "${entry.fileName}" aus der Bibliothek entfernt.`);
  }, [findChunkEntry, playTactileSfx]);

  // Apply a new list of placed chunks (removals happen here)
  const updatePlacements = useCallback(async (list: PlacedChunkInstance[]) => {
    placedChunksRef.current = list;
    setPlacedChunks(list);
    try {
      await setItem(CHUNK_PLACEMENTS_KEY, list);
    } catch (e) {
      console.warn('Could not save chunk placements:', e);
    }
    syncPlacedGroupRef.current?.(list);
    refreshWalkableTilesRef.current?.();
  }, []);

  // Register an uploaded character GLB in the reusable NPC/enemy library
  const addNpcLibraryEntry = useCallback(async (kind: NpcKind, fileName: string, fileSize: number, assetId: string) => {
    const entry: NpcLibraryEntry = {
      id: makePlacementId('npc_lib'),
      kind,
      fileName,
      fileSize,
      assetId
    };
    const next = [...npcLibraryRef.current, entry];
    npcLibraryRef.current = next;
    setNpcLibrary(next);
    try {
      await setItem(NPC_LIBRARY_KEY, next);
    } catch (e) {
      console.warn('Could not save npc library:', e);
    }
    return entry;
  }, []);

  // Remove a character library entry (and every placed copy that used it)
  const removeNpcLibraryEntry = useCallback(async (id: string) => {
    const entry = npcLibraryRef.current.find(e => e.id === id);
    // Exit placement mode if the removed file was being placed
    if (placementSceneRef.current?.libId === id) {
      placementSceneRef.current = null;
      placementRequestSeqRef.current += 1;
      setPlacementMode(null);
      hideGhostRef.current?.();
    }
    const remaining = placedNpcsRef.current.filter(p => p.libraryId !== id);
    placedNpcsRef.current = remaining;
    setPlacedNpcs(remaining);
    try {
      await setItem(NPC_PLACEMENTS_KEY, remaining);
    } catch (e) {
      console.warn('Could not save npc placements:', e);
    }
    syncNpcGroupRef.current?.(remaining);

    const nextLib = npcLibraryRef.current.filter(e => e.id !== id);
    npcLibraryRef.current = nextLib;
    setNpcLibrary(nextLib);
    try {
      await setItem(NPC_LIBRARY_KEY, nextLib);
    } catch (e) {
      console.warn('Could not save npc library:', e);
    }
    playTactileSfx('click');
    if (entry) console.info(`Charakter "${entry.fileName}" aus der Bibliothek entfernt.`);
  }, [playTactileSfx]);

  // Remove a village NPC GLB entry (either project-wide 3D asset or legacy npcLibrary)
  const removeVillageNpcEntry = useCallback(async (id: string, isProjectAsset = false) => {
    if (!isProjectAsset) {
      await removeNpcLibraryEntry(id);
      return;
    }
    const projAsset = assetsRef.current.find(a => a.id === id);
    const label = projAsset?.name || id;
    if (!window.confirm(`Projektweites Dorf-NPC-Asset "${label}" wirklich entfernen?\nEs wird aus dem Assets-Tab sowie allen platzierten Kopien in diesem Dungeon entfernt.`)) {
      return;
    }
    if (placementSceneRef.current?.libId === id) {
      placementSceneRef.current = null;
      placementRequestSeqRef.current += 1;
      setPlacementMode(null);
      hideGhostRef.current?.();
    }
    const remaining = placedNpcsRef.current.filter(p => p.libraryId !== id && (!projAsset?.fileUrl || p.libraryId !== projAsset.fileUrl));
    placedNpcsRef.current = remaining;
    setPlacedNpcs(remaining);
    setSelectedNpcId(prev => (prev && !remaining.some(p => p.id === prev) ? null : prev));
    try {
      await setItem(NPC_PLACEMENTS_KEY, remaining);
    } catch (e) {
      console.warn('Could not save npc placements:', e);
    }
    syncNpcGroupRef.current?.(remaining);

    if (onUpdateAssetsRef.current) {
      const nextAssets = assetsRef.current.filter(a => a.id !== id);
      assetsRef.current = nextAssets;
      onUpdateAssetsRef.current(nextAssets);
    }
    playTactileSfx('click');
  }, [removeNpcLibraryEntry, playTactileSfx]);

  // Remove all placed invisible zones (and unlink any paired 3D doors)
  const clearAllZones = useCallback(async () => {
    if (placementSceneRef.current?.type === 'zone') {
      placementSceneRef.current = null;
      placementRequestSeqRef.current += 1;
      setPlacementMode(null);
      hideGhostRef.current?.();
    }
    let nextChunks = placedChunksRef.current;
    let chunksChanged = false;
    for (const z of placedZonesRef.current) {
      if (!z.portalId) continue;
      const unlinked = unlinkPortalEndpoint(z.id, nextChunks, placedZonesRef.current);
      if (unlinked.placedChunks.some((c, i) => c.portalId !== nextChunks[i]?.portalId)) {
        chunksChanged = true;
      }
      nextChunks = unlinked.placedChunks;
    }
    if (chunksChanged) {
      placedChunksRef.current = nextChunks;
      setPlacedChunks(nextChunks);
      setItem(CHUNK_PLACEMENTS_KEY, nextChunks).catch(e => console.warn('Could not save chunk placements:', e));
    }
    placedZonesRef.current = [];
    setPlacedZones([]);
    setSelectedZoneId(null);
    syncZonesGroupRef.current?.([]);
    refreshLinkHighlightsRef.current?.();
    try {
      await setItem(ZONE_PLACEMENTS_KEY, []);
    } catch (e) {
      console.warn('Could not clear zones:', e);
    }
    playTactileSfx('click');
  }, [playTactileSfx]);

  // Remove all placed 3D light sources in the active section
  const clearAllLights = useCallback(async () => {
    if (placementSceneRef.current?.type === 'light') {
      placementSceneRef.current = null;
      placementRequestSeqRef.current += 1;
      setPlacementMode(null);
      hideGhostRef.current?.();
    }
    const sec = activeSectionRef.current;
    const remaining = placedLightsRef.current.filter(l => (l.sectionId ?? 'root') !== sec);
    placedLightsRef.current = remaining;
    setPlacedLights(remaining);
    setSelectedLightId(null);
    syncLightsGroupRef.current?.(remaining);
    try {
      await setItem(LIGHT_PLACEMENTS_KEY, remaining);
    } catch (e) {
      console.warn('Could not clear lights:', e);
    }
    playTactileSfx('click');
  }, [playTactileSfx]);

  // Remove all placed copies of one type (chunks OR buildings/props)
  const clearPlacementsOfType = useCallback(async (type: ChunkType) => {
    // Exit placement mode if a copy of this type was being placed
    if (placementSceneRef.current?.type === type) {
      placementSceneRef.current = null;
      placementRequestSeqRef.current += 1;
      setPlacementMode(null);
      hideGhostRef.current?.();
    }
    if (isPropKind(type)) {
      const remainingProps = placedPropsRef.current.filter(p => p.kind !== type);
      placedPropsRef.current = remainingProps;
      setPlacedProps(remainingProps);
      setSelectedPropId(prev => (prev && !remainingProps.some(p => p.id === prev) ? null : prev));
      try {
        await setItem(PROP_PLACEMENTS_KEY, remainingProps);
      } catch (e) {
        console.warn('Could not save prop placements:', e);
      }
      syncPropsGroupRef.current?.(remainingProps);
      playTactileSfx('click');
      return;
    }
    // Free portal partners (doors OR portal zones) of removed linked doors
    let nextChunks = placedChunksRef.current;
    let nextZones = placedZonesRef.current;
    let zonesChanged = false;
    nextChunks
      .filter(p => p.type === type && p.portalId)
      .forEach(p => {
        const unlinked = unlinkPortalEndpoint(p.id, nextChunks, nextZones);
        nextChunks = unlinked.placedChunks;
        if (unlinked.placedZones.some((z, i) => z.portalId !== nextZones[i]?.portalId)) {
          zonesChanged = true;
        }
        nextZones = unlinked.placedZones;
      });
    const remaining = nextChunks.filter(p => p.type !== type);
    placedChunksRef.current = remaining;
    setPlacedChunks(remaining);
    if (zonesChanged) {
      placedZonesRef.current = nextZones;
      setPlacedZones(nextZones);
      setItem(ZONE_PLACEMENTS_KEY, nextZones).catch(e => console.warn('Could not save zone placements:', e));
      refreshLinkHighlightsRef.current?.();
    }
    try {
      await setItem(CHUNK_PLACEMENTS_KEY, remaining);
    } catch (e) {
      console.warn('Could not save chunk placements:', e);
    }
    syncPlacedGroupRef.current?.(remaining);
    refreshWalkableTilesRef.current?.();
    playTactileSfx('click');
  }, [playTactileSfx]);

  // Enter Placement Mode: parse the library GLB and show a snapping ghost
  // Works for chunk types (8m grid) and character kinds (sub-tile grid).
  // Phase 2: project characters pass their GLB ref via opts.assetRef and are
  // remembered in the scene via opts.characterId.
  const startPlacement = useCallback(async (type: PlacementType, entry: ChunkLibraryEntry | NpcLibraryEntry, opts?: { assetRef?: string; characterId?: string; enemyTemplateId?: string; initialRotationY?: number; initialScale?: number; initialOffsetY?: number }) => {
    setHoveredCoord(null);
    setSelectedNpcId(null);
    setSelectedPropId(null);
    setSelectedZoneId(null);
    setIsLoadingModel(true);
    const labelName = opts?.enemyTemplateId
      ? (enemiesRef.current.find(e => e.id === opts.enemyTemplateId)?.name ?? entry.fileName)
      : opts?.characterId
        ? (charactersRef.current.find(c => c.id === opts.characterId)?.name ?? entry.fileName)
        : entry.fileName;
    setLoadingMessage(type === 'npc' || type === 'enemy'
      ? `Platzierungsmodus: "${labelName}"...`
      : `Platzierungsmodus: "${entry.fileName}"...`);
    // Restore any in-flight move session before starting a new placement so
    // switching items mid-move never reuses the old chunk's type/libraryId
    restoreMoveRef.current?.();
    // Placing something leaves any chunk edit mode
    editModeRef.current = null;
    setEditMode(null);
    handleLinkModeChangedRef.current(false);
    const assetRef = opts?.assetRef ?? entry.assetId ?? entry.dataBase64;
    try {
      const requestToken = ++placementRequestSeqRef.current;
      let parsed = glbCacheRef.current ? await glbCacheRef.current.get(assetRef) : null;
      if (!parsed) {
        const buffer = await loadGlbArrayBuffer(assetRef);
        if (!buffer) {
          if (requestToken === placementRequestSeqRef.current) setIsLoadingModel(false);
          return;
        }
        parsed = await new Promise((resolve) => {
          createGLTFLoader().parse(
            buffer,
            '',
            (gltf) => resolve({ scene: gltf.scene, animations: gltf.animations || [] }),
            () => resolve(null)
          );
        });
      }
      if (requestToken !== placementRequestSeqRef.current || !parsed) {
        if (requestToken === placementRequestSeqRef.current) setIsLoadingModel(false);
        return;
      }
      const initRot = opts?.initialRotationY ?? 0;
      const initScale = opts?.initialScale ?? 1.0;
      const initOffsetY = opts?.initialOffsetY ?? 0.0;
      ghostRotationRef.current = initRot;
      ghostScaleRef.current = initScale;
      ghostOffsetYRef.current = initOffsetY;
      placementSceneRef.current = {
        type,
        libId: entry.id,
        gltfScene: parsed.scene,
        animations: parsed.animations || [],
        characterId: opts?.characterId,
        enemyTemplateId: opts?.enemyTemplateId,
      };
      setPlacementMode({
        type,
        libId: entry.id,
        fileName: labelName,
        rotationY: initRot,
        scale: (isPropKind(type) || isCharKind(type)) ? initScale : undefined,
      });
      setIsLoadingModel(false);
      applyGhostRef.current?.();
      playTactileSfx('success');
    } catch (err: any) {
      console.error('Placement file read error:', err);
      setIsLoadingModel(false);
    }
  }, [playTactileSfx]);

  // Enter Placement Mode for an invisible Portal Zone or Event Trigger Zone (no GLB needed)
  const startZonePlacement = useCallback((
    kind: DungeonZoneKind,
    opts?: {
      initialRotationY?: number;
      width?: number;
      depth?: number;
      height?: number;
      offsetY?: number;
      triggerMode?: DungeonZoneTriggerMode;
    }
  ) => {
    setHoveredCoord(null);
    setSelectedNpcId(null);
    setSelectedPropId(null);
    setSelectedZoneId(null);
    editModeRef.current = null;
    setEditMode(null);
    handleLinkModeChangedRef.current(false);

    const initRot = opts?.initialRotationY ?? 0;
    const width = opts?.width ?? (kind === 'portal' ? 2.4 : 3.2);
    const depth = opts?.depth ?? (kind === 'portal' ? 1.4 : 3.2);
    const height = opts?.height ?? 2.8;
    const offsetY = opts?.offsetY ?? 0;
    const triggerMode: DungeonZoneTriggerMode = opts?.triggerMode ?? (kind === 'portal' ? 'both' : 'walk_in');

    ghostRotationRef.current = initRot;
    ghostScaleRef.current = 1.0;
    ghostOffsetYRef.current = offsetY;

    const ghostVisual = buildZoneVisualGroup(
      { kind, width, depth, height, triggerMode },
      { isPlayMode: false }
    );
    const libId = kind === 'portal' ? 'zone_portal' : 'zone_event';
    const labelName = kind === 'portal' ? 'Portal-Zone' : 'Ereignis-Zone';

    placementRequestSeqRef.current += 1;
    placementSceneRef.current = {
      type: 'zone',
      libId,
      gltfScene: ghostVisual,
      zoneKind: kind,
      zoneWidth: width,
      zoneDepth: depth,
      zoneHeight: height,
      zoneTriggerMode: triggerMode,
    };
    setPlacementMode({
      type: 'zone',
      libId,
      fileName: labelName,
      rotationY: initRot,
    });
    applyGhostRef.current?.();
    playTactileSfx('success');
  }, [playTactileSfx]);

  // Enter Placement Mode for a freely placed 3D light source (lantern, torch, campfire, arcane, crystal)
  const startLightPlacement = useCallback((
    kind: DungeonLightKind,
    opts?: Partial<PlacedLightInstance>
  ) => {
    setHoveredCoord(null);
    setSelectedNpcId(null);
    setSelectedPropId(null);
    setSelectedZoneId(null);
    setSelectedLightId(null);
    editModeRef.current = null;
    setEditMode(null);
    handleLinkModeChangedRef.current(false);

    const preset = LIGHT_PRESETS[kind] ?? LIGHT_PRESETS.lantern;
    const config: Partial<PlacedLightInstance> = {
      kind: preset.kind,
      color: opts?.color ?? preset.color,
      intensity: opts?.intensity ?? preset.intensity,
      distance: opts?.distance ?? preset.distance,
      heightY: opts?.heightY ?? preset.heightY,
      flicker: opts?.flicker ?? preset.flicker,
      showGlow: opts?.showGlow ?? preset.showGlow,
    };

    ghostRotationRef.current = 0;
    ghostScaleRef.current = 1.0;
    ghostOffsetYRef.current = 0;

    const ghostVisual = buildLightVisualGroup(
      {
        kind: preset.kind,
        heightY: config.heightY ?? preset.heightY,
        color: config.color ?? preset.color,
        intensity: config.intensity ?? preset.intensity,
        showGlow: config.showGlow ?? preset.showGlow,
      },
      { isPlayMode: false, isGhost: true }
    );
    const libId = `light_${preset.kind}`;

    placementRequestSeqRef.current += 1;
    placementSceneRef.current = {
      type: 'light',
      libId,
      gltfScene: ghostVisual,
      lightKind: preset.kind,
      lightConfig: config,
    };
    setPlacementMode({
      type: 'light',
      libId,
      fileName: preset.label,
      rotationY: 0,
    });
    applyGhostRef.current?.();
    playTactileSfx('success');
  }, [playTactileSfx]);

  // Leave Placement Mode
  const cancelPlacement = useCallback(() => {
    if (!placementSceneRef.current) return;
    // An aborted move puts the carried chunk back on its original cell
    restoreMoveRef.current?.();
    placementSceneRef.current = null;
    placementRequestSeqRef.current += 1;
    setPlacementMode(null);
    hideGhostRef.current?.();
    playTactileSfx('hover');
  }, [playTactileSfx]);

  // Toggle a chunk edit mode (move / delete / link doors on placed chunks)
  const toggleEditMode = useCallback((mode: Exclude<ChunkEditMode, null>) => {
    if (editModeRef.current === mode) {
      editModeRef.current = null;
      setEditMode(null);
      handleLinkModeChangedRef.current(false);
    } else {
      // Entering an edit mode leaves any active placement session
      if (placementSceneRef.current) {
        restoreMoveRef.current?.();
        placementSceneRef.current = null;
        placementRequestSeqRef.current += 1;
        setPlacementMode(null);
        hideGhostRef.current?.();
      }
      editModeRef.current = mode;
      setEditMode(mode);
      handleLinkModeChangedRef.current(mode === 'link');
    }
    playTactileSfx('hover');
  }, [playTactileSfx]);

  // Create a new empty dungeon section and jump to it
  const createSection = useCallback(() => {
    const num = sectionsRef.current.length + 1;
    const newSection: SectionInfo = { id: `sec_${Date.now().toString(36)}`, name: `Abschnitt ${num}` };
    const merged = [...sectionsRef.current, newSection];
    sectionsRef.current = merged;
    setSections(merged);
    setItem(CHUNK_SECTIONS_KEY, merged).catch((e) => {
      console.warn('Could not save dungeon sections:', e);
    });
    focusSectionRef.current(newSection.id);
    playTactileSfx('click');
  }, [playTactileSfx]);

  // Switch the section the player/editor is looking at
  const selectSection = useCallback((id: string) => {
    if (id === activeSectionRef.current) return;
    focusSectionRef.current(id);
    playTactileSfx('click');
  }, [playTactileSfx]);

  // Update lighting & atmosphere for the currently active section (live 3D update + persist)
  const updateActiveSectionAtmosphere = useCallback((next: DungeonSectionAtmosphere) => {
    const secId = activeSectionRef.current;
    const updated = sectionsRef.current.map((s) =>
      s.id === secId ? { ...s, atmosphere: cloneAtmosphere(next) } : s
    );
    sectionsRef.current = updated;
    setSections(updated);
    applySectionAtmosphereRef.current(secId);
    setItem(CHUNK_SECTIONS_KEY, updated).catch((e) => {
      console.warn('Could not save section atmosphere:', e);
    });
  }, []);

  // Copy a lighting & atmosphere setup onto every section in this dungeon
  const applyAtmosphereToAllSections = useCallback((next: DungeonSectionAtmosphere) => {
    const updated = sectionsRef.current.map((s) => ({
      ...s,
      atmosphere: cloneAtmosphere(next),
    }));
    sectionsRef.current = updated;
    setSections(updated);
    applySectionAtmosphereRef.current(activeSectionRef.current);
    setItem(CHUNK_SECTIONS_KEY, updated).catch((e) => {
      console.warn('Could not save section atmosphere:', e);
    });
    playTactileSfx('success');
  }, [playTactileSfx]);

  // Load Character GLB File
  const processGLBFile = useCallback(async (file: File) => {
    setIsLoadingModel(true);
    setLoadingMessage(`Optimiere Charakter-Modell "${file.name}"...`);
    try {
      const { blob, buffer, report } = await optimizeGlbBlob(file, {
        role: 'character',
        maxTextureSize: charGlbHighRes ? 2048 : 1024,
        fileName: file.name
      });
      setLoadingMessage(`Lade Charakter-Modell "${file.name}"...`);

      const loader = createGLTFLoader();
      loader.parse(buffer, '', async (gltf) => {
        mountGLBModel(gltf, {
          fileName: file.name,
          fileSize: blob.size,
          scale: 1.0,
          useRawScale: useRawCharacterScale,
          offsetY: 0.0,
          rotationY: 0.0
        });

        setCustomModelName(file.name);
        setCustomModelSize(blob.size);
        setModelScale(1.0);
        setModelOffsetY(0.0);
        setModelRotationY(0);

        try {
          const assetId = `model3d_${crypto.randomUUID()}`;
          await saveAsset(assetId, blob, { kind: 'model', mime: 'model/gltf-binary' });
          const charConfig: DungeonBaseGLB = {
            fileName: file.name,
            fileSize: blob.size,
            assetId,
            scale: 1.0,
            useRawScale: useRawCharacterScale,
            offsetY: 0.0,
            rotationY: 0.0
          };
          await setItem(STORAGE_KEY_CHAR_GLB, charConfig);
          setBaseData('char', charConfig);
        } catch (storageErr) {
          console.warn("Could not save GLB to IndexedDB:", storageErr);
        }

        setGlbReport(report);
        setIsLoadingModel(false);
      }, (err) => {
        console.error("GLTF Loader parse error:", err);
        alert("Fehler beim Einlesen der .glb Datei. Bitte prüfe, ob die Datei intakt ist.");
        setIsLoadingModel(false);
      });
    } catch (err: any) {
      console.error("GLB file read error:", err);
      alert("Fehler beim Laden der Datei: " + err.message);
      setIsLoadingModel(false);
    }
  }, [mountGLBModel, useRawCharacterScale, charGlbHighRes]);

  // Load Floor Chunk GLB File (8m x 8m)
  // Upload a character GLB and register it in the NPC/enemy library
  // (no scene mounting: figures appear once they are placed in the dungeon)
  const processNpcGLBFile = useCallback(async (file: File, kind: NpcKind) => {
    const kindLabel = kind === 'enemy' ? 'Gegner' : 'Dorf-NPC';
    setIsLoadingModel(true);
    setLoadingMessage(`Optimiere ${kindLabel} "${file.name}"...`);
    try {
      const { blob, buffer, report } = await optimizeGlbBlob(file, {
        role: 'character',
        maxTextureSize: 1024,
        fileName: file.name
      });
      setLoadingMessage(`Lade ${kindLabel} "${file.name}"...`);

      createGLTFLoader().parse(buffer, '', async () => {
        const assetId = `model3d_${crypto.randomUUID()}`;
        await saveAsset(assetId, blob, { kind: 'model', mime: 'model/gltf-binary' });
        if (kind === 'npc' && onUpdateAssetsRef.current) {
          const created = await addChunkLibraryEntry('npc', file.name, blob.size, assetId);
          setGlbReport(report);
          setIsLoadingModel(false);
          playTactileSfx('success');
          void startPlacement('npc', created);
        } else {
          const created = await addNpcLibraryEntry(kind, file.name, blob.size, assetId);
          setGlbReport(report);
          setIsLoadingModel(false);
          playTactileSfx('success');
          if (created && kind === 'npc') {
            void startPlacement('npc', created);
          }
        }
      }, (err: any) => {
        console.error(`${kindLabel} GLTF parse error:`, err);
        alert(`Fehler beim Einlesen der Charakter-GLB: ${err?.message ?? err}`);
        setIsLoadingModel(false);
      });
    } catch (err: any) {
      console.error(`${kindLabel} file read error:`, err);
      alert('Fehler beim Laden der Datei: ' + err.message);
      setIsLoadingModel(false);
    }
  }, [addChunkLibraryEntry, addNpcLibraryEntry, startPlacement, playTactileSfx]);

  // Start a placement session for a PROJECT character as NPC or enemy
  // (uses the character's 3D GLB; figures stay bound to the character, so
  // updating the character's model in the editor updates the figure later)
  const startProjectNpcPlacement = useCallback(async (kind: NpcKind, char: Character) => {
    if (!char.model3dSrc) {
      alert(`Für "${char.name}" ist noch kein 3D-Modell im Charakter-Editor hinterlegt.`);
      return;
    }
    const pseudoEntry: NpcLibraryEntry = {
      id: `proj_${char.id}`,
      kind,
      fileName: `${char.name}.glb`,
      fileSize: 0,
      ...(char.model3dSrc.startsWith('data:')
        ? { dataBase64: char.model3dSrc }
        : { assetId: char.model3dSrc })
    };
    await startPlacement(kind, pseudoEntry, { assetRef: char.model3dSrc, characterId: char.id });
  }, [startPlacement]);

  const startEnemyTemplatePlacement = useCallback(async (tpl: EnemyTemplate) => {
    if (!tpl.model3dSrc) {
      alert(`Für "${tpl.name}" ist noch kein 3D-Modell im Gegner-Bestiarium hinterlegt. Lade dort ein GLB hoch oder weise einem gesetzten Gegner die Vorlage im Inspektor zu.`);
      return;
    }
    const pseudoEntry: NpcLibraryEntry = {
      id: `enemy_tpl_${tpl.id}`,
      kind: 'enemy',
      fileName: `${tpl.name}.glb`,
      fileSize: 0,
      ...(tpl.model3dSrc.startsWith('data:')
        ? { dataBase64: tpl.model3dSrc }
        : { assetId: tpl.model3dSrc })
    };
    await startPlacement('enemy', pseudoEntry, { assetRef: tpl.model3dSrc, enemyTemplateId: tpl.id });
  }, [startPlacement]);

  // Load Floor GLB File
  const processFloorGLBFile = useCallback(async (file: File) => {
    setIsLoadingModel(true);
    setLoadingMessage(`Optimiere Bodenplatte "${file.name}" (8x8m)...`);
    try {
      const { blob, buffer, report } = await optimizeGlbBlob(file, {
        role: 'chunk',
        maxTextureSize: 1024,
        fileName: file.name
      });
      setLoadingMessage(`Lade Bodenplatte "${file.name}" (8x8m)...`);

      const loader = createGLTFLoader();
      loader.parse(buffer, '', async (gltf) => {
        const assetId = `model3d_${crypto.randomUUID()}`;
        let createdEntry: ChunkLibraryEntry | null = null;
        const hasAnyFloor = customFloorLoadedRef.current || placedChunksRef.current.some(p => p.type === 'floor');

        try {
          await saveAsset(assetId, blob, { kind: 'model', mime: 'model/gltf-binary' });
          createdEntry = await addChunkLibraryEntry('floor', file.name, blob.size, assetId);
          if (!hasAnyFloor) {
            mountFloorGLB(gltf, {
              fileName: file.name,
              fileSize: blob.size,
              scale: 1.0,
              offsetX: 0.0,
              offsetY: 0.0,
              offsetZ: 0.0,
              rotationY: 0.0
            });
            setCustomFloorName(file.name);
            setCustomFloorSize(blob.size);
            setFloorScale(1.0);
            setFloorOffsetX(0.0);
            setFloorOffsetY(0.0);
            setFloorOffsetZ(0.0);
            setFloorRotationY(0);
            const floorConfig: DungeonBaseGLB = {
              fileName: file.name,
              fileSize: blob.size,
              assetId,
              scale: 1.0,
              offsetX: 0.0,
              offsetY: 0.0,
              offsetZ: 0.0,
              rotationY: 0.0
            };
            await setItem(STORAGE_KEY_FLOOR_GLB, floorConfig);
            setBaseData('floor', floorConfig);
          }
        } catch (storageErr) {
          console.warn("Could not save Floor GLB to IndexedDB:", storageErr);
        }

        setGlbReport(report);
        setIsLoadingModel(false);
        if (hasAnyFloor && createdEntry) {
          void startPlacement('floor', createdEntry);
        }
      }, (err) => {
        console.error("Floor GLTF parse error:", err);
        alert("Fehler beim Einlesen der Bodenplatten-GLB: " + err.message);
        setIsLoadingModel(false);
      });
    } catch (err: any) {
      console.error("Floor file read error:", err);
      alert("Fehler beim Laden der Datei: " + err.message);
      setIsLoadingModel(false);
    }
  }, [mountFloorGLB, addChunkLibraryEntry, startPlacement]);

  // Load Wall GLB File (8m length, 4m height)
  const processWallGLBFile = useCallback(async (file: File) => {
    setIsLoadingModel(true);
    setLoadingMessage(`Optimiere Wand "${file.name}" (8m)...`);
    try {
      const { blob, buffer, report } = await optimizeGlbBlob(file, {
        role: 'chunk',
        maxTextureSize: 1024,
        fileName: file.name
      });
      setLoadingMessage(`Lade Wand "${file.name}" (8m)...`);

      const loader = createGLTFLoader();
      loader.parse(buffer, '', async () => {
        const assetId = `model3d_${crypto.randomUUID()}`;
        let createdEntry: ChunkLibraryEntry | null = null;
        try {
          await saveAsset(assetId, blob, { kind: 'model', mime: 'model/gltf-binary' });
          createdEntry = await addChunkLibraryEntry('wall', file.name, blob.size, assetId);
        } catch (storageErr) {
          console.warn("Could not save Wall GLB to IndexedDB:", storageErr);
        }

        setGlbReport(report);
        setIsLoadingModel(false);
        if (createdEntry) {
          void startPlacement('wall', createdEntry);
        }
      }, (err) => {
        console.error("Wall GLTF parse error:", err);
        alert("Fehler beim Einlesen der Wand-GLB: " + err.message);
        setIsLoadingModel(false);
      });
    } catch (err: any) {
      console.error("Wall file read error:", err);
      alert("Fehler beim Laden der Datei: " + err.message);
      setIsLoadingModel(false);
    }
  }, [addChunkLibraryEntry, startPlacement]);

  // Load Door GLB File (center of left wall at 0°, center of upper wall at -90°)
  const processDoorGLBFile = useCallback(async (file: File) => {
    setIsLoadingModel(true);
    setLoadingMessage(`Optimiere Tür-Modell "${file.name}"...`);
    try {
      const { blob, buffer, report } = await optimizeGlbBlob(file, {
        role: 'chunk',
        maxTextureSize: 1024,
        fileName: file.name
      });
      setLoadingMessage(`Lade Tür-Modell "${file.name}"...`);

      const loader = createGLTFLoader();
      loader.parse(buffer, '', async () => {
        const assetId = `model3d_${crypto.randomUUID()}`;
        let createdEntry: ChunkLibraryEntry | null = null;
        try {
          await saveAsset(assetId, blob, { kind: 'model', mime: 'model/gltf-binary' });
          createdEntry = await addChunkLibraryEntry('door', file.name, blob.size, assetId);
        } catch (storageErr) {
          console.warn("Could not save Door GLB to IndexedDB:", storageErr);
        }

        setGlbReport(report);
        setIsLoadingModel(false);
        if (createdEntry) {
          void startPlacement('door', createdEntry);
        }
      }, (err) => {
        console.error("Door GLTF parse error:", err);
        alert("Fehler beim Einlesen der Tür-GLB: " + err.message);
        setIsLoadingModel(false);
      });
    } catch (err: any) {
      console.error("Door file read error:", err);
      alert("Fehler beim Laden der Datei: " + err.message);
      setIsLoadingModel(false);
    }
  }, [addChunkLibraryEntry, startPlacement]);

  // Load Building / Other 3D Asset GLB File (freely placeable on any floor tile)
  const processPropGLBFile = useCallback(async (file: File, kind: DungeonPropKind) => {
    const label = kind === 'building' ? 'Gebäude' : '3D-Asset';
    setIsLoadingModel(true);
    setLoadingMessage(`Optimiere ${label} "${file.name}"...`);
    try {
      const { blob, buffer, report } = await optimizeGlbBlob(file, {
        role: 'chunk',
        maxTextureSize: 1024,
        fileName: file.name
      });
      setLoadingMessage(`Lade ${label} "${file.name}"...`);

      const loader = createGLTFLoader();
      loader.parse(buffer, '', async () => {
        const assetId = `model3d_${crypto.randomUUID()}`;
        let createdEntry: ChunkLibraryEntry | null = null;
        try {
          await saveAsset(assetId, blob, { kind: 'model', mime: 'model/gltf-binary' });
          createdEntry = await addChunkLibraryEntry(kind, file.name, blob.size, assetId);
        } catch (storageErr) {
          console.warn(`Could not save ${label} GLB to IndexedDB:`, storageErr);
        }

        setGlbReport(report);
        setIsLoadingModel(false);
        if (createdEntry) {
          void startPlacement(kind, createdEntry);
        }
      }, (err) => {
        console.error(`${label} GLTF parse error:`, err);
        alert(`Fehler beim Einlesen der ${label}-GLB: ` + err.message);
        setIsLoadingModel(false);
      });
    } catch (err: any) {
      console.error(`${label} file read error:`, err);
      alert("Fehler beim Laden der Datei: " + err.message);
      setIsLoadingModel(false);
    }
  }, [addChunkLibraryEntry, startPlacement]);

  // Load a character's 3D model from the project
  const loadCharacterFromProject = useCallback(async (char: Character) => {
    if (!char.model3dSrc) {
      alert(`Für "${char.name}" ist noch kein 3D-Modell im Charakter-Editor hinterlegt. Du kannst direkt eine .glb Datei hochladen.`);
      return;
    }
    setIsLoadingModel(true);
    setLoadingMessage(`Lade 3D-Modell für ${char.name}...`);
    try {
      const buffer = await loadGlbArrayBuffer(char.model3dSrc);
      if (!buffer) {
        alert("3D-Modell im Speicher nicht gefunden.");
        setIsLoadingModel(false);
        return;
      }
      const loader = createGLTFLoader();
      loader.parse(buffer, '', async (gltf) => {
        const nextScale = char.model3dScale ?? 1.0;
        const nextOffsetY = char.model3dOffsetY ?? 0.0;
        const nextRotY = char.model3dRotationY ?? 0.0;
        mountGLBModel(gltf, {
          fileName: `${char.name}.glb`,
          scale: nextScale,
          useRawScale: false,
          offsetY: nextOffsetY,
          rotationY: nextRotY,
          idleClipName: char.model3dClips?.idle,
          runClipName: char.model3dClips?.run,
        });
        setCustomModelName(`${char.name}.glb`);
        setCustomModelSize(0);
        setUseRawCharacterScale(false);
        setModelScale(nextScale);
        setModelOffsetY(nextOffsetY);
        setModelRotationY(nextRotY);
        const charConfig: DungeonBaseGLB = {
          fileName: `${char.name}.glb`,
          characterId: char.id,
          ...(char.model3dSrc!.startsWith('data:')
            ? { dataBase64: char.model3dSrc! }
            : { assetId: char.model3dSrc! }),
          scale: nextScale,
          useRawScale: false,
          offsetY: nextOffsetY,
          rotationY: nextRotY,
          idleClipName: char.model3dClips?.idle,
          runClipName: char.model3dClips?.run,
          model3dClips: char.model3dClips,
          model3dImpactTimes: char.model3dImpactTimes,
          model3dAbilityAnims: char.model3dAbilityAnims,
          model3dAnimSpeed: char.model3dAnimSpeed,
        };
        try {
          await setItem(STORAGE_KEY_CHAR_GLB, charConfig);
        } catch (storageErr) {
          console.warn("Could not save project character GLB to IndexedDB:", storageErr);
        }
        setBaseData('char', charConfig);
        if (restoredInitRef.current) flushProjectSave();
        setIsLoadingModel(false);
      }, (err) => {
        console.error("Failed to parse character GLB:", err);
        setIsLoadingModel(false);
      });
    } catch (err: any) {
      console.error("Failed to load character GLB:", err);
      setIsLoadingModel(false);
    }
  }, [mountGLBModel, useRawCharacterScale, setItem, setBaseData, flushProjectSave]);

  // Remove active test character without spawning any dummy fallback
  const clearActiveCharacter = useCallback(async () => {
    try {
      await setItem(STORAGE_KEY_CHAR_GLB, null);
    } catch (e) {
      console.warn("IDB clear error", e);
    }

    if (characterRootRef.current && sceneRef.current) {
      sceneRef.current.remove(characterRootRef.current);
    }
    characterRootRef.current = null;

    animationMixerRef.current = null;
    gltfClipsMapRef.current.clear();
    activeActionRef.current = null;
    customModelInnerRef.current = null;
    moveQueueRef.current = [];
    targetWorldPosRef.current = null;
    pendingPortalTileRef.current = null;

    setAnimState('IDLE');
    setCustomModelLoaded(false);
    setCustomModelName('');
    setCustomModelSize(0);
    setBaseData('char', null);
    if (restoredInitRef.current) flushProjectSave();
    setAvailableClips([]);
    setSelectedIdleClip('');
    setSelectedRunClip('');
    selectedIdleClipRef.current = '';
    selectedRunClipRef.current = '';
    setModelScale(1.0);
    setModelOffsetY(0.0);
    setModelRotationY(0);
  }, [setItem, setBaseData, flushProjectSave]);

  // Revert Floor: remove base chunk (prefab floor no longer exists)
  const handleResetFloor = useCallback(async () => {
    try {
      await setItem(STORAGE_KEY_FLOOR_GLB, null);
    } catch (e) {
      console.warn("IDB clear error", e);
    }
    if (customFloorGroupRef.current) {
      while (customFloorGroupRef.current.children.length > 0) {
        customFloorGroupRef.current.remove(customFloorGroupRef.current.children[0]);
      }
      customFloorGroupRef.current.visible = false;
    }
    floorGltfSceneRef.current = null;
    setCustomFloorLoaded(false);
    setBaseData('floor', null);
    refreshWalkableTilesRef.current?.({ baseFloor: false });
    setCustomFloorName('');
    setCustomFloorSize(0);
    setFloorScale(1.0);
    setFloorOffsetX(0.0);
    setFloorOffsetY(0.0);
    setFloorOffsetZ(0.0);
    setFloorRotationY(0);
    playTactileSfx('click');
  }, [playTactileSfx]);

  // Revert Wall: remove base wall chunk
  const handleResetWall = useCallback(async () => {
    try {
      await setItem(STORAGE_KEY_WALL_GLB, null);
    } catch (e) {
      console.warn("IDB clear error", e);
    }
    if (customWallGroupRef.current) {
      while (customWallGroupRef.current.children.length > 0) {
        customWallGroupRef.current.remove(customWallGroupRef.current.children[0]);
      }
      customWallGroupRef.current.visible = false;
    }
    wallGltfSceneRef.current = null;
    setCustomWallLoaded(false);
    setBaseData('wall', null);
    setCustomWallName('');
    setCustomWallSize(0);
    setWallScale(1.0);
    setWallOffsetX(0.0);
    setWallOffsetY(0.0);
    setWallOffsetZ(0.0);
    setWallRotationY(0);
    setShowLeftWall(true);
    setShowUpperWall(true);
    playTactileSfx('click');
  }, [playTactileSfx]);

  // Toggle individual walls (Left_Wall and Upper_Wall)
  const toggleLeftWall = useCallback(() => {
    setShowLeftWall(prev => {
      const next = !prev;
      getItem<StoredEnvironmentGLBConfig>(STORAGE_KEY_WALL_GLB).then(stored => {
        if (stored) setItem(STORAGE_KEY_WALL_GLB, { ...stored, showLeftWall: next });
      }).catch(err => console.warn(err));
      setBaseDataState(prevBase => ({
        ...prevBase,
        wall: prevBase.wall ? { ...prevBase.wall, showLeftWall: next } : null
      }));
      return next;
    });
    playTactileSfx('click');
  }, [playTactileSfx]);

  const toggleUpperWall = useCallback(() => {
    setShowUpperWall(prev => {
      const next = !prev;
      getItem<StoredEnvironmentGLBConfig>(STORAGE_KEY_WALL_GLB).then(stored => {
        if (stored) setItem(STORAGE_KEY_WALL_GLB, { ...stored, showUpperWall: next });
      }).catch(err => console.warn(err));
      setBaseDataState(prevBase => ({
        ...prevBase,
        wall: prevBase.wall ? { ...prevBase.wall, showUpperWall: next } : null
      }));
      return next;
    });
    playTactileSfx('click');
  }, [playTactileSfx]);

  // Remove Door GLB
  const handleResetDoor = useCallback(async () => {
    try {
      await setItem(STORAGE_KEY_DOOR_GLB, null);
    } catch (e) {
      console.warn("IDB clear door error", e);
    }
    if (customDoorGroupRef.current) {
      while (customDoorGroupRef.current.children.length > 0) {
        customDoorGroupRef.current.remove(customDoorGroupRef.current.children[0]);
      }
      customDoorGroupRef.current.visible = false;
    }
    doorGltfSceneRef.current = null;
    setCustomDoorLoaded(false);
    setBaseData('door', null);
    setCustomDoorName('');
    setCustomDoorSize(0);
    setDoorScale(1.0);
    setDoorOffsetX(0.0);
    setDoorOffsetY(0.0);
    setDoorOffsetZ(0.0);
    setDoorRotationY(0);
    setShowLeftDoor(true);
    setShowUpperDoor(false);
    playTactileSfx('click');
  }, [playTactileSfx]);

  // Toggle individual doors (Left_Door and Upper_Door)
  const toggleLeftDoor = useCallback(() => {
    setShowLeftDoor(prev => {
      const next = !prev;
      getItem<StoredEnvironmentGLBConfig>(STORAGE_KEY_DOOR_GLB).then(stored => {
        if (stored) setItem(STORAGE_KEY_DOOR_GLB, { ...stored, showLeftDoor: next });
      }).catch(err => console.warn(err));
      setBaseDataState(prevBase => ({
        ...prevBase,
        door: prevBase.door ? { ...prevBase.door, showLeftDoor: next } : null
      }));
      return next;
    });
    playTactileSfx('click');
  }, [playTactileSfx]);

  const toggleUpperDoor = useCallback(() => {
    setShowUpperDoor(prev => {
      const next = !prev;
      getItem<StoredEnvironmentGLBConfig>(STORAGE_KEY_DOOR_GLB).then(stored => {
        if (stored) setItem(STORAGE_KEY_DOOR_GLB, { ...stored, showUpperDoor: next });
      }).catch(err => console.warn(err));
      setBaseDataState(prevBase => ({
        ...prevBase,
        door: prevBase.door ? { ...prevBase.door, showUpperDoor: next } : null
      }));
      return next;
    });
    playTactileSfx('click');
  }, [playTactileSfx]);

  // Apply real-time Model Adjustments (Scale, Offset Y, Rotation Y)
  useEffect(() => {
    if (!customModelInnerRef.current) return;
    const baseScale = useRawCharacterScale ? 1.0 : (1.85 / (characterNaturalHeightRef.current || 1.85));
    customModelInnerRef.current.scale.setScalar(baseScale * modelScale);
    customModelInnerRef.current.position.y = modelOffsetY;
    customModelInnerRef.current.rotation.y = (modelRotationY * Math.PI) / 180;
  }, [modelScale, modelOffsetY, modelRotationY, useRawCharacterScale]);

  // Synchronize Floor transform in real time
  useEffect(() => {
    if (!customFloorGroupRef.current) return;
    customFloorGroupRef.current.position.set(floorOffsetX, floorOffsetY, floorOffsetZ);
    customFloorGroupRef.current.rotation.y = (floorRotationY * Math.PI) / 180;
    customFloorGroupRef.current.scale.setScalar(floorScale);
  }, [floorOffsetX, floorOffsetY, floorOffsetZ, floorRotationY, floorScale]);

  // Synchronize Wall transform in real time
  useEffect(() => {
    if (!customWallGroupRef.current) return;
    customWallGroupRef.current.position.set(wallOffsetX, wallOffsetY, wallOffsetZ);
    customWallGroupRef.current.rotation.y = (wallRotationY * Math.PI) / 180;
    customWallGroupRef.current.scale.setScalar(wallScale);
  }, [wallOffsetX, wallOffsetY, wallOffsetZ, wallRotationY, wallScale]);

  // Re-build wall instances if showLeftWall or showUpperWall changes
  useEffect(() => {
    if (!wallGltfSceneRef.current || !customWallLoaded) return;
    mountWallGLBRef.current({ scene: wallGltfSceneRef.current });
  }, [showLeftWall, showUpperWall, customWallLoaded]);

  // Synchronize Door transform in real time
  useEffect(() => {
    if (!customDoorGroupRef.current) return;
    customDoorGroupRef.current.position.set(doorOffsetX, doorOffsetY, doorOffsetZ);
    customDoorGroupRef.current.rotation.y = (doorRotationY * Math.PI) / 180;
    customDoorGroupRef.current.scale.setScalar(doorScale);
  }, [doorOffsetX, doorOffsetY, doorOffsetZ, doorRotationY, doorScale]);

  // Re-build door instances if showLeftDoor or showUpperDoor changes
  useEffect(() => {
    if (!doorGltfSceneRef.current || !customDoorLoaded) return;
    mountDoorGLBRef.current({ scene: doorGltfSceneRef.current });
  }, [showLeftDoor, showUpperDoor, customDoorLoaded]);

  // Dynamic Tile Position Helper: sub-tile indices on the chunk grid (one chunk = 3x3 tiles of 8/3m)
  const getTileWorldPos = useCallback((col: number, row: number) => {
    const sY = customFloorLoadedRef.current ? (0.25 + floorOffsetYRef.current) : 0.05;
    return new THREE.Vector3(col * BLENDER_TILE_SIZE, sY, row * BLENDER_TILE_SIZE);
  }, []);

  const getTileWorldPosRef = useRef(getTileWorldPos);
  useEffect(() => {
    getTileWorldPosRef.current = getTileWorldPos;
  }, [getTileWorldPos]);

  // Synchronize clickable floor tiles (dynamic set across all floor chunks)
  useEffect(() => {
    const tSize = BLENDER_TILE_SIZE;
    const sY = customFloorLoaded ? (0.25 + floorOffsetY) : 0.05;

    tileMeshesRef.current.forEach((tMesh) => {
      tMesh.position.set(tMesh.userData.col * tSize, sY + 0.015, tMesh.userData.row * tSize);
    });

    // If standing still, update character Y position so it rests flush on the floor surface
    if (characterRootRef.current && targetWorldPosRef.current === null) {
      const pos = getTileWorldPos(currentTileRef.current.col, currentTileRef.current.row);
      characterPosRef.current.set(pos.x, sY, pos.z);
      characterRootRef.current.position.set(pos.x, sY, pos.z);
    }
  }, [customFloorLoaded, floorOffsetY, getTileWorldPos]);

  // Compute direction angle (in radians) between 2 tiles
  const getCardinalAngle = (from: TileCoord, to: TileCoord): { angle: number; dir: Direction } => {
    const dCol = to.col - from.col;
    const dRow = to.row - from.row;

    if (dRow < 0) {
      return { angle: Math.PI, dir: 'NORTH' };
    } else if (dRow > 0) {
      return { angle: 0, dir: 'SOUTH' };
    } else if (dCol > 0) {
      return { angle: Math.PI / 2, dir: 'EAST' };
    } else {
      return { angle: -Math.PI / 2, dir: 'WEST' };
    }
  };

  // Plan path with wall-aware weighted A* across all walkable dungeon tiles
  const planPath = (start: TileCoord, end: TileCoord, initialDir?: { dx: number; dz: number } | null): TileCoord[] => {
    refreshBlockedEdges();
    const walkable = walkableKeysRef.current;
    const sec = activeSectionRef.current;
    const occupied = getSolidBlockedTiles(sec);
    return findDungeonPath(start, end, walkable, blockedEdgesRef.current, {
      occupied,
      initialDir: initialDir ?? null,
    });
  };

  // Handle Tile Click: wall-aware A* path over the dungeon, seamless mid-walk rerouting & immediate party sync
  const handleTileClick = useCallback((targetCol: number, targetRow: number) => {
    if (!characterRootRef.current) return;
    // Any new tile walk drops a pending door traversal
    pendingPortalTileRef.current = null;
    const current = currentTileRef.current;
    const isInFlight = !!targetWorldPosRef.current && moveQueueRef.current.length > 0;
    const inFlightStep = isInFlight ? moveQueueRef.current[0] : null;

    const targetKey = `${targetCol},${targetRow}`;
    const propBlocked = getPropBlockedTiles();
    if (!walkableKeysRef.current.has(targetKey) || propBlocked.has(targetKey)) {
      playTactileSfx('hover');
      return;
    }

    // Clicking directly on a village NPC or story character walks to the nearest free adjacent tile
    // (or faces them in place if already standing right next to them) instead of clipping into them.
    const figureBlocked = getFigureBlockedTiles();
    if (figureBlocked.has(targetKey)) {
      refreshBlockedEdges();
      const solidBlocked = new Set<string>(propBlocked);
      for (const k of figureBlocked) solidBlocked.add(k);
      const origin = inFlightStep ?? current;
      const initialDir = inFlightStep
        ? { dx: inFlightStep.col - current.col, dz: inFlightStep.row - current.row }
        : null;
      const approach = findApproachPathToTile(
        origin,
        { col: targetCol, row: targetRow },
        walkableKeysRef.current,
        blockedEdgesRef.current,
        solidBlocked,
        { initialDir }
      );
      if (!approach) {
        playTactileSfx('hover');
        return;
      }
      if (approach.alreadyAdjacent) {
        if (inFlightStep) {
          moveQueueRef.current = [inFlightStep];
        } else {
          const { angle, dir } = getCardinalAngle(current, { col: targetCol, row: targetRow });
          targetFacingAngleRef.current = angle;
          currentFacingAngleRef.current = angle;
          if (characterRootRef.current) {
            characterRootRef.current.rotation.y = angle;
          }
          setFacingDir(dir);
        }
        return;
      }
      if (inFlightStep) {
        moveQueueRef.current = [inFlightStep, ...approach.path];
        return;
      }
      const waypoints = approach.path;
      moveQueueRef.current = waypoints;
      const firstStep = waypoints[0];
      const { angle, dir } = getCardinalAngle(current, firstStep);
      targetFacingAngleRef.current = angle;
      currentFacingAngleRef.current = angle;
      if (characterRootRef.current) {
        characterRootRef.current.rotation.y = angle;
      }
      setFacingDir(dir);
      setAnimState('RUN');
      updateMovementAnimation(true);
      targetWorldPosRef.current = getTileWorldPos(firstStep.col, firstStep.row);
      partyRef.current?.onLeaderDepart(current, firstStep);
      return;
    }

    // If the leader is already mid-step toward `inFlightStep`, continue smoothly from
    // `inFlightStep` instead of snapping/jerking backward to `current`.
    if (inFlightStep) {
      if (inFlightStep.col === targetCol && inFlightStep.row === targetRow) {
        moveQueueRef.current = [inFlightStep];
        return;
      }
      const dir = { dx: inFlightStep.col - current.col, dz: inFlightStep.row - current.row };
      const continuation = planPath(inFlightStep, { col: targetCol, row: targetRow }, dir);
      if (continuation.length === 0) {
        playTactileSfx('hover');
        return;
      }
      moveQueueRef.current = [inFlightStep, ...continuation];
      return;
    }

    if (current.col === targetCol && current.row === targetRow) {
      return;
    }

    const waypoints = planPath(current, { col: targetCol, row: targetRow });
    if (waypoints.length === 0) {
      playTactileSfx('hover');
      return;
    }

    moveQueueRef.current = waypoints;
    const firstStep = waypoints[0];
    const { angle, dir } = getCardinalAngle(current, firstStep);

    targetFacingAngleRef.current = angle;
    currentFacingAngleRef.current = angle;
    if (characterRootRef.current) {
      characterRootRef.current.rotation.y = angle;
    }

    setFacingDir(dir);
    setAnimState('RUN');
    updateMovementAnimation(true);

    targetWorldPosRef.current = getTileWorldPos(firstStep.col, firstStep.row);
    // Start all party followers in the exact same frame as the leader
    partyRef.current?.onLeaderDepart(current, firstStep);
  }, [playTactileSfx, updateMovementAnimation, getTileWorldPos, getPropBlockedTiles, getFigureBlockedTiles]);

  // -----------------------------------------------------------------------
  // Dungeon sections: click-to-walk on a door then section change on arrival
  // -----------------------------------------------------------------------

  // Walk to a door with the mouse. Returns true when a path was found; on
  // arrival the paired section is entered (movement engine calls doorArrivalRef)
  const beginDoorWalk = useCallback((door: PlacedChunkInstance): boolean => {
    if (!characterRootRef.current && !playModeRef.current) {
      pendingPortalTileRef.current = null;
      playTactileSfx('click');
      doorArrivalRef.current(door.id);
      return true;
    }
    const tile = doorApproachTile(door);
    const cur = currentTileRef.current;
    const isMoving = !!targetWorldPosRef.current && moveQueueRef.current.length > 0;
    if (!isMoving && cur.col === tile.col && cur.row === tile.row) {
      pendingPortalTileRef.current = null;
      playTactileSfx('click');
      doorArrivalRef.current(door.id);
      return true;
    }
    handleTileClickRef.current(tile.col, tile.row);
    const last = moveQueueRef.current[moveQueueRef.current.length - 1];
    if (!last || last.col !== tile.col || last.row !== tile.row) {
      // No path found (e.g. missing floor or blocked by wall) — the walk was not possible
      pendingPortalTileRef.current = null;
      return false;
    }
    pendingPortalTileRef.current = { col: tile.col, row: tile.row, doorId: door.id };
    playTactileSfx('click');
    return true;
  }, [playTactileSfx]);
  useEffect(() => {
    beginDoorWalkRef.current = beginDoorWalk;
  }, [beginDoorWalk]);

  // Walk to an invisible portal OR interactive event zone with the mouse. On arrival, traverse/trigger it.
  const beginZoneWalk = useCallback((zone: PlacedZoneInstance): boolean => {
    if (zone.kind !== 'portal' && zone.kind !== 'event') return false;
    if (zone.kind === 'event' && !playModeRef.current) return false;
    if (!characterRootRef.current && !playModeRef.current) {
      pendingPortalTileRef.current = null;
      playTactileSfx('click');
      doorArrivalRef.current(zone.id);
      return true;
    }
    const cur = currentTileRef.current;
    const px = cur.col * BLENDER_TILE_SIZE;
    const pz = cur.row * BLENDER_TILE_SIZE;
    const isMoving = !!targetWorldPosRef.current && moveQueueRef.current.length > 0;
    const distMeters = getZoneSurfaceDistanceMeters(px, pz, zone);
    if (!isMoving && distMeters <= BLENDER_TILE_SIZE * 1.15) {
      pendingPortalTileRef.current = null;
      playTactileSfx('click');
      doorArrivalRef.current(zone.id);
      return true;
    }
    const solidBlocked = getSolidBlockedTiles();
    const effectiveWalkable = new Set<string>();
    for (const k of walkableKeysRef.current) {
      if (!solidBlocked.has(k)) effectiveWalkable.add(k);
    }
    const tile = getZoneApproachTile(zone, effectiveWalkable.size > 0 ? effectiveWalkable : walkableKeysRef.current, cur, BLENDER_TILE_SIZE);
    if (!tile) return false;
    if (!isMoving && cur.col === tile.col && cur.row === tile.row) {
      pendingPortalTileRef.current = null;
      playTactileSfx('click');
      doorArrivalRef.current(zone.id);
      return true;
    }
    handleTileClickRef.current(tile.col, tile.row);
    const last = moveQueueRef.current[moveQueueRef.current.length - 1];
    if (!last || last.col !== tile.col || last.row !== tile.row) {
      pendingPortalTileRef.current = null;
      return false;
    }
    pendingPortalTileRef.current = { col: tile.col, row: tile.row, doorId: zone.id };
    playTactileSfx('click');
    return true;
  }, [playTactileSfx, getSolidBlockedTiles]);
  useEffect(() => {
    beginZoneWalkRef.current = beginZoneWalk;
  }, [beginZoneWalk]);

  // Spawn into the section the paired door OR portal zone leads to (or trigger an interactive event zone)
  const transitionThroughDoor = useCallback((sourceId: string) => {
    const eventZone = placedZonesRef.current.find(z => z.id === sourceId && z.kind === 'event');
    if (eventZone) {
      triggerEventZoneRef.current(eventZone);
      updateInteractableRef.current();
      return;
    }
    const endpoint = findPortalEndpoint(sourceId, placedChunksRef.current, placedZonesRef.current);
    if (!endpoint) return;
    const sourceObj = endpoint.kind === 'door' ? endpoint.door : endpoint.zone;
    const partner = findPortalPartner(sourceObj, placedChunksRef.current, placedZonesRef.current);
    if (!partner) {
      // Unlinked door / portal zone: just stop in front of it
      playTactileSfx('hover');
      showPortalHint(
        endpoint.kind === 'zone'
          ? 'Diese Portal-Zone ist noch nicht verbunden. Verbinde sie über „Türen verbinden“ mit einer Partner-Zone oder 3D-Tür.'
          : 'Diese Tür führt nirgendwohin. Verbinde sie über „Türen verbinden“ mit einer Partner-Tür oder Portal-Zone.'
      );
      return;
    }
    const targetSectionId = (partner.kind === 'door' ? partner.door.sectionId : partner.zone.sectionId) ?? 'root';
    focusSectionRef.current(targetSectionId, partner);
    playTactileSfx('success');
  }, [playTactileSfx, showPortalHint]);
  useEffect(() => {
    doorArrivalRef.current = transitionThroughDoor;
  }, [transitionThroughDoor]);

  // Reset character to [0,0] Center Tile
  const resetToCenter = useCallback(() => {
    moveQueueRef.current = [];
    currentTileRef.current = { col: 0, row: 0 };
    targetWorldPosRef.current = null;
    const centerPos = getTileWorldPos(0, 0);
    characterPosRef.current.copy(centerPos);
    targetFacingAngleRef.current = 0;
    currentFacingAngleRef.current = 0;

    if (characterRootRef.current) {
      characterRootRef.current.position.copy(centerPos);
      characterRootRef.current.rotation.y = 0;
    }

    setCharacterCoord({ col: 0, row: 0 });
    setFacingDir('SOUTH');
    setAnimState('IDLE');
    updateMovementAnimation(false);
    playTactileSfx('click');
  }, [playTactileSfx, updateMovementAnimation, getTileWorldPos]);

  const handleTileClickRef = useRef(handleTileClick);
  useEffect(() => {
    handleTileClickRef.current = handleTileClick;
  }, [handleTileClick]);

  const mountGLBModelRef = useRef(mountGLBModel);
  useEffect(() => {
    mountGLBModelRef.current = mountGLBModel;
  }, [mountGLBModel]);

  const updateCharacterPoseRef = useRef(updateCharacterPose);
  useEffect(() => {
    updateCharacterPoseRef.current = updateCharacterPose;
  }, [updateCharacterPose]);

  // =========================================================================
  // INITIAL MOUNT & THREE.JS SETUP
  // =========================================================================
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;
    let disposed = false;

    // 1. Scene
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x18181b);
    sceneRef.current = scene;

    // 2. Camera: Fixed Isometric Orthographic Camera at 45° tilt (mouse wheel zooms)
    let frustumSize = 11.2;
    const aspect = container.clientWidth / container.clientHeight;
    const camera = new THREE.OrthographicCamera(
      (-frustumSize * aspect) / 2,
      (frustumSize * aspect) / 2,
      frustumSize / 2,
      -frustumSize / 2,
      0.1,
      1000
    );

    const camDist = 24;
    camera.position.set(-camDist, camDist * 1.15, camDist);
    // Shared look-at target (component ref: section teleports can recenter it)
    const camTarget = camTargetRef.current ?? new THREE.Vector3(0, 0.45, 0);
    camTargetRef.current = camTarget;
    camTarget.set(0, 0.45, 0);
    camera.lookAt(camTarget);
    cameraRef.current = camera;

    // 3. Renderer (ACES Filmic Tone Mapping + Soft Real-Time Shadows)
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.14;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    // 4. PBR Environment (IBL) & Per-Section Dynamic Lighting / Atmosphere
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnvironment = new RoomEnvironment();
    const envRenderTarget = pmremGenerator.fromScene(roomEnvironment, 0.04);
    scene.environment = envRenderTarget.texture;
    roomEnvironment.dispose();
    pmremGenerator.dispose();

    const hemiLight = new THREE.HemisphereLight(0xeaf5ff, 0x667a54, 1.0);
    scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(0xfff1d4, 2.55);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.set(2048, 2048);
    dirLight.shadow.bias = -0.0004;
    dirLight.shadow.normalBias = 0.045;
    dirLight.shadow.radius = 2.5;
    dirLight.shadow.camera.near = 2;
    dirLight.shadow.camera.far = 140;
    const initialShadowHalf = 24;
    dirLight.shadow.camera.left = -initialShadowHalf;
    dirLight.shadow.camera.right = initialShadowHalf;
    dirLight.shadow.camera.top = initialShadowHalf;
    dirLight.shadow.camera.bottom = -initialShadowHalf;
    scene.add(dirLight);
    scene.add(dirLight.target);

    const fillLight = new THREE.DirectionalLight(0x9bcaff, 0.7);
    scene.add(fillLight);
    scene.add(fillLight.target);

    const playerTorchLight = new THREE.PointLight(0xffa94d, 0, 18, 1.1);
    playerTorchLight.visible = false;
    scene.add(playerTorchLight);

    const sunOffsetVec = new THREE.Vector3(18, 30, 22);
    let activeAtmosphere: ResolvedDungeonAtmosphere = resolveAtmosphere(null);
    let activeSkyTexture: THREE.CanvasTexture | null = null;
    let activeSkyKey = '';
    let lastShadowHalf = initialShadowHalf;

    const syncSunRigToTarget = () => {
      dirLight.target.position.copy(camTarget);
      dirLight.position.copy(camTarget).add(sunOffsetVec);
      fillLight.target.position.copy(camTarget);
      fillLight.position.set(
        camTarget.x - sunOffsetVec.x * 0.65,
        camTarget.y + Math.max(12, sunOffsetVec.y * 0.55),
        camTarget.z - sunOffsetVec.z * 0.65
      );
      const desiredHalf = Math.max(22, frustumSize * 1.45);
      if (Math.abs(desiredHalf - lastShadowHalf) > 0.75) {
        lastShadowHalf = desiredHalf;
        dirLight.shadow.camera.left = -desiredHalf;
        dirLight.shadow.camera.right = desiredHalf;
        dirLight.shadow.camera.top = desiredHalf;
        dirLight.shadow.camera.bottom = -desiredHalf;
        dirLight.shadow.camera.updateProjectionMatrix();
      }
    };

    // 4b. Subtle HDR Bloom post-processing (only runs when activeAtmosphere.bloomStrength > 0.01)
    const composer = new EffectComposer(renderer);
    const renderPass = new RenderPass(scene, camera);
    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, container.clientWidth), Math.max(1, container.clientHeight)),
      0.14,
      0.42,
      0.86
    );
    const outputPass = new OutputPass();
    composer.addPass(renderPass);
    composer.addPass(bloomPass);
    composer.addPass(outputPass);
    composer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

    // 4c. 1-Draw-Call Atmospheric Particle System (pollen, fireflies, embers, spores)
    const atmosphereParticles = createAtmosphereParticleSystem(220);
    scene.add(atmosphereParticles.points);

    // 4d. Pooled dynamic PointLights for freely placed lanterns/torches/campfires/magic glows
    const placedLightPool: THREE.PointLight[] = Array.from({ length: MAX_ACTIVE_PLACED_LIGHTS }, () => {
      const pl = new THREE.PointLight(0xffbe6b, 0, 12, 1.6);
      pl.visible = false;
      scene.add(pl);
      return pl;
    });

    const applySectionAtmosphere = (sectionId?: string) => {
      const targetId = sectionId ?? activeSectionRef.current;
      const section = sectionsRef.current.find((s) => s.id === targetId);
      const resolved = resolveAtmosphere(section?.atmosphere);
      activeAtmosphere = resolved;
      const def = resolved.definition;

      renderer.toneMappingExposure = resolved.exposure;
      renderer.shadowMap.enabled = resolved.shadowsEnabled;
      dirLight.castShadow = resolved.shadowsEnabled;
      renderer.shadowMap.needsUpdate = true;
      bloomPass.strength = resolved.bloomStrength * 0.85;

      scene.environmentIntensity = resolved.envIntensity;

      hemiLight.color.set(def.hemiSkyColor);
      hemiLight.groundColor.set(def.hemiGroundColor);
      hemiLight.intensity = def.hemiIntensity;

      dirLight.color.set(def.sunColor);
      dirLight.intensity = def.sunIntensity;

      fillLight.color.set(def.fillColor);
      fillLight.intensity = def.fillIntensity;

      const offset = computeSunOffset(resolved.sunAzimuth, resolved.sunElevation, 42);
      sunOffsetVec.set(offset.x, offset.y, offset.z);
      syncSunRigToTarget();

      // Backdrop: custom solid color or smooth vertical sky gradient
      if (resolved.customBgColor) {
        if (activeSkyTexture) {
          activeSkyTexture.dispose();
          activeSkyTexture = null;
          activeSkyKey = '';
        }
        scene.background = new THREE.Color(resolved.customBgColor);
      } else {
        const key = def.skyColors.join('|');
        if (key !== activeSkyKey || !activeSkyTexture) {
          if (activeSkyTexture) activeSkyTexture.dispose();
          activeSkyTexture = createSkyGradientTexture(def.skyColors);
          activeSkyKey = key;
        }
        scene.background = activeSkyTexture ?? new THREE.Color(def.skyColors[1]);
      }

      // Distance haze calibrated around the isometric orthographic camera distance
      const camDistLen = camera.position.distanceTo(camTarget);
      const fogRange = computeOrthoFogRange(resolved.fogStrength, camDistLen);
      if (fogRange) {
        const fogColorHex = resolved.customBgColor ?? def.fogColor;
        scene.fog = new THREE.Fog(fogColorHex, fogRange.near, fogRange.far);
      } else {
        scene.fog = null;
      }

      // Player torch / lantern point light
      playerTorchLight.color.set(def.torchColor);
      playerTorchLight.distance = def.torchDistance;
      playerTorchLight.visible = resolved.playerTorch;
      playerTorchLight.intensity = resolved.playerTorch ? def.torchIntensity : 0;
    };
    applySectionAtmosphereRef.current = applySectionAtmosphere;
    applySectionAtmosphere(activeSectionRef.current);

    // 5. Custom chunk groups (prefab diorama removed - dungeon is built from GLB chunks)
    const customFloorGroup = new THREE.Group();
    customFloorGroup.name = 'CustomFloorGroup';
    scene.add(customFloorGroup);
    customFloorGroupRef.current = customFloorGroup;

    // Custom 3D Wall Group (for user Blender 8m GLB, Left & Upper)
    const customWallGroup = new THREE.Group();
    customWallGroup.name = 'CustomWallGroup';
    scene.add(customWallGroup);
    customWallGroupRef.current = customWallGroup;

    // Custom 3D Door Group (for user Blender Door GLB, Left & Upper)
    const customDoorGroup = new THREE.Group();
    customDoorGroup.name = 'CustomDoorGroup';
    scene.add(customDoorGroup);
    customDoorGroupRef.current = customDoorGroup;

    // Placed chunk copies group (multi-placement grid building)
    const placedChunksGroup = new THREE.Group();
    placedChunksGroup.name = 'PlacedChunksGroup';
    scene.add(placedChunksGroup);
    placedChunksGroupRef.current = placedChunksGroup;

    // Freely placed 3D buildings & props standing on floor tiles
    const placedPropsGroup = new THREE.Group();
    placedPropsGroup.name = 'PlacedPropsGroup';
    scene.add(placedPropsGroup);
    placedPropsGroupRef.current = placedPropsGroup;

    // Freely placed invisible portal & event zones
    const placedZonesGroup = new THREE.Group();
    placedZonesGroup.name = 'PlacedZonesGroup';
    scene.add(placedZonesGroup);
    placedZonesGroupRef.current = placedZonesGroup;

    // Freely placed 3D light sources (lanterns, torches, campfires, arcane, crystals)
    const placedLightsGroup = new THREE.Group();
    placedLightsGroup.name = 'PlacedLightsGroup';
    scene.add(placedLightsGroup);
    placedLightsGroupRef.current = placedLightsGroup;

    // Placed NPC/enemy characters (stand idle on walkable sub-tiles)
    const placedNpcsGroup = new THREE.Group();
    placedNpcsGroup.name = 'PlacedNpcGroup';
    scene.add(placedNpcsGroup);
    placedNpcsGroupRef.current = placedNpcsGroup;

    // Soft glow shells around doors while linking (only the active section)
    const doorGlowGroup = new THREE.Group();
    doorGlowGroup.name = 'DoorLinkGlows';
    doorGlowGroup.visible = false;
    scene.add(doorGlowGroup);

    // Placement ghost group: translucent model copy + colored footprint (blue=free, red=occupied)
    const ghostGroup = new THREE.Group();
    ghostGroup.name = 'PlacementGhostGroup';
    ghostGroup.visible = false;
    scene.add(ghostGroup);
    ghostGroupRef.current = ghostGroup;

    const ghostFootprintMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.25,
      depthWrite: false
    });
    ghostFootprintMatRef.current = ghostFootprintMat;
    const ghostFootprint = new THREE.Mesh(
      new THREE.PlaneGeometry(CHUNK_CELL - 0.12, CHUNK_CELL - 0.12),
      ghostFootprintMat
    );
    ghostFootprint.rotation.x = -Math.PI / 2;
    ghostFootprint.position.y = 0.27;
    ghostGroup.add(ghostFootprint);

    const ghostBorderMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.65,
      depthWrite: false
    });
    ghostBorderMatRef.current = ghostBorderMat;
    const ghostBorder = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.PlaneGeometry(CHUNK_CELL, CHUNK_CELL)),
      ghostBorderMat
    );
    ghostBorder.rotation.x = -Math.PI / 2;
    ghostBorder.position.y = 0.275;
    ghostGroup.add(ghostBorder);

    const ghostMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.38,
      depthWrite: false
    });
    ghostMatRef.current = ghostMat;

    const ghostModelHolder = new THREE.Group();
    ghostModelHolder.name = 'GhostModelHolder';
    ghostGroup.add(ghostModelHolder);
    ghostModelHolderRef.current = ghostModelHolder;

    // 6. Clickable Floor Tile Grid (built dynamically across all placed floor chunks)
    tileMeshesRef.current = [];
    const tilesGroup = new THREE.Group();
    tilesGroup.name = 'TileGridGroup';
    scene.add(tilesGroup);

    const tileMeshMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.0,
      depthWrite: false
    });

    // 7. Dynamic Hover Indicator: Transparent Light-Blue Surface (2.67m x 2.67m tile)
    const hoverGroup = new THREE.Group();
    hoverGroup.visible = false;
    hoverIndicatorRef.current = hoverGroup;

    // Tile Wash Plane: 8/3m sub-tile with small margin
    const tileWashGeo = new THREE.PlaneGeometry(BLENDER_TILE_SIZE - 0.06, BLENDER_TILE_SIZE - 0.06);
    const tileWashMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.16,
      depthWrite: false
    });
    const tileWash = new THREE.Mesh(tileWashGeo, tileWashMat);
    tileWash.rotation.x = -Math.PI / 2;
    hoverGroup.add(tileWash);

    hoverGroup.position.y = 0.035;
    scene.add(hoverGroup);


    // Shared per-session parsed-GLB cache (deduplicates identical floor/wall/prop/NPC GLBs!)
    const glbCache = createGlbParseCache();
    glbCacheRef.current = glbCache;

    // Check IndexedDB / bound project / live project character for the playable leader GLB
    const initCharacter = async () => {
      try {
        const storedGLB = await loadDungeonData<StoredGLBConfig>(STORAGE_KEY_CHAR_GLB, 'baseCharacter');
        if (disposed) return;
        const resolved = resolveLeaderModel(charactersRef.current, storedGLB as DungeonBaseGLB | null, {
          playMode: playModeRef.current,
          partyCharacterIds: partyCharacterIdsRef.current,
        });
        if (resolved) {
          let activeModel = resolved;
          let parsed = await glbCache.get(activeModel.assetRef);
          if (disposed) return;
          const fallbackRef = storedGLB?.assetId || storedGLB?.dataBase64;
          if (!parsed && storedGLB && fallbackRef && fallbackRef !== activeModel.assetRef) {
            parsed = await glbCache.get(fallbackRef);
            if (disposed) return;
            if (parsed) {
              activeModel = {
                assetRef: fallbackRef,
                fileName: storedGLB.fileName || 'custom_model.glb',
                fileSize: storedGLB.fileSize,
                characterId: storedGLB.characterId,
                fromProjectCharacter: false,
                scale: storedGLB.scale,
                useRawScale: storedGLB.useRawScale,
                offsetY: storedGLB.offsetY,
                rotationY: storedGLB.rotationY,
                idleClipName: storedGLB.model3dClips?.idle || storedGLB.idleClipName,
                runClipName: storedGLB.model3dClips?.run || storedGLB.runClipName,
                model3dClips: storedGLB.model3dClips,
                model3dImpactTimes: storedGLB.model3dImpactTimes,
                model3dAbilityAnims: storedGLB.model3dAbilityAnims,
                model3dAnimSpeed: storedGLB.model3dAnimSpeed,
              };
            }
          }
          if (parsed && !disposed) {
            setCustomModelName(activeModel.fileName || 'custom_model.glb');
            setCustomModelSize(activeModel.fileSize || 0);
            if (activeModel.scale !== undefined) setModelScale(activeModel.scale);
            if (activeModel.useRawScale !== undefined) setUseRawCharacterScale(activeModel.useRawScale);
            if (activeModel.offsetY !== undefined) setModelOffsetY(activeModel.offsetY);
            if (activeModel.rotationY !== undefined) setModelRotationY(activeModel.rotationY);

            const liveConfig: DungeonBaseGLB = {
              fileName: activeModel.fileName,
              fileSize: activeModel.fileSize,
              characterId: activeModel.characterId,
              ...(activeModel.assetRef.startsWith('data:')
                ? { dataBase64: activeModel.assetRef }
                : { assetId: activeModel.assetRef }),
              scale: activeModel.scale,
              useRawScale: activeModel.useRawScale,
              offsetY: activeModel.offsetY,
              rotationY: activeModel.rotationY,
              idleClipName: activeModel.idleClipName,
              runClipName: activeModel.runClipName,
              model3dClips: activeModel.model3dClips,
              model3dImpactTimes: activeModel.model3dImpactTimes,
              model3dAbilityAnims: activeModel.model3dAbilityAnims,
              model3dAnimSpeed: activeModel.model3dAnimSpeed,
            };
            if (activeModel.fromProjectCharacter) {
              baseDataCharRef.current = liveConfig;
              baseDataStateRef.current = { ...baseDataStateRef.current, char: liveConfig };
              setBaseDataState(prev => ({ ...prev, char: liveConfig }));
            } else if (!isProjectModeRef.current) {
              baseDataCharRef.current = liveConfig;
              baseDataStateRef.current = { ...baseDataStateRef.current, char: liveConfig };
              setBaseDataState(prev => ({ ...prev, char: liveConfig }));
            }

            mountGLBModelRef.current(
              { scene: cloneSkeleton(parsed.scene) as THREE.Group, animations: parsed.animations },
              {
                ...activeModel,
                idleClipName: activeModel.model3dClips?.idle || activeModel.idleClipName,
                runClipName: activeModel.model3dClips?.run || activeModel.runClipName,
              }
            );
            return;
          }
        }
      } catch (err) {
        console.warn("Failed to restore stored GLB:", err);
      }

      if (disposed) return;
      // Only spawn a fallback stand-in in Play Mode if Slot 0 is a 2D-only character;
      // in Builder Mode leave the scene empty until the user picks a Test-Gruppe character.
      if (playModeRef.current) {
        const fallback = createProceduralHero();
        fallback.position.set(0, 0.05, 0);
        fallback.rotation.y = 0;
        scene.add(fallback);
        characterRootRef.current = fallback;
      } else {
        characterRootRef.current = null;
      }
    };

    swapLeaderModelRef.current = async (charId: string | undefined) => {
      if (disposed) return;
      const char = charId ? charactersRef.current.find(c => c.id === charId) : undefined;
      if (!char?.model3dSrc) return;
      try {
        const buffer = await loadGlbArrayBuffer(char.model3dSrc);
        if (disposed || !buffer) return;
        const loader = createGLTFLoader();
        await new Promise<void>((resolve) => {
          loader.parse(
            buffer,
            '',
            (gltf) => {
              if (!disposed) {
                const liveConfig: DungeonBaseGLB = {
                  fileName: `${char.name}.glb`,
                  characterId: char.id,
                  ...(char.model3dSrc!.startsWith('data:')
                    ? { dataBase64: char.model3dSrc! }
                    : { assetId: char.model3dSrc! }),
                  scale: char.model3dScale,
                  offsetY: char.model3dOffsetY,
                  rotationY: char.model3dRotationY,
                  idleClipName: char.model3dClips?.idle,
                  runClipName: char.model3dClips?.run,
                  model3dClips: char.model3dClips,
                  model3dImpactTimes: char.model3dImpactTimes,
                  model3dAbilityAnims: char.model3dAbilityAnims,
                  model3dAnimSpeed: char.model3dAnimSpeed,
                };
                baseDataCharRef.current = liveConfig;
                mountGLBModelRef.current(gltf, {
                  scale: char.model3dScale,
                  offsetY: char.model3dOffsetY,
                  rotationY: char.model3dRotationY,
                  idleClipName: char.model3dClips?.idle,
                  runClipName: char.model3dClips?.run,
                });
              }
              resolve();
            },
            () => resolve()
          );
        });
      } catch (err) {
        console.warn('Failed to swap leader 3D model after trap:', err);
      }
    };

    // Load all dungeon metadata in parallel, decode each unique GLB ONCE via glbCache, then mount all instances
    const initEnvironment = async () => {
      let prunedOrphans = false;
      const droppedChunkIds = new Set<string>();

      try {
        const [
          storedFloor,
          storedWall,
          storedDoor,
          storedLibrary,
          storedPlaced,
          storedSections,
          storedProps,
          storedZones,
          storedLights,
          storedNpcLibrary,
          storedNpcPlaced,
        ] = await Promise.all([
          loadDungeonData<StoredEnvironmentGLBConfig>(STORAGE_KEY_FLOOR_GLB, 'baseFloor'),
          loadDungeonData<StoredEnvironmentGLBConfig>(STORAGE_KEY_WALL_GLB, 'baseWall'),
          loadDungeonData<StoredEnvironmentGLBConfig>(STORAGE_KEY_DOOR_GLB, 'baseDoor'),
          loadDungeonData<ChunkLibraryEntry[]>(CHUNK_LIBRARY_KEY, 'chunkLibrary'),
          loadDungeonData<PlacedChunkInstance[]>(CHUNK_PLACEMENTS_KEY, 'placedChunks'),
          loadDungeonData<SectionInfo[]>(CHUNK_SECTIONS_KEY, 'sections'),
          loadDungeonData<PlacedPropInstance[]>(PROP_PLACEMENTS_KEY, 'placedProps'),
          loadDungeonData<PlacedZoneInstance[]>(ZONE_PLACEMENTS_KEY, 'placedZones'),
          loadDungeonData<PlacedLightInstance[]>(LIGHT_PLACEMENTS_KEY, 'placedLights'),
          loadDungeonData<NpcLibraryEntry[]>(NPC_LIBRARY_KEY, 'npcLibrary'),
          loadDungeonData<PlacedNpcInstance[]>(NPC_PLACEMENTS_KEY, 'placedNpcs'),
        ]);
        if (disposed) return;

        // Restore section atmosphere & libraries before mounting
        if (Array.isArray(storedSections)) {
          const merged = mergeStoredSections(storedSections);
          setSections(merged);
          sectionsRef.current = merged;
          applySectionAtmosphere(activeSectionRef.current);
        }
        if (Array.isArray(storedLibrary) && storedLibrary.length > 0) {
          chunkLibraryRef.current = storedLibrary;
          setChunkLibrary(storedLibrary);
        }
        if (Array.isArray(storedNpcLibrary) && storedNpcLibrary.length > 0) {
          npcLibraryRef.current = storedNpcLibrary;
          setNpcLibrary(storedNpcLibrary);
        }

        // Resolve all NPC source refs in parallel
        const npcSources = Array.isArray(storedNpcPlaced) && storedNpcPlaced.length > 0
          ? await Promise.all(
              storedNpcPlaced.map((inst) =>
                resolveNpcSourceData(inst.libraryId, inst.characterId, inst.enemyTemplateId)
              )
            )
          : [];
        if (disposed) return;

        // Collect ALL unique GLB asset references across base chunks, placed chunks, props & NPCs
        const floorRef = storedFloor?.assetId || storedFloor?.dataBase64;
        const wallRef = storedWall?.assetId || storedWall?.dataBase64;
        const doorRef = storedDoor?.assetId || storedDoor?.dataBase64;

        const allRefs: Array<string | null | undefined> = [floorRef, wallRef, doorRef];
        const placedChunkRefs: Array<string | undefined> = [];
        if (Array.isArray(storedPlaced)) {
          for (const inst of storedPlaced) {
            const entry = findChunkEntry(inst.libraryId, storedLibrary ?? []);
            const ref = entry?.assetId || entry?.dataBase64;
            placedChunkRefs.push(ref);
            if (ref) allRefs.push(ref);
          }
        }
        const placedPropRefs: Array<string | undefined> = [];
        if (Array.isArray(storedProps)) {
          for (const inst of storedProps) {
            const entry = findChunkEntry(inst.libraryId, storedLibrary ?? []);
            const ref = entry?.assetId || entry?.dataBase64;
            placedPropRefs.push(ref);
            if (ref) allRefs.push(ref);
          }
        }
        for (const src of npcSources) {
          if (src?.assetRef) allRefs.push(src.assetRef);
        }

        // Preload & parse every unique GLB ONCE in parallel (massive speedup on repeated tiles/props/NPCs!)
        await glbCache.preloadMany(allRefs, {
          concurrency: 4,
          onProgress: (done, total) => {
            if (!disposed) setInitLoadProgress({ done, total });
          },
        });
        if (disposed) return;

        // 1. Mount Base Floor
        if (storedFloor && floorRef) {
          const parsed = await glbCache.get(floorRef);
          if (parsed && !disposed) {
            setCustomFloorName(storedFloor.fileName || 'custom_floor.glb');
            setCustomFloorSize(storedFloor.fileSize || 0);
            if (storedFloor.offsetX !== undefined) setFloorOffsetX(storedFloor.offsetX);
            if (storedFloor.offsetY !== undefined) setFloorOffsetY(storedFloor.offsetY);
            if (storedFloor.offsetZ !== undefined) setFloorOffsetZ(storedFloor.offsetZ);
            if (storedFloor.rotationY !== undefined) setFloorRotationY(storedFloor.rotationY);
            if (storedFloor.scale !== undefined) setFloorScale(storedFloor.scale);
            mountFloorGLBRef.current({ scene: parsed.scene.clone(true), animations: parsed.animations }, storedFloor);
          }
        }

        // 2. Mount Base Wall
        if (storedWall && wallRef) {
          const parsed = await glbCache.get(wallRef);
          if (parsed && !disposed) {
            setCustomWallName(storedWall.fileName || 'custom_wall.glb');
            setCustomWallSize(storedWall.fileSize || 0);
            if (storedWall.offsetX !== undefined) setWallOffsetX(storedWall.offsetX);
            if (storedWall.offsetY !== undefined) setWallOffsetY(storedWall.offsetY);
            if (storedWall.offsetZ !== undefined) setWallOffsetZ(storedWall.offsetZ);
            if (storedWall.rotationY !== undefined) setWallRotationY(storedWall.rotationY);
            if (storedWall.scale !== undefined) setWallScale(storedWall.scale);
            if (storedWall.showLeftWall !== undefined) setShowLeftWall(storedWall.showLeftWall);
            if (storedWall.showUpperWall !== undefined) setShowUpperWall(storedWall.showUpperWall);
            mountWallGLBRef.current({ scene: parsed.scene.clone(true), animations: parsed.animations }, storedWall);
          }
        }

        // 3. Mount Base Door
        if (storedDoor && doorRef) {
          const parsed = await glbCache.get(doorRef);
          if (parsed && !disposed) {
            setCustomDoorName(storedDoor.fileName || 'custom_door.glb');
            setCustomDoorSize(storedDoor.fileSize || 0);
            if (storedDoor.offsetX !== undefined) setDoorOffsetX(storedDoor.offsetX);
            if (storedDoor.offsetY !== undefined) setDoorOffsetY(storedDoor.offsetY);
            if (storedDoor.offsetZ !== undefined) setDoorOffsetZ(storedDoor.offsetZ);
            if (storedDoor.rotationY !== undefined) setDoorRotationY(storedDoor.rotationY);
            if (storedDoor.scale !== undefined) setDoorScale(storedDoor.scale);
            if (storedDoor.showLeftDoor !== undefined) setShowLeftDoor(storedDoor.showLeftDoor);
            if (storedDoor.showUpperDoor !== undefined) setShowUpperDoor(storedDoor.showUpperDoor);
            mountDoorGLBRef.current({ scene: parsed.scene.clone(true), animations: parsed.animations }, storedDoor);
          }
        }

        // 4a. Mount all placed chunks from cached GLBs
        if (Array.isArray(storedPlaced) && storedPlaced.length > 0) {
          const mountedChunkIds = new Set<string>();
          const meshCheckCache = new Map<string, boolean>();
          for (let i = 0; i < storedPlaced.length; i++) {
            const inst = storedPlaced[i];
            const entryRef = placedChunkRefs[i];
            if (!entryRef) continue;
            const parsed = await glbCache.get(entryRef);
            if (!parsed || disposed) continue;
            let hasMesh = meshCheckCache.get(entryRef);
            if (hasMesh === undefined) {
              hasMesh = false;
              parsed.scene.traverse((child: any) => {
                if (child.isMesh) hasMesh = true;
              });
              meshCheckCache.set(entryRef, hasMesh);
            }
            if (!hasMesh) continue;
            placeChunkInstance(inst, parsed.scene);
            mountedChunkIds.add(inst.id);
          }
          if (disposed) return;
          const { kept, dropped } = pruneUnmountedChunks(storedPlaced, mountedChunkIds);
          if (dropped.length > 0) {
            prunedOrphans = true;
            dropped.forEach(d => droppedChunkIds.add(d.id));
            console.warn(
              `[DungeonBuilder] ${dropped.length} verwaiste(n) Chunk(s) ohne ladbares 3D-Modell entfernt:`,
              dropped.map(d => ({ id: d.id, type: d.type, cellX: d.cellX, cellZ: d.cellZ, libraryId: d.libraryId }))
            );
            setItem(CHUNK_PLACEMENTS_KEY, kept).catch(err => console.warn('placement cleanup save failed:', err));
          }
          placedChunksRef.current = kept;
          setPlacedChunks(kept);
          refreshWalkableTilesRef.current?.({ section: 'root' });
        }

        // 4b. Mount all freely placed 3D buildings & props from cached GLBs
        if (Array.isArray(storedProps) && storedProps.length > 0) {
          const mountedPropIds = new Set<string>();
          for (let i = 0; i < storedProps.length; i++) {
            const inst = storedProps[i];
            const entryRef = placedPropRefs[i];
            if (!entryRef) continue;
            const parsed = await glbCache.get(entryRef);
            if (!parsed || disposed) continue;
            mountPropInstance(inst, parsed.scene);
            mountedPropIds.add(inst.id);
          }
          if (disposed) return;
          const keptProps = storedProps.filter(p => mountedPropIds.has(p.id));
          if (keptProps.length !== storedProps.length) {
            prunedOrphans = true;
            setItem(PROP_PLACEMENTS_KEY, keptProps).catch(err => console.warn('prop cleanup save failed:', err));
          }
          placedPropsRef.current = keptProps;
          setPlacedProps(keptProps);
        }

        // 4c. Mount invisible portal & event zones
        if (Array.isArray(storedZones) && storedZones.length > 0) {
          const cleanedZones = droppedChunkIds.size > 0
            ? storedZones.map(z =>
                z.portalId && droppedChunkIds.has(z.portalId)
                  ? { ...z, portalId: undefined, pairColorIndex: undefined }
                  : z
              )
            : storedZones;
          if (cleanedZones.some((z, i) => z !== storedZones[i])) {
            setItem(ZONE_PLACEMENTS_KEY, cleanedZones).catch(err => console.warn('zone cleanup save failed:', err));
          }
          placedZonesRef.current = cleanedZones;
          setPlacedZones(cleanedZones);
          for (const z of cleanedZones) {
            mountZoneInstanceRef.current(z);
          }
        }

        // 4d. Mount 3D light sources
        if (Array.isArray(storedLights) && storedLights.length > 0) {
          placedLightsRef.current = storedLights;
          setPlacedLights(storedLights);
          for (const l of storedLights) {
            updateLightLiveVisualRef.current(l);
          }
        }

        // 5. Mount all placed NPCs & enemies from cached GLBs
        if (Array.isArray(storedNpcPlaced) && storedNpcPlaced.length > 0) {
          for (let i = 0; i < storedNpcPlaced.length; i++) {
            const inst = storedNpcPlaced[i];
            const source = npcSources[i];
            if (!source?.assetRef) continue;
            const parsed = await glbCache.get(source.assetRef);
            if (!parsed || disposed) continue;
            mountNpcInstance(inst, { scene: parsed.scene, animations: parsed.animations || [] });
          }
          if (disposed) return;
          placedNpcsRef.current = storedNpcPlaced;
          setPlacedNpcs(storedNpcPlaced);
        }
      } catch (err) {
        console.warn('Failed to restore dungeon environment:', err);
      }
      if (disposed) return;

      // Project snapshot: base GLB files land in the base data state so the
      // debounced project save-back includes them (never overwrite user edits made during init)
      if (dungeonProjectRef.current) {
        const p = dungeonProjectRef.current;
        setBaseDataState(prev => {
          const next = {
            floor: userEditedBaseRef.current.floor ? prev.floor : (p.baseFloor ?? null),
            wall: userEditedBaseRef.current.wall ? prev.wall : (p.baseWall ?? null),
            door: userEditedBaseRef.current.door ? prev.door : (p.baseDoor ?? null),
            char: userEditedBaseRef.current.char ? prev.char : (p.baseCharacter ?? null),
          };
          baseDataStateRef.current = next;
          if (!userEditedBaseRef.current.char) baseDataCharRef.current = next.char;
          return next;
        });
      }
      // From here on every edit flows into the project save-back
      restoredInitRef.current = true;
      if (prunedOrphans) {
        dirtyProjectSaveRef.current = true;
        flushProjectSave();
      }

      // If returning from a VN story scene launched in this village/dungeon, restore exact section & tile
      const spawn = playModeRef.current ? initialSpawnRef.current : undefined;
      if (spawn) {
        const targetSect = spawn.sectionId || 'root';
        focusSectionRef.current(targetSect);
        if (walkableKeysRef.current.has(`${spawn.col},${spawn.row}`)) {
          teleportCharacterTo(spawn.col, spawn.row, spawn.facingAngle);
          refocusCamera(characterPosRef.current);
          partyRef.current?.resetAround(currentTileRef.current);
        }
        // Suppress any walk-in zone the player returned directly inside so it does not re-trigger immediately
        const sx = currentTileRef.current.col * BLENDER_TILE_SIZE;
        const sz = currentTileRef.current.row * BLENDER_TILE_SIZE;
        for (const z of placedZonesRef.current) {
          if ((z.sectionId ?? 'root') === targetSect && isPointInsideZone(sx, sz, z, 0.1)) {
            suppressedZoneIdsRef.current.add(z.id);
          }
        }
      } else {
        // Ensure wall/door edges are current even if only base walls/doors exist
        refreshBlockedEdges('root');
        // Party chain stands next to the leader once the floor exists
        partyRef.current?.resetAround(currentTileRef.current);
      }
      // Play mode: refresh golden '!' story markers and nearby interactable HUD
      refreshStoryMarkersRef.current();
      if (playModeRef.current) updateInteractableRef.current();
    };

    const charReady = initCharacter();
    const envReady = initEnvironment();

    // Raycaster for Tile Hover and Click
    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2();

    // -----------------------------------------------------------------------
    // Placement Mode logic (ghost preview, grid snapping, occupancy check)
    // -----------------------------------------------------------------------
    const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.25);
    const rayHitVec = new THREE.Vector3();
    let lastGhostCell: { x: number; z: number } | null = null;
    let lastGhostValid = false;

    const getPickPlaneY = () => (customFloorLoadedRef.current ? 0.25 + floorOffsetYRef.current : 0.05);

    // Orientation of a barrier (wall/door) in mod-180: 0/180 -> lane 0, 90/270 -> lane 90
    const orientOf = (rotY: number): number => ((Math.round(rotY) % 180) + 180) % 180;

    // Section of a placement ('root' when unset)
    const sectOf = (p: PlacedChunkInstance): string => p.sectionId ?? 'root';

    // Only chunks that actually have a mounted 3D holder in the scene can occupy a cell
    const hasMountedChunkHolder = (id: string): boolean =>
      placedChunksGroup.children.some(c => c.userData?.instanceId === id);

    // Lanes of one barrier type per cell within the ACTIVE section: walls never
    // block doors and vice versa (doors overlap walls). Only same-type
    // same-lane conflicts.
    const isBarrierLaneFree = (t: 'wall' | 'door', lane: 0 | 90, cx: number, cz: number): boolean => {
      const empty = placedChunksRef.current.every(
        p => !(p.type === t && sectOf(p) === activeSectionRef.current && p.cellX === cx && p.cellZ === cz && orientOf(p.rotationY) === lane && hasMountedChunkHolder(p.id))
      );
      if (!empty) return false;
      // Base chunk instances at origin block their lane for the same type
      if (activeSectionRef.current === 'root' && cx === 0 && cz === 0) {
        if (t === 'wall') {
          if (lane === 0 && baseWallFlagsRef.current.left) return false;
          if (lane === 90 && baseWallFlagsRef.current.upper) return false;
        } else {
          if (lane === 0 && baseDoorFlagsRef.current.left) return false;
          if (lane === 90 && baseDoorFlagsRef.current.upper) return false;
        }
      }
      return true;
    };

    // Floors: one per cell (per section). Walls/doors: free when no same-type
    // chunk of the active section uses the lane
    const isCellOccupied = (t: StructuralChunkType, cx: number, cz: number, rotY: number): boolean => {
      if (t === 'floor') {
        if (placedChunksRef.current.some(
          p => p.type === 'floor' && sectOf(p) === activeSectionRef.current && p.cellX === cx && p.cellZ === cz && hasMountedChunkHolder(p.id)
        )) return true;
        if (activeSectionRef.current === 'root' && cx === 0 && cz === 0) return customFloorLoadedRef.current;
        return false;
      }
      return !isBarrierLaneFree(t, orientOf(rotY) as 0 | 90, cx, cz);
    };

    // free cells are only valid if adjacent (8-way) to any chunk of the same section
    const hasNeighborChunk = (cx: number, cz: number): boolean => {
      for (const p of placedChunksRef.current) {
        if (sectOf(p) !== activeSectionRef.current) continue;
        if (Math.abs(p.cellX - cx) <= 1 && Math.abs(p.cellZ - cz) <= 1) return true;
      }
      return activeSectionRef.current === 'root' && hasBaseAnchor() && Math.abs(cx) <= 1 && Math.abs(cz) <= 1;
    };

    // Any base chunk at origin anchors the building grid
    const hasBaseAnchor = (): boolean =>
      customFloorLoadedRef.current ||
      baseWallFlagsRef.current.left || baseWallFlagsRef.current.upper ||
      baseDoorFlagsRef.current.left || baseDoorFlagsRef.current.upper;

    // One character per walkable sub-tile of the active section; the player
    // character itself also blocks its tile
    const isNpcCellFree = (col: number, row: number): boolean => {
      if (!walkableKeysRef.current.has(`${col},${row}`)) return false;
      if (placedNpcsRef.current.some(n => (n.sectionId ?? 'root') === activeSectionRef.current && n.col === col && n.row === row)) return false;
      const pt = currentTileRef.current;
      if (pt && pt.col === col && pt.row === row) return false;
      return true;
    };

    // Enemies need a walkable 3x3 chunk with at least one wall-free walkable neighbour chunk
    // so both 3x3 battle grids always fit without walls cutting through or between them
    const isChunkWalkable = (c: { cx: number; cz: number }): boolean => {
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          if (!walkableKeysRef.current.has(`${c.cx * 3 + i},${c.cz * 3 + j}`)) return false;
        }
      }
      return true;
    };
    const hasEnemyArenaSpace = (col: number, row: number): boolean =>
      hasArenaSpaceAtTile({ col, row }, isChunkWalkable, blockedEdgesRef.current);

    const canPlacePropAt = (worldX: number, worldZ: number): boolean => {
      const col = Math.round(worldX / BLENDER_TILE_SIZE);
      const row = Math.round(worldZ / BLENDER_TILE_SIZE);
      return walkableKeysRef.current.has(`${col},${row}`);
    };

    const canPlaceAt = (t: PlacementType, cx: number, cz: number, rotY: number): boolean => {
      if (t === 'npc') return isNpcCellFree(cx, cz);
      if (t === 'enemy') return isNpcCellFree(cx, cz) && hasEnemyArenaSpace(cx, cz);
      if (t === 'zone' || t === 'light') return true;
      if (isPropKind(t)) return canPlacePropAt(cx, cz);
      const sectionEmpty = !placedChunksRef.current.some(p => sectOf(p) === activeSectionRef.current);
      const noAnchor = activeSectionRef.current !== 'root' || !hasBaseAnchor();
      return !isCellOccupied(t, cx, cz, rotY) &&
        ((sectionEmpty && noAnchor) || hasNeighborChunk(cx, cz));
    };

    // -----------------------------------------------------------------------
    // Walkable dungeon tiles: every floor chunk (base + copies of the active
    // section) builds a 3x3 sub-tile grid the character can move on.
    // -----------------------------------------------------------------------
    const refreshWalkableTiles = (opts?: { baseFloor?: boolean; section?: string }) => {
      const section = opts?.section ?? activeSectionRef.current;
      const baseActive = opts?.baseFloor ?? customFloorLoadedRef.current;
      const keys = new Set<string>();
      // The base chunks (floor/wall/door) permanently belong to the root section
      if (section === 'root' && baseActive) {
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) keys.add(`${i},${j}`);
      }
      for (const p of placedChunksRef.current) {
        if (p.type !== 'floor') continue;
        if ((p.sectionId ?? 'root') !== section) continue;
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) keys.add(`${p.cellX * 3 + i},${p.cellZ * 3 + j}`);
      }
      // The character always has a home tile, even with no chunks built yet
      if (keys.size === 0) keys.add('0,0');

      walkableKeysRef.current = keys;
      refreshBlockedEdges(section);

      const tSize = BLENDER_TILE_SIZE;
      const sY = baseActive ? (0.25 + floorOffsetYRef.current) : 0.05;

      for (const oldMesh of tileMeshesRef.current) {
        oldMesh.geometry.dispose();
        tilesGroup.remove(oldMesh);
      }
      tileMeshesRef.current = [];
      for (const key of keys) {
        const [c, r] = key.split(',').map(Number);
        const tMesh = new THREE.Mesh(new THREE.PlaneGeometry(tSize - 0.06, tSize - 0.06), tileMeshMat);
        tMesh.rotation.x = -Math.PI / 2;
        tMesh.position.set(c * tSize, sY + 0.015, r * tSize);
        tMesh.userData = { col: c, row: r };
        tilesGroup.add(tMesh);
        tileMeshesRef.current.push(tMesh);
      }
    };
    refreshWalkableTilesRef.current = refreshWalkableTiles;
    refreshWalkableTiles();

    // Repaint ghost colors for the currently snapped cell (after rotation or placement)
    const repaintGhost = () => {
      const placement = placementSceneRef.current;
      if (!placement || !lastGhostCell) return;
      lastGhostValid = canPlaceAt(placement.type, lastGhostCell.x, lastGhostCell.z, ghostRotationRef.current);
      const ghostColor = lastGhostValid ? 0x38bdf8 : 0xef4444;
      ghostMat.color.setHex(ghostColor);
      ghostFootprintMat.color.setHex(ghostColor);
      ghostBorderMat.color.setHex(ghostColor);
    };

    // Mount one placed chunk copy at its grid cell
    const placeChunkInstance = (inst: PlacedChunkInstance, gltfScene: THREE.Group) => {
      const holder = new THREE.Group();
      holder.name = `Placed_${inst.type}_${inst.id}`;
      const model = gltfScene.clone(true);
      const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 4);
      prepareChunkModel(model, {
        castShadow: inst.type !== 'floor',
        receiveShadow: true,
        anisotropy: aniso,
      });
      holder.add(model);
      holder.position.set(inst.cellX * CHUNK_CELL, 0, inst.cellZ * CHUNK_CELL);
      holder.rotation.y = (inst.rotationY * Math.PI) / 180;
      holder.userData = { instanceId: inst.id, libraryId: inst.libraryId, type: inst.type, sectionId: inst.sectionId ?? 'root' };
      // Chunks of non-active dungeon sections stay loaded but hidden
      holder.visible = (inst.sectionId ?? 'root') === activeSectionRef.current;
      placedChunksGroup.add(holder);
      return holder;
    };

    // Remove scene children whose instance id is no longer in the list
    const syncPlacedGroup = (list: PlacedChunkInstance[]) => {
      const keep = new Set(list.map(i => i.id));
      for (let i = placedChunksGroup.children.length - 1; i >= 0; i--) {
        const child = placedChunksGroup.children[i] as THREE.Group;
        if (!keep.has(child.userData?.instanceId)) {
          placedChunksGroup.remove(child);
        }
      }
    };
    syncPlacedGroupRef.current = syncPlacedGroup;

    // -----------------------------------------------------------------------
    // Freely placed 3D buildings & props (anywhere on floor tiles)
    // -----------------------------------------------------------------------
    const mountPropInstance = (inst: PlacedPropInstance, gltfScene: THREE.Group) => {
      // Remove previous holder with same id if re-mounting
      for (let i = placedPropsGroup.children.length - 1; i >= 0; i--) {
        if (placedPropsGroup.children[i].userData?.propId === inst.id) {
          placedPropsGroup.remove(placedPropsGroup.children[i]);
        }
      }

      const model = gltfScene.clone(true);
      const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 4);
      prepareChunkModel(model, { castShadow: true, receiveShadow: true, anisotropy: aniso });
      model.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const maxDim = Math.max(size.x, size.y, size.z, 0.001);
      const normScale = PROP_DEFAULT_TARGET_SIZE[inst.kind] / maxDim;

      // Bottom-center pivot so every building/prop rests cleanly on top of the floor
      model.position.set(-center.x, -box.min.y, -center.z);

      const inner = new THREE.Group();
      inner.name = 'PropInnerAdjuster';
      inner.add(model);
      const userScale = inst.scale ?? 1.0;
      inner.scale.setScalar(normScale * userScale);
      inner.position.y = getPickPlaneY() + (inst.offsetY ?? 0);

      const holder = new THREE.Group();
      holder.name = `PlacedProp_${inst.kind}_${inst.id}`;
      holder.add(inner);
      holder.position.set(inst.worldX, 0, inst.worldZ);
      holder.rotation.y = (inst.rotationY * Math.PI) / 180;
      holder.visible = (inst.sectionId ?? 'root') === activeSectionRef.current;
      holder.userData = {
        propId: inst.id,
        libraryId: inst.libraryId,
        propKind: inst.kind,
        sectionId: inst.sectionId ?? 'root',
        normScale,
        baseHalfX: (size.x * normScale) / 2,
        baseHalfZ: (size.z * normScale) / 2,
      };
      placedPropsGroup.add(holder);
      return holder;
    };

    const syncPropsGroup = (list: PlacedPropInstance[]) => {
      const keep = new Set(list.map(i => i.id));
      for (let i = placedPropsGroup.children.length - 1; i >= 0; i--) {
        const child = placedPropsGroup.children[i] as THREE.Group;
        if (!keep.has(child.userData?.propId)) {
          placedPropsGroup.remove(child);
        }
      }
    };
    syncPropsGroupRef.current = syncPropsGroup;

    updatePropLiveTransformRef.current = (inst: PlacedPropInstance) => {
      const holder = placedPropsGroup.children.find(c => c.userData?.propId === inst.id);
      if (!holder) return;
      holder.position.set(inst.worldX, 0, inst.worldZ);
      holder.rotation.y = (inst.rotationY * Math.PI) / 180;
      const inner = holder.getObjectByName('PropInnerAdjuster');
      const normScale = (holder.userData?.normScale as number) || 1.0;
      if (inner) {
        inner.scale.setScalar(normScale * (inst.scale ?? 1.0));
        inner.position.y = getPickPlaneY() + (inst.offsetY ?? 0);
      }
    };

    const deletePlacedProp = (inst: PlacedPropInstance) => {
      const next = placedPropsRef.current.filter(p => p.id !== inst.id);
      placedPropsRef.current = next;
      setPlacedProps(next);
      setSelectedPropId(prev => (prev === inst.id ? null : prev));
      syncPropsGroup(next);
      setItem(PROP_PLACEMENTS_KEY, next).catch(err => console.warn('prop placement save failed:', err));
      playTactileSfx('click');
    };
    removePlacedPropByIdRef.current = (id: string) => {
      const inst = placedPropsRef.current.find(p => p.id === id);
      if (inst) deletePlacedProp(inst);
    };

    // Raycast against freely placed buildings & props (active section only)
    const findPlacedPropAtEvent = (e: MouseEvent): { inst: PlacedPropInstance } | null => {
      if (placedPropsRef.current.length === 0) return null;
      const rect = renderer.domElement.getBoundingClientRect();
      mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(mouse, camera);
      const visibleChildren = placedPropsGroup.children.filter(c => c.visible);
      if (visibleChildren.length === 0) return null;
      const hits = raycaster.intersectObjects(visibleChildren, true);
      for (const h of hits) {
        let obj: THREE.Object3D | null = h.object;
        while (obj && !obj.userData?.propId) obj = obj.parent;
        if (!obj) continue;
        const inst = placedPropsRef.current.find(p => p.id === obj!.userData.propId);
        if (inst) return { inst };
      }
      return null;
    };

    // -----------------------------------------------------------------------
    // Invisible portal & event trigger zones (free-placed oriented boxes)
    // -----------------------------------------------------------------------
    const disposeObjectTree = (root: THREE.Object3D) => {
      root.traverse((obj: any) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach((m: THREE.Material) => m.dispose());
          else obj.material.dispose();
        }
      });
    };

    const isZoneVisibleInCurrentMode = (inst: PlacedZoneInstance, sectionId: string): boolean => {
      if ((inst.sectionId ?? 'root') !== sectionId) return false;
      if (!playModeRef.current) return true;
      // In Play Mode, the mesh is transparent (opacity 0). Keep ONLY clickable portal zones
      // enabled in the scene graph so floor clicks pass right through walk-in & event zones.
      return inst.kind === 'portal' && !!inst.portalId && (inst.triggerMode === 'interact' || inst.triggerMode === 'both');
    };

    const mountZoneInstance = (inst: PlacedZoneInstance, opts?: { isLinkPick?: boolean }) => {
      for (let i = placedZonesGroup.children.length - 1; i >= 0; i--) {
        const existing = placedZonesGroup.children[i];
        if (existing.userData?.zoneId === inst.id) {
          disposeObjectTree(existing);
          placedZonesGroup.remove(existing);
        }
      }
      const holder = new THREE.Group();
      holder.name = `PlacedZone_${inst.kind}_${inst.id}`;
      const visual = buildZoneVisualGroup(inst, {
        isPlayMode: playModeRef.current,
        isSelected: !playModeRef.current && selectedZoneIdRef.current === inst.id,
        isLinkPick: !!opts?.isLinkPick,
      });
      visual.position.y = getPickPlaneY() + (inst.offsetY ?? 0);
      holder.add(visual);
      holder.position.set(inst.worldX, 0, inst.worldZ);
      holder.rotation.y = (inst.rotationY * Math.PI) / 180;
      holder.visible = isZoneVisibleInCurrentMode(inst, activeSectionRef.current);
      holder.userData = {
        zoneId: inst.id,
        zoneKind: inst.kind,
        sectionId: inst.sectionId ?? 'root',
      };
      placedZonesGroup.add(holder);
      return holder;
    };
    mountZoneInstanceRef.current = (inst) => { mountZoneInstance(inst); };

    const syncZonesGroup = (list: PlacedZoneInstance[]) => {
      const keep = new Set(list.map(z => z.id));
      for (let i = placedZonesGroup.children.length - 1; i >= 0; i--) {
        const child = placedZonesGroup.children[i];
        if (!keep.has(child.userData?.zoneId)) {
          disposeObjectTree(child);
          placedZonesGroup.remove(child);
        }
      }
    };
    syncZonesGroupRef.current = syncZonesGroup;

    updateZoneLiveVisualRef.current = (inst: PlacedZoneInstance) => {
      mountZoneInstance(inst);
    };

    const deletePlacedZone = (inst: PlacedZoneInstance) => {
      let nextChunks = placedChunksRef.current;
      let nextZones = placedZonesRef.current;
      if (inst.portalId) {
        const unlinked = unlinkPortalEndpoint(inst.id, nextChunks, nextZones);
        nextChunks = unlinked.placedChunks;
        nextZones = unlinked.placedZones;
        placedChunksRef.current = nextChunks;
        setPlacedChunks(nextChunks);
        setItem(CHUNK_PLACEMENTS_KEY, nextChunks).catch(err => console.warn('chunk save failed:', err));
      }
      const remaining = nextZones.filter(z => z.id !== inst.id);
      placedZonesRef.current = remaining;
      setPlacedZones(remaining);
      setSelectedZoneId(prev => (prev === inst.id ? null : prev));
      syncZonesGroup(remaining);
      setItem(ZONE_PLACEMENTS_KEY, remaining).catch(err => console.warn('zone save failed:', err));
      refreshLinkHighlightsRef.current?.();
      playTactileSfx('click');
    };
    removePlacedZoneByIdRef.current = (id: string) => {
      const inst = placedZonesRef.current.find(z => z.id === id);
      if (inst) deletePlacedZone(inst);
    };

    const findPlacedZoneAtEvent = (e: MouseEvent): { inst: PlacedZoneInstance } | null => {
      if (placedZonesRef.current.length === 0) return null;
      const rect = renderer.domElement.getBoundingClientRect();
      mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(mouse, camera);
      const visibleChildren = placedZonesGroup.children.filter(c => c.visible);
      if (visibleChildren.length === 0) return null;
      const hits = raycaster.intersectObjects(visibleChildren, true);
      for (const h of hits) {
        let obj: THREE.Object3D | null = h.object;
        while (obj && !obj.userData?.zoneId) obj = obj.parent;
        if (!obj) continue;
        const inst = placedZonesRef.current.find(z => z.id === obj!.userData.zoneId);
        if (inst) return { inst };
      }
      return null;
    };

    // -----------------------------------------------------------------------
    // Placed 3D light sources (lanterns, torches, campfires, arcane, crystals)
    // -----------------------------------------------------------------------
    const mountLightInstance = (inst: PlacedLightInstance) => {
      for (let i = placedLightsGroup.children.length - 1; i >= 0; i--) {
        const existing = placedLightsGroup.children[i];
        if (existing.userData?.lightId === inst.id) {
          disposeObjectTree(existing);
          placedLightsGroup.remove(existing);
        }
      }
      const holder = new THREE.Group();
      holder.name = `PlacedLight_${inst.kind}_${inst.id}`;
      const visual = buildLightVisualGroup(inst, {
        isPlayMode: playModeRef.current,
        isSelected: !playModeRef.current && selectedLightIdRef.current === inst.id,
      });
      visual.position.y = getPickPlaneY();
      holder.add(visual);
      holder.position.set(inst.worldX, 0, inst.worldZ);
      holder.visible = (inst.sectionId ?? 'root') === activeSectionRef.current;
      holder.userData = {
        lightId: inst.id,
        lightKind: inst.kind,
        sectionId: inst.sectionId ?? 'root',
        phase: hashStringPhase(inst.id),
      };
      placedLightsGroup.add(holder);
      return holder;
    };
    updateLightLiveVisualRef.current = (inst: PlacedLightInstance) => {
      mountLightInstance(inst);
    };

    const syncLightsGroup = (list: PlacedLightInstance[]) => {
      const keep = new Set(list.map(l => l.id));
      for (let i = placedLightsGroup.children.length - 1; i >= 0; i--) {
        const child = placedLightsGroup.children[i];
        if (!keep.has(child.userData?.lightId)) {
          disposeObjectTree(child);
          placedLightsGroup.remove(child);
        }
      }
    };
    syncLightsGroupRef.current = syncLightsGroup;

    const refreshLightVisualSelection = () => {
      for (const l of placedLightsRef.current) {
        mountLightInstance(l);
      }
    };
    refreshLightVisualSelectionRef.current = refreshLightVisualSelection;

    const deletePlacedLight = (inst: PlacedLightInstance) => {
      const remaining = placedLightsRef.current.filter(l => l.id !== inst.id);
      placedLightsRef.current = remaining;
      setPlacedLights(remaining);
      setSelectedLightId(prev => (prev === inst.id ? null : prev));
      syncLightsGroup(remaining);
      setItem(LIGHT_PLACEMENTS_KEY, remaining).catch(err => console.warn('light save failed:', err));
      playTactileSfx('click');
    };
    removePlacedLightByIdRef.current = (id: string) => {
      const inst = placedLightsRef.current.find(l => l.id === id);
      if (inst) deletePlacedLight(inst);
    };

    const findPlacedLightAtEvent = (e: MouseEvent): { inst: PlacedLightInstance } | null => {
      if (playModeRef.current || placedLightsRef.current.length === 0) return null;
      const rect = renderer.domElement.getBoundingClientRect();
      mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(mouse, camera);
      const visibleChildren = placedLightsGroup.children.filter(c => c.visible);
      if (visibleChildren.length === 0) return null;
      const hits = raycaster.intersectObjects(visibleChildren, true);
      for (const h of hits) {
        let obj: THREE.Object3D | null = h.object;
        while (obj && !obj.userData?.lightId) obj = obj.parent;
        if (!obj) continue;
        const inst = placedLightsRef.current.find(l => l.id === obj!.userData.lightId);
        if (inst) return { inst };
      }
      return null;
    };

    // -----------------------------------------------------------------------
    // Placed NPC & enemy characters (idle figures on walkable sub-tiles)
    // -----------------------------------------------------------------------

    const resolveNpcClipOverrides = (inst: PlacedNpcInstance): Partial<Record<BattleClipKey, string>> | undefined => {
      const libEntry = npcLibraryRef.current.find(e => e.id === inst.libraryId);
      const linkedChar = inst.characterId
        ? charactersRef.current.find(c => c.id === inst.characterId)
        : undefined;
      const linkedEnemyTpl = inst.enemyTemplateId
        ? enemiesRef.current.find(e => e.id === inst.enemyTemplateId)
        : undefined;
      if (!libEntry?.model3dClips && !linkedChar?.model3dClips && !linkedEnemyTpl?.model3dClips) {
        return undefined;
      }
      return { ...libEntry?.model3dClips, ...linkedChar?.model3dClips, ...linkedEnemyTpl?.model3dClips };
    };

    const crossFadeNpcClip = (holder: THREE.Object3D, clipName: string | undefined, fadeSec = 0.22) => {
      const ud = holder.userData;
      const mixer = ud?.mixer as THREE.AnimationMixer | null | undefined;
      const clips = ud?.clips as THREE.AnimationClip[] | undefined;
      if (!mixer || !clips || clips.length === 0 || !clipName) return;
      if (ud.activeClipName === clipName && ud.idleAction?.isRunning?.()) return;
      const clip = clips.find(c => c.name === clipName);
      if (!clip) return;
      const nextAction = mixer.clipAction(clip);
      nextAction.enabled = true;
      nextAction.reset();
      nextAction.setLoop(THREE.LoopRepeat, Infinity);
      nextAction.clampWhenFinished = false;
      nextAction.setEffectiveTimeScale(1);
      nextAction.setEffectiveWeight(1);
      const prevAction = ud.idleAction as THREE.AnimationAction | null | undefined;
      if (prevAction && prevAction !== nextAction && fadeSec > 0) {
        prevAction.crossFadeTo(nextAction, fadeSec, false);
      } else if (prevAction && prevAction !== nextAction) {
        prevAction.stop();
      }
      nextAction.play();
      ud.idleAction = nextAction;
      ud.activeClipName = clipName;
    };

    const applyNpcBehaviorVisual = (inst: PlacedNpcInstance, opts?: { instant?: boolean }) => {
      const holder = placedNpcsGroup.children.find(ch => ch.userData?.npcId === inst.id);
      if (!holder) return;
      const ud = holder.userData;
      const clips = (ud.clips as THREE.AnimationClip[] | undefined) ?? [];
      const exploreClips = resolveNpcExploreClips(
        clips.map(c => c.name),
        resolveNpcClipOverrides(inst),
        inst
      );
      ud.exploreClips = exploreClips;

      const mode = getNpcBehaviorMode(inst);
      const sx = mode === 'sit' ? (inst.sitOffsetX ?? 0) : 0;
      const sy = mode === 'sit' ? (inst.sitOffsetY ?? 0) : 0;
      const sz = mode === 'sit' ? (inst.sitOffsetZ ?? 0) : 0;
      const instScale = clampNpcScale(inst.scale);

      const inner = ud.innerAdjuster as THREE.Group | undefined;
      const baseInnerPos = ud.baseInnerPos as THREE.Vector3 | undefined;
      const baseNormScale = ud.baseNormScale as number | undefined;
      if (inner && baseInnerPos) {
        inner.position.set(baseInnerPos.x + sx, baseInnerPos.y + sy, baseInnerPos.z + sz);
      }
      if (inner && typeof baseNormScale === 'number' && Number.isFinite(baseNormScale)) {
        inner.scale.setScalar(baseNormScale * instScale);
      }
      const shadowMesh = ud.shadowMesh as THREE.Mesh | undefined;
      if (shadowMesh) {
        const shadowBaseY = (shadowMesh.userData?.baseY as number | undefined) ?? shadowMesh.position.y;
        shadowMesh.position.set(sx, shadowBaseY, sz);
        shadowMesh.scale.setScalar(instScale);
      }
      const marker = ud.questMarker as THREE.Sprite | null | undefined;
      if (marker) {
        marker.position.x = sx;
        marker.position.z = sz;
        marker.userData.sitOffsetY = sy;
        const surfaceY = (ud.surfaceY as number | undefined) ?? getPickPlaneY();
        const charScale = (ud.charScale as number | undefined) ?? 1.0;
        const charOffsetY = (ud.charOffsetY as number | undefined) ?? 0.0;
        const nextMarkerBaseY = surfaceY + Math.max(2.35, 1.85 * charScale * instScale + 0.65) + Math.max(0, charOffsetY);
        marker.userData.baseY = nextMarkerBaseY;
        marker.position.y = nextMarkerBaseY + sy;
      }

      if (!playModeRef.current || !isNpcMobileBehavior(inst)) {
        npcRuntimeMapRef.current.delete(inst.id);
        if (!playModeRef.current) {
          holder.position.set(inst.col * BLENDER_TILE_SIZE, 0, inst.row * BLENDER_TILE_SIZE);
          holder.rotation.y = (inst.rotationY * Math.PI) / 180;
        }
      } else if (!npcRuntimeMapRef.current.has(inst.id)) {
        npcRuntimeMapRef.current.set(inst.id, createNpcRuntimeState(inst, BLENDER_TILE_SIZE));
      }

      const restClip = resolveNpcRestingClip(exploreClips, mode);
      crossFadeNpcClip(holder, restClip, opts?.instant ? 0 : 0.22);
    };
    syncNpcBehaviorVisualRef.current = (inst) => applyNpcBehaviorVisual(inst);

    const syncAllNpcBehaviorVisuals = () => {
      for (const inst of placedNpcsRef.current) {
        applyNpcBehaviorVisual(inst);
      }
    };
    syncAllNpcBehaviorVisualsRef.current = syncAllNpcBehaviorVisuals;

    const resetNpcRuntimes = () => {
      npcRuntimeMapRef.current.clear();
      for (const inst of placedNpcsRef.current) {
        const holder = placedNpcsGroup.children.find(ch => ch.userData?.npcId === inst.id);
        if (holder) {
          holder.position.set(inst.col * BLENDER_TILE_SIZE, 0, inst.row * BLENDER_TILE_SIZE);
          holder.rotation.y = (inst.rotationY * Math.PI) / 180;
        }
        if (playModeRef.current && isNpcMobileBehavior(inst) && !isEnemyGone(inst)) {
          npcRuntimeMapRef.current.set(inst.id, createNpcRuntimeState(inst, BLENDER_TILE_SIZE));
        }
        applyNpcBehaviorVisual(inst, { instant: true });
      }
    };
    resetNpcRuntimesRef.current = resetNpcRuntimes;

    const restoreNpcBehaviorsAfterBattle = () => {
      for (const inst of placedNpcsRef.current) {
        if (isEnemyGone(inst)) {
          npcRuntimeMapRef.current.delete(inst.id);
          continue;
        }
        const holder = placedNpcsGroup.children.find(ch => ch.userData?.npcId === inst.id);
        if (!holder) continue;
        // Re-sync resting pose & any seated fine-tuning offset cleared during battle
        holder.userData.activeClipName = undefined;
        applyNpcBehaviorVisual(inst, { instant: false });
        if (playModeRef.current && isNpcMobileBehavior(inst)) {
          const curCol = Math.round(holder.position.x / BLENDER_TILE_SIZE);
          const curRow = Math.round(holder.position.z / BLENDER_TILE_SIZE);
          const rt = npcRuntimeMapRef.current.get(inst.id) ?? createNpcRuntimeState(inst, BLENDER_TILE_SIZE);
          rt.tile = { col: curCol, row: curRow };
          rt.worldX = holder.position.x;
          rt.worldZ = holder.position.z;
          rt.facingAngle = holder.rotation.y;
          rt.targetFacingAngle = holder.rotation.y;
          rt.phase = 'idle_wait';
          rt.path = [];
          rt.nextStep = null;
          rt.waitRemaining = 1.2;
          npcRuntimeMapRef.current.set(inst.id, rt);
        }
      }
    };
    restoreNpcBehaviorsAfterBattleRef.current = restoreNpcBehaviorsAfterBattle;

    // Mount one NPC/enemy GLB on a sub-tile of the dungeon (idle / sit / mobile behavior)
    const mountNpcInstance = (inst: PlacedNpcInstance, gltf: { scene: THREE.Group; animations: THREE.AnimationClip[] }) => {
      // Remove any existing holder with the same npcId before remounting (e.g. after move)
      for (let i = placedNpcsGroup.children.length - 1; i >= 0; i--) {
        if (placedNpcsGroup.children[i].userData?.npcId === inst.id) {
          placedNpcsGroup.remove(placedNpcsGroup.children[i]);
        }
      }
      const linkedChar = inst.characterId
        ? charactersRef.current.find(c => c.id === inst.characterId)
        : undefined;
      const linkedEnemyTpl = inst.enemyTemplateId
        ? enemiesRef.current.find(e => e.id === inst.enemyTemplateId)
        : undefined;
      const holder = new THREE.Group();
      holder.name = `PlacedNpc_${inst.id}`;
      // Clone via SkeletonUtils: AnimationMixer works on skinned clones too
      const model = cloneSkeleton(gltf.scene) as THREE.Group;
      // Same material fix-up as the player character
      model.traverse((child: any) => {
        if (child.isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
          child.frustumCulled = false;
          const mats = Array.isArray(child.material) ? child.material : [child.material];
          mats.forEach((m: any) => {
            if (m) {
              if ('roughness' in m) m.roughness = 0.72;
              if ('metalness' in m) m.metalness = 0.08;
            }
          });
        }
      });
      sanitizeCharacterMaterials(model);
      ensureUniqueMaterials(model);

      // Bottom-center pivot + approx. player height (1.85m), adjusted by enemy template / character transform
      const box = computeCharacterBounds(model);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const baseScale = size.y > 0.001 ? 1.85 / size.y : 1.0;
      const charScale = linkedEnemyTpl?.model3dScale ?? linkedChar?.model3dScale ?? 1.0;
      const baseNormScale = baseScale * charScale;
      const instScale = clampNpcScale(inst.scale);
      const charOffsetY = linkedEnemyTpl?.model3dOffsetY ?? linkedChar?.model3dOffsetY ?? 0.0;
      const charRotY = ((linkedEnemyTpl?.model3dRotationY ?? linkedChar?.model3dRotationY ?? 0) * Math.PI) / 180;
      model.position.set(-center.x, -box.min.y, -center.z);
      const inner = new THREE.Group();
      inner.name = 'NpcInnerAdjuster';
      inner.add(model);
      inner.scale.setScalar(baseNormScale * instScale);
      inner.rotation.y = charRotY;
      holder.add(inner);

      const surfaceY = getPickPlaneY();
      holder.position.set(inst.col * BLENDER_TILE_SIZE, 0, inst.row * BLENDER_TILE_SIZE);

      // Small grounded shadow disc (same style as the player character)
      const shadowMesh = new THREE.Mesh(
        new THREE.CircleGeometry(0.42, 24),
        new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.4, depthWrite: false })
      );
      shadowMesh.rotation.x = -Math.PI / 2;
      shadowMesh.position.y = surfaceY + 0.02;
      shadowMesh.scale.setScalar(instScale);
      shadowMesh.userData = { baseY: surfaceY + 0.02 };
      holder.add(shadowMesh);
      // Lift the model to the floor surface height (+ optional character Y offset)
      const baseInnerPos = new THREE.Vector3(0, surfaceY + charOffsetY, 0);
      inner.position.copy(baseInnerPos);

      // Floating golden '!' story-event indicator for neutral NPCs in Play Mode
      let questMarker: THREE.Sprite | null = null;
      if (inst.kind !== 'enemy') {
        questMarker = createStoryQuestMarkerSprite();
        const markerBaseY = surfaceY + Math.max(2.35, 1.85 * charScale * instScale + 0.65) + Math.max(0, charOffsetY);
        questMarker.position.set(0, markerBaseY, 0);
        questMarker.userData = { baseY: markerBaseY, sitOffsetY: 0 };
        questMarker.visible =
          playModeRef.current &&
          resolvePlayableSceneForNpc(inst, scenesRef.current, rpgStateRef.current) !== null;
        holder.add(questMarker);
      }

      holder.rotation.y = (inst.rotationY * Math.PI) / 180;
      holder.visible = (inst.sectionId ?? 'root') === activeSectionRef.current && !isEnemyGone(inst);
      const cleanClips = stripRootMotion(gltf.animations || [], model);
      const exploreClips = resolveNpcExploreClips(
        cleanClips.map(c => c.name),
        resolveNpcClipOverrides(inst),
        inst
      );
      const mixer = cleanClips.length > 0 ? new THREE.AnimationMixer(model) : null;
      holder.userData = {
        npcId: inst.id,
        libraryId: inst.libraryId,
        npcKind: inst.kind,
        sectionId: inst.sectionId ?? 'root',
        questMarker,
        innerAdjuster: inner,
        baseInnerPos,
        baseNormScale,
        charScale,
        charOffsetY,
        surfaceY,
        shadowMesh,
        exploreClips,
        activeClipName: undefined as string | undefined,
        // Battle: stripped animation access for attack / hit / dizzy / defeat clips
        clips: cleanClips,
        mixer,
        idleAction: null as THREE.AnimationAction | null
      };
      placedNpcsGroup.add(holder);
      setBattleWeaponsVisible(holder, false);

      if (mixer) {
        npcMixersRef.current = [
          ...npcMixersRef.current.filter(x => x.id !== inst.id),
          { id: inst.id, mixer }
        ];
      }

      // Initialize behavior pose (idle / sit / custom clip), sit offset, and Play Mode runtime state
      applyNpcBehaviorVisual(inst, { instant: true });

      // Async retargeting of global 3D Animation Library assets using the clean un-animated gltf.scene
      const animAssets = globalAnimAssetsRef.current;
      if (animAssets.length > 0 && hasCompatibleHumanoidRig(gltf.scene)) {
        void buildRetargetedClipsForModel(gltf.scene, animAssets)
          .then((rawGlobalClips) => {
            if (rawGlobalClips.length === 0) return;
            if (!placedNpcsGroup.children.includes(holder)) return;
            const cleanGlobal = stripRootMotion(rawGlobalClips, model);
            const existingClips = (holder.userData.clips as THREE.AnimationClip[] | undefined) ?? [];
            const existingNames = new Set(existingClips.map((c) => c.name));
            const appended = cleanGlobal.filter((c) => !existingNames.has(c.name));
            if (appended.length === 0) return;
            holder.userData.clips = [...existingClips, ...appended];
            if (!holder.userData.mixer) {
              const nextMixer = new THREE.AnimationMixer(model);
              holder.userData.mixer = nextMixer;
              npcMixersRef.current = [
                ...npcMixersRef.current.filter((x) => x.id !== inst.id),
                { id: inst.id, mixer: nextMixer },
              ];
            }
            const latestInst = placedNpcsRef.current.find((p) => p.id === inst.id) ?? inst;
            applyNpcBehaviorVisual(latestInst, { instant: true });
            setNpcClipsRevision((r) => r + 1);
          })
          .catch((err) => console.warn('[NPC] Global animation retargeting failed:', err));
      }

      return holder;
    };

    // Update golden '!' marker visibility across all placed neutral NPCs (Play Mode)
    const refreshStoryMarkers = () => {
      for (const child of placedNpcsGroup.children) {
        const marker = child.userData?.questMarker as THREE.Sprite | null | undefined;
        if (!marker) continue;
        if (!playModeRef.current) {
          marker.visible = false;
          continue;
        }
        const npcId = child.userData?.npcId as string | undefined;
        const inst = npcId ? placedNpcsRef.current.find(n => n.id === npcId) : undefined;
        marker.visible = !!inst && resolvePlayableSceneForNpc(inst, scenesRef.current, rpgStateRef.current) !== null;
      }
    };
    refreshStoryMarkersRef.current = refreshStoryMarkers;

    // Remove scene children whose npc id is no longer in the list
    const syncNpcGroup = (list: PlacedNpcInstance[]) => {
      const keep = new Set(list.map(i => i.id));
      for (let i = placedNpcsGroup.children.length - 1; i >= 0; i--) {
        const child = placedNpcsGroup.children[i] as THREE.Group;
        if (!keep.has(child.userData?.npcId)) {
          placedNpcsGroup.remove(child);
        }
      }
      // Stop updating mixers and runtimes of removed instances
      npcMixersRef.current = npcMixersRef.current.filter(x => keep.has(x.id));
      for (const id of npcRuntimeMapRef.current.keys()) {
        if (!keep.has(id)) npcRuntimeMapRef.current.delete(id);
      }
    };
    syncNpcGroupRef.current = syncNpcGroup;

    // Delete one placed character immediately (used by the Remove mode)
    const deletePlacedNpc = (inst: PlacedNpcInstance) => {
      const next = placedNpcsRef.current.filter(p => p.id !== inst.id);
      placedNpcsRef.current = next;
      setPlacedNpcs(next);
      syncNpcGroup(next);
      setItem(NPC_PLACEMENTS_KEY, next).catch(err => console.warn('npc placement save failed:', err));
      playTactileSfx('click');
    };
    // Exposed for the quick settings panel (Phase 3)
    removePlacedNpcByIdRef.current = (id: string) => {
      const inst = placedNpcsRef.current.find(p => p.id === id);
      if (inst) deletePlacedNpc(inst);
    };

    // Raycast against placed characters, resolves the owning instance
    const findPlacedNpcAtEvent = (e: MouseEvent): { inst: PlacedNpcInstance } | null => {
      if (placedNpcsRef.current.length === 0) return null;
      const rect = renderer.domElement.getBoundingClientRect();
      mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(mouse, camera);
      const visibleNpcs = placedNpcsGroup.children.filter(c => c.visible);
      if (visibleNpcs.length === 0) return null;
      const hits = raycaster.intersectObjects(visibleNpcs, true);
      for (const h of hits) {
        let obj: THREE.Object3D | null = h.object;
        while (obj && !obj.userData?.npcId) obj = obj.parent;
        if (!obj) continue;
        const inst = placedNpcsRef.current.find(p => p.id === obj!.userData.npcId);
        if (inst) return { inst };
      }
      return null;
    };

    // -----------------------------------------------------------------------
    // Edit modes for placed chunks, props & characters: pick up & move, or delete
    // -----------------------------------------------------------------------
    let moveSession: { inst: PlacedChunkInstance; gltfScene: THREE.Group } | null = null;
    // Carried freely placed building/prop
    let propMoveSession: { inst: PlacedPropInstance; gltfScene: THREE.Group } | null = null;
    // Carried placed character (same pattern as the chunk move session)
    let npcMoveSession: { inst: PlacedNpcInstance; gltfScene: THREE.Group; animations: THREE.AnimationClip[] } | null = null;
    // Carried freely placed invisible zone
    let zoneMoveSession: { inst: PlacedZoneInstance } | null = null;
    // Carried freely placed 3D light source
    let lightMoveSession: { inst: PlacedLightInstance } | null = null;

    // Puts a carried chunk back on its original cell (aborted move)
    const restoreMoveSession = () => {
      const src = moveSession;
      if (!src) return;
      moveSession = null;
      placeChunkInstance(src.inst, src.gltfScene);
      const back = [...placedChunksRef.current, src.inst];
      placedChunksRef.current = back;
      setPlacedChunks(back);
      if (src.inst.type === 'floor') refreshWalkableTiles();
      else refreshBlockedEdges();
    };

    // Puts a carried building/prop back at its original position (aborted move)
    const restorePropMoveSession = () => {
      const src = propMoveSession;
      if (!src) return;
      propMoveSession = null;
      mountPropInstance(src.inst, src.gltfScene);
      const back = [...placedPropsRef.current, src.inst];
      placedPropsRef.current = back;
      setPlacedProps(back);
    };

    // Puts a carried character back on its original tile (aborted move)
    const restoreNpcMoveSession = () => {
      const src = npcMoveSession;
      if (!src) return;
      npcMoveSession = null;
      mountNpcInstance(src.inst, { scene: src.gltfScene, animations: src.animations });
      const back = [...placedNpcsRef.current, src.inst];
      placedNpcsRef.current = back;
      setPlacedNpcs(back);
    };

    // Puts a carried invisible zone back at its original position (aborted move)
    const restoreZoneMoveSession = () => {
      const src = zoneMoveSession;
      if (!src) return;
      zoneMoveSession = null;
      mountZoneInstance(src.inst);
      const back = [...placedZonesRef.current, src.inst];
      placedZonesRef.current = back;
      setPlacedZones(back);
    };

    // Puts a carried 3D light source back at its original position (aborted move)
    const restoreLightMoveSession = () => {
      const src = lightMoveSession;
      if (!src) return;
      lightMoveSession = null;
      mountLightInstance(src.inst);
      const back = [...placedLightsRef.current, src.inst];
      placedLightsRef.current = back;
      setPlacedLights(back);
    };

    // Shared restore for every abort path (chunks, props, zones, lights AND characters)
    const restoreActiveMove = () => {
      restoreMoveSession();
      restorePropMoveSession();
      restoreNpcMoveSession();
      restoreZoneMoveSession();
      restoreLightMoveSession();
    };
    restoreMoveRef.current = restoreActiveMove;

    const startZoneMoveSession = (inst: PlacedZoneInstance) => {
      restoreActiveMove();
      setSelectedZoneId(null);
      zoneMoveSession = { inst };
      const next = placedZonesRef.current.filter(z => z.id !== inst.id);
      placedZonesRef.current = next;
      setPlacedZones(next);
      syncZonesGroup(next);
      ghostRotationRef.current = inst.rotationY;
      ghostScaleRef.current = 1.0;
      ghostOffsetYRef.current = inst.offsetY ?? 0;
      const ghostVisual = buildZoneVisualGroup(inst, { isPlayMode: false });
      const libId = inst.kind === 'portal' ? 'zone_portal' : 'zone_event';
      placementSceneRef.current = {
        type: 'zone',
        libId,
        gltfScene: ghostVisual,
        moveZoneId: inst.id,
        zoneKind: inst.kind,
        zoneWidth: inst.width,
        zoneDepth: inst.depth,
        zoneHeight: inst.height,
        zoneTriggerMode: inst.triggerMode,
      };
      setPlacementMode({
        type: 'zone',
        libId,
        fileName: inst.label?.trim() || (inst.kind === 'portal' ? 'Portal-Zone' : 'Ereignis-Zone'),
        rotationY: inst.rotationY,
        moveZoneId: inst.id,
      });
      applyGhostRef.current?.();
      playTactileSfx('success');
    };
    startZoneMoveByIdRef.current = (id: string) => {
      const inst = placedZonesRef.current.find(z => z.id === id);
      if (inst) startZoneMoveSession(inst);
    };

    const startLightMoveSession = (inst: PlacedLightInstance) => {
      restoreActiveMove();
      setSelectedLightId(null);
      lightMoveSession = { inst };
      const next = placedLightsRef.current.filter(l => l.id !== inst.id);
      placedLightsRef.current = next;
      setPlacedLights(next);
      syncLightsGroup(next);
      ghostRotationRef.current = 0;
      ghostScaleRef.current = 1.0;
      ghostOffsetYRef.current = 0;
      const ghostVisual = buildLightVisualGroup(inst, { isPlayMode: false, isGhost: true });
      const libId = `light_${inst.kind}`;
      placementSceneRef.current = {
        type: 'light',
        libId,
        gltfScene: ghostVisual,
        moveLightId: inst.id,
        lightKind: inst.kind,
        lightConfig: inst,
      };
      setPlacementMode({
        type: 'light',
        libId,
        fileName: inst.label?.trim() || LIGHT_PRESETS[inst.kind]?.label || 'Lichtquelle',
        rotationY: 0,
        moveLightId: inst.id,
      });
      applyGhostRef.current?.();
      playTactileSfx('success');
    };
    startLightMoveByIdRef.current = (id: string) => {
      const inst = placedLightsRef.current.find(l => l.id === id);
      if (inst) startLightMoveSession(inst);
    };

    // Raycast against placed chunk copies, resolves the owning instance
    const findPlacedChunkAtEvent = (e: MouseEvent): { inst: PlacedChunkInstance } | null => {
      if (placedChunksRef.current.length === 0) return null;
      const rect = renderer.domElement.getBoundingClientRect();
      mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(mouse, camera);
      const visibleChunks = placedChunksGroup.children.filter(c => c.visible);
      if (visibleChunks.length === 0) return null;
      const hits = raycaster.intersectObjects(visibleChunks, true);
      for (const h of hits) {
        let obj: THREE.Object3D | null = h.object;
        while (obj && !obj.userData?.instanceId) obj = obj.parent;
        if (!obj) continue;
        const inst = placedChunksRef.current.find(p => p.id === obj!.userData.instanceId);
        if (inst) return { inst };
      }
      return null;
    };

    // Delete one placed chunk copy immediately
    const deletePlacedChunk = (inst: PlacedChunkInstance) => {
      // Free the partner (3D door OR portal zone) of a linked portal door
      let nextChunks = placedChunksRef.current;
      if (inst.portalId) {
        const unlinked = unlinkPortalEndpoint(inst.id, nextChunks, placedZonesRef.current);
        nextChunks = unlinked.placedChunks;
        placedZonesRef.current = unlinked.placedZones;
        setPlacedZones(unlinked.placedZones);
        setItem(ZONE_PLACEMENTS_KEY, unlinked.placedZones).catch(err => console.warn('zone save failed:', err));
      }
      const next = nextChunks.filter(p => p.id !== inst.id);
      placedChunksRef.current = next;
      setPlacedChunks(next);
      syncPlacedGroup(next);
      setItem(CHUNK_PLACEMENTS_KEY, next).catch(err => console.warn('placement save failed:', err));
      if (inst.type === 'floor') refreshWalkableTiles();
      else refreshBlockedEdges();
      refreshLinkHighlightsRef.current?.();
      playTactileSfx('click');
    };

    // Pick a placed chunk up: it follows the cursor as ghost until the next
    // click commits the new position. ESC / Right click restores the original.
    const startMoveSession = async (inst: PlacedChunkInstance) => {
      const entry = findChunkEntry(inst.libraryId);
      const entryRef = entry?.assetId || entry?.dataBase64;
      if (!entry || !entryRef) return;
      setIsLoadingModel(true);
      setLoadingMessage(`Chunk wird aufgenommen: "${entry.fileName}"...`);
      try {
        const requestToken = ++placementRequestSeqRef.current;
        const buffer = await loadGlbArrayBuffer(entryRef);
        if (!buffer) {
          if (requestToken === placementRequestSeqRef.current) setIsLoadingModel(false);
          return;
        }
        createGLTFLoader().parse(buffer, '', (gltf) => {
          // The user switched to something else while the file was parsing
          if (requestToken !== placementRequestSeqRef.current) {
            setIsLoadingModel(false);
            return;
          }
          setIsLoadingModel(false);
          restoreActiveMove(); // safety: never carry two things at once
          moveSession = { inst, gltfScene: gltf.scene };
          const next = placedChunksRef.current.filter(p => p.id !== inst.id);
          placedChunksRef.current = next;
          setPlacedChunks(next);
          syncPlacedGroup(next);
          // Removed floor extends/shortens the walkable grid at once; walls/doors update blocked edges
          if (inst.type === 'floor') refreshWalkableTiles();
          else refreshBlockedEdges();
          ghostRotationRef.current = inst.rotationY;
          placementSceneRef.current = { type: inst.type, libId: entry.id, gltfScene: gltf.scene };
          setPlacementMode({
            type: inst.type,
            libId: entry.id,
            fileName: entry.fileName,
            rotationY: inst.rotationY,
            moveInstanceId: inst.id
          });
          applyGhostRef.current?.();
          playTactileSfx('success');
        }, () => {
          console.error('Chunk GLTF parse error (move)');
          setIsLoadingModel(false);
        });
      } catch (err: any) {
        console.error('Chunk file read error (move):', err);
        setIsLoadingModel(false);
      }
    };

    // Pick a placed building/prop up: follows cursor freely on floor until clicked
    const startPropMoveSession = async (inst: PlacedPropInstance) => {
      const entry = findChunkEntry(inst.libraryId);
      const entryRef = entry?.assetId || entry?.dataBase64;
      if (!entry || !entryRef) return;
      setSelectedPropId(null);
      setIsLoadingModel(true);
      setLoadingMessage(`Objekt wird aufgenommen: "${entry.fileName}"...`);
      try {
        const requestToken = ++placementRequestSeqRef.current;
        const buffer = await loadGlbArrayBuffer(entryRef);
        if (!buffer) {
          if (requestToken === placementRequestSeqRef.current) setIsLoadingModel(false);
          return;
        }
        createGLTFLoader().parse(buffer, '', (gltf) => {
          if (requestToken !== placementRequestSeqRef.current) {
            setIsLoadingModel(false);
            return;
          }
          setIsLoadingModel(false);
          restoreActiveMove();
          propMoveSession = { inst, gltfScene: gltf.scene };
          const next = placedPropsRef.current.filter(p => p.id !== inst.id);
          placedPropsRef.current = next;
          setPlacedProps(next);
          syncPropsGroup(next);
          ghostRotationRef.current = inst.rotationY;
          ghostScaleRef.current = inst.scale ?? 1.0;
          ghostOffsetYRef.current = inst.offsetY ?? 0.0;
          placementSceneRef.current = {
            type: inst.kind,
            libId: entry.id,
            gltfScene: gltf.scene,
            movePropId: inst.id,
          };
          setPlacementMode({
            type: inst.kind,
            libId: entry.id,
            fileName: entry.fileName,
            rotationY: inst.rotationY,
            scale: inst.scale ?? 1.0,
            movePropId: inst.id,
          });
          applyGhostRef.current?.();
          playTactileSfx('success');
        }, () => {
          console.error('Prop GLTF parse error (move)');
          setIsLoadingModel(false);
        });
      } catch (err: any) {
        console.error('Prop file read error (move):', err);
        setIsLoadingModel(false);
      }
    };
    startPropMoveByIdRef.current = (id: string) => {
      const inst = placedPropsRef.current.find(p => p.id === id);
      if (inst) void startPropMoveSession(inst);
    };

    // Pick a placed character up: it follows the cursor as ghost until the next
    // click commits the new tile. ESC / Right click restores the original tile.
    const startNpcMoveSession = async (inst: PlacedNpcInstance) => {
      // Library entry first, Bestiary / project character fallback
      const source = await resolveNpcSourceData(inst.libraryId, inst.characterId, inst.enemyTemplateId);
      if (!source) {
        playTactileSfx('hover');
        return;
      }
      setSelectedNpcId(null);
      if (patrolEditNpcIdRef.current === inst.id) {
        patrolEditNpcIdRef.current = null;
        patrolHoverTileRef.current = null;
        setPatrolEditNpcId(null);
      }
      setIsLoadingModel(true);
      setLoadingMessage(`Figur wird aufgenommen: "${source.fileName}"...`);
      try {
        const requestToken = ++placementRequestSeqRef.current;
        const buffer = await loadGlbArrayBuffer(source.assetRef);
        if (!buffer) {
          if (requestToken === placementRequestSeqRef.current) setIsLoadingModel(false);
          return;
        }
        createGLTFLoader().parse(buffer, '', (gltf) => {
          // The user switched to something else while the file was parsing
          if (requestToken !== placementRequestSeqRef.current) {
            setIsLoadingModel(false);
            return;
          }
          setIsLoadingModel(false);
          restoreActiveMove(); // safety: never carry two things at once
          const initScale = clampNpcScale(inst.scale);
          npcMoveSession = { inst, gltfScene: gltf.scene, animations: gltf.animations || [] };
          const next = placedNpcsRef.current.filter(p => p.id !== inst.id);
          placedNpcsRef.current = next;
          setPlacedNpcs(next);
          syncNpcGroup(next);
          ghostRotationRef.current = inst.rotationY;
          ghostScaleRef.current = initScale;
          placementSceneRef.current = {
            type: inst.kind,
            libId: inst.libraryId,
            gltfScene: gltf.scene,
            animations: gltf.animations || [],
            characterId: inst.characterId,
            enemyTemplateId: inst.enemyTemplateId,
            moveNpcId: inst.id
          };
          setPlacementMode({
            type: inst.kind,
            libId: inst.libraryId,
            fileName: source.fileName,
            rotationY: inst.rotationY,
            scale: initScale,
            moveNpcId: inst.id
          });
          applyGhostRef.current?.();
          playTactileSfx('success');
        }, () => {
          console.error('Character GLTF parse error (move)');
          setIsLoadingModel(false);
        });
      } catch (err: any) {
        console.error('Character file read error (move):', err);
        setIsLoadingModel(false);
      }
    };
    startNpcMoveByIdRef.current = (id: string) => {
      const inst = placedNpcsRef.current.find(p => p.id === id);
      if (inst) void startNpcMoveSession(inst);
    };

    // Duplicate a placed NPC/enemy: enters placement mode with all settings, scale & rotation copied
    const startNpcDuplicateSession = async (inst: PlacedNpcInstance) => {
      const source = await resolveNpcSourceData(inst.libraryId, inst.characterId, inst.enemyTemplateId);
      if (!source) {
        playTactileSfx('hover');
        return;
      }
      setSelectedNpcId(null);
      if (patrolEditNpcIdRef.current) {
        patrolEditNpcIdRef.current = null;
        patrolHoverTileRef.current = null;
        setPatrolEditNpcId(null);
      }
      editModeRef.current = null;
      setEditMode(null);
      handleLinkModeChangedRef.current(false);
      setIsLoadingModel(true);
      setLoadingMessage(`Figur wird dupliziert: "${source.fileName}"...`);
      try {
        const requestToken = ++placementRequestSeqRef.current;
        const buffer = await loadGlbArrayBuffer(source.assetRef);
        if (!buffer) {
          if (requestToken === placementRequestSeqRef.current) setIsLoadingModel(false);
          return;
        }
        createGLTFLoader().parse(buffer, '', (gltf) => {
          if (requestToken !== placementRequestSeqRef.current) {
            setIsLoadingModel(false);
            return;
          }
          setIsLoadingModel(false);
          restoreActiveMove();
          const initScale = clampNpcScale(inst.scale);
          ghostRotationRef.current = inst.rotationY;
          ghostScaleRef.current = initScale;
          ghostOffsetYRef.current = 0;
          placementSceneRef.current = {
            type: inst.kind,
            libId: inst.libraryId,
            gltfScene: gltf.scene,
            animations: gltf.animations || [],
            characterId: inst.characterId,
            enemyTemplateId: inst.enemyTemplateId,
            duplicateNpcSource: inst,
          };
          setPlacementMode({
            type: inst.kind,
            libId: inst.libraryId,
            fileName: inst.npcName?.trim() || source.fileName,
            rotationY: inst.rotationY,
            scale: initScale,
          });
          applyGhostRef.current?.();
          playTactileSfx('success');
        }, () => {
          console.error('Character GLTF parse error (duplicate)');
          setIsLoadingModel(false);
        });
      } catch (err: any) {
        console.error('Character file read error (duplicate):', err);
        setIsLoadingModel(false);
      }
    };
    startNpcDuplicateByIdRef.current = (id: string) => {
      const inst = placedNpcsRef.current.find(p => p.id === id);
      if (inst) void startNpcDuplicateSession(inst);
    };

    // -----------------------------------------------------------------------
    // Dungeon sections
    // -----------------------------------------------------------------------

    // Only chunks, props, zones (and characters) of one section are visible at any time
    const applySectionVisibility = (sectionId: string) => {
      placedChunksGroup.children.forEach(child => {
        const childSect = (child.userData?.sectionId as string) ?? 'root';
        child.visible = childSect === sectionId;
      });
      placedPropsGroup.children.forEach(child => {
        const childSect = (child.userData?.sectionId as string) ?? 'root';
        child.visible = childSect === sectionId;
      });
      placedZonesGroup.children.forEach(child => {
        const zid = child.userData?.zoneId as string | undefined;
        const z = zid ? placedZonesRef.current.find(item => item.id === zid) : undefined;
        child.visible = z ? isZoneVisibleInCurrentMode(z, sectionId) : false;
      });
      placedLightsGroup.children.forEach(child => {
        const childSect = (child.userData?.sectionId as string) ?? 'root';
        child.visible = childSect === sectionId;
      });
      placedNpcsGroup.children.forEach(child => {
        const childSect = (child.userData?.sectionId as string) ?? 'root';
        const gone = isEnemyGone({ id: child.userData?.npcId, kind: child.userData?.npcKind });
        child.visible = childSect === sectionId && !gone;
      });
      // Base chunks permanently belong to the root section
      if (customFloorGroupRef.current) customFloorGroupRef.current.visible = sectionId === 'root';
      if (customWallGroupRef.current) customWallGroupRef.current.visible = sectionId === 'root';
      if (customDoorGroupRef.current) customDoorGroupRef.current.visible = sectionId === 'root';
    };

    // Recentre the camera on a world position (keeps iso angle + zoom)
    const refocusCamera = (worldPos: THREE.Vector3) => {
      const delta = new THREE.Vector3(worldPos.x - camTarget.x, 0, worldPos.z - camTarget.z);
      camera.position.add(delta);
      camTarget.set(worldPos.x, 0.45, worldPos.z);
      camera.lookAt(camTarget);
    };

    // Instantly place the character on a tile and turn away from an optional door/zone
    const teleportCharacterTo = (col: number, row: number, facingAngle: number | null) => {
      moveQueueRef.current = [];
      targetWorldPosRef.current = null;
      currentTileRef.current = { col, row };
      setCharacterCoord({ col, row });
      const pos = getTileWorldPos(col, row);
      characterPosRef.current.set(pos.x, pos.y, pos.z);
      if (characterRootRef.current) {
        characterRootRef.current.position.set(pos.x, pos.y, pos.z);
        if (facingAngle !== null) {
          targetFacingAngleRef.current = facingAngle;
          currentFacingAngleRef.current = facingAngle;
          characterRootRef.current.rotation.y = facingAngle;
        }
      }
      setFacingDir(facingAngle === 0 ? 'SOUTH' : facingAngle === Math.PI ? 'NORTH' : facingAngle === Math.PI / 2 ? 'EAST' : 'WEST');
      setAnimState('IDLE');
      updateMovementAnimationRef.current(false);
      pendingPortalTileRef.current = null;
    };

    // Switch to a section: visibility, atmosphere, walkable tiles, character position/camera
    const focusSection = (sectionId: string, endpoint?: PortalEndpoint) => {
      activeSectionRef.current = sectionId;
      setActiveSection(sectionId);
      if (patrolEditNpcIdRef.current) {
        patrolEditNpcIdRef.current = null;
        patrolHoverTileRef.current = null;
        setPatrolEditNpcId(null);
      }
      applySectionVisibility(sectionId);
      applySectionAtmosphere(sectionId);
      refreshWalkableTiles({ section: sectionId });
      resetNpcRuntimes();

      if (endpoint?.kind === 'door') {
        // Section entered through a 3D door: spawn in front of it, back towards it
        const tile = doorApproachTile(endpoint.door);
        if (!walkableKeysRef.current.has(`${tile.col},${tile.row}`)) {
          const fallback = [...walkableKeysRef.current][0];
          if (fallback) {
            const [fc, fr] = fallback.split(',').map(Number);
            teleportCharacterTo(fc, fr, null);
          }
        } else {
          teleportCharacterTo(tile.col, tile.row, doorBackFacingAngle(endpoint.door));
        }
      } else if (endpoint?.kind === 'zone') {
        // Section entered through an invisible portal zone: spawn just outside along its exit arrow
        const solidBlocked = getSolidBlockedTiles(sectionId);
        const effectiveWalkable = new Set<string>();
        for (const k of walkableKeysRef.current) {
          if (!solidBlocked.has(k)) effectiveWalkable.add(k);
        }
        const spawn = getZoneExitSpawn(
          endpoint.zone,
          effectiveWalkable.size > 0 ? effectiveWalkable : walkableKeysRef.current,
          BLENDER_TILE_SIZE
        );
        if (spawn) {
          teleportCharacterTo(spawn.col, spawn.row, spawn.facingAngle);
        }
        // Anti-ping-pong: suppress destination portal zone until the player walks out of it
        suppressedZoneIdsRef.current.add(endpoint.zone.id);
      } else {
        // Manual switch (dropdown): keep the character when its tile is
        // walkable in the new section, otherwise move to the nearest tile
        const t = currentTileRef.current;
        if (!walkableKeysRef.current.has(`${t.col},${t.row}`)) {
          let best: { col: number; row: number } | null = null;
          let bestDist = Infinity;
          for (const key of walkableKeysRef.current) {
            const [c, r] = key.split(',').map(Number);
            const d = Math.abs(c - t.col) + Math.abs(r - t.row);
            if (d < bestDist) { bestDist = d; best = { col: c, row: r }; }
          }
          if (best) teleportCharacterTo(best.col, best.row, null);
        }
      }

      // Suppress any walk-in zone overlapping the spawn tile in the new section
      const sx = currentTileRef.current.col * BLENDER_TILE_SIZE;
      const sz = currentTileRef.current.row * BLENDER_TILE_SIZE;
      for (const z of placedZonesRef.current) {
        if ((z.sectionId ?? 'root') === sectionId && isPointInsideZone(sx, sz, z, 0.1)) {
          suppressedZoneIdsRef.current.add(z.id);
        }
      }

      refocusCamera(characterPosRef.current);
      // Party chain re-forms around the leader in the new section
      partyRef.current?.resetAround(currentTileRef.current);
      // While linking portals the pick must survive section switching
      if (editModeRef.current !== 'link') setLinkPickName(null);
      // Marker shells & quest icons must follow the freshly visible section
      refreshLinkHighlightsRef.current?.();
      refreshStoryMarkersRef.current();
      // Play mode: refresh the interactable figure after any section spawn
      updateInteractableRef.current();
    };
    focusSectionRef.current = focusSection;
    focusSection('root');

    // Human-readable portal endpoint label (works for both 3D doors and invisible portal zones)
    const portalEndpointLabelOf = (ep: PortalEndpoint): string => {
      if (ep.kind === 'zone') {
        if (ep.zone.label?.trim()) return `Portal „${ep.zone.label.trim()}“`;
        const pZones = placedZonesRef.current.filter(z => z.kind === 'portal');
        const idx = pZones.findIndex(z => z.id === ep.zone.id);
        return `Portal-Zone #${idx + 1}`;
      }
      const doors = placedChunksRef.current.filter(p => p.type === 'door');
      const i = doors.findIndex(p => p.id === ep.door.id);
      return `Tür #${i + 1}`;
    };

    const portalEndpointId = (ep: PortalEndpoint): string =>
      ep.kind === 'door' ? ep.door.id : ep.zone.id;

    // Door / portal-zone pair colors: one color per PAIR, both endpoints share it
    const DOOR_PAIR_COLORS = DOOR_PAIR_COLORS_HEX;
    const DOOR_PICK_COLOR = 0xfbbf24; // amber: endpoint currently picked for linking

    // Pair two portal endpoints (door <-> door, zone <-> zone, or door <-> zone)
    const linkFirstPick = { current: null as PortalEndpoint | null };

    // Transparent marker boxes hugging each linked 3D door chunk AND refreshed zone colors
    const refreshLinkHighlights = () => {
      for (const child of [...doorGlowGroup.children]) {
        const m = child as THREE.Mesh;
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
        doorGlowGroup.remove(m);
      }
      const pickedId = linkFirstPick.current ? portalEndpointId(linkFirstPick.current) : null;
      for (const p of placedChunksRef.current) {
        if (p.type !== 'door') continue;
        if (sectOf(p) !== activeSectionRef.current) continue; // no ghosts of hidden sections
        const isPick = pickedId === p.id;
        const paired = !!findPortalPartner(p, placedChunksRef.current, placedZonesRef.current);
        if (!isPick && !paired) continue;
        const color = isPick
          ? DOOR_PICK_COLOR
          : DOOR_PAIR_COLORS[(p.pairColorIndex ?? 0) % DOOR_PAIR_COLORS.length];
        const holder = placedChunksGroup.children.find(c => (c.userData?.instanceId as string) === p.id);
        if (!holder) continue;
        holder.updateWorldMatrix(true, true);
        const box = new THREE.Box3().setFromObject(holder);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);
        if (size.lengthSq() < 1e-6) continue;
        const pad = 0.22;
        const geo = new THREE.BoxGeometry(
          Math.max(size.x, 0.4) + pad,
          Math.max(size.y, 0.4) + pad,
          Math.max(size.z, 0.4) + pad
        );
        const mat = new THREE.MeshBasicMaterial({
          color, transparent: true, opacity: isPick ? 0.42 : 0.3, depthWrite: false
        });
        const marker = new THREE.Mesh(geo, mat);
        marker.position.copy(center);
        marker.renderOrder = 5;
        doorGlowGroup.add(marker);
      }
      // Refresh visible zone meshes so pair colors, link-pick amber, and selection outline stay in sync
      if (!playModeRef.current) {
        for (const z of placedZonesRef.current) {
          if ((z.sectionId ?? 'root') !== activeSectionRef.current) continue;
          mountZoneInstance(z, { isLinkPick: pickedId === z.id });
        }
      }
    };

    const pairPortals = (a: PortalEndpoint, b: PortalEndpoint) => {
      const idA = portalEndpointId(a);
      const idB = portalEndpointId(b);
      const result = pairPortalEndpoints(idA, idB, placedChunksRef.current, placedZonesRef.current);
      if (!result) return;
      placedChunksRef.current = result.placedChunks;
      placedZonesRef.current = result.placedZones;
      setPlacedChunks(result.placedChunks);
      setPlacedZones(result.placedZones);
      setItem(CHUNK_PLACEMENTS_KEY, result.placedChunks).catch(err => console.warn('placement save failed:', err));
      setItem(ZONE_PLACEMENTS_KEY, result.placedZones).catch(err => console.warn('zone save failed:', err));
      linkFirstPick.current = null;
      setLinkPickName(null);
      refreshLinkHighlights();
      playTactileSfx('success');
    };

    // Unlink one portal pair (door or portal zone, both directions)
    const unlinkDoor = (endpointId: string) => {
      const result = unlinkPortalEndpoint(endpointId, placedChunksRef.current, placedZonesRef.current);
      placedChunksRef.current = result.placedChunks;
      placedZonesRef.current = result.placedZones;
      setPlacedChunks(result.placedChunks);
      setPlacedZones(result.placedZones);
      setItem(CHUNK_PLACEMENTS_KEY, result.placedChunks).catch(err => console.warn('placement save failed:', err));
      setItem(ZONE_PLACEMENTS_KEY, result.placedZones).catch(err => console.warn('zone save failed:', err));
      refreshLinkHighlights();
      playTactileSfx('click');
    };
    unlinkDoorRef.current = unlinkDoor;

    // Hook up the link-mode click handler (works for 3D doors AND portal zones)
    handlePortalLinkClickRef.current = (endpoint: PortalEndpoint) => {
      const epId = portalEndpointId(endpoint);
      const epPortalId = endpoint.kind === 'door' ? endpoint.door.portalId : endpoint.zone.portalId;
      const picked = linkFirstPick.current;
      if (!picked) {
        if (epPortalId) {
          askUnlinkRef.current(epId, portalEndpointLabelOf(endpoint));
          playTactileSfx('hover');
        } else {
          linkFirstPick.current = endpoint;
          setLinkPickName(portalEndpointLabelOf(endpoint));
          refreshLinkHighlights();
          playTactileSfx('hover');
        }
        return;
      }
      if (portalEndpointId(picked) === epId) {
        linkFirstPick.current = null;
        setLinkPickName(null);
        refreshLinkHighlights();
        playTactileSfx('hover');
        return;
      }
      pairPortals(picked, endpoint);
    };
    // Link mode stays on the ACTIVE section; the user switches sections via
    // the dropdown while picking partners
    handleLinkModeChangedRef.current = (active: boolean) => {
      linkFirstPick.current = null;
      setLinkPickName(null);
      doorGlowGroup.visible = active;
      refreshLinkHighlights();
    };
    refreshLinkHighlights();
    refreshLinkHighlightsRef.current = refreshLinkHighlights;
    const syncGhostPropVisual = () => {
      const placement = placementSceneRef.current;
      if (!placement) return;
      if (isCharKind(placement.type)) {
        const inner = ghostModelHolder.getObjectByName('GhostCharInner');
        const normScale = placement.charNormScale ?? 1.0;
        const userScale = ghostScaleRef.current;
        if (inner) {
          inner.scale.setScalar(normScale * userScale);
        }
        return;
      }
      if (!isPropKind(placement.type)) return;
      const inner = ghostModelHolder.getObjectByName('GhostPropInner');
      const normScale = placement.propNormScale ?? 1.0;
      const userScale = ghostScaleRef.current;
      if (inner) {
        inner.scale.setScalar(normScale * userScale);
        inner.position.y = getPickPlaneY() + ghostOffsetYRef.current;
      }
      const fx = Math.max(0.4, (placement.propBaseHalfX ?? 0.5) * 2 * userScale) / CHUNK_CELL;
      const fz = Math.max(0.4, (placement.propBaseHalfZ ?? 0.5) * 2 * userScale) / CHUNK_CELL;
      ghostFootprint.scale.set(fx, fz, 1);
      ghostBorder.scale.set(fx, fz, 1);
      const rotRad = (ghostRotationRef.current * Math.PI) / 180;
      ghostFootprint.rotation.z = rotRad;
      ghostBorder.rotation.z = rotRad;
    };
    updateGhostScaleVisualRef.current = syncGhostPropVisual;

    // (Re)build the ghost model for the active placement session
    const applyGhost = () => {
      const placement = placementSceneRef.current;
      if (!placement || !ghostModelHolder || !ghostGroupRef.current) return;
      while (ghostModelHolder.children.length > 0) {
        ghostModelHolder.remove(ghostModelHolder.children[0]);
      }
      const pickY = getPickPlaneY();
      if (placement.type === 'light') {
        const lightGhost = placement.gltfScene.clone(true);
        lightGhost.position.y = pickY;
        ghostModelHolder.add(lightGhost);
        ghostModelHolder.rotation.y = 0;
        const fs = 0.65 / CHUNK_CELL;
        ghostFootprint.scale.set(fs, fs, 1);
        ghostBorder.scale.set(fs, fs, 1);
        ghostFootprint.rotation.z = 0;
        ghostBorder.rotation.z = 0;
        ghostFootprint.position.y = pickY + 0.02;
        ghostBorder.position.y = pickY + 0.025;
        ghostGroupRef.current.visible = false;
        return;
      }

      if (placement.type === 'zone') {
        const zoneGhost = placement.gltfScene.clone(true);
        zoneGhost.position.y = pickY + ghostOffsetYRef.current;
        ghostModelHolder.add(zoneGhost);
        ghostModelHolder.rotation.y = (ghostRotationRef.current * Math.PI) / 180;
        const fw = Math.max(0.4, placement.zoneWidth ?? 2.4) / CHUNK_CELL;
        const fd = Math.max(0.4, placement.zoneDepth ?? 1.4) / CHUNK_CELL;
        ghostFootprint.scale.set(fw, fd, 1);
        ghostBorder.scale.set(fw, fd, 1);
        const rotRad = (ghostRotationRef.current * Math.PI) / 180;
        ghostFootprint.rotation.z = rotRad;
        ghostBorder.rotation.z = rotRad;
        ghostFootprint.position.y = pickY + 0.02;
        ghostBorder.position.y = pickY + 0.025;
        ghostGroupRef.current.visible = false;
        return;
      }

      // Skinned character ghosts need a SkeletonUtils clone: a plain clone
      // keeps its skeleton bound to the ORIGINAL bones and would render at
      // the bind pose world position instead of following the cursor
      const isChar = placement.type === 'npc' || placement.type === 'enemy';
      const isProp = isPropKind(placement.type);
      const model = isChar
        ? (cloneSkeleton(placement.gltfScene) as THREE.Group)
        : placement.gltfScene.clone(true);
      model.traverse((child: any) => {
        if (child.isMesh) {
          child.castShadow = false;
          child.receiveShadow = false;
          child.frustumCulled = false;
          child.material = ghostMat;
        }
      });

      if (isProp) {
        model.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(model);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        const maxDim = Math.max(size.x, size.y, size.z, 0.001);
        const normScale = PROP_DEFAULT_TARGET_SIZE[placement.type] / maxDim;
        model.position.set(-center.x, -box.min.y, -center.z);
        const inner = new THREE.Group();
        inner.name = 'GhostPropInner';
        inner.add(model);
        inner.scale.setScalar(normScale * ghostScaleRef.current);
        inner.position.y = pickY + ghostOffsetYRef.current;
        ghostModelHolder.add(inner);
        placement.propNormScale = normScale;
        placement.propBaseHalfX = (size.x * normScale) / 2;
        placement.propBaseHalfZ = (size.z * normScale) / 2;
        ghostModelHolder.rotation.y = (ghostRotationRef.current * Math.PI) / 180;
        syncGhostPropVisual();
      } else if (isChar) {
        const linkedChar = placement.characterId
          ? charactersRef.current.find(c => c.id === placement.characterId)
          : undefined;
        const linkedEnemyTpl = placement.enemyTemplateId
          ? enemiesRef.current.find(e => e.id === placement.enemyTemplateId)
          : undefined;
        const box = computeCharacterBounds(model);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        const baseScale = size.y > 0.001 ? 1.85 / size.y : 1.0;
        const charScale = linkedEnemyTpl?.model3dScale ?? linkedChar?.model3dScale ?? 1.0;
        const charOffsetY = linkedEnemyTpl?.model3dOffsetY ?? linkedChar?.model3dOffsetY ?? 0.0;
        const charRotY = ((linkedEnemyTpl?.model3dRotationY ?? linkedChar?.model3dRotationY ?? 0) * Math.PI) / 180;
        const charNormScale = baseScale * charScale;
        model.position.set(-center.x, -box.min.y, -center.z);
        const inner = new THREE.Group();
        inner.name = 'GhostCharInner';
        inner.add(model);
        inner.scale.setScalar(charNormScale * ghostScaleRef.current);
        inner.rotation.y = charRotY;
        inner.position.y = pickY + charOffsetY;
        ghostModelHolder.add(inner);
        placement.charNormScale = charNormScale;
        ghostModelHolder.rotation.y = (ghostRotationRef.current * Math.PI) / 180;
        const fs = BLENDER_TILE_SIZE / CHUNK_CELL;
        ghostFootprint.scale.set(fs, fs, 1);
        ghostBorder.scale.set(fs, fs, 1);
        ghostFootprint.rotation.z = 0;
        ghostBorder.rotation.z = 0;
      } else {
        ghostModelHolder.add(model);
        ghostModelHolder.rotation.y = (ghostRotationRef.current * Math.PI) / 180;
        ghostFootprint.scale.set(1, 1, 1);
        ghostBorder.scale.set(1, 1, 1);
        ghostFootprint.rotation.z = 0;
        ghostBorder.rotation.z = 0;
      }
      ghostFootprint.position.y = pickY + 0.02;
      ghostBorder.position.y = pickY + 0.025;
      ghostGroupRef.current.visible = false;
    };
    applyGhostRef.current = applyGhost;

    hideGhostRef.current = () => {
      if (ghostGroupRef.current) ghostGroupRef.current.visible = false;
    };

    // Update ghost position/color from a pointer event. Returns true while
    // Placement Mode is active (pointer handlers then skip tile navigation).
    const updateGhostForEvent = (e: MouseEvent): boolean => {
      const placement = placementSceneRef.current;
      if (!placement || !ghostGroupRef.current) return false;

      const rect = renderer.domElement.getBoundingClientRect();
      mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(mouse, camera);

      groundPlane.constant = -getPickPlaneY();
      if (!raycaster.ray.intersectPlane(groundPlane, rayHitVec)) {
        ghostGroupRef.current.visible = false;
        lastGhostCell = null;
        lastGhostValid = false;
        return true;
      }

      const tSize = BLENDER_TILE_SIZE;
      const isChar = placement.type === 'npc' || placement.type === 'enemy';
      const isProp = isPropKind(placement.type);
      const isZone = placement.type === 'zone';
      const isLight = placement.type === 'light';
      const pickY = getPickPlaneY();

      if (isLight) {
        const snap = propGridSnapRef.current || e.shiftKey;
        const wx = snap ? Math.round(rayHitVec.x / tSize) * tSize : rayHitVec.x;
        const wz = snap ? Math.round(rayHitVec.z / tSize) * tSize : rayHitVec.z;
        lastGhostCell = { x: wx, z: wz };
        lastGhostValid = true;

        const lColorHex = new THREE.Color(placement.lightConfig?.color || '#ffbe6b').getHex();
        ghostFootprintMat.color.setHex(lColorHex);
        ghostBorderMat.color.setHex(lColorHex);
        const fs = 0.65 / CHUNK_CELL;
        ghostFootprint.scale.set(fs, fs, 1);
        ghostBorder.scale.set(fs, fs, 1);
        ghostFootprint.rotation.z = 0;
        ghostBorder.rotation.z = 0;
        ghostFootprint.position.y = pickY + 0.02;
        ghostBorder.position.y = pickY + 0.025;
        ghostGroupRef.current.position.set(wx, 0, wz);
        ghostModelHolder.rotation.y = 0;
        ghostGroupRef.current.visible = true;
        return true;
      }

      if (isZone) {
        const snap = propGridSnapRef.current || e.shiftKey;
        const wx = snap ? Math.round(rayHitVec.x / tSize) * tSize : rayHitVec.x;
        const wz = snap ? Math.round(rayHitVec.z / tSize) * tSize : rayHitVec.z;
        lastGhostCell = { x: wx, z: wz };
        // Invisible zones can be placed anywhere on the ground plane (e.g. house doorway or road edge)
        lastGhostValid = true;

        const zColor = placement.zoneKind === 'event' ? 0xf59e0b : 0xd946ef;
        ghostFootprintMat.color.setHex(zColor);
        ghostBorderMat.color.setHex(zColor);
        const fw = Math.max(0.4, placement.zoneWidth ?? 2.4) / CHUNK_CELL;
        const fd = Math.max(0.4, placement.zoneDepth ?? 1.4) / CHUNK_CELL;
        ghostFootprint.scale.set(fw, fd, 1);
        ghostBorder.scale.set(fw, fd, 1);
        const rotRad = (ghostRotationRef.current * Math.PI) / 180;
        ghostFootprint.rotation.z = rotRad;
        ghostBorder.rotation.z = rotRad;
        ghostFootprint.position.y = pickY + 0.02;
        ghostBorder.position.y = pickY + 0.025;
        ghostGroupRef.current.position.set(wx, 0, wz);
        ghostModelHolder.rotation.y = rotRad;
        ghostGroupRef.current.visible = true;
        return true;
      }

      if (isProp) {
        const snap = propGridSnapRef.current || e.shiftKey;
        const wx = snap ? Math.round(rayHitVec.x / tSize) * tSize : rayHitVec.x;
        const wz = snap ? Math.round(rayHitVec.z / tSize) * tSize : rayHitVec.z;
        lastGhostCell = { x: wx, z: wz };
        lastGhostValid = canPlacePropAt(wx, wz);

        const ghostColor = lastGhostValid ? 0x38bdf8 : 0xef4444;
        ghostMat.color.setHex(ghostColor);
        ghostFootprintMat.color.setHex(ghostColor);
        ghostBorderMat.color.setHex(ghostColor);

        syncGhostPropVisual();
        ghostFootprint.position.y = pickY + 0.02;
        ghostBorder.position.y = pickY + 0.025;
        ghostGroupRef.current.position.set(wx, 0, wz);
        ghostModelHolder.rotation.y = (ghostRotationRef.current * Math.PI) / 180;
        ghostGroupRef.current.visible = true;
        return true;
      }

      const step = isChar ? tSize : CHUNK_CELL;
      const cellX = Math.round(rayHitVec.x / step);
      const cellZ = Math.round(rayHitVec.z / step);
      lastGhostCell = { x: cellX, z: cellZ };
      lastGhostValid = canPlaceAt(placement.type, cellX, cellZ, ghostRotationRef.current);

      const ghostColor = lastGhostValid ? 0x38bdf8 : 0xef4444;
      ghostMat.color.setHex(ghostColor);
      ghostFootprintMat.color.setHex(ghostColor);
      ghostBorderMat.color.setHex(ghostColor);

      // Character ghosts show a sub-tile footprint, chunks a full 8m cell.
      // The plane's second dimension is local Y (= world Z after the
      // -90° ground rotation), so both x AND y must be scaled.
      const fs = isChar ? tSize / CHUNK_CELL : 1;
      ghostFootprint.scale.set(fs, fs, 1);
      ghostBorder.scale.set(fs, fs, 1);
      ghostFootprint.rotation.z = 0;
      ghostBorder.rotation.z = 0;

      ghostFootprint.position.y = pickY + 0.02;
      ghostBorder.position.y = pickY + 0.025;

      ghostGroupRef.current.position.set(cellX * step, 0, cellZ * step);
      ghostModelHolder.rotation.y = (ghostRotationRef.current * Math.PI) / 180;
      ghostGroupRef.current.visible = true;
      return true;
    };

    // Unity-style grab pan state: right button drag translates the camera
    let grabState: { x: number; y: number; moved: boolean } | null = null;
    let rightPanMoved = false;

    // Pan by converting screen-pixel deltas to world units on the camera's
    // horizontal right axis and the ground-projected view-up axis
    const panCameraByPixels = (dxPx: number, dyPx: number) => {
      const px = frustumSize / Math.max(1, container.clientHeight);
      const right = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0);
      const fwd = new THREE.Vector3();
      camera.getWorldDirection(fwd);
      const groundUp = new THREE.Vector3(fwd.x, 0, fwd.z).normalize();
      // Desired content motion on screen, expressed in world units
      const delta = new THREE.Vector3()
        .addScaledVector(right, dxPx * px)
        .addScaledVector(groundUp, -dyPx * px);
      camera.position.addScaledVector(delta, -1);
      camTarget.addScaledVector(delta, -1);
      camera.lookAt(camTarget);
    };

    const eventNdc = (e: MouseEvent) => {
      const r = renderer.domElement.getBoundingClientRect();
      return { x: ((e.clientX - r.left) / r.width) * 2 - 1, y: -((e.clientY - r.top) / r.height) * 2 + 1 };
    };

    const handlePointerMove = (e: MouseEvent) => {
      if (activeDialogueRef.current) {
        if (hoverIndicatorRef.current) hoverIndicatorRef.current.visible = false;
        renderer.domElement.style.cursor = 'default';
        return;
      }
      // Battle: input goes to the battle director only (camera stays rigid)
      if (battleRef.current?.active) {
        grabState = null;
        if (hoverIndicatorRef.current) hoverIndicatorRef.current.visible = false;
        renderer.domElement.style.cursor = battleRef.current.pointerMove(eventNdc(e));
        return;
      }
      // Unity-style grab pan: right button held down translates the camera
      if (grabState) {
        const dx = e.clientX - grabState.x;
        const dy = e.clientY - grabState.y;
        if (!grabState.moved && Math.abs(dx) + Math.abs(dy) < 3) return;
        grabState.moved = true;
        grabState.x = e.clientX;
        grabState.y = e.clientY;
        renderer.domElement.style.cursor = 'grabbing';
        panCameraByPixels(dx, dy);
        return;
      }

      if (updateGhostForEvent(e)) {
        setHoveredCoord(null);
        if (hoverIndicatorRef.current) hoverIndicatorRef.current.visible = false;
        renderer.domElement.style.cursor = 'crosshair';
        return;
      }

      // Edit modes: hovering a placed light, zone, prop, chunk or character signals "pickable"
      if (editModeRef.current) {
        const hit = findPlacedLightAtEvent(e) || findPlacedZoneAtEvent(e) || findPlacedPropAtEvent(e) || findPlacedNpcAtEvent(e) || findPlacedChunkAtEvent(e);
        if (hit) {
          setHoveredCoord(null);
          if (hoverIndicatorRef.current) hoverIndicatorRef.current.visible = false;
          renderer.domElement.style.cursor = editModeRef.current === 'move' ? 'grab' : 'pointer';
          return;
        }
      }

      const rect = renderer.domElement.getBoundingClientRect();
      mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(mouse, camera);
      const intersects = raycaster.intersectObjects(tileMeshesRef.current, false);

      if (intersects.length > 0) {
        const hitTile = intersects[0].object as THREE.Mesh;
        const col = hitTile.userData.col;
        const row = hitTile.userData.row;

        setHoveredCoord({ col, row });

        if (!playModeRef.current && patrolEditNpcIdRef.current && !editModeRef.current) {
          const prev = patrolHoverTileRef.current;
          if (!prev || prev.col !== col || prev.row !== row) {
            patrolHoverTileRef.current = { col, row };
            refreshNpcBehaviorOverlayRef.current();
          }
          if (hoverIndicatorRef.current) {
            const wPos = getTileWorldPosRef.current(col, row);
            hoverIndicatorRef.current.position.set(wPos.x, wPos.y + 0.005, wPos.z);
            hoverIndicatorRef.current.visible = true;
          }
          renderer.domElement.style.cursor = 'crosshair';
          return;
        }

        if (hoverIndicatorRef.current) {
          const wPos = getTileWorldPosRef.current(col, row);
          hoverIndicatorRef.current.position.set(wPos.x, wPos.y + 0.005, wPos.z);
          hoverIndicatorRef.current.visible = true;
        }
        renderer.domElement.style.cursor = 'pointer';
      } else {
        setHoveredCoord(null);
        if (!playModeRef.current && patrolEditNpcIdRef.current && patrolHoverTileRef.current) {
          patrolHoverTileRef.current = null;
          refreshNpcBehaviorOverlayRef.current();
        }
        if (hoverIndicatorRef.current) {
          hoverIndicatorRef.current.visible = false;
        }
        renderer.domElement.style.cursor = 'default';
      }
    };

    const handlePointerDown = (e: MouseEvent) => {
      // Pause all 3D world clicks while the in-world RPG dialogue overlay is open
      if (activeDialogueRef.current) return;
      if (battleRef.current?.active) {
        if (e.button === 0) battleRef.current.pointerDown(eventNdc(e));
        else if (e.button === 2) battleRef.current.cancel();
        return;
      }
      // Right mouse button: begin grab-pan drag (drag > 3px pans, plain click cancels)
      if (e.button === 2) {
        grabState = { x: e.clientX, y: e.clientY, moved: false };
        return;
      }

      // Builder Patrol Waypoint picker: left click adds (or toggles off) a waypoint tile
      if (e.button === 0 && !playModeRef.current && patrolEditNpcIdRef.current && !placementSceneRef.current && !editModeRef.current) {
        const npcId = patrolEditNpcIdRef.current;
        const npc = placedNpcsRef.current.find(n => n.id === npcId);
        if (!npc) {
          patrolEditNpcIdRef.current = null;
          setPatrolEditNpcId(null);
          return;
        }
        const rect = renderer.domElement.getBoundingClientRect();
        mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(mouse, camera);
        const hits = raycaster.intersectObjects(tileMeshesRef.current, false);
        if (hits.length === 0) return;
        const hitTile = hits[0].object as THREE.Mesh;
        const col = hitTile.userData.col as number;
        const row = hitTile.userData.row as number;
        const k = tileKey(col, row);
        const propBlocked = getPropBlockedTiles(activeSectionRef.current);
        if (!walkableKeysRef.current.has(k) || propBlocked.has(k)) {
          showPortalHint('Dieses Feld ist blockiert und kann nicht als Wegpunkt gesetzt werden.');
          playTactileSfx('hover');
          return;
        }
        if (col === npc.col && row === npc.row) {
          showPortalHint('Startfeld ist automatisch Teil der Patrouille — klicke ein anderes begehbares Feld.');
          playTactileSfx('hover');
          return;
        }
        const existing = npc.patrolWaypoints ?? [];
        const existingIdx = existing.findIndex(wp => wp.col === col && wp.row === row);
        const nextWaypoints: DungeonNpcPatrolWaypoint[] =
          existingIdx >= 0
            ? existing.filter((_, idx) => idx !== existingIdx)
            : [...existing, { col, row }];
        updateSelectedNpcRef.current(npc.id, {
          behaviorMode: 'patrol',
          patrolWaypoints: nextWaypoints,
        });
        playTactileSfx(existingIdx >= 0 ? 'click' : 'success');
        return;
      }

      // Left click in an edit mode: pick up (move), delete, or link doors & portal zones.
      if (e.button === 0 && !placementSceneRef.current && editModeRef.current) {
        if (editModeRef.current === 'link') {
          const zHit = findPlacedZoneAtEvent(e);
          if (zHit && zHit.inst.kind === 'portal') {
            handlePortalLinkClickRef.current({ kind: 'zone', zone: zHit.inst });
            return;
          }
          const hit = findPlacedChunkAtEvent(e);
          if (hit && hit.inst.type === 'door') {
            handlePortalLinkClickRef.current({ kind: 'door', door: hit.inst });
          }
          return;
        }
        const lightHit = findPlacedLightAtEvent(e);
        if (lightHit) {
          if (editModeRef.current === 'delete') deletePlacedLight(lightHit.inst);
          else startLightMoveSession(lightHit.inst);
          return;
        }
        const zoneHit = findPlacedZoneAtEvent(e);
        if (zoneHit) {
          if (editModeRef.current === 'delete') deletePlacedZone(zoneHit.inst);
          else startZoneMoveSession(zoneHit.inst);
          return;
        }
        const propHit = findPlacedPropAtEvent(e);
        if (propHit) {
          if (editModeRef.current === 'delete') deletePlacedProp(propHit.inst);
          else void startPropMoveSession(propHit.inst);
          return;
        }
        const npcHit = findPlacedNpcAtEvent(e);
        if (npcHit) {
          if (editModeRef.current === 'delete') deletePlacedNpc(npcHit.inst);
          else void startNpcMoveSession(npcHit.inst);
          return;
        }
        const hit = findPlacedChunkAtEvent(e);
        if (hit) {
          if (editModeRef.current === 'delete') deletePlacedChunk(hit.inst);
          else void startMoveSession(hit.inst);
        }
        return;
      }

      // Builder only: click a placed light, zone, character, or building/prop to open its quick settings.
      if (e.button === 0 && !playModeRef.current && !placementSceneRef.current && !editModeRef.current) {
        const lightSelHit = findPlacedLightAtEvent(e);
        if (lightSelHit) {
          setSelectedNpcId(null);
          setSelectedPropId(null);
          if (selectedZoneIdRef.current) {
            selectedZoneIdRef.current = null;
            setSelectedZoneId(null);
            refreshLinkHighlights();
          }
          const nextLightSel = selectedLightIdRef.current === lightSelHit.inst.id ? null : lightSelHit.inst.id;
          selectedLightIdRef.current = nextLightSel;
          setSelectedLightId(nextLightSel);
          refreshLightVisualSelection();
          playTactileSfx('click');
          return;
        }
        const zoneSelHit = findPlacedZoneAtEvent(e);
        if (zoneSelHit) {
          setSelectedNpcId(null);
          setSelectedPropId(null);
          if (selectedLightIdRef.current) {
            selectedLightIdRef.current = null;
            setSelectedLightId(null);
            refreshLightVisualSelection();
          }
          const nextZoneSel = selectedZoneIdRef.current === zoneSelHit.inst.id ? null : zoneSelHit.inst.id;
          selectedZoneIdRef.current = nextZoneSel;
          setSelectedZoneId(nextZoneSel);
          refreshLinkHighlights();
          playTactileSfx('click');
          return;
        }
        const npcSelHit = findPlacedNpcAtEvent(e);
        if (npcSelHit) {
          setSelectedPropId(null);
          if (selectedZoneIdRef.current) {
            selectedZoneIdRef.current = null;
            setSelectedZoneId(null);
            refreshLinkHighlights();
          }
          if (selectedLightIdRef.current) {
            selectedLightIdRef.current = null;
            setSelectedLightId(null);
            refreshLightVisualSelection();
          }
          setSelectedNpcId(prev => (prev === npcSelHit.inst.id ? null : npcSelHit.inst.id));
          playTactileSfx('click');
          return;
        }
        const propSelHit = findPlacedPropAtEvent(e);
        if (propSelHit) {
          setSelectedNpcId(null);
          if (selectedZoneIdRef.current) {
            selectedZoneIdRef.current = null;
            setSelectedZoneId(null);
            refreshLinkHighlights();
          }
          if (selectedLightIdRef.current) {
            selectedLightIdRef.current = null;
            setSelectedLightId(null);
            refreshLightVisualSelection();
          }
          setSelectedPropId(prev => (prev === propSelHit.inst.id ? null : propSelHit.inst.id));
          playTactileSfx('click');
          return;
        }
        setSelectedNpcId(null);
        setSelectedPropId(null);
        if (selectedZoneIdRef.current) {
          selectedZoneIdRef.current = null;
          setSelectedZoneId(null);
          refreshLinkHighlights();
        }
        if (selectedLightIdRef.current) {
          selectedLightIdRef.current = null;
          setSelectedLightId(null);
          refreshLightVisualSelection();
        }
      }

      // Click on an interactive portal zone, interactive event zone, or 3D door of the active section
      if (e.button === 0 && !placementSceneRef.current && !editModeRef.current) {
        const zoneWalkHit = findPlacedZoneAtEvent(e);
        if (
          zoneWalkHit &&
          (zoneWalkHit.inst.sectionId ?? 'root') === activeSectionRef.current &&
          (zoneWalkHit.inst.triggerMode === 'interact' || zoneWalkHit.inst.triggerMode === 'both') &&
          (zoneWalkHit.inst.kind === 'portal' || (zoneWalkHit.inst.kind === 'event' && playModeRef.current))
        ) {
          if (beginZoneWalkRef.current(zoneWalkHit.inst)) return;
        }
        const hit = findPlacedChunkAtEvent(e);
        if (hit && hit.inst.type === 'door' && sectOf(hit.inst) === activeSectionRef.current) {
          if (beginDoorWalkRef.current(hit.inst)) return;
        }
      }

      // Placement Mode: left click places the chunk/prop/npc/zone/light, other interaction paused
      if (updateGhostForEvent(e)) {
        if (e.button === 0 && lastGhostCell) {
          const placement = placementSceneRef.current;
          if (placement && lastGhostValid) {
            // Freely placed 3D light source (lantern, torch, campfire, arcane, crystal)
            if (placement.type === 'light') {
              const carriedLight = placement.moveLightId ? lightMoveSession : null;
              const kind: DungeonLightKind = placement.lightKind ?? 'lantern';
              const instLight: PlacedLightInstance = carriedLight
                ? {
                    ...carriedLight.inst,
                    worldX: Math.round(lastGhostCell.x * 1000) / 1000,
                    worldZ: Math.round(lastGhostCell.z * 1000) / 1000,
                  }
                : createLightPlacementFromKind(
                    makePlacementId(PLACEMENT_ID_PREFIX.light),
                    kind,
                    lastGhostCell.x,
                    lastGhostCell.z,
                    activeSectionRef.current,
                    placement.lightConfig
                  );
              const nextLights = [...placedLightsRef.current.filter(l => l.id !== instLight.id), instLight];
              placedLightsRef.current = nextLights;
              setPlacedLights(nextLights);
              lightMoveSession = null;
              selectedLightIdRef.current = carriedLight ? null : instLight.id;
              setSelectedLightId(carriedLight ? null : instLight.id);
              mountLightInstance(instLight);
              setItem(LIGHT_PLACEMENTS_KEY, nextLights).catch(err => console.warn('light placement save failed:', err));
              placementSceneRef.current = null;
              placementRequestSeqRef.current += 1;
              setPlacementMode(null);
              if (ghostGroupRef.current) ghostGroupRef.current.visible = false;
              renderer.domElement.style.cursor = 'default';
              playTactileSfx('success');
            } else if (placement.type === 'zone') {
              const carriedZone = placement.moveZoneId ? zoneMoveSession : null;
              const kind: DungeonZoneKind = placement.zoneKind ?? 'portal';
              const instZone: PlacedZoneInstance = carriedZone
                ? {
                    ...carriedZone.inst,
                    worldX: Math.round(lastGhostCell.x * 1000) / 1000,
                    worldZ: Math.round(lastGhostCell.z * 1000) / 1000,
                    rotationY: ghostRotationRef.current,
                    offsetY: ghostOffsetYRef.current,
                  }
                : {
                    id: makePlacementId(PLACEMENT_ID_PREFIX.zone),
                    kind,
                    sectionId: activeSectionRef.current,
                    worldX: Math.round(lastGhostCell.x * 1000) / 1000,
                    worldZ: Math.round(lastGhostCell.z * 1000) / 1000,
                    offsetY: ghostOffsetYRef.current || 0,
                    rotationY: ghostRotationRef.current,
                    width: placement.zoneWidth ?? (kind === 'portal' ? 2.4 : 3.2),
                    depth: placement.zoneDepth ?? (kind === 'portal' ? 1.4 : 3.2),
                    height: placement.zoneHeight ?? 2.8,
                    triggerMode: placement.zoneTriggerMode ?? (kind === 'portal' ? 'both' : 'walk_in'),
                    eventOncePerVisit: true,
                  };
              const nextZones = [...placedZonesRef.current.filter(z => z.id !== instZone.id), instZone];
              placedZonesRef.current = nextZones;
              setPlacedZones(nextZones);
              mountZoneInstance(instZone);
              setItem(ZONE_PLACEMENTS_KEY, nextZones).catch(err => console.warn('zone placement save failed:', err));
              zoneMoveSession = null;
              playTactileSfx('success');
              if (carriedZone) {
                placementSceneRef.current = null;
                placementRequestSeqRef.current += 1;
                setPlacementMode(null);
                if (ghostGroupRef.current) ghostGroupRef.current.visible = false;
                renderer.domElement.style.cursor = 'default';
              } else {
                // Immediately select the newly placed zone so the user can resize/configure it right away
                selectedZoneIdRef.current = instZone.id;
                setSelectedZoneId(instZone.id);
                placementSceneRef.current = null;
                placementRequestSeqRef.current += 1;
                setPlacementMode(null);
                if (ghostGroupRef.current) ghostGroupRef.current.visible = false;
                renderer.domElement.style.cursor = 'default';
                refreshLinkHighlights();
              }
            } else if (placement.type === 'npc' || placement.type === 'enemy') {
              // Character kinds land on their sub-tile with an idle animation
              const carriedNpc = placement.moveNpcId ? npcMoveSession : null;
              const placedScale = clampNpcScale(ghostScaleRef.current);
              const instNpc: PlacedNpcInstance = carriedNpc
                ? {
                    ...carriedNpc.inst,
                    col: lastGhostCell.x,
                    row: lastGhostCell.z,
                    rotationY: ghostRotationRef.current,
                    scale: placedScale,
                  }
                : placement.duplicateNpcSource
                  ? buildDuplicatedNpcPlacement(placement.duplicateNpcSource, {
                      id: makePlacementId(PLACEMENT_ID_PREFIX.npc),
                      col: lastGhostCell.x,
                      row: lastGhostCell.z,
                      rotationY: ghostRotationRef.current,
                      scale: placedScale,
                      sectionId: activeSectionRef.current,
                    })
                  : {
                      id: makePlacementId(PLACEMENT_ID_PREFIX.npc),
                      kind: placement.type,
                      libraryId: placement.enemyTemplateId
                        ? `enemy_tpl_${placement.enemyTemplateId}`
                        : placement.characterId
                          ? `proj_${placement.characterId}`
                          : placement.libId,
                      characterId: placement.characterId,
                      enemyTemplateId: placement.enemyTemplateId,
                      col: lastGhostCell.x,
                      row: lastGhostCell.z,
                      rotationY: ghostRotationRef.current,
                      scale: placedScale !== 1.0 ? placedScale : undefined,
                      sectionId: activeSectionRef.current
                    };
              mountNpcInstance(instNpc, {
                scene: placement.gltfScene,
                animations: placement.animations ?? []
              });
              const nextNpcList = [...placedNpcsRef.current.filter(p => p.id !== instNpc.id), instNpc];
              placedNpcsRef.current = nextNpcList;
              setPlacedNpcs(nextNpcList);
              setItem(NPC_PLACEMENTS_KEY, nextNpcList).catch(err => console.warn('npc placement save failed:', err));
              refreshBalanceOverlayRef.current();
              refreshStoryMarkersRef.current();
              refreshNpcBehaviorOverlayRef.current();
              npcMoveSession = null;
              playTactileSfx('success');
              if (carriedNpc) {
                // Dropping a moved figure finishes the move cleanly (same UX as moved props)
                placementSceneRef.current = null;
                placementRequestSeqRef.current += 1;
                setPlacementMode(null);
                if (ghostGroupRef.current) ghostGroupRef.current.visible = false;
                renderer.domElement.style.cursor = 'default';
              } else {
                repaintGhost();
              }
            } else if (isPropKind(placement.type)) {
              // Freely placed building or prop on floor tiles
              const carriedProp = placement.movePropId ? propMoveSession : null;
              const instProp: PlacedPropInstance = carriedProp
                ? {
                    ...carriedProp.inst,
                    worldX: Math.round(lastGhostCell.x * 1000) / 1000,
                    worldZ: Math.round(lastGhostCell.z * 1000) / 1000,
                    rotationY: ghostRotationRef.current,
                    scale: ghostScaleRef.current,
                    offsetY: ghostOffsetYRef.current,
                  }
                : {
                    id: makePlacementId(PLACEMENT_ID_PREFIX.prop),
                    kind: placement.type,
                    libraryId: placement.libId,
                    worldX: Math.round(lastGhostCell.x * 1000) / 1000,
                    worldZ: Math.round(lastGhostCell.z * 1000) / 1000,
                    offsetY: ghostOffsetYRef.current || 0,
                    rotationY: ghostRotationRef.current,
                    scale: ghostScaleRef.current,
                    sectionId: activeSectionRef.current,
                    blocksMovement: true,
                  };
              mountPropInstance(instProp, placement.gltfScene);
              const nextPropList = [...placedPropsRef.current.filter(p => p.id !== instProp.id), instProp];
              placedPropsRef.current = nextPropList;
              setPlacedProps(nextPropList);
              setItem(PROP_PLACEMENTS_KEY, nextPropList).catch(err => console.warn('prop placement save failed:', err));
              propMoveSession = null;
              playTactileSfx('success');
              if (carriedProp) {
                // Dropping a moved prop finishes the move cleanly
                placementSceneRef.current = null;
                placementRequestSeqRef.current += 1;
                setPlacementMode(null);
                if (ghostGroupRef.current) ghostGroupRef.current.visible = false;
                renderer.domElement.style.cursor = 'default';
              } else {
                repaintGhost();
              }
            } else {
            // A carried chunk keeps its identity, a fresh placement gets a new one
            const inst: PlacedChunkInstance = moveSession
              ? {
                  ...moveSession.inst,
                  cellX: lastGhostCell.x,
                  cellZ: lastGhostCell.z,
                  rotationY: ghostRotationRef.current
                }
              : {
                  id: makePlacementId(PLACEMENT_ID_PREFIX.chunk),
                  type: placement.type,
                  libraryId: placement.libId,
                  cellX: lastGhostCell.x,
                  cellZ: lastGhostCell.z,
                  rotationY: ghostRotationRef.current,
                  sectionId: activeSectionRef.current
                };
            placeChunkInstance(inst, placement.gltfScene);
            const nextList = [
              ...placedChunksRef.current.filter(p => {
                if (p.id === inst.id) return false;
                // Clean up any stale unmounted phantom chunk on the same cell/type
                if (
                  !hasMountedChunkHolder(p.id) &&
                  p.type === inst.type &&
                  sectOf(p) === sectOf(inst) &&
                  p.cellX === inst.cellX &&
                  p.cellZ === inst.cellZ
                ) {
                  return false;
                }
                return true;
              }),
              inst
            ];
            placedChunksRef.current = nextList;
            setPlacedChunks(nextList);
            setItem(CHUNK_PLACEMENTS_KEY, nextList).catch(err => console.warn('placement save failed:', err));
            moveSession = null;
            // New floor chunk extends the walkable dungeon grid immediately; walls/doors update blocked edges
            if (placement.type === 'floor') refreshWalkableTiles();
            else refreshBlockedEdges();
            refreshBalanceOverlayRef.current();
            repaintGhost();
            playTactileSfx('success');
            }
          } else {
            if (placement?.type === 'enemy' && isNpcCellFree(lastGhostCell.x, lastGhostCell.z) && !hasEnemyArenaSpace(lastGhostCell.x, lastGhostCell.z)) {
              showPortalHint('Zu wenig Platz fürs Kampffeld: Gegner brauchen mindestens 2 offene Boden-Chunks ohne Wand dazwischen.');
            }
            playTactileSfx('hover');
          }
        }
        return;
      }

      if (e.button !== 0) return;

      const rect = renderer.domElement.getBoundingClientRect();
      mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(mouse, camera);
      const intersects = raycaster.intersectObjects(tileMeshesRef.current, false);

      if (intersects.length > 0) {
        const hitTile = intersects[0].object as THREE.Mesh;
        // First movement input after a defeat re-enables battle detection
        battleRef.current?.resumeDetection();
        handleTileClickRef.current(hitTile.userData.col, hitTile.userData.row);
      }
    };

    // Shared cancel routine for every exit path out of Placement Mode
    const exitPlacement = () => {
      if (!placementSceneRef.current) return;
      placementSceneRef.current = null;
      placementRequestSeqRef.current += 1;
      // An aborted move puts the carried chunk/character/zone back to its place
      restoreActiveMove();
      setPlacementMode(null);
      if (ghostGroupRef.current) ghostGroupRef.current.visible = false;
      renderer.domElement.style.cursor = 'default';
      playTactileSfx('hover');
    };

    // Mouse wheel: rotates ghost in Placement Mode (45° / Shift 15° for props & zones, 90° for chunks), zooms camera otherwise
    const handleWheel = (e: WheelEvent) => {
      if (activeDialogueRef.current) return;
      e.preventDefault();
      if (placementSceneRef.current) {
        if (isPropKind(placementSceneRef.current.type) || isCharKind(placementSceneRef.current.type) || placementSceneRef.current.type === 'zone') {
          const stepDeg = e.shiftKey ? 15 : 45;
          const dir = e.deltaY > 0 ? 1 : -1;
          ghostRotationRef.current = (((ghostRotationRef.current + dir * stepDeg) % 360) + 360) % 360;
          if (ghostModelHolder) {
            ghostModelHolder.rotation.y = (ghostRotationRef.current * Math.PI) / 180;
          }
          if (isPropKind(placementSceneRef.current.type)) {
            syncGhostPropVisual();
          } else if (placementSceneRef.current.type === 'zone') {
            const rotRad = (ghostRotationRef.current * Math.PI) / 180;
            ghostFootprint.rotation.z = rotRad;
            ghostBorder.rotation.z = rotRad;
          }
        } else {
          ghostRotationRef.current = (ghostRotationRef.current + 90) % 360;
          if (ghostModelHolder) {
            ghostModelHolder.rotation.y = (ghostRotationRef.current * Math.PI) / 180;
          }
        }
        setPlacementMode(prev => (prev ? { ...prev, rotationY: ghostRotationRef.current } : prev));
        playTactileSfx('hover');
        repaintGhost();
        return;
      }
      if (battleRef.current?.active) return;
      frustumSize = Math.min(30, Math.max(6, frustumSize * (e.deltaY > 0 ? 1.08 : 1 / 1.08)));
      applyCameraFrustum();
    };

    // Right click: after an actual grab-pan drag do nothing; a plain right
    // click in Placement Mode or Patrol Waypoint Mode cancels it
    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      if (battleRef.current?.active || activeDialogueRef.current) return;
      if (rightPanMoved) {
        rightPanMoved = false;
        return;
      }
      if (patrolEditNpcIdRef.current) {
        patrolEditNpcIdRef.current = null;
        patrolHoverTileRef.current = null;
        setPatrolEditNpcId(null);
        refreshNpcBehaviorOverlayRef.current();
        renderer.domElement.style.cursor = 'default';
        playTactileSfx('hover');
        return;
      }
      exitPlacement();
    };

    // ESC while in Placement Mode: cancel. ESC also leaves any chunk edit mode.
    // Play mode: E interacts with the nearby figure / prop / portal zone
    const handleKeyDown = (e: KeyboardEvent) => {
      // In-world RPG dialogue overlay handles its own Escape / Space / Enter / typing
      if (activeDialogueRef.current) return;
      // Do not hijack hotkeys while the user is typing inside Builder inspector inputs
      const targetEl = e.target as HTMLElement | null;
      if (targetEl && (targetEl.tagName === 'INPUT' || targetEl.tagName === 'TEXTAREA' || targetEl.tagName === 'SELECT')) {
        return;
      }
      // Battle: no interaction, ESC only cancels the target selection
      if (battleRef.current?.active) {
        if (e.key === 'Escape') {
          e.preventDefault();
          battleRef.current.cancel();
        }
        return;
      }
      if (playModeRef.current && (e.key === 'e' || e.key === 'E') && interactTargetRef.current) {
        e.preventDefault();
        runInteractRef.current();
        return;
      }
      // Live scale & snap hotkeys while placing a building, prop, NPC or enemy
      if (placementSceneRef.current && (isPropKind(placementSceneRef.current.type) || isCharKind(placementSceneRef.current.type))) {
        if (e.key === '+' || e.key === '=' || e.key === ']') {
          e.preventDefault();
          const next = Math.round(Math.min(4.0, ghostScaleRef.current + 0.1) * 100) / 100;
          ghostScaleRef.current = next;
          setPlacementMode(prev => (prev ? { ...prev, scale: next } : prev));
          syncGhostPropVisual();
          return;
        }
        if (e.key === '-' || e.key === '_' || e.key === '[') {
          e.preventDefault();
          const next = Math.round(Math.max(0.2, ghostScaleRef.current - 0.1) * 100) / 100;
          ghostScaleRef.current = next;
          setPlacementMode(prev => (prev ? { ...prev, scale: next } : prev));
          syncGhostPropVisual();
          return;
        }
        if (isPropKind(placementSceneRef.current.type) && (e.key === 'g' || e.key === 'G')) {
          e.preventDefault();
          propGridSnapRef.current = !propGridSnapRef.current;
          setPropGridSnap(propGridSnapRef.current);
          return;
        }
      }
      if (e.key !== 'Escape') return;
      if (patrolEditNpcIdRef.current) {
        patrolEditNpcIdRef.current = null;
        patrolHoverTileRef.current = null;
        setPatrolEditNpcId(null);
        refreshNpcBehaviorOverlayRef.current();
        renderer.domElement.style.cursor = 'default';
        playTactileSfx('hover');
        return;
      }
      exitPlacement();
      if (editModeRef.current) {
        editModeRef.current = null;
        setEditMode(null);
        handleLinkModeChangedRef.current(false);
        renderer.domElement.style.cursor = 'default';
        playTactileSfx('hover');
      }
      // Play mode: leave the dungeon back to the world map
      if (playModeRef.current) onExitRef.current();
    };

    // End grab-pan when the button is released or the cursor leaves the canvas
    const handlePointerUp = (e: MouseEvent) => {
      if (e.button === 2 && grabState) {
        rightPanMoved = grabState.moved;
        grabState = null;
        if (!rightPanMoved) renderer.domElement.style.cursor = 'default';
      }
    };
    const handlePointerLeave = () => {
      if (grabState) {
        rightPanMoved = grabState.moved;
        grabState = null;
        renderer.domElement.style.cursor = 'default';
      }
    };

    renderer.domElement.addEventListener('pointermove', handlePointerMove);
    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);
    renderer.domElement.addEventListener('pointerleave', handlePointerLeave);
    renderer.domElement.addEventListener('wheel', handleWheel, { passive: false });
    renderer.domElement.addEventListener('contextmenu', handleContextMenu);
    window.addEventListener('keydown', handleKeyDown);

    const applyCameraFrustum = () => {
      if (!container || !camera) return;
      const newAspect = container.clientWidth / Math.max(1, container.clientHeight);
      camera.left = (-frustumSize * newAspect) / 2;
      camera.right = (frustumSize * newAspect) / 2;
      camera.top = frustumSize / 2;
      camera.bottom = -frustumSize / 2;
      camera.updateProjectionMatrix();
    };

    const handleResize = () => {
      if (!container || !rendererRef.current || !cameraRef.current) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      rendererRef.current.setSize(w, h);
      composer.setSize(w, h);
      bloomPass.setSize(w, h);
      applyCameraFrustum();
    };

    window.addEventListener('resize', handleResize);

    // Animation Loop
    let animationFrameId: number;
    const timer = new THREE.Timer();

    // When a door/portal walk reaches its target tile the section transition fires
    const checkDoorArrival = () => {
      const pending = pendingPortalTileRef.current;
      if (!pending) return;
      if (pending.col === currentTileRef.current.col && pending.row === currentTileRef.current.row) {
        pendingPortalTileRef.current = null;
        doorArrivalRef.current(pending.doorId);
      }
    };

    // Execute a single Event Zone (used by both automatic walk_in and manual interact / click)
    const triggerEventZone = (ez: PlacedZoneInstance): boolean => {
      if (!playModeRef.current || ez.kind !== 'event') return false;
      const spentOnce = ez.eventOncePerVisit !== false && triggeredBarkZoneIdsRef.current.has(ez.id);
      const action = resolveZoneEvent(
        ez,
        scenesRef.current,
        charactersRef.current,
        rpgStateRef.current,
        triggeredBarkZoneIdsRef.current
      );

      const hasTrap = !spentOnce && isZoneTrapActive(ez);
      const party = partyRef.current;
      const victims =
        hasTrap && party && ez.trapConfig
          ? pickTrapVictims(party.roster, defeatedHeroIdsRef.current, ez.trapConfig)
          : [];
      const primaryVictimChar = victims[0]?.characterId
        ? charactersRef.current.find(c => c.id === victims[0].characterId)
        : undefined;

      const resolvedVideo = !spentOnce
        ? resolveTrapVideo(ez, primaryVictimChar, assetsRef.current)
        : { videoSrc: null, matchedCharacter: false };

      if (!resolvedVideo.videoSrc && victims.length === 0 && action.kind === 'none') {
        return false;
      }

      suppressedZoneIdsRef.current.add(ez.id);
      if (ez.eventOncePerVisit !== false) {
        triggeredBarkZoneIdsRef.current.add(ez.id);
      }
      targetWorldPosRef.current = null;
      moveQueueRef.current = [];
      setAnimState('IDLE');
      updateMovementAnimationRef.current(false);

      const getLivingPartyCharIds = (): string[] => {
        const p = partyRef.current;
        if (!p) return partyCharacterIdsRef.current ?? [];
        return p.roster
          .filter(e => !defeatedHeroIdsRef.current.has(rosterEntryKey(e)))
          .map(e => e.characterId)
          .filter((id): id is string => !!id);
      };

      const applyTrapAndFollowUp = () => {
        // 1. Apply trap consequence if configured and living victim(s) were hit
        if (hasTrap && party && ez.trapConfig && victims.length > 0) {
          const post = computePostTrapParty(party.roster, defeatedHeroIdsRef.current, victims);
          defeatedHeroIdsRef.current = post.nextDefeatedIds;

          const permanentOutcome =
            ez.trapConfig.outcome === 'companion_unavailable' ||
            ez.trapConfig.outcome === 'companion_leave';
          if (ez.trapConfig.preventSparkRevive || permanentOutcome) {
            for (const v of victims) {
              trapUnrevivableIdsRef.current.add(rosterEntryKey(v));
            }
          }

          // Hide defeated follower 3D figures immediately
          for (const f of party.followers) {
            if (!f.pendingModel) {
              const key = rosterEntryKey(f.entry);
              f.root.visible = !defeatedHeroIdsRef.current.has(key);
            }
          }

          setSparkRunHud(prev =>
            prev ? { ...prev, defeatedCount: defeatedHeroIdsRef.current.size } : prev
          );

          if (permanentOutcome) {
            const compAction = ez.trapConfig.outcome === 'companion_unavailable' ? 'unavailable' : 'leave';
            const reason = ez.trapConfig.reason?.trim() || `Falle im Dungeon (${ez.label?.trim() || 'Ereignis'})`;
            for (const v of victims) {
              if (v.characterId) {
                onCompanionStateChangeRef.current?.(v.characterId, compAction, reason);
              }
            }
          }

          const victimNames = victims.map(v => v.name).join(', ');
          const reasonSuffix = ez.trapConfig.reason?.trim() ? ` — ${ez.trapConfig.reason.trim()}` : '';

          if (post.partyWiped) {
            showPortalHint(
              `${victimNames} wurde von der Falle überwältigt — keine aktiven Gefährten mehr übrig. Rückzug …`
            );
            setTimeout(() => {
              if (!disposed) onExitRef.current();
            }, 2200);
            return;
          }

          if (post.leaderFell && post.nextLeaderEntry) {
            const promoted = party.promoteLeader(rosterEntryKey(post.nextLeaderEntry));
            if (promoted) {
              void swapLeaderModelRef.current(promoted.characterId);
              showPortalHint(
                `${victimNames} ist ausgefallen${reasonSuffix}. ${promoted.name} übernimmt die Führung (INI ${promoted.stats.ini})!`
              );
            }
          } else {
            showPortalHint(
              `${victimNames} wurde von der Falle getroffen und fällt aus${reasonSuffix}.`
            );
          }
        }

        // 2. Follow-up story scene, in-world AI conversation, or fixed bark
        if (action.kind === 'story_scene') {
          if (action.inWorld) {
            const sc = scenesRef.current.find(s => s.id === action.sceneId);
            if (sc) {
              setActiveDialogue({
                kind: 'zone_ai_chat',
                sessionId: `inworld_scene_${sc.id}`,
                existingScene: sc,
                activePartyCharacterIds: getLivingPartyCharIds(),
                speakerName: sc.name || ez.label?.trim() || 'Szene',
                autoStart: true,
              });
              return;
            }
          }
          launchStorySceneRef.current(action.sceneId);
          return;
        }

        if (action.kind === 'zone_ai_chat') {
          const livingIds = getLivingPartyCharIds();
          const secName = sectionsRef.current.find(s => s.id === activeSectionRef.current)?.name || '';
          const zCtx = buildZoneChatContext({
            zone: ez,
            allCharacters: charactersRef.current,
            activePartyCharacterIds: livingIds,
            dungeonName: dungeonProjectRef.current?.name || 'Dungeon',
            sectionName: secName,
          });
          setActiveDialogue({
            kind: 'zone_ai_chat',
            sessionId: `zone_${ez.id}`,
            zone: ez,
            activePartyCharacterIds: livingIds,
            speakerName: zCtx.headerTitle,
            speakerRole: ez.aiNpcRole?.trim() || undefined,
            portraitSrc: ez.barkPortraitSrc ?? null,
            autoStart: true,
          });
          return;
        }

        if (action.kind === 'bark') {
          setActiveDialogue({
            kind: 'bark',
            speakerName: action.speakerName,
            speakerColor: action.speakerColor,
            portraitSrc: action.portraitSrc,
            lines: action.lines,
          });
        }
      };

      if (resolvedVideo.videoSrc) {
        setActiveEventVideo({ src: resolvedVideo.videoSrc, onAfter: applyTrapAndFollowUp });
        return true;
      }

      applyTrapAndFollowUp();
      return true;
    };
    triggerEventZoneRef.current = triggerEventZone;

    // Evaluate invisible walk-in portals & event trigger zones at the current tile
    const checkWalkInZoneTriggers = (): boolean => {
      if (battleRef.current?.active || activeDialogueRef.current) return false;
      if (!playModeRef.current && (placementSceneRef.current || editModeRef.current)) return false;
      const wx = currentTileRef.current.col * BLENDER_TILE_SIZE;
      const wz = currentTileRef.current.row * BLENDER_TILE_SIZE;
      const { portalZone, eventZones } = checkWalkInZones(
        wx,
        wz,
        activeSectionRef.current,
        placedZonesRef.current,
        suppressedZoneIdsRef.current
      );

      if (portalZone) {
        pendingPortalTileRef.current = null;
        targetWorldPosRef.current = null;
        moveQueueRef.current = [];
        setAnimState('IDLE');
        updateMovementAnimationRef.current(false);
        doorArrivalRef.current(portalZone.id);
        return true;
      }

      if (playModeRef.current && eventZones.length > 0) {
        for (const ez of eventZones) {
          if (triggerEventZone(ez)) return true;
        }
      }
      return false;
    };

    const animate = () => {
      animationFrameId = requestAnimationFrame(animate);
      timer.update();
      const delta = Math.min(timer.getDelta(), 0.1);
      const elapsed = timer.getElapsed();

      // Animations of every placed NPC/enemy in the scene
      for (const npcAnim of npcMixersRef.current) npcAnim.mixer.update(delta);

      // Play Mode: mobile NPC behavior (wander & patrol) + golden '!' story-event markers
      if (playModeRef.current) {
        const battleActive = !!battleRef.current?.active;
        const dialogueActive = !!activeDialogueRef.current;
        if (!battleActive) {
          const activeSec = activeSectionRef.current;
          const mobileNpcs = placedNpcsRef.current.filter(
            n => (n.sectionId ?? 'root') === activeSec && isNpcMobileBehavior(n) && !isEnemyGone(n)
          );
          if (mobileNpcs.length > 0) {
            const propBlocked = getPropBlockedTiles(activeSec);
            const playerTile = currentTileRef.current;
            const playerInFlight = moveQueueRef.current.length > 0 ? moveQueueRef.current[0] : null;
            let anyNpcMovedTile = false;
            let anyEnemyMovedTile = false;

            for (const inst of mobileNpcs) {
              const holder = placedNpcsGroup.children.find(ch => ch.userData?.npcId === inst.id);
              if (!holder || !holder.visible) continue;
              let rt = npcRuntimeMapRef.current.get(inst.id);
              if (!rt) {
                rt = createNpcRuntimeState(inst, BLENDER_TILE_SIZE);
                npcRuntimeMapRef.current.set(inst.id, rt);
              }

              // Build dynamic occupied tile set (props + player + all other NPCs in section)
              const occupied = new Set<string>(propBlocked);
              occupied.add(tileKey(playerTile.col, playerTile.row));
              if (playerInFlight) occupied.add(tileKey(playerInFlight.col, playerInFlight.row));
              for (const other of placedNpcsRef.current) {
                if (other.id === inst.id || (other.sectionId ?? 'root') !== activeSec || isEnemyGone(other)) continue;
                const otherRt = npcRuntimeMapRef.current.get(other.id);
                if (otherRt) {
                  occupied.add(tileKey(otherRt.tile.col, otherRt.tile.row));
                  if (otherRt.nextStep) occupied.add(tileKey(otherRt.nextStep.col, otherRt.nextStep.row));
                } else {
                  occupied.add(tileKey(other.col, other.row));
                }
              }

              const isTalkingThisNpc = dialogueActive && talkingNpcIdRef.current === inst.id;
              const res = stepNpcRuntime(rt, inst, {
                delta,
                tileSize: BLENDER_TILE_SIZE,
                walkable: walkableKeysRef.current,
                blockedEdges: blockedEdgesRef.current,
                occupiedTiles: occupied,
                paused: dialogueActive,
                faceTargetWorld: isTalkingThisNpc
                  ? { x: characterPosRef.current.x, z: characterPosRef.current.z }
                  : null,
              });

              holder.position.x = rt.worldX;
              holder.position.z = rt.worldZ;
              holder.rotation.y = rt.facingAngle;

              const exploreClips = holder.userData?.exploreClips as ResolvedNpcExploreClips | undefined;
              if (exploreClips) {
                const desiredClip = res.isMoving
                  ? exploreClips.move
                  : resolveNpcRestingClip(exploreClips, getNpcBehaviorMode(inst));
                crossFadeNpcClip(holder, desiredClip, 0.22);
              }

              if (res.movedTile) {
                anyNpcMovedTile = true;
                if (inst.kind === 'enemy' && !dialogueActive) {
                  anyEnemyMovedTile = true;
                }
              }
            }

            if (anyEnemyMovedTile && !battleRef.current?.active && !activeDialogueRef.current) {
              battleRef.current?.checkEncounter();
            }
            if (anyNpcMovedTile && !battleRef.current?.active && !activeDialogueRef.current) {
              updateInteractableRef.current();
            }
          }
        }

        // Gentle floating bob on visible golden '!' story-event markers
        for (const child of placedNpcsGroup.children) {
          if (!child.visible) continue;
          const marker = child.userData?.questMarker as THREE.Sprite | null | undefined;
          if (marker && marker.visible) {
            const baseY = (marker.userData?.baseY as number) ?? 2.5;
            const sitY = (marker.userData?.sitOffsetY as number) ?? 0;
            marker.position.y = baseY + sitY + Math.sin(elapsed * 3.2) * 0.12;
          }
        }
      }

      // Step-by-step Movement Engine
      const charRoot = characterRootRef.current;
      const queue = moveQueueRef.current;

      if (charRoot && targetWorldPosRef.current) {
        const currentPos = characterPosRef.current;
        const targetPos = targetWorldPosRef.current;
        const dist = currentPos.distanceTo(targetPos);

        const step = moveSpeedRef.current * delta;

        if (dist <= step) {
          currentPos.copy(targetPos);
          charRoot.position.copy(targetPos);

          if (queue.length > 0) {
            const nextStep = queue.shift()!;
            const prevTile = currentTileRef.current;
            currentTileRef.current = nextStep;
            setCharacterCoord(nextStep);
            // Battle: followers step up, then initiative range check (section 2.2)
            if (prevTile.col !== nextStep.col || prevTile.row !== nextStep.row) {
              partyRef.current?.onLeaderArrive(nextStep, prevTile);
              battleRef.current?.checkEncounter();
            }
            if (battleRef.current?.active) {
              // battle started on this tile: the step is over, stop here
              targetWorldPosRef.current = null;
              moveQueueRef.current = [];
              queue.length = 0;
            } else if (checkWalkInZoneTriggers()) {
              queue.length = 0;
            } else if (queue.length > 0) {
              const upcoming = queue[0];
              const { angle, dir } = getCardinalAngle(nextStep, upcoming);
              targetFacingAngleRef.current = angle;
              setFacingDir(dir);
              targetWorldPosRef.current = getTileWorldPosRef.current(upcoming.col, upcoming.row);
              partyRef.current?.onLeaderDepart(nextStep, upcoming);
            } else {
              targetWorldPosRef.current = null;
              setAnimState('IDLE');
              updateMovementAnimationRef.current(false);
              checkDoorArrival();
              updateInteractableRef.current();
            }
          } else {
            targetWorldPosRef.current = null;
            setAnimState('IDLE');
            updateMovementAnimationRef.current(false);
            if (!checkWalkInZoneTriggers()) {
              checkDoorArrival();
            }
            updateInteractableRef.current();
          }
        } else {
          const dirVec = new THREE.Vector3().subVectors(targetPos, currentPos).normalize();
          currentPos.addScaledVector(dirVec, step);
          charRoot.position.copy(currentPos);
        }

        currentFacingAngleRef.current = THREE.MathUtils.damp(
          currentFacingAngleRef.current,
          targetFacingAngleRef.current,
          20,
          delta
        );
        charRoot.rotation.y = currentFacingAngleRef.current;
      }

      const moving = targetWorldPosRef.current !== null || moveQueueRef.current.length > 0 || !!battleRef.current?.leaderMoving;
      updateCharacterPoseRef.current(delta, elapsed, moving);

      // Battle director (tweens, grids) and the follower chain
      battleRef.current?.tick(delta, elapsed);
      partyRef.current?.tick(delta, elapsed, moveSpeedRef.current, !!battleRef.current?.active);

      // Keep directional sun/shadow rig centered on camera focus & animate player torchlight
      syncSunRigToTarget();
      if (activeAtmosphere.playerTorch) {
        const anchorPos = characterRootRef.current?.position ?? characterPosRef.current;
        const facing = currentFacingAngleRef.current;
        const fwdX = Math.sin(facing);
        const fwdZ = Math.cos(facing);
        const rightX = Math.cos(facing);
        const rightZ = -Math.sin(facing);
        playerTorchLight.position.set(
          anchorPos.x + fwdX * 0.65 + rightX * 0.35,
          anchorPos.y + 2.85,
          anchorPos.z + fwdZ * 0.65 + rightZ * 0.35
        );
        const flicker = 0.92 + Math.sin(elapsed * 7.3) * 0.05 + Math.sin(elapsed * 13.7) * 0.03;
        playerTorchLight.intensity = activeAtmosphere.definition.torchIntensity * flicker;
      }

      // Tick 1-draw-call atmospheric particles (pollen, fireflies, embers, spores)
      atmosphereParticles.update(delta, elapsed, camTarget, activeAtmosphere);

      // Update pooled dynamic PointLights for the nearest placed lights in the active section
      const activeLights = selectNearestLightsForPool(
        placedLightsRef.current,
        activeSectionRef.current,
        camTarget.x,
        camTarget.z,
        MAX_ACTIVE_PLACED_LIGHTS
      );
      const lightFloorY = getPickPlaneY();
      for (let i = 0; i < placedLightPool.length; i++) {
        const pl = placedLightPool[i];
        const cfg = activeLights[i];
        if (cfg) {
          pl.visible = true;
          pl.position.set(cfg.worldX, lightFloorY + cfg.heightY, cfg.worldZ);
          pl.color.set(cfg.color);
          pl.distance = cfg.distance;
          pl.intensity = evaluateLightFlicker(
            cfg.kind,
            cfg.intensity,
            cfg.flicker,
            elapsed,
            hashStringPhase(cfg.id)
          );
        } else if (pl.visible) {
          pl.visible = false;
          pl.intensity = 0;
        }
      }

      // Sync visible light halo sprites with subtle flicker/pulse
      if (placedLightsGroup.children.length > 0) {
        for (const holder of placedLightsGroup.children) {
          if (!holder.visible) continue;
          const lid = holder.userData?.lightId as string | undefined;
          const lCfg = lid ? placedLightsRef.current.find(item => item.id === lid) : undefined;
          if (!lCfg || lCfg.flicker <= 0.01) continue;
          const halo = holder.getObjectByName('LightHalo') as THREE.Sprite | undefined;
          if (halo) {
            const baseScale = (halo.userData?.baseScale as number) || 1.0;
            const phase = (holder.userData?.phase as number) || 0;
            const ratio =
              evaluateLightFlicker(lCfg.kind, 1.0, lCfg.flicker, elapsed, phase);
            const s = baseScale * (0.88 + ratio * 0.12);
            halo.scale.set(s, s, 1);
          }
        }
      }

      if (activeAtmosphere.bloomStrength > 0.01) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }
    };

    // -----------------------------------------------------------------------
    // Battle system (play mode): marching party + battle director
    // -----------------------------------------------------------------------
    if (playModeRef.current) {
      const surfaceY = () => getTileWorldPosRef.current(0, 0).y;
      const isWalkable = (c: number, r: number) => walkableKeysRef.current.has(`${c},${r}`);
      const isPartyWalkable = (c: number, r: number) => {
        const k = `${c},${r}`;
        return walkableKeysRef.current.has(k) && !getSolidBlockedTilesRef.current().has(k);
      };
      const canPartyStep = (a: { col: number; row: number }, b: { col: number; row: number }) => {
        if (getSolidBlockedTilesRef.current().has(`${b.col},${b.row}`)) return false;
        return canStepBetween(a, b, walkableKeysRef.current, blockedEdgesRef.current);
      };
      const baseChar = dungeonProjectRef.current?.baseCharacter ?? baseDataCharRef.current;
      const explicitPartyIds = partyCharacterIdsRef.current;
      const prebuiltRoster = explicitPartyIds && explicitPartyIds.length > 0
        ? buildPartyRoster(charactersRef.current, explicitPartyIds)
        : undefined;
      const party = new Party(
        scene,
        charactersRef.current,
        (c, r) => getTileWorldPosRef.current(c, r),
        isPartyWalkable,
        surfaceY,
        {
          leaderCharacterId: baseChar?.characterId,
          leaderFileName: baseChar?.fileName,
          canStep: canPartyStep,
          prebuiltRoster,
          hidePlaceholdersWhileLoading: true,
          animationAssets: globalAnimAssetsRef.current,
          glbCache,
        }
      );
      partyRef.current = party;
      party.resetAround(currentTileRef.current);
      // Initialize Spark dungeon-run HUD (full Kraft at start of dungeon run)
      const sparkRosterEntry = party.roster.find(r => r.isSpark);
      const sparkChar = sparkRosterEntry?.characterId
        ? charactersRef.current.find(c => c.id === sparkRosterEntry.characterId)
        : undefined;
      const sparkMaxKraft = sparkRosterEntry ? resolveSparkStats(sparkChar?.battleStats).maxKraft : 0;
      if (sparkRosterEntry && sparkMaxKraft > 0) {
        const initialKraft = sparkKraftRef.current ?? sparkMaxKraft;
        const initialDrain = sparkDrainKraftRef.current ?? sparkMaxKraft;
        sparkKraftRef.current = initialKraft;
        sparkDrainKraftRef.current = initialDrain;
        setSparkRunHud({
          kraft: initialKraft,
          drainKraft: initialDrain,
          maxKraft: sparkMaxKraft,
          defeatedCount: defeatedHeroIdsRef.current.size,
        });
      } else {
        setSparkRunHud(null);
      }
      void Promise.all([charReady, envReady, party.ready]).finally(() => {
        if (disposed) return;
        party.resetAround(currentTileRef.current);
        setIsInitialLoading(false);
      });
      const bridge: BattleBridge = {
        scene,
        camera,
        camTarget,
        container,
        getFrustum: () => frustumSize,
        setFrustum: (f: number) => { frustumSize = f; applyCameraFrustum(); },
        tileSize: BLENDER_TILE_SIZE,
        tileToWorld: (c, r) => getTileWorldPosRef.current(c, r),
        isWalkable,
        blockedEdges: () => blockedEdgesRef.current,
        section: () => activeSectionRef.current,
        dungeonId: () => dungeonIdOf(),
        characters: () => charactersRef.current,
        enemies: () => enemiesRef.current,
        assets: () => assetsRef.current,
        partyFormation: () => partyFormationRef.current,
        party: () => partyRef.current,
        npcLibrary: () => npcLibraryRef.current,
        figures: () =>
          placedNpcsRef.current.map(p => {
            const rt = npcRuntimeMapRef.current.get(p.id);
            return rt ? { ...p, col: rt.tile.col, row: rt.tile.row } : p;
          }),
        figureHolder: (id: string) => placedNpcsGroup.children.find(ch => ch.userData?.npcId === id),
        figureName: (f) =>
          (f.enemyTemplateId ? enemiesRef.current.find(e => e.id === f.enemyTemplateId)?.name : undefined)
          ?? charactersRef.current.find(c => c.id === f.characterId)?.name
          ?? npcLibraryRef.current.find(x => x.id === f.libraryId)?.fileName?.replace(/\.(glb|gltf)$/i, '')
          ?? 'Gegner',
        leaderRoot: () => characterRootRef.current,
        leaderTile: () => ({ ...currentTileRef.current }),
        leaderAnimator: () => {
          const leaderCid = partyRef.current?.leaderEntry.characterId;
          const leaderChar = leaderCid ? charactersRef.current.find(c => c.id === leaderCid) : undefined;
          const baseChar = baseDataCharRef.current;
          const mergedClips =
            leaderChar?.model3dClips || baseChar?.model3dClips
              ? { ...baseChar?.model3dClips, ...leaderChar?.model3dClips }
              : undefined;
          const mergedImpacts =
            leaderChar?.model3dImpactTimes || baseChar?.model3dImpactTimes
              ? { ...baseChar?.model3dImpactTimes, ...leaderChar?.model3dImpactTimes }
              : undefined;
          const mergedAbilities =
            leaderChar?.model3dAbilityAnims || baseChar?.model3dAbilityAnims
              ? { ...baseChar?.model3dAbilityAnims, ...leaderChar?.model3dAbilityAnims }
              : undefined;
          const mergedAnimSpeed = leaderChar?.model3dAnimSpeed ?? baseChar?.model3dAnimSpeed;
          return new BattleAnimator(animationMixerRef.current, [...gltfClipsMapRef.current.values()], {
            characterName: leaderChar?.name ?? baseChar?.fileName?.replace(/\.(glb|gltf)$/i, '') ?? 'Anführer',
            model3dClips: mergedClips,
            model3dImpactTimes: mergedImpacts,
            model3dAbilityAnims: mergedAbilities,
            model3dAnimSpeed: mergedAnimSpeed,
            idle: selectedIdleClipRef.current,
            run: selectedRunClipRef.current,
            current: activeActionRef.current,
            onChange: (a) => { activeActionRef.current = a; },
          });
        },
        leaderStop: () => {
          moveQueueRef.current = [];
          targetWorldPosRef.current = null;
          pendingPortalTileRef.current = null;
          setAnimState('IDLE');
        },
        leaderSync: (tile, facing) => {
          moveQueueRef.current = [];
          targetWorldPosRef.current = null;
          currentTileRef.current = { ...tile };
          setCharacterCoord({ ...tile });
          const pos = getTileWorldPosRef.current(tile.col, tile.row);
          characterPosRef.current.copy(pos);
          targetFacingAngleRef.current = facing;
          currentFacingAngleRef.current = facing;
          if (characterRootRef.current) {
            characterRootRef.current.position.copy(pos);
            characterRootRef.current.rotation.y = facing;
          }
        },
        enemyState: () => enemyStateRef.current,
        persistEnemyState: (patch) => {
          enemyStateRef.current = { ...enemyStateRef.current, ...patch };
          onEnemyStateChangeRef.current?.(patch);
        },
        sparkKraft: () => sparkKraftRef.current,
        sparkDrainKraft: () => sparkDrainKraftRef.current,
        defeatedHeroIds: () => defeatedHeroIdsRef.current,
        persistPartyState: (post) => {
          sparkKraftRef.current = post.sparkKraft;
          sparkDrainKraftRef.current = post.sparkDrainKraft;
          const mergedDefeated = new Set(post.defeatedHeroIds);
          for (const id of trapUnrevivableIdsRef.current) mergedDefeated.add(id);
          defeatedHeroIdsRef.current = mergedDefeated;
          if (sparkMaxKraft > 0 && post.sparkKraft !== undefined) {
            setSparkRunHud({
              kraft: post.sparkKraft,
              drainKraft: post.sparkDrainKraft ?? sparkMaxKraft,
              maxKraft: sparkMaxKraft,
              defeatedCount: mergedDefeated.size,
            });
          }
          // Hide unrevived follower models during exploration; restore revived followers
          const p = partyRef.current;
          if (p) {
            for (const f of p.followers) {
              if (!f.pendingModel) {
                const key = f.entry.characterId ?? f.entry.id;
                f.root.visible = !defeatedHeroIdsRef.current.has(key);
              }
            }
          }
          if (post.revivedHeroIds.length > 0 && post.defeatedHeroIds.length > 0) {
            showPortalHint(
              `Spark belebt ${post.revivedHeroIds.length} Gefährten wieder (−${post.reviveCostTotal} Kraft) — ${post.defeatedHeroIds.length} bleiben ausgefallen (Kraft leer).`
            );
          } else if (post.revivedHeroIds.length > 0) {
            showPortalHint(
              `Spark belebt ${post.revivedHeroIds.length} Gefährten wieder (−${post.reviveCostTotal} Kraft).`
            );
          } else if (post.defeatedHeroIds.length > 0) {
            showPortalHint(
              `Sparks Kraft reicht nicht aus: ${post.defeatedHeroIds.length} Gefährten bleiben ausgefallen (Finisher lädt Kraft auf).`
            );
          }
        },
        onFinished: () => {
          setAnimState('IDLE');
          restoreNpcBehaviorsAfterBattleRef.current();
          updateInteractableRef.current();
        },
      };
      attachBattle(bridge);
    } else {
      void Promise.all([charReady, envReady]).finally(() => {
        if (disposed) return;
        setIsInitialLoading(false);
      });
    }

    // -----------------------------------------------------------------------
    // Builder Balance Overlay: INI sight-radius rings & enemy group link lines
    // -----------------------------------------------------------------------
    const balanceOverlayGroup = new THREE.Group();
    balanceOverlayGroup.name = 'BalanceOverlayGroup';
    scene.add(balanceOverlayGroup);
    balanceOverlayGroupRef.current = balanceOverlayGroup;

    const clearBalanceOverlay = () => {
      while (balanceOverlayGroup.children.length > 0) {
        const ch = balanceOverlayGroup.children[0];
        balanceOverlayGroup.remove(ch);
        ch.traverse((o: any) => {
          if (o.geometry) o.geometry.dispose();
          if (o.material) {
            if (Array.isArray(o.material)) o.material.forEach((m: any) => m.dispose());
            else o.material.dispose();
          }
        });
      }
    };

    const rebuildBalanceOverlay = () => {
      clearBalanceOverlay();
      if (playModeRef.current || !showBalanceOverlayRef.current) return;
      const sec = activeSectionRef.current;
      const secEnemies = placedNpcsRef.current.filter(
        n => n.kind === 'enemy' && (n.sectionId ?? 'root') === sec
      );
      if (secEnemies.length === 0) return;

      const surfaceY = getTileWorldPosRef.current(0, 0).y + 0.08;
      const statsOf = (n: PlacedNpcInstance) => {
        if (n.enemyTemplateId) {
          const tpl = enemiesRef.current.find(e => e.id === n.enemyTemplateId);
          if (tpl) return resolveEnemyStats(tpl.battleStats);
        }
        const ch = n.characterId ? charactersRef.current.find(c => c.id === n.characterId) : undefined;
        return resolveEnemyStats(ch?.battleStats);
      };

      const walkable = (c: number, r: number) => walkableKeysRef.current.has(`${c},${r}`);
      const blocked = blockedEdgesRef.current;
      const groupRadiusWorld = ENEMY_GROUP_RADIUS * BLENDER_TILE_SIZE;

      const worldPosOf = new Map<string, THREE.Vector3>();
      for (const e of secEnemies) {
        const wp = getTileWorldPosRef.current(e.col, e.row);
        worldPosOf.set(e.id, wp);
        const st = statsOf(e);
        const radius = Math.max(0.5, st.ini * BLENDER_TILE_SIZE);
        // Subtle orange/rose fill disc + crisp perimeter ring for INI sight range
        const ringGeo = new THREE.RingGeometry(Math.max(0.1, radius - 0.12), radius, 48);
        const ringMat = new THREE.MeshBasicMaterial({
          color: st.ini >= 5 ? 0xf43f5e : 0xf59e0b,
          transparent: true,
          opacity: 0.65,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(wp.x, surfaceY, wp.z);
        balanceOverlayGroup.add(ring);

        const discGeo = new THREE.CircleGeometry(radius, 48);
        const discMat = new THREE.MeshBasicMaterial({
          color: st.ini >= 5 ? 0xf43f5e : 0xf59e0b,
          transparent: true,
          opacity: 0.07,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const disc = new THREE.Mesh(discGeo, discMat);
        disc.rotation.x = -Math.PI / 2;
        disc.position.set(wp.x, surfaceY - 0.01, wp.z);
        balanceOverlayGroup.add(disc);

        // Colored perimeter ring for ENEMY_GROUP_RADIUS (enemies inside without a wall fight together)
        const grpGeo = new THREE.RingGeometry(Math.max(0.1, groupRadiusWorld - 0.08), groupRadiusWorld, 48);
        const grpMat = new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.45,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const grpRing = new THREE.Mesh(grpGeo, grpMat);
        grpRing.rotation.x = -Math.PI / 2;
        grpRing.position.set(wp.x, surfaceY + 0.02, wp.z);
        balanceOverlayGroup.add(grpRing);
      }

      // Draw wall-aware radius group links (matches selectEnemyGroup 1:1)
      for (let i = 0; i < secEnemies.length; i++) {
        for (let j = i + 1; j < secEnemies.length; j++) {
          const a = secEnemies[i];
          const b = secEnemies[j];
          if (tileDist(a, b) > ENEMY_GROUP_RADIUS) continue;
          if (!hasLineOfSight(a, b, walkable, blocked)) continue;
          const pa = worldPosOf.get(a.id)!;
          const pb = worldPosOf.get(b.id)!;
          const lineGeo = new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(pa.x, surfaceY + 0.12, pa.z),
            new THREE.Vector3(pb.x, surfaceY + 0.12, pb.z),
          ]);
          const lineMat = new THREE.LineBasicMaterial({
            color: 0x38bdf8,
            transparent: true,
            opacity: 0.85,
          });
          balanceOverlayGroup.add(new THREE.Line(lineGeo, lineMat));
        }
      }

      // Subtle enemy patrol route preview lines while Balance Overlay is visible
      const propBlocked = getPropBlockedTiles(sec);
      for (const e of secEnemies) {
        if (getNpcBehaviorMode(e) !== 'patrol' || !e.patrolWaypoints?.length) continue;
        const segments = computePatrolPreviewSegments(
          { col: e.col, row: e.row },
          e.patrolWaypoints,
          e.patrolLoop ?? 'loop',
          walkableKeysRef.current,
          blockedEdgesRef.current,
          propBlocked
        );
        for (const seg of segments) {
          const pts = seg.tiles.map(t => new THREE.Vector3(t.col * BLENDER_TILE_SIZE, surfaceY + 0.14, t.row * BLENDER_TILE_SIZE));
          const geo = new THREE.BufferGeometry().setFromPoints(pts);
          const mat = new THREE.LineBasicMaterial({
            color: seg.reachable ? 0xfb7185 : 0xef4444,
            transparent: true,
            opacity: 0.55,
          });
          balanceOverlayGroup.add(new THREE.Line(geo, mat));
        }
      }
    };
    refreshBalanceOverlayRef.current = rebuildBalanceOverlay;
    rebuildBalanceOverlay();

    // -----------------------------------------------------------------------
    // Builder NPC Behavior Overlay: wander radius ring & patrol A* route + badges
    // -----------------------------------------------------------------------
    const npcBehaviorOverlayGroup = new THREE.Group();
    npcBehaviorOverlayGroup.name = 'NpcBehaviorOverlayGroup';
    scene.add(npcBehaviorOverlayGroup);
    npcBehaviorOverlayGroupRef.current = npcBehaviorOverlayGroup;

    const clearNpcBehaviorOverlay = () => {
      while (npcBehaviorOverlayGroup.children.length > 0) {
        const ch = npcBehaviorOverlayGroup.children[0];
        npcBehaviorOverlayGroup.remove(ch);
        ch.traverse((o: any) => {
          if (o.geometry) o.geometry.dispose();
          if (o.material) {
            const disposeMat = (m: any) => {
              if (m.map) m.map.dispose();
              m.dispose();
            };
            if (Array.isArray(o.material)) o.material.forEach(disposeMat);
            else disposeMat(o.material);
          }
        });
      }
    };

    const createWaypointBadgeSprite = (label: string, bgHex: string): THREE.Sprite => {
      const canvas = document.createElement('canvas');
      canvas.width = 96;
      canvas.height = 96;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.beginPath();
        ctx.arc(48, 48, 38, 0, Math.PI * 2);
        ctx.fillStyle = bgHex;
        ctx.fill();
        ctx.lineWidth = 6;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 42px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, 48, 50);
      }
      const tex = new THREE.CanvasTexture(canvas);
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
      const sprite = new THREE.Sprite(mat);
      sprite.scale.set(0.72, 0.72, 1);
      sprite.renderOrder = 15;
      return sprite;
    };

    const rebuildNpcBehaviorOverlay = () => {
      clearNpcBehaviorOverlay();
      if (playModeRef.current) return;
      const selId = selectedNpcIdRef.current;
      if (!selId) return;
      const inst = placedNpcsRef.current.find(n => n.id === selId);
      if (!inst || (inst.sectionId ?? 'root') !== activeSectionRef.current) return;

      const mode = getNpcBehaviorMode(inst);
      if (mode !== 'wander' && mode !== 'patrol') return;

      const surfaceY = getTileWorldPosRef.current(0, 0).y + 0.1;
      const accentHex = inst.kind === 'enemy' ? 0xfb7185 : 0x34d399;
      const accentCss = inst.kind === 'enemy' ? '#e11d48' : '#059669';

      if (mode === 'wander') {
        const radiusWorld = clampWanderRadius(inst.wanderRadius) * BLENDER_TILE_SIZE;
        const wp = getTileWorldPosRef.current(inst.col, inst.row);

        const ring = new THREE.Mesh(
          new THREE.RingGeometry(Math.max(0.15, radiusWorld - 0.12), radiusWorld, 56),
          new THREE.MeshBasicMaterial({
            color: accentHex,
            transparent: true,
            opacity: 0.85,
            side: THREE.DoubleSide,
            depthWrite: false,
          })
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(wp.x, surfaceY, wp.z);
        npcBehaviorOverlayGroup.add(ring);

        const disc = new THREE.Mesh(
          new THREE.CircleGeometry(radiusWorld, 56),
          new THREE.MeshBasicMaterial({
            color: accentHex,
            transparent: true,
            opacity: 0.1,
            side: THREE.DoubleSide,
            depthWrite: false,
          })
        );
        disc.rotation.x = -Math.PI / 2;
        disc.position.set(wp.x, surfaceY - 0.01, wp.z);
        npcBehaviorOverlayGroup.add(disc);
        return;
      }

      // Patrol mode: draw true A* segments, start marker, numbered waypoint discs & badges
      const propBlocked = getPropBlockedTiles(activeSectionRef.current);
      const home = { col: inst.col, row: inst.row };
      const stops = buildPatrolStops(home, inst.patrolWaypoints);
      const segments = computePatrolPreviewSegments(
        home,
        inst.patrolWaypoints,
        inst.patrolLoop ?? 'loop',
        walkableKeysRef.current,
        blockedEdgesRef.current,
        propBlocked
      );

      for (const seg of segments) {
        const pts = seg.tiles.map(
          t => new THREE.Vector3(t.col * BLENDER_TILE_SIZE, surfaceY + 0.08, t.row * BLENDER_TILE_SIZE)
        );
        const geo = new THREE.BufferGeometry().setFromPoints(pts);
        const mat = new THREE.LineBasicMaterial({
          color: seg.reachable ? accentHex : 0xef4444,
          transparent: true,
          opacity: seg.reachable ? 0.95 : 0.75,
        });
        npcBehaviorOverlayGroup.add(new THREE.Line(geo, mat));
      }

      // Draw discs + numbered badges for each waypoint (index 1..N; index 0 is home)
      for (let i = 1; i < stops.length; i++) {
        const st = stops[i];
        const wx = st.col * BLENDER_TILE_SIZE;
        const wz = st.row * BLENDER_TILE_SIZE;
        const pad = new THREE.Mesh(
          new THREE.RingGeometry(0.32, 0.56, 28),
          new THREE.MeshBasicMaterial({
            color: accentHex,
            transparent: true,
            opacity: 0.9,
            side: THREE.DoubleSide,
            depthWrite: false,
          })
        );
        pad.rotation.x = -Math.PI / 2;
        pad.position.set(wx, surfaceY + 0.02, wz);
        npcBehaviorOverlayGroup.add(pad);

        const badge = createWaypointBadgeSprite(String(i), accentCss);
        badge.position.set(wx, surfaceY + 0.75, wz);
        npcBehaviorOverlayGroup.add(badge);
      }

      // Live hover preview while placing patrol waypoints
      if (patrolEditNpcIdRef.current === inst.id && patrolHoverTileRef.current) {
        const hover = patrolHoverTileRef.current;
        const prevStop = stops[stops.length - 1];
        const previewPath = findDungeonPath(prevStop, hover, walkableKeysRef.current, blockedEdgesRef.current, {
          occupied: propBlocked,
        });
        const previewTiles = previewPath.length > 0 ? [prevStop, ...previewPath] : [prevStop, hover];
        const previewPts = previewTiles.map(
          t => new THREE.Vector3(t.col * BLENDER_TILE_SIZE, surfaceY + 0.1, t.row * BLENDER_TILE_SIZE)
        );
        const previewLine = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(previewPts),
          new THREE.LineBasicMaterial({
            color: previewPath.length > 0 ? 0xfbbf24 : 0xef4444,
            transparent: true,
            opacity: 0.85,
          })
        );
        npcBehaviorOverlayGroup.add(previewLine);

        const hoverDisc = new THREE.Mesh(
          new THREE.CircleGeometry(0.45, 24),
          new THREE.MeshBasicMaterial({
            color: previewPath.length > 0 ? 0xfbbf24 : 0xef4444,
            transparent: true,
            opacity: 0.45,
            side: THREE.DoubleSide,
            depthWrite: false,
          })
        );
        hoverDisc.rotation.x = -Math.PI / 2;
        hoverDisc.position.set(hover.col * BLENDER_TILE_SIZE, surfaceY + 0.03, hover.row * BLENDER_TILE_SIZE);
        npcBehaviorOverlayGroup.add(hoverDisc);
      }
    };
    refreshNpcBehaviorOverlayRef.current = rebuildNpcBehaviorOverlay;
    rebuildNpcBehaviorOverlay();

    animate();

    return () => {
      disposed = true;
      glbCache.clear();
      if (glbCacheRef.current === glbCache) glbCacheRef.current = null;
      npcMixersRef.current = [];
      npcRuntimeMapRef.current.clear();
      cancelAnimationFrame(animationFrameId);
      clearBalanceOverlay();
      scene.remove(balanceOverlayGroup);
      balanceOverlayGroupRef.current = null;
      refreshBalanceOverlayRef.current = () => {};
      clearNpcBehaviorOverlay();
      scene.remove(npcBehaviorOverlayGroup);
      npcBehaviorOverlayGroupRef.current = null;
      refreshNpcBehaviorOverlayRef.current = () => {};
      syncNpcBehaviorVisualRef.current = () => {};
      syncAllNpcBehaviorVisualsRef.current = () => {};
      resetNpcRuntimesRef.current = () => {};
      restoreNpcBehaviorsAfterBattleRef.current = () => {};
      detachBattle();
      partyRef.current?.dispose();
      partyRef.current = null;
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('keydown', handleKeyDown);
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      renderer.domElement.removeEventListener('pointerleave', handlePointerLeave);
      renderer.domElement.removeEventListener('wheel', handleWheel);
      renderer.domElement.removeEventListener('contextmenu', handleContextMenu);
      if (renderer.domElement && renderer.domElement.parentNode) {
        renderer.domElement.parentNode.removeChild(renderer.domElement);
      }
      applySectionAtmosphereRef.current = () => {};
      removePlacedLightByIdRef.current = () => {};
      startLightMoveByIdRef.current = () => {};
      updateLightLiveVisualRef.current = () => {};
      syncLightsGroupRef.current = () => {};
      refreshLightVisualSelectionRef.current = () => {};
      scene.remove(atmosphereParticles.points);
      atmosphereParticles.dispose();
      for (const child of placedLightsGroup.children) disposeObjectTree(child);
      placedLightsGroupRef.current = null;
      bloomPass.dispose();
      composer.dispose();
      if (activeSkyTexture) {
        activeSkyTexture.dispose();
        activeSkyTexture = null;
      }
      envRenderTarget.dispose();
      renderer.dispose();
      scene.clear();
    };
  }, [playTactileSfx, attachBattle, detachBattle]);

  // Drag & Drop handlers on viewport
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingFile(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingFile(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingFile(false);

    const file = e.dataTransfer.files?.[0];
    if (file && (file.name.endsWith('.glb') || file.name.endsWith('.gltf'))) {
      const lower = file.name.toLowerCase();
      if (lower.includes('floor') || lower.includes('boden') || lower.includes('chunk')) {
        setActiveTab('floor');
        processFloorGLBFile(file);
      } else if (lower.includes('door') || lower.includes('tuer') || lower.includes('tür') || lower.includes('gate') || lower.includes('portal')) {
        setActiveTab('door');
        processDoorGLBFile(file);
      } else if (lower.includes('wall') || lower.includes('wand') || lower.includes('mauer')) {
        setActiveTab('wall');
        processWallGLBFile(file);
      } else {
        const inferred = inferDungeonAssetType(file.name);
        if (inferred === 'building') {
          setActiveTab('building');
          processPropGLBFile(file, 'building');
        } else if (inferred === 'prop') {
          setActiveTab('prop');
          processPropGLBFile(file, 'prop');
        } else if (activeTab === 'floor') {
          processFloorGLBFile(file);
        } else if (activeTab === 'wall') {
          processWallGLBFile(file);
        } else if (activeTab === 'door') {
          processDoorGLBFile(file);
        } else if (activeTab === 'building') {
          processPropGLBFile(file, 'building');
        } else if (activeTab === 'prop') {
          processPropGLBFile(file, 'prop');
        } else {
          setActiveTab('character');
          processGLBFile(file);
        }
      }
    } else {
      alert("Bitte ziehe eine 3D-Modelldatei im .glb- oder .gltf-Format auf die Bühne.");
    }
  };

  const handleCharFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processGLBFile(file);
    }
  };

  const handleFloorFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processFloorGLBFile(file);
    }
  };

  const handleWallFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processWallGLBFile(file);
    }
  };

  const handleDoorFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processDoorGLBFile(file);
    }
  };

  // Builder Test-Gruppe: mount/update marching Party (1–3 active characters + optional Spark)
  const testPartySpark = characters.find(c => isPassivePartyMember(c));
  const testPartyActiveCandidates = characters.filter(c => !isPassivePartyMember(c) && c.alignment !== 'boese');
  const hadBuilderPartyRef = useRef(false);

  useEffect(() => {
    if (playModeRef.current) return;
    let cancelled = false;

    const validHeroIds = builderPartyHeroIds.filter(id => charactersRef.current.some(c => c.id === id)).slice(0, 3);
    const sparkId = builderIncludeSpark && testPartySpark ? testPartySpark.id : undefined;
    const orderedIds = sparkId ? [...validHeroIds, sparkId] : [...validHeroIds];

    // Tear down any previous builder test party
    partyRef.current?.dispose();
    partyRef.current = null;

    if (orderedIds.length === 0) {
      if (hadBuilderPartyRef.current) {
        hadBuilderPartyRef.current = false;
        void clearActiveCharacter();
      }
      return;
    }
    hadBuilderPartyRef.current = true;

    // Load leader (first member) onto the main walking character root if it has a 3D model
    const leaderChar = charactersRef.current.find(c => c.id === orderedIds[0]);
    if (leaderChar?.model3dSrc && baseDataCharRef.current?.characterId !== leaderChar.id) {
      void loadCharacterFromProject(leaderChar);
    }

    // Spawn marching followers when 2+ party members are selected
    if (orderedIds.length > 1 && sceneRef.current) {
      const prebuiltRoster = buildPartyRoster(charactersRef.current, orderedIds);
      if (prebuiltRoster.length > 1) {
        const party = new Party(
          sceneRef.current,
          charactersRef.current,
          (c, r) => getTileWorldPosRef.current(c, r),
          (c, r) => {
            const k = `${c},${r}`;
            return walkableKeysRef.current.has(k) && !getSolidBlockedTilesRef.current().has(k);
          },
          () => getTileWorldPosRef.current(0, 0).y,
          {
            canStep: (a, b) => {
              if (getSolidBlockedTilesRef.current().has(`${b.col},${b.row}`)) return false;
              return canStepBetween(a, b, walkableKeysRef.current, blockedEdgesRef.current);
            },
            prebuiltRoster,
            hidePlaceholdersWhileLoading: true,
            animationAssets: globalAnimAssetsRef.current,
            glbCache: glbCacheRef.current ?? undefined,
          }
        );
        partyRef.current = party;
        party.resetAround(currentTileRef.current);
        void party.ready.then(() => {
          if (!cancelled && partyRef.current === party) {
            party.resetAround(currentTileRef.current);
          }
        });
      }
    }

    return () => {
      cancelled = true;
    };
  }, [builderPartyHeroIds, builderIncludeSpark, testPartySpark?.id, loadCharacterFromProject, clearActiveCharacter]);

  const toggleBuilderPartyHero = (charId: string) => {
    setBuilderPartyHeroIds(prev => {
      if (prev.includes(charId)) return prev.filter(id => id !== charId);
      if (prev.length >= 3) return prev;
      return [...prev, charId];
    });
    playTactileSfx('click');
  };

  // Merged chunk libraries per type: project-wide 3D Assets first + any legacy dungeon-local chunks
  type SidebarChunkItem = ChunkLibraryEntry & { isProjectAsset: boolean };
  const mergeChunkEntries = (type: ChunkType): SidebarChunkItem[] => {
    const projectItems: SidebarChunkItem[] = toProjectChunkEntries(assets)
      .filter(e => e.type === type)
      .map(e => ({ ...e, isProjectAsset: true }));
    const seenAssetIds = new Set(projectItems.map(e => e.assetId).filter(Boolean));
    const localItems: SidebarChunkItem[] = chunkLibrary
      .filter(e => e.type === type && (!e.assetId || !seenAssetIds.has(e.assetId)))
      .map(e => ({ ...e, isProjectAsset: false }));
    return [...projectItems, ...localItems];
  };

  const floorLibrary = mergeChunkEntries('floor');
  const wallLibrary = mergeChunkEntries('wall');
  const doorLibrary = mergeChunkEntries('door');
  const buildingLibrary = mergeChunkEntries('building');
  const propLibrary = mergeChunkEntries('prop');
  const villageNpcLibrary: SidebarChunkItem[] = (() => {
    const projectItems: SidebarChunkItem[] = toProjectChunkEntries(assets)
      .filter(e => e.type === 'npc')
      .map(e => ({ ...e, isProjectAsset: true }));
    const seenAssetIds = new Set(projectItems.map(e => e.assetId).filter(Boolean));
    const localItems: SidebarChunkItem[] = npcLibrary
      .filter(e => e.kind === 'npc' && (!e.assetId || !seenAssetIds.has(e.assetId)))
      .map(e => ({
        id: e.id,
        type: 'npc' as const,
        fileName: e.fileName,
        fileSize: e.fileSize,
        assetId: e.assetId,
        dataBase64: e.dataBase64,
        isProjectAsset: false,
      }));
    return [...projectItems, ...localItems];
  })();
  const floorPlacedCount = placedChunks.filter(p => p.type === 'floor').length;
  const wallPlacedCount = placedChunks.filter(p => p.type === 'wall').length;
  const doorPlacedCount = placedChunks.filter(p => p.type === 'door').length;
  const buildingPlacedCount = placedProps.filter(p => p.kind === 'building').length;
  const propPlacedCount = placedProps.filter(p => p.kind === 'prop').length;
  const villageNpcPlacedCount = placedNpcs.filter(p => p.kind === 'npc' && !p.characterId).length;
  const portalZonePlacedCount = placedZones.filter(z => z.kind === 'portal').length;
  const eventZonePlacedCount = placedZones.filter(z => z.kind === 'event').length;
  const activeSectionLights = placedLights.filter(l => (l.sectionId ?? 'root') === activeSection);
  const lightPlacedCounts: Record<DungeonLightKind, number> = {
    lantern: activeSectionLights.filter(l => l.kind === 'lantern').length,
    torch: activeSectionLights.filter(l => l.kind === 'torch').length,
    campfire: activeSectionLights.filter(l => l.kind === 'campfire').length,
    arcane: activeSectionLights.filter(l => l.kind === 'arcane').length,
    crystal: activeSectionLights.filter(l => l.kind === 'crystal').length,
  };
  const portraitAssets = assets.filter(a => a.assetType !== 'model' && a.assetType !== 'audio' && a.category !== 'dungeon_3d' && !!a.fileUrl);

  const placeableCharacters = characters.filter(c => !!c.model3dSrc);
  const placeableEnemies = enemies.filter(e => !!e.model3dSrc);

  return (
    <div 
      className="relative w-full h-screen bg-gray-950 select-none overflow-hidden font-sans"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Hidden File Inputs for 4 Assets */}
      <input
        ref={charFileInputRef}
        type="file"
        accept=".glb,.gltf"
        onChange={handleCharFileInputChange}
        className="hidden"
      />
      <input
        ref={floorFileInputRef}
        type="file"
        accept=".glb,.gltf"
        onChange={handleFloorFileInputChange}
        className="hidden"
      />
      <input
        ref={wallFileInputRef}
        type="file"
        accept=".glb,.gltf"
        onChange={handleWallFileInputChange}
        className="hidden"
      />
      <input
        ref={doorFileInputRef}
        type="file"
        accept=".glb,.gltf"
        onChange={handleDoorFileInputChange}
        className="hidden"
      />
      <input
        ref={buildingFileInputRef}
        type="file"
        accept=".glb,.gltf"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) processPropGLBFile(f, 'building');
          e.target.value = '';
        }}
        className="hidden"
      />
      <input
        ref={propFileInputRef}
        type="file"
        accept=".glb,.gltf"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) processPropGLBFile(f, 'prop');
          e.target.value = '';
        }}
        className="hidden"
      />
      <input
        ref={npcFileInputRef}
        type="file"
        accept=".glb,.gltf"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) processNpcGLBFile(f, 'npc');
          e.target.value = '';
        }}
        className="hidden"
      />
      <input
        ref={enemyFileInputRef}
        type="file"
        accept=".glb,.gltf"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) processNpcGLBFile(f, 'enemy');
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* 3D WebGL Canvas */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* DRAG & DROP OVERLAY WITH 4 TARGETS */}
      {isDraggingFile && (
        <div className="absolute inset-0 z-50 bg-black/85 backdrop-blur-md flex flex-col items-center justify-center p-6 border-4 border-dashed border-cyan-400">
          <Upload size={54} className="text-cyan-400 mb-4 animate-bounce" />
          <h2 className="text-2xl font-bold text-white tracking-wide mb-2">GLB-Datei hier ablegen</h2>
          <p className="text-gray-300 text-sm mb-6 text-center max-w-xl">
            Dateinamen wie &apos;floor&apos;/&apos;boden&apos;, &apos;wall&apos;/&apos;wand&apos;, &apos;door&apos;/&apos;tür&apos;, &apos;house&apos;/&apos;cottage&apos;/&apos;building&apos; oder &apos;chest&apos;/&apos;truhe&apos;/&apos;prop&apos; werden automatisch erkannt.
          </p>

          <div className="grid grid-cols-2 md:grid-cols-3 gap-4 w-full max-w-3xl">
            <div className={`p-4 rounded-xl border flex flex-col items-center text-center transition-all ${
              activeTab === 'floor' ? 'bg-emerald-950/60 border-emerald-400 text-emerald-200' : 'bg-gray-900/60 border-gray-700 text-gray-300'
            }`}>
              <Square size={28} className="text-emerald-400 mb-2" />
              <span className="font-bold text-sm">Bodenplatte (8×8m)</span>
              <span className="text-[11px] text-gray-400 mt-1">Basis-Chunk 8×8m, Kopien rastern aufs Grid</span>
            </div>

            <div className={`p-4 rounded-xl border flex flex-col items-center text-center transition-all ${
              activeTab === 'wall' ? 'bg-amber-950/60 border-amber-400 text-amber-200' : 'bg-gray-900/60 border-gray-700 text-gray-300'
            }`}>
              <Box size={28} className="text-amber-400 mb-2" />
              <span className="font-bold text-sm">Wand (8m)</span>
              <span className="text-[11px] text-gray-400 mt-1">Left_Wall &amp; Upper_Wall (4m Höhe)</span>
            </div>

            <div className={`p-4 rounded-xl border flex flex-col items-center text-center transition-all ${
              activeTab === 'door' ? 'bg-purple-950/60 border-purple-400 text-purple-200' : 'bg-gray-900/60 border-gray-700 text-gray-300'
            }`}>
              <DoorClosed size={28} className="text-purple-400 mb-2" />
              <span className="font-bold text-sm">Tür (.glb)</span>
              <span className="text-[11px] text-gray-400 mt-1">Mitte linke Wand / 90° obere Wand</span>
            </div>

            <div className={`p-4 rounded-xl border flex flex-col items-center text-center transition-all ${
              activeTab === 'building' ? 'bg-sky-950/60 border-sky-400 text-sky-200' : 'bg-gray-900/60 border-gray-700 text-gray-300'
            }`}>
              <Home size={28} className="text-sky-400 mb-2" />
              <span className="font-bold text-sm">Gebäude (Buildings)</span>
              <span className="text-[11px] text-gray-400 mt-1">Häuser &amp; Bauwerke frei auf Boden-Kacheln</span>
            </div>

            <div className={`p-4 rounded-xl border flex flex-col items-center text-center transition-all ${
              activeTab === 'prop' ? 'bg-teal-950/60 border-teal-400 text-teal-200' : 'bg-gray-900/60 border-gray-700 text-gray-300'
            }`}>
              <Package size={28} className="text-teal-400 mb-2" />
              <span className="font-bold text-sm">Sonstige Assets</span>
              <span className="text-[11px] text-gray-400 mt-1">Truhen, Deko &amp; Objekte frei platzierbar</span>
            </div>

            <div className={`p-4 rounded-xl border flex flex-col items-center text-center transition-all ${
              activeTab === 'character' ? 'bg-cyan-950/60 border-cyan-400 text-cyan-200' : 'bg-gray-900/60 border-gray-700 text-gray-300'
            }`}>
              <User size={28} className="text-cyan-400 mb-2" />
              <span className="font-bold text-sm">Charakter (.glb)</span>
              <span className="text-[11px] text-gray-400 mt-1">1:1 Originalmaßstab mit Animationen</span>
            </div>
          </div>
        </div>
      )}

      {/* INITIAL DUNGEON / LOCATION LOADING SCREEN (random image from Assets -> Ladebildschirme) */}
      {isInitialLoading && (
        <DungeonLoadingScreen
          assets={assets}
          locationName={dungeonProject?.name}
          progress={initLoadProgress}
          showUploadHint={!playMode}
        />
      )}

      {/* LOADING OVERLAY */}
      {isLoadingModel && (
        <div className="absolute inset-0 z-50 bg-black/75 backdrop-blur-sm flex flex-col items-center justify-center pointer-events-none">
          <div className="w-12 h-12 border-4 border-cyan-500 border-t-transparent rounded-full animate-spin mb-4" />
          <h3 className="text-lg font-bold text-white">{loadingMessage}</h3>
        </div>
      )}

      {/* TOP BAR */}
      <div className="absolute top-0 left-0 right-0 p-3 md:p-5 flex items-center justify-between pointer-events-none z-20">
        <button
          onClick={onExit}
          className="pointer-events-auto flex items-center gap-2 px-3.5 py-2 bg-gray-900/95 hover:bg-gray-800 text-gray-200 hover:text-white border border-gray-700/80 rounded-xl shadow-xl transition-all font-semibold text-xs group active:scale-95"
          title={playMode ? 'Dungeon verlassen (auch ESC)' : 'Zurück zum Editor Hauptmenü'}
        >
          <ArrowLeft size={16} className="group-hover:-translate-x-1 transition-transform text-emerald-400" />
          <span>
            {playMode
              ? `Weltkarte${dungeonProject ? ` — ${dungeonProject.name}` : ''}`
              : 'Zurück zum Editor'}
          </span>
        </button>

        {/* PLAY MODE: Spark Heal & Drain bars (persist across battles for this dungeon run) */}
        {playMode && !battleUi.active && sparkRunHud && (
          <div
            className={`pointer-events-auto flex items-center gap-2.5 px-3 py-1.5 bg-gray-950/90 border rounded-2xl text-xs shadow-xl backdrop-blur-md ${
              sparkRunHud.kraft < SPARK_HEAL_COST || sparkRunHud.drainKraft < SPARK_DRAIN_COST
                ? 'border-rose-500/70'
                : 'border-amber-500/60'
            }`}
            title="Sparks Leisten für diesen Dungeon-Durchlauf: Heil-Leiste (+30 % bei Finish) & Entzugs-Leiste (+30 % bei Execute). Verlassen des Dungeons stellt alles wieder her."
          >
            <div className="flex items-center gap-1 font-bold text-amber-200">
              <Sparkles size={13} className="text-amber-300" />
              <span>Spark</span>
            </div>
            <div className="flex items-center gap-1" title="Heil- & Wiederbelebungs-Leiste (+30 % bei Finish)">
              <Heart size={11} className={sparkRunHud.kraft < SPARK_HEAL_COST ? 'text-rose-400' : 'text-emerald-400'} />
              <div className="w-16 h-2 bg-black/70 rounded-full overflow-hidden border border-white/10">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${Math.max(0, Math.min(100, (sparkRunHud.kraft / Math.max(1, sparkRunHud.maxKraft)) * 100))}%`,
                    background: sparkRunHud.kraft < SPARK_HEAL_COST ? '#f43f5e' : '#10b981',
                  }}
                />
              </div>
              <span className={`font-mono text-[10px] font-bold tabular-nums ${sparkRunHud.kraft < SPARK_HEAL_COST ? 'text-rose-300' : 'text-emerald-200'}`}>
                {sparkRunHud.kraft}%
              </span>
            </div>
            <div className="flex items-center gap-1" title="Kraftentzugs-Leiste (+30 % bei Execute)">
              <Zap size={11} className={sparkRunHud.drainKraft < SPARK_DRAIN_COST ? 'text-rose-400' : 'text-amber-300'} />
              <div className="w-16 h-2 bg-black/70 rounded-full overflow-hidden border border-white/10">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${Math.max(0, Math.min(100, (sparkRunHud.drainKraft / Math.max(1, sparkRunHud.maxKraft)) * 100))}%`,
                    background: sparkRunHud.drainKraft < SPARK_DRAIN_COST ? '#f43f5e' : '#f59e0b',
                  }}
                />
              </div>
              <span className={`font-mono text-[10px] font-bold tabular-nums ${sparkRunHud.drainKraft < SPARK_DRAIN_COST ? 'text-rose-300' : 'text-amber-200'}`}>
                {sparkRunHud.drainKraft}%
              </span>
            </div>
            {sparkRunHud.defeatedCount > 0 && (
              <span className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-950/80 border border-rose-600/60 text-rose-200 text-[10px] font-bold">
                <Skull size={10} />
                {sparkRunHud.defeatedCount} ausgefallen
              </span>
            )}
          </div>
        )}

        {/* Compact Dungeon Name Badge — builder only */}
        {!playMode && dungeonProject && (
          <div className="pointer-events-auto hidden md:flex items-center gap-2 px-3 py-1.5 bg-gray-900/90 border border-gray-800 rounded-xl text-xs shadow-xl backdrop-blur-md">
            <Layers size={13} className="text-emerald-400" />
            <span className="font-semibold text-gray-200 max-w-[240px] truncate">{dungeonProject.name}</span>
          </div>
        )}

        {/* Right Status Pill + Builder BGM Mute Toggle */}
        <div className="pointer-events-auto flex items-center gap-2">
          {!playMode && onToggleBuilderBgmMuted && (
            <button
              type="button"
              onClick={onToggleBuilderBgmMuted}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border shadow-xl transition-all cursor-pointer active:scale-95 ${
                builderBgmMuted
                  ? 'bg-gray-900/95 border-rose-700/60 text-rose-300 hover:bg-gray-800'
                  : 'bg-gray-900/95 border-emerald-700/60 text-emerald-300 hover:bg-gray-800'
              }`}
              title={
                builderBgmMuted
                  ? 'Hintergrundmusik im Dungeon-Builder einschalten'
                  : 'Hintergrundmusik beim Bauen stummschalten'
              }
            >
              {builderBgmMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
              <span className="hidden sm:inline">{builderBgmMuted ? 'Musik aus' : 'Musik an'}</span>
            </button>
          )}
          <div className="flex items-center gap-2.5 px-3 py-1.5 bg-gray-900/90 border border-gray-800 rounded-xl text-xs shadow-xl">
            <div className="flex items-center gap-1.5">
              <span className="text-gray-400">Kachel:</span>
              <span className="font-mono font-bold text-cyan-300 bg-gray-800 px-1.5 py-0.5 rounded">
                [{characterCoord.col}, {characterCoord.row}]
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-gray-400">Blick:</span>
              <span className="font-mono font-semibold text-amber-400">
                {facingDir}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                animState === 'RUN' ? 'bg-emerald-950 text-emerald-400 border border-emerald-700' : 'bg-gray-800 text-gray-300'
              }`}>
                {animState}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* GLB OPTIMIZATION REPORT FLOATER */}
      {glbReport && (
        <div className="absolute top-16 right-4 z-40 max-w-sm w-[calc(100%-2rem)] bg-gray-900/95 backdrop-blur-md border border-cyan-500/60 rounded-2xl p-3.5 shadow-2xl text-xs space-y-2 pointer-events-auto">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-cyan-300 truncate">
              GLB-Bericht: {glbReport.fileName || 'Modell.glb'}
            </span>
            <button
              type="button"
              onClick={() => setGlbReport(null)}
              className="text-gray-400 hover:text-white"
              title="Bericht schließen"
            >
              <X size={14} />
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2 text-[11px] text-gray-300">
            <div>
              <span className="text-gray-500 block">Größe</span>
              <span className="font-mono">
                {formatBytes(glbReport.originalBytes)} → <strong className="text-emerald-400">{formatBytes(glbReport.optimizedBytes)}</strong>
                {glbReport.originalBytes > 0 && glbReport.optimizedBytes < glbReport.originalBytes && (
                  <span className="text-emerald-400 block">
                    (-{Math.round((1 - glbReport.optimizedBytes / glbReport.originalBytes) * 100)}%)
                  </span>
                )}
              </span>
            </div>
            <div>
              <span className="text-gray-500 block">Dreiecke</span>
              <span className="font-mono">{glbReport.triangles.toLocaleString('de-DE')}</span>
            </div>
            <div>
              <span className="text-gray-500 block">Max. Textur</span>
              <span className="font-mono">
                {glbReport.maxTextureResolution > 0 ? `${glbReport.maxTextureResolution} px` : 'Keine'}
              </span>
            </div>
          </div>
          {glbReport.warnings.length > 0 && (
            <div className="bg-amber-950/70 border border-amber-700/60 text-amber-200 rounded-lg p-2 text-[11px] space-y-0.5">
              {glbReport.warnings.map((w, idx) => (
                <div key={idx}>⚠ {w}</div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TILE HOVER FLOATER */}
      {hoveredCoord && !placementMode && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 pointer-events-none z-10 transition-all duration-150">
          <div className="bg-gray-900/90 border border-cyan-500/40 px-3.5 py-1 rounded-full text-xs text-cyan-300 font-mono shadow-2xl flex items-center gap-2">
            <Footprints size={14} className="text-cyan-400" />
            <span>Klick: Schritt nach Kachel <strong>[{hoveredCoord.col}, {hoveredCoord.row}]</strong></span>
          </div>
        </div>
      )}

      {/* PLACEMENT MODE HUD */}
      {placementMode && (
        <div className="absolute inset-x-0 top-16 flex justify-center px-4 pointer-events-none z-30">
          <div className="pointer-events-auto bg-gray-900/95 backdrop-blur-md border border-cyan-500/60 rounded-2xl px-4 py-2.5 shadow-2xl flex flex-wrap items-center gap-3 max-w-full">
            <div className={`flex items-center gap-2 ${(placementMode.moveInstanceId || placementMode.movePropId || placementMode.moveNpcId) ? 'text-amber-300' : 'text-cyan-300'}`}>
              <Move size={18} />
              <span className="font-bold text-sm tracking-wide">
                {placementMode.moveInstanceId ? 'Chunk verschieben — Zielfeld wählen'
                  : placementMode.movePropId ? 'Objekt verschieben — Boden-Position wählen'
                  : placementMode.moveNpcId ? 'Figur verschieben — Zielfeld wählen'
                  : placementMode.type === 'building' ? 'Gebäude platzieren'
                  : placementMode.type === 'prop' ? 'Asset platzieren'
                  : placementMode.type === 'npc' || placementMode.type === 'enemy' ? 'Charakter platzieren'
                  : 'Platzierungsmodus'}
              </span>
            </div>
            <span className="text-xs text-gray-200 font-mono bg-gray-800 px-2 py-1 rounded-lg max-w-[180px] truncate" title={placementMode.fileName}>
              {placementMode.fileName}
            </span>
            <span className="text-xs text-amber-300 font-mono font-bold bg-amber-950/60 border border-amber-700/60 px-2 py-1 rounded-lg">
              Drehung: {placementMode.rotationY}°
            </span>
            {(isPropKind(placementMode.type) || isCharKind(placementMode.type)) && (
              <div className="flex items-center gap-1 bg-gray-800/90 border border-gray-700 rounded-lg px-1.5 py-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => adjustGhostScale(-0.1)}
                  className="px-1.5 py-0.5 text-gray-300 hover:text-white hover:bg-gray-700 rounded font-bold"
                  title="Verkleinern (-)"
                >
                  −
                </button>
                <span className="font-mono text-sky-300 font-bold px-1 min-w-[44px] text-center">
                  {(placementMode.scale ?? 1.0).toFixed(2)}×
                </span>
                <button
                  type="button"
                  onClick={() => adjustGhostScale(0.1)}
                  className="px-1.5 py-0.5 text-gray-300 hover:text-white hover:bg-gray-700 rounded font-bold"
                  title="Vergrößern (+)"
                >
                  +
                </button>
              </div>
            )}
            {isPropKind(placementMode.type) && (
              <button
                type="button"
                onClick={() => setPropGridSnap(v => !v)}
                className={`px-2 py-1 rounded-lg border text-xs font-semibold flex items-center gap-1 transition-colors ${
                  propGridSnap
                    ? 'bg-sky-600 text-white border-sky-400'
                    : 'bg-gray-800 text-gray-300 border-gray-700 hover:text-white'
                }`}
                title="Zwischen freier Platzierung und Kachel-Raster umschalten (Taste G oder Shift gedrückt halten)"
              >
                <Magnet size={12} />
                <span>{propGridSnap ? 'Raster' : 'Frei'}</span>
              </button>
            )}
            <div className="hidden md:flex items-center gap-1.5 text-[11px] text-gray-400">
              <span className="text-cyan-400 font-semibold">Linksklick</span> = {(placementMode.moveInstanceId || placementMode.movePropId || placementMode.moveNpcId) ? 'ablegen' : 'platzieren'}
              <span className="text-gray-600">•</span>
              <span className="text-cyan-400 font-semibold">Mausrad</span> = {(isPropKind(placementMode.type) || isCharKind(placementMode.type)) ? '45° (Shift 15°)' : '90° drehen'}
              {(isPropKind(placementMode.type) || isCharKind(placementMode.type)) && (
                <>
                  <span className="text-gray-600">•</span>
                  <span className="text-cyan-400 font-semibold">+/−</span> = Größe
                </>
              )}
              <span className="text-gray-600">•</span>
              <span className="text-rose-400 font-semibold">ESC / Rechtsklick</span> = {(placementMode.moveInstanceId || placementMode.movePropId || placementMode.moveNpcId) ? 'alte Position' : 'fertig'}
            </div>
            <button
              onClick={cancelPlacement}
              className="ml-auto px-2.5 py-1 bg-red-950/50 hover:bg-red-900/70 text-red-300 hover:text-white border border-red-800/60 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors"
            >
              <X size={13} />
              <span>{(placementMode.moveInstanceId || placementMode.movePropId) ? 'Abbrechen' : 'Fertig'}</span>
            </button>
          </div>
        </div>
      )}

      {/* CHUNK EDIT TOOLBAR: sections, door links, move / delete placed copies */}
      {!placementMode && !playMode && (
        <div className="absolute inset-x-0 top-16 flex justify-center px-4 pointer-events-none z-20">
          <div className="pointer-events-auto bg-gray-900/95 backdrop-blur-md border border-gray-700/80 rounded-2xl px-3 py-2 shadow-2xl flex flex-wrap items-center gap-2 max-w-full">
            {editMode === 'link' ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold px-2 py-1 rounded-lg border text-purple-200 bg-purple-950/60 border-purple-700/60">
                  Türen verbinden
                </span>
                <span className="text-[11px] text-gray-400 hidden md:inline">
                  {linkPickName
                    ? `Tür "${linkPickName}" gewählt — jetzt den Abschnitt oben wechseln und die Partner-Tür anklicken`
                    : 'Tür anklicken (wird gelb markiert) → Abschnitt wechseln → Partner-Tür anklicken. Verbundene Tür anklicken = trennen (mit Rückfrage)'}
                </span>
              </div>
            ) : editMode ? (
              <>
                <span className={`text-xs font-bold px-2 py-1 rounded-lg border ${
                  editMode === 'move'
                    ? 'text-amber-200 bg-amber-950/60 border-amber-700/60'
                    : 'text-rose-200 bg-rose-950/60 border-rose-700/60'
                }`}>
                  {editMode === 'move' ? 'Verschieben-Modus' : 'Entfernen-Modus'}
                </span>
                <span className="text-[11px] text-gray-400 hidden md:inline">
                  {editMode === 'move'
                    ? 'Chunk anklicken zum Aufnehmen — Klick legt ihn ab, Mausrad dreht'
                    : 'Chunk anklicken, um die Kopie zu löschen'}
                </span>
              </>
            ) : (
              <span className="text-[11px] text-gray-500 font-semibold uppercase tracking-wider hidden md:inline">
                Abschnitt & Kopien:
              </span>
            )}

            <select
              value={activeSection}
              onChange={(e) => selectSection(e.target.value)}
              className="px-2 py-1 text-xs font-semibold rounded-lg border bg-gray-800 text-gray-200 border-gray-700"
              title="Welcher Abschnitt sichtbar ist und wo neue Chunks platziert werden"
            >
              {sections.map(s => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
            <button
              onClick={createSection}
              className="px-2 py-1 text-xs font-semibold rounded-lg border flex items-center gap-1.5 bg-gray-800 text-emerald-300 border-gray-700 hover:text-white hover:bg-gray-700 transition-colors"
              title="Einen neuen, leeren Abschnitt anlegen und aktiv schalten"
            >
              + Abschnitt
            </button>
            <button
              onClick={() => { toggleEditMode('link'); playTactileSfx('click'); }}
              className={`px-2 py-1 text-xs font-semibold rounded-lg border flex items-center gap-1.5 transition-colors ${
                editMode === 'link'
                  ? 'bg-purple-600 text-white border-purple-400'
                  : 'bg-gray-800 text-gray-300 border-gray-700 hover:text-white hover:bg-gray-700'
              }`}
            >
              Türen verbinden
            </button>
            <button
              onClick={() => { toggleEditMode('move'); playTactileSfx('click'); }}
              disabled={placedChunks.length === 0 && placedProps.length === 0 && placedNpcs.length === 0 && placedZones.length === 0 && placedLights.length === 0}
              className={`px-2 py-1 text-xs font-semibold rounded-lg border flex items-center gap-1.5 transition-colors disabled:opacity-40 ${
                editMode === 'move'
                  ? 'bg-amber-600 text-white border-amber-400'
                  : 'bg-gray-800 text-gray-300 border-gray-700 hover:text-white hover:bg-gray-700'
              }`}
            >
              <Move size={13} /> Verschieben
            </button>
            <button
              onClick={() => { toggleEditMode('delete'); playTactileSfx('click'); }}
              disabled={placedChunks.length === 0 && placedProps.length === 0 && placedNpcs.length === 0 && placedZones.length === 0 && placedLights.length === 0}
              className={`px-2 py-1 text-xs font-semibold rounded-lg border flex items-center gap-1.5 transition-colors disabled:opacity-40 ${
                editMode === 'delete'
                  ? 'bg-rose-600 text-white border-rose-400'
                  : 'bg-gray-800 text-gray-300 border-gray-700 hover:text-white hover:bg-gray-700'
              }`}
            >
              <Trash2 size={13} /> Entfernen
            </button>
            <button
              onClick={() => {
                setShowBalanceOverlay(v => {
                  const next = !v;
                  if (next) setShowAtmospherePanel(false);
                  return next;
                });
                playTactileSfx('click');
              }}
              className={`px-2 py-1 text-xs font-semibold rounded-lg border flex items-center gap-1.5 transition-colors ${
                showBalanceOverlay
                  ? 'bg-amber-600 text-white border-amber-300'
                  : 'bg-gray-800 text-gray-300 border-gray-700 hover:text-white hover:bg-gray-700'
              }`}
              title="Zeigt INI-Sichtradien und Kampfgruppen-Verbindungen aller Gegner im aktuellen Abschnitt"
            >
              <Eye size={13} /> Sichtweite &amp; Gruppen
            </button>
            <button
              onClick={() => {
                setShowAtmospherePanel(v => {
                  const next = !v;
                  if (next) setShowBalanceOverlay(false);
                  return next;
                });
                playTactileSfx('click');
              }}
              className={`px-2 py-1 text-xs font-semibold rounded-lg border flex items-center gap-1.5 transition-colors ${
                showAtmospherePanel
                  ? 'bg-amber-500 text-gray-950 border-amber-300'
                  : 'bg-gray-800 text-amber-200 border-gray-700 hover:text-white hover:bg-gray-700'
              }`}
              title="Licht, Schatten, Tageszeit-Presets und Nebel für den aktuellen Abschnitt anpassen"
            >
              <Sun size={13} /> Licht &amp; Ambiente
            </button>
          </div>
        </div>
      )}

      {/* BUILDER: Lighting & Atmosphere Popover (per section) */}
      {!playMode && showAtmospherePanel && (() => {
        const curSec = sections.find(s => s.id === activeSection);
        return (
          <DungeonAtmospherePanel
            sectionName={curSec?.name || 'Abschnitt 1'}
            sectionCount={sections.length}
            atmosphere={curSec?.atmosphere}
            onChange={updateActiveSectionAtmosphere}
            onApplyToAllSections={applyAtmosphereToAllSections}
            onClose={() => setShowAtmospherePanel(false)}
          />
        );
      })()}

      {/* BUILDER: Encounter Balance Summary when Balance Overlay is active */}
      {!playMode && showBalanceOverlay && (() => {
        const secEnemies = placedNpcs.filter(n => n.kind === 'enemy' && (n.sectionId ?? 'root') === activeSection);
        const statsOf = (n: PlacedNpcInstance) => {
          if (n.enemyTemplateId) {
            const tpl = enemies.find(e => e.id === n.enemyTemplateId);
            if (tpl) return resolveEnemyStats(tpl.battleStats);
          }
          const ch = n.characterId ? characters.find(c => c.id === n.characterId) : undefined;
          return resolveEnemyStats(ch?.battleStats);
        };
        // Partition enemies into connected encounter groups by ENEMY_GROUP_RADIUS (wall-aware)
        const walkable = (c: number, r: number) => walkableKeysRef.current.has(`${c},${r}`);
        const blocked = blockedEdgesRef.current;
        const visited = new Set<string>();
        const groups: Array<{ label: string; members: PlacedNpcInstance[] }> = [];
        for (const e of secEnemies) {
          if (visited.has(e.id)) continue;
          const comp: PlacedNpcInstance[] = [];
          const queue = [e];
          visited.add(e.id);
          while (queue.length > 0) {
            const cur = queue.shift()!;
            comp.push(cur);
            for (const other of secEnemies) {
              if (visited.has(other.id)) continue;
              if (tileDist(cur, other) <= ENEMY_GROUP_RADIUS && hasLineOfSight(cur, other, walkable, blocked)) {
                visited.add(other.id);
                queue.push(other);
              }
            }
          }
          groups.push({ label: comp.length > 1 ? `Radius-Gruppe (${comp.length})` : 'Einzelgegner', members: comp });
        }
        return (
          <div className="absolute top-20 right-4 z-30 pointer-events-auto w-72 bg-gray-950/95 backdrop-blur-md border border-amber-500/50 rounded-xl p-3 shadow-2xl text-xs space-y-2">
            <div className="flex items-center justify-between border-b border-gray-800 pb-1.5">
              <span className="font-bold text-amber-300 flex items-center gap-1.5">
                <Eye size={13} /> Balance-Vorschau ({secEnemies.length} Gegner)
              </span>
              <button onClick={() => setShowBalanceOverlay(false)} className="text-gray-400 hover:text-white"><X size={13} /></button>
            </div>
            <div className="text-[10px] text-gray-400 flex items-center gap-2">
              <span className="text-amber-300">● INI &lt; 5</span>
              <span className="text-rose-400">● Späher (INI ≥ 5)</span>
              <span className="text-sky-300">◯ Radius ({ENEMY_GROUP_RADIUS})</span>
            </div>
            {groups.length === 0 ? (
              <div className="text-[11px] text-gray-500 py-1">Keine Gegner in diesem Abschnitt platziert.</div>
            ) : (
              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {groups.map((g, idx) => {
                  const stats = g.members.map(statsOf);
                  const maxIni = Math.max(...stats.map(s => s.ini));
                  const totalHp = stats.reduce((acc, s) => acc + s.maxHp, 0);
                  const totalKraft = stats.reduce((acc, s) => acc + s.maxKraft, 0);
                  return (
                    <div key={idx} className="bg-gray-900/90 border border-gray-800 rounded-lg p-2 space-y-0.5">
                      <div className="flex items-center justify-between font-bold text-white text-[11px]">
                        <span>{g.label}</span>
                        <span className="text-amber-300 font-mono">Max INI {maxIni}</span>
                      </div>
                      <div className="text-[10px] text-gray-400 font-mono flex items-center justify-between">
                        <span>{g.members.length}× · LP {totalHp}</span>
                        <span>Kraft {totalKraft}</span>
                      </div>
                      <div className="text-[9px] text-gray-500">
                        Erstschlag nötig: Vorhut INI ≥ {maxIni}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      {/* PLAY MODE: interaction HUD (E — sprechen/kämpfen/betreten) */}
      {playMode && interactTargetLabel && !battleUi.active && !activeDialogue && (
        <div className="absolute bottom-7 left-1/2 -translate-x-1/2 z-30 pointer-events-auto">
          <button
            type="button"
            onClick={() => runInteractRef.current()}
            className="bg-gray-900/95 hover:bg-gray-800 border border-cyan-500/50 rounded-xl px-4 py-2 shadow-2xl backdrop-blur-md flex items-center gap-3 transition-colors"
          >
            <kbd className="px-2.5 py-1 bg-cyan-600 text-white text-xs font-bold rounded-lg border border-cyan-300/60 shadow">
              E
            </kbd>
            <span className="text-sm font-semibold text-white tracking-wide">
              {interactTargetLabel.kind === 'enemy' ? 'Kämpfen'
                : interactTargetLabel.kind === 'portal_zone' || interactTargetLabel.kind === 'building' ? 'Betreten'
                : interactTargetLabel.kind === 'prop' || interactTargetLabel.kind === 'event_zone' ? 'Untersuchen'
                : 'Sprechen'} — {interactTargetLabel.name}
            </span>
            {interactTargetLabel.hasStoryEvent && (
              <span className="text-[10px] uppercase tracking-wider font-extrabold text-amber-200 bg-amber-950/85 border border-amber-500/70 px-1.5 py-0.5 rounded flex items-center gap-1">
                <span>!</span>
                <span>Story</span>
              </span>
            )}
            {interactTargetLabel.kind === 'enemy' && (
              <span className="text-[10px] uppercase tracking-wider font-bold text-rose-300 bg-rose-950/70 border border-rose-700/60 px-1.5 py-0.5 rounded">
                Gegner
              </span>
            )}
          </button>
        </div>
      )}

      {/* PLAY MODE: In-World RPG Dialogue Overlay (Bark 1..N, NPC AI Chat, Zone AI Chat & In-World Story Scenes) */}
      {playMode && activeDialogue && !battleUi.active && (
        <VillageDialogueOverlay
          session={activeDialogue}
          characters={characters}
          worldInfo={worldInfo}
          chapters={chapters}
          storyLog={rpgState?.storyLog || []}
          dungeonName={dungeonProject?.name || 'Dorf'}
          sectionName={sections.find(s => s.id === activeSection)?.name || ''}
          initialHistory={
            activeDialogue.kind === 'ai_chat'
              ? (villageChatHistoryRef.current[activeDialogue.npc.id] || [])
              : activeDialogue.kind === 'zone_ai_chat'
                ? (villageChatHistoryRef.current[activeDialogue.sessionId] || [])
                : undefined
          }
          onHistoryChange={(sessionKey, hist) => {
            villageChatHistoryRef.current[sessionKey] = hist;
          }}
          onCharacterUpdate={onCharacterUpdate}
          onSceneComplete={(sceneId, hist) => {
            onInWorldSceneCompleteRef.current?.(sceneId, hist);
            refreshStoryMarkersRef.current();
          }}
          onClose={() => setActiveDialogue(null)}
        />
      )}

      {/* BATTLE HUD (v2) */}
      {playMode && (
        <BattleOverlay
          ui={battleUi}
          api={battleApi}
          characters={characters}
          enemies={enemies}
        />
      )}

      {/* BUILDER: active Patrol Waypoint picking banner */}
      {!playMode && patrolEditNpcId && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-30 pointer-events-auto">
          <div className="bg-amber-950/95 border border-amber-500/70 text-amber-100 rounded-xl px-4 py-2 shadow-2xl backdrop-blur-md flex items-center gap-3 text-xs">
            <MapPin size={15} className="text-amber-300 shrink-0" />
            <span className="font-semibold">
              Patrouillen-Wegpunkte: Klicke auf begehbare Felder (erneuter Klick entfernt) · Rechtsklick / ESC zum Beenden
            </span>
            <button
              type="button"
              onClick={() => setPatrolEditNpcId(null)}
              className="px-2.5 py-1 bg-amber-600 hover:bg-amber-500 text-white rounded-lg font-bold transition-colors"
            >
              Fertig
            </button>
          </div>
        </div>
      )}

      {/* BUILDER: quick settings for a clicked figure (Enemy Bestiary OR Character/Dorf-NPC Events & Dialogues) */}
      {!playMode && selectedNpc && (() => {
        const isEnemy = selectedNpc.kind === 'enemy';
        const isProjectChar = !!selectedNpc.characterId;
        const projChar = isProjectChar ? characters.find(c => c.id === selectedNpc.characterId) : undefined;
        const libName =
          findChunkEntry(selectedNpc.libraryId)?.fileName?.replace(/\.(glb|gltf)$/i, '')
          ?? npcLibrary.find(e => e.id === selectedNpc.libraryId)?.fileName?.replace(/\.(glb|gltf)$/i, '')
          ?? 'Figur';
        const displayName = isEnemy
          ? ((selectedNpc.enemyTemplateId ? enemies.find(e => e.id === selectedNpc.enemyTemplateId)?.name : undefined) ?? libName)
          : (selectedNpc.npcName?.trim() || projChar?.name || libName);
        const sceneTriggerMode: DungeonNpcSceneTriggerMode =
          selectedNpc.sceneTriggerMode ?? (selectedNpc.sceneId ? 'fixed' : 'none');
        const dialogueMode: DungeonNpcDialogueMode =
          selectedNpc.dialogueMode ?? ((selectedNpc.barkLines && selectedNpc.barkLines.length > 0) ? 'bark' : 'none');

        const behaviorMode: DungeonNpcBehaviorMode = getNpcBehaviorMode(selectedNpc);
        const npcHolder = placedNpcsGroupRef.current?.children.find(ch => ch.userData?.npcId === selectedNpc.id);
        const npcClipNames = ((npcHolder?.userData?.clips as THREE.AnimationClip[] | undefined) ?? []).map(c => c.name);
        const exploreClips = npcHolder?.userData?.exploreClips as ResolvedNpcExploreClips | undefined;
        const hasNpcLibAnimModal = npcLibrary.some(e => e.id === selectedNpc.libraryId);
        const patrolWaypoints = selectedNpc.patrolWaypoints ?? [];
        const patrolLoop: DungeonNpcPatrolLoop = selectedNpc.patrolLoop ?? 'loop';
        const isPatrolEditing = patrolEditNpcId === selectedNpc.id;
        const sitX = selectedNpc.sitOffsetX ?? 0;
        const sitY = selectedNpc.sitOffsetY ?? 0;
        const sitZ = selectedNpc.sitOffsetZ ?? 0;
        const wanderRadius = clampWanderRadius(selectedNpc.wanderRadius);
        const moveSpeedVal = clampNpcMoveSpeed(selectedNpc.moveSpeed);
        const pauseRange = clampNpcPauseRange(selectedNpc.pauseMinSec, selectedNpc.pauseMaxSec);

        const setBehaviorMode = (nextMode: DungeonNpcBehaviorMode) => {
          if (nextMode !== 'patrol' && isPatrolEditing) {
            setPatrolEditNpcId(null);
          }
          const patch: Partial<PlacedNpcInstance> = { behaviorMode: nextMode };
          if (nextMode === 'wander' && selectedNpc.wanderRadius === undefined) {
            patch.wanderRadius = DEFAULT_WANDER_RADIUS;
          }
          if ((nextMode === 'wander' || nextMode === 'patrol') && selectedNpc.moveSpeed === undefined) {
            patch.moveSpeed = DEFAULT_NPC_MOVE_SPEED;
          }
          updateSelectedNpc(selectedNpc.id, patch);
        };

        return (
          <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-30 pointer-events-auto max-w-[95vw]">
            <div className="bg-gray-900/95 backdrop-blur-md border border-cyan-500/50 rounded-2xl px-4 py-3 shadow-2xl space-y-2.5 text-xs w-[min(820px,94vw)]">
              {/* Row 1: Identity & actions */}
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex items-center gap-2 min-w-0">
                  <span style={{ color: isEnemy ? '#fb7185' : isProjectChar ? '#38bdf8' : '#818cf8' }}>●</span>
                  <div className="min-w-0">
                    <div className="font-bold text-white truncate max-w-[200px]">{displayName}</div>
                    <div className="text-[10px] uppercase tracking-wider text-gray-500 font-bold">
                      {isEnemy ? 'Gegner' : isProjectChar ? 'Projekt-Charakter' : 'Dorf-NPC'}
                    </div>
                  </div>
                </div>

                {isEnemy && (
                  <>
                    <select
                      value={selectedNpc.enemyTemplateId ?? ''}
                      onChange={(e) => applyNpcEnemyTemplate(selectedNpc.id, e.target.value || undefined)}
                      className="px-2 py-1.5 text-xs font-semibold rounded-lg border bg-gray-800 text-rose-200 border-rose-700/60 max-w-[210px]"
                      title="Gegner-Vorlage aus dem Bestiarium (Kampfwerte, INI & Kraft)"
                    >
                      <option value="">— Bestiarium-Vorlage —</option>
                      {enemies.map(en => (
                        <option key={en.id} value={en.id}>
                          {en.name} (INI {en.battleStats.ini} · LP {en.battleStats.maxHp})
                        </option>
                      ))}
                    </select>
                    <select
                      value={selectedNpc.sceneId ?? ''}
                      onChange={(e) => applyNpcScene(selectedNpc.id, e.target.value || undefined)}
                      className="px-2 py-1.5 text-xs font-semibold rounded-lg border bg-gray-800 text-gray-200 border-gray-700 max-w-[200px]"
                      title="Optionale Szene"
                    >
                      <option value="">— Keine Szene —</option>
                      {scenes.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  </>
                )}

                {!isEnemy && !isProjectChar && (
                  <>
                    <input
                      type="text"
                      value={selectedNpc.npcName ?? ''}
                      onChange={(e) => updateSelectedNpc(selectedNpc.id, { npcName: e.target.value })}
                      placeholder={`Name (Standard: ${libName})`}
                      className="px-2.5 py-1 rounded-lg bg-gray-950 border border-gray-700 focus:border-indigo-500 text-white text-xs outline-none w-36"
                    />
                    <input
                      type="text"
                      value={selectedNpc.npcRole ?? ''}
                      onChange={(e) => updateSelectedNpc(selectedNpc.id, { npcRole: e.target.value })}
                      placeholder="Rolle (z. B. Schmied)"
                      className="px-2.5 py-1 rounded-lg bg-gray-950 border border-gray-700 focus:border-indigo-500 text-white text-xs outline-none w-36"
                    />
                    <select
                      value={selectedNpc.npcPortraitSrc ?? ''}
                      onChange={(e) => updateSelectedNpc(selectedNpc.id, { npcPortraitSrc: e.target.value || null })}
                      className="px-2 py-1 rounded-lg bg-gray-950 border border-gray-700 text-gray-200 text-xs max-w-[160px]"
                      title="Optionales Portrait für die In-World RPG-Dialogbox"
                    >
                      <option value="">— Kein Portrait —</option>
                      {portraitAssets.map(a => (
                        <option key={a.id} value={a.fileUrl || ''}>{a.name}</option>
                      ))}
                    </select>
                  </>
                )}

                <div className="flex items-center gap-1.5 ml-auto">
                  {hasNpcLibAnimModal && (
                    <button
                      onClick={() => setAnimModalTarget({ kind: 'npcLib', entryId: selectedNpc.libraryId })}
                      className="px-2 py-1 bg-purple-950/70 hover:bg-purple-800 text-purple-200 border border-purple-700/60 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors"
                      title="Animationen dieser 3D-Figur zuordnen"
                    >
                      <Film size={12} />
                      <span>Anim</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => startNpcMoveByIdRef.current(selectedNpc.id)}
                    className="px-2.5 py-1 bg-amber-950/60 hover:bg-amber-800 text-amber-200 border border-amber-700/60 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors"
                    title="Figur auf ein anderes Feld verschieben"
                  >
                    <Move size={12} />
                    <span>Verschieben</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => startNpcDuplicateByIdRef.current(selectedNpc.id)}
                    className="px-2.5 py-1 bg-sky-950/60 hover:bg-sky-800 text-sky-200 border border-sky-700/60 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors"
                    title="Kopie mit gleicher Größe, Drehung & Einstellungen platzieren"
                  >
                    <Copy size={12} />
                    <span>Duplizieren</span>
                  </button>
                  <button
                    onClick={removeSelectedNpc}
                    className="px-2 py-1 bg-rose-950/70 hover:bg-rose-800 text-rose-200 border border-rose-700/60 rounded-lg text-xs font-semibold transition-colors"
                    title="Figur entfernen"
                  >
                    <Trash2 size={13} />
                  </button>
                  <button
                    onClick={() => setSelectedNpcId(null)}
                    className="px-2.5 py-1 bg-gray-800 hover:bg-gray-700 text-gray-300 border border-gray-700 rounded-lg text-xs font-semibold transition-colors"
                  >
                    Schließen
                  </button>
                </div>
              </div>

              {/* Row 1b: Scale & Rotation (same controls as Buildings/Props) */}
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex items-center gap-1.5 bg-gray-950/80 border border-gray-800 rounded-lg px-2 py-1">
                  <span className="text-[10px] text-gray-400 uppercase font-bold">Größe</span>
                  <input
                    type="range"
                    min="0.2"
                    max="4.0"
                    step="0.05"
                    value={clampNpcScale(selectedNpc.scale)}
                    onChange={(e) => updateSelectedNpc(selectedNpc.id, { scale: clampNpcScale(parseFloat(e.target.value)) })}
                    className="w-24 accent-sky-500"
                  />
                  <span className="font-mono text-sky-300 w-10 text-right">{clampNpcScale(selectedNpc.scale).toFixed(2)}×</span>
                  <button
                    type="button"
                    onClick={() => updateSelectedNpc(selectedNpc.id, { scale: 1.0 })}
                    className="text-[10px] text-gray-500 hover:text-white underline"
                    title="Größe zurücksetzen"
                  >
                    1×
                  </button>
                </div>

                <div className="flex items-center gap-1.5 bg-gray-950/80 border border-gray-800 rounded-lg px-2 py-1">
                  <span className="text-[10px] text-gray-400 uppercase font-bold">Drehung</span>
                  <input
                    type="range"
                    min="0"
                    max="355"
                    step="5"
                    value={((Math.round(selectedNpc.rotationY) % 360) + 360) % 360}
                    onChange={(e) => updateSelectedNpc(selectedNpc.id, { rotationY: parseInt(e.target.value, 10) })}
                    className="w-24 accent-amber-500"
                  />
                  <span className="font-mono text-amber-300 w-9 text-right">{((Math.round(selectedNpc.rotationY) % 360) + 360) % 360}°</span>
                  <button
                    type="button"
                    onClick={() => updateSelectedNpc(selectedNpc.id, { rotationY: (((Math.round(selectedNpc.rotationY) + 45) % 360) + 360) % 360 })}
                    className="px-1.5 py-0.5 rounded bg-gray-800 hover:bg-gray-700 text-gray-200 font-mono text-[10px]"
                    title="Um 45° weiterdrehen"
                  >
                    +45°
                  </button>
                </div>
              </div>

              {/* Row 2: Exploration Behavior (applies to BOTH enemies and neutral NPCs/characters) */}
              <div className="bg-gray-950/70 border border-gray-800 rounded-xl p-2.5 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300 shrink-0">
                    Verhalten
                  </span>
                  <div className="inline-flex rounded-lg bg-gray-900 border border-gray-800 p-0.5 gap-0.5">
                    {([
                      { id: 'idle', label: 'Stehen', Icon: User },
                      { id: 'sit', label: 'Sitzen', Icon: Armchair },
                      { id: 'wander', label: 'Umherlaufen', Icon: Footprints },
                      { id: 'patrol', label: 'Patrouille', Icon: Route },
                    ] as const).map(({ id, label, Icon }) => {
                      const active = behaviorMode === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setBehaviorMode(id)}
                          className={`px-2 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 transition-colors ${
                            active
                              ? isEnemy
                                ? 'bg-rose-600/80 text-white shadow-sm'
                                : 'bg-emerald-600/80 text-white shadow-sm'
                              : 'text-gray-400 hover:text-gray-200 hover:bg-gray-800'
                          }`}
                        >
                          <Icon size={12} />
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Stehen: optional custom GLB/global clip override (e.g. smithing / reading / sleeping) */}
                  {behaviorMode === 'idle' && npcClipNames.length > 0 && (() => {
                    const cmpClip = (a: string, b: string) =>
                      getClipDisplayLabel(a).localeCompare(getClipDisplayLabel(b), undefined, { sensitivity: 'base', numeric: true });
                    const embeddedClips = npcClipNames.filter((n) => !isGlobalAnimClipName(n)).sort(cmpClip);
                    const globalClips = npcClipNames.filter((n) => isGlobalAnimClipName(n)).sort(cmpClip);
                    return (
                      <div className="flex items-center gap-1.5 ml-auto">
                        <span className="text-[10px] text-gray-400">Pose-Clip:</span>
                        <select
                          value={selectedNpc.idleClipOverride ?? ''}
                          onChange={(e) =>
                            updateSelectedNpc(selectedNpc.id, { idleClipOverride: e.target.value || undefined })
                          }
                          className="px-2 py-1 rounded-lg bg-gray-900 border border-gray-700 text-gray-200 text-[11px] max-w-[220px]"
                          title="Optionaler GLB- oder globaler Clip statt Standard-Idle (z. B. Schmieden, Lesen, Schlafen)"
                        >
                          <option value="">
                            Automatisch ({exploreClips?.baseIdle ? getClipDisplayLabel(exploreClips.baseIdle) : 'idle'})
                          </option>
                          {embeddedClips.length > 0 && (
                            <optgroup label="Im GLB eingebettet">
                              {embeddedClips.map((name) => (
                                <option key={name} value={name}>{name}</option>
                              ))}
                            </optgroup>
                          )}
                          {globalClips.length > 0 && (
                            <optgroup label="🌐 Globale Animationen (Assets)">
                              {globalClips.map((name) => (
                                <option key={name} value={name}>{getClipDisplayLabel(name)}</option>
                              ))}
                            </optgroup>
                          )}
                        </select>
                      </div>
                    );
                  })()}

                  {/* Sitzen: Sitz-Clip selector (GLB + global Assets) + fallback hint */}
                  {behaviorMode === 'sit' && npcClipNames.length > 0 && (() => {
                    const cmpClip = (a: string, b: string) =>
                      getClipDisplayLabel(a).localeCompare(getClipDisplayLabel(b), undefined, { sensitivity: 'base', numeric: true });
                    const embeddedClips = npcClipNames.filter((n) => !isGlobalAnimClipName(n)).sort(cmpClip);
                    const globalClips = npcClipNames.filter((n) => isGlobalAnimClipName(n)).sort(cmpClip);
                    return (
                      <div className="flex flex-wrap items-center gap-1.5 ml-auto">
                        <span className="text-[10px] text-gray-400">Sitz-Clip:</span>
                        <select
                          value={selectedNpc.sitClipOverride ?? ''}
                          onChange={(e) =>
                            updateSelectedNpc(selectedNpc.id, { sitClipOverride: e.target.value || undefined })
                          }
                          className="px-2 py-1 rounded-lg bg-gray-900 border border-gray-700 text-gray-200 text-[11px] max-w-[220px]"
                          title="Sitz-Animation für diese Figur wählen (eingebettet im GLB oder global aus Assets)"
                        >
                          <option value="">
                            Automatisch ({exploreClips?.hasSitClip && exploreClips?.sit ? getClipDisplayLabel(exploreClips.sit) : 'kein Sitz-Clip'})
                          </option>
                          {embeddedClips.length > 0 && (
                            <optgroup label="Im GLB eingebettet">
                              {embeddedClips.map((name) => (
                                <option key={name} value={name}>{name}</option>
                              ))}
                            </optgroup>
                          )}
                          {globalClips.length > 0 && (
                            <optgroup label="🌐 Globale Animationen (Assets)">
                              {globalClips.map((name) => (
                                <option key={name} value={name}>{getClipDisplayLabel(name)}</option>
                              ))}
                            </optgroup>
                          )}
                        </select>
                        {!exploreClips?.hasSitClip && !selectedNpc.sitClipOverride && (
                          <div className="flex items-center gap-1.5 text-[10px] text-amber-300 bg-amber-950/60 border border-amber-700/60 rounded-lg px-2 py-1">
                            <span>Kein Sitz-Clip erkannt</span>
                            {hasNpcLibAnimModal && (
                              <button
                                type="button"
                                onClick={() => setAnimModalTarget({ kind: 'npcLib', entryId: selectedNpc.libraryId })}
                                className="underline font-bold text-amber-200 hover:text-white"
                              >
                                Zuordnen
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {/* Sitzen: live X / Y / Z fine-tuning controls */}
                {behaviorMode === 'sit' && (
                  <div className="flex flex-wrap items-center gap-3 pt-1 border-t border-gray-800/70 text-[11px]">
                    <label className="flex items-center gap-1.5 text-gray-300">
                      <span className="text-gray-400 w-12">Höhe Y</span>
                      <input
                        type="range"
                        min={-1.0}
                        max={1.5}
                        step={0.05}
                        value={sitY}
                        onChange={(e) => updateSelectedNpc(selectedNpc.id, { sitOffsetY: Number(e.target.value) })}
                        className="w-24 accent-emerald-500"
                      />
                      <span className="font-mono text-[10px] text-gray-300 w-10 text-right">{sitY.toFixed(2)}m</span>
                    </label>
                    <label className="flex items-center gap-1.5 text-gray-300">
                      <span className="text-gray-400">Vor/Zurück</span>
                      <input
                        type="range"
                        min={-1.5}
                        max={1.5}
                        step={0.05}
                        value={sitZ}
                        onChange={(e) => updateSelectedNpc(selectedNpc.id, { sitOffsetZ: Number(e.target.value) })}
                        className="w-20 accent-emerald-500"
                      />
                      <span className="font-mono text-[10px] text-gray-300 w-10 text-right">{sitZ.toFixed(2)}m</span>
                    </label>
                    <label className="flex items-center gap-1.5 text-gray-300">
                      <span className="text-gray-400">Seitlich</span>
                      <input
                        type="range"
                        min={-1.5}
                        max={1.5}
                        step={0.05}
                        value={sitX}
                        onChange={(e) => updateSelectedNpc(selectedNpc.id, { sitOffsetX: Number(e.target.value) })}
                        className="w-20 accent-emerald-500"
                      />
                      <span className="font-mono text-[10px] text-gray-300 w-10 text-right">{sitX.toFixed(2)}m</span>
                    </label>
                    {(sitX !== 0 || sitY !== 0 || sitZ !== 0) && (
                      <button
                        type="button"
                        onClick={() => updateSelectedNpc(selectedNpc.id, { sitOffsetX: 0, sitOffsetY: 0, sitOffsetZ: 0 })}
                        className="ml-auto px-2 py-0.5 rounded bg-gray-800 hover:bg-gray-700 text-gray-300 border border-gray-700 text-[10px] font-semibold flex items-center gap-1"
                        title="Sitz-Versatz zurücksetzen"
                      >
                        <RotateCcw size={10} />
                        <span>Reset</span>
                      </button>
                    )}
                  </div>
                )}

                {/* Umherlaufen: radius, speed, pause */}
                {behaviorMode === 'wander' && (
                  <div className="flex flex-wrap items-center gap-3 pt-1 border-t border-gray-800/70 text-[11px]">
                    <label className="flex items-center gap-1.5 text-gray-300">
                      <span className="text-gray-400">Radius</span>
                      <input
                        type="range"
                        min={1}
                        max={8}
                        step={1}
                        value={wanderRadius}
                        onChange={(e) => updateSelectedNpc(selectedNpc.id, { wanderRadius: Number(e.target.value) })}
                        className="w-24 accent-emerald-500"
                      />
                      <span className="font-mono text-[10px] text-emerald-300 w-14">{wanderRadius} Felder</span>
                    </label>
                    <label className="flex items-center gap-1.5 text-gray-300">
                      <span className="text-gray-400">Tempo</span>
                      <input
                        type="range"
                        min={0.6}
                        max={4.5}
                        step={0.1}
                        value={moveSpeedVal}
                        onChange={(e) => updateSelectedNpc(selectedNpc.id, { moveSpeed: Number(e.target.value) })}
                        className="w-20 accent-emerald-500"
                      />
                      <span className="font-mono text-[10px] text-gray-300 w-12">{moveSpeedVal.toFixed(1)} m/s</span>
                    </label>
                    <label className="flex items-center gap-1 text-gray-300">
                      <span className="text-gray-400">Pause</span>
                      <input
                        type="number"
                        min={0}
                        max={20}
                        step={0.5}
                        value={pauseRange.min}
                        onChange={(e) => {
                          const v = Math.max(0, Number(e.target.value) || 0);
                          updateSelectedNpc(selectedNpc.id, {
                            pauseMinSec: v,
                            pauseMaxSec: Math.max(v, pauseRange.max),
                          });
                        }}
                        className="w-12 px-1.5 py-0.5 rounded bg-gray-900 border border-gray-700 text-white text-[11px] font-mono"
                      />
                      <span className="text-gray-500">–</span>
                      <input
                        type="number"
                        min={0}
                        max={30}
                        step={0.5}
                        value={pauseRange.max}
                        onChange={(e) => {
                          const v = Math.max(pauseRange.min, Number(e.target.value) || DEFAULT_NPC_PAUSE_MAX);
                          updateSelectedNpc(selectedNpc.id, { pauseMaxSec: v });
                        }}
                        className="w-12 px-1.5 py-0.5 rounded bg-gray-900 border border-gray-700 text-white text-[11px] font-mono"
                      />
                      <span className="text-gray-500 text-[10px]">s</span>
                    </label>
                  </div>
                )}

                {/* Patrouille: map waypoint editor, loop mode, speed & pause */}
                {behaviorMode === 'patrol' && (
                  <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-gray-800/70 text-[11px]">
                    <button
                      type="button"
                      onClick={() => {
                        if (!isPatrolEditing && editModeRef.current) {
                          editModeRef.current = null;
                          setEditMode(null);
                        }
                        setPatrolEditNpcId(isPatrolEditing ? null : selectedNpc.id);
                      }}
                      className={`px-2.5 py-1 rounded-lg font-semibold flex items-center gap-1.5 border transition-colors ${
                        isPatrolEditing
                          ? 'bg-amber-600 hover:bg-amber-500 text-white border-amber-400 shadow'
                          : 'bg-emerald-950/80 hover:bg-emerald-800 text-emerald-200 border-emerald-700/70'
                      }`}
                    >
                      <MapPin size={12} />
                      <span>{isPatrolEditing ? 'Wegpunkte fertig' : 'Wegpunkte auf Map setzen'}</span>
                    </button>

                    <span className="px-2 py-0.5 rounded bg-gray-900 border border-gray-800 text-[10px] font-mono text-gray-300">
                      {patrolWaypoints.length} {patrolWaypoints.length === 1 ? 'Punkt' : 'Punkte'}
                    </span>

                    {patrolWaypoints.length > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            updateSelectedNpc(selectedNpc.id, {
                              patrolWaypoints: patrolWaypoints.slice(0, -1),
                            })
                          }
                          className="px-2 py-1 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 border border-gray-700 text-[10px] font-semibold"
                          title="Letzten Wegpunkt entfernen"
                        >
                          − Letzter
                        </button>
                        <button
                          type="button"
                          onClick={() => updateSelectedNpc(selectedNpc.id, { patrolWaypoints: [] })}
                          className="px-2 py-1 rounded-lg bg-rose-950/60 hover:bg-rose-900 text-rose-200 border border-rose-800/60 text-[10px] font-semibold"
                          title="Alle Wegpunkte löschen"
                        >
                          Leeren
                        </button>
                      </>
                    )}

                    <select
                      value={patrolLoop}
                      onChange={(e) =>
                        updateSelectedNpc(selectedNpc.id, { patrolLoop: e.target.value as DungeonNpcPatrolLoop })
                      }
                      className="px-2 py-1 rounded-lg bg-gray-900 border border-gray-700 text-gray-200 text-[11px] font-semibold"
                      title="Rundkurs kehrt direkt zum Start zurück; Hin & Her läuft rückwärts zurück"
                    >
                      <option value="loop">Rundkurs</option>
                      <option value="pingpong">Hin &amp; Her</option>
                    </select>

                    <label className="flex items-center gap-1 text-gray-300 ml-auto">
                      <span className="text-gray-400">Tempo</span>
                      <input
                        type="range"
                        min={0.6}
                        max={4.5}
                        step={0.1}
                        value={moveSpeedVal}
                        onChange={(e) => updateSelectedNpc(selectedNpc.id, { moveSpeed: Number(e.target.value) })}
                        className="w-16 accent-emerald-500"
                      />
                      <span className="font-mono text-[10px] text-gray-300 w-10">{moveSpeedVal.toFixed(1)}</span>
                    </label>

                    <label className="flex items-center gap-1 text-gray-300">
                      <span className="text-gray-400">Pause</span>
                      <input
                        type="number"
                        min={0}
                        max={20}
                        step={0.5}
                        value={selectedNpc.pauseMinSec ?? DEFAULT_NPC_PAUSE_MIN}
                        onChange={(e) => {
                          const v = Math.max(0, Number(e.target.value) || 0);
                          updateSelectedNpc(selectedNpc.id, { pauseMinSec: v, pauseMaxSec: v });
                        }}
                        className="w-12 px-1.5 py-0.5 rounded bg-gray-900 border border-gray-700 text-white text-[11px] font-mono"
                      />
                      <span className="text-gray-500 text-[10px]">s</span>
                    </label>
                  </div>
                )}
              </div>

              {/* Row 3 & 4: Story Event (VN) + Village RPG Dialogue (In-World) for neutral figures */}
              {!isEnemy && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-2 border-t border-gray-800/90">
                  {/* Story Event (VN Scene) */}
                  <div className="bg-gray-950/70 border border-gray-800 rounded-xl p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1">
                        <Sparkles size={11} />
                        <span>Story-Ereignis (VN-Szene · zeigt !)</span>
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <select
                        value={sceneTriggerMode}
                        onChange={(e) => {
                          const mode = e.target.value as DungeonNpcSceneTriggerMode;
                          updateSelectedNpc(selectedNpc.id, {
                            sceneTriggerMode: mode,
                            sceneId: mode === 'fixed' ? selectedNpc.sceneId : undefined,
                          });
                        }}
                        className="px-2 py-1 rounded-lg bg-gray-900 border border-gray-700 text-gray-200 text-xs font-semibold"
                      >
                        <option value="none">Keine Story-Szene</option>
                        <option value="fixed">Feste Szene</option>
                        {isProjectChar && <option value="auto_character">Auto-Szene (Charakter)</option>}
                      </select>

                      {sceneTriggerMode === 'fixed' && (
                        <select
                          value={selectedNpc.sceneId ?? ''}
                          onChange={(e) => updateSelectedNpc(selectedNpc.id, { sceneId: e.target.value || undefined, sceneTriggerMode: 'fixed' })}
                          className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-gray-900 border border-amber-700/60 text-amber-100 text-xs font-semibold"
                        >
                          <option value="">— Szene wählen —</option>
                          {scenes.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                        </select>
                      )}
                    </div>
                    {sceneTriggerMode === 'auto_character' && (
                      <p className="text-[10px] text-gray-400 leading-snug">
                        Startet automatisch die nächste freigeschaltete Story-Szene dieses Charakters. Sonst greift das Dorf-Gespräch.
                      </p>
                    )}
                  </div>

                  {/* In-World RPG Dialogue (fallback when no active Story Scene) */}
                  <div className="bg-gray-950/70 border border-gray-800 rounded-xl p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1">
                        <MessageSquare size={11} />
                        <span>Dorf-Gespräch (In-World RPG-Box)</span>
                      </span>
                      <select
                        value={dialogueMode}
                        onChange={(e) => updateSelectedNpc(selectedNpc.id, { dialogueMode: e.target.value as DungeonNpcDialogueMode })}
                        className="px-2 py-0.5 rounded-lg bg-gray-900 border border-gray-700 text-cyan-200 text-[11px] font-semibold"
                      >
                        <option value="none">Aus</option>
                        <option value="bark">Fester Text (Bark 1–N)</option>
                        <option value="ai_chat">Freies KI-Gespräch</option>
                      </select>
                    </div>

                    {dialogueMode === 'bark' && (
                      <textarea
                        rows={2}
                        value={(selectedNpc.barkLines || []).join('\n')}
                        onChange={(e) => updateSelectedNpc(selectedNpc.id, { barkLines: e.target.value.split('\n') })}
                        placeholder="Eine Zeile pro Dialogschritt (z. B. Hallo Reisender!)"
                        className="w-full px-2.5 py-1.5 rounded-lg bg-gray-900 border border-gray-700 focus:border-cyan-500 text-white text-xs outline-none resize-none"
                      />
                    )}

                    {dialogueMode === 'ai_chat' && !isProjectChar && (
                      <div className="space-y-1">
                        <input
                          type="text"
                          value={selectedNpc.npcDescription ?? ''}
                          onChange={(e) => updateSelectedNpc(selectedNpc.id, { npcDescription: e.target.value })}
                          placeholder="Persönlichkeit / Kurzbeschreibung für KI..."
                          className="w-full px-2 py-1 rounded-lg bg-gray-900 border border-gray-700 focus:border-cyan-500 text-white text-xs outline-none"
                        />
                        <input
                          type="text"
                          value={selectedNpc.npcAiInstructions ?? ''}
                          onChange={(e) => updateSelectedNpc(selectedNpc.id, { npcAiInstructions: e.target.value })}
                          placeholder="KI-Anweisung / Wissen / Sprechweise (optional)..."
                          className="w-full px-2 py-1 rounded-lg bg-gray-900 border border-gray-700 focus:border-cyan-500 text-white text-xs outline-none"
                        />
                      </div>
                    )}

                    {dialogueMode === 'ai_chat' && isProjectChar && (
                      <p className="text-[10px] text-gray-400 leading-snug">
                        Nutzt Persönlichkeit, Erinnerungen &amp; Beziehungssystem von <strong className="text-gray-200">{projChar?.name}</strong> direkt in der 3D-Ansicht.
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* BUILDER: quick inspector for a clicked building or prop (scale, rotation, height, collision, scene, inspect text, move, duplicate, delete) */}
      {!playMode && selectedProp && (() => {
        const entry = findChunkEntry(selectedProp.libraryId);
        const displayName = selectedProp.label?.trim()
          || entry?.fileName?.replace(/\.(glb|gltf)$/i, '')
          || (selectedProp.kind === 'building' ? 'Gebäude' : 'Objekt');
        const scaleVal = selectedProp.scale ?? 1.0;
        const offsetYVal = selectedProp.offsetY ?? 0.0;
        const blocks = selectedProp.blocksMovement !== false;
        return (
          <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-30 pointer-events-auto max-w-[95vw]">
            <div className="bg-gray-900/95 backdrop-blur-md border border-sky-500/50 rounded-2xl px-4 py-3 shadow-2xl space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex items-center gap-2 min-w-0">
                  {selectedProp.kind === 'building'
                    ? <Home size={15} className="text-sky-400 shrink-0" />
                    : <Package size={15} className="text-teal-400 shrink-0" />}
                  <div className="min-w-0">
                    <input
                      type="text"
                      value={selectedProp.label ?? ''}
                      onChange={(e) => updateSelectedProp(selectedProp.id, { label: e.target.value })}
                      placeholder={displayName}
                      className="font-bold text-white bg-gray-950/80 border border-gray-700 focus:border-sky-500 rounded-md px-2 py-0.5 text-xs outline-none w-36"
                      title="Anzeigename im Spiel-Modus"
                    />
                    <div className="text-[10px] uppercase tracking-wider text-gray-500 font-bold mt-0.5">
                      {selectedProp.kind === 'building' ? 'Gebäude' : 'Sonstiges Asset'}
                    </div>
                  </div>
                </div>

                {/* Scale */}
                <div className="flex items-center gap-1.5 bg-gray-950/80 border border-gray-800 rounded-lg px-2 py-1">
                  <span className="text-[10px] text-gray-400 uppercase font-bold">Größe</span>
                  <input
                    type="range"
                    min="0.2"
                    max="4.0"
                    step="0.05"
                    value={scaleVal}
                    onChange={(e) => updateSelectedProp(selectedProp.id, { scale: parseFloat(e.target.value) })}
                    className="w-20 accent-sky-500"
                  />
                  <span className="font-mono text-sky-300 w-9 text-right">{scaleVal.toFixed(2)}×</span>
                  <button
                    type="button"
                    onClick={() => updateSelectedProp(selectedProp.id, { scale: 1.0 })}
                    className="text-[10px] text-gray-500 hover:text-white underline"
                    title="Größe zurücksetzen"
                  >
                    1×
                  </button>
                </div>

                {/* Rotation */}
                <div className="flex items-center gap-1.5 bg-gray-950/80 border border-gray-800 rounded-lg px-2 py-1">
                  <span className="text-[10px] text-gray-400 uppercase font-bold">Drehung</span>
                  <input
                    type="range"
                    min="0"
                    max="355"
                    step="5"
                    value={((Math.round(selectedProp.rotationY) % 360) + 360) % 360}
                    onChange={(e) => updateSelectedProp(selectedProp.id, { rotationY: parseInt(e.target.value, 10) })}
                    className="w-20 accent-amber-500"
                  />
                  <span className="font-mono text-amber-300 w-9 text-right">{Math.round(selectedProp.rotationY)}°</span>
                  <button
                    type="button"
                    onClick={() => updateSelectedProp(selectedProp.id, { rotationY: (selectedProp.rotationY + 45) % 360 })}
                    className="px-1.5 py-0.5 rounded bg-gray-800 hover:bg-gray-700 text-gray-200 font-mono text-[10px]"
                    title="Um 45° weiterdrehen"
                  >
                    +45°
                  </button>
                </div>

                {/* Height Offset Y */}
                <div className="flex items-center gap-1.5 bg-gray-950/80 border border-gray-800 rounded-lg px-2 py-1">
                  <span className="text-[10px] text-gray-400 uppercase font-bold">Höhe</span>
                  <input
                    type="range"
                    min="-1.0"
                    max="3.0"
                    step="0.05"
                    value={offsetYVal}
                    onChange={(e) => updateSelectedProp(selectedProp.id, { offsetY: parseFloat(e.target.value) })}
                    className="w-16 accent-emerald-500"
                  />
                  <span className="font-mono text-emerald-300 w-10 text-right">{offsetYVal.toFixed(2)}m</span>
                  <button
                    type="button"
                    onClick={() => updateSelectedProp(selectedProp.id, { offsetY: 0 })}
                    className="text-[10px] text-gray-500 hover:text-white underline"
                    title="Auf Boden absetzen"
                  >
                    0m
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-gray-800/80">
                <button
                  type="button"
                  onClick={() => updateSelectedProp(selectedProp.id, { blocksMovement: !blocks })}
                  className={`px-2.5 py-1 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                    blocks
                      ? 'bg-amber-950/60 border-amber-700/60 text-amber-200 hover:bg-amber-900/70'
                      : 'bg-emerald-950/60 border-emerald-700/60 text-emerald-200 hover:bg-emerald-900/70'
                  }`}
                  title="Ob Spieler um dieses Objekt herumlaufen müssen oder hindurchgehen können"
                >
                  <Shield size={12} />
                  <span>{blocks ? 'Kollision: An' : 'Kollision: Aus'}</span>
                </button>

                <select
                  value={selectedProp.sceneId ?? ''}
                  onChange={(e) => updateSelectedProp(selectedProp.id, { sceneId: e.target.value || undefined })}
                  className="px-2 py-1 text-xs font-semibold rounded-lg border bg-gray-800 text-gray-200 border-gray-700 max-w-[200px]"
                  title="Optionale Story-Szene (VN), die mit E vor diesem Objekt gestartet wird"
                >
                  <option value="">— Keine Story-Szene —</option>
                  {scenes.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>

                <input
                  type="text"
                  value={(selectedProp.inspectLines || []).join(' | ')}
                  onChange={(e) => {
                    const raw = e.target.value;
                    updateSelectedProp(selectedProp.id, {
                      inspectLines: raw.trim() ? raw.split('|').map(s => s.trim()) : undefined,
                    });
                  }}
                  placeholder="In-World-Text bei E (| trennt Schritte)..."
                  className="flex-1 min-w-[180px] px-2.5 py-1 rounded-lg bg-gray-950 border border-gray-700 focus:border-teal-500 text-white text-xs outline-none"
                  title="Kurzer In-World-Inspektionstext (z. B. Schild, Truhe), falls keine Story-Szene aktiv ist"
                />

                <div className="flex items-center gap-1.5 ml-auto">
                  <button
                    type="button"
                    onClick={() => startPropMoveByIdRef.current(selectedProp.id)}
                    className="px-2.5 py-1 bg-amber-950/60 hover:bg-amber-800 text-amber-200 border border-amber-700/60 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors"
                    title="Objekt neu positionieren"
                  >
                    <Move size={12} />
                    <span>Verschieben</span>
                  </button>
                  {entry && (
                    <button
                      type="button"
                      onClick={() => {
                        void startPlacement(selectedProp.kind, entry, {
                          initialRotationY: selectedProp.rotationY,
                          initialScale: scaleVal,
                          initialOffsetY: offsetYVal,
                        });
                      }}
                      className="px-2.5 py-1 bg-sky-950/60 hover:bg-sky-800 text-sky-200 border border-sky-700/60 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors"
                      title="Kopie mit gleicher Größe & Drehung platzieren"
                    >
                      <Copy size={12} />
                      <span>Duplizieren</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={removeSelectedProp}
                    className="px-2 py-1 bg-rose-950/70 hover:bg-rose-800 text-rose-200 border border-rose-700/60 rounded-lg text-xs font-semibold transition-colors"
                    title="Objekt entfernen"
                  >
                    <Trash2 size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedPropId(null)}
                    className="px-2.5 py-1 bg-gray-800 hover:bg-gray-700 text-gray-300 border border-gray-700 rounded-lg text-xs font-semibold transition-colors"
                  >
                    Schließen
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* BUILDER: quick inspector for a clicked invisible zone (portal collider OR event trigger) */}
      {!playMode && selectedZone && (() => {
        const isPortal = selectedZone.kind === 'portal';
        const partner = isPortal
          ? findPortalPartner(selectedZone, placedChunks, placedZones)
          : null;
        const partnerLabel = partner
          ? (partner.kind === 'zone'
              ? `${partner.zone.label?.trim() || 'Portal-Zone'} (${sections.find(s => s.id === (partner.zone.sectionId ?? 'root'))?.name || 'Abschnitt 1'})`
              : `3D-Tür (${sections.find(s => s.id === (partner.door.sectionId ?? 'root'))?.name || 'Abschnitt 1'})`)
          : null;
        const offsetYVal = selectedZone.offsetY ?? 0;

        return (
          <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-30 pointer-events-auto max-w-[96vw]">
            <div className={`bg-gray-900/95 backdrop-blur-md border rounded-2xl px-4 py-3 shadow-2xl space-y-2.5 text-xs w-[min(860px,95vw)] ${
              isPortal ? 'border-fuchsia-500/60' : 'border-amber-500/60'
            }`}>
              {/* Row 1: Type, Label & Dimensions */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5">
                  {isPortal ? <Scan size={15} className="text-fuchsia-400 shrink-0" /> : <Zap size={15} className="text-amber-400 shrink-0" />}
                  <select
                    value={selectedZone.kind}
                    onChange={(e) => {
                      const nextKind = e.target.value as DungeonZoneKind;
                      if (nextKind === 'event' && selectedZone.portalId) {
                        unlinkDoorRef.current(selectedZone.id);
                      }
                      updateSelectedZone(selectedZone.id, {
                        kind: nextKind,
                        triggerMode: nextKind === 'event' ? 'walk_in' : 'both',
                      });
                    }}
                    className="px-2 py-1 rounded-lg bg-gray-950 border border-gray-700 text-white font-bold text-xs"
                  >
                    <option value="portal">Portal-Zone (unsichtbare Tür)</option>
                    <option value="event">Ereignis-Zone (Trigger)</option>
                  </select>
                </div>

                <input
                  type="text"
                  value={selectedZone.label ?? ''}
                  onChange={(e) => updateSelectedZone(selectedZone.id, { label: e.target.value })}
                  placeholder={isPortal ? 'Name (z. B. Taverne Eingang)' : 'Name (z. B. Marktplatz Intro)'}
                  className="px-2.5 py-1 rounded-lg bg-gray-950 border border-gray-700 focus:border-fuchsia-500 text-white text-xs outline-none w-44"
                />

                {/* Width X */}
                <div className="flex items-center gap-1.5 bg-gray-950/80 border border-gray-800 rounded-lg px-2 py-1">
                  <span className="text-[10px] text-gray-400 uppercase font-bold">Breite</span>
                  <input
                    type="range"
                    min="0.5"
                    max="16"
                    step="0.25"
                    value={selectedZone.width}
                    onChange={(e) => updateSelectedZone(selectedZone.id, { width: parseFloat(e.target.value) })}
                    className="w-16 accent-fuchsia-500"
                  />
                  <span className="font-mono text-fuchsia-300 w-10 text-right">{selectedZone.width.toFixed(1)}m</span>
                </div>

                {/* Depth Z */}
                <div className="flex items-center gap-1.5 bg-gray-950/80 border border-gray-800 rounded-lg px-2 py-1">
                  <span className="text-[10px] text-gray-400 uppercase font-bold">Tiefe</span>
                  <input
                    type="range"
                    min="0.5"
                    max="16"
                    step="0.25"
                    value={selectedZone.depth}
                    onChange={(e) => updateSelectedZone(selectedZone.id, { depth: parseFloat(e.target.value) })}
                    className="w-16 accent-cyan-500"
                  />
                  <span className="font-mono text-cyan-300 w-10 text-right">{selectedZone.depth.toFixed(1)}m</span>
                </div>

                {/* Height Y */}
                <div className="flex items-center gap-1.5 bg-gray-950/80 border border-gray-800 rounded-lg px-2 py-1">
                  <span className="text-[10px] text-gray-400 uppercase font-bold">Höhe</span>
                  <input
                    type="range"
                    min="1.0"
                    max="6.0"
                    step="0.2"
                    value={selectedZone.height}
                    onChange={(e) => updateSelectedZone(selectedZone.id, { height: parseFloat(e.target.value) })}
                    className="w-14 accent-emerald-500"
                  />
                  <span className="font-mono text-emerald-300 w-9 text-right">{selectedZone.height.toFixed(1)}m</span>
                </div>

                {/* Rotation (Exit Arrow) */}
                <div className="flex items-center gap-1.5 bg-gray-950/80 border border-gray-800 rounded-lg px-2 py-1">
                  <span className="text-[10px] text-gray-400 uppercase font-bold" title="Pfeilrichtung = Austrittsrichtung beim Spawnen">Pfeil</span>
                  <input
                    type="range"
                    min="0"
                    max="355"
                    step="5"
                    value={((Math.round(selectedZone.rotationY) % 360) + 360) % 360}
                    onChange={(e) => updateSelectedZone(selectedZone.id, { rotationY: parseInt(e.target.value, 10) })}
                    className="w-16 accent-amber-500"
                  />
                  <span className="font-mono text-amber-300 w-8 text-right">{Math.round(selectedZone.rotationY)}°</span>
                  <button
                    type="button"
                    onClick={() => updateSelectedZone(selectedZone.id, { rotationY: (selectedZone.rotationY + 45) % 360 })}
                    className="px-1.5 py-0.5 rounded bg-gray-800 hover:bg-gray-700 text-gray-200 font-mono text-[10px]"
                  >
                    +45°
                  </button>
                </div>
              </div>

              {/* Row 2: Portal OR Event Settings */}
              <div className="flex flex-wrap items-center gap-2 pt-1.5 border-t border-gray-800/80">
                {isPortal ? (
                  <>
                    <select
                      value={selectedZone.triggerMode}
                      onChange={(e) => updateSelectedZone(selectedZone.id, { triggerMode: e.target.value as DungeonZoneTriggerMode })}
                      className="px-2 py-1 rounded-lg bg-gray-800 border border-gray-700 text-gray-200 text-xs font-semibold"
                      title="Wie der Gebietswechsel ausgelöst wird"
                    >
                      <option value="both">Auslöser: Klick/E &amp; Betreten</option>
                      <option value="interact">Auslöser: Nur Klick / E (Hauseingang)</option>
                      <option value="walk_in">Auslöser: Automatisch beim Betreten (Weg)</option>
                    </select>

                    {partnerLabel ? (
                      <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-fuchsia-950/60 border border-fuchsia-700/60 text-fuchsia-200">
                        <Link2 size={12} className="shrink-0" />
                        <span className="truncate max-w-[220px]">Verbunden mit: <strong>{partnerLabel}</strong></span>
                        <button
                          type="button"
                          onClick={() => unlinkDoorRef.current(selectedZone.id)}
                          className="ml-1 text-rose-300 hover:text-rose-200 underline flex items-center gap-0.5"
                          title="Portal-Verbindung lösen"
                        >
                          <Unlink size={11} />
                          <span>Trennen</span>
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          const target = selectedZone;
                          setSelectedZoneId(null);
                          if (editModeRef.current !== 'link') toggleEditMode('link');
                          handlePortalLinkClickRef.current({ kind: 'zone', zone: target });
                        }}
                        className="px-2.5 py-1 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-semibold flex items-center gap-1.5 transition-colors"
                        title="Diese Portal-Zone jetzt mit einer anderen Portal-Zone oder normalen 3D-Tür verbinden"
                      >
                        <Link2 size={12} />
                        <span>Mit Tür / Zone verbinden…</span>
                      </button>
                    )}
                  </>
                ) : (() => {
                  const trap: DungeonZoneTrapConfig = selectedZone.trapConfig ?? {
                    outcome: 'none',
                    targetMode: 'leader',
                  };
                  const trapVideos = trap.trapVideos ?? [];
                  const updateTrap = (patch: Partial<DungeonZoneTrapConfig>) => {
                    const nextTrap: DungeonZoneTrapConfig = { ...trap, ...patch };
                    updateSelectedZone(selectedZone.id, { trapConfig: nextTrap });
                  };
                  const dialogueMode: DungeonZoneDialogueMode =
                    selectedZone.eventDialogueMode ??
                    ((selectedZone.barkLines && selectedZone.barkLines.length > 0) ? 'bark' : 'none');
                  const aiPartMode: DungeonZoneAiParticipants = selectedZone.aiParticipantMode ?? 'party';
                  const aiCharIds = selectedZone.aiCharacterIds ?? [];

                  return (
                    <div className="w-full space-y-2">
                      {/* Event trigger mode & once-per-visit */}
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={selectedZone.triggerMode}
                          onChange={(e) =>
                            updateSelectedZone(selectedZone.id, {
                              triggerMode: e.target.value as DungeonZoneTriggerMode,
                            })
                          }
                          className="px-2 py-1 rounded-lg bg-gray-800 border border-amber-700/60 text-amber-100 text-xs font-semibold"
                          title="Automatisch beim Drüberlaufen (z. B. Bodenfalle) oder Interaktion per E / Klick (z. B. Hebel, Truhe/Mimic)"
                        >
                          <option value="walk_in">Auslöser: Automatisch (Drüberlaufen)</option>
                          <option value="interact">Auslöser: Interagieren (E / Klick · Hebel, Truhe)</option>
                          <option value="both">Auslöser: Beides (Drüberlaufen &amp; E)</option>
                        </select>

                        <label className="flex items-center gap-1 text-[11px] text-gray-300 cursor-pointer shrink-0">
                          <input
                            type="checkbox"
                            checked={selectedZone.eventOncePerVisit !== false}
                            onChange={(e) => updateSelectedZone(selectedZone.id, { eventOncePerVisit: e.target.checked })}
                            className="accent-amber-500"
                          />
                          <span>1× pro Besuch</span>
                        </label>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        {/* Card 1: Video & Trap / Party Consequences */}
                        <div className="bg-gray-950/75 border border-gray-800 rounded-xl p-2.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-rose-300 flex items-center gap-1">
                              <Skull size={11} />
                              <span>Video &amp; Falle / Konsequenz</span>
                            </span>
                            <select
                              value={trap.outcome}
                              onChange={(e) => updateTrap({ outcome: e.target.value as DungeonTrapOutcome })}
                              className="px-2 py-0.5 rounded-lg bg-gray-900 border border-gray-700 text-rose-200 text-[11px] font-semibold"
                              title="Was passiert mit getroffenen Charakteren nach dem Auslösen?"
                            >
                              <option value="none">Keine Falle</option>
                              <option value="defeat_run">Im Dungeon ausgefallen</option>
                              <option value="companion_unavailable">Dauerhaft ausgefallen / Tot</option>
                              <option value="companion_leave">Verlässt Gruppe dauerhaft</option>
                            </select>
                          </div>

                          {/* Fixed video + optional multi-select character victim video pool */}
                          <div className="flex flex-wrap items-center gap-1.5">
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setZoneVideoPickerZoneId(selectedZone.id)}
                                className={`px-2 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 max-w-[175px] transition-colors ${
                                  selectedZone.videoSrc
                                    ? 'bg-rose-950/75 border-rose-600/70 text-rose-100 hover:bg-rose-900'
                                    : 'bg-gray-800 border-gray-700 text-gray-300 hover:text-white'
                                }`}
                                title={
                                  selectedZone.videoSrc
                                    ? `Event-Video: ${resolveVideoAssetName(selectedZone.videoSrc, assets)} (${getVideoAssetRating(selectedZone.videoSrc, assets)})`
                                    : 'Festes Video (oder Fallback-Video) für dieses Event wählen'
                                }
                              >
                                <Film size={11} className="shrink-0" />
                                <span className="truncate">
                                  {selectedZone.videoSrc ? resolveVideoAssetName(selectedZone.videoSrc, assets) : 'Festes Video'}
                                </span>
                              </button>
                              {selectedZone.videoSrc && (
                                <button
                                  type="button"
                                  onClick={() => updateSelectedZone(selectedZone.id, { videoSrc: null })}
                                  className="p-1 rounded bg-red-950/60 hover:bg-red-800 text-red-300 hover:text-white border border-red-800/50"
                                  title="Festes Video entfernen"
                                >
                                  <X size={10} />
                                </button>
                              )}
                            </div>

                            {trap.outcome !== 'none' && (
                              <button
                                type="button"
                                onClick={() => setZoneTrapVideosPickerZoneId(selectedZone.id)}
                                className={`px-2 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition-colors ${
                                  trapVideos.length > 0
                                    ? 'bg-fuchsia-950/75 border-fuchsia-600/70 text-fuchsia-100 hover:bg-fuchsia-900'
                                    : 'bg-gray-800 border-gray-700 text-gray-300 hover:text-white'
                                }`}
                                title="Mehrfachauswahl an Fallen-Videos — wird automatisch mit den Opfer-Videos des getroffenen Charakters gematcht"
                              >
                                <Film size={11} className="shrink-0" />
                                <span>
                                  Opfer-Videos{trapVideos.length > 0 ? ` (${trapVideos.length})` : ''}
                                </span>
                              </button>
                            )}
                          </div>

                          {trap.outcome !== 'none' && (
                            <div className="space-y-1.5 pt-1 border-t border-gray-800/80">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[10px] text-gray-400">Ziel:</span>
                                <select
                                  value={trap.targetMode}
                                  onChange={(e) => updateTrap({ targetMode: e.target.value as DungeonTrapTargetMode })}
                                  className="px-2 py-0.5 rounded-lg bg-gray-900 border border-gray-700 text-gray-200 text-[11px] font-semibold"
                                >
                                  <option value="leader">Vorhut (Anführer)</option>
                                  <option value="random">Zufälliges Mitglied</option>
                                  <option value="specific">Bestimmter Charakter</option>
                                  <option value="all">Ganze Gruppe</option>
                                </select>

                                {trap.targetMode === 'specific' && (
                                  <select
                                    value={trap.targetCharacterId ?? ''}
                                    onChange={(e) => updateTrap({ targetCharacterId: e.target.value || undefined })}
                                    className="px-2 py-0.5 rounded-lg bg-gray-900 border border-rose-700/60 text-rose-100 text-[11px] max-w-[140px]"
                                  >
                                    <option value="">— Charakter —</option>
                                    {characters.map(c => (
                                      <option key={c.id} value={c.id}>{c.name}</option>
                                    ))}
                                  </select>
                                )}

                                {trap.outcome === 'defeat_run' && (
                                  <label className="flex items-center gap-1 text-[10px] text-gray-300 cursor-pointer ml-auto">
                                    <input
                                      type="checkbox"
                                      checked={!!trap.preventSparkRevive}
                                      onChange={(e) => updateTrap({ preventSparkRevive: e.target.checked })}
                                      className="accent-rose-500"
                                    />
                                    <span>Kein Spark-Revive</span>
                                  </label>
                                )}
                              </div>

                              <input
                                type="text"
                                value={trap.reason ?? ''}
                                onChange={(e) => updateTrap({ reason: e.target.value || undefined })}
                                placeholder="Grund / Meldung (z. B. Von Giftfalle überwältigt)..."
                                className="w-full px-2 py-1 rounded-lg bg-gray-900 border border-gray-700 focus:border-rose-500 text-white text-[11px] outline-none"
                              />
                            </div>
                          )}
                        </div>

                        {/* Card 2: Story Scene (VN or In-World) & Direct In-World Dialogue / AI Chat */}
                        <div className="bg-gray-950/75 border border-gray-800 rounded-xl p-2.5 space-y-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1">
                              <MessageSquare size={11} />
                              <span>Gespräch / Szene</span>
                            </span>
                            <select
                              value={dialogueMode}
                              onChange={(e) =>
                                updateSelectedZone(selectedZone.id, {
                                  eventDialogueMode: e.target.value as DungeonZoneDialogueMode,
                                })
                              }
                              className="ml-auto px-2 py-0.5 rounded-lg bg-gray-900 border border-gray-700 text-cyan-200 text-[11px] font-semibold"
                            >
                              <option value="none">In-World: Aus</option>
                              <option value="bark">In-World: Fester Text (Bark)</option>
                              <option value="ai_chat">In-World: KI-Gespräch (3D-View)</option>
                            </select>
                          </div>

                          {/* Optional Story Scene + Play In-World toggle */}
                          <div className="flex flex-wrap items-center gap-1.5">
                            <select
                              value={selectedZone.sceneId ?? ''}
                              onChange={(e) => updateSelectedZone(selectedZone.id, { sceneId: e.target.value || undefined })}
                              className="flex-1 min-w-[140px] px-2 py-1 rounded-lg bg-gray-900 border border-amber-700/60 text-amber-100 text-[11px] font-semibold"
                              title="Optionale Story-Szene, die ausgelöst wird, sobald sie spielbar ist"
                            >
                              <option value="">— Keine Story-Szene —</option>
                              {scenes.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                            </select>
                            {selectedZone.sceneId && (
                              <label
                                className="flex items-center gap-1 text-[10px] text-amber-200 cursor-pointer shrink-0 bg-amber-950/50 border border-amber-700/50 rounded-lg px-2 py-1"
                                title="Spielt die Szene direkt im Overlay über der 3D-Dungeon-Ansicht ab (kein VN-Hintergrundwechsel)"
                              >
                                <input
                                  type="checkbox"
                                  checked={!!selectedZone.sceneInWorld}
                                  onChange={(e) => updateSelectedZone(selectedZone.id, { sceneInWorld: e.target.checked })}
                                  className="accent-amber-500"
                                />
                                <span>In 3D-View</span>
                              </label>
                            )}
                          </div>

                          {/* Bark controls */}
                          {dialogueMode === 'bark' && (
                            <div className="space-y-1.5 pt-1 border-t border-gray-800/80">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <select
                                  value={selectedZone.barkCharacterId ?? ''}
                                  onChange={(e) => updateSelectedZone(selectedZone.id, { barkCharacterId: e.target.value || undefined })}
                                  className="px-2 py-0.5 rounded-lg bg-gray-900 border border-gray-700 text-gray-200 text-[11px] max-w-[140px]"
                                  title="Optionaler Projekt-Charakter als Sprecher"
                                >
                                  <option value="">— Freier Sprecher —</option>
                                  {characters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                                </select>
                                {!selectedZone.barkCharacterId && (
                                  <>
                                    <input
                                      type="text"
                                      value={selectedZone.barkSpeakerName ?? ''}
                                      onChange={(e) => updateSelectedZone(selectedZone.id, { barkSpeakerName: e.target.value || undefined })}
                                      placeholder="Sprecher-Name..."
                                      className="px-2 py-0.5 rounded-lg bg-gray-900 border border-gray-700 text-white text-[11px] w-28 outline-none"
                                    />
                                    <select
                                      value={selectedZone.barkPortraitSrc ?? ''}
                                      onChange={(e) => updateSelectedZone(selectedZone.id, { barkPortraitSrc: e.target.value || null })}
                                      className="px-2 py-0.5 rounded-lg bg-gray-900 border border-gray-700 text-gray-200 text-[11px] max-w-[130px]"
                                      title="Optionales Portrait aus den Assets"
                                    >
                                      <option value="">— Kein Portrait —</option>
                                      {portraitAssets.map(a => (
                                        <option key={a.id} value={a.fileUrl || ''}>{a.name}</option>
                                      ))}
                                    </select>
                                  </>
                                )}
                              </div>
                              <input
                                type="text"
                                value={(selectedZone.barkLines || []).join(' | ')}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  updateSelectedZone(selectedZone.id, {
                                    barkLines: raw.trim() ? raw.split('|').map(s => s.trim()) : undefined,
                                  });
                                }}
                                placeholder="Textzeilen (| trennt Schritte)..."
                                className="w-full px-2 py-1 rounded-lg bg-gray-900 border border-gray-700 focus:border-cyan-500 text-white text-[11px] outline-none"
                              />
                            </div>
                          )}

                          {/* In-World AI Chat controls */}
                          {dialogueMode === 'ai_chat' && (
                            <div className="space-y-1.5 pt-1 border-t border-gray-800/80">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[10px] text-gray-400">Sprecher:</span>
                                <select
                                  value={aiPartMode}
                                  onChange={(e) =>
                                    updateSelectedZone(selectedZone.id, {
                                      aiParticipantMode: e.target.value as DungeonZoneAiParticipants,
                                    })
                                  }
                                  className="px-2 py-0.5 rounded-lg bg-gray-900 border border-cyan-700/60 text-cyan-100 text-[11px] font-semibold"
                                >
                                  <option value="party">Aktive Dungeon-Gruppe</option>
                                  <option value="selected">Ausgewählte Charaktere</option>
                                  <option value="custom_npc">Freier NPC (mit Portrait)</option>
                                </select>
                              </div>

                              {aiPartMode === 'selected' && (
                                <div className="flex flex-wrap gap-1">
                                  {characters.filter(c => !c.isPlayer).map(c => {
                                    const picked = aiCharIds.includes(c.id);
                                    return (
                                      <button
                                        key={c.id}
                                        type="button"
                                        onClick={() => {
                                          const nextIds = picked
                                            ? aiCharIds.filter(id => id !== c.id)
                                            : [...aiCharIds, c.id];
                                          updateSelectedZone(selectedZone.id, { aiCharacterIds: nextIds });
                                        }}
                                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border transition-colors ${
                                          picked
                                            ? 'bg-cyan-700/80 border-cyan-400 text-white'
                                            : 'bg-gray-900 border-gray-700 text-gray-400 hover:text-white'
                                        }`}
                                      >
                                        {c.name}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}

                              {aiPartMode === 'custom_npc' && (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <input
                                    type="text"
                                    value={selectedZone.barkSpeakerName ?? ''}
                                    onChange={(e) => updateSelectedZone(selectedZone.id, { barkSpeakerName: e.target.value || undefined })}
                                    placeholder="NPC-Name..."
                                    className="px-2 py-0.5 rounded-lg bg-gray-900 border border-gray-700 text-white text-[11px] w-28 outline-none"
                                  />
                                  <input
                                    type="text"
                                    value={selectedZone.aiNpcRole ?? ''}
                                    onChange={(e) => updateSelectedZone(selectedZone.id, { aiNpcRole: e.target.value || undefined })}
                                    placeholder="Rolle (z. B. Geist)"
                                    className="px-2 py-0.5 rounded-lg bg-gray-900 border border-gray-700 text-white text-[11px] w-28 outline-none"
                                  />
                                  <select
                                    value={selectedZone.barkPortraitSrc ?? ''}
                                    onChange={(e) => updateSelectedZone(selectedZone.id, { barkPortraitSrc: e.target.value || null })}
                                    className="px-2 py-0.5 rounded-lg bg-gray-900 border border-gray-700 text-gray-200 text-[11px] max-w-[140px]"
                                    title="Portrait für diesen Event-NPC"
                                  >
                                    <option value="">— Kein Portrait —</option>
                                    {portraitAssets.map(a => (
                                      <option key={a.id} value={a.fileUrl || ''}>{a.name}</option>
                                    ))}
                                  </select>
                                </div>
                              )}

                              <input
                                type="text"
                                value={selectedZone.aiSituation ?? ''}
                                onChange={(e) => updateSelectedZone(selectedZone.id, { aiSituation: e.target.value || undefined })}
                                placeholder="Situation (z. B. Vor euch leuchtet ein alter Schrein...)"
                                className="w-full px-2 py-1 rounded-lg bg-gray-900 border border-gray-700 focus:border-cyan-500 text-white text-[11px] outline-none"
                              />
                              <input
                                type="text"
                                value={selectedZone.aiInstructions ?? ''}
                                onChange={(e) => updateSelectedZone(selectedZone.id, { aiInstructions: e.target.value || undefined })}
                                placeholder="KI-Anweisung / Tonfall (optional)..."
                                className="w-full px-2 py-1 rounded-lg bg-gray-900 border border-gray-700 focus:border-cyan-500 text-white text-[11px] outline-none"
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })()}

                <div className="flex items-center gap-1.5 ml-auto">
                  <button
                    type="button"
                    onClick={() => startZoneMoveByIdRef.current(selectedZone.id)}
                    className="px-2.5 py-1 bg-amber-950/60 hover:bg-amber-800 text-amber-200 border border-amber-700/60 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors"
                    title="Zone neu positionieren"
                  >
                    <Move size={12} />
                    <span>Verschieben</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      startZonePlacement(selectedZone.kind, {
                        initialRotationY: selectedZone.rotationY,
                        width: selectedZone.width,
                        depth: selectedZone.depth,
                        height: selectedZone.height,
                        offsetY: offsetYVal,
                        triggerMode: selectedZone.triggerMode,
                      });
                    }}
                    className="px-2.5 py-1 bg-fuchsia-950/60 hover:bg-fuchsia-800 text-fuchsia-200 border border-fuchsia-700/60 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors"
                    title="Kopie mit gleicher Größe & Drehung platzieren"
                  >
                    <Copy size={12} />
                    <span>Duplizieren</span>
                  </button>
                  <button
                    type="button"
                    onClick={removeSelectedZone}
                    className="px-2 py-1 bg-rose-950/70 hover:bg-rose-800 text-rose-200 border border-rose-700/60 rounded-lg text-xs font-semibold transition-colors"
                    title="Zone entfernen"
                  >
                    <Trash2 size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      selectedZoneIdRef.current = null;
                      setSelectedZoneId(null);
                      refreshLinkHighlightsRef.current?.();
                    }}
                    className="px-2.5 py-1 bg-gray-800 hover:bg-gray-700 text-gray-300 border border-gray-700 rounded-lg text-xs font-semibold transition-colors"
                  >
                    Schließen
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* TRANSIENT HINT PILL (e.g. door leads nowhere) */}
      {portalHint && (
        <div className="absolute inset-x-0 top-28 flex justify-center px-4 pointer-events-none z-30">
          <div className="bg-purple-950/90 border border-purple-600/60 text-purple-200 text-xs font-semibold px-3.5 py-2 rounded-xl shadow-xl backdrop-blur-md max-w-[520px] text-center">
            {portalHint}
          </div>
        </div>
      )}

      {/* UNLINK CONFIRM DIALOG */}
      {unlinkAsk && (
        <div className="absolute inset-x-0 top-28 flex justify-center px-4 pointer-events-none z-40">
          <div className="pointer-events-auto bg-gray-900/95 border border-purple-500/60 rounded-xl px-4 py-3 shadow-2xl backdrop-blur-md flex items-center gap-3">
            <span className="text-xs text-gray-200">
              Verbindung von <strong className="text-purple-300">{unlinkAsk.label}</strong> trennen?
            </span>
            <button
              onClick={() => resolveUnlink(true)}
              className="px-2.5 py-1 bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold rounded-lg transition-colors"
            >
              Ja, trennen
            </button>
            <button
              onClick={() => resolveUnlink(false)}
              className="px-2.5 py-1 bg-gray-800 hover:bg-gray-700 text-gray-300 text-xs font-semibold rounded-lg border border-gray-700 transition-colors"
            >
              Nein
            </button>
          </div>
        </div>
      )}

      {/* BUILDER: Placed 3D Light Source Quick Inspector */}
      {!playMode && selectedLight && (
        <DungeonLightInspector
          light={selectedLight}
          onUpdate={(patch) => updateSelectedLight(selectedLight.id, patch)}
          onDuplicate={() => {
            startLightPlacement(selectedLight.kind, {
              color: selectedLight.color,
              intensity: selectedLight.intensity,
              distance: selectedLight.distance,
              heightY: selectedLight.heightY,
              flicker: selectedLight.flicker,
              showGlow: selectedLight.showGlow,
            });
          }}
          onMove={() => startLightMoveByIdRef.current(selectedLight.id)}
          onDelete={removeSelectedLight}
          onClose={() => {
            selectedLightIdRef.current = null;
            setSelectedLightId(null);
            refreshLightVisualSelectionRef.current();
          }}
        />
      )}

      {/* COLLAPSIBLE LEFT BUILDER SIDEBAR — builder only */}
      {!playMode && (
        <DungeonBuilderSidebar
          collapsed={isDockCollapsed}
          onToggleCollapse={() => { setIsDockCollapsed(v => !v); playTactileSfx('click'); }}
          placementMode={placementMode ? { type: placementMode.type, libId: placementMode.libId, rotationY: placementMode.rotationY } : null}
          onCancelPlacement={cancelPlacement}
          floorLibrary={floorLibrary}
          wallLibrary={wallLibrary}
          doorLibrary={doorLibrary}
          buildingLibrary={buildingLibrary}
          propLibrary={propLibrary}
          villageNpcLibrary={villageNpcLibrary}
          floorPlacedCount={floorPlacedCount}
          wallPlacedCount={wallPlacedCount}
          doorPlacedCount={doorPlacedCount}
          buildingPlacedCount={buildingPlacedCount}
          propPlacedCount={propPlacedCount}
          villageNpcPlacedCount={villageNpcPlacedCount}
          portalZonePlacedCount={portalZonePlacedCount}
          eventZonePlacedCount={eventZonePlacedCount}
          lightPlacedCounts={lightPlacedCounts}
          onStartChunkPlacement={(type, entry) => { void startPlacement(type, entry); }}
          onStartVillageNpcPlacement={(entry) => { void startPlacement('npc', entry); }}
          onStartZonePlacement={(kind) => { startZonePlacement(kind); }}
          onClearZones={() => { void clearAllZones(); }}
          onStartLightPlacement={(kind) => { startLightPlacement(kind); }}
          onClearLights={() => { void clearAllLights(); }}
          onRemoveChunkEntry={(id, isProjectAsset) => { void removeChunkLibraryEntry(id, isProjectAsset); }}
          onRemoveVillageNpcEntry={(id, isProjectAsset) => { void removeVillageNpcEntry(id, isProjectAsset); }}
          onClearPlacementsOfType={(type) => { void clearPlacementsOfType(type); }}
          onUploadChunk={(type) => {
            if (type === 'floor') floorFileInputRef.current?.click();
            else if (type === 'wall') wallFileInputRef.current?.click();
            else if (type === 'door') doorFileInputRef.current?.click();
            else if (type === 'building') buildingFileInputRef.current?.click();
            else if (type === 'npc') npcFileInputRef.current?.click();
            else propFileInputRef.current?.click();
          }}
          baseFloor={{
            loaded: customFloorLoaded,
            name: customFloorName,
            offsetY: floorOffsetY,
            offsetX: floorOffsetX,
            offsetZ: floorOffsetZ,
            scale: floorScale,
            rotationY: floorRotationY,
            onOffsetY: setFloorOffsetY,
            onOffsetX: setFloorOffsetX,
            onOffsetZ: setFloorOffsetZ,
            onScale: setFloorScale,
            onRotationY: setFloorRotationY,
            onReset: handleResetFloor,
          }}
          baseWall={{
            loaded: customWallLoaded,
            name: customWallName,
            showLeft: showLeftWall,
            showUpper: showUpperWall,
            offsetY: wallOffsetY,
            offsetX: wallOffsetX,
            offsetZ: wallOffsetZ,
            scale: wallScale,
            onToggleLeft: toggleLeftWall,
            onToggleUpper: toggleUpperWall,
            onOffsetY: setWallOffsetY,
            onOffsetX: setWallOffsetX,
            onOffsetZ: setWallOffsetZ,
            onScale: setWallScale,
            onReset: handleResetWall,
          }}
          baseDoor={{
            loaded: customDoorLoaded,
            name: customDoorName,
            showLeft: showLeftDoor,
            showUpper: showUpperDoor,
            offsetY: doorOffsetY,
            offsetX: doorOffsetX,
            offsetZ: doorOffsetZ,
            scale: doorScale,
            onToggleLeft: toggleLeftDoor,
            onToggleUpper: toggleUpperDoor,
            onOffsetY: setDoorOffsetY,
            onOffsetX: setDoorOffsetX,
            onOffsetZ: setDoorOffsetZ,
            onScale: setDoorScale,
            onReset: handleResetDoor,
          }}
          placeableCharacters={placeableCharacters}
          totalCharacterCount={characters.length}
          placeableEnemies={placeableEnemies}
          totalEnemyCount={enemies.length}
          onStartCharacterPlacement={(char) => { void startProjectNpcPlacement('npc', char); }}
          onStartEnemyPlacement={(tpl) => { void startEnemyTemplatePlacement(tpl); }}
          testPartyActiveCandidates={testPartyActiveCandidates}
          testPartySpark={testPartySpark}
          builderPartyHeroIds={builderPartyHeroIds}
          builderIncludeSpark={builderIncludeSpark}
          onToggleHero={toggleBuilderPartyHero}
          onToggleSpark={() => { setBuilderIncludeSpark(v => !v); playTactileSfx('click'); }}
          onClearTestParty={() => { setBuilderPartyHeroIds([]); setBuilderIncludeSpark(false); playTactileSfx('click'); }}
          moveSpeed={moveSpeed}
          onToggleMoveSpeed={() => setMoveSpeed(prev => (prev <= 3.6 ? 5.4 : 3.6))}
          onResetToCenter={resetToCenter}
        />
      )}

      {/* Event Zone Video Picker Modal */}
      {zoneVideoPickerZoneId && (
        <AssetSelectorModal
          assets={assets}
          categoryFilter="video"
          title="Dungeon-Event Video aus Assets wählen"
          onSelect={(asset) => {
            if (asset.fileUrl) {
              updateSelectedZone(zoneVideoPickerZoneId, { videoSrc: asset.fileUrl });
            }
          }}
          onClose={() => setZoneVideoPickerZoneId(null)}
        />
      )}

      {/* Event Zone Multi-Select Trap Victim Video Pool Modal */}
      {zoneTrapVideosPickerZoneId && (() => {
        const targetZone = placedZones.find(z => z.id === zoneTrapVideosPickerZoneId);
        if (!targetZone) return null;
        const currentTrap: DungeonZoneTrapConfig = targetZone.trapConfig ?? {
          outcome: 'defeat_run',
          targetMode: 'leader',
        };
        const currentRefs = currentTrap.trapVideos ?? [];
        const toggleRef = (ref: string) => {
          const exists = currentRefs.includes(ref);
          const nextRefs = exists
            ? currentRefs.filter(r => r !== ref)
            : [...currentRefs, ref];
          updateSelectedZone(targetZone.id, {
            trapConfig: { ...currentTrap, trapVideos: nextRefs },
          });
        };
        return (
          <AssetSelectorModal
            assets={assets}
            categoryFilter="video"
            multiSelect
            selectedRefs={currentRefs}
            title="Fallen-Opfer-Videos wählen (Mehrfachauswahl · Charakter-Matching)"
            onSelect={(asset) => {
              if (asset.fileUrl) toggleRef(asset.fileUrl);
            }}
            onToggleSelect={(asset) => {
              if (asset.fileUrl) toggleRef(asset.fileUrl);
            }}
            onClose={() => setZoneTrapVideosPickerZoneId(null)}
          />
        );
      })()}

      {/* Fullscreen Dungeon Event Video Overlay */}
      {activeEventVideo && (
        <div className="fixed inset-0 z-[350] bg-black flex items-center justify-center">
          <AsyncVideo
            src={activeEventVideo.src}
            autoPlay
            playsInline
            onEnded={() => {
              const after = activeEventVideo.onAfter;
              setActiveEventVideo(null);
              after?.();
            }}
            onError={() => {
              const after = activeEventVideo.onAfter;
              setActiveEventVideo(null);
              after?.();
            }}
            className="w-full h-full object-contain"
          />
          <button
            type="button"
            onClick={() => {
              const after = activeEventVideo.onAfter;
              setActiveEventVideo(null);
              after?.();
            }}
            className="absolute bottom-8 right-8 bg-white/15 hover:bg-white/30 text-white px-5 py-2.5 rounded-full backdrop-blur-md flex items-center gap-2 font-bold text-sm border border-white/30 transition-all cursor-pointer"
          >
            <SkipForward size={18} fill="currentColor" /> Video überspringen
          </button>
        </div>
      )}

      {/* Unified Battle Animation Assignment Modal (base character or npcLibrary entry) */}
      {animModalTarget && (() => {
        if (animModalTarget.kind === 'baseChar') {
          const base = baseDataState.char;
          const src = base?.assetId || base?.dataBase64;
          if (!src) return null;
          return (
            <Model3dAnimationModal
              modelSrc={src}
              title={base.fileName || customModelName}
              rotationY={modelRotationY}
              clips={base.model3dClips}
              impactTimes={base.model3dImpactTimes}
              abilityAnims={base.model3dAbilityAnims}
              animSpeed={base.model3dAnimSpeed}
              animationAssets={globalAnimAssets}
              onChange={updateBaseCharAnims}
              onClose={() => setAnimModalTarget(null)}
            />
          );
        }
        const entry = npcLibrary.find(e => e.id === animModalTarget.entryId);
        const src = entry?.assetId || entry?.dataBase64;
        if (!entry || !src) return null;
        return (
          <Model3dAnimationModal
            modelSrc={src}
            title={entry.fileName}
            clips={entry.model3dClips}
            impactTimes={entry.model3dImpactTimes}
            abilityAnims={entry.model3dAbilityAnims}
            animSpeed={entry.model3dAnimSpeed}
            animationAssets={globalAnimAssets}
            onChange={(patch) => updateNpcLibAnims(entry.id, patch)}
            onClose={() => setAnimModalTarget(null)}
          />
        );
      })()}
    </div>
  );
};

export default DungeonTestView;
