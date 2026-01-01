# 公交电子站牌

街道公交站牌屏和手机扫码共用的静态页面，用 [Parcel](https://parceljs.org/) 打包：

- `src/index.html?stop=<站点>`：到站屏，本站每条线路最近一班车；有临时公告的站，首屏画完再按需加载公告栏（`src/pages/notice-panel.js`）；
- `src/line.html?id=<线路>`：线路时刻，途经站点和首站接下来三班；
- `src/night.html`：夜班线一览，末班跨过零点的线路。

## 两类浏览器

站牌屏是 2016 年装的安卓屏，浏览器停在 Chrome 49 内核；乘客手机扫码打开的是常见的新浏览器。
`package.json` 的 `browserslist` 写的是 `defaults` 加 `Chrome 49`，页面里的 `<script type="module">`
构建后会有两套脚本：新浏览器加载 `type="module"` 的那套，站牌屏加载 `nomodule` 的那套。

## 命令

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | 本地开发服务器（默认 http://localhost:1234），改了源码自动刷新 |
| `npm run build` | 生产构建，产物在 `dist/` |
| `npm run screen-check` | 站牌屏检查：站牌屏会加载的每个脚本按 ES2015 语法解析，见下文 |
| `npm run parity` | 两套脚本对齐检查，见下文 |
| `npm test` | 单元测试（`node --test`） |

`screen-check` 和 `parity` 默认读 `dist/`，都可以加 `--dist <目录>`；`parity` 加 `--json` 输出 JSON。

## 发布

`npm run build` 之后，把 `dist/` 整个目录同步到站点根目录，站牌屏和手机都从这里取页面。

## 站牌屏检查

Chrome 49 只认 ES2015 语法。`npm run screen-check` 对每个页面列出站牌屏会加载的脚本
（`nomodule` 首屏脚本和它们按需加载的脚本），逐个解析，有问题时退出码为 1。

## 两套脚本对齐检查

站牌屏和手机看到的功能要一样：同一个页面，两套脚本（各自的首屏脚本和按需加载的脚本）带进来的 `src` 源文件必须是同一批。
`npm run parity` 按 source map 里实际有代码映射过去的 `src/` 文件逐页比较，两套不一致或有脚本找不到映射时退出码为 1。
