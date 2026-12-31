import {Editor} from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import {Workflow,Search} from 'lucide'
import {formats,formatFor} from './formats'
import {fileMode,mode} from './text-file'
import {createSource,changeSyntax} from './source'
import {openSearchPanel} from '@codemirror/search'
import {DiagramCode,diagramPng,readyDiagrams,templates} from './diagram'
import {Markdown} from '@tiptap/markdown'
import {TableKit} from '@tiptap/extension-table'
import {TaskList,TaskItem} from '@tiptap/extension-list'
import Image from '@tiptap/extension-image'
import {createElement,Feather,PanelLeftClose,PanelLeftOpen,Plus,FolderOpen,Sun,Moon,Monitor,Save,Download,ChevronDown,Minus,Square,X,CodeXml,Maximize,FileText,Undo2,Redo2,Bold,Italic,Strikethrough,Code,Link,Image as Picture,List,ListOrdered,ListTodo,TextQuote,Table,SquareCode,FileDown,FileType,Trash2} from 'lucide'
import {desktop} from './desktop'
import {word} from './word'

const $ = selector => document.querySelector(selector)
$('#version').textContent = 'v'+MTEXT_VERSION
const icons = {Feather,PanelLeftClose,PanelLeftOpen,Plus,FolderOpen,Sun,Moon,Monitor,Save,Download,ChevronDown,Minus,Square,X,CodeXml,Maximize,Search}
for (const el of document.querySelectorAll('[data-icon]')) el.prepend(createElement(icons[el.dataset.icon]))
for (const el of document.querySelectorAll('[data-frame]')) el.onclick = () => desktop.frame(el.dataset.frame)
const media = matchMedia('(prefers-color-scheme: dark)')
const raw = $('#raw')
let source
for (const {label} of formats) $('#format').add(new Option(label,label))
const menu = $('#menu')
const dialog = $('dialog')
let state,doc,editor,timer,notice,outline = false,moving = false
const sample = `# 京都漫行笔记

![秋日的京都](kyoto.png)

十一月的京都，枫叶正红。避开热闹的主街，沿着鸭川慢慢走，穿过一条条安静的小巷，才发现这座城市最迷人的一面。

> 旅行的意义，有时只是换一条路，重新学会慢下来。

## 第一天 · 从清水寺到祇园

清晨六点，沿着**清水坂**一路向上。石板路上还留着昨夜的雨水，木格窗后透出微黄的灯光，空气里有淡淡的焙茶香。

- 清水寺：在舞台上远望晨雾中的京都
- 二年坂与三年坂：寻找手作陶器和老茶铺
- 花见小路：等一盏盏纸灯笼亮起

## 第二天 · 岚山与竹林

从嵯峨岚山站出来，沿竹林走到大河内山庄，再顺着桂川回到渡月桥。

## 出行清单

- [x] 预订町屋
- [ ] 准备一双轻便的鞋
- [ ] 带上相机和备用电池
`

// 给每份本地草稿分配独立标识，允许文件同名。
function draft(name,md='') {
  return {name:name+'.md',md,id:crypto.randomUUID(),example:md === sample,...mode('Markdown')}
}

// 提示保存结果或可恢复的操作错误。
function notify(message) {
  clearTimeout(notice)
  $('#toast').textContent = message
  $('#toast').hidden = false
  notice = setTimeout(() => $('#toast').hidden = true,3200)
}

// 缓存源码，包括尚未写回原文件的编辑。
async function persist() {
  if (moving) return false
  clearTimeout(timer)
  const snapshot = JSON.stringify(state)
  const ok = await desktop.persist(snapshot)
  if (snapshot !== JSON.stringify(state)) return ok
  $('#status').textContent = ok ? (doc.file && !doc.dirty ? '已保存' : '草稿已保存') : '草稿保存失败'
  return ok
}

// 使用系统媒体查询实时更新自动主题。
function theme(value) {
  state.theme = value
  document.documentElement.classList.toggle('dark',value === 'dark' || (value === 'system' && media.matches))
  for (const b of document.querySelectorAll('[data-theme]')) b.classList.toggle('active',b.dataset.theme === value)
  persist()
}

