const fs = require('node:fs')
const path = require('node:path')
const {Resvg} = require('@resvg/resvg-js')
const {Feather} = require('lucide')
const {Data,Resource,NtExecutable,NtExecutableResource} = require('resedit')

// 从侧栏羽毛图形生成各缩放比例的 Windows 图标，小尺寸加粗线条。
function buildIcon() {
  const ico = new Data.IconFile()
  const paths = Feather.map(([,attrs]) => `<path d="${attrs.d}"/>`).join('')
  for (const size of [16,20,24,32,40,48,64,96,128,256]) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 32 32"><rect x="1" y="1" width="30" height="30" rx="8" fill="#187d69"/><g transform="translate(5 5) scale(.916667)" fill="none" stroke="white" stroke-width="${size<=24?2.3:1.9}" stroke-linecap="round" stroke-linejoin="round">${paths}</g></svg>`
    const png = new Resvg(svg).render().asPng()
    ico.icons.push({data:new Data.RawIconItem(png,size,size,32)})
  }
  fs.writeFileSync('MText.ico',Buffer.from(ico.generate()))
  return ico.icons.map(item => item.data)
}

// 只替换发布副本中的图标资源，让资源管理器和任务栏使用相同标志。
function writeExecutable(file,icons) {
  const exe = NtExecutable.from(fs.readFileSync(require('electron')),{ignoreCert:true})
  const resources = NtExecutableResource.from(exe)
  for (const group of Resource.IconGroupEntry.fromEntries(resources.entries)) Resource.IconGroupEntry.replaceIconsForResource(resources.entries,group.id,group.lang,icons)
  resources.outputResource(exe)
  fs.writeFileSync(file,Buffer.from(exe.generate()))
}
const dist = path.dirname(require('electron'))
const target = path.resolve('release/MText')
const folder = path.join(target,'resources/app')
fs.cpSync(dist,target,{recursive:true,filter:file => !['default_app.asar','electron.exe'].includes(path.basename(file))})
writeExecutable(path.join(target,'MText.exe'),buildIcon())
fs.mkdirSync(folder,{recursive:true})
require('esbuild').buildSync({entryPoints:['text-file.js'],platform:'node',bundle:true,outfile:path.join(folder,'text-file.js')})
for (const file of ['index.html','style.css','main.js','preload.js','bundle.js','kyoto.png','MText.ico','package.json']) fs.copyFileSync(file,path.join(folder,file))
