import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { getAssetBlob } from './assetStore';

export interface ParsedGlb {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
}

/**
 * Central GLTFLoader factory with MeshoptDecoder enabled for meshopt-compressed GLBs.
 */
export const createGLTFLoader = (): GLTFLoader => {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  return loader;
};

// Bounded LRU cache of raw GLB ArrayBuffers across scene mounts (avoids repeated IndexedDB reads)
const MAX_GLB_BUFFER_CACHE_BYTES = 128 * 1024 * 1024;
const MAX_GLB_BUFFER_CACHE_ENTRIES = 64;
const glbBufferCache = new Map<string, ArrayBuffer>();
let glbBufferCacheBytes = 0;

export function invalidateGlbBufferCache(ref?: string): void {
  if (!ref) {
    glbBufferCache.clear();
    glbBufferCacheBytes = 0;
    return;
  }
  const prev = glbBufferCache.get(ref);
  if (prev) {
    glbBufferCacheBytes -= prev.byteLength;
    glbBufferCache.delete(ref);
  }
}

function putCachedBuffer(ref: string, buf: ArrayBuffer): void {
  if (buf.byteLength > MAX_GLB_BUFFER_CACHE_BYTES / 2) return;
  const existing = glbBufferCache.get(ref);
  if (existing) {
    glbBufferCacheBytes -= existing.byteLength;
    glbBufferCache.delete(ref);
  }
  while (
    glbBufferCache.size >= MAX_GLB_BUFFER_CACHE_ENTRIES ||
    glbBufferCacheBytes + buf.byteLength > MAX_GLB_BUFFER_CACHE_BYTES
  ) {
    const oldestKey = glbBufferCache.keys().next().value;
    if (oldestKey === undefined) break;
    const oldest = glbBufferCache.get(oldestKey)!;
    glbBufferCacheBytes -= oldest.byteLength;
    glbBufferCache.delete(oldestKey);
  }
  glbBufferCache.set(ref, buf);
  glbBufferCacheBytes += buf.byteLength;
}

/**
 * Loads a GLB binary directly as an ArrayBuffer from either an asset ID or a legacy `data:` URL.
 * Uses a bounded in-memory LRU cache so repeat reads of the same asset skip IndexedDB I/O.
 */
export const loadGlbArrayBuffer = async (ref: string | null | undefined): Promise<ArrayBuffer | null> => {
  if (!ref) return null;
  const hit = glbBufferCache.get(ref);
  if (hit) {
    // Refresh LRU order
    glbBufferCache.delete(ref);
    glbBufferCache.set(ref, hit);
    return hit;
  }
  const blob = await getAssetBlob(ref);
  if (!blob) return null;
  const buf = await blob.arrayBuffer();
  putCachedBuffer(ref, buf);
  return buf;
};

/** Parses a GLB ArrayBuffer into a Three.js scene + animations via Meshopt-enabled GLTFLoader. */
export const parseGlbBuffer = (buffer: ArrayBuffer): Promise<ParsedGlb | null> =>
  new Promise((resolve) => {
    try {
      createGLTFLoader().parse(
        buffer,
        '',
        (gltf: GLTF) => resolve({ scene: gltf.scene, animations: gltf.animations || [] }),
        () => resolve(null)
      );
    } catch {
      resolve(null);
    }
  });

export interface GlbParseCache {
  /** Loads & parses `ref` at most once per cache instance (deduplicating concurrent calls). */
  get(ref: string | null | undefined): Promise<ParsedGlb | null>;
  /** Preloads many unique refs in parallel with bounded concurrency and progress reporting. */
  preloadMany(
    refs: ReadonlyArray<string | null | undefined>,
    opts?: { concurrency?: number; onProgress?: (done: number, total: number) => void }
  ): Promise<void>;
  /** Clears all cached promises for this scene session. */
  clear(): void;
  readonly size: number;
}

/**
 * Creates a per-session parsed-GLB cache with in-flight promise deduplication.
 * Every unique GLB (e.g. a floor tile used 40 times or a tree used 25 times) is decoded ONCE
 * and cloned per instance, sharing geometries & textures cleanly within the WebGL context.
 */
export function createGlbParseCache(
  loaderFn: (ref: string) => Promise<ParsedGlb | null> = async (ref) => {
    const buffer = await loadGlbArrayBuffer(ref);
    if (!buffer) return null;
    return parseGlbBuffer(buffer);
  }
): GlbParseCache {
  const inflight = new Map<string, Promise<ParsedGlb | null>>();

  const get = (ref: string | null | undefined): Promise<ParsedGlb | null> => {
    if (!ref) return Promise.resolve(null);
    const existing = inflight.get(ref);
    if (existing) return existing;
    const p = loaderFn(ref).catch(() => null);
    inflight.set(ref, p);
    return p;
  };

  const preloadMany = async (
    refs: ReadonlyArray<string | null | undefined>,
    opts?: { concurrency?: number; onProgress?: (done: number, total: number) => void }
  ): Promise<void> => {
    const unique: string[] = [];
    const seen = new Set<string>();
    for (const r of refs) {
      if (r && !seen.has(r)) {
        seen.add(r);
        unique.push(r);
      }
    }
    const total = unique.length;
    if (total === 0) {
      opts?.onProgress?.(0, 0);
      return;
    }
    const concurrency = Math.max(1, Math.min(8, opts?.concurrency ?? 4));
    let nextIdx = 0;
    let done = 0;
    opts?.onProgress?.(0, total);

    const worker = async () => {
      while (nextIdx < total) {
        const ref = unique[nextIdx++];
        await get(ref);
        done++;
        opts?.onProgress?.(done, total);
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, total) }, () => worker()));
  };

  return {
    get,
    preloadMany,
    clear: () => inflight.clear(),
    get size() {
      return inflight.size;
    },
  };
}
