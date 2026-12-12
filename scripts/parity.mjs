#!/usr/bin/env node
// 两套脚本对齐检查 + 发布防篡改。发布目录里已经没有 source map（见 release.mjs），
// 每个产物实际带进了哪些 src/ 源文件，读最近一次构建时写好的发布清单（dist 同级 .release/<dist>.json）。
//
//   npm run parity -- [--dist <目录>] [--json]
//
// 每类浏览器的文件 = 页面直接引用的脚本 + 它们按需加载的脚本（见 lib/page-files.mjs）。
// 清单里一个脚本都查不到（没跑过发布处理、或产物是构建清单之外的文件）、内容和清单哈希对不上
// （被人手工改过）、两套的 src 源文件不是同一批，都记为问题，退出码 1。
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { argValue, pageFiles } from './lib/page-files.mjs';
import { manifestPath, sha256 } from './release.mjs';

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

async function loadManifest(dist) {
  const raw = await readOptional(manifestPath(dist));
  return raw === null ? null : JSON.parse(raw);
}

// 对一个产物做发布检查：清单里有没有它、文件在不在、哈希和最近一次构建写的一不一样。
async function verifyFile(dist, manifest, file) {
  const code = await readOptional(path.join(dist, file));
  if (code === null) return { status: 'missing' };
  const record = manifest.files[file];
  if (!record) return { status: 'unmapped' };
  return { status: sha256(code) === record.sha256 ? 'ok' : 'changed', record };
}

async function collect(dist, manifest, scripts) {
  const sources = new Set();
  const problems = [];
  for (const script of scripts) {
    const result = await verifyFile(dist, manifest, script);
    if (result.status === 'missing') {
      problems.push(`${script} 文件不存在`);
      continue;
    }
    if (result.status === 'unmapped') {
      problems.push(`${script} 在最近一次构建的发布清单里找不到映射`);
      continue;
    }
    if (result.status === 'changed') {
      problems.push(`${script} 内容和最近一次构建写出来的不一样（疑似被手工改过）`);
    }
    result.record.sources.forEach((name) => sources.add(name));
  }
  return { scripts, sources: [...sources].sort(), problems };
}

export async function parity(dist) {
  const root = path.resolve(dist);
  const manifest = await loadManifest(root);
  const report = { dist: root, pages: {}, problems: 0 };
  if (manifest === null) {
    report.problem = `找不到发布清单 ${manifestPath(root)}，先跑 npm run build`;
    return report;
  }
  const pages = await pageFiles(root);
  const knownFiles = new Set(Object.keys(manifest.files));

  for (const [page, files] of Object.entries(pages)) {
    const entry = { problems: [] };
    for (const kind of Object.keys(KINDS)) {
      entry[kind] = await collect(root, manifest, [...files[kind].first, ...files[kind].lazy]);
      if (entry[kind].problems.length) entry.problems.push(...entry[kind].problems.map((p) => `${KINDS[kind]}那套：${p}`));
    }
    // 页面引用的样式同样按清单核对，防止只改脚本不查样式。
    for (const style of files.styles) {
      const result = await verifyFile(root, manifest, style);
      if (result.status !== 'ok') {
        entry.problems.push(`样式 ${style}：${result.status === 'missing' ? '文件不存在' : result.status === 'unmapped' ? '清单里找不到映射' : '内容和最近一次构建不一样'}`);
      }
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

  // 清单里登记过、现在却不在任何页面引用链上的产物，也算发布目录被动过。
  const referenced = new Set();
  for (const files of Object.values(pages)) {
    [...files.styles, ...files.module.first, ...files.module.lazy, ...files.nomodule.first, ...files.nomodule.lazy]
      .forEach((name) => referenced.add(name));
  }
  const orphans = [...knownFiles].filter((name) => !referenced.has(name)).sort();
  if (orphans.length) {
    report.orphans = orphans;
    report.problems += orphans.length;
  }
  return report;
}

function printText(report) {
  if (report.problem) {
    console.log(report.problem);
    return;
  }
  for (const [page, entry] of Object.entries(report.pages)) {
    const both = entry.module.sources.filter((s) => entry.nomodule.sources.includes(s));
    console.log(`${page}：两套都带 ${both.length} 个 src 文件（${both.join(' ') || '无'}）`);
    entry.problems.forEach((problem) => console.log(`  问题：${problem}`));
  }
  if (report.orphans) report.orphans.forEach((file) => console.log(`  问题：${file} 没有任何页面引用，不在本次发布清单的引用链上`));
  console.log(report.problems ? `两套脚本对不齐，共 ${report.problems} 个问题` : '两套脚本对齐，发布产物与最近一次构建一致');
}

async function main(argv) {
  const dist = path.resolve(argValue(argv, '--dist', 'dist'));
  const report = await parity(dist);
  if (argv.includes('--json')) console.log(JSON.stringify(report, null, 2));
  else printText(report);
  if (report.problems || report.problem) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 2;
  });
}
