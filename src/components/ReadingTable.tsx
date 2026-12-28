import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Sparkles, Shuffle, Layers, Wand2, RotateCcw, RotateCw, Copy, Download, Save, BookOpen,
  Volume2, VolumeX, Scissors, Check, ChevronLeft, ChevronRight, LayoutGrid, PenLine,
} from 'lucide-react';
import type { LiveTableSnapshot, DeckPool, DrawnCard, ReadingRecord, SpreadId, TopicId } from '@/types/tarot';
import type { CreativeProject, CreativeStage, DrawArchiveItem, TableMode } from '@/types/creative';
import type { BookShelfBundle } from '@/lib/bookshelf';
import type { StudioTab } from './CreativeStudio';
import { BookSwitcher } from './BookSwitcher';
import { ALL_CARDS, CARD_BY_ID } from '@/data/cards';
import { SPREADS, TOPICS, getSpread, findSpread, setCustomSpreadsRegistry } from '@/data/spreads';
import { CustomSpreadEditorModal } from './CustomSpreadEditorModal';
import { createBlankCustomSpread, generateCustomSpreadId, isCustomSpreadId, sanitizeCustomSpread, toCustomSpread, uniqueCustomName } from '@/lib/customSpreads';
import type { SpreadDef } from '@/types/tarot';
import { makeId, randomInt, rollReversed, rollPureReversed, shuffle } from '@/lib/random';
import { playCardSound } from '@/lib/sound';
import { buildOverallReading, formatReadingMarkdown } from '@/lib/interpret';
import { SpreadAiReadingPanel } from './SpreadAiReadingPanel';
import { downloadTextFile, formatSpreadOnly, renderSpreadPngBlob } from '@/lib/exportSpread';
import { useArtMode } from './ArtMode';
import { CreationJournalPanel } from './CreationJournalPanel';
import { TarotCard } from './TarotCard';
import { SpreadBoard } from './SpreadBoard';
import { MIN_BOARD_ZOOM, MAX_BOARD_ZOOM, clampBoardZoom, computeFitZoom } from '@/lib/boardZoom';
import { SpreadMiniDiagram } from './SpreadGeometry';
import { SpreadPickerModal } from './SpreadPickerModal';
import { Astrolabe } from './Astrolabe';
import { Starfield } from './Starfield';
import { useLocalStorage } from '@/hooks/useLocalStorage';
import { TABLE_SESSION_KEY, parseTableSessionRaw, type PersistedTableSession, type TableSanitizeOptions } from '@/lib/tableSession';
import { idbGet, schedulePersist } from '@/lib/persistentStore';

type Phase = 'idle' | 'shuffling' | 'drawing';

function buildTableSessionOpts(deckPool: DeckPool): TableSanitizeOptions {
  return {
    positionIdsFor: (id) => findSpread(id)?.positions.map((p) => p.id) ?? null,
    availablePool: shuffle(poolCardIds(deckPool)),
    defaultSessionId: makeId(),
    defaultDate: new Date().toISOString(),
  };
}

function readLocalBootSession(deckPool: DeckPool): PersistedTableSession | null {
  try {
    return parseTableSessionRaw(localStorage.getItem(TABLE_SESSION_KEY), buildTableSessionOpts(deckPool));
  } catch {
    return null;
  }
}

interface Props {
  onUpsertRecord: (r: ReadingRecord) => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onOpenCard: (info: { cardId: number; reversed: boolean; positionName?: string; positionHint?: string }) => void;
  topic: TopicId;
  onTopicChange: (t: TopicId) => void;
  loadRecord?: { record: ReadingRecord; nonce: number } | null;
  mode: TableMode;
  onModeChange: (m: TableMode) => void;
  project: CreativeProject;
  onProjectPatch: (patch: Partial<CreativeProject>) => void;
  onGoStudio: () => void;
  onGoStudioDraft: () => void;
  spreadRequest?: { spreadId: SpreadId; nonce: number } | null;
  bookShelf?: BookShelfBundle;
  tableDrawRequest?: { spreadId: SpreadId; cards: DrawnCard[]; stage?: CreativeStage; nonce: number } | null;
  onLiveStateChange?: (snap: LiveTableSnapshot) => void;
  onOpenStudioTab?: (tab: StudioTab) => void;
  onArchiveDraw?: (item: DrawArchiveItem) => void;
  customSpreads: SpreadDef[];
  onSaveCustomSpread: (sp: SpreadDef) => void;
  onDeleteCustomSpread: (id: string) => void;
}

export function poolCardIds(pool: DeckPool): number[] {
  return ALL_CARDS.filter((c) => pool === 'all' ? true : pool === 'major' ? c.arcana === 'major' : c.arcana !== 'major').map((c) => c.id);
}

const DECK_POOL_OPTIONS: { id: DeckPool; label: string; count: number; aria: string }[] = [
  { id: 'all', label: '混合牌堆', count: 78, aria: '混合牌堆（全部 78 张）' },
  { id: 'major', label: '仅大阿卡纳', count: 22, aria: '仅大阿卡纳（22 张）' },
  { id: 'minor', label: '仅小阿卡纳', count: 56, aria: '仅小阿卡纳（56 张）' },
];

const STAGE_DEFAULT_SPREAD: Record<CreativeStage, SpreadId> = { premise: 'premise', volume: 'qicheng', chapter: 'single' };

const STAGE_SPREAD_CHIPS: Record<CreativeStage, { id: SpreadId; label: string }[]> = {
  premise: [
    { id: 'premise', label: '开题星盘' },
    { id: 'worldbuilding', label: '世界观六芒' },
    { id: 'ensemble', label: '群像九宫' },
    { id: 'rival', label: '明暗对手盘' },
  ],
  volume: [
    { id: 'qicheng', label: '起承转合' },
    { id: 'calibrate', label: '节奏校准' },
    { id: 'ensemble', label: '群像九宫' },
    { id: 'rival', label: '对手盘' },
  ],
  chapter: [
    { id: 'single', label: '本章一牌' },
    { id: 'three', label: '章节三幕' },
    { id: 'calibrate', label: '节奏校准' },
  ],
};

const DEFAULT_TOPIC_BY_SPREAD: Partial<Record<SpreadId, TopicId>> = {
  relationship: 'love',
  peach: 'love',
  pyramid: 'career',
  pentacle: 'wealth',
  venus: 'love',
};

