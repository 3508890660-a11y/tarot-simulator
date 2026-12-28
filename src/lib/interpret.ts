import type { DrawnCard, ElementType, FeedbackStatus, SpreadDef, TopicId } from '@/types/tarot';
import { CARD_BY_ID, getTopicInsight, TOPIC_ANGLES } from '@/data/cards';
import { TOPICS } from '@/data/spreads';

const ELEMENT_ROLES: Record<ElementType, string> = {
  火: '行动力、热情与突破意愿',
  水: '情绪流动、直觉与人际联结',
  风: '思维判断、沟通表达与理念冲突',
  土: '现实资源、物质基础与执行落地',
  灵: '超越日常的精神指引',
};

const ELEMENT_BALANCE_TEXT: Record<ElementType, string> = {
  火: '火的能量充沛，说明此事的关键在于「敢不敢行动」与热情能否持续；但也要防止三分钟热度或急于求成。',
  水: '水的能量突出，情感与潜意识正在强烈影响事态走向；比起纯逻辑推演，你更需要倾听内心的真实感受并处理好关系中的情绪流动。',
  风: '风的能量活跃，当前大量精力消耗在思考、沟通与信息权衡上。想清楚的功夫很重要，但别让过度分析演变成迟迟不动的内耗。',
  土: '土的能量厚重，这件事成败取决于现实条件、资源投入与一步一个脚印的执行。少谈空中楼阁，把预算、时间与身体节奏照顾好。',
  灵: '灵性指引能量在场，提示你从更高维度看待得失。',
};

export interface ReadingInput {
  spread: SpreadDef;
  cards: DrawnCard[];
  topic: TopicId;
  question: string;
  optionA?: string;
  optionB?: string;
  optionC?: string;
  aiReading?: string;
  feedback?: string;
  feedbackStatus?: FeedbackStatus;
  feedbackAt?: string;
}

