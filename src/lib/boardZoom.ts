export const MIN_BOARD_ZOOM = 55;
export const MAX_BOARD_ZOOM = 130;

export function clampBoardZoom(pct: number): number {
  const n = Number(pct);
  if (!Number.isFinite(n)) return 100;
  return Math.max(MIN_BOARD_ZOOM, Math.min(MAX_BOARD_ZOOM, Math.round(n)));
}

/**
 * 纯函数计算「适应屏幕」推荐缩放百分比：
 * - 牌位越多密度系数越低（黄道十二宫 13 张、生命之树 10 张自动缩得更紧凑）；
 * - 同时参考可用宽度与屏幕高度（最多让牌布高度占视口 62%，给下方抽牌按钮与解读留出位置）；
 * - 结果按 5% 取整并夹在 [MIN_BOARD_ZOOM, 100] 之间（适应只缩小或保持不变，不放大到 100% 以上）。
 */
export function computeFitZoom(posCount: number, containerW: number, naturalBoardH: number, viewportH: number): number {
  const baseByWidth = containerW > 0 && containerW < 560 ? 82 : containerW > 0 && containerW < 860 ? 90 : 100;
  const densityFactor = posCount >= 12 ? 0.78 : posCount >= 10 ? 0.84 : posCount >= 7 ? 0.9 : posCount >= 5 ? 0.95 : 1;

  const maxBoardH = Math.max(360, (viewportH > 0 ? viewportH : 800) * 0.62);
  const safeH = naturalBoardH > 20 ? naturalBoardH : 680;
  const heightPct = (maxBoardH / safeH) * 100;

  const target = Math.min(baseByWidth * densityFactor, heightPct, 100);
  const rounded = Math.round(target / 5) * 5;
  return Math.max(MIN_BOARD_ZOOM, Math.min(100, rounded));
}
