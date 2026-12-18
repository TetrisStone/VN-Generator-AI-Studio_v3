// Runtime Three.js FBX/GLB animation parser and world-space skeletal retargeter.
// Supports Mixamo (T-Pose & Tripo A-Pose), ActorCore/AccuRIG, and standard humanoid rigs,
// with A-Pose -> T-Pose limb alignment, proportional hip-height scaling, and per-rig caching.
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import type { AssetItem } from '../types';
import { getAssetBlob, isDirectUrl, isFbxBytes, isGlbBytes } from './assetStore';
import { createGLTFLoader } from './gltfLoader';

export const GLOBAL_ANIM_PREFIX = 'global:';

export function makeGlobalAnimClipName(assetId: string, label: string): string {
  const cleanLabel = (label || 'Animation').trim() || 'Animation';
  return `${GLOBAL_ANIM_PREFIX}${assetId}|${cleanLabel}`;
}

export function isGlobalAnimClipName(clipName: string | undefined | null): boolean {
  return typeof clipName === 'string' && clipName.startsWith(GLOBAL_ANIM_PREFIX);
}

/** Extracts the human-readable clip label from a global clip name (or returns the name as-is for embedded clips). */
export function getClipDisplayLabel(clipName: string): string {
  if (!isGlobalAnimClipName(clipName)) return clipName;
  const sep = clipName.indexOf('|');
  return sep !== -1 ? clipName.slice(sep + 1) : clipName.slice(GLOBAL_ANIM_PREFIX.length);
}

/** Extracts the assetId from a global clip name (`global:<assetId>|<label>`), or null for embedded clips. */
export function getGlobalAnimAssetId(clipName: string | undefined | null): string | null {
  if (!isGlobalAnimClipName(clipName)) return null;
  const s = clipName!;
  const sep = s.indexOf('|');
  const raw = sep !== -1 ? s.slice(GLOBAL_ANIM_PREFIX.length, sep) : s.slice(GLOBAL_ANIM_PREFIX.length);
  return raw || null;
}

// ---------------------------------------------------------------------------
// Canonical humanoid bone normalization (Mixamo, ActorCore/AccuRIG, VRM/Unity)
// ---------------------------------------------------------------------------

type CanonicalBone =
  | 'Hips'
  | 'Spine'
  | 'Spine1'
  | 'Spine2'
  | 'Neck'
  | 'Head'
  | 'LeftShoulder'
  | 'LeftArm'
  | 'LeftForeArm'
  | 'LeftHand'
  | 'RightShoulder'
  | 'RightArm'
  | 'RightForeArm'
  | 'RightHand'
  | 'LeftUpLeg'
  | 'LeftLeg'
  | 'LeftFoot'
  | 'LeftToeBase'
  | 'RightUpLeg'
  | 'RightLeg'
  | 'RightFoot'
  | 'RightToeBase'
  | 'LeftHandThumb1' | 'LeftHandThumb2' | 'LeftHandThumb3'
  | 'LeftHandIndex1' | 'LeftHandIndex2' | 'LeftHandIndex3'
  | 'LeftHandMiddle1' | 'LeftHandMiddle2' | 'LeftHandMiddle3'
  | 'LeftHandRing1' | 'LeftHandRing2' | 'LeftHandRing3'
  | 'LeftHandPinky1' | 'LeftHandPinky2' | 'LeftHandPinky3'
  | 'RightHandThumb1' | 'RightHandThumb2' | 'RightHandThumb3'
  | 'RightHandIndex1' | 'RightHandIndex2' | 'RightHandIndex3'
  | 'RightHandMiddle1' | 'RightHandMiddle2' | 'RightHandMiddle3'
  | 'RightHandRing1' | 'RightHandRing2' | 'RightHandRing3'
  | 'RightHandPinky1' | 'RightHandPinky2' | 'RightHandPinky3';

