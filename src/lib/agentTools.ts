/**
 * AI 对话工作台工具（harness 式操作能力）：
 * - 模型在回复中用 ```tool {"name":"...", "args":{...}} ``` 或 <tool_call>{...}</tool_call> 发出工具调用；
 * - 本模块纯函数负责解析与执行对 CreativeProject 的修改，并产出 workspaceCmds 交给 App 做页面/页签/牌阵切换；
 * - 执行日志反馈给模型进行下一轮循环（最多由调用方限制轮数），用户界面同步显示工具执行卡片与撤销快照。
 */
import type { CreativeProject, CreativeStage, ClueStatus, LockKind } from '../types/creative';
import { resolveWorldDimKey } from './worldDimensions';
import { getAllSpreads } from '../data/spreads';
import { isReadToolName, executeReadTool, READ_TOOLS_PROMPT, type ReadToolContext } from './agentReadTools';
import { addChapter, switchChapter, updateChapterMeta } from './chapters';
import { upsertCharactersBatch, deleteCharacter } from './characters';
import type { ChapterStatus } from '@/types/creative';

export interface ToolCallSpec {
  name: string;
  args: Record<string, unknown>;
}

export interface ToolRunLog {
  name: string;
  summary: string;
  ok: boolean;
  result: string;
  kind?: 'read' | 'write'; // 只读查询还是写入/界面操作（用于 UI 徽标与模型反馈说明）
}

export interface AgentWorkspaceCommand {
  kind: 'navigate';
  tab?: 'table' | 'studio' | 'library' | 'history';
  studioTab?: string; // locks / world / ledger / draws / style / draft
  spreadId?: string;
  mode?: 'fortune' | 'creation';
  stage?: CreativeStage;
}

type AnyRec = Record<string, unknown>;

const localId = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

/** 从模型输出中解析工具调用并剥离工具代码块，保留自然语言正文 */
export function parseToolCalls(text: string): { cleanText: string; calls: ToolCallSpec[] } {
  if (!text) return { cleanText: '', calls: [] };
  const calls: ToolCallSpec[] = [];
  const consumed: [number, number][] = [];

  const handleJson = (raw: string) => {
    const t = raw.trim();
    let parsed: unknown = null;
    try { parsed = JSON.parse(t); } catch {
      const a = t.indexOf('{');
      const b = t.lastIndexOf('}');
      if (a >= 0 && b > a) { try { parsed = JSON.parse(t.slice(a, b + 1)); } catch { /* ignore */ } }
      if (a >= 0 && b <= a) {
        try { const arr = JSON.parse(t); if (Array.isArray(arr)) parsed = arr; } catch { /* ignore */ }
      }
    }
    const list = Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const o = item as AnyRec;
      const name = typeof o.name === 'string' ? o.name : (typeof o.tool === 'string' ? o.tool : '');
      if (!name) continue;
      let args: AnyRec = {};
      const rawArgs = o.args ?? o.arguments ?? o.parameters ?? {};
      if (typeof rawArgs === 'string') {
        try { const p = JSON.parse(rawArgs); if (p && typeof p === 'object') args = p as AnyRec; } catch { args = { value: rawArgs }; }
      } else if (rawArgs && typeof rawArgs === 'object') {
        args = rawArgs as AnyRec;
      }
      if (calls.length < 8) calls.push({ name: name.trim(), args });
    }
  };

  const fenceRe = /```(?:tool|json|tools)?[ \t]*\r?\n([\s\S]*?)```/gi;
  let m: RegExpExecArray | null;
  while ((m = fenceRe.exec(text))) {
    handleJson(m[1]);
    consumed.push([m.index, m.index + m[0].length]);
  }
  const tagRe = /<tool_call>\s*([\s\S]*?)<\/tool_call>/gi;
  while ((m = tagRe.exec(text))) {
    handleJson(m[1]);
    consumed.push([m.index, m.index + m[0].length]);
  }

  if (consumed.length === 0) return { cleanText: text.trim(), calls };
  consumed.sort((a, b) => a[0] - b[0]);
  let out = '';
  let last = 0;
  for (const [s, e] of consumed) { out += text.slice(last, s); last = e; }
  out += text.slice(last);
  return { cleanText: out.replace(/\n{3,}/g, '\n\n').trim(), calls };
}

/** 流式生成中隐藏尚未闭合的工具代码块，避免界面上闪过 JSON */
export function stripIncompleteToolText(text: string): string {
  let cut = -1;
  for (const marker of ['```tool', '<tool_call>']) {
    const idx = text.lastIndexOf(marker);
    if (idx < 0) continue;
    const close = marker === '```tool' ? text.indexOf('```', idx + marker.length) : text.indexOf('</tool_call>', idx + marker.length);
    if (close < 0) cut = Math.max(cut, idx);
  }
  return (cut >= 0 ? text.slice(0, cut) : text).trimEnd();
}

