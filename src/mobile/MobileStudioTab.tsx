import React, { useState } from 'react';
import { FolderOpen, Copy, Download, Plus, Users, Check, Trash2 } from 'lucide-react';
import type { CreativeProject } from '@/types/creative';
import { getSpread } from '@/data/spreads';
import { buildPromptA, buildPromptB, buildPromptC } from '@/lib/creativePrompts';
import { formatProjectLedgerMarkdown } from '@/lib/creativeStorage';
import { addChapter, switchChapter } from '@/lib/chapters';
import { CHARACTER_ROLE_OPTIONS, addCharacter, updateCharacter, deleteCharacter } from '@/lib/characters';
import { CARD_BY_ID } from '@/data/cards';
import type { MobileData } from './shared';
import { BottomSheet, btnMint, btnPrimary, btnSecondary, cardCls, inputCls, labelCls } from './ui';
import { downloadTextFile as downloadTextMobile } from '@/lib/exportSpread';

type SubTab = 'skeleton' | 'rules' | 'world' | 'characters' | 'chapters' | 'draws';

const SUB_TABS: { id: SubTab; label: string }[] = [
  { id: 'skeleton', label: '定稿骨架' },
  { id: 'rules', label: '铁律边界' },
  { id: 'world', label: '世界观' },
  { id: 'characters', label: '角色卡' },
  { id: 'chapters', label: '章节初稿' },
  { id: 'draws', label: '抽牌档案' },
];

const WORLD_DIMS: { id: string; label: string }[] = [
  { id: 'origin', label: '力量本源' },
  { id: 'power', label: '权力制度' },
  { id: 'geography', label: '地理资源' },
  { id: 'daily', label: '日常民俗' },
  { id: 'crack', label: '冲突裂缝' },
  { id: 'faith', label: '信仰代价' },
  { id: 'coreWorld', label: '核心张力' },
];

async function copyTextSafe(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      return true;
    } catch { return false; }
  }
}