// 创建仅使用文本和图标的操作按钮。
function button(title,icon,label,action) {
  const b = document.createElement('button')
  b.title = title
  if (icon) b.append(createElement(icon))
  if (label) {
    const span = document.createElement('span')
    span.textContent = label
    b.append(span)
  }
  b.onclick = action
  return b
}

// 在触发按钮附近展开菜单并避免超出窗口。
function popup(anchor,options) {
  const rect = anchor.getBoundingClientRect()
  menu.replaceChildren(...options.map(([label,icon,action]) => button(label,icon,label,() => {
    menu.hidden = true
    action()
  })))
  menu.hidden = false
  menu.style.left = Math.min(rect.left,innerWidth-menu.offsetWidth-10)+'px'
  menu.style.top = Math.min(rect.bottom+5,innerHeight-menu.offsetHeight-10)+'px'
}
document.addEventListener('pointerdown',e => {if (!menu.contains(e.target)) menu.hidden = true})

// 在模态框内编辑标题或链接。
function ask(title,value,apply) {
  $('dialog strong').textContent = title
  const input = $('dialog input')
  input.value = value
  $('form').onsubmit = e => {
    e.preventDefault()
    if (!input.value.trim()) return
    dialog.close()
    apply(input.value.trim())
  }
  dialog.showModal()
  input.select()
}
$('#cancel').onclick = () => dialog.close()

// 等待最新草稿落盘，窗口创建成功后才从本窗口移除文档。
async function detach(item) {
  if (moving || !state.docs.includes(item)) return
  const saved = persist()
  moving = document.body.inert = true
  try {
    if (!await saved) throw Error('草稿保存失败')
    await desktop.detach(item.id)
  } catch (error) {
    notify('无法移到新窗口，'+error.message)
    return
  } finally {
    moving = document.body.inert = false
  }
  state.docs.splice(state.docs.indexOf(item),1)
  if (!state.docs.length) state.docs.push(draft('未命名'))
  if (item === doc) select(state.docs[0])
  else {
    sidebar(outline)
    persist()
  }
}

// 捕获指针以接收窗口外的松开事件，短距离移动仍按普通点击处理。
function dragTitle(b,getItem) {
  b.title += '（拖动到新窗口）'
  let dragged = false
  b.addEventListener('click',e => {
    if (dragged && e.detail) e.stopImmediatePropagation()
  },true)
  b.onpointerdown = e => {
    if (e.button || !e.isPrimary) return
    dragged = false
    const item = getItem()
    if (!item) return
    b.setPointerCapture(e.pointerId)
    const hint = document.createElement('div')
    hint.id = 'drag-title'
    hint.textContent = '移到新窗口 · '+item.name
    b.onpointermove = p => {
      if (p.pointerId !== e.pointerId) return
      if (!dragged && Math.hypot(p.clientX-e.clientX,p.clientY-e.clientY)<10) return
      dragged = true
      if (!hint.isConnected) document.body.append(hint)
      hint.style.left = Math.max(0,Math.min(innerWidth-hint.offsetWidth,p.clientX+12))+'px'
      hint.style.top = Math.max(0,Math.min(innerHeight-hint.offsetHeight,p.clientY+12))+'px'
    }
    b.onlostpointercapture = () => {
      hint.remove()
      b.onpointermove = b.onpointerup = b.onlostpointercapture = document.onkeydown = null
    }
    document.onkeydown = key => {
      if (key.key === 'Escape') b.releasePointerCapture(e.pointerId)
    }
    b.onpointerup = p => {
      if (dragged && p.pointerId === e.pointerId && Math.hypot(p.clientX-e.clientX,p.clientY-e.clientY)>=10) detach(item)
    }
  }
}
dragTitle($('#name'),() => doc)

