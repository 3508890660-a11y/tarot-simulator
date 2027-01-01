/**
 * 星谕塔罗 GitHub 自动检查 / 在线拉取更新核心（零第三方依赖纯 Node ESM）：
 * - 共用入口：Vite dev 中间件（更新磁盘 dist 目录）与发布包 start-server.mjs（更新发布包目录本身）。
 * - 安全约束：
 *   1) 只使用 Release 附带的 astal-tarot-*.zip（绝不拿源码 zip 覆盖静态站点）；
 *   2) 非本机资产 URL 仅允许 https 且域名属于 github.com / *.githubusercontent.com，防任意地址 SSRF；
 *   3) 解压严格拒绝路径穿越（..、盘符、绝对路径）与符号链接；
 *   4) 同盘目录 rename 替换 + 更新前自动备份 + 中途异常自动回滚 + 手动一键回滚接口；
 *   5) 绝不触碰 sync-data/（用户同步信箱数据）与浏览器内 IndexedDB/localStorage 数据。
 */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';

export const DEFAULT_UPDATE_REPO = '3508890660-a11y/tarot-simulator';
const MAX_ZIP_BYTES = 400 * 1024 * 1024;
const SWAP_ENTRIES = [
  'index.html', 'mobile', 'assets', 'mobile-icons', 'cards',
  'start-server.mjs', 'mobile-sync-core.mjs', 'web-search-core.mjs',
  'VERSION.txt', 'CHANGELOG.md',
];

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

/** 原生 http/https GET（不走系统代理环境变量，避免本地回环被代理拦截），支持重定向，流式收集到 Buffer 或文件 */
function fetchBinary(urlStr, opts = {}, redirectsLeft = 5) {
  const maxBytes = opts.maxBytes || MAX_ZIP_BYTES;
  const timeoutMs = opts.timeoutMs || 240000;
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(urlStr); } catch { reject(new Error('URL 格式非法')); return; }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') { reject(new Error('仅支持 http/https 地址')); return; }
    const client = u.protocol === 'https:' ? https : http;
    const req = client.request(u, {
      method: 'GET',
      headers: { 'User-Agent': 'astral-tarot-updater/1.0', ...(opts.headers || {}) },
      timeout: timeoutMs,
    }, (res) => {
      const code = res.statusCode || 0;
      if ([301, 302, 303, 307, 308].includes(code) && res.headers.location) {
        res.resume();
        if (redirectsLeft <= 0) { reject(new Error('下载重定向次数过多')); return; }
        const next = new URL(res.headers.location, urlStr).toString();
        resolve(fetchBinary(next, opts, redirectsLeft - 1));
        return;
      }
      if (code < 200 || code >= 300) {
        res.resume();
        reject(new Error(`下载返回 HTTP ${code}（${urlStr.slice(0, 90)}）`));
        return;
      }
      const chunks = [];
      let total = 0;
      res.on('data', (chunk) => {
        total += chunk.length;
        if (total > maxBytes) {
          req.destroy(new Error('下载包超过大小上限'));
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('下载请求超时')));
    req.on('error', reject);
    req.end();
  });
}

