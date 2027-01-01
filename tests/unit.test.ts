import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CREATIVE_PROJECT, type CreativeProject, type DrawArchiveItem, type AiChatMessage } from '../src/types/creative';
import { mergeCreativeProject } from '../src/lib/creativeStorage';
import {
  addVersionSnapshot, applySnapshotToProject, buildSnapshotDiffs, createVersionSnapshot,
  diffSnapshotKeys, extractSnapshotPayload, sanitizeVersionMap, SNAPSHOT_SECTIONS,
} from '../src/lib/versions';
import { formatBytes, isQuotaCritical, parseFullBackupText, serializeFullBackup } from '../src/lib/backup';
import { collapseDiffLines, diffLines } from '../src/lib/diff';
import { sanitizeTableSession, parseTableSessionRaw, type TableSanitizeOptions } from '../src/lib/tableSession';

const SHARED_BASE: CreativeProject = mergeCreativeProject(DEFAULT_CREATIVE_PROJECT);
const baseProject = (overrides: Partial<CreativeProject> = {}): CreativeProject => ({
  ...SHARED_BASE,
  ...overrides,
});

test('mergeCreativeProject 不再截断抽牌档案 30 条与 AI 对话 50 条', () => {
  const archive: DrawArchiveItem[] = Array.from({ length: 85 }, (_, i) => ({
    id: `d${i}`, sessionId: `s${i}`, createdAt: new Date().toISOString(), spreadId: 'three', stage: 'volume', label: `第${i}局`,
    cards: [{ positionId: 'p1', cardId: i % 78, reversed: false, revealed: true, drawOrder: 0 }],
  }));
  const chat: AiChatMessage[] = Array.from({ length: 130 }, (_, i) => ({
    id: `m${i}`, role: i % 2 ? 'user' : 'assistant', content: `内容 ${i}`, createdAt: new Date().toISOString(),
  }));
  const merged = mergeCreativeProject({ ...DEFAULT_CREATIVE_PROJECT, drawArchive: archive, aiChat: chat });
  assert.equal(merged.drawArchive.length, 85);
  assert.equal(merged.drawArchive[0].id, 'd0');
  assert.equal(merged.drawArchive[84].id, 'd84');
  assert.equal(merged.aiChat.length, 130);
  assert.equal(merged.aiChat[0].id, 'm0');
  assert.equal(merged.aiChat[129].id, 'm129');
});

test('版本快照：保存与恢复只覆盖快照指定内容区块，保留当前 aiChat 与 drawArchive', () => {
  const orig = baseProject({ ironRules: '铁律A', premiseSummary: '骨架A', draftEdited: '旧修改稿', bookTitle: '测试书' });
  const snap = createVersionSnapshot('book1', orig, 'v1', 'manual', 'snap1', '2026-12-28T00:00:00.000Z');

  const later: CreativeProject = {
    ...orig,
    ironRules: '铁律B（被改坏）',
    draftEdited: '被AI改坏的新稿',
    aiChat: [{ id: 'm-new', role: 'user', content: '新对话要保留', createdAt: '2026-12-28' }],
    drawArchive: [{ id: 'd-new', sessionId: 's-new', createdAt: '2026-12-28', spreadId: 'three', stage: 'premise', label: '', cards: [] }],
  };
  const restored = applySnapshotToProject(later, snap);
  assert.equal(restored.ironRules, '铁律A');
  assert.equal(restored.premiseSummary, '骨架A');
  assert.equal(restored.draftEdited, '旧修改稿');
  assert.equal(restored.aiChat.length, 1);
  assert.equal(restored.aiChat[0].id, 'm-new');
  assert.equal(restored.drawArchive.length, 1);
  assert.equal(restored.bookTitle, '测试书');
  assert.ok(SNAPSHOT_SECTIONS.length >= 30);
});

test('版本快照列表：相邻相同内容自动去重、超上限只裁剪未置顶、置顶永久保留', () => {
  const p1 = baseProject({ ironRules: '规则1' });
  const p2 = baseProject({ ironRules: '规则2' });
  const p3 = baseProject({ ironRules: '规则3' });
  const s1 = createVersionSnapshot('b', p1, 's1', 'manual', 'id1');
  const s2 = createVersionSnapshot('b', p2, 's2', 'manual', 'id2');
  const s3 = createVersionSnapshot('b', p3, 's3', 'manual', 'id3');

  let list = addVersionSnapshot([s1], createVersionSnapshot('b', p1, '重复s1', 'ai-write', 'dup'));
  assert.equal(list.length, 1, '内容完全一致的快照应去重');

  list = addVersionSnapshot(list, { ...s2, pinned: true });
  list = addVersionSnapshot(list, s3);
  list = addVersionSnapshot(list, createVersionSnapshot('b', baseProject({ ironRules: '规则4' }), 's4', 'manual', 'id4'), 3);
  // maxPerBook=3，s2 置顶不能丢，s1 最老未置顶被裁剪
  assert.ok(list.some((x) => x.id === 'id2'), '置顶快照不能被清理');
  assert.ok(!list.some((x) => x.id === 'id1'), '最老的未置顶快照被裁剪');
  assert.deepEqual(diffSnapshotKeys(extractSnapshotPayload(p1), extractSnapshotPayload(p2)), ['ironRules']);
});

test('版本差异对比：buildSnapshotDiffs 与 collapseDiffLines 折叠未变化长行', () => {
  const snap = createVersionSnapshot('b', baseProject({ ironRules: '第一行\n第二行\n第三行' }), 'v1', 'manual', 'id1');
  const cur = baseProject({ ironRules: '第一行\n被改的第二行\n第三行' });
  const diffs = buildSnapshotDiffs(cur, snap);
  assert.equal(diffs.length, 1);
  assert.equal(diffs[0].key, 'ironRules');
  assert.ok(diffs[0].add >= 1 && diffs[0].del >= 1);

  const longLines = diffLines(Array.from({ length: 40 }, (_, i) => `行${i}`).join('\n'), Array.from({ length: 40 }, (_, i) => `行${i}`).join('\n') + '\n新加行');
  const rows = collapseDiffLines(longLines, 2);
  assert.ok(rows.some((r) => r.kind === 'gap' && r.count === 36));
});

test('版本映射 sanitizeVersionMap 清洗坏数据并保留合法快照', () => {
  const clean = sanitizeVersionMap({
    b1: [null, { id: 'ok1', createdAt: 't', label: 'L', reason: 'bad-reason', patch: { ironRules: 'x', aiChat: [{ evil: 1 }] } }],
    bad: 'not-array',
  });
  assert.equal(clean.b1.length, 1);
  assert.equal(clean.b1[0].reason, 'manual');
  assert.equal(clean.b1[0].patch.ironRules, 'x');
  assert.equal((clean.b1[0].patch as Record<string, unknown>).aiChat, undefined, '快照清洗不能允许 aiChat 混入 patch');
  assert.equal(clean.bad, undefined);
});

test('全量备份：序列化与解析往返一致，兼容旧书架备份格式', () => {
  const shelf = { activeBookId: 'b1', books: [{ id: 'b1', createdAt: 't', updatedAt: 't', project: baseProject({ bookTitle: '全量备份书' }) }] };
  const records = [{ id: 'r1', spreadId: 'three', topic: 'general', question: 'q', cards: [], createdAt: 't' }] as never;
  const versions = { b1: [createVersionSnapshot('b1', shelf.books[0].project, 'v1', 'manual', 'v1id')] };
  const text = serializeFullBackup({ shelf, records, versions });
  const parsed = parseFullBackupText(text);
  assert.equal(parsed.kind, 'full');
  assert.equal(parsed.shelf.books.length, 1);
  assert.equal(parsed.shelf.books[0].project.bookTitle, '全量备份书');
  assert.equal(parsed.records?.length, 1);
  assert.equal(parsed.versions?.b1[0].id, 'v1id');

  const legacy = parseFullBackupText(JSON.stringify({ format: 'astral-bookshelf-backup-v1', books: shelf.books, activeBookId: 'b1' }));
  assert.equal(legacy.kind, 'shelf');
  assert.equal(legacy.records, null);
  assert.throws(() => parseFullBackupText('{bad json'));
});

test('存储格式化与配额告急判断', () => {
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(5 * 1024 * 1024), '5.0 MB');
  assert.equal(isQuotaCritical(90 * 1024 * 1024, 100 * 1024 * 1024), true, '90/100MB 占比90%且剩余10MB应告警');
  assert.equal(isQuotaCritical(50 * 1024 * 1024 * 1024, 100 * 1024 * 1024 * 1024), false, '占比50%剩余充足不应告警');
});

