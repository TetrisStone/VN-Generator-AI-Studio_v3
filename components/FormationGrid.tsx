import React from 'react';
import { Crown, Eye, Sparkles } from 'lucide-react';
import type { Character, FormationSlotPos } from '../types';
import { resolveHeroStats, resolveSparkStats } from '../battle/stats';
import { deriveMarchingOrderFromFormation, isPassivePartyMember } from '../utils/companions';
import { AsyncImage } from './ui/AsyncImage';

interface FormationGridProps {
  partyIds: string[];
  characters: Character[];
  formation: Record<string, FormationSlotPos>;
  activeCharId: string | null;
  leaderTieBreak?: string;
  onSelectChar?: (charId: string) => void;
  onPlaceChar: (charId: string, pos: FormationSlotPos) => void;
  onChangeTieBreak: (charId: string) => void;
  compact?: boolean;
}

const ROW_LABELS = [
  { row: 0, title: 'Reihe 1 (Vorne)', pct: '55 %' },
  { row: 1, title: 'Reihe 2 (Mitte)', pct: '30 %' },
  { row: 2, title: 'Reihe 3 (Hinten)', pct: '15 %' },
];

const LANE_LABELS = ['Links', 'Mitte', 'Rechts'];

export const FormationGrid: React.FC<FormationGridProps> = ({
  partyIds,
  characters,
  formation,
  activeCharId,
  leaderTieBreak,
  onSelectChar,
  onPlaceChar,
  onChangeTieBreak,
  compact = false,
}) => {
  const charMap = new Map(characters.map(c => [c.id, c]));
  const { orderedIds, tiedFrontIds } = deriveMarchingOrderFromFormation(partyIds, formation, leaderTieBreak);
  const leaderId = orderedIds[0];
  const leaderChar = leaderId ? charMap.get(leaderId) : undefined;
  const leaderIni = leaderChar
    ? (isPassivePartyMember(leaderChar)
        ? resolveSparkStats(leaderChar.battleStats).ini
        : resolveHeroStats(leaderChar.battleStats).ini)
    : 0;

  const activeInParty = !!activeCharId && partyIds.includes(activeCharId);

  const occupantAt = (row: number, lane: number): string | undefined =>
    partyIds.find(id => formation[id]?.row === row && formation[id]?.lane === lane);

  return (
    <div className="space-y-2.5">
      {/* Enemy direction & scouting leader readout */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="text-orange-300/90 font-semibold uppercase tracking-wider text-[10px]">
          ▲ Gegner-Seite ▲
        </span>
        {leaderChar && (
          <span className="text-amber-200 bg-amber-950/60 border border-amber-500/40 px-2 py-0.5 rounded-full flex items-center gap-1 text-[10px]">
            <Crown size={10} className="text-amber-400" />
            Vorhut: <b>{leaderChar.name}</b>
            <span className="text-amber-300/80 flex items-center gap-0.5 ml-1" title="Sichtweite im Dungeon (INI)">
              <Eye size={10} /> INI {leaderIni}
            </span>
          </span>
        )}
      </div>

      {/* Column headers */}
      <div className="grid grid-cols-[96px_1fr_1fr_1fr] gap-1.5 items-center">
        <div />
        {LANE_LABELS.map(label => (
          <div key={label} className="text-center text-[10px] font-bold uppercase tracking-wider text-gray-500">
            {label}
          </div>
        ))}
      </div>

      {/* 3x3 Grid */}
      <div className="space-y-1.5">
        {ROW_LABELS.map(({ row, title, pct }) => (
          <div key={row} className="grid grid-cols-[96px_1fr_1fr_1fr] gap-1.5 items-stretch">
            <div className="flex flex-col justify-center pr-1 text-right">
              <span className="text-[10px] font-bold text-gray-300 leading-tight">{title}</span>
              <span className="text-[9px] text-gray-500 font-mono">Ziel-Gewicht {pct}</span>
            </div>

            {[0, 1, 2].map(lane => {
              const occId = occupantAt(row, lane);
              const occ = occId ? charMap.get(occId) : undefined;
              const isSelectedOcc = !!occId && occId === activeCharId;
              const orderIdx = occId ? orderedIds.indexOf(occId) : -1;
              const isLeader = orderIdx === 0;
              const isPassive = occ ? isPassivePartyMember(occ) : false;

              const handleTileClick = () => {
                if (activeInParty && activeCharId) {
                  if (occId === activeCharId) return;
                  onPlaceChar(activeCharId, { row, lane });
                } else if (occId && onSelectChar) {
                  onSelectChar(occId);
                }
              };

              return (
                <button
                  key={`${row}-${lane}`}
                  type="button"
                  onClick={handleTileClick}
                  disabled={!activeInParty && !occId}
                  title={
                    activeInParty && activeCharId
                      ? occ
                        ? `Mit ${occ.name} Plätze tauschen`
                        : `Auf Reihe ${row + 1} (${LANE_LABELS[lane]}) stellen`
                      : occ
                        ? `${occ.name} auswählen`
                        : 'Wähle zuerst ein Party-Mitglied'
                  }
                  className={`rounded-lg border transition-all flex flex-col items-center justify-center relative px-1.5 ${
                    compact ? 'h-14' : 'h-16'
                  } ${
                    isSelectedOcc
                      ? 'bg-emerald-950/80 border-emerald-400 shadow-[0_0_12px_rgba(16,185,129,0.3)]'
                      : occ
                        ? isLeader
                          ? 'bg-amber-950/50 border-amber-500/70 hover:border-amber-300 cursor-pointer'
                          : 'bg-gray-900/90 border-cyan-700/60 hover:border-cyan-400 cursor-pointer'
                        : activeInParty
                          ? 'bg-gray-950/60 border-dashed border-gray-700 hover:border-emerald-500/70 hover:bg-emerald-950/25 cursor-pointer'
                          : 'bg-gray-950/40 border-dashed border-gray-800 opacity-50 cursor-default'
                  }`}
                >
                  {occ ? (
                    <>
                      <div className="flex items-center gap-1.5 max-w-full">
                        <div className="w-6 h-6 rounded-full bg-gray-800 border border-gray-600 overflow-hidden flex-shrink-0 flex items-center justify-center text-[10px] font-bold text-gray-200">
                          {occ.imageSrc ? (
                            <AsyncImage src={occ.imageSrc} alt={occ.name} className="w-full h-full object-cover object-top" />
                          ) : (
                            occ.name?.[0]?.toUpperCase() || '?'
                          )}
                        </div>
                        <span className="text-[11px] font-bold text-white truncate max-w-[72px]">
                          {occ.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 mt-0.5 text-[9px]">
                        {isLeader ? (
                          <span className="text-amber-300 font-bold flex items-center gap-0.5">
                            <Crown size={9} /> Vorhut
                          </span>
                        ) : (
                          <span className="text-gray-400 font-mono">#{orderIdx + 1}</span>
                        )}
                        {isPassive && <Sparkles size={9} className="text-amber-300" />}
                      </div>
                    </>
                  ) : (
                    <span className="text-[10px] text-gray-600">
                      {activeInParty ? '+ Hierher' : '—'}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      {/* Left/Right tie-break selector when frontmost row has no center occupant */}
      {tiedFrontIds.length >= 2 && (
        <div className="bg-amber-950/40 border border-amber-600/50 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="text-amber-200">
            <b>Gleichstand vorne:</b> Wer läuft im Dungeon als Vorhut (Scouting-INI)?
          </span>
          <div className="flex items-center gap-1.5">
            {tiedFrontIds.map(id => {
              const c = charMap.get(id);
              if (!c) return null;
              const isChosen = orderedIds[0] === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onChangeTieBreak(id)}
                  className={`px-2 py-0.5 rounded border text-[11px] font-semibold transition-colors cursor-pointer ${
                    isChosen
                      ? 'bg-amber-500 text-black border-amber-300'
                      : 'bg-gray-900 text-gray-200 border-gray-600 hover:border-amber-400'
                  }`}
                >
                  {isChosen ? '★ ' : ''}{c.name}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