const CANONICAL_BONES: ReadonlySet<string> = new Set<CanonicalBone>([
  'Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head',
  'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand',
  'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand',
  'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase',
  'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase',
  'LeftHandThumb1', 'LeftHandThumb2', 'LeftHandThumb3',
  'LeftHandIndex1', 'LeftHandIndex2', 'LeftHandIndex3',
  'LeftHandMiddle1', 'LeftHandMiddle2', 'LeftHandMiddle3',
  'LeftHandRing1', 'LeftHandRing2', 'LeftHandRing3',
  'LeftHandPinky1', 'LeftHandPinky2', 'LeftHandPinky3',
  'RightHandThumb1', 'RightHandThumb2', 'RightHandThumb3',
  'RightHandIndex1', 'RightHandIndex2', 'RightHandIndex3',
  'RightHandMiddle1', 'RightHandMiddle2', 'RightHandMiddle3',
  'RightHandRing1', 'RightHandRing2', 'RightHandRing3',
  'RightHandPinky1', 'RightHandPinky2', 'RightHandPinky3',
]);

// Case-insensitive lookup for ActorCore / AccuRIG / VRM / Unity humanoid names
const ALIAS_TO_CANONICAL: Record<string, CanonicalBone> = {
  // Mixamo lowercase
  hips: 'Hips',
  spine: 'Spine',
  spine1: 'Spine1',
  spine2: 'Spine2',
  neck: 'Neck',
  head: 'Head',
  leftshoulder: 'LeftShoulder',
  leftarm: 'LeftArm',
  leftforearm: 'LeftForeArm',
  lefthand: 'LeftHand',
  rightshoulder: 'RightShoulder',
  rightarm: 'RightArm',
  rightforearm: 'RightForeArm',
  righthand: 'RightHand',
  leftupleg: 'LeftUpLeg',
  leftleg: 'LeftLeg',
  leftfoot: 'LeftFoot',
  lefttoebase: 'LeftToeBase',
  rightupleg: 'RightUpLeg',
  rightleg: 'RightLeg',
  rightfoot: 'RightFoot',
  righttoebase: 'RightToeBase',
  // ActorCore / AccuRIG (e.g. misswegerer_manedwolf_01)
  hip: 'Hips',
  waist: 'Spine',
  spine01: 'Spine1',
  spine02: 'Spine2',
  necktwist01: 'Neck',
  l_clavicle: 'LeftShoulder',
  l_upperarm: 'LeftArm',
  l_forearm: 'LeftForeArm',
  l_hand: 'LeftHand',
  r_clavicle: 'RightShoulder',
  r_upperarm: 'RightArm',
  r_forearm: 'RightForeArm',
  r_hand: 'RightHand',
  l_thigh: 'LeftUpLeg',
  l_calf: 'LeftLeg',
  l_foot: 'LeftFoot',
  l_toebase: 'LeftToeBase',
  r_thigh: 'RightUpLeg',
  r_calf: 'RightLeg',
  r_foot: 'RightFoot',
  r_toebase: 'RightToeBase',
  l_thumb1: 'LeftHandThumb1', l_thumb2: 'LeftHandThumb2', l_thumb3: 'LeftHandThumb3',
  l_index1: 'LeftHandIndex1', l_index2: 'LeftHandIndex2', l_index3: 'LeftHandIndex3',
  l_mid1: 'LeftHandMiddle1', l_mid2: 'LeftHandMiddle2', l_mid3: 'LeftHandMiddle3',
  l_ring1: 'LeftHandRing1', l_ring2: 'LeftHandRing2', l_ring3: 'LeftHandRing3',
  l_pinky1: 'LeftHandPinky1', l_pinky2: 'LeftHandPinky2', l_pinky3: 'LeftHandPinky3',
  r_thumb1: 'RightHandThumb1', r_thumb2: 'RightHandThumb2', r_thumb3: 'RightHandThumb3',
  r_index1: 'RightHandIndex1', r_index2: 'RightHandIndex2', r_index3: 'RightHandIndex3',
  r_mid1: 'RightHandMiddle1', r_mid2: 'RightHandMiddle2', r_mid3: 'RightHandMiddle3',
  r_ring1: 'RightHandRing1', r_ring2: 'RightHandRing2', r_ring3: 'RightHandRing3',
  r_pinky1: 'RightHandPinky1', r_pinky2: 'RightHandPinky2', r_pinky3: 'RightHandPinky3',
  // Standard VRM / Unity Humanoid
  chest: 'Spine1',
  upperchest: 'Spine2',
  leftupperarm: 'LeftArm',
  leftlowerarm: 'LeftForeArm',
  rightupperarm: 'RightArm',
  rightlowerarm: 'RightForeArm',
  leftupperleg: 'LeftUpLeg',
  leftlowerleg: 'LeftLeg',
  lefttoes: 'LeftToeBase',
  rightupperleg: 'RightUpLeg',
  rightlowerleg: 'RightLeg',
  righttoes: 'RightToeBase',
};