const tableOpts = (): TableSanitizeOptions => ({
  positionIdsFor: (id) => (id === 'three' ? ['p1', 'p2', 'p3'] : null),
  availablePool: [5, 6, 7, 8, 9],
  defaultSessionId: 'default-sid',
  defaultDate: '2026-12-28T00:00:00.000Z',
});

test('牌桌会话清洗：过滤非法牌位与重复牌、补全剩余牌、shuffling 恢复为 drawing', () => {
  const raw = {
    spreadId: 'three',
    question: '测刷新',
    phase: 'shuffling',
    drawn: [
      { positionId: 'p1', cardId: 3, reversed: true, revealed: false, drawOrder: 0 },
      { positionId: 'p1', cardId: 4, reversed: false, revealed: true, drawOrder: 1 }, // 重复牌位，丢弃
      { positionId: 'bad', cardId: 5, reversed: false, revealed: true }, // 非法牌位，丢弃
      { positionId: 'p2', cardId: 3, reversed: false, revealed: true }, // 重复卡牌，丢弃
      { positionId: 'p2', cardId: 99, reversed: false, revealed: true }, // 越界 cardId，丢弃
    ],
    remainingDeck: [],
  };
  const s = sanitizeTableSession(raw, tableOpts())!;
  assert.ok(s);
  assert.equal(s.drawn.length, 1);
  assert.equal(s.drawn[0].cardId, 3);
  assert.equal(s.drawn[0].reversed, true);
  assert.equal(s.phase, 'drawing');
  assert.ok(!s.remainingDeck.includes(3), '剩余牌不能包含已抽出的牌');
  assert.deepEqual(s.remainingDeck, [5, 6, 7, 8, 9]);

  assert.equal(sanitizeTableSession({ spreadId: 'unknown-spread' }, tableOpts()), null);
  assert.equal(parseTableSessionRaw('not json', tableOpts()), null);
  assert.equal(parseTableSessionRaw(null, tableOpts()), null);
});

import { switchChapter, addChapter, updateChapterMeta, deleteChapter, moveChapter } from '../src/lib/chapters';
import { executeProjectTools } from '../src/lib/agentTools';
import { formatReadingMarkdown } from '../src/lib/interpret';
import { partitionToolCalls, buildBlockedWriteLogs, buildUserRejectedLogs, buildDryRunPreview, initialPermissionModeFromLegacy } from '../src/lib/toolPermissions';

test('章节模型：旧项目自动迁移第 1 章、切章保留各自草稿并自动带上上章结尾', () => {
  const legacy = mergeCreativeProject({ ...DEFAULT_CREATIVE_PROJECT, chapterNum: '1', chapterTask: '第一章任务', draftEdited: '第一段正文\n\n第一章结尾ABC' });
  assert.equal(legacy.chapters.length, 1);
  assert.equal(legacy.chapters[0].task, '第一章任务');

  const p2 = addChapter(legacy);
  assert.equal(p2.chapters.length, 2);
  assert.equal(p2.chapterNum, '2');
  assert.equal(p2.draftEdited, '', '新章修改稿应为空');
  assert.ok(p2.prevChapterEnd.includes('第一章结尾ABC'), '新章自动带入上章结尾');
  assert.equal(p2.chapters[0].draftEdited, '第一段正文\n\n第一章结尾ABC', '切走后第 1 章草稿完整保留在章节条目里');

  const edited2 = mergeCreativeProject({ ...p2, chapterNum: '2', chapterTask: '第二章新任务', draftEdited: '第2章草稿内容' });
  assert.equal(edited2.chapters[1].task, '第二章新任务', '扁平字段修改同步进活跃章');
  assert.equal(edited2.chapters[0].task, '第一章任务', '非活跃章不受污染');

  const back1 = switchChapter(edited2, edited2.chapters[0].id);
  assert.equal(back1.chapterNum, '1');
  assert.equal(back1.chapterTask, '第一章任务');
  assert.equal(back1.draftEdited, '第一段正文\n\n第一章结尾ABC');
  assert.equal(back1.chapters[1].draftEdited, '第2章草稿内容');
});

test('章节元信息与删除/排序边界', () => {
  let p = addChapter(mergeCreativeProject(DEFAULT_CREATIVE_PROJECT));
  p = updateChapterMeta(p, p.activeChapterId, { num: '5', title: '第五章标题', task: '第五章任务', status: 'finalized' });
  assert.equal(p.chapterNum, '5');
  assert.equal(p.chapterTask, '第五章任务');
  assert.equal(p.chapters.find((c) => c.id === p.activeChapterId)?.title, '第五章标题');

  // 改非活跃章不动扁平字段
  const firstId = p.chapters[0].id;
  p = updateChapterMeta(p, firstId, { task: '改后的首章任务', num: '01' });
  assert.equal(p.chapterNum, '5');
  assert.equal(p.chapterTask, '第五章任务');

  // 移动非活跃章不改变活跃内容
  const beforeActive = p.activeChapterId;
  p = moveChapter(p, firstId, 1);
  assert.equal(p.chapters[1].id, firstId);
  assert.equal(p.activeChapterId, beforeActive);

  // 删除当前活跃章切到相邻章，草稿跟随
  p = mergeCreativeProject({ ...p, draftEdited: '第5章专属修改稿' });
  p = deleteChapter(p, p.activeChapterId);
  assert.equal(p.chapters.length, 1);
  assert.notEqual(p.chapterNum, '5');
  assert.equal(p.chapters[0].id, p.activeChapterId);

  // 最后一章不可删除
  const only = deleteChapter(p, p.activeChapterId);
  assert.equal(only.chapters.length, 1);
});

test('AI set_chapter 工具与只读 chapters 区块可用', () => {
  const proj = mergeCreativeProject(DEFAULT_CREATIVE_PROJECT);
  const created = executeProjectTools(proj, [{ name: 'set_chapter', args: { create: true, num: '3', task: 'AI建的第3章任务', status: 'drafting' } }]);
  assert.equal(created.logs[0].ok, true);
  assert.equal(created.nextProject.chapterNum, '3');
  assert.equal(created.nextProject.chapterTask, 'AI建的第3章任务');
  assert.equal(created.nextProject.chapters.length, 2);
  assert.equal(created.nextProject.creativeStage, 'chapter');

  const switched = executeProjectTools(created.nextProject, [{ name: 'set_chapter', args: { num: '1' } }]);
  assert.equal(switched.logs[0].ok, true);
  assert.equal(switched.nextProject.chapterNum, '1');
  assert.equal(switched.nextProject.chapters.length, 2, '切回已有第 1 章不会重复新建');
});

test('AI 权限三档：只读/写分流、仅读拦截日志、拒绝反馈与模拟预演无副作用', () => {
  assert.equal(initialPermissionModeFromLegacy('false'), 'readonly');
  assert.equal(initialPermissionModeFromLegacy('true'), 'auto');
  assert.equal(initialPermissionModeFromLegacy(null), 'auto');

  const calls = [
    { name: 'read_project_sections', args: { sections: ['ironRules'] } },
    { name: 'update_fields', args: { fields: { ironRules: '权限测试铁律' } } },
    { name: 'navigate', args: { target: 'studio' } },
  ];
  const { readCalls, writeCalls } = partitionToolCalls(calls);
  assert.equal(readCalls.length, 1);
  assert.equal(writeCalls.length, 2);

  const blocked = buildBlockedWriteLogs(writeCalls);
  assert.equal(blocked.length, 2);
  assert.ok(blocked.every((b) => !b.ok && b.kind === 'write' && b.summary.includes('仅读取')));
  assert.ok(buildUserRejectedLogs()[0].summary.includes('拒绝'));

  const proj = mergeCreativeProject({ ...DEFAULT_CREATIVE_PROJECT, ironRules: '原始铁律' });
  const prev = buildDryRunPreview(proj, writeCalls);
  assert.equal(prev.writeCount, 2);
  assert.ok(prev.changedLabels.includes('大纲铁律'));
  assert.ok(prev.items[0].detail.includes('权限测试铁律'));
  assert.equal(proj.ironRules, '原始铁律', '预演绝不能改动传入的项目对象');
});

import { addCharacter, updateCharacter, deleteCharacter as removeCharacterCard, upsertCharactersBatch, buildCharactersPromptBlock, createCharacterCard } from '../src/lib/characters';
import { buildPromptA, buildPromptB, buildPromptC } from '../src/lib/creativePrompts';
import { getSpread } from '../src/data/spreads';

