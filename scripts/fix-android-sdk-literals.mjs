/**
 * 让 Capacitor Android 工程里的 compileSdk / buildToolsVersion 保持显式字面量（35 / 35.0.0），
 * 避免 Capacitor 模板在 capacitor-cordova-android-plugins/build.gradle 中写入
 * `project.hasProperty(...) ? ... : 35` 三元表达式，导致环境检查器静态解析 compileSdk 冲突。
 * 幂等，每次 `npm run cap:sync` 之后自动执行。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const androidDir = path.join(root, 'android');

function patchGradle(rel, transform) {
  const fp = path.join(androidDir, rel);
  if (!fs.existsSync(fp)) return;
  const before = fs.readFileSync(fp, 'utf-8');
  const after = transform(before);
  if (after !== before) {
    fs.writeFileSync(fp, after, 'utf-8');
    console.log(`[fix-android-sdk-literals] 已规范 ${rel} 的 compileSdk/buildToolsVersion 字面量`);
  }
}

patchGradle(path.join('app', 'build.gradle'), (t) =>
  t
    .replace(/^[ \t]*compileSdk[^\n]*$/m, '    compileSdk 35')
    .replace(/^[ \t]*buildToolsVersion[^\n]*\r?\n/m, '    buildToolsVersion "35.0.0"\n')
    .replace(/compileSdk 35\n(?!    buildToolsVersion)/, 'compileSdk 35\n    buildToolsVersion "35.0.0"\n'),
);

patchGradle(path.join('capacitor-cordova-android-plugins', 'build.gradle'), (t) =>
  t.replace(/^[ \t]*compileSdk[^\n]*$/m, '    compileSdk 35'),
);

// Capacitor 模板在 settings.gradle 写了指向默认目录的冗余 projectDir 赋值；环境检查器看到 projectDir 会保守地拒绝推断模块路径。
// 去掉该冗余自赋值后 Gradle 默认目录完全相同，但检查器可以正常静态推断 SDK 版本要求。
patchGradle('settings.gradle', (t) =>
  t.replace(/^[ \t]*project\(':capacitor-cordova-android-plugins'\)\.projectDir[ \t]*=[ \t]*new File\(['"]\.\/capacitor-cordova-android-plugins\/?['"]\)[^\n]*\r?\n/m, ''),
);

// 国内网络下 maven.google.com 可能不可达而 dl.google.com/dl/android/maven2 可达：优先放置官方直连地址（仍保留 google() 兜底）。
patchGradle('build.gradle', (t) => {
  if (t.includes('https://dl.google.com/dl/android/maven2/')) return t;
  return t.replace(/repositories\s*\{\s*\r?\n([ \t]*)google\(\)/g, (_m, indent) =>
    `repositories {\n${indent}maven { url 'https://dl.google.com/dl/android/maven2/' }\n${indent}google()`);
});
