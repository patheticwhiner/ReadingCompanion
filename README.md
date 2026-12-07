# 阅读搭档

在 Chromium 原生侧栏里围绕正在读的材料提问、追问、回到出处。我的书架保留本地 PDF、微信读书和 Notion 的搭配以及 PDF 续读进度。

## 升级到 0.5

打开 `chrome://extensions`，给「阅读搭档」点一次**重新加载**，然后从工具栏打开侧栏。已有搭配和对话会保留。

## 读书会话

侧栏默认只显示当前材料、对话和输入框。Enter 发送，Shift+Enter 换行。点输入框里的「+」或键入 `/` 打开阅读命令，方向键选择，Enter 执行。

- **阅读范围。** 点页码，或用 `/页码`，输入单页或连续范围，例如 `15–18`。PDF 阅读器的「问这一页」会把当前页带进输入框。网页材料可用 `/摘录` 粘贴原文，或用右键收集选区。
- **模型。** 点输入框上的模型名，或用 `/模型`，切换 Codex、Claude Code 或 agy。回答里的 PDF 引用可以回跳，「复制为笔记」会附上问题和来源。
- **书架。** 点右上角「书架」或用 `/书架`，按书名找书。`/加入书架` 可以收藏当前材料，即使还没关联 Notion。跟 Notion 分屏时，配对会自动记录。打开书架里的书，会恢复这本书的页码与对话，有配对的也会恢复分屏。
- **外观。** `/外观` 可选跟随系统、浅色或深色。设置会同时应用于侧栏和 PDF 阅读器。
- **其他工具。** `/工具` 下可打开扩展自带 PDF 阅读器、复制 ntn 命令、复制 AI 指令或打开终端。

问答按材料保存在当前 Chromium 配置中，保留最近 20 轮。点击发送会使用当前选中的 CLI 和它配置的模型服务。扫描页需先 OCR 或手动提供文字。如果 CLI 未登录，先在本机终端完成对应的登录。

## 首次安装

1. 需要 Linux、Python 3、Poppler（`pdfinfo`、`pdftotext`），以及你要用的 CLI。
2. 从项目目录运行 `python3 install.py`。Google Chrome 用 `--browser chrome`，Edge 用 `--browser edge`。自定义浏览器数据目录用 `--profile-root`。
3. 到 `chrome://extensions` 开启「开发者模式」，加载已解压的 **extension** 目录。在工具栏点击「阅读搭档」打开侧栏。Chrome／Chromium 155 起可由扩展恢复原生分屏。
4. 终端入口支持 Konsole、Alacritty、GNOME Terminal 或 xterm。无法打开终端时，扩展会保留可复制的指令。

外部工具生成的 Markdown 存在 `${XDG_STATE_HOME:-$HOME/.local/state}/reading-companion/contexts/`。卸载扩展后可运行 `python3 install.py --uninstall` 移除本地组件注册。

PDF 阅读器使用 [Mozilla PDF.js 6.5.438](https://github.com/mozilla/pdf.js/releases/tag/v6.5.438)，许可证与组件一起保存在 `extension/vendor/pdfjs`。
