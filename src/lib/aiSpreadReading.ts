/**
 * 占卜牌阵本体 · API 解析提示词构建（纯函数）
 * - 把当前牌阵结构、主题问题、正逆位/元素统计、每个牌位的牌面信息（含牌意/关键词/占星/主题视角）整理成结构化提示词；
 * - 未翻开与未抽取的牌位显式标注，防止模型编造牌面；
 * - 支持初次解析风格/篇幅预设与自包含追问提示词。
 */
import type { DrawnCard, SpreadDef, TopicId } from '@/types/tarot';
import { CARD_BY_ID, getTopicInsight } from '@/data/cards';
import { TOPICS } from '@/data/spreads';
import type { CreativeProject } from '@/types/creative';
import { getArchetype } from '@/data/archetypes';
import { analyzePattern, getCandidateDirections } from './creationAnalysis';
import { getWorldDimensions } from './worldDimensions';
import { worldContextBlock } from './creativePrompts';

export type SpreadAiMode = 'fortune' | 'creation';
export type SpreadAiStyle = 'full' | 'emotion' | 'decision' | 'archetype' | 'direct' | 'origin' | 'character' | 'conflict' | 'plot' | 'pitfall';
export type SpreadAiLength = 'brief' | 'standard' | 'deep';

export const SPREAD_AI_STYLES: { id: SpreadAiStyle; label: string; hint: string }[] = [
  { id: 'full', label: '综合全景', hint: '牌阵格局、牌位串联故事线、核心课题与落地建议' },
  { id: 'emotion', label: '情感与关系', hint: '侧重双方心理动力、需求错位、未说出口的话与关系节奏' },
  { id: 'decision', label: '抉择与行动', hint: '侧重选项利弊代价、风险时机、可执行步骤与止损信号' },
  { id: 'archetype', label: '心灵原型', hint: '侧重荣格原型、潜意识投射、阴影整合与元素/占星象征' },
  { id: 'direct', label: '犀利直断', hint: '少套话不哄人，直接点破牌面最扎心的矛盾、逃避点与真话' },
];

export const CREATION_SPREAD_AI_STYLES: { id: SpreadAiStyle; label: string; hint: string }[] = [
  { id: 'origin', label: '原型映射', hint: '材质驱动力 + 逐牌位 A/B 原型深化 + 跨牌冲突链 + 铁律自查与拍板建议' },
  { id: 'character', label: '人物心结', hint: '深挖角色欲望、恐惧、防御补偿与动作错位，避免角色变提线木偶' },
  { id: 'conflict', label: '冲突关系', hint: '侧重多方目标碰撞、群像对手盘、误会与信息差的递进升级' },
  { id: 'plot', label: '节拍悬念', hint: '侧重起承转合推进、转折钩子设计、伏笔埋设与回收时机' },
  { id: 'pitfall', label: '避坑反套路', hint: '专挑这组牌最容易写俗、写平、写崩的地方，给出替代走法' },
];

export function getSpreadAiStyles(mode: SpreadAiMode) {
  return mode === 'creation' ? CREATION_SPREAD_AI_STYLES : SPREAD_AI_STYLES;
}

export const SPREAD_AI_CREATION_SYSTEM_PROMPT = `你是一位精通塔罗原型与长篇小说结构的人机协作创作编辑。请用中文帮作者解读这一局创作牌阵。

创作准则（严格遵守方法论）：
1. 牌是「心理机制与原型张力」的镜子，不是事件剧本：不要把牌面直译成「今天遇到一场车祸」之类的外部桥段，也不要把玄学宿命写进正文。重点读人物欲望、恐惧、防御补偿、关系张力与叙事节拍。
2. 逆位是宝藏而非坏牌：逆位在创作中常意味着受阻、内化、阴影浮现、过度补偿或延迟爆发的心理能量，是天然的戏剧摩擦与人物复杂性来源。
3. 区分「顺原型动作 A」与「防御补偿错位 B」：A 让人物顺着内在驱力行动；B 让人物嘴上/表面上做相反的动作来掩饰或补偿同一种压力（表里错位最出戏）。作者已经拍板【人已拍板】的牌位，优先围绕该方向深化并点出它的写法边界，不擅自替他改拍；未拍板的给出 A/B 对比供选。
4. 铁律与边界线优先：严格遵守给出的【大纲铁律】【边界线 boardline / 知情锁】【世界观铁律与定稿设定】，绝不安排提前解锁或提前说破的信息。若某张牌的最顺直觉解读会撞铁律，明确指出并提供不撞铁律的换解。
5. 拒绝提线木偶与原地误会：角色的每个动作都要能从其欲望/心结/防御机制里长出来；分阶段推进要有信息与动作增量，不能靠角色反复不长嘴、重复误会拖戏。允许并主动提供「反直觉但自洽」或「永久留白」的选项。
6. 事实边界与排版：只解读已翻开的牌，绝不编造未翻开或未抽取牌位的牌名；输出干净中文 Markdown，用指定的 ## 标题分节，不写客套话与自我介绍。若当前是世界观六芒星且世界模式为现实/类现实，一切映射严禁超自然化，必须落到制度、作息、空间与群体文化。`;

