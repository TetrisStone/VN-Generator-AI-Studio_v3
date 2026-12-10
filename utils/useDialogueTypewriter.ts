import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DialogueSegment, parseDialogueSegments } from './vnStage';

export interface TypewriterOptions {
  /** Unique key per newly arriving message. When null/empty, no typewriter runs. */
  targetKey: string | null;
  /** Full text of the message to reveal. */
  text: string;
  /** Characters revealed per second (default: 40). */
  charsPerSecond?: number;
}

export interface TypewriterResult {
  revealedCount: number;
  totalLength: number;
  isTyping: boolean;
  /** True while typing an actual spoken dialogue segment (pauses during `*action*` segments). */
  isTalking: boolean;
  /** Slices already-parsed DialogueSegments to the current reveal position without formatting flicker. */
  sliceSegments: (segments: DialogueSegment[]) => DialogueSegment[];
  finishNow: () => void;
}

/**
 * Computes total visible character length across parsed dialogue segments
 * (excluding wrapper asterisks, since those are rendered as formatting).
 */
export function getSegmentsTotalLength(segments: readonly DialogueSegment[]): number {
  let total = 0;
  for (const s of segments) total += s.text.length;
  return total;
}

/**
 * Returns whether the character at `charOffset` inside `segments` is part of spoken speech
 * (as opposed to `*action*` stage direction or `(thought)`).
 */
export function isOffsetInSpeech(segments: readonly DialogueSegment[], charOffset: number): boolean {
  let cursor = 0;
  for (const seg of segments) {
    const end = cursor + seg.text.length;
    if (charOffset < end) {
      if (seg.type !== 'speech') return false;
      // Only treat segment as spoken if it contains at least one word/letter character
      return /\S/.test(seg.text);
    }
    cursor = end;
  }
  return false;
}

/**
 * Slices parsed `DialogueSegment[]` cleanly to `maxChars` so `*action*` italics
 * never flicker while typing.
 */
export function sliceDialogueSegments(
  segments: readonly DialogueSegment[],
  maxChars: number
): DialogueSegment[] {
  if (maxChars <= 0) return [];
  const out: DialogueSegment[] = [];
  let remaining = maxChars;

  for (const seg of segments) {
    if (remaining <= 0) break;
    if (seg.text.length <= remaining) {
      out.push(seg);
      remaining -= seg.text.length;
    } else {
      out.push({ type: seg.type, text: seg.text.slice(0, remaining) });
      remaining = 0;
    }
  }
  return out;
}

export function useDialogueTypewriter({
  targetKey,
  text,
  charsPerSecond = 40,
}: TypewriterOptions): TypewriterResult {
  const segments = useMemo(() => parseDialogueSegments(text), [text]);
  const totalLength = useMemo(() => getSegmentsTotalLength(segments), [segments]);

  const [revealedCount, setRevealedCount] = useState<number>(() => (targetKey ? 0 : totalLength));
  const finishedRef = useRef<boolean>(!targetKey);

  useEffect(() => {
    if (!targetKey || totalLength === 0) {
      finishedRef.current = true;
      setRevealedCount(totalLength);
      return;
    }

    finishedRef.current = false;
    setRevealedCount(0);

    let rafId = 0;
    const startTime = performance.now();
    const rate = Math.max(8, charsPerSecond);

    const tick = (now: number) => {
      if (finishedRef.current) return;
      const elapsedSec = Math.max(0, (now - startTime) / 1000);
      const nextCount = Math.min(totalLength, Math.floor(elapsedSec * rate) + 1);
      setRevealedCount((prev) => (prev === nextCount ? prev : nextCount));

      if (nextCount >= totalLength) {
        finishedRef.current = true;
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [targetKey, totalLength, charsPerSecond]);

  const finishNow = useCallback(() => {
    finishedRef.current = true;
    setRevealedCount(totalLength);
  }, [totalLength]);

  const isTyping = !!targetKey && revealedCount < totalLength;
  const isTalking =
    isTyping && isOffsetInSpeech(segments, Math.min(totalLength - 1, Math.max(0, revealedCount - 1)));

  const sliceSegments = useCallback(
    (segs: DialogueSegment[]) => {
      if (!isTyping) return segs;
      return sliceDialogueSegments(segs, revealedCount);
    },
    [isTyping, revealedCount]
  );

  return {
    revealedCount,
    totalLength,
    isTyping,
    isTalking,
    sliceSegments,
    finishNow,
  };
}