export function buildOverallReading({ spread, cards, topic, question, optionA = '选项 A', optionB = '选项 B', optionC = '选项 C' }: ReadingInput): string[] {
  const revealed = cards.filter((c) => c.revealed);
  if (revealed.length === 0) return [];
  const topicName = TOPICS.find((t) => t.id === topic)?.name ?? '综合';
  const cleanQ = question.trim();
  const paragraphs: string[] = [];

  const byId = (id: string) => cards.find((c) => c.positionId === id && c.revealed);
  const descOf = (c?: DrawnCard) => {
    if (!c) return '尚未揭晓';
    const card = CARD_BY_ID.get(c.cardId)!;
    const kws = c.reversed ? card.rev.keywords : card.up.keywords;
    return `${card.name}${c.reversed ? '（逆位）' : ''}（${kws.slice(0, 2).join('、')}）`;
  };
  const adviceOf = (c?: DrawnCard) => {
    if (!c) return '';
    const card = CARD_BY_ID.get(c.cardId)!;
    return card[c.reversed ? 'rev' : 'up'].advice;
  };

  // 1. Opening summary
  const upCount = revealed.filter((c) => !c.reversed).length;
  const upRatio = Math.round((upCount / revealed.length) * 100);
  const majors = revealed.filter((c) => CARD_BY_ID.get(c.cardId)?.arcana === 'major').length;
  const flowName =
    upRatio >= 75 ? '顺流推进型' : upRatio <= 30 ? '调整修复型' : '外力推动与自我调整交织型';

  const openBits: string[] = [];
  if (cleanQ) openBits.push(`围绕你的问题「${cleanQ}」（${topicName}主题），这局${spread.name}呈现出「${flowName}」的整体气质`);
  else openBits.push(`以${topicName}为主题，这局${spread.name}呈现出「${flowName}」的整体能量分布`);
  openBits.push(`已翻开的 ${revealed.length} 张牌中有 ${upCount} 张正位（${upRatio}%）`);
  openBits.push(
    majors >= 2
      ? `其中出现了 ${majors} 张大阿尔卡那，说明此事不只是一时琐事，而触及了较深层的人生课题、价值转向或长期影响，值得你认真对待。`
      : `牌面主要由小阿尔卡那的日常能量构成，说明局势仍有很大的调整空间，具体的行动与心态改变会直接改写走向。`,
  );
  paragraphs.push(openBits.join('。').replace('。。', '。'));

  // 2. Spread-specific structural reading
  if (spread.id === 'choice') {
    paragraphs.push(
      `【路径对比】关于「${optionA}」：过程呈现 ${descOf(byId('aPath'))}，结果落点为 ${descOf(byId('aOut'))}；而关于「${optionB}」：过程呈现 ${descOf(byId('bPath'))}，结果落点为 ${descOf(byId('bOut'))}。塔罗并不替你决定该选哪条路，而是把每条路的代价与风景摊开——请对照哪一组过程是你愿意承受、哪一组结果是你真心想要。`,
    );
  } else if (spread.id === 'relationship') {
    const you = byId('you');
    const them = byId('them');
    const bond = byId('bond');
    if (you && them) {
      const yc = CARD_BY_ID.get(you.cardId)!;
      const tc = CARD_BY_ID.get(them.cardId)!;
      const relationText =
        yc.element === tc.element
          ? `双方牌面元素同为「${yc.element}」，情绪频率与关注点较为同频，默契度不错，但也容易把彼此的习惯当成理所当然。`
          : `你这边以「${yc.element}」能量为主、对方以「${tc.element}」能量为主，节奏与表达方式存在温差——差异本身不是坏事，但需要有人先把语言翻译成对方听得懂的频道。`;
      paragraphs.push(
        `【双方镜像】你的位置是 ${descOf(you)}，对方的位置是 ${descOf(them)}。${relationText} 关系当下的核心落在「${bond ? descOf(bond) : '关系现状（待翻开）'}」上；外在影响牌 ${descOf(byId('influence'))} 提醒你别忽略环境变量的推波助澜。`,
      );
    }
  } else if (spread.id === 'peach') {
    paragraphs.push(
      `【吸引力镜像】你目前散发的桃花磁场是 ${descOf(byId('charm'))}，这决定了容易吸引来的对象画像偏向 ${descOf(byId('type'))}。真正需要留意的卡点是「${descOf(byId('block'))}」——它往往比缘分早晚更影响结果；而近期桃花的流动落点为 ${descOf(byId('outlook'))}。`,
    );
  } else if (spread.id === 'compass') {
    const axes = [
      { id: 'air', label: '风·理性' },
      { id: 'fire', label: '火·行动' },
      { id: 'water', label: '水·情绪' },
      { id: 'earth', label: '土·现实' },
    ].map((a) => ({ ...a, card: byId(a.id) }));
    const present = axes.filter((a) => a.card);
    const uprightCount = present.filter((a) => !a.card!.reversed).length;
    paragraphs.push(
      `【四维校准】风（${descOf(byId('air'))}）、火（${descOf(byId('fire'))}）、水（${descOf(byId('water'))}）、土（${descOf(byId('earth'))}）。四个方向中已有 ${uprightCount} 个呈现正位顺流、${present.length - uprightCount} 个需要调整。请对照四个方向里你最心虚的那一角——它通常就是决策落地时最先漏水的地方。中心核心牌给出的总方向是：${adviceOf(byId('core')) || '先翻开中心牌获得总指引'}`,
    );
  } else if (spread.id === 'pyramid') {
    paragraphs.push(
      `【进阶阶梯】金字塔底部三块基石分别是现状根基 ${descOf(byId('foundation'))}、内在动力 ${descOf(byId('drive'))} 与外部资源 ${descOf(byId('resource'))}。向上走到中层，行动策略建议参考 ${descOf(byId('strategy'))}，同时提前防备「${descOf(byId('challenge'))}」这一层阻碍；若走通这一步，顶端指向的事业前景是 ${descOf(byId('outlook'))}。`,
    );
  } else if (spread.id === 'pentacle') {
    paragraphs.push(
      `【金钱回路】收入机会位出现 ${descOf(byId('opportunity'))}，而消耗与风险位是 ${descOf(byId('risk'))}——一边进账的门开在哪里、另一边漏水的缝在哪里，两张牌要放在一起看。增长方向 ${descOf(byId('growth'))} 提示长期趋势，眼下的落地抓手则在「理财行动」牌的指引里。`,
    );
  } else if (spread.id === 'three') {
    paragraphs.push(
      `【时间之流】能量正从过去的「${descOf(byId('past'))}」流进当下的「${descOf(byId('present'))}」，并朝「${descOf(byId('future'))}」的方向延伸。未来牌描述的是按当前惯性走下去的倾向，而不是无法更改的判决书——「现在」这张牌正是你可以主动改写的变量。`,
    );
  } else if (revealed.length >= 2) {
    const first = revealed[0];
    const last = revealed[revealed.length - 1];
    const fc = CARD_BY_ID.get(first.cardId)!;
    const lc = CARD_BY_ID.get(last.cardId)!;
    const firstKw = (first.reversed ? fc.rev.keywords : fc.up.keywords)[0];
    const lastKw = (last.reversed ? lc.rev.keywords : lc.up.keywords)[0];
    paragraphs.push(
      `【能量走向】牌阵从「${fc.name}」的「${firstKw}」出发，最终收束到「${lc.name}」的「${lastKw}」，中间各位置的能量互动正是你可以主动介入、改变走向的支点。`,
    );
  }

  if (spread.id === 'triChoice') {
    const a = byId('aOut');
    const b = byId('bOut');
    const c = byId('cOut');
    if (a || b || c) {
      paragraphs.push(
        `【三路径对比】关于「${optionA}」：起步现况为 ${descOf(byId('aNow'))}，后续发展落点 ${descOf(a)}；关于「${optionB}」：起步现况为 ${descOf(byId('bNow'))}，后续发展落点 ${descOf(b)}；关于「${optionC}」：起步现况为 ${descOf(byId('cNow'))}，后续发展落点 ${descOf(c)}。把三条路横向摆在一起看：不要只挑终点听起来最顺耳的一条，而要看哪条路的「起步现况」与「最终结果」连起来是你真正愿意经历与承受的过程。`,
      );
    }
  } else if (spread.id === 'venus') {
    const mine = byId('myHeart');
    const theirs = byId('theirHeart');
    const ob = byId('obstacle');
    paragraphs.push(`【金星对照】我的真心为 ${descOf(mine)}，所感知的对方真心为 ${descOf(theirs)}；先核对这两张牌的温差有多大，再看障碍位「${ob ? descOf(ob) : '未揭晓'}」。经典读法提醒：前四张真心与影响是底盘，5 号障碍与 6 号结果要放在最后、结合 7、8 号心意流向一起收束。`);
  }

  // 3. Element balance
  const counts: Record<ElementType, number> = { 火: 0, 水: 0, 风: 0, 土: 0, 灵: 0 };
  revealed.forEach((c) => {
    const card = CARD_BY_ID.get(c.cardId);
    if (card) counts[card.element] += 1;
  });
  const sortedElements = (['火', '水', '风', '土'] as ElementType[]).sort((a, b) => counts[b] - counts[a]);
  const topEl = sortedElements[0];
  const missing = sortedElements.filter((e) => counts[e] === 0);
  let elementText = `【元素结构】火 ${counts['火']} · 水 ${counts['水']} · 风 ${counts['风']} · 土 ${counts['土']}。主导元素为「${topEl}」（象征${ELEMENT_ROLES[topEl]}）：${ELEMENT_BALANCE_TEXT[topEl]}`;
  if (missing.length > 0) {
    elementText += ` 相对缺失的是「${missing.join('、')}」，提醒你刻意补上这部分视角——比如多补「土」就把计划落成时间表，多补「风」就找局外人帮你把逻辑讲透。`;
  }
  paragraphs.push(elementText);

  // 4. Action focus by spread position IDs
  const actionPosIds: Record<string, string[]> = {
    single: ['core'],
    three: ['present', 'future'],
    relationship: ['bond', 'trend'],
    peach: ['block', 'outlook'],
    choice: ['aOut', 'bOut'],
    compass: ['core'],
    pyramid: ['strategy', 'outlook'],
    pentacle: ['action', 'opportunity'],
    celtic: ['c2', 'c10'],
    hexagramPredict: ['strategy', 'outcome'],
    diamond: ['innerNow', 'future'],
    triChoice: ['aOut', 'bOut', 'cOut'],
    horseshoe: ['obstacle', 'advice'],
    venus: ['obstacle', 'outcome'],
    zodiac: ['center'],
    treeOfLife: ['tiphareth', 'malkuth'],
    shadowWork: ['protect', 'step'],
    newMoon: ['how', 'resource'],
    yearWheel: ['litha', 'mabon'],
  };
  const wanted = actionPosIds[spread.id] ?? [];
  let targetCards = wanted.map((id) => byId(id)).filter((c): c is DrawnCard => Boolean(c));
  if (targetCards.length === 0) {
    targetCards = revealed.length > 1 ? [revealed[0], revealed[revealed.length - 1]] : revealed;
  }
  const actions = targetCards
    .map((drawn) => {
      const card = CARD_BY_ID.get(drawn.cardId)!;
      const pos = spread.positions.find((p) => p.id === drawn.positionId);
      return `在「${pos?.name ?? ''}」上，${card.name}${drawn.reversed ? '逆位' : '正位'}的建议是：${adviceOf(drawn)}`;
    })
    .join(' ');
  paragraphs.push(`【行动指引】${actions}`);

  return paragraphs;
}

