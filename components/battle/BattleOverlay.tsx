// Battle HUD v2: Shared AP (+ Strategist carryover), active 0-AP Spark actions,
// 3x3 Move/Swap, Shieldwall intercept % preview, distance/cover/hard-hit preview, floaters.
import React, { useEffect, useState } from 'react';
import { Shield, Swords, Zap, Sparkles, Heart, Skull, Hourglass, Move, Volume2, VolumeX } from 'lucide-react';
import {
  abilityOf, actionApCost, actionMultiplier, actionUnavailableReason, canAct, getCombatant, needsSingleTarget,
  previewDamage, shieldwallInterceptChance,
} from '../../battle/engine';
import {
  AP_PER_TURN, DIZZY_RECOVERY_TARGET, SPARK_DRAIN, SPARK_DRAIN_COST, SPARK_FINISHER_RECHARGE,
  SPARK_HEAL_COST, STRATEGIST_MAX_CARRYOVER,
} from '../../battle/config';
import type { ActionId, ActiveStatus, BattleState, Combatant, StatusKind } from '../../battle/types';
import type { BattleApi, BattleUi } from './useBattleScene';
import { isBattleSfxMuted, setBattleSfxMuted } from './battleAudio';

const ACTION_META: Record<Exclude<ActionId, 'ability'>, { label: string; icon: React.ReactNode; key: string }> = {
  normal_hit: { label: 'Normaler Hit', icon: <Swords size={15} />, key: '1' },
  heavy_hit: { label: 'Starker Hit', icon: <Zap size={15} />, key: '2' },
  block: { label: 'Block', icon: <Shield size={15} />, key: '3' },
  move: { label: 'Bewegen', icon: <Move size={15} />, key: '4' },
  spark_heal: { label: 'Heilen', icon: <Heart size={15} />, key: '1' },
  spark_drain: { label: 'Kraft entziehen', icon: <Zap size={15} />, key: '2' },
};

const STATUS_BADGE: Record<StatusKind, { label: string; cls: string }> = {
  poison: { label: 'Gift', cls: 'bg-emerald-950/90 border-emerald-500/70 text-emerald-300' },
  burn: { label: 'Brand', cls: 'bg-orange-950/90 border-orange-500/70 text-orange-300' },
  weaken: { label: '−ATK', cls: 'bg-purple-950/90 border-purple-500/70 text-purple-300' },
  expose: { label: '−DEF', cls: 'bg-rose-950/90 border-rose-500/70 text-rose-300' },
  empower_next: { label: '+35%', cls: 'bg-amber-950/90 border-amber-400/70 text-amber-200' },
};

function StatusBadges({ statuses }: { statuses?: ActiveStatus[] }) {
  if (!statuses || statuses.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-0.5 mt-0.5">
      {statuses.map(st => {
        const b = STATUS_BADGE[st.kind];
        return (
          <span
            key={st.kind}
            className={`text-[8px] font-bold px-1 py-0 rounded border leading-tight ${b.cls}`}
            title={`${b.label} (${st.turns} ${st.turns === 1 ? 'Zug' : 'Züge'})`}
          >
            {b.label}·{st.turns}
          </span>
        );
      })}
    </div>
  );
}

const pct = (v: number, max: number) => `${Math.max(0, Math.min(100, (v / Math.max(1, max)) * 100))}%`;

function Bar({ value, max, color, height = 6 }: { value: number; max: number; color: string; height?: number }) {
  return (
    <div className="w-full bg-black/60 rounded-full overflow-hidden border border-white/10" style={{ height }}>
      <div className="h-full rounded-full transition-all duration-300" style={{ width: pct(value, max), background: color }} />
    </div>
  );
}

