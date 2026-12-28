/**
 * Release 工作流守卫：检查推送的 git 标签版本（vX.Y.Z）与 package.json version 是否一致，
 * 避免打出 v0.20.0 标签却上传名为 v0.19.0 的压缩包。
 * 纯函数 isTagVersionMatch 可被测试复用。
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function normalizeTagVersion(tag) {
  return String(tag || '').trim().replace(/^refs\/tags\//, '').replace(/^v/, '');
}

export function isTagVersionMatch(tag, pkgVersion) {
  const t = normalizeTagVersion(tag);
  return /^\d+\.\d+\.\d+$/.test(t) && t === String(pkgVersion || '').trim();
}

const isMain = path.basename(process.argv[1] || '') === 'check-tag-version.mjs';
if (isMain) {
  const tag = process.argv[2] || process.env.GITHUB_REF_NAME || '';
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf-8'));
  if (!isTagVersionMatch(tag, pkg.version)) {
    console.error(`[tag-check] 标签「${tag}」版本号与 package.json version「${pkg.version}」不一致。请先修改 package.json version 并提交，再推送匹配的 v${pkg.version} 标签。`);
    process.exit(1);
  }
  console.log(`[tag-check] 标签 ${tag} 与 package.json version ${pkg.version} 一致。`);
}
