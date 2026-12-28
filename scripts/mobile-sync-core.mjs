/**
 * 手机端 ↔ Web 端 局域网双向同步桥（零第三方依赖纯 Node ESM）：
 * - 双信箱模型：web-to-mobile（电脑推给手机）与 mobile-to-web（手机推给电脑）互相独立，绝不互相覆盖；
 * - 数据落盘为磁盘文件（原子写入 .tmp 后 rename），支持 Vite dev 中间件与发布包 start-server.mjs 共用；
 * - 全量 CORS 放行，使 Capacitor 原生壳（capacitor://localhost / https://localhost）与手机浏览器都能跨域访问局域网地址。
 */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const SYNC_BOXES = ['web-to-mobile', 'mobile-to-web'];
export const MAX_SYNC_BYTES = 80 * 1024 * 1024; // 80MB 上限保护

export function isSyncBox(v) {
  return SYNC_BOXES.includes(v);
}

export function getLanAddresses() {
  const nets = os.networkInterfaces();
  const out = [];
  for (const list of Object.values(nets)) {
    for (const n of list || []) {
      const family = typeof n.family === 'string' ? n.family : n.family === 4 ? 'IPv4' : '';
      if (family !== 'IPv4' || n.internal || !n.address) continue;
      out.push(n.address);
    }
  }
  out.sort((a, b) => {
    const score = (ip) => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') || ip.startsWith('172.') ? 1 : 2);
    return score(a) - score(b);
  });
  return out;
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBodyBuffer(req, maxBytes = MAX_SYNC_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error(`同步包超过大小上限（${Math.round(maxBytes / 1024 / 1024)}MB）`));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function metaPath(dir, box) { return path.join(dir, `${box}.meta.json`); }
function dataPath(dir, box) { return path.join(dir, `${box}.txt`); }

function atomicWrite(filePath, content) {
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, content);
  fs.renameSync(tmp, filePath);
}

export function readBoxMeta(dir, box) {
  try {
    const p = metaPath(dir, box);
    if (!fs.existsSync(p)) return null;
    const m = JSON.parse(fs.readFileSync(p, 'utf-8'));
    return m && typeof m === 'object' ? m : null;
  } catch {
    return null;
  }
}

export function readBoxPayload(dir, box) {
  try {
    const p = dataPath(dir, box);
    if (!fs.existsSync(p)) return null;
    return fs.readFileSync(p, 'utf-8');
  } catch {
    return null;
  }
}

export function defaultSyncDir() {
  return process.env.ASTRAL_SYNC_DIR || path.join(process.cwd(), 'node_modules', '.cache', 'astral-mobile-sync');
}

/**
 * 处理 /api/mobile-sync/* 请求。
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {{ dir?: string }} [opts]
 */
export async function handleMobileSyncApi(req, res, opts = {}) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Requested-With');
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return true;
  }

  const url = new URL(req.url || '/', 'http://localhost');
  const pathname = url.pathname.replace(/\/+$/, '') || '/';
  if (!pathname.startsWith('/api/mobile-sync')) return false;

  const dir = opts.dir || defaultSyncDir();
  fs.mkdirSync(dir, { recursive: true });

  try {
    if (req.method === 'GET' && pathname === '/api/mobile-sync/info') {
      sendJson(res, 200, {
        ok: true,
        service: 'astral-mobile-sync',
        version: 1,
        lanAddresses: getLanAddresses(),
        boxes: { 'web-to-mobile': readBoxMeta(dir, 'web-to-mobile'), 'mobile-to-web': readBoxMeta(dir, 'mobile-to-web') },
      });
      return true;
    }

    if (req.method === 'GET' && pathname === '/api/mobile-sync/status') {
      sendJson(res, 200, {
        ok: true,
        boxes: { 'web-to-mobile': readBoxMeta(dir, 'web-to-mobile'), 'mobile-to-web': readBoxMeta(dir, 'mobile-to-web') },
      });
      return true;
    }

    if (req.method === 'POST' && pathname === '/api/mobile-sync/push') {
      const raw = await readBodyBuffer(req);
      let parsed;
      try { parsed = JSON.parse(raw.toString('utf-8')); } catch { sendJson(res, 400, { ok: false, error: '请求体不是有效 JSON' }); return true; }
      const box = url.searchParams.get('box') || parsed?.box;
      if (!isSyncBox(box)) { sendJson(res, 400, { ok: false, error: `box 参数必须是 ${SYNC_BOXES.join(' 或 ')}` }); return true; }
      const backupText = typeof parsed?.backupText === 'string' ? parsed.backupText : '';
      if (!backupText.trim()) { sendJson(res, 400, { ok: false, error: 'backupText 为空' }); return true; }
      // 基本结构校验：必须是全量备份（含 shelf.books）或书架备份（含 books 数组）
      try {
        const b = JSON.parse(backupText);
        const hasShelf = b && typeof b === 'object' && b.shelf && Array.isArray(b.shelf.books);
        const isShelfOnly = b && typeof b === 'object' && Array.isArray(b.books);
        if (!hasShelf && !isShelfOnly) { sendJson(res, 400, { ok: false, error: '备份 JSON 结构不正确：缺少 shelf.books 或 books' }); return true; }
      } catch {
        sendJson(res, 400, { ok: false, error: 'backupText 不是有效 JSON 字符串' });
        return true;
      }
      const prev = readBoxMeta(dir, box);
      const meta = {
        box,
        rev: (prev?.rev || 0) + 1,
        updatedAt: new Date().toISOString(),
        fromLabel: String(parsed.fromLabel || (box === 'mobile-to-web' ? '手机端' : 'Web 端')).slice(0, 60),
        bytes: Buffer.byteLength(backupText, 'utf-8'),
      };
      atomicWrite(dataPath(dir, box), backupText);
      atomicWrite(metaPath(dir, box), JSON.stringify(meta));
      sendJson(res, 200, { ok: true, meta });
      return true;
    }

    if (req.method === 'GET' && pathname === '/api/mobile-sync/pull') {
      const box = url.searchParams.get('box');
      if (!isSyncBox(box)) { sendJson(res, 400, { ok: false, error: `box 参数必须是 ${SYNC_BOXES.join(' 或 ')}` }); return true; }
      const backupText = readBoxPayload(dir, box);
      const meta = readBoxMeta(dir, box);
      if (backupText === null || !meta) {
        sendJson(res, 404, { ok: false, error: box === 'web-to-mobile' ? '电脑还没有推送给手机的数据（可在电脑「保存状态 → 推送给手机」发送）' : '手机还没有推送数据到电脑（可在手机「互通」页推送）' });
        return true;
      }
      sendJson(res, 200, { ok: true, meta, backupText });
      return true;
    }

    sendJson(res, 404, { ok: false, error: `未知同步端点 ${req.method} ${pathname}` });
    return true;
  } catch (e) {
    if (!res.headersSent) sendJson(res, 500, { ok: false, error: e?.message || String(e) });
    return true;
  }
}

/** 供独立脚本或测试快速起一个同步桥 HTTP 服务 */
export function createMobileSyncServer(opts = {}) {
  return http.createServer((req, res) => {
    Promise.resolve(handleMobileSyncApi(req, res, opts)).catch((e) => {
      if (!res.headersSent) sendJson(res, 500, { ok: false, error: e?.message || String(e) });
    });
  });
}
