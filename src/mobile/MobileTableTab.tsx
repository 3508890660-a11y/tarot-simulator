import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Sparkles, Layers, RotateCcw, SlidersHorizontal, PenLine } from 'lucide-react';
import type { DeckPool, DrawnCard, ReadingRecord, SpreadDef, TopicId } from '@/types/tarot';
import type { TableMode } from '@/types/creative';
import { ALL_CARDS, CARD_BY_ID } from '@/data/cards';
import { TOPICS, getSpread, setCustomSpreadsRegistry } from '@/data/spreads';
import { makeId, randomInt, rollPureReversed, rollReversed, shuffle } from '@/lib/random';
import { buildOverallReading, formatReadingMarkdown } from '@/lib/interpret';
import { TarotCard } from '@/components/TarotCard';
import { SpreadBoard } from '@/components/SpreadBoard';
import { SpreadPickerModal } from '@/components/SpreadPickerModal';
import { useLocalStorage } from '@/hooks/useLocalStorage';
import { createBlankCustomSpread } from '@/lib/customSpreads';
import type { MobileData } from './shared';
import { BottomSheet, btnPrimary, btnSecondary, cardCls, inputCls, labelCls } from './ui';
import { downloadTextFile as downloadTextMobile } from '@/lib/exportSpread';

const CustomSpreadEditorModal = lazy(() => import('@/components/CustomSpreadEditorModal').then((m) => ({ default: m.CustomSpreadEditorModal })));
const SpreadAiReadingPanel = lazy(() => import('@/components/SpreadAiReadingPanel').then((m) => ({ default: m.SpreadAiReadingPanel })));

type MobilePhase = 'idle' | 'drawing';

interface MobileTableSession {
  spreadId: string;
  topic: TopicId;
  question: string;
  optionA: string;
  optionB: string;
  optionC: string;
  deckPool: DeckPool;
  reversedRatio: number;
  reversedRandom: boolean;
  phase: MobilePhase;
  drawn: DrawnCard[];
  remainingDeck: number[];
  sessionId: string;
  sessionDate: string;
  aiReading: string;
}

function createSession(spreadId = 'three'): MobileTableSession {
  return {
    spreadId,
    topic: 'general',
    question: '',
    optionA: '选项 A',
    optionB: '选项 B',
    optionC: '选项 C',
    deckPool: 'all',
    reversedRatio: 35,
    reversedRandom: false,
    phase: 'idle',
    drawn: [],
    remainingDeck: shuffle(ALL_CARDS.map((c) => c.id)),
    sessionId: makeId(),
    sessionDate: new Date().toISOString(),
    aiReading: '',
  };
}

function poolIds(pool: DeckPool): number[] {
  return ALL_CARDS.filter((c) => pool === 'all' ? true : pool === 'major' ? c.arcana === 'major' : c.arcana !== 'major').map((c) => c.id);
}