/** 纯 Node 解压 zip 到目录（防路径穿越、拒绝符号链接） */
export function extractZipBufferToDir(zipBuf, destDir) {
  if (zipBuf.length < 22) throw new Error('下载内容不是有效的 zip 压缩包');
  const minEocd = Math.max(0, zipBuf.length - 65557);
  let eocd = -1;
  for (let i = zipBuf.length - 22; i >= minEocd; i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('下载内容不是有效的 zip 压缩包（缺少目录结尾标识）');
  const count = zipBuf.readUInt16LE(eocd + 10);
  let pos = zipBuf.readUInt32LE(eocd + 16);
  const destResolved = path.resolve(destDir);
  fs.mkdirSync(destResolved, { recursive: true });
  let extractedFiles = 0;
  for (let n = 0; n < count; n++) {
    if (pos + 46 > zipBuf.length || zipBuf.readUInt32LE(pos) !== 0x02014b50) throw new Error('zip 中央目录结构损坏');
    const method = zipBuf.readUInt16LE(pos + 10);
    const compSize = zipBuf.readUInt32LE(pos + 20);
    const nameLen = zipBuf.readUInt16LE(pos + 28);
    const extraLen = zipBuf.readUInt16LE(pos + 30);
    const commentLen = zipBuf.readUInt16LE(pos + 32);
    const extAttr = zipBuf.readUInt32LE(pos + 38);
    const localOffset = zipBuf.readUInt32LE(pos + 42);
    const rawName = zipBuf.toString('utf8', pos + 46, pos + 46 + nameLen);
    pos += 46 + nameLen + extraLen + commentLen;

    const mode = (extAttr >>> 16) & 0xffff;
    if ((mode & 0o170000) === 0o120000) throw new Error(`安全限制：拒绝压缩包内的符号链接（${rawName}）`);
    const norm = rawName.replace(/\\/g, '/');
    if (norm.startsWith('/') || /^[a-zA-Z]:/.test(norm) || norm.split('/').includes('..') || norm.includes('\0')) {
      throw new Error(`安全限制：拒绝非法压缩包路径（${rawName}）`);
    }
    if (rawName.endsWith('/')) continue;

    const target = path.resolve(destResolved, norm);
    if (target !== destResolved && !target.startsWith(destResolved + path.sep)) {
      throw new Error(`安全限制：压缩包路径越界（${rawName}）`);
    }
    if (localOffset + 30 > zipBuf.length || zipBuf.readUInt32LE(localOffset) !== 0x04034b50) throw new Error('zip 本地文件头损坏');
    const lhNameLen = zipBuf.readUInt16LE(localOffset + 26);
    const lhExtraLen = zipBuf.readUInt16LE(localOffset + 28);
    const start = localOffset + 30 + lhNameLen + lhExtraLen;
    if (start + compSize > zipBuf.length) throw new Error('zip 压缩数据不完整');
    const raw = zipBuf.subarray(start, start + compSize);
    const content = method === 0 ? Buffer.from(raw) : method === 8 ? zlib.inflateRawSync(raw) : null;
    if (content === null) throw new Error(`不支持的 zip 压缩算法（method=${method}）`);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
    extractedFiles++;
  }
  if (extractedFiles === 0) throw new Error('zip 压缩包内没有可提取的文件');
  return extractedFiles;
}

/** 在给定目录或其一级子目录里定位前端发布包根目录（要求同时含 index.html、mobile/index.html 与 assets/） */
function locateReleaseAppDir(baseDir) {
  const candidates = [baseDir];
  for (const e of fs.readdirSync(baseDir, { withFileTypes: true })) {
    if (e.isDirectory()) candidates.push(path.join(baseDir, e.name));
  }
  for (const dir of candidates) {
    if (
      fs.existsSync(path.join(dir, 'index.html')) &&
      fs.existsSync(path.join(dir, 'mobile', 'index.html')) &&
      fs.existsSync(path.join(dir, 'assets')) &&
      fs.statSync(path.join(dir, 'assets')).isDirectory()
    ) return dir;
  }
  throw new Error('压缩包结构不完整：未找到同时包含 index.html、mobile/index.html 与 assets/ 的前端发布目录（请勿用源码 zip 更新）');
}

function rmQuiet(p) {
  try { fs.rmSync(p, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 }); } catch { /* best effort */ }
}

