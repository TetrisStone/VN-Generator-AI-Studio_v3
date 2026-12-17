import React, { useMemo, useRef, useState } from 'react';
import {
  Box, Copy, Eye, Film, Plus, Shield, Skull, Sparkles, Swords, Trash2, Upload, Zap,
} from 'lucide-react';
import type { AssetItem, AttackRange, BattleStats, EnemyArchetype, EnemyTemplate } from '../types';
import { ENEMY_ARCHETYPES, buildEnemyStatsForTier, getEnemyArchetypeDef } from '../battle/classes';
import { SPARK_DRAIN } from '../battle/config';
import { saveAsset } from '../utils/assetStore';
import { optimizeGlbBlob } from '../utils/optimizeGlb';
import { Model3dAnimationModal } from './battle/CharacterModel3dAnimations';
import { BattleVideoEditorSection } from './battle/BattleVideoEditorSection';
import { AbilityBuilder } from './AbilityBuilder';

interface EnemyEditorProps {
  enemies: EnemyTemplate[];
  assets?: AssetItem[];
  onUpdateEnemies: (next: EnemyTemplate[]) => void;
}

const ARCHETYPE_BADGE: Record<EnemyArchetype, string> = {
  scout: 'bg-amber-950/80 border-amber-500/60 text-amber-200',
  brawler: 'bg-rose-950/80 border-rose-500/60 text-rose-200',
  guard: 'bg-sky-950/80 border-sky-500/60 text-sky-200',
  ranged: 'bg-purple-950/80 border-purple-500/60 text-purple-200',
  elite: 'bg-orange-950/80 border-orange-500/60 text-orange-200',
  boss: 'bg-red-950/90 border-red-400/80 text-red-100',
};

