import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Chapter, Character, Scene } from '../types';
import {
  buildSceneFromDraft,
  DuplicateIdStrategy,
  parseSceneImportJson,
  SceneDraftOverrides,
} from '../utils/sceneImport';
import { Button } from './ui/Button';
import { OrnateFrame } from './ui/Ornate';
import {
  AlertTriangle,
  Check,
  FileJson,
  Info,
  Lock,
  Unlock,
  Upload,
  Users,
  X,
} from 'lucide-react';

const CREATE_CHAPTER_SENTINEL = '__create_chapter__';

interface SceneJsonImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingScenes: Scene[];
  characters: Character[];
  chapters: Chapter[];
  onImport: (importedScenes: Scene[], newChapters: Chapter[]) => void;
}

export const SceneJsonImportModal: React.FC<SceneJsonImportModalProps> = ({
  isOpen,
  onClose,
  existingScenes,
  characters,
  chapters,
  onImport,
}) => {
  const [rawJson, setRawJson] = useState('');
  const [overridesByDraft, setOverridesByDraft] = useState<Record<number, SceneDraftOverrides>>({});
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const parseResult = useMemo(() => {
    if (!rawJson.trim()) return { drafts: [], errors: [] };
    return parseSceneImportJson(rawJson, {
      existingScenes,
      characters,
      chapters,
    });
  }, [rawJson, existingScenes, characters, chapters]);

  if (!isOpen) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRawJson(reader.result);
        setOverridesByDraft({});
      }
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const updateDraftOverride = (draftIndex: number, patch: Partial<SceneDraftOverrides>) => {
    setOverridesByDraft(prev => ({
      ...prev,
      [draftIndex]: {
        ...prev[draftIndex],
        ...patch,
      },
    }));
  };

  const updateCharacterOverride = (draftIndex: number, mappingIndex: number, characterId: string) => {
    setOverridesByDraft(prev => {
      const current = prev[draftIndex] || {};
      return {
        ...prev,
        [draftIndex]: {
          ...current,
          characterOverrides: {
            ...(current.characterOverrides || {}),
            [mappingIndex]: characterId,
          },
        },
      };
    });
  };

  const handleConfirmImport = () => {
    if (parseResult.drafts.length === 0) return;

    const newChaptersMap = new Map<string, Chapter>();
    const existingChapterIds = new Set(chapters.map(c => c.id));
    let nextChapterOrder = chapters.reduce((max, c) => Math.max(max, c.order ?? 0), 0) + 1;

    const builtScenes = parseResult.drafts.map(draft => {
      const ov = overridesByDraft[draft.index] || {};
      let resolvedChapterId = ov.chapterId;

      if (resolvedChapterId === undefined) {
        if (draft.chapterMatchSource === 'missing' && draft.rawChapterId) {
          resolvedChapterId = CREATE_CHAPTER_SENTINEL;
        } else {
          resolvedChapterId = draft.matchedChapterId ?? chapters[0]?.id ?? '';
        }
      }

      if (resolvedChapterId === CREATE_CHAPTER_SENTINEL && draft.rawChapterId) {
        const chapId = draft.rawChapterId;
        if (!existingChapterIds.has(chapId) && !newChaptersMap.has(chapId)) {
          newChaptersMap.set(chapId, {
            id: chapId,
            name: chapId,
            description: '',
            order: nextChapterOrder++,
          });
        }
        resolvedChapterId = chapId;
      }

      return buildSceneFromDraft(draft, {
        ...ov,
        chapterId: resolvedChapterId,
      });
    });

    onImport(builtScenes, Array.from(newChaptersMap.values()));
    setRawJson('');
    setOverridesByDraft({});
    onClose();
  };

  const handleClose = () => {
    setRawJson('');
    setOverridesByDraft({});
    onClose();
  };

  return (
    <div
      className="vn-theme fixed inset-0 z-[400] flex items-center justify-center bg-black/75 p-4"
      onMouseDown={handleClose}
    >
      <OrnateFrame
        className="w-full max-w-3xl max-h-[90vh] bg-gray-900 p-5 md:p-6 flex flex-col gap-4 overflow-hidden"
        onMouseDown={(e: React.MouseEvent) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="flex items-center justify-between border-b border-gray-800 pb-3">
          <div className="flex items-center gap-2 text-emerald-300">
            <FileJson size={20} />
            <h3 className="text-lg font-bold uppercase tracking-wide">Szene(n) aus JSON importieren</h3>
          </div>
          <button
            onClick={handleClose}
            className="text-gray-400 hover:text-white p-1 rounded hover:bg-gray-800 transition-colors"
            title="Schließen"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto space-y-4 pr-1 custom-scrollbar">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-gray-950/60 border border-gray-800 rounded-lg p-3 text-xs text-gray-300">
            <span>
              Füge ein einzelnes Szenen-JSON oder ein Array aus Szenen ein. Felder wie{' '}
              <code className="text-emerald-300">characterInstructions</code>,{' '}
              <code className="text-emerald-300">characters</code>,{' '}
              <code className="text-emerald-300">unlocksScenes</code> und{' '}
              <code className="text-emerald-300">locksScenes</code> werden automatisch zugeordnet.
            </span>
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={handleFileChange}
              />
              <Button
                variant="secondary"
                className="py-1.5 px-3 text-xs whitespace-nowrap"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={13} /> .json Datei laden
              </Button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-400 uppercase mb-1.5">
              JSON-Code
            </label>
            <textarea
              className="w-full h-44 bg-gray-950 border border-gray-700 focus:border-emerald-500 rounded-lg p-3 text-xs font-mono text-gray-100 outline-none resize-y"
              placeholder={'{\n  "id": "s_example_01",\n  "name": "Beispielszene",\n  "chapterId": "ch_01",\n  "unlocksScenes": ["s_example_02"],\n  "locksScenes": [],\n  "description": "...",\n  "goal": "...",\n  "characterInstructions": [\n    { "characterId": "...", "name": "Chronist", "roleInScene": "..." }\n  ]\n}'}
              value={rawJson}
              onChange={e => {
                setRawJson(e.target.value);
                setOverridesByDraft({});
              }}
            />
          </div>

          {parseResult.errors.length > 0 && (
            <div className="bg-red-950/50 border border-red-800 rounded-lg p-3 space-y-1 text-xs text-red-200">
              {parseResult.errors.map((err, i) => (
                <div key={i} className="flex items-start gap-2">
                  <AlertTriangle size={14} className="text-red-400 flex-shrink-0 mt-0.5" />
                  <span>{err}</span>
                </div>
              ))}
            </div>
          )}

          {parseResult.drafts.length > 0 && (
            <div className="space-y-4">
              <div className="text-xs font-bold text-emerald-400 uppercase tracking-wide">
                Vorschau ({parseResult.drafts.length} {parseResult.drafts.length === 1 ? 'Szene' : 'Szenen'} erkannt)
              </div>

              {parseResult.drafts.map(draft => {
                const ov = overridesByDraft[draft.index] || {};
                const selectedChapterValue =
                  ov.chapterId !== undefined
                    ? ov.chapterId
                    : draft.chapterMatchSource === 'missing' && draft.rawChapterId
                    ? CREATE_CHAPTER_SENTINEL
                    : draft.matchedChapterId ?? chapters[0]?.id ?? '';
                const duplicateStrategy: DuplicateIdStrategy = ov.duplicateStrategy ?? 'overwrite';

                return (
                  <div
                    key={`${draft.index}-${draft.id}`}
                    className="bg-gray-800/70 border border-gray-700 rounded-xl p-4 space-y-3 text-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-bold text-white">{draft.name}</div>
                        <div className="text-[11px] font-mono text-gray-400 mt-0.5">
                          ID: {draft.id}
                        </div>
                      </div>
                      {draft.existingSceneIdMatch ? (
                        <div className="flex items-center gap-2 bg-amber-950/60 border border-amber-700/80 rounded-lg px-2.5 py-1.5 text-amber-200">
                          <AlertTriangle size={13} className="text-amber-400" />
                          <span>ID existiert ({draft.existingSceneName}):</span>
                          <select
                            className="bg-gray-900 border border-amber-700 rounded px-1.5 py-0.5 text-[11px] text-white"
                            value={duplicateStrategy}
                            onChange={e =>
                              updateDraftOverride(draft.index, {
                                duplicateStrategy: e.target.value as DuplicateIdStrategy,
                              })
                            }
                          >
                            <option value="overwrite">Überschreiben</option>
                            <option value="new_id">Neue ID erzeugen</option>
                          </select>
                        </div>
                      ) : (
                        <span className="px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-800 text-[11px]">
                          Neue Szene
                        </span>
                      )}
                    </div>

                    {/* Chapter assignment */}
                    <div className="flex flex-wrap items-center gap-2 bg-gray-900/70 p-2.5 rounded-lg border border-gray-700/80">
                      <span className="font-bold text-gray-400 uppercase text-[10px]">Kapitel:</span>
                      <select
                        className="bg-gray-800 border border-gray-700 rounded px-2 py-1 text-xs text-white flex-1 min-w-[180px]"
                        value={selectedChapterValue}
                        onChange={e => updateDraftOverride(draft.index, { chapterId: e.target.value })}
                      >
                        <option value="">-- Kein Kapitel --</option>
                        {draft.chapterMatchSource === 'missing' && draft.rawChapterId && (
                          <option value={CREATE_CHAPTER_SENTINEL}>
                            + Neues Kapitel anlegen ({draft.rawChapterId})
                          </option>
                        )}
                        {chapters.map(c => (
                          <option key={c.id} value={c.id}>
                            {c.name || c.id}
                          </option>
                        ))}
                      </select>
                      {draft.chapterMatchSource === 'missing' && draft.rawChapterId && (
                        <span className="text-[11px] text-amber-300 flex items-center gap-1">
                          <Info size={12} /> Kapitel „{draft.rawChapterId}“ nicht im Projekt gefunden
                        </span>
                      )}
                    </div>

                    {/* Character mapping */}
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1.5 font-bold text-gray-300 uppercase text-[10px]">
                        <Users size={12} className="text-emerald-400" />
                        Charakter-Zuordnung ({draft.characterMappings.length})
                      </div>
                      {draft.characterMappings.length === 0 ? (
                        <div className="text-gray-500 italic">Keine Charaktere im JSON angegeben.</div>
                      ) : (
                        <div className="space-y-1.5">
                          {draft.characterMappings.map(cm => {
                            const overrideVal = ov.characterOverrides?.[cm.index];
                            const effectiveId =
                              overrideVal !== undefined ? overrideVal : cm.matchedCharacterId ?? '';
                            const isMatched = Boolean(effectiveId);

                            return (
                              <div
                                key={cm.index}
                                className={`flex flex-wrap items-center gap-2 p-2 rounded-lg border ${
                                  isMatched
                                    ? 'bg-emerald-950/25 border-emerald-800/70'
                                    : 'bg-amber-950/30 border-amber-700/70'
                                }`}
                              >
                                <div className="min-w-[140px] flex-1">
                                  <div className="font-semibold text-white flex items-center gap-1.5">
                                    {isMatched ? (
                                      <Check size={12} className="text-emerald-400 flex-shrink-0" />
                                    ) : (
                                      <AlertTriangle size={12} className="text-amber-400 flex-shrink-0" />
                                    )}
                                    <span>{cm.rawName || cm.rawCharacterId || `Eintrag #${cm.index + 1}`}</span>
                                    {cm.rawCharacterId && cm.rawName && (
                                      <span className="text-[10px] font-mono text-gray-400 truncate max-w-[130px]">
                                        ({cm.rawCharacterId})
                                      </span>
                                    )}
                                  </div>
                                  {cm.roleInScene && (
                                    <div className="text-[11px] text-gray-400 line-clamp-1 mt-0.5">
                                      {cm.roleInScene}
                                    </div>
                                  )}
                                </div>

                                <div className="flex items-center gap-1.5">
                                  {overrideVal === undefined && cm.matchSource !== 'unmatched' && (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-900/60 text-emerald-300 border border-emerald-700/60">
                                      {cm.matchSource === 'id' ? 'ID-Match' : 'Namens-Match'}
                                    </span>
                                  )}
                                  <select
                                    className="bg-gray-900 border border-gray-700 rounded px-2 py-1 text-xs text-white max-w-[200px]"
                                    value={effectiveId}
                                    onChange={e =>
                                      updateCharacterOverride(draft.index, cm.index, e.target.value)
                                    }
                                  >
                                    <option value="">-- Überspringen --</option>
                                    {characters.map(c => (
                                      <option key={c.id} value={c.id}>
                                        {c.name}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Effects summary */}
                    {draft.effects.length > 0 && (
                      <div className="bg-gray-900/70 p-2.5 rounded-lg border border-gray-700/80 space-y-1.5">
                        <div className="font-bold text-gray-400 uppercase text-[10px]">
                          Effekte nach Abschluss ({draft.effects.length})
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {draft.effects.map(eff => {
                            const isUnresolved =
                              eff.type === 'scene' && draft.unresolvedEffectTargets.includes(eff.targetId);
                            const targetScene =
                              eff.type === 'scene'
                                ? existingScenes.find(s => s.id === eff.targetId)
                                : undefined;
                            const targetChar =
                              eff.type === 'companion'
                                ? characters.find(c => c.id === eff.targetId)
                                : undefined;
                            const isPositive =
                              eff.action === 'unlock' ||
                              eff.action === 'join' ||
                              eff.action === 'available';
                            const label =
                              eff.type === 'companion'
                                ? `${targetChar ? targetChar.name : eff.targetId} (${eff.action})`
                                : targetScene
                                ? targetScene.name
                                : eff.targetId;
                            return (
                              <span
                                key={`${eff.type}:${eff.targetId}`}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] ${
                                  eff.type === 'companion'
                                    ? 'bg-sky-950/60 border-sky-800 text-sky-300'
                                    : isPositive
                                    ? 'bg-emerald-950/60 border-emerald-800 text-emerald-300'
                                    : 'bg-red-950/60 border-red-800 text-red-300'
                                }`}
                                title={
                                  isUnresolved
                                    ? 'Ziel-Szene existiert noch nicht – Verknüpfung wird gespeichert und greift automatisch, sobald die Szene mit dieser ID angelegt wird.'
                                    : eff.reason
                                }
                              >
                                {eff.type === 'companion' ? (
                                  <Users size={10} />
                                ) : isPositive ? (
                                  <Unlock size={10} />
                                ) : (
                                  <Lock size={10} />
                                )}
                                {label}
                                {isUnresolved && <span className="text-amber-300">(noch nicht vorhanden)</span>}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-gray-800 pt-3">
          <Button variant="secondary" className="py-1.5 px-4 text-xs" onClick={handleClose}>
            Abbrechen
          </Button>
          <Button
            variant="primary"
            className="py-1.5 px-4 text-xs"
            disabled={parseResult.drafts.length === 0 || parseResult.errors.length > 0}
            onClick={handleConfirmImport}
          >
            <Upload size={14} />{' '}
            {parseResult.drafts.length > 1
              ? `${parseResult.drafts.length} Szenen importieren`
              : 'Szene importieren'}
          </Button>
        </div>
      </OrnateFrame>
    </div>
  );
};