test('角色档案卡：清洗、同名合并、批量建群像只覆盖传入字段', () => {
  const dirty = mergeCreativeProject({ ...DEFAULT_CREATIVE_PROJECT, characters: [null, { id: '', name: '  ', desire: '' }, { name: '夏栀', roleType: '女反派', desire: '查明真相' }] });
  assert.equal(dirty.characters.length, 1, '无名且全空的坏卡被过滤');
  assert.equal(dirty.characters[0].roleType, '反派', '定位文本自动归一化');

  const batch1 = upsertCharactersBatch(dirty, [
    { name: '顾星河', roleType: '核心配角', desire: '保住社团活动室', wound: '怕被朋友抛下' },
    { name: '林小满', roleType: '群像配角', desire: '考进前五十' },
  ]);
  assert.equal(batch1.project.characters.length, 3);
  assert.deepEqual(batch1.created, ['顾星河', '林小满']);

  // 同名只更新传入的 flaw，不清空原有 desire
  const batch2 = upsertCharactersBatch(batch1.project, [{ name: '顾星河', flaw: '过度讲义气替人背锅' }]);
  assert.equal(batch2.project.characters.length, 3, '同名更新不重复建卡');
  assert.deepEqual(batch2.updated, ['顾星河']);
  const gxh = batch2.project.characters.find((c) => c.name === '顾星河')!;
  assert.equal(gxh.desire, '保住社团活动室', 'merge 更新保留未传入的旧字段');
  assert.equal(gxh.flaw, '过度讲义气替人背锅');
});

test('角色提示词块与模板 A/B/C 自动注入（含秘密防剧透标记与视角标记）', () => {
  const proj = mergeCreativeProject({
    ...DEFAULT_CREATIVE_PROJECT,
    povCharacter: '夏栀',
    characters: [
      createCharacterCard({ name: '夏栀', roleType: '主角', desire: '赢回资格', flaw: '好胜不肯求助', secret: '母亲签过字' }),
      createCharacterCard({ name: '沈聿', roleType: '反派', desire: '掩盖事故' }),
    ],
  });
  const block = buildCharactersPromptBlock(proj);
  assert.ok(block.includes('### 夏栀（主角）【当前视角人物】'));
  assert.ok(block.includes('秘密与底牌'));
  assert.ok(block.includes('严禁'));
  assert.ok(block.includes('母亲签过字'));
  assert.ok(block.includes('### 沈聿（反派）'));

  const spThree = getSpread('three');
  const sampleCards = spThree.positions.map((p, i) => ({ positionId: p.id, cardId: i, reversed: false, revealed: true, drawOrder: i }));
  const pa = buildPromptA(proj, spThree, sampleCards);
  const pb = buildPromptB(proj);
  const pc = buildPromptC(proj);
  assert.ok(pa.includes('【多角色档案卡'));
  assert.ok(pb.includes('【多角色档案卡') && pb.includes('母亲签过字') && pb.includes('沈聿'));
  assert.ok(pc.includes('【角色档案卡基准') && pc.includes('OOC'));

  // 无角色卡时不注入空区块
  const emptyProj = mergeCreativeProject(DEFAULT_CREATIVE_PROJECT);
  assert.ok(!buildPromptB(emptyProj).includes('【多角色档案卡'));
});

test('抽牌档案保留 aiReading 与拍板备注 note，纯空白字段不落库', () => {
  const merged = mergeCreativeProject({
    ...DEFAULT_CREATIVE_PROJECT,
    drawArchive: [
      { id: 'a1', sessionId: 's1', createdAt: 't', spreadId: 'three', stage: 'chapter', label: '', cards: [], aiReading: '当时 AI 的原型结论', note: '拍板走 A 线' },
      { id: 'a2', sessionId: 's2', createdAt: 't', spreadId: 'three', stage: 'chapter', label: '', cards: [], aiReading: '   ', note: '' },
    ],
  });
  assert.equal(merged.drawArchive[0].aiReading, '当时 AI 的原型结论');
  assert.equal(merged.drawArchive[0].note, '拍板走 A 线');
  assert.equal(merged.drawArchive[1].aiReading, undefined);
  assert.equal(merged.drawArchive[1].note, undefined);

  const pWithChars = addCharacter(mergeCreativeProject(DEFAULT_CREATIVE_PROJECT), { name: '测试人', desire: '测试' });
  const cleaned = mergeCreativeProject(JSON.parse(JSON.stringify(pWithChars)));
  assert.equal(cleaned.characters.length, 1);
  assert.equal(cleaned.characters[0].name, '测试人');
  const afterUpd = updateCharacter(cleaned, cleaned.characters[0].id, { desire: '新欲望' });
  assert.equal(afterUpd.characters[0].desire, '新欲望');
  assert.equal(removeCharacterCard(afterUpd, afterUpd.characters[0].id).characters.length, 0);
});

import { paginateSectionText, executeReadTool } from '../src/lib/agentReadTools';
import { createChatThread, switchChatThread, renameChatThread, deleteChatThread } from '../src/lib/chatThreads';

test('paginateSectionText 纯分页：边界、nextOffset 与越界 offset 精确处理', () => {
  const t = 'abcdefghijklmnopqrst'; // 20 字符
  const p1 = paginateSectionText(t, 0, 8);
  assert.deepEqual([p1.start, p1.end, p1.nextOffset, p1.hasMore], [0, 8, 8, true]);
  assert.equal(p1.slice, 'abcdefgh');
  const p2 = paginateSectionText(t, p1.nextOffset, 8);
  assert.equal(p2.slice, 'ijklmnop');
  assert.equal(p2.nextOffset, 16);
  const p3 = paginateSectionText(t, p2.nextOffset, 8);
  assert.equal(p3.slice, 'qrst');
  assert.equal(p3.hasMore, false);
  assert.equal(p3.nextOffset, 20);

  const over = paginateSectionText(t, 999, 8);
  assert.equal(over.start, 20);
  assert.equal(over.slice, '');
  assert.equal(over.hasMore, false);

  const neg = paginateSectionText(t, -5, 5);
  assert.equal(neg.start, 0);
  assert.equal(neg.slice, 'abcde');
});

test('read_project_sections 支持 offset 续读且 character 与 characters 别名不串线', () => {
  const longText = 'ABCD'.repeat(3000) + 'END_MARK'; // 12008 字
  const proj = mergeCreativeProject({ ...DEFAULT_CREATIVE_PROJECT, povCharacter: '夏栀', draftEdited: longText, characters: [{ ...createCharacterCard({ name: '沈聿', desire: '藏秘密' }) }] });
  const r1 = executeReadTool({ name: 'read_project_sections', args: { sections: ['draftEdited'], offset: 0, maxChars: 2000 } }, proj);
  assert.ok(r1.ok);
  assert.ok(r1.result.includes('offset: '), '分页结果给出精确续读 offset');
  const m = r1.result.match(/offset: (\d+)/);
  assert.ok(m);
  const nextOff = Number(m![1]);
  assert.ok(nextOff > 0 && nextOff < longText.length);
  const r2 = executeReadTool({ name: 'read_project_sections', args: { sections: ['draftEdited'], offset: nextOff, maxChars: 2000 } }, proj);
  assert.ok(r2.result.includes(`［第 ${nextOff + 1}–`), '第二次读取从上次结束位置开始而非从头读');
  assert.ok(!r2.result.includes('［第 1–'));

  // 别名消歧：character（单数）仍读视角角色与人设缺陷，characters 读角色档案卡
  const single = executeReadTool({ name: 'read_project_sections', args: { sections: ['character'] } }, proj);
  assert.ok(single.result.includes('视角角色：夏栀') && !single.result.includes('沈聿'), 'character 不被 characters 覆盖');
  const plural = executeReadTool({ name: 'read_project_sections', args: { sections: ['characters'] } }, proj);
  assert.ok(plural.result.includes('沈聿') && plural.result.includes('角色档案卡'));
});

