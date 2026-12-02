import React, { useMemo, useState } from 'react';
import {
  Crown,
  Grid3x3,
  Lock,
  Play,
  Sparkles,
  Sword,
  Users,
  X,
  Clock,
  AlertTriangle,
} from 'lucide-react';
import type { Character, DungeonProject, FormationSlotPos, RPGState } from '../types';
import {
  MAX_PARTY_SIZE,
  buildInitialDungeonParty,
  deriveMarchingOrderFromFormation,
  ensurePartyFormation,
  getRecruitedMenuCharacters,
  hasActiveFighter,
  isPassivePartyMember,
  placeInFormation,
} from '../utils/companions';
import { AsyncImage } from './ui/AsyncImage';
import { OrnateFrame } from './ui/Ornate';
import { FormationGrid } from './FormationGrid';

interface DungeonPartyModalProps {
  dungeon: DungeonProject;
  characters: Character[];
  rpgState: RPGState;
  onConfirm: (
    partyCharacterIds: string[],
    formation: Record<string, FormationSlotPos>,
    leaderTieBreak?: string
  ) => void;
  onCancel: () => void;
}

export const DungeonPartyModal: React.FC<DungeonPartyModalProps> = ({
  dungeon,
  characters,
  rpgState,
  onConfirm,
  onCancel,
}) => {
  const initial = useMemo(
    () => buildInitialDungeonParty(dungeon, characters, rpgState),
    [dungeon, characters, rpgState]
  );

  const [rawPartyIds, setRawPartyIds] = useState<string[]>(initial.partyIds);
  const [formation, setFormation] = useState<Record<string, FormationSlotPos>>(() =>
    ensurePartyFormation(initial.partyIds, characters, rpgState.partyFormation)
  );
  const [leaderTieBreak, setLeaderTieBreak] = useState<string | undefined>(rpgState.formationLeaderTieBreak);
  const [selectedCharId, setSelectedCharId] = useState<string | null>(() => initial.partyIds[0] ?? null);

  const lockedIds = initial.lockedIds;
  const allowSelection = dungeon.allowPartySelection !== false;

  const syncedFormation = useMemo(
    () => ensurePartyFormation(rawPartyIds, characters, formation),
    [rawPartyIds, characters, formation]
  );

  const { orderedIds: partyIds } = useMemo(
    () => deriveMarchingOrderFromFormation(rawPartyIds, syncedFormation, leaderTieBreak),
    [rawPartyIds, syncedFormation, leaderTieBreak]
  );

  const charMap = useMemo(() => new Map(characters.map(c => [c.id, c])), [characters]);
  const recruitedList = useMemo(
    () => getRecruitedMenuCharacters(characters, rpgState.companions).filter(c => !c.isPlayer),
    [characters, rpgState.companions]
  );

  const canEnter = partyIds.length > 0 && hasActiveFighter(partyIds, characters);

  const toggleMember = (id: string) => {
    if (!allowSelection || lockedIds.has(id)) return;
    if (rawPartyIds.includes(id)) {
      const nextIds = rawPartyIds.filter(x => x !== id);
      setRawPartyIds(nextIds);
      if (selectedCharId === id) setSelectedCharId(nextIds[0] ?? null);
    } else {
      if (rawPartyIds.length >= MAX_PARTY_SIZE) return;
      const status = rpgState.companions?.[id]?.status;
      if (status !== 'available') return;
      const nextIds = [...rawPartyIds, id];
      setRawPartyIds(nextIds);
      setFormation(prev => ensurePartyFormation(nextIds, characters, prev));
      setSelectedCharId(id);
    }
  };

  const handlePlaceChar = (charId: string, pos: FormationSlotPos) => {
    setFormation(prev => placeInFormation(ensurePartyFormation(rawPartyIds, characters, prev), rawPartyIds, charId, pos));
  };

  return (
    <div className="fixed inset-0 z-[210] bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 md:p-6">
      <OrnateFrame className="w-full max-w-4xl max-h-[90vh] bg-gray-950/95 border border-emerald-700/50 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-gray-800 bg-gray-900/90 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-emerald-950/80 border border-emerald-600/50 flex items-center justify-center text-emerald-300">
              <Users size={18} />
            </div>
            <div>
              <h2 className="text-base md:text-lg font-bold text-white vn-font-serif">
                Party &amp; Formation für „{dungeon.name}“
              </h2>
              <p className="text-[11px] text-gray-400">
                Wähle bis zu {MAX_PARTY_SIZE} Mitglieder und platziere sie auf dem 3×3-Grid. Wer ganz vorne steht, läuft als <b>Vorhut</b> (Scouting-INI).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="p-2 rounded-lg bg-gray-800/80 hover:bg-gray-700 text-gray-300 hover:text-white border border-gray-700 cursor-pointer"
            title="Abbrechen"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Active Party Strip + Interactive 3x3 Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Party Member Cards (click to select for placement) */}
            <div className="lg:col-span-5 space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-emerald-400 flex items-center justify-between">
                <span>Aktive Party ({partyIds.length} / {MAX_PARTY_SIZE})</span>
                <span className="text-[10px] text-gray-400 font-normal normal-case">Anklicken zum Platzieren</span>
              </div>
              <div className="space-y-1.5">
                {partyIds.map((cid, idx) => {
                  const char = charMap.get(cid);
                  if (!char) return null;
                  const isLocked = lockedIds.has(cid);
                  const isPassive = isPassivePartyMember(char);
                  const isSelected = selectedCharId === cid;
                  const pos = syncedFormation[cid];

                  return (
                    <div
                      key={cid}
                      onClick={() => setSelectedCharId(cid)}
                      className={`rounded-xl border p-2 flex items-center gap-2.5 cursor-pointer transition-all ${
                        isSelected
                          ? 'bg-emerald-950/70 border-emerald-400 shadow'
                          : idx === 0
                            ? 'bg-amber-950/30 border-amber-500/60 hover:border-amber-400'
                            : 'bg-gray-900/85 border-gray-700 hover:border-gray-500'
                      }`}
                    >
                      <div className="w-10 h-10 rounded-full bg-gray-800 border border-gray-700 overflow-hidden flex-shrink-0 flex items-center justify-center text-gray-300 font-bold">
                        {char.imageSrc ? (
                          <AsyncImage src={char.imageSrc} alt={char.name} className="w-full h-full object-cover object-top" />
                        ) : (
                          char.name?.[0]?.toUpperCase() || '?'
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-white truncate">{char.name}</span>
                          {idx === 0 && (
                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-950 text-amber-200 border border-amber-500/60 font-bold flex items-center gap-0.5">
                              <Crown size={9} /> Vorhut
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-gray-400 flex items-center gap-2 mt-0.5">
                          {isPassive ? (
                            <span className="text-amber-300 flex items-center gap-0.5"><Sparkles size={10} /> Spark</span>
                          ) : (
                            <span className="text-emerald-300 flex items-center gap-0.5"><Sword size={10} /> Aktiv</span>
                          )}
                          {pos && (
                            <span className="text-cyan-300/80 font-mono">
                              R{pos.row + 1} · {pos.lane === 0 ? 'L' : pos.lane === 1 ? 'M' : 'R'}
                            </span>
                          )}
                        </div>
                      </div>
                      {isLocked ? (
                        <span className="text-[10px] text-indigo-300 p-1" title="Pflichtmitglied">
                          <Lock size={12} />
                        </span>
                      ) : allowSelection ? (
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); toggleMember(cid); }}
                          className="text-gray-400 hover:text-rose-300 p-1 cursor-pointer"
                          title="Aus Party entfernen"
                        >
                          <X size={14} />
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 3x3 Formation Grid */}
            <div className="lg:col-span-7 bg-gray-900/70 border border-gray-800 rounded-xl p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
                  <Grid3x3 size={14} /> 3×3 Kampf-Formation
                </span>
                {selectedCharId && charMap.get(selectedCharId) && (
                  <span className="text-[11px] text-gray-300">
                    Klicke Kachel für <b className="text-emerald-300">{charMap.get(selectedCharId)!.name}</b>
                  </span>
                )}
              </div>
              <FormationGrid
                partyIds={partyIds}
                characters={characters}
                formation={syncedFormation}
                activeCharId={selectedCharId}
                leaderTieBreak={leaderTieBreak}
                onSelectChar={setSelectedCharId}
                onPlaceChar={handlePlaceChar}
                onChangeTieBreak={setLeaderTieBreak}
              />
            </div>
          </div>

          {/* Available & Unavailable Recruited Companions */}
          {allowSelection ? (
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-2.5">
                Rekrutierte Companions ({recruitedList.length})
              </div>
              {recruitedList.length === 0 ? (
                <div className="text-xs text-gray-400 bg-gray-900/60 border border-gray-800 rounded-xl p-4 text-center">
                  Aktuell sind keine weiteren Companions rekrutiert. (Markiere im Charakter-Editor „Startet bereits als Companion“ oder nutze einen Szenen-Effekt „In Gruppe aufnehmen“.)
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {recruitedList.map(c => {
                    const entry = rpgState.companions?.[c.id];
                    const isAvail = entry?.status === 'available';
                    const inParty = rawPartyIds.includes(c.id);
                    const isLocked = lockedIds.has(c.id);
                    const disabled = isLocked || (!inParty && (!isAvail || rawPartyIds.length >= MAX_PARTY_SIZE));

                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => toggleMember(c.id)}
                        disabled={disabled}
                        className={`text-left p-2.5 rounded-xl border flex items-center gap-3 transition-all ${
                          inParty
                            ? 'bg-emerald-950/60 border-emerald-500/80'
                            : isAvail
                              ? 'bg-gray-900/80 border-gray-700 hover:border-gray-500 cursor-pointer'
                              : 'bg-gray-900/40 border-gray-800 opacity-55 cursor-not-allowed'
                        } ${disabled && isAvail && !inParty ? 'opacity-50 cursor-not-allowed' : ''}`}
                      >
                        <div className="w-11 h-11 rounded-full bg-gray-800 border border-gray-700 overflow-hidden flex-shrink-0 flex items-center justify-center text-gray-300 font-bold">
                          {c.imageSrc ? (
                            <AsyncImage src={c.imageSrc} alt={c.name} className="w-full h-full object-cover object-top" />
                          ) : (
                            c.name?.[0]?.toUpperCase() || '?'
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-bold text-white truncate">{c.name}</span>
                            {isLocked ? (
                              <span className="text-[10px] text-indigo-300 flex items-center gap-0.5"><Lock size={10} /> Pflicht</span>
                            ) : inParty ? (
                              <span className="text-[10px] text-emerald-300 font-semibold">✓ Gewählt</span>
                            ) : null}
                          </div>
                          {isAvail ? (
                            <div className="text-[10px] text-emerald-400 mt-0.5">● Verfügbar</div>
                          ) : (
                            <div className="text-[10px] text-amber-300 mt-0.5 flex items-center gap-1 truncate" title={entry?.unavailableReason}>
                              <Clock size={10} className="flex-shrink-0" />
                              <span className="truncate">{entry?.unavailableReason || 'Momentan nicht verfügbar'}</span>
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="text-xs text-indigo-200 bg-indigo-950/40 border border-indigo-700/50 rounded-xl p-3">
              Für diesen Dungeon ist eine feste Party vorgegeben. Du kannst oben im 3×3-Grid noch deine Kampf-Formation &amp; Vorhut anpassen.
            </div>
          )}

          {!canEnter && (
            <div className="text-xs text-amber-200 bg-amber-950/60 border border-amber-600/60 rounded-xl p-3 flex items-center gap-2">
              <AlertTriangle size={15} className="text-amber-400 flex-shrink-0" />
              <span>Die Party benötigt mindestens <b>einen aktiven Kämpfer</b>, um den Dungeon zu betreten.</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-gray-800 bg-gray-900/90 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-200 text-xs font-semibold border border-gray-700 cursor-pointer"
          >
            Abbrechen
          </button>
          <button
            type="button"
            disabled={!canEnter}
            onClick={() => onConfirm(partyIds, syncedFormation, leaderTieBreak)}
            className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-gray-700 disabled:text-gray-400 disabled:cursor-not-allowed text-white text-xs font-bold flex items-center gap-2 shadow-lg transition-colors cursor-pointer"
          >
            <Play size={14} fill="currentColor" /> Dungeon betreten
          </button>
        </div>
      </OrnateFrame>
    </div>
  );
};
