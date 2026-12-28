import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { getLocalMirrorRev, idbGetWithRev, initPersistentStorage, readLocalRaw, schedulePersist } from '@/lib/persistentStore';

/**
 * 用法与原生 useLocalStorage 完全一致，但底层由「localStorage 同步首屏 + IndexedDB 大容量主存储」双写支撑：
 * 1. 首屏同步读取 localStorage 镜像，避免先闪一下空书架；
 * 2. 挂载后异步读 IndexedDB：若 IDB 有值且用户未在刚挂载的几毫秒内做新修改，则以 IDB 最新值为准并刷新 localStorage 镜像；
 *    若 IDB 无值（老用户首次升级）则自动把 localStorage 里的现有数据迁移进 IDB；
 * 3. 之后每次 setValue 立即写 localStorage（小数据）+ 防抖写 IndexedDB，绝不再静默吞掉写满异常。
 */

type Listener = (serialized: string, origin: symbol) => void;
const channels = new Map<string, Set<Listener>>();

function subscribeKey(key: string, fn: Listener): () => void {
  let set = channels.get(key);
  if (!set) { set = new Set(); channels.set(key, set); }
  set.add(fn);
  return () => {
    set.delete(fn);
    if (set.size === 0) channels.delete(key);
  };
}

function broadcastKey(key: string, serialized: string, origin: symbol) {
  const set = channels.get(key);
  if (!set) return;
  set.forEach((fn) => fn(serialized, origin));
}

export function useLocalStorage<T>(key: string, initialValue: T): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValueState] = useState<T>(() => {
    const raw = readLocalRaw(key);
    if (raw !== null) {
      try { return JSON.parse(raw) as T; } catch { /* fall through */ }
    }
    return initialValue;
  });

  const latestRef = useRef<T>(value);
  useEffect(() => { latestRef.current = value; }, [value]);
  const dirtyRef = useRef(false);
  const tokenRef = useRef<symbol>(Symbol(key));

  useEffect(() => {
    initPersistentStorage();
    let cancelled = false;

    const unsubscribe = subscribeKey(key, (serialized, origin) => {
      if (cancelled || origin === tokenRef.current) return;
      try {
        const parsed = JSON.parse(serialized) as T;
        latestRef.current = parsed;
        setValueState(parsed);
      } catch { /* ignore malformed external payload */ }
    });

    idbGetWithRev(key).then(({ value: raw, rev: idbRev }) => {
      if (cancelled) return;
      if (dirtyRef.current) {
        // 水合完成前用户已产生新改动：以用户最新改动为准并落盘到 IDB
        schedulePersist(key, JSON.stringify(latestRef.current), false);
        return;
      }
      const localRev = getLocalMirrorRev(key);
      const lsRawNow = readLocalRaw(key);
      if (raw !== null && lsRawNow !== null && localRev > idbRev) {
        // localStorage 镜像比 IDB 更新：上次在防抖窗口内刷新/关闭导致 IDB 异步事务未提交，绝不能拿旧 IDB 覆盖新值；补写 IDB 追平
        schedulePersist(key, lsRawNow, true);
        return;
      }
      if (raw !== null) {
        try {
          const parsed = JSON.parse(raw) as T;
          latestRef.current = parsed;
          setValueState(parsed);
          schedulePersist(key, raw, true);
        } catch { /* 忽略 IDB 中损坏的 JSON */ }
      } else {
        // 首次从旧版 localStorage 迁移到 IndexedDB
        schedulePersist(key, JSON.stringify(latestRef.current), false);
      }
    }).catch(() => {
      if (cancelled) return;
      // IndexedDB 不可用：schedulePersist 的 flush 会把降级状态反映到全局保存指示器
      schedulePersist(key, JSON.stringify(latestRef.current), true);
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [key]);

  const setValue = useCallback<Dispatch<SetStateAction<T>>>((action) => {
    const prev = latestRef.current;
    const next = typeof action === 'function' ? (action as (p: T) => T)(prev) : action;
    dirtyRef.current = true;
    latestRef.current = next;
    setValueState(next);
    const serialized = JSON.stringify(next);
    schedulePersist(key, serialized);
    broadcastKey(key, serialized, tokenRef.current);
  }, [key]);

  return [value, setValue];
}