/** Maps a raw bone name (Mixamo, ActorCore, VRM, Unity) to a canonical humanoid bone key, or null. */
export function canonicalizeBoneName(rawName: string): CanonicalBone | null {
  if (!rawName) return null;
  // Strip Mixamo prefix variants (mixamorig:, mixamorig1:, mixamorig_, mixamorig)
  const stripped = rawName.replace(/^mixamorig\d*[:_]?/i, '').trim();
  if (CANONICAL_BONES.has(stripped)) {
    return stripped as CanonicalBone;
  }
  // Handle VRM / VRoid `J_Bip_C_*`, `J_Bip_L_*`, `J_Bip_R_*` bone naming
  const vrmMatch = /^J_Bip_([CLR])_(.+)$/i.exec(stripped);
  if (vrmMatch) {
    const side = vrmMatch[1].toUpperCase();
    const rest = vrmMatch[2];
    const candidate = side === 'C' ? rest : `${side === 'L' ? 'Left' : 'Right'}${rest}`;
    if (CANONICAL_BONES.has(candidate)) return candidate as CanonicalBone;
    const candLower = candidate.toLowerCase();
    if (ALIAS_TO_CANONICAL[candLower]) return ALIAS_TO_CANONICAL[candLower];
  }
  const lower = stripped.toLowerCase();
  if (ALIAS_TO_CANONICAL[lower]) {
    return ALIAS_TO_CANONICAL[lower];
  }
  // Handle Mixamo fingers after lowercasing
  for (const c of CANONICAL_BONES) {
    if (c.toLowerCase() === lower) return c as CanonicalBone;
  }
  return null;
}

// Limb bones aligned from target rest pose (e.g. A-Pose) onto source rest pose (e.g. T-Pose)
const ALIGN_DIRECTION_PAIRS: Partial<Record<CanonicalBone, CanonicalBone>> = {
  LeftArm: 'LeftForeArm',
  LeftForeArm: 'LeftHand',
  LeftHand: 'LeftHandMiddle1',
  RightArm: 'RightForeArm',
  RightForeArm: 'RightHand',
  RightHand: 'RightHandMiddle1',
  LeftUpLeg: 'LeftLeg',
  LeftLeg: 'LeftFoot',
  LeftFoot: 'LeftToeBase',
  RightUpLeg: 'RightLeg',
  RightLeg: 'RightFoot',
  RightFoot: 'RightToeBase',
};

export interface ParsedAnimationSource {
  root: THREE.Object3D;
  clips: THREE.AnimationClip[];
  boneCount: number;
  durationSec: number;
  format: 'fbx' | 'glb' | 'gltf';
}

export interface InspectedAnimationMeta {
  format: 'fbx' | 'glb' | 'gltf';
  durationSec: number;
  boneCount: number;
  clipNames: string[];
}

function collectAllBones(root: THREE.Object3D): THREE.Bone[] {
  const seen = new Set<THREE.Bone>();
  const ordered: THREE.Bone[] = [];
  root.traverse((obj) => {
    if ((obj as THREE.Bone).isBone && !seen.has(obj as THREE.Bone)) {
      seen.add(obj as THREE.Bone);
      ordered.push(obj as THREE.Bone);
    }
  });
  return ordered;
}

function collectTopologicalNodes(root: THREE.Object3D): THREE.Object3D[] {
  const ordered: THREE.Object3D[] = [];
  const visit = (node: THREE.Object3D) => {
    ordered.push(node);
    for (const child of node.children) visit(child);
  };
  visit(root);
  return ordered;
}

function buildCanonicalBoneMap(root: THREE.Object3D): Map<CanonicalBone, THREE.Bone> {
  const map = new Map<CanonicalBone, THREE.Bone>();
  for (const bone of collectAllBones(root)) {
    const canon = canonicalizeBoneName(bone.name);
    if (canon && !map.has(canon)) {
      map.set(canon, bone);
    }
  }
  return map;
}

/**
 * Checks whether a target Three.js 3D scene has a compatible humanoid skeleton (Mixamo, ActorCore, VRM/Unity)
 * that can receive retargeted animations.
 */
