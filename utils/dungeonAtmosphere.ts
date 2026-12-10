import * as THREE from 'three';
import type {
  DungeonAtmospherePresetId,
  DungeonAtmosphereValues,
  DungeonLightKind,
  DungeonLightPlacement,
  DungeonParticleStyle,
  DungeonSection,
  DungeonSectionAtmosphere,
} from '../types';

export type ConcreteParticleStyle = Exclude<DungeonParticleStyle, 'auto'>;

export interface AtmospherePresetDefinition {
  id: DungeonAtmospherePresetId;
  label: string;
  shortLabel: string;
  description: string;
  /** CSS gradient used as swatch preview in the UI */
  swatchGradient: string;
  /** Three-stop vertical sky/backdrop gradient (top -> horizon -> lower) */
  skyColors: [string, string, string];
  /** Fog / distance haze tint */
  fogColor: string;
  /** Hemisphere light colors & intensity */
  hemiSkyColor: string;
  hemiGroundColor: string;
  hemiIntensity: number;
  /** Directional key (sun / moon) light */
  sunColor: string;
  sunIntensity: number;
  /** Opposing cool/ambient fill & rim directional light */
  fillColor: string;
  fillIntensity: number;
  /** Player torch / lantern color & base intensity when enabled */
  torchColor: string;
  torchIntensity: number;
  torchDistance: number;
  /** Signature atmospheric particle style when particleStyle === 'auto' */
  defaultParticleStyle: ConcreteParticleStyle;
  /** Default tunable values */
  defaults: {
    exposure: number;
    sunAzimuth: number;
    sunElevation: number;
    shadowsEnabled: boolean;
    envIntensity: number;
    fogStrength: number;
    playerTorch: boolean;
    particleStyle: DungeonParticleStyle;
    particleDensity: number;
    bloomStrength: number;
  };
}

export interface ResolvedDungeonAtmosphere {
  preset: DungeonAtmospherePresetId;
  definition: AtmospherePresetDefinition;
  exposure: number;
  sunAzimuth: number;
  sunElevation: number;
  shadowsEnabled: boolean;
  envIntensity: number;
  fogStrength: number;
  playerTorch: boolean;
  customBgColor?: string;
  particleStyle: DungeonParticleStyle;
  resolvedParticleStyle: ConcreteParticleStyle;
  particleDensity: number;
  bloomStrength: number;
}

export interface LightPresetDefinition {
  kind: DungeonLightKind;
  label: string;
  shortLabel: string;
  description: string;
  color: string;
  intensity: number;
  distance: number;
  heightY: number;
  flicker: number;
  showGlow: boolean;
  /** Whether the animation uses organic fire flicker vs smooth magical pulse */
  animationMode: 'fire' | 'pulse';
}

export const DEFAULT_ATMOSPHERE_PRESET: DungeonAtmospherePresetId = 'sunny_village';

/** Default distance of the isometric orthographic camera from camTarget: length((-24, 24*1.15, 24)) */
export const DEFAULT_ISO_CAM_DISTANCE = Math.hypot(24, 24 * 1.15, 24);

/** Maximum simultaneous dynamic PointLights from placed lights (keeps WebGL shader count safe) */
export const MAX_ACTIVE_PLACED_LIGHTS = 10;

export const PARTICLE_STYLE_OPTIONS: Array<{ id: DungeonParticleStyle; label: string }> = [
  { id: 'auto', label: 'Auto (Preset)' },
  { id: 'none', label: 'Aus' },
  { id: 'pollen', label: 'Sonnen-Pollen' },
  { id: 'fireflies', label: 'Glühwürmchen' },
  { id: 'embers', label: 'Glut & Asche' },
  { id: 'spores', label: 'Nebel-Sporen' },
];

