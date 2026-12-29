import {fileMode} from './text-file'

const {core,event,window:windows} = window.__TAURI__
const win = windows.getCurrentWindow()
let pending = Promise.resolve()

// 将 Rust 返回的错误转换为编辑器使用的异常对象。
async function invoke(command,args) {
  try {
    return await core.invoke(command,args)
  } catch (error) {
    throw new Error(String(error))
  }
}

// 合并磁盘编码信息并沿用 Markdown 内容识别规则。
async function open(id,encoding,dropId) {
  const item = await invoke('open',{id,encoding,dropId})
  if (!item) return
  const {settings,...doc} = item
  return {...doc,...settings,...fileMode(doc.name,doc.md)}
}

export const desktop = {
  open,
  detach: id => invoke('detach',{id}),
  onReturn: callback => event.listen('returned',e => callback(e.payload)),
  openDropped: token => open(undefined,undefined,token),
  // 恢复旧版本未标记编辑模式的文档。
  async load() {
    const state = await invoke('load')
    for (const item of state?.docs || []) {
      if (item.file && (/\.mmd$/i.test(item.name) || (item.plain && !item.fromText))) Object.assign(item,fileMode(item.name,item.md))
    }
    return state
  },
  // 串行写入快照，避免旧草稿晚于新草稿落盘。
  persist(snapshot) {
    pending = pending.then(() => invoke('persist',{snapshot})).then(() => true,() => false)
    return pending
  },
  // 将 Word 二进制数据编码后传给 Rust。
  save(options) {
    if (options.format === 'docx') options.data = options.data.toBase64()
    return invoke('save',{options})
  },
  // 使用原生标题栏操作。
  frame(action) {
    if (action === 'min') return win.minimize()
    if (action === 'max') return win.toggleMaximize()
    if (action === 'close') return win.close()
  },
  // 在销毁窗口之前等待最后一份草稿。
  onClose(check) {
    return win.onCloseRequested(async e => {
      e.preventDefault()
      if (await check()) await win.destroy()
    })
  },
  // 只传递后端登记过的拖放标识。
  onDrop(callback) {
    event.listen('drag-active',e => document.body.classList.toggle('dragging',e.payload))
    event.listen('documents',e => {
      document.body.classList.remove('dragging')
      callback(e.payload)
    })
  }
}
