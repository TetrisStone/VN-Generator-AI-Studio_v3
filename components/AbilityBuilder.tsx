import React, { useMemo } from 'react';
import { Flame, Shield, Sparkles, Swords, Trash2, Wand2, Zap } from 'lucide-react';
import type {
  AbilityElement,
  CustomAbility,
  CustomAbilityCategory,
  CustomAbilityModuleId,
  CustomAbilityPowerTier,
  CustomAbilityTargetScope,
} from '../types';
import {
  ABILITY_ELEMENTS,
  CUSTOM_ABILITY_TEMPLATES,
  MAX_CUSTOM_MODULES,
  evaluateCustomAbility,
  getAbility,
  sanitizeCustomAbility,
  validModulesFor,
  validScopesForCategory,
} from '../battle/abilities';

interface AbilityBuilderProps {
  customAbility?: CustomAbility;
  legacyAbilityId?: string;
  isEnemy?: boolean;
  onChange: (next: CustomAbility | undefined) => void;
}

const CATEGORY_OPTIONS: ReadonlyArray<{ id: CustomAbilityCategory; label: string; icon: React.ReactNode }> = [
  { id: 'melee_attack', label: 'Nahkampf', icon: <Swords size={12} /> },
  { id: 'ranged_attack', label: 'Fernkampf', icon: <Zap size={12} /> },
  { id: 'ally_buff', label: 'Verb.-Buff', icon: <Shield size={12} /> },
  { id: 'enemy_debuff', label: 'Gegner-Debuff', icon: <Flame size={12} /> },
];

const SCOPE_LABELS: Record<CustomAbilityTargetScope, string> = {
  single: 'Einzelziel',
  front_row: 'Vordere Reihe',
  all: 'Alle Gegner',
  self: 'Selbst',
  ally: '1 Verbündeter',
  all_allies: 'Alle Verbündeten',
};

const POWER_OPTIONS: ReadonlyArray<{ id: CustomAbilityPowerTier; label: string }> = [
  { id: 'light', label: 'Leicht' },
  { id: 'medium', label: 'Mittel' },
  { id: 'heavy', label: 'Stark' },
];

function legacyToCustom(legacyId: string): CustomAbility | null {
  switch (legacyId) {
    case 'whirl':
      return { name: 'Wirbelschlag', category: 'melee_attack', targetScope: 'front_row', powerTier: 'medium', element: 'none', modules: [] };
    case 'mend':
      return { name: 'Heilende Hand', category: 'ally_buff', targetScope: 'ally', element: 'none', modules: ['heal'] };
    case 'shieldwall':
      return { name: 'Schildwall', category: 'ally_buff', targetScope: 'ally', element: 'none', modules: ['shieldwall'] };
    case 'warcry':
      return { name: 'Kriegsruf', category: 'ally_buff', targetScope: 'all_allies', element: 'none', modules: ['atk_buff'] };
    default:
      return null;
  }
}

