import { describe, it, expect } from 'vitest';
import {
  ATMOSPHERE_PRESETS,
  ATMOSPHERE_PRESET_LIST,
  DEFAULT_ATMOSPHERE_PRESET,
  computeOrthoFogRange,
  computeSunOffset,
  createAtmosphereFromPreset,
  mergeStoredSections,
  patchAtmosphereValues,
  resetAtmospherePreset,
  resolveAtmosphere,
  switchAtmospherePreset,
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

  it('allows exposure down to 0.40/0.50 and clamps out-of-range overrides cleanly', () => {
    expect(resolveAtmosphere({ preset: 'sunny_village', exposure: 0.5 }).exposure).toBe(0.5);
    expect(resolveAtmosphere({ preset: 'sunny_village', exposure: 0.4 }).exposure).toBe(0.4);
    expect(resolveAtmosphere({ preset: 'sunny_village', exposure: 0.1 }).exposure).toBe(0.35);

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

  it('remembers customized values per preset when switching away and back, and resets only the active preset', () => {
    // User tweaks Sunny Village (e.g. exposure 50%, fog 0%, azimuth 90°)
    const tweakedSunny = patchAtmosphereValues(undefined, {
      exposure: 0.5,
      fogStrength: 0,
      sunAzimuth: 90,
    });
    expect(tweakedSunny.preset).toBe('sunny_village');
    expect(tweakedSunny.exposure).toBe(0.5);

    // User switches to Golden Hour to preview it and tweaks its elevation
    const onGolden = switchAtmospherePreset(tweakedSunny, 'golden_hour');
    expect(onGolden.preset).toBe('golden_hour');
    expect(onGolden.exposure).toBe(ATMOSPHERE_PRESETS.golden_hour.defaults.exposure);
    const tweakedGolden = patchAtmosphereValues(onGolden, { sunElevation: 32 });

    // Switching back to Sunny Village restores the user's tweaked Sunny Village values
    const backToSunny = switchAtmospherePreset(tweakedGolden, 'sunny_village');
    expect(backToSunny.preset).toBe('sunny_village');
    expect(backToSunny.exposure).toBe(0.5);
    expect(backToSunny.fogStrength).toBe(0);
    expect(backToSunny.sunAzimuth).toBe(90);

    // Resetting Sunny Village resets ONLY Sunny Village, keeping Golden Hour's custom elevation
    const resetSunny = resetAtmospherePreset(backToSunny);
    expect(resetSunny.exposure).toBe(ATMOSPHERE_PRESETS.sunny_village.defaults.exposure);
    const backToGolden = switchAtmospherePreset(resetSunny, 'golden_hour');
    expect(backToGolden.sunElevation).toBe(32);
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

  it('preserves root section atmosphere, presetOverrides, and custom sections in mergeStoredSections', () => {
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
        atmosphere: {
          preset: 'golden_hour',
          sunAzimuth: 42,
          presetOverrides: { sunny_village: { exposure: 0.5 } },
        },
      },
    ]);

    expect(merged).toHaveLength(2);
    expect(merged[0].id).toBe('root');
    expect(merged[0].name).toBe('Sonnendorf');
    expect(merged[0].atmosphere?.preset).toBe('golden_hour');
    expect(merged[0].atmosphere?.sunAzimuth).toBe(42);
    expect(merged[0].atmosphere?.presetOverrides?.sunny_village?.exposure).toBe(0.5);
    expect(merged[1].id).toBe('sec_tavern');
    expect(merged[1].atmosphere?.preset).toBe('torch_dungeon');
  });
});
