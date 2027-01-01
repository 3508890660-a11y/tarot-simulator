// 生成开箱即用的静态发布 zip（纯 Node 实现 zip 写入，无需 PowerShell 或第三方压缩包）
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = pkg.version || '0.1.0';
const folderName = `astral-tarot-v${version}`;
const outDir = path.join(root, 'release');
const zipPath = path.join(outDir, `${folderName}.zip`);

if (!fs.existsSync(path.join(root, 'dist', 'index.html'))) {
  console.error('未找到 dist/index.html，请先执行 npm run build');
  process.exit(1);
}

// CRC32 表
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosDateTime(date) {
  const year = Math.max(1980, date.getFullYear());
  const time = ((date.getHours() & 31) << 11) | ((date.getMinutes() & 63) << 5) | ((date.getSeconds() >> 1) & 31);
  const d = (((year - 1980) & 127) << 9) | (((date.getMonth() + 1) & 15) << 5) | (date.getDate() & 31);
  return { time, date: d };
}

function collectFiles(dir, base = '') {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, entry.name);
    const rel = base ? `${base}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...collectFiles(full, rel));
    else if (entry.isFile()) out.push({ full, rel });
  }
  return out;
}

function buildZip(files, dest) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { full, rel } of files) {
    // 文件名统一使用 ASCII，避免跨平台解压乱码
    if (!/^[\x20-\x7e]+$/.test(rel)) throw new Error(`压缩包内包含非 ASCII 文件名: ${rel}`);
    const nameBuf = Buffer.from(rel, 'utf8');
    const data = fs.readFileSync(full);
    const compressed = zlib.deflateRawSync(data, { level: 6 });
    const crc = crc32(data);
    const { time, date } = dosDateTime(fs.statSync(full).mtime);

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4); // version needed
    lh.writeUInt16LE(0x0800, 6); // UTF-8 flag
    lh.writeUInt16LE(8, 8); // method: deflate
    lh.writeUInt16LE(time, 10);
    lh.writeUInt16LE(date, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(compressed.length, 18);
    lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);
    localParts.push(lh, nameBuf, compressed);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(0x0314, 4); // Unix, version 2.0
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt16LE(time, 12);
    ch.writeUInt16LE(date, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(compressed.length, 20);
    ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt32LE(0, 30);
    ch.writeUInt16LE(0, 34);
    ch.writeUInt16LE(0, 36);
    const mode = rel.endsWith('start.sh') ? 0o100755 : 0o100644;
    ch.writeUInt32LE((mode << 16) >>> 0, 38);
    ch.writeUInt32LE(offset, 42);
    centralParts.push(ch, nameBuf);

    offset += lh.length + nameBuf.length + compressed.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, Buffer.concat([...localParts, centralBuf, eocd]));
}

const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'tarot-release-'));
try {
  const appDir = path.join(staging, folderName);
  fs.cpSync(path.join(root, 'dist'), appDir, { recursive: true });
  const relSrc = path.join(here, 'release');

  const readNorm = (name) => fs.readFileSync(path.join(relSrc, name), 'utf8').replace(/\r?\n/g, '\n');
  fs.writeFileSync(path.join(appDir, 'start-server.mjs'), readNorm('start-server.mjs'), 'utf8');
  fs.writeFileSync(path.join(appDir, 'web-search-core.mjs'), fs.readFileSync(path.join(root, 'scripts', 'web-search-core.mjs'), 'utf8').replace(/\r?\n/g, '\n'), 'utf8');
  fs.writeFileSync(path.join(appDir, 'mobile-sync-core.mjs'), fs.readFileSync(path.join(root, 'scripts', 'mobile-sync-core.mjs'), 'utf8').replace(/\r?\n/g, '\n'), 'utf8');
  fs.writeFileSync(path.join(appDir, 'app-updater-core.mjs'), fs.readFileSync(path.join(root, 'scripts', 'app-updater-core.mjs'), 'utf8').replace(/\r?\n/g, '\n'), 'utf8');
  fs.writeFileSync(path.join(appDir, 'start.bat'), readNorm('start.bat').replace(/\n/g, '\r\n'), 'utf8');
  fs.writeFileSync(path.join(appDir, 'start.sh'), readNorm('start.sh'), 'utf8');
  fs.writeFileSync(path.join(appDir, 'README.md'), readNorm('README.md'), 'utf8');
  fs.writeFileSync(path.join(appDir, 'CHANGELOG.md'), fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8').replace(/\r?\n/g, '\n'), 'utf8');
  fs.writeFileSync(
    path.join(appDir, 'VERSION.txt'),
    `星谕塔罗 Astral Tarot\nVersion: v${version}\nBuilt At: ${new Date().toISOString()}\nPackage: 初步静态发布包（纯前端，无后端）\n`,
    'utf8',
  );

  const files = collectFiles(appDir).map(({ full, rel }) => ({ full, rel: `${folderName}/${rel}` }));
  if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
  buildZip(files, zipPath);
  const sizeMb = (fs.statSync(zipPath).size / (1024 * 1024)).toFixed(2);
  console.log(`[pack-release] 打包完成：${zipPath}`);
  console.log(`[pack-release] 文件数：${files.length}，压缩包大小：${sizeMb} MB`);
} finally {
  fs.rmSync(staging, { recursive: true, force: true });
}