function StatusTag({ c, s }: { c: Combatant; s: BattleState }) {
  if (c.status === 'defeated') return <span className="text-[9px] font-bold text-gray-400 flex items-center gap-0.5"><Skull size={10} /> besiegt</span>;
  if (c.status === 'dizzy') {
    const recPct = Math.round((c.recovery / DIZZY_RECOVERY_TARGET) * 100);
    return (
      <span className="text-[9px] font-bold text-yellow-300">
        wankt{c.side === 'hero' ? ` · ${recPct}%` : ''}
      </span>
    );
  }
  if (c.guardingTargetId) {
    const guarded = getCombatant(s, c.guardingTargetId);
    return (
      <span className="text-[9px] font-bold text-sky-300 flex items-center gap-0.5" title={`Schildwall aktiv für ${guarded?.name ?? ''}`}>
        <Shield size={9} /> → {guarded?.name ?? 'Schutz'}
      </span>
    );
  }
  if (c.damageFactor < 1) return <span className="text-[9px] font-bold text-sky-300 flex items-center gap-0.5"><Shield size={9} /> Block</span>;
  if (c.atkBuff > 0) return <span className="text-[9px] font-bold text-orange-300">ATK +{Math.round(c.atkBuff * 100)} %</span>;
  return null;
}

/** Small nameplate floating above each figure */
function Nameplate({ c, s, x, y, isTarget, isSelected, preview, onEnter, onLeave, onClick }: {
  c: Combatant; s: BattleState; x: number; y: number; isTarget: boolean; isSelected: boolean;
  preview: string | null; onEnter: () => void; onLeave: () => void; onClick: () => void;
}) {
  if (c.status === 'defeated') return null;
  const enemy = c.side === 'enemy';
  const ring = isSelected ? 'border-sky-300 shadow-sky-500/40' : isTarget ? 'border-yellow-300 shadow-yellow-500/40' : enemy ? 'border-orange-500/50' : 'border-cyan-500/50';
  return (
    <div
      className={`absolute -translate-x-1/2 -translate-y-full pointer-events-auto cursor-pointer select-none bg-gray-950/85 backdrop-blur-sm border rounded-lg px-2 py-1 shadow-lg ${ring}`}
      style={{ left: x, top: y, width: 136 }}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      onClick={onClick}
    >
      <div className="flex items-center justify-between gap-1">
        <span className={`text-[10px] font-bold truncate ${enemy ? 'text-orange-200' : c.isSpark ? 'text-amber-200' : 'text-cyan-100'}`}>{c.name}</span>
        <StatusTag c={c} s={s} />
      </div>
      <div className="flex items-center gap-1 mt-0.5">
        <Heart size={9} className="text-rose-400 shrink-0" />
        <Bar value={c.hp} max={c.stats.maxHp} color={c.status === 'dizzy' ? '#a3a3a3' : enemy ? '#ef4444' : '#22c55e'} />
        <span className="text-[9px] text-gray-300 tabular-nums w-11 text-right">{c.hp}/{c.stats.maxHp}</span>
      </div>
      {(enemy || c.isSpark) && c.stats.maxKraft > 0 && (
        <div className="flex items-center gap-1 mt-0.5">
          <Zap size={9} className={c.isSpark && c.kraft < SPARK_DRAIN_COST ? 'text-rose-400 shrink-0' : 'text-amber-300 shrink-0'} />
          <Bar value={c.kraft} max={c.stats.maxKraft} color={c.isSpark && c.kraft < SPARK_DRAIN_COST ? '#f43f5e' : '#f59e0b'} height={5} />
          <span className="text-[9px] text-gray-300 tabular-nums w-11 text-right">{c.kraft}/{c.stats.maxKraft}</span>
        </div>
      )}
      <StatusBadges statuses={c.statuses} />
      {preview && (
        <div className={`mt-1 text-center text-[10px] font-extrabold rounded px-1 py-0.5 leading-tight ${preview.startsWith('GNADEN') ? 'bg-rose-600 text-white' : 'bg-yellow-400 text-black'}`}>
          {preview}
        </div>
      )}
    </div>
  );
}

