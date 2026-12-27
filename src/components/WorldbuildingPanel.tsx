import React, { useMemo } from 'react';
import { Globe, Copy, Download, Sparkles, Wand2, Check, School, Castle } from 'lucide-react';
import type { CreativeProject } from '@/types/creative';
import type { DrawnCard } from '@/types/tarot';
import { getSpread } from '@/data/spreads';
import { CARD_BY_ID } from '@/data/cards';
import { getArchetype } from '@/data/archetypes';
import { formatWorldbuildingCard } from '@/lib/creativePrompts';
import { getWorldDimensions, type WorldMode } from '@/lib/worldDimensions';
import { downloadTextFile } from '@/lib/exportSpread';

const WORLD_SPREAD = getSpread('worldbuilding');

interface Props {
  project: CreativeProject;
  onUpdateProject: (patch: Partial<CreativeProject>) => void;
  cards?: DrawnCard[];
  phase?: 'idle' | 'drawing';
  onDrawAt?: (positionId: string) => void;
  onFlip?: (positionId: string) => void;
  showNotice: (msg: string) => void;
}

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

export const WorldbuildingPanel: React.FC<Props> = ({
  project, onUpdateProject, cards = [], phase = 'idle', onDrawAt, onFlip, showNotice,
}) => {
  const mode: WorldMode = project.worldMode === 'realistic' ? 'realistic' : 'fantasy';
  const dims = useMemo(() => getWorldDimensions(mode), [mode]);
  const positions = WORLD_SPREAD.positions;
  const filledCount = useMemo(
    () => dims.filter((d) => (project.worldNotes[d.id] || '').trim()).length,
    [dims, project.worldNotes],
  );
  const hasMatchingCards = useMemo(
    () => positions.some((pos) => cards.some((c) => c.positionId === pos.id && c.revealed)),
    [positions, cards],
  );

  const looksRealistic = ['现实悬疑', '都市情感', '校园', '推理', '古言权谋'].some((t) => project.genreTags.includes(t));
  const showRealisticSuggest = looksRealistic && mode === 'fantasy';

  const setMode = (next: WorldMode) => {
    if (next === mode) return;
    onUpdateProject({ worldMode: next });
    showNotice(next === 'realistic'
      ? '已切换为「现实/类现实」模式：七维维度改为核心动力、权力结构、空间场景、日常文化、矛盾压力与价值禁忌（已写笔记保留）'
      : '已切换为「架空幻想」模式：七维恢复力量本源、权力制度等维度（已写笔记保留）');
  };

  const setNote = (posId: string, val: string) => {
    onUpdateProject({ worldNotes: { ...project.worldNotes, [posId]: val } });
  };

  const fillArchetype = (posId: string) => {
    const d = cards.find((c) => c.positionId === posId && c.revealed);
    if (!d) return;
    const card = CARD_BY_ID.get(d.cardId);
    const arch = getArchetype(card!, d.reversed);
    const prev = (project.worldNotes[posId] || '').trim();
    const piece = mode === 'realistic' ? `${arch.action}（请改写为现实处境/人物心理机制）` : `${arch.action}`;
    const next = prev.includes(arch.action) ? prev : (prev ? `${prev}\n${piece}` : piece);
    setNote(posId, next);
    showNotice(mode === 'realistic' ? '已填入原型张力，请把它改写为现实中的人物行动或制度处境（不要直译成超能力）' : '已把该位置的原型动作写入笔记，可直接改写成你的具体规则');
  };

  const autoFillBlanks = () => {
    const next = { ...project.worldNotes };
    let count = 0;
    for (const pos of positions) {
      if ((next[pos.id] || '').trim()) continue;
      const d = cards.find((c) => c.positionId === pos.id && c.revealed);
      if (!d) continue;
      const card = CARD_BY_ID.get(d.cardId)!;
      const arch = getArchetype(card, d.reversed);
      next[pos.id] = mode === 'realistic' ? `${arch.action}（原型参考，待改写为现实规则）` : arch.action;
      count++;
    }
    if (count === 0) {
      showNotice('没有可填充的空白格：请先抽牌并翻开六芒星对应位置，或手动撰写');
      return;
    }
    onUpdateProject({ worldNotes: next });
    showNotice(`已用当前抽牌原型填充 ${count} 个空白设定格（已填内容保持不变），可直接改写`);
  };

  const cardText = () => formatWorldbuildingCard(project);
  const overviewPlaceholder = mode === 'realistic'
    ? '例：一所把升学率当作唯一硬指标的重点中学，所有老师嘴上说「尊重个性」，但座位表、培优名额和排课永远围着年级前五十名转。'
    : '例：一个把「真话」当作硬通货流通的世界，穷人靠典当记忆换取过冬的煤，而主角偏偏能听出每一句真话里的回音。';

  const tabooPlaceholder = mode === 'realistic'
    ? '例：\n1. 晚自习迟到十分钟以上统一记名并通知家长\n2. 班主任办公室门永远虚掩，谈话内容第二天会传遍办公室\n3. 重点班与普通班分开在走廊两侧，周测排名单只贴重点班后墙'
    : '例：\n1. 使用「听谎」能力一次，就会随机失去一段自己的童年记忆\n2. 教会钟声敲响十二下后，全城禁止直呼他人真名\n3. 外币无法在黑市流通，只收盐票';

  const glossaryPlaceholder = mode === 'realistic'
    ? '例（真实自然的校名/班级/制度/地点，防 AI 起悬浮名）：\n明诚中学（主角所在的区重点高中）\n清北班（年级前四十组成的理科重点班）\n周测排名单（每周一贴在后黑板的 A3 纸）\n后楼梯拐角（学生私下交换手机与小纸条的地方）'
    : '例：\n灰港（主角所在的沿海旧城）\n盐票（硬通货）\n缄言司（查禁私语的官署）\n回音石（测谎器物）';

  return (
    <div className="space-y-4 rounded-2xl border border-[#8fd3c8]/30 bg-[#0f2320] p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-[#c6f0e7]">
            <Globe size={15} className="text-[#8fd3c8]" /> 世界观设定集（{mode === 'realistic' ? '现实/类现实七维' : '六芒星七维'} + 铁律 + 名词）
          </h3>
          <p className="mt-1 text-[11px] leading-relaxed text-[#a9cfc7]">
            支持校园、都市等<strong className="text-[#e8c77e]">现实/类现实</strong>与奇幻科幻等<strong className="text-[#e8c77e]">架空</strong>两种模式。写好的设定、铁律与名词会<strong className="text-[#e8c77e]">自动注入开题、分卷与分章提示词</strong>。
          </p>
        </div>
        <span className="rounded-full bg-black/25 px-2.5 py-1 text-[11px] text-[#8fd3c8]">已填 {filledCount}/7 维</span>
      </div>

      {/* 模式切换 */}
      <div className="space-y-2 rounded-xl border border-[#d4af61]/25 bg-black/20 p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#f0d38d]">世界观类型模式（决定七维标题与 AI 生成模板）</span>
          <div className="inline-flex rounded-lg border border-[#d1aa5e]/30 bg-[#091512] p-0.5" role="group" aria-label="世界观类型模式">
            <button
              type="button"
              aria-pressed={mode === 'realistic'}
              onClick={() => setMode('realistic')}
              className={`inline-flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-semibold transition ${mode === 'realistic' ? 'bg-[#8fd3c8] text-[#0b2420]' : 'text-[#bfb399] hover:text-white'}`}
            >
              <School size={12} /> 现实 / 类现实
            </button>
            <button
              type="button"
              aria-pressed={mode === 'fantasy'}
              onClick={() => setMode('fantasy')}
              className={`inline-flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-semibold transition ${mode === 'fantasy' ? 'bg-[#d4af61] text-[#102220]' : 'text-[#bfb399] hover:text-white'}`}
            >
              <Castle size={12} /> 架空 / 幻想
            </button>
          </div>
        </div>
        <p className="text-[11px] leading-relaxed text-[#bfb399]">
          {mode === 'realistic'
            ? '适用：青春校园、都市职场、家庭伦理、现实悬疑等。强调作息制度、空间限制、圈层文化与现实压力，不让 AI 写出魔法设定。'
            : '适用：奇幻史诗、仙侠、科幻、末世、西幻等。强调力量法则、稀缺资源代价、权力制度与信仰禁忌。'}
        </p>
      </div>

      {showRealisticSuggest && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#e6b84c]/45 bg-[#2c2210] px-3 py-2 text-[11px] text-[#f5d88b]" role="status">
          <span>检测到当前题材标签偏现实（含{project.genreTags.filter((t) => ['现实悬疑', '都市情感', '校园', '推理', '古言权谋'].includes(t)).map((t) => `「${t}」`).join('')}），切换为「现实/类现实」模式做设定会更顺手。</span>
          <button type="button" onClick={() => setMode('realistic')} className="cursor-pointer rounded bg-[#d4af61] px-2.5 py-1 font-bold text-[#102220] hover:bg-[#e5c275]">一键切到现实模式</button>
        </div>
      )}

      <label className="block text-xs font-semibold text-[#e8c77e]">世界总纲 · 一句话底色与核心质感
        <textarea
          rows={2}
          aria-label="世界观总纲"
          value={project.worldOverview}
          onChange={(e) => onUpdateProject({ worldOverview: e.target.value })}
          placeholder={overviewPlaceholder}
          className="mt-1.5 w-full rounded-lg border border-[#d1aa5e]/25 bg-[#091512] px-2.5 py-2 text-xs font-normal leading-relaxed text-[#f1e7d1] placeholder:text-[#8f8672]"
        />
      </label>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-black/20 px-3 py-2 text-[11px] text-[#bfb399]">
        <span>{hasMatchingCards ? '已关联桌面六芒星牌位：原型张力可参考填入笔记，再按所选模式改写成具体规则。' : '提示：牌桌切「世界观六芒星」抽牌可关联牌位原型；也可直接用下方 AI 生成并在下方彩色卡片一键填入。'}</span>
        {hasMatchingCards && (
          <button
            type="button"
            onClick={autoFillBlanks}
            className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-[#8fd3c8]/40 bg-[#8fd3c8]/10 px-2 py-1 text-[11px] font-semibold text-[#bfece2] hover:bg-[#8fd3c8]/20"
          >
            <Wand2 size={11} /> 用原型填满空白格
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {dims.map((dim) => {
          const pos = positions.find((p) => p.id === dim.id) || positions[0];
          const d = cards.find((c) => c.positionId === dim.id);
          const card = d ? CARD_BY_ID.get(d.cardId) : undefined;
          const arch = card && d?.revealed ? getArchetype(card, d.reversed) : null;
          return (
            <div
              key={dim.id}
              data-world-dim={dim.id}
              className={`space-y-2 rounded-xl border p-3 ${dim.id === 'coreWorld' ? 'border-[#d4af61]/50 bg-[#1c2b22]/60 sm:col-span-2' : 'border-[#d1aa5e]/20 bg-[#0b1816]'}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-bold" style={{ color: pos.accent || '#f2d892' }}>
                    <span className="inline-block h-1.5 w-1.5 rounded-full" style={{ background: pos.accent || '#d4af61' }} />
                    {dim.label}
                    {dim.id === 'coreWorld' && <span className="text-[10px] font-normal text-[#c8a55d]">（中心牌）</span>}
                  </div>
                  <p className="mt-0.5 text-[10px] leading-relaxed text-[#a99e84]">{dim.hint}</p>
                  {mode === 'realistic' && pos.name.replace(/^\d+\s*/, '') !== dim.shortLabel && (
                    <p className="mt-0.5 text-[10px] text-[#7f998f]">对应六芒星位置：{pos.name.replace(/^\d+\s*/, '')}</p>
                  )}
                </div>
                {d && !d.revealed && onFlip && (
                  <button type="button" onClick={() => onFlip(pos.id)} className="shrink-0 cursor-pointer rounded bg-[#d4af61]/20 px-2 py-1 text-[10px] text-[#f2d892] hover:bg-[#d4af61]/30">翻开</button>
                )}
                {!d && phase === 'drawing' && onDrawAt && (
                  <button type="button" onClick={() => onDrawAt(pos.id)} className="shrink-0 cursor-pointer rounded border border-[#d4af61]/40 px-2 py-1 text-[10px] text-[#f2d892] hover:bg-[#d4af61]/15">抽此位</button>
                )}
              </div>

              {card && d && d.revealed && arch && (
                <div className="rounded-lg bg-[#132925]/80 px-2.5 py-2 text-[11px] leading-relaxed">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="font-semibold text-[#f3e4bf]">
                      {card.name} <span className={d.reversed ? 'text-[#e58a7e]' : 'text-[#e8c77e]'}>（{d.reversed ? '逆位' : '正位'}）</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => fillArchetype(dim.id)}
                      className="inline-flex cursor-pointer items-center gap-0.5 rounded border border-[#8fd3c8]/35 px-1.5 py-0.5 text-[10px] text-[#bfece2] hover:bg-[#8fd3c8]/15"
                    >
                      <Check size={10} /> {mode === 'realistic' ? '填入原型张力' : '填入原型到笔记'}
                    </button>
                  </div>
                  <p className="mt-1 text-[#c8cfc4]">原型参考：{arch.action}</p>
                </div>
              )}

              <textarea
                rows={3}
                aria-label={`世界观设定-${dim.id}`}
                value={project.worldNotes[dim.id] || ''}
                onChange={(e) => setNote(dim.id, e.target.value)}
                placeholder={dim.placeholder}
                className="w-full rounded-lg border border-[#d1aa5e]/20 bg-[#091512] px-2.5 py-2 text-xs leading-relaxed text-[#f1e7d1] placeholder:text-[#8f8672]"
              />
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <label className="block text-xs font-semibold text-[#e8c77e]">世界铁律与禁忌（每行一条 · 严禁 AI 违背）
          <textarea
            rows={4}
            aria-label="世界铁律与禁忌"
            value={project.worldTaboos}
            onChange={(e) => onUpdateProject({ worldTaboos: e.target.value })}
            placeholder={tabooPlaceholder}
            className="mt-1.5 w-full rounded-lg border border-[#d1aa5e]/25 bg-[#091512] px-2.5 py-2 text-xs font-normal leading-relaxed text-[#f1e7d1] placeholder:text-[#8f8672]"
          />
        </label>
        <label className="block text-xs font-semibold text-[#e8c77e]">{mode === 'realistic' ? '场景与制度名词表（校名/班级/制度/地点，防悬浮重名）' : '专有名词与术语表（防 AI 乱起名）'}
          <textarea
            rows={4}
            aria-label="世界专有名词表"
            value={project.worldGlossary}
            onChange={(e) => onUpdateProject({ worldGlossary: e.target.value })}
            placeholder={glossaryPlaceholder}
            className="mt-1.5 w-full rounded-lg border border-[#d1aa5e]/25 bg-[#091512] px-2.5 py-2 text-xs font-normal leading-relaxed text-[#f1e7d1] placeholder:text-[#8f8672]"
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/5 pt-3 text-[11px] text-[#9c927c]">
        <span className="flex items-center gap-1"><Sparkles size={11} className="text-[#d4af61]" /> 导出的是干净的「人定稿设定卡」，不含 AI 说明或自检清单。也可直接让右侧 AI 对话助手替你填入。</span>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={async () => { await copyText(cardText()); showNotice('世界观设定卡已复制'); }}
            className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-lg border border-[#d1aa5e]/35 px-2.5 py-1.5 text-xs text-[#f0d38d] hover:bg-[#d4af61]/15"
          >
            <Copy size={11} /> 复制设定卡
          </button>
          <button
            type="button"
            onClick={() => { downloadTextFile(cardText(), `世界观设定卡-${project.bookTitle || '未命名'}.md`, 'text/markdown;charset=utf-8'); showNotice('世界观设定卡已下载'); }}
            className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-lg bg-[#d4af61]/20 px-2.5 py-1.5 text-xs text-[#f2d892] hover:bg-[#d4af61]/30"
          >
            <Download size={11} /> 设定卡 .md
          </button>
        </div>
      </div>
    </div>
  );
};