export function getTopicInsightFor(cardId: number, reversed: boolean, topic: TopicId): { title: string; text: string } | null {
  if (topic === 'general') return null;
  const card = CARD_BY_ID.get(cardId);
  if (!card) return null;
  const text = getTopicInsight(card, reversed, topic);
  return { title: TOPIC_ANGLES[topic].title, text };
}

export function formatReadingMarkdown(input: ReadingInput): string {
  const { spread, cards, topic, question, optionA, optionB, optionC } = input;
  const topicName = TOPICS.find((t) => t.id === topic)?.name ?? '综合';
  const lines: string[] = [
    `# 星谕塔罗 · ${spread.name}解读记录`,
    '',
    `- 时间：${new Date().toLocaleString('zh-CN')}`,
    `- 主题：${topicName}`,
    question.trim() ? `- 问题：${question.trim()}` : '',
    spread.id === 'choice' ? `- 对比选项：A = ${optionA || '选项 A'}；B = ${optionB || '选项 B'}` : '',
    spread.id === 'triChoice' ? `- 对比选项：A = ${optionA || '选项 A'}；B = ${optionB || '选项 B'}；C = ${optionC || '选项 C'}` : '',
    '',
    '## 整体解读',
    '',
    ...buildOverallReading(input).map((p) => `${p}\n`),
    ...(input.aiReading?.trim()
      ? [
          '## AI 深度解析',
          '',
          ...input.aiReading.trim().split(/\r?\n/).map((l) => l
            .replace(/^#### /, '##### ')
            .replace(/^### /, '#### ')
            .replace(/^## /, '### ')),
          '',
        ]
      : []),
    ...(input.feedback?.trim() || input.feedbackStatus
      ? [
          '## 事后复盘与应验笔记',
          '',
          `- 应验标记：${input.feedbackStatus === 'watching' ? '观察中' : input.feedbackStatus === 'partial' ? '部分应验' : input.feedbackStatus === 'hit' ? '应验' : input.feedbackStatus === 'miss' ? '未应验' : '未标记状态'}${input.feedbackAt ? `（更新于 ${new Date(input.feedbackAt).toLocaleString('zh-CN', { hour12: false })}）` : ''}`,
          '',
          input.feedback?.trim() || '（未填写文字反馈）',
          '',
        ]
      : []),
    '## 单牌明细',
    '',
  ];
  spread.positions.forEach((pos) => {
    const drawn = cards.find((c) => c.positionId === pos.id && c.revealed);
    if (!drawn) return;
    const card = CARD_BY_ID.get(drawn.cardId)!;
    const info = drawn.reversed ? card.rev : card.up;
    lines.push(`### ${pos.name}｜${card.name}（${card.enName}）· ${drawn.reversed ? '逆位' : '正位'}`);
    lines.push(`- 位置含义：${pos.hint}`);
    lines.push(`- 关键词：${info.keywords.join('、')}`);
    lines.push(`- 牌意：${info.text}`);
    lines.push(`- 建议：${info.advice}`);
    const ti = getTopicInsightFor(card.id, drawn.reversed, topic);
    if (ti) lines.push(`- ${ti.title}：${ti.text}`);
    lines.push('');
  });
  lines.push('---', '仅供娱乐与自我探索参考 · 重大决策请结合现实信息理性判断');
  return lines.filter((l) => l !== undefined).join('\n');
}
