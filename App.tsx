
import React, { useState, useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Editor, EditorTab } from './components/Editor';
import { Player } from './components/Player';
import { RPGWorld } from './components/RPGWorld';
import { StoryJournal } from './components/StoryJournal';
import { CompanionMenu } from './components/CompanionMenu';
import { DungeonPartyModal } from './components/DungeonPartyModal';
import { SettingsOverlay } from './components/SettingsOverlay';
import { DungeonTestView } from './components/DungeonTestView';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { audioManager } from './utils/audioManager';
import { Character, EnemyTemplate, Scene, GameSaveData, RPGState, WorldMap, ChatMessage, WorldInfo, Chapter, StoryLogEntry, AssetItem, DungeonProject, DungeonReturnPoint, FormationSlotPos } from './types';
import { initCompanionState, applyCompanionSceneEffects, sanitizePartyIds } from './utils/companions';
import { isScenePlayable } from './utils/dungeonEvents';
import { getItem, setItem } from './utils/db';
import {
  dataUrlToBlob,
  detectAssetKind,
  extensionToMime,
  getAssetBlob,
  getAssetRecord,
  getAssetUrl,
  initStoragePersistence,
  listAssetIds,
  mimeToExtension,
  releaseAssetUrl,
  saveAsset,
} from './utils/assetStore';
import {
  LEGACY_PROJECT_ID, ProjectData, ProjectRegistry, saveGameKey, loadRegistry, saveRegistry, createEntry,
  loadProjectFields, saveProjectFields, deleteProjectFields, hasProjectData, collectMediaRefs, mediaRefsOf, pruneUnusedMedia
} from './utils/projects';
import { Dialog } from './components/ui/Dialog';
import { useI18n, translate } from './utils/i18n';
import JSZip from 'jszip';
import { generateSceneSummary } from './services/geminiService';
import { Loader2, AlertTriangle, X } from 'lucide-react';
import { extractImagesFromProject } from './utils/migrateImages';
import { runAssetMigrationV1, MigrationProgress } from './utils/migrateAssets';
import { pruneDeletedAssetsFromDungeons } from './utils/dungeonCleanup';

// Default Data for quick start
const DEFAULT_CHAPTERS: Chapter[] = [
  {
    id: 'ch1',
    order: 1,
    name: 'Chapter 1',
    description: ''
  }
];

const DEFAULT_SCENES: Scene[] = [];

const DEFAULT_CHARS: Character[] = [];

const DEFAULT_MAPS: WorldMap[] = [
  { id: 'map1', name: 'World Map', backgroundSrc: null, spots: [] }
];

const DEFAULT_WORLD: WorldInfo = { 
    description: "",
    factions: [],
    loreLocations: [],
    systemInstruction: '',
    llmProvider: 'gemini',
    llmModel: 'gemini-3.5-flash',
    ollamaUrl: 'http://localhost:11434',
    ollamaNumCtx: 16384,
    ollamaTemperature: 0.8,
    ollamaRepeatPenalty: 1.05,
    openaiApiKey: '',
    openaiBaseUrl: 'https://openrouter.ai/api/v1',
    openaiModel: '',
    comfyUrl: 'http://127.0.0.1:8188',
    comfyEnabled: false,
    comfyWorkflow: ''
};

const PROJECT_STORAGE_KEY = 'vn_creator_project';

// Fields of the removed 2D dice battle system. Old projects still load; these
// values are dropped (no conversion into the new BattleStats, section 6).
const LEGACY_COMBAT_FIELDS = [
  'stats', 'battleIdleSrc', 'battlePrepSrc', 'battleHitSrc', 'battleIdleScale', 'battleIdleOffsetX', 'battleIdleOffsetY',
  'battlePrepScale', 'battlePrepOffsetX', 'battlePrepOffsetY', 'battleHitScale', 'battleHitOffsetX', 'battleHitOffsetY',
  'battleScale', 'sfxWeaponHit', 'sfxWeaponMiss', 'sfxVoiceHit', 'sfxVoiceCrit', 'sfxVoiceDeath',
  'woozySprites', 'finishSprite', 'finishAnimation',
];
const stripLegacyCombatFields = (c: any): Character => {
  if (!c || typeof c !== 'object') return c;
  const out = { ...c };
  for (const k of LEGACY_COMBAT_FIELDS) delete out[k];
  return out as Character;
};

