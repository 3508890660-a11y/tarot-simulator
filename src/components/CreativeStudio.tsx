import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ShieldCheck, BookOpenCheck, SlidersHorizontal, FilePenLine, Plus, Trash2, Copy, Download, Upload, Sparkles, ArrowRight, Check, Layers, Globe, History, ListOrdered, Users } from 'lucide-react';
import type { CreativeProject, CreativeStage, ClueStatus, LockKind, DrawArchiveItem } from '@/types/creative';
import type { SpreadId } from '@/types/tarot';
import { getSpread } from '@/data/spreads';
import { CARD_BY_ID } from '@/data/cards';
import { DEFAULT_STYLE_RULES } from '@/data/creativePresets';
import { makeId } from '@/lib/random';
import { diffLines, diffStats } from '@/lib/diff';
import { extractRedlineKeywords } from '@/lib/creationAnalysis';
import { activeStyleRules, buildPromptA, buildPromptB, buildPromptC, buildWorldbuildingPrompt } from '@/lib/creativePrompts';
import { downloadTextFile } from '@/lib/exportSpread';
import { formatProjectLedgerMarkdown, mergeCreativeProject } from '@/lib/creativeStorage';
import { systemPromptForStage } from '@/lib/llmClient';
import { DirectAiPanel } from './DirectAiPanel';
import { WorldbuildingPanel } from './WorldbuildingPanel';
import { BookSwitcher } from './BookSwitcher';
import { DraftAnnotationEditor } from './DraftAnnotationEditor';
import { LockedSummaryCard } from './LockedSummaryCard';
import { useChatSidebar } from './ChatSidebarContext';
import type { BookShelfBundle } from '@/lib/bookshelf';
import { VersionHistoryModal } from './VersionHistoryModal';
import { ChapterBoard, ActiveChapterBar } from './ChapterBoard';
import { switchChapter, addChapter, updateChapterMeta, deleteChapter, moveChapter } from '@/lib/chapters';
import { addCharacter, updateCharacter, deleteCharacter as removeCharacter, duplicateCharacter } from '@/lib/characters';
import { CharacterRoster, type NewCharacterDraft } from './CharacterRoster';
import { MarkdownLite } from './MarkdownLite';
import type { ChapterEntry } from '@/types/creative';
import type { BookVersionSnapshot, SnapshotReason } from '@/lib/versions';

export type StudioTab = 'locks' | 'world' | 'characters' | 'ledger' | 'draws' | 'style' | 'chapters' | 'draft';

interface Props {
  project: CreativeProject;
  onUpdate: (updater: (prev: CreativeProject) => CreativeProject) => void;
  onReplaceProject: (next: CreativeProject) => void;
  onGoDraw: (spreadId?: SpreadId, stage?: CreativeStage) => void;
  onShowToast?: (msg: string) => void;
  tabRequest?: { tab: StudioTab; nonce: number } | null;
  bookShelf?: BookShelfBundle;
  onOpenDrawOnTable?: (item: DrawArchiveItem) => void;
  versions?: BookVersionSnapshot[];
  onCreateVersionSnapshot?: (label: string, reason: SnapshotReason) => void;
  onRestoreVersionSnapshot?: (snap: BookVersionSnapshot) => void;
  onTogglePinVersion?: (id: string) => void;
  onDeleteVersion?: (id: string) => void;
  onRenameVersion?: (id: string, label: string) => void;
}

const LOCK_KINDS: LockKind[] = ['名字锁', '道具/线索锁', '心理刻度锁', '词语禁令'];
const CLUE_STATUSES: ClueStatus[] = ['未回收', '半收', '已收', '允许永久留白'];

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