export function hasCompatibleHumanoidRig(targetRoot: THREE.Object3D): boolean {
  const map = buildCanonicalBoneMap(targetRoot);
  return map.has('Hips') && map.has('LeftUpLeg') && map.has('RightUpLeg') && map.has('LeftArm') && map.has('RightArm');
}

function computeStandingFloorY(root: THREE.Object3D, bones: THREE.Bone[]): number {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const meshBox = new THREE.Box3();
  root.traverse((obj: any) => {
    if (!obj.isMesh || !obj.geometry) return;
    if (obj.geometry.boundingBox === null) obj.geometry.computeBoundingBox();
    if (!obj.geometry.boundingBox) return;
    meshBox.copy(obj.geometry.boundingBox).applyMatrix4(obj.matrixWorld);
    box.union(meshBox);
  });
  if (!box.isEmpty() && Number.isFinite(box.min.y)) {
    return box.min.y;
  }
  let minY = Infinity;
  const tmp = new THREE.Vector3();
  for (const b of bones) {
    b.getWorldPosition(tmp);
    if (tmp.y < minY) minY = tmp.y;
  }
  return Number.isFinite(minY) ? minY : 0;
}

function computeBoneWorldDir(
  boneMap: Map<CanonicalBone, THREE.Bone>,
  boneKey: CanonicalBone,
  childKey?: CanonicalBone
): THREE.Vector3 | null {
  const b = boneMap.get(boneKey);
  if (!b) return null;
  const h = new THREE.Vector3();
  const t = new THREE.Vector3();
  b.getWorldPosition(h);
  const child = childKey ? boneMap.get(childKey) : undefined;
  if (child) {
    child.getWorldPosition(t);
  } else {
    const firstChildBone = b.children.find((ch): ch is THREE.Bone => (ch as THREE.Bone).isBone);
    if (!firstChildBone) return null;
    firstChildBone.getWorldPosition(t);
  }
  const dir = t.sub(h);
  if (dir.lengthSq() < 1e-10) return null;
  return dir.normalize();
}

function computeRigSignature(targetRoot: THREE.Object3D): string {
  targetRoot.updateMatrixWorld(true);
  const boneMap = buildCanonicalBoneMap(targetRoot);
  const parts: string[] = [];
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  for (const key of ['Hips', 'Spine', 'LeftArm', 'LeftForeArm', 'RightArm', 'LeftUpLeg', 'LeftLeg', 'LeftFoot'] as CanonicalBone[]) {
    const b = boneMap.get(key);
    if (!b) continue;
    b.matrixWorld.decompose(p, q, s);
    parts.push(
      `${key}:${b.name}:${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}:${q.x.toFixed(2)},${q.y.toFixed(2)},${q.z.toFixed(2)},${q.w.toFixed(2)}`
    );
  }
  return parts.join('|');
}

function snapshotTransforms(root: THREE.Object3D): Map<THREE.Object3D, { pos: THREE.Vector3; quat: THREE.Quaternion; scale: THREE.Vector3 }> {
  const snap = new Map<THREE.Object3D, { pos: THREE.Vector3; quat: THREE.Quaternion; scale: THREE.Vector3 }>();
  root.traverse((o) => {
    snap.set(o, {
      pos: o.position.clone(),
      quat: o.quaternion.clone(),
      scale: o.scale.clone(),
    });
  });
  return snap;
}

function restoreTransforms(snap: Map<THREE.Object3D, { pos: THREE.Vector3; quat: THREE.Quaternion; scale: THREE.Vector3 }>): void {
  for (const [o, t] of snap.entries()) {
    o.position.copy(t.pos);
    o.quaternion.copy(t.quat);
    o.scale.copy(t.scale);
  }
}

/**
 * Retargets a single `THREE.AnimationClip` from `sourceRoot` (e.g. Mixamo FBX) onto `targetRoot`
 * (e.g. Tripo A-Pose Mixamo GLB or ActorCore GLB) using world-space rest-pose deltas + A->T alignment
 * + proportional hip-height translation scaling.
 *
 * Returns `null` if the skeletons share too few recognizable humanoid bones.
 */
