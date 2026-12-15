"""CodeBranch for Windows. The UI talks directly to the local indexer."""
import ctypes
import os
import re
import sys
import threading
import traceback
from pathlib import Path

import server
from codex_chat import send_selection, available_models, watch_chat, project_threads


def page():
    html = (server.HOME / 'index.html').read_text(encoding='utf-8')
    if testing:
        html = html.replace('<body>',"""<body><script>
        window.testErrors=[];
        window.onerror=message=>testErrors.push(String(message));
        console.error=(...messages)=>testErrors.push(messages.join(' ').slice(0,180));
        </script>""")
    css = (server.HOME / 'flow.css').read_text(encoding='utf-8')
    bundle = (server.HOME / 'flow.js').read_text(encoding='utf-8')
    html = html.replace('<link rel="stylesheet" href="/flow.css">','<style>'+css+'</style>')
    html = html.replace('<script src="/flow.js"></script>','<script>'+bundle+'</script>')
    js = (server.HOME / 'app.js').read_text(encoding='utf-8')
    if '--run' in sys.argv:
        import json
        run=sys.argv[sys.argv.index('--run')+1]
        if len(run)==24 and all(c in 'abcdef0123456789' for c in run):
            js='window.initialRun='+json.dumps(run)+';'+js
    if '--chat' in sys.argv:
        js='window.initialChat=true;'+js
    return html.replace('<script src="/app.js"></script>',
                        '<script>window.codeBranchDesktop=true;\n' + js + '\n</script>')


class DesktopAPI:
    def business_flows(self, project, previous=None):
        import json, subprocess
        state = server.snapshot
        if not state or state['project']['key'] != project:
            return {'error': 'Dự án đã thay đổi. Hãy mở lại sơ đồ.'}
        try:
            import hashlib
            base = Path(state['project']['root'])
            def git(*args):
                return subprocess.run(['git', *args], cwd=base, capture_output=True,
                    creationflags=subprocess.CREATE_NO_WINDOW, timeout=6, check=True).stdout
            files = git('ls-files','-z','--cached','--others','--exclude-standard','--','*.tsx','*.jsx','*.ts','*.js')
            if not files:
                return {'flows': []}
            stamp = hashlib.sha256(git('rev-parse','HEAD') + files)
            for entry in files.split(b'\0'):
                if entry:
                    try:
                        stat = (base / os.fsdecode(entry)).stat()
                        stamp.update(f'{stat.st_mtime_ns}:{stat.st_size};'.encode())
                    except OSError:
                        stamp.update(b'missing')
            version = stamp.hexdigest()
            if previous == version:
                return {'unchanged': True}
            result = subprocess.run(['node', str(server.HOME / 'business.cjs')],
                cwd=state['project']['root'], capture_output=True, timeout=45,
                creationflags=subprocess.CREATE_NO_WINDOW, check=True)
            return {'flows': json.loads(result.stdout), 'version': version}
        except (OSError, ValueError, subprocess.SubprocessError):
            return {'error': 'Không đọc được mã. Kiểm tra Git, Node.js và lịch sử dự án.'}

    def sidebar_width(self, width=None):
        path = storage / 'sidebar-width.txt'
        try:
            if width is None:
                width = int(path.read_text(encoding='ascii'))
            elif type(width) is int and 260 <= width <= 800:
                path.write_text(str(width), encoding='ascii')
            return width if type(width) is int and 260 <= width <= 800 else 320
        except (ValueError, OSError):
            return 320

    def revisions(self, project, version, position):
        state = server.snapshot
        if (not state or state['project']['key'] != project or version != state['index']['version']
                or type(position) is not int or not 0 <= position < len(state['index']['rows']) or not state.get('history')):
            return []
        file, name, _, _, owner = state['index']['rows'][position]
        return state['history'].revisions(file, owner, name)

    def source_lines(self, version, position):
        import ast
        state = server.snapshot
        if not state or version != state['index']['version'] or type(position) is not int:
            return None
        if not 0 <= position < len(state['functions']):
            return None
        fn = state['functions'][position]
        import hashlib
        project = state['project']
        base = (Path(project['root']) / project['prefix']).resolve()
        path = (base / state['index']['rows'][position][0]).resolve()
        if not path.is_relative_to(base):
            return None
        try:
            raw = path.read_bytes()
            if hashlib.sha256(raw).hexdigest() != state['index']['versions'].get(state['index']['rows'][position][0]):
                return None
            source = raw.decode('utf-8-sig')
            if isinstance(fn, dict):
                return source.splitlines()[fn['start']-1:fn['end']]
            match = next((n for n in ast.walk(ast.parse(source)) if type(n) is type(fn)
                          and n.name == fn.name and n.lineno == fn.lineno), None)
            if match:
                return source.splitlines()[match.lineno-1:match.end_lineno]
        except (OSError, SyntaxError, UnicodeError):
            return None

    def indexed_code(self, version, position):
        import ast
        state = server.snapshot
        if not state or version != state['index']['version'] or not isinstance(position, int):
            return None
        if not 0 <= position < len(state['functions']):
            return None
        fn = state['functions'][position]
        if not isinstance(fn, (ast.FunctionDef, ast.AsyncFunctionDef)):
            return None
        return ast.unparse(fn)

    def read(self, path):
        return server.read_api(path)

    def select_project(self, key):
        if key != 'auto' and key not in server.projects:
            return False
        server.requested = None if key == 'auto' else key
        return True

    def reload_window(self):
        window.load_html(page())

    def chat_options(self):
        snapshot = server.snapshot
        return project_threads(snapshot['project']['root'])

    def chat_history(self, expected=None, cursor=None):
        snapshot = server.snapshot
        thread = snapshot.get('chatThread')
        if expected and expected in project_threads(snapshot['project']['root']):
            thread = expected
        if not thread:
            return {'error': 'Chưa nhận diện được phiên Codex của dự án này.'}
        if expected and expected != thread:
            return {'error': 'Dự án đã chuyển sang phiên Codex khác. Mở lại bảng Chat để xem phiên mới.'}
        return watch_chat(snapshot['project']['root'], thread, cursor)

    def chat_models(self):
        return available_models(server.snapshot['project']['root'])

    def chat_files(self):
        paths = window.create_file_dialog(webview.FileDialog.OPEN, allow_multiple=True)
        return list(paths or [])

    def chat_send(self, thread, message, model='', files=None):
        snapshot = server.snapshot
        if not thread or (thread != snapshot.get('chatThread') and thread not in project_threads(snapshot['project']['root'])):
            return {'error': 'Phiên Codex đã thay đổi. Mở lại bảng Chat trước khi gửi.'}
        if not re.fullmatch(r'[0-9a-fA-F-]{36}',thread) or not isinstance(model,str):
            return {'error':'Phiên hoặc model không hợp lệ.'}
        if files and any(not isinstance(f,str) or not Path(f).is_absolute() or not Path(f).is_file() for f in files):
            return {'error':'Một tệp đã chọn không còn khả dụng.'}
        return send_selection(snapshot['project']['root'], thread, message, model, files)

    def chat_open(self, thread):
        snapshot = server.snapshot
        if (not isinstance(thread, str) or (thread != snapshot.get('chatThread') and thread not in project_threads(snapshot['project']['root']))
                or not re.fullmatch(r'[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}', thread)):
            return False
        try:
            os.startfile('codex://threads/' + thread)
        except OSError:
            return False
        return True