export const CreativeStudio: React.FC<Props> = ({ project, onUpdate, onReplaceProject, onGoDraw, tabRequest, bookShelf, onOpenDrawOnTable, versions = [], onCreateVersionSnapshot, onRestoreVersionSnapshot, onTogglePinVersion, onDeleteVersion, onRenameVersion }) => {
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [visibleDraws, setVisibleDraws] = useState(12);
  const [editingArchiveAiId, setEditingArchiveAiId] = useState<string | null>(null);
  const [tab, setTab] = useState<StudioTab>('locks');
  const { openChat } = useChatSidebar();
  useEffect(() => {
    if (tabRequest) setTab(tabRequest.tab);
  }, [tabRequest]);
  const [notice, setNotice] = useState('');
  const [newRuleText, setNewRuleText] = useState('');
  const [showAllDiff, setShowAllDiff] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const noticeTimer = useRef<number | null>(null);

  const toast = (msg: string) => {
    setNotice(msg);
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(''), 3200);
  };

  const patch = (p: Partial<CreativeProject>) => onUpdate((prev) => ({ ...prev, ...p }));

  const handleSwitchChapter = (id: string) => {
    const target = (project.chapters || []).find((c) => c.id === id);
    onUpdate((prev) => switchChapter(prev, id));
    if (target && id !== project.activeChapterId) toast(`已切换到第 ${target.num} 章，本章任务、初稿与修改稿已载入`);
  };
  const handleCreateChapter = () => {
    onUpdate((prev) => addChapter(prev));
    toast('已新建下一章并切换为当前编辑章（自动带入上章结尾衔接）');
  };
  const handleUpdateChapterMeta = (id: string, meta: Partial<Pick<ChapterEntry, 'num' | 'title' | 'task' | 'status'>>) => {
    onUpdate((prev) => updateChapterMeta(prev, id, meta));
  };
  const handleDeleteChapter = (id: string) => {
    if (onCreateVersionSnapshot) onCreateVersionSnapshot('删除章节前自动备份', 'manual');
    onUpdate((prev) => deleteChapter(prev, id));
    toast('已删除章节（删除前的全部章节与草稿已自动存入历史版本快照）');
  };
  const handleMoveChapter = (id: string, delta: -1 | 1) => {
    onUpdate((prev) => moveChapter(prev, id, delta));
  };

  const handleAddCharacter = (draft?: NewCharacterDraft) => {
    const names = new Set((project.characters || []).map((c) => c.name.trim()));
    let base = draft?.name?.trim() || '新角色';
    if (!draft?.name) {
      let n = (project.characters || []).length + 1;
      while (names.has(base + n)) n++;
      base = base + n;
    }
    onUpdate((prev) => addCharacter(prev, { ...(draft || {}), name: base }));
    toast(`已新建角色卡「${base}」，填好后会自动注入模板 A/B/C`);
  };
  const handleDeleteCharacter = (id: string) => {
    if (onCreateVersionSnapshot) onCreateVersionSnapshot('删除角色卡前自动备份', 'manual');
    onUpdate((prev) => removeCharacter(prev, id));
    toast('已删除角色卡（删除前快照已存入历史版本）');
  };
  const handleSeedCharacterFromPov = () => {
    const nm = project.povCharacter.trim();
    if (!nm) return;
    onUpdate((prev) => addCharacter(prev, { name: nm, roleType: '主角', flaw: prev.personaFlaw }));
    toast(`已用视角人物「${nm}」建立主角卡`);
  };
  const patchArchiveItem = (id: string, p: Partial<DrawArchiveItem>) => {
    patch({ drawArchive: (project.drawArchive || []).map((x) => (x.id === id ? { ...x, ...p } : x)) });
  };

  const redlineKeywords = useMemo(() => extractRedlineKeywords(project), [project]);
  const diffResult = useMemo(() => diffLines(project.draftInitial, project.draftEdited), [project.draftInitial, project.draftEdited]);
  const stats = useMemo(() => diffStats(diffResult), [diffResult]);

  const hardRulesCount = project.rules.filter((r) => r.count >= 2).length;
  const enabledRulesCount = project.rules.filter((r) => r.enabled).length;

  const promptB = useMemo(() => buildPromptB(project, project.lastDraw ? getSpread(project.lastDraw.spreadId) : undefined), [project]);
  const promptC = useMemo(() => buildPromptC(project), [project]);

  const exportBackup = () => {
    downloadTextFile(JSON.stringify(project, null, 2), `星谕创作项目备份-${new Date().toISOString().slice(0, 10)}.json`, 'application/json;charset=utf-8');
    toast('项目备份 JSON 已下载');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      const merged = mergeCreativeProject(json);
      if (onCreateVersionSnapshot) onCreateVersionSnapshot(`导入备份前自动备份`, 'import');
      onReplaceProject(merged);
      toast('已从 JSON 备份恢复到当前选中的这本书（导入前的内容已自动存入历史版本快照）');
    } catch {
      toast('备份文件格式不正确，未做任何修改');
    }
  };

  const addRule = (text: string, count = 1) => {
    const t = text.trim();
    if (!t) return;
    patch({
      rules: [...project.rules, { id: makeId(), text: t, count, enabled: count >= 2 }],
    });
  };

  const loadPresetRules = () => {
    const existing = new Set(project.rules.map((r) => r.text));
    const missing = DEFAULT_STYLE_RULES.filter((p) => !existing.has(p.text)).map((p) => ({
      id: makeId(), text: p.text, count: p.count, enabled: true,
    }));
    if (missing.length === 0) {
      toast('默认六条笔法硬规则已全部在库里了');
      return;
    }
    patch({ rules: [...project.rules, ...missing] });
    toast(`已补充 ${missing.length} 条方法论硬规则`);
  };

  const nextClueCode = () => {
    const nums = project.clueTracks.map((t) => Number(t.code.replace(/\D/g, '')) || 0);
    return `F${String(Math.max(0, ...nums) + 1).padStart(2, '0')}`;
  };

  const tabs: { id: StudioTab; label: string; icon: typeof ShieldCheck }[] = [
    { id: 'locks', label: '铁律与边界线', icon: ShieldCheck },
    { id: 'world', label: '世界观设定', icon: Globe },
    { id: 'characters', label: '角色档案', icon: Users },
    { id: 'ledger', label: '伏笔账本', icon: BookOpenCheck },
    { id: 'draws', label: '抽牌档案', icon: Layers },
    { id: 'style', label: '风格规则库', icon: SlidersHorizontal },
    { id: 'chapters', label: '章节列表', icon: ListOrdered },
    { id: 'draft', label: '初稿·模板BC与改稿', icon: FilePenLine },
  ];

  return (
    <div className="space-y-5">
      {/* Studio header */}
      <section className="gold-frame rounded-2xl bg-[#122422] p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="flex items-center gap-2 text-xl font-bold text-[#f3e4bf] sm:text-2xl">
              <FilePenLine size={20} className="text-[#d4af61]" /> 创作工作台 · 人机协作七步闭环的外部账本
            </h2>
            <p className="mt-1.5 max-w-3xl text-xs leading-relaxed text-[#bfb399] sm:text-sm">
              分工原则：<span className="text-[#e8c77e]">人</span>定铁律、抽牌拍板、亲手改稿；<span className="text-[#e8c77e]">外部 AI</span>做穷举映射、冲突核查、初稿与对账；本工具负责管牌、管账本、管规则分级与一键拼装三段提示词。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input ref={fileRef} type="file" accept=".json,application/json" onChange={handleImportFile} className="hidden" aria-label="导入项目 JSON 备份文件" />
            <button
              type="button"
              onClick={() => setVersionsOpen(true)}
              aria-label="打开本书历史版本快照"
              title="查看历史版本快照、对比差异或一键回滚（AI 改稿前也会自动存快照）"
              className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-[#8fd3c8]/35 px-3 py-2 text-xs text-[#bfece2] transition hover:border-[#8fd3c8] sm:min-h-0"
            >
              <History size={13} /> 历史版本
              {versions.length > 0 && <span className="rounded-full bg-[#8fd3c8]/20 px-1.5 text-[10px] text-[#bfece2]">{versions.length}</span>}
            </button>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-[#d1aa5e]/35 px-3 py-2 text-xs text-[#d8ccb2] transition hover:border-[#d4af61] sm:min-h-0"
            >
              <Upload size={13} /> 导入备份
            </button>
            <button
              type="button"
              onClick={exportBackup}
              className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-[#d1aa5e]/35 px-3 py-2 text-xs text-[#d8ccb2] transition hover:border-[#d4af61] sm:min-h-0"
            >
              <Download size={13} /> 备份 JSON
            </button>
            <button
              type="button"
              onClick={() => {
                downloadTextFile(formatProjectLedgerMarkdown(project), `《${project.bookTitle || '作品'}》外部账本.md`);
                toast('完整外部账本（铁律+伏笔+规则）已导出为 Markdown 文件');
              }}
              className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg bg-[#d4af61] px-3 py-2 text-xs font-bold text-[#102220] transition hover:bg-[#e5c275] sm:min-h-0"
            >
              <Download size={13} /> 导出外部账本 .md
            </button>
          </div>
        </div>

        {bookShelf && <BookSwitcher shelf={bookShelf} mode="bar" />}
        <div className="flex flex-wrap gap-2 border-t border-[#d1aa5e]/15 pt-4" role="tablist" aria-label="创作工作台子页">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(t.id)}
                className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-4 py-2 text-xs font-medium transition sm:text-sm ${
                  active ? 'border-[#d4af61] bg-[#d4af61] font-semibold text-[#102220]' : 'border-[#d1aa5e]/25 bg-[#0d1b19] text-[#d8ccb2] hover:border-[#d4af61]/60'
                }`}
              >
                <Icon size={14} /> {t.label}
              </button>
            );
          })}
        </div>
      </section>

      <div aria-live="polite" className="min-h-6">
        {notice && (
          <div className="fade-up inline-flex items-center gap-2 rounded-full border border-[#d4af61]/40 bg-[#1b3732] px-4 py-1 text-xs text-[#f2d892]">
            <Sparkles size={12} /> {notice}
          </div>
        )}
      </div>

      {/* Tab 1: Locks */}
      {tab === 'locks' && (
        <div className="grid items-start gap-5 lg:grid-cols-[1fr_1fr]">
          <section className="gold-frame space-y-4 rounded-2xl bg-[#122422] p-5">
            <h3 className="text-base font-bold text-[#f3e4bf]">第①步：人先写「不许碰的东西」</h3>
            <p className="text-xs leading-relaxed text-[#bfb399]">规矩越少越硬，AI 越不容易跑偏。锁定大纲骨架 3～5 条即可，细节留给后面的细纲去排。</p>
            <div className="flex flex-wrap gap-2 rounded-lg border border-[#8fd3c8]/20 bg-[#102522] px-3 py-2 text-[11px]">
              <span className="text-[#9cc9c0]">联动牌桌：</span>
              <button type="button" onClick={() => onGoDraw('premise', 'premise')} className="cursor-pointer font-semibold text-[#e8c77e] hover:underline">抽开题星盘（开题阶段）→</button>
              <button type="button" onClick={() => onGoDraw('qicheng', 'volume')} className="cursor-pointer font-semibold text-[#e8c77e] hover:underline">抽起承转合（分卷阶段）→</button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-xs text-[#c8a55d]">作品名
                <input type="text" value={project.bookTitle} onChange={(e) => patch({ bookTitle: e.target.value })} placeholder="如：十年后的同学会" className="mt-1 w-full rounded-lg border border-[#d1aa5e]/25 bg-[#0b1816] px-3 py-2.5 text-sm text-[#f1e7d1] placeholder:text-[#8f8672]" />
              </label>
              <label className="text-xs text-[#c8a55d]">当前卷 / 单元
                <input type="text" value={project.volumeUnit} onChange={(e) => patch({ volumeUnit: e.target.value })} className="mt-1 w-full rounded-lg border border-[#d1aa5e]/25 bg-[#0b1816] px-3 py-2.5 text-sm text-[#f1e7d1]" />
              </label>
            </div>
            <label className="block text-xs text-[#c8a55d]">主视角角色名
              <input type="text" value={project.povCharacter} onChange={(e) => patch({ povCharacter: e.target.value })} placeholder="如：夏栀" className="mt-1 w-full rounded-lg border border-[#d1aa5e]/25 bg-[#0b1816] px-3 py-2.5 text-sm text-[#f1e7d1] placeholder:text-[#8f8672]" />
            </label>
            <label className="block text-xs text-[#c8a55d]">核心心结、性格缺陷与说话习惯（牌义映射到人设的乘数）
              <textarea rows={3} value={project.personaFlaw} onChange={(e) => patch({ personaFlaw: e.target.value })} placeholder="例：不肯承认自己爱错了人，习惯用考据和分析包装自尊；嘴硬，急了会一条条跟人辩论。" className="mt-1 w-full rounded-lg border border-[#d1aa5e]/25 bg-[#0b1816] px-3 py-2 text-sm leading-relaxed text-[#f1e7d1] placeholder:text-[#8f8672]" />
            </label>
            <label className="block text-xs text-[#c8a55d]">
              <span>锁定大纲铁律（每行一条）</span>
              <span className={`ml-2 rounded px-1.5 py-0.5 text-[10px] ${nonEmptyCount(project.ironRules) > 7 ? 'bg-[#8e382e]/40 text-[#ffb4a8]' : 'bg-[#d4af61]/15 text-[#e8c77e]'}`}>
                当前 {nonEmptyCount(project.ironRules)} 条{nonEmptyCount(project.ironRules) > 7 ? ' · 偏多，建议收敛到 3～5 条最硬的' : ' · 建议 3～5 条'}
              </span>
              <textarea rows={5} value={project.ironRules} onChange={(e) => patch({ ironRules: e.target.value })} placeholder={'例：\n1. 这一卷必须写出公开长评并导致男主新连载停更\n2. 卷末主角必须拿到下一条线下实物线索，不能停在放弃寻找'} className="mt-1 w-full rounded-lg border border-[#d1aa5e]/25 bg-[#0b1816] px-3 py-2 text-sm leading-relaxed text-[#f1e7d1] placeholder:text-[#8f8672]" />
            </label>
            <LockedSummaryCard title="全书立项定稿骨架（自动带入分卷与分章）" value={project.premiseSummary} onChange={(text) => patch({ premiseSummary: text })} />
            <LockedSummaryCard title="当前卷已拍板走法（自动带入模板 B）" value={project.volumeOutline} onChange={(text) => patch({ volumeOutline: text })} />
            <button type="button" onClick={() => openChat('请基于当前作品的立项骨架与已有铁律，帮我体检并补充锁定大纲铁律，给出 3～5 条最少而硬、每行一条的铁律提案，供我选择后写入。', true)} className="w-full cursor-pointer rounded-lg border border-[#8fd3c8]/35 bg-[#8fd3c8]/10 py-2.5 text-xs font-semibold text-[#bfece2] hover:bg-[#8fd3c8]/20">✦ 打开 AI 对话打磨铁律与定稿骨架</button>
          </section>

          <section className="space-y-5">
            <div className="gold-frame space-y-4 rounded-2xl bg-[#122422] p-5">
              <h3 className="text-base font-bold text-[#f3e4bf]">边界线与知情解锁表（防剧透式爽写）</h3>
              <p className="text-xs leading-relaxed text-[#bfb399]">AI 最爱在情绪上头时替角色把真相说出来——那种爽感会毁掉后文的回收一拳。名字锁、道具锁、心理刻度锁都列在这里。</p>
              <label className="block text-xs text-[#c8a55d]">文本边界线（boardline，可整段粘贴进模板，也用于牌面红线关键词初筛）
                <textarea rows={3} value={project.spoilerLines} onChange={(e) => patch({ spoilerLines: e.target.value })} placeholder={'例：男主真名压到第三卷才写出汉字；前两卷角色不许得出「两个笔名是同一人」的结论；不许写「她原谅了他」。'} className="mt-1 w-full rounded-lg border border-[#d1aa5e]/25 bg-[#0b1816] px-3 py-2 text-sm leading-relaxed text-[#f1e7d1] placeholder:text-[#8f8672]" />
              </label>

              <div className="space-y-2.5">
                {project.infoLocks.map((lock) => (
                  <div key={lock.id} className="space-y-2 rounded-xl border border-[#d1aa5e]/20 bg-[#0d1b19] p-3">
                    <div className="flex items-center justify-between gap-2">
                      <select
                        aria-label="锁定类型"
                        value={lock.kind}
                        onChange={(e) => patch({ infoLocks: project.infoLocks.map((l) => l.id === lock.id ? { ...l, kind: e.target.value as LockKind } : l) })}
                        className="rounded-lg border border-[#d1aa5e]/30 bg-[#0b1816] px-2 py-1.5 text-xs text-[#f1e7d1]"
                      >
                        {LOCK_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
                      </select>
                      <button
                        type="button"
                        aria-label="删除该解锁条目"
                        onClick={() => patch({ infoLocks: project.infoLocks.filter((l) => l.id !== lock.id) })}
                        className="flex h-8 w-8 cursor-pointer items-center justify-center rounded text-[#bfb399] hover:bg-white/10 hover:text-[#f0a39a]"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                    <input
                      type="text"
                      aria-label="锁定内容"
                      value={lock.content}
                      onChange={(e) => patch({ infoLocks: project.infoLocks.map((l) => l.id === lock.id ? { ...l, content: e.target.value } : l) })}
                      placeholder="锁定什么（如：男主现在连载的笔名「晚潮」）"
                      className="w-full rounded-lg border border-[#d1aa5e]/20 bg-[#091512] px-2.5 py-2 text-xs text-[#f1e7d1] placeholder:text-[#8f8672]"
                    />
                    <input
                      type="text"
                      aria-label="计划解锁节点"
                      value={lock.unlockAt}
                      onChange={(e) => patch({ infoLocks: project.infoLocks.map((l) => l.id === lock.id ? { ...l, unlockAt: e.target.value } : l) })}
                      placeholder="计划哪一卷/哪一章才允许解锁"
                      className="w-full rounded-lg border border-[#d1aa5e]/20 bg-[#091512] px-2.5 py-2 text-xs text-[#f1e7d1] placeholder:text-[#8f8672]"
                    />
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => patch({ infoLocks: [...project.infoLocks, { id: makeId(), kind: '名字锁', content: '', unlockAt: '' }] })}
                  className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#d4af61]/40 py-2 text-xs text-[#e8c77e] transition hover:bg-[#d4af61]/10 sm:min-h-0"
                >
                  <Plus size={13} /> 添加一条知情锁（名字锁 / 道具锁 / 心理刻度锁）
                </button>
              </div>

              <label className="block text-xs text-[#c8a55d]">个人禁用词（逗号、顿号或换行分隔）
                <input type="text" value={project.bannedWords} onChange={(e) => patch({ bannedWords: e.target.value })} className="mt-1 w-full rounded-lg border border-[#d1aa5e]/25 bg-[#0b1816] px-3 py-2.5 text-sm text-[#f1e7d1]" />
              </label>

              <div className="rounded-lg bg-black/20 p-2.5 text-[11px] leading-relaxed text-[#bfb399]">
                <div className="mb-1 font-semibold text-[#c8a55d]">本地红线初筛词表（{redlineKeywords.length} 个）：</div>
                {redlineKeywords.length ? (
                  <div className="flex flex-wrap gap-1">
                    {redlineKeywords.map((k) => <span key={k} className="rounded bg-white/5 px-1.5 py-0.5 text-[#e8d8b2]">{k}</span>)}
                  </div>
                ) : '在上方边界线中写具体名词（如「男主真名」），或用「」框出关键词。'}
              </div>
            </div>
          </section>
        </div>
      )}

      {tab === 'world' && (() => {
        const wbSpread = getSpread('worldbuilding');
        const wbCards = project.lastDraw?.spreadId === 'worldbuilding' ? project.lastDraw.cards : [];
        return (
          <div className="space-y-5">
            <section className="gold-frame space-y-3 rounded-2xl bg-[#122422] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#9cc9c0]"><span>下方设定自动注入所有创作提示词；牌桌抽六芒星可获取原型灵感</span><button type="button" onClick={() => onGoDraw('worldbuilding')} className="cursor-pointer font-semibold text-[#e8c77e] hover:underline">去牌桌抽世界观六芒星 →</button></div>
              <WorldbuildingPanel project={project} onUpdateProject={(p) => patch(p)} cards={wbCards} showNotice={toast} />
            </section>
            <section className="gold-frame space-y-3 rounded-2xl bg-[#122422] p-5">
              <h3 className="text-base font-bold text-[#f3e4bf]">AI 深化设定与冲突校验（绑定上次六芒星抽牌 {wbCards.length ? `已关联 ${wbCards.length} 张` : '尚未关联牌局'}）</h3>
              <DirectAiPanel
                webSearchNotes={project.referenceNotes}
                project={project}
                onProjectPatch={(p) => onUpdate((prev) => ({ ...prev, ...p }))}
                title="世界观设定 · AI 深化与铁律提案"
                prompt={buildWorldbuildingPrompt(project, wbSpread, wbCards)}
                systemPrompt={systemPromptForStage('premise', 'studio')}
                actions={[
                  { label: '追加到「世界总纲」供精简', primary: true, onApply: (t) => { patch({ worldOverview: project.worldOverview.trim() ? `${project.worldOverview.trim()}\n\n${t}` : t }); toast('已追加到世界总纲，可向上滚动精简'); } },
                ]}
              />
            </section>
          </div>
        );
      })()}

      {tab === 'characters' && (
        <CharacterRoster
          project={project}
          onAdd={handleAddCharacter}
          onUpdate={(id, c) => onUpdate((prev) => updateCharacter(prev, id, c))}
          onDelete={handleDeleteCharacter}
          onDuplicate={(id) => { onUpdate((prev) => duplicateCharacter(prev, id)); toast('已复制角色卡作为新卡模板'); }}
          onSetPov={(name) => { patch({ povCharacter: name }); toast(`视角人物已设为「${name}」，初稿模板 B 的第三人称限知将紧贴此角色`); }}
          onSeedFromPov={handleSeedCharacterFromPov}
        />
      )}

      {tab === 'draws' && (
        <section className="gold-frame space-y-4 rounded-2xl bg-[#122422] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-[#f3e4bf]">本书抽牌档案（创作模式下每局全翻后自动归档，不限数量 · 大容量本地存储）</h3>
              <p className="mt-1 text-xs text-[#bfb399]">开题星盘、分卷起承转合、六芒星世界观与章节心理牌都会按阶段保存在当前这本书里，不再因为下一次抽牌而覆盖丢失。</p>
            </div>
            <div className="flex flex-wrap gap-2 text-xs">
              <button type="button" onClick={() => onGoDraw('premise', 'premise')} className="cursor-pointer rounded-lg bg-[#d4af61] px-3 py-2 font-bold text-[#102220]">去抽开题星盘</button>
              <button type="button" onClick={() => onGoDraw('worldbuilding')} className="cursor-pointer rounded-lg border border-[#d1aa5e]/35 px-3 py-2 text-[#f0d38d]">抽世界观六芒星</button>
            </div>
          </div>
          {(project.drawArchive || []).length === 0 ? (
            <p className="rounded-xl border border-dashed border-[#d1aa5e]/30 bg-black/20 p-8 text-center text-xs text-[#8f8672]">这本书还没有抽牌档案。去牌桌切到「小说创作 · 结构约束」抽一组并翻开全部牌面后，会自动出现在这里。</p>
          ) : (
            <div className="space-y-3">
              {(project.drawArchive || []).slice(0, visibleDraws).map((item) => {
                const sp = getSpread(item.spreadId);
                const stageLabel = item.stage === 'premise' ? '开题' : item.stage === 'volume' ? '分卷' : '分章';
                return (
                  <div key={item.id} className="space-y-2.5 rounded-xl border border-[#d1aa5e]/20 bg-[#0d1b19] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-[#d4af61]/20 px-1.5 py-0.5 text-[10px] font-semibold text-[#f2d892]">{stageLabel}</span>
                        <span className="font-bold text-[#f3e4bf]">{sp.name}</span>
                        <span className="text-[11px] text-[#9c927c]">{new Date(item.createdAt).toLocaleString('zh-CN', { hour12: false })}</span>
                        {item.label && <span className="text-[11px] text-[#8fd3c8]">{item.label}</span>}
                      </div>
                      <div className="flex flex-wrap gap-1.5 text-[11px]">
                        <button type="button" onClick={() => onOpenDrawOnTable?.(item)} className="cursor-pointer rounded bg-[#8fd3c8]/20 px-2.5 py-1 font-semibold text-[#bfece2] hover:bg-[#8fd3c8]/30">在牌桌还原此局</button>
                        <button type="button" onClick={async () => { await copyText(buildPromptA(project, sp, item.cards)); toast('该次抽牌的模板 A 已复制（带入当前铁律与世界观）'); }} className="cursor-pointer rounded border border-[#d1aa5e]/30 px-2.5 py-1 text-[#f0d38d] hover:bg-[#d4af61]/15">复制模板 A</button>
                        <button type="button" onClick={() => { const firstRev = item.cards.find((c) => c.revealed) || item.cards[0]; patch({ lastDraw: { spreadId: item.spreadId, cards: item.cards, updatedAt: item.createdAt }, chapterCardKey: firstRev?.positionId || '', creativeStage: 'chapter' }); setTab('draft'); toast('已把该次牌局设为本章心理牌来源，并切到初稿模板 B 页'); }} className="cursor-pointer rounded border border-[#d1aa5e]/30 px-2.5 py-1 text-[#f0d38d] hover:bg-[#d4af61]/15">用于本章心理牌</button>
                        <button type="button" aria-label="删除此条抽牌档案" onClick={() => patch({ drawArchive: project.drawArchive.filter((x) => x.id !== item.id) })} className="cursor-pointer rounded p-1 text-[#bfb399] hover:text-[#ffb4a8]"><Trash2 size={12} /></button>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5 text-[11px] text-[#d8ccb2]">
                      {item.cards.map((d, i) => (
                        <span key={`${d.positionId}-${i}`} className="rounded bg-black/25 px-2 py-1">
                          {sp.positions.find((p) => p.id === d.positionId)?.name.replace(/^\d+\s*/, '') || ''}：{CARD_BY_ID.get(d.cardId)?.name || d.cardId}{d.revealed ? (d.reversed ? '（逆）' : '（正）') : '（未翻）'}
                        </span>
                      ))}
                    </div>

                    {/* 抽牌当时的 AI 解析与作者拍板备注（随本书档案持久保存） */}
                    <div className="space-y-2 border-t border-[#d1aa5e]/10 pt-2.5" data-archive-ai-section={item.id}>
                      {item.aiReading?.trim() && editingArchiveAiId !== item.id ? (
                        <details className="rounded-lg border border-[#8fd3c8]/25 bg-[#091815] p-2.5 text-xs">
                          <summary className="cursor-pointer font-semibold text-[#8fd3c8]">✦ 当时的 AI 解牌结论（{item.aiReading.trim().length} 字 · 点击展开阅读）</summary>
                          <div className="mt-2.5 rounded-lg bg-black/20 p-3 text-[#e8e0cc]">
                            <MarkdownLite text={item.aiReading} className="!text-xs" />
                          </div>
                          <div className="mt-2 flex flex-wrap gap-2">
                            <button type="button" onClick={async () => { await copyText(item.aiReading || ''); toast('已复制该次抽牌的 AI 解牌结论'); }} className="cursor-pointer rounded bg-[#8fd3c8]/15 px-2.5 py-1 text-[11px] text-[#bfece2] hover:bg-[#8fd3c8]/25">复制 AI 解析</button>
                            <button type="button" onClick={() => setEditingArchiveAiId(item.id)} className="cursor-pointer rounded border border-[#d1aa5e]/30 px-2.5 py-1 text-[11px] text-[#f0d38d]">编辑解析文字</button>
                          </div>
                        </details>
                      ) : editingArchiveAiId === item.id ? (
                        <div className="space-y-1.5 rounded-lg border border-[#8fd3c8]/25 bg-black/20 p-2.5">
                          <div className="flex items-center justify-between text-[11px] text-[#bfece2]">
                            <span>编辑/粘贴 AI 解牌结论（自动随本局保存）</span>
                            <button type="button" onClick={() => setEditingArchiveAiId(null)} className="cursor-pointer text-[#8fd3c8] hover:underline">完成收起</button>
                          </div>
                          <textarea rows={6} value={item.aiReading || ''} onChange={(e) => patchArchiveItem(item.id, { aiReading: e.target.value, aiReadingAt: new Date().toISOString() })} placeholder="粘贴或补录这组牌当时的 AI 解析结论…" className="w-full rounded-lg border border-[#d1aa5e]/25 bg-[#0b1816] px-2.5 py-2 text-xs leading-relaxed text-[#f1e7d1]" />
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#9c927c]">
                          <span>本局还没有保存 AI 解牌结论（在牌桌用「AI 解析牌阵」生成后会自动同步到这里）。</span>
                          <button type="button" onClick={() => setEditingArchiveAiId(item.id)} className="cursor-pointer rounded border border-[#d1aa5e]/30 px-2 py-1 text-[#f0d38d] hover:border-[#d4af61]">补录/粘贴解析</button>
                        </div>
                      )}

                      <label className="block text-[11px] text-[#c8a55d]">本局拍板备注（这组牌最终定了什么走法 / 人设 / 边界，自动保存）
                        <textarea
                          rows={2}
                          aria-label={`抽牌档案-${item.id}-拍板备注`}
                          value={item.note || ''}
                          onChange={(e) => patchArchiveItem(item.id, { note: e.target.value })}
                          placeholder="如：拍板选方向 A，主角第 3 章才撞见反派；丢失的花色「星币」留给第二卷补物质代价。"
                          className="mt-1 w-full rounded-lg border border-[#d1aa5e]/20 bg-[#0b1816] px-2.5 py-1.5 text-xs leading-relaxed text-[#f1e7d1] placeholder:text-[#6f6755]"
                        />
                      </label>
                    </div>
                  </div>
                );
              })}
              {(project.drawArchive || []).length > visibleDraws && (
                <div className="flex flex-wrap items-center justify-center gap-3 rounded-xl border border-[#d1aa5e]/20 bg-[#0d1b19] py-3 text-xs text-[#bfb399]">
                  <span>已显示 {Math.min(visibleDraws, project.drawArchive.length)} / {project.drawArchive.length} 局</span>
                  <button type="button" onClick={() => setVisibleDraws((c) => c + 20)} className="cursor-pointer rounded-lg bg-[#d4af61] px-3 py-1.5 font-semibold text-[#102220]">再显示 20 局</button>
                  <button type="button" onClick={() => setVisibleDraws(project.drawArchive.length)} className="cursor-pointer rounded-lg border border-[#d1aa5e]/35 px-3 py-1.5 text-[#f0d38d] hover:border-[#d4af61]">全部展开</button>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Tab 2: Clue ledgers */}
      {tab === 'ledger' && (
        <div className="space-y-5">
          <section className="gold-frame rounded-2xl bg-[#122422] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[#f3e4bf]">伏笔两栏账本（主表）</h3>
                <p className="mt-1 text-xs text-[#bfb399]">规则：只记录「原文事实」与「主角当时的处理/解释」，不在表里评价好坏。回收要打的那一拳，就是推翻主角当初的错解释。</p>
              </div>
              <button
                type="button"
                onClick={() => patch({ cluePairs: [...project.cluePairs, { id: makeId(), anomaly: '', interpretation: '' }] })}
                className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-lg bg-[#d4af61] px-4 py-2 text-xs font-bold text-[#102220]"
              >
                <Plus size={13} /> 记一条异常
              </button>
            </div>

            <div className="rounded-xl border border-[#d1aa5e]/20 bg-[#091512]/60 p-2 text-xs leading-relaxed text-[#c8a55d]">
              边界提醒：账本放在正文外面，别放进小说里让角色拿纸笔算给读者看——账平不平，我们后台知道就行。
            </div>

            {project.cluePairs.length === 0 ? (
              <p className="py-8 text-center text-xs text-[#9c927c]">还没有两栏条目。点右上「记一条异常」，把改稿时新埋的异常细节随手登记下来。</p>
            ) : (
              <div className="space-y-3">
                <div className="hidden grid-cols-[1fr_1fr_40px] gap-3 px-2 text-xs font-semibold text-[#c8a55d] md:grid">
                  <span>异常（原文事实）</span><span>主角给的处理／解释（错解释也原样保留）</span><span />
                </div>
                {project.cluePairs.map((row, i) => (
                  <div key={row.id} className="grid grid-cols-1 gap-2 rounded-xl border border-[#d1aa5e]/15 bg-[#0d1b19] p-3 md:grid-cols-[1fr_1fr_40px] md:items-start md:gap-3">
                    <label className="text-[11px] text-[#a99e84]">异常（原文） #{i + 1}
                      <textarea rows={2} aria-label={`第${i + 1}条异常原文`} value={row.anomaly} onChange={(e) => patch({ cluePairs: project.cluePairs.map((r) => r.id === row.id ? { ...r, anomaly: e.target.value } : r) })} placeholder="如：他联系方式那一栏被人填过，又横着划了两道" className="mt-1 w-full rounded-lg border border-[#d1aa5e]/20 bg-[#091512] px-2.5 py-2 text-sm text-[#f1e7d1] placeholder:text-[#8f8672]" />
                    </label>
                    <label className="text-[11px] text-[#a99e84]">主角当时的处理／解释
                      <textarea rows={2} aria-label={`第${i + 1}条主角解释`} value={row.interpretation} onChange={(e) => patch({ cluePairs: project.cluePairs.map((r) => r.id === row.id ? { ...r, interpretation: e.target.value } : r) })} placeholder="如：她翻过去之前，第一次冒出的念头是「我当年是不是漏了什么」" className="mt-1 w-full rounded-lg border border-[#d1aa5e]/20 bg-[#091512] px-2.5 py-2 text-sm text-[#f1e7d1] placeholder:text-[#8f8672]" />
                    </label>
                    <div className="flex md:justify-center md:pt-6">
                      <button
                        type="button"
                        aria-label={`删除第${i + 1}条伏笔`}
                        onClick={() => patch({ cluePairs: project.cluePairs.filter((r) => r.id !== row.id) })}
                        className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-[#bfb399] hover:bg-white/10 hover:text-[#f0a39a]"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="gold-frame rounded-2xl bg-[#122422] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[#f3e4bf]">回收追踪表（作者与 AI 后台共看）</h3>
                <p className="mt-1 text-xs text-[#bfb399]">
                  未回收 {project.clueTracks.filter((t) => t.status === '未回收').length} · 半收 {project.clueTracks.filter((t) => t.status === '半收').length} · 已收 {project.clueTracks.filter((t) => t.status === '已收').length} · 允许留白 {project.clueTracks.filter((t) => t.status === '允许永久留白').length}
                </p>
              </div>
              <button
                type="button"
                onClick={() => patch({ clueTracks: [...project.clueTracks, { id: makeId(), code: nextClueCode(), summary: '', plantedAt: '', trueMeaning: '', plannedPayoff: '', status: '未回收' }] })}
                className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-lg border border-[#d4af61]/50 bg-[#d4af61]/15 px-4 py-2 text-xs font-semibold text-[#f2d892]"
              >
                <Plus size={13} /> 新建追踪编号
              </button>
            </div>
            {project.clueTracks.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#9c927c]">暂无追踪项。注意：「允许永久留白」也是一个合法结局状态，不必为了账平把所有门都打开。</p>
            ) : (
              <div className="space-y-3">
                {project.clueTracks.map((t) => (
                  <div key={t.id} className="space-y-2 rounded-xl border border-[#d1aa5e]/20 bg-[#0d1b19] p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-[#d4af61]/20 px-2 py-0.5 font-mono text-xs font-bold text-[#f2d892]">{t.code}</span>
                        <input type="text" aria-label={`${t.code}概述`} value={t.summary} onChange={(e) => patch({ clueTracks: project.clueTracks.map((r) => r.id === t.id ? { ...r, summary: e.target.value } : r) })} placeholder="一句话概述这条线索" className="w-48 sm:w-72 rounded border border-[#d1aa5e]/20 bg-[#091512] px-2 py-1 text-xs text-[#f1e7d1]" />
                      </div>
                      <div className="flex items-center gap-2">
                        <select aria-label={`${t.code}状态`} value={t.status} onChange={(e) => patch({ clueTracks: project.clueTracks.map((r) => r.id === t.id ? { ...r, status: e.target.value as ClueStatus } : r) })} className="rounded border border-[#d1aa5e]/30 bg-[#091512] px-2 py-1.5 text-xs text-[#e8c77e]">
                          {CLUE_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                        </select>
                        <button type="button" aria-label={`删除${t.code}`} onClick={() => patch({ clueTracks: project.clueTracks.filter((r) => r.id !== t.id) })} className="flex h-8 w-8 cursor-pointer items-center justify-center rounded text-[#bfb399] hover:text-[#f0a39a]"><Trash2 size={13} /></button>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                      <input type="text" aria-label={`${t.code}埋设位置`} value={t.plantedAt} onChange={(e) => patch({ clueTracks: project.clueTracks.map((r) => r.id === t.id ? { ...r, plantedAt: e.target.value } : r) })} placeholder="埋在第几章" className="rounded border border-[#d1aa5e]/20 bg-[#091512] px-2 py-1.5 text-xs text-[#f1e7d1] placeholder:text-[#8f8672]" />
                      <input type="text" aria-label={`${t.code}真实含义`} value={t.trueMeaning} onChange={(e) => patch({ clueTracks: project.clueTracks.map((r) => r.id === t.id ? { ...r, trueMeaning: e.target.value } : r) })} placeholder="后台真实含义" className="rounded border border-[#d1aa5e]/20 bg-[#091512] px-2 py-1.5 text-xs text-[#f1e7d1] placeholder:text-[#8f8672]" />
                      <input type="text" aria-label={`${t.code}计划回收`} value={t.plannedPayoff} onChange={(e) => patch({ clueTracks: project.clueTracks.map((r) => r.id === t.id ? { ...r, plannedPayoff: e.target.value } : r) })} placeholder="计划哪一卷/章回收" className="rounded border border-[#d1aa5e]/20 bg-[#091512] px-2 py-1.5 text-xs text-[#f1e7d1] placeholder:text-[#8f8672]" />
                      <div className="text-[11px] leading-relaxed text-[#8f8672] sm:pt-1.5">状态为「已收」后自动不再塞入模板 B 的待收清单。</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Tab 3: Style rule library */}
      {tab === 'style' && (
        <section className="gold-frame rounded-2xl bg-[#122422] p-5 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-[#f3e4bf]">风格规则库：把「说不出哪里不对」的语感变成规则</h3>
              <p className="mt-1 text-xs leading-relaxed text-[#bfb399]">分级规则：某现象出现 <strong>1 次</strong> 记为「观察项」（默认不带入初稿提示词）；<strong>≥2 次</strong> 自动升级为「硬规则」（默认带入）。检验机制有效的唯一硬指标：<strong>你每章的改稿量是否在下降</strong>。</p>
            </div>
            <div className="text-right text-xs text-[#c8a55d]">
              <div>硬规则 {hardRulesCount} 条 · 带入初稿 {enabledRulesCount} 条</div>
            </div>
          </div>

          {hardRulesCount > 25 ? (
            <div className="rounded-xl border border-[#d97745]/60 bg-[#3a2612]/40 p-3 text-xs leading-relaxed text-[#f5c99b]">
              规则过载提醒：当前已有 {hardRulesCount} 条硬规则，超过 25 条上限，AI 容易顾此失彼、写得束手束脚。建议把同源的细规则合并成一句总纲（例如把十几条句法细节收敛成「口语句法完整，不要硬砍助词」），或取消勾选已内化的规则。
            </div>
          ) : hardRulesCount >= 15 ? (
            <div className="rounded-xl border border-[#d4af61]/30 bg-[#d4af61]/10 p-3 text-xs text-[#e8c77e]">
              当前硬规则在 15～25 条的中高位区间，可以继续观察；若出现同类反复违规，优先合并进总纲而非继续加条数。
            </div>
          ) : (
            <div className="rounded-xl border border-[#8fd3c8]/25 bg-[#8fd3c8]/[0.06] p-3 text-xs text-[#a8d8cf]">
              硬规则规模健康（{hardRulesCount}/15 条）。定期把很久没再犯过的规则合并进总纲，让提示词保持锋利。
            </div>
          )}

          <div className="flex flex-col gap-2 rounded-xl border border-[#d1aa5e]/20 bg-[#0d1b19] p-3 sm:flex-row">
            <input
              type="text"
              aria-label="新规则或观察项内容"
              value={newRuleText}
              onChange={(e) => setNewRuleText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && newRuleText.trim()) {
                  addRule(newRuleText, 1);
                  setNewRuleText('');
                  toast('已记为观察项（出现 1 次），再次出现时把计数 +1 可升为硬规则');
                }
              }}
              placeholder="记下你的语感发现，如：删破折号后的解释句；句尾少用「却」单独成句……"
              className="flex-1 rounded-lg border border-[#d1aa5e]/25 bg-[#091512] px-3 py-2 text-xs text-[#f1e7d1] placeholder:text-[#8f8672]"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  if (!newRuleText.trim()) { toast('先写一句规则或观察内容'); return; }
                  addRule(newRuleText, 1);
                  setNewRuleText('');
                  toast('已加入观察项（计数 1 次）');
                }}
                className="min-h-11 flex-1 cursor-pointer rounded-lg bg-[#d4af61] px-3 py-2 text-xs font-bold text-[#102220] sm:min-h-0"
              >
                + 记观察项（1 次）
              </button>
              <button
                type="button"
                onClick={loadPresetRules}
                className="min-h-11 flex-1 cursor-pointer rounded-lg border border-[#d1aa5e]/35 px-3 py-2 text-xs text-[#f0d38d] hover:bg-[#d4af61]/15 sm:min-h-0"
              >
                补入方法论六条
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            {project.rules.map((r) => {
              const isHard = r.count >= 2;
              return (
                <div key={r.id} className={`rounded-xl border p-3 transition ${isHard ? 'border-[#d1aa5e]/30 bg-[#0d1b19]' : 'border-white/10 bg-black/15'}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className={`rounded px-2 py-0.5 text-[11px] font-semibold ${isHard ? 'bg-[#d4af61]/20 text-[#f2d892]' : 'bg-[#5aa3c9]/15 text-[#9ecfe8]'}`}>
                        {isHard ? '硬规则' : '观察项'}
                      </span>
                      <span className="text-[11px] text-[#a99e84]">累计 {r.count} 次{!isHard && ' · 满 2 次自动升硬规则'}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <div className="flex items-center rounded-lg border border-[#d1aa5e]/25">
                        <button
                          type="button"
                          aria-label="减少出现次数"
                          onClick={() => patch({ rules: project.rules.map((x) => x.id === r.id ? { ...x, count: Math.max(1, x.count - 1), enabled: x.count - 1 < 2 ? false : x.enabled } : x) })}
                          className="h-8 w-8 cursor-pointer text-[#d8ccb2] hover:bg-white/5"
                        >−</button>
                        <span className="w-7 text-center text-xs tabular-nums text-[#f1e7d1]">{r.count}</span>
                        <button
                          type="button"
                          aria-label="增加出现次数"
                          onClick={() => patch({ rules: project.rules.map((x) => x.id === r.id ? { ...x, count: x.count + 1, enabled: x.count + 1 >= 2 ? true : x.enabled } : x) })}
                          className="h-8 w-8 cursor-pointer text-[#d8ccb2] hover:bg-white/5"
                        >+</button>
                      </div>
                      <label className="ml-1 flex cursor-pointer items-center gap-1.5 text-xs text-[#d8ccb2]">
                        <input
                          type="checkbox"
                          checked={r.enabled}
                          onChange={(e) => patch({ rules: project.rules.map((x) => x.id === r.id ? { ...x, enabled: e.target.checked } : x) })}
                          className="h-4 w-4 accent-[#d4af61]"
                        />
                        带入初稿
                      </label>
                      <button
                        type="button"
                        aria-label="删除这条规则"
                        onClick={() => patch({ rules: project.rules.filter((x) => x.id !== r.id) })}
                        className="flex h-8 w-8 cursor-pointer items-center justify-center rounded text-[#bfb399] hover:bg-white/10 hover:text-[#f0a39a]"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                  <textarea
                    rows={2}
                    aria-label="规则内容"
                    value={r.text}
                    onChange={(e) => patch({ rules: project.rules.map((x) => x.id === r.id ? { ...x, text: e.target.value } : x) })}
                    className="mt-2 w-full rounded-lg border border-[#d1aa5e]/15 bg-[#091512] px-2.5 py-2 text-xs leading-relaxed text-[#f1e7d1]"
                  />
                </div>
              );
            })}
          </div>
        </section>
      )}

      {tab === 'chapters' && (
        <ChapterBoard
          project={project}
          onSwitch={handleSwitchChapter}
          onCreate={handleCreateChapter}
          onUpdateMeta={handleUpdateChapterMeta}
          onDelete={handleDeleteChapter}
          onMove={handleMoveChapter}
          onOpenDraft={(id) => { handleSwitchChapter(id); setTab('draft'); }}
        />
      )}

      {/* Tab 4: Templates B/C + diff */}
      {tab === 'draft' && (
        <div className="space-y-5">
          <ActiveChapterBar project={project} onSwitch={handleSwitchChapter} onCreate={handleCreateChapter} onManage={() => setTab('chapters')} />
          <div className="grid items-start gap-5 xl:grid-cols-[380px_minmax(0,1fr)]">
            <section className="gold-frame space-y-3 rounded-2xl bg-[#122422] p-5">
              <h3 className="text-base font-bold text-[#f3e4bf]">模板 B 参数 · 单章任务收敛</h3>
              <p className="text-xs leading-relaxed text-[#bfb399]">把真正影响走向的问题收敛清楚再让 AI 写正文，不要拿五十个细节轰炸自己。</p>

              {/* Last draw quick binding */}
              <div className="rounded-xl border border-[#d1aa5e]/20 bg-[#0d1b19] p-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#e8c77e]">牌位机制绑定（来自上次抽牌）</span>
                  <div className="flex flex-wrap gap-2 text-[11px]">
                    <button type="button" onClick={() => onGoDraw('qicheng', 'volume')} className="cursor-pointer text-[#e8c77e] hover:underline">去抽起承转合</button>
                    <button type="button" onClick={() => onGoDraw('single', 'chapter')} className="cursor-pointer font-semibold text-[#8fd3c8] hover:underline">去抽本章心理牌</button>
                    <button type="button" onClick={() => onGoDraw('calibrate')} className="cursor-pointer text-[#e8c77e] hover:underline">抽节奏校准</button>
                  </div>
                </div>
                {project.lastDraw && project.lastDraw.cards.some((c) => c.revealed) ? (
                  <div className="flex flex-wrap gap-1.5">
                    {project.lastDraw.cards.filter((c) => c.revealed).map((d) => {
                      const card = CARD_BY_ID.get(d.cardId)!;
                      const active = project.chapterCardKey === d.positionId;
                      return (
                        <button
                          key={d.positionId}
                          type="button"
                          onClick={() => patch({ chapterCardKey: active ? '' : d.positionId })}
                          aria-pressed={active}
                          className={`cursor-pointer rounded-full border px-2 py-1 text-[11px] transition ${active ? 'border-[#d4af61] bg-[#d4af61] text-[#102220]' : 'border-[#d1aa5e]/25 text-[#d8ccb2] hover:border-[#d4af61]'}`}
                        >
                          {card.name}{d.reversed ? '逆' : '正'}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-[11px] text-[#9c927c]">牌桌上尚未有已翻开的创作牌局。可直接点右上「去抽起承转合」，抽完回来即可一键绑定。</p>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2">
                <label className="text-xs text-[#c8a55d]">章号
                  <input type="text" value={project.chapterNum} onChange={(e) => patch({ chapterNum: e.target.value })} className="mt-1 w-full rounded-lg border border-[#d1aa5e]/25 bg-[#0b1816] px-2 py-2 text-xs text-[#f1e7d1]" />
                </label>
                <label className="text-xs text-[#c8a55d]">字数下限
                  <input type="number" min={300} max={20000} step={100} value={project.wordMin} onChange={(e) => patch({ wordMin: Math.max(100, Number(e.target.value)) })} className="mt-1 w-full rounded-lg border border-[#d1aa5e]/25 bg-[#0b1816] px-2 py-2 text-xs text-[#f1e7d1]" />
                </label>
                <label className="text-xs text-[#c8a55d]">字数上限
                  <input type="number" min={300} max={20000} step={100} value={project.wordMax} onChange={(e) => patch({ wordMax: Math.max(project.wordMin, Number(e.target.value)) })} className="mt-1 w-full rounded-lg border border-[#d1aa5e]/25 bg-[#0b1816] px-2 py-2 text-xs text-[#f1e7d1]" />
                </label>
              </div>

              <label className="block text-xs text-[#c8a55d]">本章任务与结果（一句话：谁做了什么动作，造成什么结果）
                <textarea rows={2} value={project.chapterTask} onChange={(e) => patch({ chapterTask: e.target.value })} placeholder="如：夏栀发布公开长评，当晚男主新连载宣布停更" className="mt-1 w-full rounded-lg border border-[#d1aa5e]/25 bg-[#0b1816] px-2.5 py-2 text-xs leading-relaxed text-[#f1e7d1] placeholder:text-[#8f8672]" />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs text-[#c8a55d]">角色此刻只知道
                  <textarea rows={2} value={project.knownInfo} onChange={(e) => patch({ knownInfo: e.target.value })} className="mt-1 w-full rounded-lg border border-[#d1aa5e]/25 bg-[#0b1816] px-2.5 py-2 text-xs text-[#f1e7d1]" />
                </label>
                <label className="text-xs text-[#c8a55d]">角色此刻还不知道
                  <textarea rows={2} value={project.unknownInfo} onChange={(e) => patch({ unknownInfo: e.target.value })} className="mt-1 w-full rounded-lg border border-[#d1aa5e]/25 bg-[#0b1816] px-2.5 py-2 text-xs text-[#f1e7d1]" />
                </label>
              </div>

              <div className="flex items-center justify-between text-xs text-[#c8a55d]">
                <label htmlFor="scene-blocks">场景块数（自动算分隔横线）</label>
                <input id="scene-blocks" type="number" min={1} max={10} value={project.sceneBlocks} onChange={(e) => patch({ sceneBlocks: Math.max(1, Math.min(10, Number(e.target.value) || 1)) })} className="w-20 rounded-lg border border-[#d1aa5e]/25 bg-[#0b1816] px-2 py-1.5 text-center text-xs text-[#f1e7d1]" />
              </div>
              <p className="text-[11px] text-[#a99e84]">分隔线将严格为 {Math.max(0, project.sceneBlocks - 1)} 行 × 每行 48 个连字符（已写入模板自检指令）。</p>

              <div className="space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#c8a55d]">
                  <span>上一章结尾原文（本章第一句直接接住动作）</span>
                  <button
                    type="button"
                    onClick={() => {
                      const list = project.chapters || [];
                      const idx = list.findIndex((c) => c.id === project.activeChapterId);
                      const prev = idx > 0 ? list[idx - 1] : null;
                      const tail = prev ? (prev.draftEdited.trim() || prev.draftInitial.trim()) : '';
                      if (!prev || !tail) { toast('列表中上一章还没有正文可取'); return; }
                      patch({ prevChapterEnd: tail.slice(-500) });
                      toast(`已取第 ${prev.num} 章正文末尾 500 字作为衔接`);
                    }}
                    className="cursor-pointer text-[11px] text-[#8fd3c8] hover:underline"
                  >取列表上一章末尾</button>
                </div>
                <textarea aria-label="上一章结尾原文" rows={3} value={project.prevChapterEnd} onChange={(e) => patch({ prevChapterEnd: e.target.value })} className="mt-1 w-full rounded-lg border border-[#d1aa5e]/25 bg-[#0b1816] px-2.5 py-2 text-xs leading-relaxed text-[#f1e7d1]" />
              </div>
            </section>

            <section className="space-y-5">
              {/* Prompt B output */}
              <div className="gold-frame rounded-2xl bg-[#122422] p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-[#f3e4bf]">生成模板 B（单章初稿提示词）</h3>
                    <p className="mt-0.5 text-xs text-[#bfb399]">已自动合并：{enabledRulesCount} 条启用规则、边界线与解锁表、未回收伏笔账本、禁用词。</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={async () => { await copyText(promptB); toast('模板 B 已复制，粘贴给外部 AI 即可开写本章'); }}
                      className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg bg-[#d4af61] px-4 py-2 text-xs font-bold text-[#102220]"
                    >
                      <Copy size={13} /> 复制模板 B
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadTextFile(promptB, `模板B-第${project.chapterNum}章.txt`, 'text/plain;charset=utf-8')}
                      className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-[#d1aa5e]/35 px-3 py-2 text-xs text-[#f0d38d]"
                    >
                      <Download size={13} /> .txt
                    </button>
                  </div>
                </div>
                <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-[#0a1715] p-4 text-xs leading-relaxed text-[#e5dac2]">{promptB}</pre>
                <DirectAiPanel
                  webSearchNotes={project.referenceNotes}
                project={project}
                onProjectPatch={(p) => onUpdate((prev) => ({ ...prev, ...p }))}
                                  title="模板 B · API 直出本章初稿"
                  prompt={promptB}
                  systemPrompt={systemPromptForStage('chapter', 'studio')}
                  actions={[
                    { label: '锁定为初稿快照并写入左右两栏', primary: true, onApply: (t) => { patch({ draftInitial: t, draftEdited: t }); toast('已把生成文本写入初稿快照与修改稿底稿，可开始亲手改稿'); } },
                    { label: '只替换左栏初稿快照', onApply: (t) => { patch({ draftInitial: t }); toast('已更新左栏初稿快照'); } },
                  ]}
                />
              </div>

              {/* Template A from last draw */}
              {project.lastDraw && (
                <div className="rounded-2xl border border-[#d1aa5e]/20 bg-[#122422] p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="text-[#bfb399]">
                    <span className="font-semibold text-[#e8c77e]">上次牌局模板 A 快捷复制：</span>
                    {project.lastDraw.cards.filter((c) => c.revealed).map((d) => `${CARD_BY_ID.get(d.cardId)?.name}${d.reversed ? '逆' : '正'}`).join('、') || '尚未翻牌'}
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const sp = getSpread(project.lastDraw!.spreadId);
                      await copyText(buildPromptA(project, sp, project.lastDraw!.cards));
                      toast('已按上次牌局与当前铁律复制模板 A');
                    }}
                    className="min-h-11 cursor-pointer rounded-lg border border-[#d1aa5e]/35 px-3 py-2 text-xs text-[#f0d38d] hover:bg-[#d4af61]/15 sm:min-h-0"
                  >
                    复制上次牌局模板 A
                  </button>
                </div>
              )}

              {/* Draft diff + Prompt C */}
              <div className="gold-frame rounded-2xl bg-[#122422] p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-[#f3e4bf]">模板 C 与改稿对照（第④⑤⑥步：初稿留底 → 人亲手改 → 差异学习）</h3>
                    <p className="mt-1 text-xs leading-relaxed text-[#bfb399]">初稿快照留底后复制到右栏开始改。右栏自带「分段批注视图」：点每段「写批注」即可挂批注卡（正文保持干净），所有批注自动编号 B1、B2… 写入模板 C，AI 必须逐条按编号回应。</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => patch({ draftEdited: project.draftInitial })}
                    disabled={!project.draftInitial}
                    className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-lg border border-[#d4af61]/40 bg-[#d4af61]/10 px-3 py-2 text-xs text-[#f2d892] disabled:cursor-not-allowed disabled:opacity-40 sm:min-h-0"
                  >
                    <Layers size={12} /> 复制左栏初稿到右栏开始改
                  </button>
                </div>

                <div className="grid gap-4 lg:grid-cols-2">
                  <label className="block text-xs text-[#c8a55d]">
                    附件1 · AI 初稿快照（锁定留底，建议不在这里改）
                    <textarea rows={10} value={project.draftInitial} onChange={(e) => patch({ draftInitial: e.target.value })} placeholder="粘贴 AI 交付的未改动原稿……" className="mt-1.5 w-full rounded-xl border border-[#d1aa5e]/25 bg-[#0b1816] p-3 text-xs leading-relaxed text-[#f1e7d1] placeholder:text-[#8f8672]" />
                  </label>
                  <div className="block text-xs text-[#c8a55d]">
                    附件2 · 我的修改稿（自带段落批注 · 自动嵌入模板 C）
                    <div className="mt-1.5">
                      <DraftAnnotationEditor
                        edited={project.draftEdited}
                        notes={project.draftNotes || []}
                        onChangeEdited={(t) => patch({ draftEdited: t })}
                        onChangeNotes={(n) => patch({ draftNotes: n })}
                        onNotify={toast}
                      />
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#bfb399]">
                  <span>本地行级对照：删除 {stats.del} 行 · 新增 {stats.add} 行（含批注行）</span>
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input type="checkbox" checked={showAllDiff} onChange={(e) => setShowAllDiff(e.target.checked)} className="accent-[#d4af61]" />
                    显示未改动行
                  </label>
                </div>
                <div className="max-h-64 overflow-auto rounded-xl bg-[#091512] p-3 font-mono text-xs leading-relaxed">
                  {diffResult.length === 0 ? (
                    <p className="text-[#8f8672]">粘贴两栏文本后，这里会标出你删掉/新增的行。</p>
                  ) : (
                    diffResult.map((line, i) => {
                      if (line.type === 'same' && !showAllDiff) return null;
                      const isNote = /批注[:：]/.test(line.text);
                      return (
                        <div key={i} className={`px-1 ${line.type === 'del' ? 'bg-[#8e382e]/30 text-[#ffb4a8]' : line.type === 'add' ? 'bg-[#3d7a5a]/25 text-[#b4f0cf]' : 'text-[#8f8672]'} ${isNote ? 'border-l-2 border-[#e6b84c] text-[#f5d88b]' : ''}`}>
                          {line.type === 'del' ? '− ' : line.type === 'add' ? '+ ' : '  '}{line.text || '（空行）'}
                        </div>
                      );
                    })
                  )}
                </div>

                <div className="rounded-xl border border-[#d4af61]/25 bg-[#132925] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-bold text-[#f2d892]">生成模板 C（含两份全文与当前规则库）</span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={async () => { await copyText(promptC); toast('模板 C（含初稿与修改稿全文）已复制'); }}
                        className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg bg-[#d4af61] px-4 py-2 text-xs font-bold text-[#102220]"
                      >
                        <Copy size={13} /> 复制完整模板 C
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadTextFile(promptC, '模板C-改稿比对学习.txt', 'text/plain;charset=utf-8')}
                        className="min-h-11 cursor-pointer rounded-lg border border-[#d1aa5e]/35 px-3 py-2 text-xs text-[#f0d38d] sm:min-h-0"
                      >
                        下载 .txt
                      </button>
                    </div>
                  </div>
                  <p className="text-[11px] leading-relaxed text-[#a99e84]">已附带当前 {activeStyleRules(project).length} 条硬规则供 AI 判同源，并要求它区分观察项与硬规则、处理批注先给病因假说、更新两栏账本而不写进正文。</p>
                  <DirectAiPanel
                  webSearchNotes={project.referenceNotes}
                project={project}
                onProjectPatch={(p) => onUpdate((prev) => ({ ...prev, ...p }))}
                                    title="模板 C · API 直出改稿比对与合并结果"
                    prompt={promptC}
                    systemPrompt={systemPromptForStage('chapter', 'studio')}
                    actions={[
                      { label: '存为改稿参考报告（不动正文）', primary: true, onApply: (t) => { patch({ draftAiReport: t }); toast('AI 报告已留档在下方，可对照后手动改稿'); } },
                      { label: '将返回文本覆盖右栏修改稿', onApply: (t) => { patch({ draftEdited: t }); toast('已写入右栏修改稿；若含 AI 说明文字，请人工检查清理后再用'); } },
                    ]}
                  />
                  {project.draftAiReport && (
                    <details className="rounded-lg border border-[#8fd3c8]/25 bg-black/20 p-2.5 text-xs" open>
                      <summary className="cursor-pointer font-semibold text-[#bfece2]">上次模板 C AI 报告留档（点击展开/收起）</summary>
                      <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded bg-black/25 p-2.5 text-[11px] leading-relaxed text-[#d8ccb2]">{project.draftAiReport}</pre>
                    </details>
                  )}
                  <details className="text-xs">
                    <summary className="cursor-pointer text-[#c8a55d]">展开预览模板 C 全文</summary>
                    <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-black/25 p-3 text-[11px] leading-relaxed text-[#d8ccb2]">{promptC}</pre>
                  </details>
                </div>
              </div>
            </section>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#d1aa5e]/20 bg-[#122422] px-5 py-4 text-xs text-[#bfb399]">
        <span className="flex items-center gap-1.5"><Check size={13} className="text-[#8fd3c8]" /> 所有铁律、账本、草稿与历史版本自动保存在当前浏览器 IndexedDB 大容量存储（右上角可查看保存状态）；清理浏览器数据会清空本地存档，重要定稿请先「备份 JSON」或点右上角保存徽标「下载全量备份」。</span>
        <button type="button" onClick={() => onGoDraw('qicheng', 'volume')} className="inline-flex cursor-pointer items-center gap-1 font-semibold text-[#e8c77e] hover:underline">
          去牌桌抽起承转合 <ArrowRight size={12} />
        </button>
      </div>

      <VersionHistoryModal
        open={versionsOpen}
        onClose={() => setVersionsOpen(false)}
        project={project}
        versions={versions}
        onCreateSnapshot={(label, reason) => onCreateVersionSnapshot?.(label, reason)}
        onRestoreSnapshot={(snap) => onRestoreVersionSnapshot?.(snap)}
        onTogglePin={(id) => onTogglePinVersion?.(id)}
        onDeleteSnapshot={(id) => onDeleteVersion?.(id)}
        onRenameSnapshot={(id, label) => onRenameVersion?.(id, label)}
      />
    </div>
  );
};

function nonEmptyCount(text: string) {
  return text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).length;
}