export function retargetClipToTarget(
  sourceRoot: THREE.Object3D,
  sourceClip: THREE.AnimationClip,
  targetRoot: THREE.Object3D,
  outputClipName: string,
  opts?: { sampleRate?: number }
): THREE.AnimationClip | null {
  const srcSnap = snapshotTransforms(sourceRoot);
  const tgtSnap = snapshotTransforms(targetRoot);

  try {
    sourceRoot.updateMatrixWorld(true);
    targetRoot.updateMatrixWorld(true);

    const srcMap = buildCanonicalBoneMap(sourceRoot);
    const tgtMap = buildCanonicalBoneMap(targetRoot);

    const mappedPairs: Array<{ canon: CanonicalBone; src: THREE.Bone; tgt: THREE.Bone }> = [];
    for (const [canon, srcBone] of srcMap.entries()) {
      const tgtBone = tgtMap.get(canon);
      if (tgtBone) {
        mappedPairs.push({ canon, src: srcBone, tgt: tgtBone });
      }
    }

    const srcHips = srcMap.get('Hips');
    const tgtHips = tgtMap.get('Hips');
    if (!srcHips || !tgtHips || mappedPairs.length < 6) {
      return null;
    }

    const tgtByBone = new Map<THREE.Object3D, { canon: CanonicalBone; src: THREE.Bone; tgt: THREE.Bone }>();
    for (const pair of mappedPairs) {
      tgtByBone.set(pair.tgt, pair);
    }

    // World-space rest rotations of source & target bones
    const srcRestWorldQuat = new Map<CanonicalBone, THREE.Quaternion>();
    const tgtRestWorldQuat = new Map<THREE.Object3D, THREE.Quaternion>();
    const tgtRestLocalQuat = new Map<THREE.Object3D, THREE.Quaternion>();

    for (const pair of mappedPairs) {
      const sq = new THREE.Quaternion();
      pair.src.getWorldQuaternion(sq);
      srcRestWorldQuat.set(pair.canon, sq.normalize());
    }
    const tgtTopo = collectTopologicalNodes(targetRoot);
    for (const node of tgtTopo) {
      const wq = new THREE.Quaternion();
      node.getWorldQuaternion(wq);
      tgtRestWorldQuat.set(node, wq.normalize());
      tgtRestLocalQuat.set(node, node.quaternion.clone().normalize());
    }

    // Compute A-Pose -> T-Pose world-space alignment rotation Q_align per canonical limb bone
    const qAlignByCanon = new Map<CanonicalBone, THREE.Quaternion>();
    for (const [boneKey, childKey] of Object.entries(ALIGN_DIRECTION_PAIRS) as Array<[CanonicalBone, CanonicalBone]>) {
      if (!srcMap.has(boneKey) || !tgtMap.has(boneKey)) continue;
      const dS = computeBoneWorldDir(srcMap, boneKey, childKey);
      const dT = computeBoneWorldDir(tgtMap, boneKey, childKey);
      if (dS && dT) {
        const qAlign = new THREE.Quaternion().setFromUnitVectors(dT, dS);
        qAlignByCanon.set(boneKey, qAlign);
      }
    }

    // Fingers inherit parent hand's A->T alignment
    const leftHandAlign =
      qAlignByCanon.get('LeftHand') ?? qAlignByCanon.get('LeftForeArm') ?? new THREE.Quaternion();
    const rightHandAlign =
      qAlignByCanon.get('RightHand') ?? qAlignByCanon.get('RightForeArm') ?? new THREE.Quaternion();

    const tgtRefWorldQuat = new Map<THREE.Object3D, THREE.Quaternion>();
    for (const pair of mappedPairs) {
      let qAl: THREE.Quaternion;
      if (qAlignByCanon.has(pair.canon)) {
        qAl = qAlignByCanon.get(pair.canon)!;
      } else if (pair.canon.startsWith('LeftHand') && pair.canon !== 'LeftHand') {
        qAl = leftHandAlign;
      } else if (pair.canon.startsWith('RightHand') && pair.canon !== 'RightHand') {
        qAl = rightHandAlign;
      } else {
        qAl = new THREE.Quaternion();
      }
      const restW = tgtRestWorldQuat.get(pair.tgt) ?? new THREE.Quaternion();
      tgtRefWorldQuat.set(pair.tgt, qAl.clone().multiply(restW).normalize());
    }

    // Standing hip heights for proportional root translation scaling (cancels cm vs m differences too!)
    const srcBones = collectAllBones(sourceRoot);
    const tgtBones = collectAllBones(targetRoot);
    const srcHipsRestW = new THREE.Vector3();
    const tgtHipsRestW = new THREE.Vector3();
    srcHips.getWorldPosition(srcHipsRestW);
    tgtHips.getWorldPosition(tgtHipsRestW);

    const srcFloorY = computeStandingFloorY(sourceRoot, srcBones);
    const tgtFloorY = computeStandingFloorY(targetRoot, tgtBones);
    const srcHipH = Math.max(1e-4, srcHipsRestW.y - srcFloorY);
    const tgtHipH = Math.max(1e-4, tgtHipsRestW.y - tgtFloorY);
    const hipScale = tgtHipH / srcHipH;

    // Target Hips parent world matrix inverse (for converting world position -> tgtHips.position)
    const tgtHipsParentInv = new THREE.Matrix4();
    if (tgtHips.parent) {
      tgtHips.parent.updateMatrixWorld(true);
      tgtHipsParentInv.copy(tgtHips.parent.matrixWorld).invert();
    }

    // Build uniform sample times matching source clip duration
    const duration = Math.max(0.033, sourceClip.duration || 0.033);
    const fps = opts?.sampleRate ?? 30;
    const frameCount = Math.max(2, Math.min(600, Math.round(duration * fps) + 1));
    const times = new Float32Array(frameCount);
    for (let i = 0; i < frameCount; i++) {
      times[i] = i === frameCount - 1 ? duration : (i / (frameCount - 1)) * duration;
    }

    // Prepare output buffers
    const quatBuffers = new Map<THREE.Bone, Float32Array>();
    const prevQuats = new Map<THREE.Bone, THREE.Quaternion>();
    for (const pair of mappedPairs) {
      quatBuffers.set(pair.tgt, new Float32Array(frameCount * 4));
    }
    const hipsPosBuf = new Float32Array(frameCount * 3);

    // Sample source animation frame-by-frame
    const mixer = new THREE.AnimationMixer(sourceRoot);
    const action = mixer.clipAction(sourceClip);
    action.reset();
    action.enabled = true;
    action.setEffectiveWeight(1);
    action.play();

    const tmpSrcWQuat = new THREE.Quaternion();
    const tmpDeltaQ = new THREE.Quaternion();
    const tmpDesiredW = new THREE.Quaternion();
    const tmpLocalQ = new THREE.Quaternion();
    const tmpSrcHipsCur = new THREE.Vector3();
    const tmpTgtHipsW = new THREE.Vector3();
    const tmpTgtHipsLocal = new THREE.Vector3();

    const posedWorldQuat = new Map<THREE.Object3D, THREE.Quaternion>();

    for (let fi = 0; fi < frameCount; fi++) {
      mixer.setTime(times[fi]);
      sourceRoot.updateMatrixWorld(true);
      posedWorldQuat.clear();

      for (const node of tgtTopo) {
        const parentW = node.parent ? posedWorldQuat.get(node.parent) : undefined;
        const pair = tgtByBone.get(node);

        if (pair) {
          pair.src.getWorldQuaternion(tmpSrcWQuat).normalize();
          const srcRestInv = srcRestWorldQuat.get(pair.canon)!.clone().invert();
          tmpDeltaQ.copy(tmpSrcWQuat).multiply(srcRestInv);
          tmpDesiredW.copy(tmpDeltaQ).multiply(tgtRefWorldQuat.get(pair.tgt)!).normalize();

          if (parentW) {
            tmpLocalQ.copy(parentW).invert().multiply(tmpDesiredW).normalize();
          } else {
            tmpLocalQ.copy(tmpDesiredW);
          }

          // Quaternion anti-flip for smooth SLERP
          const prevQ = prevQuats.get(pair.tgt);
          if (prevQ && prevQ.dot(tmpLocalQ) < 0) {
            tmpLocalQ.set(-tmpLocalQ.x, -tmpLocalQ.y, -tmpLocalQ.z, -tmpLocalQ.w);
          }
          prevQuats.set(pair.tgt, tmpLocalQ.clone());

          const buf = quatBuffers.get(pair.tgt)!;
          const off = fi * 4;
          buf[off] = tmpLocalQ.x;
          buf[off + 1] = tmpLocalQ.y;
          buf[off + 2] = tmpLocalQ.z;
          buf[off + 3] = tmpLocalQ.w;

          posedWorldQuat.set(node, tmpDesiredW.clone());

          if (pair.tgt === tgtHips) {
            srcHips.getWorldPosition(tmpSrcHipsCur);
            tmpTgtHipsW
              .copy(tmpSrcHipsCur)
              .sub(srcHipsRestW)
              .multiplyScalar(hipScale)
              .add(tgtHipsRestW);
            tmpTgtHipsLocal.copy(tmpTgtHipsW).applyMatrix4(tgtHipsParentInv);
            const poff = fi * 3;
            hipsPosBuf[poff] = tmpTgtHipsLocal.x;
            hipsPosBuf[poff + 1] = tmpTgtHipsLocal.y;
            hipsPosBuf[poff + 2] = tmpTgtHipsLocal.z;
          }
        } else {
          const restLocal = tgtRestLocalQuat.get(node)!;
          if (parentW) {
            posedWorldQuat.set(node, parentW.clone().multiply(restLocal).normalize());
          } else {
            posedWorldQuat.set(node, restLocal.clone());
          }
        }
      }
    }

    mixer.stopAllAction();
    mixer.uncacheRoot(sourceRoot);

    const tracks: THREE.KeyframeTrack[] = [];
    const tgtHipsTrackNode = THREE.PropertyBinding.sanitizeNodeName(tgtHips.name);
    tracks.push(new THREE.VectorKeyframeTrack(`${tgtHipsTrackNode}.position`, times, hipsPosBuf));
    for (const pair of mappedPairs) {
      const buf = quatBuffers.get(pair.tgt)!;
      const trackNode = THREE.PropertyBinding.sanitizeNodeName(pair.tgt.name);
      tracks.push(new THREE.QuaternionKeyframeTrack(`${trackNode}.quaternion`, times, buf));
    }

    return new THREE.AnimationClip(outputClipName, duration, tracks);
  } finally {
    restoreTransforms(srcSnap);
    sourceRoot.updateMatrixWorld(true);
    restoreTransforms(tgtSnap);
    targetRoot.updateMatrixWorld(true);
  }
}