/** 合并到列表字段时按行去重 */
function appendLines(existing: string, incoming: string): string {
  const lines = incoming.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const old = existing.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const set = new Set(old);
  for (const l of lines) if (!set.has(l)) { set.add(l); old.push(l); }
  return old.join('\n');
}

const FIELD_ALIASES: Record<string, keyof CreativeProject> = {
  bookTitle: 'bookTitle', 书名: 'bookTitle', 作品名: 'bookTitle', 标题: 'bookTitle',
  seedIdea: 'seedIdea', 点子种子: 'seedIdea', 点子: 'seedIdea',
  premiseFocus: 'premiseFocus', 开题聚焦: 'premiseFocus',
  premiseExtraPrompt: 'premiseExtraPrompt', 补充要求: 'premiseExtraPrompt',
  premiseNotes: 'premiseNotes', 准备笔记: 'premiseNotes', 开题准备笔记: 'premiseNotes',
  premiseSummary: 'premiseSummary', 立项骨架: 'premiseSummary', 开题骨架: 'premiseSummary', 全书立项骨架: 'premiseSummary',
  volumeGoal: 'volumeGoal', 本卷目标: 'volumeGoal', 本卷目标任务: 'volumeGoal',
  volumeOutline: 'volumeOutline', 本卷走法: 'volumeOutline', 分卷细纲: 'volumeOutline',
  volumeUnit: 'volumeUnit', 卷次: 'volumeUnit', 第几卷: 'volumeUnit',
  povCharacter: 'povCharacter', 视角角色: 'povCharacter',
  personaFlaw: 'personaFlaw', 人设缺陷: 'personaFlaw', 核心缺陷: 'personaFlaw', 人设缺陷与口癖: 'personaFlaw',
  ironRules: 'ironRules', 铁律: 'ironRules', 大纲铁律: 'ironRules',
  spoilerLines: 'spoilerLines', 边界线: 'spoilerLines', boardline: 'spoilerLines', 信息边界: 'spoilerLines',
  avoidTropes: 'avoidTropes', 想避开的套路: 'avoidTropes', 避坑套路: 'avoidTropes', 套路规避: 'avoidTropes',
  draftInitial: 'draftInitial', 初稿: 'draftInitial', 初稿快照: 'draftInitial',
  draftEdited: 'draftEdited', 修改稿: 'draftEdited', 人的修改稿: 'draftEdited',
  draftAiReport: 'draftAiReport', 改稿报告: 'draftAiReport', AI改稿报告: 'draftAiReport',
  lastAiOutput: 'lastAiOutput', 上次AI输出: 'lastAiOutput', 最近直连输出: 'lastAiOutput',
  worldOverview: 'worldOverview', 世界总纲: 'worldOverview', 世界观总纲: 'worldOverview',
  worldTaboos: 'worldTaboos', 世界铁律: 'worldTaboos', 世界铁律与禁忌: 'worldTaboos', 世界禁忌: 'worldTaboos',
  worldGlossary: 'worldGlossary', 术语表: 'worldGlossary', 名词表: 'worldGlossary', 专有名词: 'worldGlossary', 专有名词与术语表: 'worldGlossary',
  referenceNotes: 'referenceNotes', 参考作品笔记: 'referenceNotes', 参考笔记: 'referenceNotes',
  chapterNum: 'chapterNum', 章号: 'chapterNum',
  chapterTask: 'chapterTask', 本章任务: 'chapterTask',
  knownInfo: 'knownInfo', 已知信息: 'knownInfo',
  unknownInfo: 'unknownInfo', 未知信息: 'unknownInfo',
  prevChapterEnd: 'prevChapterEnd', 上一章结尾: 'prevChapterEnd',
  bannedWords: 'bannedWords', 禁用词: 'bannedWords',
  worldMode: 'worldMode', 世界观模式: 'worldMode',
};