test('多聊天线程：旧对话归入默认线程、新建/切换/重命名/删除均隔离上下文', () => {
  const legacyChat = Array.from({ length: 60 }, (_, i) => ({ id: 'm' + i, role: 'user' as const, content: '旧消息' + i, createdAt: 't' }));
  const legacy = mergeCreativeProject({ ...DEFAULT_CREATIVE_PROJECT, aiChat: legacyChat });
  assert.equal(legacy.chatThreads.length, 1);
  assert.equal(legacy.chatThreads[0].title, '默认对话');
  assert.equal(legacy.chatThreads[0].messages.length, 60, '旧 60 条对话迁移进默认线程且不被截断');
  assert.equal(legacy.aiChat.length, 60);

  const p2 = createChatThread(legacy, '开题脑洞');
  assert.equal(p2.chatThreads.length, 2);
  assert.equal(p2.aiChat.length, 0, '新线程初始消息为空');
  assert.equal(p2.chatThreads[0].messages.length, 60, '切走后旧线程消息保留在 chatThreads');

  const p2WithMsg = mergeCreativeProject({ ...p2, aiChat: [{ id: 'n1', role: 'user', content: '新线程的第一条', createdAt: 't2' }] });
  assert.equal(p2WithMsg.chatThreads[1].messages.length, 1);
  assert.equal(p2WithMsg.chatThreads[0].messages.length, 60, '新线程写消息不污染默认线程');

  const renamed = renameChatThread(p2WithMsg, p2WithMsg.activeChatThreadId, '  分卷细纲讨论  ');
  assert.equal(renamed.chatThreads[1].title, '分卷细纲讨论');

  const backToOld = switchChatThread(renamed, legacy.activeChatThreadId);
  assert.equal(backToOld.aiChat.length, 60);
  assert.equal(backToOld.aiChat[59].content, '旧消息59');

  // 删除当前默认线程 → 切到「分卷细纲讨论」并保留其消息
  const afterDel = deleteChatThread(backToOld, backToOld.activeChatThreadId);
  assert.equal(afterDel.chatThreads.length, 1);
  assert.equal(afterDel.aiChat.length, 1);
  assert.equal(afterDel.aiChat[0].content, '新线程的第一条');
  assert.equal(deleteChatThread(afterDel, afterDel.activeChatThreadId).chatThreads.length, 1, '最后一个线程不可删除');
});

import { clampBoardZoom, computeFitZoom, MIN_BOARD_ZOOM, MAX_BOARD_ZOOM } from '../src/lib/boardZoom';
import {
  extractSearchQuery, formatWebSearchToolResult, selectWebSearchBatch,
  buildWebSearchDisabledLogs, isWebSearchToolCall,
} from '../src/lib/agentWebSearch';
import { partitionToolCalls } from '../src/lib/toolPermissions';

test('boardZoom：牌布缩放夹取与适应屏幕推荐值', () => {
  assert.equal(clampBoardZoom(10), MIN_BOARD_ZOOM);
  assert.equal(clampBoardZoom(200), MAX_BOARD_ZOOM);
  assert.equal(clampBoardZoom(105), 105);
  assert.equal(clampBoardZoom(Number.NaN), 100);

  const zodiac = computeFitZoom(13, 1200, 980, 900);
  assert.ok(zodiac < 100 && zodiac >= MIN_BOARD_ZOOM, `13 张大牌阵应缩小推荐，实得 ${zodiac}`);
  assert.equal(zodiac % 5, 0, '适应缩放按 5% 取整');

  const smallWide = computeFitZoom(3, 1200, 320, 900);
  assert.equal(smallWide, 100, '小牌阵宽屏高度适中不缩小');

  const narrow = computeFitZoom(6, 400, 600, 800);
  const wide = computeFitZoom(6, 1400, 600, 800);
  assert.ok(narrow < wide, '窄屏应比宽屏推荐更小缩放');
  assert.equal(computeFitZoom(13, 200, 5000, 300), MIN_BOARD_ZOOM, '极小空间下限不低于 55%');
});

test('agentWebSearch：查询提取、结果格式化、限额挑选与开关拦截', () => {
  assert.equal(isWebSearchToolCall('web_search'), true);
  assert.equal(isWebSearchToolCall('webSearch'), true);
  assert.equal(isWebSearchToolCall('read_project_sections'), false);
  assert.equal(extractSearchQuery({ query: '  竞赛   保送\n政策  ' }), '竞赛 保送 政策');
  assert.equal(extractSearchQuery({ q: '关键词B' }), '关键词B');
  assert.equal(extractSearchQuery(undefined), '');

  const formatted = formatWebSearchToolResult('保送政策', {
    engineUsed: 'Tavily Search API',
    results: [
      { title: '政策文件A', url: 'https://example.test/a', snippet: ' 省一等奖  保送细则 ' + '长'.repeat(600), source: 'tavily' },
      { title: '政策文件B', url: 'https://example.test/b', snippet: '综合排名要求', source: 'tavily' },
    ],
  }, 5);
  assert.ok(formatted.includes('政策文件A') && formatted.includes('https://example.test/a') && formatted.includes('保送细则'));
  assert.ok(formatted.includes('不要整段照抄网页'));
  assert.ok(formatted.length < 1000, '超长摘要截断到 480 字');
  const emptyFmt = formatWebSearchToolResult('空词', { engineUsed: '内置', results: [] });
  assert.ok(emptyFmt.includes('未检索到可用结果') && emptyFmt.includes('不要编造来源'));

  const calls = [1, 2, 3].map((i) => ({ name: 'web_search', args: { query: `q${i}` } }));
  const half = selectWebSearchBatch(calls, 3);
  assert.equal(half.toRun.length, 1);
  assert.equal(half.skippedCount, 2);
  const batchCap = selectWebSearchBatch(calls, 0);
  assert.equal(batchCap.toRun.length, 2);
  assert.equal(batchCap.skippedCount, 1);
  assert.equal(selectWebSearchBatch(calls, 4).toRun.length, 0);

  const disabled = buildWebSearchDisabledLogs(calls);
  assert.equal(disabled.length, 3);
  assert.ok(disabled.every((d) => !d.ok && d.kind === 'read' && d.summary.includes('开关未开启')));

  const part = partitionToolCalls([{ name: 'web_search', args: { query: 'x' } }, { name: 'update_project_section', args: { key: 'ironRules', text: 'y' } }]);
  assert.equal(part.readCalls.length, 1);
  assert.equal(part.readCalls[0].name, 'web_search');
  assert.equal(part.writeCalls.length, 1, 'web_search 归只读通道，写工具仍走写通道');
});

import { SPREADS, getSpread, getAllSpreads, findSpread, setCustomSpreadsRegistry } from '../src/data/spreads';
import {
  createBlankCustomSpread, toCustomSpread, sanitizeCustomSpread, sanitizeCustomSpreads,
  upsertCustomSpread, deleteCustomSpread, appendCustomPosition, removeCustomPosition,
  moveCustomPositionOrder, generateCustomSpreadId, uniqueCustomName, MAX_CUSTOM_POSITIONS,
} from '../src/lib/customSpreads';
import {
  filterRecordsForReview, formatReviewCollection, hasReviewContent,
} from '../src/lib/reviewNotes';
import { executeProjectTools } from '../src/lib/agentTools';

test('自定义牌阵：草稿创建、模板复制、牌位增删排序与边界清洗（项14）', () => {
  const blank = createBlankCustomSpread('custom_unit_1');
  assert.equal(blank.category, 'custom');
  assert.equal(blank.layoutKind, 'custom');
  assert.equal(blank.positions.length, 3);

  const celtic = SPREADS.find((s) => s.id === 'celtic')!;
  const fromTpl = toCustomSpread(celtic, 'custom_unit_2', '我的十字阵');
  assert.equal(fromTpl.positions.length, celtic.positions.length);
  assert.ok(fromTpl.positions.every((p) => !p.rotate), '复制模板剥离旋转特殊逻辑避免交叉牌 id 依赖');
  assert.equal(fromTpl.layoutKind, 'custom');

  const dirty = sanitizeCustomSpread({
    id: 'custom_unit_3', name: '  ', boardHeight: 50, cardWidth: 999,
    positions: [
      { id: 'dup', name: '', hint: 'h1', x: -20, y: 120 },
      { id: 'dup', name: '二号位', x: 60, y: 40 },
      { name: '三号位', x: 50, y: 50 },
    ],
  })!;
  assert.equal(dirty.name, '未命名自定义牌阵');
  assert.equal(dirty.positions[0].name, '牌位 1');
  assert.equal(dirty.positions[0].x, 6);
  assert.equal(dirty.positions[0].y, 92);
  assert.equal(new Set(dirty.positions.map((p) => p.id)).size, 3, '重复牌位 id 自动去重');
  assert.equal(dirty.boardHeight, 420);
  assert.equal(dirty.cardWidth, 130);
  assert.equal(sanitizeCustomSpread({ id: 'bad_id', positions: [{ id: 'a' }] }), null, '非 custom_ 前缀拒绝入库');
  assert.equal(sanitizeCustomSpread({ id: 'custom_empty', positions: [] }), null, '空牌位拒绝入库');
  const many = sanitizeCustomSpread({ id: 'custom_many', positions: Array.from({ length: 40 }, (_, i) => ({ id: `x${i}`, x: 10, y: 10 })) })!;
  assert.equal(many.positions.length, MAX_CUSTOM_POSITIONS, '牌位数量封顶 24');

  let list = upsertCustomSpread([], blank);
  list = upsertCustomSpread(list, fromTpl);
  assert.equal(list.length, 2);
  list = upsertCustomSpread(list, { ...blank, name: '改过的名字' });
  assert.equal(list.length, 2, '同 id 更新不新增');
  assert.equal(list[1].name, '改过的名字');
  assert.deepEqual(sanitizeCustomSpreads([blank, blank, { id: 'x' }]).length, 1, '清洗去重 id 并过滤非法项');
  assert.equal(deleteCustomSpread(list, 'custom_unit_2').length, 1);

  const with4 = appendCustomPosition(blank);
  assert.equal(with4.positions.length, 4);
  assert.ok(!with4.positions.some((p, idx) => with4.positions.findIndex((q) => q.id === p.id) !== idx), '新增牌位 id 不重复');
  const reordered = moveCustomPositionOrder(with4, with4.positions[3].id, -3);
  assert.equal(reordered.positions[0].id, with4.positions[3].id);
  assert.equal(reordered.positions[0].x, with4.positions[3].x, '调抽牌顺序不改变牌布坐标');
  let single = removeCustomPosition(blank, 'p1');
  assert.equal(single.positions.length, 2);
  single = removeCustomPosition(single, 'p2');
  single = removeCustomPosition(single, 'p3');
  assert.equal(single.positions.length, 1, '至少保留 1 个牌位');

  assert.notEqual(generateCustomSpreadId([`custom_${'abc'}`], 'abc'), 'custom_abc');
  assert.equal(uniqueCustomName('星盘', ['星盘', '星盘 (2)']), '星盘 (3)');
});

