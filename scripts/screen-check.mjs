#!/usr/bin/env node
// 站牌屏检查：街道的站牌屏是 2016 年装的安卓屏，浏览器停在 Chrome 49 内核，只认 ES2015 语法，也不执行 type="module"。
// 对构建目录里的每个页面，把站牌屏会加载的脚本（nomodule 首屏脚本和它们按需加载的脚本）逐个按 ES2015 解析。
//
//   npm run screen-check -- [--dist <目录>]
//
// 页面没有给站牌屏的脚本、脚本文件不存在或解析不过，都记为问题，退出码 1。
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse } from 'acorn';
import { argValue, pageFiles } from './lib/page-files.mjs';

export const ECMA_VERSION = 2015;

export function checkSyntax(code) {
  try {
    parse(code, { ecmaVersion: ECMA_VERSION, sourceType: 'script' });
    return null;
  } catch (error) {
    const at = error.loc ? `${error.loc.line}:${error.loc.column + 1}` : '?';
    const excerpt = error.pos === undefined ? '' : code.slice(Math.max(0, error.pos - 20), error.pos + 20).replace(/\s+/g, ' ');
    return { at, message: error.message.replace(/\s*\(\d+:\d+\)$/, ''), excerpt };
  }
}

export async function screenCheck(dist) {
  const pages = await pageFiles(dist);
  const result = { dist, pages: {}, problems: 0 };
  for (const [page, files] of Object.entries(pages)) {
    const scripts = [...files.nomodule.first, ...files.nomodule.lazy];
    const entry = { scripts: [], problems: [] };
    if (files.nomodule.first.length === 0) entry.problems.push('页面没有给站牌屏的脚本');
    for (const script of scripts) {
      let code;
      try {
        code = await readFile(path.join(dist, script), 'utf8');
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        entry.problems.push(`${script} 不存在`);
        continue;
      }
      const issue = checkSyntax(code);
      entry.scripts.push({ script, ok: !issue });
      if (issue) entry.problems.push(`${script} ${issue.at} ${issue.message}：…${issue.excerpt}…`);
    }
    result.pages[page] = entry;
    result.problems += entry.problems.length;
  }
  return result;
}

async function main(argv) {
  const dist = path.resolve(argValue(argv, '--dist', 'dist'));
  const result = await screenCheck(dist);
  for (const [page, entry] of Object.entries(result.pages)) {
    const scripts = entry.scripts.map((s) => `${s.script} ${s.ok ? '通过' : '不通过'}`).join('，');
    console.log(`${page}：${scripts || '（无脚本）'}`);
    entry.problems.forEach((problem) => console.log(`  问题：${problem}`));
  }
  console.log(result.problems ? `站牌屏检查不通过，共 ${result.problems} 个问题` : '站牌屏检查通过');
  if (result.problems) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 2;
  });
}
