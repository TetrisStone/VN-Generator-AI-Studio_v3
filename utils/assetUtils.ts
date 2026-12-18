import {
  AssetItem,
  BattleVideoConfig,
  Scene,
  WorldMap,
  Character,
  DungeonProject,
  DungeonChunkType,
  EnemyTemplate,
  VideoContentRating,
} from '../types';
import { ContentSettings, getContentSettings, isVideoRatingAllowed } from './contentSettings';

/** Infer the 3D dungeon asset role from a filename (floor, wall, door, building, prop, npc). */
export function inferDungeonAssetType(fileName: string): DungeonChunkType {
  const low = fileName.toLowerCase();
  if (/(wall|wand|mauer)/.test(low)) return 'wall';
  if (/(door|tuer|tür|gate|portal|\btor\b)/.test(low)) return 'door';
  if (/(npc|villager|dorfbewohner|bewohner|guard|wache|merchant|haendler|händler|blacksmith|schmied|innkeeper|wirt|farmer|bauer|peasant|townsfolk|citizen|bürger|buerger|bartender|baker|bäcker|baecker|priest|priester|bard|barde)/.test(low)) {
    return 'npc';
  }
  if (/(house|haus|cottage|hut|hütte|huette|building|gebäude|gebaeude|tower|turm|tavern|taverne|inn|gasthaus|castle|burg|shop|laden|temple|tempel|barn|scheune|mill|mühle|muehle|church|kirche|fort|ruin|ruine|shack|cabin|villa|palace|palast)/.test(low)) {
    return 'building';
  }
  if (/(chest|truhe|crate|kiste|barrel|fass|table|tisch|chair|stuhl|bed|bett|lamp|lampe|lantern|laterne|torch|fackel|tree|baum|rock|felsen|stone|stein|bush|busch|statue|pillar|säule|saeule|prop|deco|deko|altar|well|brunnen|sign|schild|wagon|wagen|tent|zelt|campfire|feuer|bench|bank|shelf|regal|pot|topf|vase|bridge|brücke|bruecke|fountain|crate|sack|book|buch)/.test(low)) {
    return 'prop';
  }
  return 'floor';
}

export const PRESET_ARCHETYPES = [
  { id: 'buerger', label: 'Bürger' },
  { id: 'adel', label: 'Adel' },
  { id: 'arm', label: 'Arm / Bedürftig' },
  { id: 'ritter', label: 'Ritter / Garde' },
  { id: 'magier', label: 'Magier / Seher' },
  { id: 'soeldner', label: 'Söldner / Outlaw' },
];

