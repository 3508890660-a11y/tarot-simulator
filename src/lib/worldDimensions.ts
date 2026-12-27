/**
 * 世界观七维双模式定义：
 * - fantasy 架空/幻想（奇幻、科幻、末世、修仙等）：力量本源、权力制度…
 * - realistic 现实/类现实（青春校园、都市职场、家庭、现实悬疑等）：把七维映射为校园/现实社会可落地的维度，
 *   仍复用同一组 worldNotes 存储键（origin/power/geography/daily/crack/faith/coreWorld），保证笔记与提示词不断链。
 */

export type WorldMode = 'realistic' | 'fantasy';

export interface WorldDimensionDef {
  id: string; // worldNotes 存储键
  label: string; // 界面与提示词完整标题（不带数字前缀）
  shortLabel: string; // 简短标签（用于填充按钮）
  hint: string; // 维度含义提示
  placeholder: string; // 输入框占位示例
}

export const WORLD_DIM_IDS = ['origin', 'power', 'geography', 'daily', 'crack', 'faith', 'coreWorld'] as const;

export const WORLD_DIMENSIONS: Record<WorldMode, WorldDimensionDef[]> = {
  fantasy: [
    { id: 'origin', label: '力量本源', shortLabel: '力量本源', hint: '世界运转的根本法则、能量或技术来源及其代价', placeholder: '例：语言即魔力，篡改他人记忆需要烧掉自己一段等重的回忆……' },
    { id: 'power', label: '权力制度', shortLabel: '权力制度', hint: '谁掌握分配权，阶层与规则如何维持', placeholder: '例：教会垄断「记忆公证」权，贵族出生即登记终身身份，平民只能凭工籍契约迁徙……' },
    { id: 'geography', label: '地理资源', shortLabel: '地理资源', hint: '版图环境、稀缺资源与交通限制', placeholder: '例：灰港夹在盐雾海峡与断崖之间，冬季封港三个月，外来药材只走黑市驳船……' },
    { id: 'daily', label: '日常民俗', shortLabel: '日常民俗', hint: '普通人如何吃饭过日子、节庆与生活习惯', placeholder: '例：普通人一日两餐吃黑麦咸粥，年末「封声夜」全家不许说话，用敲击木管交流……' },
    { id: 'crack', label: '冲突裂缝', shortLabel: '冲突裂缝', hint: '这个世界与生俱来的结构性矛盾与不平', placeholder: '例：贵族的记忆可世袭存档，平民的记忆每十年被官署抽查销档，阶层上升通道实质锁死……' },
    { id: 'faith', label: '信仰代价', shortLabel: '信仰代价', hint: '人们相信什么、敬畏什么，触碰禁区的代价是什么', placeholder: '例：全民信奉「谎言会腐蚀灵魂」，公开说真话却必须承担一次陌生人的厄运……' },
    { id: 'coreWorld', label: '核心张力', shortLabel: '核心张力', hint: '中心牌：这个世界的灵魂气质与主角故事的最佳接口', placeholder: '例：一个靠垄断记忆维持秩序的世界，偏偏出现了一个能记得被删档历史的人……' },
  ],
  realistic: [
    { id: 'origin', label: '核心动力与稀缺资源', shortLabel: '核心动力', hint: '这个世界里人们争什么、靠什么立足（成绩、升学名额、金钱、人脉、编制、体面），得到它要付出什么代价', placeholder: '例：一切资源都向年级前五十名倾斜（自习室座位、培优补课、老师注意力）；想挤进去就得拿睡眠、爱好甚至朋友关系去换……' },
    { id: 'power', label: '组织与权力结构', shortLabel: '权力结构', hint: '学校/家庭/公司/社团里谁说了算：正式层级（老师、家长、管理层）与潜规则，谁能决定主角的评价与去留', placeholder: '例：明面上校长—年级主任—班主任—班干部层层管理；实际排名表由年级组拍板，家长会上家长代表能直接影响调座与竞赛名额……' },
    { id: 'geography', label: '空间与场景地图', shortLabel: '空间场景', hint: '主场景地图与空间限制（教室、走廊、天台、食堂、家、通勤路）：哪里能独处、哪里会被老师/家长看见', placeholder: '例：高三教学楼南北两栋，重点班全在南楼五层；后楼梯拐角没有摄像头，天台门常年挂着锁但插销坏了……' },
    { id: 'daily', label: '日常节律与群体文化', shortLabel: '日常文化', hint: '作息时间表、考试与社团节奏、同龄人黑话梗与圈层规矩、手机与社交软件使用习惯', placeholder: '例：6:40 早读到 22:00 晚自习，周一升旗、周三周测、周五发排名条；班级群里老师发通知全员禁言，真正聊天在七个人的小群……' },
    { id: 'crack', label: '现实矛盾与压力源', shortLabel: '矛盾压力', hint: '成绩焦虑、升学名额竞争、家庭阶层差异、代际期待、人际排挤等结构性压力源', placeholder: '例：普通班与重点班隔着一条走廊像两个世界；普通班学生连参加竞赛集训的名额都要老师特批，而重点班人手一本内部讲义……' },
    { id: 'faith', label: '价值观与心理禁忌', shortLabel: '价值禁忌', hint: '群体信奉的「道理」（如努力就有回报、不能添麻烦、体面最重要），戳破它或违背它的代价与羞耻点', placeholder: '例：全家信奉「只要成绩好一切都好商量」，所以考砸比顶撞父母更不可原谅；在班里公开承认自己补课会被视为卷王叛徒……' },
    { id: 'coreWorld', label: '核心张力', shortLabel: '核心张力', hint: '中心：上述现实规则拧成的生活处境核心矛盾，以及与主角心结的最佳接口', placeholder: '例：一所嘴上喊素质教育、实际把排名当生死线的学校，主角偏偏靠「不守这套规矩」才能保住自己最想守住的东西……' },
  ],
};

