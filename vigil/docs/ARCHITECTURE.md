# 架构说明 · 不眠手记 VIGIL Inkpress

> 本文描述**当前代码**（`package.json` 版本 1.8.0）。它合并并取代了按版本命名的旧文档：原 `ARCHITECTURE.md`、`STRUCTURE-1.5.6.md`、`DESIGN-SYSTEM.md`、`IMPLEMENTATION.md`、`ENCRYPTED-BACKUP.md`、`REFERENCE-UI.md`、`SOURCE-ALIGNMENT.md`。产品范围与实现状态见 `PRODUCT.md`，测试方式见 `QA.md`，服务器部署见 `DEPLOY.md`。

## 1. 总体形态

- 多文件原生 ES Modules 单页应用：`index.html` + `src/main.js`，**没有打包器、没有 npm 运行依赖**；只需 Node.js 18+。
- 第三方库全部在 `vendor/` 本地提供：CodeMirror 5（核心、Markdown mode、列表延续）与 KaTeX 0.16.x ESM（`vendor/katex/katex.mjs`，MathML 输出，不加载字体二进制）。许可见 `vendor/NOTICE.md`。
- 样式只有一个运行时请求：`assets/vigil.css`，由 `scripts/build-css.mjs` 从 `src/styles/` 的功能模块生成（见第 5 节）。
- `scripts/dev-server.mjs` 是自带的静态服务器兼 GitHub 同源中继，只监听 `127.0.0.1`。`npm run dev` / `npm start` 先构建 CSS 再启动它，默认 `http://127.0.0.1:5173/`。
- 根目录 `sw.js` 与 `src/app/offline.js` 提供离线壳：在 HTTPS / localhost 安全上下文注册，安装时预缓存源码模块、样式、内置视觉资源、CodeMirror 与 KaTeX；同源静态 GET 采用网络优先并回退缓存，`api/` 中继与所有非 GET 请求不拦截、不缓存。
- 所有资源、脚本与 `api/...` 中继地址都写成**相对路径**，因此可以部署在子路径（如 `/vigil/`）下。

```text
index.html                 外壳：侧栏导航、顶栏操作、主区域、SVG 滤镜定义
sw.js                      离线壳：预缓存应用静态资源，网络优先、断网回退缓存
└── src/main.js            启动装配、本地 actions 与视图挂载
    ├── app/                共享状态、路由、按需资源、快捷键、页面生命周期、离线壳注册
    ├── controllers/        草稿、外观、设置、手记列表（含检索线程）、编辑器交互
    ├── core/              纯函数：条目、日期、日历、节气、Markdown、公式、安全 HTML、诊断
    ├── data/              首次运行的示例手记
    ├── storage/           localStorage 仓库、草稿、快照、JSON 与加密导入导出、占用统计
    ├── editor/            CodeMirror 单窗三态编辑器与实时排版
    ├── github/            GitHub REST 客户端、连接步骤、浏览器链路诊断、远端文库模型
    ├── security/          git-crypt 二进制格式（浏览器 Web Crypto 实现）
    ├── insights/          线索与行动：任务、双向引用、回顾指标
    ├── appearance/        外观偏好与自定义背景图片（IndexedDB）
    ├── glass/             液态玻璃光学层
    ├── effects/           点阵帷幕 Canvas 特效
    ├── ui/                通用 UI 组件与 views/ 页面渲染
    └── styles/            CSS 功能模块（构建为 assets/vigil.css）
```

`main.js` 装配应用并挂载各视图。`app/` 分管共享状态、路由、资源、快捷键和生命周期，`controllers/` 分管草稿、外观、设置、手记列表与编辑器交互。本地 `actions` 与 GitHub、数据两个控制器的 `actions` 合并后由 `ui/action-dispatcher.js` 统一分发；控制器只经显式 `context` 回调协作，不反向导入 `main.js`。