export const SPREAD_AI_LENGTHS: { id: SpreadAiLength; label: string; target: string }[] = [
  { id: 'brief', label: '精简速读', target: '全文控制在 600～900 字，抓主线、少铺陈' },
  { id: 'standard', label: '标准详读', target: '全文约 1300～2000 字，主要牌位逐一有具体解读并互相串联' },
  { id: 'deep', label: '深度长文', target: '全文 2500 字以上，逐位深挖 + 跨牌呼应 + 多层行动建议，结构完整写透' },
];

export const SPREAD_AI_SYSTEM_PROMPT = `你是一位经验丰富、兼具韦特塔罗传统功底与心理咨询素养的解读者。请用中文为用户解读牌阵。

解读准则：
1. 紧扣「牌位含义 + 正逆位 + 牌与牌之间的位置关系」解读，不要把每张牌孤立地背一遍词典牌意；要写出牌位之间的因果、递进、反差、呼应与能量流动（如从过去到未来的转向、阻碍位与建议位的对话、两张同花色或同元素牌的叠加/冲突）。
2. 结合整体统计看格局：正逆位比例反映顺流还是阻力内省，大小阿尔卡那占比反映课题深度，火水土风四元素看行动力、情绪、思维与现实落地的偏科与缺失（缺失元素代表被忽略或需要补足的能量，灵元素大阿卡那可说明精神课题）。
3. 尊重事实边界：只解读用户已翻开的牌，绝不编造未翻开或未抽取牌位的牌名；若用户没写具体问题，按主题给出开放式解读并说明这一点。
4. 态度真诚清晰、有洞察力但不宿命论：塔罗呈现的是当前能量趋势与心理投射，不是不可改变的判决。避免「必死」「大凶」「注定离婚/破产」等恐吓性断言，也避免空泛正确的废话（如「只要努力就会成功」）。指出风险时同时给出化解或调整方向。
5. 具体落地：建议要落到现实可执行的动作、沟通话术或观察信号上，而不是只喊口号。涉及医疗、法律、重大投资等重大现实决策时，提醒结合专业意见与现实信息判断。
6. 排版使用干净的中文 Markdown（按要求的 ## 标题分节，善用加粗与短列表），不要输出与解读无关的自我介绍或免责声明套话段落。`;

export interface SpreadAiInput {
  spread: SpreadDef;
  cards: DrawnCard[];
  topic: TopicId;
  question: string;
  optionA?: string;
  optionB?: string;
  optionC?: string;
  style: SpreadAiStyle;
  length: SpreadAiLength;
  extraContext?: string;
  mode?: SpreadAiMode;
  project?: CreativeProject | null;
}

function styleGuidance(style: SpreadAiStyle): string {
  switch (style) {
    case 'emotion':
      return '本轮侧重「情感与关系动力」：深入拆解当事人的感受、期待、防备与未说出口的需求；若涉及两人关系，注意区分「我方投射」与「对方真实位置」的牌位差异；单人也适用时聚焦内在情感需求与亲密关系模式。';
    case 'decision':
      return '本轮侧重「抉择与行动策略」：把各条路径的过程与结果牌对比清楚，指出每条路的隐性代价、时间窗口与可控变量，最后给出清晰的决策条件清单（出现什么信号选哪条路）。';
    case 'archetype':
      return '本轮侧重「心灵原型与象征」：结合韦特牌图像意象（人物姿态、颜色、符号）、占星对应、四元素与荣格原型（如人格面具、阴影、阿尼玛/阿尼姆斯、自性化课题）做深入象征解读，再落回用户的现实处境。';
    case 'direct':
      return '本轮风格「犀利直断」：语气直接坦诚、少说安慰性套话，第一段就点破最扎心的真相与核心逃避点；指出用户可能自欺或反复内耗的地方，但批评要对事不对人、给出路，不做恐吓式断言。';
    default:
      return '本轮风格「综合全景」：兼顾牌阵整体格局、牌位故事线、心理动力与现实落地建议，平衡全面与重点。';
  }
}