export function getWorldDimensions(mode?: string): WorldDimensionDef[] {
  return mode === 'realistic' ? WORLD_DIMENSIONS.realistic : WORLD_DIMENSIONS.fantasy;
}

/** 根据输入的 ID 或任意模式的中文名/短名解析出 worldNotes 键（兼容 AI 输出） */
export function resolveWorldDimKey(input: string): string | null {
  const s = input.trim().replace(/^\d+\s*/, '').toLowerCase();
  if (!s) return null;
  for (const list of [WORLD_DIMENSIONS.fantasy, WORLD_DIMENSIONS.realistic]) {
    for (const d of list) {
      if (d.id.toLowerCase() === s || d.label.toLowerCase() === s || d.shortLabel.toLowerCase() === s) return d.id;
    }
  }
  // 关键词模糊兜底
  const aliasMap: [string, string][] = [
    ['origin', '核心动力'], ['power', '权力结构'], ['geography', '空间场景'], ['daily', '日常文化'],
    ['crack', '矛盾压力'], ['faith', '价值禁忌'], ['coreWorld', '核心张力'],
    ['origin', '力量本源'], ['power', '权力制度'], ['geography', '地理资源'], ['daily', '日常民俗'],
    ['crack', '冲突裂缝'], ['faith', '信仰代价'],
  ];
  for (const [id, key] of aliasMap) {
    if (s.includes(key.toLowerCase())) return id;
  }
  return null;
}

/** 从作品信息推断是否适合现实模式（供未显式设置 worldMode 的旧项目做兼容推断） */
export function inferWorldMode(genreTags: string[] = []): WorldMode {
  const realisticTags = ['现实悬疑', '都市情感', '校园', '推理', '古言权谋'];
  return genreTags.some((t) => realisticTags.includes(t)) ? 'realistic' : 'fantasy';
}