性能约定（v1.7.6 起，v1.8.0 扩展）：
- `applyAppearance()` 在外观签名（含主题、所有偏好键、自定义图片 URL）未变化时短路返回，不重复写入 CSS 变量。
- 草稿改动追踪改用 `state.draftDirty` 布尔标志，只在 `saveDraftLocal()` 写入时做一次完整序列化。
- 手记列表筛选条件变化时直接调用 `refreshList()`，不触发整页 `render()`。
- 字体栈常量（`FONT_STACKS`）与设置单位映射（`SETTING_UNITS`）提升为模块级常量，不在每次外观应用时重建。
- CodeMirror 由 `app/resources.js` 在进入编辑器前按需加载，指针移到或聚焦「写下今天 / 编辑 / 继续草稿」时预加载；KaTeX 由 `core/math.js` 的 `loadMath()` 在首次渲染公式或运行诊断时加载。加载失败时编辑器给出提示，公式保留原文。
- 手记派生数据（`entryWords`、`entrySummary`、检索用小写文本）缓存在 `core/entries.js` 的 `WeakMap` 中，正文变化即失效；导入同 id、同时间戳但正文不同的条目也会失效。
- 500 篇以上的关键词与待办筛选在 `controllers/entries-worker.js` 模块线程中执行，线程不可用或出错时回退到主线程。

## 2. 源码模块

### core/

| 文件 | 职责 |
| --- | --- |
| `entries.js` | 排序、全文检索、组合筛选（标签、收藏、日期、心情、近七天、未完成任务；任务识别忽略代码围栏）、统计、由草稿构建条目 |
| `format.js` | 日期工具、`escapeHtml`、UUID、字数、摘要与编年四时月令标题（`editorialMonthLabel`） |
| `calendar.js` | 月历网格、月份归档、往年今日 |
| `almanac.js` | 二十四节气（太阳视黄经近似，UTC+8）、三候、农历标签、近似月相、节气盘模型 |
| `markdown.js` | 阅读渲染：H1–H6、列表/任务、表格、代码、引用、Obsidian Callout（`[!type]`、`+`/`-` 折叠、可嵌套）、`[[wiki 链接]]`、公式 |
| `math.js` | 公式分隔符扫描与受限 KaTeX 渲染（MathML） |
| `safe-html.js` | 白名单 HTML：仅 `span`/`div`/`u`/`s`/`small`/`mark` 与有限的字体、字号、字距、文字色、对齐声明；事件属性、脚本、外部样式一律丢弃 |
| `diagnostics.js` | `APP_VERSION`（与 `package.json` 一致，测试会校验）与「关于」页的本地环境诊断，只输出布尔状态与计数 |

### storage/

| 文件 | 职责 |
| --- | --- |
| `schema.js` | Schema v1：`normalizeEntry`、`validateDataset`、`makeDataset`；单次最多 10000 篇、导入 8 MB |
| `repository.js` | `LocalEntryRepository`：所有正式手记读写的唯一入口；数据损坏时进入只读，**绝不以空数组覆盖** |
| `drafts.js` | `DraftRepository`：最多 40 份草稿，与正式手记隔离 |
| `backups.js` | `BackupRepository`：最多 5 份完整快照；与最新快照内容完全相同时复用、不占新槽。优先使用 IndexedDB `vigil-backups-v1`（store `backups`，每条快照一条记录，读写与淘汰在单个事务内完成）；旧 `vigil-mvp-backups-v1` 校验后一次性迁入并移除旧键，损坏或写入失败保留原键；IndexedDB 不可用时回退旧 localStorage 读写 |
| `transfer.js` | JSON 导出、导入解析 |
| `encrypted-transfer.js` | 口令加密 JSON 备份（第 4 节） |
| `footprint.js` | 只读估算以 `vigil-` 开头的 localStorage 键值长度（UTF-16），并可合并 IndexedDB 备份记录的大小；不读取正文内容 |

### editor/

- `unified-editor.js`：一个 CodeMirror 实例承载「实时 / 阅读 / 源码」三态；切换模式不替换文本、不丢撤销历史。实时模式用装饰 mark 隐藏非活动行的语法标记、渲染公式小部件、可勾选任务；包含查找替换（Ctrl/⌘+F、Ctrl/⌘+H）。连续空行折叠、块小部件（代码/表格/引用/公式）游标进入时恢复源码并显示实时预览。`decorateNow` 用提前退出的 for 循环代替 `Array.from` 临时数组做选区命中测试；`findNext` 在内容不变时复用小写缓存，避免每次查找对全文重复 `toLocaleLowerCase`。
- `live-markdown.js`：行内分段、标题、列表、表格、公式块、围栏、引用块的识别。
- `formatting.js`：工具栏与格式下拉菜单的纯函数。块级格式按样式判断统一应用或取消；行内格式依据源码范围识别选区内外的标记，并返回替换范围与新选区；代码块与公式块可解除选中包装，表格与分隔线保持插入语义。

