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

### Windows

> 🎯 本节面向会安装 Windows 程序和 Edge 扩展、但不熟悉 Native Messaging 的读者。按顺序安装、验证即可；不需要手动创建注册表项。

| 知识基线 | 状态 | 对本节的影响 |
|:--|:--|:--|
| Windows 程序与 Edge 扩展 | 会安装 | 使用熟悉的 PowerShell 和扩展管理页步骤 |
| Native Messaging | 不熟悉 | 安装脚本自动注册本地启动器，不要求手动配置 |
| 目标 | 按步骤安装、验证和卸载 | 只介绍完成这些操作所需的命令 |

安装扩展本身无法提供本地 PDF 提取和本机 CLI 调用；这两项需要 Edge 能启动的本地消息主机。本节把该主机注册交给安装脚本处理。

| 已有操作 | 本节中的对应操作 |
|:--|:--|
| 安装 Windows 程序 | 确认 Python、Poppler 和所选 CLI 可从终端运行 |
| 安装 Edge 扩展 | 在 `edge://extensions` 加载解压后的 `extension` 目录 |
| 运行安装脚本 | 注册启动器，使扩展能连接本地消息主机 |

阅读路线：按「准备依赖 → 注册本地组件 → 加载扩展 → 验证 → 卸载」顺序完成；预计 5–10 分钟，首次安装依赖的时间另计。

> 🎯 **准备依赖**。对你来说，这一步确认已有工具能从 PowerShell 启动；Python 3、Poppler（`pdfinfo.exe`、`pdftotext.exe`）和你要用的 CLI 都需要在 `PATH` 中。

安装 Python 3 和 Poppler，并确保 `python`、`pdfinfo`、`pdftotext` 及所选 CLI 能在 PowerShell 中运行。

> 🎯 **注册本地组件**。这一步自动完成扩展与 Python 主机的连接设置。

从项目目录运行：

```powershell
python install.py --browser edge
```

使用 Google Chrome 时将 `edge` 换成 `chrome`。卸载时运行 `python install.py --browser edge --uninstall`；Chrome 同理。

> 🎯 **加载并验证扩展**。你已熟悉安装扩展；这里再确认侧栏可以连接本地组件。

在 `edge://extensions` 开启「开发人员模式」，点击「加载解压缩的扩展」，选择项目里的 **extension** 目录。打开阅读器页面的「阅读搭档」侧栏；若不再显示“未连接阅读搭档本地组件”，连接已建立。Chrome 管理页为 `chrome://extensions`。

Windows 安装脚本会在项目目录的 `.native_messaging` 下生成启动器和主机清单，并写入当前 Windows 用户的浏览器注册表。移动或删除项目目录后，先从原目录运行卸载命令，再在新目录安装。

### Linux

> 🎯 本节供 Linux 用户按已有安装方式部署；如果你在 Windows 上安装，请使用上面的步骤。

需要 Linux、Python 3、Poppler（`pdfinfo`、`pdftotext`），以及你要用的 CLI。从项目目录运行 `python3 install.py`。Google Chrome 用 `--browser chrome`，Edge 用 `--browser edge`。自定义浏览器数据目录用 `--profile-root`。

到 `chrome://extensions` 开启「开发者模式」，加载已解压的 **extension** 目录。在工具栏点击「阅读搭档」打开侧栏。Chrome／Chromium 155 起可由扩展恢复原生分屏。终端入口支持 Konsole、Alacritty、GNOME Terminal 或 xterm。无法打开终端时，扩展会保留可复制的指令。

外部工具生成的 Markdown 存在 `${XDG_STATE_HOME:-$HOME/.local/state}/reading-companion/contexts/`；Windows 存在 `%LOCALAPPDATA%\reading-companion\contexts\`。PDF 检索缓存放在同级的 `pdf-index/` 目录。Linux 卸载扩展后可运行 `python3 install.py --uninstall` 移除本地组件注册；Windows 卸载命令见上文。

PDF 阅读器使用 [Mozilla PDF.js 6.5.438](https://github.com/mozilla/pdf.js/releases/tag/v6.5.438)，许可证与组件一起保存在 `extension/vendor/pdfjs`。

Markdown 和公式渲染使用 [markdown-it](https://markdown-it.github.io/markdown-it/) 与 [KaTeX](https://katex.org/)，依赖版本和许可位于 `extension/vendor/markdown/LICENSES.txt`。
