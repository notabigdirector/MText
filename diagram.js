import CodeBlock from '@tiptap/extension-code-block'

export const templates = [
  ['流程图','flowchart LR\n  A[开始] --> B{审核通过？}\n  B -->|是| C[完成]\n  B -->|否| D[修改]\n  D --> B'],
  ['时序图','sequenceDiagram\n  用户->>服务端: 发送请求\n  服务端-->>用户: 返回结果'],
  ['类图','classDiagram\n  Animal <|-- Cat\n  Animal : +String name\n  Cat : +meow()'],
  ['状态图','stateDiagram-v2\n  [*] --> 草稿\n  草稿 --> 已发布\n  已发布 --> [*]'],
  ['甘特图','gantt\n  title 项目计划\n  dateFormat YYYY-MM-DD\n  section 开发\n  设计 :a, 2026-01-01, 3d\n  实现 :after a, 5d'],
  ['饼图','pie title 任务进度\n  "已完成" : 70\n  "进行中" : 30']
]

let library
const pending = new Set()

// 首次遇到图表时加载随应用发布的脚本，禁用图表中的交互脚本。
function loadMermaid() {
  if (!library) library = new Promise((resolve,reject) => {
    const script = document.createElement('script')
    script.src = 'mermaid.min.js'
    script.onload = () => {
      const api = window.mermaid
      // 甘特图默认测量临时容器，在 flex 布局中只有 300px。按正文宽度排版后再随窗口缩放。
      api.initialize({startOnLoad:false,securityLevel:'strict',suppressErrorRendering:true,htmlLabels:false,fontFamily:'Microsoft YaHei, sans-serif',gantt:{useWidth:780,fontSize:13,sectionFontSize:13}})
      resolve(api)
    }
    script.onerror = () => reject(Error('无法加载 Mermaid'))
    document.head.append(script)
  })
  return library
}

// 将独立 SVG 作为图片显示，保留实际尺寸供 Word 和打印使用。
async function renderDiagram(source) {
  const api = await loadMermaid()
  const {svg} = await api.render('chart'+crypto.randomUUID(),source)
  const root = new DOMParser().parseFromString(svg,'image/svg+xml').documentElement
  const {width,height} = root.viewBox.baseVal
  if (width && height) {
    root.setAttribute('width',Math.ceil(width))
    root.setAttribute('height',Math.ceil(height))
    root.style.removeProperty('max-width')
  }
  const img = new Image()
  if (root.getAttribute('aria-roledescription') === 'gantt') img.className = 'gantt'
  img.alt = 'Mermaid 图表'
  img.src = 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(root))
  await img.decode()
  return img
}

// 使用完整图表尺寸绘制白底 PNG，大图按画布边长和像素预算等比缩小。
export function diagramPng(img) {
  const {naturalWidth:width,naturalHeight:height} = img
  const scale = Math.min(2,16384/width,16384/height,Math.sqrt(32000000/(width*height)))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1,Math.round(width*scale))
  canvas.height = Math.max(1,Math.round(height*scale))
  const context = canvas.getContext('2d')
  context.fillStyle = '#fff'
  context.fillRect(0,0,canvas.width,canvas.height)
  context.drawImage(img,0,0,canvas.width,canvas.height)
  const data = canvas.toDataURL('image/png').split(',')[1]
  if (!data) throw Error('无法生成图表图片')
  return data
}

// 导出前立即执行尚在等待输入结束的渲染。
export async function readyDiagrams() {
  await Promise.all([...pending].map(render => render()))
}

// 仅为 Mermaid 围栏附加预览，编辑、撤销和 Markdown 序列化仍使用代码块。
export const DiagramCode = CodeBlock.extend({
  // 每个代码块独立延迟渲染，丢弃过期结果。
  addNodeView() {
    return ({node}) => {
      if (!/^mermaid(\s|$)/i.test(node.attrs.language)) return null
      const dom = document.createElement('figure')
      const pre = document.createElement('pre')
      const contentDOM = document.createElement('code')
      const preview = document.createElement('figcaption')
      const download = document.createElement('button')
      download.contentEditable = 'false'
      download.textContent = '导出 PNG 图片'
      download.onclick = async () => {
        const img = preview.querySelector('img')
        if (!img || download.disabled) return
        download.disabled = true
        try {
          await this.options.exportImage(img)
        } finally {
          download.disabled = false
        }
      }
      dom.className = 'diagram'
      preview.contentEditable = 'false'
      pre.append(contentDOM)
      dom.append(pre,preview,download)
      let timer,render
      // 将当前源码加入待渲染列表，连续输入时只处理最后一次修改。
      function schedule(source) {
        download.hidden = true
        clearTimeout(timer)
        pending.delete(render)
        let task
        render = () => {
          clearTimeout(timer)
          if (!task) task = renderDiagram(source).then(img => {
            if (render !== current) return
            preview.replaceChildren(img)
            download.hidden = false
          }).catch(error => {
            if (render === current) preview.textContent = 'Mermaid 图表无法渲染\n'+error.message
          }).finally(() => pending.delete(current))
          return task
        }
        const current = render
        pending.add(render)
        timer = setTimeout(render,250)
      }
      schedule(node.textContent)
      return {
        dom,contentDOM,
        // 语言变化时交回默认代码块视图。
        update(next) {
          if (!node.sameMarkup(next)) return false
          if (!node.eq(next)) schedule(next.textContent)
          node = next
          return true
        },
        // 导出按钮不参与编辑器选区和鼠标事件处理。
        stopEvent(event) {
          return download.contains(event.target)
        },
        // 预览和导出按钮的更新不应触发文档编辑。
        ignoreMutation(mutation) {
          return preview.contains(mutation.target) || download.contains(mutation.target)
        },
        // 切换文档或删除图表时取消待处理的更新。
        destroy() {
          clearTimeout(timer)
          pending.delete(render)
          render = null
        }
      }
    }
  }
})
