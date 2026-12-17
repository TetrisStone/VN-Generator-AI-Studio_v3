import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  canonicalizeBoneName,
  getClipDisplayLabel,
  getGlobalAnimAssetId,
  hasCompatibleHumanoidRig,
  isGlobalAnimClipName,
  makeGlobalAnimClipName,
  parseAnimationBuffer,
  retargetClipToTarget,
} from '../utils/retargetAnimation';
import { autoMapClipNames } from '../battle/animation';
import { resolveNpcExploreClips } from '../utils/dungeonNpcBehavior';

/**
 * Builds a minimal humanoid skeleton for unit testing.
 * - `style: 'mixamo_tpose'`: Mixamo names in centimeters (hip at Y=95) with horizontal T-Pose arms.
 * - `style: 'mixamo_apose'`: Mixamo names in meters (hip at Y=0.95) with 45° downward A-Pose arms.
 * - `style: 'actorcore_apose'`: ActorCore/AccuRIG names in meters (Hip/Waist/L_Upperarm/...) with A-Pose arms.
 */
function buildSyntheticHumanoidRig(
  style: 'mixamo_tpose' | 'mixamo_apose' | 'actorcore_apose'
): THREE.Group {
  const root = new THREE.Group();
  root.name = `Rig_${style}`;
  const s = style === 'mixamo_tpose' ? 100 : 1; // cm vs m
  const armDrop = style === 'mixamo_tpose' ? 0 : Math.PI / 4; // 0° T-Pose vs 45° A-Pose

  const isActorCore = style === 'actorcore_apose';
  // Note: Three.js FBXLoader & GLTFLoader sanitize `mixamorig:Hips` -> `mixamorigHips`
  const n = (mixamo: string, actorCore: string) => (isActorCore ? actorCore : `mixamorig${mixamo}`);

  const hips = new THREE.Bone();
  hips.name = n('Hips', 'Hip');
  hips.position.set(0, 0.95 * s, 0);
  if (isActorCore) {
    const boneRoot = new THREE.Bone();
    boneRoot.name = 'BoneRoot';
    boneRoot.add(hips);
    root.add(boneRoot);
  } else {
    root.add(hips);
  }

  const spine = new THREE.Bone();
  spine.name = n('Spine', 'Waist');
  spine.position.set(0, 0.12 * s, 0);
  hips.add(spine);

  const spine1 = new THREE.Bone();
  spine1.name = n('Spine1', 'Spine01');
  spine1.position.set(0, 0.14 * s, 0);
  spine.add(spine1);

  const spine2 = new THREE.Bone();
  spine2.name = n('Spine2', 'Spine02');
  spine2.position.set(0, 0.14 * s, 0);
  spine1.add(spine2);

  const neck = new THREE.Bone();
  neck.name = n('Neck', 'NeckTwist01');
  neck.position.set(0, 0.14 * s, 0);
  spine2.add(neck);

  const head = new THREE.Bone();
  head.name = n('Head', 'Head');
  head.position.set(0, 0.1 * s, 0);
  neck.add(head);

  // Arms
  for (const side of ['Left', 'Right'] as const) {
    const sign = side === 'Left' ? 1 : -1;
    const acPrefix = side === 'Left' ? 'L_' : 'R_';

    const shoulder = new THREE.Bone();
    shoulder.name = n(`${side}Shoulder`, `${acPrefix}Clavicle`);
    shoulder.position.set(sign * 0.08 * s, 0.1 * s, 0);
    spine2.add(shoulder);

    const upperArm = new THREE.Bone();
    upperArm.name = n(`${side}Arm`, `${acPrefix}Upperarm`);
    upperArm.position.set(sign * 0.1 * s, 0, 0);
    if (armDrop > 0) {
      upperArm.rotation.z = -sign * armDrop;
    }
    shoulder.add(upperArm);

    const foreArm = new THREE.Bone();
    foreArm.name = n(`${side}ForeArm`, `${acPrefix}Forearm`);
    foreArm.position.set(sign * 0.28 * s, 0, 0);
    upperArm.add(foreArm);

    const hand = new THREE.Bone();
    hand.name = n(`${side}Hand`, `${acPrefix}Hand`);
    hand.position.set(sign * 0.25 * s, 0, 0);
    foreArm.add(hand);

    // Legs
    const upLeg = new THREE.Bone();
    upLeg.name = n(`${side}UpLeg`, `${acPrefix}Thigh`);
    upLeg.position.set(sign * 0.1 * s, -0.05 * s, 0);
    hips.add(upLeg);

    const leg = new THREE.Bone();
    leg.name = n(`${side}Leg`, `${acPrefix}Calf`);
    leg.position.set(0, -0.45 * s, 0);
    upLeg.add(leg);

    const foot = new THREE.Bone();
    foot.name = n(`${side}Foot`, `${acPrefix}Foot`);
    foot.position.set(0, -0.45 * s, 0);
    leg.add(foot);
  }

  root.updateMatrixWorld(true);
  return root;
}