export const LIGHT_PRESETS: Record<DungeonLightKind, LightPresetDefinition> = {
  lantern: {
    kind: 'lantern',
    label: 'Laterne (Warm)',
    shortLabel: 'Laterne',
    description: 'Gemütliches warmes Laternenlicht für Hauseingänge, Fenster und Dorfwege.',
    color: '#ffbe6b',
    intensity: 7.5,
    distance: 11,
    heightY: 2.1,
    flicker: 0.14,
    showGlow: true,
    animationMode: 'fire',
  },
  torch: {
    kind: 'torch',
    label: 'Fackel (Flackernd)',
    shortLabel: 'Fackel',
    description: 'Lebendiges orange-warmes Fackellicht für Mauern, Höhlen und Dungeons.',
    color: '#ff8a34',
    intensity: 10.5,
    distance: 13,
    heightY: 2.0,
    flicker: 0.42,
    showGlow: true,
    animationMode: 'fire',
  },
  campfire: {
    kind: 'campfire',
    label: 'Lagerfeuer',
    shortLabel: 'Feuer',
    description: 'Kräftiges Boden-Feuer mit großem Lichtradius und warmem Flackern.',
    color: '#ff6f22',
    intensity: 15.0,
    distance: 16,
    heightY: 0.85,
    flicker: 0.55,
    showGlow: true,
    animationMode: 'fire',
  },
  arcane: {
    kind: 'arcane',
    label: 'Magisches Licht (Cyan)',
    shortLabel: 'Arkan',
    description: 'Sanft pulsierendes blau-türkises Licht für Portale, Schreine & Magier.',
    color: '#38bdf8',
    intensity: 9.5,
    distance: 12,
    heightY: 1.8,
    flicker: 0.25,
    showGlow: true,
    animationMode: 'pulse',
  },
  crystal: {
    kind: 'crystal',
    label: 'Kristall-Leuchten (Violett)',
    shortLabel: 'Kristall',
    description: 'Mystisches violettes Schimmern für Ruinen, Wälder und geheime Orte.',
    color: '#c084fc',
    intensity: 9.0,
    distance: 12,
    heightY: 1.6,
    flicker: 0.28,
    showGlow: true,
    animationMode: 'pulse',
  },
};

export const LIGHT_PRESET_LIST: LightPresetDefinition[] = [
  LIGHT_PRESETS.lantern,
  LIGHT_PRESETS.torch,
  LIGHT_PRESETS.campfire,
  LIGHT_PRESETS.arcane,
  LIGHT_PRESETS.crystal,
];

