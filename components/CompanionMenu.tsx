import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Crown,
  Heart,
  Shield,
  Sparkles,
  Sword,
  Users,
  X,
  CheckCircle2,
  Clock,
  Grid3x3,
} from 'lucide-react';
import type { Character, CompanionStateEntry, FormationSlotPos } from '../types';
import { getAbility } from '../battle/abilities';
import { getHeroClassDef } from '../battle/classes';
import { resolveHeroStats, resolveSparkStats } from '../battle/stats';
import {
  MAX_PARTY_SIZE,
  deriveMarchingOrderFromFormation,
  ensurePartyFormation,
  getPlayerFieldRole,
  getRecruitedMenuCharacters,
  isPassivePartyMember,
  placeInFormation,
  sanitizePartyIds,
} from '../utils/companions';
import { AsyncImage } from './ui/AsyncImage';
import { OrnateFrame } from './ui/Ornate';
import { FormationGrid } from './FormationGrid';

interface CompanionMenuProps {
  characters: Character[];
  companions?: Record<string, CompanionStateEntry>;
  defaultPartyIds?: string[];
  partyFormation?: Record<string, FormationSlotPos>;
  formationLeaderTieBreak?: string;
  onUpdateDefaultParty: (
    nextPartyIds: string[],
    nextFormation: Record<string, FormationSlotPos>,
    nextTieBreak?: string
  ) => void;
  onClose: () => void;
}

