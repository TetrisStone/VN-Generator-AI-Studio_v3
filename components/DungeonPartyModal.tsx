import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Crown,
  Lock,
  Play,
  Sparkles,
  Sword,
  Users,
  X,
  Clock,
  AlertTriangle,
} from 'lucide-react';
import type { Character, DungeonProject, RPGState } from '../types';
import {
  MAX_PARTY_SIZE,
  buildInitialDungeonParty,
  getRecruitedMenuCharacters,
  hasActiveFighter,
  isPassivePartyMember,
  movePartySlot,
} from '../utils/companions';
import { AsyncImage } from './ui/AsyncImage';
import { OrnateFrame } from './ui/Ornate';

interface DungeonPartyModalProps {
  dungeon: DungeonProject;
  characters: Character[];
  rpgState: RPGState;
  onConfirm: (partyCharacterIds: string[]) => void;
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

  const [partyIds, setPartyIds] = useState<string[]>(initial.partyIds);
  const lockedIds = initial.lockedIds;
  const allowSelection = dungeon.allowPartySelection !== false;

  const charMap = useMemo(() => new Map(characters.map(c => [c.id, c])), [characters]);
  const recruitedList = useMemo(
    () => getRecruitedMenuCharacters(characters, rpgState.companions).filter(c => !c.isPlayer),
    [characters, rpgState.companions]
  );

  const canEnter = partyIds.length > 0 && hasActiveFighter(partyIds, characters);

  const toggleMember = (id: string) => {
    if (!allowSelection || lockedIds.has(id)) return;
    if (partyIds.includes(id)) {
      setPartyIds(prev => prev.filter(x => x !== id));
    } else {
      if (partyIds.length >= MAX_PARTY_SIZE) return;
      const status = rpgState.companions?.[id]?.status;
      if (status !== 'available') return;
      setPartyIds(prev => [...prev, id]);
    }
  };

  const handleMove = (index: number, delta: -1 | 1) => {
    setPartyIds(prev => movePartySlot(prev, index, delta));
  };

