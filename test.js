// 在隔离工作区驱动真实编辑器，覆盖导出、重载、拖入和关闭时保存。
export async function smoke({fileMode,openFile,save,persist,doc,change}) {
  const {invoke} = window.__TAURI__.core
  const win = window.__TAURI__.window.getCurrentWindow()
  const $ = selector => document.querySelector(selector)
  const check = (value,message) => { if (!value) throw Error(message) }
  try {
    check(await invoke('fixtures'),'测试目录不可用')
    for (const text of ['# 标题','标题\n===','- 第一项\n- 第二项','**重点**','[链接](https://example.org)','| 项 | 值 |\n| --- | --- |\n| A | B |','> 引用','~~~js\nconst x = 1\n~~~','- [ ] 任务']) check(!fileMode('笔记.txt',text).plain,text)
    for (const [name,text] of [['build.sh','#!/bin/sh\n# 构建\necho ok'],['config.ini','# 配置\nport=80'],['README','只有普通文本'],['main.py','# 注释\n\nprint(42)'],['list.yaml','- apple\n- orange']]) check(fileMode(name,text).plain,name)
    await $('article img').decode()
    if (!doc().file) {
      for (const theme of ['light','dark','system']) {
        $('[data-theme="'+theme+'"]').click()
        check(document.documentElement.classList.contains('dark') === (theme === 'system' ? matchMedia('(prefers-color-scheme: dark)').matches : theme === 'dark'),theme)
      }
      $('#source').click()
      $('#raw').value+='\n\n| 城市 | 日期 |\n| --- | --- |\n| 京都 | 周二 |'
      $('#raw').dispatchEvent(new Event('input'))
      for (const format of ['docx','pdf','md']) {
        await save(format,true)
        check($('#toast').textContent.endsWith('.'+format),$('#toast').textContent)
      }
      check(await persist(),'无法保存工作区')
      location.reload()
      return
    }
    check($('article table').textContent.includes('周二'),'重载后表格错误')
    await openFile(undefined,false,'笔记.txt')
    check($('article h1').textContent==='中文标题','内容识别失败')
    await openFile(undefined,false,'示例.cpp')
    check($('#encoding').textContent==='GBK' && $('#raw').value==='// 中文\n','GBK 读取失败')
    $('#raw').value+='abc'
    $('#raw').dispatchEvent(new Event('input'))
    await save('md')
    $('#new').click()
    change('退出前的草稿')
    await invoke('report',{result:'OK'})
    await win.close()
  } catch (error) {
    await invoke('report',{result:String(error)+' '+error.stack})
    await win.destroy()
  }
}
