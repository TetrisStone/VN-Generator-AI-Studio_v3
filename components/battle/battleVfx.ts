// Three.js 3D Battle VFX manager: weapon trails, slash arcs, spell cast auras,
// projectiles, lightning bolts, energy beams, impact sparks, shield flashes, and status bursts.
import * as THREE from 'three';
import { BATTLE_WEAPON_RE } from '../../battle/animation';
import type { StatusKind } from '../../battle/types';
import type { AbilityElement } from '../../types';

interface ActiveFx {
  update: (dt: number) => boolean; // return false when finished
  dispose: () => void;
  cancelPending?: () => void;
}

interface TrailSample {
  hilt: THREE.Vector3;
  tip: THREE.Vector3;
  age: number;
}

function makeCanvasTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    draw(ctx, width, height);
    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  } catch {
    return null;
  }
}

function createGlowTexture(): THREE.CanvasTexture | null {
  return makeCanvasTexture(128, 128, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, cx);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,255,255,0.85)');
    g.addColorStop(0.6, 'rgba(255,255,255,0.22)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
}

function createSlashTexture(): THREE.CanvasTexture | null {
  return makeCanvasTexture(256, 128, (ctx, w, h) => {
    const img = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) {
      const v = y / (h - 1); // 0 = inner, 1 = outer edge
      // Sharp outer edge, soft inner trail
      const radial = Math.pow(v, 2.2) * Math.sin(Math.min(1, v * 1.04) * Math.PI);
      const coreBoost = v > 0.72 && v < 0.94 ? 1.35 : 1;
      for (let x = 0; x < w; x++) {
        const u = x / (w - 1); // 0 = tail, 1 = leading tip
        const along = u < 0.75 ? Math.pow(u / 0.75, 1.5) : 1 - Math.pow((u - 0.75) / 0.25, 2);
        const alpha = Math.max(0, Math.min(1, radial * along * coreBoost));
        const idx = (y * w + x) * 4;
        img.data[idx] = 255;
        img.data[idx + 1] = 255;
        img.data[idx + 2] = 255;
        img.data[idx + 3] = Math.round(alpha * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
  });
}

function createRuneTexture(): THREE.CanvasTexture | null {
  return makeCanvasTexture(256, 256, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.shadowColor = 'rgba(255,255,255,0.8)';
    ctx.shadowBlur = 8;

    // Outer & inner magic rings
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, 108, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(cx, cy, 86, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 52, 0, Math.PI * 2);
    ctx.stroke();

    // Hexagram triangles
    for (let t = 0; t < 2; t++) {
      ctx.beginPath();
      for (let i = 0; i <= 3; i++) {
        const a = (i * (Math.PI * 2)) / 3 + (t * Math.PI) / 3;
        const x = cx + Math.cos(a) * 84;
        const y = cy + Math.sin(a) * 84;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // Tick marks around outer ring
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const r0 = i % 2 === 0 ? 92 : 98;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * 107, cy + Math.sin(a) * 107);
      ctx.stroke();
    }
  });
}

function createArcRibbonGeometry(
  innerR: number,
  outerR: number,
  arcAngle: number,
  segments = 28
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const angle = (u - 0.5) * arcAngle;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    // Inner vertex (v = 0)
    positions.push(sin * innerR, 0, cos * innerR);
    uvs.push(u, 0);
    // Outer vertex (v = 1)
    positions.push(sin * outerR, 0, cos * outerR);
    uvs.push(u, 1);

    if (i < segments) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function disposeObjectTree(obj: THREE.Object3D): void {
  obj.traverse((child: unknown) => {
    const c = child as {
      isMesh?: boolean;
      isSprite?: boolean;
      geometry?: THREE.BufferGeometry;
      material?: THREE.Material | THREE.Material[];
    };
    if (c.geometry) c.geometry.dispose();
    if (c.material) {
      if (Array.isArray(c.material)) c.material.forEach(m => m.dispose());
      else c.material.dispose();
    }
  });
}

export class BattleVfxManager {
  private active: ActiveFx[] = [];
  private glowTex: THREE.CanvasTexture | null = null;
  private slashTex: THREE.CanvasTexture | null = null;
  private runeTex: THREE.CanvasTexture | null = null;
  private texturesReady = false;
  private disposed = false;

  constructor(private parent: THREE.Group) {}

  private ensureTextures(): void {
    if (this.texturesReady || this.disposed) return;
    this.texturesReady = true;
    this.glowTex = createGlowTexture();
    this.slashTex = createSlashTexture();
    this.runeTex = createRuneTexture();
  }

  private addFx(fx: ActiveFx): void {
    if (this.disposed) {
      fx.cancelPending?.();
      fx.dispose();
      return;
    }
    this.active.push(fx);
  }

  activeCount(): number {
    return this.active.length;
  }

  update(delta: number): void {
    if (this.disposed || this.active.length === 0) return;
    const dt = Math.max(0, Math.min(0.1, delta));
    for (let i = this.active.length - 1; i >= 0; i--) {
      const fx = this.active[i];
      let alive = false;
      try {
        alive = fx.update(dt);
      } catch (err) {
        console.warn('[battle/vfx] update error:', err);
        alive = false;
      }
      if (!alive) {
        this.active.splice(i, 1);
        fx.dispose();
      }
    }
  }

  clear(): void {
    for (const fx of [...this.active]) {
      fx.cancelPending?.();
      fx.dispose();
    }
    this.active = [];
  }

  dispose(): void {
    this.disposed = true;
    this.clear();
    this.glowTex?.dispose();
    this.slashTex?.dispose();
    this.runeTex?.dispose();
    this.glowTex = null;
    this.slashTex = null;
    this.runeTex = null;
  }

  private makeSprite(color: number, scale: number, opacity = 1): THREE.Sprite {
    this.ensureTextures();
    const mat = new THREE.SpriteMaterial({
      ...(this.glowTex ? { map: this.glowTex } : {}),
      color,
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sp = new THREE.Sprite(mat);
    sp.scale.set(scale, scale, 1);
    return sp;
  }

  // ------------------------------------------------------------------
  // 1. Slash Arc (universal melee / AoE / elemental sweep)
  // ------------------------------------------------------------------
  spawnSlashArc(opts: {
    origin: THREE.Vector3;
    surfaceY: number;
    rotY: number;
    color?: number;
    scale?: number;
    heavy?: boolean;
    aoe?: boolean;
    dur?: number;
  }): void {
    this.ensureTextures();
    const color = opts.color ?? 0xe0f2fe;
    const scale = opts.scale ?? 1;
    const dur = opts.dur ?? (opts.heavy ? 0.3 : 0.24);
    const group = new THREE.Group();
    const fwdX = Math.sin(opts.rotY);
    const fwdZ = Math.cos(opts.rotY);
    const offset = opts.aoe ? 0.15 : 0.35 * scale;
    group.position.set(
      opts.origin.x + fwdX * offset,
      opts.surfaceY + (opts.aoe ? 0.95 : 1.08),
      opts.origin.z + fwdZ * offset
    );
    group.rotation.y = opts.rotY;
    if (!opts.aoe) {
      group.rotation.z = opts.heavy ? -0.34 : 0.3;
    }

    const arcAngle = opts.aoe ? Math.PI * 1.85 : opts.heavy ? Math.PI * 0.95 : Math.PI * 0.78;
    const outerR = (opts.aoe ? 1.85 : opts.heavy ? 1.55 : 1.32) * scale;
    const innerR = outerR * (opts.aoe ? 0.56 : 0.42);

    const outerMat = new THREE.MeshBasicMaterial({
      ...(this.slashTex ? { map: this.slashTex } : {}),
      color,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const outerMesh = new THREE.Mesh(createArcRibbonGeometry(innerR, outerR, arcAngle, 30), outerMat);
    group.add(outerMesh);

    const coreMat = new THREE.MeshBasicMaterial({
      ...(this.slashTex ? { map: this.slashTex } : {}),
      color: 0xffffff,
      transparent: true,
      opacity: opts.heavy ? 0.9 : 0.7,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const coreMesh = new THREE.Mesh(
      createArcRibbonGeometry(innerR * 1.15, outerR * 0.96, arcAngle * 0.92, 26),
      coreMat
    );
    coreMesh.position.y = 0.01;
    group.add(coreMesh);

    if (opts.heavy && !opts.aoe) {
      const secondMat = outerMat.clone();
      secondMat.opacity = 0.72;
      const secondMesh = new THREE.Mesh(
        createArcRibbonGeometry(innerR * 0.9, outerR * 1.12, arcAngle * 0.85, 24),
        secondMat
      );
      secondMesh.rotation.z = 0.62;
      group.add(secondMesh);
    }

    this.parent.add(group);
    const sweepStart = opts.aoe ? -Math.PI * 0.6 : -0.65;
    const sweepEnd = opts.aoe ? Math.PI * 1.2 : 0.75;
    let t = 0;

    this.addFx({
      update: (dt) => {
        t += dt;
        const k = Math.min(1, t / dur);
        const easeOut = 1 - Math.pow(1 - k, 2.5);
        outerMesh.rotation.y = sweepStart + (sweepEnd - sweepStart) * easeOut;
        coreMesh.rotation.y = outerMesh.rotation.y;
        const s = 0.72 + 0.38 * easeOut;
        group.scale.setScalar(s);
        const fade = k < 0.25 ? k / 0.25 : 1 - (k - 0.25) / 0.75;
        outerMat.opacity = 0.95 * Math.max(0, fade);
        coreMat.opacity = (opts.heavy ? 0.9 : 0.7) * Math.max(0, fade);
        return k < 1;
      },
      dispose: () => {
        this.parent.remove(group);
        disposeObjectTree(group);
      },
    });
  }

  // ------------------------------------------------------------------
  // 2. Real Weapon Ribbon Trail (for GLBs with battle_weapon_* nodes)
  // ------------------------------------------------------------------
  startWeaponTrail(
    root: THREE.Object3D,
    opts: { color?: number; duration?: number; maxAge?: number } = {}
  ): boolean {
    let weaponNode: THREE.Object3D | null = null;
    root.traverse((obj) => {
      if (weaponNode) return;
      if (!obj.visible || !obj.name || !BATTLE_WEAPON_RE.test(obj.name)) return;
      let hasMesh = false;
      obj.traverse((ch: unknown) => {
        if ((ch as { isMesh?: boolean }).isMesh) hasMesh = true;
      });
      if (hasMesh) weaponNode = obj;
    });
    if (!weaponNode) return false;

    const targetNode = weaponNode as THREE.Object3D;
    targetNode.updateWorldMatrix(true, true);
    const invNode = new THREE.Matrix4().copy(targetNode.matrixWorld).invert();
    const localBox = new THREE.Box3();
    const tmpBox = new THREE.Box3();
    const toLocal = new THREE.Matrix4();

    targetNode.traverse((obj: unknown) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh || !m.geometry) return;
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      if (!m.geometry.boundingBox) return;
      tmpBox.copy(m.geometry.boundingBox);
      toLocal.multiplyMatrices(invNode, m.matrixWorld);
      tmpBox.applyMatrix4(toLocal);
      localBox.union(tmpBox);
    });
    if (localBox.isEmpty()) return false;

    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    localBox.getSize(size);
    localBox.getCenter(center);

    let axis: 'x' | 'y' | 'z' = 'y';
    if (size.x >= size.y && size.x >= size.z) axis = 'x';
    else if (size.z >= size.y && size.z >= size.x) axis = 'z';

    const hiltLocal = center.clone();
    const tipLocal = center.clone();
    hiltLocal[axis] = localBox.min[axis] + size[axis] * 0.2;
    tipLocal[axis] = localBox.min[axis] + size[axis] * 0.98;

    const hiltWorld = hiltLocal.clone().applyMatrix4(targetNode.matrixWorld);
    const tipWorld = tipLocal.clone().applyMatrix4(targetNode.matrixWorld);
    const bladeLen = hiltWorld.distanceTo(tipWorld);
    if (bladeLen < 0.25 || bladeLen > 3.5) return false;

    const color = new THREE.Color(opts.color ?? 0xe0f2fe);
    const duration = opts.duration ?? 0.45;
    const maxAge = opts.maxAge ?? 0.16;
    const maxSamples = 18;
    const samples: TrailSample[] = [];

    const positions = new Float32Array(maxSamples * 2 * 3);
    const colors = new Float32Array(maxSamples * 2 * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setDrawRange(0, 0);

    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    this.parent.add(mesh);

    let elapsed = 0;
    this.addFx({
      update: (dt) => {
        elapsed += dt;
        for (const s of samples) s.age += dt;
        while (samples.length > 0 && samples[samples.length - 1].age > maxAge) {
          samples.pop();
        }
        if (elapsed <= duration) {
          targetNode.updateWorldMatrix(true, false);
          const h = hiltLocal.clone().applyMatrix4(targetNode.matrixWorld);
          const tip = tipLocal.clone().applyMatrix4(targetNode.matrixWorld);
          const prev = samples[0];
          if (!prev || prev.tip.distanceToSquared(tip) > 0.0004) {
            samples.unshift({ hilt: h, tip, age: 0 });
            if (samples.length > maxSamples) samples.pop();
          }
        }

        if (samples.length >= 2) {
          const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
          const colAttr = geo.getAttribute('color') as THREE.BufferAttribute;
          const idx: number[] = [];
          for (let i = 0; i < samples.length; i++) {
            const s = samples[i];
            const fade = Math.max(0, 1 - s.age / maxAge);
            const v0 = i * 2;
            const v1 = v0 + 1;
            posAttr.setXYZ(v0, s.hilt.x, s.hilt.y, s.hilt.z);
            posAttr.setXYZ(v1, s.tip.x, s.tip.y, s.tip.z);
            colAttr.setXYZ(v0, color.r * fade * 0.35, color.g * fade * 0.35, color.b * fade * 0.35);
            colAttr.setXYZ(v1, color.r * fade, color.g * fade, color.b * fade);
            if (i < samples.length - 1) {
              idx.push(v0, v1, v0 + 2, v1, v1 + 2, v0 + 2);
            }
          }
          geo.setIndex(idx);
          geo.setDrawRange(0, idx.length);
          posAttr.needsUpdate = true;
          colAttr.needsUpdate = true;
        } else {
          geo.setDrawRange(0, 0);
        }

        return elapsed <= duration || samples.length > 1;
      },
      dispose: () => {
        this.parent.remove(mesh);
        geo.dispose();
        mat.dispose();
      },
    });
    return true;
  }

  // ------------------------------------------------------------------
  // 3. Spell / Ability Cast Aura & Rune Circle
  // ------------------------------------------------------------------
  spawnCastAura(at: THREE.Vector3, surfaceY: number, color: number, dur = 0.62): void {
    this.ensureTextures();
    const group = new THREE.Group();
    group.position.set(at.x, surfaceY + 0.04, at.z);

    const ringMat = new THREE.MeshBasicMaterial({
      ...(this.runeTex ? { map: this.runeTex } : {}),
      color,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ringGeo = this.runeTex
      ? new THREE.PlaneGeometry(2.05, 2.05)
      : new THREE.RingGeometry(0.68, 0.95, 24);
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    group.add(ring);

    const motes: Array<{ sp: THREE.Sprite; angle: number; radius: number; speedY: number; delay: number }> = [];
    for (let i = 0; i < 14; i++) {
      const sp = this.makeSprite(i % 3 === 0 ? 0xffffff : color, 0.22 + (i % 3) * 0.07, 0);
      const angle = (i / 14) * Math.PI * 2;
      const radius = 0.45 + (i % 4) * 0.14;
      sp.position.set(Math.cos(angle) * radius, 0.12, Math.sin(angle) * radius);
      group.add(sp);
      motes.push({ sp, angle, radius, speedY: 1.8 + (i % 4) * 0.45, delay: (i % 5) * 0.04 });
    }

    this.parent.add(group);
    let t = 0;
    this.addFx({
      update: (dt) => {
        t += dt;
        const k = Math.min(1, t / dur);
        const env = Math.sin(k * Math.PI);
        ring.rotation.z += dt * 2.2;
        const sc = 0.65 + 0.45 * Math.min(1, k * 2.2);
        ring.scale.setScalar(sc);
        ringMat.opacity = 0.85 * env;

        for (const m of motes) {
          const lt = Math.max(0, t - m.delay);
          const mk = Math.min(1, lt / Math.max(0.15, dur - m.delay));
          const a = m.angle + lt * 2.4;
          const r = m.radius * (1 - mk * 0.25);
          m.sp.position.set(Math.cos(a) * r, 0.15 + lt * m.speedY, Math.sin(a) * r);
          (m.sp.material as THREE.SpriteMaterial).opacity = Math.sin(mk * Math.PI) * 0.9;
        }
        return k < 1;
      },
      dispose: () => {
        this.parent.remove(group);
        disposeObjectTree(group);
      },
    });
  }

  // ------------------------------------------------------------------
  // 4. Ranged & Spell Projectile (returns Promise resolving on hit)
  // ------------------------------------------------------------------
  spawnProjectile(
    from: THREE.Vector3,
    to: THREE.Vector3,
    surfaceY: number,
    opts: { color: number; element?: AbilityElement; dur?: number; arcHeight?: number; scale?: number }
  ): Promise<void> {
    const dur = Math.max(0.08, opts.dur ?? 0.24);
    const scale = opts.scale ?? 1;
    const p0 = new THREE.Vector3(from.x, surfaceY + 1.25, from.z);
    const p2 = new THREE.Vector3(to.x, surfaceY + 1.05, to.z);
    const mid = p0.clone().lerp(p2, 0.5);
    mid.y += opts.arcHeight ?? 0.48;

    const group = new THREE.Group();
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.14 * scale, 10, 8), coreMat);
    const halo = this.makeSprite(opts.color, 0.85 * scale, 0.95);
    group.add(core, halo);
    group.position.copy(p0);
    this.parent.add(group);

    let t = 0;
    let trailTimer = 0;
    let settled = false;
    let resolvePromise: (() => void) | null = null;
    const finishPromise = () => {
      if (settled) return;
      settled = true;
      resolvePromise?.();
    };

    const done = new Promise<void>((resolve) => {
      resolvePromise = resolve;
    });

    this.addFx({
      update: (dt) => {
        t += dt;
        trailTimer += dt;
        const k = Math.min(1, t / dur);
        const u = 1 - k;
        group.position.set(
          u * u * p0.x + 2 * u * k * mid.x + k * k * p2.x,
          u * u * p0.y + 2 * u * k * mid.y + k * k * p2.y,
          u * u * p0.z + 2 * u * k * mid.z + k * k * p2.z
        );
        if (trailTimer >= 0.025 && k < 0.95) {
          trailTimer = 0;
          this.spawnTrailDot(group.position, opts.color, 0.38 * scale, 0.16);
        }
        if (k >= 1) {
          finishPromise();
          return false;
        }
        return true;
      },
      dispose: () => {
        finishPromise();
        this.parent.remove(group);
        disposeObjectTree(group);
      },
      cancelPending: finishPromise,
    });

    return done;
  }

  private spawnTrailDot(pos: THREE.Vector3, color: number, scale: number, dur: number): void {
    const sp = this.makeSprite(color, scale, 0.75);
    sp.position.copy(pos);
    this.parent.add(sp);
    let t = 0;
    this.addFx({
      update: (dt) => {
        t += dt;
        const k = Math.min(1, t / dur);
        (sp.material as THREE.SpriteMaterial).opacity = 0.75 * (1 - k);
        sp.scale.setScalar(scale * (1 - 0.6 * k));
        return k < 1;
      },
      dispose: () => {
        this.parent.remove(sp);
        sp.material.dispose();
      },
    });
  }

  // ------------------------------------------------------------------
  // 5. Jagged Lightning Bolt
  // ------------------------------------------------------------------
  spawnLightning(
    from: THREE.Vector3,
    to: THREE.Vector3,
    surfaceY: number,
    color = 0xfacc15,
    dur = 0.3
  ): void {
    const start = new THREE.Vector3(from.x, surfaceY + 1.28, from.z);
    const end = new THREE.Vector3(to.x, surfaceY + 1.05, to.z);
    const pts: THREE.Vector3[] = [start];
    const segs = 7;
    for (let i = 1; i < segs; i++) {
      const f = i / segs;
      const p = start.clone().lerp(end, f);
      p.x += (Math.random() - 0.5) * 0.45;
      p.y += (Math.random() - 0.5) * 0.38 + 0.18 * Math.sin(f * Math.PI);
      p.z += (Math.random() - 0.5) * 0.45;
      pts.push(p);
    }
    pts.push(end);

    const curve = new THREE.CatmullRomCurve3(pts);
    const group = new THREE.Group();
    const outerMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const innerMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const outer = new THREE.Mesh(new THREE.TubeGeometry(curve, 18, 0.085, 6, false), outerMat);
    const inner = new THREE.Mesh(new THREE.TubeGeometry(curve, 18, 0.032, 5, false), innerMat);
    group.add(outer, inner);
    this.parent.add(group);

    let t = 0;
    this.addFx({
      update: (dt) => {
        t += dt;
        const k = Math.min(1, t / dur);
        const flicker = Math.sin(t * 75) > -0.35 ? 1 : 0.35;
        const fade = (1 - k) * flicker;
        outerMat.opacity = 0.85 * fade;
        innerMat.opacity = 0.95 * fade;
        return k < 1;
      },
      dispose: () => {
        this.parent.remove(group);
        disposeObjectTree(group);
      },
    });
  }

  // ------------------------------------------------------------------
  // 6. Visible Energy Beam (replaces 1px line for Spark / Shieldwall)
  // ------------------------------------------------------------------
  spawnEnergyBeam(
    from: THREE.Vector3,
    to: THREE.Vector3,
    surfaceY: number,
    color: number,
    dur = 0.48
  ): void {
    const start = new THREE.Vector3(from.x, surfaceY + 1.25, from.z);
    const end = new THREE.Vector3(to.x, surfaceY + 1.1, to.z);
    const mid = start.clone().lerp(end, 0.5);
    mid.y += 0.9;
    const curve = new THREE.QuadraticBezierCurve3(start, mid, end);

    const group = new THREE.Group();
    const outerMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    group.add(
      new THREE.Mesh(new THREE.TubeGeometry(curve, 20, 0.09, 8, false), outerMat),
      new THREE.Mesh(new THREE.TubeGeometry(curve, 20, 0.032, 6, false), coreMat)
    );

    const orbs: Array<{ sp: THREE.Sprite; offset: number }> = [];
    for (let i = 0; i < 3; i++) {
      const sp = this.makeSprite(color, 0.45, 0.9);
      group.add(sp);
      orbs.push({ sp, offset: i * 0.25 });
    }
    this.parent.add(group);

    let t = 0;
    this.addFx({
      update: (dt) => {
        t += dt;
        const k = Math.min(1, t / dur);
        const fade = Math.sin(k * Math.PI);
        outerMat.opacity = 0.65 * fade;
        coreMat.opacity = 0.9 * fade;
        for (const o of orbs) {
          const p = curve.getPoint(Math.min(1, (k * 1.3 + o.offset) % 1));
          o.sp.position.copy(p);
          (o.sp.material as THREE.SpriteMaterial).opacity = 0.9 * (1 - k);
        }
        return k < 1;
      },
      dispose: () => {
        this.parent.remove(group);
        disposeObjectTree(group);
      },
    });
  }

  // ------------------------------------------------------------------
  // 7. Impact Sparks & Shockwave Ring
  // ------------------------------------------------------------------
  spawnImpactSparks(
    at: THREE.Vector3,
    surfaceY: number,
    opts: { color: number; count?: number; scale?: number; heavy?: boolean; crit?: boolean; y?: number }
  ): void {
    const count = opts.count ?? (opts.crit ? 24 : opts.heavy ? 20 : 14);
    const scale = opts.scale ?? (opts.crit ? 1.3 : opts.heavy ? 1.15 : 0.9);
    const dur = opts.crit || opts.heavy ? 0.45 : 0.34;
    const center = new THREE.Vector3(at.x, surfaceY + (opts.y ?? 1.08), at.z);

    const group = new THREE.Group();
    group.position.copy(center);

    // Expanding shockwave ring
    const ringMat = new THREE.MeshBasicMaterial({
      color: opts.crit ? 0xfde047 : opts.color,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.34, 24), ringMat);
    ring.rotation.x = -Math.PI / 2;
    group.add(ring);

    // Core flash sprite
    const flash = this.makeSprite(0xffffff, 1.1 * scale, 0.95);
    group.add(flash);

    const sparks: Array<{ sp: THREE.Sprite; vx: number; vy: number; vz: number; baseSize: number }> = [];
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
      const spd = (2.4 + Math.random() * 3.4) * scale;
      const vy = (0.8 + Math.random() * 2.8) * scale;
      const baseSize = (0.18 + Math.random() * 0.16) * scale;
      const sp = this.makeSprite(i % 4 === 0 ? 0xffffff : opts.color, baseSize, 0.95);
      group.add(sp);
      sparks.push({ sp, vx: Math.cos(a) * spd, vy, vz: Math.sin(a) * spd, baseSize });
    }

    this.parent.add(group);
    let t = 0;
    this.addFx({
      update: (dt) => {
        t += dt;
        const k = Math.min(1, t / dur);
        const ringScale = 0.5 + k * 2.8 * scale;
        ring.scale.setScalar(ringScale);
        ringMat.opacity = 0.85 * (1 - k);

        const flashFade = Math.max(0, 1 - k * 3.2);
        (flash.material as THREE.SpriteMaterial).opacity = flashFade;
        flash.scale.setScalar((1.1 + k * 0.9) * scale);

        for (const s of sparks) {
          s.sp.position.x += s.vx * dt;
          s.sp.position.y += s.vy * dt;
          s.sp.position.z += s.vz * dt;
          s.vy -= 7.5 * dt;
          (s.sp.material as THREE.SpriteMaterial).opacity = 1 - Math.pow(k, 1.4);
          s.sp.scale.setScalar(s.baseSize * (1 - 0.5 * k));
        }
        return k < 1;
      },
      dispose: () => {
        this.parent.remove(group);
        disposeObjectTree(group);
      },
    });
  }

  // ------------------------------------------------------------------
  // 8. Shield / Block Flash
  // ------------------------------------------------------------------
  spawnShieldFlash(at: THREE.Vector3, surfaceY: number, rotY: number, color = 0x38bdf8): void {
    const group = new THREE.Group();
    const fwdX = Math.sin(rotY);
    const fwdZ = Math.cos(rotY);
    group.position.set(at.x + fwdX * 0.66, surfaceY + 1.05, at.z + fwdZ * 0.66);
    group.rotation.y = rotY;

    const plateMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const rimMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    group.add(
      new THREE.Mesh(new THREE.CircleGeometry(0.62, 6), plateMat),
      new THREE.Mesh(new THREE.RingGeometry(0.54, 0.64, 6), rimMat)
    );
    this.parent.add(group);

    const dur = 0.34;
    let t = 0;
    this.addFx({
      update: (dt) => {
        t += dt;
        const k = Math.min(1, t / dur);
        group.scale.setScalar(0.8 + k * 0.85);
        plateMat.opacity = 0.65 * (1 - k);
        rimMat.opacity = 0.9 * (1 - k);
        return k < 1;
      },
      dispose: () => {
        this.parent.remove(group);
        disposeObjectTree(group);
      },
    });
  }

  // ------------------------------------------------------------------
  // 9. Heal / Revive Light Pillar
  // ------------------------------------------------------------------
  spawnHealPillar(at: THREE.Vector3, surfaceY: number, color = 0x4ade80, dur = 0.65): void {
    const group = new THREE.Group();
    group.position.set(at.x, surfaceY + 0.04, at.z);

    const cylMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.66, 2.2, 16, 1, true), cylMat);
    cyl.position.y = 1.1;
    group.add(cyl);

    const sparkles: Array<{ sp: THREE.Sprite; angle: number; r: number; speed: number }> = [];
    for (let i = 0; i < 14; i++) {
      const sp = this.makeSprite(i % 3 === 0 ? 0xffffff : color, 0.24, 0.9);
      const angle = (i / 14) * Math.PI * 2;
      const r = 0.35 + (i % 3) * 0.16;
      sp.position.set(Math.cos(angle) * r, 0.1 + (i % 4) * 0.12, Math.sin(angle) * r);
      group.add(sp);
      sparkles.push({ sp, angle, r, speed: 2.0 + (i % 4) * 0.4 });
    }
    this.parent.add(group);

    let t = 0;
    this.addFx({
      update: (dt) => {
        t += dt;
        const k = Math.min(1, t / dur);
        const env = Math.sin(k * Math.PI);
        cylMat.opacity = 0.34 * env;
        cyl.scale.set(1 - k * 0.2, 0.8 + k * 0.3, 1 - k * 0.2);
        for (const s of sparkles) {
          const a = s.angle + t * 2.1;
          s.sp.position.set(Math.cos(a) * s.r, 0.1 + t * s.speed, Math.sin(a) * s.r);
          (s.sp.material as THREE.SpriteMaterial).opacity = env * 0.95;
        }
        return k < 1;
      },
      dispose: () => {
        this.parent.remove(group);
        disposeObjectTree(group);
      },
    });
  }

  // ------------------------------------------------------------------
  // 10. Status Applied / Tick Burst
  // ------------------------------------------------------------------
  spawnStatusBurst(at: THREE.Vector3, surfaceY: number, kind: StatusKind): void {
    const colorMap: Record<StatusKind, number> = {
      poison: 0x22c55e,
      burn: 0xf97316,
      weaken: 0xa855f7,
      expose: 0xf43f5e,
      empower_next: 0xfbbf24,
      pinned: 0x22d3ee,
      crit_mark: 0xfacc15,
    };
    const color = colorMap[kind];
    if (kind === 'weaken' || kind === 'expose' || kind === 'pinned') {
      const group = new THREE.Group();
      group.position.set(at.x, surfaceY + 1.4, at.z);
      const ringMat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.58, 20), ringMat);
      ring.rotation.x = -Math.PI / 2;
      group.add(ring);
      this.parent.add(group);
      const dur = 0.4;
      let t = 0;
      this.addFx({
        update: (dt) => {
          t += dt;
          const k = Math.min(1, t / dur);
          group.position.y = surfaceY + 1.4 - k * 0.8;
          group.scale.setScalar(1.2 - k * 0.55);
          ringMat.opacity = 0.85 * (1 - k);
          return k < 1;
        },
        dispose: () => {
          this.parent.remove(group);
          disposeObjectTree(group);
        },
      });
      return;
    }

    // Rising bubbles / embers / golden charge
    const group = new THREE.Group();
    group.position.set(at.x, surfaceY + 0.3, at.z);
    const items: Array<{ sp: THREE.Sprite; vx: number; vy: number; vz: number }> = [];
    const count = kind === 'empower_next' ? 12 : 10;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const r = 0.25 + Math.random() * 0.35;
      const sp = this.makeSprite(i % 3 === 0 ? 0xffffff : color, 0.22 + Math.random() * 0.1, 0.9);
      sp.position.set(Math.cos(a) * r, Math.random() * 0.5, Math.sin(a) * r);
      group.add(sp);
      items.push({
        sp,
        vx: (Math.random() - 0.5) * 0.35,
        vy: 1.4 + Math.random() * 1.1,
        vz: (Math.random() - 0.5) * 0.35,
      });
    }
    this.parent.add(group);
    const dur = 0.45;
    let t = 0;
    this.addFx({
      update: (dt) => {
        t += dt;
        const k = Math.min(1, t / dur);
        for (const it of items) {
          it.sp.position.x += it.vx * dt;
          it.sp.position.y += it.vy * dt;
          it.sp.position.z += it.vz * dt;
          (it.sp.material as THREE.SpriteMaterial).opacity = 0.9 * (1 - k);
        }
        return k < 1;
      },
      dispose: () => {
        this.parent.remove(group);
        disposeObjectTree(group);
      },
    });
  }

  // ------------------------------------------------------------------
  // 11. Subtle Move Dust Ring
  // ------------------------------------------------------------------
  spawnMoveDust(at: THREE.Vector3, surfaceY: number): void {
    const mat = new THREE.MeshBasicMaterial({
      color: 0x94a3b8,
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.24, 0.42, 20), mat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(at.x, surfaceY + 0.05, at.z);
    this.parent.add(ring);

    const dur = 0.26;
    let t = 0;
    this.addFx({
      update: (dt) => {
        t += dt;
        const k = Math.min(1, t / dur);
        ring.scale.setScalar(0.7 + k * 1.1);
        mat.opacity = 0.45 * (1 - k);
        return k < 1;
      },
      dispose: () => {
        this.parent.remove(ring);
        ring.geometry.dispose();
        mat.dispose();
      },
    });
  }
}
