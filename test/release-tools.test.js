import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, readFile, readdir, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { SourceMapGenerator } from 'source-map';
import { localName, pageEntries, pageFiles } from '../scripts/lib/page-files.mjs';
import { parity, srcPath } from '../scripts/parity.mjs';
import { checkSyntax, screenCheck } from '../scripts/screen-check.mjs';
import { manifestPath, release, rewriteLegacyPrelude, sha256 } from '../scripts/release.mjs';

async function tempDir(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'bus-board-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  // 发布清单写在 dist 同级的 .release 下，临时目录删不到，这里一起清。
  t.after(() => rm(path.dirname(manifestPath(dir)), { recursive: true, force: true }));
  return dir;
}

test('页面引用：type=module 给新浏览器，nomodule 给站牌屏，地址前缀只取文件名', () => {
  const html = '<link rel=stylesheet href=/bus/site.11111111.css>'
    + '<script nomodule defer src=/bus/shared.22222222.js></script>'
    + '<script src="/bus/home.33333333.js" nomodule defer></script>'
    + "<script type='module' src=home.44444444.js></script>";
  assert.deepEqual(pageEntries(html), {
    module: ['home.44444444.js'],
    nomodule: ['shared.22222222.js', 'home.33333333.js'],
    styles: ['site.11111111.css'],
  });
  assert.equal(localName('https://cdn.example/x.js'), null);
});

test('按需脚本：按代码里出现的产物文件名逐层找，映射文件名不算', async (t) => {
  const dist = await tempDir(t);
  await writeFile(path.join(dist, 'index.html'), '<script type=module src=/a.aaaaaaaa.js></script>');
  await writeFile(path.join(dist, 'a.aaaaaaaa.js'), 'load("b.bbbbbbbb.js")\n//# sourceMappingURL=a.aaaaaaaa.js.map');
  await writeFile(path.join(dist, 'b.bbbbbbbb.js'), 'load("c.cccccccc.js");load("gone.dddddddd.js")');
  await writeFile(path.join(dist, 'c.cccccccc.js'), 'load("a.aaaaaaaa.js")');
  const pages = await pageFiles(dist);
  assert.deepEqual(pages['index.html'].module, { first: ['a.aaaaaaaa.js'], lazy: ['b.bbbbbbbb.js', 'c.cccccccc.js'] });
  assert.deepEqual(pages['index.html'].nomodule, { first: [], lazy: [] });
});

test('源文件路径：只认 src 下的，node_modules 里的 src 不算', () => {
  assert.equal(srcPath('src/lib/eta.js'), 'src/lib/eta.js');
  assert.equal(srcPath('../src/pages/board.js'), 'src/pages/board.js');
  assert.equal(srcPath('node_modules/some-lib/src/index.js'), null);
  assert.equal(srcPath('<anon>'), null);
});

function mapOf(file, sources) {
  const generator = new SourceMapGenerator({ file });
  sources.forEach((source, i) => generator.addMapping({ generated: { line: 1, column: i * 4 }, original: { line: 1, column: 0 }, source }));
  return generator.toJSON();
}

async function writeMapped(dist, name, sources, extraCode = '') {
  // 模拟 parcel 产物：末尾带 sourceMappingURL，map 的 sourcesContent 里放源码原文。
  const code = `${extraCode}x();\n//# sourceMappingURL=${name}.map`;
  const map = mapOf(name, sources);
  map.sourcesContent = sources.map((source) => `// ${source} 的注释原文\nexport {};\n`);
  await writeFile(path.join(dist, name), code);
  await writeFile(path.join(dist, `${name}.map`), JSON.stringify(map));
  return code;
}

