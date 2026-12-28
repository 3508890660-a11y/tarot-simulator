import React, { useMemo, useState } from 'react';
import { Search, BookOpen } from 'lucide-react';
import { ALL_CARDS, CARD_BY_ID } from '@/data/cards';
import type { ArcanaType, TarotCardData } from '@/types/tarot';
import { TarotCard } from '@/components/TarotCard';
import { BottomSheet, cardCls, inputCls } from './ui';

const ARCANA_FILTERS: { id: ArcanaType | 'all'; label: string }[] = [
  { id: 'all', label: '全部 78' },
  { id: 'major', label: '大阿卡纳 22' },
  { id: 'wands', label: '权杖 14' },
  { id: 'cups', label: '圣杯 14' },
  { id: 'swords', label: '宝剑 14' },
  { id: 'pentacles', label: '星币 14' },
];

export const MobileLibraryTab: React.FC<{ onOpenCard?: (info: { cardId: number; reversed: boolean; positionName?: string }) => void }> = () => {
  const [kw, setKw] = useState('');
  const [arcana, setArcana] = useState<ArcanaType | 'all'>('all');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [showRev, setShowRev] = useState(false);

  const list = useMemo(() => {
    const q = kw.trim().toLowerCase();
    return ALL_CARDS.filter((c) => {
      if (arcana !== 'all' && c.arcana !== arcana) return false;
      if (!q) return true;
      return c.name.toLowerCase().includes(q) || c.enName.toLowerCase().includes(q) || c.up.keywords.join(' ').includes(q) || c.rev.keywords.join(' ').includes(q);
    });
  }, [kw, arcana]);

  const card: TarotCardData | undefined = selectedId !== null ? CARD_BY_ID.get(selectedId) : undefined;
  const info = card ? (showRev ? card.rev : card.up) : undefined;

  return (
    <div className="space-y-3.5 pb-4" data-mobile-tab-view="library">
      <div className={cardCls}>
        <h2 className="flex items-center gap-2 text-base font-bold text-[#f3e4bf]"><BookOpen size={17} className="text-[#d4af61]" /> 78 张韦特塔罗牌库</h2>
        <div className="relative mt-3">
          <Search size={15} className="pointer-events-none absolute left-3 top-3.5 text-[#8f8672]" />
          <input type="search" aria-label="手机搜索塔罗牌" value={kw} onChange={(e) => setKw(e.target.value)} placeholder="搜牌名、英文名或正逆位关键词…" className={`${inputCls} pl-9`} />
        </div>
        <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
          {ARCANA_FILTERS.map((f) => (
            <button key={f.id} type="button" onClick={() => setArcana(f.id)} aria-pressed={arcana === f.id} className={`min-h-9 shrink-0 cursor-pointer rounded-full px-3 text-xs font-medium transition ${arcana === f.id ? 'bg-[#d4af61] text-[#102220]' : 'bg-white/5 text-[#d8ccb2]'}`}>{f.label}</button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3 rounded-2xl border border-[#d1aa5e]/20 bg-[#0c1b19] p-3 sm:grid-cols-4">
        {list.map((c) => (
          <div key={c.id} className="flex flex-col items-center">
            <TarotCard card={c} faceUp size="sm" onClick={() => { setSelectedId(c.id); setShowRev(false); }} ariaLabel={`查看${c.name}`} />
            <span className="mt-1 truncate text-center text-[11px] text-[#d8ccb2]">{c.name}</span>
          </div>
        ))}
        {list.length === 0 && <div className="col-span-3 py-10 text-center text-xs text-[#bfb399]">没有匹配「{kw}」的塔罗牌</div>}
      </div>

      <BottomSheet open={Boolean(card && info)} title={card ? `${card.name} · ${card.enName}` : '牌义详情'} onClose={() => setSelectedId(null)}>
        {card && info && (
          <div className="space-y-4">
            <div className="mx-auto w-40"><TarotCard card={card} reversed={showRev} faceUp size="lg" /></div>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setShowRev(false)} className={`min-h-10 rounded-xl text-sm font-semibold ${!showRev ? 'bg-[#d4af61] text-[#102220]' : 'bg-white/5 text-[#d8ccb2]'}`}>正位</button>
              <button type="button" onClick={() => setShowRev(true)} className={`min-h-10 rounded-xl text-sm font-semibold ${showRev ? 'bg-[#d4af61] text-[#102220]' : 'bg-white/5 text-[#d8ccb2]'}`}>逆位</button>
            </div>
            <div className="rounded-xl border border-[#d1aa5e]/20 bg-[#091815] p-3 text-xs text-[#bfb399]">
              {card.arcanaLabel} ｜ 元素：{card.element} ｜ 星象：{card.astro}
            </div>
            <div className="rounded-xl bg-[#091815] p-3.5">
              <div className="text-xs font-semibold text-[#f0d38d]">关键词</div>
              <p className="mt-1 text-sm text-[#f5e4b8]">{info.keywords.join(' · ')}</p>
              <div className="mt-3 text-xs font-semibold text-[#8fd3c8]">牌意</div>
              <p className="mt-1 text-sm leading-relaxed text-[#e9dfc8]">{info.text}</p>
              <div className="mt-3 text-xs font-semibold text-[#f0d38d]">建议</div>
              <p className="mt-1 text-xs leading-relaxed text-[#d8ccb2]">{info.advice}</p>
            </div>
          </div>
        )}
      </BottomSheet>
    </div>
  );
};