export const ATMOSPHERE_PRESETS: Record<DungeonAtmospherePresetId, AtmospherePresetDefinition> = {
  sunny_village: {
    id: 'sunny_village',
    label: 'Sonniger Tag',
    shortLabel: 'Tag',
    description: 'Warmes Sonnenlicht, klarer Himmel und knackige Schatten — ideal für Dörfer & Außenbereiche.',
    swatchGradient: 'linear-gradient(135deg, #5da4e0 0%, #a9d6f5 52%, #ffe9b8 100%)',
    skyColors: ['#5a99d4', '#9ecbf0', '#d8ebf8'],
    fogColor: '#cbe3f5',
    hemiSkyColor: '#eaf5ff',
    hemiGroundColor: '#667a54',
    hemiIntensity: 1.0,
    sunColor: '#fff1d4',
    sunIntensity: 2.55,
    fillColor: '#9bcaff',
    fillIntensity: 0.7,
    torchColor: '#ffb156',
    torchIntensity: 4.5,
    torchDistance: 13,
    defaultParticleStyle: 'pollen',
    defaults: {
      exposure: 1.14,
      sunAzimuth: 58,
      sunElevation: 48,
      shadowsEnabled: true,
      envIntensity: 0.78,
      fogStrength: 0.2,
      playerTorch: false,
      particleStyle: 'auto',
      particleDensity: 0.45,
      bloomStrength: 0.16,
    },
  },
  golden_hour: {
    id: 'golden_hour',
    label: 'Goldene Stunde',
    shortLabel: 'Abend',
    description: 'Tiefstehende gold-orange Sonne, lange dramatische Schatten und warme Abendstimmung.',
    swatchGradient: 'linear-gradient(135deg, #3c4d85 0%, #c9775d 55%, #ffcb80 100%)',
    skyColors: ['#344475', '#bd6d58', '#f5c289'],
    fogColor: '#e2a376',
    hemiSkyColor: '#ffd4a3',
    hemiGroundColor: '#4c3c57',
    hemiIntensity: 0.85,
    sunColor: '#ffb361',
    sunIntensity: 2.85,
    fillColor: '#7f93e6',
    fillIntensity: 0.72,
    torchColor: '#ff9d42',
    torchIntensity: 6.5,
    torchDistance: 14,
    defaultParticleStyle: 'pollen',
    defaults: {
      exposure: 1.16,
      sunAzimuth: 40,
      sunElevation: 26,
      shadowsEnabled: true,
      envIntensity: 0.68,
      fogStrength: 0.32,
      playerTorch: false,
      particleStyle: 'auto',
      particleDensity: 0.6,
      bloomStrength: 0.28,
    },
  },
  moonlit_night: {
    id: 'moonlit_night',
    label: 'Mondnacht',
    shortLabel: 'Nacht',
    description: 'Kühles Mondlicht unter dunklem Sternenhimmel mit warmer Laterne am Helden.',
    swatchGradient: 'linear-gradient(135deg, #070d1e 0%, #14264a 60%, #7aa8eb 100%)',
    skyColors: ['#070c1a', '#101d38', '#1d3257'],
    fogColor: '#152542',
    hemiSkyColor: '#5c82bd',
    hemiGroundColor: '#161f33',
    hemiIntensity: 0.62,
    sunColor: '#a8ccff',
    sunIntensity: 1.45,
    fillColor: '#4568a8',
    fillIntensity: 0.5,
    torchColor: '#ffa94d',
    torchIntensity: 8.5,
    torchDistance: 15,
    defaultParticleStyle: 'fireflies',
    defaults: {
      exposure: 1.08,
      sunAzimuth: 64,
      sunElevation: 42,
      shadowsEnabled: true,
      envIntensity: 0.42,
      fogStrength: 0.35,
      playerTorch: true,
      particleStyle: 'auto',
      particleDensity: 0.65,
      bloomStrength: 0.38,
    },
  },
  torch_dungeon: {
    id: 'torch_dungeon',
    label: 'Fackel-Dungeon',
    shortLabel: 'Dungeon',
    description: 'Düstere Gewölbe-Atmosphäre mit flackerndem Fackelschein um den Spieler und dichtem Nebel.',
    swatchGradient: 'linear-gradient(135deg, #0b0b12 0%, #261b18 60%, #f59238 100%)',
    skyColors: ['#0a0b10', '#12131c', '#1c1a24'],
    fogColor: '#14141d',
    hemiSkyColor: '#6d7e99',
    hemiGroundColor: '#33251e',
    hemiIntensity: 0.6,
    sunColor: '#c9d7f0',
    sunIntensity: 0.95,
    fillColor: '#546b94',
    fillIntensity: 0.42,
    torchColor: '#ff9638',
    torchIntensity: 11.5,
    torchDistance: 16,
    defaultParticleStyle: 'embers',
    defaults: {
      exposure: 1.1,
      sunAzimuth: 55,
      sunElevation: 54,
      shadowsEnabled: true,
      envIntensity: 0.38,
      fogStrength: 0.45,
      playerTorch: true,
      particleStyle: 'auto',
      particleDensity: 0.6,
      bloomStrength: 0.4,
    },
  },
  misty_forest: {
    id: 'misty_forest',
    label: 'Nebelwald',
    shortLabel: 'Nebel',
    description: 'Mystischer grüner Dunst, gefiltertes Licht und weiche Wald-Reflexionen.',
    swatchGradient: 'linear-gradient(135deg, #1d383a 0%, #44706b 58%, #98bdb2 100%)',
    skyColors: ['#1e383b', '#3d6663', '#7ba399'],
    fogColor: '#6e948c',
    hemiSkyColor: '#c8e8dc',
    hemiGroundColor: '#314a37',
    hemiIntensity: 0.95,
    sunColor: '#e5f7de',
    sunIntensity: 1.95,
    fillColor: '#7ec9b8',
    fillIntensity: 0.65,
    torchColor: '#ffc266',
    torchIntensity: 6.0,
    torchDistance: 13,
    defaultParticleStyle: 'spores',
    defaults: {
      exposure: 1.12,
      sunAzimuth: 70,
      sunElevation: 50,
      shadowsEnabled: true,
      envIntensity: 0.68,
      fogStrength: 0.5,
      playerTorch: false,
      particleStyle: 'auto',
      particleDensity: 0.65,
      bloomStrength: 0.25,
    },
  },
  studio_classic: {
    id: 'studio_classic',
    label: 'Studio / Neutral',
    shortLabel: 'Neutral',
    description: 'Neutrales, klares Bearbeitungslicht mit weichen Schatten und dunklem Editor-Hintergrund.',
    swatchGradient: 'linear-gradient(135deg, #181a22 0%, #2b3142 58%, #8ea4c8 100%)',
    skyColors: ['#161820', '#1f232e', '#2a2f3d'],
    fogColor: '#232734',
    hemiSkyColor: '#fff6ea',
    hemiGroundColor: '#4e5d73',
    hemiIntensity: 1.0,
    sunColor: '#ffffff',
    sunIntensity: 2.15,
    fillColor: '#9bc4fc',
    fillIntensity: 0.68,
    torchColor: '#ffb156',
    torchIntensity: 5.0,
    torchDistance: 13,
    defaultParticleStyle: 'none',
    defaults: {
      exposure: 1.12,
      sunAzimuth: 55,
      sunElevation: 50,
      shadowsEnabled: true,
      envIntensity: 0.72,
      fogStrength: 0,
      playerTorch: false,
      particleStyle: 'auto',
      particleDensity: 0,
      bloomStrength: 0,
    },
  },
};

