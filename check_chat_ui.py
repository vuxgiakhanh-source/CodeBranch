"""Run the real composer in an isolated WebView with no Python bridge."""
from pathlib import Path
import webview

def main():
    base=Path(__file__).parent
    html=(base/'index.html').read_text(encoding='utf8')
    js=(base/'app.js').read_text(encoding='utf8')
    start=js.index(" const toggle=q('#chat-toggle')")
    end=js.index(' if(window.initialChat)',start)
    page=html[html.index('<section id="codex-chat"'):html.index('</section>',html.index('<section id="codex-chat"'))]+'</section>'
    page=page.replace('aria-labelledby="chat-title" hidden','aria-labelledby="chat-title"')
    window=webview.create_window('Chat mock',html='<button id="chat-toggle"></button>'+page,hidden=True)
    checks=[]
    def run():
        try:
            window.evaluate_js("""(()=>{
            const q=s=>document.querySelector(s)
            let calls=0,finish
            const fake={pywebview:{api:{
                chat_models:async()=>({demo:'Demo'}),
                chat_send:()=>{calls++;return new Promise(r=>finish=r)},
                chat_history:async()=>({threadId:'fake',messages:[],pending:[]})
            }}}
            const window=fake
            """+js[start:end]+"""
            thread=draftThread='fake';blocked=false;send.disabled=false
            const enter=(opts={})=>input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',cancelable:true,...opts}))
            input.value='first'
            enter({shiftKey:true});enter({isComposing:true});enter({repeat:true})
            const ignored=calls===0
            enter()
            const immediate=messages.textContent.includes('first')&&!input.value&&!input.disabled
            input.value='second';enter()
            globalThis.probe={ignored,immediate,once:calls===1}
            finish({error:'busy'})
            globalThis.next=()=>{
              probe.kept=input.value==='second'&&!recover.hidden
              recover.click()
              probe.restored=input.value==='first'
              enter()
              input.value='new draft'
              finish({completed:true})
              globalThis.verify=()=>{probe.success=input.value==='new draft'&&calls===2&&!outgoing.size}
            }
            })()""")
            window.evaluate_js('next()')
            window.evaluate_js('verify();document.querySelector("#chat-reconnect").click()')
            window.evaluate_js('verify();probe.connected=!document.querySelector("#chat-reconnect").disabled && probe.success')
            checks.append(window.evaluate_js('probe'))
        finally:
            window.destroy()
    webview.start(run,gui='edgechromium')
    print(checks)
    assert checks and len(checks[0])==7 and all(checks[0].values())

if __name__=='__main__':
    main()
