import type { CreativeProject, PremiseFocus } from '@/types/creative';
export type { PremiseFocus } from '@/types/creative';
import type { DrawnCard, SpreadDef } from '@/types/tarot';
import { CARD_BY_ID } from '@/data/cards';
import { getArchetype } from '@/data/archetypes';
import { analyzePattern, getCandidateDirections } from './creationAnalysis';
import { DEFAULT_STYLE_RULES } from '@/data/creativePresets';
import { getWorldDimensions } from './worldDimensions';
import { buildCharactersPromptBlock } from './characters';
import { clipWithOmissionNote } from './promptClip';

const cleanPos = (s: string) => s.replace(/^\d+\s*/, '');

function nonEmptyLines(text: string): string[] {
  return text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
}

function numberedOr(text: string, fallback: string): string {
  const lines = nonEmptyLines(text);
  if (lines.length === 0) return `- ${fallback}`;
  return lines.map((l, i) => `${i + 1}. ${l.replace(/^\d+[.、]\s*/, '')}`).join('\n');
}

function lockSummary(project: CreativeProject): string {
  const lines: string[] = [];
  nonEmptyLines(project.spoilerLines).forEach((l) => lines.push(l));
  project.infoLocks.forEach((l) => lines.push(`【${l.kind}】${l.content}（计划解锁：${l.unlockAt || '未定，当前严禁触碰'}）`));
  return lines.length ? lines.map((l, i) => `${i + 1}. ${l}`).join('\n') : '（暂未填写具体边界线，请保持信息克制，不提前替角色说出真相）';
}


export function worldContextBlock(project: CreativeProject, allowToolRead = false): string {
  const parts: string[] = [];
  if (project.worldOverview.trim()) parts.push(`【世界总纲底色】${clipWithOmissionNote(project.worldOverview, 2000, '世界总纲底色', 'worldOverview', allowToolRead)}`);
  const dims = getWorldDimensions(project.worldMode);
  // 七维与术语表取消整体 1800/500 硬切：每一维完整保留，单维极长时也只按换行截并显式标注剩余字数
  const notes = dims
    .map((d) => {
      const val = (project.worldNotes[d.id] || '').trim();
      return val ? `- ${d.label}：${clipWithOmissionNote(val, 2000, `七维·${d.label}`, 'worldNotes', allowToolRead)}` : '';
    })
    .filter(Boolean)
    .join('\n');
  if (notes) parts.push(`【${project.worldMode === 'realistic' ? '现实/类现实世界七维' : '世界观'}设定定稿（创作须保持一致）】\n${notes}`);
  const taboos = nonEmptyLines(project.worldTaboos).map((l, i) => `${i + 1}. ${l.replace(/^\d+[.、]\s*/, '')}`).join('\n');
  if (taboos) parts.push(`【世界铁律与禁忌（最高优先级，严禁违反）】\n${taboos}`);
  if (project.worldGlossary.trim()) parts.push(`【世界专有名词与术语表（优先沿用，不要自行乱起名）】\n${project.worldGlossary.trim()}`);
  if ((project.referenceNotes || '').trim()) parts.push(`【参考作品资料与对标笔记（仅用于理解气质、结构与卖点，严禁照抄设定或桥段，也不要把参考书名硬写进正文）】\n${clipWithOmissionNote(project.referenceNotes, 1800, '参考作品资料与对标笔记', 'referenceNotes', allowToolRead)}`);
  return parts.length ? parts.join('\n') + '\n\n' : '';
}

export function activeStyleRules(project: CreativeProject): string[] {
  const enabled = project.rules.filter((r) => r.enabled).map((r) => r.text);
  if (enabled.length > 0) return enabled;
  return DEFAULT_STYLE_RULES.map((r) => r.text);
}

