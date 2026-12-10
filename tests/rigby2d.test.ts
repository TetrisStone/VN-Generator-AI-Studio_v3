import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import JSZip from 'jszip';
import { EMOTION_ENUM } from '../services/geminiService';
import {
  computeSkeletonBounds,
  inspectRigbyBlob,
  repairMismatchedSlotTimelines,
  resolveRigbyEmotionAnimation,
  resolveRigbyTalkAnimation,
} from '../utils/rigbyLoader';
import { AnimationState, Pose, Skeleton } from '../utils/rigby/core/index.js';
import { hasPortraitImage, parseDialogueSegments } from '../utils/vnStage';
import {
  getSegmentsTotalLength,
  isOffsetInSpeech,
  sliceDialogueSegments,
} from '../utils/useDialogueTypewriter';

const ELARA_ANIMATIONS = [
  'breathe',
  'talk',
  'breathe_talk',
  'thinking',
  'breathe_thinking',
  'breathe_thinking_talk',
  'surprised',
  'breathe_surprised',
  'embarrassed',
  'breathe_embarrassed',
  'smile',
  'breathe_smile',
  'sad',
  'breathe_sad',
  'angry',
  'breathe_angry',
  'pout',
  'breathe_pout',
];

describe('Rigby2D emotion mapping & pout support', () => {
  it('includes pout in EMOTION_ENUM', () => {
    expect(EMOTION_ENUM).toContain('pout');
    expect(EMOTION_ENUM).toContain('worried');
  });

  it('maps all 10 VN emotions cleanly onto Elara animations (worried -> breathe_sad, pout -> breathe_pout)', () => {
    expect(resolveRigbyEmotionAnimation('idle', ELARA_ANIMATIONS)).toBe('breathe');
    expect(resolveRigbyEmotionAnimation('happy', ELARA_ANIMATIONS)).toBe('breathe_smile');
    expect(resolveRigbyEmotionAnimation('angry', ELARA_ANIMATIONS)).toBe('breathe_angry');
    expect(resolveRigbyEmotionAnimation('thoughtful', ELARA_ANIMATIONS)).toBe('breathe_thinking');
    expect(resolveRigbyEmotionAnimation('shy', ELARA_ANIMATIONS)).toBe('breathe_embarrassed');
    expect(resolveRigbyEmotionAnimation('sad', ELARA_ANIMATIONS)).toBe('breathe_sad');
    expect(resolveRigbyEmotionAnimation('shocked', ELARA_ANIMATIONS)).toBe('breathe_surprised');
    expect(resolveRigbyEmotionAnimation('worried', ELARA_ANIMATIONS)).toBe('breathe_sad');
    expect(resolveRigbyEmotionAnimation('pout', ELARA_ANIMATIONS)).toBe('breathe_pout');
    expect(resolveRigbyEmotionAnimation('lustful', ELARA_ANIMATIONS)).toBe('breathe_embarrassed');
    expect(resolveRigbyTalkAnimation(ELARA_ANIMATIONS)).toBe('talk');
  });

  it('respects custom emotion map overrides', () => {
    expect(
      resolveRigbyEmotionAnimation('worried', ELARA_ANIMATIONS, { worried: 'breathe_thinking' })
    ).toBe('breathe_thinking');
  });

  it('treats rig2dSrc-only characters as having a VN stage portrait', () => {
    expect(hasPortraitImage({ imageSrc: null, rig2dSrc: 'rig2d_elara' })).toBe(true);
    expect(hasPortraitImage({ imageSrc: null, rig2dSrc: null })).toBe(false);
  });
});

describe('Typewriter segment slicing & talk detection', () => {
  it('distinguishes *action* narration from spoken speech without flicker', () => {
    const segs = parseDialogueSegments('*Elara pouts.* Hey, listen to me!');
    expect(segs).toEqual([
      { type: 'action', text: 'Elara pouts.' },
      { type: 'speech', text: ' Hey, listen to me!' },
    ]);
    expect(getSegmentsTotalLength(segs)).toBe('Elara pouts.'.length + ' Hey, listen to me!'.length);

    // Inside *Elara pouts.* -> not talking
    expect(isOffsetInSpeech(segs, 0)).toBe(false);
    expect(isOffsetInSpeech(segs, 11)).toBe(false);
    // Inside spoken part -> talking!
    expect(isOffsetInSpeech(segs, 13)).toBe(true);

    // Partial slice keeps action type intact from the first character
    const partial = sliceDialogueSegments(segs, 5);
    expect(partial).toEqual([{ type: 'action', text: 'Elara' }]);
  });
});

const ELARA_PATH =
  'C:\\Users\\mirko\\.gemini\\antigravity\\scratch\\2d-character-animation\\projects\\elara\\Elara.rigby';

