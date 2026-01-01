#!/usr/bin/env node
// 两套脚本对齐检查：同一个页面，站牌屏加载的 nomodule 脚本和手机加载的 type="module" 脚本，
// 带进来的 src 源文件必须是同一批——少一个就说明站牌屏和手机看到的功能不一样了。
//
//   npm run parity -- [--dist <目录>] [--json]
//
// 每类浏览器的文件 = 页面直接引用的脚本 + 它们按需加载的脚本（见 lib/page-files.mjs）。
// 一个脚本带进了哪些源文件，读它末尾 sourceMappingURL 指向的 source map：生成代码里至少有一段映射落在
// src/ 下的文件才算；sources 里列着、但一段映射都没有的（被摇树去掉的模块）不算。
// 两套的源文件不一致、或者有脚本找不到映射，都记为问题，退出码 1。
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { SourceMapConsumer } from 'source-map';
import { argValue, pageFiles } from './lib/page-files.mjs';

const KINDS = { module: '手机', nomodule: '站牌屏' };

export function srcPath(source) {
  const text = String(source);
  if (text.includes('node_modules/')) return null;
  const match = /(?:^|\/)(src\/.+)$/.exec(text);
  return match ? match[1] : null;
}

async function readOptional(file) {
  try {
    return await readFile(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function mapReference(code) {
  const refs = [...code.matchAll(/[#@] sourceMappingURL=([^\s'"*]+)/g)];
  return refs.length ? refs[refs.length - 1][1] : null;
}

async function loadMap(dist, file, code) {
  const ref = mapReference(code);
  if (!ref) return null;
  const inline = /^data:application\/json[^,]*?(;base64)?,(.*)$/s.exec(ref);
  if (inline) return inline[1] ? Buffer.from(inline[2], 'base64').toString('utf8') : decodeURIComponent(inline[2]);
  return readOptional(path.join(dist, path.dirname(file), ref));
}

// 一个脚本带进了哪些 src 源文件；null 表示找不到它的映射。
export async function sourcesInScript(dist, file) {
  const code = await readOptional(path.join(dist, file));
  if (code === null) return null;
  const raw = await loadMap(dist, file, code);
  if (raw === null) return null;
  const used = new Set();
  await SourceMapConsumer.with(JSON.parse(raw), null, (consumer) => {
    consumer.eachMapping((m) => {
      const name = m.source && srcPath(m.source);
      if (name) used.add(name);
    });
  });
  return used;
}

async function collect(dist, scripts) {
  const sources = new Set();
  const unmapped = [];
  for (const script of scripts) {
    const found = await sourcesInScript(dist, script);
    if (found === null) unmapped.push(script);
    else found.forEach((name) => sources.add(name));
  }
  return { scripts, sources: [...sources].sort(), unmapped };
}

export async function parity(dist) {
  const pages = await pageFiles(dist);
  const report = { dist, pages: {}, problems: 0 };
  for (const [page, files] of Object.entries(pages)) {
    const entry = { problems: [] };
    for (const kind of Object.keys(KINDS)) {
      entry[kind] = await collect(dist, [...files[kind].first, ...files[kind].lazy]);
      if (entry[kind].unmapped.length) entry.problems.push(`${KINDS[kind]}那套无映射：${entry[kind].unmapped.join(' ')}`);
    }
    const legacy = new Set(entry.nomodule.sources);
    const modern = new Set(entry.module.sources);
    const onlyModern = entry.module.sources.filter((s) => !legacy.has(s));
    const onlyLegacy = entry.nomodule.sources.filter((s) => !modern.has(s));
    if (onlyModern.length) entry.problems.push(`只在手机那套：${onlyModern.join(' ')}`);
    if (onlyLegacy.length) entry.problems.push(`只在站牌屏那套：${onlyLegacy.join(' ')}`);
    report.pages[page] = entry;
    report.problems += entry.problems.length;
  }
  return report;
}

function printText(report) {
  for (const [page, entry] of Object.entries(report.pages)) {
    const both = entry.module.sources.filter((s) => entry.nomodule.sources.includes(s));
    console.log(`${page}：两套都带 ${both.length} 个 src 文件（${both.join(' ') || '无'}）`);
    entry.problems.forEach((problem) => console.log(`  问题：${problem}`));
  }
  console.log(report.problems ? `两套脚本对不齐，共 ${report.problems} 个问题` : '两套脚本对齐');
}

async function main(argv) {
  const dist = path.resolve(argValue(argv, '--dist', 'dist'));
  const report = await parity(dist);
  if (argv.includes('--json')) console.log(JSON.stringify(report, null, 2));
  else printText(report);
  if (report.problems) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 2;
  });
}