function lengthGuidance(length: SpreadAiLength): string {
  return SPREAD_AI_LENGTHS.find((l) => l.id === length)?.target || SPREAD_AI_LENGTHS[1].target;
}


function creationStyleGuidance(style: SpreadAiStyle): string {
  switch (style) {
    case 'character':
      return '本轮侧重「人物心结与动作错位」：把每张牌映射成人物最隐秘的欲望/恐惧如何在压力下变成具体动作或口癖，重点对比 A 顺原型与 B 防御错位的表演差异，给 1～2 个能让读者心疼又不洗白的外化细节。';
    case 'conflict':
      return '本轮侧重「冲突与关系张力」：分析牌位之间谁在逼谁、谁的信息比对方少、哪里形成权力/情感不对等；若适用群像牌阵（如九宫格），指出各角色原型之间的咬合、结盟与背叛张力点。';
    case 'plot':
      return '本轮侧重「节拍与悬念节奏」：关注动作升级、信息释放的顺序、伏笔的埋设与回收刻度、章末钩子的物理落点；指出哪些牌位适合用实物/动作收尾，哪些适合心理暗涌。';
    case 'pitfall':
      return '本轮风格「避坑与反套路体检」：毫不客气地指出这组牌最容易诱导作者写出的 2～3 个俗套剧情（或人设写崩点），说明为什么俗，再借用牌里的防御错位/逆位能量给出绕开俗套的替代走法。';
    default:
      return '本轮风格「原型映射（标准工作流）」：完整给出材质驱动力判断、逐牌位 A/B 原型映射深化、跨牌冲突链、铁律自查与推荐拍板组合。';
  }
}

function creationLengthGuidance(length: SpreadAiLength): string {
  if (length === 'brief') return '全文 700～1000 字，只抓核心张力与最推荐的 1 套方向组合';
  if (length === 'deep') return '全文 2500 字以上，每个牌位都把 A/B 两条路写出具体场景动作差异与跨牌联动方案';
  return '全文约 1400～2200 字，逐牌位给出 A/B 对比与具体动作映射，并串联整体冲突链';
}

function buildCreationProjectBlock(project: CreativeProject): string {
  const stageLabel = project.creativeStage === 'volume' ? '② 分卷规划' : project.creativeStage === 'chapter' ? '③ 分章创作' : '① 开题立项（前期准备）';
  const lines: string[] = [
    `- 当前作品：《${project.bookTitle || '未命名作品'}》；当前阶段：${stageLabel}${project.genreTags.length ? `；题材标签：${project.genreTags.join('、')}` : ''}`,
    `- 点子种子：${project.seedIdea.trim() || '（未填）'}`,
    `- 视角角色 / 人设缺陷：${project.povCharacter.trim() || '（未填）'} ｜ ${project.personaFlaw.trim() || '（未填）'}`,
  ];
  if (project.premiseSummary.trim()) lines.push(`【已拍板全书立项骨架（定稿，不得推翻）】\n${project.premiseSummary.trim().slice(0, 1500)}`);
  if (project.creativeStage === 'premise' && (project.premiseNotes || '').trim()) lines.push(`【开题前期准备笔记（素材积累，非定稿）】\n${(project.premiseNotes || '').trim().slice(0, 1000)}`);
  if (project.volumeGoal.trim() || project.volumeOutline.trim()) lines.push(`【本卷规划】目标任务：${project.volumeGoal.trim() || '未定'}\n已拍板本卷走法：${project.volumeOutline.trim() || '（尚未拍板）'}`.slice(0, 1200));
  if (project.creativeStage === 'chapter') {
    lines.push(`【本章任务与信息上限】章号：${project.chapterNum || '未定'}；本章任务：${project.chapterTask.trim() || '（未填）'}\n- 本章已知信息：${project.knownInfo.trim() || '（未填）'}\n- 本章未知/不可提前说破信息：${project.unknownInfo.trim() || '（未填）'}`.slice(0, 1000));
  }
  const ruleLines = project.ironRules.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 15);
  lines.push(`【已锁定大纲铁律（不可违反）】\n${ruleLines.length ? ruleLines.map((l, i) => `${i + 1}. ${l}`).join('\n') : '（暂未填写大纲铁律，仍须保持人设自洽与因果合理）'}`);

  const lockLines: string[] = [];
  project.spoilerLines.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).forEach((l) => lockLines.push(l));
  (project.infoLocks || []).forEach((l) => lockLines.push(`【${l.kind}】${l.content}（计划解锁：${l.unlockAt || '未定，当前严禁触碰'}）`));
  lines.push(`【边界线 boardline 与知情锁（严禁提前越界说破）】\n${lockLines.length ? lockLines.map((l, i) => `${i + 1}. ${l}`).join('\n') : '（未单列边界线，但请保持信息克制，不提前替角色说出全部真相）'}`);

  const wCtx = worldContextBlock(project).trim();
  if (wCtx) lines.push(wCtx.slice(0, 3000));
  return lines.join('\n\n');
}