const FIELD_LABELS: Record<string, string> = {
  bookTitle: '书名', seedIdea: '点子种子', premiseFocus: '开题聚焦', premiseExtraPrompt: '本轮补充要求',
  premiseNotes: '开题准备笔记', premiseSummary: '全书立项骨架（定稿）', volumeGoal: '本卷目标任务',
  volumeOutline: '本卷走法（定稿）', volumeUnit: '卷次', povCharacter: '视角角色', personaFlaw: '人设缺陷与口癖',
  ironRules: '大纲铁律', spoilerLines: '边界线', worldOverview: '世界总纲', worldTaboos: '世界铁律与禁忌',
  worldGlossary: '专有名词与术语表', referenceNotes: '参考作品笔记', chapterNum: '章号', chapterTask: '本章任务',
  knownInfo: '本章已知信息', unknownInfo: '本章未知信息', prevChapterEnd: '上一章结尾', bannedWords: '个人禁用词',
  worldMode: '世界观模式', avoidTropes: '想避开的套路', draftInitial: '初稿快照', draftEdited: '修改稿',
  draftAiReport: 'AI 改稿报告', lastAiOutput: '最近直连 AI 输出',
};

const LIST_FIELDS = new Set(['ironRules', 'spoilerLines', 'worldTaboos']);
const NON_APPEND_FIELDS = new Set(['worldMode', 'premiseFocus', 'chapterNum']);
const STUDIO_TAB_MAP: Record<string, string> = {
  locks: 'locks', 铁律与边界线: 'locks', 铁律: 'locks', 边界线: 'locks',
  world: 'world', 世界观: 'world', 世界观设定: 'world', 世界设定: 'world',
  ledger: 'ledger', 伏笔账本: 'ledger', 伏笔: 'ledger',
  draws: 'draws', 抽牌档案: 'draws', 档案: 'draws',
  style: 'style', 风格规则库: 'style', 风格规则: 'style', 文风规则: 'style',
  draft: 'draft', 改稿: 'draft', 初稿: 'draft', 初稿改稿: 'draft', 初稿与改稿: 'draft',
  chapters: 'chapters', 章节: 'chapters', 章节列表: 'chapters', 章节表: 'chapters',
  characters: 'characters', 角色: 'characters', 角色卡: 'characters', 角色档案: 'characters', 人物: 'characters', 人物卡: 'characters', 群像: 'characters',
};
const PAGE_TAB_MAP: Record<string, AgentWorkspaceCommand['tab']> = {
  table: 'table', 牌桌: 'table', 占卜牌桌: 'table', 塔罗牌桌: 'table',
  studio: 'studio', 创作工作台: 'studio', 工作台: 'studio',
  library: 'library', 塔罗牌库: 'library', 牌库: 'library',
  history: 'history', 占卜记录: 'history', 历史记录: 'history',
};

