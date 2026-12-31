# MText

Windows x64 桌面文档和代码编辑器。双击 `release/MText-Rust/MText.exe` 启动。应用使用 Rust、Tauri 2、Tiptap 和 CodeMirror，移动时只需复制这一个 EXE。目标电脑需有 Microsoft Edge WebView2 运行时。应用可以离线编辑和导出，无需安装 Microsoft Word。

## 写作和保存

- 按住左侧文档名或顶部文件名拖动，松开后在独立窗口继续编辑。拖动时按 Esc 可取消。关闭独立窗口后，文档会回到仍打开的窗口。

- 从资源管理器拖一个或多个文件到 MText 窗口，松开即可打开。多个文件按顺序加入侧栏，最后一个有效文件成为当前文档。拖入已有未保存修改的文件时会先询问是否重新加载。

- 按 Ctrl+N 新建，Ctrl+O 打开任意后缀或无后缀的文本文件。Ctrl+W 关闭当前文档并移除本地草稿，有未保存内容时会先确认，磁盘文件保留。关闭窗口中的最后一篇文档时，该窗口随之关闭。所有窗口都关闭后，应用退出。点顶部文件名可以重命名草稿，已关联文件会打开另存为窗口。
- 用 Ctrl+/ 切换源码与所见即所得模式。输入井号和空格可创建标题。点击左侧“大纲”跳转章节。F11 切换专注模式。
- 首次启动会读取旧版 `%APPDATA%/mtext/workspace.json`，之后自动保存到 `%APPDATA%/mtext-rust/workspace.json`。两版草稿独立，关联的磁盘文件仍相同。按 Ctrl+S 写回文件，Ctrl+Shift+S 另存为。右击文档名可移除本机草稿。
- 从侧栏底部选择浅色、暗色或跟随系统。选择会在重启后保留。
- 点击右上角“导出”，选择可编辑的 Word 文档或 A4 PDF。打印样式始终使用浅色。

## Mermaid 图表

用 Ctrl+O 打开独立的 `.mmd` 文件，或拖入窗口，即可直接查看图表。按 Ctrl+/ 修改 Mermaid 源码，再按一次返回图表。保存时保留独立源码格式，无需添加 Markdown 代码围栏。

如果 `.mmd` 文件以 Mermaid 代码围栏开头，也能直接预览其中的多张图表。还可以将带围栏的 Mermaid 文本直接粘贴到可视化编辑区的正文中。

点击工具栏代码块右侧的“插入 Mermaid 图表”，选择流程图、时序图、类图、状态图、甘特图或饼图。直接修改代码块，停下输入后下方会更新预览。也可以按 Ctrl+/ 在源码模式写入以下内容，再按 Ctrl+/ 查看图表。

```mermaid
flowchart LR
  A[提交] --> B{审核通过？}
  B -->|是| C[发布]
  B -->|否| A
```

```mermaid
sequenceDiagram
  用户->>服务端: 请求数据
  服务端-->>用户: 返回结果
```

点击图表右下角的“导出 PNG 图片”，选择保存位置即可单独保存完整图表。图片使用白色背景，默认以两倍尺寸导出，超大图表会等比缩小。

图表可离线渲染。Markdown 文件保存 Mermaid 源码，Word 和 PDF 导出图表。语法有误时，编辑器会提示错误，导出时保留对应源码。

## 中文编码和源代码

打开时优先识别 BOM 和 UTF-8，支持 GBK（含 GB2312）、GB18030、Big5、UTF-16LE/BE 和 Windows-1252。短文本或无 BOM 的文件可能存在多种合法解码。若乱码，请在编辑前点击右下角编码重开，或右击打开按钮指定编码选择文件。

保存时沿用原编码、BOM 和换行。混合换行按行号还原，新增行使用首行的换行符。原编码无法表示新字符时会停止保存，可点击右下角编码选择“另存为 UTF-8”。

状态栏显示当前格式，点击可手动切换，选择随草稿保存。未保存的草稿会同步默认后缀。已关联的文件保留原路径和编码，修改后缀请用另存为。切换格式不会转换正文内容。

已知代码和数据文件按后缀打开，支持 Rust、C/C++、C#、Python、Java、JavaScript、TypeScript、Go、SQL、HTML、JSON、XML、YAML 等格式的语法高亮。CSV 和 TSV 按字段交替着色。Tab 插入制表符，选中多行时用 Tab 和 Shift+Tab 调整缩进。Markdown 和 Mermaid 支持源码与预览切换。普通文本和未知后缀会检查前 65536 个字符，具备 Markdown 特征时打开为 Markdown。程序会尝试拦截二进制文件。

## 查找和替换

按 Ctrl+F 查找、Ctrl+H 替换，或点顶部放大镜。选中的单行文字可直接带入查找框。按 Enter 或 Shift+Enter 跳到下一处或上一处，可选区分大小写和全字匹配。替换框留空可删除匹配文字。Ctrl+Z 可撤销全部替换。按 Esc 关闭面板。

在 Markdown 正文或 Mermaid 预览中查找会切换到源码，匹配范围包括格式标记、链接和图表内容。按 Ctrl+/ 返回正文或图表。Word 和 PDF 仅支持导出。

## 格式范围

支持常用 Markdown 标题、段落、引用、代码、列表、任务、链接、图片和表格。所见即所得编辑可能规范化空行、列表符号和格式标记。包含复杂 HTML、公式或自定义扩展的文件建议保留原件。Word 中的列表标记和复选框为静态字符。跨域或无法读取的图片可能仅显示替代文字。

工具栏插入的图片以数据链接写入 Markdown。相对路径图片需位于文档所在目录或其子目录中，另存至新目录时需一并移动引用的图片。

## 开发

在 Windows 上双击根目录的 `build.bat` 即可编译发布版。脚本会在缺少 `node_modules` 时运行 `npm ci`，再执行 `npm run pack`。成功后显示 `release\MText-Rust\MText.exe` 的完整路径，失败时保留错误信息。两种情况都会等待按键后再结束。

修改版本号时，只需编辑根目录 `package.json` 的 `version` 字段，例如 `2.1.0`。版本号由三段 0 至 65535 的整数构成。运行 `npm run build` 会同步更新 `package-lock.json`、`src-tauri/Cargo.toml` 和 `src-tauri/Cargo.lock`。请将这四个文件一起提交。运行 `npm run pack` 也会执行同步，侧栏和 EXE 文件属性会显示该版本。

使用 Node.js 24、npm、Rust stable MSVC、Visual Studio C++ 工具和 Windows SDK。首次安装前端依赖运行 `npm ci`。构建脚本默认使用 `D:\Rust\cargo` 和 `D:\Rust\rustup`，临时文件放在 `D:\Rust\tmp`。可用环境变量 `MTEXT_RUST_ROOT` 指定其他工具链根目录。

- `npm run build` 将前端资源构建到 `dist`。
- `npm start` 编译并启动桌面应用。
- `npm test` 运行 Rust 单元测试，在独立临时目录启动 WebView2，验证主题、编码、草稿、重载及 DOCX、PDF、Markdown 保存。
- `npm run pack` 生成 Windows 单文件发布版。重新打包前请关闭正在运行的 Rust 发布版。