const App: React.FC = () => {
  const [mode, setMode] = useState<'edit' | 'rpg' | 'vn' | 'dungeon_test' | 'dungeon_play'>('edit');
  
  // Data State
  const [worldInfo, setWorldInfo] = useState<WorldInfo>(DEFAULT_WORLD);
  const [chapters, setChapters] = useState<Chapter[]>(DEFAULT_CHAPTERS);
  const [characters, setCharacters] = useState<Character[]>(DEFAULT_CHARS);
  const [enemies, setEnemies] = useState<EnemyTemplate[]>([]);
  const [scenes, setScenes] = useState<Scene[]>(DEFAULT_SCENES);
  const [maps, setMaps] = useState<WorldMap[]>(DEFAULT_MAPS);
  const [dungeonProjects, setDungeonProjects] = useState<DungeonProject[]>([]);
  const [activeDungeonBuildId, setActiveDungeonBuildId] = useState<string | null>(null);
  const [playingDungeonId, setPlayingDungeonId] = useState<string | null>(null);
  const [editorInitialTab, setEditorInitialTab] = useState<EditorTab>('home');
  const [assets, setAssets] = useState<AssetItem[]>([]);

  // When a project-wide 3D dungeon asset is removed, also prune any placements
  // referencing it across all dungeons so no invisible phantom chunks remain.
  const handleUpdateAssets = (nextAssets: AssetItem[]) => {
    const nextIds = new Set(nextAssets.map(a => a.id));
    const removedDungeonAssets = assets.filter(
      a => (a.category === 'dungeon_3d' || a.assetType === 'model') && !nextIds.has(a.id)
    );
    setAssets(nextAssets);
    if (removedDungeonAssets.length > 0) {
      setDungeonProjects(prev => {
        const res = pruneDeletedAssetsFromDungeons(prev, removedDungeonAssets);
        return res.changed ? res.dungeons : prev;
      });
    }
  };
  
  // Game Play State
  const [rpgState, setRpgState] = useState<RPGState>({ 
    currentMapId: 'map1', 
    completedSceneIds: [],
    unlockedIds: [],
    hiddenIds: [],
    ongoingScenes: {},
    storyLog: [], // Init empty log
    dungeonEnemyState: {},
    companions: {},
    defaultPartyIds: [],
  });
  
  const [activeSceneIndex, setActiveSceneIndex] = useState<number>(-1);
  const [vnHistory, setVnHistory] = useState<ChatMessage[]>([]); 

  const [hasSaveGame, setHasSaveGame] = useState(false);

  // Multi-project state
  const { t } = useI18n();
  const [registry, setRegistry] = useState<ProjectRegistry | null>(null);
  const [activeProjectId, setActiveProjectId] = useState<string>(LEGACY_PROJECT_ID);
  const [isReady, setIsReady] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const registryRef = useRef<ProjectRegistry | null>(null);
  const activeIdRef = useRef<string>(LEGACY_PROJECT_ID);
  const readyRef = useRef(false);
  const busyRef = useRef(false);
  const initStartedRef = useRef(false);
  const touchRef = useRef(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingPruneRef = useRef<Set<string>>(new Set());
  const prevCoverRef = useRef<{ id: string; cover: string | null } | null>(null);
  const appliedRef = useRef<any>(null);
  const stateRef = useRef<any>({});
  const modeRef = useRef<string>('edit');
  
  // New States for Journal, Companions, Party Picker and Loading
  const [showJournal, setShowJournal] = useState(false);
  const [showCompanions, setShowCompanions] = useState(false);
  const [pendingDungeonId, setPendingDungeonId] = useState<string | null>(null);
  const [dungeonReturnPoint, setDungeonReturnPoint] = useState<DungeonReturnPoint | null>(null);
  const [activeDungeonPartyIds, setActiveDungeonPartyIds] = useState<string[] | undefined>(undefined);
  const [activeDungeonFormation, setActiveDungeonFormation] = useState<Record<string, FormationSlotPos> | undefined>(undefined);
  const [generatingSummary, setGeneratingSummary] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [migrationProgress, setMigrationProgress] = useState<MigrationProgress | null>(null);
  const [lowStorageWarning, setLowStorageWarning] = useState<string | null>(null);

  // Background Music State
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [currentBgmUrl, setCurrentBgmUrl] = useState<string | undefined>(undefined);
  const [isDungeonBattleActive, setIsDungeonBattleActive] = useState(false);

  // Always-current snapshot for async persistence code
  stateRef.current = { worldInfo, chapters, characters, enemies, scenes, maps, assets, dungeonProjects };
  modeRef.current = mode;

  // Background Music Volume Sync
  useEffect(() => {
    if (audioRef.current) {
        audioRef.current.volume = audioManager.bgmVolume;
    }
    const handleVolumeChange = (e: any) => {
        if (audioRef.current && e.detail !== undefined) {
            audioRef.current.volume = e.detail;
        }
    };
    window.addEventListener('bgmVolumeChanged', handleVolumeChange);
    return () => window.removeEventListener('bgmVolumeChanged', handleVolumeChange);
  }, []);

  // ---------------------------------------------------------------------------
  // Multi-project persistence
  // ---------------------------------------------------------------------------
  const normalizeData = (data: ProjectData): Required<Pick<ProjectData, 'chapters' | 'characters' | 'enemies' | 'scenes' | 'maps' | 'assets' | 'dungeonProjects'>> & { worldInfo: WorldInfo } => {
    const w = data.worldInfo || {};
    // Legacy fields of the old dice battle system are dropped (diceConfig)
    const { diceConfig: _legacyDice, ...wRest } = w as any;
    const worldInfo: WorldInfo = {
      ...DEFAULT_WORLD,
      ...wRest,
      description: w.description || '',
      factions: w.factions || [],
      loreLocations: w.loreLocations || [],
      systemInstruction: w.systemInstruction || '',
      llmProvider: w.llmProvider || 'gemini',
      llmModel: w.llmModel || 'gemini-3.5-flash',
      ollamaUrl: w.ollamaUrl || 'http://localhost:11434',
      ollamaNumCtx: w.ollamaNumCtx ?? 16384,
      ollamaTemperature: w.ollamaTemperature ?? 0.8,
      ollamaRepeatPenalty: w.ollamaRepeatPenalty ?? 1.05,
      openaiApiKey: w.openaiApiKey ?? '',
      openaiBaseUrl: w.openaiBaseUrl ?? 'https://openrouter.ai/api/v1',
      openaiModel: w.openaiModel ?? '',
      comfyUrl: w.comfyUrl || 'http://127.0.0.1:8188',
      comfyEnabled: !!w.comfyEnabled,
      comfyWorkflow: w.comfyWorkflow || ''
    };

    const chapters: Chapter[] = data.chapters && data.chapters.length > 0
      ? data.chapters.map((c: any, index: number) => ({ ...c, order: c.order ?? index + 1 }))
      : structuredClone(DEFAULT_CHAPTERS);
    const firstChapterId = chapters[0].id;

    const scenes: Scene[] = (data.scenes || []).map((s: any, index: number) => ({
      ...s,
      chapterId: s.chapterId || firstChapterId,
      order: s.order ?? index + 1,
      isMainScene: s.isMainScene ?? true,
      effects: s.effects || s.unlocks || [],
      isRepeatable: s.isRepeatable || false,
      locationName: s.locationName || s.name || 'Unknown Location',
      aiInstructions: s.aiInstructions || '',
      sensoryDetails: s.sensoryDetails || '',
      environmentDetails: s.environmentDetails || '',
      relevantFactionIds: s.relevantFactionIds ?? undefined,
      relevantLocationIds: s.relevantLocationIds ?? undefined,
    }));


    let maps: WorldMap[];
    if (data.maps && data.maps.length > 0) maps = data.maps;
    else if (data.mapConfig) maps = [{ ...data.mapConfig, id: 'map1', name: 'Default Map' }];
    else maps = structuredClone(DEFAULT_MAPS);
    // Old 2D battle spots are removed (the battle system now lives in the dungeons)
    maps = maps.map(m => ({
      ...m,
      spots: (m.spots || []).filter((sp: any) => sp.type !== 'battle').map(({ battleId: _b, ...sp }: any) => sp),
    }));
    // Old battle unlock effects are dropped
    for (const sc of scenes) sc.effects = (sc.effects || []).filter((e: any) => e.type !== 'battle');
    // Old combat fields on characters are ignored (no conversion, section 6)
    const characters = (data.characters || []).map(stripLegacyCombatFields);

    return {
      worldInfo,
      chapters,
      characters,
      enemies: data.enemies || [],
      scenes,
      maps,
      assets: data.assets || [],
      dungeonProjects: data.dungeonProjects || [],
    };
  };

  /** Puts a normalized project into React state (and remembers it as the "unchanged" snapshot for autosave) */
  const applyData = (norm: ReturnType<typeof normalizeData>, savedGame: GameSaveData | null) => {
    const characters = savedGame?.characterState
      ? norm.characters.map(c => {
          const st = savedGame.characterState?.[c.id];
          return st ? { ...c, ...st } : c;
        })
      : norm.characters;
    const snapshot = { ...norm, characters };
    appliedRef.current = snapshot;
    stateRef.current = snapshot;
    prevCoverRef.current = { id: activeIdRef.current, cover: norm.worldInfo.projectMeta?.coverImageId ?? null };
    setWorldInfo(snapshot.worldInfo);
    setChapters(snapshot.chapters);
    setCharacters(snapshot.characters);
    setEnemies(snapshot.enemies);
    setScenes(snapshot.scenes);
    setMaps(snapshot.maps);
    setAssets(snapshot.assets);
    setDungeonProjects(snapshot.dungeonProjects);
    // leave any running game session behind
    setRpgState({
      currentMapId: snapshot.maps[0]?.id || 'map1',
      completedSceneIds: [], unlockedIds: [], hiddenIds: [], ongoingScenes: {}, storyLog: [], dungeonEnemyState: {},
      companions: {}, defaultPartyIds: [],
    });
    setShowCompanions(false);
    setPendingDungeonId(null);
    setActiveDungeonPartyIds(undefined);
    setVnHistory([]);
    setActiveSceneIndex(-1);
    setMode('edit');
  };

  const updateRegistry = async (fn: (reg: ProjectRegistry) => ProjectRegistry) => {
    const next = fn(registryRef.current!);
    registryRef.current = next;
    setRegistry(next);
    await saveRegistry(next);
  };

  /** Persists the open project right now (debounced autosave and all project switches go through here) */
  const flushSave = async () => {
    if (saveTimerRef.current) { clearTimeout(saveTimerRef.current); saveTimerRef.current = null; }
    if (!readyRef.current || !registryRef.current) return;
    const id = activeIdRef.current;
    const d = stateRef.current;
    const touch = touchRef.current;
    touchRef.current = false;
    await saveProjectFields(id, d);
    const meta = d.worldInfo?.projectMeta;
    await updateRegistry(reg => ({
      ...reg,
      projects: reg.projects.map(p => p.id === id
        ? { ...p, title: meta?.title ?? '', coverImageId: meta?.coverImageId ?? null, updatedAt: touch ? Date.now() : p.updatedAt }
        : p),
    }));
    if (pendingPruneRef.current.size > 0) {
      const candidates = pendingPruneRef.current;
      pendingPruneRef.current = new Set();
      await pruneUnusedMedia(candidates);
    }
  };

  const loadIntoState = async (id: string) => {
    const data = await loadProjectFields(id);
    const savedGame = await getItem<GameSaveData>(saveGameKey(id));
    activeIdRef.current = id;
    setActiveProjectId(id);
    applyData(normalizeData(data), savedGame || null);
    setHasSaveGame(!!savedGame);
    setEditorInitialTab('home');
  };

  /** Runs a project switch/create/delete with autosave paused so nothing is written into the wrong project */
  const transition = async (fn: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      await flushSave();
      readyRef.current = false;
      await fn();
    } catch (e) {
      console.error('Project operation failed', e);
    } finally {
      readyRef.current = true;
      busyRef.current = false;
    }
  };

  const handleSelectProject = (id: string) => {
    if (id === activeIdRef.current) return;
    transition(async () => {
      await loadIntoState(id);
      await updateRegistry(reg => ({ ...reg, activeId: id }));
    });
  };

  const handleCreateProject = () => {
    transition(async () => {
      const id = crypto.randomUUID();
      const norm = normalizeData({});
      await saveProjectFields(id, norm);
      await updateRegistry(reg => ({ activeId: id, projects: [...reg.projects, createEntry(id)] }));
      activeIdRef.current = id;
      setActiveProjectId(id);
      applyData(norm, null);
      setHasSaveGame(false);
      setEditorInitialTab('home');
    });
  };

  const handleDeleteProject = () => {
    setShowDeleteDialog(false);
    transition(async () => {
      const id = activeIdRef.current;
      const reg = registryRef.current!;
      const known = new Set(await listAssetIds());
      const refs = collectMediaRefs(stateRef.current, known);
      const idx = reg.projects.findIndex(p => p.id === id);
      await deleteProjectFields(id);
      const remaining = reg.projects.filter(p => p.id !== id);
      if (remaining.length > 0) {
        const next = remaining[Math.min(idx, remaining.length - 1)];
        await updateRegistry(() => ({ activeId: next.id, projects: remaining }));
        await loadIntoState(next.id);
      } else {
        // last project deleted: start over with an empty one
        const newId = crypto.randomUUID();
        const norm = normalizeData({});
        await saveProjectFields(newId, norm);
        await updateRegistry(() => ({ activeId: newId, projects: [createEntry(newId)] }));
        activeIdRef.current = newId;
        setActiveProjectId(newId);
        applyData(norm, null);
        setHasSaveGame(false);
        setEditorInitialTab('home');
      }
      await pruneUnusedMedia(refs);
    });
  };

  // Load registry + active project on mount (legacy single-project data becomes project "main")
  useEffect(() => {
    if (initStartedRef.current) return;
    initStartedRef.current = true;
    const initLoad = async () => {
        initStoragePersistence().then(status => {
            if (status.lowSpace) {
                const freePct = Math.round(status.freeRatio * 100);
                setLowStorageWarning(
                    `Wenig Speicherplatz im Browser verfügbar (${freePct} % frei). Bitte exportiere deine Projekte regelmäßig oder optimiere Medien.`
                );
            }
        }).catch(() => {});

        try {
            await runAssetMigrationV1((progress) => setMigrationProgress(progress));
        } catch (e) {
            console.error("Asset migration V1 failed:", e);
            setLowStorageWarning(
                "Asset-Migration wurde wegen eines Fehlers unterbrochen. Bestehende Daten blieben erhalten und werden beim nächsten Start erneut migriert."
            );
        } finally {
            setMigrationProgress(null);
        }

        let reg = await loadRegistry();
        let id: string;
        let data: ProjectData = {};

        if (reg) {
            id = reg.projects.some(p => p.id === reg!.activeId) ? reg.activeId : reg.projects[0].id;
            data = await loadProjectFields(id);
        } else {
            // First start with multi-project support: adopt whatever the single-project version stored
            id = LEGACY_PROJECT_ID;
            try {
                data = await loadProjectFields(id);
            } catch (e) {
                console.error("IDB load project error", e);
            }
            if (!hasProjectData(data)) {
                let lsProject: string | null = null;
                try { lsProject = localStorage.getItem(PROJECT_STORAGE_KEY); } catch { /* blocked in sandboxed iframe */ }
                const legacyData = await getItem<ProjectData>(PROJECT_STORAGE_KEY); // old keyval store
                if (lsProject || legacyData) {
                    try { data = legacyData || JSON.parse(lsProject!); } catch (e) {}
                }
            }
        }

        // Fallback extraction for very old localStorage projects not yet extracted into IndexedDB
        const migrated = await getItem('mediaExtracted');
        if (!migrated) {
            if (hasProjectData(data)) {
                setIsProcessing(true);
                try {
                    data = await extractImagesFromProject(data);
                    await saveProjectFields(id, data);
                } catch (e) {
                    console.error("Migration failed", e);
                } finally {
                    setIsProcessing(false);
                }
            }
            try { await setItem('mediaExtracted', true); } catch { /* ignore storage restrictions */ }
        }

        const norm = normalizeData(data);
        if (!reg) {
            const entry = createEntry(id, norm.worldInfo.projectMeta?.title ?? '');
            entry.coverImageId = norm.worldInfo.projectMeta?.coverImageId ?? null;
            if (norm.worldInfo.projectMeta?.lastEdited) entry.updatedAt = norm.worldInfo.projectMeta.lastEdited;
            reg = { activeId: id, projects: [entry] };
            try { await saveRegistry(reg); } catch { /* ignore storage restrictions */ }
        }
        registryRef.current = reg;
        setRegistry(reg);

        const savedGame = await getItem<GameSaveData>(saveGameKey(id));
        activeIdRef.current = id;
        setActiveProjectId(id);
        applyData(norm, savedGame || null);
        setHasSaveGame(!!savedGame);
        readyRef.current = true;
        setIsReady(true);
    };
    initLoad().catch(e => console.error('Init failed', e));
  }, []);

  // Autosave (debounced) whenever project data changes
  useEffect(() => {
    if (!readyRef.current) return;
    const s = stateRef.current;
    const a = appliedRef.current;
    if (a && a.worldInfo === s.worldInfo && a.chapters === s.chapters && a.characters === s.characters && a.enemies === s.enemies && a.scenes === s.scenes
        && a.maps === s.maps && a.assets === s.assets && a.dungeonProjects === s.dungeonProjects) return;
    const cover = s.worldInfo?.projectMeta?.coverImageId ?? null;
    const prev = prevCoverRef.current;
    if (prev && prev.id === activeIdRef.current && prev.cover && prev.cover !== cover) pendingPruneRef.current.add(prev.cover);
    prevCoverRef.current = { id: activeIdRef.current, cover };
    if (modeRef.current === 'edit') touchRef.current = true;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => { flushSave().catch(console.error); }, 500);
  }, [worldInfo, chapters, characters, enemies, scenes, maps, assets, dungeonProjects]);

  // Don't lose the last edits when the tab is hidden or closed
  useEffect(() => {
    const flush = () => { flushSave().catch(() => {}); };
    const onVis = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVis);
    return () => { window.removeEventListener('pagehide', flush); document.removeEventListener('visibilitychange', onVis); };
  }, []);

  const handleQuickSave = async () => {
    touchRef.current = true;
    await flushSave();
    return true;
  };

  const handleExportProject = async (includeMedia: boolean = true) => {
    setIsProcessing(true);
    try {
      const data = { worldInfo, chapters, characters, enemies, scenes, maps, dungeonProjects, assets };
      // Only media that this project actually references (the shared store may hold other projects' files)
      const ownMedia = await mediaRefsOf(data);
      
      const zip = new JSZip();
      zip.file("project.json", JSON.stringify(data, null, 2), { compression: 'DEFLATE' });

      if (includeMedia) {
        const assetsFolder = zip.folder("assets");
        if (assetsFolder) {
          const assetIds = Array.from(ownMedia);
          for (const id of assetIds) {
            const rec = await getAssetRecord(id);
            if (rec?.blob) {
              const ext = mimeToExtension(rec.mime, rec.kind);
              assetsFolder.file(`${id}.${ext}`, rec.blob, { compression: 'STORE' });
              continue;
            }
            const fallbackBlob = await getAssetBlob(id);
            if (fallbackBlob) {
              const mime = fallbackBlob.type || 'application/octet-stream';
              const ext = mimeToExtension(mime, detectAssetKind(mime));
              assetsFolder.file(`${id}.${ext}`, fallbackBlob, { compression: 'STORE' });
            }
          }
        }
      }

      const blob = await zip.generateAsync({ type: 'blob' });
      const href = URL.createObjectURL(blob);
      
      const link = document.createElement('a');
      link.href = href;
      const mediaSuffix = includeMedia ? "" : "-light";
      const slug = (worldInfo.projectMeta?.title || '').trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'project';
      link.download = `vn-${slug}-${new Date().toISOString().slice(0,10)}${mediaSuffix}.zip`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(href);
    } catch (e) {
      console.error("Failed to export project: ", e);
      alert("Failed to export project due to memory limits. Try exporting 'Light (nur Daten)' instead.");
    } finally {
      setIsProcessing(false);
    }
  };

  const handleExportSave = async () => {
      const savedGame = await getItem<GameSaveData>(saveGameKey(activeIdRef.current));
      if (!savedGame) {
          alert("No save game found!");
          return;
      }
      const jsonString = JSON.stringify(savedGame, null, 2);
      const blob = new Blob([jsonString], { type: 'application/json' });
      const href = URL.createObjectURL(blob);
      
      const link = document.createElement('a');
      link.href = href;
      link.download = `vn-savegame-${new Date().toISOString().slice(0,10)}.save.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(href);
  };

  const handleImportSave = (file: File) => {
      const reader = new FileReader();
      reader.onload = async (e) => {
        try {
            const content = e.target?.result as string;
            const data = JSON.parse(content) as GameSaveData;
            if (data.rpgState) {
                await setItem(saveGameKey(activeIdRef.current), data);
                setHasSaveGame(true);
                alert("Save Game imported successfully! Click 'Continue' to play.");
            } else {
                throw new Error("Invalid Save Data format.");
            }
        } catch(error) {
            console.error("Save Import failed", error);
            alert("Failed to load save file. Invalid or corrupt save game.");
        }
      }
      reader.readAsText(file);
  };

  const parseProjectFile = async (file: File): Promise<any> => {
      let data: any = null;

      if (file.name.endsWith('.zip')) {
        const zip = new JSZip();
        const unzipped = await zip.loadAsync(file);
        
        // Extract project.json
        const projectFile = unzipped.file("project.json");
        if (!projectFile) throw new Error("project.json not found in ZIP.");
        const content = await projectFile.async("text");
        data = JSON.parse(content);

        // Collect media entries and import them directly as Blobs in bounded batches
        const mediaEntries: Array<{ filename: string; zipObj: JSZip.JSZipObject }> = [];
        for (const zipPath of Object.keys(unzipped.files)) {
          const zipObj = unzipped.files[zipPath];
          if (zipObj.dir) continue;
          const filename = zipPath.split('/').pop();
          if (!filename || filename === 'project.json') continue;
          mediaEntries.push({ filename, zipObj });
        }

        const IMPORT_BATCH_SIZE = 12;
        let mediaCount = 0;

        for (let i = 0; i < mediaEntries.length; i += IMPORT_BATCH_SIZE) {
          const batch = mediaEntries.slice(i, i + IMPORT_BATCH_SIZE);
          await Promise.all(
            batch.map(async ({ filename, zipObj }) => {
              try {
                if (filename.endsWith('.txt')) {
                  const id = filename.slice(0, -4);
                  const text = (await zipObj.async("text")).trim();
                  if (text.length > 0) {
                    const blob = text.startsWith('data:')
                      ? dataUrlToBlob(text)
                      : new Blob([text], { type: 'text/plain' });
                    await saveAsset(id, blob);
                    mediaCount++;
                  }
                } else if (filename.includes('___') && filename.endsWith('.bin')) {
                  const baseName = filename.slice(0, -4);
                  const sepIdx = baseName.indexOf('___');
                  if (sepIdx > 0) {
                    const id = baseName.slice(0, sepIdx);
                    const mimeType = baseName.slice(sepIdx + 3).replace('_', '/');
                    const rawBlob = await zipObj.async("blob");
                    if (rawBlob && rawBlob.size > 0) {
                      await saveAsset(id, new Blob([rawBlob], { type: mimeType }), {
                        mime: mimeType,
                        kind: detectAssetKind(mimeType),
                      });
                      mediaCount++;
                    }
                  }
                } else {
                  const extMatch = filename.match(/\.(webp|png|jpg|jpeg|gif|svg|avif|glb|gltf|mp3|wav|ogg|m4a|flac|mp4|webm|mov)$/i);
                  if (extMatch) {
                    const ext = extMatch[1].toLowerCase();
                    const id = filename.slice(0, filename.lastIndexOf('.'));
                    const mimeType = extensionToMime(ext);
                    const rawBlob = await zipObj.async("blob");
                    if (rawBlob && rawBlob.size > 0) {
                      await saveAsset(id, new Blob([rawBlob], { type: mimeType }), {
                        mime: mimeType,
                        kind: detectAssetKind(mimeType),
                      });
                      mediaCount++;
                    }
                  }
                }
              } catch (err) {
                console.error("Error importing media file:", filename, err);
              }
            })
          );
        }

        console.log(`Successfully imported ${mediaCount} media files into IndexedDB assets store.`);
      } else {
        // Fallback for legacy JSON imports
        const content = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = (e) => resolve(e.target?.result as string);
          reader.onerror = reject;
          reader.readAsText(file);
        });
        data = JSON.parse(content);
      }
    return data;
  };

  /** Writes a normalized project into the active project (replace) or into a brand-new one */
  const runImport = async (file: File, mode: 'replace' | 'new') => {
    setIsProcessing(true);
    try {
      await flushSave();
    } catch (e) { console.error(e); }
    readyRef.current = false;
    try {
      let raw = await parseProjectFile(file);
      raw = await extractImagesFromProject(raw);
      await setItem('mediaExtracted', true);
      const norm = normalizeData(raw);
      const fileTitle = file.name.replace(/\.(zip|json)$/i, '');

      if (mode === 'replace') {
        const id = activeIdRef.current;
        const known = new Set(await listAssetIds());
        const oldRefs = collectMediaRefs(stateRef.current, known);
        // A file without project details keeps the details of the open project
        if (!norm.worldInfo.projectMeta) norm.worldInfo.projectMeta = stateRef.current.worldInfo.projectMeta;
        await saveProjectFields(id, norm);
        applyData(norm, null);
        const meta = norm.worldInfo.projectMeta;
        await updateRegistry(reg => ({
          ...reg,
          projects: reg.projects.map(p => p.id === id ? { ...p, title: meta?.title ?? '', coverImageId: meta?.coverImageId ?? null, updatedAt: Date.now() } : p),
        }));
        await pruneUnusedMedia(oldRefs);
      } else {
        const id = crypto.randomUUID();
        const meta = norm.worldInfo.projectMeta ?? { title: '' };
        if (!meta.title?.trim()) meta.title = fileTitle;
        norm.worldInfo.projectMeta = meta;
        await saveProjectFields(id, norm);
        const entry = { ...createEntry(id, meta.title), coverImageId: meta.coverImageId ?? null };
        await updateRegistry(reg => ({ activeId: id, projects: [...reg.projects, entry] }));
        activeIdRef.current = id;
        setActiveProjectId(id);
        applyData(norm, null);
        setHasSaveGame(false);
        setEditorInitialTab('home');
      }
      alert(translate('project.import.done'));
    } catch (error) {
      console.error("Import failed", error);
      alert(translate('project.import.failed'));
    } finally {
      readyRef.current = true;
      setIsProcessing(false);
    }
  };

  // Import always asks first: overwrite the open project or create a new one
  const handleImportProject = (file: File) => setImportFile(file);

  const handleStartNewGame = () => {
    // Reset Relationship Values to startValue and reset keyMoments for a new game
    const resetChars = characters.map(c => {
        if (c.relationship) {
            return { 
                ...c, 
                relationship: { 
                    ...c.relationship, 
                    currentValue: c.relationship.startValue,
                    keyMoments: []  // NEU: Auch keyMoments zurücksetzen
                } 
            };
        }
        return c;
    });
    setCharacters(resetChars);

    // Default start at first chapter (sorted chronologically)
    const sortedChaps = [...chapters].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const firstChapter = sortedChaps[0];
    const firstChapterId = firstChapter?.id || chapters[0]?.id || 'ch1';

    // Find the first scene in the first chapter
    const firstChapterScenes = scenes
        .filter(s => s.chapterId === firstChapterId)
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const firstScene = firstChapterScenes[0];

    // Determine initial map mapped to the first scene in the first chapter
    let initialMapId = maps[0]?.id || 'map1';
    if (firstScene) {
        if (firstScene.mapId && maps.some(m => m.id === firstScene.mapId)) {
            initialMapId = firstScene.mapId;
        } else {
            const mapWithSceneSpot = maps.find(m => m.spots?.some(spot => spot.type === 'scene' && spot.sceneId === firstScene.id));
            if (mapWithSceneSpot) {
                initialMapId = mapWithSceneSpot.id;
            }
        }
    }

    const initialCompanions = initCompanionState(resetChars);

    setRpgState({ 
        currentChapterId: firstChapterId,
        currentMapId: initialMapId, 
        completedSceneIds: [], 
        unlockedIds: [],
        hiddenIds: [],
        ongoingScenes: {},
        storyLog: [],
        dungeonEnemyState: {},
        companions: initialCompanions.companions,
        defaultPartyIds: initialCompanions.defaultPartyIds,
    });
    setShowCompanions(false);
    setPendingDungeonId(null);
    setActiveDungeonPartyIds(undefined);
    setActiveDungeonFormation(undefined);
    setVnHistory([]);
    setActiveSceneIndex(-1);
    setMode('rpg');
  };

  const handleContinueGame = async () => {
    let savedGame = await getItem<GameSaveData>(saveGameKey(activeIdRef.current));
    if (savedGame) {
      try {
        const safeMapId = maps.find(m => m.id === savedGame!.rpgState.currentMapId) ? savedGame!.rpgState.currentMapId : maps[0].id;
        // Backwards compatibility for savegames created before the companion tracker existed
        const fallbackCompanions = savedGame.rpgState.companions === undefined
          ? initCompanionState(characters)
          : {
              companions: savedGame.rpgState.companions || {},
              defaultPartyIds: savedGame.rpgState.defaultPartyIds || [],
            };
        
        setRpgState({ 
            ...savedGame.rpgState, 
            currentMapId: safeMapId,
            dungeonEnemyState: savedGame.rpgState.dungeonEnemyState || {},
            unlockedIds: savedGame.rpgState.unlockedIds || [], 
            hiddenIds: savedGame.rpgState.hiddenIds || [], 
            ongoingScenes: savedGame.rpgState.ongoingScenes || {},
            storyLog: savedGame.rpgState.storyLog || [],
            companions: fallbackCompanions.companions,
            defaultPartyIds: fallbackCompanions.defaultPartyIds,
        });

        // Apply saved character state (relationships)
        if (savedGame.characterState) {
            setCharacters(prevChars => prevChars.map(c => {
                const savedState = savedGame.characterState?.[c.id];
                // Deep merge relationship status
                if (savedState) return { ...c, ...savedState };
                return c;
            }));
        }
        
        setShowCompanions(false);
        setPendingDungeonId(null);
        setActiveDungeonPartyIds(undefined);
        setActiveDungeonFormation(undefined);

        if (savedGame.vnState) {
          setActiveSceneIndex(savedGame.vnState.currentSceneIndex);
          setVnHistory(savedGame.vnState.history);
          setMode('vn');
        } else {
          setMode('rpg');
        }
      } catch (e) {
        console.error("Corrupt save file");
        handleStartNewGame();
      }
    }
  };

  const handleSaveGameInternal = async (updatedRpgState: RPGState, vnState: any | null) => {
      // Create a map of character updates (mainly for relationships) to save
      const charStateMap: Record<string, Partial<Character>> = {};
      characters.forEach(c => {
          if (c.relationship) {
              charStateMap[c.id] = { relationship: c.relationship };
          }
      });

      const saveData: GameSaveData = {
        rpgState: updatedRpgState,
        vnState: vnState,
        characterState: charStateMap,
        timestamp: Date.now()
      };
      await setItem(saveGameKey(activeIdRef.current), saveData);
      setHasSaveGame(true);
      return true;
  };

  const handleInteraction = (type: 'scene'|'transition'|'character'|'dungeon', id: string) => {
      // Check if locked/hidden first
      if (rpgState.hiddenIds.includes(id)) return;

      if (type === 'transition') {
          if (maps.find(m => m.id === id)) {
              setRpgState(prev => ({ ...prev, currentMapId: id }));
          }
      } else if (type === 'character') {
          const charId = id;
          const char = characters.find(c => c.id === charId);
          if (!char) return;

          const availableScenes = scenes.filter(s => s.characters.some(c => c.characterId === charId));
          
          const playableScene = availableScenes.find(s => isScenePlayable(s, scenes, rpgState));

          if (playableScene) {
             setDungeonReturnPoint(null);
             startScene(playableScene);
          } else {
             alert(`${char.name} has nothing new to say right now.`);
          }

      } else if (type === 'dungeon') {
         // Open pre-dungeon party picker so the player can choose companions & marching order
         const dungeon = dungeonProjects.find(d => d.id === id);
         if (dungeon) {
             setPendingDungeonId(dungeon.id);
         }
      } else {
          const scene = scenes.find(s => s.id === id);
          if (scene) {
              setDungeonReturnPoint(null);
              startScene(scene);
          }
      }
  };

  const startScene = (scene: Scene) => {
      const realIndex = scenes.findIndex(s => s.id === scene.id);
      setActiveSceneIndex(realIndex);
      
      const existingHistory = rpgState.ongoingScenes?.[scene.id] || [];
      setVnHistory(existingHistory);
      
      setMode('vn');
  };

  const handleSceneExit = async (completed: boolean, history: ChatMessage[]) => {
      const activeScene = scenes[activeSceneIndex];
      const sceneId = activeScene.id;
      
      let newState = { ...rpgState };

      if (completed) {
          // --- SUMMARY GENERATION ---
          setGeneratingSummary(true);
          // Only generate summary if it's the first completion OR repeatable?
          // Let's generate every time for now to keep a log of repeat visits.
          const summaryRes = await generateSceneSummary(activeScene, characters, history, worldInfo);
          
          const presentNpcs = activeScene.characters
              .map(sc => characters.find(c => c.id === sc.characterId && !c.isPlayer))
              .filter((c): c is Character => !!c);

          const newEntry: StoryLogEntry = {
              id: crypto.randomUUID(),
              sceneName: activeScene.name,
              locationName: activeScene.locationName || 'Unknown',
              charactersInvolved: presentNpcs.map(c => c.name),
              presentCharacterIds: presentNpcs.map(c => c.id),
              summary: summaryRes.summary || "Summary generation failed.",
              importance: summaryRes.importance || 'major',
              tags: summaryRes.tags || [],
              referencedCharacterIds: summaryRes.referencedCharacterIds || [],
              timestamp: Date.now()
          };
          
          setGeneratingSummary(false);

          const newCompletedIds = [...rpgState.completedSceneIds];
          if (!newCompletedIds.includes(sceneId)) newCompletedIds.push(sceneId);
          
          const { [sceneId]: _, ...remainingScenes } = newState.ongoingScenes || {};
          
          const newUnlockedIds = [...rpgState.unlockedIds];
          const newHiddenIds = [...rpgState.hiddenIds];

          if (activeScene.effects) {
              activeScene.effects.forEach(effect => {
                  if (effect.type === 'companion') return;
                  const targetId = effect.targetId;
                  const action = effect.action || 'unlock'; 

                  if (action === 'unlock') {
                      if (!newUnlockedIds.includes(targetId)) newUnlockedIds.push(targetId);
                      const hideIdx = newHiddenIds.indexOf(targetId);
                      if (hideIdx > -1) newHiddenIds.splice(hideIdx, 1);
                  } else if (action === 'lock') {
                      if (!newHiddenIds.includes(targetId)) newHiddenIds.push(targetId);
                  }
              });
          }

          const companionUpdate = applyCompanionSceneEffects(newState, activeScene.effects, characters);

          // Append to log without overwriting
          const newStoryLog = [...(rpgState.storyLog || []), newEntry];

          newState = { 
              ...newState, 
              completedSceneIds: newCompletedIds,
              unlockedIds: newUnlockedIds,
              hiddenIds: newHiddenIds,
              ongoingScenes: remainingScenes,
              storyLog: newStoryLog,
              companions: companionUpdate.companions,
              defaultPartyIds: companionUpdate.defaultPartyIds,
          };

      } else {
          newState = {
              ...newState,
              ongoingScenes: { ...newState.ongoingScenes, [sceneId]: history }
          };
      }
      
      setRpgState(newState);
      await handleSaveGameInternal(newState, null);
      if (dungeonReturnPoint) {
          setPlayingDungeonId(dungeonReturnPoint.dungeonId);
          setMode('dungeon_play');
      } else {
          setMode('rpg');
      }
  };

  const handleUpdateJournal = (entryId: string, newSummary: string) => {
      const updatedLog = rpgState.storyLog.map(entry => 
          entry.id === entryId ? { ...entry, summary: newSummary } : entry
      );
      setRpgState(prev => ({ ...prev, storyLog: updatedLog }));
      // Auto-save changes
      handleSaveGameInternal({ ...rpgState, storyLog: updatedLog }, null);
  };

  const handleUpdateDefaultParty = (
      nextPartyIds: string[],
      nextFormation: Record<string, FormationSlotPos>,
      nextTieBreak?: string
  ) => {
      const sanitized = sanitizePartyIds(nextPartyIds, characters, rpgState.companions);
      const nextState: RPGState = {
          ...rpgState,
          defaultPartyIds: sanitized,
          partyFormation: nextFormation,
          formationLeaderTieBreak: nextTieBreak,
      };
      setRpgState(nextState);
      handleSaveGameInternal(nextState, null).catch(err => console.warn('party save failed:', err));
  };

  const handleConfirmDungeonParty = (
      partyIds: string[],
      formation: Record<string, FormationSlotPos>,
      leaderTieBreak?: string
  ) => {
      if (!pendingDungeonId) return;
      // Persist the chosen formation/tie-break so subsequent dungeons remember it
      const nextState: RPGState = {
          ...rpgState,
          partyFormation: { ...(rpgState.partyFormation || {}), ...formation },
          formationLeaderTieBreak: leaderTieBreak,
      };
      setRpgState(nextState);
      handleSaveGameInternal(nextState, null).catch(err => console.warn('formation save failed:', err));
      setActiveDungeonPartyIds(partyIds);
      setActiveDungeonFormation(formation);
      setDungeonReturnPoint(null);
      setPlayingDungeonId(pendingDungeonId);
      setPendingDungeonId(null);
      setMode('dungeon_play');
  };

  const activeMap = maps.find(m => m.id === rpgState.currentMapId) || maps[0];
  const activeDungeon =
    mode === 'dungeon_play'
      ? dungeonProjects.find(d => d.id === playingDungeonId)
      : mode === 'dungeon_test'
        ? dungeonProjects.find(d => d.id === activeDungeonBuildId)
        : undefined;

  useEffect(() => {
    if (mode !== 'dungeon_play' && mode !== 'dungeon_test' && isDungeonBattleActive) {
      setIsDungeonBattleActive(false);
    }
  }, [mode, isDungeonBattleActive]);

  // Background Music Logic
  useEffect(() => {
    let targetBgm: string | undefined = undefined;

    if (mode === 'rpg') {
        targetBgm = activeMap?.bgmUrl;
    } else if (mode === 'vn' && activeSceneIndex >= 0) {
        targetBgm = scenes[activeSceneIndex]?.bgmUrl || activeMap?.bgmUrl;
    } else if (mode === 'dungeon_play') {
        targetBgm = isDungeonBattleActive
          ? (activeDungeon?.battleBgmUrl || activeDungeon?.bgmUrl || activeMap?.bgmUrl)
          : (activeDungeon?.bgmUrl || activeMap?.bgmUrl);
    } else if (mode === 'dungeon_test') {
        targetBgm = isDungeonBattleActive
          ? (activeDungeon?.battleBgmUrl || activeDungeon?.bgmUrl)
          : activeDungeon?.bgmUrl;
    }

    console.log(`BGM Logic - mode: ${mode}, currentBgmUrl: ${currentBgmUrl}, targetBgm: ${targetBgm}`);

    if (targetBgm && targetBgm !== currentBgmUrl && mode !== 'edit') {
        setCurrentBgmUrl(targetBgm);
    } else if (!targetBgm && currentBgmUrl && mode !== 'edit') {
        setCurrentBgmUrl(undefined);
    } else if (mode === 'edit' && currentBgmUrl) {
        setCurrentBgmUrl(undefined);
    }
  }, [mode, activeMap, activeSceneIndex, scenes, activeDungeon, isDungeonBattleActive, currentBgmUrl]);

  const currentResolvedBgm = useRef<string | null>(null);

  useEffect(() => {
      let isMounted = true;
      let acquired: { id: string; url: string } | null = null;
      if (!audioRef.current) return;
      console.log('Audio useEffect triggered, currentBgmUrl:', currentBgmUrl);
      if (currentBgmUrl) {
          const targetId = currentBgmUrl;
          getAssetUrl(targetId).then(resolvedUrl => {
              if (!isMounted) {
                  if (resolvedUrl) releaseAssetUrl(targetId, resolvedUrl);
                  return;
              }
              if (resolvedUrl) {
                  acquired = { id: targetId, url: resolvedUrl };
              }
              if (audioRef.current) {
                  if (currentResolvedBgm.current !== resolvedUrl) {
                      console.log('Setting audio src to resolved URL and playing');
                      currentResolvedBgm.current = resolvedUrl;
                      audioRef.current.volume = audioManager.bgmVolume;
                      audioRef.current.src = resolvedUrl || '';
                      audioRef.current.play().catch(e => console.log('Audio autoplay blocked', e));
                  } else {
                      console.log('Audio URL resolved to identical source, skipping restart.');
                  }
              }
          }).catch(console.error);
      } else {
          console.log('Pausing audio and clearing src');
          currentResolvedBgm.current = null;
          audioRef.current.pause();
          audioRef.current.src = '';
      }
      return () => {
          isMounted = false;
          if (acquired) {
              releaseAssetUrl(acquired.id, acquired.url);
              acquired = null;
          }
      };
  }, [currentBgmUrl]);

  return (
    <div className="min-h-screen bg-gray-900 text-gray-100 font-sans selection:bg-emerald-500 selection:text-white">
      {/* BACKGROUND AUDIO PLAYER */}
      <audio ref={audioRef} loop className="hidden" />

      {/* LOW STORAGE WARNING BANNER */}
      {lowStorageWarning && (
          <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[250] max-w-xl w-[calc(100%-2rem)] bg-amber-950/95 border border-amber-500/70 text-amber-100 px-4 py-3 rounded-xl shadow-2xl flex items-start gap-3">
              <AlertTriangle size={20} className="text-amber-400 shrink-0 mt-0.5" />
              <p className="text-xs leading-relaxed flex-1">{lowStorageWarning}</p>
              <button
                  type="button"
                  onClick={() => setLowStorageWarning(null)}
                  className="text-amber-300 hover:text-white shrink-0"
                  title="Hinweis schließen"
              >
                  <X size={16} />
              </button>
          </div>
      )}

      {/* ASSET MIGRATION OVERLAY */}
      {migrationProgress && (
          <div className="fixed inset-0 z-[220] bg-black/90 flex flex-col items-center justify-center px-6">
              <Loader2 size={48} className="animate-spin text-emerald-500 mb-4" />
              <h2 className="text-xl font-bold text-white tracking-widest mb-2">ASSET-MIGRATION</h2>
              <p className="text-sm text-gray-300 mb-4 text-center">{migrationProgress.message}</p>
              <div className="w-full max-w-md bg-gray-800 rounded-full h-2.5 overflow-hidden border border-gray-700">
                  <div
                      className="bg-emerald-500 h-full transition-all duration-150"
                      style={{
                          width: `${migrationProgress.total > 0 ? Math.min(100, Math.round((migrationProgress.done / migrationProgress.total) * 100)) : 100}%`,
                      }}
                  />
              </div>
              {migrationProgress.total > 0 && (
                  <p className="text-xs text-gray-400 mt-2 font-mono">
                      {migrationProgress.done} / {migrationProgress.total}
                  </p>
              )}
          </div>
      )}

      {/* PROCESSING OVERLAY */}
      {isProcessing && (
          <div className="fixed inset-0 z-[200] bg-black/90 flex flex-col items-center justify-center pointer-events-none">
              <Loader2 size={48} className="animate-spin text-emerald-500 mb-4" />
              <h2 className="text-xl font-bold text-white tracking-widest animate-pulse">PROCESSING DATA...</h2>
              <p className="text-sm text-gray-400 mt-2">Compressing or unpacking project files, please wait.</p>
          </div>
      )}

      {/* LOADING OVERLAY FOR SUMMARY GENERATION */}
      {generatingSummary && (
          <div className="fixed inset-0 z-[200] bg-black/90 flex flex-col items-center justify-center pointer-events-none">
              <Loader2 size={48} className="animate-spin text-emerald-500 mb-4" />
              <h2 className="text-xl font-bold text-white tracking-widest animate-pulse">WRITING STORY LOG...</h2>
              <p className="text-sm text-gray-400 mt-2">The Chronicler is recording your deeds.</p>
          </div>
      )}

      {/* STORY JOURNAL OVERLAY */}
      {showJournal && (
          <StoryJournal 
              entries={rpgState.storyLog || []}
              onClose={() => setShowJournal(false)}
              onUpdateEntry={handleUpdateJournal}
          />
      )}

      {/* COMPANION MENU OVERLAY */}
      {showCompanions && (
          <CompanionMenu
              characters={characters}
              companions={rpgState.companions}
              defaultPartyIds={rpgState.defaultPartyIds}
              partyFormation={rpgState.partyFormation}
              formationLeaderTieBreak={rpgState.formationLeaderTieBreak}
              onUpdateDefaultParty={handleUpdateDefaultParty}
              onClose={() => setShowCompanions(false)}
          />
      )}

      {/* PRE-DUNGEON PARTY PICKER MODAL */}
      {pendingDungeonId && (() => {
          const pendingDungeon = dungeonProjects.find(d => d.id === pendingDungeonId);
          if (!pendingDungeon) return null;
          return (
              <DungeonPartyModal
                  dungeon={pendingDungeon}
                  characters={characters}
                  rpgState={rpgState}
                  onConfirm={handleConfirmDungeonParty}
                  onCancel={() => setPendingDungeonId(null)}
              />
          );
      })()}

      {/* Audio settings live in Editor > Settings; the floating gear stays only in game modes */}
      {mode !== 'edit' && mode !== 'dungeon_test' && <SettingsOverlay />}

      <AnimatePresence mode="wait">
        {mode === 'edit' && (
          <motion.div 
            className="w-full min-h-screen"
            key="edit"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.4 }}
          >
            <Editor 
              worldInfo={worldInfo}
              chapters={chapters}
              characters={characters}
              enemies={enemies}
              scenes={scenes}
              maps={maps}
              assets={assets}
              storyLog={rpgState.storyLog} // PASS STORY LOG TO EDITOR
              onUpdateWorldInfo={setWorldInfo}
              onUpdateChapters={setChapters}
              onUpdateCharacters={setCharacters}
              onUpdateEnemies={setEnemies}
              onUpdateScenes={setScenes}
              onUpdateMaps={setMaps}
              dungeonProjects={dungeonProjects}
              onUpdateDungeonProjects={setDungeonProjects}
              onUpdateAssets={handleUpdateAssets}
              onPlay={handleStartNewGame}
              onQuickSave={handleQuickSave}
              onExportProject={handleExportProject}
              onImportProject={handleImportProject}
              onExportSave={handleExportSave}
              onImportSave={handleImportSave}
              hasSaveGame={hasSaveGame}
              onContinueGame={handleContinueGame}
              onBuildDungeon={(id) => { setActiveDungeonBuildId(id); setEditorInitialTab('dungeons'); setMode('dungeon_test'); }}
              initialTab={editorInitialTab}
              projects={(registry?.projects ?? []).map(p => ({ id: p.id, title: p.title, coverImageId: p.coverImageId }))}
              activeProjectId={activeProjectId}
              lastEdited={registry?.projects.find(p => p.id === activeProjectId)?.updatedAt}
              onSelectProject={handleSelectProject}
              onCreateProject={handleCreateProject}
              onDeleteProject={() => setShowDeleteDialog(true)}
            />
          </motion.div>
        )}

        {mode === 'rpg' && (
          <motion.div 
            className="w-full h-screen"
            key={`rpg-${activeMap?.id}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.6 }}
          >
            <RPGWorld 
              characters={characters}
              mapConfig={activeMap}
              maps={maps}
              scenes={scenes}
              dungeons={dungeonProjects}
              initialState={rpgState}
              onInteraction={handleInteraction}
              onSave={async (updatedRpgState) => {
                 setRpgState(updatedRpgState);
                 await handleSaveGameInternal(updatedRpgState, null);
                 alert("Game Saved!");
              }}
              onExit={() => setMode('edit')}
              onOpenJournal={() => setShowJournal(true)}
              onOpenCompanions={() => setShowCompanions(true)}
              partyCount={sanitizePartyIds(rpgState.defaultPartyIds, characters, rpgState.companions).length}
            />
          </motion.div>
        )}

        {mode === 'vn' && activeSceneIndex >= 0 && (
          <motion.div 
             className="w-full h-screen"
             key={`vn-${activeSceneIndex}`}
             initial={{ opacity: 0 }}
             animate={{ opacity: 1 }}
             exit={{ opacity: 0 }}
             transition={{ duration: 0.6 }}
          >
            <Player 
              scenes={scenes}
              characters={characters}
              chapters={chapters}
              worldInfo={worldInfo}
              assets={assets}
              initialState={{
                currentSceneIndex: activeSceneIndex,
                history: vnHistory, 
                timestamp: 0,
                rpgState: rpgState, 
                vnState: null
              }}
              onExit={handleSceneExit}
              onSave={async (vnState) => {
                 await handleSaveGameInternal(rpgState, vnState);
                 return true;
              }}
              onCharacterUpdate={(updatedChar) => {
                  setCharacters(prev => prev.map(c => c.id === updatedChar.id ? updatedChar : c));
              }}
              onSceneUpdate={(updatedScene) => {
                  setScenes(prev => prev.map(s => s.id === updatedScene.id ? updatedScene : s));
              }}
            />
          </motion.div>
        )}

        {mode === 'dungeon_test' && (
          <motion.div 
            className="w-full h-screen"
            key="dungeon-test-stage"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.4 }}
          >
            <ErrorBoundary fallbackTitle="Fehler in der 3D-Bühne" onReset={() => setMode('edit')}>
              <DungeonTestView 
                onExit={() => setMode('edit')}
                characters={characters}
                enemies={enemies}
                scenes={scenes}
                assets={assets}
                onUpdateAssets={handleUpdateAssets}
                dungeonProject={dungeonProjects.find(d => d.id === activeDungeonBuildId) || undefined}
                onBattleActiveChange={setIsDungeonBattleActive}
                onSaveProject={(patch) => {
                  setDungeonProjects(prev => prev.map(d => d.id === activeDungeonBuildId ? { ...d, ...patch } : d));
                }}
              />
            </ErrorBoundary>
          </motion.div>
        )}

        {mode === 'dungeon_play' && (
          <motion.div 
            className="w-full h-screen"
            key={`dungeon-play-${playingDungeonId}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.4 }}
          >
            <ErrorBoundary fallbackTitle="Fehler in der 3D-Bühne" onReset={() => { setDungeonReturnPoint(null); setMode('rpg'); }}>
              <DungeonTestView
                onExit={() => {
                  setDungeonReturnPoint(null);
                  setMode('rpg');
                }}
                characters={characters}
                enemies={enemies}
                scenes={scenes}
                assets={assets}
                worldInfo={worldInfo}
                chapters={chapters}
                rpgState={rpgState}
                dungeonProject={dungeonProjects.find(d => d.id === playingDungeonId) || undefined}
                playMode
                partyCharacterIds={activeDungeonPartyIds}
                partyFormation={activeDungeonFormation}
                initialSpawn={
                  dungeonReturnPoint && dungeonReturnPoint.dungeonId === playingDungeonId
                    ? dungeonReturnPoint
                    : undefined
                }
                enemyState={rpgState.dungeonEnemyState || {}}
                onBattleActiveChange={setIsDungeonBattleActive}
                onCharacterUpdate={(updatedChar) => {
                  setCharacters(prev => prev.map(c => c.id === updatedChar.id ? updatedChar : c));
                }}
                onEnemyStateChange={(patch) => {
                  // Persist kraft / defeated per `${dungeonId}:${placementId}` (section 12)
                  setRpgState(prev => {
                    const next = { ...prev, dungeonEnemyState: { ...(prev.dungeonEnemyState || {}), ...patch } };
                    handleSaveGameInternal(next, null).catch(err => console.warn('battle state save failed:', err));
                    return next;
                  });
                }}
                onSceneStart={(sceneId, returnPoint) => {
                  const sc = scenes.find(s => s.id === sceneId);
                  if (sc) {
                    if (returnPoint) setDungeonReturnPoint(returnPoint);
                    startScene(sc);
                  }
                }}
              />
            </ErrorBoundary>
          </motion.div>
        )}
      </AnimatePresence>

      {importFile && (
        <Dialog
          title={t('project.import.title')}
          onClose={() => setImportFile(null)}
          actions={[
            { label: t('common.cancel'), onClick: () => setImportFile(null) },
            { label: t('project.import.replace'), onClick: () => { const f = importFile; setImportFile(null); runImport(f, 'replace'); } },
            { label: t('project.import.new'), primary: true, onClick: () => { const f = importFile; setImportFile(null); runImport(f, 'new'); } },
          ]}
        >
          {t('project.import.text').replace('{name}', worldInfo.projectMeta?.title?.trim() || t('home.untitled'))}
        </Dialog>
      )}

      {showDeleteDialog && (
        <Dialog
          title={t('project.delete.title')}
          onClose={() => setShowDeleteDialog(false)}
          actions={[
            { label: t('common.cancel'), onClick: () => setShowDeleteDialog(false) },
            { label: t('project.delete.confirm'), primary: true, onClick: handleDeleteProject },
          ]}
        >
          {t('project.delete.text').replace('{name}', worldInfo.projectMeta?.title?.trim() || t('home.untitled'))}
        </Dialog>
      )}
    </div>
  );
};

export default App;