### github/ 与 security/

- `api.js`：`GithubClient` 封装 Contents REST API（仓库元数据、目录、文件 GET，`PUT` 写入时携带原 blob SHA 做乐观锁）。路由策略：页面带 `<meta name="vigil-relay">`（由自带 Node 服务注入）时走同源 `api/github/...` 中继；匿名公开仓库读取可依次尝试主中继、备用中继 `api/vigil-bridge/...`、浏览器直连。**带令牌的请求与所有 `PUT` 绝不切换通道或重试**。同源中继请求 `credentials:'same-origin'`，直连 GitHub 为 `omit`。浏览器直连不发送 `X-GitHub-Api-Version`；中继向上游发送 `2022-11-28`。
- `connection.js`：连接分「仓库信息 → 根目录与 Markdown 文件 → 加密属性规则」三步，各步单独报错；`.gitattributes` 读取失败只降级为只读警告，提交前仍强制重新校验。
- `browser-diagnostics.js`：「浏览器链路检查」，探测诊断接口、两条同源路径与匿名直连，不发送凭据。
- `notebook.js`：远端文库模型。GitHub 手记是与本地并列的独立文库，**不合并进本地 JSON**；远端草稿键为 `github:<128 位哈希>`，由 owner/repo/branch/path 派生，键中不含路径或令牌。
- `security/git-crypt.js`：git-crypt 0.4–0.8 导出的 v2 对称密钥（key version 0）与 `\0GITCRYPT\0` 文件格式的独立实现：AES-256-CTR + HMAC-SHA1 合成 nonce，解密后先校验 HMAC 再返回文本。密钥只以不可导出的 `CryptoKey` 存在页面内存。`.gitattributes` 规则匹配支持常见通配与命名 key；受保护路径无密钥时拒绝明文提交，规则不匹配时拒绝加密提交。

### 其他模块

- `insights/insights.js`：从 `- [ ]` 收集任务（识别 `📅`、`due:`、`截止:`、`期限:` 后的 `YYYY-MM-DD`）、勾选时校验原文行未变再回写并先建快照；`[[标题]]` 双向引用与未解析链接；近七日、连续记录、标签等回顾指标与每日回顾提问。全部本地计算。
- `appearance/settings.js`：外观默认值、白名单规范化（旧背景值 `plum`/`bamboo`/`waves` 自动映射）、主题色派生侧栏色板；`appearance/background.js`：自定义图片以 Blob 存入 IndexedDB，并做 Canvas 压缩。
- `app/offline.js` 与 `sw.js`：安全上下文注册 Service Worker；安装时预缓存全部 `src/` 模块、`assets/` 视觉资源与运行必需的 vendor 文件，激活时清理旧缓存并接管页面；联网时网络优先刷新缓存（超时 3.5 s 回退），断网时返回缓存，导航失败回退 `index.html`；`api/` 中继、`sw.js` 自身与非 GET 请求直接放行。
- `glass/liquid-glass.js`：悬浮控件的光学层。支持时挂 SVG `feDisplacementMap`（`#vigil-glass-bend`），同时绘制与当前壁纸对齐、仅边缘位移的 Canvas 作为稳定背衬；文字与焦点环不受影响。
- `effects/spectral-drape.js`：原创 Canvas 2D 点阵帷幕，默认关闭；缓存光点贴图、预计算网格、最多约 160 万像素 / DPR≤1、≤30fps 按需唤醒；相同参数不重启、后台暂停、关闭动效或减少动效时只画静态帧。
- `ui/action-dispatcher.js`：按 `dataset.action` 查合并注册表并等待 handler，原样传递 button；未知动作与非函数项静默忽略。
- `ui/github-controller.js`：GitHub 连接、目录与文件、代理诊断、提交、git-crypt 文件和密钥操作；公开统一编辑器提交、旧 GitHub 视图保存、代理状态及文件处理入口。
- `ui/data-controller.js`：正式手记写入与快照、收藏/删除、导入导出、示例清理、备份和草稿运维、任务回写；持有导入模式标记，不向存储写口令。
- `ui/`：`command-palette.js`（Ctrl/⌘+K 本地检索与跳转）、`passphrase.js`（临时口令弹窗，关闭即清空）、`feedback.js`（toast 与确认框）、`motion.js`（WAAPI 进场动画与专注切换的书写台位置、宽高过渡；不缩放文字，服从动效偏好）、`themed-select.js`（自绘浮层下拉，原生 `<select>` 仍是状态源与无障碍基础）、`tab-indicator.js`（所有 `.vigil-tabs` 共用的滑动下划线，重渲染后用 WAAPI 从旧位置动画到新位置）、`almanac-controller.js`（节气盘拖拽/滚轮/键盘，空闲 3 秒回到今天）、`icons.js`。
- `ui/views/`：`home`、`entries`（本地手记 / GitHub 仓库两个同级页签）、`entry-cards`、`editor`、`reader`、`chronicle`（日历与风物合页，内嵌 `calendar` 与 `almanac`）、`insights`、`github`、`settings`（外观 / 排版 / 数据 / 关于四个页签，`SETTINGS_TABS` 共用于视图、路由与键盘导航）、`data`、`about`、`page-heading`（每页唯一主标题组件）。`index.js` 导出视图表，旧视图名仍可作为别名渲染。