/** 模板 A：抽牌后出解牌与映射方案（人拍板） */
export function buildPromptA(project: CreativeProject, spread: SpreadDef, cards: DrawnCard[]): string {
  const pattern = analyzePattern(spread, cards);
  const cardList = spread.positions
    .map((pos) => {
      const d = cards.find((c) => c.positionId === pos.id);
      if (!d) return `- ${cleanPos(pos.name)}：尚未抽牌`;
      const card = CARD_BY_ID.get(d.cardId)!;
      const orient = d.reversed ? '逆位' : '正位';
      const arch = getArchetype(card, d.reversed);
      const dirs = getCandidateDirections(card.id, d.reversed);
      const chosen = project.choices[pos.id];
      const chosenText = chosen
        ? `【人已拍板：${chosen}】${dirs.find((x) => x.key === chosen)!.text}`
        : `【人尚未拍板，候选参考】A（顺原型）：${dirs[0].text} / B（防御错位）：${dirs[1].text}`;
      return `- ${cleanPos(pos.name)}：${card.name}（${orient}）｜原型动作：${arch.action}｜直译误区（须避开）：${arch.trap}\n  ${chosenText}`;
    })
    .join('\n');

  const premiseBlock = project.premiseSummary.trim()
    ? `
【已拍板锁定的全书立项骨架（最高优先级，不得推翻）】
${project.premiseSummary.trim()}
`
    : '';
  const volGoalBlock = project.volumeGoal.trim() ? `
【本卷目标任务】${project.volumeGoal.trim()}
` : '';
  const wbBlock = worldContextBlock(project);
  return `我正在写小说《${project.bookTitle || '（待填书名）'}》，当前需要规划${project.volumeUnit || '当前卷／大单元'}。${premiseBlock}${volGoalBlock}${wbBlock ? '\n' + wbBlock.trimEnd() : ''}
已锁定不可改动的大纲动作与结局边界（人定铁律）：
${numberedOr(project.ironRules, '（请在此补充 3～5 条核心大纲铁律）')}

【边界线 boardline 与知情解锁表（严禁提前越界）】
${lockSummary(project)}

【主角人设与核心缺陷】
视角角色：${project.povCharacter || '（待定）'}
性格口癖、核心心结与缺陷：${project.personaFlaw || '（请补充核心缺陷与说话习惯）'}

${buildCharactersPromptBlock(project) ? `【多角色档案卡（主角/反派/群像各自的欲望、心结、口癖与防剧透秘密）】
${buildCharactersPromptBlock(project)}` : ''}

【禁用词参考】${project.bannedWords || '（无额外指定）'}

我抽了一组「${spread.name}」牌阵，依次为：
${cardList}

【我这边先做的牌形结构初盘（供你校验，不要盲从附和）】
${pattern.summaryLines.map((s) => `- ${s}`).join('\n')}

请不要把牌面直译成具体事件，不要一味吹捧牌阵多准，也不要为了把每张牌都解释通而强行圆场。请完成：
1. 先分析牌形结构：正逆比例与牌位落点说明什么情绪与节奏曲线；花色组合与缺失代表什么驱动方式；缺失的花色/材质适合留给后面哪一卷或哪个单元去补（形成虚→实、热→冷等递变）。
2. 每个牌位给出「原型动作」，并结合主角核心缺陷给出 2 个可选剧情映射方向（说明各自优缺点与可能写偏的风险）。对我已经标【人已拍板】的牌位，优先围绕我的选择深化，不擅自替我改拍；只有当其与锁定铁律硬冲突时才提出换解建议。对我标【人尚未拍板】的牌位，给出你的对比分析供我选。
3. 反向冲突核查（必不可少）：单独列出一张「牌面/候选映射 vs 锁定铁律、人设缺陷、边界线与知情解锁」的冲突清单，逐条写明冲突点、严重度（硬冲突/软摩擦）与换解建议。原则：让牌改变故事的走法，不要让牌改掉故事的灵魂；锁死大纲骨架，牌只负责血肉与心跳节奏。
4. 推荐一个你认为最自洽的组合方案（标明每个牌位选 A 还是 B 或其他换解）并说明推荐理由，等我拍板后再细化。先不要写正文，也不要替我写本卷细纲。`;
}

/** 模板 B：写单章初稿 */
export function buildPromptB(project: CreativeProject, spreadForPos?: SpreadDef): string {
  let cardLine = '本章不绑定特定牌位（按本章任务与铁律推进）；如需牌位机制，不要硬写牌名与象征。';
  if (project.chapterCardKey && project.lastDraw) {
    const d = project.lastDraw.cards.find((c) => c.positionId === project.chapterCardKey);
    if (d) {
      const card = CARD_BY_ID.get(d.cardId)!;
      const arch = getArchetype(card, d.reversed);
      const spName = spreadForPos ? spreadForPos.name : project.lastDraw.spreadId;
      cardLine = `本章借用「${spName}」中的「${card.name}${d.reversed ? '（逆位）' : '（正位）'}」的心理机制：${arch.action}。落点在人物心理/动作上，不要直写牌名，不要解释象征，不要把牌面直译成外部奇遇。`;
    }
  }

  const clues: string[] = [];
  const pairs = project.cluePairs.filter((c) => c.anomaly.trim() || c.interpretation.trim());
  if (pairs.length > 0) {
    clues.push('【相关两栏账本参考（后台对账用，严禁让角色在正文里列出来验算）】');
    pairs.forEach((c) => clues.push(`- 原文异常：${c.anomaly || '（待补）'} ｜ 主角当时的处理/解释：${c.interpretation || '（待补）'}`));
  }
  const openTracks = project.clueTracks.filter((t) => t.status !== '已收');
  if (openTracks.length > 0) {
    clues.push('【未完全回收追踪（允许留白，不必本章全收）】');
    openTracks.forEach((t) => clues.push(`- ${t.code}（${t.status}）：${t.summary}；计划回收位置：${t.plannedPayoff || '待定'}${t.trueMeaning ? `（后台真实含义：${t.trueMeaning}）` : ''}`));
  }
  const clueText = clues.length ? clues.join('\n') : '（本章无指定伏笔收放；不为了显得严丝合缝而临时塞新道具或硬解旧线索。）';

  const bans = [
    project.bannedWords.trim() ? `禁用词（一个都不许出现在正文）：${project.bannedWords.split(/[、,，\n]+/).map((s) => s.trim()).filter(Boolean).join('、')}` : '',
    ...project.infoLocks.map((l) => `【${l.kind}】${l.content}（未达解锁节点：${l.unlockAt || '未定'}）`),
  ].filter(Boolean);

  const sceneBlocks = Math.max(1, Math.min(20, project.sceneBlocks || 3));
  const separators = sceneBlocks - 1;
  const rules = activeStyleRules(project).map((r, i) => `${i + 1}. ${r}`).join('\n');

  return `请写第${project.chapterNum || 'X'}章初稿，第三人称限知紧贴${project.povCharacter || '视角角色'}（绝不进入其他角色内心，绝不越界全知）。

${project.premiseSummary.trim() ? `【全书已锁定立项骨架】${clipWithOmissionNote(project.premiseSummary, 3000, '全书已锁定立项骨架', 'premiseSummary', false)}
` : ''}${project.volumeOutline.trim() ? `【本卷已拍板走法/细纲约束】${clipWithOmissionNote(project.volumeOutline, 3000, '本卷已拍板走法', 'volumeOutline', false)}
` : ''}${worldContextBlock(project) ? `【世界观一致性约束（自动汇总你的设定集）】
${worldContextBlock(project).trimEnd()}
` : ''}${buildCharactersPromptBlock(project) ? `【多角色档案卡（严格按各卡欲望/心结/口癖写人，严禁让「秘密与底牌」提前说破）】
${buildCharactersPromptBlock(project)}
` : ''}【大纲铁律（最高优先级，正文绝不能违背；若与本章设计冲突，优先守铁律）】
${numberedOr(project.ironRules, '（暂无额外大纲铁律）')}
【本章任务与结果】${project.chapterTask || '（请填写一句话：本章谁做了什么动作，造成什么客观结果）'}
【想避开的俗套】${project.avoidTropes.trim() || '（默认避开误会硬拖、角色强行降智、巧合推进与强行升华）'}
【牌位与心理机制】${cardLine}
【本章信息上限（严禁越界）】
- 角色此刻只知道：${project.knownInfo || '仅限已在前文亲眼看到或亲耳听到的信息'}；还不知道：${project.unknownInfo || '尚未解锁的真相与幕后动机'}；
- 严禁出现的词语／名字／物件：${bans.length ? '\n  - ' + bans.join('\n  - ') : '（无额外指定，但不得提前泄露后文专有名词）'}；
- 严禁写出的结论与未解锁边界线信息（留给后文）：
${lockSummary(project)}
【本章要埋／要接的伏笔】
${clueText}
【上一章结尾原文】
${project.prevChapterEnd.trim() || '（粘贴上一章最后两三句原文到这里）'}
（本章第一句直接接住上面的动作或物件状态，不写假悬念、不重复前情提要。）
【体量与版式】正文纯汉字 ${project.wordMin}～${project.wordMax} 字（不要为凑字数加解释段）；${sceneBlocks} 个场景块，用单独一行 48 个连字符分隔，横线数严格等于 ${separators}（即场景块数减一）。
【文风硬规则】
${rules}

请先自检汉字字数、横线行数（严格为 ${separators} 行，每行 48 个连字符「${'-'.repeat(48)}」）和禁用词后再输出最终正文，不要在正文里附任何写作说明或自检清单。`;
}