export function createAppUpdateManager(opts = {}) {
  const rootDir = path.resolve(opts.rootDir);
  const apiBase = (opts.apiBase || 'https://api.github.com').replace(/\/+$/, '');
  const defaultRepo = opts.defaultRepo || DEFAULT_UPDATE_REPO;
  const allowLocalUrls = opts.allowLocalUrls === true;
  let currentVersion = opts.currentVersion || readVersionFromRoot(rootDir) || '0.0.0';
  let task = { phase: 'idle', message: '', startedAt: null, finishedAt: null, targetTag: null };
  let applying = false;

  function getBackupRoot() {
    return path.join(path.dirname(rootDir), '.astral-update-backups');
  }

  function listBackups() {
    const br = getBackupRoot();
    if (!fs.existsSync(br)) return [];
    return fs.readdirSync(br, { withFileTypes: true })
      .filter((d) => d.isDirectory() && fs.existsSync(path.join(br, d.name, 'backup-meta.json')))
      .map((d) => path.join(br, d.name))
      .sort()
      .reverse();
  }

  function latestBackupDir() { return listBackups()[0] || null; }

  async function checkLatest(repo = defaultRepo) {
    const cleanRepo = String(repo || defaultRepo).trim();
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(cleanRepo)) throw new Error('仓库格式应为 owner/repo');
    const url = `${apiBase}/repos/${cleanRepo}/releases/latest`;
    const buf = await fetchBinary(url, {
      timeoutMs: 25000,
      maxBytes: 4 * 1024 * 1024,
      headers: { Accept: 'application/vnd.github+json' },
    });
    const data = JSON.parse(buf.toString('utf-8'));
    const tag = String(data.tag_name || '').trim();
    if (!tag) throw new Error('GitHub Release 响应里缺少 tag_name');
    const assets = Array.isArray(data.assets) ? data.assets : [];
    const zipAsset = assets.find((a) => /^astral-tarot-.*\.zip$/i.test(a.name || '')) || assets.find((a) => /\.zip$/i.test(a.name || '') && !/source/i.test(a.name || ''));
    return {
      currentVersion,
      latestTag: tag,
      version: tag.replace(/^v/i, ''),
      hasUpdate: compareSemver(tag.replace(/^v/i, ''), currentVersion) > 0,
      name: String(data.name || tag),
      body: String(data.body || '').slice(0, 6000),
      htmlUrl: data.html_url || `https://github.com/${cleanRepo}/releases`,
      publishedAt: data.published_at || null,
      zipAssetUrl: zipAsset?.browser_download_url || null,
      zipAssetName: zipAsset?.name || null,
      repo: cleanRepo,
    };
  }

  function assertAssetUrlAllowed(assetUrl) {
    const u = new URL(assetUrl);
    const isLocal = u.hostname === '127.0.0.1' || u.hostname === 'localhost';
    if (isLocal) {
      if (!allowLocalUrls) throw new Error('安全限制：生产模式不允许从本机回环地址拉取更新包');
      return;
    }
    if (u.protocol !== 'https:') throw new Error('更新包下载地址必须使用 https://');
    if (!(u.hostname === 'github.com' || u.hostname.endsWith('.githubusercontent.com'))) {
      throw new Error(`更新包域名不在可信白名单内（${u.hostname}），拒绝下载`);
    }
  }

  function startApply(assetUrl, tag) {
    if (applying) throw new Error('已有更新任务正在执行，请勿重复触发');
    if (!assetUrl || typeof assetUrl !== 'string') throw new Error('缺少更新包下载地址 assetUrl（该版本可能还未上传静态发布 zip）');
    assertAssetUrlAllowed(assetUrl);
    applying = true;
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    // 与 rootDir 同盘创建临时目录与备份目录，保证 renameSync 同盘原子替换（避免跨盘 EXDEV）
    const stagingRoot = path.join(path.dirname(rootDir), `.astral-update-staging-${process.pid}-${Date.now()}`);
    const backupDir = path.join(getBackupRoot(), `backup-${ts}`);
    const swapped = [];
    task = { phase: 'downloading', message: '正在从 GitHub 下载更新包…', startedAt: new Date().toISOString(), finishedAt: null, targetTag: tag || null };

    (async () => {
      try {
        const zipBuf = await fetchBinary(assetUrl, { timeoutMs: 300000, maxBytes: MAX_ZIP_BYTES });
        task = { ...task, phase: 'verifying', message: '正在解压并校验更新包结构…' };
        extractZipBufferToDir(zipBuf, stagingRoot);
        const newAppDir = locateReleaseAppDir(stagingRoot);

        task = { ...task, phase: 'swapping', message: '正在备份旧文件并替换前端资源…' };
        fs.mkdirSync(backupDir, { recursive: true });
        for (const entry of SWAP_ENTRIES) {
          const from = path.join(newAppDir, entry);
          if (!fs.existsSync(from)) continue; // 新包里没带的目录（如可选 cards/）保持原样不删旧
          const to = path.join(rootDir, entry);
          const backupEntry = path.join(backupDir, entry);
          if (fs.existsSync(to)) {
            fs.mkdirSync(path.dirname(backupEntry), { recursive: true });
            fs.renameSync(to, backupEntry);
            swapped.push({ entry, hadOld: true });
          } else {
            swapped.push({ entry, hadOld: false });
          }
          try {
            fs.renameSync(from, to);
          } catch (renameErr) {
            // 若跨盘（理论上同父目录不会）或占用导致 rename 失败，用 copy + 删除兜底
            if (renameErr && (renameErr.code === 'EXDEV' || renameErr.code === 'EEXIST' || renameErr.code === 'EPERM')) {
              fs.cpSync(from, to, { recursive: true });
            } else throw renameErr;
          }
        }
        // 记录回滚元信息（不需要完整旧文件列表，swapped 列表用于精确回滚）
        fs.writeFileSync(path.join(backupDir, 'backup-meta.json'), JSON.stringify({
          createdAt: new Date().toISOString(), entries: swapped.map((s) => ({ entry: s.entry, hadOld: s.hadOld })),
          fromVersion: currentVersion, toTag: tag || null, rootDir,
        }, null, 2), 'utf-8');

        // 最多保留最近 3 份更新备份（绝不删当前最新这份）
        const backups = listBackups();
        for (const old of backups.slice(3)) rmQuiet(old);

        const newVersion = tag ? tag.replace(/^v/i, '') : readVersionFromRoot(rootDir) || currentVersion;
        currentVersion = newVersion;
        task = {
          ...task,
          phase: 'done',
          message: `已更新到 v${newVersion} 的前端资源。点「立即刷新生效」即可使用新版；若服务端脚本已一并更新，下次重启启动器完全生效。`,
          finishedAt: new Date().toISOString(),
        };
      } catch (err) {
        // 出错自动把已替换的条目从备份回滚
        let rollbackNote = '';
        try {
          for (let i = swapped.length - 1; i >= 0; i--) {
            const { entry, hadOld } = swapped[i];
            const cur = path.join(rootDir, entry);
            const bak = path.join(backupDir, entry);
            rmQuiet(cur);
            if (hadOld && fs.existsSync(bak)) fs.renameSync(bak, cur);
          }
          if (swapped.length) rollbackNote = '（已自动回滚到更新前的文件）';
        } catch (rbErr) {
          rollbackNote = `（自动回滚遇到问题：${rbErr?.message || rbErr}，备份位于 ${backupDir}）`;
        }
        task = {
          ...task,
          phase: 'error',
          message: `更新失败：${err?.message || String(err)}${rollbackNote}`,
          finishedAt: new Date().toISOString(),
        };
      } finally {
        rmQuiet(stagingRoot);
        applying = false;
      }
    })();

    return { started: true };
  }

  function rollbackLatest() {
    if (applying) throw new Error('更新任务进行中，暂时不能回滚');
    const dir = latestBackupDir();
    if (!dir) throw new Error('没有找到可用的更新前备份');
    const meta = JSON.parse(fs.readFileSync(path.join(dir, 'backup-meta.json'), 'utf-8'));
    const entries = Array.isArray(meta.entries) ? meta.entries : [];
    try {
      for (const item of entries) {
        const cur = path.join(rootDir, item.entry);
        const bak = path.join(dir, item.entry);
        rmQuiet(cur);
        if (item.hadOld && fs.existsSync(bak)) fs.cpSync(bak, cur, { recursive: true });
      }
      if (meta.fromVersion) currentVersion = String(meta.fromVersion).replace(/^v/i, '');
      task = { phase: 'idle', message: `已回滚到 v${currentVersion} 的更新前备份，刷新页面即可恢复旧版界面。`, startedAt: null, finishedAt: new Date().toISOString(), targetTag: null };
      return { ok: true, currentVersion, message: task.message };
    } catch (e) {
      return { ok: false, message: `回滚失败：${e?.message || e}` };
    }
  }

  return {
    getStatus() {
      return { ok: true, currentVersion, task, backupAvailable: Boolean(latestBackupDir()) };
    },
    checkLatest,
    startApply,
    rollbackLatest,
    isApplying: () => applying,
  };
}