export const AbilityBuilder: React.FC<AbilityBuilderProps> = ({
  customAbility,
  legacyAbilityId,
  isEnemy = false,
  onChange,
}) => {
  const legacyDef = !customAbility && legacyAbilityId ? getAbility(legacyAbilityId) : undefined;
  const evaluated = useMemo(
    () => (customAbility ? evaluateCustomAbility(customAbility, { isEnemy }) : null),
    [customAbility, isEnemy]
  );

  const patchAbility = (patch: Partial<CustomAbility>) => {
    const base: CustomAbility = customAbility ?? {
      name: 'Neue Spezialfähigkeit',
      category: 'melee_attack',
      targetScope: 'single',
      powerTier: 'medium',
      element: 'none',
      modules: [],
    };
    const merged: CustomAbility = { ...base, ...patch };
    const sanitized = sanitizeCustomAbility(merged, { isEnemy });
    // Preserve raw user input while typing name so spaces/backspaces work naturally
    onChange({ ...sanitized, name: patch.name !== undefined ? patch.name : base.name });
  };

  const toggleModule = (modId: CustomAbilityModuleId) => {
    if (!customAbility) return;
    const current = customAbility.modules ?? [];
    const nextModules = current.includes(modId)
      ? current.filter(m => m !== modId)
      : current.length < MAX_CUSTOM_MODULES
        ? [...current, modId]
        : [...current.slice(1), modId];
    patchAbility({ modules: nextModules });
  };

  const templates = CUSTOM_ABILITY_TEMPLATES.filter(t => !isEnemy || !t.heroOnly);

  return (
    <div className="bg-gray-900/80 border border-gray-700/80 rounded-xl p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold uppercase tracking-wider text-purple-300 flex items-center gap-1.5">
          <Wand2 size={14} /> Spezialfähigkeit (Modularer Baukasten)
        </span>
        <div className="flex items-center gap-2">
          {evaluated && (
            <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded bg-purple-950/80 border border-purple-500/60 text-purple-200">
              {isEnemy
                ? `Cooldown ${evaluated.enemyCooldown} Züge`
                : `${evaluated.apCost} AP · ${evaluated.enemyCooldown} Rd. Cooldown`}
            </span>
          )}
          {customAbility && (
            <button
              type="button"
              onClick={() => onChange(undefined)}
              className="px-2 py-1 rounded bg-gray-800 hover:bg-rose-950 border border-gray-700 hover:border-rose-600/60 text-gray-300 hover:text-rose-200 text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
              title="Spezialfähigkeit entfernen"
            >
              <Trash2 size={11} /> Entfernen
            </button>
          )}
        </div>
      </div>

      {/* Quick templates bar */}
      <div className="space-y-1">
        <div className="text-[10px] text-gray-400">
          {customAbility ? 'Vorlage laden (frei anpassbar):' : 'Vorlage wählen oder eigene Spezialfähigkeit zusammenstecken:'}
        </div>
        <div className="flex flex-wrap gap-1">
          {templates.map(tpl => (
            <button
              key={tpl.label}
              type="button"
              onClick={() => onChange(sanitizeCustomAbility(tpl.ability, { isEnemy }))}
              className="text-[10px] px-2 py-0.5 rounded bg-gray-800 hover:bg-purple-950/80 border border-gray-700 hover:border-purple-500/60 text-gray-200 cursor-pointer transition-colors"
            >
              + {tpl.label}
            </button>
          ))}
        </div>
      </div>

      {/* Legacy preset banner if character/enemy still uses old preset */}
      {!customAbility && legacyDef && (
        <div className="bg-amber-950/35 border border-amber-700/50 rounded-lg p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <span className="text-amber-200 font-bold">Aktive Standard-Fähigkeit: {legacyDef.name}</span>
            <span className="text-gray-400 ml-2">({legacyDef.apCost} AP · {legacyDef.description})</span>
          </div>
          {legacyToCustom(legacyDef.id) && (
            <button
              type="button"
              onClick={() => onChange(sanitizeCustomAbility(legacyToCustom(legacyDef.id)!, { isEnemy }))}
              className="px-2.5 py-1 rounded bg-amber-600/80 hover:bg-amber-500 text-black font-bold text-[11px] cursor-pointer"
            >
              Im Baukasten anpassen
            </button>
          )}
        </div>
      )}

      {!customAbility && !legacyDef && (
        <div className="text-[11px] text-gray-500 bg-gray-950/60 border border-dashed border-gray-800 rounded-lg p-3 text-center">
          Aktuell keine Spezialfähigkeit zugewiesen. Klicke oben auf eine Vorlage, um den Baukasten zu starten.
        </div>
      )}

      {/* Full Modular Editor when customAbility is active */}
      {customAbility && evaluated && (() => {
        const ab = evaluated.sanitized;
        const isAttack = ab.category === 'melee_attack' || ab.category === 'ranged_attack';
        const scopes = validScopesForCategory(ab.category);
        const modules = validModulesFor(ab.category, ab.targetScope, isEnemy);

        return (
          <div className="space-y-3 pt-2 border-t border-gray-800">
            {/* Name & Optional Animation Clip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="text-[10px] font-bold uppercase text-gray-500 block mb-1">Name der Spezialfähigkeit</label>
                <input
                  type="text"
                  value={customAbility.name}
                  onChange={e => patchAbility({ name: e.target.value })}
                  placeholder="z. B. Flammenwirbel, Giftpfeil …"
                  className="w-full bg-gray-950 border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs font-bold text-white focus:border-purple-500 outline-none"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase text-gray-500 block mb-1" title="Optionaler GLB-Clip-Name; leer = Standard-Spezial-Animation">
                  Spezial-Animation (optionaler GLB-Clip)
                </label>
                <input
                  type="text"
                  value={customAbility.animClip ?? ''}
                  onChange={e => patchAbility({ animClip: e.target.value })}
                  placeholder="Standard (Spezial-Animation)"
                  className="w-full bg-gray-950 border border-gray-700 rounded-lg px-2.5 py-1.5 text-xs text-gray-200 focus:border-purple-500 outline-none"
                />
              </div>
            </div>

            {/* Category */}
            <div>
              <label className="text-[10px] font-bold uppercase text-gray-500 block mb-1">Typ</label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {CATEGORY_OPTIONS.map(opt => {
                  const active = ab.category === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => patchAbility({ category: opt.id })}
                      className={`px-2 py-1.5 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                        active
                          ? 'bg-purple-950/90 border-purple-400 text-white shadow'
                          : 'bg-gray-950/70 border-gray-800 text-gray-400 hover:border-gray-600 hover:text-gray-200'
                      }`}
                    >
                      {opt.icon} {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Target Scope & Power Tier */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="text-[10px] font-bold uppercase text-gray-500 block mb-1">Zielbereich</label>
                <div className="flex gap-1">
                  {scopes.map(sc => {
                    const active = ab.targetScope === sc;
                    return (
                      <button
                        key={sc}
                        type="button"
                        onClick={() => patchAbility({ targetScope: sc })}
                        className={`flex-1 px-2 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                          active
                            ? 'bg-cyan-950/80 border-cyan-400 text-cyan-100'
                            : 'bg-gray-950/70 border-gray-800 text-gray-400 hover:border-gray-600'
                        }`}
                      >
                        {SCOPE_LABELS[sc]}
                      </button>
                    );
                  })}
                </div>
              </div>

              {isAttack && (
                <div>
                  <label className="text-[10px] font-bold uppercase text-gray-500 block mb-1">Angriffsstärke</label>
                  <div className="flex gap-1">
                    {POWER_OPTIONS.map(p => {
                      const active = (ab.powerTier ?? 'medium') === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => patchAbility({ powerTier: p.id })}
                          className={`flex-1 px-2 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                            active
                              ? 'bg-rose-950/80 border-rose-400 text-rose-100'
                              : 'bg-gray-950/70 border-gray-800 text-gray-400 hover:border-gray-600'
                          }`}
                        >
                          {p.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Element (for attacks / debuffs) */}
            {ab.category !== 'ally_buff' && (
              <div>
                <label className="text-[10px] font-bold uppercase text-gray-500 block mb-1">
                  Element {isAttack ? '(+0,1× Schaden & FX-Farbe)' : '(FX-Farbe)'}
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {ABILITY_ELEMENTS.map(el => {
                    const active = (ab.element ?? 'none') === el.id;
                    return (
                      <button
                        key={el.id}
                        type="button"
                        onClick={() => patchAbility({ element: el.id as AbilityElement })}
                        className={`px-2 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer ${
                          active
                            ? 'bg-gray-800 border-white/70 text-white'
                            : 'bg-gray-950/70 border-gray-800 text-gray-400 hover:border-gray-600'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full inline-block"
                          style={{ backgroundColor: `#${el.colorHex.toString(16).padStart(6, '0')}` }}
                        />
                        {el.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Combinable Modules (up to 2) */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[10px] font-bold uppercase text-gray-500">
                  Zusatz-Bausteine ({ab.modules.length} / {MAX_CUSTOM_MODULES})
                </label>
                <span className="text-[10px] text-gray-500">Kraftentzug bleibt exklusiv bei Spark</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {modules.map(mod => {
                  const selected = ab.modules.includes(mod.id);
                  return (
                    <button
                      key={mod.id}
                      type="button"
                      onClick={() => toggleModule(mod.id)}
                      className={`text-left p-2 rounded-lg border transition-colors cursor-pointer ${
                        selected
                          ? 'bg-emerald-950/75 border-emerald-400 text-white'
                          : 'bg-gray-950/70 border-gray-800 text-gray-300 hover:border-gray-600'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] font-bold">
                        <span>{selected ? '✓ ' : ''}{mod.label}</span>
                        <span className="text-[9px] font-mono text-gray-400">+{mod.apWeight}</span>
                      </div>
                      <div className="text-[10px] text-gray-400 mt-0.5">{mod.shortDesc}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Live Deterministic Calculation Preview */}
            <div className="bg-purple-950/30 border border-purple-700/50 rounded-lg px-3 py-2 text-[11px] space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-purple-200 flex items-center gap-1.5">
                  <Sparkles size={12} className="text-purple-400" />
                  Kalkulation: {ab.name}
                </span>
                <div className="flex items-center gap-2 font-mono text-[10px]">
                  <span className="text-cyan-300 font-bold">{evaluated.apCost} AP</span>
                  <span className="text-gray-500">·</span>
                  <span className="text-amber-300">Gegner-CD: {evaluated.enemyCooldown} Züge</span>
                  {evaluated.damageMultiplier !== null && (
                    <>
                      <span className="text-gray-500">·</span>
                      <span className="text-rose-300">×{evaluated.damageMultiplier.toFixed(2).replace('.', ',')}</span>
                    </>
                  )}
                </div>
              </div>
              <div className="text-gray-300 text-[10px] leading-snug">{evaluated.description}</div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

export default AbilityBuilder;