export const ATMOSPHERE_PRESET_LIST: AtmospherePresetDefinition[] = [
  ATMOSPHERE_PRESETS.sunny_village,
  ATMOSPHERE_PRESETS.golden_hour,
  ATMOSPHERE_PRESETS.moonlit_night,
  ATMOSPHERE_PRESETS.torch_dungeon,
  ATMOSPHERE_PRESETS.misty_forest,
  ATMOSPHERE_PRESETS.studio_classic,
];

const VALID_PARTICLE_STYLES: ReadonlySet<string> = new Set([
  'auto',
  'none',
  'pollen',
  'fireflies',
  'embers',
  'spores',
]);

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function isValidHexColor(hex: unknown): hex is string {
  return typeof hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(hex);
}

/** Resolve any partial/legacy section atmosphere into safe, concrete render parameters. */
export function resolveAtmosphere(
  raw?: DungeonSectionAtmosphere | null
): ResolvedDungeonAtmosphere {
  const presetId: DungeonAtmospherePresetId =
    raw?.preset && raw.preset in ATMOSPHERE_PRESETS
      ? raw.preset
      : DEFAULT_ATMOSPHERE_PRESET;
  const def = ATMOSPHERE_PRESETS[presetId];
  const d = def.defaults;

  const particleStyle: DungeonParticleStyle =
    typeof raw?.particleStyle === 'string' && VALID_PARTICLE_STYLES.has(raw.particleStyle)
      ? (raw.particleStyle as DungeonParticleStyle)
      : d.particleStyle;
  const resolvedParticleStyle: ConcreteParticleStyle =
    particleStyle === 'auto' ? def.defaultParticleStyle : particleStyle;

  const rawDensity =
    typeof raw?.particleDensity === 'number' && Number.isFinite(raw.particleDensity)
      ? clamp(raw.particleDensity, 0, 1)
      : particleStyle !== 'auto' && particleStyle !== 'none' && d.particleDensity === 0
        ? 0.55
        : d.particleDensity;

  return {
    preset: presetId,
    definition: def,
    exposure: typeof raw?.exposure === 'number' && Number.isFinite(raw.exposure)
      ? clamp(raw.exposure, 0.35, 2.0)
      : d.exposure,
    sunAzimuth: typeof raw?.sunAzimuth === 'number' && Number.isFinite(raw.sunAzimuth)
      ? ((raw.sunAzimuth % 360) + 360) % 360
      : d.sunAzimuth,
    sunElevation: typeof raw?.sunElevation === 'number' && Number.isFinite(raw.sunElevation)
      ? clamp(raw.sunElevation, 12, 82)
      : d.sunElevation,
    shadowsEnabled: typeof raw?.shadowsEnabled === 'boolean'
      ? raw.shadowsEnabled
      : d.shadowsEnabled,
    envIntensity: typeof raw?.envIntensity === 'number' && Number.isFinite(raw.envIntensity)
      ? clamp(raw.envIntensity, 0, 1.8)
      : d.envIntensity,
    fogStrength: typeof raw?.fogStrength === 'number' && Number.isFinite(raw.fogStrength)
      ? clamp(raw.fogStrength, 0, 1)
      : d.fogStrength,
    playerTorch: typeof raw?.playerTorch === 'boolean'
      ? raw.playerTorch
      : d.playerTorch,
    customBgColor: isValidHexColor(raw?.customBgColor) ? raw.customBgColor : undefined,
    particleStyle,
    resolvedParticleStyle,
    particleDensity: resolvedParticleStyle === 'none' ? 0 : rawDensity,
    bloomStrength: typeof raw?.bloomStrength === 'number' && Number.isFinite(raw.bloomStrength)
      ? clamp(raw.bloomStrength, 0, 1)
      : d.bloomStrength,
  };
}

