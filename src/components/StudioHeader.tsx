import React, { useRef } from 'react';
import { ShieldCheck, BookOpenCheck, SlidersHorizontal, FilePenLine, Download, Upload, History, Globe, Layers, ListOrdered, Users } from 'lucide-react';
import { BookSwitcher } from './BookSwitcher';
import type { BookShelfBundle } from '@/lib/bookshelf';

export type StudioTab = 'locks' | 'world' | 'characters' | 'ledger' | 'draws' | 'style' | 'chapters' | 'draft';

interface Props {
  tab: StudioTab;
  onTabChange: (next: StudioTab) => void;
  bookShelf?: BookShelfBundle;
  versionsCount: number;
  onOpenVersions: () => void;
  onImportFile: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onExportBackup: () => void;
  onExportLedger: () => void;
}

const TABS: { id: StudioTab; label: string; icon: typeof ShieldCheck }[] = [
  { id: 'locks', label: '铁律与边界线', icon: ShieldCheck },
  { id: 'world', label: '世界观设定', icon: Globe },
  { id: 'characters', label: '角色档案', icon: Users },
  { id: 'ledger', label: '伏笔账本', icon: BookOpenCheck },
  { id: 'draws', label: '抽牌档案', icon: Layers },
  { id: 'style', label: '风格规则库', icon: SlidersHorizontal },
  { id: 'chapters', label: '章节列表', icon: ListOrdered },
  { id: 'draft', label: '初稿·模板BC与改稿', icon: FilePenLine },
];

/** 创作工作台顶栏与子页签导航（从 CreativeStudio 拆出的展示子组件，项18） */
export const StudioHeader: React.FC<Props> = ({
  tab,
  onTabChange,
  bookShelf,
  versionsCount,
  onOpenVersions,
  onImportFile,
  onExportBackup,
  onExportLedger,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);

  return (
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
          <input ref={fileRef} type="file" accept=".json,application/json" onChange={onImportFile} className="hidden" aria-label="导入项目 JSON 备份文件" />
          <button
            type="button"
            onClick={onOpenVersions}
            aria-label="打开本书历史版本快照"
            title="查看历史版本快照、对比差异或一键回滚（AI 改稿前也会自动存快照）"
            className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-[#8fd3c8]/35 px-3 py-2 text-xs text-[#bfece2] transition hover:border-[#8fd3c8] sm:min-h-0"
          >
            <History size={13} /> 历史版本
            {versionsCount > 0 && <span className="rounded-full bg-[#8fd3c8]/20 px-1.5 text-[10px] text-[#bfece2]">{versionsCount}</span>}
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
            onClick={onExportBackup}
            className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-[#d1aa5e]/35 px-3 py-2 text-xs text-[#d8ccb2] transition hover:border-[#d4af61] sm:min-h-0"
          >
            <Download size={13} /> 备份 JSON
          </button>
          <button
            type="button"
            onClick={onExportLedger}
            className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg bg-[#d4af61] px-3 py-2 text-xs font-bold text-[#102220] transition hover:bg-[#e5c275] sm:min-h-0"
          >
            <Download size={13} /> 导出外部账本 .md
          </button>
        </div>
      </div>

      {bookShelf && <BookSwitcher shelf={bookShelf} mode="bar" />}
      <div className="flex flex-wrap gap-2 border-t border-[#d1aa5e]/15 pt-4" role="tablist" aria-label="创作工作台子页">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onTabChange(t.id)}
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
  );
};