/** 执行一批工具调用，返回纯函数式的新项目对象、执行日志与需交给 App 的导航命令 */
export function executeProjectTools(
  project: CreativeProject,
  calls: ToolCallSpec[],
  ctx?: ReadToolContext,
): { nextProject: CreativeProject; logs: ToolRunLog[]; workspaceCmds: AgentWorkspaceCommand[] } {
  let next: CreativeProject = {
    ...project,
    worldNotes: { ...(project.worldNotes || {}) },
    infoLocks: [...(project.infoLocks || [])],
    clueTracks: [...(project.clueTracks || [])],
    draftNotes: [...(project.draftNotes || [])],
    rules: [...(project.rules || [])],
  };
  const logs: ToolRunLog[] = [];
  const workspaceCmds: AgentWorkspaceCommand[] = [];

  for (const call of calls) {
    if (isReadToolName(call.name)) {
      logs.push(executeReadTool(call, next, ctx || {}));
      continue;
    }
    const name = call.name;
    const a = call.args || {};
    try {
      if (name === 'update_fields') {
        const fields = (a.fields && typeof a.fields === 'object' ? a.fields : a) as AnyRec;
        const mode = String(a.mode || 'set') === 'append' ? 'append' : 'set';
        const changed: string[] = [];
        const ignored: string[] = [];
        for (const [rawK, rawV] of Object.entries(fields)) {
          if (rawK === 'mode' || rawK === 'fields') continue;
          const field = FIELD_ALIASES[rawK] || (FIELD_LABELS[rawK] ? (rawK as keyof CreativeProject) : undefined);
          if (!field) { ignored.push(rawK); continue; }
          let val = String(rawV ?? '').trim();
          if (field === 'worldMode') {
            const m = val.toLowerCase();
            val = m === 'realistic' || val.includes('现实') ? 'realistic' : 'fantasy';
          }
          if (field === 'premiseFocus' && !['prep', 'hooks', 'world', 'curve', 'full'].includes(val)) continue;
          const prevVal = String(next[field] || '');
          const useAppend = !NON_APPEND_FIELDS.has(field) && (mode === 'append' || (LIST_FIELDS.has(field) && mode !== 'set'));
          const finalVal = useAppend && prevVal.trim() ? (LIST_FIELDS.has(field) ? appendLines(prevVal, val) : `${prevVal}\n\n${val}`) : val;
          (next as unknown as AnyRec)[field] = finalVal;
          changed.push(FIELD_LABELS[field] || String(field));
        }
        logs.push({
          name, ok: changed.length > 0,
          summary: changed.length ? `更新 ${changed.length} 个字段` : '无有效字段更新',
          result: changed.length ? `已写入字段：${changed.join('、')}${ignored.length ? `；未识别字段忽略：${ignored.join('、')}` : ''}` : `没有可写入的合法字段（可填写如 ironRules、worldOverview、seedIdea 等；忽略项：${ignored.join('、')}）`,
        });
      } else if (name === 'set_world_notes') {
        const notes = (a.notes && typeof a.notes === 'object' ? a.notes : a) as AnyRec;
        const mode = String(a.mode || 'set') === 'append' ? 'append' : 'set';
        const filled: string[] = [];
        const missed: string[] = [];
        for (const [dimName, val] of Object.entries(notes)) {
          if (dimName === 'mode' || dimName === 'notes') continue;
          const id = resolveWorldDimKey(dimName);
          if (!id) { missed.push(dimName); continue; }
          const content = String(val ?? '').trim();
          if (!content) continue;
          const prev = (next.worldNotes[id] || '').trim();
          next.worldNotes[id] = mode === 'append' && prev ? `${prev}\n${content}` : content;
          filled.push(`${id}(${dimName})`);
        }
        logs.push({
          name, ok: filled.length > 0,
          summary: filled.length ? `填入 ${filled.length} 维设定` : '未匹配到维度',
          result: filled.length ? `已更新世界观七维笔记：${filled.join('、')}${missed.length ? `；未识别维度：${missed.join('、')}` : ''}（已自动进入后续提示词）` : `未匹配到七维键名（可传 origin/power/geography/daily/crack/faith/coreWorld 或中文维度名，如 力量本源 / 核心动力）`,
        });
      } else if (name === 'add_info_lock') {
        const content = String(a.content || a.text || '').trim();
        if (!content) { logs.push({ name, ok: false, summary: '缺少 content', result: '知情锁内容为空，未添加' }); continue; }
        const kinds: LockKind[] = ['名字锁', '道具/线索锁', '心理刻度锁', '词语禁令'];
        const kind = (kinds.includes(a.kind as LockKind) ? a.kind : '名字锁') as LockKind;
        next.infoLocks = [...next.infoLocks, { id: localId(), kind, content, unlockAt: String(a.unlockAt || '') }];
        logs.push({ name, ok: true, summary: `新增${kind}`, result: `已添加知情锁【${kind}】「${content}」（解锁条件：${a.unlockAt || '未定'}）` });
      } else if (name === 'add_clue_track') {
        const summary = String(a.summary || a.text || '').trim();
        if (!summary) { logs.push({ name, ok: false, summary: '缺少 summary', result: '伏笔摘要为空，未添加' }); continue; }
        const nums = next.clueTracks.map((t) => Number(String(t.code).replace(/\D/g, '')) || 0);
        const code = String(a.code || `F${String(Math.max(0, ...nums) + 1).padStart(2, '0')}`);
        const statuses: ClueStatus[] = ['未回收', '半收', '已收', '允许永久留白'];
        const status = (statuses.includes(a.status as ClueStatus) ? a.status : '未回收') as ClueStatus;
        next.clueTracks = [...next.clueTracks, {
          id: localId(), code, summary, status,
          plantedAt: String(a.plantedAt || ''), trueMeaning: String(a.trueMeaning || ''), plannedPayoff: String(a.plannedPayoff || ''),
        }];
        logs.push({ name, ok: true, summary: `添加伏笔 ${code}`, result: `已添加伏笔追踪 ${code}「${summary}」（状态：${status}）` });
      } else if (name === 'add_draft_note') {
        const comment = String(a.comment || a.content || '').trim();
        if (!comment) { logs.push({ name, ok: false, summary: '缺少 comment', result: '批注内容为空，未添加' }); continue; }
        next.draftNotes = [...next.draftNotes, {
          id: localId(), quote: String(a.quote || ''), comment, tag: String(a.tag || '讨论'), resolved: false,
        }];
        logs.push({ name, ok: true, summary: '添加 C 稿批注', result: `已添加段落批注（标签：${a.tag || '讨论'}）「${comment.slice(0, 40)}」，可在改稿区批注视图查看` });
      } else if (name === 'add_style_rule') {
        const text = String(a.text || a.rule || '').trim();
        if (!text) { logs.push({ name, ok: false, summary: '缺少 text', result: '规则为空' }); continue; }
        if (next.rules.some((r) => r.text === text)) {
          logs.push({ name, ok: true, summary: '规则已存在', result: `规则「${text}」已在风格规则库中，未重复添加` });
        } else {
          next.rules = [...next.rules, { id: localId(), text, count: Number(a.count) || 1, enabled: a.enabled !== false }];
          logs.push({ name, ok: true, summary: '新增文风规则', result: `已添加文风规则「${text}」（默认带入模板 B）` });
        }
      } else if (name === 'upsert_character') {
        const rawList = Array.isArray(a.characters) ? a.characters : [a];
        const cleanList = rawList.filter((x) => x && typeof x === 'object').map((x) => ({ ...(x as Record<string, unknown>) }));
        const { project: nextProj, created, updated } = upsertCharactersBatch(next, cleanList as never);
        next = nextProj;
        if (a.setAsPov === true) {
          const firstName = (cleanList[0]?.name ? String(cleanList[0].name) : '').trim();
          if (firstName) next.povCharacter = firstName;
        }
        const ok = created.length > 0 || updated.length > 0;
        logs.push({
          name, ok,
          summary: ok ? `角色卡新建 ${created.length} / 更新 ${updated.length}` : '无有效角色字段',
          result: ok
            ? `已写入角色档案卡（模板 A/B/C 会自动带入并启用秘密防剧透约束）。新建：${created.join('、') || '无'}；更新合并：${updated.join('、') || '无'}。${a.setAsPov === true && next.povCharacter ? `已把视角人物设为「${next.povCharacter}」。` : ''}当前共 ${next.characters.length} 张角色卡。`
            : '请提供角色 name（姓名）或至少一项 desire/wound/flaw/voice/secret 等角色内容字段。',
        });
      } else if (name === 'delete_character') {
        const id = String(a.id || '').trim();
        const nm = String(a.name || '').trim();
        const target = (next.characters || []).find((c) => (id && c.id === id) || (nm && c.name.trim() === nm));
        if (!target) {
          logs.push({ name, ok: false, summary: '未找到该角色卡', result: `未找到角色「${nm || id}」（现有：${(next.characters || []).map((c) => c.name).join('、') || '空'}）` });
          continue;
        }
        next = deleteCharacter(next, target.id);
        logs.push({ name, ok: true, summary: `删除角色卡「${target.name}」`, result: `已删除角色卡「${target.name}」，剩余 ${next.characters.length} 张角色卡` });
      } else if (name === 'set_chapter') {
        const rawAction = String(a.action || '').toLowerCase();
        const wantCreate = a.create === true || rawAction === 'create' || rawAction === 'new' || rawAction === '新建';
        const targetNum = a.num !== undefined ? String(a.num).trim() : (a.chapterNum !== undefined ? String(a.chapterNum).trim() : '');
        const targetId = typeof a.chapterId === 'string' ? a.chapterId : '';
        const statusArg = a.status !== undefined ? (String(a.status) as ChapterStatus) : undefined;
        const statusMap: Record<string, ChapterStatus> = { 大纲: 'outline', 初稿: 'drafting', 改稿中: 'revising', 已定稿: 'finalized', outline: 'outline', drafting: 'drafting', revising: 'revising', finalized: 'finalized' };
        const cleanStatus = statusArg ? (statusMap[statusArg] || statusMap[String(a.status).trim()] || undefined) : undefined;

        if (wantCreate) {
          next = addChapter(next, { num: targetNum || undefined, title: typeof a.title === 'string' ? a.title : undefined, task: typeof a.task === 'string' ? a.task : undefined });
          if (cleanStatus) next = updateChapterMeta(next, next.activeChapterId, { status: cleanStatus });
          logs.push({ name, ok: true, summary: `新建第 ${next.chapterNum} 章`, result: `已新建并切换到第 ${next.chapterNum} 章${next.chapterTask ? `（任务：${next.chapterTask}）` : ''}，模板 B/C 已切换为该章上下文` });
        } else {
          const list = next.chapters || [];
          const found = (targetId ? list.find((c) => c.id === targetId) : undefined) || (targetNum ? list.find((c) => String(c.num) === targetNum) : undefined);
          if (found) {
            next = switchChapter(next, found.id);
            if (a.task !== undefined || a.title !== undefined || cleanStatus) {
              next = updateChapterMeta(next, found.id, {
                ...(a.task !== undefined ? { task: String(a.task) } : {}),
                ...(a.title !== undefined ? { title: String(a.title) } : {}),
                ...(cleanStatus ? { status: cleanStatus } : {}),
              });
            }
            logs.push({ name, ok: true, summary: `切换至第 ${found.num} 章`, result: `当前编辑章节已切换为第 ${next.chapterNum} 章${found.title ? `《${found.title}》` : ''}，本章初稿/修改稿已载入` });
          } else if (targetNum) {
            next = addChapter(next, { num: targetNum, title: typeof a.title === 'string' ? a.title : undefined, task: typeof a.task === 'string' ? a.task : undefined });
            logs.push({ name, ok: true, summary: `新建第 ${next.chapterNum} 章`, result: `列表中原本没有第 ${targetNum} 章，已新建该章并设为当前编辑章` });
          } else {
            logs.push({ name, ok: false, summary: '未找到目标章节', result: `请传入章节号 num（如 3）或 chapterId（当前已有：${list.map((c) => `第${c.num}章(id=${c.id})`).join('、')}），或传 create:true 新建` });
          }
        }
      } else if (name === 'set_creative_stage') {
        const rawStage = String(a.stage || '').toLowerCase();
        const map: Record<string, CreativeStage> = { premise: 'premise', 开题: 'premise', 开题立项: 'premise', 前期准备: 'premise', volume: 'volume', 分卷: 'volume', 分卷规划: 'volume', chapter: 'chapter', 分章: 'chapter', 分章创作: 'chapter' };
        const st = map[rawStage] || map[String(a.stage || '')] || null;
        if (!st) { logs.push({ name, ok: false, summary: '非法阶段', result: `无法识别的阶段「${a.stage}」，请用 premise/volume/chapter` }); continue; }
        next.creativeStage = st;
        const label = st === 'premise' ? '① 开题立项' : st === 'volume' ? '② 分卷规划' : '③ 分章创作';
        if (a.openTable !== false) workspaceCmds.push({ kind: 'navigate', tab: 'table', mode: 'creation', stage: st });
        logs.push({ name, ok: true, summary: `切换至 ${label}`, result: `当前创作阶段已切换为「${label}」${a.openTable !== false ? '，牌桌已切到小说创作模式对应阶段' : ''}` });
      } else if (name === 'navigate') {
        const targetRaw = String(a.target || a.page || a.studioTab || '').trim();
        const cmd: AgentWorkspaceCommand = { kind: 'navigate' };
        const descParts: string[] = [];
        if (a.mode === 'creation' || a.mode === 'fortune') { cmd.mode = a.mode; descParts.push(a.mode === 'creation' ? '小说创作模式' : '日常占卜模式'); }
        if (a.spreadId && typeof a.spreadId === 'string') {
          const rawSpread: string = a.spreadId;
          const foundSpread = getAllSpreads().find((sp) => sp.id === rawSpread || sp.name === rawSpread || sp.name.includes(rawSpread));
          if (foundSpread) { cmd.spreadId = foundSpread.id; descParts.push(`牌阵「${foundSpread.name}」`); }
          else { logs.push({ name, ok: false, summary: '未找到该牌阵', result: `没有找到名为「${rawSpread}」的牌阵，请用牌阵 id（如 premise / qicheng / worldbuilding / three）` }); continue; }
        }
        const tabFromTarget = PAGE_TAB_MAP[targetRaw] || PAGE_TAB_MAP[targetRaw.toLowerCase()];
        const studioSub = STUDIO_TAB_MAP[String(a.studioTab || '').toLowerCase()] || STUDIO_TAB_MAP[String(a.studioTab || '')] || STUDIO_TAB_MAP[targetRaw] || null;
        if (studioSub && (!tabFromTarget || tabFromTarget === 'studio')) {
          cmd.studioTab = studioSub;
          cmd.tab = 'studio';
          descParts.push(`工作台「${studioSub}」页签`);
        } else if (tabFromTarget) {
          cmd.tab = tabFromTarget;
          descParts.push(`主页面「${tabFromTarget}」`);
        }
        if (!cmd.tab && !cmd.spreadId && !cmd.mode) {
          logs.push({ name, ok: false, summary: '未识别跳转目标', result: `无法识别页面目标「${targetRaw}」，可用 target: table/studio/library/history 或 studioTab: locks/world/ledger/draws/style/draft` });
          continue;
        }
        if (cmd.spreadId && !cmd.tab) { cmd.tab = 'table'; descParts.push('打开牌桌'); }
        if (cmd.spreadId && !cmd.tab) { cmd.tab = 'table'; descParts.push('打开牌桌'); }
        workspaceCmds.push(cmd);
        logs.push({ name, ok: true, summary: '切换工作界面', result: `已执行界面跳转：${descParts.join('、') || '已打开指定牌阵'}` });
      } else {
        logs.push({ name, ok: false, summary: '未知工具', result: `本工作台没有名为「${name}」的工具。请使用 update_fields / set_world_notes / add_info_lock / add_clue_track / add_draft_note / add_style_rule / set_creative_stage / navigate。` });
      }
    } catch (e) {
      logs.push({ name, ok: false, summary: '执行异常', result: `执行工具 ${name} 出错：${(e as Error).message}` });
    }
  }

  for (const l of logs) { if (!l.kind) l.kind = 'write'; }
  return { nextProject: next, logs, workspaceCmds };
}

