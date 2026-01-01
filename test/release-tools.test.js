import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { SourceMapGenerator } from 'source-map';
import { localName, pageEntries, pageFiles } from '../scripts/lib/page-files.mjs';
import { parity, srcPath } from '../scripts/parity.mjs';
import { checkSyntax, screenCheck } from '../scripts/screen-check.mjs';

async function tempDir(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'bus-board-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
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

async function writeScript(dist, name, map) {
  await writeFile(path.join(dist, name), `x();y();z();w();\n//# sourceMappingURL=${name}.map`);
  await writeFile(path.join(dist, `${name}.map`), JSON.stringify(map));
}

test('两套脚本对齐：按映射比较 src 文件，摇树去掉的模块不算', async (t) => {
  const dist = await tempDir(t);
  await writeFile(path.join(dist, 'index.html'), '<script src=/old.11111111.js nomodule defer></script><script type=module src=/new.22222222.js></script>');
  const legacy = mapOf('old.11111111.js', ['src/a.js', 'node_modules/@swc/helpers/esm/_x.js', 'src/b.js']);
  // 被摇树去掉的模块：列在 sources 里，但没有任何映射段
  legacy.sources.push('src/unused.js');
  await writeScript(dist, 'old.11111111.js', legacy);
  await writeScript(dist, 'new.22222222.js', mapOf('new.22222222.js', ['src/b.js', 'src/a.js']));
  const report = await parity(dist);
  assert.deepEqual(report.pages['index.html'].nomodule.sources, ['src/a.js', 'src/b.js']);
  assert.deepEqual(report.pages['index.html'].problems, []);
  assert.equal(report.problems, 0);
});

test('两套脚本对齐：少了源文件或找不到映射都算问题', async (t) => {
  const dist = await tempDir(t);
  await writeFile(path.join(dist, 'index.html'), '<script src=/old.11111111.js nomodule></script><script type=module src=/new.22222222.js></script>');
  await writeFile(path.join(dist, 'line.html'), '<script src=/bare.33333333.js nomodule></script><script type=module src=/new.22222222.js></script>');
  await writeScript(dist, 'old.11111111.js', mapOf('old.11111111.js', ['src/a.js']));
  await writeScript(dist, 'new.22222222.js', mapOf('new.22222222.js', ['src/a.js', 'src/b.js']));
  await writeFile(path.join(dist, 'bare.33333333.js'), 'x()');
  const report = await parity(dist);
  assert.deepEqual(report.pages['index.html'].problems, ['只在手机那套：src/b.js']);
  assert.deepEqual(report.pages['line.html'].problems, ['站牌屏那套无映射：bare.33333333.js', '只在手机那套：src/a.js src/b.js']);
  assert.equal(report.problems, 3);
});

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