test('自定义牌阵：注册表接入 getSpread/getAllSpreads、AI 工具查询与 navigate 跳转（项14）', () => {
  try {
    const custom = toCustomSpread(SPREADS.find((s) => s.id === 'three')!, 'custom_ai_spread', '我的三方阵');
    setCustomSpreadsRegistry([custom]);
    assert.equal(getSpread('custom_ai_spread').name, '我的三方阵');
    assert.equal(findSpread('custom_ai_spread')?.id, 'custom_ai_spread');
    assert.equal(getAllSpreads().length, SPREADS.length + 1);

    const r1 = executeProjectTools(baseProject(), [{ name: 'read_spread_library', args: {} }], { records: [] });
    assert.ok(r1.logs[0].result.includes('custom_ai_spread') && r1.logs[0].result.includes('我的三方阵'), 'AI 牌阵目录工具返回自定义牌阵');
    const r2 = executeProjectTools(baseProject(), [{ name: 'read_spread_library', args: { query: '我的三方' } }], { records: [] });
    assert.ok(r2.logs[0].result.includes('核心') || r2.logs[0].result.includes('[ '), '可按名称查询自定义牌阵详细牌位');
    const r3 = executeProjectTools(baseProject(), [{ name: 'navigate', args: { spreadId: '我的三方阵' } }], { records: [] });
    assert.ok(r3.workspaceCmds.some((c) => c.spreadId === 'custom_ai_spread'), 'AI navigate 工具能跳转到自定义牌阵 id');
  } finally {
    setCustomSpreadsRegistry([]);
  }
});

test('事后复盘：状态与文字判定、按牌阵/牌/关键词筛选、复盘集与单条导出格式（项15）', () => {
  const r1 = {
    id: 'rA', createdAt: '2026-12-01T08:00:00.000Z', spreadId: 'three', topic: 'career', question: '本周面试结果如何',
    cards: [{ positionId: 'p1', cardId: 0, reversed: false, revealed: true, drawOrder: 0 }, { positionId: 'p2', cardId: 17, reversed: true, drawOrder: 1 }],
    aiReading: 'AI 认为会有新机会出现。',
    feedback: '周五正式拿到 offer，对应愚人新开始。', feedbackStatus: 'hit' as const, feedbackAt: '2026-12-06T08:00:00.000Z',
  };
  const r2 = {
    id: 'rB', createdAt: '2026-12-02T08:00:00.000Z', spreadId: 'single', topic: 'general', question: '今日心情',
    cards: [{ positionId: 'p1', cardId: 0, reversed: true, revealed: true, drawOrder: 0 }],
  };
  const r3 = {
    id: 'rC', createdAt: '2026-12-03T08:00:00.000Z', spreadId: 'three', topic: 'love', question: '关系走向',
    cards: [{ positionId: 'p1', cardId: 6, reversed: false, revealed: true, drawOrder: 0 }],
    feedbackStatus: 'partial' as const,
  };

  assert.equal(hasReviewContent(r1), true);
  assert.equal(hasReviewContent(r2), false);
  assert.equal(hasReviewContent(r3), true, '只标状态也算有复盘标记');

  assert.deepEqual(filterRecordsForReview([r1, r2, r3], { spreadId: 'three' }).map((r) => r.id), ['rA', 'rC']);
  assert.deepEqual(filterRecordsForReview([r1, r2, r3], { cardId: 0 }).map((r) => r.id), ['rA', 'rB'], 'cardId=0 愚人牌不能被当成未选');
  assert.deepEqual(filterRecordsForReview([r1, r2, r3], { cardId: 17 }).map((r) => r.id), ['rA']);
  assert.deepEqual(filterRecordsForReview([r1, r2, r3], { keyword: '正式拿到' }).map((r) => r.id), ['rA'], '关键词可搜事后反馈正文');
  assert.deepEqual(filterRecordsForReview([r1, r2, r3], { onlyReviewed: true }).map((r) => r.id), ['rA'], '只看已写复盘只保留有文字反馈的');

  const md = formatReviewCollection([r1, r3], '牌阵筛选测试');
  assert.ok(md.includes('事后复盘集（共 2 条）') && md.includes('应验 1 条') && md.includes('部分应验 1 条'));
  assert.ok(md.includes('周五正式拿到 offer') && md.includes('星星') && md.includes('愚人（正位）'));
  assert.ok(md.includes('当时 AI 深度解析'));

  const oneMd = formatReadingMarkdown({
    spread: getSpread('three'), cards: r1.cards, topic: r1.topic, question: r1.question,
    feedback: r1.feedback, feedbackStatus: r1.feedbackStatus, feedbackAt: r1.feedbackAt,
  });
  assert.ok(oneMd.includes('## 事后复盘与应验笔记') && oneMd.includes('周五正式拿到 offer'));
});

test('全量备份兼容自定义牌阵，旧备份文件恢复不清空现有自定义牌阵', () => {
  const shelf = { activeBookId: 'b1', books: [{ id: 'b1', createdAt: 't', updatedAt: 't', project: baseProject() }] };
  const custom = createBlankCustomSpread('custom_backup_1');
  const withCustom = parseFullBackupText(serializeFullBackup({ shelf, records: [], versions: {}, customSpreads: [custom] }));
  assert.equal(withCustom.customSpreads?.[0]?.id, 'custom_backup_1');

  const oldBackup = parseFullBackupText(JSON.stringify({ format: 'astral-full-backup-v1', shelf, records: [], versions: {} }));
  assert.equal(oldBackup.customSpreads, null, '旧版备份未含自定义牌阵时返回 null，App 不覆盖现有自定义牌阵');
});

import { execFileSync } from 'node:child_process';
import { readFileSync as readFsSync, existsSync } from 'node:fs';

test('Release 标签版本守卫脚本：匹配退出码 0、不一致或非 vX.Y.Z 退出码 1（项17）', () => {
  const pkgVersion = JSON.parse(readFsSync('package.json', 'utf-8')).version as string;
  execFileSync(process.execPath, ['scripts/check-tag-version.mjs', `v${pkgVersion}`], { stdio: 'pipe' });
  execFileSync(process.execPath, ['scripts/check-tag-version.mjs', `refs/tags/v${pkgVersion}`], { stdio: 'pipe' });
  for (const badTag of ['v9.9.9-not-match', 'release-1']) {
    let code = 0;
    try {
      execFileSync(process.execPath, ['scripts/check-tag-version.mjs', badTag], { stdio: 'pipe' });
    } catch (e) {
      code = (e as { status?: number }).status || -1;
    }
    assert.equal(code, 1, `标签 ${badTag} 应退出码 1，实际 ${code}`);
  }
  // 发布模板脚本必须存在且已被 git 追踪，防止 CI 全新 checkout 打包缺文件
  for (const f of ['scripts/release/start-server.mjs', 'scripts/release/start.bat', 'scripts/release/start.sh', 'scripts/release/README.md']) {
    assert.ok(existsSync(f), `发布模板文件应存在：${f}`);
  }
});


