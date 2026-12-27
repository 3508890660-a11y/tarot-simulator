import React, { createContext, useCallback, useContext, useMemo } from 'react';
import { useLocalStorage } from '@/hooks/useLocalStorage';

export type ArtMode = 'illustration' | 'vector';

interface ArtModeContextValue {
  /** 全局默认牌面风格 */
  mode: ArtMode;
  setMode: (mode: ArtMode) => void;
  /** 单张牌覆盖（key 为牌 id），未覆盖时回落到全局默认 */
  overrides: Record<string, ArtMode>;
  setOverride: (cardId: number, mode: ArtMode | null) => void;
  /** 某张牌实际使用的牌面风格 */
  resolve: (cardId: number) => ArtMode;
}

const ArtModeContext = createContext<ArtModeContextValue | null>(null);

const BASE = import.meta.env.BASE_URL;

/** AI 插画牌面地址（public/cards/tarot-XX.jpg，缺失时组件自动回落到矢量牌面） */
export const cardImageUrl = (cardId: number) => `${BASE}cards/tarot-${String(cardId).padStart(2, '0')}.jpg`;
export const backImageUrl = () => `${BASE}cards/tarot-back.jpg`;

export const ArtModeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [mode, setModeState] = useLocalStorage<ArtMode>('astral-art-mode', 'illustration');
  const [overrides, setOverrides] = useLocalStorage<Record<string, ArtMode>>('astral-art-overrides', {});

  const setMode = useCallback((next: ArtMode) => setModeState(next), [setModeState]);

  const setOverride = useCallback(
    (cardId: number, next: ArtMode | null) => {
      setOverrides((prev) => {
        const copy = { ...prev };
        if (next === null) delete copy[String(cardId)];
        else copy[String(cardId)] = next;
        return copy;
      });
    },
    [setOverrides],
  );

  const resolve = useCallback((cardId: number) => overrides[String(cardId)] ?? mode, [overrides, mode]);

  const value = useMemo(
    () => ({ mode, setMode, overrides, setOverride, resolve }),
    [mode, setMode, overrides, setOverride, resolve],
  );

  return <ArtModeContext.Provider value={value}>{children}</ArtModeContext.Provider>;
};

export function useArtMode(): ArtModeContextValue {
  const ctx = useContext(ArtModeContext);
  if (!ctx) throw new Error('useArtMode must be used inside ArtModeProvider');
  return ctx;
}
