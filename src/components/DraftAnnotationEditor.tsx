import React, { useMemo, useState } from 'react';
import { MessageSquarePlus, Trash2, Filter, Wand2, FileText, ListPlus } from 'lucide-react';
import type { DraftNote } from '@/types/creative';
import { makeId } from '@/lib/random';

const NOTE_TAGS = ['讨论', '文风', '节奏', '人设', '逻辑', '留白'];

interface Props {
  edited: string;
  notes: DraftNote[];
  onChangeEdited: (text: string) => void;
  onChangeNotes: (notes: DraftNote[]) => void;
  onNotify: (msg: string) => void;
}

export const DraftAnnotationEditor: React.FC<Props> = ({
  edited, notes, onChangeEdited, onChangeNotes, onNotify,
}) => {
  const [mode, setMode] = useState<'annotate' | 'raw'>('annotate');
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [openSeg, setOpenSeg] = useState<number | null>(null);
  const [draftQuote, setDraftQuote] = useState('');
  const [draftComment, setDraftComment] = useState('');
  const [draftTag, setDraftTag] = useState('讨论');
  const [confirmClearResolved, setConfirmClearResolved] = useState(false);

  const tokens = useMemo(() => edited.split(/(\r?\n+)/), [edited]);
  // Even indices in split-with-capture are text segments; odd indices are exact newline separators
  const segments = useMemo(() => tokens.filter((_, i) => i % 2 === 0), [tokens]);

  const { bySeg, loose } = useMemo(() => {
    const map = new Map<number, DraftNote[]>();
    const looseNotes: DraftNote[] = [];
    notes.forEach((n) => {
      const q = n.quote.trim();
      const idx = q ? segments.findIndex((seg) => seg.includes(q)) : -1;
      if (idx >= 0) map.set(idx, [...(map.get(idx) || []), n]);
      else looseNotes.push(n);
    });
    return { bySeg: map, loose: looseNotes };
  }, [segments, notes]);

  const unresolvedCount = notes.filter((n) => !n.resolved).length;
  const resolvedCount = notes.length - unresolvedCount;

  const updateNote = (id: string, patch: Partial<DraftNote>) => {
    onChangeNotes(notes.map((n) => (n.id === id ? { ...n, ...patch } : n)));
  };

  const openFormFor = (segIdx: number) => {
    setOpenSeg(segIdx);
    setDraftQuote(segments[segIdx].trim().slice(0, 32));
    setDraftComment('');
    setDraftTag('讨论');
  };

  const saveNewNote = () => {
    if (!draftComment.trim()) { onNotify('请先写下批注内容再保存'); return; }
    onChangeNotes([...notes, { id: makeId(), quote: draftQuote.trim(), comment: draftComment.trim(), tag: draftTag, resolved: false }]);
    setOpenSeg(null);
    setDraftComment('');
    onNotify('批注已添加，会自动嵌入模板 C 的批注清单');
  };

  const addGeneralNote = () => {
    onChangeNotes([...notes, { id: makeId(), quote: '', comment: '（点击此处编辑总体批注）', tag: '讨论', resolved: false }]);
    onNotify('已在底部添加一条全文总体批注');
  };

  const extractInlineNotes = () => {
    const extracted: DraftNote[] = [];
    const cleanedTokens = tokens.map((tok, i) => {
      if (i % 2 !== 0) return tok;
      let t = tok;
      t = t.replace(/【批注[:：]([^】]*)】/g, (_, body: string) => {
        if (body.trim()) extracted.push({ id: makeId(), quote: tok.replace(/【批注[:：][^】]*】/g, '').trim().slice(0, 32), comment: body.trim(), tag: '讨论', resolved: false });
        return '';
      });
      t = t.replace(/(?:^|\r?\n)\s*批注[:：]([^\n]+)/g, (_, body: string) => {
        if (body.trim()) extracted.push({ id: makeId(), quote: '', comment: body.trim(), tag: '讨论', resolved: false });
        return '';
      });
      return t;
    }).join('');
    if (extracted.length === 0) { onNotify('未在当前修改稿中发现【批注：…】或「批注：…」文字'); return; }
    onChangeEdited(cleanedTokens.replace(/\n{3,}/g, '\n\n'));
    onChangeNotes([...notes, ...extracted]);
    onNotify(`已提取 ${extracted.length} 条文中批注为批注卡，并从正文移除批注文字`);
  };

  const renderNoteCard = (note: DraftNote) => {
    if (onlyOpen && note.resolved) return null;
    return (
      <div
        key={note.id}
        data-note-id={note.id}
        className={`space-y-1.5 rounded-lg border p-2.5 ${note.resolved ? 'border-white/10 bg-black/20 opacity-75' : 'border-[#e6b84c]/35 bg-[#2a2413]/65'}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <select
              aria-label="批注分类标签"
              value={note.tag}
              onChange={(e) => updateNote(note.id, { tag: e.target.value })}
              className="rounded border border-[#e6b84c]/30 bg-[#141108] px-1.5 py-0.5 text-[10px] font-semibold text-[#f5d88b]"
            >
              {NOTE_TAGS.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
            <span className="text-[10px] text-[#bfb399]">{note.resolved ? '已处理' : '待 AI / 自己处理'}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-pressed={note.resolved}
              onClick={() => updateNote(note.id, { resolved: !note.resolved })}
              className={`cursor-pointer rounded border px-2 py-0.5 text-[10px] ${note.resolved ? 'border-[#3d7a5a]/50 text-[#b4f0cf]' : 'border-white/15 text-[#d8ccb2] hover:border-[#e6b84c]'}`}
            >
              {note.resolved ? '✓ 已解决' : '标为解决'}
            </button>
            <button
              type="button"
              aria-label="删除此条批注"
              onClick={() => onChangeNotes(notes.filter((n) => n.id !== note.id))}
              className="cursor-pointer rounded p-1 text-[#bfb399] hover:bg-white/10 hover:text-[#ffb4a8]"
            >
              <Trash2 size={11} />
            </button>
          </div>
        </div>
        <input
          type="text"
          aria-label="批注内容"
          value={note.comment}
          onChange={(e) => updateNote(note.id, { comment: e.target.value })}
          placeholder="批注内容……"
          className="w-full rounded border border-[#e6b84c]/25 bg-[#120f08] px-2 py-1.5 text-xs text-[#f5ead2] focus:border-[#e6b84c] focus:outline-none"
        />
        <div className="flex items-center gap-1.5 text-[10px] text-[#bfa96e]">
          <span className="shrink-0">锚点：</span>
          <input
            type="text"
            aria-label="批注锚点原文"
            value={note.quote}
            onChange={(e) => updateNote(note.id, { quote: e.target.value })}
            placeholder="留空表示针对全文的总体批注"
            className="flex-1 rounded bg-black/25 px-1.5 py-0.5 text-[10px] text-[#e8d8b2]"
          />
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg border border-[#d1aa5e]/25 bg-[#0b1816] p-0.5 text-[11px]" role="group" aria-label="修改稿视图模式">
          <button
            type="button"
            aria-pressed={mode === 'annotate'}
            onClick={() => setMode('annotate')}
            className={`min-h-8 cursor-pointer rounded-md px-2.5 py-1 font-semibold transition ${mode === 'annotate' ? 'bg-[#d4af61] text-[#102220]' : 'text-[#d8ccb2]'}`}
          >
            分段批注视图
          </button>
          <button
            type="button"
            aria-pressed={mode === 'raw'}
            onClick={() => setMode('raw')}
            className={`min-h-8 cursor-pointer rounded-md px-2.5 py-1 transition ${mode === 'raw' ? 'bg-[#d4af61] text-[#102220]' : 'text-[#d8ccb2]'}`}
          >
            纯文本直改
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className={`rounded px-2 py-0.5 ${unresolvedCount ? 'bg-[#e6b84c]/20 text-[#f5d88b]' : 'bg-white/5 text-[#bfb399]'}`}>
            未解决 {unresolvedCount} · 共 {notes.length} 条
          </span>
          <button
            type="button"
            aria-pressed={onlyOpen}
            onClick={() => setOnlyOpen((v) => !v)}
            className={`inline-flex cursor-pointer items-center gap-1 rounded border px-2 py-0.5 ${onlyOpen ? 'border-[#e6b84c] bg-[#e6b84c]/15 text-[#f5d88b]' : 'border-white/15 text-[#bfb399]'}`}
          >
            <Filter size={10} /> 只看未解决
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5 text-[11px]">
        <button
          type="button"
          onClick={addGeneralNote}
          className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#d1aa5e]/30 px-2 py-1 text-[#f0d38d] hover:bg-[#d4af61]/10"
        >
          <ListPlus size={11} /> + 全文总体批注
        </button>
        <button
          type="button"
          onClick={extractInlineNotes}
          title="把正文中手写的【批注：…】转成结构化批注卡，并清理正文里的批注文字"
          className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#d1aa5e]/30 px-2 py-1 text-[#f0d38d] hover:bg-[#d4af61]/10"
        >
          <Wand2 size={11} /> 提取文中【批注】成卡片
        </button>
        {resolvedCount > 0 && (
          confirmClearResolved ? (
            <button
              type="button"
              onClick={() => { onChangeNotes(notes.filter((n) => !n.resolved)); setConfirmClearResolved(false); onNotify('已清理已解决批注卡'); }}
              className="cursor-pointer rounded-lg bg-[#5a201a] px-2 py-1 text-xs text-white"
            >
              确认清理 {resolvedCount} 条已解决？
            </button>
          ) : (
            <button type="button" onClick={() => setConfirmClearResolved(true)} className="cursor-pointer rounded-lg border border-white/10 px-2 py-1 text-[#9c927c] hover:text-[#d98b80]">
              清理已解决批注
            </button>
          )
        )}
      </div>

      {mode === 'raw' ? (
        <textarea
          rows={12}
          aria-label="我的修改稿纯文本编辑"
          value={edited}
          onChange={(e) => onChangeEdited(e.target.value)}
          placeholder="直接粘贴或亲手改写稿件……"
          className="w-full rounded-xl border border-[#d1aa5e]/25 bg-[#0b1816] p-3 text-xs leading-relaxed text-[#f1e7d1] placeholder:text-[#8f8672]"
        />
      ) : (
        <div className="max-h-[560px] space-y-2 overflow-y-auto rounded-xl border border-[#d1aa5e]/20 bg-[#091512] p-3">
          {edited.trim() === '' ? (
            <p className="py-6 text-center text-xs text-[#8f8672]">修改稿还是空的：点上方「复制左栏初稿到右栏开始改」，或切到「纯文本直改」粘贴稿件。</p>
          ) : (
            segments.map((seg, segIdx) => {
              const hasText = seg.trim().length > 0;
              const segNotes = bySeg.get(segIdx) || [];
              const unresolvedHere = segNotes.filter((n) => !n.resolved).length;
              return (
                <div key={segIdx} className={`rounded-lg border px-3 py-2 ${hasText ? (unresolvedHere > 0 ? 'border-l-4 border-l-[#e6b84c] border-[#e6b84c]/20 bg-[#141d18]' : segNotes.length > 0 ? 'border-l-4 border-l-[#5d9a78] border-white/10 bg-[#101a16]' : 'border-white/5 bg-transparent') : 'border-none bg-transparent p-1'}`}>
                  {hasText && (
                    <>
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <span className="text-[10px] text-[#8f8672]">段落 {segIdx + 1}{segNotes.length ? ` · ${segNotes.length} 条批注` : ''}</span>
                        <button
                          type="button"
                          onClick={() => (openSeg === segIdx ? setOpenSeg(null) : openFormFor(segIdx))}
                          className="inline-flex cursor-pointer items-center gap-0.5 rounded border border-[#d1aa5e]/25 px-1.5 py-0.5 text-[10px] text-[#f0d38d] hover:bg-[#d4af61]/15"
                        >
                          <MessageSquarePlus size={10} /> {openSeg === segIdx ? '收起' : '写批注'}
                        </button>
                      </div>
                      <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-[#ece3cc]">{seg}</p>
                      {openSeg === segIdx && (
                        <div className="mt-2 space-y-1.5 rounded-lg border border-[#e6b84c]/30 bg-[#1a160b] p-2.5">
                          <div className="flex flex-wrap gap-1.5">
                            <input
                              type="text"
                              aria-label="新批注标签"
                              value={draftTag}
                              onChange={(e) => setDraftTag(e.target.value)}
                              list="note-tag-presets"
                              placeholder="标签"
                              className="w-16 rounded border border-[#e6b84c]/30 bg-[#120f08] px-1.5 py-1 text-[10px] text-[#f5d88b]"
                            />
                            <input
                              type="text"
                              aria-label="新批注锚点"
                              value={draftQuote}
                              onChange={(e) => setDraftQuote(e.target.value)}
                              placeholder="锚点片段（可精确到某半句）"
                              className="min-w-0 flex-1 rounded border border-white/10 bg-[#120f08] px-2 py-1 text-[11px] text-[#e8d8b2]"
                            />
                          </div>
                          <textarea
                            rows={2}
                            aria-label="新批注内容输入框"
                            value={draftComment}
                            onChange={(e) => setDraftComment(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) saveNewNote(); }}
                            placeholder="例：这句解释太满，把「她意识到」删掉试试；或者：这里动机我觉得说不通，给两个方向"
                            className="w-full rounded border border-[#e6b84c]/35 bg-[#120f08] px-2 py-1.5 text-xs text-[#f5ead2] placeholder:text-[#8f8672]"
                          />
                          <div className="flex justify-end gap-2">
                            <button type="button" onClick={() => setOpenSeg(null)} className="cursor-pointer text-[11px] text-[#9c927c]">取消</button>
                            <button
                              type="button"
                              onClick={saveNewNote}
                              className="cursor-pointer rounded bg-[#e6b84c] px-3 py-1 text-[11px] font-bold text-[#161207] hover:bg-[#f2cf62]"
                            >
                              保存批注（Ctrl+Enter）
                            </button>
                          </div>
                        </div>
                      )}
                      {segNotes.length > 0 && <div className="mt-2 space-y-1.5">{segNotes.map(renderNoteCard)}</div>}
                    </>
                  )}
                </div>
              );
            })
          )}
          {/* Datalist for quick tag presets */}
          <datalist id="note-tag-presets">{NOTE_TAGS.map((t) => <option key={t} value={t} />)}</datalist>
          {loose.length > 0 && (
            <div className="space-y-2 rounded-lg border border-dashed border-[#d1aa5e]/30 bg-black/20 p-2.5">
              <div className="flex items-center gap-1 text-[11px] font-semibold text-[#f5d88b]"><FileText size={11} /> 总体批注 / 锚点已被改写移动的批注（自动附在附件2前部，不会丢）</div>
              {loose.map(renderNoteCard)}
            </div>
          )}
        </div>
      )}
      <p className="text-[10px] leading-relaxed text-[#a99e84]">
        提示：在这里用「写批注」加的批注卡不会混进右栏正文句子；它们会以 B1、B2… 编号自动拼进模板 C 批注清单，要求 AI 逐条编号回应。想直接改句子可在段落上方切「纯文本直改」。
      </p>
    </div>
  );
};
