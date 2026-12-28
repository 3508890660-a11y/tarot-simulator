/**
 * 大容量本地持久化层：IndexedDB 为主存储，localStorage 为同步首屏镜像。
 * - 所有经 useLocalStorage / schedulePersist 写入的数据都会双写；
 * - localStorage 写满（QuotaExceededError）不再静默丢弃：只要 IndexedDB 成功即视为已保存；
 *   若 IndexedDB 不可用但 localStorage 镜像完整 → degraded（黄色提醒）；两者都写不进 → error（红色告警）；
 * - IndexedDB 写入做短防抖合并，页面隐藏 / 关闭前立即 flush，避免打字卡顿又防丢字。
 */

const DB_NAME = 'astral-tarot-storage';
const DB_VERSION = 1;
const STORE_NAME = 'kv';

export type StoragePhase = 'booting' | 'ready' | 'degraded' | 'error';

export interface StorageStatusSnapshot {
  phase: StoragePhase;
  /** indexeddb = 大容量主存储生效；local-only = IndexedDB 不可用，仅靠 localStorage（有容量上限） */
  backend: 'indexeddb' | 'local-only' | 'booting';
  lastSavedAt: string | null;
  lastError: string | null;
  pendingCount: number;
  usageBytes: number | null;
  quotaBytes: number | null;
  persisted: boolean | null;
  localMirrorFull: boolean;
}

let statusSnapshot: StorageStatusSnapshot = {
  phase: 'booting',
  backend: 'booting',
  lastSavedAt: null,
  lastError: null,
  pendingCount: 0,
  usageBytes: null,
  quotaBytes: null,
  persisted: null,
  localMirrorFull: false,
};

const listeners = new Set<() => void>();

function emitStatus(patch: Partial<StorageStatusSnapshot>) {
  const keys = Object.keys(patch) as (keyof StorageStatusSnapshot)[];
  if (keys.every((k) => statusSnapshot[k] === (patch[k] === undefined ? statusSnapshot[k] : patch[k]))) return;
  statusSnapshot = { ...statusSnapshot, ...patch };
  listeners.forEach((fn) => fn());
}

export function subscribeStorageStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function getStorageStatus(): StorageStatusSnapshot {
  return statusSnapshot;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('当前环境不支持 IndexedDB'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { db.close(); dbPromise = null; };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error || new Error('IndexedDB 打开失败'));
    };
  });
  return dbPromise;
}

export function idbGet(key: string): Promise<string | null> {
  return openDb().then((db) => new Promise<string | null>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(key);
    req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : null);
    req.onerror = () => reject(req.error || new Error('IndexedDB 读取失败'));
  }));
}

const REV_KEY_PREFIX = '__rev__:';
const REV_META_KEY = 'astral-kv-revs-v1';

/** 同一 readonly 事务里原子读取值与对应 rev，避免值与版本号错配 */
export function idbGetWithRev(key: string): Promise<{ value: string | null; rev: number }> {
  return openDb().then((db) => new Promise<{ value: string | null; rev: number }>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    let val: unknown;
    let revRaw: unknown;
    store.get(key).onsuccess = (e) => { val = (e.target as IDBRequest).result; };
    store.get(REV_KEY_PREFIX + key).onsuccess = (e) => { revRaw = (e.target as IDBRequest).result; };
    tx.oncomplete = () => {
      const value = typeof val === 'string' ? val : null;
      const rev = typeof revRaw === 'string' ? Number(revRaw) || 0 : 0;
      resolve({ value, rev });
    };
    tx.onerror = () => reject(tx.error || new Error('IndexedDB 读取失败'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB 事务中止'));
  }));
}

let revMetaCache: Record<string, number> | null = null;
function readRevMeta(): Record<string, number> {
  if (revMetaCache) return revMetaCache;
  try {
    const raw = localStorage.getItem(REV_META_KEY);
    revMetaCache = raw ? (JSON.parse(raw) as Record<string, number>) : {};
  } catch {
    revMetaCache = {};
  }
  return revMetaCache || {};
}

export function getLocalMirrorRev(key: string): number {
  return readRevMeta()[key] || 0;
}

function recordLocalRev(key: string, rev: number) {
  const meta = { ...readRevMeta(), [key]: rev };
  revMetaCache = meta;
  try { localStorage.setItem(REV_META_KEY, JSON.stringify(meta)); } catch { /* meta 很小，写满由主值告警覆盖 */ }
}

export function idbSet(key: string, value: string): Promise<void> {
  return idbSetMany([[key, value]]);
}