function previewText(s: BattleState, actorId: string | null, actionId: ActionId | null, targetId: string): string | null {
  if (!actorId || !actionId) return null;
  const actor = getCombatant(s, actorId);
  const target = getCombatant(s, targetId);
  if (!actor || !target) return null;
  const ap = actionApCost(actor, actionId);

  if (actionId === 'spark_heal') {
    if (target.status === 'dizzy') {
      return target.hp <= 0
        ? `Stabilisieren (+35–60 % bis Aufstehen) · −${SPARK_HEAL_COST} Kraft`
        : `Heilen (20–30 % LP) + Stabilisieren · −${SPARK_HEAL_COST} Kraft`;
    }
    return `Heilen (20–30 % LP) · −${SPARK_HEAL_COST} Kraft`;
  }
  if (actionId === 'spark_drain') {
    if (target.status === 'dizzy') return `GNADENSTOSS (+${SPARK_FINISHER_RECHARGE} Kraft) · 0 AP`;
    const real = Math.max(0, Math.round(SPARK_DRAIN * (1 - target.stats.kraftResist)));
    return `−${real} Kraft (Spark −${SPARK_DRAIN_COST}) · 0 AP`;
  }

  const ab = actionId === 'ability' ? abilityOf(actor) : undefined;
  const mult = actionMultiplier(actor, actionId);
  if (mult === null || target.side === actor.side) {
    if (ab?.effects.some(e => e.type === 'intercept_guard')) {
      const chance = Math.round(shieldwallInterceptChance(actor.pos, target.pos) * 100);
      return `Schildwall (${chance} %) · ${ap} AP`;
    }
    const healEff = ab?.effects.find(e => e.type === 'heal');
    if (healEff && healEff.type === 'heal') {
      const amt = Math.round((target.stats.maxHp * healEff.percentMaxHp) / 100);
      return `+${amt} LP · ${ap} AP`;
    }
    const statusTags = (ab?.effects ?? [])
      .filter((e): e is Extract<typeof e, { type: 'status' }> => e.type === 'status')
      .map(e => STATUS_BADGE[e.kind].label);
    if (statusTags.length > 0) {
      return `${statusTags.join(' + ')} · ${ap} AP`;
    }
    return `${ab?.name ?? 'Aktion'} · ${ap} AP`;
  }

  const effectiveRange = actionId === 'ability' ? (ab?.approach ?? actor.stats.attackRange) : actor.stats.attackRange;
  const p = previewDamage(s, actorId, targetId, mult, effectiveRange);
  if (!p) return null;
  if (p.coupDeGrace) return `GNADENSTOSS · ${ap} AP`;
  const dmg = p.min === p.max ? `${p.min}` : `${p.min}–${p.max}`;
  const notes: string[] = [];
  if (effectiveRange === 'melee' && p.distance > 0) notes.push(`D${p.distance}`);
  if (p.covered) notes.push('Deckung');
  if (p.hardHitRisk) notes.push('Wank!');
  for (const eff of ab?.effects ?? []) {
    if (eff.type === 'status') notes.push(STATUS_BADGE[eff.kind].label);
  }
  const extra = notes.length ? ` [${notes.join('·')}]` : '';
  return `${dmg} Sch.${extra} · ${ap} AP`;
}

