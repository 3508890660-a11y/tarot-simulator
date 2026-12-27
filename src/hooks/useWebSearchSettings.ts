import { useEffect, useState } from 'react';
import {
  loadWebSearchSettings, saveWebSearchSettings,
  WEB_SEARCH_EVENT, type WebSearchSettings,
} from '@/lib/webSearch';

/** 读取并保存联网搜索设置；同页面多个组件通过自定义事件与 storage 事件同步 */
export function useWebSearchSettings(): [WebSearchSettings, (next: WebSearchSettings) => void] {
  const [settings, setSettings] = useState<WebSearchSettings>(() => loadWebSearchSettings());

  useEffect(() => {
    const sync = () => setSettings(loadWebSearchSettings());
    const onCustom = (e: Event) => {
      const detail = (e as CustomEvent<WebSearchSettings>).detail;
      setSettings(detail ? loadWebSearchSettings() : loadWebSearchSettings());
    };
    window.addEventListener(WEB_SEARCH_EVENT, onCustom);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(WEB_SEARCH_EVENT, onCustom);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const save = (next: WebSearchSettings) => {
    saveWebSearchSettings(next);
    setSettings(loadWebSearchSettings());
  };

  return [settings, save];
}