export const CompanionMenu: React.FC<CompanionMenuProps> = ({
  characters,
  companions,
  defaultPartyIds,
  partyFormation,
  formationLeaderTieBreak,
  onUpdateDefaultParty,
  onClose,
}) => {
  const rosterChars = useMemo(
    () => getRecruitedMenuCharacters(characters, companions),
    [characters, companions]
  );

  const sanitizedPartyIds = useMemo(
    () => sanitizePartyIds(defaultPartyIds, characters, companions),
    [defaultPartyIds, characters, companions]
  );

  const formation = useMemo(
    () => ensurePartyFormation(sanitizedPartyIds, characters, partyFormation),
    [sanitizedPartyIds, characters, partyFormation]
  );

  const { orderedIds: partyIds } = useMemo(
    () => deriveMarchingOrderFromFormation(sanitizedPartyIds, formation, formationLeaderTieBreak),
    [sanitizedPartyIds, formation, formationLeaderTieBreak]
  );

  const [selectedId, setSelectedId] = useState<string | null>(() => rosterChars[0]?.id ?? null);

  useEffect(() => {
    if (rosterChars.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !rosterChars.some(c => c.id === selectedId)) {
      setSelectedId(rosterChars[0].id);
    }
  }, [rosterChars, selectedId]);

  const currentIdx = rosterChars.findIndex(c => c.id === selectedId);
  const selectedChar = currentIdx >= 0 ? rosterChars[currentIdx] : null;

  const stepSelection = (delta: -1 | 1) => {
    if (rosterChars.length <= 1 || currentIdx < 0) return;
    const nextIdx = (currentIdx + delta + rosterChars.length) % rosterChars.length;
    setSelectedId(rosterChars[nextIdx].id);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft') {
        if (rosterChars.length <= 1 || currentIdx < 0) return;
        e.preventDefault();
        const nextIdx = (currentIdx - 1 + rosterChars.length) % rosterChars.length;
        setSelectedId(rosterChars[nextIdx].id);
      } else if (e.key === 'ArrowRight') {
        if (rosterChars.length <= 1 || currentIdx < 0) return;
        e.preventDefault();
        const nextIdx = (currentIdx + 1) % rosterChars.length;
        setSelectedId(rosterChars[nextIdx].id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, rosterChars, currentIdx]);

  const commitParty = (
    nextMembers: string[],
    nextFormInput?: Record<string, FormationSlotPos>,
    nextTieBreak?: string
  ) => {
    const nextForm = ensurePartyFormation(nextMembers, characters, nextFormInput ?? formation);
    const { orderedIds } = deriveMarchingOrderFromFormation(nextMembers, nextForm, nextTieBreak ?? formationLeaderTieBreak);
    onUpdateDefaultParty(orderedIds, nextForm, nextTieBreak ?? formationLeaderTieBreak);
  };

  const toggleInParty = (char: Character) => {
    const isFieldPlayer = char.isPlayer && getPlayerFieldRole(char) !== 'none';
    if (isFieldPlayer) return; // Field player is fixed in the party

    const status = companions?.[char.id]?.status;
    const inParty = partyIds.includes(char.id);
    if (inParty) {
      commitParty(partyIds.filter(id => id !== char.id));
    } else {
      if (status !== 'available' || partyIds.length >= MAX_PARTY_SIZE) return;
      commitParty([...partyIds, char.id]);
    }
  };

  const handlePlaceChar = (charId: string, pos: FormationSlotPos) => {
    const nextForm = placeInFormation(formation, partyIds, charId, pos);
    commitParty(partyIds, nextForm);
  };

  const handleTieBreak = (charId: string) => {
    commitParty(partyIds, formation, charId);
  };

  const selectedSlotIdx = selectedChar ? partyIds.indexOf(selectedChar.id) : -1;
  const selectedIsInParty = selectedSlotIdx >= 0;
  const selectedIsFieldPlayer = !!(selectedChar?.isPlayer && getPlayerFieldRole(selectedChar) !== 'none');
  const selectedCompanionEntry = selectedChar && !selectedChar.isPlayer ? companions?.[selectedChar.id] : undefined;
  const selectedAvailable = selectedIsFieldPlayer || selectedCompanionEntry?.status === 'available';
  const selectedPassive = selectedChar ? isPassivePartyMember(selectedChar) : false;

  const resolvedStats = selectedChar
    ? selectedPassive
      ? resolveSparkStats(selectedChar.battleStats)
      : resolveHeroStats(selectedChar.battleStats)
    : null;
  const ability = resolvedStats?.abilityId ? getAbility(resolvedStats.abilityId) : undefined;

  const activeRelationshipThreshold = useMemo(() => {
    if (!selectedChar?.relationship?.enabled) return null;
    const rc = selectedChar.relationship;
    return [...rc.thresholds]
      .sort((a, b) => b.valueStart - a.valueStart)
      .find(t => rc.currentValue >= t.valueStart) ?? null;
  }, [selectedChar]);

  return (
    <div className="fixed inset-0 z-[200] bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 md:p-6">
      <OrnateFrame className="w-full max-w-5xl h-[86vh] bg-gray-950/95 border border-emerald-700/50 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-gray-800 bg-gray-900/90 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-emerald-950/80 border border-emerald-600/50 flex items-center justify-center text-emerald-300">
              <Users size={18} />
            </div>
            <div>
              <h2 className="text-base md:text-lg font-bold text-white tracking-wide vn-font-serif">
                Companions &amp; Standard-Party
              </h2>
              <p className="text-[11px] text-gray-400">
                Standard-Party: <span className="text-emerald-300 font-semibold">{partyIds.length} / {MAX_PARTY_SIZE}</span> • Slot 1 läuft im 3D-Dungeon vorne
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg bg-gray-800/80 hover:bg-gray-700 text-gray-300 hover:text-white border border-gray-700 transition-colors cursor-pointer"
            title="Schließen (Esc)"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        {rosterChars.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-gray-400 space-y-2">
            <Users size={40} className="text-gray-600" />
            <div className="text-base font-semibold text-gray-200">Noch keine Companions in deiner Gruppe</div>
            <p className="text-xs max-w-md text-gray-400">
              Sobald Charaktere im Spielverlauf deiner Gruppe beitreten (oder im Charakter-Editor als Start-Companion markiert sind), erscheinen sie hier.
            </p>
          </div>
        ) : (
          <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
            {/* Left List */}
            <div className="w-full md:w-72 border-b md:border-b-0 md:border-r border-gray-800 bg-gray-900/50 flex flex-col overflow-hidden max-h-44 md:max-h-none">
              <div className="px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-gray-500 border-b border-gray-800/80">
                Gruppe ({rosterChars.length})
              </div>
              <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
                {rosterChars.map((c) => {
                  const isSel = c.id === selectedId;
                  const slotIdx = partyIds.indexOf(c.id);
                  const isFieldPlayer = c.isPlayer && getPlayerFieldRole(c) !== 'none';
                  const entry = !c.isPlayer ? companions?.[c.id] : undefined;
                  const isAvail = isFieldPlayer || entry?.status === 'available';

                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedId(c.id)}
                      className={`w-full text-left p-2 rounded-xl border transition-all flex items-center gap-2.5 cursor-pointer ${
                        isSel
                          ? 'bg-emerald-950/70 border-emerald-500/80 shadow-md'
                          : 'bg-gray-900/70 border-gray-800 hover:border-gray-600 hover:bg-gray-800/60'
                      } ${!isAvail ? 'opacity-65' : ''}`}
                    >
                      <div className="w-10 h-10 rounded-full bg-gray-800 border border-gray-700 overflow-hidden flex-shrink-0 flex items-center justify-center text-gray-300 font-bold text-sm">
                        {c.imageSrc ? (
                          <AsyncImage src={c.imageSrc} alt={c.name} className="w-full h-full object-cover object-top" />
                        ) : (
                          c.name?.[0]?.toUpperCase() || '?'
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-bold text-xs text-white truncate">{c.name}</span>
                          {slotIdx >= 0 && (
                            <span className={`text-[9px] px-1.5 py-0.5 rounded font-bold flex-shrink-0 border ${
                              slotIdx === 0
                                ? 'bg-amber-950/90 border-amber-500/70 text-amber-200'
                                : 'bg-emerald-950/90 border-emerald-600/60 text-emerald-200'
                            }`}>
                              {slotIdx === 0 ? '★ Slot 1' : `Slot ${slotIdx + 1}`}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5 text-[10px]">
                          {isFieldPlayer ? (
                            <span className="text-indigo-300 font-medium">
                              🎮 Spieler ({getPlayerFieldRole(c) === 'passive' ? 'Passiv' : 'Aktiv'})
                            </span>
                          ) : isAvail ? (
                            <span className="text-emerald-400">● Verfügbar</span>
                          ) : (
                            <span className="text-amber-400 truncate">⏸ Nicht verfügbar</span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Right Detail Page with Left/Right paging */}
            {selectedChar && (
              <div className="flex-1 flex flex-col overflow-hidden bg-gradient-to-b from-gray-950 via-gray-900/60 to-gray-950">
                {/* Page Navigation Bar */}
                <div className="px-4 py-2.5 border-b border-gray-800/80 flex items-center justify-between bg-gray-900/40">
                  <button
                    type="button"
                    onClick={() => stepSelection(-1)}
                    disabled={rosterChars.length <= 1}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gray-800 hover:bg-gray-700 disabled:opacity-40 text-xs text-gray-200 border border-gray-700 transition-colors cursor-pointer"
                  >
                    <ChevronLeft size={14} /> Zurück
                  </button>
                  <div className="text-xs font-mono text-gray-400">
                    {currentIdx + 1} / {rosterChars.length}
                  </div>
                  <button
                    type="button"
                    onClick={() => stepSelection(1)}
                    disabled={rosterChars.length <= 1}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gray-800 hover:bg-gray-700 disabled:opacity-40 text-xs text-gray-200 border border-gray-700 transition-colors cursor-pointer"
                  >
                    Weiter <ChevronRight size={14} />
                  </button>
                </div>

                {/* Detail Content */}
                <div className="flex-1 overflow-y-auto p-4 md:p-6">
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                    {/* Prominent Idle Portrait */}
                    <div className="lg:col-span-5 flex flex-col items-center">
                      <div className="w-full h-72 md:h-96 rounded-2xl bg-gradient-to-b from-gray-900/80 to-black/90 border border-gray-700/70 overflow-hidden flex items-end justify-center relative shadow-inner">
                        {selectedChar.imageSrc ? (
                          <AsyncImage
                            src={selectedChar.imageSrc}
                            alt={selectedChar.name}
                            className="max-h-full w-auto object-contain object-bottom drop-shadow-2xl"
                          />
                        ) : (
                          <div className="m-auto text-5xl font-bold text-gray-700">
                            {selectedChar.name?.[0]?.toUpperCase() || '?'}
                          </div>
                        )}
                        {selectedSlotIdx === 0 && (
                          <div className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-amber-950/90 border border-amber-500/70 text-amber-200 text-[11px] font-bold flex items-center gap-1 shadow">
                            <Crown size={12} /> Anführer (Slot 1)
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Info, Party Controls, Relationship & Combat Stats */}
                    <div className="lg:col-span-7 space-y-4">
                      {/* Title & Availability */}
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <h3 className="text-2xl font-bold text-white vn-font-serif">{selectedChar.name}</h3>
                          {selectedChar.defaultDescription && (
                            <p className="text-xs text-gray-400 mt-1 leading-relaxed line-clamp-3">
                              {selectedChar.defaultDescription}
                            </p>
                          )}
                        </div>
                        <div className={`px-3 py-1 rounded-full border text-xs font-semibold flex items-center gap-1.5 ${
                          selectedAvailable
                            ? 'bg-emerald-950/70 border-emerald-600/60 text-emerald-300'
                            : 'bg-amber-950/70 border-amber-600/60 text-amber-300'
                        }`}>
                          {selectedAvailable ? <CheckCircle2 size={13} /> : <Clock size={13} />}
                          {selectedAvailable ? 'Verfügbar' : 'Momentan nicht verfügbar'}
                        </div>
                      </div>

                      {!selectedAvailable && selectedCompanionEntry?.unavailableReason && (
                        <div className="text-xs text-amber-200 bg-amber-950/40 border border-amber-700/50 rounded-lg px-3 py-2">
                          <b>Status:</b> {selectedCompanionEntry.unavailableReason}
                        </div>
                      )}

                      {/* Standard Party & Marching Position */}
                      <div className="bg-gray-900/90 border border-gray-800 rounded-xl p-3.5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-xs font-bold uppercase text-emerald-400 flex items-center gap-1.5">
                            <Users size={14} /> Standard-Party ({partyIds.length}/{MAX_PARTY_SIZE})
                          </div>
                          {selectedIsFieldPlayer ? (
                            <span className="text-[11px] px-2.5 py-1 rounded-lg bg-indigo-950/80 border border-indigo-500/60 text-indigo-200 font-semibold">
                              🎮 Fest in der Party ({selectedPassive ? 'Passiv' : 'Aktiv'})
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => toggleInParty(selectedChar)}
                              disabled={!selectedIsInParty && (!selectedAvailable || partyIds.length >= MAX_PARTY_SIZE)}
                              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                                selectedIsInParty
                                  ? 'bg-emerald-600 hover:bg-emerald-500 border-emerald-400 text-white'
                                  : 'bg-gray-800 hover:bg-gray-700 border-gray-600 text-gray-200'
                              }`}
                            >
                              {selectedIsInParty ? '✓ In Standard-Party' : '+ In Standard-Party aufnehmen'}
                            </button>
                          )}
                        </div>

                        {/* 3x3 Battle Formation Grid */}
                        <div className="pt-3 border-t border-gray-800 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold uppercase text-cyan-300 flex items-center gap-1.5">
                              <Grid3x3 size={13} /> Formation (Kampfstart &amp; Marschordnung)
                            </span>
                            {selectedIsInParty && (
                              <span className="text-[10px] text-gray-400">
                                Klicke ein Feld, um <b>{selectedChar.name}</b> zu platzieren
                              </span>
                            )}
                          </div>
                          <FormationGrid
                            partyIds={partyIds}
                            characters={characters}
                            formation={formation}
                            activeCharId={selectedChar.id}
                            leaderTieBreak={formationLeaderTieBreak}
                            onSelectChar={setSelectedId}
                            onPlaceChar={handlePlaceChar}
                            onChangeTieBreak={handleTieBreak}
                            compact
                          />
                        </div>
                      </div>

                      {/* Relationship / Verbundenheit */}
                      {!selectedChar.isPlayer && (
                        <div className="bg-gray-900/90 border border-gray-800 rounded-xl p-3.5 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold uppercase text-pink-400 flex items-center gap-1.5">
                              <Heart size={14} /> Verbundenheit
                            </span>
                            {selectedChar.relationship?.enabled ? (
                              <span className="text-xs font-mono font-bold text-pink-200 bg-pink-950/70 border border-pink-700/50 px-2 py-0.5 rounded">
                                {selectedChar.relationship.currentValue}
                                {activeRelationshipThreshold ? ` • ${activeRelationshipThreshold.label}` : ''}
                              </span>
                            ) : (
                              <span className="text-xs text-gray-400">
                                {selectedChar.playerRelation || 'Neutral'}
                              </span>
                            )}
                          </div>
                          {activeRelationshipThreshold?.description && (
                            <p className="text-[11px] text-gray-400">{activeRelationshipThreshold.description}</p>
                          )}
                        </div>
                      )}

                      {/* Combat Stats & Ability */}
                      {resolvedStats && (() => {
                        const clsDef = getHeroClassDef(resolvedStats.combatClass);
                        return (
                          <div className="bg-gray-900/90 border border-gray-800 rounded-xl p-3.5 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-bold uppercase text-emerald-400 flex items-center gap-1.5">
                                {selectedPassive ? <Sparkles size={14} className="text-amber-300" /> : <Sword size={14} />}
                                {selectedPassive ? 'The Last Spark (Support)' : 'Kampfwerte'}
                              </span>
                              {!selectedPassive && (
                                <div className="flex items-center gap-1.5 text-[10px]">
                                  {clsDef && (
                                    <span className="px-2 py-0.5 rounded bg-emerald-950/80 border border-emerald-700/60 text-emerald-200 font-semibold">
                                      {clsDef.label}
                                    </span>
                                  )}
                                  <span className="px-2 py-0.5 rounded bg-gray-800 border border-gray-700 text-gray-300">
                                    {resolvedStats.attackRange === 'ranged' ? 'Fernkampf' : 'Nahkampf'}
                                  </span>
                                  {resolvedStats.strategist && (
                                    <span className="px-2 py-0.5 rounded bg-cyan-950/80 border border-cyan-600/60 text-cyan-200 font-semibold">
                                      +AP Mitnahme
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                            <div className="grid grid-cols-4 gap-2 text-center">
                              <div className="bg-gray-950/80 border border-gray-800 rounded-lg p-2">
                                <div className="text-[10px] text-gray-500 uppercase">LP</div>
                                <div className="text-sm font-bold font-mono text-emerald-300">{resolvedStats.maxHp}</div>
                              </div>
                              <div className="bg-gray-950/80 border border-gray-800 rounded-lg p-2">
                                <div className="text-[10px] text-gray-500 uppercase">ATK</div>
                                <div className="text-sm font-bold font-mono text-rose-300">{resolvedStats.atk}</div>
                              </div>
                              <div className="bg-gray-950/80 border border-gray-800 rounded-lg p-2">
                                <div className="text-[10px] text-gray-500 uppercase">DEF</div>
                                <div className="text-sm font-bold font-mono text-sky-300">{resolvedStats.def}</div>
                              </div>
                              <div className="bg-gray-950/80 border border-gray-800 rounded-lg p-2">
                                <div className="text-[10px] text-gray-500 uppercase">INI</div>
                                <div className="text-sm font-bold font-mono text-amber-300">{resolvedStats.ini}</div>
                              </div>
                            </div>

                            <div className="pt-2 border-t border-gray-800">
                              <div className="text-[10px] font-bold uppercase text-gray-500 mb-1 flex items-center gap-1">
                                <Shield size={11} /> Fähigkeit
                              </div>
                              {selectedPassive ? (
                                <div className="text-xs text-amber-200/90 bg-amber-950/30 border border-amber-700/40 rounded-lg p-2">
                                  <b>Spark-Aktion (0 AP, 1× pro Zug):</b> Wähle frei zwischen <b>Heilen</b> (LP heilen oder wankenden Verbündeten stabilisieren) oder <b>Kraft entziehen</b> auf einen Gegner.
                                </div>
                              ) : ability ? (
                                <div className="text-xs text-gray-200 bg-gray-950/80 border border-gray-800 rounded-lg p-2">
                                  <div className="flex items-center justify-between font-semibold text-emerald-300">
                                    <span>{ability.name}</span>
                                    <span className="text-[10px] font-mono bg-emerald-950 border border-emerald-700/60 px-1.5 py-0.5 rounded">
                                      {ability.apCost} AP
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-gray-400 mt-0.5">{ability.description}</p>
                                </div>
                              ) : (
                                <div className="text-xs text-gray-500 italic">Keine Spezialfähigkeit ausgerüstet.</div>
                              )}
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </OrnateFrame>
    </div>
  );
};