def smoke_test():
    import time
    try:
        for _ in range(24):
            time.sleep(.5)
            ok = window.evaluate_js("Boolean(document.querySelector('.react-flow__node button') && document.querySelector('#repo').options.length && window.pywebview.api)")
            if ok:
                if not window.evaluate_js("""(()=>{
                    const field=document.querySelector('.field')
                    const sidebar=document.querySelector('#collapse')
                    const inspector=document.querySelector('#toggle-inspector')
                    const journal=document.querySelector('#return')
                    const start=[field.clientWidth,field.clientHeight]
                    if([sidebar,inspector,journal].some(button=>button.getAttribute('aria-expanded')!=='false'))return false
                    sidebar.click()
                    if(field.clientWidth>=start[0])return false
                    sidebar.click()
                    inspector.click()
                    if(field.clientWidth>=start[0])return false
                    inspector.click()
                    journal.click()
                    if(field.clientHeight>=start[1])return false
                    journal.click()
                    return field.clientWidth===start[0]&&field.clientHeight===start[1]
                })()"""):
                    raise RuntimeError('Graph-first layout or panel controls failed')
                if not window.evaluate_js("""(()=>{
                    const guide=document.querySelector('#guide')
                    if(!document.querySelector('#stream').classList.contains('on'))return false
                    document.querySelector('#help').click()
                    if(!guide.open)return false
                    if(testsAfter({agent:'A',time:1},[],[{agent:'B',test:'pytest',time:new Date(2000).toISOString()}]).length)return false
                    guide.querySelector('[data-go="tests"]').click()
                    const ok=!guide.open && document.querySelector('[data-journal="tests"]').getAttribute('aria-pressed')==='true'
                    document.querySelector('[data-journal="progress"]').click()
                    return ok
                })()"""):
                    raise RuntimeError('Guide navigation failed')
                if server.snapshot.get('runs'):
                    window.evaluate_js("document.querySelector('#history-list button').click()")
                    for _ in range(20):
                        time.sleep(.1)
                        if window.evaluate_js("Boolean(window.runSnapshot()?.project)"):
                            break
                    if not window.evaluate_js("""(()=>{
                        const state=window.runSnapshot()
                        return !!state&&state.project===projectKey&&journalState===state&&
                           new Set([...state.events,...state.changes].map(e=>e.run)).size===1
                    })()"""):
                        raise RuntimeError('Stored run not isolated in journal')
                    window.evaluate_js("document.querySelector('#stream').click()")
                if not window.evaluate_js("""(()=>{
                    document.querySelector('#stream').click()
                    const send=(n,agent)=>window.syncTrace({agents:['A','B'],session:'sync',changes:[],events:[
                        {agent,id:'same',run:agent,task:'task',label:'Đọc tệp',time:n,file:agent+'.py',state:'Đã phản hồi'}
                    ]})
                    const summary=()=>document.querySelector('#trace-summary').textContent
                    send(1,'A')
                    for(const b of document.querySelectorAll('#run-layers button')){
                        b.click()
                        if(!summary().includes('A.py'))return false
                    }
                    send(2,'B')
                    if(!summary().includes('B.py'))return false
                    document.querySelector('#pause-flow').click()
                    send(3,'A')
                    if(!summary().includes('B.py'))return false
                    document.querySelector('#resume-live').click()
                    const ok=summary().includes('A.py')
                    document.querySelector('#stream').click()
                    return ok
                })()"""):
                    raise RuntimeError('Live selection did not follow or preserve focus across layers')
                window.evaluate_js("""(()=>{
                    const child='Codex › Nova'
                    window.syncTrace({agents:['Codex',child,'Claude Code · demo'],session:'test',changes:[],events:[
                      {id:'two',label:'Chạy kiểm thử',test:'npm test',state:'Đã phản hồi',exit:1,agent:'Claude Code · demo',time:new Date(Date.now()-2000).toISOString()},
                      {id:'one',label:'Đọc tệp',state:'Đã gọi',agent:child,time:new Date().toISOString(),file:'example.ts'}
                    ]})
                    document.querySelector('#levels button:last-of-type').click()
                })()""")
                time.sleep(.35)
                if not window.evaluate_js("""(()=>{
                    const cards=[...document.querySelectorAll('.trace')]
                    const file=cards.find(b=>b.textContent.includes('example.ts'))
                    if(!file||!cards.some(b=>b.textContent.includes('Nova'))||!document.querySelector('.react-flow__edge circle'))return false
                    const claude=cards.find(b=>b.textContent.includes('Claude Code'))
                    if(!claude||!document.querySelector('aside .meaning'))return false
                    claude.click()
                    if(!document.querySelector('aside .meaning').textContent.includes('npm test'))return false
                    file.click()
                    return document.querySelector('aside').textContent.includes('Nova') &&
                      document.querySelector('aside .meaning').textContent.includes('example.ts')
                })()"""):
                    raise RuntimeError('Agent tree, file detail or active edge failed')
                if not window.evaluate_js("""(()=>{
                    const panel=document.querySelector('#alternate')
                    const tabs=document.querySelectorAll('#flow-tabs [data-view]:not([data-view="graph"])')
                    if(tabs.length!==4)return false
                    for(const b of tabs){
                        b.click()
                        if(panel.hidden||!panel.textContent||document.querySelector('.field').hidden||!b.classList.contains('on'))return false
                    }
                    document.querySelector('[data-view="graph"]').click()
                    if(!panel.hidden)return false
                    window.explainLog({action:'Sửa',agent:'Codex',name:'sample',file:'example.ts',time:Date.now()/1000,
                       reasons:['Đổi kết quả'],diff:['--- Trước','+++ Sau','@@ -4,1 +4,1 @@','-old','+new'].join(String.fromCharCode(10))})
                    if(document.querySelector('aside pre'))return false
                    document.querySelector('aside .diff-summary').click()
                    const dialog=document.querySelector('#comparison')
                    const ok=dialog.open&&dialog.querySelector('.diff-add').textContent.includes('new')&&dialog.querySelector('.diff-remove').textContent.includes('old')
                    dialog.close()
                    return ok
                })()"""):
                    raise RuntimeError('Tab explanations or comparison dialog failed')
                window.evaluate_js("document.querySelector('#home').click()")
                time.sleep(.4)
                layout_ok = window.evaluate_js("""(()=>{
                    const cards=[...document.querySelectorAll('.branch-card')].map(b=>b.getBoundingClientRect())
                    const area=document.querySelector('.field').getBoundingClientRect()
                    return cards.length>2 && cards.some(r=>r.right<cards[0].left)
                        && cards.some(r=>r.left>cards[0].right)
                        && cards.every(r=>r.left>=area.left-1 && r.right<=area.right+1 &&
                            r.top>=area.top-1 && r.bottom<=area.bottom+1)
                })()""")
                if not layout_ok:
                    raise RuntimeError('Mind map layout outside viewport')
                if not window.evaluate_js("""(()=>{
                    const before=journalState;
                    const edit={agent:'Claude Code',task:'demo',time:2,file:'a.py',name:'a',action:'Sửa'};
                    journalState={changes:[edit,{...edit,file:'b.py',name:'b',time:3}],events:[]};
                    renderRuns();
                    const runs=document.querySelectorAll('#run-list > button');
                    if(runs.length!==1)return false;
                    runs[0].click();
                    const count=document.querySelectorAll('#run-list .run-revisions button').length;
                    journalState=before;renderRuns();
                    return count===2;
                })()"""):
                    raise RuntimeError('Related edits did not share one expandable run')
                if not window.evaluate_js("""(()=>{
                    const fit=document.querySelector('#fit'), before=fit.textContent
                    document.querySelector('.zoom button').click()
                    const smaller=parseInt(fit.textContent)<parseInt(before)
                    fit.click()
                    return smaller && fit.textContent===before
                })()"""):
                    raise RuntimeError('Zoom failed')
                window.evaluate_js("document.querySelector('.react-flow__node button').click()")
                time.sleep(.4)
                if not window.evaluate_js("document.querySelectorAll('.react-flow__node').length===1"):
                    raise RuntimeError('Folder did not collapse')
                window.evaluate_js("document.querySelector('.react-flow__node button').click()")
                time.sleep(.4)
                if not window.evaluate_js("document.querySelectorAll('.react-flow__node').length>1"):
                    raise RuntimeError('Folder did not expand')
                window.evaluate_js('''(()=>{
                    document.querySelector('#home').click()
                    document.querySelector('.zoom button').click()
                })()''')
                time.sleep(.35)
                if window.evaluate_js("document.querySelectorAll('.branch-card').length>1"):
                    window.evaluate_js('''(()=>{
                        const b=document.querySelectorAll('.branch-card')[1]
                        const r=b.getBoundingClientRect()
                        window.anchorCheck=[b.title,r.x,r.y,document.querySelector('#fit').textContent]
                        b.click()
                    })()''')
                    time.sleep(.4)
                    if not window.evaluate_js('''(()=>{
                        const [title,x,y,z]=window.anchorCheck
                        const r=[...document.querySelectorAll('.branch-card')].find(b=>b.title===title).getBoundingClientRect()
                        return Math.abs(x-r.x)<2 && Math.abs(y-r.y)<2 && z===document.querySelector('#fit').textContent
                    })()'''):
                        raise RuntimeError('Opening a branch changed its screen position or zoom')
                if any(file=='server.py' for file,_ in server.snapshot['project']['files']):
                    window.evaluate_js("window.findFile('server.py')")
                    time.sleep(.4)
                    if not window.evaluate_js("""(()=>{
                        const card=[...document.querySelectorAll('.branch-card')].find(b=>b.title==='scan()')
                        if(!card||document.querySelector('#project')||!document.querySelector('aside .trace-log'))return false
                        window.mapZoom=document.querySelector('#fit').textContent
                        card.click()
                        return true
                    })()"""):
                        raise RuntimeError('File did not expand into functions')
                    time.sleep(.5)
                    if not window.evaluate_js("Boolean(document.querySelector('aside .explanation .purpose')) && window.mapZoom===document.querySelector('#fit').textContent"):
                        raise RuntimeError('Missing inline explanation or changed zoom')
                if server.snapshot['project']['prefix'] and any(row[0]=='students/teacher/imports/service.py' and row[1]=='process' for row in server.snapshot['index']['rows']):
                    window.evaluate_js("""(()=>{
                        const input=document.querySelector('input')
                        input.value='process'
                        input.dispatchEvent(new Event('input'))
                        const hit=[...document.querySelectorAll('.drawer button')].find(b=>b.textContent.includes('imports/service.py')&&b.textContent.includes('process()'))
                        hit.click()
                        document.querySelector('aside .ask').click()
                    })()""")
                    time.sleep(.6)
                    if not window.evaluate_js("Boolean(document.querySelector('.explanation .purpose'))"):
                        raise RuntimeError('Function search or explanation failed')
                    window.evaluate_js("""window.syncMap(null,[{
                        file:'students/teacher/imports/service.py',owner:'ImportService',
                        name:'process',action:'Sửa',codex:true,time:Date.now()/1000,
                        diff:'-    return 1\\n+    return 2',reasons:['Thay đổi kết quả.']
                    }]);if(document.querySelector('.tracking').classList.contains('paused'))document.querySelector('#track').click()""")
                    time.sleep(.4)
                    if not window.evaluate_js("Boolean(document.querySelector('.diff-add') && document.querySelector('.diff-remove'))"):
                        raise RuntimeError('Function diff did not render')
                    if not window.evaluate_js("""document.querySelector('#view-title').textContent==='Luồng gọi hàm'
                        && document.querySelector('.world').textContent.includes('read_rows')"""):
                        raise RuntimeError('Static call graph did not open for the edited function')
                    if not window.evaluate_js("""(()=>{
                        const now=Date.now()/1000;
                        const edit={file:'students/teacher/imports/service.py',owner:'ImportService',
                            name:'process',action:'Sửa',time:now-3,diff:'+    earlier_revision()',reasons:[]};
                        const newer={...edit,time:now-1,diff:'+    later_revision()'};
                        window.syncMap(null,[newer,edit],[{test:'pytest',exit:0,time:new Date((now-2)*1000).toISOString()}]);
                        window.openTimelineEdit(edit);
                        document.querySelector('.function-edit .diff-summary').click();
                        return document.querySelector('#comparison').textContent.includes('earlier_revision()')
                            && !document.querySelector('#comparison').textContent.includes('later_revision()')
                            && document.querySelector('.edit-tests').textContent.includes('pytest · Thoát với mã 0');
                    })()"""):
                        raise RuntimeError('Timeline did not restore the selected diff and its later test')
                if window.evaluate_js('window.testErrors.length'):
                    raise RuntimeError(str(window.evaluate_js('window.testErrors.slice(-3)')))
                (storage / 'smoke.txt').write_text('OK',encoding='utf8')
                return
        report=window.evaluate_js("""[window.testErrors.slice(-4), document.querySelector('.tag').textContent,
            document.querySelectorAll('.react-flow__node').length,document.querySelectorAll('.react-flow__edge').length,
            document.querySelector('.world').clientWidth,document.querySelector('.world').clientHeight]""")
        raise RuntimeError(str(report))
    except Exception:
        (storage / 'smoke.txt').write_text(traceback.format_exc(),encoding='utf8')
    finally:
        window.destroy()


