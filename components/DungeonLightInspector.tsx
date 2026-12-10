import React from 'react';
import { Copy, Eye, EyeOff, Flame, Move, Trash2, X } from 'lucide-react';
import type { DungeonLightKind, DungeonLightPlacement } from '../types';
import { LIGHT_PRESETS, LIGHT_PRESET_LIST } from '../utils/dungeonAtmosphere';

interface DungeonLightInspectorProps {
  light: DungeonLightPlacement;
  onUpdate: (patch: Partial<DungeonLightPlacement>) => void;
  onDuplicate: () => void;
  onMove: () => void;
  onDelete: () => void;
  onClose: () => void;
}

export const DungeonLightInspector: React.FC<DungeonLightInspectorProps> = ({
  light,
  onUpdate,
  onDuplicate,
  onMove,
  onDelete,
  onClose,
}) => {
  const applyKindPreset = (kind: DungeonLightKind) => {
    const p = LIGHT_PRESETS[kind];
    onUpdate({
      kind: p.kind,
      color: p.color,
      intensity: p.intensity,
      distance: p.distance,
      heightY: p.heightY,
      flicker: p.flicker,
      showGlow: p.showGlow,
    });
  };

  return (
    <div
      className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 pointer-events-auto w-[min(92vw,680px)] bg-gray-950/95 backdrop-blur-md border border-amber-500/50 rounded-2xl p-3 shadow-2xl text-xs space-y-2.5"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      {/* Row 1: Kind selector, color, quick actions */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-bold text-amber-200 flex items-center gap-1.5 shrink-0">
          <Flame size={14} className="text-amber-400" />
          Lichtquelle
        </span>

        {/* 5 Preset pills */}
        <div className="flex items-center gap-1 flex-wrap">
          {LIGHT_PRESET_LIST.map((p) => {
            const active = light.kind === p.kind;
            return (
              <button
                key={p.kind}
                type="button"
                onClick={() => applyKindPreset(p.kind)}
                title={p.description}
                className={`px-2 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition-colors ${
                  active
                    ? 'bg-amber-500/25 border-amber-400 text-amber-100'
                    : 'bg-gray-900 border-gray-800 text-gray-300 hover:bg-gray-800 hover:text-white'
                }`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/30"
                  style={{ backgroundColor: p.color }}
                />
                {p.shortLabel}
              </button>
            );
          })}
        </div>

        {/* Custom color picker */}
        <input
          type="color"
          value={light.color}
          onChange={(e) => onUpdate({ color: e.target.value })}
          className="w-7 h-7 rounded-lg border border-gray-700 bg-transparent cursor-pointer shrink-0"
          title="Lichtfarbe anpassen"
        />

        {/* Actions */}
        <div className="flex items-center gap-1 ml-auto">
          <button
            type="button"
            onClick={onDuplicate}
            className="px-2 py-1 rounded-lg bg-emerald-950/70 hover:bg-emerald-800 text-emerald-200 border border-emerald-700/60 text-[11px] font-semibold flex items-center gap-1 transition-colors"
            title="Lichtquelle mit gleichen Werten erneut platzieren"
          >
            <Copy size={12} /> Kopieren
          </button>
          <button
            type="button"
            onClick={onMove}
            className="px-2 py-1 rounded-lg bg-amber-950/70 hover:bg-amber-700 text-amber-200 border border-amber-700/60 text-[11px] font-semibold flex items-center gap-1 transition-colors"
            title="Lichtquelle an andere Stelle verschieben"
          >
            <Move size={12} />
          </button>
          <button
            type="button"
            onClick={onDelete}
            className="px-2 py-1 rounded-lg bg-rose-950/70 hover:bg-rose-800 text-rose-200 border border-rose-700/60 text-[11px] font-semibold transition-colors"
            title="Lichtquelle entfernen"
          >
            <Trash2 size={12} />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-2 py-1 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 border border-gray-700 text-[11px] font-semibold transition-colors"
            title="Schließen"
          >
            <X size={12} />
          </button>
        </div>
      </div>

      {/* Row 2: Height, Intensity, Distance, Flicker, Visible Glow toggle */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-2 border-t border-gray-800/90 items-end">
        <label className="block space-y-1">
          <div className="flex items-center justify-between text-[10px]">
            <span className="text-gray-300 font-medium">Höhe (Y)</span>
            <span className="font-mono text-amber-300">{light.heightY.toFixed(1)}m</span>
          </div>
          <input
            type="range"
            min={0.2}
            max={6.0}
            step={0.1}
            value={light.heightY}
            onChange={(e) => onUpdate({ heightY: parseFloat(e.target.value) })}
            className="w-full accent-amber-400 h-1.5 bg-gray-800 rounded-lg cursor-pointer"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex items-center justify-between text-[10px]">
            <span className="text-gray-300 font-medium">Stärke</span>
            <span className="font-mono text-amber-300">{light.intensity.toFixed(1)}</span>
          </div>
          <input
            type="range"
            min={0.5}
            max={25}
            step={0.5}
            value={light.intensity}
            onChange={(e) => onUpdate({ intensity: parseFloat(e.target.value) })}
            className="w-full accent-amber-400 h-1.5 bg-gray-800 rounded-lg cursor-pointer"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex items-center justify-between text-[10px]">
            <span className="text-gray-300 font-medium">Reichweite</span>
            <span className="font-mono text-sky-300">{light.distance.toFixed(0)}m</span>
          </div>
          <input
            type="range"
            min={2}
            max={24}
            step={1}
            value={light.distance}
            onChange={(e) => onUpdate({ distance: parseFloat(e.target.value) })}
            className="w-full accent-sky-400 h-1.5 bg-gray-800 rounded-lg cursor-pointer"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex items-center justify-between text-[10px]">
            <span className="text-gray-300 font-medium">Flackern</span>
            <span className="font-mono text-orange-300">{Math.round(light.flicker * 100)}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={light.flicker}
            onChange={(e) => onUpdate({ flicker: parseFloat(e.target.value) })}
            className="w-full accent-orange-400 h-1.5 bg-gray-800 rounded-lg cursor-pointer"
          />
        </label>

        <button
          type="button"
          onClick={() => onUpdate({ showGlow: !light.showGlow })}
          className={`px-2 py-1.5 rounded-lg border text-[10px] font-semibold flex items-center justify-center gap-1 transition-colors ${
            light.showGlow
              ? 'bg-amber-500/20 border-amber-400/70 text-amber-200'
              : 'bg-gray-900 border-gray-700 text-gray-400 hover:text-gray-200'
          }`}
          title="Sichtbarer Glüh-Kern im Spiel (ausschalten, um das Licht unsichtbar in eine 3D-Hauslaterne oder ein Fenster zu setzen)"
        >
          {light.showGlow ? <Eye size={12} /> : <EyeOff size={12} />}
          <span>{light.showGlow ? 'Kern: Sichtbar' : 'Kern: Versteckt'}</span>
        </button>
      </div>
    </div>
  );
};