export function buildToolFeedbackPrompt(logs: ToolRunLog[]): string {
  let used = 0;
  const MAX_TOTAL = 65000;
  const lines: string[] = [];
  for (let i = 0; i < logs.length; i++) {
    const l = logs[i];
    let body = l.result || '';
    const remaining = MAX_TOTAL - used;
    if (remaining <= 200) { lines.push(`${i + 1}. 工具 ${l.name}（结果过长未展开）`); continue; }
    if (body.length > Math.min(26000, remaining - 50)) {
      body = body.slice(0, Math.min(26000, remaining - 80)) + '\n…（本条工具返回过长已在此处截断，如需后半部分请缩小范围分段读取）';
    }
    used += body.length;
    lines.push(`--- 工具 ${i + 1} · ${l.name}（${l.kind === 'read' ? '只读查询' : '工作台写入/操作'} · ${l.ok ? '成功' : '未成功'} · ${l.summary}）---\n${body}`);
  }
  const hasWrite = logs.some((l) => l.kind !== 'read');
  const guide = hasWrite
    ? '请结合上面的执行结果继续处理：读取类结果用于你接下来的分析依据，写入类结果请核对是否成功。若还有未完成的必要操作可继续调用工具（一次回复可并发多个互不依赖的工具块）；全部完成后用简洁中文向用户汇报结论，不要逐字复述技术字段名或重复执行已成功的操作。'
    : '以上是 AI 主动请求读取的应用内资料原文。请直接基于这些资料继续分析、对比或回答用户的问题（引用具体牌名/字段内容作为依据），不要向用户罗列技术工具名或字段 key；如果当前资料已经足够，直接给出完整结论并停止调用工具，不要重复读取相同内容。';
  return `[系统反馈：工作台工具已执行，详细结果如下]\n\n${lines.join('\n\n')}\n\n【下一步指引】${guide}`;
}

