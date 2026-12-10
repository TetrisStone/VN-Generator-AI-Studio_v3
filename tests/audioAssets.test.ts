import { describe, it, expect } from 'vitest';
import { AssetItem, DungeonProject, Scene, WorldMap } from '../types';
import {
  getAudioAssetUsages,
  getEffectiveAssignment,
  isAudioAsset,
  resolveAudioTrackName,
} from '../utils/assetUtils';

describe('Audio / Music Asset Library helpers', () => {
  const tavernTrack: AssetItem = {
    id: 'bgm_tavern',
    name: 'Tavern_Warm_Lute',
    category: 'audio',
    fileUrl: 'bgm_tavern',
    assetType: 'audio',
    fileSize: 2_400_000,
    createdAt: 1000,
  };

  const bossTrack: AssetItem = {
    id: 'bgm_boss',
    name: 'Boss_Showdown_Orchestral',
    category: 'audio',
    fileUrl: 'bgm_boss',
    assetType: 'audio',
    fileSize: 3_100_000,
    createdAt: 2000,
  };

  const assets: AssetItem[] = [tavernTrack, bossTrack];

  it('detects audio assets cleanly', () => {
    expect(isAudioAsset(tavernTrack)).toBe(true);
    expect(isAudioAsset({ category: 'scene_bg', assetType: 'image' })).toBe(false);
    expect(isAudioAsset({ category: 'scene_bg', assetType: 'audio' })).toBe(true);
  });

  it('resolves readable track titles from Asset Library or URL', () => {
    expect(resolveAudioTrackName('bgm_tavern', assets)).toBe('Tavern_Warm_Lute');
    expect(resolveAudioTrackName('bgm_boss', assets)).toBe('Boss_Showdown_Orchestral');
    expect(resolveAudioTrackName('/music/Forest_Night.mp3', assets)).toBe('Forest_Night');
    expect(resolveAudioTrackName('legacy_unknown_id', assets)).toBe('Unbenannter Track (nicht in Assets)');
    expect(resolveAudioTrackName(null, assets)).toBe('');
  });

  it('tracks audio usage across Scenes, Maps, Dungeons, and Dungeon Battles', () => {
    const scenes = [{ id: 's1', name: 'Gasthaus', bgmUrl: 'bgm_tavern' }] as Scene[];
    const maps = [{ id: 'm1', name: 'Königreich', bgmUrl: 'bgm_tavern' }] as WorldMap[];
    const dungeons = [
      { id: 'd1', name: 'Krypta', bgmUrl: 'bgm_tavern', battleBgmUrl: 'bgm_boss' },
    ] as DungeonProject[];

    expect(getAudioAssetUsages(tavernTrack, scenes, maps, dungeons)).toEqual([
      'Szene: Gasthaus',
      'Karte: Königreich',
      'Dungeon: Krypta',
    ]);
    expect(getAudioAssetUsages(bossTrack, scenes, maps, dungeons)).toEqual(['Kampf: Krypta']);

    expect(getEffectiveAssignment(tavernTrack, scenes, maps, [], [], dungeons)?.type).toBe('scene_bgm');
    expect(getEffectiveAssignment(bossTrack, scenes, maps, [], [], dungeons)?.type).toBe('dungeon_battle_bgm');
    expect(getEffectiveAssignment(bossTrack, [], [], [], [], [])).toBeUndefined();
  });
});
