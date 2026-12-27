import type { ArcanaType, ElementType, TarotCardData, TopicId } from '@/types/tarot';
import { MAJOR_ARCANA } from './majorArcana';
import { MINOR_ARCANA } from './minorArcana';

export const ALL_CARDS: TarotCardData[] = [...MAJOR_ARCANA, ...MINOR_ARCANA];
export const CARD_BY_ID = new Map(ALL_CARDS.map((c) => [c.id, c]));

export const ARCANA_FILTERS: { id: 'all' | ArcanaType; name: string }[] = [
  { id: 'all', name: '全部 78 张' },
  { id: 'major', name: '大阿尔卡那' },
  { id: 'wands', name: '权杖 · 火' },
  { id: 'cups', name: '圣杯 · 水' },
  { id: 'swords', name: '宝剑 · 风' },
  { id: 'pentacles', name: '星币 · 土' },
];

export const ELEMENT_COLORS: Record<ElementType, string> = {
  火: '#d97745',
  水: '#5aa3c9',
  风: '#c8bfa4',
  土: '#a5b77a',
  灵: '#d6b35c',
};

const TOPIC_ANGLES: Record<TopicId, { title: string; suitAdvice: Partial<Record<string, string>> }> = {
  general: { title: '整体启示', suitAdvice: {} },
  love: {
    title: '情感视角',
    suitAdvice: {
      wands: '在关系中留意热情与主导权的平衡：真诚的行动比试探更能传递心意。',
      cups: '情感流动顺畅与否是核心指标，先照顾好自己的感受，再谈彼此的期待。',
      swords: '把没说出口的猜测换成一次平和坦诚的对话，别让想象代替沟通。',
      pentacles: '感情需要落在日常的相处、时间与实际行动里，看对方做了什么而非只说了什么。',
      major: '这段关系正映照出你自身的成长课题，保持真诚与自我价值感是关键。',
    },
  },
  career: {
    title: '事业视角',
    suitAdvice: {
      wands: '把握推进节奏与个人影响力，行动前先聚焦最值得投入的主线目标。',
      cups: '重视团队氛围、合作默契与内在成就感，良好的人际关系会放大你的专业。',
      swords: '用清晰的逻辑、契约与沟通划清权责边界，理性决策胜过意气用事。',
      pentacles: '专注打磨可复用的硬实力与稳定产出，长期积累比短期风口更可靠。',
      major: '把当前职业节点放到更长的人生周期里看，顺势而为做关键取舍。',
    },
  },
  wealth: {
    title: '财运视角',
    suitAdvice: {
      wands: '新的收入点子值得小规模验证，但切忌因一时头脑发热而重注投入。',
      cups: '别为情绪买单（情绪化消费或人情投资）；让钱流向真正创造价值的地方。',
      swords: '看清合同细则与潜在成本，数据比感觉更可靠，警惕听起来过分美好的承诺。',
      pentacles: '这是最贴合财富能量的牌组：稳健的现金流、复利积累与风险控制是核心。',
      major: '财富变化往往伴随着人生阶段的结构性调整，先守住底线再谋增长。',
    },
  },
  study: {
    title: '学业视角',
    suitAdvice: {
      wands: '保持好奇心与探索欲，把大目标拆成短周期冲刺，用成就感驱动学习。',
      cups: '顺应自己的兴趣与内在节奏，带着热爱学习比硬逼自己效率更高。',
      swords: '理清知识框架与逻辑链条，遇到难题用拆解法各个击破，避免考前焦虑内耗。',
      pentacles: '规律练习、错题复盘与基本功积累会带来扎实的进步，不要迷信速成。',
      major: '这不只是分数的节点，更是认知体系升级的契机，沉下心来构建长期思维。',
    },
  },
};

export function getTopicInsight(card: TarotCardData, reversed: boolean, topic: TopicId): string {
  if (topic === 'general') return card[reversed ? 'rev' : 'up'].advice;
  const base = TOPIC_ANGLES[topic].suitAdvice[card.arcana] ?? '';
  return base;
}

export { TOPIC_ANGLES };