// ---------------------------------------------------------------------------
// Asset loading & caching for FBX and GLB animation assets
// ---------------------------------------------------------------------------

const sourceCache = new Map<string, Promise<ParsedAnimationSource | null>>();
const retargetedClipCache = new Map<string, Promise<THREE.AnimationClip[]>>();

export function invalidateAnimationCache(assetRef?: string): void {
  if (!assetRef) {
    sourceCache.clear();
    retargetedClipCache.clear();
    return;
  }
  sourceCache.delete(assetRef);
  for (const key of Array.from(retargetedClipCache.keys())) {
    if (key.includes(`::${assetRef}::`)) {
      retargetedClipCache.delete(key);
    }
  }
}

async function loadBinaryBuffer(ref: string): Promise<ArrayBuffer | null> {
  if (!ref) return null;
  if (isDirectUrl(ref)) {
    const res = await fetch(ref);
    if (!res.ok) return null;
    return await res.arrayBuffer();
  }
  const blob = await getAssetBlob(ref);
  if (!blob) return null;
  return await blob.arrayBuffer();
}

export async function parseAnimationBuffer(
  buffer: ArrayBuffer,
  fileNameHint?: string
): Promise<ParsedAnimationSource | null> {
  const lowerName = (fileNameHint || '').toLowerCase();
  const looksGlb = isGlbBytes(buffer) || lowerName.endsWith('.glb') || lowerName.endsWith('.gltf');
  const looksFbx = !looksGlb && (isFbxBytes(buffer) || lowerName.endsWith('.fbx'));

  if (looksGlb) {
    return await new Promise<ParsedAnimationSource | null>((resolve) => {
      createGLTFLoader().parse(
        buffer,
        '',
        (gltf) => {
          const clips = gltf.animations || [];
          const bones = collectAllBones(gltf.scene);
          const durationSec = clips.reduce((max, c) => Math.max(max, c.duration || 0), 0);
          resolve({
            root: gltf.scene,
            clips,
            boneCount: bones.length,
            durationSec,
            format: lowerName.endsWith('.gltf') ? 'gltf' : 'glb',
          });
        },
        (err) => {
          console.warn('[retargetAnimation] GLB parse error:', err);
          resolve(null);
        }
      );
    });
  }

  if (looksFbx) {
    try {
      const loader = new FBXLoader();
      const fbxGroup = loader.parse(buffer, '');
      const clips = (fbxGroup.animations || []) as THREE.AnimationClip[];
      const bones = collectAllBones(fbxGroup);
      const durationSec = clips.reduce((max, c) => Math.max(max, c.duration || 0), 0);
      return {
        root: fbxGroup,
        clips,
        boneCount: bones.length,
        durationSec,
        format: 'fbx',
      };
    } catch (err) {
      console.warn('[retargetAnimation] FBX parse error:', err);
      return null;
    }
  }

  return null;
}

