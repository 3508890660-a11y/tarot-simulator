import React, { useState } from 'react';
import type { ChatThread } from '@/types/creative';

interface Props {
  threads: ChatThread[];
  activeThread: { id: string; title: string };
  currentMessageCount: number;
  running: boolean;
  onSwitch: (threadId: string) => void;
  onCreate: () => void;
  onRename: (nextTitle: string) => void;
  onDelete: () => void;
}

/**
 * 同书多聊天线程工具条（从 ChatSidebar 拆出的自包含子组件，项18）：
 * 内部自管重命名输入态与删除二次确认态；生成回复期间禁用切换/新建/重命名/删除防串台。
 */
export const ChatThreadsBar: React.FC<Props> = ({
  threads,
  activeThread,
  currentMessageCount,
  running,
  onSwitch,
  onCreate,
  onRename,
  onDelete,
}) => {
  const [renaming, setRenaming] = useState(false);
  const [renameInput, setRenameInput] = useState('');
  const [confirmDel, setConfirmDel] = useState(false);
  const threadBusyTitle = running ? 'AI 正在回复中，点「停止」后可切换/新建线程，避免回复串到新线程' : undefined;

  const commitRename = () => {
    const v = renameInput.trim();
    if (v) onRename(v);
    setRenaming(false);
  };

  return (
    <div className="space-y-1.5 rounded-xl border border-[#d1aa5e]/20 bg-black/20 px-2.5 py-2 text-[11px]" data-chat-threads-bar="true">
      <div className="flex flex-wrap items-center gap-1.5">
        <select
          aria-label="切换当前聊天线程"
          value={activeThread.id}
          disabled={running}
          title={threadBusyTitle || '按主题分开聊天，各线程上下文互不污染（如：开题脑洞 / 分卷细纲 / 改稿讨论）'}
          onChange={(e) => {
            setRenaming(false);
            setConfirmDel(false);
            onSwitch(e.target.value);
          }}
          className="min-w-0 flex-1 cursor-pointer rounded-lg border border-[#d1aa5e]/30 bg-[#091512] px-2 py-1 text-[11px] text-[#f3e4bf] disabled:opacity-50"
        >
          {threads.map((t) => {
            const cnt = t.id === activeThread.id ? currentMessageCount : t.messages.length;
            return <option key={t.id} value={t.id}>{t.title}（{cnt} 条）</option>;
          })}
          {!threads.some((t) => t.id === activeThread.id) && <option value={activeThread.id}>{activeThread.title}（{currentMessageCount} 条）</option>}
        </select>
        <button
          type="button"
          disabled={running}
          title={threadBusyTitle || '新建一个独立上下文的新对话线程'}
          onClick={() => { setRenaming(false); setConfirmDel(false); onCreate(); }}
          className="cursor-pointer rounded-lg bg-[#d4af61] px-2 py-1 font-semibold text-[#102220] hover:bg-[#e5c275] disabled:opacity-40"
        >+ 新对话</button>
        {renaming ? (
          <button type="button" onClick={commitRename} className="cursor-pointer rounded-lg border border-[#8fd3c8]/40 px-2 py-1 text-[#bfece2]">确定</button>
        ) : (
          <button
            type="button"
            disabled={running}
            aria-label="重命名当前聊天线程"
            onClick={() => { setRenameInput(activeThread.title); setRenaming(true); setConfirmDel(false); }}
            className="cursor-pointer rounded-lg border border-[#d1aa5e]/30 px-2 py-1 text-[#f0d38d] hover:border-[#d4af61] disabled:opacity-40"
          >重命名</button>
        )}
        {threads.length > 1 && (
          <button
            type="button"
            disabled={running}
            onClick={() => {
              if (running || threads.length <= 1) return;
              if (!confirmDel) { setConfirmDel(true); return; }
              setConfirmDel(false);
              setRenaming(false);
              onDelete();
            }}
            title="删除当前聊天线程（至少保留 1 个线程）"
            className={`cursor-pointer rounded-lg px-2 py-1 disabled:opacity-40 ${confirmDel ? 'bg-[#9d3d30] font-semibold text-white' : 'border border-[#d1aa5e]/25 text-[#d8ccb2] hover:text-[#ffb4a8]'}`}
          >{confirmDel ? '确认删线程' : '删除'}</button>
        )}
      </div>
      {renaming && (
        <input
          type="text"
          aria-label="聊天线程名称输入框"
          value={renameInput}
          onChange={(e) => setRenameInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') commitRename(); if (e.key === 'Escape') setRenaming(false); }}
          onBlur={commitRename}
          placeholder="给这个线程起个主题名，如：开题脑洞 / 第 2 卷细纲"
          className="w-full rounded-lg border border-[#d4af61]/40 bg-[#091512] px-2 py-1 text-[11px] text-[#f3e4bf] focus:outline-none"
        />
      )}
    </div>
  );
};
