import React, { useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Copy, Download, RotateCw, ShieldAlert, Sparkles, ArrowRight, PenTool, Layers, BookMarked, Compass, Globe, Loader2, AlertTriangle } from 'lucide-react';
import type { CreativeProject, CreativeStage } from '@/types/creative';
import type { DrawnCard, SpreadDef } from '@/types/tarot';
import { CARD_BY_ID } from '@/data/cards';
import { getArchetype } from '@/data/archetypes';
import { analyzePattern, extractRedlineKeywords, getCandidateDirections, scanRedlineWarnings } from '@/lib/creationAnalysis';
import { buildPremisePrompt, buildPromptA, buildPromptB, buildWorldbuildingPrompt, PREMISE_FOCUS_OPTIONS } from '@/lib/creativePrompts';
import { extractBookTitles, searchBookTitles, upsertReferenceNotes } from '@/lib/webSearch';
import { useWebSearchSettings } from '@/hooks/useWebSearchSettings';
import { WebSearchSettingsModal } from './WebSearchSettingsModal';
import { systemPromptForStage } from '@/lib/llmClient';
import { downloadTextFile } from '@/lib/exportSpread';
import { DirectAiPanel } from './DirectAiPanel';
import { WorldbuildingPanel } from './WorldbuildingPanel';
import { LockedSummaryCard } from './LockedSummaryCard';
import { useChatSidebar } from './ChatSidebarContext';

interface Props {
  spread: SpreadDef;
  cards: DrawnCard[];
  phase: 'idle' | 'drawing';
  project: CreativeProject;
  onUpdateProject: (patch: Partial<CreativeProject>) => void;
  onToggleChoice: (positionId: string, key: 'A' | 'B') => void;
  onFlip: (positionId: string) => void;
  onInspect: (positionId: string) => void;
  onRedraw: (positionId: string) => void;
  onDrawAt: (positionId: string) => void;
  onGoStudio: () => void;
  onGoStudioDraft: () => void;
  onAdoptPremise: (text: string) => void;
  onAdoptVolume: (text: string) => void;
  onSaveDraftAndGo: (text: string) => void;
  showNotice: (msg: string) => void;
}

const GENRE_PRESETS = ['现实悬疑', '都市情感', '奇幻史诗', '科幻', '古言权谋', '推理', '末世', '仙侠', '群像正剧', '校园'];

const STAGE_META: Record<CreativeStage, { label: string; hint: string; icon: typeof Compass; fileTag: string }> = {
  premise: { label: '① 开题立项（前期准备）', hint: '开题可做多轮前期准备：选聚焦方向发散或磨单项、检索《》参考作品、暂存准备笔记；确认拍板后才进入分卷。', icon: Compass, fileTag: '开题提示词' },
  volume: { label: '② 分卷规划', hint: '在已锁定的立项骨架内，排出本卷四拍与冲突走法。', icon: Layers, fileTag: '模板A-分卷映射' },
  chapter: { label: '③ 分章创作', hint: '挂一牌心理机制 + 本章任务与信息上限，直出或复制初稿。', icon: BookMarked, fileTag: '模板B-章节初稿' },
};

async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
  }
}