## 3. 数据与存储

### 存储键

| 位置 | 键 | 内容 |
| --- | --- | --- |
| localStorage | `vigil-mvp-data-v1` | 正式手记，`{schemaVersion:1, entries:[…]}` |
| localStorage | `vigil-mvp-drafts-v1` | 草稿（≤40；本地键或 `github:<128 位哈希>`），输入 650 ms 防抖保存；达到上限后拒绝新增，不自动删除旧草稿 |
| IndexedDB | `vigil-backups-v1`（store `backups`） | 最多 5 份快照记录 `{id,createdAt,reason,label,entries,seq}`；`seq` 仅用于稳定排序 |
| localStorage（旧键） | `vigil-mvp-backups-v1` | 旧备份格式 `{schemaVersion:1, backups:[{id,createdAt,reason,label,entries}]}`：启动时校验后迁入 IndexedDB 并移除；损坏或迁移失败保留原键，IndexedDB 不可用时继续读写 |
| localStorage | `vigil-github-repository-v1` | 仓库 owner、repo、分支、目录，**不含令牌** |
| localStorage | `vigil-appearance-v142` | 外观偏好（主题、主题色、背景、透明度、字体、排版、侧栏、动效、点阵帷幕等） |
| localStorage | `vigil-editor-mode-v142` | 编辑器上次使用的模式 |
| localStorage | `vigil-sidebar-collapsed-v1` / `vigil-mobile-nav-open-v1` | 桌面侧栏折叠 / 手机导航展开 |
| localStorage（只读） | `vigil-mvp-prototype-v1` | 早期原型的数据键：当前键不存在时复制一次，**从不删除** |
| localStorage（只读） | `vigil-theme-v1` | 旧主题键：仅在没有外观偏好时读取一次夜间设置，之后主题保存在外观偏好中 |
| IndexedDB | `vigil-appearance-image-v142`（store `images`） | 自定义背景 / 首页静物图片 Blob |
| 仅内存 | — | GitHub PAT、git-crypt 密钥、备份口令、服务器端代理设置 |

### 条目 Schema v1

`id`、`title`（≤200）、`content`（Markdown 源文，不存 HTML）、`date`（归属日期）、`createdAt`、`updatedAt`，可选 `tags`（≤8 个，每个 ≤24 字）、`mood`（平静 / 喜悦 / 疲惫 / 思考 / 灵感）、`favorite`、`demo`，以及原样保留的 `legacy` 对象。旧数据缺失字段在读取时补齐。

### 数据安全规则

- 读取到无法解析或结构异常的数据时报错并阻止写入，不静默清空。
- 删除、恢复快照、导入、任务回写之前先建快照；当前手记非空而快照失败时，取消覆盖。
- 导入只支持「确认后替换」，失败时现有数据不变。
- 备份与导出只包含正式手记，不含草稿、背景图片、GitHub 内容或令牌。
- 本项目的 Schema v1 **不是**原项目 v2.8.2 的存储格式。原 v2.8.2 的数据迁移与格式探测均为非目标；仅保留早期网页原型键的一次性复制，不做其他静默迁移。

