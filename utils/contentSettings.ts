import { useEffect, useState } from 'react';
import type { AssetItem, VideoContentRating } from '../types';

export interface ContentSettings {
  rg18Enabled: boolean;
  explicitEnabled: boolean;
}

const STORAGE_KEY = 'vn_content_settings_v1';

const DEFAULT_SETTINGS: ContentSettings = {
  rg18Enabled: true,
  explicitEnabled: true,
};

const listeners = new Set<(s: ContentSettings) => void>();

function readStoredSettings(): ContentSettings {
  if (typeof window === 'undefined' || !window.localStorage) return { ...DEFAULT_SETTINGS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    return {
      rg18Enabled: typeof parsed?.rg18Enabled === 'boolean' ? parsed.rg18Enabled : DEFAULT_SETTINGS.rg18Enabled,
      explicitEnabled:
        typeof parsed?.explicitEnabled === 'boolean' ? parsed.explicitEnabled : DEFAULT_SETTINGS.explicitEnabled,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

let cachedSettings: ContentSettings = readStoredSettings();

export function getContentSettings(): ContentSettings {
  return cachedSettings;
}

export function setContentSettings(patch: Partial<ContentSettings>): ContentSettings {
  cachedSettings = {
    rg18Enabled: patch.rg18Enabled ?? cachedSettings.rg18Enabled,
    explicitEnabled: patch.explicitEnabled ?? cachedSettings.explicitEnabled,
  };
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cachedSettings));
    }
  } catch {
    // ignore storage quota errors
  }
  listeners.forEach(fn => fn(cachedSettings));
  return cachedSettings;
}

export function useContentSettings(): [ContentSettings, (patch: Partial<ContentSettings>) => void] {
  const [settings, setSettings] = useState<ContentSettings>(() => getContentSettings());

  useEffect(() => {
    const handler = (next: ContentSettings) => setSettings(next);
    listeners.add(handler);
    return () => {
      listeners.delete(handler);
    };
  }, []);

  return [settings, (patch) => { setContentSettings(patch); }];
}

export function isVideoRatingAllowed(
  rating: VideoContentRating | undefined,
  settings: ContentSettings = getContentSettings()
): boolean {
  if (!rating || rating === 'normal') return true;
  if (rating === 'rg18') return settings.rg18Enabled;
  if (rating === 'explicit') return settings.explicitEnabled;
  return true;
}

/**
 * Checks whether a video reference (IndexedDB asset ID or URL) is allowed to play
 * under the current RG 18 / Explicit settings toggles.
 */
export function isVideoAssetPlayable(
  videoRef: string | null | undefined,
  assets: ReadonlyArray<AssetItem> = [],
  settings: ContentSettings = getContentSettings()
): boolean {
  if (!videoRef) return false;
  const match = assets.find(a => a.fileUrl === videoRef || a.id === videoRef);
  const rating: VideoContentRating = match?.videoMeta?.rating ?? 'normal';
  return isVideoRatingAllowed(rating, settings);
}
