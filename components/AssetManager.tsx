import React, { useState, useRef, useEffect } from 'react';
import { AssetItem, AssetCategory, Character, Scene, WorldMap, WorldInfo, DungeonChunkType, DungeonProject, EnemyTemplate, VideoContentRating } from '../types';
import { Button } from './ui/Button';
import { PageHeader, EmptyState } from './ui/Ornate';
import { useI18n } from '../utils/i18n';
import { AsyncImage } from './ui/AsyncImage';
import { AsyncVideo } from './ui/AsyncVideo';
import { AudioPreviewButton } from './ui/AudioPreviewButton';
import { saveAsset, deleteAsset, inferMimeFromFileName, FBX_MIME } from '../utils/assetStore';
import { compressImage } from '../utils/compressImage';
import { optimizeGlbBlob, formatBytes } from '../utils/optimizeGlb';
import { inspectAnimationAssetBuffer, invalidateAnimationCache } from '../utils/retargetAnimation';
import { generateComfyImageBlob, prepareComfyWorkflow } from '../services/comfyService';
import { TagSelector } from './TagSelector';
import {
  getEffectiveAssignment,
  getAudioAssetUsages,
  getVideoAssetUsages,
  isAudioAsset,
  isVideoAsset,
  isAnimation3dAsset,
  isLoadingScreenAsset,
  PRESET_ARCHETYPES,
  getArchetypeLabel,
  inferDungeonAssetType,
} from '../utils/assetUtils';
import {
  Film,
  ImageIcon,
  Music,
  Plus,
  Upload,
  Sparkles,
  Search,
  Filter,
  Tag,
  Trash2,
  Edit3,
  Check,
  UserPlus,
  Monitor,
  Map as MapIcon,
  X,
  Loader2,
  Users,
  Eye,
  Sliders,
  FolderPlus,
  Shield,
  Heart,
  BookOpen,
  Box,
  Square,
  DoorClosed,
  Home,
  Package,
  Activity
} from 'lucide-react';

interface AssetManagerProps {
  assets: AssetItem[];
  characters: Character[];
  enemies?: EnemyTemplate[];
  scenes: Scene[];
  maps: WorldMap[];
  dungeonProjects?: DungeonProject[];
  worldInfo: WorldInfo;
  onUpdateAssets: (assets: AssetItem[]) => void;
  onUpdateCharacters: (chars: Character[]) => void;
  onUpdateScenes: (scenes: Scene[]) => void;
  onUpdateMaps: (maps: WorldMap[]) => void;
}

const DEFAULT_TAG_SUGGESTIONS = [
  "Garten",
  "Schlossgarten",
  "Garden",
  "Gasthaus",
  "Inn",
  "Gästezimmer",
  "Schäbiges_Gasthaus_Zimmer",
  "rustikaler Schankraum",
  "Gasthaus-Zimmer",
  "Schloss/Palast Schlafgemach",
  "Bücherei",
  "Hof",
  "Wald",
  "Dunkle Gasse",
  "Marktplatz",
  "Thronsaal",
  "Verlies",
  "Küste / Strand",
  "Höhle",
  "Magie-Akademie",
  "Labor",
  "Tempel",
  "Taverne",
  "Dorf",
  "Stadt",
  "Kaufmannshaus",
  "Ruinen",
  "Berg / Gebirge"
];

interface ArchetypeSelectorProps {
  value: string;
  onChange: (val: string) => void;
  allAvailableArchetypes: string[];
  label?: string;
  className?: string;
}

const ArchetypeSelector: React.FC<ArchetypeSelectorProps> = ({
  value,
  onChange,
  allAvailableArchetypes,
  label = "Klasse / Archetyp",
  className = ""
}) => {
  const [isCustom, setIsCustom] = useState(false);
  const [customVal, setCustomVal] = useState('');

  const knownKeys = Array.from(new Set([
    ...PRESET_ARCHETYPES.map(p => p.id),
    ...allAvailableArchetypes
  ])).filter(Boolean);

  const matchedKey = knownKeys.find(
    k => k.toLowerCase() === (value || '').toLowerCase() || getArchetypeLabel(k).toLowerCase() === (value || '').toLowerCase()
  );

  useEffect(() => {
    if (!matchedKey && value && value.trim()) {
      setIsCustom(true);
      setCustomVal(value);
    } else if (matchedKey) {
      setIsCustom(false);
    }
  }, [value, matchedKey]);

  return (
    <div className={className}>
      <label className="text-gray-400 uppercase font-bold text-[10px] block mb-1">{label}</label>
      {!isCustom ? (
        <select
          value={matchedKey || (value ? '__custom__' : 'buerger')}
          onChange={e => {
            const sel = e.target.value;
            if (sel === '__custom__') {
              setIsCustom(true);
              setCustomVal(value || '');
            } else {
              setIsCustom(false);
              onChange(sel);
            }
          }}
          className="w-full bg-gray-900 border border-gray-700 rounded p-1.5 text-white text-xs outline-none focus:border-emerald-500"
        >
          {knownKeys.map(key => (
            <option key={key} value={key}>
              {getArchetypeLabel(key)}
            </option>
          ))}
          <option value="__custom__">+ Neue Klasse / Archetyp eintragen...</option>
        </select>
      ) : (
        <div className="space-y-1">
          <div className="flex gap-1">
            <input
              type="text"
              autoFocus
              placeholder="z.B. Kleriker, Handwerker..."
              value={customVal}
              onChange={e => {
                setCustomVal(e.target.value);
                onChange(e.target.value);
              }}
              className="flex-1 bg-gray-900 border border-emerald-500 rounded p-1.5 text-white text-xs outline-none"
            />
            <button
              type="button"
              onClick={() => {
                setIsCustom(false);
                if (!value || !matchedKey) onChange('buerger');
              }}
              className="px-2 py-1 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded text-xs"
              title="Zurück zur Auswahlliste"
            >
              Liste
            </button>
          </div>
          <p className="text-[9px] text-gray-500">Eigenen Wert eingeben (wird auch im Filter verfügbar sein)</p>
        </div>
      )}
    </div>
  );
};

