import type { CreativeProject } from '@/types/creative';
import { DEFAULT_CREATIVE_PROJECT } from '@/types/creative';
import { inferWorldMode } from './worldDimensions';
import { reconcileChapters, CHAPTER_STATUS_META } from './chapters';
import { sanitizeCharacterCard } from './characters';

/** 对 localStorage、IndexedDB 或导入 JSON 做字段兜底合并，防止缺失字段/类型不符导致页面崩溃 */
export function mergeCreativeProject(raw: unknown): CreativeProject {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const str = (k: keyof CreativeProject, fallback = '') => (typeof r[k] === 'string' ? (r[k] as string) : (fallback || (DEFAULT_CREATIVE_PROJECT[k] as string) || ''));
  const num = (k: keyof CreativeProject, fallback: number) => (typeof r[k] === 'number' && Number.isFinite(r[k] as number) ? (r[k] as number) : fallback);

  const base: CreativeProject = {
    chapters: [],
    activeChapterId: '',
    bookTitle: str('bookTitle'),
    volumeUnit: str('volumeUnit', '第二卷'),
    povCharacter: str('povCharacter'),
    personaFlaw: str('personaFlaw'),
    characters: Array.isArray(r.characters) ? r.characters.map(sanitizeCharacterCard).filter((c): c is NonNullable<typeof c> => c !== null) : [],
    ironRules: str('ironRules'),
    spoilerLines: str('spoilerLines'),
    bannedWords: str('bannedWords', DEFAULT_CREATIVE_PROJECT.bannedWords),
    prevChapterEnd: str('prevChapterEnd'),
    infoLocks: Array.isArray(r.infoLocks)
      ? r.infoLocks.filter((x) => x && typeof x === 'object').map((x) => {
          const o = x as Record<string, unknown>;
          return {
            id: typeof o.id === 'string' ? o.id : Math.random().toString(36).slice(2),
            kind: (['名字锁', '道具/线索锁', '心理刻度锁', '词语禁令'].includes(o.kind as string) ? o.kind : '名字锁') as CreativeProject['infoLocks'][number]['kind'],
            content: typeof o.content === 'string' ? o.content : '',
            unlockAt: typeof o.unlockAt === 'string' ? o.unlockAt : '',
          };
        })
      : [],
    rules: Array.isArray(r.rules)
      ? r.rules.filter((x) => x && typeof x === 'object').map((x) => {
          const o = x as Record<string, unknown>;
          return {
            id: typeof o.id === 'string' ? o.id : Math.random().toString(36).slice(2),
            text: typeof o.text === 'string' ? o.text : '',
            count: typeof o.count === 'number' ? o.count : 1,
            enabled: typeof o.enabled === 'boolean' ? o.enabled : true,
          };
        })
      : DEFAULT_CREATIVE_PROJECT.rules.map((r) => ({ ...r })),
    cluePairs: Array.isArray(r.cluePairs)
      ? r.cluePairs.filter((x) => x && typeof x === 'object').map((x) => {
          const o = x as Record<string, unknown>;
          return {
            id: typeof o.id === 'string' ? o.id : Math.random().toString(36).slice(2),
            anomaly: typeof o.anomaly === 'string' ? o.anomaly : '',
            interpretation: typeof o.interpretation === 'string' ? o.interpretation : '',
          };
        })
      : [],
    clueTracks: Array.isArray(r.clueTracks)
      ? r.clueTracks.filter((x) => x && typeof x === 'object').map((x) => {
          const o = x as Record<string, unknown>;
          const statuses = ['未回收', '半收', '已收', '允许永久留白'];
          return {
            id: typeof o.id === 'string' ? o.id : Math.random().toString(36).slice(2),
            code: typeof o.code === 'string' ? o.code : 'F01',
            summary: typeof o.summary === 'string' ? o.summary : '',
            plantedAt: typeof o.plantedAt === 'string' ? o.plantedAt : '',
            trueMeaning: typeof o.trueMeaning === 'string' ? o.trueMeaning : '',
            plannedPayoff: typeof o.plannedPayoff === 'string' ? o.plannedPayoff : '',
            status: (statuses.includes(o.status as string) ? o.status : '未回收') as CreativeProject['clueTracks'][number]['status'],
          };
        })
      : [],
    chapterNum: str('chapterNum', '1'),
    chapterTask: str('chapterTask'),
    wordMin: num('wordMin', 2400),
    wordMax: num('wordMax', 2800),
    sceneBlocks: num('sceneBlocks', 3),
    chapterCardKey: str('chapterCardKey'),
    knownInfo: str('knownInfo'),
    unknownInfo: str('unknownInfo'),
    choices: r.choices && typeof r.choices === 'object' ? (r.choices as CreativeProject['choices']) : {},
    lastDraw: r.lastDraw && typeof r.lastDraw === 'object' && Array.isArray((r.lastDraw as Record<string, unknown>).cards)
      ? (r.lastDraw as CreativeProject['lastDraw'])
      : null,
    creativeStage: (['premise', 'volume', 'chapter'].includes(r.creativeStage as string) ? r.creativeStage : 'premise') as CreativeProject['creativeStage'],
    premiseFocus: (['prep', 'hooks', 'world', 'curve', 'full'].includes(r.premiseFocus as string) ? r.premiseFocus : 'prep') as CreativeProject['premiseFocus'],
    premiseExtraPrompt: str('premiseExtraPrompt'),
    premiseNotes: str('premiseNotes'),
    referenceNotes: str('referenceNotes'),
    seedIdea: str('seedIdea'),
    genreTags: Array.isArray(r.genreTags) ? r.genreTags.filter((x): x is string => typeof x === 'string') : [],
    avoidTropes: str('avoidTropes'),
    premiseSummary: str('premiseSummary'),
    volumeGoal: str('volumeGoal'),
    volumeOutline: str('volumeOutline'),
    lastAiOutput: str('lastAiOutput'),
    worldOverview: str('worldOverview'),
    worldMode: r.worldMode === 'realistic' ? 'realistic' : (r.worldMode === 'fantasy' ? 'fantasy' : inferWorldMode(Array.isArray(r.genreTags) ? (r.genreTags as string[]) : [])),
    worldNotes: r.worldNotes && typeof r.worldNotes === 'object' && !Array.isArray(r.worldNotes)
      ? Object.fromEntries(Object.entries(r.worldNotes as Record<string, unknown>).filter(([, v]) => typeof v === 'string')) as Record<string, string>
      : {},
    worldTaboos: str('worldTaboos'),
    worldGlossary: str('worldGlossary'),
    draftInitial: str('draftInitial'),
    draftEdited: str('draftEdited'),
    draftNotes: Array.isArray(r.draftNotes)
      ? r.draftNotes.filter((x) => x && typeof x === 'object').map((x) => {
          const o = x as Record<string, unknown>;
          return {
            id: typeof o.id === 'string' ? o.id : Math.random().toString(36).slice(2),
            quote: typeof o.quote === 'string' ? o.quote : '',
            comment: typeof o.comment === 'string' ? o.comment : '',
            tag: typeof o.tag === 'string' ? o.tag : '讨论',
            resolved: Boolean(o.resolved),
          };
        }).filter((n) => n.comment.trim())
      : [],
    draftAiReport: str('draftAiReport'),
    drawArchive: Array.isArray(r.drawArchive)
      ? r.drawArchive.filter((x) => x && typeof x === 'object' && Array.isArray((x as Record<string, unknown>).cards)).map((x) => {
          const o = x as Record<string, unknown>;
          return {
            id: typeof o.id === 'string' ? o.id : Math.random().toString(36).slice(2),
            sessionId: typeof o.sessionId === 'string' ? o.sessionId : '',
            createdAt: typeof o.createdAt === 'string' ? o.createdAt : new Date().toISOString(),
            spreadId: (typeof o.spreadId === 'string' ? o.spreadId : 'three') as CreativeProject['drawArchive'][number]['spreadId'],
            stage: (['premise', 'volume', 'chapter'].includes(o.stage as string) ? o.stage : 'premise') as CreativeProject['drawArchive'][number]['stage'],
            label: typeof o.label === 'string' ? o.label : '',
            cards: o.cards as CreativeProject['drawArchive'][number]['cards'],
            ...(typeof o.aiReading === 'string' && o.aiReading.trim() ? { aiReading: o.aiReading, ...(typeof o.aiReadingAt === 'string' ? { aiReadingAt: o.aiReadingAt } : {}) } : {}),
            ...(typeof o.note === 'string' && o.note.trim() ? { note: o.note } : {}),
          };
        })
      : [],
    aiChat: Array.isArray(r.aiChat)
      ? r.aiChat.filter((x) => x && typeof x === 'object' && typeof (x as Record<string, unknown>).content === 'string' && ((x as Record<string, unknown>).role === 'user' || (x as Record<string, unknown>).role === 'assistant')).map((x) => {
          const o = x as Record<string, unknown>;
          const rawContent = o.content as string;
          const legacyPartial = rawContent.match(/^(.*?)\n\n\*（已手动停止，以上为已生成片段，可直接采纳或继续修改）\*$/s);
          const content = legacyPartial ? legacyPartial[1] : rawContent;
          const interrupted = o.interrupted === true || Boolean(legacyPartial);
          const truncated = o.truncated === true;
          return {
            id: typeof o.id === 'string' ? o.id : Math.random().toString(36).slice(2),
            role: o.role as 'user' | 'assistant',
            content,
            createdAt: typeof o.createdAt === 'string' ? o.createdAt : new Date().toISOString(),
            ...(interrupted ? { interrupted: true } : {}),
            ...(truncated ? { truncated: true } : {}),
            ...(Array.isArray(o.toolRuns) ? { toolRuns: o.toolRuns.filter((tr): tr is { name: string; summary?: unknown; ok?: unknown; result?: unknown } => Boolean(tr && typeof tr === 'object' && typeof (tr as { name?: unknown }).name === 'string')).map((tr) => ({ name: tr.name, summary: String(tr.summary || ''), ok: Boolean(tr.ok), result: String(tr.result || ''), ...((tr as { kind?: unknown }).kind === 'read' ? { kind: 'read' as const } : {}) })).slice(0, 20) } : {}),
          };
        })
      : [],
  };
  const { chapters, activeChapterId } = reconcileChapters(r.chapters, r.activeChapterId, base);
  return { ...base, chapters, activeChapterId };
}