/** 模板 C：改稿后比对学习、合并与记账 */
export function buildPromptC(project: CreativeProject): string {
  const enabled = project.rules.filter((r) => r.enabled).map((r) => r.text);
  const rulesRef = enabled.length ? enabled.map((r, i) => `${i + 1}. ${r}`).join('\n') : '（当前风格库暂无硬规则，请从我本次直改中提炼第一批）';
  const pairText = project.cluePairs.length
    ? project.cluePairs.map((c) => `| ${c.anomaly || '—'} | ${c.interpretation || '—'} |`).join('\n')
    : '（空表，请只根据修改稿正文事实新增，不要编造未发生的异常）';
  const activeNotes = (project.draftNotes || []).filter((n) => n.comment.trim());
  const noteBlock = activeNotes.length
    ? activeNotes.map((n, i) => `- B${i + 1} [${n.tag}${n.resolved ? '｜我已标已解决（供复核参考）' : ''}] 锚点原文：「${n.quote || '全文总体'}」 → 我的批注：${n.comment}`).join('\n')
    : '';
  const statusRef = project.clueTracks.length
    ? project.clueTracks.map((t) => `| ${t.code} | ${t.plantedAt} | ${t.trueMeaning} | ${t.plannedPayoff} | ${t.status} |`).join('\n')
    : '（空表）';

  return `下面给你「附件1：AI 初稿原文」与「附件2：我修改后的稿子」，以及下方按 B1、B2… 编号的「批注清单」（附件2 正文中若仍有【批注：…】或「批注：」字样也一并处理）。请按以下规则处理，不要改动我未被批注覆盖的直改句子，也不要把批注文字留在正文里：

1. 用 diff 思路列出我所有直改（原句→改句），归类出共性规律，不要只罗列现象；指出哪些与我下面已有的硬规则同源，哪些是新出现的方向。
2. 按编号（B1、B2…）逐条回应我的批注清单，一条都不许漏：能直接执行的给出具体修改后文句；标记「讨论」标签或内容含「想想」「再议」、以及整段回炉的批注，先做病理诊断（给出 2～4 个可命名的病因假说并引用我原文里的具体证据，例如对仗套子、替读者验算、段末敲黑板、书评腔金句、慢镜头堆动作等），再给候选改写段落让我试读，等我拍板，不要擅自替换进正文。
3. 指出我修改中是否暴露了新规则：区分「只出现 1 次的观察项」与「出现 2 次以上建议升为硬规则」的项；如果硬规则总数逼近 25 条，给出可以合并成一句总纲的建议。
4. 合并校对：保留我的直改并检查有没有删段残渣（被删物件后文还在提、段落重复、批注残留）、时间线矛盾、视角穿帮（是否进了非视角角色内心）、角色 OOC 与口癖漂移或角色秘密提前说破（对照下方「角色档案卡基准」，若有偏差列出来但先给建议由人拍板）、字数声明错误和禁词残留。
5. 按下面格式更新伏笔两栏账本与回收追踪（只记正文事实与角色当时的解释，不在表里评价好坏；允许某些条目归入「允许永久留白」，不强迫每条都解干净）：
【当前伏笔两栏】
| 异常（原文） | 主角给的处理／解释 |
|---|---|
${pairText}

【当前回收追踪】
| 编号 | 埋设位置 | 真实含义 | 计划回收 | 状态 |
|---|---|---|---|---|
${statusRef}

【我目前已定的文风硬规则（供判同源，不替代你对本次 diff 的独立判断）】
${rulesRef}

${buildCharactersPromptBlock(project) ? `【角色档案卡基准（OOC、口癖与秘密防剧透对照依据）】
${buildCharactersPromptBlock(project)}
` : ''}
—— 附件1：AI 初稿原文（未改动快照） ——
${project.draftInitial || '（在此粘贴 AI 初稿原文）'}

${noteBlock ? `—— 附件2 批注清单（共 ${activeNotes.length} 条，请按 B 编号逐条回应）——\n${noteBlock}\n\n` : ''}—— 附件2：我的修改稿（含直改） ——
${project.draftEdited || '（在此粘贴我的修改稿）'}`;
}


