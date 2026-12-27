import React, { useEffect, useRef, useState } from 'react';
import { Library, Plus, Copy, Trash2, Check, X, Pencil, Download, Upload, AlertTriangle } from 'lucide-react';
import { parseShelfBackupText, serializeShelfBackup } from '@/lib/bookshelf';
import type { BookShelfBundle, ParsedShelfBackup } from '@/lib/bookshelf';
import { downloadTextFile } from '@/lib/exportSpread';

interface Props {
  shelf: BookShelfBundle;
  mode?: 'bar' | 'compact';
}

export const BookSwitcher: React.FC<Props> = ({ shelf, mode = 'bar' }) => {
  const [newOpen, setNewOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [confirmDelId, setConfirmDelId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameVal, setRenameVal] = useState('');
  const timerRef = useRef<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [pendingImport, setPendingImport] = useState<{ fileName: string; data: ParsedShelfBackup } | null>(null);
  const [importError, setImportError] = useState('');
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [importNotice, setImportNotice] = useState('');

  useEffect(() => {
    setConfirmDelId(null);
    setNewOpen(false);
  }, [shelf.activeBookId]);

  useEffect(() => {
    setConfirmReplace(false);
  }, [pendingImport]);

  useEffect(() => () => { if (timerRef.current) window.clearTimeout(timerRef.current); }, []);

  const startConfirmDelete = (id: string) => {
    if (shelf.books.length <= 1) return;
    if (confirmDelId === id) {
      shelf.deleteBook(id);
      setConfirmDelId(null);
      return;
    }
    setConfirmDelId(id);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setConfirmDelId(null), 4000);
  };

  const startRename = (id: string, currentTitle: string) => {
    setRenamingId(id);
    setRenameVal(currentTitle === '未命名作品' ? '' : currentTitle);
  };

  const submitRename = () => {
    if (renamingId && renameVal.trim()) {
      shelf.renameBook(renamingId, renameVal);
      setRenamingId(null);
      setRenameVal('');
    }
  };

  const submitNew = () => {
    const title = newTitle.trim() || `新书 ${shelf.books.length + 1}`;
    shelf.createBook(title);
    setNewTitle('');
    setNewOpen(false);
  };

  if (mode === 'compact') {
    return (
      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#bfb399]">
        <span className="flex items-center gap-1 text-[#c8a55d]"><Library size={11} /> 当前作品</span>
        <select
          aria-label="牌桌当前作品切换"
          value={shelf.activeBookId}
          onChange={(e) => shelf.switchBook(e.target.value)}
          className="max-w-[170px] rounded-md border border-[#d1aa5e]/25 bg-[#091512] px-2 py-1 text-[11px] text-[#f1e7d1]"
        >
          {shelf.books.map((b) => <option key={b.id} value={b.id}>《{b.title}》</option>)}
        </select>
        {renamingId === shelf.activeBookId ? (
          <span className="inline-flex items-center gap-1">
            <input
              type="text"
              aria-label="牌桌重命名输入"
              value={renameVal}
              onChange={(e) => setRenameVal(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') submitRename(); if (e.key === 'Escape') setRenamingId(null); }}
              placeholder="新书名"
              autoFocus
              className="w-24 rounded border border-[#d4af61]/40 bg-[#091512] px-1.5 py-1 text-[11px] text-[#f1e7d1]"
            />
            <button type="button" onClick={submitRename} disabled={!renameVal.trim()} aria-label="确认牌桌重命名" className="cursor-pointer text-[#8fd3c8] disabled:opacity-40"><Check size={12} /></button>
            <button type="button" onClick={() => setRenamingId(null)} aria-label="取消牌桌重命名" className="cursor-pointer text-[#9c927c]"><X size={12} /></button>
          </span>
        ) : (
          <button
            type="button"
            onClick={() => startRename(shelf.activeBookId, shelf.books.find((b) => b.id === shelf.activeBookId)?.title || '')}
            aria-label="重命名当前作品"
            title="给当前这本书改书名"
            className="cursor-pointer rounded-md border border-white/10 p-1 text-[#d8ccb2] hover:border-[#d4af61]"
          >
            <Pencil size={11} />
          </button>
        )}
        {!newOpen ? (
          <button type="button" onClick={() => setNewOpen(true)} className="cursor-pointer rounded-md border border-white/10 px-1.5 py-1 text-[11px] text-[#d8ccb2] hover:border-[#d4af61]" title="新建一本书并切换过去">+新书</button>
        ) : (
          <span className="inline-flex items-center gap-1">
            <input
              type="text"
              aria-label="快速新作品书名"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') submitNew(); if (e.key === 'Escape') setNewOpen(false); }}
              placeholder="新书名"
              autoFocus
              className="w-24 rounded border border-[#d4af61]/40 bg-[#091512] px-1.5 py-1 text-[11px] text-[#f1e7d1]"
            />
            <button type="button" onClick={submitNew} aria-label="确认快速创建作品" className="cursor-pointer text-[#8fd3c8]"><Check size={12} /></button>
            <button type="button" onClick={() => setNewOpen(false)} aria-label="取消快速创建作品" className="cursor-pointer text-[#9c927c]"><X size={12} /></button>
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-xl border border-[#8fd3c8]/25 bg-[#102522] p-3.5">
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="flex items-center gap-1.5 text-xs font-bold text-[#bfece2]">
          <Library size={14} className="text-[#8fd3c8]" /> 我的书架（{shelf.books.length} 本）
        </span>
        <select
          aria-label="当前编辑的作品"
          value={shelf.activeBookId}
          onChange={(e) => shelf.switchBook(e.target.value)}
          className="min-w-[180px] max-w-full flex-1 rounded-lg border border-[#d1aa5e]/30 bg-[#091512] px-3 py-2 text-xs font-semibold text-[#f3e4bf] sm:max-w-xs"
        >
          {shelf.books.map((b) => <option key={b.id} value={b.id}>《{b.title}》 · {new Date(b.updatedAt).toLocaleDateString('zh-CN')}</option>)}
        </select>

        {!newOpen ? (
          <button
            type="button"
            onClick={() => setNewOpen(true)}
            className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-lg bg-[#d4af61] px-3 py-1.5 text-xs font-bold text-[#102220] hover:bg-[#e5c275]"
          >
            <Plus size={12} /> 开一本新书
          </button>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-black/30 p-1.5">
            <input
              type="text"
              aria-label="新作品书名"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') submitNew(); if (e.key === 'Escape') setNewOpen(false); }}
              placeholder="输入新书名"
              autoFocus
              className="rounded border border-[#d4af61]/40 bg-[#091512] px-2 py-1 text-xs text-[#f1e7d1] placeholder:text-[#8f8672]"
            />
            <button type="button" onClick={submitNew} className="cursor-pointer rounded bg-[#d4af61] px-2.5 py-1 text-xs font-bold text-[#102220]">创建并切换</button>
            <button type="button" onClick={() => setNewOpen(false)} className="cursor-pointer px-1.5 py-1 text-xs text-[#bfb399]">取消</button>
          </div>
        )}

        <button
          type="button"
          onClick={() => shelf.duplicateActiveBook()}
          title="把当前这本书的全部设定、账本与草稿复制为一个独立副本"
          className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-lg border border-[#d1aa5e]/30 px-2.5 py-1.5 text-xs text-[#f0d38d] hover:bg-[#d4af61]/10"
        >
          <Copy size={12} /> 复制当前作品
        </button>

        <button
          type="button"
          aria-label="导出整架备份"
          onClick={() => {
            const data = shelf.exportShelfData();
            downloadTextFile(serializeShelfBackup(data), `星谕书架全量备份-${new Date().toISOString().slice(0, 10)}.json`, 'application/json;charset=utf-8');
            setImportError('');
            setImportNotice(`已导出整架备份（包含全部 ${data.books.length} 本书）`);
          }}
          title="一次性备份书架里所有书籍的全部设定、账本与草稿"
          className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-lg border border-[#8fd3c8]/40 bg-[#8fd3c8]/10 px-2.5 py-1.5 text-xs font-semibold text-[#bfece2] hover:bg-[#8fd3c8]/20"
        >
          <Download size={12} /> 整架备份导出
        </button>
        <button
          type="button"
          aria-label="导入书架备份"
          onClick={() => { setImportError(''); setImportNotice(''); fileRef.current?.click(); }}
          title="支持整架备份 JSON 或单本书备份 JSON"
          className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-lg border border-[#8fd3c8]/30 px-2.5 py-1.5 text-xs text-[#bfece2] hover:bg-[#8fd3c8]/10"
        >
          <Upload size={12} /> 导入备份
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          aria-label="选择书架备份文件"
          className="hidden"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            setImportNotice('');
            try {
              const text = await file.text();
              const data = parseShelfBackupText(text);
              setImportError('');
              setPendingImport({ fileName: file.name, data });
            } catch (err) {
              setPendingImport(null);
              setImportError((err as Error).message);
            }
          }}
        />
      </div>

      {importNotice && !pendingImport && (
        <div className="rounded-lg border border-[#8fd3c8]/30 bg-[#8fd3c8]/[0.07] px-3 py-2 text-[11px] text-[#bfece2]" role="status">{importNotice}</div>
      )}
      {importError && (
        <div className="flex items-start justify-between gap-2 rounded-lg border border-[#e05c4d]/50 bg-[#3a1b17]/50 px-3 py-2 text-xs text-[#ffb4a8]" role="alert">
          <span className="flex items-start gap-1.5"><AlertTriangle size={14} className="mt-0.5 shrink-0" /> {importError}</span>
          <button type="button" onClick={() => setImportError('')} aria-label="关闭导入错误提示" className="cursor-pointer text-[#ffb4a8]"><X size={13} /></button>
        </div>
      )}

      {pendingImport && (
        <div className="space-y-2.5 rounded-xl border border-[#d4af61]/40 bg-[#1c251b] p-3 text-xs text-[#f1e7d1]" role="region" aria-label="导入预览与确认">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-[#f2d892]">
              已读取 {pendingImport.data.kind === 'shelf' ? `整架备份（共 ${pendingImport.data.books.length} 本书）` : '单本书备份（将导入为 1 本独立新书）'}
            </span>
            <span className="text-[11px] text-[#bfb399]">来源文件：{pendingImport.fileName}</span>
          </div>
          <ul className="max-h-28 space-y-1 overflow-y-auto rounded-lg bg-black/25 p-2 text-[11px] text-[#d8ccb2]">
            {pendingImport.data.books.map((b, i) => (
              <li key={`${b.id}-${i}`}>• 《{b.project.bookTitle.trim() || '未命名作品'}》{b.project.ironRules.trim() ? `（含 ${b.project.ironRules.split(/\r?\n/).filter(Boolean).length} 条铁律）` : ''}</li>
            ))}
          </ul>
          <p className="text-[11px] leading-relaxed text-[#bfb399]">
            推荐选「追加合并」：导入的书会分配新编号放进书架末尾，<strong className="text-[#bfece2]">不会覆盖你现有的任何一本书</strong>；「整架替换」则会清空现有书架后用备份内容恢复。
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const n = pendingImport.data.books.length;
                shelf.importShelfData(pendingImport.data.books, false, pendingImport.data.activeBookId);
                setPendingImport(null);
                setImportNotice(`合并导入完成：已追加 ${n} 本书（现有书籍均已保留，可在列表里直接重命名或删除）`);
              }}
              className="inline-flex min-h-10 cursor-pointer items-center gap-1 rounded-lg bg-[#d4af61] px-3 py-1.5 text-xs font-bold text-[#102220] hover:bg-[#e5c275]"
            >
              <Check size={12} /> 追加合并到当前书架（推荐）
            </button>
            <button
              type="button"
              onClick={() => {
                if (!confirmReplace) { setConfirmReplace(true); return; }
                const n = pendingImport.data.books.length;
                shelf.importShelfData(pendingImport.data.books, true, pendingImport.data.activeBookId);
                setPendingImport(null);
                setImportNotice(`整架恢复完成：书架已替换为备份中的 ${n} 本书`);
              }}
              className={`min-h-10 cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${confirmReplace ? 'border-[#e05c4d] bg-[#7a261c] text-white' : 'border-[#d96d5f]/50 bg-[#3a1b17]/50 text-[#ffb4a8]'}`}
            >
              {confirmReplace ? '确认覆盖现有全部书籍？（再点一次执行）' : '用备份整架替换'}
            </button>
            <button type="button" onClick={() => setPendingImport(null)} className="min-h-10 cursor-pointer rounded-lg px-2.5 py-1.5 text-xs text-[#bfb399] hover:text-white">取消</button>
          </div>
        </div>
      )}

      {/* Per-book list with rename / delete on every row */}
      <div className="max-h-60 space-y-1.5 overflow-y-auto rounded-lg border border-white/5 bg-black/20 p-2" role="list" aria-label="书架书籍列表">
        {shelf.books.map((b) => {
          const isActive = b.id === shelf.activeBookId;
          const isRenaming = renamingId === b.id;
          const isConfirmDel = confirmDelId === b.id;
          return (
            <div
              key={b.id}
              data-book-id={b.id}
              role="listitem"
              className={`flex flex-wrap items-center gap-2 rounded-lg border px-2.5 py-2 text-xs transition ${isActive ? 'border-[#8fd3c8]/40 bg-[#14312c]/80' : 'border-white/5 bg-[#0d1b19] hover:border-[#d1aa5e]/30'}`}
            >
              {isRenaming ? (
                <div className="flex flex-1 flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-[#c8a55d]">重命名：</span>
                  <input
                    type="text"
                    aria-label="重命名输入框"
                    value={renameVal}
                    onChange={(e) => setRenameVal(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') submitRename(); if (e.key === 'Escape') setRenamingId(null); }}
                    autoFocus
                    className="min-w-[140px] flex-1 rounded-md border border-[#d4af61]/45 bg-[#091512] px-2 py-1 text-xs text-[#f1e7d1]"
                  />
                  <button
                    type="button"
                    onClick={submitRename}
                    disabled={!renameVal.trim()}
                    className="cursor-pointer rounded-md bg-[#d4af61] px-2.5 py-1 text-xs font-bold text-[#102220] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    保存
                  </button>
                  <button type="button" onClick={() => setRenamingId(null)} className="cursor-pointer rounded-md px-2 py-1 text-xs text-[#bfb399] hover:text-white">取消</button>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => shelf.switchBook(b.id)}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                    title="点击打开这本书"
                  >
                    {isActive && <span className="shrink-0 rounded bg-[#8fd3c8]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#bfece2]">当前</span>}
                    <span className={`truncate font-semibold ${isActive ? 'text-[#f3e4bf]' : 'text-[#d8ccb2]'}`}>《{b.title}》</span>
                    <span className="hidden shrink-0 text-[10px] font-normal text-[#8f8672] sm:inline">更新于 {new Date(b.updatedAt).toLocaleDateString('zh-CN')}</span>
                  </button>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => startRename(b.id, b.title)}
                      aria-label={`重命名《${b.title}》`}
                      className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-md border border-[#d1aa5e]/25 px-2 py-1 text-[11px] text-[#f0d38d] hover:bg-[#d4af61]/15"
                    >
                      <Pencil size={11} /> 重命名
                    </button>
                    <button
                      type="button"
                      onClick={() => startConfirmDelete(b.id)}
                      disabled={shelf.books.length <= 1}
                      aria-label={`删除《${b.title}》`}
                      title={shelf.books.length <= 1 ? '书架至少保留一本书，不能删除最后一本' : '删除这本书（需再点一次确认）'}
                      className={`inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-[11px] transition disabled:cursor-not-allowed disabled:opacity-40 ${isConfirmDel ? 'border-[#e05c4d] bg-[#5a201a] font-bold text-white' : 'border-[#d1aa5e]/20 text-[#d98b80] hover:bg-[#5a201a]/30'}`}
                    >
                      <Trash2 size={11} /> {isConfirmDel ? '确认删除？' : '删除'}
                    </button>
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>

      <p className="text-[11px] leading-relaxed text-[#9cc9c0]">
        每本书的铁律、世界观、伏笔账本、抽牌档案与草稿批注独立保存。点书名直接切换；「重命名」对任意一本书就地改名（不用先切过去）；「删除」连点两次确认，删到最后一本时自动保护。
      </p>
    </div>
  );
};