import { normalizeServerUrl, buildSyncApiUrl, qrSvgMarkup } from '../src/lib/syncBridge';
// @ts-expect-error 纯 Node mjs 同步桥模块无 TS 声明
import { createMobileSyncServer } from '../scripts/mobile-sync-core.mjs';
import fsMod from 'node:fs';
import osMod from 'node:os';
import pathMod from 'node:path';
import eventsMod from 'node:events';

test('手机同步桥前端工具：地址规范化、API 拼接与二维码 SVG', () => {
  assert.equal(normalizeServerUrl(''), '');
  assert.equal(normalizeServerUrl('192.168.1.20:3000/mobile/'), 'http://192.168.1.20:3000');
  assert.equal(normalizeServerUrl('https://192.168.1.20:8443/'), 'https://192.168.1.20:8443');
  assert.equal(buildSyncApiUrl('', '/api/mobile-sync/info'), '/api/mobile-sync/info');
  assert.equal(buildSyncApiUrl('192.168.1.20:3000', '/api/mobile-sync/push'), 'http://192.168.1.20:3000/api/mobile-sync/push');
  const svg = qrSvgMarkup('http://192.168.1.20:3000/mobile/', 120);
  assert.ok(svg.includes('<svg') && svg.includes('<path') && svg.includes('width="120"'));
});

test('局域网双向同步桥：双信箱独立、rev 自增、参数与结构校验、CORS 放行', async () => {
  const dir = fsMod.mkdtempSync(pathMod.join(osMod.tmpdir(), 'astral-sync-test-'));
  const server = createMobileSyncServer({ dir });
  server.listen(0, '127.0.0.1');
  await eventsMod.once(server, 'listening');
  const addr = server.address() as { port: number };
  const base = `http://127.0.0.1:${addr.port}`;

  const mkBackup = (marker: string) => JSON.stringify({
    format: 'astral-full-backup-v1',
    shelf: { activeBookId: 'b1', books: [{ id: 'b1', createdAt: 't', updatedAt: 't', project: baseProject({ ironRules: marker }) }] },
    records: [], versions: {},
  });

  try {
    const info = await fetch(`${base}/api/mobile-sync/info`).then((r) => r.json()) as { ok: boolean; lanAddresses: string[]; boxes: Record<string, unknown> };
    assert.equal(info.ok, true);
    assert.ok(Array.isArray(info.lanAddresses));
    assert.equal(info.boxes['web-to-mobile'], null);

    // 空信箱拉取 404，且返回 CORS *
    const emptyRes = await fetch(`${base}/api/mobile-sync/pull?box=web-to-mobile`);
    assert.equal(emptyRes.status, 404);
    assert.equal(emptyRes.headers.get('access-control-allow-origin'), '*');
    assert.equal((await emptyRes.json() as { ok: boolean }).ok, false);

    // OPTIONS 预检 204
    const optRes = await fetch(`${base}/api/mobile-sync/push`, { method: 'OPTIONS' });
    assert.equal(optRes.status, 204);

    // 非法 box 400、坏 JSON 400、非法备份结构 400
    const badBox = await fetch(`${base}/api/mobile-sync/push`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ box: 'hack', backupText: '{}' }) });
    assert.equal(badBox.status, 400);
    const badJson = await fetch(`${base}/api/mobile-sync/push`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'not-json{' });
    assert.equal(badJson.status, 400);
    const badStruct = await fetch(`${base}/api/mobile-sync/push`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ box: 'web-to-mobile', backupText: '{"hello":1}' }) });
    assert.equal(badStruct.status, 400);

    // 电脑 -> 手机 两次推送 rev 递增
    const p1 = await fetch(`${base}/api/mobile-sync/push`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ box: 'web-to-mobile', backupText: mkBackup('电脑第一版'), fromLabel: '电脑A' }) }).then((r) => r.json()) as { ok: boolean; meta: { rev: number; fromLabel: string } };
    assert.equal(p1.ok, true);
    assert.equal(p1.meta.rev, 1);
    assert.equal(p1.meta.fromLabel, '电脑A');

    await fetch(`${base}/api/mobile-sync/push`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ box: 'web-to-mobile', backupText: mkBackup('电脑第二版') }) });
    const pullW = await fetch(`${base}/api/mobile-sync/pull?box=web-to-mobile`).then((r) => r.json()) as { ok: boolean; meta: { rev: number }; backupText: string };
    assert.equal(pullW.meta.rev, 2);
    assert.ok(pullW.backupText.includes('电脑第二版'));

    // 手机 -> 电脑 使用另一个信箱，互不污染
    await fetch(`${base}/api/mobile-sync/push`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ box: 'mobile-to-web', backupText: mkBackup('手机回传版'), fromLabel: '手机端' }) });
    const pullM = await fetch(`${base}/api/mobile-sync/pull?box=mobile-to-web`).then((r) => r.json()) as { meta: { rev: number }; backupText: string };
    assert.equal(pullM.meta.rev, 1);
    assert.ok(pullM.backupText.includes('手机回传版'));
    const pullWAgain = await fetch(`${base}/api/mobile-sync/pull?box=web-to-mobile`).then((r) => r.json()) as { meta: { rev: number } };
    assert.equal(pullWAgain.meta.rev, 2, '手机推送绝不能覆盖电脑→手机信箱');
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fsMod.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});


import { parseQrPayload } from '../src/lib/qrLink';
import { compareVersions, computeHasUpdate, normalizeGithubReleaseJson } from '../src/lib/appUpdate';
import { buildPromptB } from '../src/lib/creativePrompts';
import { buildContinuationInstruction } from '../src/lib/continuation';
// @ts-expect-error 纯 Node mjs 模块无 TS 声明
import { createAppUpdateServer, extractZipBufferToDir } from '../scripts/app-updater-core.mjs';
import zlibMod from 'node:zlib';
import httpMod from 'node:http';

test('扫码链接解析：同步地址、手机页链接、备份链接、内嵌 JSON、普通链接与文本分类正确', () => {
  const s1 = parseQrPayload('http://192.168.1.8:8080/mobile/');
  assert.equal(s1.kind, 'sync-url');
  if (s1.kind === 'sync-url') assert.equal(s1.url, 'http://192.168.1.8:8080');

  const s2 = parseQrPayload('astral-tarot://sync?server=http%3A%2F%2F192.168.1.20%3A3000');
  assert.equal(s2.kind, 'sync-url');
  if (s2.kind === 'sync-url') assert.equal(s2.url, 'http://192.168.1.20:3000');

  const s3 = parseQrPayload('192.168.1.99:8080');
  assert.equal(s3.kind, 'sync-url');
  if (s3.kind === 'sync-url') assert.equal(s3.url, 'http://192.168.1.99:8080');

  const b1 = parseQrPayload('https://raw.githubusercontent.com/abc/def/main/backup.json');
  assert.equal(b1.kind, 'backup-link');

  const rawJson = JSON.stringify({ shelf: { books: [{ id: 'b1' }] } });
  const b2 = parseQrPayload(rawJson);
  assert.equal(b2.kind, 'backup-json');

  const u1 = parseQrPayload('https://github.com/3508890660-a11y/tarot-simulator/releases');
  assert.equal(u1.kind, 'url');

  const t1 = parseQrPayload('今晚八点开题讨论');
  assert.equal(t1.kind, 'text');
});

test('在线更新版本比较与 Release JSON 解析：只认 Release 的静态 zip 资产', () => {
  assert.equal(compareVersions('0.22.0', '0.21.10'), 1);
  assert.equal(compareVersions('v0.21.0', '0.21.0'), 0);
  assert.equal(computeHasUpdate('0.21.0', 'v0.22.0'), true);
  assert.equal(computeHasUpdate('0.22.0', 'v0.21.9'), false);
  assert.equal(computeHasUpdate('0.22.0', 'nightly-build'), false);

  const info = normalizeGithubReleaseJson({
    tag_name: 'v0.22.0',
    assets: [
      { name: 'astral-mobile-android-source-v0.22.0.zip', browser_download_url: 'https://example.com/src.zip' },
      { name: 'astral-tarot-v0.22.0.zip', browser_download_url: 'https://example.com/web.zip' },
    ],
  }, '0.21.0', 'a/b');
  assert.equal(info.hasUpdate, true);
  assert.equal(info.zipAssetUrl, 'https://example.com/web.zip', '必须选中 astal-tarot 前端发布包而不是 android source 包');
});