export const PREMISE_FOCUS_OPTIONS: { value: PremiseFocus; label: string; shortLabel: string; desc: string }[] = [
  { value: 'prep', label: '前期准备综合发散（默认）', shortLabel: '前期准备发散', desc: '多钩子与书名备选、世界底色方向、反套路与「前期准备待定问题清单」；主角与反派只给粗方向不锁死，不一次做完整个开题。' },
  { value: 'hooks', label: '只磨核心钩子与书名', shortLabel: '只磨钩子书名', desc: '集中头脑风暴 5～6 个不同气质的核心钩子与书名并横向对比，适合开题第一轮撞方向。' },
  { value: 'world', label: '重点磨世界底色与规则', shortLabel: '磨世界底色', desc: '对比 3 个世界底色与稀缺规则方案、代价与漏洞自查，为前期世界观准备攒素材。' },
  { value: 'curve', label: '磨情绪曲线与分卷雏形', shortLabel: '磨情绪与分卷雏形', desc: '基于正逆比例与花色缺失给出 2 套情绪驱动与粗分卷方向，暂不定稿。' },
  { value: 'full', label: '完整八节开题候选稿', shortLabel: '完整八节候选稿', desc: '一次性拿全套 8 节方案（钩子仍给 4 个备选，主角反派仍只给方向候选），适合准备较充分后做收敛比较。' },
];