function extractValues(resolved: ResolvedDungeonAtmosphere): DungeonAtmosphereValues {
  return {
    exposure: resolved.exposure,
    sunAzimuth: resolved.sunAzimuth,
    sunElevation: resolved.sunElevation,
    shadowsEnabled: resolved.shadowsEnabled,
    envIntensity: resolved.envIntensity,
    fogStrength: resolved.fogStrength,
    playerTorch: resolved.playerTorch,
    particleStyle: resolved.particleStyle,
    particleDensity: resolved.particleDensity,
    bloomStrength: resolved.bloomStrength,
    ...(resolved.customBgColor ? { customBgColor: resolved.customBgColor } : {}),
  };
}

/** Deep-clone a DungeonSectionAtmosphere object including saved presetOverrides. */
export function cloneAtmosphere(
  raw: DungeonSectionAtmosphere
): DungeonSectionAtmosphere {
  const clonedOverrides: Partial<Record<DungeonAtmospherePresetId, DungeonAtmosphereValues>> = {};
  if (raw.presetOverrides) {
    for (const [k, v] of Object.entries(raw.presetOverrides)) {
      if (v && k in ATMOSPHERE_PRESETS) {
        clonedOverrides[k as DungeonAtmospherePresetId] = { ...v };
      }
    }
  }
  return {
    ...raw,
    ...(Object.keys(clonedOverrides).length > 0 ? { presetOverrides: clonedOverrides } : {}),
  };
}

/** Build a clean DungeonSectionAtmosphere object initialized to a preset's defaults. */
export function createAtmosphereFromPreset(
  preset: DungeonAtmospherePresetId
): DungeonSectionAtmosphere {
  const d = ATMOSPHERE_PRESETS[preset].defaults;
  return {
    preset,
    exposure: d.exposure,
    sunAzimuth: d.sunAzimuth,
    sunElevation: d.sunElevation,
    shadowsEnabled: d.shadowsEnabled,
    envIntensity: d.envIntensity,
    fogStrength: d.fogStrength,
    playerTorch: d.playerTorch,
    particleStyle: d.particleStyle,
    particleDensity: d.particleDensity,
    bloomStrength: d.bloomStrength,
  };
}

/**
 * Apply slider/toggle edits to the active preset and remember them in presetOverrides
 * so switching away to another preset and back restores the user's edits.
 */
export function patchAtmosphereValues(
  current: DungeonSectionAtmosphere | null | undefined,
  updates: Partial<DungeonAtmosphereValues>
): DungeonSectionAtmosphere {
  const resolved = resolveAtmosphere(current);
  const nextValues: DungeonAtmosphereValues = {
    ...extractValues(resolved),
    ...updates,
  };
  // If user switches from 'none' (density 0) to a concrete particle style, restore a sensible default density
  if (
    updates.particleStyle &&
    updates.particleStyle !== 'none' &&
    updates.particleDensity === undefined &&
    (nextValues.particleDensity ?? 0) <= 0.01
  ) {
    nextValues.particleDensity = 0.55;
  }
  if (!nextValues.customBgColor) {
    delete nextValues.customBgColor;
  }
  const overrides: Partial<Record<DungeonAtmospherePresetId, DungeonAtmosphereValues>> = {
    ...(current?.presetOverrides || {}),
    [resolved.preset]: { ...nextValues },
  };
  return {
    preset: resolved.preset,
    ...nextValues,
    presetOverrides: overrides,
  };
}