/** Inspects an uploaded FBX/GLB buffer to extract duration, bone count, and clip names for AssetManager metadata. */
export async function inspectAnimationAssetBuffer(
  buffer: ArrayBuffer,
  fileName: string
): Promise<InspectedAnimationMeta | null> {
  const parsed = await parseAnimationBuffer(buffer, fileName);
  if (!parsed || parsed.clips.length === 0 || parsed.boneCount === 0) return null;
  return {
    format: parsed.format,
    durationSec: Math.round(parsed.durationSec * 100) / 100,
    boneCount: parsed.boneCount,
    clipNames: parsed.clips.map((c) => c.name || 'Animation'),
  };
}

export function loadParsedAnimationSource(
  assetRef: string,
  fileNameHint?: string
): Promise<ParsedAnimationSource | null> {
  const existing = sourceCache.get(assetRef);
  if (existing) return existing;
  const promise = (async () => {
    try {
      const buf = await loadBinaryBuffer(assetRef);
      if (!buf) return null;
      return await parseAnimationBuffer(buf, fileNameHint);
    } catch (err) {
      console.warn('[retargetAnimation] Failed to load animation asset:', assetRef, err);
      return null;
    }
  })();
  sourceCache.set(assetRef, promise);
  return promise;
}

/**
 * Retargets all global `animation_3d` assets onto `targetRoot` and returns newly retargeted
 * `THREE.AnimationClip`s (cached per `(rigSignature, assetRef, assetName)`).
 * Gracefully returns `[]` for unrigged or non-humanoid models.
 */
