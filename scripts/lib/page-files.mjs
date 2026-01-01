// 从构建目录里的页面出发，列出每个页面在两类浏览器上各会加载哪些脚本。
//
// - 新浏览器（手机扫码打开的）执行 <script type="module">，跳过 <script nomodule>；
// - 站牌屏（Chrome 49 内核）不认 type="module"，只执行 <script nomodule> 和普通 <script>。
//
// 首屏 = 页面直接引用的脚本；按需 = 这些脚本里按文件名引用、页面上没直接写的脚本，逐层往下找。
// 页面里的地址可能带部署前缀（/、/bus/ 之类），这里只取文件名，到构建目录根下找。
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const TAG = /<(script|link)\b([^>]*)>/gi;
const ATTR = /([^\s=/>]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s>]+))?/g;
const BUNDLE_NAME = /[\w-]+\.[0-9a-f]{8}\.js\b(?!\.map)/g;

function attributes(text) {
  const result = {};
  for (const [, name, raw] of text.matchAll(ATTR)) {
    result[name.toLowerCase()] = raw === undefined ? '' : raw.replace(/^["']|["']$/g, '');
  }
  return result;
}

export function localName(ref) {
  if (!ref || /^[a-z][\w+.-]*:/i.test(ref) || ref.startsWith('//')) return null;
  const clean = ref.split(/[?#]/)[0];
  return clean.slice(clean.lastIndexOf('/') + 1) || null;
}

// 只看页面本身：两类浏览器各自直接加载的脚本，以及页面引用的样式。
export function pageEntries(html) {
  const entries = { module: [], nomodule: [], styles: [] };
  for (const [, tag, text] of html.matchAll(TAG)) {
    const attrs = attributes(text);
    if (tag.toLowerCase() === 'link') {
      const name = (attrs.rel || '').toLowerCase() === 'stylesheet' ? localName(attrs.href) : null;
      if (name) entries.styles.push(name);
      continue;
    }
    const name = localName(attrs.src);
    if (!name) continue;
    if ((attrs.type || '').toLowerCase() === 'module') entries.module.push(name);
    else if ('nomodule' in attrs) entries.nomodule.push(name);
    else entries.module.push(name), entries.nomodule.push(name);
  }
  return entries;
}

async function readIfExists(file) {
  try {
    return await readFile(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

// 从首屏脚本出发，按代码里出现的产物文件名找出按需加载的脚本（只认构建目录里确实存在的文件）。
export async function lazyScripts(dist, first) {
  const present = new Set(await readdir(dist));
  const seen = new Set(first);
  const queue = [...first];
  const lazy = [];
  while (queue.length) {
    const code = await readIfExists(path.join(dist, queue.shift()));
    if (code === null) continue;
    for (const ref of code.match(BUNDLE_NAME) || []) {
      if (seen.has(ref) || !present.has(ref)) continue;
      seen.add(ref);
      lazy.push(ref);
      queue.push(ref);
    }
  }
  return lazy;
}

export async function pageFiles(dist) {
  const pages = {};
  const htmlFiles = (await readdir(dist)).filter((name) => name.endsWith('.html')).sort();
  for (const page of htmlFiles) {
    const entries = pageEntries(await readFile(path.join(dist, page), 'utf8'));
    pages[page] = { styles: entries.styles };
    for (const kind of ['module', 'nomodule']) {
      pages[page][kind] = { first: entries[kind], lazy: await lazyScripts(dist, entries[kind]) };
    }
  }
  return pages;
}

export function argValue(argv, flag, fallback) {
  const index = argv.indexOf(flag);
  return index >= 0 && argv[index + 1] ? argv[index + 1] : fallback;
}