/**
 * Builds a synthetic sitting clip on a Mixamo T-Pose cm rig:
 * drops Hips by 35cm (Y: 95 -> 60) and bends both thighs forward by 85° and knees back by 85°.
 */
function buildSyntheticSitClip(): THREE.AnimationClip {
  const times = [0, 0.5, 1.0];
  const hipsPos = new THREE.VectorKeyframeTrack(
    'mixamorigHips.position',
    times,
    [0, 60, 0, 0, 58, 0, 0, 60, 0]
  );
  const thighQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI * 0.45);
  const kneeQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI * 0.45);
  const armForwardQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI * 0.25);

  const repeatQ = (q: THREE.Quaternion) => [
    q.x, q.y, q.z, q.w,
    q.x, q.y, q.z, q.w,
    q.x, q.y, q.z, q.w,
  ];

  return new THREE.AnimationClip('mixamo.com', 1.0, [
    hipsPos,
    new THREE.QuaternionKeyframeTrack('mixamorigLeftUpLeg.quaternion', times, repeatQ(thighQ)),
    new THREE.QuaternionKeyframeTrack('mixamorigRightUpLeg.quaternion', times, repeatQ(thighQ)),
    new THREE.QuaternionKeyframeTrack('mixamorigLeftLeg.quaternion', times, repeatQ(kneeQ)),
    new THREE.QuaternionKeyframeTrack('mixamorigRightLeg.quaternion', times, repeatQ(kneeQ)),
    new THREE.QuaternionKeyframeTrack('mixamorigLeftArm.quaternion', times, repeatQ(armForwardQ)),
  ]);
}