/** 开题提示词：默认是「前期准备中的一轮探索」，支持聚焦单项，不一次强行完成全部立项 */
export function buildPremisePrompt(project: CreativeProject, spread: SpreadDef, cards: DrawnCard[]): string {
  const pattern = analyzePattern(spread, cards);
  const cardList = spread.positions.map((pos) => {
    const d = cards.find((c) => c.positionId === pos.id);
    if (!d) return `- ${cleanPos(pos.name)}：待抽`;
    const card = CARD_BY_ID.get(d.cardId)!;
    const arch = getArchetype(card, d.reversed);
    return `- ${cleanPos(pos.name)}：${card.name}（${d.reversed ? '逆位' : '正位'}）｜原型动作：${arch.action}｜直译误区（须避开）：${arch.trap}`;
  }).join('\n');

  const flawPos = spread.positions.find((p) => p.id === 'heroFlaw') || spread.positions.find((p) => /心结|缺陷|核心题眼/.test(p.name)) || spread.positions[0];
  const flawLabel = flawPos ? cleanPos(flawPos.name) : '核心题眼';
  const focus: PremiseFocus = project.premiseFocus || 'prep';

  const header = `我正在为一部长篇小说做「开题前期准备」，用塔罗引入意料之外的结构约束，打破 AI 写故事最容易滑向的平均套路。

【重要定位】这是前期准备中的一轮探索与头脑风暴，**不是最终立项合同**，我也不会在这一轮就确认开题完成。请不要一次把主角、反派、全书分卷和结局全锁死；请多给候选方向、指出取舍、列出需要我后续想清楚或查资料的待定问题。

【我脑子里的点子种子】${project.seedIdea.trim() || '（作者暂未写具体点子，可根据牌形提供反差强烈的方向供我选，不要替我锁定）'}
【题材 / 类型方向】${project.genreTags.length ? project.genreTags.join('、') : '（不限定，可由牌形建议，但须说明理由）'}
【我特别想避开的 AI 常见套路】${project.avoidTropes.trim() || '（默认避免：误会不沟通硬拖、天降金手指碾压、角色为推剧情强行降智、结尾强行大团圆和解、章章升华讲道理）'}
${project.bookTitle.trim() ? `【暂定书名/代号】${project.bookTitle.trim()}\n` : ''}${project.personaFlaw.trim() ? `【我已有的角色雏形/偏好（仅供参考，不代表锁定）】${project.personaFlaw.trim()}\n` : ''}${(project.premiseNotes || '').trim() ? `【我目前积累的开题准备笔记（重要：请优先结合这些素材与想法发散，不要无视或推翻其中已写思路）】\n${clipWithOmissionNote(project.premiseNotes, 2400, '开题前期准备笔记', 'premiseNotes', false)}\n\n` : ''}【我已锁定的底线（若有，不可违背）】
${numberedOr(project.ironRules, '暂无硬底线，由我先从你推荐的方案中挑选并修改')}
【边界线 boardline 倾向（未定稿前的初步想法）】
${lockSummary(project)}

${worldContextBlock(project)}我抽了一组「${spread.name}」牌阵：
${cardList}

【本地牌形结构初盘（供你校验，不必盲从）】
${pattern.summaryLines.map((s) => `- ${s}`).join('\n')}

请严格遵守：塔罗是灵感杠杆不是命运合同；牌面给的是原型张力而不是剧情剧本（严禁抽到死神就写死人、抽到圣杯八就写离家出走）；先看牌形结构与缺失，再把牌义映射到冲突张力；不吹捧牌阵准，不强行把所有牌圆成一句话鸡汤。先不要写正文，也不要写具体章节细纲。

【优先级约定】作者本轮特别要求 > 已锁定底线铁律 > 下方默认小节模板（三者冲突时按此顺序取舍）。`;

  const closingLine = '\n\n> 说明：本轮内容仅作前期准备与候选参考，不代表开题流程已完成。请由作者继续比较、补充准备笔记或发起下一轮聚焦讨论；只有作者主动确认拍板后才会进入分卷规划。';

  let body = '';
  if (focus === 'hooks') {
    body = `本轮聚焦「核心钩子与书名」专项头脑风暴，其它模块不要展开写（只在与钩子取舍有关处一句话带过）。请按以下结构输出：
## 1. 核心钩子候选（5～6 个方向明显不同的版本）
- 每个钩子 1～2 句话说清（谁、在什么反常处境下、必须做什么、最大阻碍或代价是什么）。
- 5～6 个钩子要在切入视角、题材卖点或情绪质地上拉开差异（如冷峻现实向、荒诞黑色幽默、高概念规则流、情感执念流、悬疑谜题流等，结合抽牌给出你认为合适的组合），不要只是同一句换同义词。
- 每个钩子下方附一行小字标注：「卖点：…｜主要俗套风险：…｜对接原型牌位：…」。
## 2. 书名候选（5～6 个不同气质）
- 按不同气质命名（如冷峻克制型、意象悬念型、口语钩子型、古雅/史诗型等），每个书名附一句「适配哪个钩子或气质」的说明。
## 3. 横向对比与反套路检查
- 用简短 Markdown 表格对比上述钩子：切入点新鲜感 / 与「想避开的套路」的冲突风险 / 后续长篇延展空间（每项 1 句话，别打分凑数）。
- 明确指出其中最容易滑向俗套的 1～2 个候选及其原因，并给出把它们改「偏」一点的具体改法。
## 4. 供作者挑选的下一步问题
- 不要替我拍板。列出 2～3 个能让我把范围进一步缩小的选择题（例如更想看哪类代价、更偏哪种读者期待），供我下一轮输入或抽牌聚焦。`;
  } else if (focus === 'world') {
    body = `本轮聚焦「世界底色与核心规则」专项准备，主角与反派不做具体人设设计。请按以下结构输出：
## 1. 世界底色方案对比（3 个有明显差异的方向）
- 每个方向用一两句话说清现实或架空底色，并给出这个世界**最硬的一条运行规则或稀缺约束**（必须带代价/稀缺性/执行者中的至少两项）。
- 每个方向再给一个能直接写进正文的物理细节（物件、货币、仪式、气味或日常规矩）和一个最容易被写滥的风险。
## 2. 牌形给的世界张力接口
- 结合正逆比例与花色构成，说明哪组牌支持哪个世界方向，以及「核心张力」牌位对应的核心矛盾怎么嵌入世界规则。
## 3. 规则漏洞与反套路自查
- 列出这 3 个世界方向各自最容易出现的 1～2 个设定漏洞或「为了主角开特例」的诱惑，给出提前堵洞的思路。
## 4. 前期准备待验证清单
- 列出 4 个建议作者定稿前先想清楚或去查证的问题（如经济/阶级成本是否成立、读者理解门槛、对标作品的差异点），附简短备选思路。`;
  } else if (focus === 'curve') {
    body = `本轮聚焦「情绪曲线、材质递变与分卷雏形」，只做粗骨架探索，不锁定最终分卷。请按以下结构输出：
## 1. 牌形驱动的情绪驱动方式判断
- 根据正逆比例、正逆位置曲线与花色构成/缺失，判断目前更偏「行动（权杖）/ 情绪（圣杯）/ 逻辑（宝剑）/ 实物与身体（星币）」中的哪种驱动，缺什么材质与感官抓手。
## 2. 两套情绪曲线候选（A / B 方向对比）
- 各给一句话情绪曲线走向 + 适合的主角行动节奏 + 首卷最容易写疲的地方。
## 3. 分卷雏形草案（3～5 卷，非定稿）
- 每卷给：暂定方向名、本卷核心动作（一句话，动作必须递进，不是原地重复误会）、建议边界线粗刻度（压什么信息到这卷）、计划补上的材质/花色。
## 4. 未定项与需要作者拍板的岔路
- 列出 3 个在正式分卷前必须先定的岔路问题（例如底牌早揭还是压到末卷、是否允许主角失败换轨），附 2 个可选倾向。`;
  } else if (focus === 'full') {
    body = `请按下面清晰的 Markdown 小节输出完整开题候选方案（每节具体、可核对、不空泛，但保持「候选稿」弹性，主角与反派只给方向不锁细节）：
## 1. 核心钩子（Logline）与书名候选
- 给出 **4 个不同气质、切入点有差异的核心钩子候选**（标明各自卖点与风险），以及 **4 个不同气质的书名候选**（可注明适配哪个钩子）。
## 2. 反套路破局点
- 说明这个故事最可能滑向的 2 个俗套方向是什么，牌形怎么帮我们绕开它们（明确对应我指定的「想避开的套路」）。
## 3. 主角与对立力量：仅原型张力方向（暂不细化人设）
- 结合「${flawLabel}」牌位原型，给出 2 组「主角表面想要/内心缺口 → 关键时刻可能怎样把好事办坏」的粗方向，以及 2 种对立力量/反派压力来源的粗方向（制度性、镜像性、资源性等）。
- **必须明确注明：主角姓名、具体人设细节、成长弧与反派设定全部留作后续专项细化，本轮不做锁定。**
## 4. 世界底色 / 现实规则一句话
- 给出 2 个备选：各用一两句话说清现实或架空底色，以及这个世界最硬的一条运行规则或稀缺约束。
## 5. 情绪曲线与材质递变（牌形驱动）
- 根据正逆比例与花色缺失说明情绪驱动方式（靠行动、情绪、逻辑还是实物）；缺失花色如何留给后续卷补齐（虚→实、热→冷等递变建议）。
## 6. 建议分卷骨架（3～5 卷，雏形非定稿）
- 用列表给出每一卷：卷名方向、本卷核心动作（一句话）、解锁信息（边界线粗刻度）、补上的材质/花色。动作要递进，不原地重复误会。
## 7. 建议边界线与结局留白方向
- 给出 3～5 条候选锁（名字锁 / 道具锁 / 心理刻度锁，注明大致压到第几卷）以及哪些真相适合永久留白。
## 8. 前期准备待定问题、风险自查与推荐组合
- 先列出 4 个开题前仍需作者准备或验证的待定问题（含主角/反派后置细化清单）；再列出 2～3 个最可能写崩的风险点与规避方法。
- 最后给出一个你**弱推荐**的起点组合供参考，并明确写一句：「以上仅为开题候选方案，供作者多轮比较、修改与前期准备；确认拍板后再进入分卷规划」。`;
  } else {
    // 默认 prep：前期准备综合发散
    body = `本轮做「前期准备综合发散」，请按以下结构输出（重点是给选择、留空间、列准备清单，而不是一次把全书写完定稿）：
## 1. 核心钩子候选（5 个不同气质版本）
- 给出 5 个切入点、题材重心或情绪气质明显不同的核心钩子（每个 1～2 句话），不要只给 1 个。
- 每个钩子附一行短注：「主打卖点｜最可能踩的俗套｜对应哪张牌位原型」。
## 2. 书名候选（5 个不同气质）
- 给出 5 个不同气质的书名候选（冷峻、意象、悬念、口语、史诗/古雅等可按故事适配），注明适配哪种气质的故事。
## 3. 反套路破局点
- 说明这类点子最容易滑向的 2 个俗套方向是什么，这次牌形能怎么帮我们绕开它们（明确对应我指定的「想避开的套路」）。
## 4. 世界底色与稀缺规则（2 个轻量方向）
- 给 2 个一句话世界底色方向，各配一条最硬的运行规则或稀缺约束（带代价或执行者），不要展开大段世界观百科。
## 5. 主角与反派：仅粗张力方向，不做细化（后续再专门准备）
- 对应「${flawLabel}」牌位原型，给 2 组「主角核心缺口 / 行动倾向」与「对立压力来源」的粗方向（一两句话即可）。
- 明确写一句：主角具体人设、姓名背景、反派动机细节都**留到后续专项准备阶段再细化**，本轮保持开放。
## 6. 前期准备清单（供作者后续逐项推进，本轮不替作者做完）
- 用复选清单形式列出 5～6 个「开题定稿前建议作者先做的前期准备工作」（例如：确定对标作品与差异点、打磨选定的 1～2 个钩子、专项细化主角心结与对立力量、验证世界规则漏洞、敲定边界线尺度），每项附一句「可以从哪入手」的具体建议。
## 7. 弱推荐起点（非定稿）
- 如果只建议先拿一个方向继续试错，你推荐上面哪几个元素的组合、为什么（3～4 句即可）；最后明确写一句：「以上仅为前期准备参考，开题尚未定稿，欢迎继续补充资料或多轮发散后再拍板」。`;
  }

  // 把作者本轮特别要求放到默认小节模板之后（最靠近生成位置的近因位），确保高优先级诉求不被模板格式淹没
  const extraBlock = (project.premiseExtraPrompt || '').trim()
    ? `\n\n【作者本轮特别要求（最高优先级：若与上方默认小节结构/侧重冲突，以本条为准；仍须遵守底线铁律）】\n${project.premiseExtraPrompt.trim()}`
    : '';

  return header + '\n\n' + body + extraBlock + closingLine;
}