function buildCreationPositionsBlock(input: SpreadAiInput): string {
  const { spread, cards, project } = input;
  const dims = getWorldDimensions(project?.worldMode === 'realistic' ? 'realistic' : 'fantasy');
  const lines: string[] = [];
  spread.positions.forEach((pos, idx) => {
    const d = cards.find((c) => c.positionId === pos.id);
    const dimNote = spread.id === 'worldbuilding' && dims[idx]
      ? `（对应世界模式维度：${dims[idx].label}）`
      : '';
    if (!d) {
      lines.push(`${idx + 1}. 牌位「${pos.name}」（创作含义：${pos.hint}）${dimNote} —— 尚未抽取，请忽略此位。`);
      return;
    }
    if (!d.revealed) {
      lines.push(`${idx + 1}. 牌位「${pos.name}」（创作含义：${pos.hint}）${dimNote} —— 已抽牌但未翻开，注明待揭晓即可，绝对不要猜测牌名。`);
      return;
    }
    const card = CARD_BY_ID.get(d.cardId);
    if (!card) return;
    const arch = getArchetype(card, d.reversed);
    const dirs = getCandidateDirections(card.id, d.reversed);
    const chosen = project?.choices?.[pos.id];
    const chosenText = chosen
      ? `【人已拍板：${chosen}】${dirs.find((x) => x.key === chosen)!.text}（优先沿此方向深化，给出具体场景动作与边界提醒）`
      : `【人尚未拍板】候选 A（顺原型动作）：${dirs[0].text}；候选 B（防御补偿错位）：${dirs[1].text}（请对比两者的戏剧效果供作者选）`;
    lines.push(
      `${idx + 1}. 牌位「${pos.name}」（创作含义：${pos.hint}）${dimNote}`,
      `   - 牌面：${card.name}（${card.enName}）· ${d.reversed ? '逆位（受阻/内化/阴影/错位）' : '正位（外显/顺流）'}｜${card.arcanaLabel}｜关键词：${(d.reversed ? card.rev.keywords : card.up.keywords).join('、')}`,
      `   - 原型动作：${arch.action}`,
      `   - 防御补偿视角：${arch.defensive}`,
      `   - 直译误区（必须避开）：${arch.trap}`,
      `   - ${chosenText}`,
    );
  });
  return lines.join('\n');
}

