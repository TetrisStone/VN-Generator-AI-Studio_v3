import React, { useEffect, useState } from 'react';
import { Loader2, Play, Square } from 'lucide-react';
import { getAssetUrl, isDirectUrl, releaseAssetUrl } from '../../utils/assetStore';

// Global singleton so only one audio preview plays at a time across the Editor / AssetManager
let activePreview: {
  id: string;
  audio: HTMLAudioElement;
  assetRef: string;
  managedUrl: boolean;
  onStop: () => void;
} | null = null;

export function stopActiveAudioPreview(): void {
  if (!activePreview) return;
  const prev = activePreview;
  activePreview = null;
  try {
    prev.audio.pause();
    prev.audio.currentTime = 0;
  } catch {
    // ignore
  }
  if (prev.managedUrl) {
    releaseAssetUrl(prev.assetRef);
  }
  prev.onStop();
}

interface AudioPreviewButtonProps {
  src: string | null | undefined;
  size?: 'sm' | 'md';
  className?: string;
}

export const AudioPreviewButton: React.FC<AudioPreviewButtonProps> = ({
  src,
  size = 'sm',
  className = '',
}) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const instanceIdRef = React.useRef(`ap_${Math.random().toString(36).slice(2)}`);

  useEffect(() => {
    return () => {
      if (activePreview?.id === instanceIdRef.current) {
        stopActiveAudioPreview();
      }
    };
  }, []);

  // Stop if src changes while playing
  useEffect(() => {
    if (activePreview?.id === instanceIdRef.current && activePreview.assetRef !== src) {
      stopActiveAudioPreview();
    }
  }, [src]);

  if (!src) return null;

  const togglePlay = async (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();

    if (isPlaying || activePreview?.id === instanceIdRef.current) {
      stopActiveAudioPreview();
      return;
    }

    stopActiveAudioPreview();
    setIsLoading(true);
    try {
      const managedUrl = !isDirectUrl(src);
      const url = managedUrl ? await getAssetUrl(src) : src;
      if (!url) {
        setIsLoading(false);
        return;
      }

      const audio = new Audio(url);
      audio.volume = 0.65;

      const handleDone = () => {
        if (activePreview?.id === instanceIdRef.current) {
          stopActiveAudioPreview();
        } else {
          setIsPlaying(false);
        }
      };

      audio.addEventListener('ended', handleDone);
      audio.addEventListener('error', handleDone);

      activePreview = {
        id: instanceIdRef.current,
        audio,
        assetRef: src,
        managedUrl,
        onStop: () => setIsPlaying(false),
      };

      await audio.play();
      setIsPlaying(true);
    } catch (err) {
      console.warn('Audio preview failed:', err);
      if (activePreview?.id === instanceIdRef.current) {
        stopActiveAudioPreview();
      }
    } finally {
      setIsLoading(false);
    }
  };

  const iconSize = size === 'md' ? 16 : 13;

  return (
    <button
      type="button"
      onClick={togglePlay}
      title={isPlaying ? 'Vorschau stoppen' : 'Titel vorhören'}
      className={`inline-flex items-center justify-center rounded-lg border transition-colors shrink-0 ${
        size === 'md' ? 'w-9 h-9' : 'w-7 h-7'
      } ${
        isPlaying
          ? 'bg-blue-600 border-blue-400 text-white shadow'
          : 'bg-gray-800 hover:bg-gray-700 border-gray-600 text-blue-300 hover:text-white'
      } ${className}`}
    >
      {isLoading ? (
        <Loader2 size={iconSize} className="animate-spin" />
      ) : isPlaying ? (
        <Square size={iconSize - 2} fill="currentColor" />
      ) : (
        <Play size={iconSize} fill="currentColor" />
      )}
    </button>
  );
};
