import React, { useState } from 'react';
import { Users, Plus, Trash2, Copy, Sparkles, UserCheck, Search, ShieldAlert } from 'lucide-react';
import type { CharacterCard, CharacterRoleType, CreativeProject } from '@/types/creative';
import { CHARACTER_ROLE_OPTIONS, ROLE_STYLE } from '@/lib/characters';

export interface NewCharacterDraft {
  name?: string;
  roleType?: CharacterRoleType;
  desire?: string;
  wound?: string;
  flaw?: string;
}

interface Props {
  project: CreativeProject;
  onAdd: (draft?: NewCharacterDraft) => void;
  onUpdate: (id: string, patch: Partial<CharacterCard>) => void;
  onDelete: (id: string) => void;
  onDuplicate: (id: string) => void;
  onSetPov: (name: string) => void;
  onSeedFromPov: () => void;
}

const FIELD_SPECS: { key: keyof CharacterCard; label: string; placeholder: string }[] = [
  { key: 'desire', label: '表面欲望（他想要什么）', placeholder: '如：拿回升迁资格 / 赢下校内联赛主力位置' },
  { key: 'wound', label: '心结 / 内在缺失（他缺什么）', placeholder: '如：极度害怕被群体落下，把合群误当成安全感' },
  { key: 'flaw', label: '核心缺陷 / 防御错位（怎样把好事办坏）', placeholder: '如：一紧张就替别人做决定，结果越帮越乱' },
  { key: 'voice', label: '口癖与说话腔调（防台词串味）', placeholder: '如：句尾爱加「对吧」；紧张时反复转笔不吭声' },
  { key: 'relation', label: '与主角 / 视角人物的关系张力', placeholder: '如：同桌兼前好友，欠对方一句道歉没说出口' },
  { key: 'arc', label: '当前弧光阶段 / 变化刻度', placeholder: '如：第一卷前期——还在维护表面和气，尚未撕破脸' },
  { key: 'appearance', label: '外形与辨识度记忆点', placeholder: '如：总穿大一号的校服外套，左耳一颗黑色耳钉' },
];

