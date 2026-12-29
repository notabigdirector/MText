import {marked} from 'marked'
import {formatFor} from './formats'

// 仅检测解码后的开头，避免为大型日志解析整份 Markdown。
function looksLikeMarkdown(name,text) {
  const sample = text.slice(0,65536).replace(/^---[ \t]*\n[\s\S]*?\n(?:---|\.\.\.)[ \t]*\n/,'').trimEnd()
  if (!sample || /^(?:#!|<\?xml|<!doctype\s+html|<html\b)/i.test(sample.trimStart())) return false
  const source = /(?:\.(?:py|rb|sh|bash|zsh|ps1|pl|php|r|toml|ini|cfg|conf|properties|ya?ml|env|json|xml|html?|css|[cm]?[jt]sx?|[ch](?:pp|xx)?|cs|go|rs|java|sql)|^(?:Makefile|Dockerfile|\.gitignore))$/i.test(name)
  const tokens = marked.lexer(sample,{gfm:true,silent:true})
  let heading = false
  let paragraph = false
  let list = false
  let formatted = false
  let distinctive = false
  let codeLike = false
  for (const token of tokens) {
    if (token.type === 'code' && /^ {0,3}(?:`{3,}|~{3,})/.test(token.raw)) {
      distinctive = true
      continue
    }
    if (token.type === 'table' || token.type === 'blockquote') distinctive = true
    if (token.type === 'heading') heading = true
    if (token.type === 'list') {
      list ||= token.items.length >= 2
      distinctive ||= token.items.some(item => item.task)
    }
    if (token.type !== 'paragraph' && token.type !== 'heading') continue
    if (token.type === 'paragraph') {
      codeLike ||= /^[ \t]*(?:[\w.-]+\s*=|\[[\w.-]+\]\s*$|(?:def|import|from|class|function|const|let|var|echo|export)\s+|[\w.]+\s*\(.*\)\s*;?\s*$|\/\/|\/\*)/m.test(token.raw)
      paragraph = true
    }
    formatted ||= token.tokens.some(t => ['strong','del','codespan','em','image'].includes(t.type) || (t.type === 'link' && t.raw.startsWith('[')))
  }
  if (distinctive || (heading && (list || formatted))) return true
  if (codeLike) return false
  if (source) return heading && paragraph && /^ {0,3}#{1,6}\s+[^\n]+\n[ \t]*\n/m.test(sample)
  return heading || list || formatted
}

// 已知代码和数据格式优先，避免把注释或数组识别为 Markdown。
export function fileMode(name,text) {
  const label = formatFor(name)?.label
  if (label && label !== '纯文本') return mode(label)
  return mode(looksLikeMarkdown(name,text) ? 'Markdown' : '纯文本')
}

// 只切换编辑方式，不改写文件内容或编码。
export function mode(format) {
  return {format,plain:format !== 'Markdown' && format !== 'Mermaid',mermaid:format === 'Mermaid'}
}
