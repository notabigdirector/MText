import {Compartment,EditorState} from '@codemirror/state'
import {EditorView,keymap,lineNumbers,highlightActiveLine,drawSelection} from '@codemirror/view'
import {defaultKeymap,history,historyKeymap,insertTab,indentLess} from '@codemirror/commands'
import {bracketMatching,indentOnInput,indentUnit,syntaxHighlighting,HighlightStyle} from '@codemirror/language'
import {closeBrackets,closeBracketsKeymap} from '@codemirror/autocomplete'
import {tags} from '@lezer/highlight'
import {search,searchKeymap,SearchQuery,setSearchQuery,getSearchQuery,findNext,findPrevious,replaceNext,replaceAll,closeSearchPanel} from '@codemirror/search'
import {formats} from './formats'

const colors = HighlightStyle.define([
  {tag:[tags.keyword,tags.modifier,tags.controlKeyword],color:'var(--keyword)'},
  {tag:[tags.string,tags.attributeValue,tags.regexp],color:'var(--accent)'},
  {tag:[tags.number,tags.bool,tags.null,tags.atom],color:'var(--number)'},
  {tag:[tags.typeName,tags.tagName,tags.propertyName,tags.attributeName,tags.function(tags.variableName)],color:'var(--symbol)'},
  {tag:tags.comment,color:'var(--muted)',fontStyle:'italic'},
  {tag:tags.heading,color:'var(--symbol)',fontWeight:'bold'},
  {tag:tags.strong,fontWeight:'bold'},
  {tag:tags.emphasis,fontStyle:'italic'},
  {tag:tags.link,textDecoration:'underline'}
])

// 查找和替换共用同一查询，按字面匹配反斜杠和替换内容。
function searchPanel(view) {
  const dom = document.querySelector('#search-panel').content.firstElementChild.cloneNode(true)
  const field = name => dom.querySelector('[name="'+name+'"]')
  const query = getSearchQuery(view.state)
  field('search').value = query.search
  field('replace').value = query.replace
  field('case').checked = query.caseSensitive
  field('word').checked = query.wholeWord
  dom.oninput = e => {
    const next = new SearchQuery({search:field('search').value,replace:field('replace').value,caseSensitive:field('case').checked,wholeWord:field('word').checked,literal:true})
    view.dispatch({effects:setSearchQuery.of(next)})
    if (!next.valid || e.target === field('replace')) return
    const start = view.state.selection.main.from
    let cursor = next.getCursor(view.state,start).next()
    if (cursor.done && start) cursor = next.getCursor(view.state).next()
    if (!cursor.done) view.dispatch({selection:{anchor:cursor.value.from,head:cursor.value.to},scrollIntoView:true})
  }
  for (const [name,action] of Object.entries({prev:findPrevious,next:findNext,one:replaceNext,all:replaceAll,close:closeSearchPanel})) {
    field(name).onclick = () => action(view)
  }
  dom.onkeydown = e => {
    if (e.isComposing) return
    if (e.key === 'Escape') closeSearchPanel(view)
    else if (e.key === 'Enter' && e.target === field('replace')) replaceNext(view)
    else if (e.key === 'F3' || (e.key === 'Enter' && e.target === field('search'))) (e.shiftKey ? findPrevious : findNext)(view)
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  // 限制大文件中的计数工作量，跳转与替换仍处理全文。
  const count = () => {
    const current = getSearchQuery(view.state)
    let total = 0
    if (current.valid) {
      for (const match of current.getCursor(view.state)) {
        if (++total > 9999) break
      }
    }
    dom.querySelector('output').textContent = !current.valid ? '' : total > 9999 ? '9999+ 处' : total+' 处'
    for (const name of ['prev','next','one','all']) field(name).disabled = !total
  }
  return {dom,top:true,mount:() => {
    count()
    field('search').select()
  },update:u => {
    const before = getSearchQuery(u.startState)
    const after = getSearchQuery(u.state)
    if (before.search !== after.search) field('search').value = after.search
    if (before.replace !== after.replace) field('replace').value = after.replace
    if (u.docChanged || before !== after) count()
  }}
}

const syntax = new Compartment()

// 按格式装入高亮与缩进规则，表格和日志不自动补括号。
function extensions(format) {
  const language = formats.find(f => f.label === format)?.language
  const prose = ['纯文本','Markdown','日志','LaTeX'].includes(format)
  return [
    prose ? EditorView.lineWrapping : [],
    prose || ['CSV','TSV'].includes(format) ? [] : [bracketMatching(),closeBrackets(),indentOnInput(),keymap.of(closeBracketsKeymap)],
    language ? [language(),syntaxHighlighting(colors)] : []
  ]
}

// 只替换语言配置，保留选区、查找面板和撤销记录。
export function changeSyntax(view,format) {
  view.dispatch({effects:syntax.reconfigure(extensions(format))})
}

// 每次切换文档建立独立历史，纯文本保留自动换行和制表符。
export function createSource(parent,item,changed) {
  return new EditorView({parent,doc:item.md,extensions:[
    history(),drawSelection(),lineNumbers(),highlightActiveLine(),
    search({createPanel:searchPanel,literal:true}),
    EditorState.tabSize.of(4),indentUnit.of('\t'),
    EditorView.contentAttributes.of({spellcheck:'false','aria-label':'源码编辑区'}),
    syntax.of(extensions(item.format)),
    keymap.of([...searchKeymap,{key:'Tab',run:insertTab,shift:indentLess},...defaultKeymap,...historyKeymap]),
    EditorView.updateListener.of(update => {
      if (update.docChanged) changed(update.state.doc.toString())
    })
  ]})
}