if __name__ == '__main__':
    storage = Path(os.environ['LOCALAPPDATA']) / 'CodeBranch'
    storage.mkdir(exist_ok=True)
    testing = '--smoke-test' in sys.argv
    try:
        import webview
        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID('CodeBranch.Desktop')
        server.DEFAULT_ROOT = Path('D:/vision-education-lms')
        if '--project' in sys.argv:
            server.DEFAULT_ROOT=Path(sys.argv[sys.argv.index('--project')+1]).resolve()
            server.requested=server.project_id(server.DEFAULT_ROOT)
        threading.Thread(target=server.watch,daemon=True).start()
        window = webview.create_window('CodeBranch · AI Flow Studio — Lịch sử dự án', html=page(), js_api=DesktopAPI(),
                                       width=1320,height=860,min_size=(820,600),
                                       maximized=not testing,hidden=testing,background_color='#EEF3F1')
        webview.start(smoke_test if testing else None,gui='edgechromium',
                      icon=str(server.HOME / 'CodeBranch.ico'),
                      storage_path=str(storage / f'WebView2-{os.getpid()}'),private_mode=True)
    except Exception:
        (storage / ('smoke.txt' if testing else 'error.log')).write_text(traceback.format_exc(),encoding='utf8')
        if not testing:
            ctypes.windll.user32.MessageBoxW(0, str(storage / 'error.log'), 'CodeBranch', 16)
        sys.exit(1)