function buildCreationSpreadAiPrompt(input: SpreadAiInput): string {
  const { spread, cards, style, length, extraContext, project } = input;
  const allRevealed = spread.positions.every((p) => cards.some((c) => c.positionId === p.id && c.revealed));
  const pattern = analyzePattern(spread, cards);
  const isWorld = spread.id === 'worldbuilding';
  const wbModeLine = isWorld && project
    ? (project.worldMode === 'realistic'
      ? '- 当前世界观模式：现实 / 类现实（七维映射必须落在现实制度、空间限制、作息文化、利益与压力规则上，严禁魔法/超自然设定）\n'
      : '- 当前世界观模式：架空 / 幻想（重点给出力量法则代价、稀缺资源、权力制度与信仰禁忌之间的自洽咬合）\n')
    : '';

  const structureBlock = isWorld
    ? `## 世界底色一句话
用一两句话概括这七张牌共同指向的世界灵魂气质与最硬的运行约束（与当前世界模式匹配）。

## 七维咬合与制度张力
把已翻开的维度串起来，指出力量/资源、权力制度、日常文化、裂缝与信仰代价之间如何互相支撑或互相撕扯，避免七个设定各自孤立。

## 逐维具体设定建议
逐一解读已翻开牌位的维度映射（可用加粗牌位名+维度名），每个维度给出 1 个具体可落地的设定细节与 1 个禁忌/代价，避开直译误区。未翻开的维度简单标待揭晓。

## 现实缝隙与主角接口
指出这个世界的结构性矛盾最容易卡在哪类人身上，以及它与主角心结/核心缺陷的最佳故事接口。

## 世界铁律与风险自查
列出 4～6 条可直接写入「世界铁律与禁忌」的硬规则候选（每行一条短句），并自查是否违背了已有世界观铁律或模式约束。`
    : `## 牌形一句话定性
用 1～2 句不绕弯的话点破这组牌对当前创作任务最核心的原型张力（不要写玄学运势口吻）。

## 材质与驱动力判断
结合花色驱动与缺失材质、正逆比，说明这个单元主要靠「行动 / 情绪 / 逻辑 / 实物」哪种材质往前推；缺失材质建议当场补一个抓手，还是刻意留作后续单元/卷的质感递变（虚→实、热→冷等）。

## 牌位原型映射（A/B 深化）
逐一解读已翻开的牌位（可用加粗标出牌位名、牌名正逆位与当前拍板状态）：把原型动作转成可写的具体人物动作或场景张力，说明 A 顺原型与 B 防御错位各自的戏肉与写偏风险，避开直译误区。人已拍板的方向重点深化。未翻开牌位只标待揭晓。

## 跨牌位冲突链与节奏
把牌位连成一条推进链条：指出冲突从哪里起火、在哪张牌处最容易原地重复误会、靠哪张牌完成真正的升级或转折（世界/群像类牌阵则写维度或角色间的张力咬合）。

## 铁律与边界线风险自查
逐条核对上述映射会不会撞【大纲铁律】【边界线 boardline / 知情锁】【世界铁律】，或提前泄露被锁信息；列出具体风险点与安全的替代写法（允许「永久留白」的选项）。

## 推荐拍板组合与下一步
给出一套你推荐的拍板组合（明确列出各牌位建议选 A 还是 B 及一句话理由，或世界观里最稳的一组核心约束），说明整套组合怎样服务主角心结推进；最后写一句「以上映射供作者拍板修改，拍板后再进入下一步」。`;

  return `请帮作者用「创作原型视角」解读下面这一局塔罗牌阵，用于小说创作启发与结构约束，而不是现实占卜算命。

【牌阵与本轮创作聚焦】
- 牌阵：${spread.name}（${spread.subtitle}）—— ${spread.description}
- 本轮定位：${isWorld ? '世界观设定原型映射' : '小说创作原型解牌（心理机制与动作张力）'}
${wbModeLine}- 当前翻开状态：${allRevealed ? '全部牌位已翻开，可做完整映射' : '部分牌位未翻开或未抽取，仅基于已翻开的牌解读，严禁编造未翻开牌名'}
${extraContext?.trim() ? `- 作者本轮特别补充要求：${extraContext.trim()}\n` : ''}
【作品上下文与已锁定约束（最高优先级）】
${project ? buildCreationProjectBlock(project) : '（未提供项目上下文，请按通用原型映射原则解读并保持人设自洽。）'}

【牌形结构初盘（材质与节奏数据）】
${pattern.summaryLines.map((l) => `- ${l}`).join('\n')}

【各牌位原型动作、防御错位与候选方向】
${buildCreationPositionsBlock(input)}

【本轮解读要求】
- ${creationStyleGuidance(style)}
- 篇幅与深度：${creationLengthGuidance(length)}。
- 语言要像个懂行的编剧/编辑跟作者聊戏：具体、有画面、能直接启发动作与场景；少背牌义术语，多写「这个心理机制在戏里会变成什么动作、什么话、什么代价」。

【输出结构（请严格使用以下 Markdown 二级标题分节）】
${structureBlock}`;
}