## 4. 口令加密备份协议

新设计的独立格式，**明确不兼容原项目 v2.8.2 的加密文件**，不要尝试自动识别或转换。实现：`src/storage/encrypted-transfer.js`；测试：`tests/encrypted-transfer.test.js`。

- 需要安全上下文（HTTPS 或 localhost）的 Web Crypto；否则直接报错。
- 明文：`exportJson(entries)`，即 Schema v1 JSON，上限 8 MB。
- 密钥：PBKDF2-HMAC-SHA256，**600000** 次迭代，每次随机 **16 字节盐**，派生 AES-256 密钥。
- 加密：AES-256-GCM，每次随机 **12 字节 IV**，**128 位**认证标签。
- AAD 常量：`VIGIL/ENCRYPTED-JSON/V1/AES-256-GCM/PBKDF2-SHA256/600000`，防止文件头参数被替换。
- 新口令至少 10 个字符（按 Unicode 字符计）；口令只在弹窗与本次操作的临时变量中，不写入存储。忘记口令无法找回。
- 文件名 `vigil-private-YYYY-MM-DD.vigil.json`，结构：

```json
{
  "format": "vigil-encrypted-json",
  "version": 1,
  "kdf": "PBKDF2-SHA256",
  "iterations": 600000,
  "cipher": "AES-256-GCM",
  "salt": "<Base64，16 字节>",
  "iv": "<Base64，12 字节>",
  "ciphertext": "<Base64，密文 + 认证标签>"
}
```

导入流程：文件 ≤12 MB → JSON 解析 → 严格核对 `format`/`version`/`kdf`/`iterations`/`cipher` → 校验 Base64 与盐/IV 长度、密文长度 → 输入口令并 GCM 认证解密（口令错误或篡改统一报错，当前手记不变）→ 以 Schema v1 校验明文 → 确认覆盖 → 建导入前快照 → 写入。「导入手记」也会自动识别此格式并要求口令。

威胁模型：只保护静态备份文件；正式手记与草稿在浏览器中仍为明文。页面来源被篡改、设备被控制或口令过弱时无法保护。口令加密 JSON 与 git-crypt 是两套不同协议，不可互换。

## 5. 样式体系

### 模块与构建

`src/styles/` 已按功能命名模块，不再使用按版本命名的补丁层（`vigil-153.css` 等）。`scripts/style-order.json` 是唯一的层叠顺序清单：

```text
tokens → base → controls → dialogs → glass → pages → home → entries
→ vendor/codemirror/codemirror.css → editor → reader → insights → github
→ tabs → surfaces → shell → settings → chronicle → motion → floating → focus
```

- `scripts/build-css.mjs`（纯 Node，无依赖、不做基于正则的压缩）按清单顺序合并为 `assets/vigil.css`，每段前加 `/* ---- 源路径 ---- */` 注释。只接受 `src/styles/` 与 `vendor/codemirror/` 下的 `.css`。
- 源模块中的资源地址一律写**项目根相对路径**（`/assets/x.webp`、`/fonts/x.ttf`）；构建时改写为相对 bundle 的路径（`x.webp`、`../fonts/x.ttf`），以支持子路径部署。引用不存在的文件会**直接失败**（用户自备字体除外，缺失时只提示并回退系统字体）；相对路径的 `url()` 被拒绝。
- 少数规则放在比其功能更靠后的模块里，因为它必须在被它细化的那条规则之后层叠；这类规则前有注释 `/* (原功能) kept in this module: it must cascade after the rule it refines above. */`。
- 层叠顺序由 `tokens.css` 声明：`@layer vendor, base, tuned, overrides, states`，**任何模块都不使用 `!important`**。`vendor` 是构建器包起来的 CodeMirror 样式，`base` 是常规规则，`tuned` 是过去靠 `!important` 压过其他模块的规则，`overrides` 是组件的最终规则（如毛玻璃表面、焦点策略），`states` 是动效状态。靠后的层胜过靠前的层，与选择器优先级无关。
- 新规则按用途入层：常规规则写进 `base`，需要压过其他模块时写进 `overrides`，并注明原因。写之前先查是否已有同选择器、同样式的更高层规则。
- 统一样式接口在 `tokens.css` 定义：面板用 `--panel-bg / --panel-edge / --panel-shadow / --panel-radius / --panel-gap`，正文用 `--prose-size / --prose-leading / --prose-measure / --prose-spacing`，页面动效用 `--motion-page`。功能模块只引用这些变量，不直接引用 `--glass-panel-*`。
- 修改 CSS 后执行 `npm run build:css`（或重启 `npm run dev`）。不要手改 `assets/vigil.css`。

