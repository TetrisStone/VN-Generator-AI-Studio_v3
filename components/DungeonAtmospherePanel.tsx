import React from 'react';
import { Flame, RotateCcw, Sun, X, CopyCheck, CloudFog, Sparkles } from 'lucide-react';
import type { DungeonAtmospherePresetId, DungeonSectionAtmosphere } from '../types';
import {
  ATMOSPHERE_PRESET_LIST,
  createAtmosphereFromPreset,
  resolveAtmosphere,
} from '../utils/dungeonAtmosphere';

interface DungeonAtmospherePanelProps {
  sectionName: string;
  sectionCount: number;
  atmosphere?: DungeonSectionAtmosphere;
  onChange: (next: DungeonSectionAtmosphere) => void;
  onApplyToAllSections: (next: DungeonSectionAtmosphere) => void;
  onClose: () => void;
}

export const DungeonAtmospherePanel: React.FC<DungeonAtmospherePanelProps> = ({
  sectionName,
  sectionCount,
  atmosphere,
  onChange,
  onApplyToAllSections,
  onClose,
}) => {
  const resolved = resolveAtmosphere(atmosphere);

  const patch = (updates: Partial<DungeonSectionAtmosphere>) => {
    const next: DungeonSectionAtmosphere = {
      preset: resolved.preset,
      exposure: resolved.exposure,
      sunAzimuth: resolved.sunAzimuth,
      sunElevation: resolved.sunElevation,
      shadowsEnabled: resolved.shadowsEnabled,
      envIntensity: resolved.envIntensity,
      fogStrength: resolved.fogStrength,
      playerTorch: resolved.playerTorch,
      ...(resolved.customBgColor ? { customBgColor: resolved.customBgColor } : {}),
      ...updates,
    };
    if (!next.customBgColor) {
      delete next.customBgColor;
    }
    onChange(next);
  };

  const selectPreset = (presetId: DungeonAtmospherePresetId) => {
    onChange(createAtmosphereFromPreset(presetId));
  };

  return (
    <div
      className="absolute top-20 right-4 z-30 pointer-events-auto w-80 bg-gray-950/92 backdrop-blur-md border border-amber-500/45 rounded-xl p-3.5 shadow-2xl text-xs space-y-3 max-h-[calc(100vh-6.5rem)] overflow-y-auto"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-gray-800 pb-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Sun size={14} className="text-amber-300 shrink-0" />
          <span className="font-bold text-amber-200 truncate">Licht &amp; Ambiente</span>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-gray-800 text-gray-300 border border-gray-700 truncate max-w-[105px]">
            {sectionName}
          </span>
        </div>
        <button
          onClick={onClose}
          className="text-gray-400 hover:text-white p-0.5 rounded transition-colors"
          title="Schließen"
        >
          <X size={14} />
        </button>
      </div>

      {/* Presets */}
      <div className="space-y-1.5">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">
          Stimmungs-Presets
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {ATMOSPHERE_PRESET_LIST.map((preset) => {
            const active = resolved.preset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => selectPreset(preset.id)}
                title={preset.description}
                className={`flex items-center gap-2 px-2 py-1.5 rounded-lg border text-left transition-all ${
                  active
                    ? 'bg-amber-500/20 border-amber-400 text-amber-100 shadow-sm'
                    : 'bg-gray-900/80 border-gray-800 text-gray-300 hover:bg-gray-800/90 hover:border-gray-700 hover:text-white'
                }`}
              >
                <span
                  className="w-4 h-4 rounded-full shrink-0 border border-white/25 shadow-inner"
                  style={{ background: preset.swatchGradient }}
                />
                <span className="text-[11px] font-semibold truncate">{preset.label}</span>
              </button>
            );
          })}
        </div>
        <p className="text-[10px] text-gray-400 leading-snug">
          {resolved.definition.description}
        </p>
      </div>

      {/* Sliders */}
      <div className="space-y-2.5 border-t border-gray-800 pt-2.5">
        {/* Exposure */}
        <label className="block space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-gray-300 font-medium">Helligkeit (Exposure)</span>
            <span className="font-mono text-amber-300">{resolved.exposure.toFixed(2)}</span>
          </div>
          <input
            type="range"
            min={0.6}
            max={1.8}
            step={0.02}
            value={resolved.exposure}
            onChange={(e) => patch({ exposure: parseFloat(e.target.value) })}
            className="w-full accent-amber-400 h-1.5 bg-gray-800 rounded-lg cursor-pointer"
          />
        </label>

        {/* Sun Azimuth */}
        <label className="block space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-gray-300 font-medium">Sonnen-Richtung</span>
            <span className="font-mono text-amber-300">{Math.round(resolved.sunAzimuth)}°</span>
          </div>
          <input
            type="range"
            min={0}
            max={360}
            step={2}
            value={resolved.sunAzimuth}
            onChange={(e) => patch({ sunAzimuth: parseFloat(e.target.value) })}
            className="w-full accent-amber-400 h-1.5 bg-gray-800 rounded-lg cursor-pointer"
          />
        </label>

        {/* Sun Elevation */}
        <label className="block space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-gray-300 font-medium">Sonnen-Höhe (Schattenlänge)</span>
            <span className="font-mono text-amber-300">{Math.round(resolved.sunElevation)}°</span>
          </div>
          <input
            type="range"
            min={15}
            max={80}
            step={1}
            value={resolved.sunElevation}
            onChange={(e) => patch({ sunElevation: parseFloat(e.target.value) })}
            className="w-full accent-amber-400 h-1.5 bg-gray-800 rounded-lg cursor-pointer"
          />
        </label>

        {/* IBL Environment Reflections */}
        <label className="block space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-gray-300 font-medium flex items-center gap-1">
              <Sparkles size={11} className="text-sky-300" /> Umgebungsglanz (IBL)
            </span>
            <span className="font-mono text-sky-300">{Math.round(resolved.envIntensity * 100)}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={1.5}
            step={0.05}
            value={resolved.envIntensity}
            onChange={(e) => patch({ envIntensity: parseFloat(e.target.value) })}
            className="w-full accent-sky-400 h-1.5 bg-gray-800 rounded-lg cursor-pointer"
          />
        </label>

        {/* Fog */}
        <label className="block space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-gray-300 font-medium flex items-center gap-1">
              <CloudFog size={11} className="text-emerald-300" /> Distanz-Nebel
            </span>
            <span className="font-mono text-emerald-300">{Math.round(resolved.fogStrength * 100)}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={resolved.fogStrength}
            onChange={(e) => patch({ fogStrength: parseFloat(e.target.value) })}
            className="w-full accent-emerald-400 h-1.5 bg-gray-800 rounded-lg cursor-pointer"
          />
        </label>
      </div>

      {/* Toggles */}
      <div className="grid grid-cols-2 gap-1.5 border-t border-gray-800 pt-2.5">
        <button
          type="button"
          onClick={() => patch({ shadowsEnabled: !resolved.shadowsEnabled })}
          className={`px-2 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
            resolved.shadowsEnabled
              ? 'bg-amber-500/20 border-amber-400/70 text-amber-200'
              : 'bg-gray-900 border-gray-800 text-gray-400 hover:text-gray-200'
          }`}
          title="Weiche Echtzeit-Schatten für Gebäude, Bäume und Figuren"
        >
          <Sun size={12} />
          Schatten: {resolved.shadowsEnabled ? 'An' : 'Aus'}
        </button>

        <button
          type="button"
          onClick={() => patch({ playerTorch: !resolved.playerTorch })}
          className={`px-2 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
            resolved.playerTorch
              ? 'bg-orange-500/25 border-orange-400/70 text-orange-200'
              : 'bg-gray-900 border-gray-800 text-gray-400 hover:text-gray-200'
          }`}
          title="Warmes flackerndes Licht um den Helden — perfekt für Dungeons & Nacht"
        >
          <Flame size={12} />
          Fackel: {resolved.playerTorch ? 'An' : 'Aus'}
        </button>
      </div>

      {/* Optional custom backdrop color */}
      <div className="flex items-center justify-between gap-2 border-t border-gray-800 pt-2.5">
        <span className="text-[11px] text-gray-300 font-medium">Hintergrund</span>
        <div className="flex items-center gap-1.5">
          <input
            type="color"
            value={resolved.customBgColor || resolved.definition.skyColors[1]}
            onChange={(e) => patch({ customBgColor: e.target.value })}
            className="w-6 h-6 rounded border border-gray-700 bg-transparent cursor-pointer"
            title="Eigene Hintergrundfarbe wählen"
          />
          {resolved.customBgColor ? (
            <button
              type="button"
              onClick={() => patch({ customBgColor: undefined })}
              className="text-[10px] px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-200 border border-gray-700 transition-colors"
              title="Zurück zum Himmelsverlauf des Presets"
            >
              Himmel-Verlauf
            </button>
          ) : (
            <span className="text-[10px] text-gray-500">Himmel-Verlauf</span>
          )}
        </div>
      </div>

      {/* Footer Actions */}
      <div className="flex items-center justify-between gap-2 border-t border-gray-800 pt-2.5">
        <button
          type="button"
          onClick={() => selectPreset(resolved.preset)}
          className="px-2 py-1 rounded-lg bg-gray-900 hover:bg-gray-800 text-gray-300 hover:text-white border border-gray-700 text-[11px] flex items-center gap-1 transition-colors"
          title="Regler auf Standardwerte des aktuellen Presets zurücksetzen"
        >
          <RotateCcw size={11} /> Zurücksetzen
        </button>

        {sectionCount > 1 && (
          <button
            type="button"
            onClick={() =>
              onApplyToAllSections({
                preset: resolved.preset,
                exposure: resolved.exposure,
                sunAzimuth: resolved.sunAzimuth,
                sunElevation: resolved.sunElevation,
                shadowsEnabled: resolved.shadowsEnabled,
                envIntensity: resolved.envIntensity,
                fogStrength: resolved.fogStrength,
                playerTorch: resolved.playerTorch,
                ...(resolved.customBgColor ? { customBgColor: resolved.customBgColor } : {}),
              })
            }
            className="px-2 py-1 rounded-lg bg-emerald-900/50 hover:bg-emerald-800/70 text-emerald-200 border border-emerald-600/50 text-[11px] font-semibold flex items-center gap-1 transition-colors"
            title="Aktuelle Licht- & Ambiente-Einstellung auf alle Abschnitte dieses Dungeons kopieren"
          >
            <CopyCheck size={11} /> Auf alle ({sectionCount})
          </button>
        )}
      </div>
    </div>
  );
};
