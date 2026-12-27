import { createElement } from 'react';
import type { DrawnCard, SpreadDef, TopicId } from '@/types/tarot';
import { CARD_BY_ID } from '@/data/cards';
import { TOPICS } from '@/data/spreads';
import { getGeometrySegments } from '@/components/SpreadGeometry';
import { VectorBackArt, VectorFront } from '@/components/CardArt';
import { cardImageUrl } from '@/components/ArtMode';
import { AVAILABLE_CARD_ART_SET } from '@/data/availableArt';
import type { ArtMode } from '@/components/ArtMode';

export interface SpreadExportMeta {
  spread: SpreadDef;
  cards: DrawnCard[];
  question: string;
  topic: TopicId;
  optionA?: string;
  optionB?: string;
  optionC?: string;
  createdAt?: string;
}

const cleanPosName = (name: string) => name.replace(/^\d+\s*/, '');

/** 仅牌阵清单：不含整体解读与牌意正文，未翻开的牌只写“未翻开” */
export function formatSpreadOnly(meta: SpreadExportMeta): string {
  const { spread, cards, question, topic, optionA, optionB, optionC, createdAt } = meta;
  const topicName = TOPICS.find((t) => t.id === topic)?.name ?? '综合';
  const lines: string[] = [
    `# ${spread.name} · 牌阵记录`,
    '',
    `- 牌阵：${spread.name}（${spread.subtitle}）`,
    `- 导出时间：${createdAt ? new Date(createdAt).toLocaleString('zh-CN') : new Date().toLocaleString('zh-CN')}`,
    `- 主题：${topicName}`,
  ];
  if (question.trim()) lines.push(`- 问题：${question.trim()}`);
  if (spread.id === 'choice') lines.push(`- 选项 A：${optionA || '选项 A'}　｜　选项 B：${optionB || '选项 B'}`);
  if (spread.id === 'triChoice') lines.push(`- 选项 A：${optionA || '选项 A'}　｜　选项 B：${optionB || '选项 B'}　｜　选项 C：${optionC || '选项 C'}`);
  lines.push('', '| 序号 | 牌位 | 抽到的牌 | 正逆位 |', '| --- | --- | --- | --- |');

  spread.positions.forEach((pos, i) => {
    const d = cards.find((c) => c.positionId === pos.id);
    if (!d) {
      lines.push(`| ${i + 1} | ${cleanPosName(pos.name)} | 待抽取 | — |`);
    } else if (!d.revealed) {
      lines.push(`| ${i + 1} | ${cleanPosName(pos.name)} | 未翻开（牌背） | — |`);
    } else {
      const card = CARD_BY_ID.get(d.cardId)!;
      lines.push(`| ${i + 1} | ${cleanPosName(pos.name)} | ${card.name} | ${d.reversed ? '逆位' : '正位'} |`);
    }
  });
  lines.push('', '> 星谕塔罗 · 仅牌阵导出（不含解读正文）');
  return lines.join('\n');
}

export function downloadTextFile(content: string, filename: string, mime = 'text/markdown;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  triggerDownload(url, filename);
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function triggerDownload(url: string, filename: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`图片加载失败: ${src.slice(0, 80)}`));
    img.src = src;
  });
}