export const AssetManager: React.FC<AssetManagerProps> = ({
  assets,
  characters,
  enemies = [],
  scenes,
  maps,
  dungeonProjects = [],
  worldInfo,
  onUpdateAssets,
  onUpdateCharacters,
  onUpdateScenes,
  onUpdateMaps,
}) => {
  const { t } = useI18n();
  const [subTab, setSubTab] = useState<'all' | 'scene_bg' | 'characters' | 'maps' | 'dungeon_3d' | 'animation_3d' | 'loading_screen' | 'audio' | 'video'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unassigned' | 'assigned'>('all');
  const [dungeonChunkFilter, setDungeonChunkFilter] = useState<'all' | DungeonChunkType>('all');
  const [uploadChunkType, setUploadChunkType] = useState<DungeonChunkType>('floor');
  const [videoRatingFilter, setVideoRatingFilter] = useState<'all' | VideoContentRating>('all');
  const [uploadVideoRating, setUploadVideoRating] = useState<VideoContentRating>('normal');

  // Character filters
  const [alignmentFilter, setAlignmentFilter] = useState<string>('all');
  const [speciesFilter, setSpeciesFilter] = useState<string>('all');
  const [genderFilter, setGenderFilter] = useState<string>('all');
  const [archetypeFilter, setArchetypeFilter] = useState<string>('all');

  // Location / Environment filters
  const [envFilter, setEnvFilter] = useState<string>('all');
  const [tagFilter, setTagFilter] = useState<string>('all');

  // Modal States
  const [editingAsset, setEditingAsset] = useState<AssetItem | null>(null);
  const [assigningAsset, setAssigningAsset] = useState<AssetItem | null>(null);
  const [assetToDelete, setAssetToDelete] = useState<AssetItem | null>(null);
  const [showAiModal, setShowAiModal] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number } | null>(null);

  // AI Generation Form
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiName, setAiName] = useState('');
  const [aiCategory, setAiCategory] = useState<AssetCategory>('scene_bg');
  const [aiEnv, setAiEnv] = useState<'indoor' | 'outdoor' | 'dungeon'>('indoor');
  const [aiAlignment, setAiAlignment] = useState<'gut' | 'neutral' | 'boese'>('neutral');
  const [aiSpecies, setAiSpecies] = useState<'mensch' | 'furry' | 'anthro' | 'modifiziert'>('mensch');
  const [aiGender, setAiGender] = useState<'maennlich' | 'weiblich' | 'diverse'>('weiblich');
  const [aiArchetype, setAiArchetype] = useState<string>('buerger');
  const [aiTags, setAiTags] = useState<string[]>([]);
  const [newTagInput, setNewTagInput] = useState('');
  const [isAiGenerating, setIsAiGenerating] = useState(false);
  const [aiStatus, setAiStatus] = useState('');
  const [aiError, setAiError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Synchronize asset assignment status whenever scenes/maps/characters/dungeons change
  useEffect(() => {
    let hasChanges = false;
    const syncedAssets = assets.map(asset => {
      const effective = getEffectiveAssignment(asset, scenes, maps, [], characters, dungeonProjects);
      if (JSON.stringify(asset.assignedTo) !== JSON.stringify(effective)) {
        hasChanges = true;
        return { ...asset, assignedTo: effective };
      }
      return asset;
    });

    if (hasChanges) {
      onUpdateAssets(syncedAssets);
    }
  }, [scenes, maps, characters, dungeonProjects]);

  // Collect unique tags sorted alphabetically
  const existingTags = Array.from(
    new Set([
      ...DEFAULT_TAG_SUGGESTIONS,
      ...assets.flatMap(a => a.locationMeta?.tags || [])
    ])
  )
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, 'de', { sensitivity: 'base' }));

  // Collect unique archetype keys from presets + existing character assets
  const allArchetypes = Array.from(
    new Set([
      ...PRESET_ARCHETYPES.map(p => p.id),
      ...assets
        .map(a => a.characterMeta?.archetype)
        .filter((arch): arch is string => Boolean(arch && arch.trim()))
    ])
  );

  // Infer 3D chunk/prop type from filename when uploading a GLB outside an explicit chunk selector
  const inferChunkType = (fileName: string): DungeonChunkType => {
    if (subTab === 'dungeon_3d') return uploadChunkType;
    return inferDungeonAssetType(fileName);
  };

  // Handle Manual Upload (supports single or multi-file batch upload for Images, Audio, and 3D Dungeon GLB models)
  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    const files = Array.from(fileList).sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    );

    setIsUploading(true);
    setUploadProgress(files.length > 1 ? { done: 0, total: files.length } : null);
    const createdAssets: AssetItem[] = [];
    const failedFiles: string[] = [];

    try {
      const charAlignment = (alignmentFilter !== 'all' ? alignmentFilter : 'neutral') as 'gut' | 'neutral' | 'boese';
      const charSpecies = (speciesFilter !== 'all' ? speciesFilter : 'mensch') as 'mensch' | 'furry' | 'anthro' | 'modifiziert';
      const charGender = (genderFilter !== 'all' ? genderFilter : 'weiblich') as 'maennlich' | 'weiblich' | 'diverse';
      const charArchetype = archetypeFilter !== 'all' ? archetypeFilter : 'buerger';

      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        try {
          const isGlb = /\.(glb|gltf)$/i.test(file.name) || file.type === 'model/gltf-binary' || file.type === 'model/gltf+json';
          const isFbx = /\.fbx$/i.test(file.name) || file.type === FBX_MIME || file.type === 'application/x-fbx';
          const isAnim3dFile = isFbx || (subTab === 'animation_3d' && isGlb);
          const isAudioFile = file.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac|aac|opus)$/i.test(file.name);
          const isVideoFile = file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v|mkv|ogv)$/i.test(file.name);
          const nameClean = file.name.replace(/\.[^/.]+$/, "");

          if (isAnim3dFile || subTab === 'animation_3d') {
            if (!isFbx && !isGlb) {
              failedFiles.push(`${file.name} (kein .fbx/.glb)`);
              continue;
            }
            const buf = await file.arrayBuffer();
            const meta = await inspectAnimationAssetBuffer(buf, file.name);
            if (!meta) {
              failedFiles.push(`${file.name} (keine gültige Skelett-Animation gefunden)`);
              continue;
            }
            const assetId = `anim3d_${crypto.randomUUID()}`;
            const mime = isFbx ? FBX_MIME : (file.name.toLowerCase().endsWith('.gltf') ? 'model/gltf+json' : 'model/gltf-binary');
            await saveAsset(assetId, file, { kind: 'model', mime });
            invalidateAnimationCache(assetId);
            createdAssets.push({
              id: assetId,
              name: nameClean || 'Animation',
              category: 'animation_3d',
              fileUrl: assetId,
              assetType: 'model',
              fileSize: file.size,
              animationMeta: meta,
              createdAt: Date.now() + i,
            });
          } else if (isVideoFile || subTab === 'video') {
            if (!isVideoFile) {
              failedFiles.push(`${file.name} (keine Video-Datei)`);
              continue;
            }
            const newId = crypto.randomUUID();
            await saveAsset(newId, file, { kind: 'video', mime: file.type || inferMimeFromFileName(file.name, 'video/mp4') });
            createdAssets.push({
              id: newId,
              name: nameClean || 'Video',
              category: 'video',
              fileUrl: newId,
              assetType: 'video',
              fileSize: file.size,
              videoMeta: { rating: subTab === 'video' ? uploadVideoRating : 'normal' },
              createdAt: Date.now() + i,
            });
          } else if (isAudioFile || subTab === 'audio') {
            if (!isAudioFile) {
              failedFiles.push(`${file.name} (keine Audio-Datei)`);
              continue;
            }
            const newId = crypto.randomUUID();
            await saveAsset(newId, file, { kind: 'audio', mime: file.type || inferMimeFromFileName(file.name, 'audio/mpeg') });
            createdAssets.push({
              id: newId,
              name: nameClean || 'Musik-Titel',
              category: 'audio',
              fileUrl: newId,
              assetType: 'audio',
              fileSize: file.size,
              createdAt: Date.now() + i,
            });
          } else if (isGlb || subTab === 'dungeon_3d') {
            if (!isGlb) {
              failedFiles.push(`${file.name} (kein .glb/.gltf)`);
              continue;
            }
            const chunkType = inferChunkType(file.name);
            let blob: Blob = file;
            try {
              const res = await optimizeGlbBlob(file, {
                role: 'chunk',
                maxTextureSize: 1024,
                fileName: file.name,
              });
              if (res?.blob && res.blob.size > 0) blob = res.blob;
            } catch {
              // Fallback to raw GLB if worker optimization fails
            }
            const assetId = `model3d_${crypto.randomUUID()}`;
            await saveAsset(assetId, blob, { kind: 'model', mime: 'model/gltf-binary' });

            createdAssets.push({
              id: assetId,
              name: nameClean || 'Dungeon-Teil',
              category: 'dungeon_3d',
              fileUrl: assetId,
              assetType: 'model',
              dungeonChunkType: chunkType,
              fileSize: blob.size,
              createdAt: Date.now() + i,
            });
          } else {
            const newId = crypto.randomUUID();
            const assetKind = file.type.startsWith('audio/') ? 'audio' : 'image';
            const category: AssetCategory = subTab === 'all' ? 'scene_bg' : subTab;

            if (assetKind === 'image') {
              const preset = category === 'characters' ? 'sprite' : 'background';
              const res = await compressImage(file, preset);
              await saveAsset(newId, res.blob, {
                kind: 'image',
                mime: res.mime,
                width: res.width,
                height: res.height,
              });
            } else {
              await saveAsset(newId, file, { kind: 'audio' });
            }

            createdAssets.push({
              id: newId,
              name: nameClean || "Neues Asset",
              category,
              fileUrl: newId,
              assetType: assetKind,
              locationMeta: (category === 'scene_bg' || category === 'maps') ? {
                environment: (envFilter !== 'all' ? envFilter : 'indoor') as 'indoor' | 'outdoor' | 'dungeon',
                tags: tagFilter !== 'all' ? [tagFilter] : []
              } : undefined,
              characterMeta: category === 'characters' ? {
                alignment: charAlignment,
                species: charSpecies,
                gender: charGender,
                archetype: charArchetype
              } : undefined,
              createdAt: Date.now() + i
            });
          }
        } catch (fileErr) {
          console.error(`Upload asset failed for ${file.name}:`, fileErr);
          failedFiles.push(file.name);
        } finally {
          if (files.length > 1) {
            setUploadProgress({ done: i + 1, total: files.length });
          }
        }
      }

      if (createdAssets.length > 0) {
        onUpdateAssets([...createdAssets, ...assets]);
      }
      if (failedFiles.length > 0) {
        alert(`${failedFiles.length} Datei(en) konnten nicht hochgeladen werden:\n${failedFiles.slice(0, 5).join('\n')}`);
      }
    } catch (err) {
      console.error("Upload asset failed:", err);
      alert("Upload fehlgeschlagen.");
    } finally {
      setIsUploading(false);
      setUploadProgress(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  // Handle AI Asset Generation
  const handleGenerateAiAsset = async () => {
    if (!aiPrompt.trim()) return;
    setIsAiGenerating(true);
    setAiError(null);
    setAiStatus("Starte KI Bildgenerierung...");

    try {
      const comfyUrl = worldInfo?.comfyUrl || 'http://127.0.0.1:8188';
      const workflowStr = worldInfo?.comfyWorkflow || '';

      const isBG = aiCategory === 'scene_bg' || aiCategory === 'maps';
      const width = isBG ? 1024 : 512;
      const height = isBG ? 576 : 512;

      const preparedWorkflow = prepareComfyWorkflow(workflowStr, aiPrompt, width, height);

      const rawBlob = await generateComfyImageBlob(comfyUrl, preparedWorkflow, (statusMsg) => {
        setAiStatus(statusMsg);
      });

      const preset = aiCategory === 'characters' ? 'sprite' : 'background';
      const res = await compressImage(rawBlob, preset);
      const imageId = crypto.randomUUID();
      await saveAsset(imageId, res.blob, {
        kind: 'image',
        mime: res.mime,
        width: res.width,
        height: res.height,
      });

      const newAsset: AssetItem = {
        id: imageId,
        name: aiName.trim() || `KI ${aiCategory === 'characters' ? 'Charakter' : aiCategory === 'maps' ? 'Karte' : 'Szene'}`,
        category: aiCategory,
        fileUrl: imageId,
        assetType: 'image',
        locationMeta: aiCategory !== 'characters' ? {
          environment: aiEnv,
          tags: aiTags
        } : undefined,
        characterMeta: aiCategory === 'characters' ? {
          alignment: aiAlignment,
          species: aiSpecies,
          gender: aiGender,
          archetype: aiArchetype
        } : undefined,
        createdAt: Date.now()
      };

      onUpdateAssets([newAsset, ...assets]);
      setShowAiModal(false);
      // Reset form
      setAiPrompt('');
      setAiName('');
      setAiTags([]);
    } catch (err: any) {
      console.error("AI Asset generation error:", err);
      setAiError(err.message || "Fehler bei der KI-Bildgenerierung. Überprüfe ComfyUI / Settings.");
    } finally {
      setIsAiGenerating(false);
    }
  };

  // Delete Asset
  const confirmDeleteAsset = async () => {
    if (!assetToDelete) return;
    const asset = assetToDelete;
    if (asset.fileUrl) {
      try {
        await deleteAsset(asset.fileUrl);
        if (isAnimation3dAsset(asset)) invalidateAnimationCache(asset.fileUrl);
      } catch (e) {
        console.error("Fehler beim Löschen aus dem Asset-Speicher:", e);
      }
    }
    const nextAssets = assets.filter(a => a.id !== asset.id);
    onUpdateAssets(nextAssets);
    setAssetToDelete(null);
  };

  // Save Asset Details Editing
  const handleSaveEditAsset = () => {
    if (!editingAsset) return;
    onUpdateAssets(assets.map(a => a.id === editingAsset.id ? editingAsset : a));
    setEditingAsset(null);
  };

  // Quick Entity Creation from Asset
  const handleCreateEntityFromAsset = (asset: AssetItem, type: 'character' | 'scene' | 'map') => {
    if (type === 'character') {
      const newChar: Character = {
        id: crypto.randomUUID(),
        name: asset.name,
        defaultDescription: `${asset.characterMeta?.archetype || 'Charakter'} (${asset.characterMeta?.species || 'Mensch'})`,
        rpgColor: '#10b981',
        imageSrc: asset.fileUrl,
        mapSpriteSrc: null
      };
      onUpdateCharacters([...characters, newChar]);

      // Mark asset assigned
      const updatedAsset: AssetItem = {
        ...asset,
        assignedTo: {
          type: 'character_idle',
          targetId: newChar.id,
          targetName: newChar.name
        }
      };
      onUpdateAssets(assets.map(a => a.id === asset.id ? updatedAsset : a));
      alert(`Neuer Charakter "${newChar.name}" mit diesem Asset wurde erfolgreich erstellt!`);
    } else if (type === 'scene') {
      const newScene: Scene = {
        id: crypto.randomUUID(),
        name: asset.name,
        locationName: asset.name,
        backgroundSrc: asset.fileUrl,
        description: `Szene in ${asset.name}`,
        goal: "Erkunde die Umgebung",
        characters: [],
        effects: []
      };
      onUpdateScenes([...scenes, newScene]);

      const updatedAsset: AssetItem = {
        ...asset,
        assignedTo: {
          type: 'scene_bg',
          targetId: newScene.id,
          targetName: newScene.name
        }
      };
      onUpdateAssets(assets.map(a => a.id === asset.id ? updatedAsset : a));
      alert(`Neue Szene "${newScene.name}" mit diesem Asset wurde erfolgreich erstellt!`);
    } else if (type === 'map') {
      const newMap: WorldMap = {
        id: crypto.randomUUID(),
        name: asset.name,
        backgroundSrc: asset.fileUrl,
        spots: []
      };
      onUpdateMaps([...maps, newMap]);

      const updatedAsset: AssetItem = {
        ...asset,
        assignedTo: {
          type: 'map_bg',
          targetId: newMap.id,
          targetName: newMap.name
        }
      };
      onUpdateAssets(assets.map(a => a.id === asset.id ? updatedAsset : a));
      alert(`Neue Weltkarte "${newMap.name}" mit diesem Asset wurde erfolgreich erstellt!`);
    }
  };

  const updateVideoRating = (assetId: string, rating: VideoContentRating) => {
    onUpdateAssets(
      assets.map(a =>
        a.id === assetId
          ? { ...a, videoMeta: { ...(a.videoMeta || {}), rating } }
          : a
      )
    );
  };

  // Filter Assets
  const filteredAssets = assets.filter(a => {
    // SubTab Filter
    if (subTab === 'audio') {
      if (!isAudioAsset(a)) return false;
    } else if (subTab === 'video') {
      if (!isVideoAsset(a)) return false;
    } else if (subTab !== 'all' && a.category !== subTab) {
      return false;
    }

    // Status Filter
    const assignment = getEffectiveAssignment(a, scenes, maps, [], characters, dungeonProjects, enemies);
    if (statusFilter === 'assigned' && !assignment) return false;
    if (statusFilter === 'unassigned' && assignment) return false;

    // Video Rating Filter
    if ((subTab === 'video' || isVideoAsset(a)) && videoRatingFilter !== 'all') {
      if (isVideoAsset(a) && (a.videoMeta?.rating || 'normal') !== videoRatingFilter) return false;
    }

    // 3D Dungeon Chunk Type Filter
    if ((subTab === 'dungeon_3d' || a.category === 'dungeon_3d') && dungeonChunkFilter !== 'all') {
      if (a.category === 'dungeon_3d' && (a.dungeonChunkType || 'floor') !== dungeonChunkFilter) return false;
    }

    // Search query
    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase();
      const matchName = a.name.toLowerCase().includes(term);
      const matchTags = a.locationMeta?.tags?.some(t => t.toLowerCase().includes(term));
      const matchArch = a.characterMeta?.archetype?.toLowerCase().includes(term);
      const matchSpecies = a.characterMeta?.species?.toLowerCase().includes(term);
      const matchAlign = a.characterMeta?.alignment?.toLowerCase().includes(term);
      const matchChunk = a.dungeonChunkType?.toLowerCase().includes(term)
        || (a.dungeonChunkType === 'building' && ('gebäude gebaeude haus building'.includes(term)))
        || (a.dungeonChunkType === 'prop' && ('sonstige other prop deko truhe'.includes(term)));
      if (!matchName && !matchTags && !matchArch && !matchSpecies && !matchAlign && !matchChunk) return false;
    }

    // Character filters
    if (a.category === 'characters') {
      if (alignmentFilter !== 'all' && a.characterMeta?.alignment !== alignmentFilter) return false;
      if (speciesFilter !== 'all' && a.characterMeta?.species !== speciesFilter) return false;
      if (genderFilter !== 'all' && a.characterMeta?.gender !== genderFilter) return false;
      if (archetypeFilter !== 'all') {
        const assetArch = a.characterMeta?.archetype || '';
        const filterVal = archetypeFilter.toLowerCase();
        const assetVal = assetArch.toLowerCase();
        const filterLabel = getArchetypeLabel(archetypeFilter).toLowerCase();
        const assetLabel = getArchetypeLabel(assetArch).toLowerCase();
        if (assetVal !== filterVal && assetLabel !== filterVal && assetLabel !== filterLabel) {
          return false;
        }
      }
    }

    // Scene / Map filters
    if (a.category === 'scene_bg' || a.category === 'maps') {
      if (envFilter !== 'all' && a.locationMeta?.environment !== envFilter) return false;
      if (tagFilter !== 'all' && !a.locationMeta?.tags?.includes(tagFilter)) return false;
    }

    return true;
  });

  if (subTab === 'animation_3d') {
    filteredAssets.sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true })
    );
  }

  const updateDungeonChunkType = (assetId: string, nextType: DungeonChunkType) => {
    onUpdateAssets(assets.map(a => a.id === assetId ? { ...a, dungeonChunkType: nextType } : a));
  };

  return (
    <div className="flex flex-col h-full overflow-hidden bg-gray-950 text-gray-200">
      
      {/* Top Bar Header */}
      <div className="p-4 md:p-6 pb-0 md:pb-0">
        <PageHeader
          icon={<ImageIcon size={26} />}
          title={t('nav.assets')}
          subtitle={t('page.assets.sub')}
          actions={<>
            <input
              type="file"
              ref={fileInputRef}
              multiple
              onChange={handleUploadFile}
              accept={
                subTab === 'animation_3d'
                  ? '.fbx,.glb,.gltf'
                  : subTab === 'dungeon_3d'
                    ? '.glb,.gltf'
                    : subTab === 'loading_screen'
                      ? 'image/*'
                      : subTab === 'audio'
                        ? 'audio/*,.mp3,.wav,.ogg,.m4a,.flac,.aac,.opus'
                        : subTab === 'video'
                          ? 'video/*,.mp4,.webm,.mov,.m4v'
                          : 'image/*,audio/*,video/*,.glb,.gltf,.fbx'
              }
              className="hidden"
            />
            {subTab === 'video' && (
              <select
                value={uploadVideoRating}
                onChange={e => setUploadVideoRating(e.target.value as VideoContentRating)}
                className="bg-gray-900 border border-gray-700 rounded-lg px-2.5 py-2 text-xs font-semibold text-gray-200 outline-none focus:border-rose-500"
                title="Standard-Tag für den nächsten Video-Upload"
              >
                <option value="normal">Upload-Tag: Normal</option>
                <option value="rg18">Upload-Tag: RG 18 (Execute)</option>
                <option value="explicit">Upload-Tag: Explicit (Finish)</option>
              </select>
            )}
            {subTab === 'dungeon_3d' && (
              <select
                value={uploadChunkType}
                onChange={e => setUploadChunkType(e.target.value as DungeonChunkType)}
                className="bg-gray-900 border border-gray-700 rounded-lg px-2.5 py-2 text-xs font-semibold text-gray-200 outline-none focus:border-emerald-500"
                title="Typ für den nächsten 3D-GLB-Upload"
              >
                <option value="floor">Upload als: Boden (8×8m)</option>
                <option value="wall">Upload als: Wand (8m)</option>
                <option value="door">Upload als: Tür</option>
                <option value="building">Upload als: Gebäude (Buildings)</option>
                <option value="prop">Upload als: Sonstige Assets</option>
                <option value="npc">Upload als: Dorf-NPC (3D-Figur)</option>
              </select>
            )}
            <Button
              variant="secondary"
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading}
              className="text-xs py-2 px-3 flex items-center gap-2"
            >
              {isUploading ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
              <span>
                {uploadProgress
                  ? `Hochladen (${uploadProgress.done}/${uploadProgress.total})…`
                  : subTab === 'animation_3d'
                    ? 'Animationen (.fbx/.glb) hochladen'
                    : subTab === 'dungeon_3d'
                      ? '3D-GLB hochladen'
                      : subTab === 'loading_screen'
                        ? 'Ladebilder hochladen'
                        : subTab === 'audio'
                          ? 'Musik hochladen'
                          : subTab === 'video'
                            ? 'Videos hochladen'
                            : t('assets.upload')}
              </span>
            </Button>
            {subTab !== 'dungeon_3d' && subTab !== 'animation_3d' && subTab !== 'audio' && subTab !== 'video' && (
              <Button
                onClick={() => setShowAiModal(true)}
                className="text-xs py-2 px-3 flex items-center gap-2"
              >
                <Sparkles size={14} />
                <span>{t('assets.generate')}</span>
              </Button>
            )}
          </>}
        />
      </div>

      {/* Sub-Navigation & Filters Section */}
      <div className="px-4 md:px-6 py-4 border-b border-gray-700 bg-gray-900/40 space-y-3">
        
        {/* Category Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 bg-gray-950 p-1 border border-gray-700">
            <button
              onClick={() => setSubTab('all')}
              className={`vn-item px-3 py-1.5 text-xs font-semibold transition-colors ${subTab === 'all' ? 'vn-item--on text-emerald-200' : 'text-gray-400 hover:text-white'}`}
            >
              Alle Assets ({assets.length})
            </button>
            <button
              onClick={() => setSubTab('scene_bg')}
              className={`vn-item px-3 py-1.5 text-xs font-semibold transition-colors flex items-center gap-1.5 ${subTab === 'scene_bg' ? 'vn-item--on text-emerald-200' : 'text-gray-400 hover:text-white'}`}
            >
              <Monitor size={14} /> Scene-Backgrounds ({assets.filter(a => a.category === 'scene_bg').length})
            </button>
            <button
              onClick={() => setSubTab('characters')}
              className={`vn-item px-3 py-1.5 text-xs font-semibold transition-colors flex items-center gap-1.5 ${subTab === 'characters' ? 'vn-item--on text-emerald-200' : 'text-gray-400 hover:text-white'}`}
            >
              <Users size={14} /> Characters ({assets.filter(a => a.category === 'characters').length})
            </button>
            <button
              onClick={() => setSubTab('maps')}
              className={`vn-item px-3 py-1.5 text-xs font-semibold transition-colors flex items-center gap-1.5 ${subTab === 'maps' ? 'vn-item--on text-emerald-200' : 'text-gray-400 hover:text-white'}`}
            >
              <MapIcon size={14} /> Maps ({assets.filter(a => a.category === 'maps').length})
            </button>
            <button
              onClick={() => setSubTab('dungeon_3d')}
              className={`vn-item px-3 py-1.5 text-xs font-semibold transition-colors flex items-center gap-1.5 ${subTab === 'dungeon_3d' ? 'vn-item--on text-emerald-200' : 'text-gray-400 hover:text-white'}`}
            >
              <Box size={14} /> 3D-Dungeon ({assets.filter(a => a.category === 'dungeon_3d').length})
            </button>
            <button
              onClick={() => setSubTab('animation_3d')}
              className={`vn-item px-3 py-1.5 text-xs font-semibold transition-colors flex items-center gap-1.5 ${subTab === 'animation_3d' ? 'vn-item--on text-purple-200' : 'text-gray-400 hover:text-white'}`}
            >
              <Activity size={14} /> 3D-Animationen ({assets.filter(a => isAnimation3dAsset(a)).length})
            </button>
            <button
              onClick={() => setSubTab('loading_screen')}
              className={`vn-item px-3 py-1.5 text-xs font-semibold transition-colors flex items-center gap-1.5 ${subTab === 'loading_screen' ? 'vn-item--on text-amber-200' : 'text-gray-400 hover:text-white'}`}
            >
              <ImageIcon size={14} /> Ladebildschirme ({assets.filter(a => isLoadingScreenAsset(a)).length})
            </button>
            <button
              onClick={() => setSubTab('audio')}
              className={`vn-item px-3 py-1.5 text-xs font-semibold transition-colors flex items-center gap-1.5 ${subTab === 'audio' ? 'vn-item--on text-blue-200' : 'text-gray-400 hover:text-white'}`}
            >
              <Music size={14} /> Musik ({assets.filter(a => isAudioAsset(a)).length})
            </button>
            <button
              onClick={() => setSubTab('video')}
              className={`vn-item px-3 py-1.5 text-xs font-semibold transition-colors flex items-center gap-1.5 ${subTab === 'video' ? 'vn-item--on text-rose-200' : 'text-gray-400 hover:text-white'}`}
            >
              <Film size={14} /> Videos ({assets.filter(a => isVideoAsset(a)).length})
            </button>
          </div>

          {/* Search bar */}
          <div className="relative w-full md:w-72">
            <Search size={16} className="absolute left-3 top-2.5 text-gray-500" />
            <input
              type="text"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder="Suche in Name, Tags, Archetyp..."
              className="w-full bg-gray-950 border border-gray-800 rounded-lg pl-9 pr-3 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        {/* Detailed Filter Dropdowns */}
        <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
          <span className="text-gray-400 font-semibold flex items-center gap-1"><Filter size={12}/> Filter:</span>

          {/* Status Filter */}
          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value as any)}
            className="bg-gray-950 border border-gray-800 rounded px-2.5 py-1 text-gray-300 text-xs focus:border-emerald-500 outline-none"
          >
            <option value="all">Status: Alle</option>
            <option value="unassigned">Nicht zugewiesen</option>
            <option value="assigned">Zugewiesen</option>
          </select>

          {/* Video Rating Quick Pills */}
          {subTab === 'video' && (() => {
            const vidAssets = assets.filter(a => isVideoAsset(a));
            const countRating = (r: VideoContentRating) => vidAssets.filter(a => (a.videoMeta?.rating || 'normal') === r).length;
            const pills: Array<{ id: 'all' | VideoContentRating; label: string; count: number; activeCls: string }> = [
              { id: 'all', label: 'Alle Videos', count: vidAssets.length, activeCls: 'bg-gray-800 border-gray-500 text-white' },
              { id: 'normal', label: 'Normal', count: countRating('normal'), activeCls: 'bg-slate-800 border-slate-400 text-slate-100' },
              { id: 'rg18', label: 'RG 18 (Execute)', count: countRating('rg18'), activeCls: 'bg-amber-950/90 border-amber-500 text-amber-200' },
              { id: 'explicit', label: 'Explicit (Finish)', count: countRating('explicit'), activeCls: 'bg-rose-950/90 border-rose-500 text-rose-200' },
            ];
            return (
              <div className="flex flex-wrap items-center gap-1.5">
                {pills.map(p => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setVideoRatingFilter(p.id);
                      if (p.id !== 'all') setUploadVideoRating(p.id);
                    }}
                    className={`px-2.5 py-1 rounded-md border text-xs font-semibold transition-colors ${
                      videoRatingFilter === p.id
                        ? p.activeCls
                        : 'bg-gray-950 border-gray-800 text-gray-400 hover:text-white hover:border-gray-700'
                    }`}
                  >
                    {p.label} ({p.count})
                  </button>
                ))}
              </div>
            );
          })()}

          {/* 3D Dungeon Sub-Category Quick Pills */}
          {subTab === 'dungeon_3d' && (() => {
            const d3Assets = assets.filter(a => a.category === 'dungeon_3d');
            const countOf = (ct: DungeonChunkType) => d3Assets.filter(a => (a.dungeonChunkType || 'floor') === ct).length;
            const pills: Array<{ id: 'all' | DungeonChunkType; label: string; count: number; activeCls: string }> = [
              { id: 'all', label: 'Alle 3D', count: d3Assets.length, activeCls: 'bg-gray-800 border-gray-500 text-white' },
              { id: 'floor', label: 'Boden', count: countOf('floor'), activeCls: 'bg-emerald-950/90 border-emerald-500 text-emerald-200' },
              { id: 'wall', label: 'Wand', count: countOf('wall'), activeCls: 'bg-amber-950/90 border-amber-500 text-amber-200' },
              { id: 'door', label: 'Tür', count: countOf('door'), activeCls: 'bg-purple-950/90 border-purple-500 text-purple-200' },
              { id: 'building', label: 'Gebäude (Buildings)', count: countOf('building'), activeCls: 'bg-sky-950/90 border-sky-500 text-sky-200' },
              { id: 'prop', label: 'Sonstige Assets', count: countOf('prop'), activeCls: 'bg-teal-950/90 border-teal-500 text-teal-200' },
              { id: 'npc', label: 'Dorf-NPCs', count: countOf('npc'), activeCls: 'bg-indigo-950/90 border-indigo-500 text-indigo-200' },
            ];
            return (
              <div className="flex flex-wrap items-center gap-1.5">
                {pills.map(p => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setDungeonChunkFilter(p.id);
                      if (p.id !== 'all') setUploadChunkType(p.id);
                    }}
                    className={`px-2.5 py-1 rounded-md border text-xs font-semibold transition-colors ${
                      dungeonChunkFilter === p.id
                        ? p.activeCls
                        : 'bg-gray-950 border-gray-800 text-gray-400 hover:text-white hover:border-gray-700'
                    }`}
                  >
                    {p.label} ({p.count})
                  </button>
                ))}
              </div>
            );
          })()}

          {/* Character specific filters */}
          {(subTab === 'all' || subTab === 'characters') && (
            <>
              {/* Alignment */}
              <select
                value={alignmentFilter}
                onChange={e => setAlignmentFilter(e.target.value)}
                className="bg-gray-950 border border-gray-800 rounded px-2.5 py-1 text-gray-300 text-xs focus:border-emerald-500 outline-none"
              >
                <option value="all">Gesinnung: Alle</option>
                <option value="gut">Gut</option>
                <option value="neutral">Neutral</option>
                <option value="boese">Böse</option>
              </select>

              {/* Species */}
              <select
                value={speciesFilter}
                onChange={e => setSpeciesFilter(e.target.value)}
                className="bg-gray-950 border border-gray-800 rounded px-2.5 py-1 text-gray-300 text-xs focus:border-emerald-500 outline-none"
              >
                <option value="all">Spezies: Alle</option>
                <option value="mensch">Mensch</option>
                <option value="furry">Furry</option>
                <option value="anthro">Anthro</option>
                <option value="modifiziert">Modifiziert</option>
              </select>

              {/* Gender */}
              <select
                value={genderFilter}
                onChange={e => setGenderFilter(e.target.value)}
                className="bg-gray-950 border border-gray-800 rounded px-2.5 py-1 text-gray-300 text-xs focus:border-emerald-500 outline-none"
              >
                <option value="all">Geschlecht: Alle</option>
                <option value="maennlich">Männlich</option>
                <option value="weiblich">Weiblich</option>
                <option value="diverse">Diverse</option>
              </select>

              {/* Class/Archetype */}
              <select
                value={archetypeFilter}
                onChange={e => setArchetypeFilter(e.target.value)}
                className="bg-gray-950 border border-gray-800 rounded px-2.5 py-1 text-gray-300 text-xs focus:border-emerald-500 outline-none"
              >
                <option value="all">Klasse: Alle</option>
                {allArchetypes.map(archKey => (
                  <option key={archKey} value={archKey}>
                    {getArchetypeLabel(archKey)}
                  </option>
                ))}
              </select>
            </>
          )}

          {/* Location / Map filters */}
          {(subTab === 'all' || subTab === 'scene_bg' || subTab === 'maps') && (
            <>
              {/* Environment */}
              <select
                value={envFilter}
                onChange={e => setEnvFilter(e.target.value)}
                className="bg-gray-950 border border-gray-800 rounded px-2.5 py-1 text-gray-300 text-xs focus:border-emerald-500 outline-none"
              >
                <option value="all">Umgebung: Alle</option>
                <option value="indoor">Indoor</option>
                <option value="outdoor">Outdoor</option>
                <option value="dungeon">Unterirdisch / Dungeon</option>
              </select>

              {/* Tags Filter */}
              {existingTags.length > 0 && (
                <select
                  value={tagFilter}
                  onChange={e => setTagFilter(e.target.value)}
                  className="bg-gray-950 border border-gray-800 rounded px-2.5 py-1 text-gray-300 text-xs focus:border-emerald-500 outline-none"
                >
                  <option value="all">Tag Filter: Alle ({existingTags.length})</option>
                  {existingTags.map(t => (
                    <option key={t} value={t}>#{t}</option>
                  ))}
                </select>
              )}
            </>
          )}
        </div>
      </div>

      {/* Assets Main Grid Display */}
      <div className="flex-1 p-4 md:p-6 overflow-y-auto">
        {filteredAssets.length === 0 ? (
          <EmptyState
            className="mt-6"
            icon={subTab === 'animation_3d' ? <Activity size={40} /> : subTab === 'dungeon_3d' ? <Box size={40} /> : <ImageIcon size={40} />}
            title={
              subTab === 'animation_3d'
                ? 'Noch keine globalen 3D-Animationen'
                : subTab === 'dungeon_3d'
                  ? 'Noch keine 3D-Dungeon-Teile'
                  : subTab === 'loading_screen'
                    ? 'Noch keine Ladebildschirme'
                    : 'Keine Assets in dieser Ansicht'
            }
            text={
              subTab === 'animation_3d'
                ? 'Lade hier Mixamo-.fbx oder .glb-Animationen hoch (z. B. Sitting Idle, Walking, Angriffe). Sie stehen danach automatisch für alle Charaktere, Gegner und Dorf-NPCs per Live-Retargeting zur Verfügung.'
                : subTab === 'dungeon_3d'
                  ? 'Lade hier deine Boden- (8×8m), Wand- (8m), Tür-, Gebäude- (Buildings) und Sonstige 3D-Assets (.glb) hoch. Sie stehen danach automatisch in allen Dungeons im Bau-Menü zur Verfügung.'
                  : subTab === 'loading_screen'
                    ? 'Lade hier stimmungsvolle Bilder (16:9 empfohlen) hoch. Beim Laden eines Dungeons oder einer 3D-Location wird immer zufällig eines davon als Ladebildschirm angezeigt.'
                    : 'Lade ein neues Asset hoch oder erstelle ein KI-Asset mit vordefinierten Tags, damit die KI es bei der automatischen Szenenerstellung zuordnen kann.'
            }
            action={
              subTab === 'animation_3d' ? (
                <Button onClick={() => fileInputRef.current?.click()} className="text-xs py-2 px-4">
                  <Upload size={14} className="mr-1.5" /> Erste 3D-Animation (.fbx / .glb) hochladen
                </Button>
              ) : subTab === 'dungeon_3d' ? (
                <Button onClick={() => fileInputRef.current?.click()} className="text-xs py-2 px-4">
                  <Upload size={14} className="mr-1.5" /> Erstes 3D-GLB hochladen
                </Button>
              ) : subTab === 'loading_screen' ? (
                <Button onClick={() => fileInputRef.current?.click()} className="text-xs py-2 px-4">
                  <Upload size={14} className="mr-1.5" /> Erstes Ladebild hochladen
                </Button>
              ) : subTab === 'audio' ? (
                <Button onClick={() => fileInputRef.current?.click()} className="text-xs py-2 px-4">
                  <Upload size={14} className="mr-1.5" /> Erste Musikdatei hochladen
                </Button>
              ) : subTab === 'video' ? (
                <Button onClick={() => fileInputRef.current?.click()} className="text-xs py-2 px-4">
                  <Upload size={14} className="mr-1.5" /> Erstes Video hochladen
                </Button>
              ) : (
                <Button onClick={() => setShowAiModal(true)} className="text-xs py-2 px-4">
                  <Sparkles size={14} className="mr-1.5" /> Erstes KI-Asset generieren
                </Button>
              )
            }
          />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
            {filteredAssets.map(asset => {
              const isAnim3d = isAnimation3dAsset(asset);
              const isModel3d = !isAnim3d && (asset.category === 'dungeon_3d' || asset.assetType === 'model');
              const isAudio = isAudioAsset(asset);
              const isVideo = isVideoAsset(asset);
              const chunkType: DungeonChunkType = asset.dungeonChunkType || 'floor';
              const videoRating: VideoContentRating = asset.videoMeta?.rating || 'normal';
              const audioUsages = isAudio ? getAudioAssetUsages(asset, scenes, maps, dungeonProjects) : [];
              const videoUsages = isVideo ? getVideoAssetUsages(asset, scenes, characters, enemies, dungeonProjects) : [];
              return (
              <div
                key={asset.id}
                className="vn-item bg-gray-900 overflow-hidden flex flex-col justify-between shadow-lg transition-all group"
              >
                {/* Preview Container */}
                <div className={`${subTab === 'characters' ? 'aspect-[3/4]' : 'aspect-video'} w-full bg-gray-950 relative overflow-hidden flex items-center justify-center`}>
                  {isVideo ? (
                    asset.fileUrl ? (
                      <AsyncVideo
                        src={asset.fileUrl}
                        muted
                        loop
                        playsInline
                        preload="metadata"
                        onMouseEnter={(e) => {
                          const v = e.currentTarget;
                          v.play().catch(() => {});
                        }}
                        onMouseLeave={(e) => {
                          const v = e.currentTarget;
                          v.pause();
                          v.currentTime = 0;
                        }}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="text-xs text-gray-600 font-mono">Kein Video</div>
                    )
                  ) : isAudio ? (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-blue-950/70 via-indigo-950/50 to-gray-950 text-blue-300 px-3">
                      <div className="flex items-center gap-2.5">
                        <Music size={26} className="text-blue-400/90" />
                        <AudioPreviewButton src={asset.fileUrl} size="md" />
                      </div>
                      <span className="text-[10px] font-mono uppercase tracking-wider text-blue-200/80">
                        Audio / BGM
                        {typeof asset.fileSize === 'number' && asset.fileSize > 0
                          ? ` · ${formatBytes(asset.fileSize)}`
                          : ''}
                      </span>
                    </div>
                  ) : isAnim3d ? (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-purple-950/75 via-indigo-950/55 to-gray-950 text-purple-200 px-3">
                      <Activity size={28} className="text-purple-400" />
                      <span className="text-[10px] font-mono uppercase tracking-wider text-purple-200/90">
                        {(asset.animationMeta?.format || 'fbx').toUpperCase()}
                        {typeof asset.animationMeta?.durationSec === 'number'
                          ? ` · ${asset.animationMeta.durationSec.toFixed(1)}s`
                          : ''}
                        {typeof asset.animationMeta?.boneCount === 'number' && asset.animationMeta.boneCount > 0
                          ? ` · ${asset.animationMeta.boneCount} Bones`
                          : ''}
                      </span>
                      {typeof asset.fileSize === 'number' && asset.fileSize > 0 && (
                        <span className="text-[10px] font-mono text-gray-400">{formatBytes(asset.fileSize)}</span>
                      )}
                    </div>
                  ) : isModel3d ? (
                    <div className={`w-full h-full flex flex-col items-center justify-center gap-1.5 ${
                      chunkType === 'floor'
                        ? 'bg-gradient-to-br from-emerald-950/60 to-gray-950 text-emerald-300'
                        : chunkType === 'wall'
                        ? 'bg-gradient-to-br from-amber-950/60 to-gray-950 text-amber-300'
                        : chunkType === 'door'
                        ? 'bg-gradient-to-br from-purple-950/60 to-gray-950 text-purple-300'
                        : chunkType === 'building'
                        ? 'bg-gradient-to-br from-sky-950/60 to-gray-950 text-sky-300'
                        : 'bg-gradient-to-br from-teal-950/60 to-gray-950 text-teal-300'
                    }`}>
                      {chunkType === 'floor' ? <Square size={30} />
                        : chunkType === 'wall' ? <Box size={30} />
                        : chunkType === 'door' ? <DoorClosed size={30} />
                        : chunkType === 'building' ? <Home size={30} />
                        : <Package size={30} />}
                      <span className="text-[10px] font-mono uppercase tracking-wider opacity-85">
                        GLB · {chunkType === 'floor' ? 'Boden 8×8m'
                          : chunkType === 'wall' ? 'Wand 8m'
                          : chunkType === 'door' ? 'Tür'
                          : chunkType === 'building' ? 'Gebäude'
                          : 'Sonstiges Asset'}
                      </span>
                      {typeof asset.fileSize === 'number' && asset.fileSize > 0 && (
                        <span className="text-[10px] font-mono text-gray-400">{formatBytes(asset.fileSize)}</span>
                      )}
                    </div>
                  ) : asset.fileUrl ? (
                    <AsyncImage
                      src={asset.fileUrl}
                      className={`w-full h-full object-cover ${asset.category === 'characters' ? 'object-top' : 'object-center'} group-hover:scale-105 transition-transform duration-300`}
                    />
                  ) : (
                    <div className="text-xs text-gray-600 font-mono">Kein Bild</div>
                  )}

                  {/* Category Pill */}
                  <span className={`absolute top-2 left-2 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide border ${
                    isVideo
                      ? videoRating === 'explicit'
                        ? 'bg-rose-950/90 text-rose-200 border-rose-500/60'
                        : videoRating === 'rg18'
                          ? 'bg-amber-950/90 text-amber-200 border-amber-500/60'
                          : 'bg-black/80 text-gray-200 border-gray-700'
                      : 'bg-black/80 text-gray-300 border-gray-800'
                  }`}>
                    {isVideo
                      ? videoRating === 'explicit'
                        ? 'Explicit'
                        : videoRating === 'rg18'
                          ? 'RG 18'
                          : 'Video'
                      : isAudio
                      ? 'Musik'
                      : asset.category === 'scene_bg'
                      ? 'Scene BG'
                      : asset.category === 'characters'
                      ? 'Charakter'
                      : isAnim3d
                      ? '3D-Anim'
                      : asset.category === 'loading_screen'
                      ? 'Ladebild'
                      : asset.category === 'dungeon_3d'
                      ? '3D-Dungeon'
                      : 'Karte'}
                  </span>

                  {/* Assignment Status Pill */}
                  <div className="absolute top-2 right-2">
                    {(() => {
                      const assignment = getEffectiveAssignment(asset, scenes, maps, [], characters, dungeonProjects, enemies);
                      return assignment ? (
                        <span
                          className="px-2 py-0.5 bg-emerald-950/90 text-emerald-400 border border-emerald-500/40 rounded text-[10px] font-bold"
                          title={
                            isVideo && videoUsages.length > 0
                              ? videoUsages.join(' · ')
                              : isAudio && audioUsages.length > 0
                                ? audioUsages.join(' · ')
                                : `Zugewiesen an: ${assignment.targetName}`
                          }
                        >
                          {isVideo
                            ? videoUsages.length > 1
                              ? `${videoUsages.length}× eingesetzt`
                              : 'Eingesetzt'
                            : isAudio
                              ? audioUsages.length > 1
                                ? `${audioUsages.length}× eingesetzt`
                                : 'Eingesetzt'
                              : assignment.type === 'dungeon_chunk'
                                ? 'Im Dungeon'
                                : 'Zugewiesen'}
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 bg-gray-900/90 text-gray-400 border border-gray-700 rounded text-[10px] font-medium">
                          {isModel3d || isAudio || isVideo ? 'Verfügbar' : 'Unbenutzt'}
                        </span>
                      );
                    })()}
                  </div>
                </div>

                {/* Body Content */}
                <div className="p-3 flex-1 flex flex-col justify-between space-y-2">
                  <div>
                    <h4 className="font-bold text-sm text-white truncate" title={asset.name}>
                      {asset.name}
                    </h4>

                    {/* 3D Chunk / Prop / NPC Type Quick Switcher */}
                    {isModel3d && (
                      <div className="flex flex-wrap items-center gap-1 mt-2">
                        {(['floor', 'wall', 'door', 'building', 'prop', 'npc'] as DungeonChunkType[]).map(ct => (
                          <button
                            key={ct}
                            type="button"
                            onClick={() => updateDungeonChunkType(asset.id, ct)}
                            className={`flex-1 min-w-[30%] py-0.5 px-1 rounded text-[10px] font-semibold border transition-colors ${
                              chunkType === ct
                                ? ct === 'floor'
                                  ? 'bg-emerald-900/70 border-emerald-500 text-emerald-200'
                                  : ct === 'wall'
                                  ? 'bg-amber-900/70 border-amber-500 text-amber-200'
                                  : ct === 'door'
                                  ? 'bg-purple-900/70 border-purple-500 text-purple-200'
                                  : ct === 'building'
                                  ? 'bg-sky-900/70 border-sky-500 text-sky-200'
                                  : ct === 'prop'
                                  ? 'bg-teal-900/70 border-teal-500 text-teal-200'
                                  : 'bg-indigo-900/70 border-indigo-500 text-indigo-200'
                                : 'bg-gray-950 border-gray-800 text-gray-500 hover:text-gray-300'
                            }`}
                          >
                            {ct === 'floor' ? 'Boden'
                              : ct === 'wall' ? 'Wand'
                              : ct === 'door' ? 'Tür'
                              : ct === 'building' ? 'Gebäude'
                              : ct === 'prop' ? 'Sonstige'
                              : 'Dorf-NPC'}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Metadata Badges */}
                    {asset.category === 'characters' && asset.characterMeta && (
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {asset.characterMeta.alignment && (
                          <span className="text-[10px] px-1.5 py-0.5 bg-purple-950/80 border border-purple-800/50 text-purple-300 rounded font-medium">
                            {asset.characterMeta.alignment}
                          </span>
                        )}
                        {asset.characterMeta.species && (
                          <span className="text-[10px] px-1.5 py-0.5 bg-indigo-950/80 border border-indigo-800/50 text-indigo-300 rounded font-medium">
                            {asset.characterMeta.species}
                          </span>
                        )}
                        {asset.characterMeta.archetype && (
                          <span className="text-[10px] px-1.5 py-0.5 bg-blue-950/80 border border-blue-800/50 text-blue-300 rounded font-medium">
                            {getArchetypeLabel(asset.characterMeta.archetype)}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Video Content Rating Quick Switcher */}
                    {isVideo && (
                      <div className="space-y-1.5 mt-2">
                        <div className="flex items-center gap-1">
                          {([
                            { id: 'normal', label: 'Normal', cls: 'bg-slate-800 border-slate-400 text-slate-100' },
                            { id: 'rg18', label: 'RG 18', cls: 'bg-amber-950/90 border-amber-500 text-amber-200' },
                            { id: 'explicit', label: 'Explicit', cls: 'bg-rose-950/90 border-rose-500 text-rose-200' },
                          ] as const).map(opt => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => updateVideoRating(asset.id, opt.id)}
                              className={`flex-1 py-0.5 px-1 rounded text-[10px] font-semibold border transition-colors ${
                                videoRating === opt.id
                                  ? opt.cls
                                  : 'bg-gray-950 border-gray-800 text-gray-500 hover:text-gray-300'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                        {typeof asset.fileSize === 'number' && asset.fileSize > 0 && (
                          <div className="text-[10px] font-mono text-gray-500">
                            {formatBytes(asset.fileSize)} · Hover für Vorschau
                          </div>
                        )}
                      </div>
                    )}

                    {isVideo && videoUsages.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {videoUsages.slice(0, 3).map((u, idx) => (
                          <span
                            key={idx}
                            className="text-[10px] px-1.5 py-0.5 bg-rose-950/70 border border-rose-800/50 text-rose-200 rounded font-medium truncate max-w-full"
                            title={u}
                          >
                            {u}
                          </span>
                        ))}
                        {videoUsages.length > 3 && (
                          <span className="text-[10px] px-1.5 py-0.5 bg-gray-800 border border-gray-700 text-gray-300 rounded">
                            +{videoUsages.length - 3} weitere
                          </span>
                        )}
                      </div>
                    )}

                    {isAudio && audioUsages.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {audioUsages.slice(0, 3).map((u, idx) => (
                          <span
                            key={idx}
                            className="text-[10px] px-1.5 py-0.5 bg-blue-950/80 border border-blue-800/50 text-blue-200 rounded font-medium truncate max-w-full"
                            title={u}
                          >
                            {u}
                          </span>
                        ))}
                        {audioUsages.length > 3 && (
                          <span className="text-[10px] px-1.5 py-0.5 bg-gray-800 border border-gray-700 text-gray-300 rounded">
                            +{audioUsages.length - 3} weitere
                          </span>
                        )}
                      </div>
                    )}

                    {!isModel3d && !isAudio && !isVideo && asset.locationMeta && (
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {asset.locationMeta.environment && (
                          <span className="text-[10px] px-1.5 py-0.5 bg-amber-950/80 border border-amber-800/50 text-amber-300 rounded font-medium">
                            {asset.locationMeta.environment}
                          </span>
                        )}
                        {asset.locationMeta.tags?.map(t => (
                          <span key={t} className="text-[10px] px-1.5 py-0.5 bg-gray-800 border border-gray-700 text-gray-300 rounded flex items-center gap-1">
                            <Tag size={9} /> {t}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Quick Action buttons */}
                  <div className="pt-2 border-t border-gray-800/60 space-y-2">
                    
                    {/* Create Entity 1-Click Action (2D image assets only) */}
                    {!isModel3d && !isAudio && !isVideo && (
                    <div className="flex items-center gap-1 text-[11px]">
                      {asset.category === 'characters' && (
                        <button
                          onClick={() => handleCreateEntityFromAsset(asset, 'character')}
                          className="w-full py-1 px-2 bg-emerald-900/30 hover:bg-emerald-900/60 text-emerald-300 border border-emerald-500/30 rounded flex items-center justify-center gap-1 transition-colors"
                        >
                          <UserPlus size={12} /> Als Charakter anlegen
                        </button>
                      )}
                      {asset.category === 'scene_bg' && (
                        <button
                          onClick={() => handleCreateEntityFromAsset(asset, 'scene')}
                          className="w-full py-1 px-2 bg-emerald-900/30 hover:bg-emerald-900/60 text-emerald-300 border border-emerald-500/30 rounded flex items-center justify-center gap-1 transition-colors"
                        >
                          <Monitor size={12} /> Als Szene anlegen
                        </button>
                      )}
                      {asset.category === 'maps' && (
                        <button
                          onClick={() => handleCreateEntityFromAsset(asset, 'map')}
                          className="w-full py-1 px-2 bg-emerald-900/30 hover:bg-emerald-900/60 text-emerald-300 border border-emerald-500/30 rounded flex items-center justify-center gap-1 transition-colors"
                        >
                          <MapIcon size={12} /> Als Weltkarte anlegen
                        </button>
                      )}
                    </div>
                    )}

                    {/* Edit / Delete actions */}
                    <div className="flex items-center justify-between text-xs pt-1">
                      <button
                        onClick={() => setEditingAsset({ ...asset })}
                        className="text-gray-400 hover:text-white flex items-center gap-1 px-2 py-1 rounded hover:bg-gray-800 transition-colors"
                      >
                        <Edit3 size={13} /> Bearbeiten
                      </button>

                      <button
                        onClick={() => setAssetToDelete(asset)}
                        className="text-red-400 hover:text-red-300 flex items-center gap-1 px-2 py-1 rounded hover:bg-red-950/40 transition-colors"
                        title="Asset löschen"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>

                  </div>
                </div>
              </div>
              );
            })}
          </div>
        )}
      </div>

      {/* EDIT ASSET MODAL */}
      {editingAsset && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-gray-900 border border-gray-700 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-gray-800 pb-3">
              <h3 className="font-bold text-white text-lg flex items-center gap-2">
                <Edit3 className="text-emerald-500" size={18} /> Asset bearbeiten
              </h3>
              <button onClick={() => setEditingAsset(null)} className="text-gray-400 hover:text-white">
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="text-gray-400 uppercase font-bold text-[10px] block mb-1">Asset Name</label>
                <input
                  type="text"
                  value={editingAsset.name}
                  onChange={e => setEditingAsset({ ...editingAsset, name: e.target.value })}
                  className="w-full bg-gray-950 border border-gray-700 rounded p-2 text-white outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="text-gray-400 uppercase font-bold text-[10px] block mb-1">Kategorie</label>
                <select
                  value={editingAsset.category}
                  disabled={editingAsset.assetType === 'model' || editingAsset.category === 'dungeon_3d' || isAnimation3dAsset(editingAsset) || isAudioAsset(editingAsset) || isVideoAsset(editingAsset)}
                  onChange={e => setEditingAsset({ ...editingAsset, category: e.target.value as AssetCategory })}
                  className="w-full bg-gray-950 border border-gray-700 rounded p-2 text-white outline-none focus:border-emerald-500 disabled:opacity-60"
                >
                  <option value="scene_bg">Scene-Background</option>
                  <option value="characters">Charakter</option>
                  <option value="maps">Weltkarte</option>
                  <option value="dungeon_3d">3D-Dungeon-Teil (GLB)</option>
                  <option value="animation_3d">3D-Animation (FBX / GLB)</option>
                  <option value="loading_screen">Ladebildschirm</option>
                  <option value="audio">Musik / Audio</option>
                  <option value="video">Video</option>
                </select>
              </div>

              {/* Video Rating */}
              {isVideoAsset(editingAsset) && (
                <div className="p-3 bg-gray-950 border border-gray-800 rounded-lg">
                  <label className="text-gray-400 uppercase font-bold text-[10px] block mb-1">Video-Freigabe / Tag</label>
                  <select
                    value={editingAsset.videoMeta?.rating || 'normal'}
                    onChange={e =>
                      setEditingAsset({
                        ...editingAsset,
                        videoMeta: { ...(editingAsset.videoMeta || {}), rating: e.target.value as VideoContentRating },
                      })
                    }
                    className="w-full bg-gray-900 border border-gray-700 rounded p-1.5 text-white"
                  >
                    <option value="normal">Normal (immer erlaubt)</option>
                    <option value="rg18">RG 18 (Execute / über Settings schaltbar)</option>
                    <option value="explicit">Explicit (Finish / über Settings schaltbar)</option>
                  </select>
                </div>
              )}

              {/* 3D Dungeon Chunk Type */}
              {!isAnimation3dAsset(editingAsset) && (editingAsset.category === 'dungeon_3d' || editingAsset.assetType === 'model') && (
                <div className="p-3 bg-gray-950 border border-gray-800 rounded-lg">
                  <label className="text-gray-400 uppercase font-bold text-[10px] block mb-1">3D-Dungeon-Typ</label>
                  <select
                    value={editingAsset.dungeonChunkType || 'floor'}
                    onChange={e => setEditingAsset({ ...editingAsset, dungeonChunkType: e.target.value as DungeonChunkType })}
                    className="w-full bg-gray-900 border border-gray-700 rounded p-1.5 text-white"
                  >
                    <option value="floor">Boden (8×8m)</option>
                    <option value="wall">Wand (8m)</option>
                    <option value="door">Tür</option>
                    <option value="building">Gebäude (Buildings)</option>
                    <option value="prop">Sonstige Assets (Props)</option>
                    <option value="npc">Dorf-NPC (3D-Figur)</option>
                  </select>
                </div>
              )}

              {/* Character Details */}
              {editingAsset.category === 'characters' && (
                <div className="grid grid-cols-2 gap-3 p-3 bg-gray-950 border border-gray-800 rounded-lg">
                  <div>
                    <label className="text-gray-400 uppercase font-bold text-[10px] block mb-1">Gesinnung</label>
                    <select
                      value={editingAsset.characterMeta?.alignment || 'neutral'}
                      onChange={e => setEditingAsset({
                        ...editingAsset,
                        characterMeta: { ...editingAsset.characterMeta, alignment: e.target.value }
                      })}
                      className="w-full bg-gray-900 border border-gray-700 rounded p-1.5 text-white"
                    >
                      <option value="gut">Gut</option>
                      <option value="neutral">Neutral</option>
                      <option value="boese">Böse</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-gray-400 uppercase font-bold text-[10px] block mb-1">Spezies</label>
                    <select
                      value={editingAsset.characterMeta?.species || 'mensch'}
                      onChange={e => setEditingAsset({
                        ...editingAsset,
                        characterMeta: { ...editingAsset.characterMeta, species: e.target.value }
                      })}
                      className="w-full bg-gray-900 border border-gray-700 rounded p-1.5 text-white"
                    >
                      <option value="mensch">Mensch</option>
                      <option value="furry">Furry</option>
                      <option value="anthro">Anthro</option>
                      <option value="modifiziert">Modifiziert</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-gray-400 uppercase font-bold text-[10px] block mb-1">Geschlecht</label>
                    <select
                      value={editingAsset.characterMeta?.gender || 'weiblich'}
                      onChange={e => setEditingAsset({
                        ...editingAsset,
                        characterMeta: { ...editingAsset.characterMeta, gender: e.target.value }
                      })}
                      className="w-full bg-gray-900 border border-gray-700 rounded p-1.5 text-white"
                    >
                      <option value="maennlich">Männlich</option>
                      <option value="weiblich">Weiblich</option>
                      <option value="diverse">Diverse</option>
                    </select>
                  </div>

                  <ArchetypeSelector
                    value={editingAsset.characterMeta?.archetype || 'buerger'}
                    onChange={newArch => setEditingAsset({
                      ...editingAsset,
                      characterMeta: { ...editingAsset.characterMeta, archetype: newArch }
                    })}
                    allAvailableArchetypes={allArchetypes}
                    label="Klasse / Archetyp"
                  />
                </div>
              )}

              {/* Location Details */}
              {editingAsset.category !== 'characters' && editingAsset.category !== 'dungeon_3d' && editingAsset.assetType !== 'model' && !isAudioAsset(editingAsset) && !isVideoAsset(editingAsset) && (
                <div className="space-y-3 p-3 bg-gray-950 border border-gray-800 rounded-lg">
                  <div>
                    <label className="text-gray-400 uppercase font-bold text-[10px] block mb-1">Umgebung</label>
                    <select
                      value={editingAsset.locationMeta?.environment || 'indoor'}
                      onChange={e => setEditingAsset({
                        ...editingAsset,
                        locationMeta: { ...editingAsset.locationMeta, environment: e.target.value, tags: editingAsset.locationMeta?.tags || [] }
                      })}
                      className="w-full bg-gray-900 border border-gray-700 rounded p-1.5 text-white"
                    >
                      <option value="indoor">Indoor (Innenraum)</option>
                      <option value="outdoor">Outdoor (Aussenbereich)</option>
                      <option value="dungeon">Unterirdisch / Dungeon</option>
                    </select>
                  </div>

                  <div>
                    <TagSelector
                      tags={editingAsset.locationMeta?.tags || []}
                      onChange={newTags => setEditingAsset({
                        ...editingAsset,
                        locationMeta: {
                          ...editingAsset.locationMeta,
                          tags: newTags
                        }
                      })}
                      allAvailableTags={existingTags}
                      label="Tags bearbeiten"
                      placeholder="Tag suchen oder neu eintippen..."
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-gray-800">
              <button
                onClick={() => setEditingAsset(null)}
                className="px-4 py-2 bg-gray-800 text-gray-300 rounded text-xs hover:bg-gray-700"
              >
                Abbrechen
              </button>
              <button
                onClick={handleSaveEditAsset}
                className="px-4 py-2 bg-emerald-600 text-white rounded text-xs font-semibold hover:bg-emerald-500"
              >
                Speichern
              </button>
            </div>
          </div>
        </div>
      )}

      {/* GENERATE AI ASSET MODAL */}
      {showAiModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-gray-900 border border-gray-700 rounded-xl max-w-xl w-full p-6 space-y-4 shadow-2xl my-8">
            <div className="flex items-center justify-between border-b border-gray-800 pb-3">
              <h3 className="font-bold text-white text-lg flex items-center gap-2">
                <Sparkles className="text-emerald-400" size={20} /> KI-Asset generieren & katalogisieren
              </h3>
              <button onClick={() => setShowAiModal(false)} className="text-gray-400 hover:text-white">
                <X size={20} />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="text-gray-400 uppercase font-bold text-[10px] block mb-1">Name des Assets</label>
                <input
                  type="text"
                  placeholder="z.B. Rustikaler Schankraum bei Nacht"
                  value={aiName}
                  onChange={e => setAiName(e.target.value)}
                  className="w-full bg-gray-950 border border-gray-700 rounded p-2 text-white outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="text-gray-400 uppercase font-bold text-[10px] block mb-1">Kategorie</label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setAiCategory('scene_bg')}
                    className={`py-2 px-3 rounded text-center border font-semibold ${aiCategory === 'scene_bg' ? 'bg-emerald-900/50 border-emerald-500 text-emerald-300' : 'bg-gray-950 border-gray-800 text-gray-400'}`}
                  >
                    Scene BG
                  </button>
                  <button
                    type="button"
                    onClick={() => setAiCategory('characters')}
                    className={`py-2 px-3 rounded text-center border font-semibold ${aiCategory === 'characters' ? 'bg-emerald-900/50 border-emerald-500 text-emerald-300' : 'bg-gray-950 border-gray-800 text-gray-400'}`}
                  >
                    Charakter
                  </button>
                  <button
                    type="button"
                    onClick={() => setAiCategory('maps')}
                    className={`py-2 px-3 rounded text-center border font-semibold ${aiCategory === 'maps' ? 'bg-emerald-900/50 border-emerald-500 text-emerald-300' : 'bg-gray-950 border-gray-800 text-gray-400'}`}
                  >
                    Weltkarte
                  </button>
                </div>
              </div>

              {/* KI Prompt */}
              <div>
                <label className="text-gray-400 uppercase font-bold text-[10px] block mb-1">KI Prompt (ComfyUI / Stable Diffusion)</label>
                <textarea
                  rows={3}
                  placeholder={aiCategory === 'characters' ? '1girl, solo, noble dress, tavern interior, looking at viewer...' : 'rustic tavern interior, wooden tables, warm lighting, anime visual novel background...'}
                  value={aiPrompt}
                  onChange={e => setAiPrompt(e.target.value)}
                  className="w-full bg-gray-950 border border-gray-700 rounded p-2 text-white outline-none focus:border-emerald-500 font-mono text-xs"
                />
              </div>

              {/* Categorization options */}
              {aiCategory === 'characters' ? (
                <div className="grid grid-cols-2 gap-3 p-3 bg-gray-950 border border-gray-800 rounded-lg">
                  <div>
                    <label className="text-gray-400 uppercase font-bold text-[10px] block mb-1">Gesinnung</label>
                    <select
                      value={aiAlignment}
                      onChange={e => setAiAlignment(e.target.value as any)}
                      className="w-full bg-gray-900 border border-gray-700 rounded p-1.5 text-white"
                    >
                      <option value="gut">Gut</option>
                      <option value="neutral">Neutral</option>
                      <option value="boese">Böse</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-gray-400 uppercase font-bold text-[10px] block mb-1">Spezies</label>
                    <select
                      value={aiSpecies}
                      onChange={e => setAiSpecies(e.target.value as any)}
                      className="w-full bg-gray-900 border border-gray-700 rounded p-1.5 text-white"
                    >
                      <option value="mensch">Mensch</option>
                      <option value="furry">Furry</option>
                      <option value="anthro">Anthro</option>
                      <option value="modifiziert">Modifiziert</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-gray-400 uppercase font-bold text-[10px] block mb-1">Geschlecht</label>
                    <select
                      value={aiGender}
                      onChange={e => setAiGender(e.target.value as any)}
                      className="w-full bg-gray-900 border border-gray-700 rounded p-1.5 text-white"
                    >
                      <option value="maennlich">Männlich</option>
                      <option value="weiblich">Weiblich</option>
                      <option value="diverse">Diverse</option>
                    </select>
                  </div>

                  <ArchetypeSelector
                    value={aiArchetype}
                    onChange={setAiArchetype}
                    allAvailableArchetypes={allArchetypes}
                    label="Klasse / Archetyp"
                  />
                </div>
              ) : (
                <div className="space-y-3 p-3 bg-gray-950 border border-gray-800 rounded-lg">
                  <div>
                    <label className="text-gray-400 uppercase font-bold text-[10px] block mb-1">Umgebung</label>
                    <select
                      value={aiEnv}
                      onChange={e => setAiEnv(e.target.value as any)}
                      className="w-full bg-gray-900 border border-gray-700 rounded p-1.5 text-white"
                    >
                      <option value="indoor">Indoor (Innenraum)</option>
                      <option value="outdoor">Outdoor (Aussenbereich)</option>
                      <option value="dungeon">Unterirdisch / Dungeon</option>
                    </select>
                  </div>

                  {/* Tags Selection */}
                  <div>
                    <TagSelector
                      tags={aiTags}
                      onChange={setAiTags}
                      allAvailableTags={existingTags}
                      label="Tags für KI-Asset"
                      placeholder="Tag suchen oder tippen..."
                    />
                  </div>
                </div>
              )}

              {/* Status and Errors */}
              {aiStatus && (
                <div className="text-emerald-400 text-xs flex items-center gap-2 p-2 bg-emerald-950/40 border border-emerald-800 rounded">
                  <Loader2 size={14} className="animate-spin" />
                  <span>{aiStatus}</span>
                </div>
              )}

              {aiError && (
                <div className="text-red-400 text-xs p-2 bg-red-950/40 border border-red-800 rounded">
                  {aiError}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-gray-800">
              <button
                type="button"
                onClick={() => setShowAiModal(false)}
                disabled={isAiGenerating}
                className="px-4 py-2 bg-gray-800 text-gray-300 rounded text-xs hover:bg-gray-700"
              >
                Abbrechen
              </button>
              <button
                type="button"
                onClick={handleGenerateAiAsset}
                disabled={isAiGenerating || !aiPrompt.trim()}
                className="px-4 py-2 bg-emerald-600 text-white rounded text-xs font-semibold hover:bg-emerald-500 disabled:opacity-50 flex items-center gap-1.5"
              >
                {isAiGenerating ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                Generieren & Speichern
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DELETE ASSET CONFIRMATION MODAL */}
      {assetToDelete && (
        <div className="fixed inset-0 z-[600] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-gray-900 border border-gray-700 rounded-xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3 text-red-400 font-bold text-lg border-b border-gray-800 pb-3">
              <Trash2 size={22} />
              <span>Asset löschen?</span>
            </div>

            <p className="text-sm text-gray-300">
              Möchtest du das Asset <strong className="text-white">"{assetToDelete.name}"</strong> wirklich unwiderruflich aus der Bibliothek löschen?
            </p>

            {assetToDelete.assignedTo && (
              <div className="p-3 bg-amber-950/40 border border-amber-800/60 rounded-lg text-xs text-amber-300">
                ⚠️ <strong>Hinweis:</strong> Dieses Asset ist derzeit zugewiesen an: <strong>{assetToDelete.assignedTo.targetName}</strong>.
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-gray-800">
              <button
                type="button"
                onClick={() => setAssetToDelete(null)}
                className="px-4 py-2 bg-gray-800 text-gray-300 rounded text-xs hover:bg-gray-700 transition-colors"
              >
                Abbrechen
              </button>

              <button
                type="button"
                onClick={confirmDeleteAsset}
                className="px-4 py-2 bg-red-600 text-white rounded text-xs font-semibold hover:bg-red-500 transition-colors flex items-center gap-1.5"
              >
                <Trash2 size={14} />
                <span>Ja, Asset löschen</span>
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