export const AGENT_TOOLS_PROMPT = `

【工作台工具操作权限（harness 模式）】
你不仅可以给建议，还能直接操作用户当前的星谕塔罗工作台（修改字段、写入设定、添加账本条目、切换创作阶段、跳转界面）。
当你认为用户希望你把内容写进工作台或改变界面时，在回复中输出一个或多个如下格式的工具调用块（每个块放一个 JSON 对象）：
\`\`\`tool
{"name":"工具名","args":{...}}
\`\`\`

可用工具列表：
1. update_fields — 批量更新工作台文本字段。args: {"fields": {"字段key": "值"}, "mode": "set" 或 "append"}（默认 set；append 追加文本，铁律/边界线/世界铁律自动按行去重）。
   可写字段 key：bookTitle 书名、seedIdea 点子种子、premiseNotes 开题准备笔记、premiseExtraPrompt 本轮补充要求、premiseSummary 全书立项骨架(定稿，谨慎覆盖)、volumeGoal 本卷目标任务、volumeOutline 本卷走法(定稿，谨慎覆盖)、povCharacter 视角角色、personaFlaw 人设缺陷与口癖、ironRules 大纲铁律、spoilerLines 边界线(boardline)、worldOverview 世界总纲、worldTaboos 世界铁律与禁忌、worldGlossary 专有名词与术语表、worldMode 世界观模式(realistic 现实校园都市 / fantasy 架空幻想)、referenceNotes 参考作品笔记、avoidTropes 想避开的套路、chapterNum 章号、chapterTask 本章任务、knownInfo 已知信息、unknownInfo 未知信息、bannedWords 禁用词；draftInitial 初稿快照与 draftEdited 修改稿（长正文写入，覆盖前先向用户说明）。
2. set_world_notes — 写入世界观七维笔记（自动按当前世界模式匹配维度名）。args: {"notes": {"维度名或id": "具体内容"}, "mode": "set" 或 "append"}。维度 id：origin, power, geography, daily, crack, faith, coreWorld（也可直接写中文维度名如「力量本源」「核心动力」「空间与场景地图」）。
3. add_info_lock — 新增知情锁。args: {"kind": "名字锁|道具/线索锁|心理刻度锁|词语禁令", "content": "锁定内容", "unlockAt": "计划解锁位置"}。
4. add_clue_track — 新增伏笔追踪。args: {"summary": "伏笔摘要", "code": "可选编号如F03", "plantedAt": "埋设位置", "trueMeaning": "真实含义", "plannedPayoff": "计划回收", "status": "未回收|半收|已收|允许永久留白"}。
5. add_draft_note — 添加 C 稿段落批注。args: {"quote": "锚点原文(可空)", "comment": "批注内容", "tag": "讨论|文风|节奏|人设|逻辑|留白"}。
6. add_style_rule — 添加文风规则。args: {"text": "规则文本", "enabled": true}。
7. set_creative_stage — 切换创作阶段。args: {"stage": "premise|volume|chapter", "openTable": true}。
8. set_chapter — 章节列表管理（切换/新建/修改章节任务与状态，切换时自动保存原章草稿并载入目标章草稿）。args: {"num": "章号如 3", "create": false（传 true 强制新建下一章）, "task": "本章任务", "title": "可选章名", "status": "可选 outline|drafting|revising|finalized 或中文状态"}。查看有哪些章节用只读工具 read_project_sections 读 sections: ["chapters"]。
9. navigate — 跳转界面。args: {"target": "table|studio|library|history", "studioTab": "可选子页 locks|world|ledger|draws|style|characters|chapters|draft（characters=角色档案，chapters=章节列表）", "spreadId": "可选牌阵id如 premise/qicheng/worldbuilding/ensemble/rival/single/three", "mode": "可选 creation|fortune"}。
10. upsert_character — 新建或按姓名/id 合并更新角色档案卡（支持批量建群像）。args: {"characters": [{"name":"姓名","roleType":"主角|核心配角|反派|对手|群像配角","desire":"表面欲望","wound":"心结缺失","flaw":"核心缺陷/防御错位","voice":"口癖腔调","secret":"秘密与底牌(自动防剧透)","relation":"与主角关系","arc":"当前弧光刻度","appearance":"外形记忆点"}], "setAsPov": false}。也可不包 characters 直接传单个角色的字段对象；更新时只传想改的字段即可（merge 合并不清空其他字段），同名角色会合并到已有卡。
11. delete_character — 删除指定角色卡。args: {"name": "姓名"} 或 {"id": "角色卡id"}。

工具使用规则：
- 用户明确要求「写进/填入/添加到工作台某处」「帮我改某字段」「切到某阶段」「打开某页面」时才调用工具；纯讨论、头脑风暴、写建议方案时**不要**调用工具，把建议留在对话里让用户审阅。
- 用户让你写具体设定但没指定放哪时，世界观内容用 set_world_notes 或 worldOverview/worldTaboos/worldGlossary；规则铁律用 update_fields 写入 ironRules。
- 覆盖「premiseSummary 全书立项骨架」「volumeOutline 本卷走法」这类已拍板定稿前，先在正文里明确说明将覆盖定稿，仅在用户已同意或要求拍板时执行。
- 工具执行后系统会自动把执行结果发回给你，请基于结果简短确认，不要重复执行同一成功操作；单次回复最多输出 8 个工具块；一轮对话最多连续自动执行 6 轮工具批次，善用「同一条回复并发多个工具块」提高效率。` + READ_TOOLS_PROMPT;

