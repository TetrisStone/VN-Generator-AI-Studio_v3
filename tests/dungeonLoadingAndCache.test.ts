import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { AssetItem } from '../types';
import { createGlbParseCache, type ParsedGlb } from '../utils/gltfLoader';
import { isLoadingScreenAsset, pickRandomLoadingScreen } from '../utils/assetUtils';

describe('Dungeon GLB Parse Cache & Random Loading Screens', () => {
  it('deduplicates concurrent and repeated GLB parses across many placed instances', async () => {
    let parseCount = 0;
    const perRefCount = new Map<string, number>();

    const cache = createGlbParseCache(async (ref): Promise<ParsedGlb | null> => {
      parseCount++;
      perRefCount.set(ref, (perRefCount.get(ref) ?? 0) + 1);
      await new Promise((r) => setTimeout(r, 5));
      const scene = new THREE.Group();
      scene.name = ref;
      return { scene, animations: [] };
    });

    // Simulate a village with 40 floor tiles, 25 walls, and 15 trees from only 3 unique GLBs
    const refs: string[] = [
      ...Array(40).fill('glb_floor'),
      ...Array(25).fill('glb_wall'),
      ...Array(15).fill('glb_tree'),
    ];
    const progressLog: Array<[number, number]> = [];

    await cache.preloadMany(refs, {
      concurrency: 2,
      onProgress: (done, total) => progressLog.push([done, total]),
    });

    expect(parseCount).toBe(3);
    expect(perRefCount.get('glb_floor')).toBe(1);
    expect(perRefCount.get('glb_wall')).toBe(1);
    expect(perRefCount.get('glb_tree')).toBe(1);
    expect(progressLog[0]).toEqual([0, 3]);
    expect(progressLog[progressLog.length - 1]).toEqual([3, 3]);

    // Subsequent concurrent .get() calls return cached promises without re-parsing
    const [a, b, c] = await Promise.all([
      cache.get('glb_floor'),
      cache.get('glb_floor'),
      cache.get('glb_tree'),
    ]);
    expect(parseCount).toBe(3);
    expect(a?.scene.name).toBe('glb_floor');
    expect(b).toBe(a);
    expect(c?.scene.name).toBe('glb_tree');
  });

  it('picks random loading_screen assets cleanly and avoids repeating the previous image when multiple exist', () => {
    const assets: AssetItem[] = [
      { id: 'bg1', name: 'Forest BG', category: 'scene_bg', fileUrl: 'bg1', assetType: 'image', createdAt: 1 },
      { id: 'ls1', name: 'Load 1', category: 'loading_screen', fileUrl: 'ls1', assetType: 'image', createdAt: 2 },
      { id: 'ls2', name: 'Load 2', category: 'loading_screen', fileUrl: 'ls2', assetType: 'image', createdAt: 3 },
      { id: 'lsEmpty', name: 'Empty', category: 'loading_screen', fileUrl: '', assetType: 'image', createdAt: 4 },
    ];

    expect(isLoadingScreenAsset(assets[0])).toBe(false);
    expect(isLoadingScreenAsset(assets[1])).toBe(true);

    // No loading screens -> null
    expect(pickRandomLoadingScreen([assets[0]])).toBeNull();

    // Single loading screen -> always returns that one
    expect(pickRandomLoadingScreen([assets[0], assets[1]])?.id).toBe('ls1');

    // Two loading screens with excludeId='ls1' -> picks 'ls2' even if rng returns 0
    expect(pickRandomLoadingScreen(assets, () => 0, 'ls1')?.id).toBe('ls2');
    expect(pickRandomLoadingScreen(assets, () => 0.99, 'ls2')?.id).toBe('ls1');
  });
});