export const MobileStudioTab: React.FC<{
  data: MobileData;
  notice: (msg: string) => void;
  onOpenAiChat: () => void;
}> = ({ data, notice, onOpenAiChat }) => {
  const { project, updateProject, shelf, activeBook } = data;
  const [sub, setSub] = useState<SubTab>('skeleton');
  const [bookSheetOpen, setBookSheetOpen] = useState(false);
  const [newBookTitle, setNewBookTitle] = useState('');
  const [renameVal, setRenameVal] = useState('');
  const [confirmDelBook, setConfirmDelBook] = useState(false);

  const setField = (key: keyof CreativeProject, value: string) => updateProject((prev) => ({ ...prev, [key]: value }));

  const copyPrompt = async (kind: 'A' | 'B' | 'C') => {
    const sp = project.lastDraw?.spreadId ? getSpread(project.lastDraw.spreadId) : undefined;
    const text = kind === 'A'
      ? buildPromptA(project, sp || getSpread('premise'), project.lastDraw?.cards || [])
      : kind === 'B'
        ? buildPromptB(project, sp)
        : buildPromptC(project);
    const ok = await copyTextSafe(text);
    notice(ok ? `模板 ${kind} 提示词已复制，可贴到手机 AI App 使用` : '复制失败，请尝试长按文本手动复制');
  };

  const curChapterId = project.activeChapterId || project.chapters[0]?.id || '';

  return (
    <div className="space-y-3.5 pb-4" data-mobile-tab-view="studio">
      {/* 书籍切换卡 */}
      <div className={cardCls}>
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="text-xs text-[#bfb399]">当前创作书籍（共 {shelf.books.length} 本）</div>
            <div className="mt-0.5 truncate text-base font-bold text-[#f5e4b8]">《{project.bookTitle || '未命名作品'}》</div>
          </div>
          <button type="button" aria-label="手机管理书架与切换书籍" onClick={() => { setRenameVal(project.bookTitle || ''); setConfirmDelBook(false); setBookSheetOpen(true); }} className={btnSecondary}>
            <FolderOpen size={14} className="mr-1 inline" /> 书架
          </button>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2">
          <button type="button" onClick={() => { updateProject((p) => ({ ...p, creativeStage: 'premise' })); }} className={`min-h-10 rounded-xl text-xs font-semibold ${project.creativeStage === 'premise' ? 'bg-[#d4af61] text-[#102220]' : 'bg-white/5 text-[#d8ccb2]'}`}>开题立项</button>
          <button type="button" onClick={() => updateProject((p) => ({ ...p, creativeStage: 'volume' }))} className={`min-h-10 rounded-xl text-xs font-semibold ${project.creativeStage === 'volume' ? 'bg-[#d4af61] text-[#102220]' : 'bg-white/5 text-[#d8ccb2]'}`}>分卷规划</button>
          <button type="button" onClick={() => updateProject((p) => ({ ...p, creativeStage: 'chapter' }))} className={`min-h-10 rounded-xl text-xs font-semibold ${project.creativeStage === 'chapter' ? 'bg-[#d4af61] text-[#102220]' : 'bg-white/5 text-[#d8ccb2]'}`}>分章创作</button>
        </div>
        <div className="mt-3 flex flex-wrap gap-2 border-t border-white/5 pt-3">
          <button type="button" onClick={() => copyPrompt('A')} className={btnSecondary}><Copy size={12} className="mr-1 inline" />复制模板 A</button>
          <button type="button" onClick={() => copyPrompt('B')} className={btnSecondary}><Copy size={12} className="mr-1 inline" />复制模板 B</button>
          <button type="button" onClick={() => copyPrompt('C')} className={btnSecondary}><Copy size={12} className="mr-1 inline" />复制模板 C</button>
          <button type="button" onClick={onOpenAiChat} className={btnMint}><Users size={12} className="mr-1 inline" />AI 对话</button>
        </div>
      </div>

      {/* 子模块横滑页签 */}
      <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="手机工作台子模块">
        {SUB_TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={sub === t.id} onClick={() => setSub(t.id)} className={`min-h-10 shrink-0 cursor-pointer rounded-xl px-3.5 text-xs font-semibold transition ${sub === t.id ? 'bg-[#d4af61] text-[#102220]' : 'border border-white/10 bg-[#0f2421] text-[#d8ccb2]'}`}>{t.label}</button>
        ))}
      </div>

      {sub === 'skeleton' && (
        <div className={`${cardCls} space-y-3`}>
          <label className="block"><span className={labelCls}>书名</span><input type="text" aria-label="手机书名" value={project.bookTitle} onChange={(e) => setField('bookTitle', e.target.value)} className={inputCls} /></label>
          <label className="block"><span className={labelCls}>开题骨架 / 核心定稿摘要</span><textarea aria-label="手机立项骨架" rows={5} value={project.premiseSummary} onChange={(e) => setField('premiseSummary', e.target.value)} className={`${inputCls} text-sm`} placeholder="拍板后的核心钩子、题材与情绪基调…" /></label>
          <label className="block"><span className={labelCls}>本卷核心走法（分卷定稿）</span><textarea aria-label="手机本卷走法" rows={4} value={project.volumeOutline} onChange={(e) => setField('volumeOutline', e.target.value)} className={`${inputCls} text-sm`} placeholder="本卷主线动作、卷末变化…" /></label>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block"><span className={labelCls}>视角角色</span><input type="text" aria-label="手机视角角色" value={project.povCharacter} onChange={(e) => setField('povCharacter', e.target.value)} className={inputCls} /></label>
            <label className="block"><span className={labelCls}>主角心结 / 缺陷原型</span><input type="text" aria-label="手机主角缺陷" value={project.personaFlaw} onChange={(e) => setField('personaFlaw', e.target.value)} className={inputCls} /></label>
          </div>
          <p className="text-[11px] text-[#9c927c]">全部输入即时自动保存到本机存储，并纳入全量备份与局域网互通。</p>
        </div>
      )}

      {sub === 'rules' && (
        <div className={`${cardCls} space-y-3`}>
          <label className="block"><span className={labelCls}>大纲铁律（正文绝不能违背，每行一条）</span><textarea aria-label="手机大纲铁律" rows={6} value={project.ironRules} onChange={(e) => setField('ironRules', e.target.value)} className={`${inputCls} text-sm`} /></label>
          <label className="block"><span className={labelCls}>边界线（哪些真相/名字/刻度压到哪一卷才能解锁）</span><textarea aria-label="手机边界线" rows={5} value={project.spoilerLines} onChange={(e) => setField('spoilerLines', e.target.value)} className={`${inputCls} text-sm`} /></label>
          <label className="block"><span className={labelCls}>想避开的俗套</span><input type="text" aria-label="手机避开套路" value={project.avoidTropes} onChange={(e) => setField('avoidTropes', e.target.value)} className={inputCls} /></label>
          <button type="button" onClick={() => { data.createSnapshot('手机手动保存版本快照'); notice('已保存当前书内容版本快照'); }} className={btnSecondary}>手动存一个历史版本快照</button>
        </div>
      )}

      {sub === 'world' && (
        <div className={`${cardCls} space-y-3`}>
          <div className="flex items-center justify-between text-xs text-[#d8ccb2]">
            <span>世界观类型</span>
            <div className="flex gap-2">
              <button type="button" aria-label="现实或类现实世界" onClick={() => updateProject((p) => ({ ...p, worldMode: 'realistic' }))} className={`min-h-9 rounded-lg px-3 text-xs ${project.worldMode === 'realistic' ? 'bg-[#d4af61] font-bold text-[#102220]' : 'bg-white/5'}`}>现实 / 校园都市</button>
              <button type="button" aria-label="架空幻想世界" onClick={() => updateProject((p) => ({ ...p, worldMode: 'fantasy' }))} className={`min-h-9 rounded-lg px-3 text-xs ${project.worldMode === 'fantasy' ? 'bg-[#d4af61] font-bold text-[#102220]' : 'bg-white/5'}`}>架空幻想</button>
            </div>
          </div>
          <label className="block"><span className={labelCls}>世界底色 / 总纲</span><textarea aria-label="手机世界观总纲" rows={3} value={project.worldOverview} onChange={(e) => setField('worldOverview', e.target.value)} className={`${inputCls} text-sm`} /></label>
          <label className="block"><span className={labelCls}>世界运行铁律 / 现实约束（每行一条）</span><textarea aria-label="手机世界铁律" rows={4} value={project.worldTaboos} onChange={(e) => setField('worldTaboos', e.target.value)} className={`${inputCls} text-sm`} /></label>
          <label className="block"><span className={labelCls}>专有名词与术语表</span><textarea aria-label="手机世界术语表" rows={3} value={project.worldGlossary} onChange={(e) => setField('worldGlossary', e.target.value)} className={`${inputCls} text-sm`} /></label>
          <div className="space-y-2 border-t border-white/5 pt-2">
            <div className="text-xs font-semibold text-[#f0d38d]">七维设定笔记</div>
            {WORLD_DIMS.map((d) => (
              <label key={d.id} className="block">
                <span className={labelCls}>{d.label}</span>
                <textarea aria-label={`手机七维-${d.label}`} rows={2} value={project.worldNotes?.[d.id] || ''} onChange={(e) => updateProject((prev) => ({ ...prev, worldNotes: { ...(prev.worldNotes || {}), [d.id]: e.target.value } }))} className={`${inputCls} text-xs`} />
              </label>
            ))}
          </div>
        </div>
      )}

      {sub === 'characters' && (
        <div className="space-y-3">
          <div className={`${cardCls} flex items-center justify-between`}>
            <span className="text-sm font-semibold text-[#f3e4bf]">角色档案卡（{project.characters.length} 张）</span>
            <button type="button" aria-label="手机新增角色卡" onClick={() => { data.createSnapshot('手机新建角色前快照'); updateProject((prev) => addCharacter(prev, { name: `角色${prev.characters.length + 1}`, roleType: '核心配角' })); notice('已新建角色卡'); }} className={btnPrimary}><Plus size={14} className="mr-1 inline" />新建</button>
          </div>
          {project.characters.map((c) => (
            <div key={c.id} className={`${cardCls} space-y-2.5`} data-mobile-character-card={c.id}>
              <div className="flex items-center gap-2">
                <input type="text" aria-label={`角色名称-${c.id}`} value={c.name} onChange={(e) => updateProject((prev) => updateCharacter(prev, c.id, { name: e.target.value }))} className={`${inputCls} flex-1 !py-2 font-semibold`} placeholder="角色姓名" />
                <select aria-label={`角色定位-${c.id}`} value={c.roleType} onChange={(e) => updateProject((prev) => updateCharacter(prev, c.id, { roleType: e.target.value as typeof c.roleType }))} className="rounded-xl border border-white/15 bg-[#091815] px-2 py-2 text-xs text-[#f0d38d]">
                  {CHARACTER_ROLE_OPTIONS.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
                <button type="button" aria-label={`删除角色-${c.name}`} onClick={() => { data.createSnapshot('手机删除角色前自动快照'); updateProject((prev) => deleteCharacter(prev, c.id)); notice('已删除角色（已存快照）'); }} className="p-2 text-[#f0a39a]"><Trash2 size={16} /></button>
              </div>
              <input type="text" aria-label={`角色欲望-${c.id}`} value={c.desire} onChange={(e) => updateProject((prev) => updateCharacter(prev, c.id, { desire: e.target.value }))} className={`${inputCls} !py-2 text-xs`} placeholder="表面欲望：想要什么？" />
              <input type="text" aria-label={`角色缺陷-${c.id}`} value={c.flaw} onChange={(e) => updateProject((prev) => updateCharacter(prev, c.id, { flaw: e.target.value }))} className={`${inputCls} !py-2 text-xs`} placeholder="核心缺陷：如何把好事办坏？" />
              <input type="text" aria-label={`角色秘密-${c.id}`} value={c.secret} onChange={(e) => updateProject((prev) => updateCharacter(prev, c.id, { secret: e.target.value }))} className={`${inputCls} !py-2 text-xs`} placeholder="秘密底牌（提示词自动带防剧透约束）" />
            </div>
          ))}
          {project.characters.length === 0 && <div className={`${cardCls} text-center text-xs text-[#bfb399]`}>还没有角色卡，点上方「新建」创建第一张。</div>}
        </div>
      )}

      {sub === 'chapters' && (
        <div className={`${cardCls} space-y-3`}>
          <div className="flex items-center justify-between gap-2">
            <select aria-label="手机切换章节" value={curChapterId} onChange={(e) => updateProject((prev) => switchChapter(prev, e.target.value))} className="min-h-11 flex-1 rounded-xl border border-[#d1aa5e]/25 bg-[#091815] px-3 text-sm text-[#f3e4bf]">
              {project.chapters.map((ch, i) => <option key={ch.id} value={ch.id}>第 {ch.num || i + 1} 章{ch.title ? ` · ${ch.title}` : ''}（{ch.status}）</option>)}
              {project.chapters.length === 0 && <option value="">默认章节</option>}
            </select>
            <button type="button" aria-label="手机新建下一章" onClick={() => { updateProject((prev) => addChapter(prev)); notice('已新建并切换到下一章'); }} className={btnSecondary}>+ 新建章</button>
          </div>
          <label className="block"><span className={labelCls}>本章任务（核心动作与结果）</span><input type="text" aria-label="手机本章任务" value={project.chapterTask} onChange={(e) => setField('chapterTask', e.target.value)} className={inputCls} /></label>
          <label className="block"><span className={labelCls}>本章修改稿（自动同步到章节列表）</span><textarea aria-label="手机本章修改稿" rows={12} value={project.draftEdited} onChange={(e) => setField('draftEdited', e.target.value)} className={`${inputCls} font-mono text-[13px] leading-relaxed`} placeholder="在此直接续写或改稿…" /></label>
          <div className="flex items-center justify-between text-[11px] text-[#9cc9c0]"><span>字数统计：{project.draftEdited.length} 字</span><span className="inline-flex items-center gap-1"><Check size={12} /> 自动保存</span></div>
        </div>
      )}

      {sub === 'draws' && (
        <div className="space-y-3">
          <div className={`${cardCls} flex items-center justify-between text-xs text-[#bfb399]`}>
            <span>当前书抽牌档案（{project.drawArchive.length} 局）</span>
            <button type="button" onClick={() => { downloadTextMobile(formatProjectLedgerMarkdown(project), `《${project.bookTitle || '作品'}》外部账本.md`); notice('外部账本已导出'); }} className="text-[#8fd3c8] underline"><Download size={12} className="mr-1 inline" />导出账本</button>
          </div>
          {project.drawArchive.map((item) => (
            <div key={item.id} className={`${cardCls} space-y-2 text-xs`}>
              <div className="flex items-center justify-between text-[#e8c77e]"><span className="font-semibold">{item.label || getSpread(item.spreadId).name}</span><span className="text-[10px] text-[#bfb399]">{item.createdAt.slice(0, 10)}</span></div>
              <p className="leading-relaxed text-[#d8ccb2]">{item.cards.map((d) => `${CARD_BY_ID.get(d.cardId)?.name || d.cardId}(${d.reversed ? '逆' : '正'})`).join('、')}</p>
              {item.aiReading && <details><summary className="cursor-pointer text-[#8fd3c8]">展开当时的 AI 解析</summary><p className="mt-1 whitespace-pre-wrap rounded-lg bg-[#091815] p-2 text-[#e9dfc8]">{item.aiReading}</p></details>}
              <input type="text" aria-label={`拍板备注-${item.id}`} value={item.note || ''} placeholder="拍板备注（这一局用了哪张牌、定了什么）" onChange={(e) => {
                const val = e.target.value;
                updateProject((prev) => ({ ...prev, drawArchive: prev.drawArchive.map((x) => x.id === item.id ? { ...x, note: val } : x) }));
              }} className={`${inputCls} !py-2 !text-xs`} />
            </div>
          ))}
          {project.drawArchive.length === 0 && <div className={`${cardCls} text-center text-xs text-[#bfb399]`}>暂无抽牌档案。去「占卜」切到「小说创作抽牌」抽一局即自动归档到这里。</div>}
        </div>
      )}

      {/* 书架管理底部 Sheet */}
      <BottomSheet open={bookSheetOpen} title="多书书架管理（多本并行不串稿）" onClose={() => setBookSheetOpen(false)}>
        <div className="space-y-4">
          <div className="space-y-2">
            {shelf.books.map((b) => (
              <div key={b.id} className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-xs ${b.id === activeBook.id ? 'border-[#d4af61] bg-[#d4af61]/10 text-[#f5e4b8]' : 'border-white/10 bg-[#0c1b19] text-[#d8ccb2]'}`}>
                <button type="button" onClick={() => { data.switchBook(b.id); setBookSheetOpen(false); notice(`已切换到《${b.project.bookTitle || '未命名作品'}》`); }} className="flex-1 text-left">
                  <div className="font-semibold">{b.project.bookTitle || '未命名作品'}</div>
                  <div className="mt-0.5 text-[10px] text-[#9c927c]">更新于 {b.updatedAt.slice(0, 16).replace('T', ' ')}</div>
                </button>
                {b.id === activeBook.id && <span className="text-[10px] text-[#f0d38d]">当前</span>}
              </div>
            ))}
          </div>
          <div className="rounded-xl border border-white/10 p-3">
            <div className={labelCls}>新建一本书</div>
            <div className="flex gap-2">
              <input type="text" aria-label="手机新书名输入" value={newBookTitle} onChange={(e) => setNewBookTitle(e.target.value)} placeholder="新书名（可后改）" className={inputCls} />
              <button type="button" aria-label="手机确认新建书籍" onClick={() => { data.createBook(newBookTitle.trim() || undefined); setNewBookTitle(''); setBookSheetOpen(false); notice('已新建并切换到新书'); }} className={btnPrimary}>新建</button>
            </div>
          </div>
          <div className="rounded-xl border border-white/10 p-3">
            <div className={labelCls}>重命名当前书《{project.bookTitle || '未命名作品'}》</div>
            <div className="flex gap-2">
              <input type="text" aria-label="手机重命名书籍输入" value={renameVal} onChange={(e) => setRenameVal(e.target.value)} className={inputCls} />
              <button type="button" aria-label="手机确认重命名书籍" onClick={() => { data.renameBook(activeBook.id, renameVal); setBookSheetOpen(false); notice('书名已更新'); }} className={btnSecondary}>确定</button>
            </div>
          </div>
          {shelf.books.length > 1 && (
            <button type="button" aria-label="手机删除当前书籍" onClick={() => {
              if (!confirmDelBook) { setConfirmDelBook(true); return; }
              data.deleteBook(activeBook.id);
              setConfirmDelBook(false);
              setBookSheetOpen(false);
              notice('已删除该书（记录与备份不受影响的可另导出备份）');
            }} className="w-full rounded-xl border border-[#d96d5f]/45 py-2.5 text-xs text-[#ffb4a8]">
              {confirmDelBook ? '再次点击确认删除当前这本书' : '删除当前这本书'}
            </button>
          )}
        </div>
      </BottomSheet>
    </div>
  );
};
