const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const {spawnSync} = require('node:child_process')
const action = process.argv[2]
const test = action === 'test'
const root = process.env.MTEXT_RUST_ROOT || 'D:\\Rust'
const temp = path.join(root,'tmp')
const cargo = path.join(root,'cargo')
const env = {...process.env,CARGO_HOME:cargo,RUSTUP_HOME:path.join(root,'rustup'),TEMP:temp,TMP:temp}
const exe = 'src-tauri/target/release/mtext.exe'
const {version} = require('./package.json')

// 以 npm 包版本为准，在 Cargo 锁定构建前同步应用自身的版本，保留依赖版本。
function syncVersion() {
  const parts = version.split('.')
  if (parts.length !== 3 || parts.some(n => !/^(0|[1-9]\d*)$/.test(n) || Number(n)>65535)) throw Error('package.json 中的 version 应为三段版本号，每段取值 0 至 65535')
  const lock = require('./package-lock.json')
  if (lock.version !== version || lock.packages[''].version !== version) {
    lock.version = lock.packages[''].version = version
    fs.writeFileSync('package-lock.json',JSON.stringify(lock,null,2)+'\n')
  }
  for (const file of ['src-tauri/Cargo.toml','src-tauri/Cargo.lock']) {
    const source = fs.readFileSync(file,'utf8')
    const pattern = /^(name = "mtext"\r?\nversion = )"[^"]+"/m
    if (!pattern.test(source)) throw Error(file+' 中未找到 mtext 版本号')
    const updated = source.replace(pattern,'$1"'+version+'"')
    if (source !== updated) fs.writeFileSync(file,updated)
  }
}

// 传递项目专用的工具链目录和子进程退出状态。
function run(command,args,options={}) {
  const result = spawnSync(command,args,{env,stdio:'inherit',...options})
  if (result.error) throw result.error
  if (result.status !== 0) throw Error(command+' 退出码 '+result.status)
}

// 检查实际导出文件和关闭窗口时写入的最终快照。
async function verify(folder) {
  const read = name => fs.readFileSync(path.join(folder,name))
  assert.equal(read('result.txt').toString(),'OK')
  assert.equal(read('图表.mmd').toString(),'flowchart TD\n  A[开始] --> B[完成]\n')
  for (let i=1;i<=6;i++) {
    const png = read('京都漫行笔记-图表'+i+'.png')
    assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
    assert.ok(png.readUInt32BE(16)>0 && png.readUInt32BE(20)>0)
    if (i===5) assert.equal(png.readUInt32BE(16),1560)
  }
  const zip = await require('jszip').loadAsync(read('京都漫行笔记.docx'))
  const xml = await zip.file('word/document.xml').async('string')
  assert.ok(xml.match(/<w:drawing>/g)?.length >= 2 && !xml.includes('sequenceDiagram'),'Word 图表导出失败')
  assert.ok(read('京都漫行笔记.md').toString().includes('```mermaid\nsequenceDiagram'))
  for (const value of ['京都漫行笔记','<w:tbl>','周二','<w:drawing>','Heading1','清水坂']) assert.ok(xml.includes(value),value)
  const pdf = read('京都漫行笔记.pdf')
  assert.ok(pdf.subarray(0,4).toString() === '%PDF' && pdf.length>100000)
  assert.ok(read('京都漫行笔记.md').toString().includes('周二'))
  assert.equal(read('示例.cpp').toString('hex'),'2f2f20d6d0cec40d0a616263')
  const state = JSON.parse(read('workspace.json'))
  assert.equal(state.docs.filter(d => d.md === '独立窗口的修改').length,1)
  assert.equal(state.docs.find(d => d.id === state.current).md,'退出前的草稿')
  console.log('WebView2、编码、导出、重载和退出保存通过',folder)
}

syncVersion()
fs.mkdirSync('dist',{recursive:true})
for (const file of ['index.html','style.css','kyoto.png']) fs.copyFileSync(file,'dist/'+file)
fs.copyFileSync('node_modules/mermaid/dist/mermaid.min.js','dist/mermaid.min.js')
require('esbuild').buildSync({entryPoints:['editor.js'],bundle:true,minify:true,outfile:'dist/bundle.js',define:{MTEXT_TEST:String(test),MTEXT_VERSION:JSON.stringify(version)}})
if (action !== 'build') {
  fs.mkdirSync(temp,{recursive:true})
  const tool = path.join(cargo,'bin','cargo.exe')
  const flags = ['--release','--locked','--manifest-path','src-tauri/Cargo.toml']
  if (test) run(tool,['test',...flags])
  run(tool,['build',...flags,...(test ? ['--features','smoke'] : [])])
  if (test) {
    const folder = env.MTEXT_TEST_DIR = fs.mkdtempSync(path.join(temp,'mtext-'))
    console.log(folder)
    fs.writeFileSync(path.join(folder,'示例.cpp'),Buffer.from('2f2f20d6d0cec40d0a','hex'))
    fs.writeFileSync(path.join(folder,'笔记.txt'),'# 中文标题\n\n**正文**')
    fs.writeFileSync(path.join(folder,'图表.mmd'),'flowchart TD\n  A[开始] --> B[结束]\n')
    run(exe,[],{timeout:60000})
    verify(folder).catch(error => {console.error(error);process.exitCode=1})
  } else if (action === 'start') run(exe,[])
  else if (action === 'pack') {
    fs.mkdirSync('release/MText-Rust',{recursive:true})
    fs.copyFileSync(exe,'release/MText-Rust/MText.exe')
    console.log('release/MText-Rust/MText.exe')
  }
}
