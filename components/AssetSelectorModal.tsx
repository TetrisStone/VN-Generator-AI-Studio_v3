import React, { useEffect, useState } from 'react';
import { AssetItem, AssetCategory, VideoContentRating } from '../types';
import { AsyncImage } from './ui/AsyncImage';
import { AsyncVideo } from './ui/AsyncVideo';
import { AudioPreviewButton, stopActiveAudioPreview } from './ui/AudioPreviewButton';
import { Search, X, Check, Filter, Tag, Image as ImageIcon, Music, Film } from 'lucide-react';
import { PRESET_ARCHETYPES, getArchetypeLabel, isAudioAsset, isVideoAsset } from '../utils/assetUtils';
import { formatBytes } from '../utils/optimizeGlb';

interface AssetSelectorModalProps {
  assets: AssetItem[];
  categoryFilter?: AssetCategory; // e.g. 'scene_bg', 'characters', 'maps', 'audio', 'video'
  /** Optional initial rating filter when categoryFilter === 'video' */
  initialVideoRating?: 'all' | VideoContentRating;
  /** Optional list of already-assigned fileUrls/ids to mark as selected */
  selectedRefs?: string[];
  /** When true (video mode), clicking toggles selection without closing the modal */
  multiSelect?: boolean;
  onSelect: (asset: AssetItem) => void;
  onToggleSelect?: (asset: AssetItem) => void;
  onClose: () => void;
  title?: string;
}

