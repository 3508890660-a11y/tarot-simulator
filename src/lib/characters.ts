import type { CharacterCard, CharacterRoleType, CreativeProject } from '@/types/creative';
import { makeId } from './random';

export const CHARACTER_ROLE_OPTIONS: CharacterRoleType[] = ['主角', '核心配角', '反派', '对手', '群像配角'];

export const ROLE_STYLE: Record<CharacterRoleType, { bar: string; badge: string; color: string }> = {
  主角: { bar: '#d4af61', badge: 'bg-[#d4af61]/20 text-[#f2d892]', color: 'gold' },
  核心配角: { bar: '#8fd3c8', badge: 'bg-[#8fd3c8]/20 text-[#bfece2]', color: 'teal' },
  反派: { bar: '#e06c5b', badge: 'bg-[#e06c5b]/20 text-[#ffb4a8]', color: 'rose' },
  对手: { bar: '#b89ef0', badge: 'bg-[#b89ef0]/20 text-[#dcd0fa]', color: 'violet' },
  群像配角: { bar: '#8fb8e8', badge: 'bg-[#8fb8e8]/20 text-[#c9e0fa]', color: 'sky' },
};

export function normalizeRoleType(raw: unknown): CharacterRoleType {
  if (typeof raw !== 'string') return '核心配角';
  const s = raw.trim();
  if ((CHARACTER_ROLE_OPTIONS as string[]).includes(s)) return s as CharacterRoleType;
  if (/主角|protagonist/i.test(s) && !/反|配/.test(s)) return '主角';
  if (/反派|villain|antagonist/i.test(s)) return '反派';
  if (/对手|宿敌|rival/i.test(s)) return '对手';
  if (/群像|路人|群体/.test(s)) return '群像配角';
  return '核心配角';
}

const TEXT_KEYS = ['name', 'appearance', 'desire', 'wound', 'flaw', 'voice', 'secret', 'relation', 'arc'] as const;

export function createCharacterCard(partial: Partial<CharacterCard> = {}): CharacterCard {
  const now = new Date().toISOString();
  const out: CharacterCard = {
    id: partial.id && partial.id.trim() ? partial.id : makeId(),
    name: '',
    roleType: '核心配角',
    appearance: '',
    desire: '',
    wound: '',
    flaw: '',
    voice: '',
    secret: '',
    relation: '',
    arc: '',
    updatedAt: now,
  };
  for (const k of TEXT_KEYS) {
    if (partial[k] !== undefined) out[k] = String(partial[k]).trim();
  }
  if (partial.roleType !== undefined) out.roleType = normalizeRoleType(partial.roleType);
  return out;
}

export function sanitizeCharacterCard(raw: unknown): CharacterCard | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const name = typeof o.name === 'string' ? o.name.trim() : '';
  const hasAnyContent = name || ['desire', 'wound', 'flaw', 'voice', 'secret', 'relation'].some((k) => typeof o[k] === 'string' && (o[k] as string).trim());
  if (!hasAnyContent) return null;
  return createCharacterCard({
    ...(o as Partial<CharacterCard>),
    id: typeof o.id === 'string' ? o.id : makeId(),
    name: name || '未命名角色',
    roleType: normalizeRoleType(o.roleType),
    updatedAt: typeof o.updatedAt === 'string' ? o.updatedAt : new Date().toISOString(),
  });
}

/** 新建并追加一张角色卡；若传了同名且非空的 name 且已存在同名卡，则更新已有卡而不重复建 */
export function addCharacter(project: CreativeProject, partial: Partial<CharacterCard> = {}): CreativeProject {
  const card = createCharacterCard(partial);
  const list = project.characters || [];
  if (card.name.trim()) {
    const idx = list.findIndex((c) => c.name.trim() === card.name.trim());
    if (idx >= 0) return updateCharacter(project, list[idx].id, card);
  }
  return { ...project, characters: [...list, card] };
}

export function updateCharacter(project: CreativeProject, id: string, patch: Partial<CharacterCard>): CreativeProject {
  const list = project.characters || [];
  const cleanPatch: Partial<CharacterCard> = {};
  for (const k of TEXT_KEYS) {
    if (patch[k] !== undefined) (cleanPatch as Record<string, unknown>)[k] = k === 'name' ? String(patch[k]) : String(patch[k]);
  }
  if (patch.roleType !== undefined) cleanPatch.roleType = normalizeRoleType(patch.roleType);
  const next = list.map((c) => (c.id === id ? { ...c, ...cleanPatch, updatedAt: new Date().toISOString() } : c));
  return { ...project, characters: next };
}

