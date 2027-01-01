// 星谕塔罗本地静态服务器 —— 零第三方依赖，仅需 Node.js 18+（推荐 20+）
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { handleWebSearchApi, handleMcpProxyApi } from './web-search-core.mjs';
import { handleMobileSyncApi, getLanAddresses } from './mobile-sync-core.mjs';
import { createAppUpdateManager, handleAppUpdateApi } from './app-updater-core.mjs';

const appUpdateManager = createAppUpdateManager({
  rootDir: path.dirname(fileURLToPath(import.meta.url)),
  apiBase: process.env.ASTRAL_UPDATE_API_BASE || undefined,
  allowLocalUrls: process.env.ASTRAL_UPDATE_ALLOW_LOCAL === '1',
});;

const root = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const noOpen = args.includes('--no-open');
const portIdx = args.findIndex((a) => a === '--port' || a === '-p');
let preferredPort = portIdx >= 0 ? Number(args[portIdx + 1]) : 8080;
if (!Number.isInteger(preferredPort) || preferredPort < 0 || preferredPort > 65535) preferredPort = 8080;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};

const server = http.createServer((req, res) => {
  try {
    if ((req.url || '').startsWith('/api/app-update')) {
      Promise.resolve(handleAppUpdateApi(req, res, appUpdateManager)).catch((e) => {
        if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: e?.message || String(e) }));
      });
      return;
    }
    if ((req.url || '').startsWith('/api/mobile-sync')) {
      Promise.resolve(handleMobileSyncApi(req, res, { dir: path.join(root, 'sync-data') })).catch((e) => {
        if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: e?.message || String(e) }));
      });
      return;
    }
    if ((req.url || '').startsWith('/api/web-search')) {
      handleWebSearchApi(req, res).catch((e) => {
        if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: e?.message || String(e) }));
      });
      return;
    }
    if ((req.url || '').startsWith('/api/mcp-proxy')) {
      handleMcpProxyApi(req, res).catch((e) => {
        if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: e?.message || String(e) }));
      });
      return;
    }
    const rawPath = decodeURIComponent((req.url || '/').split('?')[0]);
    let filePath = rawPath === '/mobile' || rawPath === '/mobile/'
      ? path.join(root, 'mobile', 'index.html')
      : path.resolve(root, '.' + (rawPath.endsWith('/') ? rawPath + 'index.html' : rawPath));
    if (filePath !== root && !filePath.startsWith(root + path.sep)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      // SPA fallback：无扩展名的路由回退到入口页；带扩展名的静态资源缺失返回真实 404
      if (!path.extname(rawPath)) filePath = path.join(root, 'index.html');
      else {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
    }
    const ext = path.extname(filePath).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    const stat = fs.statSync(filePath);
    const cache = ext === '.html' ? 'no-cache' : 'public, max-age=3600';
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': stat.size, 'Cache-Control': cache });
    fs.createReadStream(filePath).pipe(res);
  } catch {
    res.writeHead(500);
    res.end('Internal Server Error');
  }
});

function openBrowser(url) {
  if (noOpen) return;
  try {
    if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '""', url], { stdio: 'ignore', detached: true }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { stdio: 'ignore', detached: true }).unref();
    } else {
      spawn('xdg-open', [url], { stdio: 'ignore', detached: true }).unref();
    }
  } catch {
    // 自动打开失败时用户可手动复制终端中的地址
  }
}

let attempt = 0;
function tryListen(port) {
  server.once('error', (err) => {
    if (err.code === 'EADDRINUSE' && preferredPort !== 0 && attempt < 20) {
      attempt += 1;
      tryListen(port + 1);
    } else {
      console.error('启动失败：', err.message);
      process.exit(1);
    }
  });
  server.listen(port, '0.0.0.0', () => {
    const actualPort = server.address().port;
    const url = `http://127.0.0.1:${actualPort}/`;
    const lan = getLanAddresses();
    console.log('');
    console.log('  ================================================');
    console.log('   星谕塔罗已启动！');
    console.log(`   电脑 Web 端：${url}`);
    for (const ip of lan) console.log(`   手机端（同一 Wi-Fi 访问）：http://${ip}:${actualPort}/mobile/`);
    console.log('   Web 端右上角「保存状态」弹窗内可扫码打开并互推数据。');
    console.log('   保持此窗口开启即可使用，按 Ctrl+C 停止服务。');
    console.log('  ================================================');
    console.log(`LISTENING_URL=${url}`);
    openBrowser(url);
  });
}

process.on('SIGINT', () => server.close(() => process.exit(0)));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
tryListen(preferredPort);