export const EnemyEditor: React.FC<EnemyEditorProps> = ({ enemies, assets = [], onUpdateEnemies }) => {
  const [selectedId, setSelectedId] = useState<string | null>(() => enemies[0]?.id ?? null);
  const [animModalOpen, setAnimModalOpen] = useState(false);
  const [uploadingGlb, setUploadingGlb] = useState(false);
  const glbInputRef = useRef<HTMLInputElement>(null);

  const selected = useMemo(
    () => enemies.find(e => e.id === selectedId) ?? enemies[0] ?? null,
    [enemies, selectedId]
  );

  const updateSelected = (patch: Partial<EnemyTemplate>) => {
    if (!selected) return;
    onUpdateEnemies(
      enemies.map(e => (e.id === selected.id ? { ...e, ...patch, updatedAt: Date.now() } : e))
    );
  };

  const updateStats = (patch: Partial<BattleStats>) => {
    if (!selected) return;
    updateSelected({
      battleStats: { ...selected.battleStats, ...patch },
    });
  };

  const handleCreate = (archetype: EnemyArchetype = 'brawler', tier = 1) => {
    const def = getEnemyArchetypeDef(archetype) ?? ENEMY_ARCHETYPES[1];
    const id = `enemy_${crypto.randomUUID().slice(0, 8)}`;
    const created: EnemyTemplate = {
      id,
      name: `${def.label} (St. ${tier})`,
      description: def.description,
      archetype,
      tier,
      battleStats: buildEnemyStatsForTier(archetype, tier),
      model3dSrc: null,
      model3dScale: 1,
      model3dOffsetY: 0,
      model3dRotationY: 0,
      updatedAt: Date.now(),
    };
    onUpdateEnemies([...enemies, created]);
    setSelectedId(id);
  };

  const handleDuplicate = () => {
    if (!selected) return;
    const id = `enemy_${crypto.randomUUID().slice(0, 8)}`;
    const copy: EnemyTemplate = {
      ...structuredClone(selected),
      id,
      name: `${selected.name} (Kopie)`,
      updatedAt: Date.now(),
    };
    onUpdateEnemies([...enemies, copy]);
    setSelectedId(id);
  };

  const handleDelete = (id: string) => {
    const next = enemies.filter(e => e.id !== id);
    onUpdateEnemies(next);
    if (selectedId === id) {
      setSelectedId(next[0]?.id ?? null);
    }
  };

  const handleGlbUpload = async (file: File) => {
    if (!selected) return;
    setUploadingGlb(true);
    try {
      let blob: Blob = file;
      try {
        const res = await optimizeGlbBlob(file, {
          role: 'character',
          maxTextureSize: 1024,
          fileName: file.name,
        });
        if (res?.blob && res.blob.size > 0) blob = res.blob;
      } catch {
        // Fallback to raw file if optimization fails
      }
      const assetId = `enemy_glb_${crypto.randomUUID()}`;
      await saveAsset(assetId, blob, { kind: 'model', mime: 'model/gltf-binary' });
      updateSelected({ model3dSrc: assetId });
    } catch (err) {
      console.error('Failed to upload enemy GLB:', err);
      alert('GLB-Upload fehlgeschlagen.');
    } finally {
      setUploadingGlb(false);
    }
  };

  const statNumber = (
    key: keyof BattleStats,
    label: string,
    hint: string,
    opts?: { step?: number; min?: number; max?: number; isPercent?: boolean }
  ) => {
    if (!selected) return null;
    const rawVal = (selected.battleStats as any)[key];
    const displayVal = opts?.isPercent
      ? Math.round(((typeof rawVal === 'number' ? rawVal : 0) * 100))
      : (rawVal ?? '');

    return (
      <div>
        <label className="text-[10px] font-bold uppercase text-gray-500 block mb-1" title={hint}>
          {label}
        </label>
        <input
          type="number"
          step={opts?.step ?? 1}
          min={opts?.min}
          max={opts?.max}
          value={displayVal}
          onChange={e => {
            const parsed = parseFloat(e.target.value);
            if (!Number.isFinite(parsed)) return;
            const value = opts?.isPercent ? Math.max(0, Math.min(1, parsed / 100)) : parsed;
            updateStats({ [key]: value } as Partial<BattleStats>);
          }}
          className="w-full bg-gray-950 border border-gray-700 rounded-lg px-2 py-1.5 text-sm text-center font-mono text-white focus:border-rose-500 outline-none"
        />
      </div>
    );
  };

  return (
    <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left: Bestiary List */}
      <div className="lg:col-span-4 bg-gray-900/90 border border-gray-800 rounded-2xl p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-rose-300 flex items-center gap-2">
              <Skull size={18} /> Gegner-Bestiarium ({enemies.length})
            </h3>
            <p className="text-[11px] text-gray-400">
              Gegnertypen getrennt von Story-Charakteren verwalten &amp; im Dungeon platzieren.
            </p>
          </div>
          <button
            type="button"
            onClick={() => handleCreate('brawler', 1)}
            className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer shadow"
          >
            <Plus size={14} /> Neu
          </button>
        </div>

        {/* Quick Archetype Spawn Bar */}
        <div className="flex flex-wrap gap-1 pt-1 border-t border-gray-800">
          {ENEMY_ARCHETYPES.map(a => (
            <button
              key={a.id}
              type="button"
              onClick={() => handleCreate(a.id, 1)}
              className="text-[10px] px-2 py-0.5 rounded bg-gray-800 hover:bg-gray-700 border border-gray-700 text-gray-300 cursor-pointer"
              title={`Neuen ${a.label} anlegen: ${a.description}`}
            >
              + {a.label}
            </button>
          ))}
        </div>

        {enemies.length === 0 ? (
          <div className="text-xs text-gray-500 bg-gray-950/70 border border-dashed border-gray-800 rounded-xl p-6 text-center space-y-2">
            <Skull size={28} className="mx-auto text-gray-600" />
            <div>Noch keine Gegnertypen angelegt.</div>
            <p className="text-[11px]">
              Klicke oben auf einen Archetyp (z. B. <b>+ Späher</b>, <b>+ Schläger</b> oder <b>+ Boss</b>), um Gegner für deine Dungeons zu erstellen.
            </p>
          </div>
        ) : (
          <div className="space-y-1.5 max-h-[65vh] overflow-y-auto pr-1">
            {enemies.map(e => {
              const isSel = selected?.id === e.id;
              const arch = getEnemyArchetypeDef(e.archetype);
              return (
                <button
                  key={e.id}
                  type="button"
                  onClick={() => setSelectedId(e.id)}
                  className={`w-full text-left p-2.5 rounded-xl border transition-all cursor-pointer ${
                    isSel
                      ? 'bg-rose-950/60 border-rose-500/80 shadow'
                      : 'bg-gray-950/70 border-gray-800 hover:border-gray-600'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-xs text-white truncate">{e.name}</span>
                    <span className={`text-[9px] px-1.5 py-0.5 rounded border font-semibold ${ARCHETYPE_BADGE[e.archetype]}`}>
                      {arch?.label ?? e.archetype} · St.{e.tier}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 mt-1 text-[10px] text-gray-400 font-mono">
                    <span>LP {e.battleStats.maxHp}</span>
                    <span>ATK {e.battleStats.atk}</span>
                    <span className="text-amber-300 flex items-center gap-0.5">
                      <Eye size={10} /> INI {e.battleStats.ini}
                    </span>
                    <span className="text-orange-300">K {e.battleStats.maxKraft ?? 100}</span>
                    {e.model3dSrc && <span className="text-emerald-400 ml-auto">3D ✓</span>}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Right: Selected Enemy Editor */}
      <div className="lg:col-span-8">
        {!selected ? (
          <div className="bg-gray-900/70 border border-gray-800 rounded-2xl p-10 text-center text-gray-500 text-sm">
            Wähle links einen Gegnertyp aus oder erstelle einen neuen.
          </div>
        ) : (
          <div className="bg-gray-900/90 border border-gray-800 rounded-2xl p-5 space-y-5">
            {/* Header row */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-800 pb-4">
              <div className="flex-1 min-w-[220px]">
                <label className="text-[10px] font-bold uppercase text-gray-500 block mb-1">Gegner-Name</label>
                <input
                  type="text"
                  value={selected.name}
                  onChange={e => updateSelected({ name: e.target.value })}
                  className="w-full bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-base font-bold text-white focus:border-rose-500 outline-none"
                />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDuplicate}
                  className="px-3 py-2 rounded-lg bg-gray-800 hover:bg-gray-700 border border-gray-700 text-gray-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Copy size={13} /> Duplizieren
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(selected.id)}
                  className="px-3 py-2 rounded-lg bg-rose-950/70 hover:bg-rose-900 border border-rose-700/60 text-rose-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 size={13} /> Löschen
                </button>
              </div>
            </div>

            {/* Archetype & Tier Scaling */}
            <div className="bg-gray-950/70 border border-gray-800 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase text-amber-300 flex items-center gap-1.5">
                  <Sparkles size={14} /> Archetyp &amp; Gefahrstufe (1–5)
                </span>
                <button
                  type="button"
                  onClick={() => updateSelected({ battleStats: buildEnemyStatsForTier(selected.archetype, selected.tier) })}
                  className="px-2.5 py-1 rounded bg-amber-950/80 hover:bg-amber-900 border border-amber-500/60 text-amber-200 text-[11px] font-semibold cursor-pointer"
                >
                  Stufen-Werte neu berechnen
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {ENEMY_ARCHETYPES.map(a => {
                  const active = selected.archetype === a.id;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() =>
                        updateSelected({
                          archetype: a.id,
                          battleStats: buildEnemyStatsForTier(a.id, selected.tier),
                        })
                      }
                      className={`text-left p-2 rounded-lg border text-xs transition-all cursor-pointer ${
                        active
                          ? 'bg-rose-950/80 border-rose-500 text-white shadow'
                          : 'bg-gray-900/70 border-gray-800 text-gray-300 hover:border-gray-600'
                      }`}
                    >
                      <div className="font-bold">{a.label}</div>
                      <div className="text-[10px] text-gray-400 mt-0.5 line-clamp-2">{a.description}</div>
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <span className="text-xs text-gray-400">Gefahrstufe:</span>
                {[1, 2, 3, 4, 5].map(t => (
                  <button
                    key={t}
                    type="button"
                    onClick={() =>
                      updateSelected({
                        tier: t,
                        battleStats: buildEnemyStatsForTier(selected.archetype, t),
                      })
                    }
                    className={`w-8 h-8 rounded-lg border text-xs font-bold cursor-pointer ${
                      selected.tier === t
                        ? 'bg-rose-600 border-rose-400 text-white'
                        : 'bg-gray-900 border-gray-700 text-gray-300 hover:border-gray-500'
                    }`}
                  >
                    {t}
                  </button>
                ))}
                <span className="text-[11px] text-gray-500 ml-auto">
                  Hinweis: Standard-Gegner INI 3–4, Späher INI 5–6 (höher als Tank INI 2!)
                </span>
              </div>
            </div>

            {/* Combat Stats */}
            <div className="bg-gray-950/70 border border-gray-800 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase text-rose-300 flex items-center gap-1.5">
                  <Swords size={14} /> Kampfwerte &amp; Kraft-Budget
                </span>
                <div className="flex items-center gap-1 text-xs">
                  {(['melee', 'ranged'] as AttackRange[]).map(rng => (
                    <button
                      key={rng}
                      type="button"
                      onClick={() => updateStats({ attackRange: rng })}
                      className={`px-2.5 py-1 rounded border text-[11px] font-semibold cursor-pointer ${
                        (selected.battleStats.attackRange ?? 'melee') === rng
                          ? 'bg-emerald-950/80 border-emerald-500 text-emerald-200'
                          : 'bg-gray-900 border-gray-700 text-gray-400 hover:text-gray-200'
                      }`}
                    >
                      {rng === 'melee' ? 'Nahkampf (Distanzabzug)' : 'Fernkampf (kein Abzug)'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
                {statNumber('maxHp', 'Max LP', 'Lebenspunkte', { min: 1 })}
                {statNumber('atk', 'ATK', 'Angriffswert', { min: 0 })}
                {statNumber('def', 'DEF', 'Verteidigung', { min: 0 })}
                {statNumber('ini', 'INI (Sicht)', 'Sichtweite in Dungeon-Kacheln', { min: 0 })}
                {statNumber('maxKraft', 'Max Kraft', 'Bei 0 Kraft -> Dizzy', { min: 0 })}
                {statNumber('kraftResist', 'Kraft-Res %', 'Reduziert Sparks Kraftentzug (0–100 %)', { min: 0, max: 100, isPercent: true })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                {statNumber('critChance', 'Crit %', 'Kritische Trefferchance (×1,5 Schaden)', { min: 0, max: 100, isPercent: true })}
              </div>

              <AbilityBuilder
                customAbility={selected.battleStats.customAbility}
                legacyAbilityId={selected.battleStats.abilityId}
                isEnemy
                onChange={next => updateStats({ customAbility: next, abilityId: undefined })}
              />

              {/* Spark Drain Attempt Estimator */}
              {(() => {
                const maxK = selected.battleStats.maxKraft ?? 100;
                const res = Math.max(0, Math.min(1, selected.battleStats.kraftResist ?? 0));
                const perTurn = Math.max(0, Math.round(SPARK_DRAIN * (1 - res)));
                const turnsToBreak = maxK > 0 && perTurn > 0 ? Math.ceil(maxK / perTurn) : 0;
                return maxK > 0 ? (
                  <div className="text-[11px] text-amber-200/90 bg-amber-950/30 border border-amber-800/50 rounded-lg px-3 py-2 flex items-center gap-2">
                    <Zap size={13} className="text-amber-400 flex-shrink-0" />
                    <span>
                      {perTurn > 0 ? (
                        <>
                          <b>Balance-Check:</b> Spark entzieht diesem Gegner <b>{perTurn} Kraft/Zug</b> → Kraftbruch nach ca. <b>{turnsToBreak} Spark-Zügen</b>.
                        </>
                      ) : (
                        <>
                          <b>Balance-Check:</b> Spark entzieht diesem Gegner <b>0 Kraft/Zug</b> → <b>immun gegen Kraftbruch</b>.
                        </>
                      )}
                    </span>
                  </div>
                ) : null;
              })()}
            </div>

            {/* 3D Model & Animations */}
            <div className="bg-gray-950/70 border border-gray-800 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase text-cyan-300 flex items-center gap-1.5">
                  <Box size={14} /> 3D-Modell (GLB) &amp; Kampf-Animationen
                </span>
                <div className="flex items-center gap-2">
                  <input
                    ref={glbInputRef}
                    type="file"
                    accept=".glb,.gltf"
                    className="hidden"
                    onChange={e => {
                      const f = e.target.files?.[0];
                      if (f) void handleGlbUpload(f);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    disabled={uploadingGlb}
                    onClick={() => glbInputRef.current?.click()}
                    className="px-3 py-1.5 rounded-lg bg-cyan-700 hover:bg-cyan-600 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload size={13} /> {uploadingGlb ? 'Lädt…' : selected.model3dSrc ? 'GLB ersetzen' : 'GLB hochladen'}
                  </button>
                  {selected.model3dSrc && (
                    <>
                      <button
                        type="button"
                        onClick={() => setAnimModalOpen(true)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Film size={13} /> Animationen zuordnen
                      </button>
                      <button
                        type="button"
                        onClick={() => updateSelected({ model3dSrc: null })}
                        className="px-2.5 py-1.5 rounded-lg bg-gray-800 hover:bg-rose-900/70 border border-gray-700 text-gray-300 text-xs cursor-pointer"
                        title="3D-Modell entfernen"
                      >
                        <Trash2 size={13} />
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="bg-gray-900/60 border border-gray-800 rounded-lg p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase text-gray-400">
                    3D-Größe &amp; Ausrichtung im Dungeon
                  </span>
                  <span className="text-[11px] font-mono text-orange-300">
                    {(selected.model3dScale ?? 1).toFixed(2)}×
                    {((selected.model3dScale ?? 1) !== 1 || (selected.model3dOffsetY ?? 0) !== 0 || (selected.model3dRotationY ?? 0) !== 0) && (
                      <button
                        type="button"
                        onClick={() => updateSelected({ model3dScale: 1, model3dOffsetY: 0, model3dRotationY: 0 })}
                        className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-gray-800 hover:bg-gray-700 text-gray-300 border border-gray-700 cursor-pointer"
                      >
                        Reset
                      </button>
                    )}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
                  <div>
                    <label className="text-[10px] font-bold uppercase text-gray-500 block mb-1">
                      Skalierung (1.0 = ~1,85 m)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="range"
                        min={0.2}
                        max={3}
                        step={0.05}
                        value={Math.max(0.2, Math.min(3, selected.model3dScale ?? 1))}
                        onChange={e => {
                          const v = parseFloat(e.target.value);
                          updateSelected({ model3dScale: Number.isFinite(v) && v > 0 ? v : 1 });
                        }}
                        className="w-full accent-orange-500 cursor-pointer"
                      />
                      <input
                        type="number"
                        step={0.05}
                        min={0.1}
                        max={5}
                        value={selected.model3dScale ?? 1}
                        onChange={e => {
                          const v = parseFloat(e.target.value);
                          updateSelected({ model3dScale: Number.isFinite(v) && v > 0 ? v : 1 });
                        }}
                        className="w-16 bg-gray-900 border border-gray-700 rounded-lg px-2 py-1 text-xs text-center font-mono text-white"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-[10px] font-bold uppercase text-gray-500 block mb-1">Y-Offset (m)</label>
                    <input
                      type="number"
                      step={0.05}
                      value={selected.model3dOffsetY ?? 0}
                      onChange={e => {
                        const v = parseFloat(e.target.value);
                        updateSelected({ model3dOffsetY: Number.isFinite(v) ? v : 0 });
                      }}
                      className="w-full bg-gray-900 border border-gray-700 rounded-lg px-2 py-1 text-xs text-center font-mono text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold uppercase text-gray-500 block mb-1">Y-Rotation (°)</label>
                    <input
                      type="number"
                      step={15}
                      value={selected.model3dRotationY ?? 0}
                      onChange={e => {
                        const v = parseFloat(e.target.value);
                        updateSelected({ model3dRotationY: Number.isFinite(v) ? v : 0 });
                      }}
                      className="w-full bg-gray-900 border border-gray-700 rounded-lg px-2 py-1 text-xs text-center font-mono text-white"
                    />
                  </div>
                </div>
                {!selected.model3dSrc && (
                  <div className="text-[11px] text-gray-500 border-t border-gray-800 pt-2">
                    Kein eigenes GLB hinterlegt – Skalierung, Offset &amp; Rotation gelten auch für zugewiesene Figuren aus der Dungeon-Bibliothek.
                  </div>
                )}
              </div>
            </div>

            {/* Battle Finisher Videos (RG 18 / Explicit) */}
            <BattleVideoEditorSection
              value={selected.battleVideos}
              assets={assets}
              onChange={(battleVideos) => updateSelected({ battleVideos })}
            />

            {/* Optional Lore / Notes */}
            <div>
              <label className="text-[10px] font-bold uppercase text-gray-500 block mb-1">Notizen / Verhalten</label>
              <textarea
                rows={2}
                value={selected.description ?? ''}
                onChange={e => updateSelected({ description: e.target.value })}
                placeholder="Kurze Notiz zum Gegnertyp (z. B. Taktik, Vorkommen)..."
                className="w-full bg-gray-950 border border-gray-700 rounded-lg p-2.5 text-xs text-gray-200 focus:border-rose-500 outline-none resize-none"
              />
            </div>
          </div>
        )}
      </div>

      {/* Animation Mapper Modal */}
      {animModalOpen && selected?.model3dSrc && (
        <Model3dAnimationModal
          modelSrc={selected.model3dSrc}
          title={`${selected.name} — 3D-Animationen`}
          rotationY={selected.model3dRotationY}
          clips={selected.model3dClips}
          impactTimes={selected.model3dImpactTimes}
          abilityAnims={selected.model3dAbilityAnims}
          animSpeed={selected.model3dAnimSpeed}
          animationAssets={assets.filter(a => a.category === 'animation_3d')}
          onChange={patch => updateSelected(patch)}
          onClose={() => setAnimModalOpen(false)}
        />
      )}
    </div>
  );
};