  return (
    <div className="fixed inset-0 z-[210] bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 md:p-6">
      <OrnateFrame className="w-full max-w-4xl max-h-[88vh] bg-gray-950/95 border border-emerald-700/50 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-gray-800 bg-gray-900/90 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-emerald-950/80 border border-emerald-600/50 flex items-center justify-center text-emerald-300">
              <Users size={18} />
            </div>
            <div>
              <h2 className="text-base md:text-lg font-bold text-white vn-font-serif">
                Party für „{dungeon.name}“ zusammenstellen
              </h2>
              <p className="text-[11px] text-gray-400">
                Wähle bis zu {MAX_PARTY_SIZE} Mitglieder und lege mit ← / → fest, wer auf <b>Slot 1</b> vorne läuft.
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
          {/* 4 Party Slots in Marching Order */}
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-emerald-400 mb-2.5 flex items-center justify-between">
              <span>Aktive Party &amp; Marschreihenfolge ({partyIds.length} / {MAX_PARTY_SIZE})</span>
              <span className="text-[11px] text-amber-300 font-normal normal-case flex items-center gap-1">
                <Crown size={12} /> Slot 1 = Steuerbarer 3D-Anführer
              </span>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {Array.from({ length: MAX_PARTY_SIZE }, (_, slotIdx) => {
                const cid = partyIds[slotIdx];
                const char = cid ? charMap.get(cid) : undefined;
                const isLocked = cid ? lockedIds.has(cid) : false;
                const isPassive = char ? isPassivePartyMember(char) : false;

                if (!char) {
                  return (
                    <div
                      key={slotIdx}
                      className="rounded-xl border border-dashed border-gray-700/80 bg-gray-900/30 p-3 flex flex-col items-center justify-center min-h-[168px] text-center text-gray-600"
                    >
                      <div className="text-xs font-mono uppercase">Slot {slotIdx + 1}</div>
                      <div className="text-[11px] mt-1">Freier Platz</div>
                    </div>
                  );
                }

                return (
                  <div
                    key={char.id}
                    className={`rounded-xl border p-2.5 flex flex-col justify-between min-h-[168px] relative ${
                      slotIdx === 0
                        ? 'bg-amber-950/25 border-amber-500/60 shadow-lg'
                        : 'bg-gray-900/85 border-emerald-700/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 mb-1.5">
                      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded flex items-center gap-1 ${
                        slotIdx === 0
                          ? 'bg-amber-950/90 text-amber-200 border border-amber-500/60'
                          : 'bg-gray-800 text-gray-300 border border-gray-700'
                      }`}>
                        {slotIdx === 0 ? <><Crown size={10} /> Slot 1</> : `Slot ${slotIdx + 1}`}
                      </span>
                      {isLocked ? (
                        <span className="text-[10px] text-indigo-300 flex items-center gap-0.5" title="Pflichtmitglied">
                          <Lock size={11} />
                        </span>
                      ) : allowSelection ? (
                        <button
                          type="button"
                          onClick={() => toggleMember(char.id)}
                          className="text-gray-400 hover:text-rose-300 p-0.5 cursor-pointer"
                          title="Aus Party entfernen"
                        >
                          <X size={13} />
                        </button>
                      ) : null}
                    </div>

                    <div className="h-24 rounded-lg bg-black/50 border border-gray-800 overflow-hidden flex items-end justify-center mb-2">
                      {char.imageSrc ? (
                        <AsyncImage src={char.imageSrc} alt={char.name} className="max-h-full w-auto object-contain object-bottom" />
                      ) : (
                        <span className="m-auto text-2xl font-bold text-gray-600">{char.name?.[0]?.toUpperCase() || '?'}</span>
                      )}
                    </div>

                    <div className="text-center mb-2">
                      <div className="text-xs font-bold text-white truncate">{char.name}</div>
                      <div className="text-[10px] text-gray-400 flex items-center justify-center gap-1 mt-0.5">
                        {isPassive ? (
                          <span className="text-amber-300 flex items-center gap-0.5"><Sparkles size={10} /> Passiv</span>
                        ) : (
                          <span className="text-emerald-300 flex items-center gap-0.5"><Sword size={10} /> Aktiv</span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleMove(slotIdx, -1)}
                        disabled={slotIdx === 0}
                        className="px-2 py-0.5 rounded bg-gray-800 hover:bg-gray-700 disabled:opacity-30 text-gray-200 border border-gray-700 text-[10px] cursor-pointer"
                        title="Nach vorne"
                      >
                        <ArrowLeft size={11} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMove(slotIdx, 1)}
                        disabled={slotIdx >= partyIds.length - 1}
                        className="px-2 py-0.5 rounded bg-gray-800 hover:bg-gray-700 disabled:opacity-30 text-gray-200 border border-gray-700 text-[10px] cursor-pointer"
                        title="Nach hinten"
                      >
                        <ArrowRight size={11} />
                      </button>
                    </div>
                  </div>
                );
              })}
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
                    const inParty = partyIds.includes(c.id);
                    const isLocked = lockedIds.has(c.id);
                    const disabled = isLocked || (!inParty && (!isAvail || partyIds.length >= MAX_PARTY_SIZE));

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
              Für diesen Dungeon ist eine feste Party vorgegeben. Du kannst oben noch die Marschreihenfolge (Slot 1–4) anpassen.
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
            onClick={() => onConfirm(partyIds)}
            className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-gray-700 disabled:text-gray-400 disabled:cursor-not-allowed text-white text-xs font-bold flex items-center gap-2 shadow-lg transition-colors cursor-pointer"
          >
            <Play size={14} fill="currentColor" /> Dungeon betreten
          </button>
        </div>
      </OrnateFrame>
    </div>
  );
};
