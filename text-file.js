const iconv = require('iconv-lite')
const chardet = require('chardet')
const {marked} = require('marked')
const marks = {'UTF-8':'efbbbf','UTF-16LE':'fffe','UTF-16BE':'feff'}
const encodings = [...Object.keys(marks),'GBK','GB18030','Big5','Windows-1252']

// 只接受能逐字节往返的解码，排除替换字符和不完整的多字节序列。
function candidate(bytes,encoding) {
  const text = iconv.decode(bytes,encoding,{stripBOM:false})
  if (iconv.encode(text,encoding).equals(bytes)) return text
}

// 短文本常不足以统计识别，在简繁编码均可往返时比较常用字。
function score(text) {
  const common = text.match(/[的一是不了在人有我他这這个個们們中来來上大为為和国國地到以说說时時要就出会會可也你对對生能而子那得于於着著下自之年过過发發后後作里裡用道行所然家种種事成方多去法学學经經好小心前面天日文字符简簡繁体體测试測試注释註釋编码編碼档檔案件数据數據配设設置输入輸開开关關名称稱值目录錄，。；、：！？]/g)
  const unusual = text.match(/[\p{Co}\p{Script=Hiragana}\p{Script=Katakana}]/gu)
  return (common?.length || 0) - (unusual?.length || 0)
}

// 识别无 BOM 的 UTF-16 源码，其中 ASCII 的高字节集中在同一侧。
function wideEncoding(bytes) {
  if (bytes.length % 2 || !bytes.length) return
  const sample = bytes.subarray(0,8192)
  const zeros = [0,0]
  for (let i=0;i<sample.length;i++) if (!sample[i]) zeros[i%2]++
  if (Math.max(...zeros) < sample.length/10 || Math.min(...zeros) > Math.max(...zeros)/5) return
  return zeros[1] > zeros[0] ? 'UTF-16LE' : 'UTF-16BE'
}

// 优先采用明确标记和 UTF-8，再按中文文本选择兼容编码。
function detect(bytes) {
  const wide = wideEncoding(bytes)
  if (wide) return wide
  if (bytes.includes(0)) throw Error('疑似二进制文件，无法作为文本打开')
  if (candidate(bytes,'UTF-8') !== undefined) return 'UTF-8'
  const gb = candidate(bytes,'GBK')
  const big = candidate(bytes,'Big5')
  if (big !== undefined && gb !== undefined) {
    const sample = bytes.subarray(0,32768)
    const guess = chardet.analyse(sample)[0]
    if (guess?.name === 'Big5' && guess.confidence >= 50) return 'Big5'
    return score(big.slice(0,32768)) > score(gb.slice(0,32768)) ? 'Big5' : 'GBK'
  }
  if (gb !== undefined) return 'GBK'
  if (candidate(bytes,'GB18030') !== undefined) return 'GB18030'
  if (big !== undefined) return 'Big5'
  return 'Windows-1252'
}

// 规范编辑器内部换行，单独记录磁盘换行和 BOM。
function decodeFile(buffer,requested) {
  const signature = buffer.subarray(0,4).toString('hex')
  if (['89504e47','504b0304','7f454c46','25504446','ffd8ffdb','ffd8ffe0','ffd8ffe1','47494638','d0cf11e0'].includes(signature)) throw Error('疑似二进制文件，无法作为文本打开')
  const marked = Object.keys(marks).find(key => signature.startsWith(marks[key]))
  const bytes = marked ? buffer.subarray(marks[marked].length/2) : buffer
  const encoding = requested || marked || detect(bytes)
  if (!encodings.includes(encoding) || (marked && marked !== encoding)) throw Error('编码与文件标记不符')
  const text = candidate(bytes,encoding)
  if (text === undefined) throw Error('无法按所选编码无损读取')
  if (text.includes('\0') || /[\x01-\x06\x0e-\x1a\x1c-\x1f]/.test(text.slice(0,8192)) && (text.match(/[\x01-\x06\x0e-\x1a\x1c-\x1f]/g)?.length || 0) > text.length/50) throw Error('疑似二进制文件，无法作为文本打开')
  const endings = text.match(/\r\n?|\n/g) || []
  const eol = endings[0] || '\r\n'
  const mixed = endings.some(value => value !== eol) ? endings : undefined
  return {md:text.replace(/\r\n?/g,'\n'),encoding,bom:!!marked,eol,mixed}
}

// 写入前反向校验每个字符，阻止旧编码把新增字符静默改为问号。
function encodeFile(md,{encoding='UTF-8',bom=false,eol='\n',mixed}={}) {
  if (!encodings.includes(encoding)) throw Error('不支持的编码')
  let line = 0
  const text = md.replace(/\r\n?|\n/g,() => mixed?.[line++] || eol)
  const bytes = iconv.encode(text,encoding)
  if (iconv.decode(bytes,encoding,{stripBOM:false}) !== text) throw Error('当前编码无法保存部分字符，请另存为 UTF-8')
  if (bom && marks[encoding]) return Buffer.concat([Buffer.from(marks[encoding],'hex'),bytes])
  return bytes
}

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

// 标准 Markdown 后缀始终使用富文本编辑，其余文件保留纯文本切换入口。
function fileMode(name,text) {
  if (/\.(md|markdown|mdown|mkd|mdwn)$/i.test(name)) return {plain:false}
  const markdown = looksLikeMarkdown(name,text)
  return {plain:!markdown,fromText:markdown}
}

module.exports = {decodeFile,encodeFile,fileMode}
