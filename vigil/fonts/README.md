# 字体引用与本地整包方案

本项目保留了你之前提供的两套字体的引用：

- `titlefont.ttf` → `VigilTitle`，用于页面标题、节气名、诗笺、按钮中的装饰标题。
- `textfont.ttf` → `VigilText`，用于普通界面与正文。

项目 CSS：`src/styles/tokens.css` 中的 `@font-face`。若字体尚未复制，界面自动回退到系统中文字体，不影响功能。

## 在你自己的电脑上一键恢复

从你最初的 `vigil-rebuild.zip` 中还原两套字体：

```bash
python3 scripts/restore-fonts.py /path/to/vigil-rebuild.zip
```

如果希望再生成一个**包含这两套字体的完整 ZIP 包**，无需手动复制：

```bash
python3 scripts/pack-with-local-fonts.py /path/to/vigil-rebuild.zip
```

会在项目同级目录生成 `vigil-inkpress-with-local-fonts.zip`。所有字体只从你自己持有的原始包中读取，不进行互联网下载，也不会改写源文件。

本交付源码包中不直接包含字体二进制文件；使用字体之前请确认相应的许可条款。

## 可选的 WOFF2 分片

安装 Python 3 与 `fonttools`、`brotli`（`python -m pip install fonttools brotli`）后，`npm run build:css`、`npm run dev` 与部署构建会按需从本机原始字体生成 `fonts/subsets/`。此目录和原始字体均不提交 Git。构建不读取个人手记，仅从代码和页面提取界面用字，合并 GB 2312 一级汉字作为首批字形。其余字形按 Unicode 范围请求，每个分片生成后都核对字符映射。

原始字体或分片脚本变化时自动重建。若只增加了界面文案，运行 `npm run build:css -- --refresh-fonts` 可更新首批字形。可通过 `PYTHON` 指定 Python 可执行文件。构建后重启 Node 服务以加载新分片。

Node 服务将有效分片写进返回给浏览器的 CSS，文件名包含内容摘要，缓存一年。其他静态文件通过 ETag 重新验证。没有可用分片时和纯静态托管时仍使用原始 TTF，缺少字体会回退到系统字体。