/** 世界观六芒星专属提示词：按 worldMode 自动适配现实/类现实或架空幻想 */
export function buildWorldbuildingPrompt(project: CreativeProject, spread: SpreadDef, cards: DrawnCard[]): string {
  const pattern = analyzePattern(spread, cards);
  const mode = project.worldMode === 'realistic' ? 'realistic' : 'fantasy';
  const dims = getWorldDimensions(mode);
  const rows = dims.map((dim, idx) => {
    const pos = spread.positions.find((p) => p.id === dim.id) || spread.positions[idx];
    const d = cards.find((c) => c.positionId === dim.id);
    const note = (project.worldNotes[dim.id] || '').trim();
    let cardPart = '（该位置尚未抽牌，可纯按设定逻辑提案）';
    if (d) {
      const card = CARD_BY_ID.get(d.cardId)!;
      const arch = getArchetype(card, d.reversed);
      cardPart = `${card.name}（${d.reversed ? '逆位' : '正位'}）｜原型动作：${arch.action}｜避开直译：${arch.trap}`;
    }
    return `- ${dim.label}（六芒星位置：${pos ? pos.name.replace(/^\d+\s*/, '') : dim.shortLabel}；维度说明：${dim.hint}）
  抽牌：${cardPart}
  我已写的草稿：${note || '（暂无，请你提案）'}`;
  }).join('\n');

  const premiseBg = project.premiseSummary.trim()
    ? project.premiseSummary.trim().slice(0, 900)
    : (project.seedIdea.trim() || (project.premiseNotes || '').trim().slice(0, 600) || '（暂未填写具体点子，请结合牌形与题材标签推导现实底色）');

  if (mode === 'realistic') {
    return `我正在为一部长篇小说搭建「现实 / 类现实世界设定」（青春校园、都市生活、家庭或现实悬疑方向），用塔罗「六芒星」提供原型张力约束，但**所有设定都必须落回现实世界的日常规则、制度流程与真实空间，不写超自然力量**。请把六芒星七个位置当作七个现实维度来转译，而不是把牌面直译成桥段，也不要强行套用奇幻/魔法世界观模板。

【故事背景与点子（若已填）】
${premiseBg}
【题材标签】${project.genreTags.length ? project.genreTags.join('、') : '现实/青春/都市向（具体以我的点子为准）'}
【视角角色与人设偏好】${project.povCharacter || '未定'}｜${project.personaFlaw || '未定'}
【不可违背的剧情铁律（若有）】
${numberedOr(project.ironRules, '（暂无，可由现实规则约束反哺）')}

${worldContextBlock(project)}以下是我抽到的牌面原型张力与七维现实设定草稿：
${rows}

【牌形结构初盘（供参考）】
${pattern.summaryLines.map((s) => `- ${s}`).join('\n')}

【现实 / 类现实设定反套路要求】
1. **严禁超自然化**：不得出现魔法、异能、系统、修仙、灵力等设定（除非我在点子或人设里明确写了超现实元素）；牌面原型只用来映射「人物心理机制、关系张力或制度处境」（如抽到「力量」对应的是谁在学校/家庭里有话语权，而不是超能力）。
2. **每条规则必须带「代价 / 门槛 / 执行者」中的至少一项**：不要写悬浮口号，要写清谁在执行（班主任、教导处、家长、HR、宿舍管理员），违反或触碰的具体后果是什么。
3. **区分「台面上宣称的规则」与「实际运行的潜规则」**：例如校规写着「因材施教」，实际排座和培优资源全按考试名次分配；家里嘴上说「分数不重要」，饭桌上只问考第几名。让「核心动力—权力结构—矛盾压力」相互咬合，生成本书的核心冲突引擎。
4. **落到可写进正文的物理与生活细节**：作息时间几点几分、考试怎么排名与公布、课表与社团安排、教室/办公室/走廊/家附近的具体空间位置、用什么软件沟通（班级群禁言、私聊、小群）、一顿饭或一次通勤多少钱多少时间、穿什么校服或工服。禁止只写「压力很大」「人际关系复杂」这种抽象标签。
5. **尊重我已在上方填写的「七维草稿」与世界铁律**：在我草稿基础上深化补全，不要擅自推翻；若与铁律冲突请单独指出并给换解。

请按以下 Markdown 小节输出（标题请严格保持下面给出的标题文字，方便我一键识别填入设定面板；每节具体、可核对）：
## 1. 世界总纲
### 世界一句话底色与核心质感
（对应「世界总纲」，用一两句话说清这个现实环境表面倡导什么、实际运行什么，以及最抓人的生活质感；这一节正文请单独写一段 80 字以内的干净句子，方便直接复制或识别填入）
## 2. 七维设定深化（对应现实七维）
### 核心动力与稀缺资源
（运行逻辑 + 获取代价/门槛 + 正文可写的具体事实细节）
### 组织与权力结构
（正式层级与关键执行者 + 台面规则与潜规则对比 + 谁能卡住主角脖子 + 物理细节）
### 空间与场景地图
（3～5 个核心场景的分布与空间限制、哪里能独处哪里会被看见、不同阶层空间如何分隔 + 物理细节）
### 日常节律与群体文化
（具体作息时间表、考试/工作节奏、同辈圈层规矩与流行话术、手机与群聊习惯 + 正文可直接引用的细节）
### 现实矛盾与压力源
（结构性压力与最可能引爆的事件导火索，哪个群体最先被挤压 + 物理细节）
### 价值观与心理禁忌
（人们普遍默认信奉的道理、绝对不能当众戳破或违背的禁忌、触碰后的羞耻感或代价 + 物理细节）
### 核心张力
（把上面六角拧成一股绳的现实核心矛盾，以及与主角缺陷/心结的最佳接口）
## 3. 建议世界铁律
- 给出 5 条可直接复制进「世界铁律与禁忌」的短句（现实制度与人物行为硬约束，写正文时绝不能违背，每行一条）。
## 4. 专有名词与术语表候选
- 给出 8～12 个真实自然、不网文化不悬浮的场景与制度名词（学校/机构名、班级或部门名、考试/制度名、关键场所或物品名），每条注明用途，避免网文烂大街重名。
## 5. 设定冲突自查与留白建议
- 找出以上七维之间最可能互相打架、不符合现实常识或写到后卷圆不回来的 3 个隐患，给出修补建议；指出 1～2 个「先留白、后文再揭」的现实人物或制度空白点。不要写正文，也不要写章节细纲。`;
  }

  return `我正在为小说《${project.bookTitle || '（未命名）'}》搭建「架空 / 幻想世界观设定」，用了「世界观六芒星」（力量本源、权力制度、地理资源、日常民俗、冲突裂缝、信仰代价 + 中心核心张力，共 7 张）。请把塔罗原型张力转译成自洽的世界运行规则，而不是把牌面直译成具体桥段。

【我的故事/立项背景（若已填）】
${premiseBg}
【视角角色与人设偏好】${project.povCharacter || '未定'}｜${project.personaFlaw || '未定'}
【不可违背的剧情铁律（若有）】
${numberedOr(project.ironRules, '（暂无，可由世界观约束反哺）')}

${worldContextBlock(project)}以下是我抽到的六芒星牌面与已写设定草稿：
${rows}

【牌形结构初盘（供参考）】
${pattern.summaryLines.map((s) => `- ${s}`).join('\n')}

【设定反套路要求】
1. 每条规则必须带「代价 / 稀缺性 / 执行者」中的至少一项，严禁无代价万能魔法、人人喊打的纸片反派制度、只为了主角装酷存在的设定。
2. 区分「官方宣称的规则」与「实际运行的潜规则」，让「力量本源—权力制度—冲突裂缝」之间能相互咬合，直接生成本书的矛盾引擎。
3. 每个维度都要给出至少 1 个能直接写进正文的物理细节（吃什么、用什么钱、身上带什么物件、过门要行什么礼），禁止只写抽象名词。
4. 尊重我已在上方填写的「七维草稿」与世界铁律，在我草稿基础上深化补全，不要擅自推翻；若与铁律冲突请单独指出并给换解。

请按以下 Markdown 小节输出（标题请严格保持下面给出的标题文字，方便我一键识别填入设定面板；每节具体、可核对）：
## 1. 世界总纲
### 世界一句话底色与核心质感
（对应「世界总纲」，单独写一段 80 字以内的干净句子，方便直接识别填入）
## 2. 七维设定深化（对应六芒星七格）
### 力量本源
（运行法则 + 使用代价 + 正文可写的物理细节）
### 权力制度
（谁掌权、分配逻辑、官方话术与潜规则 + 物理细节）
### 地理资源
（版图、关键地形/通道、最稀缺的资源 + 物理细节）
### 日常民俗
（普通人怎么吃饭/居住/节庆/娱乐，底层与上层差异 + 物理细节）
### 冲突裂缝
（结构性不公与定时炸弹，哪个群体最先被挤压 + 物理细节）
### 信仰代价
（人们信什么、什么绝对禁忌、触碰禁区的后果 + 物理细节）
### 核心张力
（把上面六角拧成一股绳的世界核心矛盾，以及与主角缺陷的最佳接口）
## 3. 建议世界铁律
- 给出 5 条可直接复制进「世界铁律与禁忌」的短句，写正文时绝不能违背，每行一条。
## 4. 专有名词与术语表候选
- 给出 8～12 个风格统一、好记不拗口的专有名词（地名、力量体系名、货币/凭证、关键组织、称号），每条注明用途，避免网文烂大街重名。
## 5. 设定冲突自查与留白建议
- 找出以上七维之间最可能互相打架或写到后卷圆不回来的 3 个隐患，给出修补建议；指出 1～2 个「先留白、后文再揭」的设定空白点。不要写正文。`;
}

/** 导出世界观设定卡（纯人定稿与笔记，不含未整理 AI 说明；标题随模式适配） */
export function formatWorldbuildingCard(project: CreativeProject): string {
  const dims = getWorldDimensions(project.worldMode);
  const lines: string[] = [
    `# 《${project.bookTitle || '未命名作品'}》世界观设定卡（${project.worldMode === 'realistic' ? '现实/类现实' : '架空幻想'}）`,
    '',
    `整理时间：${new Date().toLocaleString('zh-CN')}`,
    '',
    '## 一、世界总纲',
    '',
    project.worldOverview.trim() || '（待定）',
    '',
    '## 二、七维设定定稿',
    '',
  ];
  for (const d of dims) {
    lines.push(`### ${d.label}`, '', (project.worldNotes[d.id] || '').trim() || '（待定）', '');
  }
  lines.push('## 三、世界铁律与禁忌', '', project.worldTaboos.trim() || '（待定）', '');
  lines.push('## 四、专有名词与术语表', '', project.worldGlossary.trim() || '（待定）', '');
  return lines.join('\n');
}
