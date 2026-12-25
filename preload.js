const {contextBridge,ipcRenderer,webUtils} = require('electron')
contextBridge.exposeInMainWorld('desktop',{
  load: () => ipcRenderer.invoke('load'),
  persist: json => ipcRenderer.sendSync('persist',json),
  open: (id,encoding) => ipcRenderer.invoke('open',id,encoding),
  openDropped: file => ipcRenderer.invoke('openDropped',webUtils.getPathForFile(file)),
  save: options => ipcRenderer.invoke('save',options),
  frame: action => ipcRenderer.send('window',action)
})