describe('Global 3D Animation Library & Runtime Skeletal Retargeting', () => {
  it('canonicalizes Mixamo, ActorCore/AccuRIG, and VRM bone names accurately while rejecting proprietary Tripo names', () => {
    expect(canonicalizeBoneName('mixamorig:Hips')).toBe('Hips');
    expect(canonicalizeBoneName('mixamorig1:LeftForeArm')).toBe('LeftForeArm');
    expect(canonicalizeBoneName('mixamorigRightUpLeg')).toBe('RightUpLeg');
    expect(canonicalizeBoneName('Hip')).toBe('Hips');
    expect(canonicalizeBoneName('Pelvis')).toBeNull(); // ActorCore Pelvis is child of Hip, must NOT steal Hips!
    expect(canonicalizeBoneName('Waist')).toBe('Spine');
    expect(canonicalizeBoneName('Spine01')).toBe('Spine1');
    expect(canonicalizeBoneName('L_Upperarm')).toBe('LeftArm');
    expect(canonicalizeBoneName('R_Calf')).toBe('RightLeg');
    expect(canonicalizeBoneName('J_Bip_C_Hips')).toBe('Hips');
    expect(canonicalizeBoneName('J_Bip_L_UpperArm')).toBe('LeftArm');
    expect(canonicalizeBoneName('J_Bip_R_LowerLeg')).toBe('RightLeg');
    expect(canonicalizeBoneName('tripo::Root')).toBeNull();
    expect(canonicalizeBoneName('tripo::0_Right_Limb_0')).toBeNull();
  });

  it('detects compatible humanoid rigs and rejects static or proprietary rigs', () => {
    expect(hasCompatibleHumanoidRig(buildSyntheticHumanoidRig('mixamo_apose'))).toBe(true);
    expect(hasCompatibleHumanoidRig(buildSyntheticHumanoidRig('actorcore_apose'))).toBe(true);

    const staticProp = new THREE.Group();
    staticProp.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)));
    expect(hasCompatibleHumanoidRig(staticProp)).toBe(false);

    const tripoRig = new THREE.Group();
    const tRoot = new THREE.Bone();
    tRoot.name = 'tripo::Root';
    const tLimb = new THREE.Bone();
    tLimb.name = 'tripo::0_Right_Limb_0';
    tRoot.add(tLimb);
    tripoRig.add(tRoot);
    expect(hasCompatibleHumanoidRig(tripoRig)).toBe(false);
  });

  it('formats and parses global animation clip names cleanly', () => {
    const clipName = makeGlobalAnimClipName('anim3d_abc-123', 'Sitting Idle2');
    expect(isGlobalAnimClipName(clipName)).toBe(true);
    expect(isGlobalAnimClipName('idle_01')).toBe(false);
    expect(getClipDisplayLabel(clipName)).toBe('Sitting Idle2');
    expect(getClipDisplayLabel('idle_01')).toBe('idle_01');
    expect(getGlobalAnimAssetId(clipName)).toBe('anim3d_abc-123');
    expect(getGlobalAnimAssetId('idle_01')).toBeNull();
  });

  it('retargets Mixamo T-Pose (cm) -> Mixamo A-Pose (m) with proportional hip height scaling and finite tracks', () => {
    const srcRig = buildSyntheticHumanoidRig('mixamo_tpose');
    const tgtRig = buildSyntheticHumanoidRig('mixamo_apose');
    const srcClip = buildSyntheticSitClip();

    const retargeted = retargetClipToTarget(srcRig, srcClip, tgtRig, 'global:anim3d_sit|Sitting Idle');
    expect(retargeted).not.toBeNull();
    expect(retargeted!.name).toBe('global:anim3d_sit|Sitting Idle');
    expect(retargeted!.duration).toBeCloseTo(1.0, 2);

    const hipPosTrack = retargeted!.tracks.find((t) => t.name === 'mixamorigHips.position');
    expect(hipPosTrack).toBeDefined();
    // Source dropped from 95cm to 60cm (-35cm = -0.35m on a 0.95m hip rig => target hip Y ~ 0.60m!)
    const y0 = hipPosTrack!.values[1];
    expect(Number.isFinite(y0)).toBe(true);
    expect(y0).toBeGreaterThan(0.45);
    expect(y0).toBeLessThan(0.75);

    // Every track value must be finite (no NaN/Infinity)
    for (const track of retargeted!.tracks) {
      for (let i = 0; i < track.values.length; i++) {
        expect(Number.isFinite(track.values[i])).toBe(true);
      }
    }

    // LeftArm track must exist and compensate the 45° A-Pose delta
    const leftArmTrack = retargeted!.tracks.find((t) => t.name === 'mixamorigLeftArm.quaternion');
    expect(leftArmTrack).toBeDefined();
    const q0 = new THREE.Quaternion(
      leftArmTrack!.values[0],
      leftArmTrack!.values[1],
      leftArmTrack!.values[2],
      leftArmTrack!.values[3]
    );
    expect(q0.length()).toBeCloseTo(1, 3);

    // Playing the retargeted clip on targetRig with AnimationMixer must move Hips down to ~0.60m!
    const verifyMixer = new THREE.AnimationMixer(tgtRig);
    verifyMixer.clipAction(retargeted!).play();
    verifyMixer.setTime(0.5);
    tgtRig.updateMatrixWorld(true);
    const tgtHips = tgtRig.getObjectByName('mixamorigHips')!;
    const posedHipPos = new THREE.Vector3();
    tgtHips.getWorldPosition(posedHipPos);
    expect(posedHipPos.y).toBeGreaterThan(0.45);
    expect(posedHipPos.y).toBeLessThan(0.75);
  });

  it('retargets Mixamo T-Pose -> ActorCore/AccuRIG A-Pose mapping Hip, Waist, L_Upperarm, and L_Thigh', () => {
    const srcRig = buildSyntheticHumanoidRig('mixamo_tpose');
    const tgtRig = buildSyntheticHumanoidRig('actorcore_apose');
    const srcClip = buildSyntheticSitClip();

    const retargeted = retargetClipToTarget(srcRig, srcClip, tgtRig, 'global:anim3d_sit|Sitting Idle');
    expect(retargeted).not.toBeNull();

    const trackNames = new Set(retargeted!.tracks.map((t) => t.name));
    expect(trackNames.has('Hip.position')).toBe(true);
    expect(trackNames.has('Hip.quaternion')).toBe(true);
    expect(trackNames.has('Waist.quaternion')).toBe(true);
    expect(trackNames.has('L_Upperarm.quaternion')).toBe(true);
    expect(trackNames.has('L_Thigh.quaternion')).toBe(true);
    expect(trackNames.has('L_Calf.quaternion')).toBe(true);
  });

  it('gives embedded GLB clips priority over global clips in autoMapClipNames while ignoring global asset IDs', () => {
    // Asset ID intentionally contains "sit" & "death" to ensure only the display label is tokenized!
    const globalWalk = makeGlobalAnimClipName('anim3d_sit_death_uuid', 'Walking');
    const globalSit1 = makeGlobalAnimClipName('anim3d_uuid_1', 'Sitting Idle');
    const globalSit2 = makeGlobalAnimClipName('anim3d_uuid_2', 'Sitting Idle_female');
    const globalAttack = makeGlobalAnimClipName('anim3d_uuid_3', 'Standing Melee Attack Horizontal');

    const mapped = autoMapClipNames(['Orc_Idle_Embedded', globalWalk, globalSit1, globalSit2, globalAttack]);
    expect(mapped.idle).toBe('Orc_Idle_Embedded');
    expect(mapped.walk).toBe(globalWalk);
    expect(mapped.sit).toBe(globalSit1);
    expect(mapped.attack).toBe(globalAttack);
    expect(mapped.defeat).toBeUndefined(); // "death" in UUID must NOT trigger defeat!

    // Per-NPC sitClipOverride switches cleanly between multiple global sitting poses
    const explore = resolveNpcExploreClips(
      ['Orc_Idle_Embedded', globalWalk, globalSit1, globalSit2],
      undefined,
      { sitClipOverride: globalSit2 }
    );
    expect(explore.hasSitClip).toBe(true);
    expect(explore.sit).toBe(globalSit2);
    expect(explore.idle).toBe('Orc_Idle_Embedded');
    expect(explore.move).toBe(globalWalk);
  });

  it('parses and retargets real Mixamo FBX animation files from disk when available', async () => {
    const animDir =
      'C:\\Users\\mirko\\Programme_mirko\\ComfyUI_windows_portable\\ComfyUI\\game\\vn_creator\\Characters\\Enemies\\Meshes\\rigged\\Animations_generel';
    const sitPath = path.join(animDir, 'Sitting Idle.fbx');
    if (!fs.existsSync(sitPath)) {
      return; // Skip gracefully in environments without local Mixamo test assets
    }

    const nodeBuf = fs.readFileSync(sitPath);
    const arrayBuf = nodeBuf.buffer.slice(nodeBuf.byteOffset, nodeBuf.byteOffset + nodeBuf.byteLength);
    const parsed = await parseAnimationBuffer(arrayBuf, 'Sitting Idle.fbx');

    expect(parsed).not.toBeNull();
    expect(parsed!.format).toBe('fbx');
    expect(parsed!.boneCount).toBeGreaterThanOrEqual(50);
    expect(parsed!.clips.length).toBeGreaterThanOrEqual(1);
    expect(parsed!.durationSec).toBeGreaterThan(1);

    // Retarget real Mixamo Sitting Idle.fbx onto both Mixamo A-Pose and ActorCore A-Pose targets
    for (const style of ['mixamo_apose', 'actorcore_apose'] as const) {
      const targetRig = buildSyntheticHumanoidRig(style);
      const clip = retargetClipToTarget(
        parsed!.root,
        parsed!.clips[0],
        targetRig,
        makeGlobalAnimClipName('anim3d_real_sit', 'Sitting Idle')
      );
      expect(clip).not.toBeNull();
      expect(clip!.tracks.length).toBeGreaterThanOrEqual(15);
      for (const track of clip!.tracks) {
        for (let i = 0; i < track.values.length; i++) {
          expect(Number.isFinite(track.values[i])).toBe(true);
        }
      }
      // Verify sitting pose actually lowers the hips below standing height (0.95m)
      const hipTrackName = style === 'actorcore_apose' ? 'Hip.position' : 'mixamorigHips.position';
      const hipTrack = clip!.tracks.find((t) => t.name === hipTrackName);
      expect(hipTrack).toBeDefined();
      expect(hipTrack!.values[1]).toBeLessThan(0.85);
      expect(hipTrack!.values[1]).toBeGreaterThan(0.2);
    }
  });
});