export function formatProjectLedgerMarkdown(project: CreativeProject): string {
  const lines: string[] = [
    `# 《${project.bookTitle || '未命名作品'}》创作外部账本（星谕塔罗导出）`,
    '',
    `导出时间：${new Date().toLocaleString('zh-CN')}`,
    '',
    ...draftNotesLedgerSections(project),
    ...(project.chapters && project.chapters.length > 1 ? [
      '## 〇、章节进度总览', '',
      `当前编辑：第 ${project.chapterNum} 章｜共 ${project.chapters.length} 章`, '',
      ...project.chapters.map((c, i) => `${i + 1}. 第${c.num}章${c.title ? `《${c.title}》` : ''} [${CHAPTER_STATUS_META[c.status].label}] 任务：${c.task || '（未填）'}｜字数：${(c.draftEdited.trim() || c.draftInitial.trim()).length}`),
      '',
    ] : []),
    ...worldLedgerSections(project),
    ...(project.premiseSummary.trim() ? ['## 〇之一、全书立项定稿骨架', '', project.premiseSummary.trim(), ''] : []),
    ...((project.premiseNotes || '').trim() ? ['## 〇之一附、开题前期准备笔记（未锁定）', '', (project.premiseNotes || '').trim(), ''] : []),
    ...((project.referenceNotes || '').trim() ? ['## 〇之一附二、参考作品资料与对标笔记', '', (project.referenceNotes || '').trim(), ''] : []),
    ...(project.volumeOutline.trim() ? ['## 〇之二、本卷已拍板走法', '', project.volumeOutline.trim(), ''] : []),
    '## 一、人定铁律与锁定骨架',
    '',
    project.ironRules.trim() || '（未填写）',
    '',
    '## 二、边界线与知情解锁表',
    '',
    project.spoilerLines.trim() || '（未填写文本边界线）',
    '',
    '| 类型 | 锁定内容 | 计划解锁节点 |',
    '| --- | --- | --- |',
    ...project.infoLocks.map((l) => `| ${l.kind} | ${l.content} | ${l.unlockAt || '未定'} |`),
    '',
    '## 三、人设与禁用词',
    '',
    `- 视角角色：${project.povCharacter || '未填'}`,
    `- 核心缺陷与口癖：${project.personaFlaw || '未填'}`,
    `- 禁用词：${project.bannedWords || '无'}`,
    '',
    '## 四、伏笔两栏主表（只记原文事实与主角解释，不评价好坏）',
    '',
    '| 异常（原文） | 主角给的处理／解释 |',
    '| --- | --- |',
    ...(project.cluePairs.length ? project.cluePairs.map((c) => `| ${c.anomaly.replace(/\|/g, '／')} | ${c.interpretation.replace(/\|/g, '／')} |`) : ['| — | — |']),
    '',
    '## 五、伏笔回收追踪表',
    '',
    '| 编号 | 概述 | 埋设位置 | 后台真实含义 | 计划回收位置 | 状态 |',
    '| --- | --- | --- | --- | --- | --- |',
    ...(project.clueTracks.length ? project.clueTracks.map((t) => `| ${t.code} | ${t.summary} | ${t.plantedAt} | ${t.trueMeaning} | ${t.plannedPayoff} | ${t.status} |`) : ['| — | — | — | — | — | — |']),
    '',
    '## 六、文风规则库（分级：1 次观察项，2 次以上硬规则）',
    '',
    ...project.rules.map((r) => `- [${r.count >= 2 ? '硬规则' : '观察项'}｜出现 ${r.count} 次｜${r.enabled ? '带入初稿' : '暂不带入'}] ${r.text}`),
    '',
    '> 边界提醒：账平不平我们后台知道就行，别放进正文里让角色算给读者看；允许有伏笔归入「允许永久留白」。',
  ];
  return lines.join('\n');
}