test('提示词修复回归：模板 B 补注大纲铁律与避开套路，自动续写轻指令不重复尾部', () => {
  const p = baseProject({ ironRules: '女主绝不在雨夜独自出门', avoidTropes: '误会拖五章', chapterTask: '女主修好台灯' });
  const b = buildPromptB(p);
  assert.ok(b.includes('大纲铁律（最高优先级，正文绝不能违背') && b.includes('女主绝不在雨夜独自出门'), '模板 B 必须注入大纲铁律');
  assert.ok(b.includes('误会拖五章'), '模板 B 必须注入避开套路');
  const instr = buildContinuationInstruction();
  assert.ok(instr.length < 500 && !instr.includes('……'), '自动续写轻指令短小且不重复嵌入 600 字尾部');
});

function makeZipTestBuffer(files: { name: string; content: string }[]): Buffer {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const parts: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const nameBuf = Buffer.from(f.name, 'utf8');
    const data = Buffer.from(f.content, 'utf8');
    const comp = zlibMod.deflateRawSync(data);
    const crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26); lh.writeUInt16LE(0, 28);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28); ch.writeUInt32LE((0o100644 << 16) >>> 0, 38); ch.writeUInt32LE(offset, 42);
    parts.push(lh, nameBuf, comp);
    centrals.push(Buffer.concat([ch, nameBuf]));
    offset += lh.length + nameBuf.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(files.length, 8); eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, eocd]);
}

test('GitHub 在线更新器：真实检查/下载/解压/热替换/同步目录不动/一键回滚与路径穿越拦截', async () => {
  const tmpBase = fsMod.mkdtempSync(pathMod.join(osMod.tmpdir(), 'astral-updater-test-'));
  const appRoot = pathMod.join(tmpBase, 'site');
  fsMod.mkdirSync(pathMod.join(appRoot, 'mobile'), { recursive: true });
  fsMod.mkdirSync(pathMod.join(appRoot, 'assets'), { recursive: true });
  fsMod.mkdirSync(pathMod.join(appRoot, 'sync-data'), { recursive: true });
  fsMod.writeFileSync(pathMod.join(appRoot, 'index.html'), 'OLD INDEX');
  fsMod.writeFileSync(pathMod.join(appRoot, 'mobile', 'index.html'), 'OLD MOBILE');
  fsMod.writeFileSync(pathMod.join(appRoot, 'assets', 'old.js'), 'old');
  fsMod.writeFileSync(pathMod.join(appRoot, 'sync-data', 'keep.txt'), 'KEEP SYNC DATA');

  const goodZip = makeZipTestBuffer([
    { name: 'astral-tarot-v0.22.0/index.html', content: 'NEW INDEX MARKER' },
    { name: 'astral-tarot-v0.22.0/mobile/index.html', content: 'NEW MOBILE MARKER' },
    { name: 'astral-tarot-v0.22.0/assets/new.js', content: 'new-script' },
    { name: 'astral-tarot-v0.22.0/VERSION.txt', content: 'Version: v0.22.0' },
  ]);
  const evilZip = makeZipTestBuffer([
    { name: '../escaped-pwn.txt', content: 'pwned' },
    { name: 'astral-tarot-v0.23.0/index.html', content: 'EVIL INDEX' },
  ]);

  let currentZip = goodZip;
  const ghServer = httpMod.createServer((req, res) => {
    if (req.url?.startsWith('/asset.zip')) { res.writeHead(200, { 'Content-Type': 'application/zip' }); res.end(currentZip); return; }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      tag_name: 'v0.22.0', name: 'v0.22.0 测试版', body: '更新说明文本', html_url: 'http://127.0.0.1/release',
      assets: [{ name: 'astral-tarot-v0.22.0.zip', browser_download_url: `http://127.0.0.1:${(ghServer.address() as { port: number }).port}/asset.zip` }],
    }));
  });
  ghServer.listen(0, '127.0.0.1');
  await eventsMod.once(ghServer, 'listening');
  const ghBase = `http://127.0.0.1:${(ghServer.address() as { port: number }).port}`;

  const upServer = createAppUpdateServer({ rootDir: appRoot, currentVersion: '0.21.0', apiBase: ghBase, allowLocalUrls: true });
  upServer.listen(0, '127.0.0.1');
  await eventsMod.once(upServer, 'listening');
  const upBase = `http://127.0.0.1:${(upServer.address() as { port: number }).port}`;

  const pollTask = async () => {
    for (let i = 0; i < 60; i++) {
      const s = await fetch(`${upBase}/api/app-update/status`).then((r) => r.json()) as { task: { phase: string; message: string }; currentVersion: string };
      if (s.task.phase === 'done' || s.task.phase === 'error') return s;
      await new Promise((r) => setTimeout(r, 120));
    }
    throw new Error('轮询更新任务超时');
  };

  try {
    const st0 = await fetch(`${upBase}/api/app-update/status`).then((r) => r.json()) as { ok: boolean; currentVersion: string };
    assert.equal(st0.ok, true);
    assert.equal(st0.currentVersion, '0.21.0');

    const chk = await fetch(`${upBase}/api/app-update/check`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).then((r) => r.json()) as { ok: boolean; result: { hasUpdate: boolean; zipAssetUrl: string } };
    assert.equal(chk.ok, true);
    assert.equal(chk.result.hasUpdate, true);
    assert.equal(chk.result.zipAssetUrl, `${ghBase}/asset.zip`);

    const ap1 = await fetch(`${upBase}/api/app-update/apply`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ assetUrl: chk.result.zipAssetUrl, tag: 'v0.22.0' }) });
    assert.equal(ap1.status, 202);
    const r1 = await pollTask();
    assert.equal(r1.task.phase, 'done', r1.task.message);
    assert.equal(r1.currentVersion, '0.22.0');
    assert.ok(fsMod.readFileSync(pathMod.join(appRoot, 'index.html'), 'utf-8').includes('NEW INDEX MARKER'));
    assert.ok(fsMod.existsSync(pathMod.join(appRoot, 'assets', 'new.js')));
    assert.ok(!fsMod.existsSync(pathMod.join(appRoot, 'assets', 'old.js')), '旧 assets 目录应被干净替换');
    assert.equal(fsMod.readFileSync(pathMod.join(appRoot, 'sync-data', 'keep.txt'), 'utf-8'), 'KEEP SYNC DATA');

    // 一键回滚恢复旧文件
    const rb = await fetch(`${upBase}/api/app-update/rollback`, { method: 'POST' }).then((r) => r.json()) as { ok: boolean };
    assert.equal(rb.ok, true);
    assert.equal(fsMod.readFileSync(pathMod.join(appRoot, 'index.html'), 'utf-8'), 'OLD INDEX');
    assert.ok(fsMod.existsSync(pathMod.join(appRoot, 'assets', 'old.js')));

    // 非白名单域名资产 URL 拒绝（400）
    const badDomain = await fetch(`${upBase}/api/app-update/apply`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ assetUrl: 'https://evil.example.com/a.zip' }) });
    assert.equal(badDomain.status, 400);

    // 路径穿越恶意 zip 在解压阶段被拒，rootDir 保持原样，外部不出现 escaped-pwn.txt
    currentZip = evilZip;
    await fetch(`${upBase}/api/app-update/apply`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ assetUrl: `${ghBase}/asset.zip`, tag: 'v0.23.0' }) });
    const r2 = await pollTask();
    assert.equal(r2.task.phase, 'error');
    assert.ok(r2.task.message.includes('安全限制'), r2.task.message);
    assert.ok(!fsMod.existsSync(pathMod.join(tmpBase, 'escaped-pwn.txt')), '绝不写出越界文件');
    assert.equal(fsMod.readFileSync(pathMod.join(appRoot, 'index.html'), 'utf-8'), 'OLD INDEX');

    // 纯函数接口也验证
    assert.throws(() => extractZipBufferToDir(evilZip, pathMod.join(tmpBase, 'out')), /安全限制/);
  } finally {
    upServer.closeAllConnections?.(); ghServer.closeAllConnections?.();
    await new Promise<void>((r) => upServer.close(() => r()));
    await new Promise<void>((r) => ghServer.close(() => r()));
    fsMod.rmSync(tmpBase, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});


import { clipWithOmissionNote } from '../src/lib/promptClip';
import { buildPremisePrompt } from '../src/lib/creativePrompts';
import { buildSpreadAiPrompt, buildSpreadFollowUpTurn, appendFollowUpMarkdown } from '../src/lib/aiSpreadReading';
import { buildAutoContinueHistory } from '../src/lib/continuation';
import { AGENT_TOOLS_PROMPT } from '../src/lib/agentTools';
import { READ_TOOLS_PROMPT } from '../src/lib/agentReadTools';

