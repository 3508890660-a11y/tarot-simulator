import React, { useState } from 'react';
import { ListOrdered, Plus, Trash2, ArrowUp, ArrowDown, FilePenLine, CheckCircle2, Filter } from 'lucide-react';
import type { ChapterEntry, ChapterStatus, CreativeProject } from '@/types/creative';
import { CHAPTER_STATUS_META, chapterWordCount } from '@/lib/chapters';

interface BoardProps {
  project: CreativeProject;
  onSwitch: (id: string) => void;
  onCreate: () => void;
  onUpdateMeta: (id: string, patch: Partial<Pick<ChapterEntry, 'num' | 'title' | 'task' | 'status'>>) => void;
  onDelete: (id: string) => void;
  onMove: (id: string, delta: -1 | 1) => void;
  onOpenDraft: (id: string) => void;
}

const STATUS_ORDER: ChapterStatus[] = ['outline', 'drafting', 'revising', 'finalized'];

export const ChapterBoard: React.FC<BoardProps> = ({ project, onSwitch, onCreate, onUpdateMeta, onDelete, onMove, onOpenDraft }) => {
  const [filter, setFilter] = useState<ChapterStatus | 'all'>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const chapters = project.chapters || [];
  const visible = chapters.filter((c) => filter === 'all' || c.status === filter);
  const finalizedCount = chapters.filter((c) => c.status === 'finalized').length;
  const totalWords = chapters.reduce((acc, c) => acc + chapterWordCount(c), 0);

  return (
    <section className="gold-frame space-y-4 rounded-2xl bg-[#122422] p-4 sm:p-6" data-chapter-board="true">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h3 className="flex items-center gap-2 text-base font-bold text-[#f3e4bf] sm:text-lg">
            <ListOrdered size={18} className="text-[#d4af61]" /> 章节列表 · 共 {chapters.length} 章
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-[#bfb399]">
            每章独立保存本章任务、初稿、修改稿、批注与心理牌绑定；点「设为当前章」后，模板 B / C 自动使用该章内容，并在开头自动接住上一章结尾。
          </p>
          <p className="mt-1.5 text-xs text-[#e8c77e]">
            已定稿 {finalizedCount} / {chapters.length} 章 · 全书累计正文约 {totalWords.toLocaleString()} 字 · 当前正在写：第 {project.chapterNum} 章
          </p>
        </div>
        <button
          type="button"
          onClick={onCreate}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#d4af61] px-4 py-2 text-xs font-bold text-[#102220] hover:bg-[#e5c275]"
        >
          <Plus size={14} /> 新建下一章
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-xs" aria-label="按状态筛选章节">
        <Filter size={13} className="mr-1 text-[#9c927c]" />
        <button
          type="button"
          onClick={() => setFilter('all')}
          className={`cursor-pointer rounded-full px-3 py-1 ${filter === 'all' ? 'bg-[#d4af61] font-semibold text-[#102220]' : 'bg-black/25 text-[#bfb399] hover:text-white'}`}
        >
          全部（{chapters.length}）
        </button>
        {STATUS_ORDER.map((st) => {
          const n = chapters.filter((c) => c.status === st).length;
          return (
            <button
              key={st}
              type="button"
              onClick={() => setFilter(st)}
              className={`cursor-pointer rounded-full px-3 py-1 ${filter === st ? 'bg-[#d4af61] font-semibold text-[#102220]' : 'bg-black/25 text-[#bfb399] hover:text-white'}`}
            >
              {CHAPTER_STATUS_META[st].label}（{n}）
            </button>
          );
        })}
      </div>

      {visible.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[#d1aa5e]/25 py-10 text-center text-xs text-[#8f8672]">该状态下还没有章节，换个筛选条件或点右上角「新建下一章」。</p>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {visible.map((c) => {
            const realIdx = chapters.findIndex((x) => x.id === c.id);
            const isActive = c.id === project.activeChapterId;
            const stMeta = CHAPTER_STATUS_META[c.status];
            return (
              <div
                key={c.id}
                data-chapter-card={c.num}
                className={`space-y-3 rounded-xl border p-4 transition ${isActive ? 'border-[#d4af61]/70 bg-[#d4af61]/[0.07]' : 'border-[#d1aa5e]/20 bg-[#0d1b19]'}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-[#f3e4bf]">第 {c.num} 章</span>
                    {isActive && <span className="rounded-full bg-[#d4af61] px-2 py-0.5 text-[10px] font-bold text-[#102220]">当前编辑</span>}
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${stMeta.badgeCls}`}>{stMeta.label}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button type="button" aria-label={`第${c.num}章上移`} title="上移一位" disabled={realIdx <= 0} onClick={() => onMove(c.id, -1)} className="cursor-pointer rounded p-1 text-[#bfb399] hover:text-white disabled:opacity-30">
                      <ArrowUp size={13} />
                    </button>
                    <button type="button" aria-label={`第${c.num}章下移`} title="下移一位" disabled={realIdx >= chapters.length - 1} onClick={() => onMove(c.id, 1)} className="cursor-pointer rounded p-1 text-[#bfb399] hover:text-white disabled:opacity-30">
                      <ArrowDown size={13} />
                    </button>
                    {chapters.length > 1 && (
                      confirmDeleteId === c.id ? (
                        <span className="ml-1 inline-flex items-center gap-1.5 rounded bg-[#9d3d30]/30 px-1.5 py-0.5 text-[11px] text-[#ffb4a8]">
                          <button type="button" onClick={() => { onDelete(c.id); setConfirmDeleteId(null); }} className="cursor-pointer font-bold hover:underline">确认删</button>
                          <button type="button" onClick={() => setConfirmDeleteId(null)} className="cursor-pointer text-[#d8ccb2]">取消</button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          aria-label={`删除第${c.num}章`}
                          title={chapters.length <= 1 ? '至少保留一章' : '删除此章（删前会自动存版本快照，可在历史版本找回）'}
                          onClick={() => setConfirmDeleteId(c.id)}
                          className="cursor-pointer rounded p-1 text-[#bfb399] hover:text-[#ffb4a8]"
                        >
                          <Trash2 size={13} />
                        </button>
                      )
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-[110px_1fr]">
                  <label className="text-[11px] text-[#c8a55d]">章号
                    <input
                      type="text"
                      aria-label={`第${c.num}章章号`}
                      value={c.num}
                      onChange={(e) => onUpdateMeta(c.id, { num: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-[#d1aa5e]/25 bg-[#0b1816] px-2 py-1.5 text-xs text-[#f1e7d1]"
                    />
                  </label>
                  <label className="text-[11px] text-[#c8a55d]">本章标题（可选）
                    <input
                      type="text"
                      aria-label={`第${c.num}章标题`}
                      value={c.title}
                      onChange={(e) => onUpdateMeta(c.id, { title: e.target.value })}
                      placeholder="如：雨夜长评"
                      className="mt-1 w-full rounded-lg border border-[#d1aa5e]/25 bg-[#0b1816] px-2.5 py-1.5 text-xs text-[#f1e7d1] placeholder:text-[#7d745f]"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_120px]">
                  <label className="text-[11px] text-[#c8a55d]">本章任务（谁做了什么动作，造成什么结果）
                    <textarea
                      rows={2}
                      aria-label={`第${c.num}章任务`}
                      value={c.task}
                      onChange={(e) => onUpdateMeta(c.id, { task: e.target.value })}
                      placeholder="如：夏栀发布公开长评，当晚男主新连载宣布停更"
                      className="mt-1 w-full rounded-lg border border-[#d1aa5e]/25 bg-[#0b1816] px-2.5 py-2 text-xs leading-relaxed text-[#f1e7d1] placeholder:text-[#7d745f]"
                    />
                  </label>
                  <label className="text-[11px] text-[#c8a55d]">进度状态
                    <select
                      aria-label={`第${c.num}章状态`}
                      value={c.status}
                      onChange={(e) => onUpdateMeta(c.id, { status: e.target.value as ChapterStatus })}
                      className="mt-1 w-full cursor-pointer rounded-lg border border-[#d1aa5e]/25 bg-[#0b1816] px-2 py-2 text-xs text-[#f1e7d1]"
                    >
                      {STATUS_ORDER.map((s) => <option key={s} value={s}>{CHAPTER_STATUS_META[s].label}</option>)}
                    </select>
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#d1aa5e]/10 pt-2.5 text-[11px] text-[#9c927c]">
                  <span>初稿 {c.draftInitial.length} 字 · 修改稿 {c.draftEdited.length} 字{c.draftNotes.length ? ` · 批注 ${c.draftNotes.length} 条` : ''}</span>
                  <div className="flex flex-wrap gap-2 text-xs">
                    {!isActive && (
                      <button type="button" onClick={() => onSwitch(c.id)} className="cursor-pointer rounded-lg border border-[#8fd3c8]/35 px-2.5 py-1 font-semibold text-[#bfece2] hover:bg-[#8fd3c8]/15">
                        设为当前章
                      </button>
                    )}
                    {isActive && (
                      <span className="inline-flex items-center gap-1 text-[#8fd3c8]"><CheckCircle2 size={12} /> 已载入工作区</span>
                    )}
                    <button type="button" onClick={() => onOpenDraft(c.id)} className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[#d4af61] px-2.5 py-1 font-bold text-[#102220] hover:bg-[#e5c275]">
                      <FilePenLine size={11} /> 去写/改本章
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};

/** 模板 B 参数页顶部的当前章节快捷切换条 */
export const ActiveChapterBar: React.FC<Pick<BoardProps, 'project' | 'onSwitch' | 'onCreate'> & { onManage: () => void }> = ({ project, onSwitch, onCreate, onManage }) => {
  const chapters = project.chapters || [];
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-[#d4af61]/30 bg-[#d4af61]/[0.06] px-3 py-2.5 text-xs" data-active-chapter-bar="true">
      <ListOrdered size={14} className="text-[#d4af61]" />
      <span className="font-semibold text-[#f3e4bf]">当前章节</span>
      <select
        aria-label="快速切换当前章节"
        value={project.activeChapterId}
        onChange={(e) => onSwitch(e.target.value)}
        className="max-w-full min-w-[180px] flex-1 cursor-pointer rounded-lg border border-[#d1aa5e]/30 bg-[#0b1816] px-2.5 py-1.5 text-xs text-[#f1e7d1] sm:flex-none"
      >
        {chapters.map((c) => (
          <option key={c.id} value={c.id}>第 {c.num} 章{c.title ? ` · ${c.title}` : ''}（{CHAPTER_STATUS_META[c.status].label}）</option>
        ))}
      </select>
      <button type="button" onClick={onCreate} className="cursor-pointer rounded-lg bg-[#d4af61] px-2.5 py-1.5 text-xs font-bold text-[#102220] hover:bg-[#e5c275]">+ 新章</button>
      <button type="button" onClick={onManage} className="cursor-pointer rounded-lg border border-[#d1aa5e]/35 px-2.5 py-1.5 text-xs text-[#f0d38d] hover:border-[#d4af61]">章节列表（共 {chapters.length} 章）</button>
    </div>
  );
};
