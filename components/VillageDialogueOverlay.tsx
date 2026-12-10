import React, { useEffect, useRef, useState } from 'react';
import {
  Chapter,
  Character,
  CharacterEmotion,
  ChatMessage,
  DungeonNpcPlacement,
  RelationshipKeyMoment,
  StoryLogEntry,
  WorldInfo,
} from '../types';
import { generateGameTurn, GameTurnMode } from '../services/geminiService';
import { buildVillageChatContext } from '../utils/dungeonEvents';
import { parseDialogueSegments } from '../utils/vnStage';
import { useDialogueTypewriter } from '../utils/useDialogueTypewriter';
import { AsyncImage } from './ui/AsyncImage';
import { RigbyCharacterCanvas } from './ui/RigbyCharacterCanvas';
import {
  ChevronRight,
  Heart,
  History,
  Loader2,
  MessageSquare,
  RotateCcw,
  Send,
  Sparkles,
  X,
} from 'lucide-react';

const KEY_MOMENT_THRESHOLD = 5;

export type VillageDialogueSession =
  | {
      kind: 'bark';
      speakerName: string;
      speakerColor?: string;
      portraitSrc?: string | null;
      lines: string[];
    }
  | {
      kind: 'ai_chat';
      npc: DungeonNpcPlacement;
      character?: Character;
      speakerName: string;
      speakerRole?: string;
      speakerColor?: string;
      portraitSrc?: string | null;
    };

export interface VillageDialogueOverlayProps {
  session: VillageDialogueSession;
  characters: Character[];
  worldInfo?: WorldInfo;
  chapters?: Chapter[];
  storyLog?: StoryLogEntry[];
  dungeonName: string;
  sectionName: string;
  /** Per-NPC chat history persisted for the duration of the village visit */
  initialHistory?: ChatMessage[];
  onHistoryChange?: (npcId: string, history: ChatMessage[]) => void;
  onCharacterUpdate?: (updatedChar: Character) => void;
  onClose: () => void;
}

function renderFormattedDialogue(text: string, isPlayer = false) {
  const segments = parseDialogueSegments(text, { parseThoughts: isPlayer });
  return segments.map((seg, i) => {
    if (seg.type === 'action') {
      return (
        <span key={i} className="italic text-amber-200/85">
          *{seg.text}*
        </span>
      );
    }
    if (seg.type === 'thought') {
      return (
        <span key={i} className="italic text-sky-300/85">
          ({seg.text})
        </span>
      );
    }
    return <React.Fragment key={i}>{seg.text}</React.Fragment>;
  });
}