// 移除本地草稿，关闭最后一篇时一并关闭所在窗口。
function closeDocument(item,askFirst=true) {
  if (!state.docs.includes(item)) return
  if (askFirst && !confirm('移除「'+item.name+'」的本地草稿？未另存的修改将丢失，磁盘文件会保留。')) return
  state.docs.splice(state.docs.indexOf(item),1)
  if (!state.docs.length) {
    state.current = null
    return desktop.frame('close')
  }
  select(item === doc ? state.docs[0] : doc)
}

// 根据标题层级生成可定位大纲，或显示草稿列表。
function sidebar(showOutline) {
  outline = showOutline
  $('#files').classList.toggle('active',!outline)
  $('#outline').classList.toggle('active',outline)
  const list = $('#list')
  list.replaceChildren()
  if (outline) {
    for (const h of document.querySelectorAll('article :is(h1,h2,h3,h4,h5,h6)')) {
      const b = button(h.textContent,null,h.textContent,() => {
        visual()
        h.scrollIntoView({behavior:'smooth'})
      })
      b.style.paddingLeft = 10*Number(h.tagName[1])+'px'
      list.append(b)
    }
    if (!list.children.length) list.append('暂无标题')
    return
  }
  for (const item of state.docs) {
    const b = button(item.file || item.name,FileText,item.name,() => select(item))
    dragTitle(b,() => item)
    b.classList.toggle('active',doc === item)
    b.oncontextmenu = e => {
      e.preventDefault()
      popup(b,[['保存为…',Save,() => {select(item); save('md',true)}],['移除草稿',Trash2,() => closeDocument(item)]])
    }
    list.append(b)
  }
}

// 统计中文字符和连续英文单词。
function count() {
  const text = raw.hidden ? editor.getText() : doc.md
  if (doc.plain) {
    $('#count').textContent = text.length+' 字符'
    return
  }
  $('#count').textContent = (text.match(/[\p{Script=Han}]|[a-zA-Z0-9]+|[^\x00-\x7f\s\p{P}]/gu)?.length || 0)+' 字'
}

// 编辑时立即更新内存，暂停输入后再写入草稿。
function changed(md) {
  doc.md = md
  doc.dirty = true
  $('#status').textContent = '保存中…'
  count()
  clearTimeout(timer)
  timer = setTimeout(() => {
    if (!raw.hidden && !doc.plain && !doc.mermaid) parse()
    if (outline) sidebar(true)
    persist()
  },350)
}

// 以原文件目录解析相对图片路径，序列化时保留原始链接。
const LocalImage = Image.extend({
  // 在渲染层为本地图片补全路径。
  renderHTML({HTMLAttributes:attrs}) {
    if (doc.file && attrs.src && !/^[a-z]+:/i.test(attrs.src)) {
      attrs.crossorigin = 'anonymous'
      let relative = attrs.src
      try { relative = decodeURI(relative) } catch {}
      attrs.src = 'http://picture.localhost/'+doc.id+'?src='+encodeURIComponent(relative)
    }
    return ['img',attrs]
  }
}).configure({allowBase64:true})

// 为每张图表生成独立文件名，导出不改变当前文档的保存状态。
async function exportImage(img) {
  try {
    const index = [...document.querySelectorAll('article .diagram')].indexOf(img.closest('.diagram'))+1
    const name = doc.name.replace(/\.[^.]+$/,'')+'-图表'+index+'.png'
    const result = await desktop.save({id:doc.id,name,data:diagramPng(img),format:'png',as:true,settings:{}})
    if (result) notify('已保存 '+result.name)
  } catch (error) {
    notify('导出图片失败，'+error.message)
  }
}

