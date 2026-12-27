import React, { useMemo, useState } from 'react';
import { Search, X, BookOpen } from 'lucide-react';
import type { ArcanaType } from '@/types/tarot';
import { ALL_CARDS, ARCANA_FILTERS } from '@/data/cards';
import { TarotCard } from './TarotCard';
import { useArtMode } from './ArtMode';

interface Props {
  onOpenCard: (info: { cardId: number; reversed: boolean }) => void;
}

export const CardLibrary: React.FC<Props> = ({ onOpenCard }) => {
  const [filter, setFilter] = useState<'all' | ArcanaType>('all');
  const [query, setQuery] = useState('');
  const { mode, setMode } = useArtMode();

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ALL_CARDS.filter((c) => {
      if (filter !== 'all' && c.arcana !== filter) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.enName.toLowerCase().includes(q) ||
        c.roman.toLowerCase().includes(q) ||
        c.astro.toLowerCase().includes(q) ||
        c.up.keywords.some((k) => k.toLowerCase().includes(q)) ||
        c.rev.keywords.some((k) => k.toLowerCase().includes(q))
      );
    });
  }, [filter, query]);

  return (
    <section className="space-y-5">
      <div className="gold-frame rounded-2xl bg-[#122422] p-4 sm:p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-xl font-semibold text-[#f3e4bf]">
              <BookOpen size={19} className="text-[#d4af61]" /> 塔罗牌库 · 韦特体系 78 张
            </h2>
            <p className="mt-1 text-xs text-[#bfb399]">点击任意牌面进入详情，可在详情页切换正位 / 逆位查看牌意与建议。</p>
          </div>
          <div className="relative w-full md:w-80">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#b9a26d]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索牌名、关键词或星象…"
              aria-label="搜索塔罗牌"
              className="w-full rounded-xl border border-[#d1aa5e]/30 bg-[#0b1816] py-2.5 pl-9 pr-9 text-sm text-[#f1e7d1] placeholder:text-[#8f8672] focus:border-[#d4af61] focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="清空搜索"
                className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-[#bfb399] hover:bg-white/10"
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {ARCANA_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`cursor-pointer rounded-full border px-3.5 py-1.5 min-h-11 text-xs transition sm:min-h-0 sm:text-sm ${
                  filter === f.id
                    ? 'border-[#d4af61] bg-[#d4af61] font-semibold text-[#102220]'
                    : 'border-[#d1aa5e]/25 bg-[#0d1b19] text-[#d8ccb2] hover:border-[#d4af61]/60'
                }`}
              >
                {f.name}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5 text-xs text-[#bfb399]">
              <span>牌面</span>
              <div className="inline-flex rounded-full border border-[#d1aa5e]/30 bg-[#0d1b19] p-0.5">
                {([['illustration', '插画'], ['vector', '矢量']] as const).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setMode(value)}
                    aria-pressed={mode === value}
                    className={`cursor-pointer rounded-full px-2.5 py-1 transition ${mode === value ? 'bg-[#d4af61] font-semibold text-[#102220]' : 'text-[#d8ccb2] hover:text-white'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <span className="text-xs text-[#bfb399]">共 {results.length} 张</span>
          </div>
        </div>
      </div>

      {results.length === 0 ? (
        <div className="gold-frame rounded-2xl bg-[#122422] py-16 text-center text-sm text-[#bfb399]">
          没有找到匹配的牌面。试试搜索「月亮」「勇气」「权杖」或切换分类。
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-5 sm:gap-4 lg:grid-cols-8 xl:grid-cols-10">
          {results.map((card) => (
            <button
              key={card.id}
              type="button"
              onClick={() => onOpenCard({ cardId: card.id, reversed: false })}
              className="group flex cursor-pointer flex-col items-center rounded-xl p-1 transition hover:bg-[#d4af61]/10 focus-visible:bg-[#d4af61]/10"
              aria-label={`查看${card.name}牌义`}
            >
              <div className="w-full transition-transform duration-200 group-hover:-translate-y-1.5">
                <TarotCard card={card} faceUp size="xs" />
              </div>
              <span className="mt-2 text-xs text-[#d8ccb2] group-hover:text-[#f2d892]">{card.name}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
};
