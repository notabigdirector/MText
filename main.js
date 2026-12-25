const { app, BrowserWindow, ipcMain, dialog } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const {decodeFile,encodeFile,fileMode} = require('./text-file')
const test = !app.isPackaged && process.argv.includes('--smoke-test')
if (process.platform === 'win32') app.setAppUserModelId('MText.Desktop')
if (test) app.setPath('userData', fs.mkdtempSync(path.join(app.getPath('temp'), 'mtext-')))
const state = path.join(app.getPath('userData'), 'workspace.json')
const paths = new Map()
let win
if (!test && !app.requestSingleInstanceLock()) app.quit()
app.on('second-instance',() => {
  if (win?.isMinimized()) win.restore()
  win?.focus()
})

// 用同目录临时文件替换目标，避免中断写入留下半份文档。
function write(file, content) {
  const temp = file + '.' + crypto.randomUUID() + '.tmp'
  fs.writeFileSync(temp, content, { flag: 'wx' })
  fs.renameSync(temp, file)
}

// 对选择器和拖放提供的本地文档统一解码，并登记保存路径。
function readDocument(file,encoding) {
  if (!file || !path.isAbsolute(file)) throw Error('请拖入本地文件')
  const stat = fs.statSync(file)
  if (!stat.isFile()) throw Error('请拖入文件，暂不支持文件夹')
  const content = decodeFile(fs.readFileSync(file),encoding)
  const id = crypto.randomUUID()
  const modified = stat.mtimeMs
  paths.set(id,{file,modified})
  const name = path.basename(file)
  return {id,name,...content,file,modified,...fileMode(name,content.md)}
}
ipcMain.handle('openDropped',(_,file) => readDocument(file))
ipcMain.handle('open', async (_,existingId,encoding) => {
  const filters = [{name:'所有文件',extensions:['*']},{name:'Markdown',extensions:['md','markdown','mdown','mkd','mdwn']},{name:'文本和日志',extensions:['txt','log','csv','ini','conf','json','xml','yaml','yml']}]
  const file = existingId ? paths.get(existingId)?.file : (await dialog.showOpenDialog(win,{filters})).filePaths[0]
  if (file) return readDocument(file,encoding)
})
ipcMain.handle('save', async (_, {id,name,format,data,as,example,settings}) => {
  if (!['md','docx','pdf'].includes(format)) throw Error('未知格式')
  const prior = paths.get(id)
  let file = format === 'md' && !as && prior?.file
  if (file && fs.existsSync(file) && fs.statSync(file).mtimeMs !== prior.modified) {
    const {response} = await dialog.showMessageBox(win,{type:'warning',message:'磁盘文件已被其他程序修改。',buttons:['取消','另存为','覆盖磁盘文件'],cancelId:0,defaultId:0})
    if (!response) return
    if (response === 1) file = null
  }
  if (!file) {
    const safeName = name.replace(/[\\/:*?"<>|]/g,'_')
    const defaultPath = format === 'md' ? safeName : path.parse(safeName).name + '.' + format
    const filters = format === 'md' ? [{name:'所有文件',extensions:['*']}] : [{name:format.toUpperCase(),extensions:[format]}]
    file = test ? path.join(app.getPath('userData'),defaultPath) : (await dialog.showSaveDialog(win,{defaultPath,filters})).filePath
  }
  if (!file) return
  if (format === 'pdf') data = await win.webContents.printToPDF({pageSize:'A4',printBackground:true,preferCSSPageSize:true})
  if (format === 'md' && example && data.includes('](kyoto.png)')) {
    const cover = path.join(path.dirname(file),'kyoto.png')
    const source = path.join(__dirname,'kyoto.png')
    if (!fs.existsSync(cover)) fs.copyFileSync(source,cover,fs.constants.COPYFILE_EXCL)
    else if (!fs.readFileSync(cover).equals(fs.readFileSync(source))) throw Error('同名图片已存在')
  }
  write(file,format === 'md' ? encodeFile(data,settings) : data)
  const modified = fs.statSync(file).mtimeMs
  if (format === 'md') paths.set(id,{file,modified})
  return {name:path.basename(file),file,modified}
})
ipcMain.on('persist',(event,json) => {
  try {
    write(state,json)
    event.returnValue = true
  } catch {
    event.returnValue = false
  }
})
ipcMain.handle('load',() => {
  if (!fs.existsSync(state)) return null
  const workspace = JSON.parse(fs.readFileSync(state,'utf8'))
  for (const doc of workspace.docs) {
    if (doc.file && fs.existsSync(doc.file)) paths.set(doc.id,{file:doc.file,modified:doc.modified})
    if (doc.file && doc.plain && !doc.fromText) Object.assign(doc,fileMode(doc.name,doc.md))
  }
  return workspace
})
ipcMain.on('window',(_,action) => {
  if (action === 'min') win.minimize()
  if (action === 'max') win.isMaximized() ? win.unmaximize() : win.maximize()
  if (action === 'close') win.close()
})
app.whenReady().then(async () => {
  win = new BrowserWindow({icon:path.join(__dirname,'MText.ico'),width:1260,height:880,minWidth:820,minHeight:560,frame:false,show:!test,webPreferences:{preload:path.join(__dirname,'preload.js'),sandbox:true}})
  win.webContents.setWindowOpenHandler(() => ({action:'deny'}))
  win.webContents.on('will-navigate',event => event.preventDefault())
  if (test) win.webContents.on('console-message',(_,details) => console.log(details.message))
  await win.loadFile('index.html')
  if (test) {
    try {
      await require('./test')(win,app.getPath('userData'))
      app.exit(0)
    } catch (error) {
      console.error(error)
      app.exit(1)
    }
  }
})
