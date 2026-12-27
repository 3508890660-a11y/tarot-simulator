import type { DrawnCard, SpreadDef } from '@/types/tarot';
import { CARD_BY_ID } from '@/data/cards';
import { getArchetype } from '@/data/archetypes';
import type { CreativeProject } from '@/types/creative';

const SUIT_META: Record<string, { label: string; drive: string; missing: string }> = {
  wands: { label: '权杖（火·行动）', drive: '靠行动冲动、推进争执与身体能量往前撞', missing: '缺火则角色偏被动响应、缺主动冲劲；要补一个小动作或外部挑衅把火重新点起来' },
  cups: { label: '圣杯（水·情绪）', drive: '靠情感流动、猜测、默契与关系亏欠往前推', missing: '缺水则情绪润滑不足、角色容易靠硬撑或冷处理；需要给一个让真实感受藏不住的场景' },
  swords: { label: '宝剑（风·逻辑）', drive: '靠思维交锋、信息核实、语言辩论与判断往前推', missing: '缺风则冷静复盘与信息核实缺位，角色容易凭直觉或误会一路滚雪球，适合埋认知盲区' },
  pentacles: { label: '星币（土·实物）', drive: '靠实物证据、现实条件、金钱与具体物件落地', missing: '缺土则主角手里没有实物抓手（抓的是印象、话语或猜测）；适合让她先在线上/情绪层打转，把实物证据留作下一单元的开门钥匙' },
};

export interface CandidateDirection {
  key: 'A' | 'B';
  title: string;
  text: string;
}

export function getCandidateDirections(cardId: number, reversed: boolean): CandidateDirection[] {
  const card = CARD_BY_ID.get(cardId)!;
  const arch = getArchetype(card, reversed);
  return [
    {
      key: 'A',
      title: '方向 A · 顺原型动作',
      text: `${arch.action}（落在人物心理与动作机制上，而非字面事件）。`,
    },
    {
      key: 'B',
      title: '方向 B · 防御补偿错位',
      text: `${arch.defensive}（用表面动作与底层动机的错位制造张力）。`,
    },
  ];
}

export interface PatternAnalysis {
  upCount: number;
  revCount: number;
  majorCount: number;
  suitCounts: Record<'wands' | 'cups' | 'swords' | 'pentacles', number>;
  missingSuits: string[];
  dominantDriveText: string;
  rhythmNotes: string[];
  summaryLines: string[];
  reportMarkdown: string;
}

