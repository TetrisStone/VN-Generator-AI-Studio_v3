import * as THREE from 'three';
import type { DungeonLightPlacement } from '../types';
import {
  type ConcreteParticleStyle,
  type ResolvedDungeonAtmosphere,
} from './dungeonAtmosphere';

let cachedSoftGlowTexture: THREE.CanvasTexture | null = null;

/** Shared radial soft glow canvas texture for atmospheric particles and light halos. */
export function getSharedSoftGlowTexture(): THREE.CanvasTexture | null {
  if (cachedSoftGlowTexture) return cachedSoftGlowTexture;
  if (typeof document === 'undefined') return null;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.24, 'rgba(255, 255, 255, 0.85)');
  grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.25)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  cachedSoftGlowTexture = tex;
  return tex;
}

/** Deterministic phase hash from an ID string so nearby lights flicker independently. */
export function hashStringPhase(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) * 0.06283185;
}

/**
 * Build the 3D visual group for a placed light source (lantern, torch, campfire, arcane, crystal).
 * - Core orb + additive halo sprite (visible in play mode only when `showGlow` is true)
 * - In builder mode: subtle vertical drop-line to ground, ground ring & generous click hitbox
 */
export function buildLightVisualGroup(
  inst: Pick<DungeonLightPlacement, 'kind' | 'heightY' | 'color' | 'intensity' | 'showGlow'>,
  opts: { isPlayMode: boolean; isSelected?: boolean; isGhost?: boolean }
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'LightVisual';
  const y = Math.max(0.15, inst.heightY);
  const baseColor = new THREE.Color(inst.color || '#ffbe6b');
  const showOrb = opts.isGhost || !opts.isPlayMode || inst.showGlow;

  if (showOrb) {
    // Bright emissive-like core sphere (triggers gentle UnrealBloom when bloom is enabled)
    const coreRadius = inst.kind === 'campfire' ? 0.16 : 0.12;
    const coreGeo = new THREE.SphereGeometry(coreRadius, 14, 10);
    const coreColor = baseColor.clone().lerp(new THREE.Color(0xffffff), 0.45);
    const coreMat = new THREE.MeshBasicMaterial({
      color: coreColor,
      transparent: opts.isGhost || (!inst.showGlow && !opts.isPlayMode),
      opacity: opts.isGhost ? 0.82 : !inst.showGlow && !opts.isPlayMode ? 0.42 : 1.0,
      toneMapped: false, // Allows bright glow cores to catch UnrealBloom cleanly
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    coreMesh.position.y = y;
    coreMesh.name = 'LightCore';
    group.add(coreMesh);

    // Soft additive halo sprite around the light core
    const glowTex = getSharedSoftGlowTexture();
    const spriteMat = new THREE.SpriteMaterial({
      map: glowTex ?? undefined,
      color: baseColor,
      transparent: true,
      opacity: opts.isGhost ? 0.55 : !inst.showGlow && !opts.isPlayMode ? 0.25 : 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const halo = new THREE.Sprite(spriteMat);
    const haloSize =
      inst.kind === 'campfire'
        ? 1.55
        : Math.min(1.8, Math.max(0.75, 0.75 + (inst.intensity / 25) * 0.9));
    halo.scale.set(haloSize, haloSize, 1);
    halo.position.y = y;
    halo.name = 'LightHalo';
    halo.userData.baseScale = haloSize;
    halo.userData.baseOpacity = spriteMat.opacity;
    group.add(halo);
  }

  // Builder-only gizmos (drop-line, ground anchor ring, selection highlight, click hitbox)
  if (!opts.isPlayMode) {
    const accentHex = opts.isSelected ? 0xfef08a : baseColor.getHex();

    // Vertical drop-line from light orb down to ground plane so height & footprint are crystal clear
    const lineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0.03, 0),
      new THREE.Vector3(0, y, 0),
    ]);
    const lineMat = new THREE.LineBasicMaterial({
      color: accentHex,
      transparent: true,
      opacity: opts.isSelected ? 0.95 : 0.48,
    });
    const dropLine = new THREE.Line(lineGeo, lineMat);
    group.add(dropLine);

    // Ground anchor ring at (0, 0.03, 0)
    const ringGeo = new THREE.RingGeometry(
      opts.isSelected ? 0.26 : 0.18,
      opts.isSelected ? 0.36 : 0.25,
      24
    );
    const ringMat = new THREE.MeshBasicMaterial({
      color: accentHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: opts.isSelected ? 0.95 : 0.65,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.035;
    group.add(ring);

    // Generous invisible hitbox sphere around the light orb for effortless editor selection
    if (!opts.isGhost) {
      const hitGeo = new THREE.SphereGeometry(0.45, 10, 8);
      const hitMat = new THREE.MeshBasicMaterial({
        visible: false,
      });
      const hitMesh = new THREE.Mesh(hitGeo, hitMat);
      hitMesh.position.y = y;
      group.add(hitMesh);
    }
  }

  return group;
}

// =========================================================================
// 1-DRAW-CALL ATMOSPHERIC PARTICLE SYSTEM (Pollen, Fireflies, Embers, Spores)
// =========================================================================

interface ParticleStyleVisualConfig {
  colorA: THREE.Color;
  colorB: THREE.Color;
  size: number;
  opacity: number;
  driftSpeedY: number;
  swirlSpeed: number;
  swirlRadius: number;
  pulseSpeed: number;
  minY: number;
  maxY: number;
}

const PARTICLE_VISUALS: Record<Exclude<ConcreteParticleStyle, 'none'>, ParticleStyleVisualConfig> = {
  pollen: {
    colorA: new THREE.Color('#fff9db'),
    colorB: new THREE.Color('#fde68a'),
    size: 0.24,
    opacity: 0.62,
    driftSpeedY: 0.08,
    swirlSpeed: 0.55,
    swirlRadius: 0.75,
    pulseSpeed: 1.4,
    minY: 0.4,
    maxY: 6.5,
  },
  fireflies: {
    colorA: new THREE.Color('#d9f99d'),
    colorB: new THREE.Color('#fde047'),
    size: 0.36,
    opacity: 0.92,
    driftSpeedY: 0.04,
    swirlSpeed: 0.9,
    swirlRadius: 1.1,
    pulseSpeed: 2.8,
    minY: 0.35,
    maxY: 4.5,
  },
  embers: {
    colorA: new THREE.Color('#fb923c'),
    colorB: new THREE.Color('#fef08a'),
    size: 0.28,
    opacity: 0.85,
    driftSpeedY: 0.65,
    swirlSpeed: 1.15,
    swirlRadius: 0.55,
    pulseSpeed: 3.6,
    minY: 0.15,
    maxY: 6.8,
  },
  spores: {
    colorA: new THREE.Color('#6ee7b7'),
    colorB: new THREE.Color('#99f6e4'),
    size: 0.3,
    opacity: 0.68,
    driftSpeedY: 0.14,
    swirlSpeed: 0.45,
    swirlRadius: 0.95,
    pulseSpeed: 1.7,
    minY: 0.3,
    maxY: 5.5,
  },
};

export interface AtmosphereParticleSystem {
  points: THREE.Points;
  update: (
    delta: number,
    elapsed: number,
    camTarget: THREE.Vector3,
    atmosphere: ResolvedDungeonAtmosphere
  ) => void;
  dispose: () => void;
}

/**
 * Create a lightweight single-draw-call THREE.Points system for atmospheric ambience
 * that smoothly wraps particles around the current camera target.
 */
export function createAtmosphereParticleSystem(maxCount = 220): AtmosphereParticleSystem {
  const volumeHalfXZ = 22;
  const positions = new Float32Array(maxCount * 3);
  const colors = new Float32Array(maxCount * 3);
  const baseOffsets = new Float32Array(maxCount * 3);
  const phases = new Float32Array(maxCount);
  const colorMix = new Float32Array(maxCount);

  // Deterministic pseudo-random distribution so particles spread evenly without clumping
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < maxCount; i++) {
    baseOffsets[i * 3 + 0] = (rand() * 2 - 1) * volumeHalfXZ;
    baseOffsets[i * 3 + 1] = rand() * 6.5;
    baseOffsets[i * 3 + 2] = (rand() * 2 - 1) * volumeHalfXZ;
    phases[i] = rand() * Math.PI * 2;
    colorMix[i] = rand();
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const glowTex = getSharedSoftGlowTexture();
  const material = new THREE.PointsMaterial({
    size: 0.28,
    map: glowTex ?? undefined,
    vertexColors: true,
    transparent: true,
    opacity: 0.7,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: false, // Crisp consistent pixel size under OrthographicCamera
    toneMapped: false,
  });

  const points = new THREE.Points(geometry, material);
  points.name = 'AtmosphereParticles';
  points.frustumCulled = false;
  points.renderOrder = 5;

  let activeStyle: ConcreteParticleStyle = 'none';
  const tempColor = new THREE.Color();

  const applyColorsForStyle = (style: Exclude<ConcreteParticleStyle, 'none'>) => {
    const cfg = PARTICLE_VISUALS[style];
    for (let i = 0; i < maxCount; i++) {
      tempColor.copy(cfg.colorA).lerp(cfg.colorB, colorMix[i]);
      colors[i * 3 + 0] = tempColor.r;
      colors[i * 3 + 1] = tempColor.g;
      colors[i * 3 + 2] = tempColor.b;
    }
    (geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    // Scale point pixel size for OrthographicCamera (sizeAttenuation: false uses screen pixels)
    material.size = Math.round(cfg.size * 26);
    material.opacity = cfg.opacity;
  };

  const update = (
    delta: number,
    elapsed: number,
    camTarget: THREE.Vector3,
    atmosphere: ResolvedDungeonAtmosphere
  ) => {
    const style = atmosphere.resolvedParticleStyle;
    const density = atmosphere.particleDensity;

    if (style === 'none' || density <= 0.01) {
      points.visible = false;
      activeStyle = 'none';
      return;
    }

    points.visible = true;
    if (style !== activeStyle) {
      activeStyle = style;
      applyColorsForStyle(style);
    }

    const cfg = PARTICLE_VISUALS[style];
    const activeCount = Math.max(8, Math.round(maxCount * density));
    geometry.setDrawRange(0, activeCount);

    const spanXZ = volumeHalfXZ * 2;
    const spanY = Math.max(1, cfg.maxY - cfg.minY);
    const posAttr = geometry.attributes.position as THREE.BufferAttribute;
    const colAttr = geometry.attributes.color as THREE.BufferAttribute;
    const pulseColors = style === 'fireflies' || style === 'embers';

    for (let i = 0; i < activeCount; i++) {
      const idx = i * 3;
      const ph = phases[i];

      // Advance vertical drift (embers rise steadily; pollen/fireflies/spores float gently)
      baseOffsets[idx + 1] += cfg.driftSpeedY * delta;
      if (baseOffsets[idx + 1] > cfg.maxY) {
        baseOffsets[idx + 1] = cfg.minY + ((baseOffsets[idx + 1] - cfg.minY) % spanY);
      }

      // Gentle horizontal wind drift
      baseOffsets[idx + 0] += Math.sin(elapsed * 0.25 + ph) * 0.14 * delta;
      baseOffsets[idx + 2] += Math.cos(elapsed * 0.21 + ph * 1.3) * 0.14 * delta;

      // Wrap XZ cleanly inside [-volumeHalfXZ, +volumeHalfXZ] around camTarget
      if (baseOffsets[idx + 0] > volumeHalfXZ) baseOffsets[idx + 0] -= spanXZ;
      if (baseOffsets[idx + 0] < -volumeHalfXZ) baseOffsets[idx + 0] += spanXZ;
      if (baseOffsets[idx + 2] > volumeHalfXZ) baseOffsets[idx + 2] -= spanXZ;
      if (baseOffsets[idx + 2] < -volumeHalfXZ) baseOffsets[idx + 2] += spanXZ;

      const swirlX = Math.sin(elapsed * cfg.swirlSpeed + ph) * cfg.swirlRadius;
      const swirlZ = Math.cos(elapsed * cfg.swirlSpeed * 0.85 + ph * 1.4) * cfg.swirlRadius;
      const bobY = Math.sin(elapsed * (cfg.swirlSpeed * 1.2) + ph * 2.1) * 0.25;

      positions[idx + 0] = camTarget.x + baseOffsets[idx + 0] + swirlX;
      positions[idx + 1] = Math.max(0.15, baseOffsets[idx + 1] + bobY);
      positions[idx + 2] = camTarget.z + baseOffsets[idx + 2] + swirlZ;

      if (pulseColors) {
        const pulse = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(elapsed * cfg.pulseSpeed + ph * 3.1));
        tempColor.copy(cfg.colorA).lerp(cfg.colorB, colorMix[i]).multiplyScalar(pulse);
        colors[idx + 0] = tempColor.r;
        colors[idx + 1] = tempColor.g;
        colors[idx + 2] = tempColor.b;
      }
    }

    posAttr.needsUpdate = true;
    if (pulseColors) {
      colAttr.needsUpdate = true;
    }
  };

  const dispose = () => {
    geometry.dispose();
    material.dispose();
  };

  return { points, update, dispose };
}
