import JSZip from 'jszip';
import { CharacterEmotion } from '../types';
import { getAssetBlob, isDirectUrl } from './assetStore';
import { Pose, Skeleton } from './rigby/core/index.js';

export const RIGBY_MIME = 'application/x-rigby+zip';

export interface RigbyBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

export interface LoadedRigbyBundle {
  assetRef: string;
  name: string;
  skeleton: any;
  images: Map<string, ImageBitmap | HTMLImageElement>;
  animationNames: string[];
  bounds: RigbyBounds;
}

export interface RigbyInspectSummary {
  name: string;
  animationNames: string[];
  boneCount: number;
  slotCount: number;
  imageCount: number;
  hasTalk: boolean;
}

/**
 * Default fallback chains mapping VN CharacterEmotion values to Rigby2D animation names.
 * Prefers combined `breathe_<expr>` clips (which bake additive head breathing cleanly),
 * and gracefully falls back to isolated names if a rig only provides those.
 */
export const DEFAULT_RIGBY_EMOTION_CANDIDATES: Record<CharacterEmotion, readonly string[]> = {
  idle: ['breathe', 'idle', 'breathing'],
  happy: ['breathe_smile', 'smile', 'breathe_happy', 'happy'],
  angry: ['breathe_angry', 'angry'],
  thoughtful: ['breathe_thinking', 'thinking', 'breathe_thoughtful', 'thoughtful'],
  shy: ['breathe_embarrassed', 'embarrassed', 'breathe_shy', 'shy'],
  sad: ['breathe_sad', 'sad'],
  shocked: ['breathe_surprised', 'surprised', 'breathe_shocked', 'shocked'],
  worried: ['breathe_sad', 'sad', 'breathe_worried', 'worried'],
  pout: ['breathe_pout', 'pout'],
  lustful: ['breathe_embarrassed', 'embarrassed', 'breathe_smile', 'smile'],
};

const DEFAULT_TALK_CANDIDATES = ['talk', 'speak', 'talking', 'talk_start'] as const;

export function resolveRigbyEmotionAnimation(
  emotion: CharacterEmotion,
  availableAnimations: readonly string[],
  customMap?: Partial<Record<CharacterEmotion, string>>
): string | null {
  if (!availableAnimations.length) return null;
  const availSet = new Set(availableAnimations);

  const custom = customMap?.[emotion];
  if (custom && availSet.has(custom)) return custom;

  const candidates = DEFAULT_RIGBY_EMOTION_CANDIDATES[emotion] ?? DEFAULT_RIGBY_EMOTION_CANDIDATES.idle;
  for (const name of candidates) {
    if (availSet.has(name)) return name;
  }

  for (const fallback of DEFAULT_RIGBY_EMOTION_CANDIDATES.idle) {
    if (availSet.has(fallback)) return fallback;
  }

  return availableAnimations[0] ?? null;
}

export function resolveRigbyTalkAnimation(
  availableAnimations: readonly string[],
  customTalkAnim?: string
): string | null {
  if (!availableAnimations.length) return null;
  const availSet = new Set(availableAnimations);
  if (customTalkAnim && availSet.has(customTalkAnim)) return customTalkAnim;
  for (const name of DEFAULT_TALK_CANDIDATES) {
    if (availSet.has(name)) return name;
  }
  return null;
}

