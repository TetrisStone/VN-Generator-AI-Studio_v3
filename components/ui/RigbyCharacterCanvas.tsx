import React, { useEffect, useRef, useState } from 'react';
import { CharacterEmotion } from '../../types';
import { AnimationState, Pose } from '../../utils/rigby/core/index.js';
import { WebGLRenderer } from '../../utils/rigby/webgl/renderer.js';
import {
  LoadedRigbyBundle,
  RigbyBounds,
  loadRigbyBundle,
  resolveRigbyEmotionAnimation,
  resolveRigbyTalkAnimation,
} from '../../utils/rigbyLoader';
import { AsyncImage } from './AsyncImage';

export interface RigbyCharacterCanvasProps {
  src: string;
  emotion?: CharacterEmotion;
  isTalking?: boolean;
  emotionMap?: Partial<Record<CharacterEmotion, string>>;
  talkAnim?: string;
  /** Optional raw animation name override (e.g. for Editor preview) */
  overrideAnimation?: string | null;
  scale?: number;
  offsetY?: number;
  /** 'full' = full-body VN stage framing anchored to bottom; 'bust' = head/shoulders crop for portrait cards */
  framing?: 'full' | 'bust';
  className?: string;
  style?: React.CSSProperties;
  fallbackSrc?: string | null;
  alt?: string;
  onLoaded?: (info: { animationNames: string[]; bounds: RigbyBounds }) => void;
  onError?: (message: string) => void;
}

interface RuntimeHandle {
  bundle: LoadedRigbyBundle;
  gl: WebGLRenderingContext | WebGL2RenderingContext;
  renderer: any;
  pose: any;
  state: any;
  textures: any;
  createdTextures: WebGLTexture[];
  currentTrack0: string | null;
  currentTrack1: string | null;
}

