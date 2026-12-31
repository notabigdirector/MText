import {readyDiagrams,templates} from './diagram'
import {undo} from '@codemirror/commands'

// 在隔离工作区驱动真实编辑器，覆盖导出、重载、拖入和关闭时保存。
export async function smoke({fileMode,openFile,save,persist,detach,doc,change,source}) {
  const {invoke} = window.__TAURI__.core
  const win = window.__TAURI__.window.getCurrentWindow()
  const $ = selector => document.querySelector(selector)
  const write = insert => source().dispatch({changes:{from:0,to:source().state.doc.length,insert}})
  const input = (name,value) => {
    const el = $('[name="'+name+'"]')
    el.value = value
    el.dispatchEvent(new Event('input',{bubbles:true}))
  }
  const choose = label => {
    $('#format').value = label
    $('#format').dispatchEvent(new Event('change'))
  }
  const check = (value,message) => { if (!value) throw Error(message) }
  const close = repeat => window.dispatchEvent(new KeyboardEvent('keydown',{key:'w',ctrlKey:true,repeat,cancelable:true}))
  try {
    if (win.label !== 'main') {
      if (!doc().md) {
        close(false)
        return
      }
      check(doc().md === '移交前的草稿' && document.querySelectorAll('#list button').length === 1,'独立窗口加载错误')
      change('独立窗口的修改')
      await win.close()
      return
    }
    check(await invoke('fixtures'),'测试目录不可用')
    for (const [name,label] of [['main.RS','Rust'],['test.tsx','TSX'],['数据.csv','CSV'],['list.yml','YAML'],['Dockerfile','Dockerfile'],['示例.py','Python'],['文档.tex','LaTeX']]) check(fileMode(name,'# 标题\n- a\n- b').format === label,name)
    for (const text of ['# 标题','标题\n===','- 第一项\n- 第二项','**重点**','[链接](https://example.org)','| 项 | 值 |\n| --- | --- |\n| A | B |','> 引用','~~~js\nconst x = 1\n~~~','- [ ] 任务']) check(!fileMode('笔记.txt',text).plain,text)
    for (const [name,text] of [['build.sh','#!/bin/sh\n# 构建\necho ok'],['config.ini','# 配置\nport=80'],['README','只有普通文本'],['main.py','# 注释\n\nprint(42)'],['list.yaml','- apple\n- orange']]) check(fileMode(name,text).plain,name)
    await $('article img').decode()
    if (!doc().file) {
      const previous = doc()
      $('#new').click()
      const current = doc()
      check(!close(true) && doc() === current,'长按 Ctrl+W 不应连续关闭文档')
      check(!close(false) && doc() === previous,'Ctrl+W 未关闭当前文档')
      for (const theme of ['light','dark','system']) {
        $('[data-theme="'+theme+'"]').click()
        check(document.documentElement.classList.contains('dark') === (theme === 'system' ? matchMedia('(prefers-color-scheme: dark)').matches : theme === 'dark'),theme)
      }
      const original = doc().md
      $('[title="插入 Mermaid 图表"]').click()
      $('#menu button').click()
      check(doc().md.includes('```mermaid\nflowchart LR'),'插入流程图失败')
      $('#source').click()
      write(templates.map(([,text]) => '~~~mermaid\n'+text+'\n~~~').join('\n\n')+'\n\n~~~mermaid\ninvalid\n~~~\n\n~~~js\nabc\n~~~')
      $('#source').click()
      await readyDiagrams()
      const diagrams = [...document.querySelectorAll('.diagram')]
      check(diagrams.length === templates.length+1,'图表数量错误')
      for (const entry of diagrams.slice(0,-1)) check(entry.querySelector('img')?.naturalWidth,entry.textContent)
      check($('.diagram img.gantt')?.naturalWidth >= 700,'甘特图过窄，日期刻度可能重叠')
      check(diagrams.at(-1).textContent.includes('无法渲染'),'错误提示缺失')
      check(diagrams.at(-1).querySelector('button').hidden,'错误图表不应允许导出')
      const before = doc().md
      for (const [i,entry] of diagrams.slice(0,-1).entries()) {
        const download = entry.querySelector('button')
        check(!download.hidden,'缺少图片导出按钮')
        await download.onclick()
        check($('#toast').textContent === '已保存 京都漫行笔记-图表'+(i+1)+'.png',$('#toast').textContent)
      }
      check(doc().md === before && !doc().file,'导出图片改变了文档')
      check($('pre code.language-js')?.textContent === 'abc','普通代码块错误')
      $('#source').click()
      write(original+'\n\n```mermaid\n'+templates[1][1]+'\n```\n\n```mermaid\n'+templates[4][1]+'\n```\n\n| 城市 | 日期 |\n| --- | --- |\n| 京都 | 周二 |')
      for (const format of ['docx','pdf','md']) {
        await save(format,true)
        check($('#toast').textContent.endsWith('.'+format),$('#toast').textContent)
      }
      check(await persist(),'无法保存工作区')
      location.reload()
      return
    }
    check($('article table').textContent.includes('周二'),'重载后表格错误')
    await readyDiagrams()
    check($('.diagram img')?.naturalWidth,'重载后时序图错误')
    await openFile(undefined,false,'图表.mmd')
    await readyDiagrams()
    check($('.mermaid-file img')?.naturalWidth && !$('.diagram pre').offsetHeight,'独立图表未显示')
    $('#find').click()
    input('search','结束')
    input('replace','完成')
    $('[name=one]').click()
    $('#source').click()
    await readyDiagrams()
    check(decodeURIComponent($('.diagram img').src).includes('完成'),'独立图表未更新')
    await save('md')
    const fenced = '```mermaid  \nflowchart TD\n  A --> B\n```\n\n```mermaid\nsequenceDiagram\n  A->>B: 你好\n```'
    $('#source').click()
    write(fenced)
    $('#source').click()
    await readyDiagrams()
    check(document.querySelectorAll('.mermaid-file .diagram img').length===2 && doc().md===fenced,'带围栏的独立图表解析错误')
    $('#new').click()
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain',fenced)
    $('.tiptap').dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}))
    await readyDiagrams()
    check(document.querySelectorAll('.diagram img').length===2 && doc().md.includes('```mermaid'),'粘贴图表失败')
    await openFile(undefined,false,'笔记.txt')
    check($('article h1').textContent==='中文标题','内容识别失败')
    await openFile(undefined,false,'示例.cpp')
    check($('#encoding').textContent==='GBK' && source().state.doc.toString()==='// 中文\n','GBK 读取失败')
    check($('#format').value === 'C++','C++ 识别失败')
    choose('Rust')
    check(doc().name === '示例.cpp' && doc().format === 'Rust','切换格式改变文件名')
    write(doc().md+'abc')
    await save('md')
    $('#new').click()
    choose('Python')
    check(doc().name.endsWith('.py'),'新草稿后缀错误')
    write('abc ABC abc')
    window.dispatchEvent(new KeyboardEvent('keydown',{key:'h',ctrlKey:true}))
    input('search','abc')
    check($('.find-panel output').textContent === '3 处','匹配计数错误')
    $('[name=case]').click()
    $('[name=next]').click()
    check(source().state.selection.main.from === 8,'下一处定位失败')
    $('[name=prev]').click()
    check(source().state.selection.main.from === 0,'上一处定位失败')
    input('replace','中文')
    $('[name=all]').click()
    check(doc().md === '中文 ABC 中文','全部替换失败')
    for (const option of $('#format').options) {
      if (!['Markdown','Mermaid'].includes(option.value)) choose(option.value)
    }
    undo(source())
    check(doc().md === 'abc ABC abc','撤销替换失败')
    input('search','不存在')
    check($('[name=all]').disabled,'无匹配时不应允许替换')
    $('#new').click()
    change('移交前的草稿')
    const count = document.querySelectorAll('#list button').length
    await detach(doc())
    check(document.querySelectorAll('#list button').length === count-1,'文档未移出')
    for (let i=0;i<100 && document.querySelectorAll('#list button').length<count;i++) await new Promise(resolve => setTimeout(resolve,100))
    $('#list button:last-child').click()
    check(doc().md === '独立窗口的修改','未收回独立窗口草稿')
    let returned
    const unlisten = await window.__TAURI__.event.listen('returned',e => returned = e.payload)
    $('#new').click()
    await detach(doc())
    for (let i=0;i<100 && !returned;i++) await new Promise(resolve => setTimeout(resolve,100))
    unlisten()
    check(returned?.length === 0,'Ctrl+W 关闭最后一篇文档后应关闭窗口且不回传草稿')
    $('#new').click()
    change('退出前的草稿')
    await invoke('report',{result:'OK'})
    await win.close()
  } catch (error) {
    await invoke('report',{result:String(error)+' '+error.stack})
    await win.destroy()
  }
}