### 设置组织

`ui/views/settings.js` 提供统一的开关、滑杆与下拉行函数，背景和首页静物共用图片选择样式。外观按颜色、背景、纸面与玻璃、首页静物、光影动效分组；排版只保留字体与版心。设置模块 `styles/settings.css` 维护最终规则，标题、标签和表面材质分别复用 pages / tabs / surfaces，不再维护旧标签卡片或反复覆盖同一控件。数据与关于保持独立页签；存储键和偏好值不变。

`.settings-layer` 独立于页面路由，打开期间通过 `inert` 暂停底下的工作台与快捷导航，关闭时还原焦点。遮罩用半透明暗色和模糊处理背景。`.settings-window` 高度由 CSS 按视口限制，`.settings-heading` 与页脚固定，`.settings-hub-panel` 独立滚动。切换设置标签只更新浮层内容，保留当前页面和 CodeMirror 实例。导入导出使用 `.data-action-card`，卡片独立定义内边距、边框和颜色，按钮靠底对齐。

### 视觉语言

编辑器工具栏的玻璃绘制在 `::before` 底层，工具栏本身不设 `backdrop-filter`，避免成为菜单的背景采样边界。菜单独立使用 `--glass-panel-blur` 与半透明的 `--glass-menu-bg`（日间 72%、夜间 78%），减少透明度或缺少背景模糊支持时回退为实色；对话框仍使用较厚的 `--glass-dialog-bg`。

全局 3D 浮动只由 `ui/floating.js` 与 `styles/floating.css` 管理：一处指针监听把角度写入根变量，独立的 `rotate` / `translate` 与原有 `transform` 动画组合。控制器只标记最外层面板，排除侧栏与顶栏，缓存既有过渡并保留它们；新增页面与弹层统一发现，正文的 CodeMirror 装饰变化不触发全站扫描。偏好 `floating` 默认开启、`floatingIntensity` 为 0–100%（默认 50%，对应原幅度），共同存入既有外观键；在外观页与 Spectral Drape 相邻，可热切换与调节幅度，关闭时禁用幅度控件；关闭动效、减少动效、触屏与页面隐藏时移除浮动。没有逐面板监听或常驻帧循环。

浮动几何由 `floatingGeometry()` 约束：场景透视距离至少为最长边的两倍且不小于 1800px，面板倾角乘以 `min(1,1200/最长边)`，防止超长稿纸接近透视消失面或把宽度放大数倍。共用一个 ResizeObserver 读取未变换的 `offsetWidth/offsetHeight`；只在面板加入和尺寸变化时更新，指针移动不测量布局，停用时清除尺寸变量并断开观察。

延续「铅字旧梦」的复古文房：墨色 / 主题色侧栏、朱砂「眠」印记（`assets/vigil-mark.svg`，favicon 为 `vigil-favicon.svg`）、宣纸与山水、打字机静物（`assets/typewriter-still-life.webp`，纯装饰、不拦截指针）。不另建第二套视觉系统。

