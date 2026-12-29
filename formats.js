import {StreamLanguage} from '@codemirror/language'
import {javascript} from '@codemirror/lang-javascript'
import {python} from '@codemirror/lang-python'
import {rust} from '@codemirror/lang-rust'
import {cpp} from '@codemirror/lang-cpp'
import {java} from '@codemirror/lang-java'
import {go} from '@codemirror/lang-go'
import {php} from '@codemirror/lang-php'
import {html} from '@codemirror/lang-html'
import {css} from '@codemirror/lang-css'
import {json} from '@codemirror/lang-json'
import {xml} from '@codemirror/lang-xml'
import {yaml} from '@codemirror/lang-yaml'
import {sql} from '@codemirror/lang-sql'
import {markdown} from '@codemirror/lang-markdown'
import {c,csharp,kotlin} from '@codemirror/legacy-modes/mode/clike'
import {shell} from '@codemirror/legacy-modes/mode/shell'
import {powerShell} from '@codemirror/legacy-modes/mode/powershell'
import {toml} from '@codemirror/legacy-modes/mode/toml'
import {properties} from '@codemirror/legacy-modes/mode/properties'
import {stex} from '@codemirror/legacy-modes/mode/stex'
import {ruby} from '@codemirror/legacy-modes/mode/ruby'
import {lua} from '@codemirror/legacy-modes/mode/lua'
import {dockerFile} from '@codemirror/legacy-modes/mode/dockerfile'
import {diff} from '@codemirror/legacy-modes/mode/diff'

// 用两种颜色交替标记字段，双引号内的分隔符属于字段内容。
function delimited(separator) {
  return StreamLanguage.define({
    // 引号状态可跨行延续。
    startState() { return {quoted:false,odd:false} },
    // 连续两个双引号会切换两次，保持原来的引号状态。
    token(stream,state) {
      if (stream.sol() && !state.quoted) state.odd = false
      if (!state.quoted && stream.eat(separator)) {
        state.odd = !state.odd
        return 'punctuation'
      }
      while (!stream.eol() && (state.quoted || stream.peek() !== separator)) {
        if (stream.next() === '"') state.quoted = !state.quoted
      }
      return state.odd ? 'string' : 'number'
    }
  })
}

// 每组首个后缀也是新草稿的默认后缀。
const stream = parser => () => StreamLanguage.define(parser)
export const formats = [
  ['Markdown','md markdown mdown mkd mdwn',markdown],
  ['纯文本','txt text'],
  ['Mermaid','mmd mermaid'],
  ['CSV','csv',() => delimited(',')],
  ['TSV','tsv',() => delimited('\t')],
  ['LaTeX','tex latex sty',stream(stex)],
  ['日志','log'],
  ['HTML','html htm',html],
  ['XML','xml svg xhtml xsd plist',xml],
  ['JSON','json jsonc jsonl geojson',json],
  ['YAML','yaml yml',yaml],
  ['TOML','toml',stream(toml)],
  ['INI','ini cfg conf properties env',stream(properties)],
  ['C','c h',stream(c)],
  ['C++','cpp cc cxx hpp hxx hh',cpp],
  ['C#','cs csx',stream(csharp)],
  ['CSS','css',css],
  ['Dockerfile','dockerfile',stream(dockerFile)],
  ['Go','go',go],
  ['Java','java',java],
  ['JavaScript','js mjs cjs jsx',() => javascript({jsx:true})],
  ['TypeScript','ts mts cts',() => javascript({typescript:true})],
  ['TSX','tsx',() => javascript({typescript:true,jsx:true})],
  ['Kotlin','kt kts',stream(kotlin)],
  ['Lua','lua',stream(lua)],
  ['PHP','php phtml',php],
  ['PowerShell','ps1 psm1 psd1',stream(powerShell)],
  ['Python','py pyw pyi',python],
  ['Ruby','rb',stream(ruby)],
  ['Rust','rs',rust],
  ['Shell','sh bash zsh bashrc zshrc',stream(shell)],
  ['SQL','sql',sql],
  ['Diff','diff patch',stream(diff)]
].map(([label,suffixes,language]) => ({label,extensions:suffixes.split(' '),language}))

// 不把普通无后缀文件名当作扩展名。
export function formatFor(name) {
  const lower = name.toLowerCase()
  if (!lower.includes('.') && lower !== 'dockerfile') return
  const ext = lower.slice(lower.lastIndexOf('.')+1)
  return formats.find(f => f.extensions.includes(ext))
}
