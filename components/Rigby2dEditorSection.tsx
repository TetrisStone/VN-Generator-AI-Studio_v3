import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Loader2, MessageSquare, Sparkles, Trash, Upload } from 'lucide-react';
import { Character, CharacterEmotion } from '../types';
import { saveAsset } from '../utils/assetStore';
import {
  RIGBY_MIME,
  inspectRigbyBlob,
  invalidateRigbyCache,
  resolveRigbyEmotionAnimation,
  resolveRigbyTalkAnimation,
} from '../utils/rigbyLoader';
import { RigbyCharacterCanvas } from './ui/RigbyCharacterCanvas';

const ALL_EMOTIONS: { key: CharacterEmotion; label: string }[] = [
  { key: 'idle', label: 'Idle' },
  { key: 'happy', label: 'Happy' },
  { key: 'angry', label: 'Angry' },
  { key: 'thoughtful', label: 'Thoughtful' },
  { key: 'shy', label: 'Shy' },
  { key: 'sad', label: 'Sad' },
  { key: 'shocked', label: 'Shocked' },
  { key: 'worried', label: 'Worried' },
  { key: 'pout', label: 'Pout' },
  { key: 'lustful', label: 'Lustful' },
];

interface Rigby2dEditorSectionProps {
  character: Character;
  onChange: (updates: Partial<Character>) => void;
}