async function decodeImageBlob(blob: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(blob, { premultiplyAlpha: 'none' });
    } catch {
      try {
        return await createImageBitmap(blob);
      } catch {
        // fall through to HTMLImageElement
      }
    }
  }
  return await new Promise<HTMLImageElement>((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

export function computeSkeletonBounds(skeleton: any): RigbyBounds {
  const pose = new Pose(skeleton);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const accumulate = () => {
    for (const q of pose.quads(skeleton)) {
      for (const [x, y] of q.positions) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  };

  pose.setToSetup(skeleton);
  accumulate();

  // Also sample breathe mid-cycle if present so head/chest lift never clips at the top edge
  const breatheAnim = skeleton.animations?.find((a: any) => a.name === 'breathe' || a.name === 'idle');
  if (breatheAnim && breatheAnim.duration > 0) {
    pose.setToSetup(skeleton);
    pose.apply(skeleton, breatheAnim, breatheAnim.duration * 0.5, 1);
    pose.updateWorld(skeleton);
    accumulate();
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    return { minX: -250, minY: 0, maxX: 250, maxY: 1000, width: 500, height: 1000 };
  }

  return {
    minX,
    minY,
    maxX,
    maxY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  };
}

/**
 * Repairs slot timelines whose numeric slot index drifted (e.g. after inserting a `blush`
 * slot earlier in the skeleton's slot list) by remapping them to the unique slot that owns
 * every referenced attachment name.
 */
export function repairMismatchedSlotTimelines(skeleton: any): number {
  const slots: any[] = skeleton?.slots ?? [];
  if (!slots.length) return 0;

  const slotAttachmentSets = slots.map((s: any) => {
    const names = new Set<string>();
    for (const att of s?.attachments ?? []) {
      if (att?.name) names.add(att.name);
    }
    return names;
  });

  let repaired = 0;
  for (const anim of skeleton?.animations ?? []) {
    const slotList: any[] | undefined = anim?.slots;
    if (!Array.isArray(slotList)) continue;

    const existingSlotIndices = new Set<number>(slotList.map((st) => st.slot));
    for (const timeline of slotList) {
      const slotIdx: number = timeline?.slot;
      const attKeys: any[] = timeline?.attachment ?? [];
      const referenced = attKeys
        .map((k: any) => k?.value)
        .filter((v: any): v is string => typeof v === 'string' && v.length > 0);
      if (!referenced.length) continue;

      const currentSet = slotAttachmentSets[slotIdx];
      const allValidHere = currentSet && referenced.every((name) => currentSet.has(name));
      if (allValidHere) continue;

      const matchingIndices: number[] = [];
      for (let i = 0; i < slotAttachmentSets.length; i++) {
        if (i !== slotIdx && referenced.every((name) => slotAttachmentSets[i].has(name))) {
          matchingIndices.push(i);
        }
      }
      if (matchingIndices.length === 1 && !existingSlotIndices.has(matchingIndices[0])) {
        existingSlotIndices.delete(slotIdx);
        timeline.slot = matchingIndices[0];
        existingSlotIndices.add(matchingIndices[0]);
        repaired++;
      }
    }
  }
  return repaired;
}

export async function parseRigbyArchive(blob: Blob | ArrayBuffer, assetRef = ''): Promise<LoadedRigbyBundle> {
  const zip = await JSZip.loadAsync(blob);
  const projectFile = zip.file('project.json');
  if (!projectFile) {
    throw new Error('Ungültige .rigby-Datei: project.json fehlt im Archiv.');
  }

  const projectJsonText = await projectFile.async('string');
  const skeleton = Skeleton.fromJson(projectJsonText);
  repairMismatchedSlotTimelines(skeleton);
  const animationNames: string[] = (skeleton.animations || []).map((a: any) => String(a.name));

  const images = new Map<string, ImageBitmap | HTMLImageElement>();
  const imageEntries: { name: string; file: JSZip.JSZipObject; ext: string }[] = [];

  zip.forEach((relativePath, file) => {
    if (file.dir) return;
    const match = relativePath.match(/^images\/(.+)\.(png|webp|jpg|jpeg)$/i);
    if (match) {
      imageEntries.push({ name: match[1], file, ext: match[2].toLowerCase() });
    }
  });

  await Promise.all(
    imageEntries.map(async ({ name, file, ext }) => {
      const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
      const arr = await file.async('uint8array');
      const imgBlob = new Blob([arr], { type: mime });
      const decoded = await decodeImageBlob(imgBlob);
      images.set(name, decoded);
    })
  );

  const bounds = computeSkeletonBounds(skeleton);

  return {
    assetRef,
    name: String(skeleton.name || 'Rigby2D'),
    skeleton,
    images,
    animationNames,
    bounds,
  };
}

/** Lightweight metadata inspection (does not decode PNGs into bitmaps). */
export async function inspectRigbyBlob(blob: Blob | ArrayBuffer): Promise<RigbyInspectSummary> {
  const zip = await JSZip.loadAsync(blob);
  const projectFile = zip.file('project.json');
  if (!projectFile) {
    throw new Error('Ungültige .rigby-Datei: project.json fehlt im Archiv.');
  }
  const projectJsonText = await projectFile.async('string');
  const skeleton = Skeleton.fromJson(projectJsonText);
  const animationNames: string[] = (skeleton.animations || []).map((a: any) => String(a.name));

  let imageCount = 0;
  zip.forEach((relativePath, file) => {
    if (!file.dir && /^images\/.+\.(png|webp|jpg|jpeg)$/i.test(relativePath)) {
      imageCount++;
    }
  });

  return {
    name: String(skeleton.name || 'Rigby2D'),
    animationNames,
    boneCount: skeleton.bones?.length ?? 0,
    slotCount: skeleton.slots?.length ?? 0,
    imageCount,
    hasTalk: resolveRigbyTalkAnimation(animationNames) !== null,
  };
}

const bundleCache = new Map<string, Promise<LoadedRigbyBundle>>();
const MAX_CACHED_RIGS = 16;

export function invalidateRigbyCache(assetRef?: string): void {
  if (!assetRef) {
    bundleCache.clear();
    return;
  }
  bundleCache.delete(assetRef);
}

export async function loadRigbyBundle(assetRef: string): Promise<LoadedRigbyBundle> {
  if (!assetRef) {
    throw new Error('Keine .rigby Asset-Referenz angegeben.');
  }

  const existing = bundleCache.get(assetRef);
  if (existing) return existing;

  const promise = (async () => {
    let blob: Blob | null = null;
    if (isDirectUrl(assetRef)) {
      const res = await fetch(assetRef);
      if (!res.ok) throw new Error(`Konnte .rigby nicht laden (${res.status})`);
      blob = await res.blob();
    } else {
      blob = await getAssetBlob(assetRef);
    }

    if (!blob) {
      throw new Error(`Rigby2D-Asset nicht im Speicher gefunden (${assetRef}).`);
    }

    return await parseRigbyArchive(blob, assetRef);
  })().catch((err) => {
    bundleCache.delete(assetRef);
    throw err;
  });

  // Simple eviction if cache grows large
  if (bundleCache.size >= MAX_CACHED_RIGS) {
    const oldestKey = bundleCache.keys().next().value;
    if (oldestKey) bundleCache.delete(oldestKey);
  }

  bundleCache.set(assetRef, promise);
  return promise;
}
