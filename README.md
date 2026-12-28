# MText

Windows x64 桌面 Markdown 编辑器。双击 `release/MText-Rust/MText.exe` 启动。新版使用 Rust、Tauri 2 和 Tiptap，移动时只需复制这一个 EXE。目标电脑需有 Microsoft Edge WebView2 运行时。应用可以离线编辑和导出，无需安装 Microsoft Word。

## 写作和保存

- 从资源管理器拖一个或多个文件到 MText 窗口，松开即可打开。多个文件按顺序加入侧栏，最后一个有效文件成为当前文档。拖入已有未保存修改的文件时会先询问是否重新加载。

- 按 Ctrl+N 新建，Ctrl+O 打开任意后缀或无后缀的文本文件。点顶部文件名可以重命名草稿，已关联文件会打开另存为窗口。
- 用 Ctrl+/ 切换源码与所见即所得模式。输入井号和空格可创建标题。点击左侧“大纲”跳转章节。F11 切换专注模式。
- 首次启动会读取旧版 `%APPDATA%/mtext/workspace.json`，之后自动保存到 `%APPDATA%/mtext-rust/workspace.json`。两版草稿独立，关联的磁盘文件仍相同。按 Ctrl+S 写回文件，Ctrl+Shift+S 另存为。右击文档名可移除本机草稿。
- 从侧栏底部选择浅色、暗色或跟随系统。选择会在重启后保留。
- 点击右上角“导出”，选择可编辑的 Word 文档或 A4 PDF。打印样式始终使用浅色。

## 中文编码和源代码

打开时优先识别 BOM 和 UTF-8，支持 GBK（含 GB2312）、GB18030、Big5、UTF-16LE/BE 和 Windows-1252。短文本或无 BOM 的文件可能存在多种合法解码。若乱码，请在编辑前点击右下角编码重开，或右击打开按钮指定编码选择文件。

保存时沿用原编码、BOM 和换行。混合换行按行号还原，新增行使用首行的换行符。原编码无法表示新字符时会停止保存，可点击右下角编码选择“另存为 UTF-8”。

.md、.markdown、.mdown、.mkd 和 .mdwn 文件直接进入 Markdown 模式。其他后缀和无后缀文件打开时会检查前 65536 个字符，识别标题、列表、表格、引用、围栏代码块和行内格式。特征不明确时按纯文本打开。点左下角或按 Ctrl+/ 可手动切换。切换模式不会改变文件名或编码。纯文本模式下 Tab 插入制表符。程序会尝试拦截二进制文件。

## 格式范围

支持常用 Markdown 标题、段落、引用、代码、列表、任务、链接、图片和表格。所见即所得编辑可能规范化空行、列表符号和格式标记。包含复杂 HTML、公式或自定义扩展的文件建议保留原件。Word 中的列表标记和复选框为静态字符。跨域或无法读取的图片可能仅显示替代文字。

工具栏插入的图片以数据链接写入 Markdown。相对路径图片需位于文档所在目录或其子目录中，另存至新目录时需一并移动引用的图片。

## 开发

使用 Node.js 24、npm、Rust stable MSVC、Visual Studio C++ 工具和 Windows SDK。首次安装前端依赖运行 `npm ci`。构建脚本默认使用 `D:\Rust\cargo` 和 `D:\Rust\rustup`，临时文件放在 `D:\Rust\tmp`。可用环境变量 `MTEXT_RUST_ROOT` 指定其他工具链根目录。

- `npm run build` 将前端资源构建到 `dist`。
- `npm start` 编译并启动桌面应用。
- `npm test` 运行 Rust 单元测试，在独立临时目录启动 WebView2，验证主题、编码、草稿、重载及 DOCX、PDF、Markdown 保存。
- `npm run pack` 生成 Windows 单文件发布版。重新打包前请关闭正在运行的 Rust 发布版。
