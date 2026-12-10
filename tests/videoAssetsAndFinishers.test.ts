import { describe, it, expect } from 'vitest';
import type { AssetItem, BattleVideoConfig, Character, DungeonProject, EnemyTemplate, Scene } from '../types';
import { isVideoAssetPlayable, isVideoRatingAllowed } from '../utils/contentSettings';
import {
  getEffectiveAssignment,
  getVideoAssetUsages,
  matchBattleFinisherVideos,
  pickRandomBattleFinisherVideo,
  resolveVideoAssetName,
} from '../utils/assetUtils';

describe('Video content toggles (RG 18 & Explicit) and battle finisher matching', () => {
  const normalVid: AssetItem = {
    id: 'vid_intro',
    name: 'Castle_Intro',
    category: 'video',
    fileUrl: 'vid_intro',
    assetType: 'video',
    videoMeta: { rating: 'normal' },
    createdAt: 1,
  };
  const rg18Vid1: AssetItem = {
    id: 'vid_wulf_elara_exec_1',
    name: 'Wulf_Executes_Elara_01',
    category: 'video',
    fileUrl: 'vid_wulf_elara_exec_1',
    assetType: 'video',
    videoMeta: { rating: 'rg18' },
    createdAt: 2,
  };
  const rg18Vid2: AssetItem = {
    id: 'vid_wulf_elara_exec_2',
    name: 'Wulf_Executes_Elara_02',
    category: 'video',
    fileUrl: 'vid_wulf_elara_exec_2',
    assetType: 'video',
    videoMeta: { rating: 'rg18' },
    createdAt: 3,
  };
  const explicitVid: AssetItem = {
    id: 'vid_elara_finish_1',
    name: 'Elara_Finish_Wulf',
    category: 'video',
    fileUrl: 'vid_elara_finish_1',
    assetType: 'video',
    videoMeta: { rating: 'explicit' },
    createdAt: 4,
  };
  const assets = [normalVid, rg18Vid1, rg18Vid2, explicitVid];

  it('respects RG 18 and Explicit toggles independently while always allowing normal videos', () => {
    expect(isVideoRatingAllowed('normal', { rg18Enabled: false, explicitEnabled: false })).toBe(true);
    expect(isVideoAssetPlayable('vid_intro', assets, { rg18Enabled: false, explicitEnabled: false })).toBe(true);

    expect(isVideoAssetPlayable('vid_wulf_elara_exec_1', assets, { rg18Enabled: true, explicitEnabled: false })).toBe(true);
    expect(isVideoAssetPlayable('vid_wulf_elara_exec_1', assets, { rg18Enabled: false, explicitEnabled: true })).toBe(false);

    expect(isVideoAssetPlayable('vid_elara_finish_1', assets, { rg18Enabled: false, explicitEnabled: true })).toBe(true);
    expect(isVideoAssetPlayable('vid_elara_finish_1', assets, { rg18Enabled: true, explicitEnabled: false })).toBe(false);
  });

  it('matches only videos present in executer.executer AND victim.victim for the chosen category', () => {
    const elaraVideos: BattleVideoConfig = {
      rg18: {
        executer: ['vid_only_elara_exec'],
        victim: ['vid_wulf_elara_exec_1', 'vid_wulf_elara_exec_2'],
      },
      explicit: {
        executer: ['vid_elara_finish_1'],
      },
    };
    const lostWulfVideos: BattleVideoConfig = {
      rg18: {
        executer: ['vid_wulf_elara_exec_1', 'vid_wulf_elara_exec_2', 'vid_unmatched'],
      },
      explicit: {
        victim: ['vid_elara_finish_1'],
      },
    };

    const allOn = { rg18Enabled: true, explicitEnabled: true };

    // Lost Wulf executes Elara (RG 18) -> both shared videos match
    expect(matchBattleFinisherVideos(lostWulfVideos, elaraVideos, 'execute', assets, allOn)).toEqual([
      'vid_wulf_elara_exec_1',
      'vid_wulf_elara_exec_2',
    ]);
    // Random picker selects from matched pool
    expect(pickRandomBattleFinisherVideo(lostWulfVideos, elaraVideos, 'execute', assets, allOn, () => 0)).toBe(
      'vid_wulf_elara_exec_1'
    );
    expect(pickRandomBattleFinisherVideo(lostWulfVideos, elaraVideos, 'execute', assets, allOn, () => 0.99)).toBe(
      'vid_wulf_elara_exec_2'
    );

    // Reverse direction (Elara executes Lost Wulf): no match because Lost Wulf doesn't have it under victim
    expect(matchBattleFinisherVideos(elaraVideos, lostWulfVideos, 'execute', assets, allOn)).toEqual([]);

    // Elara finishes Lost Wulf (Explicit) -> matches when Explicit is ON, skipped when Explicit is OFF
    expect(matchBattleFinisherVideos(elaraVideos, lostWulfVideos, 'finish', assets, { rg18Enabled: false, explicitEnabled: true })).toEqual([
      'vid_elara_finish_1',
    ]);
    expect(matchBattleFinisherVideos(elaraVideos, lostWulfVideos, 'finish', assets, { rg18Enabled: true, explicitEnabled: false })).toEqual([]);
  });

  it('tracks video usages and resolves names across scenes, dungeon events, characters, and enemies', () => {
    const scenes = [{ id: 's1', name: 'Prolog', introVideoSrc: 'vid_intro' }] as Scene[];
    const dungeons = [
      { id: 'd1', name: 'Krypta', placedZones: [{ id: 'z1', kind: 'event', videoSrc: 'vid_intro' }] },
    ] as unknown as DungeonProject[];
    const chars = [
      { id: 'c1', name: 'Elara', battleVideos: { rg18: { victim: ['vid_wulf_elara_exec_1'] } } },
    ] as unknown as Character[];
    const enemies = [
      { id: 'e1', name: 'Lost Wulf Female', battleVideos: { rg18: { executer: ['vid_wulf_elara_exec_1'] } } },
    ] as unknown as EnemyTemplate[];

    expect(resolveVideoAssetName('vid_intro', assets)).toBe('Castle_Intro');
    expect(getVideoAssetUsages(normalVid, scenes, chars, enemies, dungeons)).toEqual([
      'Szene-Intro: Prolog',
      'Dungeon-Event: Krypta',
    ]);
    expect(getVideoAssetUsages(rg18Vid1, scenes, chars, enemies, dungeons)).toEqual([
      'Charakter: Elara',
      'Gegner: Lost Wulf Female',
    ]);
    expect(getEffectiveAssignment(rg18Vid1, scenes, [], [], chars, dungeons, enemies)?.type).toBe(
      'character_battle_video'
    );
  });
});
