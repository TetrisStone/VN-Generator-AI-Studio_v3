import React, { useState } from 'react';
import { Film, Plus, Skull, Sparkles, Trash2 } from 'lucide-react';
import type { AssetItem, BattleVideoConfig, VideoContentRating } from '../../types';
import { getVideoAssetRating, resolveVideoAssetName } from '../../utils/assetUtils';
import { AssetSelectorModal } from '../AssetSelectorModal';

interface BattleVideoEditorSectionProps {
  value?: BattleVideoConfig;
  assets?: AssetItem[];
  onChange: (next: BattleVideoConfig | undefined) => void;
}

type PickerTarget = {
  category: 'rg18' | 'explicit';
  role: 'executer' | 'victim';
};

function cleanBattleVideos(cfg: BattleVideoConfig): BattleVideoConfig | undefined {
  const rg18Exec = (cfg.rg18?.executer ?? []).filter(Boolean);
  const rg18Vic = (cfg.rg18?.victim ?? []).filter(Boolean);
  const expExec = (cfg.explicit?.executer ?? []).filter(Boolean);
  const expVic = (cfg.explicit?.victim ?? []).filter(Boolean);

  const out: BattleVideoConfig = {};
  if (rg18Exec.length || rg18Vic.length) {
    out.rg18 = {
      ...(rg18Exec.length ? { executer: rg18Exec } : {}),
      ...(rg18Vic.length ? { victim: rg18Vic } : {}),
    };
  }
  if (expExec.length || expVic.length) {
    out.explicit = {
      ...(expExec.length ? { executer: expExec } : {}),
      ...(expVic.length ? { victim: expVic } : {}),
    };
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export const BattleVideoEditorSection: React.FC<BattleVideoEditorSectionProps> = ({
  value,
  assets = [],
  onChange,
}) => {
  const [picker, setPicker] = useState<PickerTarget | null>(null);

  const getList = (category: 'rg18' | 'explicit', role: 'executer' | 'victim'): string[] =>
    value?.[category]?.[role] ?? [];

  const addVideo = (category: 'rg18' | 'explicit', role: 'executer' | 'victim', ref: string) => {
    const current = getList(category, role);
    if (current.includes(ref)) return;
    const next: BattleVideoConfig = {
      ...value,
      [category]: {
        ...(value?.[category] || {}),
        [role]: [...current, ref],
      },
    };
    onChange(cleanBattleVideos(next));
  };

  const removeVideo = (category: 'rg18' | 'explicit', role: 'executer' | 'victim', ref: string) => {
    const current = getList(category, role).filter(r => r !== ref);
    const next: BattleVideoConfig = {
      ...value,
      [category]: {
        ...(value?.[category] || {}),
        [role]: current,
      },
    };
    onChange(cleanBattleVideos(next));
  };

  const toggleVideo = (category: 'rg18' | 'explicit', role: 'executer' | 'victim', ref: string) => {
    const current = getList(category, role);
    if (current.includes(ref)) {
      removeVideo(category, role, ref);
    } else {
      addVideo(category, role, ref);
    }
  };

  const renderRoleList = (
    category: 'rg18' | 'explicit',
    role: 'executer' | 'victim',
    roleLabel: string,
    accent: 'amber' | 'rose'
  ) => {
    const list = getList(category, role);
    const btnCls =
      accent === 'amber'
        ? 'bg-amber-950/60 hover:bg-amber-800/80 border-amber-600/50 text-amber-200'
        : 'bg-rose-950/60 hover:bg-rose-800/80 border-rose-600/50 text-rose-200';

    return (
      <div className="bg-gray-950/80 border border-gray-800 rounded-lg p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wide text-gray-300">
            {roleLabel} <span className="text-gray-500 font-mono">({list.length})</span>
          </span>
          <button
            type="button"
            onClick={() => setPicker({ category, role })}
            className={`px-2 py-1 rounded border text-[10px] font-semibold flex items-center gap-1 transition-colors ${btnCls}`}
          >
            <Plus size={11} /> Videos wählen
          </button>
        </div>

        {list.length === 0 ? (
          <div className="text-[11px] text-gray-500 italic">Keine Videos zugewiesen</div>
        ) : (
          <div className="space-y-1 max-h-52 overflow-y-auto pr-0.5">
            {list.map(ref => {
              const name = resolveVideoAssetName(ref, assets);
              const rating: VideoContentRating = getVideoAssetRating(ref, assets);
              return (
                <div
                  key={ref}
                  className="flex items-center justify-between gap-2 bg-gray-900 border border-gray-800 rounded px-2 py-1 text-xs"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Film size={12} className={accent === 'amber' ? 'text-amber-400 shrink-0' : 'text-rose-400 shrink-0'} />
                    <span className="text-gray-200 truncate" title={name}>
                      {name}
                    </span>
                    {rating !== category && (
                      <span
                        className="text-[9px] px-1 py-0.5 rounded bg-gray-800 text-gray-400 font-mono shrink-0"
                        title="Video-Tag in den Assets weicht von dieser Kategorie ab"
                      >
                        {rating}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => removeVideo(category, role, ref)}
                    className="p-1 text-gray-400 hover:text-red-400 rounded transition-colors shrink-0"
                    title="Aus Liste entfernen"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="bg-gray-900/75 border border-gray-700/80 rounded-xl p-4 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h4 className="text-xs font-bold uppercase tracking-wider text-rose-300 flex items-center gap-1.5">
            <Film size={14} /> Kampf-Finisher Videos (RG 18 &amp; Explicit)
          </h4>
          <p className="text-[11px] text-gray-400 mt-0.5">
            Abgespielt werden nur Videos, die beim Angreifer unter <strong>Executer</strong> und gleichzeitig beim Opfer unter <strong>Victim</strong> hinterlegt sind (Zufall bei mehreren Treffern).
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {/* RG 18 -> Execute */}
        <div className="bg-amber-950/15 border border-amber-700/40 rounded-lg p-3 space-y-2.5">
          <div className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
            <Skull size={14} /> RG 18 — Execute
          </div>
          {renderRoleList('rg18', 'executer', 'Als Executer', 'amber')}
          {renderRoleList('rg18', 'victim', 'Als Victim', 'amber')}
        </div>

        {/* Explicit -> Finish */}
        <div className="bg-rose-950/15 border border-rose-700/40 rounded-lg p-3 space-y-2.5">
          <div className="text-xs font-bold text-rose-300 flex items-center gap-1.5">
            <Sparkles size={14} /> Explicit — Finish
          </div>
          {renderRoleList('explicit', 'executer', 'Als Executer', 'rose')}
          {renderRoleList('explicit', 'victim', 'Als Victim', 'rose')}
        </div>
      </div>

      {picker && (
        <AssetSelectorModal
          assets={assets}
          categoryFilter="video"
          initialVideoRating={picker.category}
          selectedRefs={getList(picker.category, picker.role)}
          multiSelect
          title={`${picker.category === 'rg18' ? 'RG 18 (Execute)' : 'Explicit (Finish)'} — ${
            picker.role === 'executer' ? 'Als Executer' : 'Als Victim'
          }`}
          onSelect={(asset) => {
            if (asset.fileUrl) {
              addVideo(picker.category, picker.role, asset.fileUrl);
            }
          }}
          onToggleSelect={(asset) => {
            if (asset.fileUrl) {
              toggleVideo(picker.category, picker.role, asset.fileUrl);
            }
          }}
          onClose={() => setPicker(null)}
        />
      )}
    </div>
  );
};