export function idbSetMany(entries: [string, string][]): Promise<void> {
  if (entries.length === 0) return Promise.resolve();
  return openDb().then((db) => new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    let settled = false;
    const finish = (err?: unknown) => {
      if (settled) return;
      settled = true;
      if (err) reject(err instanceof Error ? err : new Error(String(err || 'IndexedDB 事务失败')));
      else resolve();
    };
    tx.oncomplete = () => finish();
    tx.onerror = () => finish(tx.error || new Error('IndexedDB 写入失败'));
    tx.onabort = () => finish(tx.error || new Error('IndexedDB 事务中止'));
    try {
      const store = tx.objectStore(STORE_NAME);
      for (const [k, v] of entries) store.put(v, k);
    } catch (err) {
      // 同步抛错时主动中止事务，绝不留下占用写锁的孤儿事务
      try { tx.abort(); } catch { /* ignore */ }
      finish(err);
    }
  }));
}

const pendingWrites = new Map<string, string>();
const pendingRevs = new Map<string, number>();
let revCounter = 0;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let flushingPromise: Promise<void> | null = null;
let idbBroken = false;
let lastQuotaCheckAt = 0;

export function refreshQuotaEstimate(force = false): void {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return;
  const now = Date.now();
  if (!force && now - lastQuotaCheckAt < 4000) return;
  lastQuotaCheckAt = now;
  navigator.storage.estimate().then((est) => {
    emitStatus({
      usageBytes: typeof est.usage === 'number' ? est.usage : null,
      quotaBytes: typeof est.quota === 'number' ? est.quota : null,
    });
  }).catch(() => { /* ignore */ });
}

function tryWriteLocal(key: string, serialized: string): boolean {
  try {
    localStorage.setItem(key, serialized);
    return true;
  } catch {
    return false;
  }
}

function isLocalMirrorExact(key: string, serialized: string): boolean {
  try {
    return localStorage.getItem(key) === serialized;
  } catch {
    return false;
  }
}

/**
 * 写入入口：默认小数据立即写 localStorage 镜像（保证同步读取方立即可见），大数据与大对象统一在 flush 时写；
 * IndexedDB 写入做 350ms 防抖合并。
 */
export function schedulePersist(key: string, serialized: string, immediateLocal?: boolean): void {
  const rev = Date.now() * 1000 + (revCounter = (revCounter + 1) % 1000);
  pendingRevs.set(key, rev);
  recordLocalRev(key, rev);
  const syncLocal = immediateLocal ?? serialized.length < 64 * 1024;
  let localOk = true;
  if (syncLocal) {
    localOk = tryWriteLocal(key, serialized);
    if (!localOk) emitStatus({ localMirrorFull: true });
  }
  pendingWrites.set(key, serialized);
  emitStatus({ pendingCount: pendingWrites.size });
  if (!localOk && idbBroken) {
    // 镜像写不进且 IDB 已知不可用 → 立即报错，不等防抖
    emitStatus({
      phase: 'error',
      lastError: '本地存储空间已满，当前修改无法写入浏览器。请立即下载全量备份，并清理空间或导出后迁移。',
    });
  }
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => { void flushStorageWrites(); }, 350);
}

/** 测试与诊断用：查看当前队列、是否在落盘、IDB 是否标记故障 */
/** 诊断用：查看当前队列键与是否在落盘 */
export function getStorageQueueDebug(): { pendingKeys: string[]; isFlushing: boolean; idbBroken: boolean } {
  return { pendingKeys: Array.from(pendingWrites.keys()), isFlushing: Boolean(flushingPromise), idbBroken };
}

function idbSetWithTimeout(entries: [string, string][], ms = 6000): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return Promise.race([
    idbSetMany(entries),
    new Promise<void>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`IndexedDB 写入超过 ${ms}ms 未完成（事务可能被阻塞）`)), ms);
    }),
  ]).finally(() => { if (timer) clearTimeout(timer); }) as Promise<void>;
}