export function BattleOverlay({ ui, api }: { ui: BattleUi; api: BattleApi }) {
  const [sfxMuted, setSfxMuted] = useState(() => isBattleSfxMuted());
  useEffect(() => {
    const onMuteChanged = (e: Event) => {
      const detail = (e as CustomEvent<boolean>).detail;
      setSfxMuted(typeof detail === 'boolean' ? detail : isBattleSfxMuted());
    };
    window.addEventListener('battleSfxMutedChanged', onMuteChanged);
    return () => window.removeEventListener('battleSfxMutedChanged', onMuteChanged);
  }, []);

  const s = ui.state;
  const heroes = s ? s.combatants.filter(c => c.side === 'hero') : [];
  const actor = s && ui.selectedId ? getCombatant(s, ui.selectedId) : undefined;
  const ability = actor && !actor.isSpark ? abilityOf(actor) : undefined;
  const playerTurn = s?.turn === 'hero';
  const spark = heroes.find(h => h.isSpark);
  const hasStrategist = heroes.some(h => !h.isSpark && h.status === 'active' && h.stats.strategist);

  const actionIds: ActionId[] = actor?.isSpark
    ? ['spark_heal', 'spark_drain']
    : ['normal_hit', 'heavy_hit', 'block', 'move', ...(ability ? (['ability'] as ActionId[]) : [])];

  // Keyboard shortcuts
  useEffect(() => {
    if (!ui.active) return;
    const onKey = (e: KeyboardEvent) => {
      if (!ui.inputEnabled) return;
      if (actor?.isSpark) {
        if (e.key === '1') api.selectAction('spark_heal');
        else if (e.key === '2') api.selectAction('spark_drain');
        else if (e.key === 'Enter') api.endTurn();
        else return;
      } else {
        if (e.key === '1') api.selectAction('normal_hit');
        else if (e.key === '2') api.selectAction('heavy_hit');
        else if (e.key === '3') api.selectAction('block');
        else if (e.key === '4') api.selectAction('move');
        else if (e.key === '5' && ability) api.selectAction('ability');
        else if (e.key === 'Enter') api.endTurn();
        else return;
      }
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [ui.active, ui.inputEnabled, actor?.isSpark, ability, api]);

  if (!ui.active && !ui.defeatText) return null;

  const apPipCount = Math.max(AP_PER_TURN, s?.ap ?? AP_PER_TURN);

  return (
    <div className="absolute inset-0 z-40 pointer-events-none font-sans">
      {/* Banner */}
      {ui.banner && (
        <div className="absolute inset-x-0 top-[18%] flex justify-center">
          <div className={`px-10 py-3 rounded-2xl text-3xl md:text-4xl font-black tracking-wide shadow-2xl border-2 backdrop-blur-md animate-pulse
            ${ui.banner.tone === 'hero' ? 'bg-cyan-950/80 border-cyan-400 text-cyan-100'
              : ui.banner.tone === 'enemy' ? 'bg-rose-950/80 border-rose-500 text-rose-100'
              : ui.banner.tone === 'victory' ? 'bg-amber-900/80 border-amber-300 text-amber-50'
              : 'bg-gray-900/80 border-gray-500 text-gray-100'}`}>
            {ui.banner.text}
          </div>
        </div>
      )}

      {/* Defeat text */}
      {ui.defeatText && (
        <div className="absolute inset-0 bg-black/75 flex items-center justify-center px-6">
          <div className="max-w-lg text-center">
            <Sparkles className="mx-auto text-amber-300 mb-3" size={36} />
            <div className="text-2xl font-black text-amber-100 mb-2">Niederlage</div>
            <div className="text-gray-200">{ui.defeatText}</div>
          </div>
        </div>
      )}

      {s && ui.active && (
        <>
          {/* Nameplates */}
          {s.combatants.map(c => {
            const a = ui.anchors[c.id];
            if (!a) return null;
            const isTarget = ui.validTargetIds.includes(c.id);
            return (
              <Nameplate
                key={c.id}
                c={c}
                s={s}
                x={a.x}
                y={a.y}
                isTarget={isTarget}
                isSelected={ui.selectedId === c.id}
                preview={isTarget && ui.hoverTargetId === c.id ? previewText(s, ui.selectedId, ui.actionId, c.id) : null}
                onEnter={() => api.hoverTarget(c.id)}
                onLeave={() => api.hoverTarget(null)}
                onClick={() => (isTarget ? api.chooseTarget(c.id) : api.selectActor(c.id))}
              />
            );
          })}

          {/* Floating numbers */}
          {ui.floaters.map(f => (
            <div
              key={f.id}
              className="absolute -translate-x-1/2 battle-floater font-black drop-shadow-[0_2px_2px_rgba(0,0,0,0.9)] whitespace-nowrap"
              style={{
                left: f.x,
                top: f.y,
                fontSize: f.kind === 'damage' ? 24 : f.kind === 'coup' ? 21 : 15,
                color: f.kind === 'damage' ? '#fff1f2' : f.kind === 'heal' ? '#86efac' : f.kind === 'coup' ? '#fb7185' : f.kind === 'kraft' ? '#fcd34d' : f.kind === 'block' ? '#7dd3fc' : '#e5e7eb',
                WebkitTextStroke: f.kind === 'damage' ? '1px #b91c1c' : undefined,
              }}
            >
              {f.text}
            </div>
          ))}

          {/* Top: round / turn / Spark free action badge */}
          <div className="absolute top-3 left-1/2 -translate-x-1/2 flex items-center gap-2 pointer-events-auto">
            <div className="bg-gray-950/85 border border-gray-700 rounded-xl px-3 py-1.5 text-xs font-bold text-gray-200 flex items-center gap-2">
              <span>Runde {s.round}</span>
              <span className={playerTurn ? 'text-cyan-300' : 'text-rose-300'}>{playerTurn ? 'Dein Zug' : 'Gegnerzug'}</span>
              {!ui.inputEnabled && <Hourglass size={12} className="text-gray-400 animate-spin" />}
            </div>
            <button
              type="button"
              onClick={() => {
                const next = !sfxMuted;
                setBattleSfxMuted(next);
                setSfxMuted(next);
              }}
              className={`rounded-xl p-1.5 border transition-colors cursor-pointer ${
                sfxMuted
                  ? 'bg-gray-950/80 border-gray-700 text-gray-500 hover:text-gray-300'
                  : 'bg-gray-950/85 border-gray-700 text-cyan-300 hover:border-cyan-400'
              }`}
              title={sfxMuted ? 'Kampf-Sound aktivieren' : 'Kampf-Sound stummschalten'}
              aria-label={sfxMuted ? 'Kampf-Sound aktivieren' : 'Kampf-Sound stummschalten'}
            >
              {sfxMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
            </button>
            {spark && (
              <button
                type="button"
                disabled={!playerTurn || !ui.inputEnabled || s.sparkActionUsed}
                onClick={() => api.selectActor(spark.id)}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold flex items-center gap-1.5 border transition-colors ${
                  !s.sparkActionUsed && playerTurn
                    ? 'bg-amber-950/90 border-amber-400 text-amber-100 hover:bg-amber-900 cursor-pointer'
                    : 'bg-gray-950/80 border-gray-700 text-gray-400 cursor-default'
                }`}
                title="Spark hat 1 kostenlose Aktion (0 AP) pro Zug: Heilen (kostet Kraft), Kraft entziehen (kostet Kraft) oder Gnadenstoß an wankendem Gegner (lädt Kraft auf)."
              >
                <Sparkles size={13} className={!s.sparkActionUsed && playerTurn ? 'text-amber-300 animate-pulse' : 'text-gray-500'} />
                Spark: {!s.sparkActionUsed ? 'Aktion frei (0 AP)' : 'genutzt'}
                <span className="text-gray-300 font-semibold ml-1">{spark.hp}/{spark.stats.maxHp} LP</span>
                {spark.stats.maxKraft > 0 && (
                  <span className={`font-semibold ml-1 flex items-center gap-0.5 ${spark.kraft < SPARK_DRAIN_COST ? 'text-rose-300' : 'text-amber-300'}`}>
                    <Zap size={11} />
                    {spark.kraft}/{spark.stats.maxKraft} Kraft
                    {spark.kraft < SPARK_DRAIN_COST && <span className="text-[10px] text-rose-400 font-normal ml-0.5">(Finisher lädt auf)</span>}
                  </span>
                )}
              </button>
            )}
          </div>

          {/* Bottom-left: party list */}
          <div className="absolute left-3 bottom-3 w-64 pointer-events-auto space-y-1.5">
            {heroes.map(h => {
              const selectable = playerTurn && ui.inputEnabled && canAct(h, s);
              const isTarget = playerTurn && ui.inputEnabled && ui.validTargetIds.includes(h.id);
              const targetPreview = isTarget && ui.hoverTargetId === h.id ? previewText(s, ui.selectedId, ui.actionId, h.id) : null;
              return (
                <button
                  key={h.id}
                  disabled={!isTarget && !selectable}
                  onMouseEnter={() => isTarget && api.hoverTarget(h.id)}
                  onMouseLeave={() => isTarget && api.hoverTarget(null)}
                  onClick={() => (isTarget ? api.chooseTarget(h.id) : api.selectActor(h.id))}
                  className={`w-full text-left bg-gray-950/85 border rounded-lg px-2.5 py-1.5 transition-colors
                    ${isTarget ? 'border-emerald-400 bg-emerald-950/70 ring-1 ring-emerald-400/70 hover:bg-emerald-900/80 cursor-pointer'
                      : ui.selectedId === h.id ? 'border-sky-300 bg-sky-950/70'
                      : h.isSpark && !s.sparkActionUsed && playerTurn ? 'border-amber-500/70' : 'border-gray-700'}
                    ${!isTarget && (selectable ? 'hover:border-sky-400 cursor-pointer' : 'opacity-75 cursor-default')}`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className={`text-xs font-bold truncate ${h.isSpark ? 'text-amber-200' : 'text-cyan-100'}`}>
                      {h.isSpark ? '✦ ' : ''}{h.name}
                      <span className="text-[9px] text-gray-500 font-mono ml-1">R{h.pos.row + 1}</span>
                    </span>
                    <StatusTag c={h} s={s} />
                  </div>
                  <div className="flex items-center gap-1.5 mt-1">
                    <Bar value={h.hp} max={h.stats.maxHp} color={h.status === 'dizzy' ? '#a3a3a3' : h.isSpark ? '#22c55e' : '#22c55e'} height={7} />
                    <span className="text-[10px] text-gray-300 tabular-nums w-14 text-right">{h.hp}/{h.stats.maxHp}</span>
                  </div>
                  {h.isSpark && h.stats.maxKraft > 0 && (
                    <div className="flex items-center gap-1.5 mt-1">
                      <Zap size={10} className={h.kraft < SPARK_DRAIN_COST ? 'text-rose-400 shrink-0' : 'text-amber-300 shrink-0'} />
                      <Bar value={h.kraft} max={h.stats.maxKraft} color={h.kraft < SPARK_DRAIN_COST ? '#f43f5e' : '#f59e0b'} height={5} />
                      <span className={`text-[10px] tabular-nums w-14 text-right ${h.kraft < SPARK_DRAIN_COST ? 'text-rose-300' : 'text-amber-200'}`}>
                        {h.kraft}/{h.stats.maxKraft}
                      </span>
                    </div>
                  )}
                  <StatusBadges statuses={h.statuses} />
                  {targetPreview && (
                    <div className="mt-1 text-center text-[10px] font-extrabold rounded px-1 py-0.5 leading-tight bg-yellow-400 text-black">
                      {targetPreview}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {/* Bottom-center: AP + action menu */}
          {playerTurn && (
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 pointer-events-auto">
              <div className="bg-gray-950/90 border border-cyan-700/60 rounded-2xl px-4 py-3 shadow-2xl backdrop-blur-md min-w-[460px]">
                <div className="flex items-center justify-between mb-2 gap-4">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mr-1">AP</span>
                    {Array.from({ length: apPipCount }, (_, k) => (
                      <span
                        key={k}
                        className={`w-4 h-4 rounded-full border-2 ${
                          k < s.ap
                            ? k >= AP_PER_TURN
                              ? 'bg-amber-400 border-amber-200 shadow-[0_0_8px_#fbbf24]'
                              : 'bg-cyan-400 border-cyan-200 shadow-[0_0_8px_#22d3ee]'
                            : 'bg-gray-800 border-gray-600'
                        }`}
                      />
                    ))}
                    <span className="text-xs font-bold text-cyan-200 ml-1 tabular-nums">{s.ap}/{AP_PER_TURN}</span>
                  </div>
                  <div className="text-xs text-gray-300 truncate">
                    {actor ? (
                      actor.isSpark ? (
                        <>
                          Aktiv: <b className="text-amber-200">✦ {actor.name}</b>{' '}
                          <span className={actor.kraft < SPARK_DRAIN_COST ? 'text-rose-300' : 'text-amber-300/90'}>
                            (⚡ {actor.kraft}/{actor.stats.maxKraft} Kraft · 0 AP)
                          </span>
                        </>
                      ) : (
                        <>
                          Aktiv: <b className="text-sky-200">{actor.name}</b>{' '}
                          <span className="text-gray-500">
                            (ATK {actor.stats.atk} · DEF {actor.stats.def} · {actor.stats.attackRange === 'ranged' ? 'Fern' : 'Nah'})
                          </span>
                        </>
                      )
                    ) : 'Wähle eine Figur'}
                  </div>
                </div>
                <div className="flex gap-2">
                  {actionIds.map(id => {
                    const reason = actor ? actionUnavailableReason(s, actor.id, id) : 'Keine Figur gewählt.';
                    const disabled = !ui.inputEnabled || !!reason;
                    const meta = id === 'ability'
                      ? { label: ability?.name ?? 'Fähigkeit', icon: <Sparkles size={15} />, key: '5' }
                      : ACTION_META[id];
                    const cost = actor ? actionApCost(actor, id) : id === 'heavy_hit' ? 2 : 1;
                    const chosen = ui.actionId === id;
                    const subLabel =
                      id === 'spark_heal'
                        ? `−${SPARK_HEAL_COST} Kraft · [${meta.key}]`
                        : id === 'spark_drain'
                          ? `−${SPARK_DRAIN_COST} Kraft / Finisher +${SPARK_FINISHER_RECHARGE} · [${meta.key}]`
                          : `${cost} AP · [${meta.key}]${actor?.usedActions.includes(id) ? ' · benutzt' : ''}`;
                    const title = reason
                      ? `${meta.label}: ${reason}`
                      : id === 'ability' && ability
                        ? `${ability.name}: ${ability.description}`
                        : id === 'move'
                          ? 'Bewegen (1 AP): 1 Feld auf dem 3×3-Grid bewegen oder Platz mit Verbündetem tauschen.'
                          : id === 'spark_heal'
                            ? `Heilen (0 AP, −${SPARK_HEAL_COST} Spark-Kraft): Heilt Verbündeten oder stabilisiert wankenden Gefährten.`
                            : id === 'spark_drain'
                              ? `Kraft entziehen (0 AP): Kostet ${SPARK_DRAIN_COST} Kraft bei aktivem Gegner. Gegen wankenden Gegner: kostenloser Gnadenstoß (+${SPARK_FINISHER_RECHARGE} Kraft).`
                              : meta.label;
                    return (
                      <button
                        key={id}
                        disabled={disabled}
                        title={title}
                        onClick={() => (chosen ? api.cancel() : api.selectAction(id))}
                        className={`flex-1 min-w-[84px] rounded-xl border px-2 py-2 text-left transition-all
                          ${chosen ? 'bg-yellow-400 text-black border-yellow-200' : disabled ? 'bg-gray-900 text-gray-600 border-gray-800' : 'bg-gray-800 text-gray-100 border-gray-600 hover:border-cyan-400 hover:bg-gray-700 cursor-pointer'}`}
                      >
                        <div className="flex items-center gap-1.5 text-xs font-bold">{meta.icon}{meta.label}</div>
                        <div className="text-[10px] mt-0.5 opacity-80">
                          {subLabel}
                        </div>
                      </button>
                    );
                  })}
                  <button
                    disabled={!ui.inputEnabled}
                    onClick={() => api.endTurn()}
                    className="rounded-xl border px-3 py-2 text-xs font-bold bg-rose-900/70 border-rose-600 text-rose-100 hover:bg-rose-800 disabled:opacity-40 cursor-pointer"
                    title={
                      hasStrategist
                        ? `Zug beenden [Enter] – Stratege rettet bis zu ${STRATEGIST_MAX_CARRYOVER} ungenutzte AP`
                        : 'Zug beenden [Enter] – nicht genutzte AP verfallen'
                    }
                  >
                    Zug<br />beenden
                  </button>
                </div>
                <div className="text-[10px] text-gray-400 mt-2 h-3.5">
                  {ui.message
                    ? <span className="text-rose-300">{ui.message}</span>
                    : ui.actionId === 'move'
                      ? 'Grüne Nachbarkachel auf deinem 3×3-Grid anklicken (leeres Feld oder Platztausch) · Esc bricht ab'
                      : ui.actionId && actor
                        ? needsSingleTarget(actor, ui.actionId) ? 'Ziel anklicken (Feld oder Namensschild) · Rechtsklick/Esc bricht ab' : ''
                        : hasStrategist
                          ? `Stratege aktiv: bis zu ${STRATEGIST_MAX_CARRYOVER} Rest-AP werden in die nächste Runde mitgenommen.`
                          : 'Figur → Aktion → Ziel. Spark hat jede Runde 1 kostenlose Aktion (0 AP).'}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default BattleOverlay;
