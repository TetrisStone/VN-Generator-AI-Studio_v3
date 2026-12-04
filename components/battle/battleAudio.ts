// Pure Web-Audio sample-based Battle SFX player using CC0 combat/magic foley samples
// in public/sfx/battle/. Zero oscillators / retro chiptune synths.
import type { AbilityElement } from '../../types';
import { audioManager } from '../../utils/audioManager';

export type BattleWeaponStyle = 'sword' | 'claw' | 'ranged';

export type BattleSfxKind =
  | 'swing'
  | 'swing_heavy'
  | 'hit_melee'
  | 'hit_heavy'
  | 'hit_crit'
  | 'hit_blocked'
  | 'ranged_shoot'
  | 'cast_start'
  | 'element_impact'
  | 'block'
  | 'shieldwall'
  | 'intercept'
  | 'heal'
  | 'revive'
  | 'buff'
  | 'spark_drain'
  | 'coup_de_grace'
  | 'status_poison'
  | 'status_burn'
  | 'dizzy'
  | 'defeat'
  | 'move'
  | 'turn_start'
  | 'victory'
  | 'battle_defeat';

export interface BattleSfxOptions {
  element?: AbilityElement;
  weaponStyle?: BattleWeaponStyle;
  volume?: number;
  pitchJitter?: number;
}

const MUTE_STORAGE_KEY = 'battleSfxMuted';
const SFX_BASE = '/sfx/battle/';

const SAMPLE_BANK = {
  swordSwing: ['sword_swing_1.mp3', 'sword_swing_2.mp3'],
  swordHeavy: ['sword_heavy_1.mp3'],
  swordHit: ['sword_hit_1.mp3', 'sword_hit_2.mp3'],
  clawSwing: ['claw_swing_1.mp3'],
  clawHit: ['claw_hit_1.mp3', 'claw_hit_2.mp3'],
  bowShoot: ['bow_shoot_1.mp3', 'bow_shoot_2.mp3'],
  arrowHit: ['arrow_hit_1.mp3'],
  hitHeavy: ['hit_heavy_1.mp3'],
  hitCrit: ['hit_crit_1.mp3'],
  shieldBlock: ['shield_block_1.mp3', 'shield_block_2.mp3'],
  shieldRaise: ['shield_raise_1.mp3'],
  castStart: ['cast_start_1.mp3', 'cast_start_2.mp3'],
  fireImpact: ['fire_impact_1.mp3'],
  iceImpact: ['ice_impact_1.mp3'],
  lightningImpact: ['lightning_impact_1.mp3'],
  shadowImpact: ['shadow_impact_1.mp3'],
  poisonImpact: ['poison_impact_1.mp3'],
  arcaneImpact: ['arcane_impact_1.mp3'],
  heal: ['heal_1.mp3'],
  revive: ['revive_1.mp3'],
  buff: ['buff_1.mp3'],
  sparkDrain: ['spark_drain_1.mp3'],
  coupDeGrace: ['coup_de_grace_1.mp3'],
  statusPoison: ['status_poison_1.mp3'],
  statusBurn: ['status_burn_1.mp3'],
  dizzy: ['dizzy_1.mp3'],
  defeat: ['defeat_1.mp3'],
  move: ['move_1.mp3'],
  victory: ['victory_1.mp3'],
  battleDefeat: ['battle_defeat_1.mp3'],
} as const;

export function getAllBattleSfxFiles(): string[] {
  const unique = new Set<string>();
  for (const list of Object.values(SAMPLE_BANK)) {
    for (const file of list) unique.add(file);
  }
  return Array.from(unique);
}

let audioCtx: AudioContext | null = null;
let limiterNode: DynamicsCompressorNode | null = null;

const bufferCache = new Map<string, AudioBuffer>();
const inflightLoads = new Map<string, Promise<AudioBuffer | null>>();
const customSfxUrls = new Map<BattleSfxKind, string>();
const lastPlayedIndex = new Map<string, number>();

function getLocalStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function isBattleSfxMuted(): boolean {
  const ls = getLocalStorage();
  if (!ls) return false;
  try {
    return ls.getItem(MUTE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setBattleSfxMuted(muted: boolean): void {
  const ls = getLocalStorage();
  if (ls) {
    try {
      ls.setItem(MUTE_STORAGE_KEY, muted ? '1' : '0');
    } catch {
      /* ignore storage errors */
    }
  }
  if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
    window.dispatchEvent(new CustomEvent('battleSfxMutedChanged', { detail: muted }));
  }
}

export function registerBattleSfxUrl(kind: BattleSfxKind, url: string | null): void {
  if (url) {
    customSfxUrls.set(kind, url);
  } else {
    customSfxUrls.delete(kind);
  }
}

function getContext(): { ctx: AudioContext; out: AudioNode } | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;

  if (!audioCtx) {
    audioCtx = new Ctor();
    limiterNode = audioCtx.createDynamicsCompressor();
    limiterNode.threshold.setValueAtTime(-10, audioCtx.currentTime);
    limiterNode.knee.setValueAtTime(10, audioCtx.currentTime);
    limiterNode.ratio.setValueAtTime(6, audioCtx.currentTime);
    limiterNode.attack.setValueAtTime(0.003, audioCtx.currentTime);
    limiterNode.release.setValueAtTime(0.12, audioCtx.currentTime);
    limiterNode.connect(audioCtx.destination);
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  return { ctx: audioCtx, out: limiterNode ?? audioCtx.destination };
}

async function loadBuffer(url: string, ctx: AudioContext): Promise<AudioBuffer | null> {
  const cached = bufferCache.get(url);
  if (cached) return cached;

  const existing = inflightLoads.get(url);
  if (existing) return existing;

  const p = (async () => {
    try {
      if (typeof fetch !== 'function') return null;
      const res = await fetch(url);
      if (!res.ok) return null;
      const arr = await res.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arr);
      bufferCache.set(url, decoded);
      return decoded;
    } catch {
      return null;
    } finally {
      inflightLoads.delete(url);
    }
  })();

  inflightLoads.set(url, p);
  return p;
}

function resolveSamples(
  kind: BattleSfxKind,
  opts: BattleSfxOptions
): { urls: string[]; gain: number; baseRate: number } {
  const customUrl = customSfxUrls.get(kind);
  if (customUrl) {
    return { urls: [customUrl], gain: 0.85, baseRate: 1 };
  }

  const ws = opts.weaponStyle ?? 'sword';
  const el = opts.element ?? 'none';
  const toUrls = (files: readonly string[]) => files.map(f => `${SFX_BASE}${f}`);

  switch (kind) {
    case 'turn_start':
      // Silent turn transitions (no cheap bell/beep)
      return { urls: [], gain: 0, baseRate: 1 };
    case 'swing':
      return ws === 'claw'
        ? { urls: toUrls(SAMPLE_BANK.clawSwing), gain: 0.68, baseRate: 1.0 }
        : { urls: toUrls(SAMPLE_BANK.swordSwing), gain: 0.68, baseRate: 1.0 };
    case 'swing_heavy':
      return ws === 'claw'
        ? { urls: toUrls(SAMPLE_BANK.clawSwing), gain: 0.82, baseRate: 0.84 }
        : { urls: toUrls(SAMPLE_BANK.swordHeavy), gain: 0.82, baseRate: 0.96 };
    case 'hit_melee':
      if (ws === 'claw') return { urls: toUrls(SAMPLE_BANK.clawHit), gain: 0.78, baseRate: 1.0 };
      if (ws === 'ranged') return { urls: toUrls(SAMPLE_BANK.arrowHit), gain: 0.76, baseRate: 1.0 };
      return { urls: toUrls(SAMPLE_BANK.swordHit), gain: 0.75, baseRate: 1.0 };
    case 'hit_heavy':
      return ws === 'claw'
        ? { urls: toUrls(SAMPLE_BANK.clawHit), gain: 0.92, baseRate: 0.86 }
        : { urls: toUrls(SAMPLE_BANK.hitHeavy), gain: 0.88, baseRate: 0.96 };
    case 'hit_crit':
      return { urls: toUrls(SAMPLE_BANK.hitCrit), gain: 0.95, baseRate: 1.0 };
    case 'hit_blocked':
    case 'intercept':
      return { urls: toUrls(SAMPLE_BANK.shieldBlock), gain: 0.78, baseRate: 1.0 };
    case 'block':
    case 'shieldwall':
      return { urls: toUrls(SAMPLE_BANK.shieldRaise), gain: 0.65, baseRate: 1.0 };
    case 'ranged_shoot':
      return { urls: toUrls(SAMPLE_BANK.bowShoot), gain: 0.72, baseRate: 1.0 };
    case 'cast_start':
      return { urls: toUrls(SAMPLE_BANK.castStart), gain: 0.58, baseRate: 1.0 };
    case 'element_impact': {
      if (el === 'fire') return { urls: toUrls(SAMPLE_BANK.fireImpact), gain: 0.85, baseRate: 1.0 };
      if (el === 'ice') return { urls: toUrls(SAMPLE_BANK.iceImpact), gain: 0.82, baseRate: 1.0 };
      if (el === 'lightning') return { urls: toUrls(SAMPLE_BANK.lightningImpact), gain: 0.88, baseRate: 1.0 };
      if (el === 'shadow') return { urls: toUrls(SAMPLE_BANK.shadowImpact), gain: 0.82, baseRate: 1.0 };
      if (el === 'poison') return { urls: toUrls(SAMPLE_BANK.poisonImpact), gain: 0.78, baseRate: 1.0 };
      return { urls: toUrls(SAMPLE_BANK.arcaneImpact), gain: 0.8, baseRate: 1.0 };
    }
    case 'heal':
      return { urls: toUrls(SAMPLE_BANK.heal), gain: 0.62, baseRate: 1.0 };
    case 'revive':
      return { urls: toUrls(SAMPLE_BANK.revive), gain: 0.7, baseRate: 1.0 };
    case 'buff':
      return { urls: toUrls(SAMPLE_BANK.buff), gain: 0.58, baseRate: 1.0 };
    case 'spark_drain':
      return { urls: toUrls(SAMPLE_BANK.sparkDrain), gain: 0.68, baseRate: 1.0 };
    case 'coup_de_grace':
      return { urls: toUrls(SAMPLE_BANK.coupDeGrace), gain: 0.95, baseRate: 1.0 };
    case 'status_poison':
      return { urls: toUrls(SAMPLE_BANK.statusPoison), gain: 0.52, baseRate: 1.0 };
    case 'status_burn':
      return { urls: toUrls(SAMPLE_BANK.statusBurn), gain: 0.55, baseRate: 1.0 };
    case 'dizzy':
      return { urls: toUrls(SAMPLE_BANK.dizzy), gain: 0.62, baseRate: 1.0 };
    case 'defeat':
      return { urls: toUrls(SAMPLE_BANK.defeat), gain: 0.72, baseRate: 1.0 };
    case 'move':
      return { urls: toUrls(SAMPLE_BANK.move), gain: 0.42, baseRate: 1.05 };
    case 'victory':
      return { urls: toUrls(SAMPLE_BANK.victory), gain: 0.75, baseRate: 1.0 };
    case 'battle_defeat':
      return { urls: toUrls(SAMPLE_BANK.battleDefeat), gain: 0.72, baseRate: 1.0 };
  }
}

function pickVariation(cacheKey: string, urls: string[]): string {
  if (urls.length === 1) return urls[0];
  const prev = lastPlayedIndex.get(cacheKey);
  let idx = Math.floor(Math.random() * urls.length);
  if (prev !== undefined && idx === prev) {
    idx = (idx + 1) % urls.length;
  }
  lastPlayedIndex.set(cacheKey, idx);
  return urls[idx];
}

function playDecodedBuffer(
  ctx: AudioContext,
  out: AudioNode,
  buf: AudioBuffer,
  gainAmount: number,
  rate: number
): void {
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.playbackRate.setValueAtTime(Math.max(0.5, Math.min(1.8, rate)), ctx.currentTime);

  const g = ctx.createGain();
  g.gain.setValueAtTime(gainAmount, ctx.currentTime);

  src.connect(g);
  g.connect(out);
  src.start();
}

export function preloadBattleSfx(): void {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return;
  const ctxOut = getContext();
  if (!ctxOut) return;
  for (const file of getAllBattleSfxFiles()) {
    void loadBuffer(`${SFX_BASE}${file}`, ctxOut.ctx);
  }
}

export function playBattleSfx(kind: BattleSfxKind, opts: BattleSfxOptions = {}): void {
  if (isBattleSfxMuted()) return;
  const vol = Math.max(0, Math.min(1, audioManager.sfxVolume * (opts.volume ?? 1)));
  if (vol <= 0.001) return;

  const { urls, gain, baseRate } = resolveSamples(kind, opts);
  if (urls.length === 0) return;

  const ctxOut = getContext();
  if (!ctxOut) return;

  const url = pickVariation(`${kind}:${opts.weaponStyle ?? ''}:${opts.element ?? ''}`, urls);
  const jitter = opts.pitchJitter ?? 0.06;
  const rate = baseRate * (1 + (Math.random() * 2 - 1) * jitter);
  const finalGain = Math.max(0, Math.min(1.2, vol * gain));

  const cached = bufferCache.get(url);
  if (cached) {
    try {
      playDecodedBuffer(ctxOut.ctx, ctxOut.out, cached, finalGain, rate);
    } catch (err) {
      console.warn('[battle/audio] buffer playback error:', err);
    }
    return;
  }

  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  void loadBuffer(url, ctxOut.ctx).then((buf) => {
    if (!buf || isBattleSfxMuted()) return;
    const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt;
    if (elapsed > 350) return;
    try {
      playDecodedBuffer(ctxOut.ctx, ctxOut.out, buf, finalGain, rate);
    } catch (err) {
      console.warn('[battle/audio] delayed buffer playback error:', err);
    }
  });
}