export function flushStorageWrites(): Promise<void> {
  if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
  if (flushingPromise) {
    return flushingPromise
      .catch(() => { /* 前一批失败已由主流程记录状态 */ })
      .then(() => (pendingWrites.size > 0 ? flushStorageWrites() : undefined));
  }
  if (pendingWrites.size === 0) {
    emitStatus({ pendingCount: 0 });
    return Promise.resolve();
  }

  const batch = Array.from(pendingWrites.entries());
  const batchRevs = new Map<string, number>();
  for (const [k] of batch) {
    const r = pendingRevs.get(k) || 0;
    batchRevs.set(k, r);
    if (pendingRevs.get(k) === r) pendingRevs.delete(k);
  }
  pendingWrites.clear();
  emitStatus({ pendingCount: 0 });

  flushingPromise = (async () => {
    for (const [k, v] of batch) {
      if (!isLocalMirrorExact(k, v)) {
        if (!tryWriteLocal(k, v)) emitStatus({ localMirrorFull: true });
      }
    }

    if (!idbBroken) {
      try {
        const idbPairs: [string, string][] = [];
        for (const [k, v] of batch) { idbPairs.push([k, v]); idbPairs.push([REV_KEY_PREFIX + k, String(batchRevs.get(k) || 0)]); }
        await idbSetWithTimeout(idbPairs);
        emitStatus({
          phase: 'ready',
          backend: 'indexeddb',
          lastSavedAt: new Date().toISOString(),
          lastError: null,
          pendingCount: pendingWrites.size,
        });
        refreshQuotaEstimate();
        return;
      } catch (err) {
        idbBroken = true;
        // 把本批未落盘的数据放回队列（同键已有更新值则保留更新值），确保用户点击重试或后续自动重试能补写
        for (const [k, v] of batch) {
          if (!pendingWrites.has(k)) { pendingWrites.set(k, v); pendingRevs.set(k, batchRevs.get(k) || 0); }
        }
        const msg = err instanceof Error ? err.message : String(err);
        const allLocalOk = batch.every(([k, v]) => isLocalMirrorExact(k, v));
        emitStatus({
          phase: allLocalOk ? 'degraded' : 'error',
          backend: 'local-only',
          pendingCount: pendingWrites.size,
          lastSavedAt: allLocalOk ? new Date().toISOString() : statusSnapshot.lastSavedAt,
          lastError: allLocalOk
            ? `IndexedDB 暂不可用（${msg}），当前改动已保存在 localStorage 镜像中；容量上限约 5~10 MB，建议定期导出备份。`
            : `本地存储写入失败（IndexedDB 异常且 localStorage 空间不足）：${msg}。请立即下载全量备份！`,
        });
        return;
      }
    }

    // idbBroken 模式：仅补 localStorage 镜像，本批数据仍保留在队列中供 retryStorageSave 恢复后补写
    const allLocalOk = batch.every(([k, v]) => isLocalMirrorExact(k, v));
    for (const [k, v] of batch) {
      if (!pendingWrites.has(k)) { pendingWrites.set(k, v); pendingRevs.set(k, batchRevs.get(k) || 0); }
    }
    emitStatus({
      phase: allLocalOk ? 'degraded' : 'error',
      backend: 'local-only',
      pendingCount: pendingWrites.size,
      lastSavedAt: allLocalOk ? new Date().toISOString() : statusSnapshot.lastSavedAt,
      lastError: allLocalOk
        ? 'IndexedDB 暂不可用，当前改动已保存在 localStorage 镜像中。建议定期导出备份或点击「立即保存」重试。'
        : '本地存储空间已满，部分最新修改未能写入浏览器！请立即下载全量备份。',
    });
  })().catch((err) => {
    emitStatus({ phase: 'error', lastError: `保存流程异常：${err instanceof Error ? err.message : String(err)}` });
  }).finally(() => { flushingPromise = null; });

  return flushingPromise;
}

/** 供同步读取方使用 */
export function readLocalRaw(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * 用户点击「立即重试 / 立即保存」：复位故障标记并强制 flush 当前待写队列。
 * 注意：绝不从 localStorage 反向灌入队列覆盖 pendingWrites——队列里保存的是内存中最新的未落盘修改，
 * localStorage 只是镜像，反灌会把刚写入的新内容回滚成旧值。
 */
export async function retryStorageSave(): Promise<boolean> {
  idbBroken = false;
  await flushStorageWrites();
  refreshQuotaEstimate(true);
  return getStorageStatus().phase === 'ready';
}

/** 初始化一次：申请持久化存储权限、绑定页面隐藏/关闭前 flush */
let initialized = false;
export function initPersistentStorage(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  refreshQuotaEstimate(true);
  if (navigator.storage?.persist) {
    navigator.storage.persist().then((granted) => emitStatus({ persisted: granted })).catch(() => { /* ignore */ });
  } else if (navigator.storage?.persisted) {
    navigator.storage.persisted().then((granted) => emitStatus({ persisted: granted })).catch(() => { /* ignore */ });
  }
  const syncMirrorBeforeUnload = () => {
    for (const [k, v] of pendingWrites) tryWriteLocal(k, v);
    if (pendingWrites.size > 0) void flushStorageWrites();
  };
  window.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') syncMirrorBeforeUnload();
  });
  window.addEventListener('pagehide', syncMirrorBeforeUnload);
}