export async function buildRetargetedClipsForModel(
  targetRoot: THREE.Object3D,
  animationAssets: ReadonlyArray<AssetItem>
): Promise<THREE.AnimationClip[]> {
  if (!animationAssets || animationAssets.length === 0) return [];
  if (!hasCompatibleHumanoidRig(targetRoot)) return [];

  const rigSig = computeRigSignature(targetRoot);
  const out: THREE.AnimationClip[] = [];

  for (const asset of animationAssets) {
    if (asset.category !== 'animation_3d' || !asset.fileUrl) continue;
    const cacheKey = `${rigSig}::${asset.fileUrl}::${asset.name}`;
    let clipPromise = retargetedClipCache.get(cacheKey);
    if (!clipPromise) {
      clipPromise = (async () => {
        const fmtHint = asset.animationMeta?.format ? `.${asset.animationMeta.format}` : '.fbx';
        const src = await loadParsedAnimationSource(asset.fileUrl!, `${asset.name}${fmtHint}`);
        if (!src || src.clips.length === 0) return [];

        const generated: THREE.AnimationClip[] = [];
        if (src.clips.length === 1) {
          const clipName = makeGlobalAnimClipName(asset.id, asset.name);
          const retargeted = retargetClipToTarget(src.root, src.clips[0], targetRoot, clipName);
          if (retargeted) generated.push(retargeted);
        } else {
          for (let i = 0; i < src.clips.length; i++) {
            const sc = src.clips[i];
            const subLabel =
              sc.name && sc.name !== 'mixamo.com' ? `${asset.name} · ${sc.name}` : `${asset.name} #${i + 1}`;
            const clipName = makeGlobalAnimClipName(`${asset.id}_${i}`, subLabel);
            const retargeted = retargetClipToTarget(src.root, sc, targetRoot, clipName);
            if (retargeted) generated.push(retargeted);
          }
        }
        return generated;
      })();
      retargetedClipCache.set(cacheKey, clipPromise);
    }

    const generated = await clipPromise;
    out.push(...generated.map((c) => c.clone()));
  }

  return out;
}
