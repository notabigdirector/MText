const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const zip = require('jszip')
const {dialog} = require('electron')
const {decodeFile,encodeFile,fileMode} = require('./text-file')
const iconv = require('iconv-lite')

// 使用隔离目录验证真实窗口、主题和两种导出结果。
module.exports = async (win,folder) => {
  const run = code => win.webContents.executeJavaScript(code)
  const wait = ms => new Promise(resolve => setTimeout(resolve,ms))
  const until = async check => {
    for (let n=0;n<100;n++) {
      if (await check()) return
      await wait(100)
    }
    throw Error('Timeout: '+check)
  }
  await until(() => run('!!document.querySelector("article img")'))
  await run('document.querySelector("article img").decode()')
  await wait(1300)
  console.log(await run('JSON.stringify(document.querySelector("article img").getBoundingClientRect())'))
  fs.writeFileSync('preview.png',(await win.webContents.capturePage()).toPNG())
  for (const theme of ['light','dark','system']) {
    await run(`document.querySelector('[data-theme="${theme}"]').click()`)
    assert.equal(await run('document.documentElement.classList.contains("dark")'),theme === 'system' ? await run('matchMedia("(prefers-color-scheme: dark)").matches') : theme === 'dark')
    if (theme === 'dark') {
      await wait(1100)
      fs.writeFileSync('dark.png',(await win.webContents.capturePage()).toPNG())
    }
  }
  await run('document.querySelector("#source").click();const area=document.querySelector("#raw");area.value+="\\n\\n| 城市 | 日期 |\\n| --- | --- |\\n| 京都 | 周二 |";area.dispatchEvent(new Event("input"))')
  for (const [i,ext] of ['docx','pdf','md'].entries()) {
    await run(`document.querySelector("#export").click();document.querySelector("#menu").children[${i}].click()`)
    const file = path.join(folder,'京都漫行笔记.'+ext)
    await until(() => fs.existsSync(file))
    const bytes = fs.readFileSync(file)
    console.log(ext,bytes.length)
    if (i === 0) {
      const archive = await zip.loadAsync(bytes)
      const xml = await archive.file('word/document.xml').async('string')
      for (const term of ['京都漫行笔记','<w:tbl>','周二','<w:drawing>','Heading1','清水坂']) assert.ok(xml.includes(term),term)
    }
    if (i === 1) assert.ok(bytes.toString('latin1').startsWith('%PDF') && bytes.length>100000)
    if (i === 2) assert.ok(bytes.toString().includes('周二'))
  }
  await wait(200)
  await win.loadFile('index.html')
  await until(() => run('!!document.querySelector("article table")'))
  await run('document.querySelector("article img").decode()')
  assert.ok(await run('document.querySelector("article").textContent.includes("周二")'))
  await run('document.querySelector("#new").click()')
  await wait(200)
  await run('document.querySelector(".tiptap").focus();document.execCommand("insertText",false,"新的草稿")')
  await wait(500)
  assert.equal(JSON.parse(fs.readFileSync(path.join(folder,'workspace.json'),'utf8')).docs[0].md,'新的草稿')
  const fixtures = [['示例.cpp','GBK','// 中文注释\r\n\tint x = 1;  \r\n'],['README','Big5','繁體中文測試\n'],['.env','UTF-8','KEY=中文\n'],['Makefile','UTF-16LE','all:\r\n\techo 你好\r\n'],['试验.py','UTF-16BE','# 测试\n'],['脚本.自定义','GB18030','中文𠀀\n'],['demo.html','UTF-8','<h1>中文</h1>\r\n\t# 原文\n']]
  for (const [name,encoding,text] of fixtures) {
    const file = path.join(folder,name)
    const bytes = iconv.encode(text,encoding,{addBOM:encoding.startsWith('UTF') && name !== '.env'})
    fs.writeFileSync(file,bytes)
    dialog.showOpenDialog = async (_,options) => {
      assert.equal(options.filters[0].extensions[0],'*')
      return {filePaths:[file]}
    }
    await run('document.querySelector("#open").click()')
    await until(() => run(`document.querySelector("#name").textContent==="${name}"`))
    assert.equal(await run('document.querySelector("#raw").value'),text.replaceAll('\r\n','\n'))
    assert.ok(await run('document.querySelector("#encoding").textContent.startsWith("'+encoding+'")'))
    assert.ok(encodeFile(decodeFile(bytes).md,decodeFile(bytes)).equals(bytes))
    await run('document.querySelector("#raw").value+="中文";document.querySelector("#raw").dispatchEvent(new Event("input"));document.querySelector("#save").click()')
    const expected = Buffer.concat([bytes,iconv.encode('中文',encoding)])
    await until(() => fs.readFileSync(file).equals(expected))
    console.log(name,encoding,'OK')
  }
  assert.throws(() => encodeFile('😀',{encoding:'GBK'}),/另存为/)
  assert.throws(() => decodeFile(Buffer.from([0,0,0,0,0,1])),/二进制/)
  assert.equal(decodeFile(iconv.encode('中文','gbk'),'GBK').md,'中文')
  for (const text of ['# 标题','标题\n===','- 第一项\n- 第二项','**重点**','[链接](https://example.org)','| 项 | 值 |\n| --- | --- |\n| A | B |','> 引用','~~~js\nconst x = 1\n~~~','- [ ] 任务']) assert.equal(fileMode('笔记.txt',text).plain,false,text)
  for (const [name,text] of [['build.sh','#!/bin/sh\n# 构建\necho ok'],['config.ini','# 配置\nport=80'],['README','只有普通文本'],['main.py','# 注释\n\nprint(42)'],['list.yaml','- apple\n- orange']]) assert.equal(fileMode(name,text).plain,true,name)
  for (const [name,encoding] of [['无后缀说明','GBK'],['工作笔记.txt','UTF-8'],['随笔.自定义','UTF-16LE'],['文档.py','UTF-8']]) {
    const file = path.join(folder,name)
    const content = '# 中文标题\r\n\r\n这是**正文**。\r\n\r\n- 内容一\r\n- 内容二\r\n'
    const bytes = iconv.encode(content,encoding,{addBOM:encoding==='UTF-16LE'})
    fs.writeFileSync(file,bytes)
    dialog.showOpenDialog = async () => ({filePaths:[file]})
    await run('document.querySelector("#open").click()')
    await until(() => run(`document.querySelector("#name").textContent==="${name}"`))
    assert.equal(await run('document.querySelector("article h1")?.textContent'),'中文标题')
    assert.equal(await run('document.querySelector("article strong")?.textContent'),'正文')
    await run('document.querySelector("#save").click()')
    await until(() => run('document.querySelector("#toast").textContent==="已保存 '+name+'"'))
    assert.ok(fs.readFileSync(file).equals(bytes))
    await run('document.querySelector("#source").click()')
    assert.equal(await run('document.querySelector("#raw").value'),content.replaceAll('\r\n','\n'))
    console.log(name,encoding,'Markdown OK')
  }
  await win.loadFile('index.html')
  await until(() => run('document.querySelector("#name").textContent==="文档.py"'))
  assert.equal(await run('document.querySelector("#raw").hidden'),false)
  // 通过 Chromium 拖放事件传入真实磁盘文件，覆盖纯文本和富文本区域。
  const debug = win.webContents.debugger
  debug.attach()
  const drop = async files => {
    for (const type of ['dragEnter','dragOver','drop']) await debug.sendCommand('Input.dispatchDragEvent',{type,x:550,y:280,data:{items:[],files,dragOperationsMask:1}})
  }
  const note = path.join(folder,'拖入 笔记')
  const code = path.join(folder,'拖入 示例.cpp')
  fs.writeFileSync(note,iconv.encode('# 拖入标题\r\n\r\n**正文**','GBK'))
  fs.writeFileSync(code,'// 测试\nint main() {}')
  await drop([note])
  await until(() => run('document.querySelector("article h1")?.textContent==="拖入标题"'))
  assert.equal(await run('document.querySelector("#encoding").textContent'),'GBK')
  await drop([note,code])
  await until(() => run('document.querySelector("#name").textContent==="拖入 示例.cpp"'))
  assert.equal(await run('document.querySelector("#raw").value'),'// 测试\nint main() {}')
  assert.equal(await run('document.body.classList.contains("dragging")'),false)
  assert.equal(await run('Array.from(document.querySelectorAll("#list button")).filter(el=>el.textContent==="拖入 笔记").length'),1)
  await run('document.querySelector("#raw").value+=" // 改动";document.querySelector("#raw").dispatchEvent(new Event("input"));document.querySelector("#save").click()')
  await until(() => fs.readFileSync(code,'utf8').endsWith('// 改动'))
  debug.detach()
  console.log('Drag and drop OK')
  console.log(folder)
}