export const CreationJournalPanel: React.FC<Props> = ({
  spread, cards, phase, project, onUpdateProject, onToggleChoice, onFlip, onInspect, onRedraw, onDrawAt, onGoStudio, onGoStudioDraft, onAdoptPremise, onAdoptVolume, onSaveDraftAndGo, showNotice,
}) => {
  const [ironOpen, setIronOpen] = useState(false);
  const { openChat } = useChatSidebar();
  const [archOpen, setArchOpen] = useState(false);
  const [wsSettings] = useWebSearchSettings();
  const [wsModalOpen, setWsModalOpen] = useState(false);
  const [searchingRefs, setSearchingRefs] = useState(false);
  const [refSearchProgress, setRefSearchProgress] = useState('');
  const [refSearchMsg, setRefSearchMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmLockText, setConfirmLockText] = useState<string | null>(null);
  const stage: CreativeStage = project.creativeStage || 'premise';
  const isWorldSpread = spread.id === 'worldbuilding';
  const pattern = useMemo(() => analyzePattern(spread, cards), [spread, cards]);
  const keywords = useMemo(() => extractRedlineKeywords(project), [project]);
  const warnings = useMemo(() => scanRedlineWarnings(cards, spread, keywords), [cards, spread, keywords]);

  const effectiveProject = useMemo<CreativeProject>(() => {
    const lastDraw = cards.length > 0
      ? { spreadId: spread.id, cards, updatedAt: project.lastDraw?.updatedAt || '' }
      : project.lastDraw;
    const revealedIds = cards.filter((c) => c.revealed).map((c) => c.positionId);
    const chapterCardKey = revealedIds.length > 0 && !revealedIds.includes(project.chapterCardKey)
      ? revealedIds[0]
      : project.chapterCardKey;
    return { ...project, lastDraw, chapterCardKey };
  }, [project, cards, spread.id]);

  const stagePrompt = useMemo(() => {
    if (isWorldSpread) return buildWorldbuildingPrompt(effectiveProject, spread, cards);
    if (stage === 'premise') return buildPremisePrompt(effectiveProject, spread, cards);
    if (stage === 'volume') return buildPromptA(effectiveProject, spread, cards);
    return buildPromptB(effectiveProject, spread);
  }, [isWorldSpread, stage, effectiveProject, spread, cards]);

  const aiPanelTitle = isWorldSpread
    ? '世界观六芒星 · AI 解析与深化'
    : `${stage === 'premise' ? '开题' : stage === 'volume' ? '分卷' : '分章'}解析 · AI 直连生成`;

  const appendPremiseNotes = (t: string) => {
    const clean = t.trim();
    if (!clean) return;
    const stamp = new Date().toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    const prev = project.premiseNotes.trim();
    const next = prev ? `${prev}\n\n---\n\n**[暂存 ${stamp}]**\n${clean}` : `**[暂存 ${stamp}]**\n${clean}`;
    onUpdateProject({ premiseNotes: next });
    setConfirmLockText(null);
    showNotice('已暂存到「开题前期准备笔记」：未锁定立项、未进入分卷，可继续抽牌或多轮打磨');
  };

  const directActions = useMemo(() => {
    if (isWorldSpread) {
      return [
        { label: '确认写入开题骨架并进入分卷', onApply: (t: string) => setConfirmLockText(t) },
        {
          label: '追加到「世界总纲」笔记',
          primary: true,
          onApply: (t: string) => {
            onUpdateProject({ worldOverview: project.worldOverview.trim() ? `${project.worldOverview.trim()}\n\n${t}` : t });
            showNotice('已追加到世界观总纲（可在下方世界观设定集中精简）');
          },
        },
      ];
    }
    if (stage === 'premise') {
      return [
        { label: '暂存到「开题准备笔记」（不进分卷）', primary: true, onApply: appendPremiseNotes },
        { label: '确认立项定稿并进入分卷 →', onApply: (t: string) => setConfirmLockText(t) },
      ];
    }
    if (stage === 'volume') {
      return [{ label: '锁定本卷走法并进入分章', primary: true, onApply: onAdoptVolume }];
    }
    return [
      { label: '锁定为初稿快照并去改稿', primary: true, onApply: onSaveDraftAndGo },
      {
        label: '仅存入初稿快照',
        onApply: (t: string) => {
          onUpdateProject({ draftInitial: t });
          showNotice('已存入初稿快照，可随时去创作工作台改稿');
        },
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isWorldSpread, stage, onAdoptPremise, onAdoptVolume, onSaveDraftAndGo, onUpdateProject, project.worldOverview, project.premiseNotes, showNotice]);

  const refTitles = useMemo(
    () => extractBookTitles([project.seedIdea, project.avoidTropes, project.premiseNotes, project.premiseExtraPrompt].join('\n')),
    [project.seedIdea, project.avoidTropes, project.premiseNotes, project.premiseExtraPrompt],
  );

  const handleSearchReferences = async () => {
    if (!refTitles.length || searchingRefs) return;
    if (!wsSettings.enabled) {
      setRefSearchMsg({ ok: false, text: '联网搜索总开关当前是关闭的，请点右侧「联网设置」开启后再检索。' });
      return;
    }
    setSearchingRefs(true);
    setRefSearchMsg(null);
    try {
      const { outcomes, errors } = await searchBookTitles(refTitles, wsSettings, {
        onProgress: (cur, done, total) => setRefSearchProgress(`正在检索《${cur}》（第 ${done + 1}/${total} 部）…`),
      });
      if (outcomes.length) {
        onUpdateProject({ referenceNotes: upsertReferenceNotes(project.referenceNotes, outcomes.map((o) => o.markdown)) });
      }
      const errTitles = Object.keys(errors);
      setRefSearchMsg({
        ok: outcomes.length > 0,
        text: [
          outcomes.length ? `已更新 ${outcomes.length} 部作品资料：${outcomes.map((o) => `《${o.title}》`).join('、')}（已自动注入开题/分卷/分章提示词）` : '',
          errTitles.length ? `未成功：${errTitles.map((k) => `《${k}》（${errors[k].slice(0, 60)}）`).join('、')}` : '',
        ].filter(Boolean).join('；'),
      });
    } catch (e) {
      setRefSearchMsg({ ok: false, text: (e as Error).message });
    } finally {
      setSearchingRefs(false);
      setRefSearchProgress('');
    }
  };

  const drawnPositions = spread.positions.filter((p) => cards.some((c) => c.positionId === p.id));
  const chosenCount = drawnPositions.filter((p) => project.choices[p.id]).length;
  const revealedCards = cards.filter((c) => c.revealed);
  const meta = STAGE_META[stage];
  const ironCount = project.ironRules.split(/\r?\n/).filter((l) => l.trim()).length;

  const toggleGenre = (tag: string) => {
    const has = project.genreTags.includes(tag);
    onUpdateProject({ genreTags: has ? project.genreTags.filter((t) => t !== tag) : [...project.genreTags, tag] });
  };

  const handleCopyStagePrompt = async () => {
    if (stage !== 'chapter' && cards.length === 0) {
      showNotice('提示词尚未包含抽牌结果（也可先直接复制骨架，建议先抽牌效果更好）');
    }
    await copyText(stagePrompt);
    showNotice(`${isWorldSpread ? '世界观设定提示词' : meta.fileTag}已复制：可粘贴给任意外部 AI`);
  };

  return (
    <div className="space-y-3.5">
      {/* Slim top bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#d4af61]/25 bg-[#d4af61]/[0.06] px-3 py-2 text-[11px] text-[#d8ccb2]">
        <span className="text-[#efe0bd]">塔罗提供原型约束，<strong>人拍板定稿</strong>后自动带入下一阶段</span>
        <button
          type="button"
          onClick={onGoStudio}
          className="inline-flex cursor-pointer items-center gap-1 font-semibold text-[#e8c77e] underline-offset-2 hover:underline"
        >
          <PenTool size={11} /> 账本与铁律 <ArrowRight size={10} />
        </button>
      </div>

      {/* Top: Premise / Spread archetype & pattern analysis — pinned to the very top */}
      <div className="space-y-3 rounded-xl border border-[#d4af61]/45 bg-[#0d1e1b] p-3.5" data-testid="top-spread-analysis">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-xs font-bold tracking-wider text-[#f2d892]">
            <Sparkles size={13} className="text-[#e8c77e]" /> {spread.id === 'premise' ? '开题星盘解析' : isWorldSpread ? '世界观六芒星解析' : `${spread.name}解析`}（先看结构，再看牌位原型）
          </h3>
          <span className="text-[10px] text-[#9c927c]">已抽 {cards.length}/{spread.positions.length} · 翻牌后实时更新</span>
        </div>
        {cards.length === 0 ? (
          <p className="rounded-lg bg-black/20 px-3 py-2.5 text-xs leading-relaxed text-[#bfb399]">
            尚未抽牌：点左侧牌桌上的「洗牌开始占卜」抽牌并翻开后，这里会在<strong className="text-[#f2d892]">最上方</strong>给出牌形结构解析与每个牌位的原型动作解析。也可先在下方输入点子种子。
          </p>
        ) : (
          <>
            <ul className="space-y-1 rounded-lg bg-black/25 p-2.5 text-[11px] leading-relaxed text-[#e8dec8]">
              {pattern.summaryLines.slice(0, 3).map((line, i) => (
                <li key={i} className="flex gap-1.5"><span className="text-[#d4af61]">•</span><span>{line}</span></li>
              ))}
            </ul>
            {pattern.summaryLines.length > 3 && (
              <details className="text-[11px]">
                <summary className="cursor-pointer text-[#c8a55d]">展开其余 {pattern.summaryLines.length - 3} 条牌形结构分析</summary>
                <ul className="mt-1.5 space-y-1 rounded-lg bg-black/20 p-2.5 text-[11px] leading-relaxed text-[#d8ccb2]">
                  {pattern.summaryLines.slice(3).map((line, i) => <li key={i}>• {line}</li>)}
                </ul>
              </details>
            )}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {spread.positions.map((pos) => {
                const d = cards.find((c) => c.positionId === pos.id);
                const card = d ? CARD_BY_ID.get(d.cardId) : undefined;
                const arch = card && d?.revealed ? getArchetype(card, d.reversed) : null;
                return (
                  <div key={pos.id} className="rounded-lg border border-[#d1aa5e]/20 bg-[#0a1715] p-2.5">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-[11px] font-bold" style={{ color: pos.accent || '#e8c77e' }}>{pos.name}</span>
                      {d ? (
                        d.revealed ? (
                          <span className={`rounded px-1.5 py-0.5 text-[10px] ${d.reversed ? 'bg-[#8e382e] text-white' : 'bg-[#d4af61]/20 text-[#f2d892]'}`}>{d.reversed ? '逆位' : '正位'}</span>
                        ) : (
                          <button type="button" onClick={() => onFlip(pos.id)} className="cursor-pointer rounded bg-[#d4af61]/20 px-2 py-0.5 text-[10px] text-[#f2d892] hover:bg-[#d4af61]/30">翻开看解析</button>
                        )
                      ) : (
                        phase === 'drawing' ? <button type="button" onClick={() => onDrawAt(pos.id)} className="cursor-pointer text-[10px] text-[#e8c77e] hover:underline">抽此位</button> : <span className="text-[10px] text-[#8f8672]">待抽</span>
                      )}
                    </div>
                    {d && card && arch ? (
                      <>
                        <button type="button" onClick={() => onInspect(pos.id)} className="mt-1 cursor-pointer text-left text-xs font-semibold text-[#f5ead2] hover:text-[#f2d892] hover:underline">{card.name}</button>
                        <p className="mt-1 text-[11px] leading-relaxed text-[#e8dec8]"><span className="text-[#c8a55d]">原型：</span>{arch.action}</p>
                        {(spread.id === 'premise' || isWorldSpread) && <p className="mt-0.5 text-[10px] leading-relaxed text-[#b99f8c]">避直译：{arch.trap}</p>}
                      </>
                    ) : d ? (
                      <p className="mt-1 text-[11px] text-[#8f8672]">已抽入「{card?.name}」，牌背朝上待翻开。</p>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {isWorldSpread ? (
        <>
          <div className="rounded-xl border border-[#8fd3c8]/25 bg-[#0e2420] p-3 text-xs text-[#c6f0e7]">
            六芒星七格设定面板如下：可直接看原型写世界规则，写好的铁律与专有名词会自动注入下方 AI 提示词。当前作品与其他书的设定互不串扰。
          </div>
          <WorldbuildingPanel
          project={project}
          onUpdateProject={onUpdateProject}
          cards={cards}
          phase={phase}
          onDrawAt={onDrawAt}
          onFlip={onFlip}
          showNotice={showNotice}
        />
                {/* Direct API generation & analysis result — MOVED TO TOP */}
      <DirectAiPanel
        key={isWorldSpread ? 'worldbuilding' : stage}
        title={aiPanelTitle}
        prompt={stagePrompt}
        systemPrompt={systemPromptForStage(isWorldSpread ? 'premise' : stage)}
        actions={directActions}
        webSearchNotes={project.referenceNotes}
        project={project}
        onProjectPatch={onUpdateProject}
      />

      {confirmLockText !== null && (
        <div data-confirm-premise="true" className="space-y-2 rounded-xl border border-[#e6b84c]/50 bg-[#2c2210] p-3 text-xs leading-relaxed text-[#f5d88b]">
          <div className="flex items-start gap-1.5 font-semibold"><AlertTriangle size={14} className="mt-0.5 shrink-0" /> 即将把当前这版写入「全书立项定稿骨架」并切换到「分卷规划」</div>
          <p className="text-[11px] text-[#d8c9a8]">如果还想再打磨钩子、查参考作品资料、后续细化主角与反派，建议先点「继续前期准备」并把内容暂存到准备笔记；确认不再修改后再拍板进入分卷。</p>
          <div className="flex flex-wrap gap-2 pt-1">
            <button type="button" data-action="confirm-lock-premise" onClick={() => { const txt = confirmLockText; setConfirmLockText(null); onAdoptPremise(txt); }} className="cursor-pointer rounded-lg bg-[#d4af61] px-3 py-1.5 font-bold text-[#102220] hover:bg-[#e5c275]">确认拍板，进入分卷规划</button>
            <button type="button" onClick={() => setConfirmLockText(null)} className="cursor-pointer rounded-lg border border-white/20 px-3 py-1.5 text-[#e8dcc0] hover:bg-white/5">继续前期准备（暂不进入）</button>
          </div>
        </div>
      )}


                {/* Compact iron rules editor — collapsed by default to declutter */}
      <div className="rounded-xl border border-[#d1aa5e]/25 bg-[#0d1b19]">
        <button
          type="button"
          onClick={() => setIronOpen((v) => !v)}
          aria-expanded={ironOpen}
          className="flex w-full cursor-pointer items-center justify-between px-3.5 py-2.5 text-left text-xs font-semibold text-[#e8c77e]"
        >
          <span>人定铁律 · 人设缺陷 · 边界线 {ironCount > 0 ? `（已锁 ${ironCount} 条）` : '（未填写 · 点击展开）'}</span>
          {ironOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
        {ironOpen && (
          <div className="space-y-2.5 border-t border-[#d1aa5e]/15 p-3">
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                aria-label="书名"
                value={project.bookTitle}
                onChange={(e) => onUpdateProject({ bookTitle: e.target.value })}
                placeholder="书名"
                className="rounded-lg border border-[#d1aa5e]/25 bg-[#091512] px-2.5 py-2 text-xs text-[#f1e7d1] placeholder:text-[#8f8672]"
              />
              <input
                type="text"
                aria-label="当前卷或单元"
                value={project.volumeUnit}
                onChange={(e) => onUpdateProject({ volumeUnit: e.target.value })}
                placeholder="当前卷／单元"
                className="rounded-lg border border-[#d1aa5e]/25 bg-[#091512] px-2.5 py-2 text-xs text-[#f1e7d1] placeholder:text-[#8f8672]"
              />
            </div>
            <input
              type="text"
              aria-label="视角角色"
              value={project.povCharacter}
              onChange={(e) => onUpdateProject({ povCharacter: e.target.value })}
              placeholder="视角角色名"
              className="w-full rounded-lg border border-[#d1aa5e]/25 bg-[#091512] px-2.5 py-2 text-xs text-[#f1e7d1] placeholder:text-[#8f8672]"
            />
            <input
              type="text"
              aria-label="人设核心缺陷与口癖"
              value={project.personaFlaw}
              onChange={(e) => onUpdateProject({ personaFlaw: e.target.value })}
              placeholder="核心心结/缺陷与说话习惯"
              className="w-full rounded-lg border border-[#d1aa5e]/25 bg-[#091512] px-2.5 py-2 text-xs text-[#f1e7d1] placeholder:text-[#8f8672]"
            />
            <textarea
              rows={3}
              aria-label="锁定大纲铁律"
              value={project.ironRules}
              onChange={(e) => onUpdateProject({ ironRules: e.target.value })}
              placeholder={'锁定大纲铁律（每行一条，建议 3～5 条）：\n例：1. 女主必须在卷末发现旧笔名线索'}
              className="w-full rounded-lg border border-[#d1aa5e]/25 bg-[#091512] px-2.5 py-2 text-xs leading-relaxed text-[#f1e7d1] placeholder:text-[#8f8672]"
            />
            <textarea
              rows={2}
              aria-label="边界线与不可提前写出的词"
              value={project.spoilerLines}
              onChange={(e) => onUpdateProject({ spoilerLines: e.target.value })}
              placeholder={'边界线／严禁提前出现的词（逗号或换行分隔）：\n例：男主真名、真相大白'}
              className="w-full rounded-lg border border-[#d1aa5e]/25 bg-[#091512] px-2.5 py-2 text-xs leading-relaxed text-[#f1e7d1] placeholder:text-[#8f8672]"
            />
            <button type="button" onClick={() => openChat('请基于当前立项骨架、人设缺陷、世界观与边界线，提炼 3～5 条「最少而硬」的大纲铁律（每条具体可核对，用编号列表每行一条输出，不要解释段落），方便我审阅后一键替换到大纲铁律里。', true)} className="w-full cursor-pointer rounded-lg bg-[#8fd3c8]/10 py-2 text-xs font-semibold text-[#bfece2]">✦ 打开 AI 对话打磨大纲铁律</button>
          </div>
        )}
      </div>


                {/* Local redline pre-check */}
      {cards.length > 0 && (
        <div className={`rounded-xl border p-3 ${warnings.length ? 'border-[#e09245]/60 bg-[#3a2612]/35' : 'border-[#d1aa5e]/15 bg-[#0d1b19]'}`}>
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#f0c87e]">
            <ShieldAlert size={13} /> 红线初筛（边界线关键词）
          </div>
          {keywords.length === 0 ? (
            <p className="mt-1 text-[11px] leading-relaxed text-[#bfb399]">在人定铁律或创作工作台边界线中写下禁用词后自动检查。</p>
          ) : warnings.length === 0 ? (
            <p className="mt-1 text-[11px] text-[#9fc9be]">本地 {keywords.length} 个检查词未直接命中牌面词；深度语义冲突以 AI 冲突清单为准。</p>
          ) : (
            <ul className="mt-2 space-y-1.5">
              {warnings.map((w, i) => (
                <li key={i} className="rounded-lg bg-black/25 px-2.5 py-2 text-[11px] leading-relaxed text-[#f5d2a1]">
                  <span className="font-semibold text-[#ffb37a]">「{w.keyword}」</span> 在「{w.positionName}」{w.cardName}（{w.source}）中出现：建议换成抽象走法。
                </li>
              ))}
            </ul>
          )}
        </div>
      )}


        </>
      ) : (
        <>
                {/* Direct API generation & analysis result — MOVED TO TOP */}
      <DirectAiPanel
        key={isWorldSpread ? 'worldbuilding' : stage}
        title={aiPanelTitle}
        prompt={stagePrompt}
        systemPrompt={systemPromptForStage(isWorldSpread ? 'premise' : stage)}
        actions={directActions}
        webSearchNotes={project.referenceNotes}
        project={project}
        onProjectPatch={onUpdateProject}
      />

      {confirmLockText !== null && (
        <div data-confirm-premise="true" className="space-y-2 rounded-xl border border-[#e6b84c]/50 bg-[#2c2210] p-3 text-xs leading-relaxed text-[#f5d88b]">
          <div className="flex items-start gap-1.5 font-semibold"><AlertTriangle size={14} className="mt-0.5 shrink-0" /> 即将把当前这版写入「全书立项定稿骨架」并切换到「分卷规划」</div>
          <p className="text-[11px] text-[#d8c9a8]">如果还想再打磨钩子、查参考作品资料、后续细化主角与反派，建议先点「继续前期准备」并把内容暂存到准备笔记；确认不再修改后再拍板进入分卷。</p>
          <div className="flex flex-wrap gap-2 pt-1">
            <button type="button" data-action="confirm-lock-premise" onClick={() => { const txt = confirmLockText; setConfirmLockText(null); onAdoptPremise(txt); }} className="cursor-pointer rounded-lg bg-[#d4af61] px-3 py-1.5 font-bold text-[#102220] hover:bg-[#e5c275]">确认拍板，进入分卷规划</button>
            <button type="button" onClick={() => setConfirmLockText(null)} className="cursor-pointer rounded-lg border border-white/20 px-3 py-1.5 text-[#e8dcc0] hover:bg-white/5">继续前期准备（暂不进入）</button>
          </div>
        </div>
      )}

      {(project.premiseSummary.trim() || project.volumeOutline.trim() || stage !== 'premise') && (
        <div className="space-y-3">
          {(project.premiseSummary.trim() || stage !== 'premise') && (
            <LockedSummaryCard
              title="全书立项定稿骨架"
              badge="拍板定稿 · 自动注入分卷/分章"
              value={project.premiseSummary}
              onChange={(text) => onUpdateProject({ premiseSummary: text })}
              placeholder="开题采纳后自动填入；也可点「编辑」或「放大」直接撰写全书立项骨架……"
            />
          )}
          {(project.volumeOutline.trim() || stage !== 'premise') && (
            <LockedSummaryCard
              title="本卷已拍板走法"
              badge="自动带入分章模板 B"
              value={project.volumeOutline}
              onChange={(text) => onUpdateProject({ volumeOutline: text })}
              placeholder="分卷拍板后自动填入；点「放大」可在宽屏弹窗里舒适阅读或修改本卷走法……"
            />
          )}
        </div>
      )}

                {/* Stage input card */}
      <div className="rounded-xl border border-[#8fd3c8]/25 bg-[#102421] p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-xs font-bold text-[#bfece2]"><meta.icon size={14} /> {meta.label} · 输入卡</span>
          <span className="text-[10px] text-[#9cc9c0]">参数实时同步上方 Prompt</span>
        </div>
        <p className="text-[11px] leading-relaxed text-[#bfb399]">{isWorldSpread ? '当前为「世界观六芒星」：填总纲、抽牌后用下方专属面板逐格整理设定与铁律。' : meta.hint}</p>
        <button type="button" onClick={() => openChat()} className="cursor-pointer text-[11px] font-semibold text-[#8fd3c8] underline-offset-2 hover:underline">打开 AI 对话侧边栏自由讨论 →</button>

        {stage === 'premise' && !isWorldSpread && (
          <div className="space-y-2.5">
            <div className="rounded-lg border border-[#d4af61]/25 bg-black/20 p-2.5 space-y-1.5">
              <label className="block text-[11px] font-semibold text-[#f0d38d]">本轮开题聚焦（支持多轮分步准备，不必一次做完开题）
                <select aria-label="本轮开题聚焦方向" value={project.premiseFocus || 'prep'} onChange={(e) => onUpdateProject({ premiseFocus: e.target.value as CreativeProject['premiseFocus'] })} className="mt-1 w-full rounded-lg border border-[#d1aa5e]/30 bg-[#091512] px-2.5 py-2 text-xs font-normal text-[#f1e7d1]">
                  {PREMISE_FOCUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
              <p className="text-[10px] leading-relaxed text-[#9cc9c0]" data-premise-focus-desc="true">{PREMISE_FOCUS_OPTIONS.find((o) => o.value === (project.premiseFocus || 'prep'))?.desc}</p>
              <input
                type="text"
                aria-label="本轮开题补充要求"
                value={project.premiseExtraPrompt || ''}
                onChange={(e) => onUpdateProject({ premiseExtraPrompt: e.target.value })}
                placeholder="本轮补充/追问（可选，如：这轮只对比 B、C 两个钩子，偏冷峻社会派）"
                className="w-full rounded border border-[#d1aa5e]/25 bg-[#091512] px-2 py-1.5 text-[11px] text-[#f1e7d1] placeholder:text-[#8f8672]"
              />
            </div>

            <textarea
              rows={2}
              aria-label="开题点子种子"
              value={project.seedIdea}
              onChange={(e) => onUpdateProject({ seedIdea: e.target.value })}
              placeholder="点子种子：一句话故事雏形、画面或念头（可留空让牌形撞方向；写《作品名》可联网检索参考）"
              className="w-full rounded-lg border border-[#d1aa5e]/25 bg-[#091512] px-2.5 py-2 text-xs leading-relaxed text-[#f1e7d1] placeholder:text-[#8f8672]"
            />
            <div>
              <div className="mb-1.5 text-[11px] text-[#c8a55d]">题材方向（可多选）</div>
              <div className="flex flex-wrap gap-1.5">
                {GENRE_PRESETS.map((tag) => {
                  const active = project.genreTags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleGenre(tag)}
                      aria-pressed={active}
                      className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] transition ${active ? 'border-[#d4af61] bg-[#d4af61]/20 text-[#f2d892]' : 'border-white/10 bg-black/20 text-[#bfb399] hover:border-[#d4af61]/40'}`}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
            </div>
            <input
              type="text"
              aria-label="想避开的套路"
              value={project.avoidTropes}
              onChange={(e) => onUpdateProject({ avoidTropes: e.target.value })}
              placeholder="想避开的套路（如：误会不沟通、男主霸总式救赎）"
              className="w-full rounded-lg border border-[#d1aa5e]/25 bg-[#091512] px-2.5 py-2 text-xs text-[#f1e7d1] placeholder:text-[#8f8672]"
            />

            {/* 参考作品联网检索 */}
            <div className="space-y-2 rounded-lg border border-[#8fd3c8]/25 bg-[#0b1c19] p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1 text-[11px] font-semibold text-[#bfece2]"><Globe size={12} className="shrink-0" /> 参考作品资料（识别《》）</span>
                <button type="button" onClick={() => setWsModalOpen(true)} aria-label="开题打开联网搜索设置" className="shrink-0 cursor-pointer whitespace-nowrap rounded border border-[#8fd3c8]/35 px-1.5 py-0.5 text-[10px] text-[#bfece2] hover:bg-[#8fd3c8]/10">
                  {wsSettings.mode === 'builtin' ? '搜索引擎' : wsSettings.mode === 'mcp' ? 'MCP' : 'API'} · 联网设置
                </button>
              </div>
              {refTitles.length > 0 ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-1">
                    {refTitles.map((title) => {
                      const known = (project.referenceNotes || '').includes(title);
                      return <span key={title} className={`rounded px-1.5 py-0.5 text-[10px] ${known ? 'bg-[#3d7a5a]/30 text-[#b4f0cf]' : 'bg-[#e6b84c]/20 text-[#f5d88b]'}`}>《{title}》{known ? ' ✓已入库' : ' 待检索'}</span>;
                    })}
                  </div>
                  <button
                    type="button"
                    data-action="search-reference-books"
                    onClick={() => void handleSearchReferences()}
                    disabled={searchingRefs || !wsSettings.enabled}
                    className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#8fd3c8] px-3 py-1.5 text-[11px] font-bold text-[#0b2420] hover:bg-[#a6e5da] disabled:opacity-50"
                  >
                    {searchingRefs ? <Loader2 size={12} className="animate-spin" /> : <Globe size={12} />}
                    {searchingRefs ? '正在联网检索…' : `联网检索 ${refTitles.length} 部参考作品资料`}
                  </button>
                </div>
              ) : (
                <p className="text-[10px] leading-relaxed text-[#9cc9c0]">在点子种子、想避开的套路或下方准备笔记里用《》写下对标/参考作品（如《百年孤独》），即可一键查资料辅助 AI 理解你的意图。</p>
              )}
              {refSearchProgress && <div className="text-[10px] text-[#8fd3c8]" role="status" data-ref-search-progress="true">{refSearchProgress}</div>}
              {refSearchMsg && <div className={`text-[10px] leading-relaxed ${refSearchMsg.ok ? 'text-[#b4f0cf]' : 'text-[#ffb4a8]'}`} data-ref-search-result="true">{refSearchMsg.text}</div>}
              <label className="block text-[10px] text-[#c8a55d]">参考作品与对标笔记（自动注入开题/分卷/分章提示词，仅作参考不照抄）
                <textarea
                  rows={3}
                  aria-label="参考作品与对标笔记"
                  value={project.referenceNotes || ''}
                  onChange={(e) => onUpdateProject({ referenceNotes: e.target.value })}
                  placeholder="联网检索结果会整理到这里，也可直接手写：喜欢《某书》的哪种叙事气质、想避开它哪个桥段……"
                  className="mt-1 w-full rounded border border-[#d1aa5e]/25 bg-[#091512] px-2 py-1.5 text-[11px] leading-relaxed text-[#f1e7d1] placeholder:text-[#8f8672]"
                />
              </label>
            </div>

            {/* 开题前期准备笔记暂存区 */}
            <div className="rounded-lg border border-[#d4af61]/30 bg-[#121d18] p-2.5 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-[#f0d38d]">开题前期准备笔记（未锁定 · 多轮暂存）</span>
                <span className="text-[10px] text-[#9c927c]">{(project.premiseNotes || '').length} 字</span>
              </div>
              <textarea
                rows={3}
                aria-label="开题前期准备笔记"
                value={project.premiseNotes || ''}
                onChange={(e) => onUpdateProject({ premiseNotes: e.target.value })}
                placeholder="把看好的钩子片段、想保留的书名、查证到的资料、还没想清楚的问题记在这里……点上方「暂存到开题准备笔记」会把 AI 本轮输出追加进来。准备笔记会自动带进下一轮开题提示词，但不会当作定稿。"
                className="w-full rounded border border-[#d4af61]/25 bg-[#091512] px-2 py-1.5 text-xs leading-relaxed text-[#f1e7d1] placeholder:text-[#8f8672]"
              />
            </div>
          </div>
        )}

        {stage === 'volume' && (
          <div className="space-y-2.5">
            <div className="rounded-lg bg-black/20 px-2.5 py-2 text-[11px] leading-relaxed text-[#c6f0e7]">
              {project.premiseSummary.trim() ? '✓ 已锁定全书开题骨架（自动写入分卷提示词）' : '提示：尚未锁定开题骨架。可在下方展开填写或回「开题立项」生成。'}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                aria-label="当前第几卷"
                value={project.volumeUnit}
                onChange={(e) => onUpdateProject({ volumeUnit: e.target.value })}
                placeholder="如：第一卷"
                className="rounded-lg border border-[#d1aa5e]/25 bg-[#091512] px-2.5 py-2 text-xs text-[#f1e7d1] placeholder:text-[#8f8672]"
              />
              <input
                type="text"
                aria-label="本卷目标任务"
                value={project.volumeGoal}
                onChange={(e) => onUpdateProject({ volumeGoal: e.target.value })}
                placeholder="本卷任务（如：让主角公开长评）"
                className="rounded-lg border border-[#d1aa5e]/25 bg-[#091512] px-2.5 py-2 text-xs text-[#f1e7d1] placeholder:text-[#8f8672]"
              />
            </div>
          </div>
        )}

        {stage === 'chapter' && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap gap-1.5 text-[10px]">
              <span className={`rounded px-2 py-1 ${project.premiseSummary.trim() ? 'bg-[#3d7a5a]/30 text-[#b4f0cf]' : 'bg-white/5 text-[#8f8672]'}`}>
                {project.premiseSummary.trim() ? '✓ 立项骨架已带入' : '未填立项骨架'}
              </span>
              <span className={`rounded px-2 py-1 ${project.volumeOutline.trim() ? 'bg-[#3d7a5a]/30 text-[#b4f0cf]' : 'bg-white/5 text-[#8f8672]'}`}>
                {project.volumeOutline.trim() ? '✓ 本卷走法已带入' : '未填本卷走法'}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <input
                type="text"
                aria-label="章号"
                value={project.chapterNum}
                onChange={(e) => onUpdateProject({ chapterNum: e.target.value })}
                placeholder="章号"
                className="col-span-1 rounded-lg border border-[#d1aa5e]/25 bg-[#091512] px-2.5 py-2 text-xs text-[#f1e7d1] placeholder:text-[#8f8672]"
              />
              <input
                type="text"
                aria-label="本章任务"
                value={project.chapterTask}
                onChange={(e) => onUpdateProject({ chapterTask: e.target.value })}
                placeholder="本章谁做了什么、造成什么结果"
                className="col-span-2 rounded-lg border border-[#d1aa5e]/25 bg-[#091512] px-2.5 py-2 text-xs text-[#f1e7d1] placeholder:text-[#8f8672]"
              />
            </div>
            <div className="grid grid-cols-2 gap-2 text-[11px] text-[#c8a55d]">
              <label>正文字数下限
                <input type="number" min={300} max={20000} step={100} value={project.wordMin} onChange={(e) => onUpdateProject({ wordMin: Math.max(100, Number(e.target.value) || 2400) })} className="mt-1 w-full rounded-lg border border-[#d1aa5e]/25 bg-[#091512] px-2.5 py-2 text-xs text-[#f1e7d1]" />
              </label>
              <label>正文字数上限
                <input type="number" min={300} max={30000} step={100} value={project.wordMax} onChange={(e) => onUpdateProject({ wordMax: Math.max(100, Number(e.target.value) || 2800) })} className="mt-1 w-full rounded-lg border border-[#d1aa5e]/25 bg-[#091512] px-2.5 py-2 text-xs text-[#f1e7d1]" />
              </label>
            </div>
            <label className="block text-[11px] text-[#c8a55d]">绑定心理机制牌位（来自当前桌面已翻开的牌）
              <select
                aria-label="绑定牌位"
                value={effectiveProject.chapterCardKey}
                onChange={(e) => onUpdateProject({ chapterCardKey: e.target.value })}
                className="mt-1 w-full rounded-lg border border-[#d1aa5e]/25 bg-[#091512] px-2.5 py-2 text-xs text-[#f1e7d1]"
              >
                <option value="">不绑定特定牌（只按本章任务与铁律写）</option>
                {revealedCards.map((d) => {
                  const c = CARD_BY_ID.get(d.cardId);
                  const posName = spread.positions.find((p) => p.id === d.positionId)?.name || d.positionId;
                  return <option key={d.positionId} value={d.positionId}>{posName}：{c?.name}（{d.reversed ? '逆位' : '正位'}）</option>;
                })}
              </select>
            </label>
          </div>
        )}

      </div>


                {/* Compact iron rules editor — collapsed by default to declutter */}
      <div className="rounded-xl border border-[#d1aa5e]/25 bg-[#0d1b19]">
        <button
          type="button"
          onClick={() => setIronOpen((v) => !v)}
          aria-expanded={ironOpen}
          className="flex w-full cursor-pointer items-center justify-between px-3.5 py-2.5 text-left text-xs font-semibold text-[#e8c77e]"
        >
          <span>人定铁律 · 人设缺陷 · 边界线 {ironCount > 0 ? `（已锁 ${ironCount} 条）` : '（未填写 · 点击展开）'}</span>
          {ironOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
        {ironOpen && (
          <div className="space-y-2.5 border-t border-[#d1aa5e]/15 p-3">
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                aria-label="书名"
                value={project.bookTitle}
                onChange={(e) => onUpdateProject({ bookTitle: e.target.value })}
                placeholder="书名"
                className="rounded-lg border border-[#d1aa5e]/25 bg-[#091512] px-2.5 py-2 text-xs text-[#f1e7d1] placeholder:text-[#8f8672]"
              />
              <input
                type="text"
                aria-label="当前卷或单元"
                value={project.volumeUnit}
                onChange={(e) => onUpdateProject({ volumeUnit: e.target.value })}
                placeholder="当前卷／单元"
                className="rounded-lg border border-[#d1aa5e]/25 bg-[#091512] px-2.5 py-2 text-xs text-[#f1e7d1] placeholder:text-[#8f8672]"
              />
            </div>
            <input
              type="text"
              aria-label="视角角色"
              value={project.povCharacter}
              onChange={(e) => onUpdateProject({ povCharacter: e.target.value })}
              placeholder="视角角色名"
              className="w-full rounded-lg border border-[#d1aa5e]/25 bg-[#091512] px-2.5 py-2 text-xs text-[#f1e7d1] placeholder:text-[#8f8672]"
            />
            <input
              type="text"
              aria-label="人设核心缺陷与口癖"
              value={project.personaFlaw}
              onChange={(e) => onUpdateProject({ personaFlaw: e.target.value })}
              placeholder="核心心结/缺陷与说话习惯"
              className="w-full rounded-lg border border-[#d1aa5e]/25 bg-[#091512] px-2.5 py-2 text-xs text-[#f1e7d1] placeholder:text-[#8f8672]"
            />
            <textarea
              rows={3}
              aria-label="锁定大纲铁律"
              value={project.ironRules}
              onChange={(e) => onUpdateProject({ ironRules: e.target.value })}
              placeholder={'锁定大纲铁律（每行一条，建议 3～5 条）：\n例：1. 女主必须在卷末发现旧笔名线索'}
              className="w-full rounded-lg border border-[#d1aa5e]/25 bg-[#091512] px-2.5 py-2 text-xs leading-relaxed text-[#f1e7d1] placeholder:text-[#8f8672]"
            />
            <textarea
              rows={2}
              aria-label="边界线与不可提前写出的词"
              value={project.spoilerLines}
              onChange={(e) => onUpdateProject({ spoilerLines: e.target.value })}
              placeholder={'边界线／严禁提前出现的词（逗号或换行分隔）：\n例：男主真名、真相大白'}
              className="w-full rounded-lg border border-[#d1aa5e]/25 bg-[#091512] px-2.5 py-2 text-xs leading-relaxed text-[#f1e7d1] placeholder:text-[#8f8672]"
            />
          </div>
        )}
      </div>


                {/* Local redline pre-check */}
      {cards.length > 0 && (
        <div className={`rounded-xl border p-3 ${warnings.length ? 'border-[#e09245]/60 bg-[#3a2612]/35' : 'border-[#d1aa5e]/15 bg-[#0d1b19]'}`}>
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#f0c87e]">
            <ShieldAlert size={13} /> 红线初筛（边界线关键词）
          </div>
          {keywords.length === 0 ? (
            <p className="mt-1 text-[11px] leading-relaxed text-[#bfb399]">在人定铁律或创作工作台边界线中写下禁用词后自动检查。</p>
          ) : warnings.length === 0 ? (
            <p className="mt-1 text-[11px] text-[#9fc9be]">本地 {keywords.length} 个检查词未直接命中牌面词；深度语义冲突以 AI 冲突清单为准。</p>
          ) : (
            <ul className="mt-2 space-y-1.5">
              {warnings.map((w, i) => (
                <li key={i} className="rounded-lg bg-black/25 px-2.5 py-2 text-[11px] leading-relaxed text-[#f5d2a1]">
                  <span className="font-semibold text-[#ffb37a]">「{w.keyword}」</span> 在「{w.positionName}」{w.cardName}（{w.source}）中出现：建议换成抽象走法。
                </li>
              ))}
            </ul>
          )}
        </div>
      )}


          {spread.positions.length > 0 && (phase === 'drawing' || cards.length > 0) ? (
        <div className="space-y-2.5">
          <button
            type="button"
            onClick={() => setArchOpen((v) => !v)}
            aria-expanded={archOpen}
            className="flex w-full cursor-pointer items-center justify-between rounded-lg bg-black/20 px-3 py-2 text-xs font-semibold tracking-wider text-[#c8a55d]"
          >
            <span>原型动作与方向拍板</span>
            <span className="flex items-center gap-2 text-[11px] font-normal">
              <span>已拍板 {chosenCount}/{cards.length}</span>
              {archOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
            </span>
          </button>
          {archOpen && spread.positions.map((pos) => {
            const d = cards.find((c) => c.positionId === pos.id);
            if (!d) {
              return (
                <div key={pos.id} className="flex items-center justify-between rounded-lg border border-white/5 bg-black/15 px-3 py-2 text-xs text-[#8f8672]">
                  <span className="truncate pr-2" style={{ color: pos.accent }}>{pos.name}</span>
                  {phase === 'drawing' ? (
                    <button
                      type="button"
                      onClick={() => onDrawAt(pos.id)}
                      className="shrink-0 cursor-pointer text-[11px] text-[#e8c77e] hover:underline"
                    >
                      点我抽此位
                    </button>
                  ) : <span className="text-[11px]">待抽</span>}
                </div>
              );
            }
            const card = CARD_BY_ID.get(d.cardId)!;
            const arch = getArchetype(card, d.reversed);
            const dirs = getCandidateDirections(card.id, d.reversed);
            const chosen = project.choices[pos.id];
            return (
              <div key={pos.id} className="rounded-xl border border-[#d1aa5e]/25 bg-[#0d1b19] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold" style={{ color: pos.accent ?? '#e8c77e' }}>{pos.name}</span>
                  <div className="flex items-center gap-1">
                    {d.revealed ? (
                      <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${d.reversed ? 'bg-[#8e382e] text-white' : 'bg-[#d4af61]/20 text-[#f2d892]'}`}>
                        {d.reversed ? '逆位' : '正位'}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onFlip(pos.id)}
                        className="cursor-pointer rounded bg-[#d4af61]/20 px-2 py-0.5 text-[10px] text-[#f2d892] hover:bg-[#d4af61]/30"
                      >
                        翻开
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onRedraw(pos.id)}
                      aria-label={`重抽${pos.name}原型`}
                      title="换一张（不喜欢有权重抽）"
                      className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded text-[#bfb399] hover:bg-white/10 hover:text-white"
                    >
                      <RotateCw size={11} />
                    </button>
                  </div>
                </div>
                {d.revealed ? (
                  <>
                    <button
                      type="button"
                      onClick={() => onInspect(pos.id)}
                      className="mt-1 cursor-pointer text-left text-sm font-semibold text-[#f5ead2] underline-offset-2 hover:text-[#f2d892] hover:underline"
                    >
                      {card.name}
                    </button>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#e8dec8]"><span className="text-[#c8a55d]">原型动作：</span>{arch.action}</p>
                    <p className="mt-1 text-[11px] leading-relaxed text-[#b99f8c]"><span className="text-[#d98b80]">避开直译：</span>{arch.trap}</p>
                    <div className="mt-2.5 space-y-1.5">
                      {dirs.map((dir) => {
                        const active = chosen === dir.key;
                        return (
                          <button
                            key={dir.key}
                            type="button"
                            onClick={() => onToggleChoice(pos.id, dir.key)}
                            aria-pressed={active}
                            className={`w-full cursor-pointer rounded-lg border px-2.5 py-2 text-left text-[11px] leading-relaxed transition ${
                              active
                                ? 'border-[#d4af61] bg-[#d4af61]/15 text-[#f5ead2] ring-1 ring-[#d4af61]/50'
                                : 'border-[#d1aa5e]/20 bg-black/20 text-[#cfc4ab] hover:border-[#d4af61]/50'
                            }`}
                          >
                            <div className="flex items-center justify-between font-semibold text-[#f2d892]">
                              <span>{dir.title}</span>
                              {active && <span className="inline-flex items-center gap-0.5 text-[10px]"><Check size={11} /> 已拍板</span>}
                            </div>
                            <p className="mt-0.5">{dir.text}</p>
                          </button>
                        );
                      })}
                    </div>
                  </>
                ) : (
                  <p className="mt-1 text-[11px] text-[#8f8672]">牌背朝上 · 先翻开再读原型动作（位置提示：{pos.hint}）</p>
                )}
              </div>
            );
          })}
        </div>
          ) : null}
              <WebSearchSettingsModal open={wsModalOpen} onClose={() => setWsModalOpen(false)} />
    </>
      )}

            {/* Manual prompt export */}
      <div className="rounded-xl border border-[#d4af61]/35 bg-[#132925] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-[#f2d892]">不用 API？手动复制给外部 AI</span>
          <span className="text-[10px] text-[#bfb399]">{chosenCount > 0 ? `含 ${chosenCount} 项已拍板` : '自动带入设定集与牌面'}</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleCopyStagePrompt}
            className="col-span-2 inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#d4af61] px-3 py-2 text-xs font-bold text-[#102220] transition hover:bg-[#e5c275]"
          >
            <Copy size={13} /> {isWorldSpread ? '复制世界观设定提示词' : stage === 'premise' ? '复制开题提示词' : stage === 'volume' ? '复制模板 A 给外部 AI' : '复制模板 B 给外部 AI'}
          </button>
          <button
            type="button"
            onClick={async () => {
              if (cards.length === 0) { showNotice('当前还没有已抽的牌'); return; }
              await copyText(pattern.reportMarkdown + '\n\n' + spread.positions.map((pos) => {
                const d = cards.find((c) => c.positionId === pos.id);
                if (!d || !d.revealed) return `- ${pos.name}：未翻开`;
                const card = CARD_BY_ID.get(d.cardId)!;
                const arch = getArchetype(card, d.reversed);
                const ch = project.choices[pos.id];
                return `### ${pos.name}｜${card.name}（${d.reversed ? '逆位' : '正位'}）\n- 原型动作：${arch.action}\n- 避开直译：${arch.trap}\n- 我的拍板：${ch ? `${ch}（${getCandidateDirections(card.id, d.reversed).find((x) => x.key === ch)!.text}）` : '未拍板'}`;
              }).join('\n\n'));
              showNotice('原型映射摘要已复制');
            }}
            className="min-h-11 cursor-pointer rounded-lg border border-[#d1aa5e]/30 px-2 py-2 text-xs text-[#f0d38d] transition hover:bg-[#d4af61]/15"
          >
            复制映射摘要
          </button>
          <button
            type="button"
            onClick={() => downloadTextFile(stagePrompt, `${isWorldSpread ? '世界观设定提示词' : meta.fileTag}-${spread.name}.txt`, 'text/plain;charset=utf-8')}
            className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-1 rounded-lg border border-[#d1aa5e]/30 px-2 py-2 text-xs text-[#f0d38d] transition hover:bg-[#d4af61]/15"
          >
            <Download size={12} /> 提示词 .txt
          </button>
        </div>
        <details className="rounded-lg bg-black/20 p-2 text-xs">
          <summary className="cursor-pointer text-[#c8a55d]">预览当前提示词全文（含世界观约束自动汇总）</summary>
          <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words text-[11px] leading-relaxed text-[#d8ccb2]">{stagePrompt}</pre>
        </details>
        {stage !== 'chapter' && (
          <button
            type="button"
            onClick={onGoStudioDraft}
            className="w-full cursor-pointer pt-1 text-center text-[11px] text-[#9cc9c0] underline-offset-2 hover:underline"
          >
            已有现成初稿？直接跳到改稿对照台 →
          </button>
        )}
      </div>
    </div>
  );
};