export const ReadingTable: React.FC<Props> = ({
  onUpsertRecord,
  soundEnabled,
  onToggleSound,
  onOpenCard,
  topic,
  onTopicChange,
  loadRecord,
  mode,
  onModeChange,
  project,
  onProjectPatch,
  onGoStudio,
  onGoStudioDraft,
  spreadRequest,
  bookShelf,
  tableDrawRequest,
  onLiveStateChange,
  onOpenStudioTab,
  onArchiveDraw,
  customSpreads,
  onSaveCustomSpread,
  onDeleteCustomSpread,
}) => {
  const allSpreads = useMemo(() => [...customSpreads, ...SPREADS], [customSpreads]);
  const [spreadId, setSpreadId] = useLocalStorage<SpreadId>('astral-spread-id', 'three');
  const [reversedRatio, setReversedRatio] = useLocalStorage<number>('astral-reversed-ratio', 35);
  const [reversedRandom, setReversedRandom] = useLocalStorage<boolean>('astral-reversed-random', false);
  const [deckPool, setDeckPool] = useLocalStorage<DeckPool>('astral-deck-pool', 'all');
  const [bootSession] = useState<PersistedTableSession | null>(() => readLocalBootSession(deckPool));
  const [question, setQuestion] = useState(() => bootSession?.question ?? '');
  const [aiReading, setAiReading] = useState(() => bootSession?.aiReading ?? '');
  const [optionA, setOptionA] = useState(() => bootSession?.optionA ?? '选项 A');
  const [optionB, setOptionB] = useState(() => bootSession?.optionB ?? '选项 B');
  const [optionC, setOptionC] = useState(() => bootSession?.optionC ?? '选项 C');
  const [phase, setPhase] = useState<Phase>(() => bootSession?.phase ?? 'idle');
  const [remainingDeck, setRemainingDeck] = useState<number[]>(() => (bootSession ? bootSession.remainingDeck : shuffle(poolCardIds(deckPool))));
  const [drawn, setDrawn] = useState<DrawnCard[]>(() => (bootSession ? bootSession.drawn : []));
  const [sessionId, setSessionId] = useState(() => bootSession?.sessionId ?? makeId());
  const [sessionDate, setSessionDate] = useState(() => bootSession?.sessionDate ?? new Date().toISOString());
  const [notice, setNotice] = useState('');
  const [copied, setCopied] = useState(false);
  const [cutFlash, setCutFlash] = useState(0);
  const [fanWidth, setFanWidth] = useState(600);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pngExporting, setPngExporting] = useState(false);
  const [boardZoom, setBoardZoom] = useLocalStorage<number>('astral-board-zoom', 100);
  const safeZoom = clampBoardZoom(boardZoom);
  const boardInnerRef = useRef<HTMLDivElement>(null);
  const boardWrapRef = useRef<HTMLDivElement>(null);
  const { resolve } = useArtMode();
  const fanWrapRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | null>(null);
  const noticeTimer = useRef<number | null>(null);
  const archivedSigRef = useRef('');

  const spread = useMemo(() => customSpreads.find((s) => s.id === spreadId) || getSpread(spreadId), [spreadId, customSpreads]);
  const poolIds = useMemo(() => poolCardIds(deckPool), [deckPool]);

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(''), 2800);
  }, []);

  const handleFitBoard = useCallback(() => {
    const naturalH = boardInnerRef.current ? boardInnerRef.current.getBoundingClientRect().height / (safeZoom / 100) : 680;
    const next = computeFitZoom(spread.positions.length, boardWrapRef.current?.clientWidth || window.innerWidth, naturalH, window.innerHeight);
    setBoardZoom(next);
    showNotice(`已按牌阵大小与屏幕调整为 ${next}% 缩放`);
  }, [safeZoom, spread.positions.length, setBoardZoom, showNotice]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    };
  }, []);

  const userInteractedRef = useRef(false);

  // 持久化桌面牌局：刷新或意外关闭标签后原样恢复（已抽未翻的牌、正逆位、剩余牌序全部保留）
  useEffect(() => {
    const payload: PersistedTableSession = {
      spreadId, question, aiReading, optionA, optionB, optionC, phase,
      remainingDeck, drawn, sessionId, sessionDate,
    };
    schedulePersist(TABLE_SESSION_KEY, JSON.stringify(payload), true);
  }, [spreadId, question, aiReading, optionA, optionB, optionC, phase, remainingDeck, drawn, sessionId, sessionDate]);

  // 若 localStorage 镜像写满缺失，尝试从 IndexedDB 找回桌面牌局（不覆盖挂载后用户的新操作）
  useEffect(() => {

    if (bootSession && bootSession.drawn.length > 0) {
      const t = window.setTimeout(() => showNotice('已恢复刷新前桌面上的牌局，未翻开的牌保持原样'), 300);
      return () => window.clearTimeout(t);
    }
    let cancelled = false;
    idbGet(TABLE_SESSION_KEY).then((raw) => {
      if (cancelled || userInteractedRef.current) return;
      const fromIdb = parseTableSessionRaw(raw, buildTableSessionOpts(deckPool));
      if (!fromIdb || (fromIdb.drawn.length === 0 && !fromIdb.question.trim())) return;
      setSpreadId(fromIdb.spreadId as SpreadId);
      setQuestion(fromIdb.question);
      setAiReading(fromIdb.aiReading);
      setOptionA(fromIdb.optionA);
      setOptionB(fromIdb.optionB);
      setOptionC(fromIdb.optionC);
      setDrawn(fromIdb.drawn);
      setRemainingDeck(fromIdb.remainingDeck);
      setSessionId(fromIdb.sessionId);
      setSessionDate(fromIdb.sessionDate);
      setPhase(fromIdb.phase);
      if (fromIdb.drawn.length > 0) showNotice('已从 IndexedDB 大容量存储恢复上次桌面牌局');
    }).catch(() => { /* ignore */ });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = fanWrapRef.current;
    if (!el) return;
    const update = () => setFanWidth(el.clientWidth);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [phase, drawn.length]);

  useEffect(() => {
    if (spreadRequest) { userInteractedRef.current = true; changeSpread(spreadRequest.spreadId); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spreadRequest]);

  useEffect(() => {
    if (!tableDrawRequest) return;
    userInteractedRef.current = true;
    if (timerRef.current) window.clearTimeout(timerRef.current);
    setSpreadId(tableDrawRequest.spreadId);
    const cardsCopy = tableDrawRequest.cards.map((c) => ({ ...c }));
    setDrawn(cardsCopy);
    const used = new Set(cardsCopy.map((c) => c.cardId));
    setRemainingDeck(shuffle(poolIds.filter((id) => !used.has(id))));
    const newSid = makeId();
    setSessionId(newSid);
    setSessionDate(new Date().toISOString());
    setPhase('drawing');
    archivedSigRef.current = `${tableDrawRequest.spreadId}|${cardsCopy.map((d) => `${d.positionId}:${d.cardId}:${d.reversed ? 1 : 0}`).join(',')}`;
    if (tableDrawRequest.stage) onProjectPatch({ creativeStage: tableDrawRequest.stage });
    showNotice('已从抽牌档案还原此牌局到桌面');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tableDrawRequest]);

  useEffect(() => {
    if (mode !== 'creation' || phase !== 'drawing' || drawn.length === 0) return;
    onProjectPatch({ lastDraw: { spreadId: spread.id, cards: drawn.map((c) => ({ ...c })), updatedAt: new Date().toISOString() } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawn, spread.id, mode, phase]);

  // Sync AI reading text per session (restore saved AI reading when loading a history record)
  useEffect(() => {
    if (loadRecord && loadRecord.record.id === sessionId) setAiReading(loadRecord.record.aiReading || '');
    else setAiReading('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, loadRecord]);

  // Emit live table snapshot for AI chat sidebar read tools (ref-based, avoids App re-render)
  useEffect(() => {
    if (!onLiveStateChange) return;
    onLiveStateChange({
      mode, spreadId: spread.id, phase, topic, question, optionA, optionB, optionC,
      deckPool, reversedRatio, reversedRandom, remainingCount: remainingDeck.length,
      drawn: drawn.map((c) => ({ ...c })), aiReading,
    });
  }, [mode, spread.id, phase, topic, question, optionA, optionB, optionC, deckPool, reversedRatio, reversedRandom, remainingDeck.length, drawn, aiReading, onLiveStateChange]);

  // Load a record from History tab
  useEffect(() => {
    if (!loadRecord) return;
    userInteractedRef.current = true;
    const { record } = loadRecord;
    if (timerRef.current) window.clearTimeout(timerRef.current);
    setSpreadId(record.spreadId);
    onTopicChange(record.topic);
    setQuestion(record.question);
    setOptionA(record.optionA ?? '选项 A');
    setOptionB(record.optionB ?? '选项 B');
    setOptionC(record.optionC ?? '选项 C');
    setDrawn(record.cards.map((c) => ({ ...c, revealed: true })));
    const used = new Set(record.cards.map((c) => c.cardId));
    const poolForRecord = record.deckPool || deckPool;
    if (record.deckPool) setDeckPool(record.deckPool);
    setRemainingDeck(shuffle(poolCardIds(poolForRecord).filter((id) => !used.has(id))));
    setSessionId(record.id);
    setSessionDate(record.createdAt);
    setPhase('drawing');
    showNotice('已载入历史牌局，可继续查看、重抽或重新占卜');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadRecord]);

  const finishShuffle = useCallback((deck: number[]) => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    setRemainingDeck(deck);
    setPhase('drawing');
  }, []);

  const startShuffle = useCallback(() => {
    userInteractedRef.current = true;
    const deck = shuffle(poolIds);
    setDrawn([]);
    onProjectPatch({ choices: {}, chapterCardKey: '' });
    setSessionId(makeId());
    setSessionDate(new Date().toISOString());
    setPhase('shuffling');
    playCardSound('shuffle', soundEnabled);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      finishShuffle(deck);
    } else {
      timerRef.current = window.setTimeout(() => finishShuffle(deck), 1350);
    }
  }, [soundEnabled, finishShuffle, onProjectPatch, poolIds]);

  const changeDeckPool = useCallback((next: DeckPool) => {
    if (next === deckPool) return;
    setDeckPool(next);
    const ids = poolCardIds(next);
    const opt = DECK_POOL_OPTIONS.find((o) => o.id === next)!;
    if (drawn.length > 0 && phase !== 'idle') {
      const used = new Set(drawn.map((d) => d.cardId));
      setRemainingDeck(shuffle(ids.filter((id) => !used.has(id))));
      showNotice(`已切换为「${opt.label}」（共 ${ids.length} 张）：桌上已抽出的牌保留，后续抽牌与重抽只从新牌堆取`);
    } else {
      setRemainingDeck(shuffle(ids));
      showNotice(`牌堆已切换为「${opt.label}」（共 ${ids.length} 张）`);
    }
  }, [deckPool, drawn, phase, setDeckPool, showNotice]);

  const changeSpread = useCallback((next: SpreadId) => {
    userInteractedRef.current = true;
    setSpreadId(next);
    setDrawn([]);
    onProjectPatch({ choices: {} });
    setPhase('idle');
    const autoTopic = DEFAULT_TOPIC_BY_SPREAD[next];
    if (autoTopic) onTopicChange(autoTopic);
    showNotice(`已切换为「${getSpread(next).name}」`);
  }, [setSpreadId, onTopicChange, showNotice, onProjectPatch]);

  useEffect(() => {
    if (isCustomSpreadId(spreadId) && !customSpreads.some((s) => s.id === spreadId)) {
      changeSpread('three');
    }
  }, [customSpreads, spreadId, changeSpread]);

  const stepSpread = (delta: number) => {
    const idx = allSpreads.findIndex((s) => s.id === spread.id);
    const start = idx < 0 ? 0 : idx;
    const next = allSpreads[(start + delta + allSpreads.length) % allSpreads.length];
    changeSpread(next.id);
  };

  const [customEditor, setCustomEditor] = useState<{ session: number; draft: SpreadDef } | null>(null);

  const openNewCustomEditor = useCallback(() => {
    setCustomEditor({ session: Date.now(), draft: createBlankCustomSpread(generateCustomSpreadId(customSpreads.map((s) => s.id))) });
  }, [customSpreads]);

  const openEditCustomEditor = useCallback((s: SpreadDef) => {
    setCustomEditor({ session: Date.now(), draft: toCustomSpread(s, s.id, s.name) });
  }, []);

  const handleSaveCustomDraft = useCallback((draft: SpreadDef, saveAsNew: boolean) => {
    const toSave = saveAsNew
      ? { ...draft, id: generateCustomSpreadId(customSpreads.map((s) => s.id)), name: uniqueCustomName(draft.name, customSpreads.map((s) => s.name)) }
      : draft;
    const clean = sanitizeCustomSpread(toSave);
    if (!clean) { showNotice('保存失败：请检查牌阵名称与牌位设置'); return; }
    onSaveCustomSpread(clean);
    setCustomSpreadsRegistry([clean, ...customSpreads.filter((s) => s.id !== clean.id)]);
    setCustomEditor(null);
    changeSpread(clean.id);
    showNotice(`${saveAsNew ? '已另存并切换' : '已保存并切换'}到「我的牌阵」：${clean.name}（${clean.positions.length} 张）`);
  }, [customSpreads, onSaveCustomSpread, changeSpread, showNotice]);

  const handleDeleteCustomFromPicker = useCallback((id: string) => {
    onDeleteCustomSpread(id);
    setCustomSpreadsRegistry(customSpreads.filter((s) => s.id !== id));
    if (spreadId === id) changeSpread('three');
    showNotice('已删除该自定义牌阵');
  }, [onDeleteCustomSpread, customSpreads, spreadId, changeSpread, showNotice]);

  const makeDrawn = useCallback((cardId: number, positionId: string, drawOrder: number, revealNow: boolean): DrawnCard => ({
    positionId,
    cardId,
    reversed: reversedRandom ? rollPureReversed() : rollReversed(reversedRatio),
    revealed: revealNow,
    drawOrder,
  }), [reversedRatio, reversedRandom]);

  const drawIntoPosition = useCallback((deckIdx: number, positionId: string) => {
    userInteractedRef.current = true;
    if (phase !== 'drawing') return;
    if (drawn.some((d) => d.positionId === positionId)) return;
    const cardId = remainingDeck[deckIdx];
    if (cardId === undefined) return;
    const maxOrder = drawn.reduce((m, d) => Math.max(m, d.drawOrder), -1);
    const item = makeDrawn(cardId, positionId, maxOrder + 1, false);
    setDrawn((prev) => [...prev, item]);
    setRemainingDeck((prev) => prev.filter((_, i) => i !== deckIdx));
    playCardSound('draw', soundEnabled);

    const totalFilled = drawn.length + 1;
    if (totalFilled === spread.positions.length) {
      showNotice('全部位置已落牌！逐张点击牌面翻开，或点击「一键翻开」');
    }
  }, [phase, drawn, remainingDeck, makeDrawn, soundEnabled, showNotice, spread.positions.length]);

  // Fan & random button draw into first empty position in spread order
  const nextEmptyPos = spread.positions.find((p) => !drawn.some((d) => d.positionId === p.id));

  const drawNextFromDeckIndex = useCallback((deckIdx: number) => {
    if (!nextEmptyPos) return;
    drawIntoPosition(deckIdx, nextEmptyPos.id);
  }, [nextEmptyPos, drawIntoPosition]);

  const drawRandom = () => {
    if (!nextEmptyPos || remainingDeck.length === 0) return;
    drawIntoPosition(randomInt(remainingDeck.length), nextEmptyPos.id);
  };

  const drawAtPosition = useCallback((positionId: string) => {
    if (remainingDeck.length === 0) return;
    drawIntoPosition(randomInt(remainingDeck.length), positionId);
  }, [remainingDeck.length, drawIntoPosition]);

  const drawAllRemaining = useCallback(() => {
    if (phase !== 'drawing') return;
    const emptyPositions = spread.positions.filter((p) => !drawn.some((d) => d.positionId === p.id));
    if (emptyPositions.length === 0) return;
    const picked = remainingDeck.slice(0, emptyPositions.length);
    const maxOrder = drawn.reduce((m, d) => Math.max(m, d.drawOrder), -1);
    const newCards: DrawnCard[] = picked.map((id, i) =>
      makeDrawn(id, emptyPositions[i].id, maxOrder + 1 + i, true),
    );
    setDrawn((prev) => [...prev.map((c) => ({ ...c, revealed: true })), ...newCards]);
    setRemainingDeck((prev) => prev.slice(emptyPositions.length));
    playCardSound('flip', soundEnabled);
    showNotice('已为你抽完剩余位置并翻开全部牌面');
  }, [phase, spread.positions, drawn, remainingDeck, makeDrawn, soundEnabled, showNotice]);

  const redrawPosition = useCallback((positionId: string) => {
    const current = drawn.find((d) => d.positionId === positionId);
    if (!current || remainingDeck.length === 0 || phase !== 'drawing') return;
    const idx = randomInt(remainingDeck.length);
    const newCardId = remainingDeck[idx];
    // Return the old card back into the pool at a shuffled position
    const nextRemaining = shuffle([...remainingDeck.filter((_, i) => i !== idx), ...(poolIds.includes(current.cardId) ? [current.cardId] : [])].filter((id) => poolIds.includes(id)));
    const pos = spread.positions.find((p) => p.id === positionId);
    const nextChoices = { ...project.choices };
    delete nextChoices[positionId];
    onProjectPatch({ choices: nextChoices });
    setRemainingDeck(nextRemaining);
    setDrawn((prev) =>
      prev.map((c) =>
        c.positionId === positionId
          ? { positionId, cardId: newCardId, reversed: reversedRandom ? rollPureReversed() : rollReversed(reversedRatio), revealed: false, drawOrder: c.drawOrder }
          : c,
      ),
    );
    playCardSound('draw', soundEnabled);
    showNotice(`「${pos?.name ?? ''}」已重抽新牌，牌背朝上待翻开`);
  }, [drawn, remainingDeck, phase, spread.positions, reversedRatio, reversedRandom, poolIds, soundEnabled, showNotice, project.choices, onProjectPatch]);

  const cutDeck = () => {
    if (remainingDeck.length < 8) return;
    const cutAt = 4 + randomInt(remainingDeck.length - 7);
    setRemainingDeck((prev) => [...prev.slice(cutAt), ...prev.slice(0, cutAt)]);
    setCutFlash((n) => n + 1);
    playCardSound('shuffle', soundEnabled);
    showNotice('已切牌换序，牌流已重新流动');
  };

  const flipCard = useCallback((positionId: string) => {
    setDrawn((prev) => prev.map((c) => (c.positionId === positionId ? { ...c, revealed: true } : c)));
    playCardSound('flip', soundEnabled);
  }, [soundEnabled]);

  const inspectPosition = useCallback((positionId: string) => {
    const d = drawn.find((c) => c.positionId === positionId);
    if (!d) return;
    const pos = spread.positions.find((p) => p.id === positionId);
    onOpenCard({
      cardId: d.cardId,
      reversed: d.reversed,
      positionName: pos?.name,
      positionHint: pos?.hint,
    });
  }, [drawn, spread, onOpenCard]);

  const revealAll = () => {
    setDrawn((prev) => prev.map((c) => ({ ...c, revealed: true })));
    playCardSound('flip', soundEnabled);
    showNotice('已全部翻开，查看右侧整体解读');
  };

  const buildRecord = useCallback((): ReadingRecord => ({
    id: sessionId,
    createdAt: sessionDate,
    spreadId: spread.id,
    topic,
    question,
    optionA: spread.id === 'choice' || spread.id === 'triChoice' ? optionA : undefined,
    optionB: spread.id === 'choice' || spread.id === 'triChoice' ? optionB : undefined,
    optionC: spread.id === 'triChoice' ? optionC : undefined,
    deckPool,
    cards: drawn.map((c) => ({ ...c })),
  }), [sessionId, sessionDate, spread, topic, question, optionA, optionB, deckPool, drawn]);

  const hasAnyRevealed = drawn.some((d) => d.revealed);
  const allRevealed = drawn.length === spread.positions.length && drawn.every((d) => d.revealed);

  useEffect(() => {
    if (mode !== 'creation' || phase !== 'drawing' || !allRevealed || drawn.length === 0 || !onArchiveDraw) return;
    const sig = `${spread.id}|${drawn.map((d) => `${d.positionId}:${d.cardId}:${d.reversed ? 1 : 0}`).join(',')}`;
    if (archivedSigRef.current === sig) return;
    archivedSigRef.current = sig;
    const st = project.creativeStage || 'premise';
    const label = st === 'chapter' && project.chapterTask.trim()
      ? `本章：${project.chapterTask.trim().slice(0, 24)}`
      : st === 'volume' && project.volumeUnit ? project.volumeUnit : '';
    onArchiveDraw({
      id: makeId(),
      sessionId,
      createdAt: sessionDate,
      spreadId: spread.id,
      stage: st,
      label,
      cards: drawn.map((c) => ({ ...c })),
    });
  }, [allRevealed, phase, mode, drawn, spread.id, sessionId, sessionDate, project.creativeStage, project.volumeUnit, project.chapterTask, onArchiveDraw]);
  const allDrawn = drawn.length === spread.positions.length;

  useEffect(() => {
    if (allRevealed && phase === 'drawing') {
      onUpsertRecord(buildRecord());
    }
  }, [allRevealed, phase, drawn, buildRecord, onUpsertRecord]);

  const handleSave = () => {
    if (!hasAnyRevealed) return;
    onUpsertRecord({ ...buildRecord(), ...(aiReading.trim() ? { aiReading, aiReadingAt: new Date().toISOString() } : {}) });
    showNotice('当前牌局已保存到「记录」');
  };

  const handleSaveAiReading = useCallback((text: string) => {
    if (!text.trim()) return;
    onUpsertRecord({ ...buildRecord(), aiReading: text, aiReadingAt: new Date().toISOString() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buildRecord, onUpsertRecord]);

  const handleCopy = async () => {
    const text = formatReadingMarkdown({ spread, cards: drawn, topic, question, optionA, optionB, optionC, aiReading });
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      showNotice('解读全文已复制到剪贴板');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      showNotice('解读全文已复制');
    }
  };

  const handleExport = () => {
    const text = formatReadingMarkdown({ spread, cards: drawn, topic, question, optionA, optionB, optionC, aiReading });
    const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `星谕塔罗-${spread.name}-${new Date().toISOString().slice(0, 10)}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showNotice('已导出 Markdown 解读文件');
  };

  const spreadMeta = () => ({ spread, cards: drawn, question, topic, optionA, optionB, optionC });

  const handleExportSpreadOnly = () => {
    if (drawn.length === 0) return;
    downloadTextFile(
      formatSpreadOnly(spreadMeta()),
      `星谕塔罗-牌阵清单-${spread.name}-${new Date().toISOString().slice(0, 10)}.md`,
    );
    showNotice('已导出仅牌阵清单（不含解读正文）');
  };

  const handleCopySpreadOnly = async () => {
    if (drawn.length === 0) return;
    const text = formatSpreadOnly(spreadMeta());
    try {
      await navigator.clipboard.writeText(text);
      showNotice('仅牌阵清单已复制到剪贴板');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      showNotice('仅牌阵清单已复制');
    }
  };

  const handleExportSpreadPng = async () => {
    if (drawn.length === 0 || pngExporting) return;
    setPngExporting(true);
    try {
      const blob = await renderSpreadPngBlob(spreadMeta(), resolve);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `星谕塔罗-牌阵图-${spread.name}-${new Date().toISOString().slice(0, 10)}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
      showNotice('牌阵摆位图（PNG）已导出');
    } catch {
      showNotice('生成图片时遇到问题，请重试或导出牌阵清单');
    } finally {
      setPngExporting(false);
    }
  };

  const overall = useMemo(
    () => buildOverallReading({ spread, cards: drawn, topic, question, optionA, optionB, optionC }),
    [spread, drawn, topic, question, optionA, optionB, optionC],
  );

  const fanCount = Math.min(22, remainingDeck.length);
  const fanSlots = Array.from({ length: fanCount }, (_, i) => ({
    key: i,
    deckIndex: fanCount <= 1 ? 0 : Math.round((i * (remainingDeck.length - 1)) / (fanCount - 1)),
  }));

  const elementCounts = useMemo(() => {
    const c = { 火: 0, 水: 0, 风: 0, 土: 0 };
    drawn.filter((d) => d.revealed).forEach((d) => {
      const card = CARD_BY_ID.get(d.cardId);
      if (card && card.element in c) c[card.element as keyof typeof c] += 1;
    });
    return c;
  }, [drawn]);

  return (
    <div className="space-y-5">
      {/* Controls strip */}
      <section className="gold-frame rounded-2xl bg-[#122422] p-4 sm:p-5">
        <div className="flex flex-col gap-4">
          {/* Fortune vs Novel Creation mode */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-xl border border-[#d1aa5e]/30 bg-[#0b1816] p-1" role="group" aria-label="牌桌模式切换">
              <button
                type="button"
                onClick={() => {
                  if (mode !== 'fortune') {
                    onModeChange('fortune');
                    if (spread.category === 'creation') changeSpread('three');
                  }
                }}
                aria-pressed={mode === 'fortune'}
                className={`min-h-11 cursor-pointer rounded-lg px-4 py-1.5 text-xs font-semibold transition sm:min-h-0 sm:text-sm ${mode === 'fortune' ? 'bg-[#d4af61] text-[#102220]' : 'text-[#d8ccb2] hover:text-white'}`}
              >
                日常占卜
              </button>
              <button
                type="button"
                onClick={() => {
                  if (mode !== 'creation') {
                    onModeChange('creation');
                    const st = project.creativeStage || 'premise';
                    changeSpread(STAGE_DEFAULT_SPREAD[st]);
                    showNotice(`已切换到小说创作 · ${{ premise: '开题立项', volume: '分卷规划', chapter: '分章创作' }[st]}`);
                  }
                }}
                aria-pressed={mode === 'creation'}
                className={`min-h-11 cursor-pointer rounded-lg px-4 py-1.5 text-xs font-semibold transition sm:min-h-0 sm:text-sm ${mode === 'creation' ? 'bg-[#d4af61] text-[#102220]' : 'text-[#d8ccb2] hover:text-white'}`}
              >
                小说创作 · 结构约束
              </button>
            </div>
          </div>
          {mode === 'creation' && (() => {
            const st = project.creativeStage || 'premise';
            const stages: { id: CreativeStage; title: string; done: boolean }[] = [
              { id: 'premise', title: '① 开题立项', done: Boolean(project.premiseSummary.trim()) },
              { id: 'volume', title: '② 分卷规划', done: Boolean(project.volumeOutline.trim()) },
              { id: 'chapter', title: '③ 分章创作', done: false },
            ];
            const stageHints: Record<CreativeStage, string> = {
              premise: '开题准备：多轮聚焦发散/检索《》参考资料/暂存准备笔记，确认定稿后再进分卷',
              volume: '分卷阶段：锁定本卷目标任务 → 抽起承转合 → 生成并拍板本卷走法',
              chapter: '分章阶段：填本章任务 → 绑定一张心理机制牌 → 直出初稿后去改稿',
            };
            return (
              <div className="space-y-2 rounded-xl border border-[#8fd3c8]/20 bg-[#0e211e] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/5 pb-2">
                  {bookShelf ? <BookSwitcher shelf={bookShelf} mode="compact" /> : <span className="text-[11px] text-[#c8a55d]">当前作品：《{project.bookTitle || '未命名作品'}》</span>}
                  {onOpenStudioTab && (
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <button type="button" onClick={() => onOpenStudioTab('draws')} className="cursor-pointer rounded border border-[#d1aa5e]/25 px-2 py-1 text-[#f0d38d] hover:bg-[#d4af61]/15">
                        抽牌档案{project.drawArchive?.length ? `（${project.drawArchive.length}）` : ''}
                      </button>
                      <button type="button" onClick={() => onOpenStudioTab('world')} className="cursor-pointer rounded border border-[#d1aa5e]/25 px-2 py-1 text-[#bfece2] hover:bg-[#8fd3c8]/10">世界观设定</button>
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2" role="group" aria-label="创作阶段进度">
                  {stages.map((s, idx) => {
                    const active = st === s.id;
                    return (
                      <React.Fragment key={s.id}>
                        {idx > 0 && <span className="text-[11px] text-[#7d8b84]">→</span>}
                        <button
                          type="button"
                          aria-current={active ? 'step' : undefined}
                          onClick={() => {
                            if (active) return;
                            onProjectPatch({ creativeStage: s.id, chapterCardKey: '' });
                            changeSpread(STAGE_DEFAULT_SPREAD[s.id]);
                            showNotice(stageHints[s.id]);
                          }}
                          className={`min-h-10 cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${active ? 'border-[#8fd3c8] bg-[#8fd3c8]/20 text-[#c6f0e7]' : 'border-[#d1aa5e]/20 text-[#bfb399] hover:border-[#8fd3c8]/50'}`}
                        >
                          {s.title}{s.done ? ' ✓' : ''}
                        </button>
                      </React.Fragment>
                    );
                  })}
                  <span className="ml-auto hidden text-[11px] text-[#9cc9c0] xl:inline">{stageHints[st]}</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-[#c8a55d]">本阶段牌阵：</span>
                  {STAGE_SPREAD_CHIPS[st].map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => changeSpread(c.id)}
                      className={`cursor-pointer rounded-full border px-2.5 py-1 text-xs transition ${spread.id === c.id ? 'border-[#d4af61] bg-[#d4af61]/20 text-[#f2d892]' : 'border-[#d1aa5e]/20 text-[#bfb399] hover:border-[#d4af61]/50'}`}
                    >
                      {c.label}
                    </button>
                  ))}
                  <span className="text-[10px] text-[#9c927c]">（也可点下方牌阵库切换全部 {allSpreads.length} 种）</span>
                </div>
              </div>
            );
          })()}
          {mode === 'creation' && spread.id === 'ensemble' && (
            <div className="rounded-xl border border-[#8fd3c8]/30 bg-[#102825]/50 px-3 py-2 text-xs text-[#c6f0e7]">
              群像九宫格用法：先看正中 5 号「群像核心」，再看四角（镜像/对手/秘密/边缘）与四边（导师/盟友/摇摆/规则）的功能分工；不必让 9 个配角人人抢戏。
            </div>
          )}
          {mode === 'creation' && spread.positions.length >= 10 && (
            <div className="rounded-xl border border-[#e09245]/40 bg-[#3a2612]/30 px-3 py-2 text-xs text-[#f5d2a1]">
              方法论提醒：写长篇优先「小牌阵、分阶段抽」。10 张大牌阵容易诱发确认偏误，让 AI 靠语言技巧把每张牌强行圆成「神准」。建议优先用开题星盘、起承转合等小牌阵。
            </div>
          )}
          {/* Spread selector bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#d1aa5e]/25 bg-[#0c1b19] p-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setPickerOpen(true)}
                className="flex cursor-pointer items-center gap-3 rounded-lg border border-[#d4af61]/40 bg-[#132b27] px-3 py-2 text-left transition hover:border-[#d4af61] hover:bg-[#173632]"
              >
                <SpreadMiniDiagram spread={spread} size={52} />
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-[#f5e4b8] sm:text-base">{spread.name}</span>
                    <span className="rounded bg-[#d4af61]/20 px-1.5 py-0.5 text-[10px] text-[#e8c77e]">{spread.positions.length} 张</span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-1 text-xs text-[#c8a55d]">
                    <LayoutGrid size={11} /> 牌阵库 {allSpreads.length} 种 · 点击切换
                  </div>
                </div>
              </button>
              <div className="hidden items-center sm:flex">
                <button
                  type="button"
                  onClick={() => stepSpread(-1)}
                  aria-label="上一个牌阵"
                  title="上一个牌阵"
                  className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-l-lg border border-[#d1aa5e]/25 text-[#d8ccb2] transition hover:bg-white/5 sm:h-9 sm:w-9"
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  type="button"
                  onClick={() => stepSpread(1)}
                  aria-label="下一个牌阵"
                  title="下一个牌阵"
                  className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-r-lg border border-y border-r border-[#d1aa5e]/25 text-[#d8ccb2] transition hover:bg-white/5 sm:h-9 sm:w-9"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
              <button
                type="button"
                aria-label="自定义牌阵编辑器"
                onClick={() => (spread.category === 'custom' ? openEditCustomEditor(spread) : openNewCustomEditor())}
                title={spread.category === 'custom' ? '编辑当前「我的牌阵」的牌位、坐标与含义' : '打开自定义牌阵编辑器：新建空白或从内置模板复制后改坐标与牌位含义'}
                className="ml-2 inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#8fd3c8]/35 bg-[#102825] px-2.5 py-2 text-xs text-[#bfece2] transition hover:border-[#8fd3c8]/70 sm:py-1.5"
              >
                <PenLine size={12} /> {spread.category === 'custom' ? '编辑当前牌阵' : '自定义牌阵'}
              </button>
            </div>
            <p className="hidden max-w-md text-xs leading-relaxed text-[#bfb399] xl:block">{spread.bestFor} ｜ {spread.description}</p>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <label className="flex-1">
              <span className="sr-only">默念或输入你想问的问题</span>
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                maxLength={80}
                placeholder="默念你的问题（可留空）——如：我接下来三个月的事业发展如何？"
                className="w-full rounded-xl border border-[#d1aa5e]/25 bg-[#0b1816] px-3.5 py-2.5 text-sm text-[#f1e7d1] placeholder:text-[#8f8672] focus:border-[#d4af61] focus:outline-none"
              />
            </label>
            {spread.id === 'choice' && (
              <div className="grid flex-1 grid-cols-2 gap-2">
                <input
                  type="text"
                  aria-label="选项 A 名称"
                  value={optionA}
                  maxLength={16}
                  onChange={(e) => setOptionA(e.target.value)}
                  placeholder="选项 A"
                  className="rounded-xl border border-[#d1aa5e]/30 bg-[#0b1816] px-3 py-2.5 text-sm text-[#f1e7d1] focus:border-[#d4af61] focus:outline-none"
                />
                <input
                  type="text"
                  aria-label="选项 B 名称"
                  value={optionB}
                  maxLength={16}
                  onChange={(e) => setOptionB(e.target.value)}
                  placeholder="选项 B"
                  className="rounded-xl border border-[#d1aa5e]/30 bg-[#0b1816] px-3 py-2.5 text-sm text-[#f1e7d1] focus:border-[#d4af61] focus:outline-none"
                />
              </div>
            )}
          </div>

          {spread.id === 'triChoice' && (
            <div className="mb-2.5 space-y-1.5" data-tri-options="true">
              <div className="flex items-center justify-between text-[11px] text-[#c8a55d]">
                <span>三择一路径命名（在抽牌前填好，AI 解析与导出会自动使用）</span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {[
                  { label: '路径 A 名称', aria: '选项 A 名称', val: optionA, set: setOptionA, def: '选项 A', color: '#e8c77e' },
                  { label: '路径 B 名称', aria: '选项 B 名称', val: optionB, set: setOptionB, def: '选项 B', color: '#8fd3c8' },
                  { label: '路径 C 名称', aria: '选项 C 名称', val: optionC, set: setOptionC, def: '选项 C', color: '#5aa3c9' },
                ].map((it) => (
                  <label key={it.aria} className="flex items-center gap-2 rounded-xl border border-[#d1aa5e]/30 bg-[#0b1816] px-2.5 py-1.5 focus-within:border-[#d4af61]">
                    <span className="shrink-0 text-[11px] font-bold" style={{ color: it.color }}>{it.label.slice(0, 4)}</span>
                    <input
                      type="text"
                      aria-label={it.aria}
                      value={it.val}
                      maxLength={20}
                      onChange={(e) => it.set(e.target.value)}
                      placeholder={it.def}
                      className="min-w-0 flex-1 bg-transparent py-1 text-sm text-[#f1e7d1] placeholder:text-[#8f8672] focus:outline-none"
                    />
                  </label>
                ))}
              </div>
            </div>
          )}

          <div className="mb-2.5 flex flex-wrap items-center gap-2 border-b border-white/5 pb-2.5 text-xs">
            <span className="text-[#c8a55d]">牌堆范围</span>
            <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-[#d1aa5e]/20 bg-[#0b1816] p-0.5" role="group" aria-label="牌堆范围选择">
              {DECK_POOL_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={deckPool === opt.id}
                  aria-label={opt.aria}
                  onClick={() => changeDeckPool(opt.id)}
                  className={`min-h-8 cursor-pointer rounded-md px-2.5 py-1 text-xs transition ${deckPool === opt.id ? 'bg-[#d4af61] font-semibold text-[#102220]' : 'text-[#d8ccb2] hover:bg-white/5 hover:text-white'}`}
                >
                  {opt.label}<span className="ml-1 text-[10px] opacity-80">{opt.count}</span>
                </button>
              ))}
            </div>
            <span className="text-[11px] text-[#9c927c]">
              {deckPool === 'all' ? '大小阿卡纳混合抽取' : deckPool === 'major' ? '只抽 22 张大阿卡纳（命运原型浓度拉满）' : '只抽 56 张小阿卡纳（日常现实细节与执行）'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#bfb399]">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[#c8a55d]">主题</span>
              {TOPICS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onTopicChange(t.id)}
                  className={`min-h-11 cursor-pointer rounded-full px-2.5 py-1 transition sm:min-h-0 ${topic === t.id ? 'bg-[#d4af61]/25 text-[#f2d892] ring-1 ring-[#d4af61]/50' : 'hover:bg-white/5 hover:text-white'}`}
                >
                  {t.name}
                </button>
              ))}
            </div>
            <div className="ml-auto flex flex-wrap items-center gap-2.5">
              <label className="flex items-center gap-2">
                <span className="text-[#c8a55d]">逆位概率</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  disabled={reversedRandom}
                  value={reversedRatio}
                  onChange={(e) => setReversedRatio(Number(e.target.value))}
                  aria-label="逆位出现概率"
                  className="h-1.5 w-20 cursor-pointer disabled:cursor-not-allowed disabled:opacity-35"
                />
                <span className={reversedRandom ? 'min-w-8 text-[#8fd3c8]' : 'w-8 text-right tabular-nums'}>{reversedRandom ? '自由' : reversedRatio + '%'}</span>
              </label>
              <button
                type="button"
                aria-pressed={reversedRandom}
                title="开启后每张牌独立 50% 概率正/逆，不受滑块固定比例约束，整局可能出现全正或全逆"
                onClick={() => {
                  const next = !reversedRandom;
                  setReversedRandom(next);
                  showNotice(next ? '已开启逆位纯随机：每张牌独立 50/50 抛硬币，整局正逆张数不设配额' : '已恢复固定逆位概率：' + reversedRatio + '%');
                }}
                className={`min-h-8 cursor-pointer rounded-full border px-2.5 py-0.5 text-xs transition ${reversedRandom ? 'border-[#8fd3c8] bg-[#8fd3c8]/20 font-semibold text-[#bfece2]' : 'border-[#d1aa5e]/25 text-[#bfb399] hover:border-[#8fd3c8]/60'}`}
              >
                纯随机{reversedRandom ? ' · 50/50' : ''}
              </button>
            </div>
          </div>
        </div>
      </section>

      <div aria-live="polite" className="min-h-6">
        {notice && (
          <div className="fade-up inline-flex items-center gap-2 rounded-full border border-[#d4af61]/40 bg-[#1b3732] px-4 py-1 text-xs text-[#f2d892]">
            <Sparkles size={12} /> {notice}
          </div>
        )}
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_370px]">
        {/* Table */}
        <section className="velvet-table gold-frame relative overflow-hidden rounded-2xl p-4 sm:p-6">
          <div className="candle-glow pointer-events-none absolute inset-0 z-0" aria-hidden="true" />
          <Starfield className="z-0" />
          <div className="pointer-events-none absolute inset-4 z-0 rounded-2xl border border-[#d4af61]/15 sm:inset-6" aria-hidden="true" />

          <div className="relative z-10 mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#bfb399]">
            <div className="flex items-center gap-2">
              <span className="rounded bg-[#d4af61]/15 px-2 py-0.5 font-semibold text-[#e8c77e]">{spread.name}</span>
              <span>{spread.subtitle}</span>
              {deckPool !== 'all' && (
                <span className="rounded bg-[#8fd3c8]/15 px-1.5 py-0.5 text-[10px] text-[#8fd3c8]">{deckPool === 'major' ? '大阿卡纳' : '小阿卡纳'}</span>
              )}
            </div>
            {phase !== 'shuffling' && (
              <span>已抽 {drawn.length}/{spread.positions.length} · 牌堆余 {remainingDeck.length}</span>
            )}
          </div>

          {phase === 'shuffling' ? (
            <div className="relative z-10 flex min-h-[420px] flex-col items-center justify-center text-center">
              <Astrolabe size={300} className="astrolabe-spin absolute opacity-60" />
              <div className="relative flex h-48 w-72 items-center justify-center">
                <div className="shuffle-left relative h-44 w-28"><TarotCard faceUp={false} /></div>
                <div className="shuffle-right relative -ml-16 h-44 w-28"><TarotCard faceUp={false} /></div>
              </div>
              <p className="mt-4 text-lg font-semibold tracking-widest text-[#e8cf91]">正在洗牌、净化牌流……</p>
              <p className="mt-1 text-xs text-[#bfb399]">默念你的问题，或在心里描摹期待的方向</p>
              <button
                type="button"
                onClick={() => finishShuffle(remainingDeck)}
                className="mt-5 min-h-11 cursor-pointer rounded-full border border-[#d1aa5e]/40 px-4 py-1.5 text-xs text-[#e8cf91] transition hover:bg-[#d1aa5e]/15 sm:min-h-0"
              >
                跳过动画直接抽牌
              </button>
            </div>
          ) : (
            <div className="relative z-10 space-y-4">
              <div ref={boardWrapRef} className="space-y-2" data-board-zoom-wrap="true">
                <div className="flex flex-wrap items-center justify-end gap-2 text-[11px] text-[#d8ccb2]">
                  <span className="mr-auto hidden text-[10px] text-[#bfb399] sm:inline">牌布视图（缩放不影响抽牌与导出）</span>
                  <button type="button" aria-label="缩小牌布" onClick={() => setBoardZoom(clampBoardZoom(safeZoom - 5))} className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-[#d1aa5e]/30 text-[#e8cf91] hover:bg-[#d4af61]/15">−</button>
                  <input type="range" min={MIN_BOARD_ZOOM} max={MAX_BOARD_ZOOM} step={5} value={safeZoom} aria-label="牌布缩放比例" onChange={(e) => setBoardZoom(clampBoardZoom(Number(e.target.value)))} className="h-1.5 w-24 cursor-pointer accent-[#d4af61] sm:w-32" />
                  <button type="button" aria-label="放大牌布" onClick={() => setBoardZoom(clampBoardZoom(safeZoom + 5))} className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-[#d1aa5e]/30 text-[#e8cf91] hover:bg-[#d4af61]/15">＋</button>
                  <span data-board-zoom-label="true" className="w-11 text-center font-mono text-[#f0d38d]">{safeZoom}%</span>
                  <button type="button" aria-label="牌布适应屏幕" onClick={handleFitBoard} className="cursor-pointer rounded-md border border-[#8fd3c8]/35 px-2 py-1 text-[#bfece2] hover:bg-[#8fd3c8]/10">适应屏幕</button>
                  <button type="button" aria-label="重置牌布为100%" onClick={() => setBoardZoom(100)} className="cursor-pointer rounded-md border border-white/15 px-2 py-1 text-[#d8ccb2] hover:bg-white/5">100%</button>
                </div>
                <div ref={boardInnerRef} data-board-zoom={safeZoom} style={{ zoom: safeZoom / 100 } as React.CSSProperties}>
                  <SpreadBoard
                    spread={spread}
                    cards={drawn}
                    phase={phase === 'idle' ? 'idle' : 'drawing'}
                    onDrawAt={drawAtPosition}
                    onFlip={flipCard}
                    onInspect={inspectPosition}
                    onRedraw={redrawPosition}
                    canRedraw={remainingDeck.length > 0}
                    optionA={optionA}
                    optionB={optionB}
                    optionC={optionC}
                  />
                </div>
              </div>

              {phase === 'idle' && (
                <div className="flex flex-col items-center gap-3 border-t border-[#d4af61]/15 pt-5 text-center sm:flex-row sm:justify-center sm:text-left">
                  <button
                    type="button"
                    onClick={startShuffle}
                    aria-label="开始洗牌并准备抽牌"
                    className="deck-float relative h-24 w-16 cursor-pointer shrink-0 rounded-lg transition hover:scale-105"
                  >
                    <div className="absolute inset-0 translate-x-2 translate-y-1"><TarotCard faceUp={false} /></div>
                    <div className="relative h-full w-full"><TarotCard faceUp={false} highlight /></div>
                  </button>
                  <div>
                    <p className="text-sm text-[#d8ccb2]">深呼吸三次，默念问题，让牌流安静下来</p>
                    <button
                      type="button"
                      onClick={startShuffle}
                      className="mt-2.5 inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full bg-[#d4af61] px-7 py-3 text-sm font-bold text-[#102220] shadow-[0_8px_28px_rgba(212,175,97,0.35)] transition hover:bg-[#e2be70] active:scale-95"
                    >
                      <Shuffle size={16} /> 洗牌开始占卜
                    </button>
                  </div>
                </div>
              )}

              {phase === 'drawing' && (
                <>
                  <div className="relative z-20 flex flex-wrap items-center justify-center gap-2.5 border-t border-[#d4af61]/15 pt-4">
                    {!allDrawn ? (
                      <>
                        <button
                          type="button"
                          onClick={drawRandom}
                          className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full bg-[#d4af61] px-4 py-2 text-xs font-bold text-[#102220] transition hover:bg-[#e5c275] sm:text-sm"
                        >
                          <Wand2 size={14} /> 随机抽入下一顺位
                        </button>
                        <button
                          type="button"
                          onClick={drawAllRemaining}
                          className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border border-[#d4af61]/50 bg-[#d4af61]/10 px-4 py-2 text-xs text-[#f0d38d] transition hover:bg-[#d4af61]/20 sm:text-sm"
                        >
                          <Sparkles size={14} /> 全部抽完并翻开
                        </button>
                        <button
                          type="button"
                          onClick={cutDeck}
                          className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border border-[#d1aa5e]/30 px-3.5 py-2 text-xs text-[#d8ccb2] transition hover:border-[#d4af61]/70 hover:text-white sm:text-sm"
                        >
                          <Scissors size={13} /> 切牌换序
                        </button>
                      </>
                    ) : !allRevealed ? (
                      <button
                        type="button"
                        onClick={revealAll}
                        className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full bg-[#d4af61] px-6 py-2.5 text-sm font-bold text-[#102220] transition hover:bg-[#e5c275]"
                      >
                        <BookOpen size={15} /> 一键翻开全部牌面
                      </button>
                    ) : (
                      <span className="text-xs text-[#e8cf91]">牌局已成 · 点击牌面查看牌义，或用牌名旁小图标重抽</span>
                    )}
                    <button
                      type="button"
                      onClick={startShuffle}
                      className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full px-3 py-2 text-xs text-[#bfb399] transition hover:bg-white/5 hover:text-white"
                    >
                      <RotateCcw size={13} /> 重新占卜
                    </button>
                  </div>

                  {!allDrawn && (
                    <div className="rounded-xl border border-[#d1aa5e]/15 bg-[#091816]/55 px-2 pb-3 pt-4">
                      <div className="mb-1 text-center text-xs text-[#bfb399]">
                        从牌扇凭直觉点选一张 → 抽入「{nextEmptyPos ? nextEmptyPos.name.replace(/^\d+\s*/, '') : ''}」（剩余 {remainingDeck.length} 张）
                      </div>
                      <div key={cutFlash} ref={fanWrapRef} className="relative mx-auto h-28 w-full max-w-2xl sm:h-32">
                        {fanSlots.map((slot, i) => {
                          const mid = (fanCount - 1) / 2;
                          const ratio = mid === 0 ? 0 : (i - mid) / mid;
                          const angle = ratio * 26;
                          const spreadPx = Math.max(20, Math.min(fanWidth / 2 - 34, 290));
                          const x = ratio * spreadPx;
                          const y = ratio * ratio * 26;
                          return (
                            <div
                              key={`${cutFlash}-${slot.key}`}
                              className="fan-slot w-12 sm:w-14"
                              style={{
                                transform: `translateX(calc(-50% + ${x}px)) translateY(${y}px) rotate(${angle}deg)`,
                                '--fan-z': i + 1,
                              } as React.CSSProperties}
                            >
                              <div className="transition-transform duration-200 hover:-translate-y-4 focus-within:-translate-y-4">
                                <TarotCard
                                  faceUp={false}
                                  onClick={() => drawNextFromDeckIndex(slot.deckIndex)}
                                  ariaLabel={`从牌扇抽取一张牌（第 ${i + 1} 个位置）`}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </section>

        {/* Reading Journal */}
        <aside className="gold-frame flex max-h-[900px] flex-col rounded-2xl bg-[#122422]">
          <div className="border-b border-[#d1aa5e]/20 px-5 py-4">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-base font-semibold text-[#f1dfb8]">
                <Layers size={16} className="text-[#d4af61]" /> 解读手记
              </h2>
              <button
                type="button"
                onClick={onToggleSound}
                aria-label={soundEnabled ? '关闭音效' : '开启音效'}
                title={soundEnabled ? '关闭音效' : '开启音效'}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-[#d1aa5e]/25 text-[#d8ccb2] transition hover:border-[#d4af61]"
              >
                {soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
              </button>
            </div>
            {phase === 'drawing' && (
              <div className="mt-3">
                <div className="mb-1 flex justify-between text-[11px] text-[#bfb399]">
                  <span>牌位进度 {drawn.length}/{spread.positions.length}</span>
                  <span>已翻开 {drawn.filter((d) => d.revealed).length}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-white/5">
                  <div
                    className="h-full bg-[#d4af61] transition-all duration-300"
                    style={{ width: `${(drawn.filter((d) => d.revealed).length / spread.positions.length) * 100}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
            {mode === 'creation' ? (
              <>
              <CreationJournalPanel
                spread={spread}
                cards={drawn}
                phase={phase === 'idle' ? 'idle' : 'drawing'}
                project={project}
                onUpdateProject={onProjectPatch}
                onToggleChoice={(positionId, key) => {
                  const next = { ...project.choices };
                  if (next[positionId] === key) delete next[positionId];
                  else next[positionId] = key;
                  onProjectPatch({ choices: next });
                }}
                onFlip={flipCard}
                onInspect={inspectPosition}
                onRedraw={redrawPosition}
                onDrawAt={drawAtPosition}
                onGoStudio={onGoStudio}
                onGoStudioDraft={onGoStudioDraft}
                onAdoptPremise={(text) => {
                  onProjectPatch({ premiseSummary: text, creativeStage: 'volume', chapterCardKey: '' });
                  changeSpread('qicheng');
                  showNotice('开题骨架已拍板锁定，自动带入下一阶段：分卷规划');
                }}
                onAdoptVolume={(text) => {
                  onProjectPatch({ volumeOutline: text, creativeStage: 'chapter', chapterCardKey: '' });
                  changeSpread('single');
                  showNotice('本卷走法已锁定，自动带入下一阶段：分章创作');
                }}
                onSaveDraftAndGo={(text) => {
                  onProjectPatch({ draftInitial: text, draftEdited: text });
                  onGoStudioDraft();
                }}
                showNotice={showNotice}
              />
              <SpreadAiReadingPanel
                key={`creation-${sessionId}`}
                mode="creation"
                project={project}
                spread={spread}
                cards={drawn}
                topic={topic}
                question={project.chapterTask || project.volumeGoal || question}
                value={aiReading}
                onChange={setAiReading}
                onSaveToRecord={handleSaveAiReading}
                onAppendNote={(text) => {
                  const prevNotes = (project.premiseNotes || '').trim();
                  const section = `## AI 牌阵原型解牌摘录（${spread.name}）\n${text.trim()}`;
                  onProjectPatch({ premiseNotes: prevNotes ? `${prevNotes}\n\n${section}` : section });
                  showNotice('已把 AI 原型解牌暂存到「创作准备笔记」（未改动已拍板定稿）');
                }}
                showNotice={showNotice}
              />
              </>
            ) : (
            <>
            {question.trim() && (
              <div className="rounded-lg border-l-2 border-[#d4af61] bg-[#d4af61]/10 px-3 py-2 text-sm italic text-[#f0dfb9]">
                “{question.trim()}”
              </div>
            )}

            {/* Position legend before drawing */}
            {drawn.length === 0 && (
              <div className="space-y-1.5 rounded-xl border border-[#d1aa5e]/20 bg-[#0d1b19] p-3">
                <div className="mb-2 text-xs font-semibold tracking-wider text-[#d8b673]">牌位含义速查（{spread.name}）</div>
                {spread.positions.map((p, i) => (
                  <div key={p.id} className="flex items-baseline gap-2 text-xs leading-relaxed text-[#bfb399]">
                    <span className="shrink-0 font-display text-[#e8c77e]">{i + 1}.</span>
                    <span className="shrink-0 font-medium" style={{ color: p.accent ?? '#ecd28f' }}>{p.name.replace(/^\d+\s*/, '')}</span>
                    <span className="text-[11px] text-[#a89e88]">{p.hint}</span>
                  </div>
                ))}
              </div>
            )}

            {drawn.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-semibold tracking-widest text-[#c8a55d]">牌位明细</h3>
                {spread.positions.map((pos, i) => {
                  const d = drawn.find((x) => x.positionId === pos.id);
                  if (!d) {
                    return (
                      <div key={pos.id} className="flex items-center justify-between rounded-lg border border-white/5 bg-black/15 px-3 py-2 text-xs text-[#8f8672]">
                        <span className="truncate pr-2">{i + 1}. {pos.name.replace(/^\d+\s*/, '')}</span>
                        <span className="shrink-0 text-[11px]">待抽牌</span>
                      </div>
                    );
                  }
                  const card = CARD_BY_ID.get(d.cardId)!;
                  const info = d.reversed ? card.rev : card.up;
                  return (
                    <div
                      key={pos.id}
                      className="flex items-stretch gap-1.5 rounded-lg border border-[#d1aa5e]/20 bg-[#0d1c1a] p-2 transition hover:border-[#d4af61]/60"
                    >
                      <button
                        type="button"
                        onClick={() => (d.revealed ? inspectPosition(pos.id) : flipCard(pos.id))}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-md p-1 text-left"
                      >
                        <div className="w-10 shrink-0">
                          <TarotCard card={card} reversed={d.reversed} faceUp={d.revealed} size="xs" hideBadge />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1">
                            <span className="truncate text-xs" style={{ color: pos.accent ?? '#d8b673' }}>{pos.name.replace(/^\d+\s*/, '')}</span>
                            {d.revealed ? (
                              <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${d.reversed ? 'bg-[#8e382e] text-white' : 'bg-[#d4af61]/20 text-[#f2d892]'}`}>
                                {d.reversed ? '逆位' : '正位'}
                              </span>
                            ) : (
                              <span className="shrink-0 text-[10px] text-[#e8c77e]">点我翻开</span>
                            )}
                          </div>
                          {d.revealed ? (
                            <>
                              <div className="mt-0.5 truncate text-sm font-semibold text-[#f5ead2]">{card.name}</div>
                              <div className="mt-0.5 line-clamp-1 text-[11px] text-[#bfb399]">{info.keywords.join(' · ')}</div>
                            </>
                          ) : (
                            <div className="mt-1 text-[11px] text-[#8f8672]">牌背朝上 · 点击翻开</div>
                          )}
                        </div>
                      </button>
                      {phase === 'drawing' && (
                        <button
                          type="button"
                          onClick={() => redrawPosition(pos.id)}
                          disabled={remainingDeck.length === 0}
                          aria-label={`重抽${pos.name.replace(/^\d+\s*/, '')}牌位`}
                          title="重抽此位置（旧牌放回牌堆）"
                          className="flex w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-[#bfb399] transition hover:bg-white/10 hover:text-[#f2d892] disabled:opacity-30"
                        >
                          <RotateCw size={13} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {hasAnyRevealed ? (
              <div className="space-y-3 rounded-xl border border-[#d4af61]/35 bg-[#0c1a18] p-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold tracking-wider text-[#e8c77e]">整体解读</h3>
                  {!allRevealed && <span className="text-[11px] text-[#bfb399]">基于已翻开牌面</span>}
                </div>
                <div>
                  <div className="flex h-2 overflow-hidden rounded-full bg-white/5">
                    {(['火', '水', '风', '土'] as const).map((el) => {
                      const total = Object.values(elementCounts).reduce((a, b) => a + b, 0) || 1;
                      const colors: Record<string, string> = { 火: '#d97745', 水: '#5aa3c9', 风: '#c8bfa4', 土: '#a5b77a' };
                      return <div key={el} style={{ width: `${(elementCounts[el] / total) * 100}%`, backgroundColor: colors[el] }} className="transition-all duration-300" />;
                    })}
                  </div>
                  <div className="mt-1.5 flex justify-between text-[10px] text-[#bfb399]">
                    <span>火 {elementCounts['火']}</span>
                    <span>水 {elementCounts['水']}</span>
                    <span>风 {elementCounts['风']}</span>
                    <span>土 {elementCounts['土']}</span>
                  </div>
                </div>
                <div className="space-y-3 text-[13px] leading-[1.85] text-[#e9dfc8]">
                  {overall.map((p, idx) => (
                    <p key={idx}>{p}</p>
                  ))}
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-[#d1aa5e]/25 p-4 text-center text-xs leading-relaxed text-[#a99e84]">
                {phase === 'idle'
                  ? `当前为「${spread.name}」牌布预览。点击「洗牌开始占卜」，或选一张你喜欢的牌阵体验。`
                  : drawn.length > 0
                    ? '部分牌已落位但尚未翻开。点击桌面上的牌背或「一键翻开」揭晓答案。'
                    : '牌布已铺开：可直接点击桌面上发光的空牌位抽牌，或用下方牌扇抽牌。'}
              </div>
            )}
            {mode === 'fortune' && (
              <SpreadAiReadingPanel
                spread={spread}
                cards={drawn}
                topic={topic}
                question={question}
                optionA={spread.id === 'choice' || spread.id === 'triChoice' ? optionA : undefined}
                optionB={spread.id === 'choice' || spread.id === 'triChoice' ? optionB : undefined}
                optionC={spread.id === 'triChoice' ? optionC : undefined}
                value={aiReading}
                onChange={setAiReading}
                onSaveToRecord={handleSaveAiReading}
                showNotice={showNotice}
              />
            )}
            </>
            )}
          </div>

          {mode === 'creation' && phase === 'drawing' && drawn.length > 0 && (
            <div className="border-t border-[#d1aa5e]/20 p-4">
              <button
                type="button"
                onClick={handleExportSpreadPng}
                disabled={pngExporting}
                className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#d4af61]/50 bg-[#d4af61]/10 px-3 py-2 text-xs font-medium text-[#f2d892] transition hover:bg-[#d4af61]/20 disabled:cursor-wait disabled:opacity-60"
              >
                <Download size={12} /> {pngExporting ? '正在绘制牌阵图…' : '下载创作牌阵摆位图（PNG）'}
              </button>
            </div>
          )}
          {mode === 'fortune' && phase === 'drawing' && drawn.length > 0 && (
            <div className="space-y-3 border-t border-[#d1aa5e]/20 p-4">
              {hasAnyRevealed && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleSave}
                    className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#d1aa5e]/35 px-3 py-2 text-xs text-[#f0d38d] transition hover:bg-[#d4af61]/15"
                  >
                    <Save size={13} /> {allRevealed ? '已自动保存' : '保存记录'}
                  </button>
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#d1aa5e]/35 px-3 py-2 text-xs text-[#f0d38d] transition hover:bg-[#d4af61]/15"
                  >
                    {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? '已复制' : '复制解读'}
                  </button>
                  <button
                    type="button"
                    onClick={handleExport}
                    className="col-span-2 inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#d4af61] px-3 py-2 text-xs font-bold text-[#102220] transition hover:bg-[#e5c275]"
                  >
                    <Download size={13} /> 导出完整解读（Markdown）
                  </button>
                </div>
              )}

              {hasAnyRevealed && (
                <button
                  type="button"
                  onClick={() => document.getElementById('spread-ai-reading-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                  className="inline-flex min-h-10 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#8fd3c8]/45 bg-[#8fd3c8]/10 px-3 py-2 text-xs font-semibold text-[#bfece2] transition hover:bg-[#8fd3c8]/20"
                >
                  ✦ 前往 AI 深度解析牌阵{aiReading.trim() ? '（已有解析结果）' : ''} →
                </button>
              )}

              <div className="rounded-xl border border-[#d1aa5e]/25 bg-[#0d1b19] p-3">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#e8c77e]">仅导出牌阵</span>
                  <span className="text-[10px] text-[#a99e84]">不含解读正文</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleExportSpreadOnly}
                    className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-1 rounded-lg border border-[#d1aa5e]/35 px-2 py-2 text-xs text-[#f0d38d] transition hover:bg-[#d4af61]/15"
                  >
                    <Download size={12} /> 牌阵清单 .md
                  </button>
                  <button
                    type="button"
                    onClick={handleCopySpreadOnly}
                    className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-1 rounded-lg border border-[#d1aa5e]/35 px-2 py-2 text-xs text-[#f0d38d] transition hover:bg-[#d4af61]/15"
                  >
                    <Copy size={12} /> 复制清单
                  </button>
                  <button
                    type="button"
                    onClick={handleExportSpreadPng}
                    disabled={pngExporting}
                    className="col-span-2 inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#d4af61]/50 bg-[#d4af61]/10 px-3 py-2 text-xs font-medium text-[#f2d892] transition hover:bg-[#d4af61]/20 disabled:cursor-wait disabled:opacity-60"
                  >
                    <Download size={12} /> {pngExporting ? '正在绘制牌阵图…' : '下载牌阵摆位图（PNG）'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </aside>
      </div>

      <SpreadPickerModal
        open={pickerOpen}
        currentId={spread.id}
        customSpreads={customSpreads}
        onSelect={changeSpread}
        onClose={() => setPickerOpen(false)}
        onCreateCustom={openNewCustomEditor}
        onEditCustom={openEditCustomEditor}
        onDeleteCustom={handleDeleteCustomFromPicker}
      />
      {customEditor && (
        <CustomSpreadEditorModal
          key={customEditor.session}
          initialDraft={customEditor.draft}
          onSave={handleSaveCustomDraft}
          onClose={() => setCustomEditor(null)}
        />
      )}
    </div>
  );
};