export const AssetSelectorModal: React.FC<AssetSelectorModalProps> = ({
  assets,
  categoryFilter,
  initialVideoRating = 'all',
  selectedRefs = [],
  multiSelect = false,
  onSelect,
  onToggleSelect,
  onClose,
  title = "Asset aus der Bibliothek wählen"
}) => {
  const [activeCategory, setActiveCategory] = useState<AssetCategory | 'all'>(categoryFilter || 'all');
  const [searchTerm, setSearchTerm] = useState('');
  const [envFilter, setEnvFilter] = useState<string>('all');
  const [alignmentFilter, setAlignmentFilter] = useState<string>('all');
  const [archetypeFilter, setArchetypeFilter] = useState<string>('all');
  const [selectedTag, setSelectedTag] = useState<string>('all');
  const [videoRatingFilter, setVideoRatingFilter] = useState<'all' | VideoContentRating>(initialVideoRating);

  // Collect all unique tags for location assets
  const allTags = Array.from(new Set(
    assets
      .flatMap(a => a.locationMeta?.tags || [])
      .filter(Boolean)
  ));

  // Collect unique archetypes
  const allArchetypes = Array.from(new Set([
    ...PRESET_ARCHETYPES.map(p => p.id),
    ...assets
      .map(a => a.characterMeta?.archetype)
      .filter((arch): arch is string => Boolean(arch && arch.trim()))
  ]));

  const isAudioMode = categoryFilter === 'audio';
  const isVideoMode = categoryFilter === 'video';
  const selectedRefSet = new Set(selectedRefs);

  useEffect(() => {
    return () => {
      if (isAudioMode) stopActiveAudioPreview();
    };
  }, [isAudioMode]);

  const filteredAssets = assets.filter(a => {
    // Audio-only mode
    if (isAudioMode) {
      if (!isAudioAsset(a)) return false;
      if (searchTerm.trim()) {
        const term = searchTerm.toLowerCase();
        if (!a.name.toLowerCase().includes(term)) return false;
      }
      return true;
    }

    // Video-only mode
    if (isVideoMode) {
      if (!isVideoAsset(a)) return false;
      if (videoRatingFilter !== 'all' && (a.videoMeta?.rating || 'normal') !== videoRatingFilter) {
        return false;
      }
      if (searchTerm.trim()) {
        const term = searchTerm.toLowerCase();
        if (!a.name.toLowerCase().includes(term)) return false;
      }
      return true;
    }

    if (isAudioAsset(a) || isVideoAsset(a)) return false;

    // Exclude 3D GLB models from 2D image pickers unless explicitly requested
    if (categoryFilter !== 'dungeon_3d' && (a.category === 'dungeon_3d' || a.assetType === 'model')) {
      return false;
    }

    // Category check
    if (activeCategory !== 'all' && a.category !== activeCategory) return false;

    // Search term check
    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase();
      const matchName = a.name.toLowerCase().includes(term);
      const matchTags = a.locationMeta?.tags?.some(t => t.toLowerCase().includes(term));
      const matchArch = a.characterMeta?.archetype?.toLowerCase().includes(term);
      const matchSpecies = a.characterMeta?.species?.toLowerCase().includes(term);
      if (!matchName && !matchTags && !matchArch && !matchSpecies) return false;
    }

    // Environment filter
    if (envFilter !== 'all' && a.locationMeta?.environment !== envFilter) return false;

    // Alignment filter
    if (alignmentFilter !== 'all' && a.characterMeta?.alignment !== alignmentFilter) return false;

    // Archetype filter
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

    // Tag filter
    if (selectedTag !== 'all' && !a.locationMeta?.tags?.includes(selectedTag)) return false;

    return true;
  });

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-gray-900 border border-gray-700 rounded-xl max-w-4xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        
        {/* Header */}
        <div className="p-4 border-b border-gray-800 flex items-center justify-between bg-gray-950">
          <div className={`flex items-center gap-2 font-bold text-lg ${isAudioMode ? 'text-blue-400' : isVideoMode ? 'text-rose-400' : 'text-emerald-400'}`}>
            {isAudioMode ? <Music size={20} /> : isVideoMode ? <Film size={20} /> : <ImageIcon size={20} />}
            <span>{title}</span>
          </div>
          <button 
            onClick={() => {
              if (isAudioMode) stopActiveAudioPreview();
              onClose();
            }} 
            className="p-1 text-gray-400 hover:text-white rounded-lg hover:bg-gray-800"
          >
            <X size={20} />
          </button>
        </div>

        {/* Filter Controls */}
        <div className="p-4 border-b border-gray-800 bg-gray-900/80 space-y-3">
          {isAudioMode ? (
            <div className="relative w-full">
              <Search size={16} className="absolute left-3 top-2.5 text-gray-500" />
              <input
                type="text"
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                placeholder="Musik-Titel suchen..."
                className="w-full bg-gray-950 border border-gray-800 rounded-lg pl-9 pr-3 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
              />
            </div>
          ) : isVideoMode ? (
            <div className="flex flex-col sm:flex-row items-center gap-3 justify-between">
              <div className="flex flex-wrap items-center gap-1 bg-gray-950 p-1 rounded-lg border border-gray-800 w-full sm:w-auto">
                {([
                  { id: 'all', label: 'Alle', activeCls: 'bg-gray-700 text-white' },
                  { id: 'normal', label: 'Normal', activeCls: 'bg-slate-600 text-white' },
                  { id: 'rg18', label: 'RG 18', activeCls: 'bg-amber-600 text-white' },
                  { id: 'explicit', label: 'Explicit', activeCls: 'bg-rose-600 text-white' },
                ] as const).map(tab => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setVideoRatingFilter(tab.id)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                      videoRatingFilter === tab.id ? tab.activeCls : 'text-gray-400 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <div className="relative w-full sm:w-64">
                <Search size={16} className="absolute left-3 top-2.5 text-gray-500" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                  placeholder="Video-Titel suchen..."
                  className="w-full bg-gray-950 border border-gray-800 rounded-lg pl-9 pr-3 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-rose-500"
                />
              </div>
            </div>
          ) : (
          <>
          {/* Sub-Category Tabs & Search */}
          <div className="flex flex-col sm:flex-row items-center gap-3 justify-between">
            <div className="flex items-center gap-1 bg-gray-950 p-1 rounded-lg border border-gray-800 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setActiveCategory('all')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${activeCategory === 'all' ? 'bg-emerald-600 text-white' : 'text-gray-400 hover:text-white'}`}
              >
                Alle
              </button>
              <button
                type="button"
                onClick={() => setActiveCategory('scene_bg')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${activeCategory === 'scene_bg' ? 'bg-emerald-600 text-white' : 'text-gray-400 hover:text-white'}`}
              >
                Szenen (BGs)
              </button>
              <button
                type="button"
                onClick={() => setActiveCategory('characters')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${activeCategory === 'characters' ? 'bg-emerald-600 text-white' : 'text-gray-400 hover:text-white'}`}
              >
                Charaktere
              </button>
              <button
                type="button"
                onClick={() => setActiveCategory('maps')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${activeCategory === 'maps' ? 'bg-emerald-600 text-white' : 'text-gray-400 hover:text-white'}`}
              >
                Karten
              </button>
            </div>

            <div className="relative w-full sm:w-64">
              <Search size={16} className="absolute left-3 top-2.5 text-gray-500" />
              <input
                type="text"
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                placeholder="Suchbegriff oder Tag..."
                className="w-full bg-gray-950 border border-gray-800 rounded-lg pl-9 pr-3 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          {/* Quick Filters */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-gray-400 font-semibold flex items-center gap-1"><Filter size={12}/> Filter:</span>
            
            {/* Environment Filter */}
            <select
              value={envFilter}
              onChange={e => setEnvFilter(e.target.value)}
              className="bg-gray-950 border border-gray-800 rounded px-2 py-1 text-gray-300 text-xs focus:border-emerald-500 outline-none"
            >
              <option value="all">Umgebung: Alle</option>
              <option value="indoor">Indoor</option>
              <option value="outdoor">Outdoor</option>
              <option value="dungeon">Dungeon</option>
            </select>

            {/* Alignment Filter */}
            <select
              value={alignmentFilter}
              onChange={e => setAlignmentFilter(e.target.value)}
              className="bg-gray-950 border border-gray-800 rounded px-2 py-1 text-gray-300 text-xs focus:border-emerald-500 outline-none"
            >
              <option value="all">Gesinnung: Alle</option>
              <option value="gut">Gut</option>
              <option value="neutral">Neutral</option>
              <option value="boese">Böse</option>
            </select>

            {/* Class/Archetype Filter */}
            <select
              value={archetypeFilter}
              onChange={e => setArchetypeFilter(e.target.value)}
              className="bg-gray-950 border border-gray-800 rounded px-2 py-1 text-gray-300 text-xs focus:border-emerald-500 outline-none"
            >
              <option value="all">Klasse: Alle</option>
              {allArchetypes.map(archKey => (
                <option key={archKey} value={archKey}>
                  {getArchetypeLabel(archKey)}
                </option>
              ))}
            </select>

            {/* Tag Filter */}
            {allTags.length > 0 && (
              <select
                value={selectedTag}
                onChange={e => setSelectedTag(e.target.value)}
                className="bg-gray-950 border border-gray-800 rounded px-2 py-1 text-gray-300 text-xs focus:border-emerald-500 outline-none"
              >
                <option value="all">Tag: Alle ({allTags.length})</option>
                {allTags.map(t => (
                  <option key={t} value={t}>#{t}</option>
                ))}
              </select>
            )}
          </div>
          </>
          )}
        </div>

        {/* Assets Grid Area */}
        <div className="flex-1 p-4 overflow-y-auto min-h-[300px]">
          {filteredAssets.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-gray-500 space-y-2 py-12">
              {isAudioMode ? <Music size={40} className="opacity-30" /> : isVideoMode ? <Film size={40} className="opacity-30" /> : <ImageIcon size={40} className="opacity-30" />}
              <p className="text-sm">
                {isAudioMode
                  ? 'Noch keine Musik-Titel in der Asset-Bibliothek.'
                  : isVideoMode
                    ? 'Keine passenden Videos in der Asset-Bibliothek.'
                    : 'Keine passenden Assets in der Bibliothek gefunden.'}
              </p>
              <p className="text-xs text-gray-600">
                {isAudioMode
                  ? 'Lade unter Assets → Musik (oder direkt über den Upload-Button) Audio-Dateien hoch.'
                  : isVideoMode
                    ? 'Lade unter Assets → Videos Videos hoch und vergib bei Bedarf das Tag RG 18 oder Explicit.'
                    : 'Lade ein neues Asset hoch oder passe die Filter an.'}
              </p>
            </div>
          ) : isVideoMode ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
              {filteredAssets.map(asset => {
                const rating = asset.videoMeta?.rating || 'normal';
                const alreadyPicked = !!(
                  (asset.fileUrl && selectedRefSet.has(asset.fileUrl)) ||
                  selectedRefSet.has(asset.id)
                );
                return (
                  <div
                    key={asset.id}
                    onClick={() => {
                      if (multiSelect && onToggleSelect) {
                        onToggleSelect(asset);
                      } else {
                        onSelect(asset);
                        onClose();
                      }
                    }}
                    className={`group relative bg-gray-950 border rounded-xl overflow-hidden cursor-pointer transition-all hover:shadow-lg flex flex-col ${
                      alreadyPicked
                        ? 'border-emerald-500/80 ring-1 ring-emerald-500/40'
                        : 'border-gray-800 hover:border-rose-500'
                    }`}
                  >
                    <div className="aspect-video w-full bg-black relative overflow-hidden flex items-center justify-center">
                      {asset.fileUrl ? (
                        <AsyncVideo
                          src={asset.fileUrl}
                          muted
                          loop
                          playsInline
                          preload="metadata"
                          onMouseEnter={(e) => { e.currentTarget.play().catch(() => {}); }}
                          onMouseLeave={(e) => { e.currentTarget.pause(); e.currentTarget.currentTime = 0; }}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="text-xs text-gray-600 font-mono">Kein Video</div>
                      )}
                      <span className={`absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase border ${
                        rating === 'explicit'
                          ? 'bg-rose-950/90 text-rose-200 border-rose-500/70'
                          : rating === 'rg18'
                            ? 'bg-amber-950/90 text-amber-200 border-amber-500/70'
                            : 'bg-black/80 text-gray-200 border-gray-700'
                      }`}>
                        {rating === 'explicit' ? 'Explicit' : rating === 'rg18' ? 'RG 18' : 'Normal'}
                      </span>
                      {alreadyPicked && (
                        <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-emerald-900/90 text-emerald-200 border border-emerald-500/60 text-[9px] font-bold flex items-center gap-0.5">
                          <Check size={10} /> Gewählt
                        </span>
                      )}
                    </div>
                    <div className="p-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-xs text-white group-hover:text-rose-300 truncate">
                          {asset.name}
                        </div>
                        {typeof asset.fileSize === 'number' && asset.fileSize > 0 && (
                          <div className="text-[10px] text-gray-500 font-mono">{formatBytes(asset.fileSize)}</div>
                        )}
                      </div>
                      <span className={`px-2 py-1 rounded text-[10px] font-semibold shrink-0 transition-colors ${
                        multiSelect && alreadyPicked
                          ? 'bg-emerald-700 text-white'
                          : 'bg-rose-950/70 group-hover:bg-rose-600 text-rose-200 group-hover:text-white'
                      }`}>
                        {multiSelect ? (alreadyPicked ? 'Aktiv ✓' : '+ Zuweisen') : 'Wählen'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : isAudioMode ? (
            <div className="space-y-2">
              {filteredAssets.map(asset => (
                <div
                  key={asset.id}
                  onClick={() => {
                    stopActiveAudioPreview();
                    onSelect(asset);
                    onClose();
                  }}
                  className="group flex items-center justify-between gap-3 p-3 bg-gray-950 border border-gray-800 hover:border-blue-500 rounded-xl cursor-pointer transition-all hover:bg-gray-900/90"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <AudioPreviewButton src={asset.fileUrl} size="md" />
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-white group-hover:text-blue-300 truncate">
                        {asset.name}
                      </div>
                      <div className="text-[11px] text-gray-400 font-mono">
                        Audio / BGM
                        {typeof asset.fileSize === 'number' && asset.fileSize > 0
                          ? ` · ${formatBytes(asset.fileSize)}`
                          : ''}
                      </div>
                    </div>
                  </div>
                  <span className="px-3 py-1.5 rounded-lg bg-blue-950/70 group-hover:bg-blue-600 border border-blue-700/60 text-blue-200 group-hover:text-white text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors">
                    <Check size={14} /> Wählen
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
              {filteredAssets.map(asset => (
                <div
                  key={asset.id}
                  onClick={() => {
                    onSelect(asset);
                    onClose();
                  }}
                  className="group relative bg-gray-950 border border-gray-800 hover:border-emerald-500 rounded-lg overflow-hidden cursor-pointer transition-all hover:shadow-lg flex flex-col"
                >
                  <div className={`${categoryFilter === 'characters' ? 'aspect-[3/4]' : 'aspect-video'} w-full bg-gray-900 relative overflow-hidden flex items-center justify-center`}>
                    {asset.fileUrl ? (
                      <AsyncImage
                        src={asset.fileUrl}
                        className={`w-full h-full object-cover ${asset.category === 'characters' ? 'object-top' : 'object-center'} group-hover:scale-105 transition-transform duration-300`}
                      />
                    ) : (
                      <div className="text-xs text-gray-600 font-mono">No Image</div>
                    )}

                    {/* Hover Overlay */}
                    <div className="absolute inset-0 bg-emerald-950/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-emerald-300 font-bold text-xs gap-1">
                      <Check size={16} /> Wählen
                    </div>

                    {/* Category Badge */}
                    <span className="absolute top-1 left-1 px-1.5 py-0.5 bg-black/70 rounded text-[9px] font-semibold text-gray-300 uppercase">
                      {asset.category === 'scene_bg' ? 'Szene' : asset.category === 'characters' ? 'Charakter' : 'Karte'}
                    </span>
                  </div>

                  <div className="p-2 flex-1 flex flex-col justify-between">
                    <div>
                      <div className="font-semibold text-xs text-white group-hover:text-emerald-400 truncate">
                        {asset.name}
                      </div>

                      {/* Character Metadata badges */}
                      {asset.category === 'characters' && asset.characterMeta && (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {asset.characterMeta.alignment && (
                            <span className="text-[9px] px-1 bg-purple-900/60 text-purple-200 rounded">
                              {asset.characterMeta.alignment}
                            </span>
                          )}
                          {asset.characterMeta.archetype && (
                            <span className="text-[9px] px-1 bg-blue-900/60 text-blue-200 rounded">
                              {getArchetypeLabel(asset.characterMeta.archetype)}
                            </span>
                          )}
                        </div>
                      )}

                      {/* Location Metadata badges */}
                      {asset.locationMeta && (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {asset.locationMeta.environment && (
                            <span className="text-[9px] px-1 bg-amber-900/60 text-amber-200 rounded">
                              {asset.locationMeta.environment}
                            </span>
                          )}
                          {asset.locationMeta.tags?.slice(0, 2).map(t => (
                            <span key={t} className="text-[9px] px-1 bg-gray-800 text-gray-300 rounded flex items-center gap-0.5">
                              <Tag size={8} /> {t}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Assignment status */}
                    <div className="mt-2 pt-1 border-t border-gray-900 text-[9px] text-gray-500 truncate">
                      {asset.assignedTo ? (
                        <span className="text-emerald-400 font-medium">✓ Zugewiesen</span>
                      ) : (
                        <span className="text-gray-500">Unbenutzt</span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-gray-800 bg-gray-950 flex justify-between items-center text-xs text-gray-400">
          <span>
            {multiSelect
              ? `${selectedRefs.length} Video(s) in dieser Liste · Klick zum Hinzufügen/Entfernen`
              : `${filteredAssets.length} von ${assets.length} Assets`}
          </span>
          <button
            onClick={() => {
              if (isAudioMode) stopActiveAudioPreview();
              onClose();
            }}
            className={`px-4 py-1.5 text-white rounded-lg transition-colors font-semibold ${
              multiSelect
                ? 'bg-emerald-600 hover:bg-emerald-500'
                : 'bg-gray-800 hover:bg-gray-700'
            }`}
          >
            {multiSelect ? 'Fertig' : 'Abbrechen'}
          </button>
        </div>

      </div>
    </div>
  );
};
