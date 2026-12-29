import {Document,Packer,Paragraph,TextRun,ImageRun,ExternalHyperlink,Table,TableRow,TableCell,WidthType} from 'docx'

// 转换为嵌入式图片，使 Word 文件离开原目录仍可查看。
function picture(img) {
  try {
    if (!img.naturalWidth) throw Error()
    const scale = Math.min(1,590/img.naturalWidth,850/img.naturalHeight)
    const width = Math.round(img.naturalWidth*scale)
    const height = Math.round(img.naturalHeight*scale)
    const canvas = document.createElement('canvas')
    canvas.width = width*2
    canvas.height = height*2
    canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height)
    const data = Uint8Array.fromBase64(canvas.toDataURL().split(',')[1])
    return new ImageRun({data,type:'png',transformation:{width,height}})
  } catch {
    return new TextRun('[图片：'+(img.alt || img.src)+']')
  }
}

// 递归继承行内格式，跳过编辑器占位节点。
function inline(node,style={}) {
  if (node.nodeType === 3) return node.textContent.split('\n').map((text,i) => new TextRun({...style,text,break:i?1:0}))
  if (node.classList.contains('ProseMirror-trailingBreak')) return []
  const tag = node.tagName
  if (tag === 'IMG') return [picture(node)]
  if (tag === 'BR') return [new TextRun({break:1})]
  const formats = {STRONG:{bold:true},EM:{italics:true},S:{strike:true},U:{underline:{}},CODE:{font:'Consolas',size:20},A:{color:'147963',underline:{}}}
  const children = [...node.childNodes].flatMap(n => inline(n,{...style,...formats[tag]}))
  if (tag === 'A' && /^https?:/i.test(node.href)) return [new ExternalHyperlink({link:node.href,children})]
  return children
}

// 将块级元素映射为原生标题、段落和表格。
function blocks(root,depth=0) {
  const result = []
  for (const el of root.children) {
    const tag = el.tagName
    if (el.classList.contains('diagram')) {
      result.push(new Paragraph({children:inline(el.querySelector('img') || el.querySelector('pre'))}))
    } else if (tag === 'TABLE') {
      const rows = [...el.rows].map(row => new TableRow({children:[...row.cells].map(cell => new TableCell({children:blocks(cell),shading:cell.tagName === 'TH'?{fill:'EEF4F1'}:undefined}))}))
      result.push(new Table({rows,width:{size:100,type:WidthType.PERCENTAGE}}))
    } else if (tag === 'UL' || tag === 'OL') {
      let i = el.start || 1
      for (const li of el.children) {
        const prefix = li.hasAttribute('data-checked') ? (li.dataset.checked === 'true'?'☑ ':'☐ ') : tag === 'OL' ? i++ + '. ' : '• '
        const body = li.querySelector(':scope > div') || li
        result.push(new Paragraph({indent:{left:360*(depth+1)},children:[new TextRun(prefix),...inline(body.querySelector('p') || body)]}))
        for (const child of [...body.children].slice(1)) result.push(...blocks({children:[child]},depth+1))
      }
    } else if (tag === 'DIV' || tag === 'BLOCKQUOTE') {
      result.push(...blocks(el,depth+1))
    } else {
      const heading = /^H[1-6]$/.test(tag) ? 'Heading'+tag[1] : undefined
      const style = depth ? {color:'147963'} : {}
      const children = tag === 'HR' ? [new TextRun('────────────────────────')] : inline(el,style)
      result.push(new Paragraph({heading,children,indent:{left:depth*360},spacing:{before:heading?220:80,after:140,line:360}}))
    }
  }
  return result
}

// 构造带中文默认字体的可编辑 DOCX。
export async function word(root) {
  const styles = {default:{document:{run:{font:{ascii:'Calibri',eastAsia:'微软雅黑'},size:23}}}}
  const file = new Document({styles,sections:[{properties:{page:{margin:{top:1134,bottom:1134,left:1134,right:1134}}},children:blocks(root)}]})
  return new Uint8Array(await (await Packer.toBlob(file)).arrayBuffer())
}