test('站牌屏检查：ES2015 以外的语法、缺少 nomodule 脚本都算问题', async (t) => {
  assert.equal(checkSyntax('var a = (x) => `${x}`; class B {}'), null);
  assert.match(checkSyntax('var a = b ?? c;').message, /Unexpected/);
  const dist = await tempDir(t);
  await writeFile(path.join(dist, 'index.html'), '<script nomodule src=/old.11111111.js></script>');
  await writeFile(path.join(dist, 'line.html'), '<script type=module src=/new.22222222.js></script>');
  await writeFile(path.join(dist, 'old.11111111.js'), 'var o = {}; o.a = o.a || {};');
  await writeFile(path.join(dist, 'new.22222222.js'), 'export {}');
  const result = await screenCheck(dist);
  assert.deepEqual(result.pages['index.html'].problems, []);
  assert.deepEqual(result.pages['line.html'].problems, ['页面没有给站牌屏的脚本']);
  assert.equal(result.problems, 1);
});

test('prelude 改写：parcel 拼进 nomodule 产物的 ?. 和 ??= 降级成 ES2015', () => {
  const before = 'if(t=o.i?.[t]||t,x)y();Object.assign(o.i ??= {},{"a":"b.js"});';
  const after = rewriteLegacyPrelude(before);
  assert.equal(after.includes('?.'), false);
  assert.equal(after.includes('??='), false);
  assert.equal(checkSyntax(after), null);
  assert.match(after, /o\.i==null\?void 0:o\.i\[t\]/);
  assert.match(after, /o\.i=o\.i==null\?\{\}:o\.i/);
  // 不含这两处语法时原样返回。
  assert.equal(rewriteLegacyPrelude('var a = 1;'), 'var a = 1;');
});

test('发布处理：map 与 sourcesContent 不进 dist，清单记下哈希和 src 来源，nomodule 现代语法被修掉', async (t) => {
  const dist = await tempDir(t);
  await writeFile(path.join(dist, 'index.html'),
    '<script nomodule src=/old.11111111.js></script><script type=module src=/new.22222222.js></script>');
  // nomodule 产物里放 parcel prelude 那两处绕过转译的现代语法。
  const legacyExtra = 'if(t=o.i?.[t]||t,x)y();Object.assign(o.i ??= {},{"a":"b.js"});';
  await writeMapped(dist, 'old.11111111.js', ['src/a.js', 'src/b.js'], legacyExtra);
  await writeMapped(dist, 'new.22222222.js', ['src/b.js', 'src/a.js']);
  await writeMapped(dist, 'site.33333333.css', ['src/style.css'], 'body{color:#fff}');

  const result = await release(dist);
  assert.deepEqual(result.rewritten, ['old.11111111.js']);

  // 发布目录里不再有 .map、sourceMappingURL 引用和 sourcesContent 源码原文。
  const names = await readdir(dist);
  assert.deepEqual(names.filter((n) => n.endsWith('.map')), []);
  for (const name of names) {
    const code = await readFile(path.join(dist, name), 'utf8');
    assert.equal(code.includes('sourceMappingURL'), false, `${name} 不该再引用 map`);
    assert.equal(code.includes('sourcesContent'), false, `${name} 不该带源码原文`);
  }

  // 修过的站牌屏脚本按 ES2015 能解析，且不含现代语法。
  const legacyCode = await readFile(path.join(dist, 'old.11111111.js'), 'utf8');
  assert.equal(checkSyntax(legacyCode), null);
  assert.equal(legacyCode.includes('?.'), false);
  assert.equal(legacyCode.includes('??='), false);

  // 清单按映射登记了每个产物的 src 来源和当前内容哈希。
  const manifest = JSON.parse(await readFile(manifestPath(dist), 'utf8'));
  assert.deepEqual(manifest.files['old.11111111.js'].sources, ['src/a.js', 'src/b.js']);
  assert.deepEqual(manifest.files['new.22222222.js'].sources, ['src/a.js', 'src/b.js']);
  assert.equal(manifest.files['old.11111111.js'].sha256, sha256(legacyCode));
  assert.equal(manifest.files['site.33333333.css'].kind, 'css');
});

test('发布处理：dist 里没有 map 时直接报错，不能在缺映射的情况下发版', async (t) => {
  const dist = await tempDir(t);
  await writeFile(path.join(dist, 'index.html'), '<script nomodule src=/old.11111111.js></script>');
  await writeFile(path.join(dist, 'old.11111111.js'), 'var a=1;');
  await assert.rejects(() => release(dist), /没有 source map/);
});

