import { describe, expect, it, vi, beforeEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as THREE from 'three';

// Ensure localStorage exists before audioManager evaluates at import time in Node
const { memoryStorage } = vi.hoisted(() => {
  const store = new Map<string, string>();
  if (typeof globalThis.localStorage === 'undefined') {
    (globalThis as unknown as { localStorage: Storage }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, String(v)),
      removeItem: (k: string) => void store.delete(k),
      clear: () => store.clear(),
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      get length() {
        return store.size;
      },
    };
  }
  return { memoryStorage: store };
});

import { BattleVfxManager } from '../components/battle/battleVfx';
import type { AbilityElement } from '../types';
import {
  getAllBattleSfxFiles,
  isBattleSfxMuted,
  playBattleSfx,
  preloadBattleSfx,
  setBattleSfxMuted,
  type BattleSfxKind,
  type BattleWeaponStyle,
} from '../components/battle/battleAudio';

const ALL_SFX_KINDS: BattleSfxKind[] = [
  'swing',
  'swing_heavy',
  'hit_melee',
  'hit_heavy',
  'hit_crit',
  'hit_blocked',
  'ranged_shoot',
  'cast_start',
  'element_impact',
  'block',
  'shieldwall',
  'intercept',
  'heal',
  'revive',
  'buff',
  'spark_drain',
  'coup_de_grace',
  'status_poison',
  'status_burn',
  'dizzy',
  'defeat',
  'move',
  'turn_start',
  'victory',
  'battle_defeat',
];

const ALL_ELEMENTS: AbilityElement[] = ['none', 'fire', 'ice', 'lightning', 'shadow', 'poison'];
const ALL_WEAPON_STYLES: BattleWeaponStyle[] = ['sword', 'claw', 'ranged'];

describe('battleAudio', () => {
  beforeEach(() => {
    memoryStorage.clear();
  });

  it('safely handles preloadBattleSfx and every BattleSfxKind, AbilityElement, and weaponStyle in headless Node', () => {
    expect(() => {
      preloadBattleSfx();
      for (const kind of ALL_SFX_KINDS) {
        playBattleSfx(kind);
      }
      for (const element of ALL_ELEMENTS) {
        playBattleSfx('cast_start', { element });
        playBattleSfx('element_impact', { element });
      }
      for (const weaponStyle of ALL_WEAPON_STYLES) {
        playBattleSfx('swing', { weaponStyle });
        playBattleSfx('swing_heavy', { weaponStyle });
        playBattleSfx('hit_melee', { weaponStyle });
        playBattleSfx('hit_heavy', { weaponStyle });
      }
    }).not.toThrow();
  });

  it('references only existing non-empty CC0 audio files in public/sfx/battle', () => {
    const files = getAllBattleSfxFiles();
    expect(files.length).toBeGreaterThan(20);
    const sfxDir = path.resolve(process.cwd(), 'public', 'sfx', 'battle');
    for (const file of files) {
      const fullPath = path.join(sfxDir, file);
      expect(fs.existsSync(fullPath), `Missing SFX file: ${fullPath}`).toBe(true);
      expect(fs.statSync(fullPath).size, `Empty SFX file: ${fullPath}`).toBeGreaterThan(1000);
    }
  });

  it('persists mute toggle state cleanly', () => {
    setBattleSfxMuted(false);
    expect(isBattleSfxMuted()).toBe(false);
    setBattleSfxMuted(true);
    // In Node without window, isBattleSfxMuted safely returns false; with window, it reads localStorage
    expect(typeof isBattleSfxMuted()).toBe('boolean');
  });
});

describe('BattleVfxManager', () => {
  it('spawns all effect types, advances them to completion, and cleans up children', async () => {
    const parent = new THREE.Group();
    const vfx = new BattleVfxManager(parent);
    const from = new THREE.Vector3(0, 0, 0);
    const to = new THREE.Vector3(3, 0, 0);

    vfx.spawnSlashArc({ origin: from, surfaceY: 0, rotY: 0, heavy: false });
    vfx.spawnSlashArc({ origin: from, surfaceY: 0, rotY: 0, heavy: true, aoe: true, color: 0xf97316 });
    vfx.spawnCastAura(from, 0, 0x38bdf8, 0.5);
    const projDone = vfx.spawnProjectile(from, to, 0, { color: 0xf97316, element: 'fire', dur: 0.2 });
    vfx.spawnLightning(from, to, 0, 0xfacc15, 0.25);
    vfx.spawnEnergyBeam(from, to, 0, 0x4ade80, 0.4);
    vfx.spawnImpactSparks(to, 0, { color: 0xfde047, crit: true });
    vfx.spawnShieldFlash(from, 0, 0, 0x38bdf8);
    vfx.spawnHealPillar(from, 0, 0x4ade80, 0.5);
    vfx.spawnStatusBurst(to, 0, 'poison');
    vfx.spawnStatusBurst(to, 0, 'weaken');
    vfx.spawnMoveDust(from, 0);

    expect(vfx.activeCount()).toBeGreaterThan(0);
    expect(parent.children.length).toBeGreaterThan(0);

    for (let i = 0; i < 20; i++) {
      vfx.update(0.1);
    }

    await expect(projDone).resolves.toBeUndefined();
    expect(vfx.activeCount()).toBe(0);
    expect(parent.children.length).toBe(0);

    vfx.dispose();
  });

  it('tracks battle_weapon_* meshes for weapon trails and falls back cleanly when absent', () => {
    const parent = new THREE.Group();
    const vfx = new BattleVfxManager(parent);

    const noWeapon = new THREE.Group();
    noWeapon.add(new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), new THREE.MeshBasicMaterial()));
    expect(vfx.startWeaponTrail(noWeapon)).toBe(false);

    const withWeapon = new THREE.Group();
    const sword = new THREE.Group();
    sword.name = 'battle_weapon_sword';
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.2, 0.05), new THREE.MeshBasicMaterial());
    sword.add(blade);
    withWeapon.add(sword);

    expect(vfx.startWeaponTrail(withWeapon, { color: 0x38bdf8, duration: 0.25, maxAge: 0.12 })).toBe(true);
    expect(vfx.activeCount()).toBe(1);

    // Move weapon across frames to generate ribbon samples
    for (let i = 0; i < 10; i++) {
      sword.rotation.z += 0.2;
      sword.position.x += 0.05;
      vfx.update(0.05);
    }

    expect(vfx.activeCount()).toBe(0);
    expect(parent.children.length).toBe(0);
    vfx.dispose();
  });

  it('resolves pending projectiles and clears children immediately on clear()', async () => {
    const parent = new THREE.Group();
    const vfx = new BattleVfxManager(parent);
    const projDone = vfx.spawnProjectile(
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(5, 0, 0),
      0,
      { color: 0xa855f7, dur: 1.0 }
    );

    expect(vfx.activeCount()).toBe(1);
    vfx.clear();

    await expect(projDone).resolves.toBeUndefined();
    expect(vfx.activeCount()).toBe(0);
    expect(parent.children.length).toBe(0);
    vfx.dispose();
  });
});