export const Rigby2dEditorSection: React.FC<Rigby2dEditorSectionProps> = ({
  character,
  onChange,
}) => {
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [availableAnims, setAvailableAnims] = useState<string[]>([]);
  const [previewEmotion, setPreviewEmotion] = useState<CharacterEmotion>('idle');
  const [previewTalking, setPreviewTalking] = useState(false);
  const [previewFraming, setPreviewFraming] = useState<'full' | 'bust'>('full');
  const [showMapping, setShowMapping] = useState(false);

  const handleFileUpload = async (file: File) => {
    setIsUploading(true);
    setUploadError(null);
    try {
      const summary = await inspectRigbyBlob(file);
      const newId = `rig2d_${crypto.randomUUID()}`;
      await saveAsset(newId, file, { kind: 'model', mime: RIGBY_MIME });
      invalidateRigbyCache(newId);
      setAvailableAnims(summary.animationNames);
      onChange({
        rig2dSrc: newId,
        rig2dEmotionMap: undefined,
        rig2dTalkAnim: undefined,
      });
    } catch (err: any) {
      console.error('Rigby2D upload error:', err);
      setUploadError(err?.message || 'Konnte .rigby-Datei nicht lesen.');
    } finally {
      setIsUploading(false);
    }
  };

  const resolvedTalkAnim = resolveRigbyTalkAnimation(availableAnims, character.rig2dTalkAnim);
  const activeTrack0 = resolveRigbyEmotionAnimation(
    previewEmotion,
    availableAnims,
    character.rig2dEmotionMap
  );

  return (
    <div className="bg-gray-800/90 p-4 rounded-xl border border-violet-700/50 space-y-3 shadow-md">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Sparkles size={22} className="text-violet-400 flex-shrink-0" />
          <div className="min-w-0">
            <div className="text-sm font-bold text-white flex items-center gap-2 flex-wrap">
              <span>Animiertes 2D-Rig (.rigby) für Visual Novel</span>
              {character.rig2dSrc && (
                <span className="text-[10px] bg-violet-950 text-violet-300 border border-violet-700/60 px-2 py-0.5 rounded font-mono font-semibold">
                  Rigby2D Aktiv
                </span>
              )}
            </div>
            <div className="text-xs text-gray-400 mt-0.5">
              {character.rig2dSrc
                ? 'Lebendiges 2D-Skelett-Modell mit Emotionen (Track 0) & universellem Lip-Sync/Talk-Overlay (Track 1)'
                : 'Optional: .rigby hochladen, um statische Porträts durch ein animiertes 2D-Modell zu ersetzen'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-shrink-0">
          <label
            className={`px-3.5 py-2 bg-violet-600 hover:bg-violet-500 text-white rounded-xl text-xs font-semibold cursor-pointer shadow-lg flex items-center gap-2 transition-colors active:scale-95 ${
              isUploading ? 'opacity-60 pointer-events-none' : ''
            }`}
          >
            {isUploading ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
            <span>{isUploading ? 'Lädt…' : character.rig2dSrc ? '.rigby ersetzen' : '.rigby hochladen'}</span>
            <input
              type="file"
              accept=".rigby,application/zip"
              className="hidden"
              disabled={isUploading}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                await handleFileUpload(file);
              }}
            />
          </label>
          {character.rig2dSrc && (
            <button
              type="button"
              onClick={() => {
                invalidateRigbyCache(character.rig2dSrc || undefined);
                setAvailableAnims([]);
                onChange({
                  rig2dSrc: null,
                  rig2dEmotionMap: undefined,
                  rig2dTalkAnim: undefined,
                });
              }}
              className="p-2 bg-red-900/40 hover:bg-red-800 text-red-300 hover:text-white rounded-xl border border-red-700/50 transition-colors"
              title="Rigby2D-Modell entfernen"
            >
              <Trash size={16} />
            </button>
          )}
        </div>
      </div>

      {uploadError && (
        <div className="text-xs text-rose-200 bg-rose-950/70 border border-rose-700/60 rounded-lg px-3 py-2">
          {uploadError}
        </div>
      )}

      {character.rig2dSrc && (
        <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-4 pt-2 border-t border-gray-700/70">
          {/* Live WebGL Preview */}
          <div className="flex flex-col gap-2">
            <div
              className="relative rounded-xl border border-gray-700/80 overflow-hidden flex items-end justify-center"
              style={{
                height: 300,
                background:
                  'radial-gradient(circle at 50% 35%, rgba(139, 92, 246, 0.16), rgba(15, 23, 42, 0.95) 75%)',
              }}
            >
              <RigbyCharacterCanvas
                src={character.rig2dSrc}
                emotion={previewEmotion}
                isTalking={previewTalking}
                emotionMap={character.rig2dEmotionMap}
                talkAnim={character.rig2dTalkAnim}
                scale={character.rig2dScale ?? 1}
                offsetY={character.rig2dOffsetY ?? 0}
                framing={previewFraming}
                className={previewFraming === 'full' ? 'h-full w-auto max-w-full' : 'w-full h-full'}
                alt={character.name}
                onLoaded={({ animationNames }) => {
                  setAvailableAnims(animationNames);
                  setUploadError(null);
                }}
                onError={(msg) => setUploadError(msg)}
              />
              <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-1 pointer-events-none">
                <span className="text-[10px] font-mono bg-black/70 text-violet-200 px-1.5 py-0.5 rounded border border-violet-700/50 truncate">
                  T0: {activeTrack0 ?? '—'}
                  {previewTalking && resolvedTalkAnim ? ` · T1: ${resolvedTalkAnim}` : ''}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPreviewFraming(previewFraming === 'full' ? 'bust' : 'full')}
                className="flex-1 px-2.5 py-1.5 rounded-lg bg-gray-900 hover:bg-gray-700 border border-gray-700 text-[11px] font-semibold text-gray-200 transition-colors"
              >
                Ansicht: {previewFraming === 'full' ? 'Ganzkörper' : 'Porträt (Dorf)'}
              </button>
              <button
                type="button"
                disabled={!resolvedTalkAnim}
                onClick={() => setPreviewTalking((t) => !t)}
                className={`flex-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors disabled:opacity-40 ${
                  previewTalking
                    ? 'bg-emerald-600 border-emerald-400 text-white shadow'
                    : 'bg-gray-900 hover:bg-gray-700 border-gray-700 text-gray-200'
                }`}
                title="Testet Track-1-Sprechen über der aktuellen Emotion"
              >
                <MessageSquare size={12} />
                <span>{previewTalking ? 'Spricht…' : 'Talk testen'}</span>
              </button>
            </div>
          </div>

          {/* Controls & Emotion Testing */}
          <div className="space-y-3 min-w-0">
            <div>
              <div className="text-[10px] font-bold uppercase text-gray-400 mb-1.5">
                Emotion live testen ({availableAnims.length} Animationen erkannt)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {ALL_EMOTIONS.map(({ key, label }) => {
                  const active = previewEmotion === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setPreviewEmotion(key)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                        active
                          ? 'bg-violet-600 border-violet-400 text-white shadow'
                          : 'bg-gray-900/90 hover:bg-gray-700 border-gray-700 text-gray-300'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Scale & Y-Offset */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="bg-gray-900/70 border border-gray-700/60 rounded-lg p-2.5">
                <div className="flex items-center justify-between text-[10px] font-bold uppercase text-gray-400 mb-1">
                  <span>Größe (Scale)</span>
                  <span className="font-mono text-gray-200">{(character.rig2dScale ?? 1).toFixed(2)}×</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={1.8}
                  step={0.05}
                  value={character.rig2dScale ?? 1}
                  onChange={(e) => onChange({ rig2dScale: parseFloat(e.target.value) })}
                  className="w-full accent-violet-500"
                />
              </div>
              <div className="bg-gray-900/70 border border-gray-700/60 rounded-lg p-2.5">
                <div className="flex items-center justify-between text-[10px] font-bold uppercase text-gray-400 mb-1">
                  <span>Vertikal-Versatz (Y)</span>
                  <span className="font-mono text-gray-200">{(character.rig2dOffsetY ?? 0).toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={-0.35}
                  max={0.35}
                  step={0.02}
                  value={character.rig2dOffsetY ?? 0}
                  onChange={(e) => onChange({ rig2dOffsetY: parseFloat(e.target.value) })}
                  className="w-full accent-violet-500"
                />
              </div>
            </div>

            {/* Collapsible Emotion -> Animation Mapping */}
            <div className="bg-gray-900/60 border border-gray-700/70 rounded-lg overflow-hidden">
              <button
                type="button"
                onClick={() => setShowMapping((v) => !v)}
                className="w-full px-3 py-2 flex items-center justify-between text-xs font-semibold text-gray-300 hover:bg-gray-800/70 transition-colors"
              >
                <span>Animations-Zuordnung anpassen (Auto-Mapping aktiv)</span>
                {showMapping ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </button>

              {showMapping && (
                <div className="p-3 border-t border-gray-700/60 space-y-2">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {ALL_EMOTIONS.map(({ key, label }) => {
                      const autoAnim = resolveRigbyEmotionAnimation(key, availableAnims);
                      const customValue = character.rig2dEmotionMap?.[key] ?? '';
                      return (
                        <div key={key} className="flex items-center justify-between gap-2 text-xs">
                          <span className="text-gray-300 font-medium w-24 shrink-0">{label}</span>
                          <select
                            value={customValue}
                            onChange={(e) => {
                              const nextMap = { ...(character.rig2dEmotionMap || {}) };
                              if (!e.target.value) delete nextMap[key];
                              else nextMap[key] = e.target.value;
                              onChange({
                                rig2dEmotionMap: Object.keys(nextMap).length > 0 ? nextMap : undefined,
                              });
                            }}
                            className="flex-1 bg-gray-950 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 font-mono min-w-0"
                          >
                            <option value="">Auto ({autoAnim ?? '—'})</option>
                            {availableAnims.map((anim) => (
                              <option key={anim} value={anim}>
                                {anim}
                              </option>
                            ))}
                          </select>
                        </div>
                      );
                    })}

                    <div className="flex items-center justify-between gap-2 text-xs sm:col-span-2 pt-1 border-t border-gray-800">
                      <span className="text-emerald-300 font-semibold w-24 shrink-0">Talk (Track 1)</span>
                      <select
                        value={character.rig2dTalkAnim ?? ''}
                        onChange={(e) =>
                          onChange({ rig2dTalkAnim: e.target.value || undefined })
                        }
                        className="flex-1 bg-gray-950 border border-gray-700 rounded px-2 py-1 text-xs text-gray-200 font-mono"
                      >
                        <option value="">
                          Auto ({resolveRigbyTalkAnimation(availableAnims) ?? 'keine'})
                        </option>
                        {availableAnims.map((anim) => (
                          <option key={anim} value={anim}>
                            {anim}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
