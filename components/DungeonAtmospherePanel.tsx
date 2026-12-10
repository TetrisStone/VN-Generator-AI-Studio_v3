import React from 'react';
import { Flame, RotateCcw, Sun, X, CopyCheck, CloudFog, Sparkles, Check, Wand2 } from 'lucide-react';
import type {
  DungeonAtmospherePresetId,
  DungeonAtmosphereValues,
  DungeonParticleStyle,
  DungeonSectionAtmosphere,
} from '../types';
import {
  ATMOSPHERE_PRESET_LIST,
  PARTICLE_STYLE_OPTIONS,
  cloneAtmosphere,
  patchAtmosphereValues,
  resetAtmospherePreset,
  resolveAtmosphere,
  switchAtmospherePreset,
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

  const patch = (updates: Partial<DungeonAtmosphereValues>) => {
    onChange(patchAtmosphereValues(atmosphere, updates));
  };

  const selectPreset = (presetId: DungeonAtmospherePresetId) => {
    if (presetId === resolved.preset) return;
    onChange(switchAtmospherePreset(atmosphere, presetId));
  };

  const resetCurrentPreset = () => {
    onChange(resetAtmospherePreset(atmosphere));
  };

  const currentForCopy = (): DungeonSectionAtmosphere =>
    atmosphere
      ? cloneAtmosphere(atmosphere)
      : patchAtmosphereValues(undefined, {});

  return (
    <div
      className="absolute top-20 right-4 z-30 pointer-events-auto w-80 bg-gray-950/95 backdrop-blur-md border border-amber-500/50 rounded-xl p-3.5 shadow-2xl text-xs space-y-3 max-h-[calc(100vh-6.5rem)] overflow-y-auto"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      {/* Header */}
      <div className="space-y-1 border-b border-gray-800 pb-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 min-w-0">
            <Sun size={14} className="text-amber-300 shrink-0" />
            <span className="font-bold text-amber-200 truncate">Licht &amp; Ambiente</span>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-gray-800 text-gray-200 border border-gray-700 truncate max-w-[105px]">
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
        <div className="flex items-center gap-1 text-[10px] text-emerald-300/90">
          <Check size={11} className="shrink-0" />
          <span className="truncate">Speichert automatisch nur für „{sectionName}“</span>
        </div>
      </div>

      {/* Presets */}
      <div className="space-y-1.5">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">
          Stimmungs-Presets
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {ATMOSPHERE_PRESET_LIST.map((preset) => {
            const active = resolved.preset === preset.id;
            const hasCustom = Boolean(atmosphere?.presetOverrides?.[preset.id]);
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => selectPreset(preset.id)}
                title={preset.description}
                className={`flex items-center gap-2 px-2 py-1.5 rounded-lg border text-left transition-all ${
                  active
                    ? 'bg-amber-500/20 border-amber-400 text-amber-100 shadow-sm'
                    : 'bg-gray-900/90 border-gray-800 text-gray-300 hover:bg-gray-800 hover:border-gray-700 hover:text-white'
                }`}
              >
                <span
                  className="w-4 h-4 rounded-full shrink-0 border border-white/25 shadow-inner"
                  style={{ background: preset.swatchGradient }}
                />
                <span className="text-[11px] font-semibold truncate flex-1">{preset.label}</span>
                {hasCustom && !active && (
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0"
                    title="Eigene Anpassungen gemerkt"
                  />
                )}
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
            <span className="text-gray-200 font-medium">Helligkeit (Exposure)</span>
            <span className="font-mono text-amber-300">{Math.round(resolved.exposure * 100)}%</span>
          </div>
          <input
            type="range"
            min={0.4}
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
            <span className="text-gray-200 font-medium">Sonnen-Richtung</span>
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
            <span className="text-gray-200 font-medium">Sonnen-Höhe (Schattenlänge)</span>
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
            <span className="text-gray-200 font-medium flex items-center gap-1">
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
            <span className="text-gray-200 font-medium flex items-center gap-1">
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

        {/* Subtle Bloom Glow */}
        <label className="block space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-gray-200 font-medium flex items-center gap-1">
              <Wand2 size={11} className="text-fuchsia-300" /> Bloom (Licht-Leuchten)
            </span>
            <span className="font-mono text-fuchsia-300">{Math.round(resolved.bloomStrength * 100)}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={resolved.bloomStrength}
            onChange={(e) => patch({ bloomStrength: parseFloat(e.target.value) })}
            className="w-full accent-fuchsia-400 h-1.5 bg-gray-800 rounded-lg cursor-pointer"
          />
        </label>
      </div>

      {/* Atmospheric Particles */}
      <div className="space-y-2 border-t border-gray-800 pt-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-gray-200 font-medium flex items-center gap-1">
            <Sparkles size={11} className="text-amber-300" /> Partikel
          </span>
          <select
            value={resolved.particleStyle}
            onChange={(e) => patch({ particleStyle: e.target.value as DungeonParticleStyle })}
            className="px-2 py-1 rounded-lg bg-gray-900 border border-gray-700 text-gray-200 text-[11px] font-semibold"
          >
            {PARTICLE_STYLE_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
        {resolved.resolvedParticleStyle !== 'none' && (
          <label className="block space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-gray-300">Partikel-Dichte</span>
              <span className="font-mono text-amber-300">{Math.round(resolved.particleDensity * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={resolved.particleDensity}
              onChange={(e) => patch({ particleDensity: parseFloat(e.target.value) })}
              className="w-full accent-amber-400 h-1.5 bg-gray-800 rounded-lg cursor-pointer"
            />
          </label>
        )}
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
        <span className="text-[11px] text-gray-200 font-medium">Hintergrund</span>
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
            <span className="text-[10px] text-gray-400">Himmel-Verlauf</span>
          )}
        </div>
      </div>

      {/* Footer Actions */}
      <div className="flex items-center justify-between gap-2 border-t border-gray-800 pt-2.5">
        <button
          type="button"
          onClick={resetCurrentPreset}
          className="px-2 py-1 rounded-lg bg-gray-900 hover:bg-gray-800 text-gray-300 hover:text-white border border-gray-700 text-[11px] flex items-center gap-1 transition-colors"
          title="Aktuelles Preset auf Standardwerte zurücksetzen"
        >
          <RotateCcw size={11} /> Zurücksetzen
        </button>

        {sectionCount > 1 && (
          <button
            type="button"
            onClick={() => onApplyToAllSections(currentForCopy())}
            className="px-2 py-1 rounded-lg bg-gray-900 hover:bg-emerald-900/60 text-emerald-300 border border-emerald-700/60 text-[11px] font-medium flex items-center gap-1 transition-colors"
            title="Optional: Aktuelle Einstellung auf alle Abschnitte kopieren (sonst hat jeder Abschnitt sein eigenes Licht)"
          >
            <CopyCheck size={11} /> Auf alle ({sectionCount})
          </button>
        )}
      </div>
    </div>
  );
};