export function analyzePattern(spread: SpreadDef, cards: DrawnCard[]): PatternAnalysis {
  const byPos = (id: string) => cards.find((c) => c.positionId === id);
  const revealed = spread.positions.map((p) => ({ pos: p, d: byPos(p.id) })).filter((x) => x.d && x.d.revealed) as { pos: SpreadDef['positions'][number]; d: DrawnCard }[];
  const upCount = revealed.filter((r) => !r.d.reversed).length;
  const revCount = revealed.length - upCount;
  const majorCount = revealed.filter((r) => CARD_BY_ID.get(r.d.cardId)?.arcana === 'major').length;
  const minorCount = revealed.length - majorCount;
  const allMajorDeck = revealed.length > 0 && minorCount === 0;
  const allMinorDeck = revealed.length > 0 && majorCount === 0;

  const suitCounts = { wands: 0, cups: 0, swords: 0, pentacles: 0 };
  revealed.forEach((r) => {
    const arc = CARD_BY_ID.get(r.d.cardId)?.arcana;
    if (arc === 'wands' || arc === 'cups' || arc === 'swords' || arc === 'pentacles') suitCounts[arc] += 1;
  });

  // 方法论提醒：牌位太少时不过度解读「缺失」
  const canReadAbsence = spread.positions.length >= 4 && revealed.length >= 4 && !allMajorDeck;
  const suitEntries = Object.entries(suitCounts) as [keyof typeof suitCounts, number][];
  const missingSuits = canReadAbsence ? suitEntries.filter(([, n]) => n === 0).map(([k]) => k) : [];

  const rhythmNotes: string[] = [];
  let dominantDriveText = '正逆与花色尚未形成足够样本，先别急着把牌圆成一个故事。';
  if (revealed.length > 0) {
    const ratioWord = upCount > revCount ? '正位偏多，整体动能偏向外显与顺推' : upCount === revCount ? '正逆各半，推进与阻力交替出现' : '逆位偏多，内在阻滞、延迟或心态反转折射较多';
    rhythmNotes.push(`已翻开 ${revealed.length} 张中，正位 ${upCount}、逆位 ${revCount}：${ratioWord}。`);

    if (spread.id === 'qicheng') {
      const qi = byPos('qi'), cheng = byPos('cheng'), zhuan = byPos('zhuan'), he = byPos('he');
      if (qi?.revealed) {
        rhythmNotes.push(qi.reversed
          ? '「起」为逆位：这一卷不是从痛快点火开始的，而是从拖延、被现实推了一把或旧习惯卡壳处起笔。'
          : '「起」为正位：这一卷起手动作干净明确，主角较早进入主动选择。');
      }
      if (cheng?.revealed) {
        const otherRev = [qi, zhuan, he].filter((x) => x && x.revealed && x.reversed).length;
        if (!cheng.reversed && otherRev >= 2) {
          rhythmNotes.push('唯一的顺流正位落在「承」：主角站得最稳、最觉得自己占理、推进最顺手的阶段，恰恰可能是麻烦悄悄滚大的过程——读者看着越顺手，越应该替她捏把汗。');
        } else if (cheng.reversed) {
          rhythmNotes.push('「承」为逆位：中段推进伴随自我怀疑或用力受阻，不适合一路高歌猛进，适合写出「表面在动、内里较劲」的摩擦感。');
        } else {
          rhythmNotes.push('「承」为顺位：中段惯性充足，注意用外部细节埋一丝不顺眼的砂砾，防止写得过顺变成流水账。');
        }
      }
      if (zhuan?.revealed) {
        rhythmNotes.push(zhuan.reversed
          ? '「转」为逆位：转折不靠天降大事件硬扳，而来自新火苗半路熄火、动力断供或原计划失效。'
          : '「转」为正位：中段堆积的能量在「转」处正面撞墙，适合用一次明确的外部动作改变关系格局。');
      }
      if (he?.revealed) {
        rhythmNotes.push(he.reversed
          ? '「合」为逆位：卷末不要圆满收工，适合落在「想退回原样却退不回去了」——留下一个不可逆的心理或现实状态。'
          : '「合」为正位：卷末给一个小闭环，但最好停在具体物件或状态变化上，别停在主题感悟上。');
      }
    } else if (spread.id === 'calibrate') {
      const posPairs = spread.positions.map((p) => `${p.name}＝${byPos(p.id)?.revealed ? `${CARD_BY_ID.get(byPos(p.id)!.cardId)!.name}${byPos(p.id)!.reversed ? '逆' : '正'}` : '待抽'}`).join(' → ');
      rhythmNotes.push(`校准链条：${posPairs}。重点不在把四张讲成一个故事，而在用「反差杠杆」撬动「缺失张力」，最后落在能写进正文的物理动作上。`);
    }

    // 花色驱动
    const activeDrives = suitEntries.filter(([, n]) => n > 0).map(([k]) => SUIT_META[k].drive);
    if (activeDrives.length > 0) {
      dominantDriveText = `当前牌形驱动方式以「${activeDrives.join('；同时辅以')}」为主。`;
    }
    if (allMajorDeck) {
      dominantDriveText = `本组已翻开的 ${revealed.length} 张全为大阿卡纳：原型与大主题浓度极高（若为纯大牌堆则不含小牌花色属正常设定，不必补花色）；写作时务必把宏大原型落到主角的具体动作与实物细节，避免通篇宿命感慨。`;
    } else if (allMinorDeck) {
      dominantDriveText = `${dominantDriveText} 本组已翻开的 ${revealed.length} 张全为小阿卡纳：偏向现实人事、执行摩擦与具体质感，适合写落地的日常行动与关系博弈。`;
    }
    if (canReadAbsence && missingSuits.length > 0) {
      dominantDriveText += missingSuits.map((k) => SUIT_META[k].missing).join('；') + '。缺的材质也可以刻意留给下一卷/单元补齐，形成卷与卷之间的质感递变（如虚→实、热→冷）。';
    } else if (canReadAbsence && missingSuits.length === 0) {
      dominantDriveText += '四种花色齐备，注意牌多了以后最容易出现「强行每张都解释得通」的确认偏误，不必让每张牌都抢着当主角。';
    } else if (spread.positions.length < 4) {
      dominantDriveText += '（当前为小牌阵，牌位较少，不宜过度解读花色缺失。）';
    }
    if (majorCount >= 2) rhythmNotes.push(`大阿尔卡那出现 ${majorCount} 张：这一单元触及较原型级的心理转折，但仍要落在人设缺陷的具体动作上，别写成命运宣判。`);
  }

  const summaryLines = [
    `正逆分布：正位 ${upCount} 张、逆位 ${revCount} 张（大阿尔卡那 ${majorCount} 张）。`,
    allMajorDeck
      ? '小牌花色构成：0 张小牌（纯大阿卡纳抽牌，不涉及花色缺失）。'
      : `小牌花色构成：${SUIT_META.wands.label.slice(0, 2)} ${suitCounts.wands}、${SUIT_META.cups.label.slice(0, 2)} ${suitCounts.cups}、${SUIT_META.swords.label.slice(0, 2)} ${suitCounts.swords}、${SUIT_META.pentacles.label.slice(0, 2)} ${suitCounts.pentacles}${missingSuits.length ? `；缺失花色：${missingSuits.map((k) => SUIT_META[k].label).join('、')}` : ''}。`,
    dominantDriveText,
    ...rhythmNotes,
  ];

  return {
    upCount,
    revCount,
    majorCount,
    suitCounts,
    missingSuits,
    dominantDriveText,
    rhythmNotes,
    summaryLines,
    reportMarkdown: `【牌形结构初盘（先看牌与牌的关系，再看单牌）】\n${summaryLines.map((s) => `- ${s}`).join('\n')}`,
  };
}