// 识别以 Mermaid 围栏开头的文本，允许语言标记前后有空格。
function startsWithDiagram(text) {
  return /^(?:`{3,}|~{3,})[ \t]*mermaid(?:\s|$)/i.test(text.trimStart())
}

// 在正文粘贴图表时按 Markdown 分块，代码块内部仍按原文粘贴。
function pasteDiagram(view,event) {
  const text = event.clipboardData?.getData('text/plain')
  if (!view.editable || !text || !startsWithDiagram(text) || editor.isActive('codeBlock')) return false
  return editor.commands.insertContent(text.trimStart(),{contentType:'markdown'})
}

// 带围栏的文件由 Markdown 解析，独立源码只在预览层构建代码块。
function editorContent(item) {
  if (!item.mermaid) return {content:item.md,contentType:'markdown'}
  if (startsWithDiagram(item.md)) return {content:item.md.trimStart(),contentType:'markdown'}
  const content = item.md ? [{type:'text',text:item.md}] : []
  return {content:{type:'doc',content:[{type:'codeBlock',attrs:{language:'mermaid'},content}]},contentType:'json'}
}

// 切换文档时重建编辑历史，防止撤销跨越文档。
function select(item) {
  source?.destroy()
  source = null
  editor?.destroy()
  $('article').replaceChildren()
  editor = null
  doc = item
  state.current = item.id
  $('#encoding').textContent = (item.encoding || 'UTF-8')+(item.bom?' BOM':'')
  $('#format').value = item.format
  $('#source').hidden = item.plain && item.format !== '纯文本'
  $('#source').lastChild.textContent = item.plain ? '切换为 Markdown' : '源码模式'
  $('article').classList.toggle('mermaid-file',!!item.mermaid)
  $('#tools').hidden = !!(item.plain || item.mermaid)
  $('#outline').disabled = !!(item.plain || item.mermaid)
  $('#name').textContent = item.name
  if (item.plain) {
    showSource()
    sidebar(false)
    persist()
    return
  }
  raw.hidden = true
  $('article').hidden = false
  $('#tools').inert = false
  $('#source').classList.remove('active')
  editor = new Editor({element:$('article'),extensions:[StarterKit.configure({codeBlock:false,link:{openOnClick:false}}),DiagramCode.configure({exportImage}),Markdown,TableKit,TaskList,TaskItem.configure({nested:true}),LocalImage],...editorContent(item),editable:!item.mermaid,editorProps:{attributes:{spellcheck:'false'},handlePaste:pasteDiagram},onUpdate:({editor}) => {if (!item.mermaid) changed(editor.getMarkdown())},onSelectionUpdate:highlight})
  $('#scroll').scrollTop = 0
  sidebar(outline && !item.mermaid)
  highlight()
  count()
  persist()
}

// 在源码变更后重建预览，保留用户输入的原始 Markdown。
function parse() {
  const {content,contentType} = editorContent(doc)
  editor.commands.setContent(content,{contentType,emitUpdate:false})
}

// 恢复所见即所得视图。
function visual() {
  if (doc.plain || raw.hidden) return
  parse()
  raw.hidden = true
  source.destroy()
  source = null
  $('article').hidden = false
  $('#tools').inert = false
  $('#source').classList.remove('active')
  $('#source').lastChild.textContent = '源码模式'
  count()
  highlight()
}

// 源码视图直接使用草稿原文，不经富文本序列化。
function showSource() {
  raw.hidden = false
  $('article').hidden = true
  $('#tools').inert = true
  $('#source').classList.add('active')
  if (!doc.plain) $('#source').lastChild.textContent = doc.mermaid ? '查看图表' : '返回正文'
  source = createSource(raw,doc,changed)
  source.focus()
  count()
}

// 已关联的文件只改变编辑模式，新草稿同步默认保存后缀。
function setFormat(label) {
  const format = formats.find(f => f.label === label)
  if (!doc.file && formatFor(doc.name) !== format) {
    doc.name = doc.name.replace(/\.[^.]+$/,'')+'.'+format.extensions[0]
  }
  const wasPlain = doc.plain
  Object.assign(doc,mode(label),{manualFormat:true})
  if (wasPlain && doc.plain) {
    changeSyntax(source,label)
    $('#format').value = label
    $('#source').hidden = label !== '纯文本'
    $('#name').textContent = doc.name
    sidebar(false)
    persist()
    source.focus()
    return
  }
  select(doc)
}
$('#format').onchange = e => setFormat(e.target.value)
$('#source').onclick = () => {
  if (doc.plain) return setFormat('Markdown')
  if (!raw.hidden) return visual()
  showSource()
}

// 在源码中定位链接、图表和普通文本，保留选中的查找词。
function find(replace) {
  const selected = raw.hidden ? editor.state.doc.textBetween(editor.state.selection.from,editor.state.selection.to,'\n') : ''
  if (raw.hidden) showSource()
  openSearchPanel(source)
  const input = raw.querySelector('[name=search]')
  if (selected && !selected.includes('\n')) {
    input.value = selected
    input.dispatchEvent(new Event('input',{bubbles:true}))
  }
  raw.querySelector(replace && input.value ? '[name=replace]' : '[name=search]').select()
}
$('#find').onclick = () => find(false)
window.addEventListener('keydown',e => {
  if (!doc || moving || dialog.open || !e.ctrlKey || e.altKey) return
  const key = e.key.toLowerCase()
  if (!['f','h','/','w'].includes(key) || (key === 'w' && e.shiftKey)) return
  if (key === '/' && $('#source').hidden) return
  e.preventDefault()
  e.stopPropagation()
  if (key === 'w') {
    menu.hidden = true
    if (!e.repeat) closeDocument(doc,doc.dirty || (!doc.file && doc.md))
  } else if (key === '/') $('#source').click()
  else find(key === 'h')
},true)
$('#new').onclick = () => {
  let n = 1
  while (state.docs.some(d => d.name === '未命名 '+n+'.md')) n++
  state.docs.unshift(draft('未命名 '+n))
  sidebar(false)
  select(state.docs[0])
  editor.commands.focus()
}
$('#name').onclick = () => {
  if (doc.file) return save('md',true)
  ask('重命名草稿',doc.name,name => {
    const format = formatFor(name)
    doc.name = format || name.includes('.') ? name : name+(doc.name.match(/\.[^.]+$/)?.[0] || '')
    if (format && format.label !== doc.format) return setFormat(format.label)
    $('#name').textContent = doc.name
    sidebar(outline)
    persist()
  })
}
// 自动检测或用指定编码重新加载，保留用户取消时的草稿。
async function openFile(encoding,reopen=false,dropped) {
  try {
    const item = dropped ? await desktop.openDropped(dropped) : await desktop.open(reopen ? doc.id : undefined,encoding)
    if (!item) return
    const existing = state.docs.find(d => d.file === item.file)
    if (existing && existing.dirty && !confirm('从磁盘重新加载将替换本地草稿，继续吗？')) return select(existing)
    if (existing?.manualFormat) Object.assign(item,mode(existing.format),{manualFormat:true})
    if (existing) state.docs.splice(state.docs.indexOf(existing),1)
    state.docs.unshift(item)
    sidebar(false)
    select(item)
  } catch (error) {
    notify('打开失败，'+error.message.split('Error: ').pop())
  }
}
// 按系统拖入顺序依次打开文件。
desktop.onDrop(async files => {
  menu.hidden = true
  if (dialog.open) dialog.close()
  for (const file of files) await openFile(undefined,false,file)
})
$('#open').onclick = () => openFile()
const choices = ['UTF-8','GBK','GB18030','Big5','UTF-16LE','UTF-16BE','Windows-1252']
$('#open').title = '打开文件 Ctrl+O，右键指定编码'
$('#open').oncontextmenu = e => {
  e.preventDefault()
  popup(e.currentTarget,choices.map(key => ['以 '+key+' 打开…',null,() => openFile(key)]))
}
$('#encoding').onclick = e => {
  const options = doc.file && !doc.bom ? choices.map(key => ['以 '+(key === 'GBK' ? 'GBK / GB2312' : key)+' 重开',null,() => openFile(key,true)]) : []
  options.push(['另存为 UTF-8',Save,() => save('md',true,true)])
  popup(e.currentTarget,options)
}

// 等待图片和字体准备好再打印或构造 Word。
async function save(format,as=false,utf8=false) {
  const item = doc
  try {
    let data = item.md
    if (format !== 'md' && item.plain) {
      const pre = document.createElement('pre')
      pre.textContent = item.md
      $('article').replaceChildren(pre)
      data = format === 'docx' ? await word($('article')) : null
    } else if (format !== 'md') {
      visual()
      await document.fonts.ready
      await readyDiagrams()
      await Promise.all([...document.images].map(img => img.decode().catch(() => null)))
      if (item !== doc) return
      if (format === 'docx') data = await word($('.tiptap'))
      else data = null
    }
    const settings = {encoding:utf8?'UTF-8':item.encoding,bom:utf8?false:item.bom,eol:item.eol,mixed:item.mixed}
    const result = await desktop.save({id:item.id,name:item.name,data,format,as,example:item.example,settings})
    if (!result) return
    if (format === 'md') {
      const renamed = item.name !== result.name
      Object.assign(item,result,settings,{dirty:item.md !== data})
      const label = renamed && formatFor(item.name)?.label
      if (label && label !== item.format) {
        Object.assign(item,mode(label),{manualFormat:false})
        if (item === doc) select(item)
      }
      $('#encoding').textContent = (doc.encoding || 'UTF-8')+(doc.bom?' BOM':'')
      $('#name').textContent = doc.name
      sidebar(outline)
      persist()
    }
    notify('已保存 '+result.name)
  } catch (error) {
    console.error(error)
    notify('保存失败，'+error.message.split('Error: ').pop())
  }
}
$('#save').onclick = () => save('md')
$('#export').onclick = e => popup(e.currentTarget,[['Word 文档 (.docx)',FileType,() => save('docx')],['PDF 文档 (.pdf)',FileDown,() => save('pdf')],['文件另存为',Save,() => save('md',true)]])
$('#files').onclick = () => sidebar(false)
$('#outline').onclick = () => {visual(); sidebar(true)}
$('#collapse').onclick = $('#expand').onclick = () => document.body.classList.toggle('collapsed')
$('#focus').onclick = () => document.body.classList.toggle('focus')
for (const b of document.querySelectorAll('[data-theme]')) b.onclick = () => theme(b.dataset.theme)
media.onchange = () => theme(state.theme)
const controls = new Map()

// 同步工具栏选中状态和段落类型。
function highlight() {
  for (const [key,b] of controls) b.classList.toggle('active',editor.isActive(key))
  const level = editor.getAttributes('heading').level
  $('#heading span').textContent = level ? '标题 '+level : '正文'
}

// 统一处理编辑器选区和格式命令。
function tool(icon,title,command,key) {
  const b = button(title,icon,null,() => command(editor.chain().focus()).run())
  if (key) controls.set(key,b)
  $('#tools').append(b)
}
const bar = $('#tools')
bar.onmousedown = e => e.preventDefault()
tool(Undo2,'撤销 Ctrl+Z',c => c.undo())
tool(Redo2,'重做 Ctrl+Y',c => c.redo())
bar.append(document.createElement('b'))
const heading = button('段落样式',null,'正文',() => popup(heading,[0,1,2,3,4,5,6].map(level => [level?'标题 '+level:'正文',null,() => level ? editor.chain().focus().setHeading({level}).run() : editor.chain().focus().setParagraph().run()])))
heading.id = 'heading'
heading.append(createElement(ChevronDown))
bar.append(heading,document.createElement('b'))
tool(Bold,'粗体 Ctrl+B',c => c.toggleBold(),'bold')
tool(Italic,'斜体 Ctrl+I',c => c.toggleItalic(),'italic')
tool(Strikethrough,'删除线',c => c.toggleStrike(),'strike')
tool(Code,'行内代码',c => c.toggleCode(),'code')
bar.append(document.createElement('b'))
tool(List,'无序列表',c => c.toggleBulletList(),'bulletList')
tool(ListOrdered,'有序列表',c => c.toggleOrderedList(),'orderedList')
tool(ListTodo,'任务列表',c => c.toggleTaskList(),'taskList')
tool(TextQuote,'引用',c => c.toggleBlockquote(),'blockquote')
bar.append(document.createElement('b'))
bar.append(button('链接',Link,null,() => {
  if (editor.isActive('link')) return editor.chain().focus().extendMarkRange('link').unsetLink().run()
  ask('插入链接','https://',href => {
    if (!/^https?:\/\/.+/i.test(href)) return notify('请输入完整的网址')
    const c = editor.chain().focus()
    if (editor.state.selection.empty) c.insertContent({type:'text',text:href,marks:[{type:'link',attrs:{href}}]}).run()
    else c.setLink({href}).run()
  })
}))
bar.append(button('插入图片',Picture,null,() => $('#image').click()))
$('#image').onchange = e => {
  const file = e.target.files[0]
  if (!file) return
  const reader = new FileReader()
  reader.onload = () => editor.chain().focus().setImage({src:reader.result,alt:file.name}).run()
  reader.readAsDataURL(file)
  e.target.value = ''
}
bar.append(button('表格',Table,null,e => {
  if (!editor.isActive('table')) return editor.chain().focus().insertTable({rows:3,cols:3,withHeaderRow:true}).run()
  popup(e.currentTarget,[['添加行',Plus,() => editor.chain().focus().addRowAfter().run()],['添加列',Plus,() => editor.chain().focus().addColumnAfter().run()],['删除表格',Trash2,() => editor.chain().focus().deleteTable().run()]])
}))
tool(SquareCode,'代码块',c => c.toggleCodeBlock(),'codeBlock')
bar.append(button('插入 Mermaid 图表',Workflow,null,e => popup(e.currentTarget,templates.map(([title,text]) => [title,Workflow,() => editor.chain().focus().insertContent({type:'codeBlock',attrs:{language:'mermaid'},content:[{type:'text',text}]}).run()]))))
window.onkeydown = e => {
  if (moving || dialog.open) return
  if (e.key === 'Escape') {
    menu.hidden = true
    document.body.classList.remove('focus')
  }
  if (e.key === 'F11') {
    e.preventDefault()
    $('#focus').click()
  }
  if (!e.ctrlKey) return
  const key = e.key.toLowerCase()
  const id = {n:'new',o:'open',s:'save'}[key]
  if (!id) return
  e.preventDefault()
  if (key === 's' && e.shiftKey) save('md',true)
  else $('#'+id).click()
}
desktop.onClose(async () => {
  if (moving) return false
  if (!state || await persist() || confirm('草稿保存失败，仍要退出吗？')) return true
  if (!state.docs.length) {
    state.docs.push(doc)
    state.current = doc.id
  }
  return false
})
desktop.load().then(saved => {
  state = saved || {theme:'system',docs:[draft('京都漫行笔记',sample),draft('Markdown 速查表','# Markdown 速查表\n\n## 常用语法\n\n| 语法 | 用途 |\n| --- | --- |\n| # | 一级标题 |\n| > | 引用 |\n| - | 无序列表 |\n\n按 **Ctrl + /** 查看源码。'),draft('欢迎使用 MText','# 欢迎使用 MText\n\n输入井号和空格创建标题。使用左侧大纲快速跳转章节。\n\n## 快捷键\n\n- Ctrl + N 新建文档\n- Ctrl + O 打开文件\n- Ctrl + W 关闭当前文档\n- Ctrl + S 保存文件\n- Ctrl + Shift + S 另存为\n- F11 专注模式\n\n草稿自动存储在本机。点击顶部文件名重命名，右键侧栏文档移除草稿。')]}
  desktop.onReturn(items => {
    state.docs.push(...items)
    sidebar(outline)
    persist()
  })
  if (!state.docs.length) state.docs.push(draft('未命名'))
  select(state.docs.find(d => d.id === state.current) || state.docs[0])
  theme(state.theme)
  if (MTEXT_TEST) {
    require('./test').smoke({fileMode,openFile,save,persist,detach,doc:() => doc,change:changed,source:() => source})
  }
}).catch(error => notify('加载工作区失败，'+error.message))