function readVersionFromRoot(rootDir) {
  try {
    const p = path.join(rootDir, 'VERSION.txt');
    if (fs.existsSync(p)) {
      const m = fs.readFileSync(p, 'utf-8').match(/Version:\s*v?([\d.]+)/i);
      if (m) return m[1];
    }
  } catch { /* ignore */ }
  return null;
}

export function compareSemver(a, b) {
  const pa = String(a || '0').split('-')[0].split('.').map((x) => parseInt(x, 10) || 0);
  const pb = String(b || '0').split('-')[0].split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

async function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 1024 * 1024) { reject(new Error('请求体过大')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf-8').trim();
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch { reject(new Error('请求体不是有效 JSON')); }
    });
    req.on('error', reject);
  });
}

export async function handleAppUpdateApi(req, res, manager) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return true; }

  const u = new URL(req.url || '/', 'http://localhost');
  const pathname = u.pathname.replace(/\/+$/, '') || '/';
  if (!pathname.startsWith('/api/app-update')) return false;

  try {
    if (req.method === 'GET' && pathname === '/api/app-update/status') {
      sendJson(res, 200, manager.getStatus());
      return true;
    }
    if (req.method === 'POST' && pathname === '/api/app-update/check') {
      const body = await readJsonBody(req);
      try {
        const result = await manager.checkLatest(body?.repo);
        sendJson(res, 200, { ok: true, result });
      } catch (e) {
        sendJson(res, 502, { ok: false, error: `检查 GitHub 更新失败：${e?.message || String(e)}` });
      }
      return true;
    }
    if (req.method === 'POST' && pathname === '/api/app-update/apply') {
      const body = await readJsonBody(req);
      try {
        const out = await manager.startApply(body?.assetUrl, body?.tag);
        sendJson(res, 202, { ok: true, ...out });
      } catch (e) {
        sendJson(res, 400, { ok: false, error: e?.message || String(e) });
      }
      return true;
    }
    if (req.method === 'POST' && pathname === '/api/app-update/rollback') {
      const result = manager.rollbackLatest();
      sendJson(res, result.ok ? 200 : 400, { ...result, ok: result.ok });
      return true;
    }
    sendJson(res, 404, { ok: false, error: `未知更新端点 ${req.method} ${pathname}` });
    return true;
  } catch (e) {
    if (!res.headersSent) sendJson(res, 500, { ok: false, error: e?.message || String(e) });
    return true;
  }
}

export function createAppUpdateServer(opts) {
  const manager = createAppUpdateManager(opts);
  return http.createServer((req, res) => {
    Promise.resolve(handleAppUpdateApi(req, res, manager)).catch((e) => {
      if (!res.headersSent) sendJson(res, 500, { ok: false, error: e?.message || String(e) });
    });
  });
}
