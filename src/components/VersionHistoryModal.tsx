import React, { useEffect, useMemo, useState } from 'react';
import { X, History, Pin, Trash2, RotateCcw, Download, Plus, GitCompare, FileText } from 'lucide-react';
import type { CreativeProject } from '@/types/creative';
import {
  SECTION_LABELS, SNAPSHOT_REASON_LABELS, SNAPSHOT_SECTIONS, buildSnapshotDiffs,
  type BookVersionSnapshot, type SnapshotReason, type SnapshotSectionKey,
} from '@/lib/versions';
import { collapseDiffLines, type DiffLine } from '@/lib/diff';
import { downloadTextFile } from '@/lib/exportSpread';

interface Props {
  open: boolean;
  onClose: () => void;
  project: CreativeProject;
  versions: BookVersionSnapshot[];
  onCreateSnapshot: (label: string, reason: SnapshotReason) => void;
  onRestoreSnapshot: (snap: BookVersionSnapshot) => void;
  onTogglePin: (id: string) => void;
  onDeleteSnapshot: (id: string) => void;
  onRenameSnapshot: (id: string, label: string) => void;
}

export const VersionHistoryModal: React.FC<Props> = ({
  open, onClose, project, versions,
  onCreateSnapshot, onRestoreSnapshot, onTogglePin, onDeleteSnapshot, onRenameSnapshot,
}) => {
  const [labelInput, setLabelInput] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'diff' | 'snapshot'>('diff');
  const [sectionFilter, setSectionFilter] = useState<SnapshotSectionKey | 'all'>('all');
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [expandedGaps, setExpandedGaps] = useState<Record<string, DiffLine[]>>({});
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !renamingId) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, renamingId]);

  const effectiveSelectedId = selectedId && versions.some((v) => v.id === selectedId) ? selectedId : (versions[0]?.id ?? null);
  const selected = versions.find((v) => v.id === effectiveSelectedId) || null;

  const diffs = useMemo(() => (selected ? buildSnapshotDiffs(project, selected) : []), [project, selected]);
  const filteredDiffs = useMemo(() => (sectionFilter === 'all' ? diffs : diffs.filter((d) => d.key === sectionFilter)), [diffs, sectionFilter]);

  if (!open) return null;

  const handleCreate = () => {
    onCreateSnapshot(labelInput, 'manual');
    setLabelInput('');
    setSelectedId(null);
  };

  const exportAll = () => {
    const payload = { format: 'astral-book-versions-v1', bookTitle: project.bookTitle, exportedAt: new Date().toISOString(), versions };
    downloadTextFile(JSON.stringify(payload, null, 2), `《${project.bookTitle || '作品'}》版本快照备份.json`, 'application/json;charset=utf-8');
  };

  const renderRows = (lines: DiffLine[]) => {
    const rows = collapseDiffLines(lines);
    return rows.map((row) => {
      if (row.kind === 'gap') {
        const expanded = expandedGaps[row.key];
        const shown = expanded || row.hidden;
        return (
          <React.Fragment key={row.key}>
            <div className="bg-black/25 px-3 py-1 text-[#9c927c]">
              <button
                type="button"
                onClick={() => setExpandedGaps((prev) => {
                  const next = { ...prev };
                  if (next[row.key]) delete next[row.key]; else next[row.key] = row.hidden;
                  return next;
                })}
                className="cursor-pointer text-[11px] hover:text-[#f0d38d]"
              >
                {expanded ? '收起未变化内容' : `展开中间 ${row.count} 行未变化内容`}
              </button>
            </div>
            {expanded && shown.map((l, idx) => (
              <div key={`${row.key}-e${idx}`} className="px-3 text-[#8f8672]">{l.text || ' '}</div>
            ))}
          </React.Fragment>
        );
      }
      const l = row.line;
      const cls = l.type === 'del' ? 'bg-[#e06c5b]/15 text-[#ffc2b8]' : l.type === 'add' ? 'bg-[#8fd3c8]/15 text-[#bfece2]' : 'text-[#9c927c]';
      return (
        <div key={row.key} className={`whitespace-pre-wrap break-words px-3 py-0.5 ${cls}`}>
          <span className="mr-2 inline-block w-3 select-none text-[10px] opacity-70">{l.type === 'del' ? '−' : l.type === 'add' ? '+' : ''}</span>
          {l.text || ' '}
        </div>
      );
    });
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm sm:p-6" role="dialog" aria-modal="true" aria-label="版本历史快照" onClick={onClose}>
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[#d1aa5e]/40 bg-[#0e1d1a] shadow-2xl" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#d1aa5e]/20 bg-[#122422] px-5 py-4">
          <div className="flex items-center gap-2">
            <History size={18} className="text-[#d4af61]" />
            <h3 className="text-base font-bold text-[#f3e4bf] sm:text-lg">版本历史快照 · 《{project.bookTitle || '未命名作品'}》</h3>
            <span className="rounded-full bg-[#d4af61]/15 px-2 py-0.5 text-xs text-[#e8c77e]">{versions.length} 个版本</span>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={exportAll} disabled={!versions.length} className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#d1aa5e]/30 px-2.5 py-1.5 text-xs text-[#d8ccb2] hover:border-[#d4af61] disabled:opacity-40">
              <Download size={12} /> 导出快照备份
            </button>
            <button type="button" onClick={onClose} aria-label="关闭版本历史弹窗" className="cursor-pointer rounded-lg p-1.5 text-[#bfb399] hover:bg-white/10 hover:text-white">
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b border-[#d1aa5e]/15 bg-[#0c1917] px-5 py-3 text-xs text-[#bfb399]">
          <span>说明：快照保存骨架、铁律、边界线、世界观、章节列表、初稿/修改稿等 {SNAPSHOT_SECTIONS.length} 个内容区块；<strong className="text-[#e8c77e]">AI 工具每次改稿前、恢复旧版本前、导入备份前都会自动备份</strong>。回滚不会动你的 AI 对话记录和抽牌档案。</span>
        </div>

        {/* Body */}
        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[300px_1fr]">
          {/* Left list */}
          <div className="flex min-h-0 flex-col border-b border-[#d1aa5e]/15 md:border-b-0 md:border-r">
            <div className="flex gap-2 border-b border-[#d1aa5e]/15 p-3">
              <input
                type="text"
                value={labelInput}
                onChange={(e) => setLabelInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') handleCreate(); }}
                placeholder="版本备注（如：开题定稿 v1）"
                aria-label="新版本备注名称"
                className="min-w-0 flex-1 rounded-lg border border-[#d1aa5e]/25 bg-black/25 px-2.5 py-2 text-xs text-[#f3e4bf] placeholder:text-[#7d745f] focus:border-[#d4af61] focus:outline-none"
              />
              <button type="button" onClick={handleCreate} className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-[#d4af61] px-3 py-2 text-xs font-bold text-[#102220] hover:bg-[#e5c275]">
                <Plus size={12} /> 保存
              </button>
            </div>
            <div className="max-h-56 min-h-0 flex-1 space-y-2 overflow-y-auto p-3 md:max-h-none">
              {versions.length === 0 ? (
                <p className="rounded-xl border border-dashed border-[#d1aa5e]/25 p-4 text-center text-xs leading-relaxed text-[#8f8672]">
                  还没有历史版本。点上方「保存」手动留一个底，或让 AI 助手帮你改稿，它会自动留下修改前快照。
                </p>
              ) : versions.map((s) => {
                const active = s.id === effectiveSelectedId;
                return (
                  <div
                    key={s.id}
                    onClick={() => { setSelectedId(s.id); setConfirmRestoreId(null); setConfirmDeleteId(null); setSectionFilter('all'); }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => { if (e.key === 'Enter') setSelectedId(s.id); }}
                    className={`cursor-pointer rounded-xl border p-3 text-xs transition ${active ? 'border-[#d4af61]/70 bg-[#d4af61]/10' : 'border-[#d1aa5e]/15 bg-black/20 hover:border-[#d1aa5e]/35'}`}
                  >
                    <div className="flex items-start justify-between gap-1.5">
                      {renamingId === s.id ? (
                        <input
                          type="text"
                          value={renameText}
                          onChange={(e) => setRenameText(e.target.value)}
                          onClick={(e) => e.stopPropagation()}
                          onBlur={() => { onRenameSnapshot(s.id, renameText); setRenamingId(null); }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') { onRenameSnapshot(s.id, renameText); setRenamingId(null); }
                            if (e.key === 'Escape') setRenamingId(null);
                          }}
                          className="min-w-0 flex-1 rounded border border-[#d4af61]/50 bg-black/30 px-1.5 py-0.5 text-xs text-[#f3e4bf]"
                          aria-label="重命名快照名称"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); setRenamingId(s.id); setRenameText(s.label); }}
                          title="点击重命名版本备注"
                          className="truncate text-left font-semibold text-[#f3e4bf] hover:text-[#e8c77e]"
                        >
                          {s.label}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); onTogglePin(s.id); }}
                        aria-label={s.pinned ? '取消置顶此快照' : '置顶此快照防止自动清理'}
                        title={s.pinned ? '已置顶（不会被数量上限清理）' : '置顶保护（不被自动清理）'}
                        className={`shrink-0 cursor-pointer rounded p-0.5 ${s.pinned ? 'text-[#e8c77e]' : 'text-[#7d745f] hover:text-[#bfb399]'}`}
                      >
                        <Pin size={12} fill={s.pinned ? 'currentColor' : 'none'} />
                      </button>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] text-[#9c927c]">
                      <span className={`rounded px-1.5 py-0.5 ${s.reason === 'ai-write' ? 'bg-[#8fd3c8]/15 text-[#8fd3c8]' : 'bg-[#d4af61]/15 text-[#e8c77e]'}`}>
                        {SNAPSHOT_REASON_LABELS[s.reason]}
                      </span>
                      <span>{new Date(s.createdAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right detail */}
          <div className="flex min-h-0 flex-col overflow-hidden">
            {!selected ? (
              <div className="flex flex-1 items-center justify-center p-8 text-center text-xs text-[#8f8672]">选择一个版本查看它与当前工作台的差异</div>
            ) : (
              <>
                <div className="space-y-2.5 border-b border-[#d1aa5e]/15 px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm font-semibold text-[#f3e4bf]">{selected.label}</div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <div className="flex rounded-lg border border-[#d1aa5e]/25 bg-black/25 p-0.5">
                        <button type="button" onClick={() => setViewMode('diff')} className={`inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] ${viewMode === 'diff' ? 'bg-[#d4af61] font-semibold text-[#102220]' : 'text-[#d8ccb2]'}`}>
                          <GitCompare size={11} /> 对比差异（{diffs.length}）
                        </button>
                        <button type="button" onClick={() => { setViewMode('snapshot'); setSectionFilter('all'); }} className={`inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] ${viewMode === 'snapshot' ? 'bg-[#d4af61] font-semibold text-[#102220]' : 'text-[#d8ccb2]'}`}>
                          <FileText size={11} /> 快照原文
                        </button>
                      </div>
                      {confirmRestoreId === selected.id ? (
                        <div className="flex items-center gap-1.5 rounded-lg bg-[#d4af61]/15 px-2 py-1 text-[11px] text-[#f5d88b]">
                          <span>恢复前会自动备份当前版本，确认？</span>
                          <button type="button" onClick={() => { onRestoreSnapshot(selected); setConfirmRestoreId(null); }} className="cursor-pointer font-bold text-[#8fd3c8] hover:underline">确认恢复</button>
                          <button type="button" onClick={() => setConfirmRestoreId(null)} className="cursor-pointer text-[#bfb399]">取消</button>
                        </div>
                      ) : (
                        <button type="button" onClick={() => setConfirmRestoreId(selected.id)} className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[#8fd3c8]/20 px-2.5 py-1.5 text-xs font-semibold text-[#bfece2] hover:bg-[#8fd3c8]/30">
                          <RotateCcw size={12} /> 恢复此版本
                        </button>
                      )}
                      {confirmDeleteId === selected.id ? (
                        <button type="button" onClick={() => { onDeleteSnapshot(selected.id); setConfirmDeleteId(null); }} className="cursor-pointer rounded-lg bg-[#9d3d30] px-2 py-1 text-xs font-semibold text-white">确认删除</button>
                      ) : (
                        <button type="button" onClick={() => setConfirmDeleteId(selected.id)} aria-label="删除此版本快照" title="删除此版本快照" className="cursor-pointer rounded-lg p-1.5 text-[#bfb399] hover:text-[#ffb4a8]">
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                  {viewMode === 'diff' ? (
                    <p className="text-[11px] text-[#bfb399]">
                      {diffs.length === 0
                        ? '✓ 当前工作台与该快照的内容区块完全一致。'
                        : `当前工作台与此快照有 ${diffs.length} 个区块不同。下方红色（−）为当前工作台内容，绿色（+）为恢复后快照内容。`}
                    </p>
                  ) : (
                    <p className="text-[11px] text-[#bfb399]">直接查看快照中保存的原文（不受当前工作台后续修改影响）。</p>
                  )}
                </div>

                {/* Section chips */}
                <div className="flex flex-wrap gap-1.5 border-b border-[#d1aa5e]/10 px-4 py-2 text-[11px]">
                  <button type="button" onClick={() => setSectionFilter('all')} className={`cursor-pointer rounded-full px-2.5 py-1 ${sectionFilter === 'all' ? 'bg-[#d4af61]/25 text-[#f0d38d]' : 'bg-black/25 text-[#bfb399]'}`}>
                    {viewMode === 'diff' ? `全部差异（${diffs.length}）` : '全部非空区块'}
                  </button>
                  {(viewMode === 'snapshot'
                    ? (Object.keys(selected.patch) as SnapshotSectionKey[]).filter((k) => selected.patch[k] !== undefined && String(selected.patch[k]).length > 0)
                    : diffs.map((d) => d.key)
                  ).map((k) => {
                    const label = diffs.find((d) => d.key === k)?.label || '';
                    const d = diffs.find((x) => x.key === k);
                    const name = label || SECTION_LABELS[k];
                    return (
                      <button key={k} type="button" onClick={() => setSectionFilter(k)} className={`cursor-pointer rounded-full px-2.5 py-1 ${sectionFilter === k ? 'bg-[#d4af61]/25 text-[#f0d38d]' : 'bg-black/25 text-[#bfb399]'}`}>
                        {viewMode === 'diff' && d ? `${name} +${d.add}/−${d.del}` : SECTION_LABELS[k]}
                      </button>
                    );
                  })}
                </div>

                <div className="min-h-64 flex-1 space-y-3 overflow-y-auto p-4 font-mono text-xs leading-relaxed">
                  {viewMode === 'diff' ? (
                    filteredDiffs.length === 0 ? (
                      <p className="py-10 text-center font-sans text-xs text-[#8f8672]">该筛选条件下没有差异内容。</p>
                    ) : filteredDiffs.map((d) => (
                      <div key={d.key} className="overflow-hidden rounded-xl border border-[#d1aa5e]/20 bg-black/20">
                        <div className="flex items-center justify-between border-b border-[#d1aa5e]/15 bg-[#122422] px-3 py-2 font-sans text-xs font-semibold text-[#f3e4bf]">
                          <span>{d.label}</span>
                          <span className="text-[11px] font-normal"><span className="text-[#8fd3c8]">+{d.add}</span> <span className="text-[#ff9b8f]">−{d.del}</span></span>
                        </div>
                        <div className="py-1">{renderRows(d.lines)}</div>
                      </div>
                    ))
                  ) : (
                    (Object.keys(selected.patch) as SnapshotSectionKey[])
                      .filter((k) => sectionFilter === 'all' || sectionFilter === k)
                      .filter((k) => selected.patch[k] !== undefined)
                      .map((k) => {
                        const raw = selected.patch[k];
                        const text = typeof raw === 'string' ? raw : JSON.stringify(raw, null, 2);
                        return (
                          <div key={k} className="overflow-hidden rounded-xl border border-[#d1aa5e]/20 bg-black/20">
                            <div className="border-b border-[#d1aa5e]/15 bg-[#122422] px-3 py-2 font-sans text-xs font-semibold text-[#f3e4bf]">{SECTION_LABELS[k]}</div>
                            <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words p-3 text-[#d8ccb2]">{text || '（空）'}</pre>
                          </div>
                        );
                      })
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