export const MobileTableTab: React.FC<{
  data: MobileData;
  loadRequest?: { record: ReadingRecord; nonce: number } | null;
  notice: (msg: string) => void;
}> = ({ data, loadRequest, notice }) => {
  const { project, customSpreads } = data;
  const [mode, setMode] = useState<TableMode>('fortune');
  const [session, setSession] = useLocalStorage<MobileTableSession>('astral-mobile-table-session-v1', createSession('three'));
  const [pickerOpen, setPickerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [inspectPosId, setInspectPosId] = useState<string | null>(null);
  const [readingOpen, setReadingOpen] = useState(true);
  const [customEditor, setCustomEditor] = useState<{ session: number; draft: SpreadDef } | null>(null);
  const archivedRef = useRef('');
  const savedSigRef = useRef('');

  const spread = useMemo(() => customSpreads.find((s) => s.id === session.spreadId) || getSpread(session.spreadId), [customSpreads, session.spreadId]);

  const patch = useCallback((p: Partial<MobileTableSession>) => setSession((prev) => ({ ...prev, ...p })), [setSession]);

  // 从记录页「载入牌桌」
  useEffect(() => {
    if (!loadRequest) return;
    const r = loadRequest.record;
    setSession((prev) => ({
      ...prev,
      spreadId: r.spreadId,
      topic: r.topic,
      question: r.question,
      deckPool: r.deckPool || 'all',
      drawn: r.cards.map((c) => ({ ...c, revealed: true })),
      remainingDeck: shuffle(poolIds(r.deckPool || 'all').filter((id) => !r.cards.some((d) => d.cardId === id))),
      sessionId: r.id,
      sessionDate: r.createdAt,
      phase: 'drawing',
      aiReading: r.aiReading || '',
    }));
    notice('已把所选记录载入手机牌桌');
  }, [loadRequest, setSession, notice]);

  const changeSpread = useCallback((id: string) => {
    patch({ spreadId: id, drawn: [], phase: 'idle', aiReading: '', sessionId: makeId(), remainingDeck: shuffle(poolIds(session.deckPool)) });
  }, [patch, session.deckPool]);

  const startShuffle = () => {
    patch({ phase: 'drawing', drawn: [], aiReading: '', sessionId: makeId(), sessionDate: new Date().toISOString(), remainingDeck: shuffle(poolIds(session.deckPool)) });
    notice('牌流已洗匀：点牌位抽牌，或点下方「一键抽完并翻开」');
  };

  const drawAt = useCallback((positionId: string) => {
    setSession((prev) => {
      if (prev.phase !== 'drawing') return prev;
      if (prev.drawn.some((d) => d.positionId === positionId)) return prev;
      if (!spread.positions.some((p) => p.id === positionId)) return prev;
      const deck = prev.remainingDeck.length ? [...prev.remainingDeck] : shuffle(poolIds(prev.deckPool));
      const idx = randomInt(deck.length);
      const cardId = deck[idx];
      deck.splice(idx, 1);
      const reversed = prev.reversedRandom ? rollPureReversed() : rollReversed(prev.reversedRatio);
      const nextDrawn = [...prev.drawn, { positionId, cardId, reversed, revealed: false, drawOrder: prev.drawn.length }];
      return { ...prev, drawn: nextDrawn, remainingDeck: deck };
    });
  }, [setSession, spread]);

  const flipCard = useCallback((positionId: string) => {
    setSession((prev) => ({ ...prev, drawn: prev.drawn.map((d) => d.positionId === positionId ? { ...d, revealed: true } : d) }));
  }, [setSession]);

  const drawAllAndFlip = () => {
    setSession((prev) => {
      if (prev.phase !== 'drawing') return prev;
      let deck = prev.remainingDeck.length ? [...prev.remainingDeck] : shuffle(poolIds(prev.deckPool));
      const next = [...prev.drawn];
      for (const pos of spread.positions) {
        if (next.some((d) => d.positionId === pos.id)) continue;
        if (!deck.length) deck = shuffle(poolIds(prev.deckPool).filter((id) => !next.some((d) => d.cardId === id)));
        const idx = randomInt(deck.length);
        const cardId = deck[idx];
        deck.splice(idx, 1);
        next.push({
          positionId: pos.id,
          cardId,
          reversed: prev.reversedRandom ? rollPureReversed() : rollReversed(prev.reversedRatio),
          revealed: true,
          drawOrder: next.length,
        });
      }
      return { ...prev, drawn: next, remainingDeck: deck };
    });
    notice('已全部落牌并翻开，点击查看牌位含义');
  };

  const redrawPos = (positionId: string) => {
    setSession((prev) => {
      if (prev.remainingDeck.length <= 1) return prev;
      const d = prev.drawn.find((x) => x.positionId === positionId);
      if (!d) return prev;
      const deck = prev.remainingDeck.filter((id) => id !== d.cardId);
      const cardId = deck.splice(randomInt(deck.length), 1)[0];
      const reversed = prev.reversedRandom ? rollPureReversed() : rollReversed(prev.reversedRatio);
      return { ...prev, drawn: prev.drawn.map((x) => x.positionId === positionId ? { ...x, cardId, reversed, revealed: false } : x), remainingDeck: deck };
    });
    setInspectPosId(null);
    notice('已重抽该位置，牌背朝上待翻开');
  };

  const buildRecord = useCallback((): ReadingRecord => ({
    id: session.sessionId,
    createdAt: session.sessionDate,
    spreadId: spread.id,
    topic: session.topic,
    question: session.question,
    optionA: session.optionA,
    optionB: session.optionB,
    optionC: session.optionC,
    deckPool: session.deckPool,
    cards: session.drawn.map((d) => ({ ...d })),
    ...(session.aiReading.trim() ? { aiReading: session.aiReading, aiReadingAt: new Date().toISOString() } : {}),
  }), [session, spread.id]);

  const allRevealed = session.phase === 'drawing' && session.drawn.length === spread.positions.length && spread.positions.length > 0 && session.drawn.every((d) => d.revealed);

  // 全部翻开后自动保存到占卜记录（与 Web 共享同一存储键与结构）
  useEffect(() => {
    if (!allRevealed) return;
    const sig = `${session.sessionId}:${session.drawn.map((d) => `${d.cardId}:${d.reversed}`).join(',')}`;
    if (savedSigRef.current === sig) return;
    savedSigRef.current = sig;
    data.upsertRecord(buildRecord());
  }, [allRevealed, session, buildRecord, data]);

  // 创作模式下自动归档到当前书抽牌档案
  useEffect(() => {
    if (!allRevealed || mode !== 'creation') return;
    if (archivedRef.current === session.sessionId) return;
    archivedRef.current = session.sessionId;
    data.archiveDraw({
      id: makeId(),
      sessionId: session.sessionId,
      createdAt: new Date().toISOString(),
      spreadId: spread.id,
      stage: project.creativeStage,
      label: `${spread.name} · ${session.question || '手机创作抽牌'}`,
      cards: session.drawn.map((d) => ({ ...d })),
      ...(session.aiReading.trim() ? { aiReading: session.aiReading } : {}),
    });
    notice('创作抽牌已自动归档到当前书「抽牌档案」');
  }, [allRevealed, mode, session, spread.id, spread.name, project.creativeStage, data, notice]);

  const handleSaveAiReading = (text: string) => {
    patch({ aiReading: text });
    data.upsertRecord({ ...buildRecord(), aiReading: text, aiReadingAt: new Date().toISOString() });
  };

  const exportRecordMd = () => {
    downloadTextMobile(formatReadingMarkdown({
      spread,
      cards: session.drawn,
      topic: session.topic,
      question: session.question,
      optionA: session.optionA,
      optionB: session.optionB,
      optionC: session.optionC,
      aiReading: session.aiReading,
    }), `塔罗记录-${spread.name}-${session.sessionDate.slice(0, 10)}.md`);
  };

  const inspectPos = inspectPosId ? spread.positions.find((p) => p.id === inspectPosId) : undefined;
  const inspectDrawn = inspectPosId ? session.drawn.find((d) => d.positionId === inspectPosId) : undefined;
  const inspectCard = inspectDrawn ? CARD_BY_ID.get(inspectDrawn.cardId) : undefined;
  const inspectInfo = inspectCard ? (inspectDrawn?.reversed ? inspectCard.rev : inspectCard.up) : undefined;

  const openCustomEditorNew = () => {
    const id = `custom_${Date.now().toString(36)}`;
    setCustomEditor({ session: Date.now(), draft: createBlankCustomSpread(id) });
  };

  return (
    <div className="space-y-4 pb-4" data-mobile-tab-view="table">
      {/* 模式切换 */}
      <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-[#d1aa5e]/25 bg-[#0c1b19] p-1.5">
        <button type="button" onClick={() => setMode('fortune')} aria-pressed={mode === 'fortune'} className={`min-h-10 rounded-xl text-sm font-semibold transition ${mode === 'fortune' ? 'bg-[#d4af61] text-[#102220]' : 'text-[#d8ccb2]'}`}>日常占卜</button>
        <button type="button" onClick={() => setMode('creation')} aria-pressed={mode === 'creation'} className={`min-h-10 rounded-xl text-sm font-semibold transition ${mode === 'creation' ? 'bg-[#d4af61] text-[#102220]' : 'text-[#d8ccb2]'}`}>小说创作抽牌</button>
      </div>

      {/* 牌阵选择栏 */}
      <div className={cardCls}>
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate text-base font-bold text-[#f5e4b8]">{spread.name}</span>
              <span className="rounded-full bg-[#d4af61]/20 px-2 py-0.5 text-[11px] text-[#f0d38d]">{spread.positions.length} 张</span>
            </div>
            <p className="mt-1 line-clamp-2 text-xs text-[#bfb399]">{spread.bestFor}</p>
          </div>
          <button type="button" onClick={() => setPickerOpen(true)} aria-label="手机选择牌阵" className={btnSecondary}>换牌阵</button>
        </div>

        {mode === 'creation' && (
          <div className="mt-3 rounded-xl border border-[#8fd3c8]/25 bg-[#0c1d1a] p-3 text-xs text-[#bfece2]">
            当前关联书：<b>《{project.bookTitle || '未命名作品'}》</b> · 阶段「{project.creativeStage === 'premise' ? '开题立项' : project.creativeStage === 'volume' ? '分卷规划' : '分章创作'}」。抽满翻开会自动进该书抽牌档案。
          </div>
        )}

        <div className="mt-3">
          <label className={labelCls} htmlFor="mobile-question">默念或输入你的问题（可留空）</label>
          <input id="mobile-question" aria-label="手机占卜问题" type="text" value={session.question} onChange={(e) => patch({ question: e.target.value })} maxLength={80} placeholder="如：这次投稿能否过审？" className={inputCls} />
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <button type="button" onClick={() => setSettingsOpen((v) => !v)} aria-expanded={settingsOpen} className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 px-3 text-xs text-[#d8ccb2]">
            <SlidersHorizontal size={14} /> 牌堆与正逆（{session.deckPool === 'all' ? '混合78' : session.deckPool === 'major' ? '大阿22' : '小阿56'} · {session.reversedRandom ? '逆位纯随机' : `逆位${session.reversedRatio}%`}）
          </button>
          <button type="button" onClick={() => { openCustomEditorNew(); }} aria-label="手机新建自定义牌阵" className="inline-flex min-h-10 cursor-pointer items-center gap-1 text-xs text-[#bfece2]">
            <PenLine size={13} /> 自定义牌阵
          </button>
        </div>

        {settingsOpen && (
          <div className="mt-3 space-y-3 rounded-xl border border-[#d1aa5e]/15 bg-[#0c1b19] p-3 text-xs">
            <div>
              <div className="mb-1.5 text-[#bfb399]">牌堆范围</div>
              <div className="grid grid-cols-3 gap-2">
                {([['all', '混合 78'], ['major', '仅大阿 22'], ['minor', '仅小阿 56']] as [DeckPool, string][]).map(([id, label]) => (
                  <button key={id} type="button" disabled={session.phase === 'drawing' && session.drawn.length > 0} onClick={() => patch({ deckPool: id, remainingDeck: shuffle(poolIds(id)) })} className={`min-h-10 rounded-lg border ${session.deckPool === id ? 'border-[#d4af61] bg-[#d4af61]/20 text-[#f2d892]' : 'border-white/10 text-[#d8ccb2]'}`}>{label}</button>
                ))}
              </div>
            </div>
            <div>
              <div className="mb-1.5 text-[#bfb399]">占卜主题</div>
              <div className="flex flex-wrap gap-1.5">
                {TOPICS.map((t) => (
                  <button key={t.id} type="button" onClick={() => patch({ topic: t.id })} className={`min-h-9 rounded-full px-3 text-xs ${session.topic === t.id ? 'bg-[#d4af61] font-bold text-[#102220]' : 'bg-white/5 text-[#d8ccb2]'}`}>{t.name}</button>
                ))}
              </div>
            </div>
            <label className="flex items-center justify-between gap-3 text-[#d8ccb2]">
              <span>逆位概率：{session.reversedRatio}%</span>
              <input type="range" min={0} max={100} step={5} value={session.reversedRatio} aria-label="手机逆位概率" disabled={session.reversedRandom} onChange={(e) => patch({ reversedRatio: Number(e.target.value) })} className="w-40 accent-[#d4af61]" />
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-[#bfece2]">
              <input type="checkbox" aria-label="手机逆位纯随机" checked={session.reversedRandom} onChange={(e) => patch({ reversedRandom: e.target.checked })} className="accent-[#8fd3c8]" />
              逆位纯随机（每张独立 50/50，不设配额）
            </label>
          </div>
        )}

        {/* 抽牌动作区 */}
        <div className="mt-4 space-y-2.5">
          {session.phase === 'idle' ? (
            <button type="button" onClick={startShuffle} aria-label="手机开始洗牌" className={`${btnPrimary} flex w-full items-center justify-center gap-2 text-base`}>
              <Sparkles size={18} /> 洗牌开始占卜
            </button>
          ) : (
            <>
              <div className="flex items-center justify-between text-xs text-[#bfb399]">
                <span>已落牌 {session.drawn.length}/{spread.positions.length} · 牌堆余 {session.remainingDeck.length}</span>
                {allRevealed && <span className="text-[#b4f0cf]">已自动保存记录</span>}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={drawAllAndFlip} aria-label="手机一键抽完并翻开" className={btnPrimary}>
                  {session.drawn.length ? '抽满剩余并翻开' : '一键抽完并翻开'}
                </button>
                {session.drawn.some((d) => !d.revealed) ? (
                  <button type="button" onClick={() => patch({ drawn: session.drawn.map((d) => ({ ...d, revealed: true })) })} aria-label="手机一键翻开" className={btnSecondary}>一键翻开牌面</button>
                ) : (
                  <button type="button" onClick={startShuffle} aria-label="手机重新占卜" className={btnSecondary}><RotateCcw size={13} className="mr-1 inline" />重新抽一局</button>
                )}
              </div>
            </>
          )}
          <p className="text-[11px] leading-relaxed text-[#9c927c]">点击牌位空框可直接抽入该位；点牌背翻牌，点已翻牌查看正逆位牌意与重抽。</p>
        </div>
      </div>

      {/* 牌布（复用内置响应式移动网格与绝对坐标桌面网格） */}
      <div className={`${cardCls} !p-3`}>
        <div className="mb-1 flex items-center gap-1.5 text-xs text-[#c8a55d]"><Layers size={13} /> {spread.name}</div>
        <SpreadBoard
          spread={spread}
          cards={session.drawn}
          phase={session.phase}
          onDrawAt={drawAt}
          onFlip={flipCard}
          onInspect={setInspectPosId}
          onRedraw={redrawPos}
          canRedraw={session.remainingDeck.length > 0}
          optionA={session.optionA}
          optionB={session.optionB}
          optionC={session.optionC}
        />
      </div>

      {/* 整体解读 */}
      {session.drawn.length > 0 && (
        <div className={cardCls}>
          <button type="button" onClick={() => setReadingOpen((v) => !v)} aria-expanded={readingOpen} className="flex w-full items-center justify-between text-left text-sm font-bold text-[#f5e4b8]">
            <span>整体解读 · 结构能量速览</span>
            <span className="text-xs text-[#c8a55d]">{readingOpen ? '收起' : '展开'}</span>
          </button>
          {readingOpen && (
            <div className="mt-3 space-y-2.5 text-[13px] leading-[1.8] text-[#e9dfc8]">
              {buildOverallReading({ spread, cards: session.drawn, topic: session.topic, question: session.question }).map((p, i) => <p key={i}>{p}</p>)}
              {allRevealed && <button type="button" onClick={exportRecordMd} className="text-xs text-[#8fd3c8] underline">导出本局 Markdown</button>}
            </div>
          )}
        </div>
      )}

      {/* AI 解析面板（与 Web 共用，支持流式/续写/追问并自动入记录） */}
      <Suspense fallback={<div className={`${cardCls} text-xs text-[#e8c77e]`}>正在加载 AI 解牌面板…</div>}>
        <SpreadAiReadingPanel
          mode={mode === 'creation' ? 'creation' : 'fortune'}
          project={mode === 'creation' ? project : null}
          spread={spread}
          cards={session.drawn}
          topic={session.topic}
          question={mode === 'creation' ? (project.chapterTask || project.volumeGoal || session.question) : session.question}
          optionA={spread.id === 'choice' || spread.id === 'triChoice' ? session.optionA : undefined}
          optionB={spread.id === 'choice' || spread.id === 'triChoice' ? session.optionB : undefined}
          optionC={spread.id === 'triChoice' ? session.optionC : undefined}
          value={session.aiReading}
          onChange={(text) => patch({ aiReading: text })}
          onSaveToRecord={handleSaveAiReading}
          showNotice={notice}
        />
      </Suspense>

      {/* 牌位详情底部 Sheet */}
      <BottomSheet open={Boolean(inspectPos && inspectDrawn)} title={inspectPos ? `${inspectPos.name} · ${inspectCard?.name || ''}` : '牌位详情'} onClose={() => setInspectPosId(null)}>
        {inspectPos && inspectDrawn && inspectCard && inspectInfo && (
          <div className="space-y-4">
            <div className="flex items-center gap-4">
              <div className="w-24 shrink-0"><TarotCard card={inspectCard} reversed={inspectDrawn.reversed} faceUp={inspectDrawn.revealed} size="md" /></div>
              <div className="space-y-1.5 text-xs">
                <div className="text-base font-bold text-[#f5e4b8]">{inspectCard.name} · {inspectDrawn.reversed ? '逆位' : '正位'}</div>
                <div className="text-[#bfb399]">{inspectCard.enName} ｜ {inspectCard.element}元素 ｜ {inspectCard.astro}</div>
                <div className="text-[#f0d38d]">关键词：{inspectInfo.keywords.join(' · ')}</div>
              </div>
            </div>
            <div className="rounded-xl border border-[#d1aa5e]/20 bg-[#091815] p-3 text-xs">
              <div className="font-semibold text-[#e8c77e]">牌位含义</div>
              <p className="mt-1 text-[#d8ccb2]">{inspectPos.hint}</p>
            </div>
            <div className="rounded-xl border border-white/10 bg-[#091815] p-3 text-sm leading-relaxed text-[#e9dfc8]">
              <div className="mb-1 text-xs font-semibold text-[#bfece2]">牌意（{inspectDrawn.reversed ? '逆位' : '正位'}）</div>
              <p>{inspectInfo.text}</p>
              <div className="mt-2 text-xs font-semibold text-[#f0d38d]">行动建议</div>
              <p className="text-xs text-[#d8ccb2]">{inspectInfo.advice}</p>
            </div>
            {session.phase === 'drawing' && (
              <div className="flex gap-2">
                {!inspectDrawn.revealed && <button type="button" onClick={() => { flipCard(inspectDrawn.positionId); }} className={btnPrimary}>翻开这张牌</button>}
                <button type="button" onClick={() => redrawPos(inspectDrawn.positionId)} className={btnSecondary}>重抽此位置</button>
              </div>
            )}
          </div>
        )}
      </BottomSheet>

      <SpreadPickerModal
        open={pickerOpen}
        currentId={spread.id}
        customSpreads={customSpreads}
        onSelect={changeSpread}
        onClose={() => setPickerOpen(false)}
        onCreateCustom={openCustomEditorNew}
        onEditCustom={(sp) => setCustomEditor({ session: Date.now(), draft: JSON.parse(JSON.stringify(sp)) as SpreadDef })}
        onDeleteCustom={(id) => data.removeCustomSpread(id)}
      />

      {customEditor && (
        <Suspense fallback={null}>
          <CustomSpreadEditorModal
            key={customEditor.session}
            initialDraft={customEditor.draft}
            onSave={(draft, saveAsNew) => {
              const id = saveAsNew || !draft.id.startsWith('custom_') ? `custom_${Date.now().toString(36)}` : draft.id;
              const next: SpreadDef = { ...draft, id };
              data.saveCustomSpread(next);
              setCustomSpreadsRegistry([next, ...customSpreads.filter((s) => s.id !== next.id)]);
              setCustomEditor(null);
              changeSpread(next.id);
              notice(`已保存并切换「我的牌阵」：${next.name}`);
            }}
            onClose={() => setCustomEditor(null)}
          />
        </Suspense>
      )}
    </div>
  );
};
