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

const baseProject = (overrides: Partial<CreativeProject> = {}): CreativeProject => ({
  ...mergeCreativeProject(DEFAULT_CREATIVE_PROJECT),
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

test('版本快照：保存与恢复只覆盖 34 个内容区块，保留当前 aiChat 与 drawArchive', () => {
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