describe('Real Elara.rigby runtime playback (Track 0 emotion + Track 1 talk)', () => {
  const hasElara = fs.existsSync(ELARA_PATH);

  it.skipIf(!hasElara)('inspects Elara.rigby and layers Track 1 talk over Track 0 breathe_embarrassed', async () => {
    const buf = fs.readFileSync(ELARA_PATH);
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);

    const summary = await inspectRigbyBlob(ab);
    expect(summary.hasTalk).toBe(true);
    expect(summary.animationNames).toContain('breathe');
    expect(summary.animationNames).toContain('breathe_pout');
    expect(summary.animationNames).toContain('breathe_sad');
    expect(summary.animationNames).toContain('talk');
    expect(summary.imageCount).toBeGreaterThanOrEqual(30);

    // Load skeleton directly and verify Track 0 + Track 1 layering
    const zip = await JSZip.loadAsync(ab);
    const jsonText = await zip.file('project.json')!.async('string');
    const sk = Skeleton.fromJson(jsonText);
    const bounds = computeSkeletonBounds(sk);
    expect(bounds.width).toBeGreaterThan(100);
    expect(bounds.height).toBeGreaterThan(200);

    const pose = new Pose(sk);
    const state = new AnimationState();
    state.setAnimation(sk, 0, 'breathe_embarrassed', true, 0);
    state.setAnimation(sk, 1, 'talk', true, 0);

    // Advance to t = 2.0s (well into embarrassed hold, blush_shy active, mouth animated by talk)
    state.update(sk, 2.0);
    state.apply(sk, pose);

    const blushSlotIdx = sk.slots.findIndex((s: any) => s.name === 'blush');
    const mouthSlotIdx = sk.slots.findIndex((s: any) => s.name === 'mouth');
    expect(blushSlotIdx).toBeGreaterThanOrEqual(0);
    expect(mouthSlotIdx).toBeGreaterThanOrEqual(0);

    // Blush from Track 0 MUST remain active while Track 1 overrides mouth!
    expect(pose.attachment[blushSlotIdx]).toBe('blush_shy');
    const mouthWithTalk = pose.attachment[mouthSlotIdx];
    expect(typeof mouthWithTalk).toBe('string');

    // Clearing Track 1 restores Track 0's emotion mouth (mouth_shy)
    state.clearTrack(1);
    state.apply(sk, pose);
    expect(pose.attachment[blushSlotIdx]).toBe('blush_shy');
    expect(pose.attachment[mouthSlotIdx]).toBe('mouth_shy');
  });

  const LUNETT_PATH =
    'C:\\Users\\mirko\\.gemini\\antigravity\\scratch\\2d-character-animation\\projects\\lunett\\Lunett.rigby';
  const hasLunett = fs.existsSync(LUNETT_PATH);

  it.skipIf(!hasLunett)('plays Lunett.rigby talk on the mouth slot (and self-heals drifted slot indices)', async () => {
    const buf = fs.readFileSync(LUNETT_PATH);
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    const zip = await JSZip.loadAsync(ab);
    const jsonText = await zip.file('project.json')!.async('string');
    const sk = Skeleton.fromJson(jsonText);

    const mouthIdx = sk.slots.findIndex((s: any) => s.name === 'mouth');
    const noseIdx = sk.slots.findIndex((s: any) => s.name === 'nose');
    expect(mouthIdx).toBeGreaterThanOrEqual(0);
    expect(noseIdx).toBeGreaterThanOrEqual(0);

    // Fixed Lunett.rigby must target mouth directly
    const talkAnim = sk.animations.find((a: any) => a.name === 'talk');
    expect(talkAnim.slots.some((s: any) => s.slot === mouthIdx)).toBe(true);
    expect(talkAnim.slots.some((s: any) => s.slot === noseIdx)).toBe(false);

    // Simulate legacy broken slot index (nose instead of mouth) and verify self-healing
    const mouthTimeline = talkAnim.slots.find((s: any) => s.slot === mouthIdx);
    mouthTimeline.slot = noseIdx;
    expect(repairMismatchedSlotTimelines(sk)).toBe(1);
    expect(talkAnim.slots.some((s: any) => s.slot === mouthIdx)).toBe(true);
    expect(talkAnim.slots.some((s: any) => s.slot === noseIdx)).toBe(false);

    // Verify Track 1 talk actually animates Lunett's mouth over Track 0 breathe
    const pose = new Pose(sk);
    const state = new AnimationState();
    state.setAnimation(sk, 0, 'breathe', true, 0);
    state.setAnimation(sk, 1, 'talk', true, 0);
    state.update(sk, 0.15);
    state.apply(sk, pose);
    expect(pose.attachment[mouthIdx]).toBe('mouth_A');
    expect(pose.attachment[noseIdx]).toBe('nose');
  });
});