export function buildSpreadStatsBlock(spread: SpreadDef, cards: DrawnCard[]): string {
  const revealed = cards.filter((c) => c.revealed);
  const drawnIds = new Set(cards.map((c) => c.positionId));
  const totalPositions = spread.positions.length;
  if (revealed.length === 0) return `牌位总数 ${totalPositions}，当前尚未翻开任何牌。`;

  const up = revealed.filter((c) => !c.reversed).length;
  const rev = revealed.length - up;
  const upRatio = Math.round((up / revealed.length) * 100);
  const major = revealed.filter((c) => CARD_BY_ID.get(c.cardId)?.arcana === 'major').length;
  const minor = revealed.length - major;
  const el: Record<string, number> = { 火: 0, 水: 0, 风: 0, 土: 0, 灵: 0 };
  const suits: Record<string, number> = {};
  for (const d of revealed) {
    const c = CARD_BY_ID.get(d.cardId);
    if (!c) continue;
    el[c.element] = (el[c.element] || 0) + 1;
    const suitLabel = c.arcana === 'major' ? '大阿尔卡那' : c.arcanaLabel;
    suits[suitLabel] = (suits[suitLabel] || 0) + 1;
  }
  const missingEl = (['火', '水', '风', '土'] as const).filter((k) => el[k] === 0);
  const unrevealedDrawn = cards.filter((c) => !c.revealed).length;
  const emptySlots = totalPositions - drawnIds.size;

  // 1～2 张小牌阵不展开四元素配比统计，避免把两张牌硬讲成大格局套话
  if (totalPositions <= 2) {
    return `- 牌位总数：${totalPositions}；已翻开 ${revealed.length} 张（正位 ${up} 张 / 逆位 ${rev} 张）${unrevealedDrawn || emptySlots ? `；未翻开/未抽 ${unrevealedDrawn + emptySlots} 个牌位` : ''}（1～2 张小牌阵聚焦牌面本身与位置关系，无需大篇幅四元素统计）`;
  }

  const lines = [
    `- 牌位总数：${totalPositions}；已翻开 ${revealed.length} 张（正位 ${up} 张 / 逆位 ${rev} 张，正位占比 ${upRatio}%）；未翻开已抽牌 ${unrevealedDrawn} 张；空牌位未抽取 ${emptySlots} 个`,
    `- 大小阿尔卡那：大阿尔卡那 ${major} 张 / 小阿尔卡那 ${minor} 张`,
    `- 四元素与灵元素分布：火 ${el['火']}、水 ${el['水']}、风 ${el['风']}、土 ${el['土']}、灵 ${el['灵']}${missingEl.length ? `（四元素中缺失：${missingEl.join('、')}）` : '（四元素俱全）'}`,
    `- 花色/牌组分布：${Object.entries(suits).map(([k, v]) => `${k} ${v}`).join('、')}`,
  ];
  return lines.join('\n');
}

export function buildSpreadPositionsBlock(input: SpreadAiInput): string {
  const { spread, cards, topic } = input;
  const lines: string[] = [];
  spread.positions.forEach((pos, idx) => {
    const d = cards.find((c) => c.positionId === pos.id);
    if (!d) {
      lines.push(`${idx + 1}. 牌位「${pos.name}」（含义：${pos.hint}）—— 尚未抽取，请忽略此位，不要解读或编造。`);
      return;
    }
    if (!d.revealed) {
      lines.push(`${idx + 1}. 牌位「${pos.name}」（含义：${pos.hint}）—— 已抽牌但牌背朝上未翻开，请在解读中注明此位暂未揭晓，绝对不要猜测牌名。`);
      return;
    }
    const card = CARD_BY_ID.get(d.cardId);
    if (!card) return;
    const info = d.reversed ? card.rev : card.up;
    const ti = getTopicInsight(card, d.reversed, topic);
    const choiceNote = spread.id === 'choice'
      ? (pos.id.startsWith('a') ? '【属于选项 A 路径】' : pos.id.startsWith('b') ? '【属于选项 B 路径】' : '')
      : spread.id === 'triChoice'
        ? (pos.id.startsWith('a') ? `【属于选项 A：${input.optionA?.trim() || '选项 A'}】` : pos.id.startsWith('b') ? `【属于选项 B：${input.optionB?.trim() || '选项 B'}】` : pos.id.startsWith('c') ? `【属于选项 C：${input.optionC?.trim() || '选项 C'}】` : '')
        : '';
    lines.push(
      `${idx + 1}. 牌位「${pos.name}」（位置含义：${pos.hint}）${choiceNote}`,
      `   - 牌面：${card.name}（${card.enName} · ${card.roman}）｜${d.reversed ? '逆位 ↓' : '正位 ↑'}｜${card.arcanaLabel}｜元素：${card.element}｜占星/行星对应：${card.astro || '无'}`,
      `   - 关键词：${info.keywords.join('、')}`,
      `   - 牌意：${info.text}`,
      `   - 行动建议：${info.advice}`,
    );
    if (ti && ti.trim() && ti.trim() !== info.advice.trim()) {
      lines.push(`   - 主题视角补充：${ti}`);
    }
  });
  return lines.join('\n');
}