export const RigbyCharacterCanvas: React.FC<RigbyCharacterCanvasProps> = ({
  src,
  emotion = 'idle',
  isTalking = false,
  emotionMap,
  talkAnim,
  overrideAnimation = null,
  scale = 1,
  offsetY = 0,
  framing = 'full',
  className = '',
  style,
  fallbackSrc = null,
  alt = 'Character',
  onLoaded,
  onError,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const runtimeRef = useRef<RuntimeHandle | null>(null);

  // Keep latest render parameters in refs so the RAF loop never restarts on prop changes
  const scaleRef = useRef(scale);
  const offsetYRef = useRef(offsetY);
  const framingRef = useRef(framing);
  scaleRef.current = Number.isFinite(scale) && scale > 0 ? scale : 1;
  offsetYRef.current = Number.isFinite(offsetY) ? offsetY : 0;
  framingRef.current = framing;

  const emotionRef = useRef(emotion);
  const isTalkingRef = useRef(isTalking);
  const emotionMapRef = useRef(emotionMap);
  const talkAnimRef = useRef(talkAnim);
  const overrideAnimRef = useRef(overrideAnimation);
  emotionRef.current = emotion;
  isTalkingRef.current = isTalking;
  emotionMapRef.current = emotionMap;
  talkAnimRef.current = talkAnim;
  overrideAnimRef.current = overrideAnimation;

  const onLoadedRef = useRef(onLoaded);
  const onErrorRef = useRef(onError);
  onLoadedRef.current = onLoaded;
  onErrorRef.current = onError;

  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [aspectRatio, setAspectRatio] = useState<number>(0.62);

  // Sync Track 0 (emotion / idle / override) & Track 1 (universal talk overlay)
  const syncTracks = (rt: RuntimeHandle, crossfade = 0.25) => {
    const { bundle, state } = rt;
    const sk = bundle.skeleton;
    const anims = bundle.animationNames;

    const desiredTrack0 =
      overrideAnimRef.current && anims.includes(overrideAnimRef.current)
        ? overrideAnimRef.current
        : resolveRigbyEmotionAnimation(emotionRef.current, anims, emotionMapRef.current);

    if (desiredTrack0 && desiredTrack0 !== rt.currentTrack0) {
      const fade = rt.currentTrack0 === null ? 0 : crossfade;
      state.setAnimation(sk, 0, desiredTrack0, true, fade);
      rt.currentTrack0 = desiredTrack0;
    }

    const desiredTalk = isTalkingRef.current
      ? resolveRigbyTalkAnimation(anims, talkAnimRef.current)
      : null;

    if (desiredTalk !== rt.currentTrack1) {
      if (desiredTalk) {
        state.setAnimation(sk, 1, desiredTalk, true, 0.08);
      } else {
        state.clearTrack(1);
      }
      rt.currentTrack1 = desiredTalk;
    }
  };

  // Update tracks whenever emotion, talking state, mapping, or override changes
  useEffect(() => {
    const rt = runtimeRef.current;
    if (!rt) return;
    syncTracks(rt, 0.25);
  }, [emotion, isTalking, emotionMap, talkAnim, overrideAnimation]);

  // Main WebGL setup & render loop (only re-runs when `src` changes)
  useEffect(() => {
    let cancelled = false;
    let rafId = 0;
    setStatus('loading');

    const cleanupRuntime = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      const rt = runtimeRef.current;
      runtimeRef.current = null;
      if (rt) {
        try {
          for (const tex of rt.createdTextures) {
            rt.gl.deleteTexture(tex);
          }
          if (rt.renderer?.vertexBuffer) rt.gl.deleteBuffer(rt.renderer.vertexBuffer);
          if (rt.renderer?.indexBuffer) rt.gl.deleteBuffer(rt.renderer.indexBuffer);
          if (rt.renderer?.program) rt.gl.deleteProgram(rt.renderer.program);
        } catch {
          // ignore WebGL context loss during unmount
        }
      }
    };

    const init = async () => {
      try {
        const bundle = await loadRigbyBundle(src);
        if (cancelled) return;

        const canvas = canvasRef.current;
        if (!canvas) return;

        const gl =
          canvas.getContext('webgl2', {
            premultipliedAlpha: true,
            alpha: true,
            antialias: true,
            preserveDrawingBuffer: false,
          }) ??
          canvas.getContext('webgl', {
            premultipliedAlpha: true,
            alpha: true,
            antialias: true,
            preserveDrawingBuffer: false,
          });

        if (!gl) {
          throw new Error('WebGL ist im Browser nicht verfügbar.');
        }

        const renderer = new WebGLRenderer(gl);
        const createdTextures: WebGLTexture[] = [];
        const origCreateTexture = renderer.createTexture.bind(renderer);
        renderer.createTexture = (image: any, opts?: any) => {
          const entry = origCreateTexture(image, opts);
          if (entry?.texture) createdTextures.push(entry.texture);
          return entry;
        };

        const textures = renderer.imageTextures(bundle.images, { linear: true, mipmaps: false });
        const pose = new Pose(bundle.skeleton);
        const state = new AnimationState();

        const rt: RuntimeHandle = {
          bundle,
          gl,
          renderer,
          pose,
          state,
          textures,
          createdTextures,
          currentTrack0: null,
          currentTrack1: null,
        };
        runtimeRef.current = rt;

        // Padded aspect ratio gives natural width in full-body VN stage flex containers
        const b = bundle.bounds;
        const paddedRatio = Math.max(0.35, Math.min(1.4, (b.width * 1.12) / Math.max(1, b.height * 1.05)));
        setAspectRatio(paddedRatio);

        syncTracks(rt, 0);
        setStatus('ready');
        onLoadedRef.current?.({
          animationNames: bundle.animationNames,
          bounds: bundle.bounds,
        });

        let lastTime = performance.now();

        const renderFrame = (now: number) => {
          if (cancelled) return;
          rafId = requestAnimationFrame(renderFrame);

          const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
          lastTime = now;

          const activeRt = runtimeRef.current;
          const activeCanvas = canvasRef.current;
          if (!activeRt || !activeCanvas) return;

          const dpr = Math.min(2, window.devicePixelRatio || 1);
          const cw = Math.max(1, Math.round(activeCanvas.clientWidth * dpr));
          const ch = Math.max(1, Math.round(activeCanvas.clientHeight * dpr));

          if (activeCanvas.width !== cw || activeCanvas.height !== ch) {
            activeCanvas.width = cw;
            activeCanvas.height = ch;
          }

          const { gl: ctx, renderer: r, bundle: bnd, pose: p, state: st, textures: tex } = activeRt;
          st.update(bnd.skeleton, dt);
          st.apply(bnd.skeleton, p);

          ctx.viewport(0, 0, cw, ch);
          ctx.clearColor(0, 0, 0, 0);
          ctx.clear(ctx.COLOR_BUFFER_BIT);

          const bounds = bnd.bounds;
          const userScale = scaleRef.current;
          const userOffsetY = offsetYRef.current;
          const cx = (bounds.minX + bounds.maxX) * 0.5;

          let zoom: number;
          let cy: number;

          if (framingRef.current === 'bust') {
            const bustSpan = bounds.height * 0.46;
            zoom = (ch / Math.max(1, bustSpan)) * userScale;
            cy = bounds.maxY - (ch * 0.44) / zoom - userOffsetY * bounds.height;
          } else {
            const fitH = (ch * 0.95) / Math.max(1, bounds.height);
            const fitW = (cw * 0.94) / Math.max(1, bounds.width);
            zoom = Math.min(fitH, fitW) * userScale;
            cy = bounds.minY + (ch * 0.5) / zoom - userOffsetY * bounds.height;
          }

          r.begin(cw, ch, { x: cx, y: cy, zoom });
          r.drawSkeleton(bnd.skeleton, p, tex);
          r.end();
        };

        rafId = requestAnimationFrame(renderFrame);
      } catch (err: any) {
        if (cancelled) return;
        const msg = err?.message || String(err);
        console.error('RigbyCharacterCanvas load error:', err);
        setStatus('error');
        onErrorRef.current?.(msg);
      }
    };

    init();

    return () => {
      cancelled = true;
      cleanupRuntime();
    };
  }, [src]);

  // If loading fails and a static fallback portrait exists, render it gracefully
  if (status === 'error' && fallbackSrc) {
    return <AsyncImage src={fallbackSrc} alt={alt} className={className} style={style} />;
  }

  const canvasStyle: React.CSSProperties =
    framing === 'full'
      ? { aspectRatio: `${aspectRatio}`, ...style }
      : { width: '100%', height: '100%', ...style };

  return (
    <canvas
      ref={canvasRef}
      aria-label={alt}
      className={className}
      style={{
        display: 'block',
        background: 'transparent',
        opacity: status === 'ready' ? 1 : 0,
        transition: 'opacity 180ms ease-out',
        ...canvasStyle,
      }}
    />
  );
};