- **器透纸温分工**：清透毛玻璃（含镜面内高光）用于导航、顶栏操作控件、搜索、弹层，以及卡片、筛选栏、首页统计、日历/节气面板、线索卡、GitHub 面板、设置面板、编辑工具栏、大纲、翻页/回响卡、空状态面板与对话框；**长文阅读稿纸、写作稿纸与节令短笺采用温润哑光棉纸与自然柔影**（`--paper-matte-bg`、`--paper-sheet-edge`、`--paper-sheet-shadow`；稿纸底衬画在 `::before` 底层以保护固定定位后代）。浏览器不支持 `backdrop-filter` 或系统开启「减少透明度」时回退为实色。
- **散文书页、编年版式与精微字法**：阅读稿纸的天头（`.reading-header` 含左侧朱砂短镇线书眉）、正文与页脚共享同一 `--reading-measure` 版心轴线，普通引用块采用无底色左竖线文学书摘排法；「全部手记」本地列表按年月输出四时月令分卷眉，首篇手记跨两列展示卷首导读，所有卡片摘要统一使用 `--font-body` 正文字体；节气面板、三候签与编辑器右缘书耳采用局部 `writing-mode: vertical-rl` 竖排点缀；正文启用 `text-autospace: normal`、`hanging-punctuation` 与 `line-break: strict`。
- **动效与转场**：`--vigil-ease`、`--vigil-spring: cubic-bezier(.2,1.22,.31,1)`；`ui/motion.js` 提供纸片入场、编辑器专注帧过渡与卡片↔稿纸同步 FLIP 展卷过渡（`captureMotionRect` + `animatePaperUnfold`，不阻塞同步 `render()`）；编辑器连续敲字时触发 `.is-typing` 柔和退隐周边栏位；弹层具备约 150 ms 轻柔退场；始终服从 `prefers-reduced-motion` 与动效开关。
- **主题色与圆角标尺**：`--appearance-accent` 是唯一色源，运行时由 `controllers/appearance.js` 同步写入 `--accent`、`--accent-soft`、`--green`、`--green-soft`、侧栏 `--sidebar-glass-*` 与 `--glass-material`；节气选中项、线索回顾卡与命令面板高亮均由其混色派生。圆角统一收敛为 `--radius-sm`（10px）、`--radius-md`（14px）、`--radius-lg`（20px）、`--radius-pill`（999px）四级。六种预设：朱砂 `#a83f2a`（默认）、松绿、黛蓝、铜金、梅紫、墨青，也可自选色；侧栏可固定为经典墨色。夜间侧栏为中性石墨（`#26272c → #191a1f`），节气盘同步切换为夜间墨玉色阶。
- **夜间**：`:root[data-theme=night]` 整套覆盖（背景 `#191b20`、纸面 `#30333a`、墨字 `#f2f1ed`），卡片背景与文字成对设置，不使用霓虹色。
- **标签页**：「全部手记」「日历与风物」「设置」统一为一种样式：无背景高亮，选中项是 4 px 圆角主题色下划线（`--vigil-tab-bar`），由 `tab-indicator.js` 滑动。
- **标题**：每页一个 `h1.page-title`，`--page-title-size` 桌面 `clamp(36px,3.35vw,52px)`、≤900px `clamp(34px,5.3vw,43px)`、≤640px `clamp(31px,8.2vw,38px)`，行高 1.14，字重 600。顶栏不重复页面名。
- **字体**：`--font-display`（`VigilTitle` = `fonts/titlefont.ttf`，回退宋体）、`--font-body`（`VigilText` = `fonts/textfont.ttf`，回退苹方/雅黑）、`--font-typed`（等宽）。字体文件由用户自备，不随源码分发（见 `fonts/README.md`、`scripts/restore-fonts.py`）。
- **字体分片**：`npm run build:css` 在本机有原始字体时，用 `scripts/subset-fonts.py` 生成 `fonts/subsets/`（不提交 Git）。Node 服务把有效分片的 `@font-face` 写进返回的 CSS，文件名带内容摘要并缓存一年；没有分片或纯静态托管时仍用原始 TTF。
- **动效**：`--vigil-ease`、`--vigil-spring: cubic-bezier(.2,1.22,.31,1)`；设置中可选轻盈回弹 / 更克制 / 关闭；始终服从 `prefers-reduced-motion`。
- **布局**：侧栏 `--sidebar-width: clamp(226px,15.9vw,270px)`，折叠 `--sidebar-closed: 79px`；≤900px 侧栏收为顶部并可折叠，底部有快捷导航；工作区最大宽度 `--workspace-max-width`（用户可调）。编辑器大纲收起时为稿纸右缘的小标签，展开后与稿纸等高；桌面端占第二列并让稿纸收窄，≤900px 浮在稿纸右侧。专注模式隐藏侧栏与顶栏，沿用工作区宽度、解除稿纸额外上限；左右留白 `clamp(8px,1.5vw,24px)`，上下各 10px（底部至少为设备安全区）。`fitEditorFrame()` 按实际位置与底部内边距计算高度，标题与工具栏固定，只有正文滚动。验证宽度 320 / 390 / 768–810 / 1024 / 1440 / 1672 px，不允许横向溢出。

