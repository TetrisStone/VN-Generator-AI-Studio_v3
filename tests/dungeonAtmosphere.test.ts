import { describe, it, expect } from 'vitest';
import {
  ATMOSPHERE_PRESETS,
  ATMOSPHERE_PRESET_LIST,
  DEFAULT_ATMOSPHERE_PRESET,
  computeOrthoFogRange,
  computeSunOffset,
  createAtmosphereFromPreset,
  mergeStoredSections,
  resolveAtmosphere,
} from '../utils/dungeonAtmosphere';

describe('dungeonAtmosphere', () => {
  it('resolves missing or unknown presets safely to sunny_village defaults', () => {
    const fallback = resolveAtmosphere(undefined);
    expect(fallback.preset).toBe(DEFAULT_ATMOSPHERE_PRESET);
    expect(fallback.shadowsEnabled).toBe(true);
    expect(fallback.exposure).toBe(ATMOSPHERE_PRESETS.sunny_village.defaults.exposure);

    const corrupt = resolveAtmosphere({ preset: 'does_not_exist' as any });
    expect(corrupt.preset).toBe(DEFAULT_ATMOSPHERE_PRESET);
  });

  it('clamps out-of-range slider overrides and rejects invalid hex colors', () => {
    const resolved = resolveAtmosphere({
      preset: 'golden_hour',
      exposure: 99,
      sunAzimuth: -30,
      sunElevation: 5,
      envIntensity: -2,
      fogStrength: 3.5,
      customBgColor: 'not-a-hex',
    });

    expect(resolved.preset).toBe('golden_hour');
    expect(resolved.exposure).toBe(2.0);
    expect(resolved.sunAzimuth).toBe(330);
    expect(resolved.sunElevation).toBe(12);
    expect(resolved.envIntensity).toBe(0);
    expect(resolved.fogStrength).toBe(1);
    expect(resolved.customBgColor).toBeUndefined();

    const validHex = resolveAtmosphere({
      preset: 'studio_classic',
      customBgColor: '#1a2b3c',
    });
    expect(validHex.customBgColor).toBe('#1a2b3c');
  });

  it('provides consistent preset definitions with torchlight enabled for dark moods', () => {
    expect(ATMOSPHERE_PRESET_LIST.length).toBe(6);
    expect(createAtmosphereFromPreset('torch_dungeon').playerTorch).toBe(true);
    expect(createAtmosphereFromPreset('moonlit_night').playerTorch).toBe(true);
    expect(createAtmosphereFromPreset('sunny_village').playerTorch).toBe(false);
  });

  it('computes sun offset vector preserving distance and positive elevation', () => {
    const offset = computeSunOffset(58, 48, 42);
    const len = Math.hypot(offset.x, offset.y, offset.z);
    expect(len).toBeCloseTo(42, 4);
    expect(offset.y).toBeGreaterThan(20);
    expect(offset.x).toBeGreaterThan(0);
    expect(offset.z).toBeGreaterThan(0);
  });

  it('calibrates orthographic fog range cleanly and disables fog at zero', () => {
    expect(computeOrthoFogRange(0)).toBeNull();
    const light = computeOrthoFogRange(0.2);
    const heavy = computeOrthoFogRange(0.9);
    expect(light).not.toBeNull();
    expect(heavy).not.toBeNull();
    expect(light!.far).toBeGreaterThan(light!.near);
    expect(heavy!.near).toBeLessThan(light!.near);
    expect(heavy!.far).toBeLessThan(light!.far);
  });

  it('preserves root section atmosphere and custom sections in mergeStoredSections', () => {
    expect(mergeStoredSections(null)).toEqual([{ id: 'root', name: 'Abschnitt 1' }]);

    const merged = mergeStoredSections([
      {
        id: 'sec_tavern',
        name: 'Taverne Innen',
        atmosphere: { preset: 'torch_dungeon', playerTorch: true, exposure: 1.05 },
      },
      {
        id: 'root',
        name: 'Sonnendorf',
        atmosphere: { preset: 'golden_hour', sunAzimuth: 42 },
      },
    ]);

    expect(merged).toHaveLength(2);
    expect(merged[0].id).toBe('root');
    expect(merged[0].name).toBe('Sonnendorf');
    expect(merged[0].atmosphere?.preset).toBe('golden_hour');
    expect(merged[0].atmosphere?.sunAzimuth).toBe(42);
    expect(merged[1].id).toBe('sec_tavern');
    expect(merged[1].atmosphere?.preset).toBe('torch_dungeon');
  });
});