export const CharacterRoster: React.FC<Props> = ({ project, onAdd, onUpdate, onDelete, onDuplicate, onSetPov, onSeedFromPov }) => {
  const [roleFilter, setRoleFilter] = useState<CharacterRoleType | 'all'>('all');
  const [keyword, setKeyword] = useState('');
  const [confirmDelId, setConfirmDelId] = useState<string | null>(null);

  const list = project.characters || [];
  const povName = project.povCharacter.trim();
  const hasPovCard = povName && list.some((c) => c.name.trim() === povName);

  const filtered = list.filter((c) => {
    if (roleFilter !== 'all' && c.roleType !== roleFilter) return false;
    const kw = keyword.trim().toLowerCase();
    if (!kw) return true;
    const hay = [c.name, c.desire, c.wound, c.flaw, c.relation, c.arc, c.appearance].join(' ').toLowerCase();
    return hay.includes(kw);
  });

  return (
    <section className="gold-frame space-y-4 rounded-2xl bg-[#122422] p-4 sm:p-6" data-character-roster="true">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h3 className="flex items-center gap-2 text-base font-bold text-[#f3e4bf] sm:text-lg">
            <Users size={18} className="text-[#d4af61]" /> 角色档案卡 · 共 {list.length} 人
          </h3>
          <p className="mt-1 max-w-3xl text-xs leading-relaxed text-[#bfb399]">
            把「表面欲望、心结、防御错位、口癖、秘密」拆成卡片后，会自动注入模板 A / B / C 与分卷核查提示词：AI 按卡写人、对台词口癖，「秘密与底牌」栏会额外附带<strong className="text-[#e8c77e]">防剧透约束</strong>（严禁未到期借旁白提前说破）。点「设为视角人物」可让初稿第三人称限知紧贴该角色。
          </p>
          <p className="mt-1.5 text-xs text-[#8fd3c8]">
            {CHARACTER_ROLE_OPTIONS.map((r) => `${r} ${list.filter((c) => c.roleType === r).length}`).join(' · ')}
            {povName ? ` · 当前视角人物：${povName}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {povName && !hasPovCard && (
            <button
              type="button"
              onClick={onSeedFromPov}
              title={`用已有的视角人物「${povName}」和「人设缺陷」一键生成一张主角卡`}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#8fd3c8]/40 px-3 py-2 text-xs text-[#bfece2] hover:border-[#8fd3c8]"
            >
              <Sparkles size={13} /> 把视角人物「{povName.slice(0, 8)}」建成主角卡
            </button>
          )}
          <button
            type="button"
            onClick={() => onAdd()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#d4af61] px-4 py-2 text-xs font-bold text-[#102220] hover:bg-[#e5c275]"
          >
            <Plus size={14} /> 新建角色卡{roleFilter !== 'all' ? `（${roleFilter}）` : ''}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 text-xs" aria-label="按角色定位筛选">
          <button type="button" onClick={() => setRoleFilter('all')} className={`cursor-pointer rounded-full px-3 py-1 ${roleFilter === 'all' ? 'bg-[#d4af61] font-semibold text-[#102220]' : 'bg-black/25 text-[#bfb399]'}`}>全部（{list.length}）</button>
          {CHARACTER_ROLE_OPTIONS.map((r) => (
            <button key={r} type="button" onClick={() => setRoleFilter(r)} className={`cursor-pointer rounded-full px-3 py-1 ${roleFilter === r ? 'bg-[#d4af61] font-semibold text-[#102220]' : 'bg-black/25 text-[#bfb399]'}`}>
              {r}（{list.filter((c) => c.roleType === r).length}）
            </button>
          ))}
        </div>
        <div className="relative min-w-[200px]">
          <Search size={13} className="pointer-events-none absolute left-2.5 top-2.5 text-[#8f8672]" />
          <input
            type="text"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            aria-label="搜索角色卡"
            placeholder="搜索姓名、欲望、心结、关系…"
            className="w-full rounded-lg border border-[#d1aa5e]/25 bg-[#0b1816] py-1.5 pl-7 pr-3 text-xs text-[#f1e7d1] placeholder:text-[#7d745f]"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#d1aa5e]/25 bg-black/15 py-12 text-center text-xs leading-relaxed text-[#8f8672]">
          {list.length === 0 ? (
            <div className="space-y-3">
              <p>还没有角色卡。可以直接点右上角「新建角色卡」，或让 AI 帮你批量生成群像：</p>
              <p className="text-[#bfb399]">在右侧 AI 对话里说：「根据开题骨架和《XXX》群像九宫格的牌面，用 upsert_character 工具建 5 张配角卡」</p>
            </div>
          ) : '没有符合当前筛选/搜索条件的角色卡。'}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {filtered.map((c) => {
            const style = ROLE_STYLE[c.roleType] || ROLE_STYLE.核心配角;
            const displayName = c.name.trim() || '未命名角色';
            const isPov = Boolean(c.name.trim()) && c.name.trim() === povName;
            return (
              <div
                key={c.id}
                data-character-card={c.name || c.id}
                className="space-y-3 rounded-xl border border-[#d1aa5e]/20 bg-[#0d1b19] p-4 transition hover:border-[#d1aa5e]/35"
                style={{ borderLeft: `4px solid ${style.bar}` }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <input
                      type="text"
                      aria-label={`${displayName}角色姓名`}
                      value={c.name}
                      onChange={(e) => onUpdate(c.id, { name: e.target.value })}
                      placeholder="角色姓名 / 代号"
                      className="min-w-0 flex-1 rounded-lg border border-[#d1aa5e]/20 bg-black/25 px-2.5 py-1.5 text-sm font-bold text-[#f3e4bf] placeholder:text-[#7d745f]"
                    />
                    <select
                      aria-label={`${displayName}角色定位`}
                      value={c.roleType}
                      onChange={(e) => onUpdate(c.id, { roleType: e.target.value as CharacterRoleType })}
                      className={`cursor-pointer rounded-lg border-0 px-2 py-1.5 text-xs font-semibold ${style.badge}`}
                    >
                      {CHARACTER_ROLE_OPTIONS.map((r) => <option key={r} value={r}>{r}</option>)}
                    </select>
                  </div>
                  <div className="flex items-center gap-1">
                    <button type="button" aria-label={`复制${displayName}角色卡`} title="复制这张卡作为群像模板" onClick={() => onDuplicate(c.id)} className="cursor-pointer rounded p-1.5 text-[#bfb399] hover:text-[#f3e4bf]">
                      <Copy size={13} />
                    </button>
                    {confirmDelId === c.id ? (
                      <span className="inline-flex items-center gap-1.5 rounded bg-[#9d3d30]/30 px-1.5 py-0.5 text-[11px] text-[#ffb4a8]">
                        <button type="button" onClick={() => { onDelete(c.id); setConfirmDelId(null); }} className="cursor-pointer font-bold">确认删</button>
                        <button type="button" onClick={() => setConfirmDelId(null)} className="cursor-pointer text-[#d8ccb2]">取消</button>
                      </span>
                    ) : (
                      <button type="button" aria-label={`删除${displayName}角色卡`} title="删除此角色卡（删前自动存版本快照）" onClick={() => setConfirmDelId(c.id)} className="cursor-pointer rounded p-1.5 text-[#bfb399] hover:text-[#ffb4a8]">
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {FIELD_SPECS.map((f) => (
                    <label key={f.key} className="block text-[11px] text-[#c8a55d]">
                      {f.label}
                      <textarea
                        rows={2}
                        aria-label={`${displayName}-${f.label}`}
                        value={String(c[f.key] || '')}
                        onChange={(e) => onUpdate(c.id, { [f.key]: e.target.value })}
                        placeholder={f.placeholder}
                        className="mt-1 w-full rounded-lg border border-[#d1aa5e]/20 bg-[#0b1816] px-2.5 py-1.5 text-xs leading-relaxed text-[#f1e7d1] placeholder:text-[#6f6755]"
                      />
                    </label>
                  ))}
                  <label className="block text-[11px] font-semibold text-[#e8c77e] sm:col-span-2">
                    <span className="inline-flex items-center gap-1"><ShieldAlert size={11} /> 秘密与底牌（自动加「未到期防剧透」约束）</span>
                    <textarea
                      rows={2}
                      aria-label={`${displayName}-秘密与底牌`}
                      value={c.secret}
                      onChange={(e) => onUpdate(c.id, { secret: e.target.value })}
                      placeholder="如：他其实早就知道推荐信被调包，但碍于约定不能亲口说出（填了会自动要求 AI 在解锁前不说破）"
                      className="mt-1 w-full rounded-lg border border-[#d4af61]/30 bg-[#d4af61]/[0.04] px-2.5 py-1.5 text-xs leading-relaxed text-[#f1e7d1] placeholder:text-[#8f7f5c]"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#d1aa5e]/10 pt-2.5 text-[11px] text-[#8f8672]">
                  <span>{c.secret.trim() ? '🔒 已启用秘密防剧透保护' : '未设秘密底牌'}</span>
                  {isPov ? (
                    <span className="inline-flex items-center gap-1 font-semibold text-[#8fd3c8]"><UserCheck size={13} /> 当前视角人物（限知视角紧贴此角色）</span>
                  ) : (
                    <button
                      type="button"
                      disabled={!c.name.trim()}
                      onClick={() => onSetPov(c.name.trim())}
                      className="cursor-pointer rounded-lg border border-[#8fd3c8]/35 px-2.5 py-1 text-xs text-[#bfece2] hover:bg-[#8fd3c8]/15 disabled:opacity-40"
                    >
                      设为视角人物（povCharacter）
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