/**
 * Switch to another preset while preserving the current preset's customized values
 * and restoring any previously customized values for the target preset.
 */
export function switchAtmospherePreset(
  current: DungeonSectionAtmosphere | null | undefined,
  nextPreset: DungeonAtmospherePresetId
): DungeonSectionAtmosphere {
  const resolvedCurrent = resolveAtmosphere(current);
  const overrides: Partial<Record<DungeonAtmospherePresetId, DungeonAtmosphereValues>> = {
    ...(current?.presetOverrides || {}),
    [resolvedCurrent.preset]: extractValues(resolvedCurrent),
  };

  const savedForNext = overrides[nextPreset];
  const baseForNext = createAtmosphereFromPreset(nextPreset);
  const mergedNext: DungeonAtmosphereValues = savedForNext
    ? { ...baseForNext, ...savedForNext }
    : baseForNext;
  if (!mergedNext.customBgColor) {
    delete mergedNext.customBgColor;
  }

  return {
    preset: nextPreset,
    exposure: mergedNext.exposure,
    sunAzimuth: mergedNext.sunAzimuth,
    sunElevation: mergedNext.sunElevation,
    shadowsEnabled: mergedNext.shadowsEnabled,
    envIntensity: mergedNext.envIntensity,
    fogStrength: mergedNext.fogStrength,
    playerTorch: mergedNext.playerTorch,
    particleStyle: mergedNext.particleStyle,
    particleDensity: mergedNext.particleDensity,
    bloomStrength: mergedNext.bloomStrength,
    ...(mergedNext.customBgColor ? { customBgColor: mergedNext.customBgColor } : {}),
    presetOverrides: overrides,
  };
}

/** Reset ONLY the currently active preset back to factory defaults (keeping other presets' overrides). */
export function resetAtmospherePreset(
  current: DungeonSectionAtmosphere | null | undefined
): DungeonSectionAtmosphere {
  const resolved = resolveAtmosphere(current);
  const base = createAtmosphereFromPreset(resolved.preset);
  const nextOverrides: Partial<Record<DungeonAtmospherePresetId, DungeonAtmosphereValues>> = {
    ...(current?.presetOverrides || {}),
  };
  delete nextOverrides[resolved.preset];
  return {
    ...base,
    ...(Object.keys(nextOverrides).length > 0 ? { presetOverrides: nextOverrides } : {}),
  };
}

/** Create a new placeable 3D light initialized from one of the 5 light presets. */
export function createLightPlacementFromKind(
  id: string,
  kind: DungeonLightKind,
  worldX: number,
  worldZ: number,
  sectionId: string,
  overrides?: Partial<Omit<DungeonLightPlacement, 'id' | 'worldX' | 'worldZ' | 'sectionId'>>
): DungeonLightPlacement {
  const p = LIGHT_PRESETS[kind] ?? LIGHT_PRESETS.lantern;
  return {
    id,
    kind: p.kind,
    sectionId,
    worldX: Math.round(worldX * 1000) / 1000,
    worldZ: Math.round(worldZ * 1000) / 1000,
    heightY: overrides?.heightY ?? p.heightY,
    color: overrides?.color ?? p.color,
    intensity: overrides?.intensity ?? p.intensity,
    distance: overrides?.distance ?? p.distance,
    flicker: overrides?.flicker ?? p.flicker,
    showGlow: overrides?.showGlow ?? p.showGlow,
    ...(overrides?.label ? { label: overrides.label } : {}),
  };
}

/**
 * Select up to `maxActive` placed lights in the active section closest to the camera target
 * so the scene stays well within WebGL dynamic PointLight limits even on large maps.
 */
