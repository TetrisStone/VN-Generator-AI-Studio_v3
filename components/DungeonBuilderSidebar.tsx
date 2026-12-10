import React, { useState } from 'react';
import {
  Box,
  ChevronDown,
  ChevronRight,
  DoorClosed,
  Flame,
  Home,
  Move,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RotateCcw,
  Scan,
  Skull,
  Sparkles,
  Square,
  Trash2,
  UserRound,
  Users,
  Zap,
} from 'lucide-react';
import type { Character, DungeonChunkType, DungeonLightKind, DungeonZoneKind, EnemyTemplate } from '../types';
import { LIGHT_PRESET_LIST } from '../utils/dungeonAtmosphere';

export interface SidebarChunkItem {
  id: string;
  type: DungeonChunkType;
  fileName: string;
  fileSize: number;
  assetId?: string;
  dataBase64?: string;
  isProjectAsset: boolean;
}

export interface DungeonBuilderSidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;

  // Placement state
  placementMode: {
    type: 'floor' | 'wall' | 'door' | 'building' | 'prop' | 'npc' | 'enemy' | 'zone' | 'light';
    libId: string;
    rotationY: number;
  } | null;
  onCancelPlacement: () => void;

  // Chunks & free-placed 3D props (project-wide Assets + legacy local)
  floorLibrary: SidebarChunkItem[];
  wallLibrary: SidebarChunkItem[];
  doorLibrary: SidebarChunkItem[];
  buildingLibrary: SidebarChunkItem[];
  propLibrary: SidebarChunkItem[];
  villageNpcLibrary: SidebarChunkItem[];
  floorPlacedCount: number;
  wallPlacedCount: number;
  doorPlacedCount: number;
  buildingPlacedCount: number;
  propPlacedCount: number;
  villageNpcPlacedCount: number;
  portalZonePlacedCount: number;
  eventZonePlacedCount: number;
  lightPlacedCounts: Record<DungeonLightKind, number>;
  onStartChunkPlacement: (type: DungeonChunkType, entry: SidebarChunkItem) => void;
  onStartVillageNpcPlacement: (entry: SidebarChunkItem) => void;
  onStartZonePlacement: (kind: DungeonZoneKind) => void;
  onClearZones: () => void;
  onStartLightPlacement: (kind: DungeonLightKind) => void;
  onClearLights: () => void;
  onRemoveChunkEntry: (id: string, isProjectAsset: boolean) => void;
  onRemoveVillageNpcEntry: (id: string, isProjectAsset: boolean) => void;
  onClearPlacementsOfType: (type: DungeonChunkType) => void;
  onUploadChunk: (type: DungeonChunkType) => void;

  // Legacy base chunk fine-tuning (only shown inside collapsed "Erweitert" when a base chunk is loaded)
  baseFloor: {
    loaded: boolean;
    name: string;
    offsetY: number;
    offsetX: number;
    offsetZ: number;
    scale: number;
    rotationY: number;
    onOffsetY: (v: number) => void;
    onOffsetX: (v: number) => void;
    onOffsetZ: (v: number) => void;
    onScale: (v: number) => void;
    onRotationY: (v: number) => void;
    onReset: () => void;
  };
  baseWall: {
    loaded: boolean;
    name: string;
    showLeft: boolean;
    showUpper: boolean;
    offsetY: number;
    offsetX: number;
    offsetZ: number;
    scale: number;
    onToggleLeft: () => void;
    onToggleUpper: () => void;
    onOffsetY: (v: number) => void;
    onOffsetX: (v: number) => void;
    onOffsetZ: (v: number) => void;
    onScale: (v: number) => void;
    onReset: () => void;
  };
  baseDoor: {
    loaded: boolean;
    name: string;
    showLeft: boolean;
    showUpper: boolean;
    offsetY: number;
    offsetX: number;
    offsetZ: number;
    scale: number;
    onToggleLeft: () => void;
    onToggleUpper: () => void;
    onOffsetY: (v: number) => void;
    onOffsetX: (v: number) => void;
    onOffsetZ: (v: number) => void;
    onScale: (v: number) => void;
    onReset: () => void;
  };

  // Placeable figures (project characters with 3D GLB + Bestiary enemies with 3D GLB)
  placeableCharacters: Character[];
  totalCharacterCount: number;
  placeableEnemies: EnemyTemplate[];
  totalEnemyCount: number;
  onStartCharacterPlacement: (char: Character) => void;
  onStartEnemyPlacement: (tpl: EnemyTemplate) => void;

  // Test-Gruppe (1–3 active characters + optional Spark walking together in builder)
  testPartyActiveCandidates: Character[];
  testPartySpark?: Character;
  builderPartyHeroIds: string[];
  builderIncludeSpark: boolean;
  onToggleHero: (charId: string) => void;
  onToggleSpark: () => void;
  onClearTestParty: () => void;

  // Quick walk helpers
  moveSpeed: number;
  onToggleMoveSpeed: () => void;
  onResetToCenter: () => void;
}

type SectionKey = 'floor' | 'wall' | 'door' | 'zones' | 'lights' | 'building' | 'prop' | 'villageNpcs' | 'characters' | 'bestiary' | 'testParty';

const stripExt = (name: string) => name.replace(/\.(glb|gltf)$/i, '');

