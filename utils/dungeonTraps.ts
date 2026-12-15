import type {
  AssetItem,
  Character,
  DungeonZone,
  DungeonZoneTrapConfig,
} from '../types';
import type { RosterEntry } from '../battle/roster';
import { getVideoAssetRating } from './assetUtils';
import { getContentSettings, isVideoRatingAllowed, type ContentSettings } from './contentSettings';

export function rosterEntryKey(entry: Pick<RosterEntry, 'id' | 'characterId'>): string {
  return entry.characterId ?? entry.id;
}

export function isZoneTrapActive(zone: Pick<DungeonZone, 'kind' | 'trapConfig'> | null | undefined): boolean {
  return !!zone && zone.kind === 'event' && !!zone.trapConfig && zone.trapConfig.outcome !== 'none';
}

/**
 * Selects which living party member(s) are hit by a dungeon trap zone.
 * Passive Spark companions are protected from leader/random/all traps unless targeted via 'specific'.
 */
export function pickTrapVictims(
  roster: ReadonlyArray<RosterEntry>,
  defeatedIds: ReadonlySet<string>,
  config: DungeonZoneTrapConfig,
  rng: () => number = Math.random
): RosterEntry[] {
  if (config.outcome === 'none' || roster.length === 0) return [];

  const aliveActive = roster.filter(e => !e.isSpark && !defeatedIds.has(rosterEntryKey(e)));

  if (config.targetMode === 'specific') {
    if (!config.targetCharacterId) return [];
    const target = roster.find(
      e => rosterEntryKey(e) === config.targetCharacterId && !defeatedIds.has(rosterEntryKey(e))
    );
    return target ? [target] : [];
  }

  if (aliveActive.length === 0) return [];

  if (config.targetMode === 'all') {
    return [...aliveActive];
  }

  if (config.targetMode === 'leader') {
    return [aliveActive[0]];
  }

  // targetMode === 'random'
  const idx = Math.min(aliveActive.length - 1, Math.floor(Math.max(0, rng()) * aliveActive.length));
  return [aliveActive[idx]];
}

export interface ResolvedTrapVideo {
  videoSrc: string | null;
  matchedCharacter: boolean;
}

/**
 * Resolves the video to play for an event/trap zone:
 * 1. If `zone.trapConfig.trapVideos` is configured and a victim character is given,
 *    matches against the victim character's `battleVideos` (`rg18.victim` + `explicit.victim`)
 *    respecting content settings.
 * 2. Falls back to `zone.videoSrc` (if playable), then to any playable video in `trapVideos`.
 */
export function resolveTrapVideo(
  zone: Pick<DungeonZone, 'videoSrc' | 'trapConfig'>,
  victimCharacter: Character | undefined,
  assets: ReadonlyArray<AssetItem> = [],
  settings: ContentSettings = getContentSettings(),
  rng: () => number = Math.random
): ResolvedTrapVideo {
  const isPlayable = (ref: string | null | undefined): ref is string => {
    if (!ref) return false;
    const rating = getVideoAssetRating(ref, assets);
    return isVideoRatingAllowed(rating, settings);
  };

  const poolRaw = zone.trapConfig?.trapVideos ?? [];
  const playablePool: string[] = [];
  const seenPool = new Set<string>();
  for (const ref of poolRaw) {
    if (!ref || seenPool.has(ref) || !isPlayable(ref)) continue;
    seenPool.add(ref);
    playablePool.push(ref);
  }

  // 1. Character victim match inside trapVideos pool
  if (playablePool.length > 0 && victimCharacter?.battleVideos) {
    const victimRefs = new Set<string>();
    if (isVideoRatingAllowed('rg18', settings)) {
      for (const r of victimCharacter.battleVideos.rg18?.victim ?? []) {
        if (r) victimRefs.add(r);
      }
    }
    if (isVideoRatingAllowed('explicit', settings)) {
      for (const r of victimCharacter.battleVideos.explicit?.victim ?? []) {
        if (r) victimRefs.add(r);
      }
    }
    const matched = playablePool.filter(r => victimRefs.has(r));
    if (matched.length > 0) {
      const idx = Math.min(matched.length - 1, Math.floor(Math.max(0, rng()) * matched.length));
      return { videoSrc: matched[idx], matchedCharacter: true };
    }
  }

  // 2. Fixed fallback video on the zone
  if (isPlayable(zone.videoSrc)) {
    return { videoSrc: zone.videoSrc, matchedCharacter: false };
  }

  // 3. Generic fallback from trapVideos pool when no fixed video was set
  if (playablePool.length > 0) {
    const idx = Math.min(playablePool.length - 1, Math.floor(Math.max(0, rng()) * playablePool.length));
    return { videoSrc: playablePool[idx], matchedCharacter: false };
  }

  return { videoSrc: null, matchedCharacter: false };
}

export interface PostTrapPartyResult {
  nextDefeatedIds: Set<string>;
  leaderFell: boolean;
  nextLeaderEntry: RosterEntry | null;
  partyWiped: boolean;
  remainingActiveCount: number;
}

/**
 * Computes the updated defeated hero set, whether the front leader fell,
 * who should be promoted to the new 3D leader, and whether the entire active party is wiped.
 */
export function computePostTrapParty(
  roster: ReadonlyArray<RosterEntry>,
  defeatedIds: ReadonlySet<string>,
  victims: ReadonlyArray<RosterEntry>
): PostTrapPartyResult {
  const nextDefeatedIds = new Set<string>(defeatedIds);
  for (const v of victims) {
    nextDefeatedIds.add(rosterEntryKey(v));
  }

  const currentLeader = roster[0];
  const leaderKey = currentLeader ? rosterEntryKey(currentLeader) : null;
  const leaderFell = !!leaderKey && victims.some(v => rosterEntryKey(v) === leaderKey);

  const remainingActive = roster.filter(e => !e.isSpark && !nextDefeatedIds.has(rosterEntryKey(e)));
  const partyWiped = remainingActive.length === 0;
  const nextLeaderEntry = leaderFell && remainingActive.length > 0 ? remainingActive[0] : null;

  return {
    nextDefeatedIds,
    leaderFell,
    nextLeaderEntry,
    partyWiped,
    remainingActiveCount: remainingActive.length,
  };
}