const WORLD_LABELS: [string, string][] = [
  ['origin', '1 力量本源'],
  ['power', '2 权力制度'],
  ['geography', '3 地理资源'],
  ['daily', '4 日常民俗'],
  ['crack', '5 冲突裂缝'],
  ['faith', '6 信仰代价'],
  ['coreWorld', '7 核心张力（中心）'],
];

function worldLedgerSections(project: CreativeProject): string[] {
  const hasAny = project.worldOverview.trim() || Object.values(project.worldNotes).some((v) => v.trim()) || project.worldTaboos.trim() || project.worldGlossary.trim();
  if (!hasAny) return [];
  const lines: string[] = ['## 世界观设定集（六芒星七维 + 铁律 + 术语）', ''];
  if (project.worldOverview.trim()) lines.push('### 世界总纲', '', project.worldOverview.trim(), '');
  lines.push('### 七维设定定稿', '');
  for (const [id, label] of WORLD_LABELS) {
    const note = (project.worldNotes[id] || '').trim();
    lines.push(`- **${label}**：${note || '（待定）'}`);
  }
  lines.push('');
  if (project.worldTaboos.trim()) lines.push('### 世界铁律与禁忌（严禁违背）', '', project.worldTaboos.trim(), '');
  if (project.worldGlossary.trim()) lines.push('### 世界专有名词与术语表', '', project.worldGlossary.trim(), '');
  return lines;
}

function draftNotesLedgerSections(project: CreativeProject): string[] {
  if (!project.draftNotes.length) return [];
  const lines = ['## 当前章节修改批注清单（未清理快照）', ''];
  project.draftNotes.forEach((n, i) => {
    lines.push(`- B${i + 1} [${n.tag}${n.resolved ? '·已解决' : ''}] 锚点「${n.quote || '全文'}」：${n.comment}`);
  });
  lines.push('');
  return lines;
}