// 按发布清单造一个 dist：脚本内容和清单哈希一致，清单里写好每个产物的 src 来源。
async function writeReleased(dist, manifestFiles, pages) {
  for (const [name, sources] of Object.entries(manifestFiles)) {
    await writeFile(path.join(dist, name), `/* ${name} */\nvar ${name.replace(/\W/g, '_')} = 1;\n`);
  }
  for (const [page, html] of Object.entries(pages)) {
    await writeFile(path.join(dist, page), html);
  }
  const files = {};
  for (const [name, sources] of Object.entries(manifestFiles)) {
    const code = await readFile(path.join(dist, name), 'utf8');
    files[name] = { kind: name.endsWith('.css') ? 'css' : 'js', sha256: sha256(code), sources };
  }
  await mkdir(path.dirname(manifestPath(dist)), { recursive: true });
  await writeFile(manifestPath(dist), JSON.stringify({ version: 1, dist: path.basename(dist), files, pages: {} }, null, 2));
}

const INDEX_HTML = '<script src=/old.11111111.js nomodule defer></script><script type=module src=/new.22222222.js></script>';

test('两套脚本对齐：按发布清单比较 src 文件，两套一致时没问题', async (t) => {
  const dist = await tempDir(t);
  await writeReleased(
    dist,
    {
      'old.11111111.js': ['src/a.js', 'src/b.js'],
      'new.22222222.js': ['src/b.js', 'src/a.js'],
    },
    { 'index.html': INDEX_HTML },
  );
  const report = await parity(dist);
  assert.equal(report.problem, undefined);
  assert.deepEqual(report.pages['index.html'].nomodule.sources, ['src/a.js', 'src/b.js']);
  assert.deepEqual(report.pages['index.html'].problems, []);
  assert.equal(report.problems, 0);
});

test('两套脚本对齐：src 文件对不上、清单缺映射、内容被改过都算问题', async (t) => {
  const dist = await tempDir(t);
  await writeReleased(
    dist,
    {
      'old.11111111.js': ['src/a.js'],
      'new.22222222.js': ['src/a.js', 'src/b.js'],
      'bare.33333333.js': ['src/a.js'],
    },
    { 'index.html': INDEX_HTML },
  );
  // 手工改一个上线脚本：哈希对不上清单。
  await writeFile(path.join(dist, 'old.11111111.js'), '/* hand edited */\nvar hacked = true;\n');
  const report = await parity(dist);
  const problems = report.pages['index.html'].problems;
  assert.ok(problems.some((p) => p.includes('old.11111111.js') && p.includes('不一样')), JSON.stringify(problems));
  assert.ok(problems.some((p) => p.includes('只在手机那套：src/b.js')), JSON.stringify(problems));

  // 清单里登记过、但没有任何页面引用的产物也算问题。
  assert.ok(report.orphans.includes('bare.33333333.js'));
  assert.ok(report.problems > 0);
});

test('两套脚本对齐：页面引用了清单之外的脚本、或发布清单缺失，都非零问题', async (t) => {
  const dist = await tempDir(t);
  await writeReleased(
    dist,
    { 'old.11111111.js': ['src/a.js'], 'new.22222222.js': ['src/a.js'] },
    { 'index.html': INDEX_HTML },
  );
  await writeFile(path.join(dist, 'rogue.44444444.js'), 'var rogue = 1;\n');
  await writeFile(path.join(dist, 'index.html'),
    '<script src=/rogue.44444444.js nomodule></script><script type=module src=/new.22222222.js></script>');
  const report = await parity(dist);
  assert.ok(report.pages['index.html'].problems.some((p) => p.includes('rogue.44444444.js') && p.includes('找不到映射')));

  await rm(manifestPath(dist));
  const noManifest = await parity(dist);
  assert.match(noManifest.problem, /找不到发布清单/);
  assert.equal(noManifest.problems, 0);
});