export function getArchetypeLabel(val?: string): string {
  if (!val || !val.trim()) return '';
  const trimmed = val.trim();
  const match = PRESET_ARCHETYPES.find(
    p => p.id.toLowerCase() === trimmed.toLowerCase() || p.label.toLowerCase() === trimmed.toLowerCase()
  );
  if (match) return match.label;
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

export function isAudioAsset(asset: Pick<AssetItem, 'category' | 'assetType'> | null | undefined): boolean {
  if (!asset) return false;
  return asset.category === 'audio' || asset.assetType === 'audio';
}

/**
 * Resolves a human-readable track title for a BGM asset reference (IndexedDB ID or URL)
 * by looking it up in the project's Asset Library first.
 */
export function resolveAudioTrackName(
  bgmRef: string | null | undefined,
  assets: ReadonlyArray<AssetItem> = []
): string {
  if (!bgmRef) return '';
  const match = assets.find(a => a.fileUrl === bgmRef || a.id === bgmRef);
  if (match?.name?.trim()) return match.name.trim();

  if (bgmRef.startsWith('http://') || bgmRef.startsWith('https://') || bgmRef.startsWith('/')) {
    try {
      const cleaned = bgmRef.split('?')[0].split('#')[0];
      const base = decodeURIComponent(cleaned.substring(cleaned.lastIndexOf('/') + 1));
      const noExt = base.replace(/\.[^/.]+$/, '');
      if (noExt) return noExt;
    } catch {
      // fall through
    }
  }
  return 'Unbenannter Track (nicht in Assets)';
}

/** Lists all human-readable places where an audio asset is currently used. */
export function getAudioAssetUsages(
  asset: Pick<AssetItem, 'id' | 'fileUrl'>,
  scenes: Scene[] = [],
  maps: WorldMap[] = [],
  dungeons: DungeonProject[] = []
): string[] {
  const refs = new Set([asset.id, asset.fileUrl].filter(Boolean) as string[]);
  const usages: string[] = [];

  for (const s of scenes) {
    if (s.bgmUrl && refs.has(s.bgmUrl)) {
      usages.push(`Szene: ${s.name || s.locationName || 'Unbenannt'}`);
    }
  }
  for (const m of maps) {
    if (m.bgmUrl && refs.has(m.bgmUrl)) {
      usages.push(`Karte: ${m.name || 'Unbenannt'}`);
    }
  }
  for (const d of dungeons) {
    if (d.bgmUrl && refs.has(d.bgmUrl)) {
      usages.push(`Dungeon: ${d.name || 'Dungeon'}`);
    }
    if (d.battleBgmUrl && refs.has(d.battleBgmUrl)) {
      usages.push(`Kampf: ${d.name || 'Dungeon'}`);
    }
  }
  return usages;
}

export function isVideoAsset(asset: Pick<AssetItem, 'category' | 'assetType'> | null | undefined): boolean {
  if (!asset) return false;
  return asset.category === 'video' || asset.assetType === 'video';
}

export function isAnimation3dAsset(asset: Pick<AssetItem, 'category'> | null | undefined): boolean {
  if (!asset) return false;
  return asset.category === 'animation_3d';
}

export function isLoadingScreenAsset(asset: Pick<AssetItem, 'category'> | null | undefined): boolean {
  if (!asset) return false;
  return asset.category === 'loading_screen';
}

/** Picks a random loading screen asset from `assets` (avoiding `excludeId` when >1 exist). */
export function pickRandomLoadingScreen(
  assets: ReadonlyArray<AssetItem> | null | undefined,
  rng: () => number = Math.random,
  excludeId?: string | null
): AssetItem | null {
  if (!assets || assets.length === 0) return null;
  const pool = assets.filter((a) => isLoadingScreenAsset(a) && !!a.fileUrl);
  if (pool.length === 0) return null;
  if (pool.length === 1) return pool[0];
  const filtered = excludeId ? pool.filter((a) => a.id !== excludeId) : pool;
  const list = filtered.length > 0 ? filtered : pool;
  const idx = Math.min(list.length - 1, Math.max(0, Math.floor(rng() * list.length)));
  return list[idx];
}

export function getVideoAssetRating(
  videoRef: string | null | undefined,
  assets: ReadonlyArray<AssetItem> = []
): VideoContentRating {
  if (!videoRef) return 'normal';
  const match = assets.find(a => a.fileUrl === videoRef || a.id === videoRef);
  return match?.videoMeta?.rating ?? 'normal';
}

export function resolveVideoAssetName(
  videoRef: string | null | undefined,
  assets: ReadonlyArray<AssetItem> = []
): string {
  if (!videoRef) return '';
  const match = assets.find(a => a.fileUrl === videoRef || a.id === videoRef);
  if (match?.name?.trim()) return match.name.trim();

  if (videoRef.startsWith('http://') || videoRef.startsWith('https://') || videoRef.startsWith('/')) {
    try {
      const cleaned = videoRef.split('?')[0].split('#')[0];
      const base = decodeURIComponent(cleaned.substring(cleaned.lastIndexOf('/') + 1));
      const noExt = base.replace(/\.[^/.]+$/, '');
      if (noExt) return noExt;
    } catch {
      // fall through
    }
  }
  return 'Unbenanntes Video (nicht in Assets)';
}

function collectBattleVideoRefs(cfg?: BattleVideoConfig): string[] {
  if (!cfg) return [];
  return [
    ...(cfg.rg18?.executer ?? []),
    ...(cfg.rg18?.victim ?? []),
    ...(cfg.explicit?.executer ?? []),
    ...(cfg.explicit?.victim ?? []),
  ];
}

/** Lists all human-readable places where a video asset is currently used. */
export function getVideoAssetUsages(
  asset: Pick<AssetItem, 'id' | 'fileUrl'>,
  scenes: Scene[] = [],
  characters: Character[] = [],
  enemies: EnemyTemplate[] = [],
  dungeons: DungeonProject[] = []
): string[] {
  const refs = new Set([asset.id, asset.fileUrl].filter(Boolean) as string[]);
  const usages: string[] = [];

  for (const s of scenes) {
    if (s.introVideoSrc && refs.has(s.introVideoSrc)) {
      usages.push(`Szene-Intro: ${s.name || s.locationName || 'Unbenannt'}`);
    }
  }
  for (const d of dungeons) {
    for (const z of d.placedZones ?? []) {
      const hasZoneVideo =
        z.kind === 'event' &&
        ((z.videoSrc && refs.has(z.videoSrc)) ||
          (z.trapConfig?.trapVideos ?? []).some(r => refs.has(r)));
      if (hasZoneVideo) {
        usages.push(`Dungeon-Event: ${d.name || 'Dungeon'}`);
        break;
      }
    }
  }
  for (const c of characters) {
    if (collectBattleVideoRefs(c.battleVideos).some(r => refs.has(r))) {
      usages.push(`Charakter: ${c.name}`);
    }
  }
  for (const e of enemies) {
    if (collectBattleVideoRefs(e.battleVideos).some(r => refs.has(r))) {
      usages.push(`Gegner: ${e.name}`);
    }
  }
  return usages;
}

export type BattleFinisherKind = 'finish' | 'execute';

/**
 * Returns all currently playable video refs present in BOTH:
 * - executer's `executer` list AND
 * - victim's `victim` list
 * for the requested finisher category (`finish` -> `explicit`, `execute` -> `rg18`),
 * respecting the active RG 18 / Explicit content toggles.
 */
export function matchBattleFinisherVideos(
  executerVideos: BattleVideoConfig | undefined,
  victimVideos: BattleVideoConfig | undefined,
  kind: BattleFinisherKind,
  assets: ReadonlyArray<AssetItem> = [],
  settings: ContentSettings = getContentSettings()
): string[] {
  const category: 'rg18' | 'explicit' = kind === 'finish' ? 'explicit' : 'rg18';
  if (!isVideoRatingAllowed(category, settings)) return [];

  const execList = executerVideos?.[category]?.executer ?? [];
  const victimList = victimVideos?.[category]?.victim ?? [];
  if (execList.length === 0 || victimList.length === 0) return [];

  const victimSet = new Set(victimList);
  const matched: string[] = [];
  const seen = new Set<string>();

  for (const ref of execList) {
    if (!ref || seen.has(ref) || !victimSet.has(ref)) continue;
    const rating = getVideoAssetRating(ref, assets);
    if (!isVideoRatingAllowed(rating, settings)) continue;
    seen.add(ref);
    matched.push(ref);
  }
  return matched;
}

export function pickRandomBattleFinisherVideo(
  executerVideos: BattleVideoConfig | undefined,
  victimVideos: BattleVideoConfig | undefined,
  kind: BattleFinisherKind,
  assets: ReadonlyArray<AssetItem> = [],
  settings: ContentSettings = getContentSettings(),
  randomFn: () => number = Math.random
): string | null {
  const pool = matchBattleFinisherVideos(executerVideos, victimVideos, kind, assets, settings);
  if (pool.length === 0) return null;
  const idx = Math.min(pool.length - 1, Math.floor(Math.max(0, randomFn()) * pool.length));
  return pool[idx];
}

/**
 * Checks whether an asset is currently assigned to / used by any scene, map, character, enemy or dungeon.
 * Returns the assignment metadata if used, or undefined if unassigned.
 */
export function getEffectiveAssignment(
  asset: AssetItem,
  scenes: Scene[] = [],
  maps: WorldMap[] = [],
  _legacyBattles: unknown[] = [],
  characters: Character[] = [],
  dungeons: DungeonProject[] = [],
  enemies: EnemyTemplate[] = []
): AssetItem['assignedTo'] | undefined {
  const fileUrl = asset.fileUrl;
  const id = asset.id;

  // 0. Check direct usage for Video assets
  if (isVideoAsset(asset)) {
    const matchedScene = scenes.find(s => s.introVideoSrc && (s.introVideoSrc === fileUrl || s.introVideoSrc === id));
    if (matchedScene) {
      return {
        type: 'scene_intro_video',
        targetId: matchedScene.id,
        targetName: matchedScene.name || matchedScene.locationName || 'Unbenannte Szene',
      };
    }
    const matchedDungeon = dungeons.find(d =>
      (d.placedZones ?? []).some(
        z =>
          z.kind === 'event' &&
          ((z.videoSrc && (z.videoSrc === fileUrl || z.videoSrc === id)) ||
            (z.trapConfig?.trapVideos ?? []).some(r => r === fileUrl || r === id))
      )
    );
    if (matchedDungeon) {
      return {
        type: 'dungeon_event_video',
        targetId: matchedDungeon.id,
        targetName: matchedDungeon.name || 'Dungeon',
      };
    }
    const matchedChar = characters.find(c =>
      collectBattleVideoRefs(c.battleVideos).some(r => r === fileUrl || r === id)
    );
    if (matchedChar) {
      return {
        type: 'character_battle_video',
        targetId: matchedChar.id,
        targetName: matchedChar.name || 'Charakter',
      };
    }
    const matchedEnemy = enemies.find(e =>
      collectBattleVideoRefs(e.battleVideos).some(r => r === fileUrl || r === id)
    );
    if (matchedEnemy) {
      return {
        type: 'enemy_battle_video',
        targetId: matchedEnemy.id,
        targetName: matchedEnemy.name || 'Gegner',
      };
    }
    return undefined;
  }

  // 0a. Check direct usage for Audio / Music assets (Scenes, Maps, Dungeons & Battles)
  if (isAudioAsset(asset)) {
    const matchedScene = scenes.find(s => s.bgmUrl && (s.bgmUrl === fileUrl || s.bgmUrl === id));
    if (matchedScene) {
      return {
        type: 'scene_bgm',
        targetId: matchedScene.id,
        targetName: matchedScene.name || matchedScene.locationName || 'Unbenannte Szene',
      };
    }
    const matchedMap = maps.find(m => m.bgmUrl && (m.bgmUrl === fileUrl || m.bgmUrl === id));
    if (matchedMap) {
      return {
        type: 'map_bgm',
        targetId: matchedMap.id,
        targetName: matchedMap.name || 'Unbenannte Karte',
      };
    }
    const matchedDungeonBgm = dungeons.find(d => d.bgmUrl && (d.bgmUrl === fileUrl || d.bgmUrl === id));
    if (matchedDungeonBgm) {
      return {
        type: 'dungeon_bgm',
        targetId: matchedDungeonBgm.id,
        targetName: matchedDungeonBgm.name || 'Dungeon',
      };
    }
    const matchedDungeonBattleBgm = dungeons.find(
      d => d.battleBgmUrl && (d.battleBgmUrl === fileUrl || d.battleBgmUrl === id)
    );
    if (matchedDungeonBattleBgm) {
      return {
        type: 'dungeon_battle_bgm',
        targetId: matchedDungeonBattleBgm.id,
        targetName: matchedDungeonBattleBgm.name || 'Dungeon',
      };
    }
    return undefined;
  }

  // 0b. Check direct usage in 3D Dungeons
  if (dungeons.length > 0 && (asset.category === 'dungeon_3d' || asset.assetType === 'model')) {
    const matchedDungeon = dungeons.find(d =>
      d.baseFloor?.assetId === fileUrl ||
      d.baseWall?.assetId === fileUrl ||
      d.baseDoor?.assetId === fileUrl ||
      (d.chunkLibrary || []).some(c => c.assetId === fileUrl || c.id === id) ||
      (d.npcLibrary || []).some(n => n.assetId === fileUrl || n.id === id) ||
      (d.placedChunks || []).some(p => p.libraryId === id || p.libraryId === fileUrl || p.libraryId === `asset_${id}`) ||
      (d.placedProps || []).some(p => p.libraryId === id || p.libraryId === fileUrl || p.libraryId === `asset_${id}`) ||
      (d.placedNpcs || []).some(p => p.libraryId === id || p.libraryId === fileUrl || p.libraryId === `asset_${id}` || p.libraryId === `npc_asset_${id}`)
    );
    if (matchedDungeon) {
      return {
        type: 'dungeon_chunk',
        targetId: matchedDungeon.id,
        targetName: matchedDungeon.name || 'Dungeon'
      };
    }
  }

  // 1. Check direct usage in Scenes
  if (scenes.length > 0) {
    const matchedScene = scenes.find(
      s => s.backgroundSrc && (s.backgroundSrc === fileUrl || s.backgroundSrc === id)
    );
    if (matchedScene) {
      return {
        type: 'scene_bg',
        targetId: matchedScene.id,
        targetName: matchedScene.name || matchedScene.locationName || 'Unbenannte Szene'
      };
    }
  }

  // 2. Check direct usage in Maps
  if (maps.length > 0) {
    const matchedMap = maps.find(
      m => m.backgroundSrc && (m.backgroundSrc === fileUrl || m.backgroundSrc === id)
    );
    if (matchedMap) {
      return {
        type: 'map_bg',
        targetId: matchedMap.id,
        targetName: matchedMap.name || 'Unbenannte Karte'
      };
    }
  }

  // 4. Check direct usage in Characters
  if (characters.length > 0) {
    const matchedChar = characters.find(
      c =>
        (c.imageSrc && (c.imageSrc === fileUrl || c.imageSrc === id)) ||
        (c.mapSpriteSrc && (c.mapSpriteSrc === fileUrl || c.mapSpriteSrc === id))
    );
    if (matchedChar) {
      return {
        type: 'character_idle',
        targetId: matchedChar.id,
        targetName: matchedChar.name || 'Unbenannter Charakter'
      };
    }
  }

  // 5. If asset.assignedTo is set, check if the target entity still exists
  if (asset.assignedTo) {
    const { type, targetId } = asset.assignedTo;
    let targetExists = false;

    if (type === 'scene_bg' || (type as any) === 'scene') {
      targetExists = scenes.some(s => s.id === targetId);
    } else if (type === 'map_bg' || (type as any) === 'map') {
      targetExists = maps.some(m => m.id === targetId);
    } else if (type === 'dungeon_chunk') {
      targetExists = dungeons.some(d => d.id === targetId);
    } else if (
      type === 'character_idle' ||
      type === 'character_map' ||
      (type as any) === 'character'
    ) {
      targetExists = characters.some(c => c.id === targetId);
    }

    if (targetExists) {
      return asset.assignedTo;
    }
  }

  // No active assignment found
  return undefined;
}