/** 从边界线、解锁表与词语禁令中提取需要本地初筛的 2~8 字关键词 */
export function extractRedlineKeywords(project: CreativeProject): string[] {
  const stop = new Set(['不要', '不得', '不能', '严禁', '禁止', '不许', '出现', '提到', '写出', '直接', '提前', '名字', '真名', '汉字', '词语', '结论', '心理', '状态', '内容', '任何', '章节', '之前', '本卷', '这一', '阶段', '连角', '角色', '知道', '还不', '不会', '不许写', '不准说']);
  const raw = [project.spoilerLines, project.bannedWords, ...project.infoLocks.map((l) => l.content)].join('\n');
  const quoted = [...raw.matchAll(/[「“『]([^」”』]{1,10})[」”』]/g)].map((m) => m[1]);
  const tokens = raw.split(/[\s,，、。；;：:（）()【】\[\]\/|—]+/).map((s) => s.replace(/^(不要|严禁|禁止|不许|不准|不得|不能|别写|别说|不许出现|严禁出现|禁止出现)+/, '').replace(/(的名字|字样|词语|结论|心态)$/g, '').trim()).filter((s) => {
    const n = s.length;
    return n >= 2 && n <= 8 && !stop.has(s);
  });
  return Array.from(new Set([...quoted, ...tokens])).slice(0, 40);
}

export interface RedlineWarning {
  positionName: string;
  cardName: string;
  keyword: string;
  source: '字面陷阱' | '原型文本';
}

export function scanRedlineWarnings(cards: DrawnCard[], spread: SpreadDef, keywords: string[]): RedlineWarning[] {
  if (keywords.length === 0) return [];
  const warnings: RedlineWarning[] = [];
  const seen = new Set<string>();
  for (const pos of spread.positions) {
    const d = cards.find((c) => c.positionId === pos.id);
    if (!d) continue;
    const card = CARD_BY_ID.get(d.cardId)!;
    const arch = getArchetype(card, d.reversed);
    for (const kw of keywords) {
      let source: RedlineWarning['source'] | null = null;
      // 字面事件意象（如「死亡」在死神直译误区里）优先提示字面陷阱
      const literalTerms = `${card.name} ${card[ d.reversed ? 'rev' : 'up' ].keywords.join(' ')}`;
      if (literalTerms.includes(kw)) source = '字面陷阱';
      else if (`${arch.action} ${arch.defensive}`.includes(kw)) source = '原型文本';
      const key = `${pos.id}-${kw}`;
      if (source && !seen.has(key)) {
        seen.add(key);
        warnings.push({ positionName: pos.name, cardName: card.name, keyword: kw, source });
      }
    }
  }
  return warnings.slice(0, 12);
}