function svgToImage(svgMarkup: string, w: number, h: number): Promise<HTMLImageElement> {
  const withNs = svgMarkup.replace('<svg ', `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" `);
  const blob = new Blob([withNs], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  return loadHtmlImage(url).finally(() => {
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  });
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawImageCover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  const targetRatio = w / h;
  const srcRatio = iw / ih;
  let sx = 0, sy = 0, sw = iw, sh = ih;
  if (srcRatio > targetRatio) {
    sw = ih * targetRatio;
    sx = (iw - sw) / 2;
  } else {
    sh = iw / targetRatio;
    sy = (ih - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

function drawCoverCard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  roman: string,
  name: string,
  reversed: boolean,
  isVector: boolean,
) {
  // Dark scrim gradient at bottom for legible title
  const grad = ctx.createLinearGradient(0, y + h * 0.62, 0, y + h);
  grad.addColorStop(0, 'rgba(8, 10, 10, 0)');
  grad.addColorStop(0.55, isVector ? 'rgba(242, 231, 208, 0.92)' : 'rgba(8, 10, 10, 0.85)');
  grad.addColorStop(1, isVector ? 'rgba(242, 231, 208, 0.97)' : 'rgba(8, 10, 10, 0.95)');
  roundRectPath(ctx, x, y, w, h, 10);
  ctx.fillStyle = grad;
  ctx.fill();

  // Top scrim for roman
  const topGrad = ctx.createLinearGradient(0, y, 0, y + h * 0.2);
  topGrad.addColorStop(0, isVector ? 'rgba(242, 231, 208, 0.85)' : 'rgba(8, 10, 10, 0.7)');
  topGrad.addColorStop(1, 'rgba(8, 10, 10, 0)');
  roundRectPath(ctx, x, y, w, h * 0.25, 10);
  ctx.fillStyle = topGrad;
  ctx.fill();

  ctx.textAlign = 'left';
  ctx.fillStyle = isVector ? '#2b241d' : '#f3d892';
  ctx.font = `bold ${Math.round(w * 0.11)}px Georgia, serif`;
  ctx.fillText(roman, x + w * 0.08, y + h * 0.085);

  if (reversed) {
    ctx.textAlign = 'right';
    ctx.font = `bold ${Math.round(w * 0.095)}px "Noto Serif SC", "Songti SC", serif`;
    ctx.fillStyle = '#ef8f80';
    ctx.fillText('逆位', x + w * 0.92, y + h * 0.085);
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = isVector ? '#2b241d' : '#f8efd9';
  ctx.font = `600 ${Math.round(w * 0.12)}px "Noto Serif SC", "Songti SC", serif`;
  ctx.fillText(name, x + w / 2, y + h * 0.94);
}

/** 渲染当前牌阵为一张高清 PNG 牌阵摆位图 */
export async function renderSpreadPngBlob(
  meta: SpreadExportMeta,
  resolveArt: (cardId: number) => ArtMode,
): Promise<Blob> {
  const { spread, cards, question, topic, optionA, optionB, optionC } = meta;
  const canvas = document.createElement('canvas');
  const W = 1600;
  const boardX = 110;
  const boardW = W - boardX * 2; // 1380
  const scale = boardW / 920; // uniform scale relative to a verified non-overlapping reference layout
  const boardH = spread.boardHeight * scale;
  const headerH = 230;
  const footerH = 130;
  const boardY = headerH;
  const H = Math.ceil(boardY + boardH + 60 + footerH);
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  // Velvet background
  ctx.fillStyle = '#0f211e';
  ctx.fillRect(0, 0, W, H);
  const bgGrad = ctx.createRadialGradient(W / 2, boardY + boardH * 0.45, 80, W / 2, boardY + boardH * 0.45, W * 0.6);
  bgGrad.addColorStop(0, '#1b3c35');
  bgGrad.addColorStop(1, '#0b1917');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // Gold frame
  ctx.strokeStyle = 'rgba(212, 175, 97, 0.55)';
  ctx.lineWidth = 3;
  roundRectPath(ctx, 28, 28, W - 56, H - 56, 28);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(212, 175, 97, 0.2)';
  ctx.lineWidth = 1.5;
  roundRectPath(ctx, 42, 42, W - 84, H - 84, 20);
  ctx.stroke();

  // Header text
  ctx.textAlign = 'left';
  ctx.fillStyle = '#d4af61';
  ctx.font = '600 24px Georgia, "Songti SC", serif';
  ctx.fillText('星谕塔罗 · ASTRAL TAROT', boardX, 86);

  ctx.fillStyle = '#f5e6bf';
  ctx.font = 'bold 58px "Noto Serif SC", "Songti SC", serif';
  ctx.fillText(spread.name, boardX, 152);

  const topicName = TOPICS.find((t) => t.id === topic)?.name ?? '综合';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#bfb399';
  ctx.font = '26px "Noto Serif SC", "Songti SC", serif';
  ctx.fillText(`${spread.subtitle} ｜ ${topicName}主题 ｜ 已翻 ${cards.filter((c) => c.revealed).length}/${spread.positions.length}`, W - boardX, 92);
  if (spread.id === 'choice') {
    ctx.fillText(`A：${optionA || '选项 A'}　vs　B：${optionB || '选项 B'}`, W - boardX, 152);
  }
  if (spread.id === 'triChoice') {
    const shortOpt = (s: string | undefined, def: string) => { const t = (s || '').trim() || def; return t.length > 10 ? t.slice(0, 9) + '…' : t; };
    ctx.fillText(`A：${shortOpt(optionA, '选项 A')}　｜　B：${shortOpt(optionB, '选项 B')}　｜　C：${shortOpt(optionC, '选项 C')}`, W - boardX, 152, 1000);
  }

  if (question.trim()) {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#e8d8b2';
    ctx.font = 'italic 30px "Noto Serif SC", "Songti SC", serif';
    ctx.fillText(`「${question.trim().slice(0, 46)}」`, boardX, 202);
  }

  // Geometry lines (map percentage reference coords to canvas coords)
  const mapPt = (px: number, py: number): [number, number] => [boardX + (px / 100) * boardW, boardY + (py / 100) * boardH];
  for (const s of getGeometrySegments(spread)) {
    const [x1, y1] = mapPt(s.from[0], s.from[1]);
    const [x2, y2] = mapPt(s.to[0], s.to[1]);
    ctx.save();
    ctx.globalAlpha = s.opacity ?? 0.4;
    ctx.strokeStyle = s.color ?? '#d4af61';
    ctx.lineWidth = (s.width ?? 1.2) * 1.4;
    ctx.setLineDash(s.dashed ? [8, 8] : []);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.restore();
  }

  const cw = spread.cardWidth * scale;
  const ch = cw * 1.6;
  const fontFamily = '"Noto Serif SC", "Songti SC", serif';
  const { renderToStaticMarkup } = await import('react-dom/server');
  const backImg = await svgToImage(renderToStaticMarkup(createElement(VectorBackArt)), 400, 640).catch(() => null);
  const svgCache = new Map<number, Promise<HTMLImageElement>>();
  const photoCache = new Map<number, Promise<HTMLImageElement>>();

  const getCardArtImg = async (cardId: number): Promise<{ img: HTMLImageElement; isVector: boolean } | null> => {
    const usePhoto = resolveArt(cardId) === 'illustration' && AVAILABLE_CARD_ART_SET.has(cardId);
    if (usePhoto) {
      try {
        if (!photoCache.has(cardId)) photoCache.set(cardId, loadHtmlImage(cardImageUrl(cardId)));
        const img = await photoCache.get(cardId)!;
        return { img, isVector: false };
      } catch {
        // fall through to vector
      }
    }
    if (!svgCache.has(cardId)) {
      svgCache.set(cardId, svgToImage(renderToStaticMarkup(createElement(VectorFront, { card: CARD_BY_ID.get(cardId)! })), 400, 528));
    }
    try {
      return { img: await svgCache.get(cardId)!, isVector: true };
    } catch {
      return null;
    }
  };

  const drawCardAt = async (
    cx: number, cy: number, w: number, h: number, baseAngle: number, d?: DrawnCard,
  ) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(baseAngle);
    roundRectPath(ctx, -w / 2, -h / 2, w, h, 10);
    if (d) {
      ctx.save();
      ctx.clip();
      ctx.fillStyle = '#10232b';
      ctx.fillRect(-w / 2, -h / 2, w, h);
      if (!d.revealed) {
        if (backImg) drawImageCover(ctx, backImg, -w / 2, -h / 2, w, h);
      } else {
        const card = CARD_BY_ID.get(d.cardId)!;
        const art = await getCardArtImg(card.id);
        ctx.save();
        if (d.reversed) ctx.rotate(Math.PI);
        ctx.fillStyle = '#17130f';
        ctx.fillRect(-w / 2, -h / 2, w, h);
        if (art) drawImageCover(ctx, art.img, -w / 2, -h / 2, w, h);
        ctx.restore();
        drawCoverCard(ctx, -w / 2, -h / 2, w, h, card.roman, card.name, d.reversed, Boolean(art?.isVector));
      }
      ctx.restore();
      ctx.strokeStyle = d.revealed ? '#d4af61' : 'rgba(212,175,97,0.75)';
      ctx.lineWidth = 2;
      roundRectPath(ctx, -w / 2, -h / 2, w, h, 10);
      ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(212, 175, 97, 0.35)';
      ctx.lineWidth = 2;
      ctx.setLineDash([10, 8]);
      ctx.stroke();
    }
    ctx.restore();
  };

  const drawBadge = (bx: number, by: number, label: string) => {
    ctx.fillStyle = '#102422';
    ctx.strokeStyle = '#d4af61';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(bx, by, 21, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e8c77e';
    ctx.font = 'bold 24px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, bx, by + 8);
  };

  const fontSize = 22;
  // Draw non-cross positions first, then rotated cross card on top
  const orderedPositions = [...spread.positions].sort((a, b) => (a.rotate ? 1 : 0) - (b.rotate ? 1 : 0));
  for (const pos of orderedPositions) {
    const d = cards.find((c) => c.positionId === pos.id);
    const posIndex = spread.positions.indexOf(pos) + 1;
    const cx = boardX + (pos.x / 100) * boardW;
    const cy = boardY + (pos.y / 100) * boardH;

    if (pos.rotate) {
      // Physical sideways card: local card (cw x ch) rotated 90 deg (or -90 deg if reversed cross)
      await drawCardAt(cx, cy, cw, ch, d && d.reversed ? -Math.PI / 2 : Math.PI / 2, d);
      drawBadge(cx + ch / 2 - 6, cy - cw / 2 + 4, String(posIndex));
      ctx.textAlign = 'center';
      ctx.fillStyle = pos.accent ?? '#ecd28f';
      ctx.font = `600 ${fontSize}px ${fontFamily}`;
      // Place label neatly below position 1's label to avoid overlap at shared center
      ctx.fillText(cleanPosName(pos.name), cx, cy + ch / 2 + 70);
      continue;
    }

    await drawCardAt(cx, cy, cw, ch, 0, d);
    drawBadge(cx - cw / 2, cy - ch / 2, String(posIndex));
    ctx.textAlign = 'center';
    ctx.fillStyle = pos.accent ?? '#ecd28f';
    ctx.font = `600 ${fontSize}px ${fontFamily}`;
    ctx.fillText(cleanPosName(pos.name), cx, cy + ch / 2 + 38);
  }

  // Footer
  ctx.textAlign = 'center';
  ctx.fillStyle = '#9c927c';
  ctx.font = `22px ${fontFamily}`;
  ctx.fillText('牌面为风格化演绎 · 仅供娱乐与自我探索参考 · 星谕塔罗', W / 2, H - 66);

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('PNG 编码失败'));
    }, 'image/png');
  });
}

