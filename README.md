# 阅读搭档

在 Chromium 原生侧栏里围绕正在读的材料提问、追问、回到出处。我的书架保留本地 PDF、微信读书和 Notion 的搭配以及 PDF 续读进度。

## 升级到 0.8.1

打开 `chrome://extensions`，给「阅读搭档」点一次**重新加载**，然后从工具栏打开侧栏。已有搭配和对话会保留。

在 PDF、微信读书正文、书架收录的阅读页、当前会话中最近收集摘录的页面，以及与这些阅读页分屏的 Notion 笔记中，点击图标会打开阅读侧栏。切到普通网页或新标签页时，侧栏会收起。在这些页面主动点击图标，会在当前侧栏显示书架；换标签页或访问新网址后，书架会收起。也可以右键图标选择「打开书架」，单独打开书架标签页。

## 读书会话

侧栏默认只显示当前材料、对话和输入框。Enter 发送，Shift+Enter 换行。点输入框里的「+」或键入 `/` 打开阅读命令，方向键选择，Enter 执行。

- **全书找出处。** PDF 问答默认从全书文本层检索与问题相关的页。点击「原文线索」可看候选页片段并跳转。当前页只作为额外上下文。要求总结某章或某节时，扩展优先从正文标题或 PDF 书签确定连续范围，显示实际读取的物理页码。章节范围无法确认时可改用指定页码。书签定位在本机装有 PyMuPDF 时可用，正文标题定位沿用 Poppler。需要读特定页时，点范围或用 `/页码` 切到「指定页码」，例如 `15–18`。网页材料可用 `/摘录` 粘贴原文，或用右键收集选区。
- **模型。** 点输入框上的模型名，或用 `/模型`，切换 Codex、Claude Code 或 agy。回答会排版 Markdown 和 LaTeX 公式。PDF 引用可以回跳，「复制为笔记」会附上问题和来源。
- **书架。** 点右上角「书架」或用 `/书架`，按书名找书。`/加入书架` 可以收藏当前材料，即使还没关联 Notion。跟 Notion 分屏时，配对会自动记录。打开书架里的书，会恢复这本书的页码与对话，有配对的也会恢复分屏。
- **外观。** `/外观` 可选跟随系统、浅色或深色。设置会同时应用于侧栏和 PDF 阅读器。
- **Notion 笔记。** 关联页面后，从回答下方的「追加到 Notion」可以核对页面、编辑草稿，再追加到页末。侧栏用本机 `ntn` 读回验证，结果不明时可点「重新核对」。`/notion` 可以读取关联笔记，勾选后仅随下一次成功问答发送给模型。需要在本机配置 `ntn` 并给连接授予目标页面的内容访问权限。
- **其他工具。** `/工具` 下可打开扩展自带 PDF 阅读器、复制 ntn 命令、复制 AI 指令或打开终端。

问答按材料保存在当前 Chromium 配置中，保留最近 20 轮。点击发送会使用当前选中的 CLI 和它配置的模型服务。全书检索使用书内关键词与短语，候选页是可核对的线索。首次询问时会在本机建立索引，扫描 PDF 需要先 OCR。如果 CLI 未登录，先在本机终端完成对应的登录。

## 首次安装

1. 需要 Linux、Python 3、Poppler（`pdfinfo`、`pdftotext`），以及你要用的 CLI。
2. 从项目目录运行 `python3 install.py`。Google Chrome 用 `--browser chrome`，Edge 用 `--browser edge`。自定义浏览器数据目录用 `--profile-root`。
3. 到 `chrome://extensions` 开启「开发者模式」，加载已解压的 **extension** 目录。在工具栏点击「阅读搭档」打开侧栏。Chrome／Chromium 155 起可由扩展恢复原生分屏。
4. 终端入口支持 Konsole、Alacritty、GNOME Terminal 或 xterm。无法打开终端时，扩展会保留可复制的指令。

外部工具生成的 Markdown 存在 `${XDG_STATE_HOME:-$HOME/.local/state}/reading-companion/contexts/`。PDF 检索缓存放在同级的 `pdf-index/` 目录。卸载扩展后可运行 `python3 install.py --uninstall` 移除本地组件注册。

PDF 阅读器使用 [Mozilla PDF.js 6.5.438](https://github.com/mozilla/pdf.js/releases/tag/v6.5.438)，许可证与组件一起保存在 `extension/vendor/pdfjs`。

Markdown 和公式渲染使用 [markdown-it](https://markdown-it.github.io/markdown-it/) 与 [KaTeX](https://katex.org/)，依赖版本和许可位于 `extension/vendor/markdown/LICENSES.txt`。