export function deleteCharacter(project: CreativeProject, id: string): CreativeProject {
  return { ...project, characters: (project.characters || []).filter((c) => c.id !== id) };
}

export function duplicateCharacter(project: CreativeProject, id: string): CreativeProject {
  const src = (project.characters || []).find((c) => c.id === id);
  if (!src) return project;
  const copy = createCharacterCard({ ...src, id: makeId(), name: `${src.name}（副本）` });
  return { ...project, characters: [...(project.characters || []), copy] };
}

/** 批量按姓名合并或新建角色卡（供 AI 工具一次创建群像多张卡） */
export function upsertCharactersBatch(project: CreativeProject, incoming: Partial<CharacterCard>[]): { project: CreativeProject; created: string[]; updated: string[] } {
  let next = project;
  const created: string[] = [];
  const updated: string[] = [];
  for (const item of incoming) {
    const name = (item.name || '').trim();
    if (!name && !(item.desire || item.flaw || item.wound || '').trim()) continue;
    const list = next.characters || [];
    const existById = item.id ? list.find((c) => c.id === item.id) : undefined;
    const existByName = name ? list.find((c) => c.name.trim() === name) : undefined;
    const target = existById || existByName;
    if (target) {
      // merge 语义：只覆盖本次显式传入的非 undefined 字段
      next = updateCharacter(next, target.id, item);
      updated.push(name || target.name);
    } else {
      next = addCharacter(next, item);
      created.push(name || next.characters[next.characters.length - 1].name);
    }
  }
  return { project: next, created, updated };
}

const PROMPT_FIELD_LABELS: [keyof CharacterCard, string][] = [
  ['desire', '表面欲望'],
  ['wound', '心结缺失'],
  ['flaw', '核心缺陷/防御错位'],
  ['voice', '口癖腔调'],
  ['appearance', '外形记忆点'],
  ['relation', '与主角关系张力'],
  ['arc', '当前弧光刻度'],
];

/** 生成注入模板 A / B / C 的紧凑角色档案块：含秘密防剧透约束与总字数预算保护 */
export function buildCharactersPromptBlock(project: CreativeProject, maxTotalChars = 4800): string {
  const list = (project.characters || []).filter((c) => c.name.trim() || c.desire.trim() || c.wound.trim() || c.flaw.trim());
  if (!list.length) return '';
  const blocks: string[] = [];
  let used = 0;
  for (const c of list) {
    const title = `### ${c.name.trim() || '未命名角色'}（${c.roleType}）${c.name.trim() && c.name.trim() === project.povCharacter.trim() ? '【当前视角人物】' : ''}`;
    const lines: string[] = [title];
    for (const [k, label] of PROMPT_FIELD_LABELS) {
      const v = (c[k] as string || '').trim();
      if (v) lines.push(`- ${label}：${v.slice(0, 220)}`);
    }
    if (c.secret.trim()) {
      lines.push(`- 秘密与底牌（仅供把握人物动机，严禁在其信息锁/边界线解锁前由旁白、他人台词或直白暗示提前说破）：${c.secret.trim().slice(0, 260)}`);
    }
    const text = lines.join('\n');
    if (used + text.length + 2 > maxTotalChars) {
      blocks.push('（其余角色卡因提示词篇幅上限未展开，可在工作台「角色档案」查看或分批生成）');
      break;
    }
    blocks.push(text);
    used += text.length + 2;
  }
  return blocks.join('\n\n');
}

/** 供侧栏摘要或目录使用的超短角色概览 */
export function buildCharactersBrief(project: CreativeProject): string {
  const list = (project.characters || []).filter((c) => c.name.trim());
  if (!list.length) return '';
  return list.slice(0, 20).map((c) => `${c.name}（${c.roleType}${c.arc ? `，${c.arc.slice(0, 20)}` : ''}）`).join('、') + (list.length > 20 ? ` 等 ${list.length} 人` : '');
}
