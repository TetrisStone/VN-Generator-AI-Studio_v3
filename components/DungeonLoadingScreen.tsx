import React, { useEffect, useState } from 'react';
import type { AssetItem } from '../types';
import { pickRandomLoadingScreen } from '../utils/assetUtils';
import { AsyncImage } from './ui/AsyncImage';

// Remember last shown loading screen ID so back-to-back loads vary when 2+ images exist
let lastPickedLoadingScreenId: string | null = null;

export interface DungeonLoadingScreenProps {
  assets: ReadonlyArray<AssetItem>;
  locationName?: string;
  progress?: { done: number; total: number } | null;
  showUploadHint?: boolean;
}

export const DungeonLoadingScreen: React.FC<DungeonLoadingScreenProps> = ({
  assets,
  locationName,
  progress,
  showUploadHint = false,
}) => {
  const [selectedAsset] = useState<AssetItem | null>(() => {
    const picked = pickRandomLoadingScreen(assets, Math.random, lastPickedLoadingScreenId);
    if (picked) lastPickedLoadingScreenId = picked.id;
    return picked;
  });

  const [imgLoaded, setImgLoaded] = useState(false);

  useEffect(() => {
    if (!selectedAsset) setImgLoaded(false);
  }, [selectedAsset]);

  const pct =
    progress && progress.total > 0
      ? Math.max(4, Math.min(100, Math.round((progress.done / progress.total) * 100)))
      : null;

  return (
    <div className="absolute inset-0 z-50 bg-[#07090f] overflow-hidden select-none pointer-events-auto flex flex-col justify-end">
      {/* Background image or atmospheric dark gradient fallback */}
      {selectedAsset?.fileUrl ? (
        <>
          <div className="absolute inset-0">
            <AsyncImage
              src={selectedAsset.fileUrl}
              alt={selectedAsset.name}
              onLoad={() => setImgLoaded(true)}
              className={`w-full h-full object-cover transition-opacity duration-500 ${
                imgLoaded ? 'opacity-100' : 'opacity-0'
              }`}
            />
          </div>
          {/* Soft cinematic vignette for readability */}
          <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-black/35" />
        </>
      ) : (
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse at 50% 35%, rgba(16, 185, 129, 0.14) 0%, rgba(15, 23, 42, 0.92) 55%, #07090f 100%)',
          }}
        />
      )}

      {/* Bottom HUD strip: location title + Loading... + progress bar */}
      <div className="relative z-10 w-full max-w-2xl mx-auto px-6 pb-10 pt-6">
        <div className="bg-gray-950/75 backdrop-blur-md border border-white/10 rounded-2xl px-6 py-5 shadow-2xl space-y-3">
          <div className="flex items-end justify-between gap-4">
            <div className="min-w-0">
              {locationName && (
                <div className="text-[11px] uppercase tracking-[0.2em] text-amber-300/90 font-semibold truncate">
                  {locationName}
                </div>
              )}
              <div className="text-xl font-bold tracking-wide text-white flex items-center gap-2">
                <span>Loading…</span>
              </div>
            </div>
            {pct !== null && progress && (
              <div className="text-right shrink-0">
                <div className="text-sm font-mono font-bold text-amber-200 tabular-nums">{pct}%</div>
                <div className="text-[10px] font-mono text-gray-400">
                  {progress.done}/{progress.total} 3D-Modelle
                </div>
              </div>
            )}
          </div>

          {/* Sleek progress bar */}
          <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
            {pct !== null ? (
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-400 via-teal-300 to-amber-300 transition-all duration-200 ease-out"
                style={{ width: `${pct}%` }}
              />
            ) : (
              <div className="h-full w-1/3 rounded-full bg-gradient-to-r from-transparent via-amber-300/90 to-transparent animate-pulse" />
            )}
          </div>

          {!selectedAsset && showUploadHint && (
            <div className="text-[11px] text-gray-400 pt-0.5">
              Tipp: Unter <span className="text-amber-300 font-semibold">Assets → Ladebildschirme</span> kannst du eigene Bilder hochladen, die hier zufällig angezeigt werden.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
