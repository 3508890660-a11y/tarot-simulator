import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { ApiSettings } from '@/lib/llmClient';
import { DEFAULT_API_SETTINGS, loadStoredApiKey, saveApiKeyStorage } from '@/lib/llmClient';
import { useLocalStorage } from '@/hooks/useLocalStorage';

interface ApiContextValue {
  settings: ApiSettings;
  apiKey: string;
  settingsOpen: boolean;
  openSettings: () => void;
  closeSettings: () => void;
  saveAll: (nextSettings: ApiSettings, nextKey: string) => void;
  updateSettings: (patch: Partial<ApiSettings>) => void;
}

const ApiContext = createContext<ApiContextValue | null>(null);

export const ApiSettingsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [rawSettings, setRawSettings] = useLocalStorage<ApiSettings>('astral-api-settings-v1', DEFAULT_API_SETTINGS);
  const settings: ApiSettings = {
    ...DEFAULT_API_SETTINGS,
    ...rawSettings,
    maxTokens: rawSettings.maxTokens === 4000 ? 16000 : (rawSettings.maxTokens || 16000),
    streamEnabled: rawSettings.streamEnabled !== false,
    autoContinue: Boolean(rawSettings.autoContinue),
    autoContinueRounds: Math.min(10, Math.max(1, Math.floor(rawSettings.autoContinueRounds || 3))),
    persistKey: Boolean(rawSettings.persistKey),
  };
  const initial = useMemo(() => loadStoredApiKey(settings.persistKey), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [apiKey, setApiKey] = useState<string>(initial.key);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const openSettings = useCallback(() => setSettingsOpen(true), []);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);

  const saveAll = useCallback((nextSettings: ApiSettings, nextKey: string) => {
    setRawSettings(nextSettings);
    saveApiKeyStorage(nextKey, nextSettings.persistKey);
    setApiKey(nextKey.trim());
    setSettingsOpen(false);
  }, [setRawSettings]);

  const updateSettings = useCallback((patch: Partial<ApiSettings>) => {
    setRawSettings((prev) => ({ ...DEFAULT_API_SETTINGS, ...prev, ...patch }));
  }, [setRawSettings]);
  const value = useMemo(() => ({ settings, apiKey, settingsOpen, openSettings, closeSettings, saveAll, updateSettings }), [settings, apiKey, settingsOpen, openSettings, closeSettings, saveAll, updateSettings]);
  return <ApiContext.Provider value={value}>{children}</ApiContext.Provider>;
};

export function useApiSettings(): ApiContextValue {
  const ctx = useContext(ApiContext);
  if (!ctx) throw new Error('useApiSettings must be used within ApiSettingsProvider');
  return ctx;
}