test('P0 截断省略告知：不超限原样返回，超限给全文/已展示/剩余字数与读取方式', () => {
  const short = '短文本\n第二行';
  assert.equal(clipWithOmissionNote(short, 100, '测试段', 'premiseSummary'), short);

  const lines = Array.from({ length: 80 }, (_, i) => `第 ${i + 1} 行内容内容内容内容`).join('\n');
  const clippedTool = clipWithOmissionNote(lines, 300, '测试长段', 'premiseSummary', true);
  assert.ok(clippedTool.includes('省略提示') && clippedTool.includes(`全文共 ${lines.length} 字`), '包含省略提示与全文字数');
  assert.ok(clippedTool.includes('后还有约') && clippedTool.includes('read_project_sections'), '工具内提示可按 section 继续读取');
  assert.ok(!clippedTool.includes('第 80 行'), '确实只保留前半部分');

  const clippedExternal = clipWithOmissionNote(lines, 300, '测试长段', 'premiseSummary', false);
  assert.ok(clippedExternal.includes('省略提示') && clippedExternal.includes('请用户粘贴全文'), '外部复制模板不虚构 read_project_sections 工具');
  assert.ok(!clippedExternal.includes('read_project_sections'));
});

test('P0 铁律/七维/术语不硬切：模板 B 完整保留超 900 字铁律与超 500 字术语表', () => {
  const ironRules = Array.from({ length: 45 }, (_, i) => `铁律${i + 1}：${'绝不可违背的特殊约束条款'.repeat(2)}`).join('\n');
  const glossary = Array.from({ length: 45 }, (_, i) => `专有名词${i + 1}＝${'详细释义'.repeat(3)}`).join('；');
  assert.ok(ironRules.length > 900, `ironRules 长度 ${ironRules.length}`);
  assert.ok(glossary.length > 500, `glossary 长度 ${glossary.length}`);
  const p = baseProject({ ironRules, worldGlossary: glossary, worldOverview: '青春校园现实主义底色' });
  const pb = buildPromptB(p);
  const ruleLines = ironRules.split('\n');
  assert.ok(pb.includes(`1. ${ruleLines[0]}`) && pb.includes(`${ruleLines.length}. ${ruleLines[ruleLines.length - 1]}`) && !pb.includes('省略提示'), '模板 B 铁律全部 45 条逐行保留（自动加序号）');
  assert.ok(pb.includes(glossary), '模板 B 世界观术语表全文保留');

  const longPremise = ' premise'.repeat(600);
  const pb2 = buildPromptB(baseProject({ premiseSummary: longPremise }));
  assert.ok(pb2.includes('省略提示'), '模板 B 骨架超 3000 字带省略提示');
});

test('P1 开题特别要求近因位与优先级：全文只出现一次且在默认模板之后', () => {
  const sp = getSpread('premise_mandala') || getAllSpreads()[0];
  const extra = '本轮只对比两个校园悬疑钩子，严禁写分卷骨架';
  const prompt = buildPremisePrompt(baseProject({ premiseExtraPrompt: extra }), sp, []);
  assert.ok(prompt.includes('优先级约定'));
  assert.ok(prompt.indexOf('作者本轮特别要求（最高优先级') > prompt.indexOf('## 1.'), '特别要求放在默认小节模板之后');
  const occurrences = prompt.split(extra).length - 1;
  assert.equal(occurrences, 1, 'premiseExtraPrompt 只出现一次不重复');
});

test('P2 小牌阵分支：2 张牌用精简结构且不输出四元素统计，3 张牌保留完整格局结构', () => {
  const three = getSpread('three');
  const twoSpread = { ...three, positions: three.positions.slice(0, 2) };
  const cards2 = twoSpread.positions.map((pos, i) => ({ positionId: pos.id, cardId: i * 3, reversed: i === 1, revealed: true, drawOrder: i }));
  const p2 = buildSpreadAiPrompt({ spread: twoSpread, cards: cards2, topic: 'general', question: '今天要注意什么', style: 'full', length: 'standard' });
  assert.ok(p2.includes('牌位对照与核心矛盾'), '2 张牌输出牌位对照小节');
  assert.ok(!p2.includes('牌阵格局与能量走向'), '2 张牌不要求大牌阵格局小节');
  assert.ok(!p2.includes('四元素与灵元素分布'), '2 张牌统计块不硬凑四元素分布');

  const cards3 = three.positions.map((pos, i) => ({ positionId: pos.id, cardId: i * 3, reversed: false, revealed: true, drawOrder: i }));
  const p3 = buildSpreadAiPrompt({ spread: three, cards: cards3, topic: 'general', question: '过去现在未来', style: 'full', length: 'standard' });
  assert.ok(p3.includes('牌阵格局与能量走向'), '3 张牌保留完整格局结构');
});

test('P1 追问 history 对话流：只带初解+最近3对且角色严格交替，省略更早轮次有告知', () => {
  let reading = '初解核心结论：R0_UNIQUE_INITIAL';
  for (let i = 1; i <= 5; i++) {
    reading = appendFollowUpMarkdown(reading, `第${i}次问题 Q_MARK_${i}`, `第${i}次回答 A_MARK_${i} ` + '补充解释文字。'.repeat(180));
  }
  const turn = buildSpreadFollowUpTurn({ basePrompt: '【牌面资料】固定牌面\n【本轮解读要求】格式', currentReading: reading, followQuestion: '第6次本次追问 NOW_Q6' });
  assert.equal(turn.history.length, 8, '1 对初解 + 3 对最近追问 = 8 条 history');
  assert.equal(turn.history[0].role, 'user');
  assert.equal(turn.history[1].role, 'assistant');
  for (let i = 0; i < turn.history.length; i++) {
    assert.equal(turn.history[i].role, i % 2 === 0 ? 'user' : 'assistant', `第 ${i} 条角色严格交替`);
  }
  const allCtx = turn.prompt + '\n' + turn.history.map((m) => m.content).join('\n');
  assert.ok(turn.prompt.includes('NOW_Q6') && turn.prompt.includes('另有 2 轮'), '本次追问在最后 prompt 且告知省略 2 轮');
  assert.ok(allCtx.includes('Q_MARK_5') && allCtx.includes('A_MARK_5'), '保留最近第 5 轮');
  assert.ok(!allCtx.includes('Q_MARK_1') && !allCtx.includes('A_MARK_2'), '更老追问不重复塞进上下文');

  const autoHist = buildAutoContinueHistory(
    [{ role: 'assistant', content: '孤立助手' }, { role: 'user', content: 'U1' }, { role: 'user', content: 'U2' }, { role: 'assistant', content: 'A2' }],
    '原始长提示', '已生成的正文前半',
  );
  for (let i = 0; i < autoHist.length; i++) {
    assert.equal(autoHist[i].role, i % 2 === 0 ? 'user' : 'assistant', '自动续写 history 严格交替');
  }
  assert.equal(autoHist[autoHist.length - 1].content, '已生成的正文前半', '末条为已生成正文供无缝续写');
});

test('P1 工具说明瘦身与 P2 navigate 精确/模糊匹配：篇幅压缩且字段与枚举完整', () => {
  assert.ok(AGENT_TOOLS_PROMPT.length < 4600, `AGENT_TOOLS_PROMPT 长度 ${AGENT_TOOLS_PROMPT.length} 应小于 4600`);
  assert.ok(READ_TOOLS_PROMPT.length < 2200, `READ_TOOLS_PROMPT 长度 ${READ_TOOLS_PROMPT.length} 应小于 2200`);
  for (const kw of ['update_fields', 'upsert_character', 'read_project_sections', 'draftEdited', 'offset']) {
    assert.ok((AGENT_TOOLS_PROMPT + READ_TOOLS_PROMPT).includes(kw), `工具说明保留关键标识 ${kw}`);
  }

  const okNav = executeProjectTools(baseProject(), [{ name: 'navigate', args: { spreadId: '圣三角' } }], { records: [] });
  assert.equal(okNav.logs[0].ok, true);
  assert.ok(okNav.workspaceCmds.some((c) => c.spreadId === 'three'), `模糊中文名圣三角解析到 three（实际 ${JSON.stringify(okNav.workspaceCmds)}）`);

  const badNav = executeProjectTools(baseProject(), [{ name: 'navigate', args: { spreadId: '根本不存在的牌阵XYZ' } }], { records: [] });
  assert.equal(badNav.logs[0].ok, false);
  assert.ok(badNav.logs[0].result.includes('read_spread_library') && badNav.logs[0].result.includes('three'), '失败时返回可用牌阵示例列表');
});