export function buildSpreadAiPrompt(input: SpreadAiInput): string {
  if (input.mode === 'creation') return buildCreationSpreadAiPrompt(input);
  const { spread, topic, question, optionA, optionB, optionC, style, length, extraContext } = input;
  const topicName = TOPICS.find((t) => t.id === topic)?.name ?? '综合';
  const cleanQ = question.trim();
  const allRevealed = spread.positions.every((p) => input.cards.some((c) => c.positionId === p.id && c.revealed));

  return `请为用户解读下面这一局塔罗牌阵。

【牌阵信息】
- 牌阵：${spread.name}（${spread.subtitle}）
- 牌阵用途：${spread.description}
- 适合问题：${spread.bestFor}
- 主题分类：${topicName}
- 求问者的问题：${cleanQ ? `「${cleanQ}」` : '（用户未填写具体问题，请围绕「' + topicName + '」主题与牌面能量给出开放式解读）'}
${spread.id === 'choice' ? `- 抉择选项定义：A = ${optionA || '选项 A'}；B = ${optionB || '选项 B'}（请围绕这两个具体选项对比解读）\n` : ''}${spread.id === 'triChoice' ? `- 三择一选项定义：A = ${optionA || '选项 A'}；B = ${optionB || '选项 B'}；C = ${optionC || '选项 C'}（请围绕这三个具体选项对比各自的起步条件、过程代价与最终结果，不要只按 A/B/C 代号空谈）\n` : ''}${extraContext?.trim() ? `- 求问者补充的现实背景 / 特别关注：${extraContext.trim()}\n` : ''}- 当前翻开状态：${allRevealed ? '全部牌位已翻开，可做完整牌阵解读' : '部分牌位尚未翻开或未抽取，仅基于已翻开的牌解读，严禁编造未翻开的牌'}

${spread.positions.length <= 2 ? '【已翻牌正逆概况（小牌阵简表）】' : '【整体能量与元素统计】'}
${buildSpreadStatsBlock(spread, input.cards)}

【各牌位抽牌详情（已按牌阵牌位顺序排列）】
${buildSpreadPositionsBlock(input)}

【本轮解读要求】
- ${styleGuidance(style)}
- 篇幅与深度：${lengthGuidance(length)}。
- 请务必结合上面给出的具体牌意、关键词、正逆位与位置含义进行推演，可以引用牌面细节，但不要整段照抄字典原文；多写「为什么在这个位置这张牌意味着这件事」以及「它与前后/对宫牌位如何互相影响」。

【输出结构（请严格使用以下 Markdown 二级标题分节）】
${spread.positions.length <= 2 ? `## 一句话核心讯息
用 1～2 句有穿透力、不绕弯的话点破这局牌最核心要传达的信息。

## 牌位对照与核心矛盾
紧扣这 ${spread.positions.length} 张牌的正逆位含义与牌位职责展开（两张牌重点写两者的呼应、冲突或拉扯），不展开大篇幅四元素配比统计。

## 核心张力与隐藏盲点
指出求问者当前最容易忽略的矛盾、自欺点或潜在资源（结合补充背景，如有）。

## 行动建议与观察信号
给出 2～3 条具体可执行的建议（能落到动作或话术层面），并列出 1～2 个现实里值得留意的验证信号。` : `## 一句话核心讯息
用 1～2 句有穿透力、不绕弯的话点破这局牌最核心要传达的信息。

## 牌阵格局与能量走向
结合正逆位比例、大小阿卡纳、四元素强弱与缺失、牌阵整体结构，说明当前局势的基本盘与能量流向。

## 牌位串联解读
把已翻开的牌位组织成有逻辑的故事线逐一解读（可用三级标题或加粗标出牌位名与牌名正逆位），重点写出跨牌位之间的呼应、冲突与因果链。未翻开的位置简单一句带过即可，不要假装知道牌面。

## 核心张力与隐藏盲点
指出求问者当前最容易忽略的矛盾、自欺点、情绪卡点或潜在资源（结合补充背景，如有）。

## 行动建议与观察信号
给出 3 条具体、可执行、有先后顺序的建议（能落到动作或话术层面），并列出 2～3 个接下来在现实里值得留意的验证信号。`}`;
}

/**
 * 追问对话式上下文（P1 优化）：
 * 把固定牌面块放在 history 首条 user、初解放首条 assistant，后面跟最近最多 3 轮追问的 user/assistant 对，
 * 本次追问作为最后的 user prompt。严格角色交替、固定前缀稳定可命中 Prompt Cache，不再每轮重复塞全部历史追问长文。
 */