export const VillageDialogueOverlay: React.FC<VillageDialogueOverlayProps> = ({
  session,
  characters,
  worldInfo,
  chapters = [],
  storyLog = [],
  dungeonName,
  sectionName,
  initialHistory = [],
  onHistoryChange,
  onCharacterUpdate,
  onClose,
}) => {
  // Bark mode state
  const [barkIndex, setBarkIndex] = useState(0);

  // AI chat mode state
  const [history, setHistory] = useState<ChatMessage[]>(initialHistory);
  const [userInput, setUserInput] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [lastError, setLastError] = useState<{
    message: string;
    mode: GameTurnMode;
    input: string;
    baseHistory: ChatMessage[];
  } | null>(null);
  const [notifications, setNotifications] = useState<
    Array<{ id: string; text: string; type: 'good' | 'bad' }>
  >([]);

  const inputRef = useRef<HTMLInputElement>(null);
  const historyScrollRef = useRef<HTMLDivElement>(null);

  // Typewriter reveal state (drives Rigby2D Track-1 `talk` during new lines)
  const [typingTarget, setTypingTarget] = useState<{ key: string; text: string } | null>(null);
  const typewriter = useDialogueTypewriter({
    targetKey: typingTarget?.key ?? null,
    text: typingTarget?.text ?? '',
  });
  const isTypingRef = useRef(false);
  const finishNowRef = useRef(typewriter.finishNow);
  isTypingRef.current = typewriter.isTyping;
  finishNowRef.current = typewriter.finishNow;

  // Reset state whenever the session target changes
  useEffect(() => {
    setBarkIndex(0);
    setHistory(initialHistory);
    setUserInput('');
    setIsProcessing(false);
    setShowHistory(false);
    setLastError(null);
    if (session.kind === 'bark') {
      const firstLine = session.lines[0] || '';
      setTypingTarget(firstLine ? { key: `bark_0_${Date.now()}`, text: firstLine } : null);
    } else {
      setTypingTarget(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  useEffect(() => {
    if (session.kind === 'ai_chat' && !isProcessing) {
      inputRef.current?.focus();
    }
  }, [session, isProcessing]);

  useEffect(() => {
    if (showHistory && historyScrollRef.current) {
      historyScrollRef.current.scrollTop = historyScrollRef.current.scrollHeight;
    }
  }, [showHistory, history]);

  const addNotification = (text: string, type: 'good' | 'bad') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setNotifications(prev => [...prev, { id, text, type }]);
    setTimeout(() => {
      setNotifications(prev => prev.filter(n => n.id !== id));
    }, 4500);
  };

  // Keyboard handling inside the overlay
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (session.kind === 'bark') {
        if (e.key === ' ' || e.key === 'Enter' || e.key === 'e' || e.key === 'E') {
          e.preventDefault();
          e.stopPropagation();
          if (isTypingRef.current) {
            finishNowRef.current();
            return;
          }
          setBarkIndex(prev => {
            if (prev + 1 >= session.lines.length) {
              onClose();
              return prev;
            }
            const nextIdx = prev + 1;
            const nextLine = session.lines[nextIdx] || '';
            setTypingTarget(nextLine ? { key: `bark_${nextIdx}_${Date.now()}`, text: nextLine } : null);
            return nextIdx;
          });
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [session, onClose]);

  // Live project character lookup (reflects relationship updates immediately)
  const liveCharacter =
    session.kind === 'ai_chat' && session.npc.characterId
      ? characters.find(c => c.id === session.npc.characterId) ?? session.character
      : undefined;

  // Latest NPC message & emotion for portrait switching
  const lastModelMsg = [...history].reverse().find(m => m.sender === 'model');
  const currentEmotion: CharacterEmotion = lastModelMsg?.emotion || 'idle';

  const activePortraitSrc = (() => {
    if (session.kind === 'bark') return session.portraitSrc ?? null;
    if (liveCharacter) {
      if (currentEmotion !== 'idle' && liveCharacter.emotions?.[currentEmotion]) {
        return liveCharacter.emotions[currentEmotion] ?? liveCharacter.imageSrc;
      }
      return liveCharacter.imageSrc ?? null;
    }
    return session.portraitSrc ?? null;
  })();

  const sendTurn = async (mode: GameTurnMode, textInput: string, baseHist: ChatMessage[]) => {
    if (session.kind !== 'ai_chat' || isProcessing) return;
    setIsProcessing(true);
    setLastError(null);
    setTypingTarget(null);

    const nextHist =
      mode === 'player_input' && textInput.trim()
        ? [...baseHist, { sender: 'user' as const, text: textInput.trim(), timestamp: Date.now() }]
        : [...baseHist];

    setHistory(nextHist);
    onHistoryChange?.(session.npc.id, nextHist);

    try {
      const ctx = buildVillageChatContext({
        npc: session.npc,
        allCharacters: characters,
        dungeonName,
        sectionName,
        fallbackName: session.speakerName,
      });

      const aiResponse = await generateGameTurn(
        mode === 'player_input' ? textInput.trim() : '',
        baseHist,
        ctx.scene,
        ctx.characters,
        worldInfo,
        chapters[0],
        storyLog,
        undefined,
        mode
      );

      if (aiResponse?.isError) {
        setLastError({
          message: aiResponse.errorMessage || 'Antwort konnte nicht generiert werden.',
          mode,
          input: textInput,
          baseHistory: baseHist,
        });
        setIsProcessing(false);
        return;
      }

      const newMessages: ChatMessage[] = (aiResponse.characterResponses || []).map(res => ({
        sender: 'model' as const,
        characterId: res.characterId || ctx.activeCharacterId,
        emotion: res.emotion || 'idle',
        text: res.text,
        timestamp: Date.now(),
      }));

      const updatedHist = [...nextHist, ...newMessages];
      setHistory(updatedHist);
      onHistoryChange?.(session.npc.id, updatedHist);

      const newestModel = newMessages[newMessages.length - 1];
      if (newestModel?.text) {
        setTypingTarget({
          key: `village_${newestModel.timestamp}_${newestModel.text.length}`,
          text: newestModel.text,
        });
      }

      // Apply relationship updates for project characters with relationship system enabled
      if (aiResponse?.relationshipUpdates && aiResponse.relationshipUpdates.length > 0 && onCharacterUpdate) {
        aiResponse.relationshipUpdates.forEach(update => {
          const char = characters.find(c => c.id === update.characterId);
          if (char && char.relationship && char.relationship.enabled) {
            const newVal = (char.relationship.currentValue || 0) + update.change;
            let newKeyMoments = char.relationship.keyMoments ? [...char.relationship.keyMoments] : [];
            if (Math.abs(update.change) >= KEY_MOMENT_THRESHOLD) {
              const emotionalTone: 'positive' | 'negative' | 'neutral' =
                update.change > 0 ? 'positive' : update.change < 0 ? 'negative' : 'neutral';
              const newMoment: RelationshipKeyMoment = {
                id:
                  typeof crypto !== 'undefined' && crypto.randomUUID
                    ? crypto.randomUUID()
                    : `km_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                timestamp: Date.now(),
                description: update.reason || '',
                impact: update.change,
                emotionalTone,
                sceneName: ctx.scene.name,
              };
              newKeyMoments = [...newKeyMoments, newMoment].slice(-10);
            }

            onCharacterUpdate({
              ...char,
              relationship: {
                ...char.relationship,
                currentValue: newVal,
                keyMoments: newKeyMoments,
              },
            });
            const sign = update.change > 0 ? '+' : '';
            addNotification(
              `${char.name}: Beziehung ${sign}${update.change}${update.reason ? ` (${update.reason})` : ''}`,
              update.change >= 0 ? 'good' : 'bad'
            );
          }
        });
      }
    } catch (err: any) {
      setLastError({
        message: err?.message || 'Fehler bei der Verbindung zur KI.',
        mode,
        input: textInput,
        baseHistory: baseHist,
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (session.kind !== 'ai_chat' || isProcessing) return;
    const trimmed = userInput.trim();
    if (!trimmed) {
      // Empty enter triggers an opening greeting / NPC continuation
      void sendTurn('continue', '', history);
      return;
    }
    setUserInput('');
    void sendTurn('player_input', trimmed, history);
  };

  const handleResetChat = () => {
    if (session.kind !== 'ai_chat' || isProcessing) return;
    setHistory([]);
    setLastError(null);
    onHistoryChange?.(session.npc.id, []);
  };

  const speakerColor = session.speakerColor || '#38bdf8';

  return (
    <div
      className="fixed inset-x-0 bottom-0 z-40 pointer-events-none flex flex-col items-center px-3 sm:px-6 pb-4 sm:pb-6"
      role="dialog"
      aria-label={`Gespräch mit ${session.speakerName}`}
    >
      {/* Relationship update toasts */}
      {notifications.length > 0 && (
        <div className="mb-2 flex flex-col items-center gap-1.5 pointer-events-none">
          {notifications.map(n => (
            <div
              key={n.id}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border shadow-lg backdrop-blur-md flex items-center gap-1.5 ${
                n.type === 'good'
                  ? 'bg-emerald-950/90 border-emerald-500/70 text-emerald-200'
                  : 'bg-rose-950/90 border-rose-500/70 text-rose-200'
              }`}
            >
              <Heart size={12} className="shrink-0" />
              <span>{n.text}</span>
            </div>
          ))}
        </div>
      )}

      {/* Optional compact chat history drawer above the RPG box */}
      {session.kind === 'ai_chat' && showHistory && history.length > 0 && (
        <div
          ref={historyScrollRef}
          className="pointer-events-auto w-full max-w-4xl mb-2 max-h-56 overflow-y-auto bg-gray-950/95 backdrop-blur-md border border-gray-700/80 rounded-2xl p-3.5 shadow-2xl space-y-2 text-xs"
        >
          <div className="flex items-center justify-between border-b border-gray-800 pb-1.5 mb-1">
            <span className="font-bold uppercase tracking-wider text-gray-400 text-[10px]">
              Gesprächsverlauf ({history.length})
            </span>
            <button
              type="button"
              onClick={() => setShowHistory(false)}
              className="text-gray-400 hover:text-white"
            >
              <X size={13} />
            </button>
          </div>
          {history.map((m, idx) => (
            <div
              key={`${m.timestamp}_${idx}`}
              className={`px-2.5 py-1.5 rounded-lg ${
                m.sender === 'user'
                  ? 'bg-emerald-950/50 border border-emerald-800/50 text-emerald-100 ml-8'
                  : 'bg-gray-900/90 border border-gray-800 text-gray-200 mr-8'
              }`}
            >
              <div className="text-[10px] font-bold uppercase tracking-wider mb-0.5 opacity-75">
                {m.sender === 'user' ? 'Du' : session.speakerName}
              </div>
              <div className="leading-relaxed">
                {renderFormattedDialogue(m.text, m.sender === 'user')}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Main RPG Dialogue Container */}
      <div className="pointer-events-auto w-full max-w-4xl relative flex items-end gap-3">
        {/* Character / NPC Portrait (slides in on the left of the RPG box) */}
        {(liveCharacter?.rig2dSrc || activePortraitSrc) && (
          <div className="hidden sm:block w-36 md:w-44 shrink-0 self-end -mb-1 pointer-events-none select-none">
            <div className="relative rounded-2xl overflow-hidden border border-gray-700/80 bg-gray-950/85 shadow-2xl aspect-[3/4]">
              {liveCharacter?.rig2dSrc ? (
                <RigbyCharacterCanvas
                  src={liveCharacter.rig2dSrc}
                  emotion={currentEmotion}
                  isTalking={typewriter.isTalking}
                  emotionMap={liveCharacter.rig2dEmotionMap}
                  talkAnim={liveCharacter.rig2dTalkAnim}
                  scale={liveCharacter.rig2dScale ?? 1}
                  offsetY={liveCharacter.rig2dOffsetY ?? 0}
                  framing="bust"
                  fallbackSrc={activePortraitSrc}
                  alt={session.speakerName}
                  className="w-full h-full"
                />
              ) : activePortraitSrc ? (
                <AsyncImage
                  src={activePortraitSrc}
                  alt={session.speakerName}
                  className="w-full h-full object-cover object-top"
                />
              ) : null}
              {session.kind === 'ai_chat' && currentEmotion !== 'idle' && (
                <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-semibold text-gray-200 capitalize border border-gray-700/70">
                  {currentEmotion}
                </span>
              )}
            </div>
          </div>
        )}

        {/* RPG Text & Prompt Box */}
        <div className="flex-1 min-w-0 bg-gray-950/94 backdrop-blur-xl border border-gray-700/90 rounded-2xl shadow-2xl overflow-hidden">
          {/* Header Bar */}
          <div className="px-4 py-2 bg-gray-900/90 border-b border-gray-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {activePortraitSrc && (
                <div className="sm:hidden w-8 h-8 rounded-full overflow-hidden border border-gray-700 shrink-0">
                  <AsyncImage
                    src={activePortraitSrc}
                    alt={session.speakerName}
                    className="w-full h-full object-cover object-top"
                  />
                </div>
              )}
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: speakerColor }}
              />
              <span className="font-bold text-sm text-white truncate">
                {session.speakerName}
              </span>
              {session.kind === 'ai_chat' && session.speakerRole && (
                <span className="text-[11px] text-gray-400 truncate hidden md:inline">
                  · {session.speakerRole}
                </span>
              )}
              {session.kind === 'ai_chat' && liveCharacter?.relationship?.enabled && (
                <span
                  className="ml-1 px-2 py-0.5 rounded-full bg-rose-950/70 border border-rose-700/60 text-rose-200 text-[10px] font-semibold flex items-center gap-1 shrink-0"
                  title="Aktueller Beziehungswert"
                >
                  <Heart size={10} />
                  {liveCharacter.relationship.currentValue}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {session.kind === 'bark' && session.lines.length > 1 && (
                <span className="text-[11px] font-mono text-gray-400 mr-1">
                  {barkIndex + 1} / {session.lines.length}
                </span>
              )}
              {session.kind === 'ai_chat' && (
                <>
                  {history.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => setShowHistory(h => !h)}
                        className={`px-2 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition-colors ${
                          showHistory
                            ? 'bg-cyan-900/70 border-cyan-500/70 text-cyan-100'
                            : 'bg-gray-800/80 border-gray-700 text-gray-300 hover:text-white'
                        }`}
                        title="Gesprächsverlauf ein-/ausblenden"
                      >
                        <History size={12} />
                        <span className="hidden sm:inline">Verlauf</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleResetChat}
                        disabled={isProcessing}
                        className="p-1.5 rounded-lg bg-gray-800/80 hover:bg-gray-700 border border-gray-700 text-gray-400 hover:text-white transition-colors disabled:opacity-40"
                        title="Gespräch neu starten"
                      >
                        <RotateCcw size={12} />
                      </button>
                    </>
                  )}
                </>
              )}
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg bg-gray-800/80 hover:bg-gray-700 border border-gray-700 text-gray-300 hover:text-white transition-colors"
                title="Schließen (ESC)"
              >
                <X size={14} />
              </button>
            </div>
          </div>

          {/* Body: Bark Mode */}
          {session.kind === 'bark' && (
            <div
              onClick={() => {
                if (typewriter.isTyping) {
                  typewriter.finishNow();
                  return;
                }
                if (barkIndex + 1 >= session.lines.length) onClose();
                else {
                  const nextIdx = barkIndex + 1;
                  const nextLine = session.lines[nextIdx] || '';
                  setBarkIndex(nextIdx);
                  setTypingTarget(nextLine ? { key: `bark_${nextIdx}_${Date.now()}`, text: nextLine } : null);
                }
              }}
              className="px-5 py-4 cursor-pointer select-none min-h-[88px] flex flex-col justify-between gap-3"
            >
              <p className="text-sm sm:text-base text-gray-100 leading-relaxed whitespace-pre-wrap">
                {(() => {
                  const raw = parseDialogueSegments(session.lines[barkIndex] || '');
                  const segs = typewriter.isTyping ? typewriter.sliceSegments(raw) : raw;
                  return segs.map((seg, idx) =>
                    seg.type === 'action' ? (
                      <span key={idx} className="italic text-gray-300/85 text-[0.94em]">
                        *{seg.text}*
                      </span>
                    ) : (
                      <React.Fragment key={idx}>{seg.text}</React.Fragment>
                    )
                  );
                })()}
              </p>
              <div className="flex items-center justify-between text-[11px] text-gray-400">
                <span>Klick / Leertaste / E zum Fortfahren · ESC schließt</span>
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600/90 text-white font-semibold text-xs">
                  {barkIndex + 1 < session.lines.length ? (
                    <>
                      <span>Weiter</span>
                      <ChevronRight size={13} />
                    </>
                  ) : (
                    <span>Schließen</span>
                  )}
                </span>
              </div>
            </div>
          )}

          {/* Body: Free AI RPG Chat Mode */}
          {session.kind === 'ai_chat' && (
            <div className="px-4 py-3.5 space-y-3">
              {/* Current NPC response box */}
              <div className="min-h-[72px] max-h-40 overflow-y-auto pr-1 text-sm sm:text-[15px] text-gray-100 leading-relaxed">
                {isProcessing ? (
                  <div className="flex items-center gap-2 text-cyan-300/90 py-2">
                    <Loader2 size={16} className="animate-spin shrink-0" />
                    <span className="text-xs font-medium">{session.speakerName} überlegt…</span>
                  </div>
                ) : lastError ? (
                  <div className="bg-rose-950/60 border border-rose-700/60 rounded-xl px-3 py-2 text-xs text-rose-200 flex items-center justify-between gap-3">
                    <span>{lastError.message}</span>
                    <button
                      type="button"
                      onClick={() => void sendTurn(lastError.mode, lastError.input, lastError.baseHistory)}
                      className="px-2.5 py-1 rounded-lg bg-rose-700 hover:bg-rose-600 text-white font-semibold shrink-0"
                    >
                      Erneut versuchen
                    </button>
                  </div>
                ) : lastModelMsg ? (
                  <p
                    onClick={() => {
                      if (typewriter.isTyping) typewriter.finishNow();
                    }}
                    className={`whitespace-pre-wrap ${typewriter.isTyping ? 'cursor-pointer' : ''}`}
                  >
                    {(() => {
                      const raw = parseDialogueSegments(lastModelMsg.text);
                      const isTypingLatest =
                        typewriter.isTyping &&
                        !!typingTarget &&
                        typingTarget.text === lastModelMsg.text;
                      const segs = isTypingLatest ? typewriter.sliceSegments(raw) : raw;
                      return segs.map((seg, idx) =>
                        seg.type === 'action' ? (
                          <span key={idx} className="italic text-gray-300/85 text-[0.94em]">
                            *{seg.text}*
                          </span>
                        ) : (
                          <React.Fragment key={idx}>{seg.text}</React.Fragment>
                        )
                      );
                    })()}
                  </p>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-gray-400 text-xs py-1">
                    <span className="flex items-center gap-1.5">
                      <MessageSquare size={14} className="text-cyan-400 shrink-0" />
                      Schreibe etwas an <strong className="text-gray-200">{session.speakerName}</strong> oder lass die Figur das Gespräch eröffnen.
                    </span>
                    <button
                      type="button"
                      onClick={() => void sendTurn('continue', '', history)}
                      className="px-2.5 py-1 rounded-lg bg-cyan-900/70 hover:bg-cyan-700 text-cyan-100 border border-cyan-600/60 font-semibold flex items-center gap-1 transition-colors"
                    >
                      <Sparkles size={12} />
                      <span>Ansprechen</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Prompt Input Form */}
              <form onSubmit={handleSubmit} className="flex items-center gap-2 pt-2 border-t border-gray-800/90">
                <input
                  ref={inputRef}
                  type="text"
                  value={userInput}
                  onChange={e => setUserInput(e.target.value)}
                  disabled={isProcessing}
                  placeholder={`Was möchtest du zu ${session.speakerName} sagen? (Leer + Enter = Weiter)`}
                  className="flex-1 bg-gray-900/90 border border-gray-700 focus:border-cyan-500 rounded-xl px-3.5 py-2 text-xs sm:text-sm text-white placeholder-gray-500 outline-none disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={isProcessing}
                  className="px-3.5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50 shrink-0"
                >
                  <Send size={14} />
                  <span className="hidden sm:inline">Senden</span>
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
