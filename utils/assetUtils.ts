import { AssetItem, Scene, WorldMap, Character, DungeonProject, DungeonChunkType } from '../types';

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

/**
 * Checks whether an asset is currently assigned to / used by any scene, map, character or dungeon.
 * Returns the assignment metadata if used, or undefined if unassigned.
 */
export function getEffectiveAssignment(
  asset: AssetItem,
  scenes: Scene[] = [],
  maps: WorldMap[] = [],
  _legacyBattles: unknown[] = [],
  characters: Character[] = [],
  dungeons: DungeonProject[] = []
): AssetItem['assignedTo'] | undefined {
  const fileUrl = asset.fileUrl;
  const id = asset.id;

  // 0. Check direct usage in 3D Dungeons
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
