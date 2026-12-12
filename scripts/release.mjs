#!/usr/bin/env node
// 发布前处理：parcel build 出来的 source map（sourcesContent 里带着 src 源码原文）不能随 dist 发布，
// 但两套脚本对齐检查还要靠映射。所以在构建之后、发布之前做四件事：
//
// 1. 读每个 .js/.css 旁边的 .map，记下产物实际映射到的 src/ 源文件和内容哈希，写进发布清单；
// 2. 修掉 parcel 打包器直接拼进 nomodule 产物、没经过语法降级的 ?. / ??=（见 @parcel/packager-js 的 prelude）；
// 3. 摘掉产物里的 sourceMappingURL 注释，删掉全部 .map；
// 4. 复查 dist 里不再有 .map、sourceMappingURL 引用和 sourcesContent 源码原文。
//
// 清单写在 dist 外面的 .release/<dist 目录名>.json，不进发布目录；npm run parity 靠它做对齐和防篡改检查。
//
//   node scripts/release.mjs -- [--dist <目录>]
import { readFile, writeFile, rm, readdir, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { SourceMapConsumer } from 'source-map';
import { argValue, pageFiles } from './lib/page-files.mjs';
import { srcPath } from './parity.mjs';
import { checkSyntax } from './screen-check.mjs';

const MANIFEST_VERSION = 1;

// 清单放在 dist 同级的 .release 目录下，按 dist 目录名区分，自定义 --dist 也能对上。
export function manifestPath(dist) {
  const resolved = path.resolve(dist);
  return path.join(path.dirname(resolved), '.release', `${path.basename(resolved)}.json`);
}

export function sha256(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(full)));
    else files.push(full);
  }
  return files;
}

// 一个产物实际带进了哪些 src/ 源文件：和 parity 原来读 map 的口径一致，
// 只算映射段真正落到 src/ 下的，sources 里列着但没有映射的（被摇树掉的）不算。
async function mappedSources(rawMap) {
  const used = new Set();
  await SourceMapConsumer.with(JSON.parse(rawMap), null, (consumer) => {
    consumer.eachMapping((m) => {
      const name = m.source && srcPath(m.source);
      if (name) used.add(name);
    });
  });
  return [...used].sort();
}

// parcel 打包器 prelude 里两处绕过转译的现代语法（变量名在压缩产物里是任意短名）：
//   x.i?.[k]      -> (x.i==null?void 0:x.i[k])
//   x.i ??= {}    -> (x.i=x.i==null?{}:x.i)
export function rewriteLegacyPrelude(code) {
  const optional = /([A-Za-z_$][\w$]*)\.i\?\.\[([^\]\n]+)\]/g;
  const logicalAssign = /([A-Za-z_$][\w$]*)\.i\s*\?\?=\s*\{\}/g;
  return code
    .replace(optional, '($1.i==null?void 0:$1.i[$2])')
    .replace(logicalAssign, '($1.i=$1.i==null?{}:$1.i)');
}

// 两种注释形式都摘：JS 常见 //#，CSS 常见 /*#；反过来的情况也一并处理，保证发布目录里不留任何引用。
function stripMapComment(file, code) {
  return code
    .replace(/[ \t]*\r?\n?\/\/[#@] sourceMappingURL=[^\r\n]*/g, '')
    .replace(/[ \t]*\r?\n?\/\*[#@] sourceMappingURL=[^*]*\*\/\s*/g, '');
}

export async function release(dist) {
  const root = path.resolve(dist);
  const allFiles = (await walk(root)).map((file) => path.relative(root, file).split(path.sep).join('/'));
  const mapFiles = allFiles.filter((name) => name.endsWith('.map'));
  if (mapFiles.length === 0) {
    throw new Error(`${root} 里没有 source map：parcel build 得先产出映射，发布清单才能记下两套脚本各自的 src 来源`);
  }

  const pages = await pageFiles(root);
  const legacyScripts = new Set();
  for (const files of Object.values(pages)) {
    [...files.nomodule.first, ...files.nomodule.lazy].forEach((name) => legacyScripts.add(name));
  }

  const manifest = { version: MANIFEST_VERSION, dist: path.basename(root), files: {}, pages };
  const rewritten = [];

  // 第一步：趁 map 还在，按映射记下每个产物的 src 来源，再处理产物本身。
  for (const mapName of mapFiles) {
    const target = mapName.slice(0, -4);
    if (!allFiles.includes(target)) {
      throw new Error(`${mapName} 找不到对应的产物文件`);
    }
    const rawMap = await readFile(path.join(root, mapName), 'utf8');
    let code = await readFile(path.join(root, target), 'utf8');

    if (target.endsWith('.js') && legacyScripts.has(target)) {
      const fixed = rewriteLegacyPrelude(code);
      if (fixed !== code) {
        code = fixed;
        rewritten.push(target);
        const issue = checkSyntax(code);
        if (issue) throw new Error(`${target} 修完 prelude 仍然过不了 ES2015 解析：${issue.message}`);
      }
    }

    code = stripMapComment(target, code);
    await writeFile(path.join(root, target), code);
    manifest.files[target] = {
      kind: target.endsWith('.css') ? 'css' : 'js',
      sha256: sha256(code),
      sources: await mappedSources(rawMap),
    };
  }

  // 没有 map 却带着 sourceMappingURL 注释的产物（理论上不该有）也要把注释摘掉。
  for (const name of allFiles) {
    if (name.endsWith('.map') || !/\.(js|css)$/.test(name)) continue;
    if (manifest.files[name]) continue;
    const code = await readFile(path.join(root, name), 'utf8');
    const stripped = stripMapComment(name, code);
    if (stripped !== code) await writeFile(path.join(root, name), stripped);
  }

  // 第二步：map 全部删掉，不进发布目录。
  for (const mapName of mapFiles) {
    await rm(path.join(root, mapName));
  }

  // 第三步：复查发布目录里不留任何映射痕迹。
  const leftovers = [];
  for (const name of (await walk(root)).map((file) => path.relative(root, file).split(path.sep).join('/'))) {
    if (name.endsWith('.map')) leftovers.push(`${name} 仍是 .map 文件`);
    if (/\.(js|css|html)$/.test(name)) {
      const code = await readFile(path.join(root, name), 'utf8');
      if (/[#@] sourceMappingURL=/.test(code)) leftovers.push(`${name} 还带着 sourceMappingURL`);
      if (code.includes('sourcesContent')) leftovers.push(`${name} 还带着 sourcesContent 源码原文`);
    }
  }
  if (leftovers.length) throw new Error(`发布目录没清干净：${leftovers.join('；')}`);

  const out = manifestPath(root);
  await mkdir(path.dirname(out), { recursive: true });
  await writeFile(out, `${JSON.stringify(manifest, null, 2)}\n`);
  return { dist: root, manifest: out, rewritten, files: Object.keys(manifest.files).sort() };
}

async function main(argv) {
  const dist = path.resolve(argValue(argv, '--dist', 'dist'));
  const result = await release(dist);
  console.log(`发布处理完成：${result.dist}`);
  console.log(`清单写到 ${result.manifest}，覆盖 ${result.files.length} 个产物`);
  if (result.rewritten.length) console.log(`修好站牌屏脚本里的现代语法：${result.rewritten.join(' ')}`);
  console.log('source map 已全部移出发布目录，产物里的 sourceMappingURL 已摘除');
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