### 主要 token（以 `assets/vigil.css` 为准）

| token | 日间 | 夜间 | 用途 |
| --- | --- | --- | --- |
| `--bg` | `#f2f3ef` | `#191b20` | 页面底色 |
| `--surface` / `--paper-light` | `#fffefa` | `#30333a` / `#343840` | 卡片与稿纸 |
| `--paper` | `#f7ead5` | `#30333a` | 暖纸色 |
| `--ink` / `--ink-2` / `--muted` | `#263333` / `#52615d` / `#81908a` | `#f2f1ed` / `#d3d7d4` / `#afb8b5` | 文字层级 |
| `--stroke` / `--stroke-2` | `#e5e7dc` / `#d7dbd1` | `#4b505a` / `#626873` | 分隔线、边框 |
| `--side` | `#243d3b` | `#22262c` | 侧栏基色（实际由主题色派生覆盖） |
| `--accent` / `--appearance-accent` | `#a83f2a` | 主题色向浅色混合 | 朱砂 / 主题色 |
| `--green` | `#29483d` | `#6d8876` | 主操作（运行时被主题色覆盖） |
| `--glass-panel-bg` / `--glass-panel-blur` | `--surface` 按 `--paper-opacity` 混透明，`blur(22px) saturate(1.45)` | 独立的边缘与阴影 | 毛玻璃面板 |
| `--paper-opacity` / `--wallpaper-alpha` | 91% / .24 | — | 用户可调的纸面透光与壁纸强度 |
| `--color-focus` / `--focus-ring` | 主题色 | `#c28e80` | 焦点环 |

### 背景资源

四个内置预设各用不同文件：晴岚、薄雾、素岸、月汐（WebP，原分辨率），另有「我的背景」（IndexedDB）与纯色。玻璃场景图 `--glass-scene-url` 日间 `wallpaper-mist-3200.webp`、夜间 `wallpaper-moon-3200.webp`，与当前壁纸一一对应采样。

## 6. 服务端脚本

| 脚本 | 作用 |
| --- | --- |
| `build-css.mjs` / `style-order.json` | CSS 打包（第 5 节） |
| `dev-server.mjs` | 静态服务 + 注入 `vigil-relay` 标记；`.mjs`/`.md`/`.webp` 等 MIME 正确 |
| `github-proxy.mjs` | 严格的同源 GitHub 中继：只放行应用需要的 REST 路由，固定上游主机，不记录 Authorization 与正文；`/api/github/health`（仅本地存活）、`/api/github/diagnose`（真实上游）、`/api/github/proxy`（代理设置，仅回环地址、仅进程内存）；备用路径 `/api/vigil-bridge/` 只允许无令牌 GET |
| `github-transport.mjs` | 上游传输：`HTTPS_PROXY`/`HTTP_PROXY`/`ALL_PROXY`/`NO_PROXY`，HTTP CONNECT 与 SOCKS5（远端 DNS），始终校验证书 |
| `diagnose-github.mjs` | `npm run diagnose:github`：六阶段只读诊断，不读取或打印任何 PAT |
| `deploy.mjs`（+ 根目录 `deploy.cmd`） | 一键部署与健康检查，见 `DEPLOY.md` |
| `qa-browser.py` | 离线 Chromium 回归，见 `QA.md` |
| `restore-fonts.py` / `pack-with-local-fonts.py` | 恢复 / 打包用户自备字体 |
| `font-assets.mjs` / `subset-fonts.py` | 生成并校验 WOFF2 字体分片，供构建与 Node 服务使用 |

服务器部署时设置 `VIGIL_PROXY_LOCK=1`：代理设置对所有访客共享且指向服务器本机，因此锁定为直连，页面无法修改。

## 7. 安全边界汇总

- GitHub PAT（Fine-grained，Contents 读写）只在页面内存；匿名连接只读。远端写入必须带 SHA，409 冲突时保留本机草稿，不自动覆盖、不重试 PUT。
- 不提供 OAuth、自动双向同步或远端文件重命名。
- Markdown 不执行 HTML；只渲染白名单标签与样式声明。用户文本在命令面板等处只经 `textContent` 写入。
- 加密备份、git-crypt、剪贴板依赖安全上下文，部署必须使用 HTTPS 或 localhost。