const TOOL_UNDO_KEYS: (keyof CreativeProject)[] = [
  'bookTitle', 'seedIdea', 'premiseFocus', 'premiseExtraPrompt', 'premiseNotes', 'premiseSummary',
  'volumeGoal', 'volumeOutline', 'volumeUnit', 'povCharacter', 'personaFlaw', 'ironRules', 'spoilerLines',
  'worldOverview', 'worldTaboos', 'worldGlossary', 'worldMode', 'referenceNotes', 'chapterNum', 'chapterTask',
  'knownInfo', 'unknownInfo', 'prevChapterEnd', 'bannedWords', 'worldNotes', 'infoLocks', 'clueTracks',
  'draftNotes', 'rules', 'creativeStage', 'avoidTropes', 'draftInitial', 'draftEdited', 'draftAiReport', 'lastAiOutput', 'chapters', 'activeChapterId', 'characters',
];

/** 撤销时只还原工具可修改的工作台字段，保留当前最新对话记录与抽牌等其他状态 */
export function restoreToolUndoSnapshot(current: CreativeProject, snapshot: CreativeProject): CreativeProject {
  const patch: Record<string, unknown> = {};
  for (const k of TOOL_UNDO_KEYS) patch[k] = snapshot[k];
  return { ...current, ...(patch as Partial<CreativeProject>) };
}