export const DungeonBuilderSidebar: React.FC<DungeonBuilderSidebarProps> = ({
  collapsed,
  onToggleCollapse,
  placementMode,
  onCancelPlacement,
  floorLibrary,
  wallLibrary,
  doorLibrary,
  buildingLibrary,
  propLibrary,
  villageNpcLibrary,
  floorPlacedCount,
  wallPlacedCount,
  doorPlacedCount,
  buildingPlacedCount,
  propPlacedCount,
  villageNpcPlacedCount,
  portalZonePlacedCount,
  eventZonePlacedCount,
  lightPlacedCounts,
  onStartChunkPlacement,
  onStartVillageNpcPlacement,
  onStartZonePlacement,
  onClearZones,
  onStartLightPlacement,
  onClearLights,
  onRemoveChunkEntry,
  onRemoveVillageNpcEntry,
  onClearPlacementsOfType,
  onUploadChunk,
  baseFloor,
  baseWall,
  baseDoor,
  placeableCharacters,
  totalCharacterCount,
  placeableEnemies,
  totalEnemyCount,
  onStartCharacterPlacement,
  onStartEnemyPlacement,
  testPartyActiveCandidates,
  testPartySpark,
  builderPartyHeroIds,
  builderIncludeSpark,
  onToggleHero,
  onToggleSpark,
  onClearTestParty,
  moveSpeed,
  onToggleMoveSpeed,
  onResetToCenter,
}) => {
  const [open, setOpen] = useState<Record<SectionKey, boolean>>({
    floor: true,
    wall: false,
    door: false,
    zones: false,
    lights: false,
    building: false,
    prop: false,
    villageNpcs: false,
    characters: false,
    bestiary: false,
    testParty: false,
  });

  const [advOpen, setAdvOpen] = useState<{ floor: boolean; wall: boolean; door: boolean }>({
    floor: false,
    wall: false,
    door: false,
  });

  const toggle = (k: SectionKey) => setOpen(prev => ({ ...prev, [k]: !prev[k] }));

  if (collapsed) {
    return (
      <div className="absolute top-16 left-3 z-20 pointer-events-auto">
        <button
          type="button"
          onClick={onToggleCollapse}
          className="flex items-center gap-2 px-3 py-2 bg-gray-900/95 hover:bg-gray-800 text-gray-200 hover:text-white border border-gray-700/80 rounded-xl shadow-xl text-xs font-semibold backdrop-blur-md transition-colors"
          title="Dungeon-Bau-Menü öffnen"
        >
          <PanelLeftOpen size={15} className="text-emerald-400" />
          <span>Bau-Menü</span>
        </button>
      </div>
    );
  }

  const renderChunkSection = (
    key: Exclude<DungeonChunkType, 'npc'>,
    title: string,
    icon: React.ReactNode,
    accent: { activeRow: string; badge: string; uploadBtn: string; slider: string },
    items: SidebarChunkItem[],
    placedCount: number,
    basePanel: React.ReactNode | null,
    hintText?: string
  ) => {
    const isOpen = open[key];
    return (
      <div>
        <div className="flex items-center justify-between px-3 py-2 hover:bg-gray-900/70 transition-colors">
          <button
            type="button"
            onClick={() => toggle(key)}
            className="flex-1 flex items-center gap-2 text-left text-xs font-semibold text-gray-200 min-w-0"
          >
            {isOpen ? <ChevronDown size={13} className="text-gray-500 shrink-0" /> : <ChevronRight size={13} className="text-gray-500 shrink-0" />}
            {icon}
            <span className="truncate">{title}</span>
            <span className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full ${accent.badge}`}>
              {items.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => onUploadChunk(key)}
            className={`ml-1.5 px-2 py-0.5 rounded-md text-[10px] font-semibold flex items-center gap-0.5 transition-colors shrink-0 ${accent.uploadBtn}`}
            title={`Neue ${title}-GLB hochladen (wird projektweit unter Assets gespeichert)`}
          >
            <Plus size={11} />
            <span>GLB</span>
          </button>
        </div>

        {isOpen && (
          <div className="px-2.5 pb-2.5 space-y-1.5">
            {items.length === 0 ? (
              <div className="text-[11px] text-gray-500 bg-gray-900/60 border border-dashed border-gray-800 rounded-lg px-2.5 py-2 leading-snug">
                Noch kein Modell. Lade hier über <b>+ GLB</b> oder im Tab <b>Assets → 3D-Dungeon</b> Dateien hoch.
              </div>
            ) : (
              <div className="space-y-1 max-h-40 overflow-y-auto pr-0.5">
                {items.map(entry => {
                  const isActive = placementMode?.type === key && placementMode.libId === entry.id;
                  return (
                    <div
                      key={entry.id}
                      className={`flex items-center rounded-lg border text-xs transition-colors ${
                        isActive
                          ? accent.activeRow
                          : 'bg-gray-900/80 border-gray-800 text-gray-300 hover:bg-gray-800/90 hover:border-gray-700'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => (isActive ? onCancelPlacement() : onStartChunkPlacement(key, entry))}
                        className="flex-1 min-w-0 px-2 py-1.5 flex items-center gap-1.5 text-left font-medium"
                        title={isActive ? 'Platzierungsmodus beenden' : `${stripExt(entry.fileName)} platzieren`}
                      >
                        {isActive && <Move size={11} className="shrink-0" />}
                        <span className="truncate">{stripExt(entry.fileName)}</span>
                        {isActive && (
                          <span className="text-[10px] font-mono opacity-90 ml-auto shrink-0">{placementMode.rotationY}°</span>
                        )}
                        {!isActive && entry.isProjectAsset && (
                          <span className="text-[9px] text-gray-500 ml-auto shrink-0" title="Projektweites Asset">
                            Asset
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveChunkEntry(entry.id, entry.isProjectAsset)}
                        className={`px-1.5 py-1.5 transition-colors shrink-0 ${
                          isActive ? 'text-white/80 hover:text-white' : 'text-gray-500 hover:text-rose-400'
                        }`}
                        title={entry.isProjectAsset ? 'Projektweites 3D-Asset entfernen' : 'Aus Dungeon-Bibliothek entfernen'}
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {placedCount > 0 && (
              <div className="flex items-center justify-between text-[10px] text-gray-500 pt-0.5 px-1">
                <span>{placedCount} platziert</span>
                <button
                  type="button"
                  onClick={() => onClearPlacementsOfType(key)}
                  className="hover:text-rose-300 underline transition-colors"
                >
                  Alle entfernen
                </button>
              </div>
            )}

            {basePanel}
            {hintText && (
              <p className="text-[10px] text-gray-500 px-1 pt-0.5 leading-snug">
                {hintText}
              </p>
            )}
          </div>
        )}
      </div>
    );
  };

  const testPartyTotal = builderPartyHeroIds.length + (builderIncludeSpark && testPartySpark ? 1 : 0);

  return (
    <aside
      className="absolute top-16 bottom-4 left-3 z-20 w-[276px] max-w-[calc(100vw-1.5rem)] pointer-events-auto flex flex-col bg-gray-950/95 backdrop-blur-md border border-gray-800 rounded-2xl shadow-2xl overflow-hidden"
    >
      {/* Header */}
      <div className="px-3 py-2.5 border-b border-gray-800 bg-gray-900/90 flex items-center justify-between">
        <span className="text-xs font-bold uppercase tracking-wider text-gray-300">
          Dungeon-Menü
        </span>
        <button
          type="button"
          onClick={onToggleCollapse}
          className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 transition-colors"
          title="Seitenleiste einklappen"
        >
          <PanelLeftClose size={15} />
        </button>
      </div>

      {/* Scrollable Accordion Sections */}
      <div className="flex-1 overflow-y-auto divide-y divide-gray-800/80">
        {/* 1. BODEN */}
        {renderChunkSection(
          'floor',
          'Boden (8×8m)',
          <Square size={13} className="text-emerald-400 shrink-0" />,
          {
            activeRow: 'bg-emerald-600 border-emerald-400 text-white',
            badge: 'bg-emerald-950 text-emerald-300 border border-emerald-800/70',
            uploadBtn: 'bg-emerald-900/70 hover:bg-emerald-600 text-emerald-200 hover:text-white border border-emerald-700/60',
            slider: 'accent-emerald-500',
          },
          floorLibrary,
          floorPlacedCount,
          baseFloor.loaded ? (
            <div className="pt-1 border-t border-gray-800/80">
              <button
                type="button"
                onClick={() => setAdvOpen(p => ({ ...p, floor: !p.floor }))}
                className="w-full flex items-center justify-between text-[10px] text-gray-500 hover:text-gray-300 py-0.5 px-1"
              >
                <span>Basis-Boden ({stripExt(baseFloor.name)})</span>
                {advOpen.floor ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
              </button>
              {advOpen.floor && (
                <div className="mt-1.5 space-y-1.5 bg-gray-900/70 border border-gray-800 rounded-lg p-2 text-[10px] text-gray-400">
                  <div className="flex justify-between">
                    <span>Höhe Y: {baseFloor.offsetY.toFixed(2)}m</span>
                    <button type="button" onClick={() => baseFloor.onOffsetY(0)} className="underline hover:text-white">0m</button>
                  </div>
                  <input type="range" min="-0.5" max="0.5" step="0.02" value={baseFloor.offsetY} onChange={e => baseFloor.onOffsetY(parseFloat(e.target.value))} className="w-full accent-emerald-500" />
                  <div className="flex justify-between">
                    <span>Skalierung: {baseFloor.scale.toFixed(2)}x</span>
                    <button type="button" onClick={() => baseFloor.onScale(1)} className="underline hover:text-white">1.0x</button>
                  </div>
                  <input type="range" min="0.5" max="2.0" step="0.05" value={baseFloor.scale} onChange={e => baseFloor.onScale(parseFloat(e.target.value))} className="w-full accent-emerald-500" />
                  <div className="grid grid-cols-4 gap-1 pt-0.5">
                    {[0, 90, 180, 270].map(deg => (
                      <button
                        key={deg}
                        type="button"
                        onClick={() => baseFloor.onRotationY(deg)}
                        className={`py-0.5 rounded border font-mono ${baseFloor.rotationY === deg ? 'bg-emerald-600 text-white border-emerald-400' : 'bg-gray-800 border-gray-700 text-gray-300'}`}
                      >
                        {deg}°
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={baseFloor.onReset}
                    className="w-full mt-1 py-1 rounded bg-rose-950/60 hover:bg-rose-900/80 border border-rose-800/60 text-rose-300 text-[10px] font-semibold"
                  >
                    Basis-Boden entfernen
                  </button>
                </div>
              )}
            </div>
          ) : null
        )}

        {/* 2. WAND */}
        {renderChunkSection(
          'wall',
          'Wand (8m)',
          <Box size={13} className="text-amber-400 shrink-0" />,
          {
            activeRow: 'bg-amber-600 border-amber-400 text-white',
            badge: 'bg-amber-950 text-amber-300 border border-amber-800/70',
            uploadBtn: 'bg-amber-900/70 hover:bg-amber-600 text-amber-200 hover:text-white border border-amber-700/60',
            slider: 'accent-amber-500',
          },
          wallLibrary,
          wallPlacedCount,
          baseWall.loaded ? (
            <div className="pt-1 border-t border-gray-800/80">
              <button
                type="button"
                onClick={() => setAdvOpen(p => ({ ...p, wall: !p.wall }))}
                className="w-full flex items-center justify-between text-[10px] text-gray-500 hover:text-gray-300 py-0.5 px-1"
              >
                <span>Basis-Wand ({stripExt(baseWall.name)})</span>
                {advOpen.wall ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
              </button>
              {advOpen.wall && (
                <div className="mt-1.5 space-y-1.5 bg-gray-900/70 border border-gray-800 rounded-lg p-2 text-[10px] text-gray-400">
                  <div className="grid grid-cols-2 gap-1">
                    <button type="button" onClick={baseWall.onToggleLeft} className={`py-1 rounded border font-semibold ${baseWall.showLeft ? 'bg-amber-600 text-white border-amber-400' : 'bg-gray-800 border-gray-700 text-gray-400'}`}>
                      Links: {baseWall.showLeft ? 'An' : 'Aus'}
                    </button>
                    <button type="button" onClick={baseWall.onToggleUpper} className={`py-1 rounded border font-semibold ${baseWall.showUpper ? 'bg-amber-600 text-white border-amber-400' : 'bg-gray-800 border-gray-700 text-gray-400'}`}>
                      Oben: {baseWall.showUpper ? 'An' : 'Aus'}
                    </button>
                  </div>
                  <div className="flex justify-between">
                    <span>Höhe Y: {baseWall.offsetY.toFixed(2)}m</span>
                    <button type="button" onClick={() => baseWall.onOffsetY(0)} className="underline hover:text-white">0m</button>
                  </div>
                  <input type="range" min="-0.5" max="0.5" step="0.02" value={baseWall.offsetY} onChange={e => baseWall.onOffsetY(parseFloat(e.target.value))} className="w-full accent-amber-500" />
                  <button
                    type="button"
                    onClick={baseWall.onReset}
                    className="w-full mt-1 py-1 rounded bg-rose-950/60 hover:bg-rose-900/80 border border-rose-800/60 text-rose-300 text-[10px] font-semibold"
                  >
                    Basis-Wand entfernen
                  </button>
                </div>
              )}
            </div>
          ) : null
        )}

        {/* 3. TÜR */}
        {renderChunkSection(
          'door',
          'Tür',
          <DoorClosed size={13} className="text-purple-400 shrink-0" />,
          {
            activeRow: 'bg-purple-600 border-purple-400 text-white',
            badge: 'bg-purple-950 text-purple-300 border border-purple-800/70',
            uploadBtn: 'bg-purple-900/70 hover:bg-purple-600 text-purple-200 hover:text-white border border-purple-700/60',
            slider: 'accent-purple-500',
          },
          doorLibrary,
          doorPlacedCount,
          baseDoor.loaded ? (
            <div className="pt-1 border-t border-gray-800/80">
              <button
                type="button"
                onClick={() => setAdvOpen(p => ({ ...p, door: !p.door }))}
                className="w-full flex items-center justify-between text-[10px] text-gray-500 hover:text-gray-300 py-0.5 px-1"
              >
                <span>Basis-Tür ({stripExt(baseDoor.name)})</span>
                {advOpen.door ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
              </button>
              {advOpen.door && (
                <div className="mt-1.5 space-y-1.5 bg-gray-900/70 border border-gray-800 rounded-lg p-2 text-[10px] text-gray-400">
                  <div className="grid grid-cols-2 gap-1">
                    <button type="button" onClick={baseDoor.onToggleLeft} className={`py-1 rounded border font-semibold ${baseDoor.showLeft ? 'bg-purple-600 text-white border-purple-400' : 'bg-gray-800 border-gray-700 text-gray-400'}`}>
                      Links: {baseDoor.showLeft ? 'An' : 'Aus'}
                    </button>
                    <button type="button" onClick={baseDoor.onToggleUpper} className={`py-1 rounded border font-semibold ${baseDoor.showUpper ? 'bg-purple-600 text-white border-purple-400' : 'bg-gray-800 border-gray-700 text-gray-400'}`}>
                      Oben: {baseDoor.showUpper ? 'An' : 'Aus'}
                    </button>
                  </div>
                  <div className="flex justify-between">
                    <span>Höhe Y: {baseDoor.offsetY.toFixed(2)}m</span>
                    <button type="button" onClick={() => baseDoor.onOffsetY(0)} className="underline hover:text-white">0m</button>
                  </div>
                  <input type="range" min="-0.5" max="0.5" step="0.02" value={baseDoor.offsetY} onChange={e => baseDoor.onOffsetY(parseFloat(e.target.value))} className="w-full accent-purple-500" />
                  <button
                    type="button"
                    onClick={baseDoor.onReset}
                    className="w-full mt-1 py-1 rounded bg-rose-950/60 hover:bg-rose-900/80 border border-rose-800/60 text-rose-300 text-[10px] font-semibold"
                  >
                    Basis-Tür entfernen
                  </button>
                </div>
              )}
            </div>
          ) : null
        )}

        {/* 3b. UNSICHTBARE ZONEN (PORTAL-COLLIDER & EREIGNIS-TRIGGER) */}
        <div>
          <button
            type="button"
            onClick={() => toggle('zones')}
            className="w-full flex items-center gap-2 px-3 py-2 text-left text-xs font-semibold text-gray-200 hover:bg-gray-900/70 transition-colors"
          >
            {open.zones ? <ChevronDown size={13} className="text-gray-500 shrink-0" /> : <ChevronRight size={13} className="text-gray-500 shrink-0" />}
            <Scan size={13} className="text-fuchsia-400 shrink-0" />
            <span className="truncate">Zonen (Portale &amp; Events)</span>
            <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-fuchsia-950 text-fuchsia-300 border border-fuchsia-800/70 ml-auto">
              {portalZonePlacedCount + eventZonePlacedCount}
            </span>
          </button>

          {open.zones && (
            <div className="px-2.5 pb-2.5 space-y-1.5">
              {(() => {
                const portalActive = placementMode?.type === 'zone' && placementMode.libId === 'zone_portal';
                const eventActive = placementMode?.type === 'zone' && placementMode.libId === 'zone_event';
                return (
                  <div className="space-y-1">
                    <button
                      type="button"
                      onClick={() => (portalActive ? onCancelPlacement() : onStartZonePlacement('portal'))}
                      className={`w-full px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-2 text-left transition-colors ${
                        portalActive
                          ? 'bg-fuchsia-600 border-fuchsia-400 text-white'
                          : 'bg-fuchsia-950/35 border-fuchsia-800/60 text-fuchsia-100 hover:bg-fuchsia-950/70 hover:border-fuchsia-600/70'
                      }`}
                      title="Unsichtbare Portal-Zone platzieren (wie eine Tür, frei skalierbar & mit Türen/Zonen verbindbar)"
                    >
                      {portalActive ? <Move size={12} className="shrink-0" /> : <DoorClosed size={12} className="text-fuchsia-300 shrink-0" />}
                      <span className="truncate flex-1">Portal-Zone (unsichtbare Tür)</span>
                      {portalActive ? (
                        <span className="text-[10px] font-mono shrink-0">{placementMode.rotationY}°</span>
                      ) : (
                        <span className="text-[10px] font-mono text-fuchsia-300/80 shrink-0">{portalZonePlacedCount}</span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => (eventActive ? onCancelPlacement() : onStartZonePlacement('event'))}
                      className={`w-full px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-2 text-left transition-colors ${
                        eventActive
                          ? 'bg-amber-600 border-amber-400 text-white'
                          : 'bg-amber-950/35 border-amber-800/60 text-amber-100 hover:bg-amber-950/70 hover:border-amber-600/70'
                      }`}
                      title="Unsichtbare Ereignis-Zone platzieren (löst Story-Szene oder Bark beim Betreten aus)"
                    >
                      {eventActive ? <Move size={12} className="shrink-0" /> : <Zap size={12} className="text-amber-300 shrink-0" />}
                      <span className="truncate flex-1">Ereignis-Zone (Story / Trigger)</span>
                      {eventActive ? (
                        <span className="text-[10px] font-mono shrink-0">{placementMode.rotationY}°</span>
                      ) : (
                        <span className="text-[10px] font-mono text-amber-300/80 shrink-0">{eventZonePlacedCount}</span>
                      )}
                    </button>
                  </div>
                );
              })()}

              {(portalZonePlacedCount + eventZonePlacedCount) > 0 && (
                <div className="flex items-center justify-between text-[10px] text-gray-500 pt-0.5 px-1">
                  <span>{portalZonePlacedCount + eventZonePlacedCount} platziert</span>
                  <button
                    type="button"
                    onClick={onClearZones}
                    className="hover:text-rose-300 underline transition-colors"
                  >
                    Alle entfernen
                  </button>
                </div>
              )}

              <p className="text-[10px] text-gray-500 px-1 pt-0.5 leading-snug">
                Im Spiel unsichtbar. Klick im Bau-Modus für Breite/Tiefe/Höhe &amp; Auslöser. Portal-Zonen über „Türen verbinden“ mit Zonen oder 3D-Türen koppeln.
              </p>
            </div>
          )}
        </div>

        {/* 3c. PLATZIERBARE LICHTQUELLEN (LATERNEN, FACKELN, LAGERFEUER, MAGIE) */}
        {(() => {
          const totalLights = LIGHT_PRESET_LIST.reduce((acc, p) => acc + (lightPlacedCounts[p.kind] || 0), 0);
          return (
            <div>
              <button
                type="button"
                onClick={() => toggle('lights')}
                className="w-full flex items-center gap-2 px-3 py-2 text-left text-xs font-semibold text-gray-200 hover:bg-gray-900/70 transition-colors"
              >
                {open.lights ? <ChevronDown size={13} className="text-gray-500 shrink-0" /> : <ChevronRight size={13} className="text-gray-500 shrink-0" />}
                <Flame size={13} className="text-amber-400 shrink-0" />
                <span className="truncate">Lichtquellen (Laternen)</span>
                <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-amber-950 text-amber-300 border border-amber-800/70 ml-auto">
                  {totalLights}
                </span>
              </button>

              {open.lights && (
                <div className="px-2.5 pb-2.5 space-y-1.5">
                  <div className="space-y-1">
                    {LIGHT_PRESET_LIST.map((preset) => {
                      const active = placementMode?.type === 'light' && placementMode.libId === `light_${preset.kind}`;
                      const count = lightPlacedCounts[preset.kind] || 0;
                      return (
                        <button
                          key={preset.kind}
                          type="button"
                          onClick={() => (active ? onCancelPlacement() : onStartLightPlacement(preset.kind))}
                          className={`w-full px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-2 text-left transition-colors ${
                            active
                              ? 'bg-amber-600 border-amber-400 text-white'
                              : 'bg-gray-900/80 border-gray-800 text-gray-200 hover:bg-gray-800 hover:border-amber-700/70 hover:text-white'
                          }`}
                          title={preset.description}
                        >
                          <span
                            className="w-3 h-3 rounded-full shrink-0 border border-white/35 shadow-sm"
                            style={{ backgroundColor: preset.color, boxShadow: `0 0 8px ${preset.color}` }}
                          />
                          <span className="truncate flex-1">{preset.label}</span>
                          {active ? (
                            <Move size={12} className="shrink-0" />
                          ) : (
                            <span className="text-[10px] font-mono text-gray-400 shrink-0">{count}</span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {totalLights > 0 && (
                    <div className="flex items-center justify-between text-[10px] text-gray-500 pt-0.5 px-1">
                      <span>{totalLights} platziert</span>
                      <button
                        type="button"
                        onClick={onClearLights}
                        className="hover:text-rose-300 underline transition-colors"
                      >
                        Alle entfernen
                      </button>
                    </div>
                  )}

                  <p className="text-[10px] text-gray-500 px-1 pt-0.5 leading-snug">
                    Frei an Häuser, Fenster, Laternen &amp; Wege setzen. Klick im Bau-Modus für Höhe, Farbe, Reichweite, Flackern &amp; sichtbaren Glüh-Kern.
                  </p>
                </div>
              )}
            </div>
          );
        })()}

        {/* 4. GEBÄUDE (BUILDINGS) — frei auf Boden-Kacheln platzierbar */}
        {renderChunkSection(
          'building',
          'Gebäude (Buildings)',
          <Home size={13} className="text-sky-400 shrink-0" />,
          {
            activeRow: 'bg-sky-600 border-sky-400 text-white',
            badge: 'bg-sky-950 text-sky-300 border border-sky-800/70',
            uploadBtn: 'bg-sky-900/70 hover:bg-sky-600 text-sky-200 hover:text-white border border-sky-700/60',
            slider: 'accent-sky-500',
          },
          buildingLibrary,
          buildingPlacedCount,
          null,
          'Frei auf beliebigen Boden-Kacheln platzierbar. Mausrad dreht, +/- skaliert, Klick im Raum öffnet Größe, Höhe & Szene.'
        )}

        {/* 5. SONSTIGE ASSETS (PROPS) — frei auf Boden-Kacheln platzierbar */}
        {renderChunkSection(
          'prop',
          'Sonstige Assets',
          <Package size={13} className="text-teal-400 shrink-0" />,
          {
            activeRow: 'bg-teal-600 border-teal-400 text-white',
            badge: 'bg-teal-950 text-teal-300 border border-teal-800/70',
            uploadBtn: 'bg-teal-900/70 hover:bg-teal-600 text-teal-200 hover:text-white border border-teal-700/60',
            slider: 'accent-teal-500',
          },
          propLibrary,
          propPlacedCount,
          null,
          'Truhen, Deko & Objekte frei auf Boden-Kacheln setzen (Shift = Raster). Klick im Raum für Größe, Drehung, Kollision & Szene.'
        )}

        {/* 5b. DORF-NPCS (eigenständige 3D-NPC-GLBs ohne Charakter-Menü-Eintrag) */}
        <div>
          <div className="flex items-center justify-between px-3 py-2 hover:bg-gray-900/70 transition-colors">
            <button
              type="button"
              onClick={() => toggle('villageNpcs')}
              className="flex-1 flex items-center gap-2 text-left text-xs font-semibold text-gray-200 min-w-0"
            >
              {open.villageNpcs ? <ChevronDown size={13} className="text-gray-500 shrink-0" /> : <ChevronRight size={13} className="text-gray-500 shrink-0" />}
              <UserRound size={13} className="text-indigo-400 shrink-0" />
              <span className="truncate">Dorf-NPCs</span>
              <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-indigo-950 text-indigo-300 border border-indigo-800/70">
                {villageNpcLibrary.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onUploadChunk('npc')}
              className="ml-1.5 px-2 py-0.5 rounded-md text-[10px] font-semibold flex items-center gap-0.5 transition-colors shrink-0 bg-indigo-900/70 hover:bg-indigo-600 text-indigo-200 hover:text-white border border-indigo-700/60"
              title="Neues Dorf-NPC 3D-GLB hochladen (projektweit unter Assets gespeichert)"
            >
              <Plus size={11} />
              <span>GLB</span>
            </button>
          </div>

          {open.villageNpcs && (
            <div className="px-2.5 pb-2.5 space-y-1.5">
              {villageNpcLibrary.length === 0 ? (
                <div className="text-[11px] text-gray-500 bg-gray-900/60 border border-dashed border-gray-800 rounded-lg px-2.5 py-2 leading-snug">
                  Noch kein Dorf-NPC-Modell. Lade hier über <b>+ GLB</b> oder unter <b>Assets → 3D-Dungeon → Dorf-NPCs</b> Figuren hoch.
                </div>
              ) : (
                <div className="space-y-1 max-h-40 overflow-y-auto pr-0.5">
                  {villageNpcLibrary.map(entry => {
                    const isActive = placementMode?.type === 'npc' && placementMode.libId === entry.id;
                    return (
                      <div
                        key={entry.id}
                        className={`flex items-center rounded-lg border text-xs transition-colors ${
                          isActive
                            ? 'bg-indigo-600 border-indigo-400 text-white'
                            : 'bg-gray-900/80 border-gray-800 text-gray-300 hover:bg-gray-800/90 hover:border-gray-700'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => (isActive ? onCancelPlacement() : onStartVillageNpcPlacement(entry))}
                          className="flex-1 min-w-0 px-2 py-1.5 flex items-center gap-1.5 text-left font-medium"
                          title={isActive ? 'Platzierungsmodus beenden' : `${stripExt(entry.fileName)} als Dorf-NPC platzieren`}
                        >
                          {isActive && <Move size={11} className="shrink-0" />}
                          <span className="truncate">{stripExt(entry.fileName)}</span>
                          {isActive && (
                            <span className="text-[10px] font-mono opacity-90 ml-auto shrink-0">{placementMode.rotationY}°</span>
                          )}
                          {!isActive && entry.isProjectAsset && (
                            <span className="text-[9px] text-gray-500 ml-auto shrink-0">Asset</span>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveVillageNpcEntry(entry.id, entry.isProjectAsset)}
                          className={`px-1.5 py-1.5 transition-colors shrink-0 ${
                            isActive ? 'text-white/80 hover:text-white' : 'text-gray-500 hover:text-rose-400'
                          }`}
                          title={entry.isProjectAsset ? 'Projektweites NPC-Asset entfernen' : 'Aus NPC-Bibliothek entfernen'}
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
              {villageNpcPlacedCount > 0 && (
                <div className="text-[10px] text-gray-500 px-1">
                  {villageNpcPlacedCount} Dorf-NPC{villageNpcPlacedCount === 1 ? '' : 's'} platziert
                </div>
              )}
              <p className="text-[10px] text-gray-500 px-1 pt-0.5 leading-snug">
                Klick auf einen platzierten NPC für Name, Rolle, Bark-Text, freies KI-Gespräch oder Story-Szene.
              </p>
            </div>
          )}
        </div>

        {/* 6. CHARAKTERE (NPCs aus Projekt mit 3D-GLB zum Platzieren) */}
        <div>
          <button
            type="button"
            onClick={() => toggle('characters')}
            className="w-full flex items-center gap-2 px-3 py-2 text-left text-xs font-semibold text-gray-200 hover:bg-gray-900/70 transition-colors"
          >
            {open.characters ? <ChevronDown size={13} className="text-gray-500 shrink-0" /> : <ChevronRight size={13} className="text-gray-500 shrink-0" />}
            <Users size={13} className="text-cyan-400 shrink-0" />
            <span className="truncate">Charaktere</span>
            <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-cyan-950 text-cyan-300 border border-cyan-800/70 ml-auto">
              {placeableCharacters.length}
            </span>
          </button>

          {open.characters && (
            <div className="px-2.5 pb-2.5 space-y-1">
              {placeableCharacters.length === 0 ? (
                <div className="text-[11px] text-gray-500 bg-gray-900/60 border border-dashed border-gray-800 rounded-lg px-2.5 py-2 leading-snug">
                  {totalCharacterCount === 0
                    ? 'Noch keine Charaktere im Projekt.'
                    : 'Kein Charakter hat bisher ein 3D-GLB. Lade im Charakter-Editor ein GLB hoch, um ihn hier zu platzieren.'}
                </div>
              ) : (
                <div className="space-y-1 max-h-44 overflow-y-auto pr-0.5">
                  {placeableCharacters.map(char => {
                    const isActive = placementMode?.type === 'npc' && placementMode.libId === `proj_${char.id}`;
                    return (
                      <button
                        key={char.id}
                        type="button"
                        onClick={() => (isActive ? onCancelPlacement() : onStartCharacterPlacement(char))}
                        className={`w-full px-2.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-2 text-left transition-colors ${
                          isActive
                            ? 'bg-cyan-600 border-cyan-400 text-white'
                            : 'bg-gray-900/80 border-gray-800 text-gray-200 hover:bg-gray-800 hover:border-gray-700'
                        }`}
                        title={isActive ? 'Platzierungsmodus beenden' : `${char.name} auf einer Kachel platzieren`}
                      >
                        {isActive ? (
                          <Move size={11} className="shrink-0" />
                        ) : (
                          <span style={{ color: char.rpgColor || '#38bdf8' }} className="shrink-0">●</span>
                        )}
                        <span className="truncate flex-1">{char.name}</span>
                        {isActive ? (
                          <span className="text-[10px] font-mono shrink-0">{placementMode.rotationY}°</span>
                        ) : (
                          <span className="text-[9px] font-mono text-cyan-400/80 shrink-0">3D</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
              <p className="text-[10px] text-gray-500 px-1 pt-0.5">
                Anklicken &amp; auf freie Kacheln setzen. Klick auf eine Figur im Raum weist ihr eine Szene zu.
              </p>
            </div>
          )}
        </div>

        {/* 5. BESTIARIUM (Gegner aus Bestiarium mit 3D-GLB zum Platzieren) */}
        <div>
          <button
            type="button"
            onClick={() => toggle('bestiary')}
            className="w-full flex items-center gap-2 px-3 py-2 text-left text-xs font-semibold text-gray-200 hover:bg-gray-900/70 transition-colors"
          >
            {open.bestiary ? <ChevronDown size={13} className="text-gray-500 shrink-0" /> : <ChevronRight size={13} className="text-gray-500 shrink-0" />}
            <Skull size={13} className="text-rose-400 shrink-0" />
            <span className="truncate">Bestiarium</span>
            <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-rose-950 text-rose-300 border border-rose-800/70 ml-auto">
              {placeableEnemies.length}
            </span>
          </button>

          {open.bestiary && (
            <div className="px-2.5 pb-2.5 space-y-1">
              {placeableEnemies.length === 0 ? (
                <div className="text-[11px] text-gray-500 bg-gray-900/60 border border-dashed border-gray-800 rounded-lg px-2.5 py-2 leading-snug">
                  {totalEnemyCount === 0
                    ? 'Noch keine Gegner im Bestiarium angelegt. Erstelle im Tab Bestiarium Gegnertypen mit 3D-GLB.'
                    : `${totalEnemyCount} Gegner im Bestiarium gefunden, aber noch ohne 3D-GLB. Lade im Tab Bestiarium ein GLB hoch.`}
                </div>
              ) : (
                <div className="space-y-1 max-h-44 overflow-y-auto pr-0.5">
                  {placeableEnemies.map(tpl => {
                    const isActive = placementMode?.type === 'enemy' && placementMode.libId === `enemy_tpl_${tpl.id}`;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => (isActive ? onCancelPlacement() : onStartEnemyPlacement(tpl))}
                        className={`w-full px-2.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-2 text-left transition-colors ${
                          isActive
                            ? 'bg-rose-600 border-rose-400 text-white'
                            : 'bg-rose-950/35 border-rose-900/60 text-rose-100 hover:bg-rose-950/70 hover:border-rose-700/70'
                        }`}
                        title={isActive ? 'Platzierungsmodus beenden' : `${tpl.name} platzieren (INI ${tpl.battleStats.ini}, LP ${tpl.battleStats.maxHp})`}
                      >
                        {isActive ? (
                          <Move size={11} className="shrink-0" />
                        ) : (
                          <span className="text-rose-400 shrink-0">●</span>
                        )}
                        <span className="truncate flex-1">{tpl.name}</span>
                        <span className="text-[9px] font-mono bg-black/50 text-amber-300 px-1 py-0.2 rounded shrink-0">
                          INI {tpl.battleStats.ini}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
              <p className="text-[10px] text-gray-500 px-1 pt-0.5">
                Beliebig viele Gegner platzierbar. Werte &amp; Animationen kommen direkt aus dem Bestiarium.
              </p>
            </div>
          )}
        </div>

        {/* 6. TEST-GRUPPE (1–3 Charaktere + Spark zum Durchlaufen im Builder) */}
        <div>
          <button
            type="button"
            onClick={() => toggle('testParty')}
            className="w-full flex items-center gap-2 px-3 py-2 text-left text-xs font-semibold text-gray-200 hover:bg-gray-900/70 transition-colors"
          >
            {open.testParty ? <ChevronDown size={13} className="text-gray-500 shrink-0" /> : <ChevronRight size={13} className="text-gray-500 shrink-0" />}
            <Sparkles size={13} className="text-amber-400 shrink-0" />
            <span className="truncate">Test-Gruppe</span>
            <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-amber-950 text-amber-300 border border-amber-800/70 ml-auto">
              {testPartyTotal}/4
            </span>
          </button>

          {open.testParty && (
            <div className="px-2.5 pb-2.5 space-y-2">
              <div className="text-[10px] text-gray-400 px-0.5 flex items-center justify-between">
                <span>1–3 Charaktere + Spark zum Durchlaufen</span>
                {testPartyTotal > 0 && (
                  <button
                    type="button"
                    onClick={onClearTestParty}
                    className="text-gray-500 hover:text-rose-300 underline"
                  >
                    Reset
                  </button>
                )}
              </div>

              {testPartyActiveCandidates.length === 0 ? (
                <div className="text-[11px] text-gray-500 bg-gray-900/60 border border-dashed border-gray-800 rounded-lg px-2.5 py-2">
                  Keine aktiven Charaktere vorhanden.
                </div>
              ) : (
                <div className="space-y-1 max-h-40 overflow-y-auto pr-0.5">
                  {testPartyActiveCandidates.map(c => {
                    const checked = builderPartyHeroIds.includes(c.id);
                    const slotIdx = builderPartyHeroIds.indexOf(c.id);
                    const disabled = !checked && builderPartyHeroIds.length >= 3;
                    return (
                      <label
                        key={c.id}
                        className={`flex items-center gap-2 px-2 py-1.5 rounded-lg border text-xs transition-colors ${
                          checked
                            ? 'bg-emerald-950/60 border-emerald-600/70 text-emerald-100 cursor-pointer'
                            : disabled
                            ? 'bg-gray-900/40 border-gray-800/60 text-gray-500 opacity-50 cursor-not-allowed'
                            : 'bg-gray-900/80 border-gray-800 text-gray-300 hover:bg-gray-800 cursor-pointer'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={disabled}
                          onChange={() => onToggleHero(c.id)}
                          className="accent-emerald-500 rounded"
                        />
                        <span className="truncate flex-1">{c.name}</span>
                        {slotIdx === 0 && (
                          <span className="text-[9px] px-1 py-0.2 rounded bg-amber-950 text-amber-300 border border-amber-700/60 font-semibold shrink-0">
                            Vorhut
                          </span>
                        )}
                        {c.model3dSrc && (
                          <span className="text-[9px] font-mono text-cyan-400/80 shrink-0">3D</span>
                        )}
                      </label>
                    );
                  })}
                </div>
              )}

              {testPartySpark && (
                <label
                  className={`flex items-center gap-2 px-2 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                    builderIncludeSpark
                      ? 'bg-amber-950/50 border-amber-500/70 text-amber-200'
                      : 'bg-gray-900/80 border-gray-800 text-gray-300 hover:bg-gray-800'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={builderIncludeSpark}
                    onChange={onToggleSpark}
                    className="accent-amber-500 rounded"
                  />
                  <Sparkles size={12} className="text-amber-400 shrink-0" />
                  <span className="truncate flex-1">{testPartySpark.name} (Spark)</span>
                  {testPartySpark.model3dSrc && (
                    <span className="text-[9px] font-mono text-amber-300/80 shrink-0">3D</span>
                  )}
                </label>
              )}

              {/* Compact walk helpers */}
              <div className="flex items-center gap-1.5 pt-1 border-t border-gray-800/80">
                <button
                  type="button"
                  onClick={onResetToCenter}
                  className="flex-1 px-2 py-1 bg-gray-900 hover:bg-gray-800 text-gray-300 text-[11px] font-medium rounded-lg border border-gray-700 flex items-center justify-center gap-1 transition-colors"
                  title="Gruppe auf Startkachel zurücksetzen"
                >
                  <RotateCcw size={11} className="text-amber-400" />
                  <span>Mitte</span>
                </button>
                <button
                  type="button"
                  onClick={onToggleMoveSpeed}
                  className="flex-1 px-2 py-1 bg-gray-900 hover:bg-gray-800 text-gray-300 text-[11px] font-medium rounded-lg border border-gray-700 transition-colors"
                  title="Laufgeschwindigkeit umschalten"
                >
                  Tempo: <span className="text-emerald-400 font-semibold">{moveSpeed <= 3.6 ? 'Normal' : 'Sprint'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};
