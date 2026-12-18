// Battle HUD v2: Shared AP (+ Strategist carryover), active 0-AP Spark actions,
// 3x3 Move/Swap, Shieldwall intercept % preview, distance/cover/hard-hit preview, floaters.
import React, { useEffect, useMemo, useState } from 'react';
import { Ban, Film, Shield, SkipForward, Swords, Zap, Sparkles, Heart, Skull, Hourglass, Move, Volume2, VolumeX, User } from 'lucide-react';
import { AsyncImage } from '../ui/AsyncImage';
import { AsyncVideo } from '../ui/AsyncVideo';
import type { Character, EnemyTemplate } from '../../types';
import {
  abilityOf, actionApCost, actionMultiplier, actionUnavailableReason, canAct, getCombatant,
  isFatiguingAction, isHeroFatigued, needsSingleTarget, previewDamage, shieldwallInterceptChance,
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
  pinned: { label: 'Festgenagelt', cls: 'bg-cyan-950/90 border-cyan-400/70 text-cyan-200' },
  crit_mark: { label: '35% Crit', cls: 'bg-amber-950/90 border-amber-400/80 text-amber-200' },
};

function StatusBadges({ statuses }: { statuses?: ActiveStatus[] }) {
  if (!statuses || statuses.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-0.5 mt-0.5">
      {statuses.map(st => {
        const b = STATUS_BADGE[st.kind];
        const hideTurns = st.kind === 'crit_mark' || st.kind === 'pinned';
        const dynLabel = st.kind === 'crit_mark' ? `${Math.round(st.value * 100)}% Crit` : b.label;
        const tooltip =
          st.kind === 'crit_mark'
            ? `Nächster Angriff in dieser Runde hat ${Math.round(st.value * 100)} % Crit-Chance (verfällt danach sofort)`
            : st.kind === 'pinned'
              ? 'Festgenagelt: darf im nächsten Zug nur einen Standard-Angriff ausführen'
              : `${b.label} (${st.turns} ${st.turns === 1 ? 'Zug' : 'Züge'})`;
        return (
          <span
            key={st.kind}
            className={`text-[8px] font-bold px-1 py-0 rounded border leading-tight ${b.cls}`}
            title={tooltip}
          >
            {hideTurns ? dynLabel : `${dynLabel}·${st.turns}`}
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
  if (c.damageFactor < 1) {
    return (
      <span
        className={`text-[9px] font-bold flex items-center gap-0.5 ${c.taunting ? 'text-amber-300' : 'text-sky-300'}`}
        title={c.taunting ? 'Block (−50 % Schaden) + Tank-Spott (zieht gegnerische Angriffe stark an)' : 'Block (−50 % Schaden)'}
      >
        <Shield size={9} /> {c.taunting ? 'Block + Spott' : 'Block'}
      </span>
    );
  }
  if (c.atkBuff > 0) return <span className="text-[9px] font-bold text-orange-300">ATK +{Math.round(c.atkBuff * 100)} %</span>;
  return null;
}

const ENEMY_BADGE_STYLES = [
  { bg: 'bg-rose-600', border: 'border-rose-300', text: 'text-white', ring: 'ring-rose-400/80', dot: '#fb7185' },
  { bg: 'bg-amber-500', border: 'border-amber-200', text: 'text-black', ring: 'ring-amber-400/80', dot: '#fbbf24' },
  { bg: 'bg-violet-600', border: 'border-violet-300', text: 'text-white', ring: 'ring-violet-400/80', dot: '#a78bfa' },
  { bg: 'bg-sky-500', border: 'border-sky-200', text: 'text-black', ring: 'ring-sky-400/80', dot: '#38bdf8' },
  { bg: 'bg-emerald-500', border: 'border-emerald-200', text: 'text-black', ring: 'ring-emerald-400/80', dot: '#34d399' },
  { bg: 'bg-pink-500', border: 'border-pink-200', text: 'text-white', ring: 'ring-pink-400/80', dot: '#f472b6' },
];

const enemyTagLetter = (idx: number): string =>
  idx < 26 ? String.fromCharCode(65 + idx) : String(idx + 1);

const normalizePortraitKey = (s: string): string =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

function resolveCombatantPortrait(
  c: Combatant,
  characters?: Character[],
  enemies?: EnemyTemplate[]
): string | null {
  if (c.side === 'hero') {
    if (c.characterId && characters) {
      const ch = characters.find(x => x.id === c.characterId);
      if (ch?.imageSrc) return ch.imageSrc;
      if (ch?.mapSpriteSrc) return ch.mapSpriteSrc;
    }
    if (characters) {
      const norm = normalizePortraitKey(c.name);
      const ch = characters.find(x => normalizePortraitKey(x.name) === norm);
      if (ch?.imageSrc) return ch.imageSrc;
      if (ch?.mapSpriteSrc) return ch.mapSpriteSrc;
    }
    return null;
  }
  if (c.enemyTemplateId && enemies) {
    const en = enemies.find(x => x.id === c.enemyTemplateId);
    if (en?.portraitSrc) return en.portraitSrc;
  }
  if (c.characterId && characters) {
    const ch = characters.find(x => x.id === c.characterId);
    if (ch?.imageSrc) return ch.imageSrc;
    if (ch?.mapSpriteSrc) return ch.mapSpriteSrc;
  }
  if (enemies) {
    const norm = normalizePortraitKey(c.name);
    const en = enemies.find(x => normalizePortraitKey(x.name) === norm);
    if (en?.portraitSrc) return en.portraitSrc;
  }
  return null;
}

const LANE_LABEL_DE = ['Links', 'Mitte', 'Rechts'];

/** Tiny 3x3 tactical position dot grid showing where an enemy stands on its side (Row 0 = front/left) */
function MiniGridPos({ row, lane, accentColor }: { row: number; lane: number; accentColor: string }) {
  return (
    <div
      className="grid grid-cols-3 gap-[2px] p-[3px] rounded bg-black/60 border border-white/10 shrink-0"
      title={`Position: Reihe ${row + 1} (${row === 0 ? 'Vorne' : row === 1 ? 'Mitte' : 'Hinten'}) · ${LANE_LABEL_DE[lane] ?? ''}`}
    >
      {[0, 1, 2].map(l =>
        [0, 1, 2].map(r => {
          const active = r === row && l === lane;
          return (
            <span
              key={`${r}-${l}`}
              className="w-[4px] h-[4px] rounded-[1px] block"
              style={{
                background: active ? accentColor : r === 0 ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.10)',
                boxShadow: active ? `0 0 4px ${accentColor}` : undefined,
              }}
            />
          );
        })
      )}
    </div>
  );
}

/** Minimalist 3D battlefield marker above an enemy (tiny A/B/C badge + thin HP/Kraft bars, zero visual clutter) */
function EnemyMiniTag({
  c,
  tag,
  badgeIdx,
  x,
  y,
  isTarget,
  isHovered,
  preview,
  onEnter,
  onLeave,
  onClick,
}: {
  c: Combatant;
  tag: string;
  badgeIdx: number;
  x: number;
  y: number;
  isTarget: boolean;
  isHovered: boolean;
  preview: string | null;
  onEnter: () => void;
  onLeave: () => void;
  onClick: () => void;
}) {
  if (c.status === 'defeated') return null;
  const style = ENEMY_BADGE_STYLES[badgeIdx % ENEMY_BADGE_STYLES.length];
  return (
    <div
      className={`absolute -translate-x-1/2 -translate-y-full pointer-events-auto cursor-pointer select-none flex flex-col items-center transition-transform duration-150 ${
        isHovered ? 'scale-110 z-20' : isTarget ? 'scale-105 z-10' : 'z-0'
      }`}
      style={{ left: x, top: y }}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      onClick={onClick}
    >
      <div
        className={`flex items-center gap-1 px-1 py-0.5 rounded-md bg-gray-950/80 backdrop-blur-[2px] border shadow-md transition-all ${
          isHovered
            ? 'border-yellow-300 shadow-[0_0_12px_rgba(253,224,71,0.65)]'
            : isTarget
              ? 'border-yellow-400/80 shadow-[0_0_8px_rgba(250,204,21,0.4)]'
              : 'border-white/15'
        }`}
      >
        <span
          className={`w-4 h-4 rounded-full flex items-center justify-center text-[9px] font-black leading-none border shrink-0 ${style.bg} ${style.border} ${style.text}`}
        >
          {tag}
        </span>
        <div className="w-11 space-y-[2px]">
          <Bar value={c.hp} max={c.stats.maxHp} color={c.status === 'dizzy' ? '#a3a3a3' : '#ef4444'} height={4} />
          {c.stats.maxKraft > 0 && (
            <Bar value={c.kraft} max={c.stats.maxKraft} color="#f59e0b" height={3} />
          )}
        </div>
      </div>
      {(c.status === 'dizzy' || c.damageFactor < 1 || (c.statuses && c.statuses.length > 0)) && (
        <div className="flex items-center justify-center gap-0.5 mt-0.5">
          {c.status === 'dizzy' && (
            <span className="text-[8px] font-black px-1 rounded bg-yellow-500/90 text-black leading-tight">WANKT</span>
          )}
          {c.damageFactor < 1 && c.status !== 'dizzy' && (
            <span className="text-[8px] font-bold px-1 rounded bg-sky-900/90 border border-sky-400/70 text-sky-200 leading-tight flex items-center gap-0.5">
              <Shield size={8} />
            </span>
          )}
          {c.statuses?.map(st => {
            const b = STATUS_BADGE[st.kind];
            const label = st.kind === 'crit_mark' ? `${Math.round(st.value * 100)}% Crit` : b.label;
            return (
              <span key={st.kind} className={`text-[7px] font-bold px-1 rounded border leading-tight ${b.cls}`}>
                {label}
              </span>
            );
          })}
        </div>
      )}
      {preview && (
        <div
          className={`mt-1 text-center text-[10px] font-extrabold rounded px-1.5 py-0.5 leading-tight whitespace-nowrap shadow-lg ${
            preview.startsWith('GNADEN') ? 'bg-rose-600 text-white' : 'bg-yellow-400 text-black'
          }`}
        >
          {preview}
        </div>
      )}
    </div>
  );
}

/** Ultra-clean hero floating indicator: invisible in normal state, only shows target preview or dizzy tag */
function HeroMiniOverlay({
  c,
  x,
  y,
  preview,
}: {
  c: Combatant;
  x: number;
  y: number;
  preview: string | null;
}) {
  if (c.status === 'defeated') return null;
  if (!preview && c.status !== 'dizzy') return null;
  return (
    <div
      className="absolute -translate-x-1/2 -translate-y-full pointer-events-none select-none flex flex-col items-center gap-0.5 z-20"
      style={{ left: x, top: y }}
    >
      {c.status === 'dizzy' && (
        <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-yellow-400/95 text-black shadow-md">
          WANKT · {Math.round((c.recovery / DIZZY_RECOVERY_TARGET) * 100)}%
        </span>
      )}
      {preview && (
        <div className="text-center text-[10px] font-extrabold rounded px-1.5 py-0.5 leading-tight whitespace-nowrap bg-emerald-400 text-black shadow-lg">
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
        ? `Stabilisieren (+35–60 % bis Aufstehen) · −${SPARK_HEAL_COST} Heil-Kraft`
        : `Heilen (20–30 % LP) + Stabilisieren · −${SPARK_HEAL_COST} Heil-Kraft`;
    }
    return `Heilen (20–30 % LP) · −${SPARK_HEAL_COST} Heil-Kraft`;
  }
  if (actionId === 'spark_drain') {
    if (target.status === 'dizzy') return `GNADENSTOSS (Finish +30 % Heil / Execute +30 % Entzug) · 0 AP`;
    const real = Math.max(0, Math.round(SPARK_DRAIN * (1 - target.stats.kraftResist)));
    return `−${real} Kraft (Spark −${SPARK_DRAIN_COST} Entzug) · 0 AP`;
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
  if (p.critMarked) notes.push(`${Math.round(p.critChance * 100)}% Crit!`);
  if (p.hardHitRisk) notes.push('Wank!');
  for (const eff of ab?.effects ?? []) {
    if (eff.type === 'status') notes.push(STATUS_BADGE[eff.kind].label);
  }
  const extra = notes.length ? ` [${notes.join('·')}]` : '';
  return `${dmg} Sch.${extra} · ${ap} AP`;
}

export function BattleOverlay({
  ui,
  api,
  characters,
  enemies: enemyTemplates,
}: {
  ui: BattleUi;
  api: BattleApi;
  characters?: Character[];
  enemies?: EnemyTemplate[];
}) {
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
  const enemyList = s ? s.combatants.filter(c => c.side === 'enemy') : [];
  const enemyMetaById = useMemo(() => {
    const map = new Map<string, { tag: string; idx: number }>();
    enemyList.forEach((en, idx) => {
      map.set(en.id, { tag: enemyTagLetter(idx), idx });
    });
    return map;
  }, [enemyList]);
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
          {/* Minimal 3D battlefield markers (enemies: tiny A/B/C badge + thin bars; heroes: clean / preview-only) */}
          {s.combatants.map(c => {
            const a = ui.anchors[c.id];
            if (!a) return null;
            const isTarget = ui.validTargetIds.includes(c.id);
            const isHovered = ui.hoveredId === c.id;
            const preview = isTarget && ui.hoverTargetId === c.id
              ? previewText(s, ui.selectedId, ui.actionId, c.id)
              : null;
            if (c.side === 'hero') {
              return (
                <HeroMiniOverlay
                  key={c.id}
                  c={c}
                  x={a.x}
                  y={a.y}
                  preview={preview}
                />
              );
            }
            const meta = enemyMetaById.get(c.id) ?? { tag: '?', idx: 0 };
            return (
              <EnemyMiniTag
                key={c.id}
                c={c}
                tag={meta.tag}
                badgeIdx={meta.idx}
                x={a.x}
                y={a.y}
                isTarget={isTarget}
                isHovered={isHovered}
                preview={preview}
                onEnter={() => api.hoverCombatant(c.id)}
                onLeave={() => api.hoverCombatant(null)}
                onClick={() => (isTarget ? api.chooseTarget(c.id) : undefined)}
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
                fontSize: f.kind === 'crit' ? 28 : f.kind === 'damage' ? 24 : f.kind === 'coup' ? 21 : 15,
                color: f.kind === 'crit' ? '#fde047' : f.kind === 'damage' ? '#fff1f2' : f.kind === 'heal' ? '#86efac' : f.kind === 'coup' ? '#fb7185' : f.kind === 'kraft' ? '#fcd34d' : f.kind === 'block' ? '#7dd3fc' : '#e5e7eb',
                WebkitTextStroke: f.kind === 'crit' ? '1.2px #92400e' : f.kind === 'damage' ? '1px #b91c1c' : undefined,
                textShadow: f.kind === 'crit' ? '0 0 14px rgba(250, 204, 21, 0.85), 0 2px 4px rgba(0,0,0,0.95)' : undefined,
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
                title="Spark hat 1 kostenlose Aktion (0 AP) pro Zug: Heilen (Heil-Leiste), Kraft entziehen (Entzugs-Leiste) oder Gnadenstoß an wankendem Gegner (Finish +30 % Heil / Execute +30 % Entzug)."
              >
                <Sparkles size={13} className={!s.sparkActionUsed && playerTurn ? 'text-amber-300 animate-pulse' : 'text-gray-500'} />
                Spark: {!s.sparkActionUsed ? 'Aktion frei (0 AP)' : 'genutzt'}
                <span className="text-gray-300 font-semibold ml-1">{spark.hp}/{spark.stats.maxHp} LP</span>
                {spark.stats.maxKraft > 0 && (
                  <>
                    <span
                      className={`font-semibold ml-1 flex items-center gap-0.5 ${spark.kraft < SPARK_HEAL_COST ? 'text-rose-300' : 'text-emerald-300'}`}
                      title="Heil- & Wiederbelebungs-Leiste (+30 % bei Finish)"
                    >
                      <Heart size={11} />
                      {spark.kraft}%
                    </span>
                    <span
                      className={`font-semibold ml-1 flex items-center gap-0.5 ${spark.drainKraft < SPARK_DRAIN_COST ? 'text-rose-300' : 'text-amber-300'}`}
                      title="Kraftentzugs-Leiste (+30 % bei Execute)"
                    >
                      <Zap size={11} />
                      {spark.drainKraft}%
                    </span>
                  </>
                )}
              </button>
            )}
          </div>

          {/* Bottom-left: Classic RPG Party Portrait Cards */}
          <div className="absolute left-3 bottom-3 w-[276px] pointer-events-auto space-y-1.5">
            {heroes.map(h => {
              const selectable = playerTurn && ui.inputEnabled && canAct(h, s);
              const isTarget = playerTurn && ui.inputEnabled && ui.validTargetIds.includes(h.id);
              const isSelected = ui.selectedId === h.id;
              const isHovered = ui.hoveredId === h.id;
              const targetPreview = isTarget && ui.hoverTargetId === h.id ? previewText(s, ui.selectedId, ui.actionId, h.id) : null;
              const portrait = resolveCombatantPortrait(h, characters, enemyTemplates);
              const defeated = h.status === 'defeated';
              const dizzy = h.status === 'dizzy';
              return (
                <button
                  key={h.id}
                  type="button"
                  disabled={!isTarget && !selectable}
                  onMouseEnter={() => api.hoverCombatant(h.id)}
                  onMouseLeave={() => api.hoverCombatant(null)}
                  onClick={() => (isTarget ? api.chooseTarget(h.id) : api.selectActor(h.id))}
                  className={`w-full text-left bg-gray-950/90 backdrop-blur-md border rounded-xl p-1.5 shadow-lg transition-all
                    ${isTarget
                      ? isHovered
                        ? 'border-emerald-300 bg-emerald-950/85 ring-2 ring-emerald-300/80 cursor-pointer'
                        : 'border-emerald-400/90 bg-emerald-950/65 ring-1 ring-emerald-400/60 hover:bg-emerald-900/80 cursor-pointer'
                      : isSelected
                        ? 'border-sky-300 bg-sky-950/80 ring-1 ring-sky-400/60 shadow-sky-500/20'
                        : isHovered
                          ? 'border-cyan-300 bg-gray-900/95 ring-1 ring-cyan-400/60'
                          : h.isSpark && !s.sparkActionUsed && playerTurn
                            ? 'border-amber-500/75'
                            : 'border-gray-700/80'}
                    ${defeated ? 'opacity-50' : !isTarget && (selectable ? 'hover:border-sky-400 cursor-pointer' : 'opacity-80 cursor-default')}`}
                >
                  <div className="flex items-stretch gap-2">
                    {/* RPG Portrait Frame */}
                    <div
                      className={`relative w-12 h-12 rounded-lg overflow-hidden shrink-0 border bg-gray-900 flex items-center justify-center ${
                        isSelected
                          ? 'border-sky-300'
                          : h.isSpark
                            ? 'border-amber-400/70'
                            : 'border-cyan-700/60'
                      }`}
                    >
                      {portrait ? (
                        <AsyncImage
                          src={portrait}
                          alt={h.name}
                          className={`w-full h-full object-cover object-top ${defeated || dizzy ? 'grayscale opacity-70' : ''}`}
                        />
                      ) : (
                        <div className={`w-full h-full flex items-center justify-center font-black text-base ${h.isSpark ? 'bg-amber-950/80 text-amber-200' : 'bg-cyan-950/70 text-cyan-200'}`}>
                          {h.isSpark ? <Sparkles size={18} /> : <User size={18} />}
                        </div>
                      )}
                      <span className="absolute bottom-0.5 right-0.5 text-[8px] font-mono font-bold px-1 rounded bg-black/75 text-gray-200 leading-tight">
                        R{h.pos.row + 1}
                      </span>
                    </div>

                    {/* Stats & Bars */}
                    <div className="flex-1 min-w-0 flex flex-col justify-center">
                      <div className="flex items-center justify-between gap-1">
                        <span className={`text-xs font-bold truncate ${h.isSpark ? 'text-amber-200' : 'text-cyan-100'}`}>
                          {h.isSpark ? '✦ ' : ''}{h.name}
                        </span>
                        <StatusTag c={h} s={s} />
                      </div>
                      <div className="flex items-center gap-1.5 mt-1">
                        <Heart size={10} className="text-rose-400 shrink-0" />
                        <Bar value={h.hp} max={h.stats.maxHp} color={dizzy ? '#a3a3a3' : '#22c55e'} height={6} />
                        <span className="text-[10px] text-gray-200 font-semibold tabular-nums w-12 text-right shrink-0">
                          {h.hp}/{h.stats.maxHp}
                        </span>
                      </div>
                      {h.isSpark && h.stats.maxKraft > 0 && (
                        <div className="space-y-0.5 mt-1">
                          <div className="flex items-center gap-1.5" title="Heil- & Wiederbelebungs-Leiste (+30 % bei Finish)">
                            <Heart size={9} className={h.kraft < SPARK_HEAL_COST ? 'text-rose-400 shrink-0' : 'text-emerald-400 shrink-0'} />
                            <Bar value={h.kraft} max={h.stats.maxKraft} color={h.kraft < SPARK_HEAL_COST ? '#f43f5e' : '#10b981'} height={4} />
                            <span className={`text-[9px] tabular-nums w-12 text-right shrink-0 ${h.kraft < SPARK_HEAL_COST ? 'text-rose-300' : 'text-emerald-200'}`}>
                              {h.kraft}%
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5" title="Kraftentzugs-Leiste (+30 % bei Execute)">
                            <Zap size={9} className={h.drainKraft < SPARK_DRAIN_COST ? 'text-rose-400 shrink-0' : 'text-amber-300 shrink-0'} />
                            <Bar value={h.drainKraft} max={h.stats.maxKraft} color={h.drainKraft < SPARK_DRAIN_COST ? '#f43f5e' : '#f59e0b'} height={4} />
                            <span className={`text-[9px] tabular-nums w-12 text-right shrink-0 ${h.drainKraft < SPARK_DRAIN_COST ? 'text-rose-300' : 'text-amber-200'}`}>
                              {h.drainKraft}%
                            </span>
                          </div>
                        </div>
                      )}
                      <StatusBadges statuses={h.statuses} />
                    </div>
                  </div>
                  {targetPreview && (
                    <div className="mt-1.5 text-center text-[10px] font-extrabold rounded px-1.5 py-0.5 leading-tight bg-emerald-400 text-black">
                      {targetPreview}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {/* Top-right: Classic RPG Enemy Portrait Cards (with A/B/C badges + Mini 3x3 position + bidirectional hover) */}
          <div className="absolute right-3 top-14 w-[280px] max-h-[calc(100vh-11rem)] overflow-y-auto pointer-events-auto space-y-1.5 pr-0.5">
            <div className="flex items-center justify-between px-2 py-1 rounded-lg bg-gray-950/80 border border-orange-800/50 text-[10px] font-bold uppercase tracking-wider text-orange-300">
              <span className="flex items-center gap-1.5">
                <Swords size={11} />
                Gegner
              </span>
              <span className="font-mono text-gray-300">
                {enemyList.filter(e => e.status !== 'defeated').length}/{enemyList.length} aktiv
              </span>
            </div>
            {enemyList.map((e, idx) => {
              const tag = enemyTagLetter(idx);
              const style = ENEMY_BADGE_STYLES[idx % ENEMY_BADGE_STYLES.length];
              const isTarget = playerTurn && ui.inputEnabled && ui.validTargetIds.includes(e.id);
              const isHovered = ui.hoveredId === e.id;
              const targetPreview = isTarget && ui.hoverTargetId === e.id
                ? previewText(s, ui.selectedId, ui.actionId, e.id)
                : null;
              const portrait = resolveCombatantPortrait(e, characters, enemyTemplates);
              const defeated = e.status === 'defeated';
              const dizzy = e.status === 'dizzy';

              if (defeated) {
                return (
                  <div
                    key={e.id}
                    className="w-full bg-gray-950/55 border border-gray-800/70 rounded-lg px-2 py-1 opacity-55 flex items-center justify-between gap-2 text-[10px] text-gray-500"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="w-4 h-4 rounded-full bg-gray-800 border border-gray-600 text-gray-400 font-black text-[9px] flex items-center justify-center shrink-0">
                        {tag}
                      </span>
                      <span className="truncate line-through">{e.name}</span>
                    </div>
                    <span className="flex items-center gap-0.5 text-gray-500 shrink-0">
                      <Skull size={10} /> besiegt
                    </span>
                  </div>
                );
              }

              return (
                <button
                  key={e.id}
                  type="button"
                  onMouseEnter={() => api.hoverCombatant(e.id)}
                  onMouseLeave={() => api.hoverCombatant(null)}
                  onClick={() => isTarget && api.chooseTarget(e.id)}
                  className={`w-full text-left bg-gray-950/90 backdrop-blur-md border rounded-xl p-1.5 shadow-lg transition-all
                    ${isTarget
                      ? isHovered
                        ? 'border-yellow-300 bg-orange-950/90 ring-2 ring-yellow-300/80 shadow-yellow-500/25 cursor-crosshair'
                        : 'border-yellow-400/80 bg-orange-950/60 ring-1 ring-yellow-400/50 hover:bg-orange-950/85 cursor-crosshair'
                      : isHovered
                        ? 'border-orange-300 bg-gray-900/95 ring-1 ring-orange-400/70 cursor-default'
                        : 'border-orange-900/60 hover:border-orange-500/70 cursor-default'}`}
                >
                  <div className="flex items-stretch gap-2">
                    {/* Enemy Portrait + A/B/C Badge */}
                    <div className="relative w-12 h-12 rounded-lg overflow-hidden shrink-0 border border-orange-700/60 bg-gray-900 flex items-center justify-center">
                      {portrait ? (
                        <AsyncImage
                          src={portrait}
                          alt={e.name}
                          className={`w-full h-full object-cover object-top ${dizzy ? 'grayscale opacity-75' : ''}`}
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center bg-orange-950/70 text-orange-300">
                          <Skull size={18} />
                        </div>
                      )}
                      <span
                        className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full flex items-center justify-center text-[9px] font-black leading-none border shadow ${style.bg} ${style.border} ${style.text}`}
                      >
                        {tag}
                      </span>
                    </div>

                    {/* Enemy Name, 3x3 Position Dot, HP & Kraft Bars */}
                    <div className="flex-1 min-w-0 flex flex-col justify-center">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-bold truncate text-orange-100">{e.name}</span>
                        <div className="flex items-center gap-1 shrink-0">
                          <StatusTag c={e} s={s} />
                          <MiniGridPos row={e.pos.row} lane={e.pos.lane} accentColor={style.dot} />
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 mt-1">
                        <Heart size={10} className="text-rose-400 shrink-0" />
                        <Bar value={e.hp} max={e.stats.maxHp} color={dizzy ? '#a3a3a3' : '#ef4444'} height={6} />
                        <span className="text-[10px] text-gray-200 font-semibold tabular-nums w-12 text-right shrink-0">
                          {e.hp}/{e.stats.maxHp}
                        </span>
                      </div>
                      {e.stats.maxKraft > 0 && (
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <Zap size={10} className="text-amber-300 shrink-0" />
                          <Bar value={e.kraft} max={e.stats.maxKraft} color="#f59e0b" height={4} />
                          <span className="text-[9px] text-amber-200 tabular-nums w-12 text-right shrink-0">
                            {e.kraft}/{e.stats.maxKraft}
                          </span>
                        </div>
                      )}
                      <StatusBadges statuses={e.statuses} />
                    </div>
                  </div>
                  {targetPreview && (
                    <div
                      className={`mt-1.5 text-center text-[10px] font-extrabold rounded px-1.5 py-0.5 leading-tight ${
                        targetPreview.startsWith('GNADEN') ? 'bg-rose-600 text-white' : 'bg-yellow-400 text-black'
                      }`}
                    >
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
                    const isTankBlock = id === 'block' && actor?.stats.combatClass === 'tank';
                    const meta = id === 'ability'
                      ? { label: ability?.name ?? 'Fähigkeit', icon: <Sparkles size={15} />, key: '5' }
                      : isTankBlock
                        ? { ...ACTION_META[id], label: 'Block + Spott' }
                        : ACTION_META[id];
                    const cost = actor ? actionApCost(actor, id) : id === 'heavy_hit' ? 2 : 1;
                    const cooldown = id === 'ability' ? (actor?.abilityCooldown ?? 0) : 0;
                    const fatiguedCost = !!actor && isFatiguingAction(id) && isHeroFatigued(actor);
                    const chosen = ui.actionId === id;
                    const subLabel =
                      id === 'spark_heal'
                        ? `−${SPARK_HEAL_COST} Kraft · [${meta.key}]`
                        : id === 'spark_drain'
                          ? `−${SPARK_DRAIN_COST} Kraft / Finisher +${SPARK_FINISHER_RECHARGE} · [${meta.key}]`
                          : cooldown > 0
                            ? `⏳ ${cooldown} Rd. · [${meta.key}]`
                            : `${cost} AP${fatiguedCost && !actor?.usedActions.includes(id) ? ' (+1 Ersch.)' : ''} · [${meta.key}]${actor?.usedActions.includes(id) ? ' · benutzt' : ''}`;
                    const title = reason
                      ? `${meta.label}: ${reason}`
                      : id === 'ability' && ability
                        ? `${ability.name}: ${ability.description}`
                        : isTankBlock
                          ? `Block + Spott (${cost} AP): Halbiert eingehenden Schaden bis zum nächsten Zug und zieht gegnerische Einzelangriffe stark auf den Tank.`
                          : id === 'move'
                            ? 'Bewegen (1 AP, ohne Erschöpfung): 1 Feld auf dem 3×3-Grid bewegen oder Platz mit Verbündetem tauschen.'
                            : id === 'spark_heal'
                              ? `Heilen (0 AP, −${SPARK_HEAL_COST} Heil-Kraft): Heilt Verbündeten oder stabilisiert wankenden Gefährten.`
                              : id === 'spark_drain'
                                ? `Kraft entziehen (0 AP): Kostet ${SPARK_DRAIN_COST} Entzugs-Kraft bei aktivem Gegner. Gegen wankenden Gegner: kostenloser Gnadenstoß (Finish +${SPARK_FINISHER_RECHARGE} % Heil / Execute +${SPARK_FINISHER_RECHARGE} % Entzug).`
                                : fatiguedCost
                                  ? `${meta.label} (${cost} AP inkl. +1 Erschöpfung für weitere Kampfaktion in diesem Zug)`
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
                        ? needsSingleTarget(actor, ui.actionId) ? 'Ziel anklicken (3D-Feld oder Karte am Rand) · Rechtsklick/Esc bricht ab' : ''
                        : hasStrategist
                          ? `Stratege aktiv: bis zu ${STRATEGIST_MAX_CARRYOVER} Rest-AP werden in die nächste Runde mitgenommen.`
                          : 'Figur → Aktion → Ziel. Spark hat jede Runde 1 kostenlose Aktion (0 AP).'}
                </div>
              </div>
            </div>
          )}
          {/* Finish / Execute / Nichts Choice Modal */}
          {ui.finisherPrompt && (
            <div className="absolute inset-0 z-[260] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4 pointer-events-auto">
              <div className="bg-gray-950/95 border border-gray-700 rounded-2xl shadow-2xl max-w-md w-full p-5 space-y-4">
                <div className="text-center space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-widest text-rose-400">
                    Gnadenstoß · {ui.finisherPrompt.actorName} → {ui.finisherPrompt.targetName}
                  </div>
                  <h3 className="text-lg font-extrabold text-white">Wie willst du den Gegner besiegen?</h3>
                </div>

                <div className="grid grid-cols-1 gap-2.5">
                  <button
                    type="button"
                    onClick={() => api.chooseFinisher('finish')}
                    className="w-full p-3 rounded-xl bg-rose-950/75 hover:bg-rose-800/85 border border-rose-500/70 text-left transition-all flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Sparkles size={18} className="text-rose-300 shrink-0" />
                      <div>
                        <div className="text-sm font-bold text-rose-100">Finish</div>
                        <div className="text-[11px] text-rose-200/80">
                          {ui.finisherPrompt.isSpark
                            ? 'Lädt Heil- & Wiederbelebungs-Leiste um +30 % auf'
                            : 'Explicit-Finisher ausführen'}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      {ui.finisherPrompt.isSpark && (
                        <span className="px-2 py-0.5 rounded bg-emerald-900/90 border border-emerald-500/60 text-emerald-200 text-[10px] font-bold">
                          +30 % Heil
                        </span>
                      )}
                      {ui.finisherPrompt.hasFinishVideo && (
                        <span className="px-2 py-0.5 rounded bg-rose-900/90 border border-rose-400/60 text-rose-100 text-[10px] font-semibold flex items-center gap-1">
                          <Film size={10} /> Explicit
                        </span>
                      )}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => api.chooseFinisher('execute')}
                    className="w-full p-3 rounded-xl bg-amber-950/75 hover:bg-amber-800/85 border border-amber-500/70 text-left transition-all flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Skull size={18} className="text-amber-300 shrink-0" />
                      <div>
                        <div className="text-sm font-bold text-amber-100">Execute</div>
                        <div className="text-[11px] text-amber-200/80">
                          {ui.finisherPrompt.isSpark
                            ? 'Lädt Kraftentzugs-Leiste um +30 % auf'
                            : 'RG-18-Execute ausführen'}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      {ui.finisherPrompt.isSpark && (
                        <span className="px-2 py-0.5 rounded bg-amber-900/90 border border-amber-400/60 text-amber-100 text-[10px] font-bold">
                          +30 % Entzug
                        </span>
                      )}
                      {ui.finisherPrompt.hasExecuteVideo && (
                        <span className="px-2 py-0.5 rounded bg-amber-900/90 border border-amber-400/60 text-amber-100 text-[10px] font-semibold flex items-center gap-1">
                          <Film size={10} /> RG 18
                        </span>
                      )}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => api.chooseFinisher('none')}
                    className="w-full p-2.5 rounded-xl bg-gray-900 hover:bg-gray-800 border border-gray-700 text-left transition-all flex items-center gap-2.5 cursor-pointer"
                  >
                    <Ban size={16} className="text-gray-400 shrink-0" />
                    <div>
                      <div className="text-xs font-bold text-gray-200">Nichts</div>
                      <div className="text-[11px] text-gray-400">Normaler KO ohne Finisher-Video</div>
                    </div>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Fullscreen Finisher Video Overlay */}
          {ui.activeVideoSrc && (
            <div className="absolute inset-0 z-[280] bg-black flex items-center justify-center pointer-events-auto">
              <AsyncVideo
                src={ui.activeVideoSrc}
                autoPlay
                playsInline
                onEnded={() => api.finishVideo()}
                onError={() => api.finishVideo()}
                className="w-full h-full object-contain"
              />
              <button
                type="button"
                onClick={() => api.finishVideo()}
                className="absolute bottom-8 right-8 bg-white/15 hover:bg-white/30 text-white px-5 py-2.5 rounded-full backdrop-blur-md flex items-center gap-2 font-bold text-sm border border-white/30 transition-all cursor-pointer"
              >
                <SkipForward size={18} fill="currentColor" /> Video überspringen
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default BattleOverlay;