export function selectNearestLightsForPool(
  lights: DungeonLightPlacement[],
  activeSectionId: string,
  targetX: number,
  targetZ: number,
  maxActive = MAX_ACTIVE_PLACED_LIGHTS
): DungeonLightPlacement[] {
  if (lights.length === 0 || maxActive <= 0) return [];
  const inSection = lights.filter((l) => (l.sectionId ?? 'root') === activeSectionId);
  if (inSection.length <= maxActive) return inSection;
  return [...inSection]
    .sort((a, b) => {
      const da = (a.worldX - targetX) ** 2 + (a.worldZ - targetZ) ** 2;
      const db = (b.worldX - targetX) ** 2 + (b.worldZ - targetZ) ** 2;
      return da - db;
    })
    .slice(0, maxActive);
}

/**
 * Compute organic animated light intensity for a placed light source.
 * Uses multi-harmonic fire flicker for torches/campfires/lanterns and smooth breathing pulse for arcane/crystal.
 */
export function evaluateLightFlicker(
  kind: DungeonLightKind,
  baseIntensity: number,
  flickerAmount: number,
  elapsed: number,
  phaseOffset: number
): number {
  const f = clamp(flickerAmount, 0, 1);
  if (f <= 0.001) return Math.max(0, baseIntensity);
  const mode = (LIGHT_PRESETS[kind] ?? LIGHT_PRESETS.lantern).animationMode;
  const t = elapsed + phaseOffset;
  if (mode === 'pulse') {
    const wave = Math.sin(t * 2.1) * 0.65 + Math.sin(t * 3.7) * 0.35;
    return Math.max(0.05, baseIntensity * (1 + wave * f * 0.28));
  }
  const flame =
    Math.sin(t * 6.8) * 0.45 +
    Math.sin(t * 13.3 + 1.1) * 0.35 +
    Math.sin(t * 21.7 + 2.4) * 0.2;
  return Math.max(0.05, baseIntensity * (1 + flame * f * 0.34));
}

/** Compute directional light position offset from spherical azimuth & elevation angles. */
export function computeSunOffset(
  azimuthDeg: number,
  elevationDeg: number,
  distance = 42
): { x: number; y: number; z: number } {
  const az = (azimuthDeg * Math.PI) / 180;
  const el = (clamp(elevationDeg, 12, 82) * Math.PI) / 180;
  const horiz = Math.cos(el) * distance;
  return {
    x: Math.cos(az) * horiz,
    y: Math.sin(el) * distance,
    z: Math.sin(az) * horiz,
  };
}

/**
 * Calibrate linear fog near/far around the orthographic isometric camera distance
 * so foreground & center tiles stay crystal clear while far horizon tiles soften naturally.
 */
export function computeOrthoFogRange(
  fogStrength: number,
  cameraDistance = DEFAULT_ISO_CAM_DISTANCE
): { near: number; far: number } | null {
  const s = clamp(fogStrength, 0, 1);
  if (s <= 0.005) return null;
  const near = cameraDistance + 16 - s * 24;
  const span = 60 - s * 36;
  return {
    near: Math.max(8, near),
    far: Math.max(16, near + span),
  };
}

/**
 * Normalize stored sections list so the root section ('root') is always first
 * while preserving its custom name and saved atmosphere settings.
 */
export function mergeStoredSections(
  storedSections?: DungeonSection[] | null
): DungeonSection[] {
  if (!Array.isArray(storedSections) || storedSections.length === 0) {
    return [{ id: 'root', name: 'Abschnitt 1' }];
  }
  const storedRoot = storedSections.find((s) => s && s.id === 'root');
  const rootSection: DungeonSection = {
    id: 'root',
    name: storedRoot?.name?.trim() || 'Abschnitt 1',
    ...(storedRoot?.atmosphere ? { atmosphere: cloneAtmosphere(storedRoot.atmosphere) } : {}),
  };
  const rest = storedSections
    .filter((s) => s && s.id && s.id !== 'root')
    .map((s) => ({
      id: s.id,
      name: s.name || s.id,
      ...(s.atmosphere ? { atmosphere: cloneAtmosphere(s.atmosphere) } : {}),
    }));
  return [rootSection, ...rest];
}

/** Create a smooth vertical sky gradient texture for the 3D viewport background. */
export function createSkyGradientTexture(
  skyColors: [string, string, string]
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, skyColors[0]);
  grad.addColorStop(0.55, skyColors[1]);
  grad.addColorStop(1, skyColors[2]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}