export function buildSpreadFollowUpTurn(params: {
  basePrompt: string;
  currentReading: string;
  followQuestion: string;
  mode?: SpreadAiMode;
}): { prompt: string; history: { role: 'user' | 'assistant'; content: string }[] } {
  const { basePrompt, currentReading, followQuestion, mode = 'fortune' } = params;
  const baseCut = basePrompt.split('【本轮解读要求】')[0].trimEnd();
  const isCreation = mode === 'creation';

  // 按 appendFollowUpMarkdown 的 `### 追问 N：问题` 标题切分初解与追问轮
  const chunks = currentReading.trim().split(/(?=^### 追问\s*\d+[：:])/m);
  const initialRaw = (chunks[0] || '').trim();
  const initialText = initialRaw.length > 8000
    ? initialRaw.slice(0, 8000) + '\n…（初解原文超长，此处保留前 8000 字核心内容）'
    : initialRaw;
  const pairs: { q: string; a: string }[] = [];
  for (const ch of chunks.slice(1)) {
    const m = ch.match(/^### 追问\s*\d+[：:]\s*([\s\S]*?)\n\n([\s\S]*)$/);
    if (m && m[1].trim() && m[2].trim()) pairs.push({ q: m[1].trim(), a: m[2].trim() });
  }
  const recentPairs = pairs.slice(-3);

  const history: { role: 'user' | 'assistant'; content: string }[] = [
    { role: 'user', content: `${baseCut}\n\n（首条上下文为固定牌面资料，请先记下，后续回复围绕它展开。）` },
    { role: 'assistant', content: initialText || '（初解记录为空）' },
  ];
  for (const p of recentPairs) {
    history.push({ role: 'user', content: p.q }, { role: 'assistant', content: p.a });
  }

  const omittedNote = pairs.length > recentPairs.length
    ? `\n（注：此前另有 ${pairs.length - recentPairs.length} 轮更细的追问已省略以精简上下文，核心结论请仍以初解与上面近几轮回答为准保持一致。）`
    : '';
  const prompt = `【${isCreation ? '作者' : '求问者'}本次追加追问】
「${followQuestion.trim()}」${omittedNote}

请直接、具体地回答（400～900 字，视问题复杂度调整）：
1. 必须回到最前面给出的具体牌面与牌位${isCreation ? '的原型动作、正逆位与防御错位视角' : '寻找依据（指出是哪几张牌、什么正逆位支持判断）'}，不要抛开牌阵空谈，也不要与前面的解读自相矛盾（若要补充新角度请说明是对原解读的细化）。
2. ${isCreation ? '严格遵守大纲铁律、边界线与知情锁，严禁提前说破；提供可供作者拍板的具体动作/场景选项，不要把牌面直译成外部奇遇。' : '结合现实处境给出可执行建议，不宿命论、不恐吓。'}
3. 不要重复整篇长解读，不要客套开场白；用简洁 Markdown（加粗或短列表）把判断、理由与建议讲清楚。`;

  return { prompt, history };
}

export function buildSpreadFollowUpPrompt(params: {
  basePrompt: string;
  currentReading: string;
  followQuestion: string;
  mode?: SpreadAiMode;
}): string {
  const { basePrompt, currentReading, followQuestion, mode = 'fortune' } = params;
  const baseCut = basePrompt.split('【本轮解读要求】')[0];
  const isCreation = mode === 'creation';
  return `${baseCut}

【你此前已经给出的${isCreation ? '创作原型' : '牌阵'}解读（含已有追问记录）】
${currentReading.trim()}

【${isCreation ? '作者' : '求问者'}现在针对本局牌阵的追加追问】
「${followQuestion.trim()}」

请直接、具体地回答这个追问（400～900 字，视问题复杂度调整）：
1. 必须回到上面列出的具体牌面与牌位${isCreation ? '的原型动作、正逆位与防御错位视角' : '寻找依据（指出是哪几张牌、什么正逆位支持你的判断）'}，不要抛开牌阵空谈，也不要与前面的解读自相矛盾（若要补充新角度请说明这是对原解读的细化）。
2. ${isCreation ? '严格遵守上面给出的大纲铁律、边界线与知情锁，严禁提前说破；提供的是可供作者拍板的具体动作/场景选项，不要把牌面直译成外部奇遇。' : ''}
3. 不要重复整篇长解读，不要客套开场白；用简洁 Markdown（可用加粗或短列表）把判断、理由与可执行建议讲清楚。`;
}

export function appendFollowUpMarkdown(current: string, question: string, answer: string): string {
  const existingMatches = current.match(/^### 追问\s*\d+：/gm);
  const nextNum = (existingMatches ? existingMatches.length : 0) + 1;
  const block = `### 追问 ${nextNum}：${question.trim()}\n\n${answer.trim()}`;
  if (/^## 追加追问\s*$/m.test(current)) {
    return `${current.trimEnd()}\n\n${block}`;
  }
  return `${current.trimEnd()}\n\n## 追加追问\n\n${block}`;
}
