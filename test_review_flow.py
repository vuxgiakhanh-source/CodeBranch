import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import desktop
import review_flow
import run_history
import server
from review_actions import Unsafe
from turn_review import patch as make_diff


class ReviewFlowTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.data = dict(linked=True, status='completed', files=[])
        self.sources = {}

    def add(self, path, after, before=None):
        (self.root/path).write_bytes(after.encode())
        self.sources[path] = after
        if before:
            self.data['files'].append(dict(path=path, edits=[make_diff(before, after)]))

    def test_full_source_by_version(self):
        old = 'export function title(n:number) {\n  // ' + 'x'*260 + '\n  return String(n)\n}'
        new = old.replace('String(n)', 'String(n + 1)')
        self.add('title.ts', new, old)
        self.add('page.ts', "import {title} from './title'; export function page(){return title(3) + title(4)}")
        result = review_flow.build(self.root, self.data, [(p,'') for p in self.sources], Path(__file__).with_name('analyze.cjs'))
        for side, expected in [('before',old),('after',new)]:
            _, root, unknown, repeated, _ = result['paths'][0][side]
            self.assertEqual(root['sourceId'], repeated['sourceId'])
            self.assertEqual(result['declarations'][root['sourceId']], expected)
            self.assertNotIn('sourceId', unknown)

    def build(self):
        files = [(p,'') for p in self.sources]
        return review_flow.build(self.root, self.data, files, Path(__file__).with_name('analyze.cjs'))['paths']

    def test_button_groups_only_sources_used_by_its_handler(self):
        self.add('app.py',"""from fastapi import FastAPI
app=FastAPI()
@app.get('/catalog')
def catalog(): return []
@app.get('/stock')
def stock(): return []
@app.get('/other')
def other(): return []
""")
        self.add('service.ts',"""export function read(){return fetch('/catalog')}
export function available(){return fetch('/stock')}
export function unrelated(){return fetch('/other')}""")
        before="""import {read,available,unrelated} from './service'
export function Screen(){
 const [items,setItems]=useState([])
 const [archive,setArchive]=useState(false)
 useEffect(()=>{setItems(read());unrelated()},[])
 const visible=archive?items:items.filter(x=>x.active)
 function save(){writeFile(visible)}
 return <button onClick={save}>Download</button>
}"""
        after=before.replace('writeFile(visible)','const rows=archive?visible:available();writeFile(rows)')
        def compare(code):
            self.data['files'].clear()
            self.add('screen.tsx',code,before)
            return review_flow.build(self.root,self.data,[(p,'') for p in self.sources],Path(__file__).with_name('analyze.cjs'))
        result=compare(after)
        action,=result['actions']
        self.assertEqual(action['label'],'Download')
        current,history=action['modes']
        self.assertEqual([current[s]['api'] for s in ('before','after')],['GET /catalog','GET /stock'])
        self.assertEqual([history[s]['api'] for s in ('before','after')],['GET /catalog']*2)
        self.assertIn('writeFile(visible)',result['declarations'][current['before']['steps'][-1]['sourceId']])
        self.assertEqual(compare(after.replace('function save()','function save(available)'))['actions'],[])
        self.assertEqual(compare(after.replace('available();writeFile','visible;writeFile'))['actions'],[])
        self.assertEqual(compare(after.replace('function save()', 'function fresh()').replace('{save}', '{fresh}'))['actions'],[])

    def test_edit_client_and_service_through_registered_router(self):
        self.add('main.py', "from fastapi import FastAPI\nfrom api import router\napp=FastAPI()\napp.include_router(router,prefix='/api')")
        self.add('api.py', "from fastapi import APIRouter\nfrom service import price\nrouter=APIRouter()\n@router.get('/orders/{id}')\ndef order(id):\n    return price(id)")
        self.add('service.py','def price(n):\n    return n*2','def price(n):\n    return n')
        js="export function load(id){return fetch(`/api/orders/${id}?detail=1`)}"
        self.add('client.ts',js,js.replace('detail=1','detail=0'))
        path,=self.build()
        for side in ('before','after'):
            self.assertEqual([(r['name'],r['kind']) for r in path[side]],
                             [('load','edit'),('order','same'),('price','edit')])
            self.assertEqual(path[side][1]['api'],'GET /api/orders/{}')
        self.add('main.py',self.sources['main.py']+"\napp.include_router(router,prefix='/api')")
        self.assertFalse(any(p['api'] for p in self.build()))

    def test_created_files_from_archive_and_missing_registration(self):
        self.add('app.py',"from fastapi import FastAPI\nfrom api import router\napp=FastAPI()\napp.include_router(router)")
        for path,src in [('api.py',"from fastapi import APIRouter\nrouter=APIRouter()\n@router.post('/orders')\ndef save(): return 1"),
                         ('ui.ts',"export function send(){return fetch('/orders',{method:'POST'})}")]:
            self.data['files'].append(dict(path=path,edits=[dict(make_diff('',src),created=True)]))
        path,=self.build()
        self.assertFalse(path['before'])
        self.assertEqual(path['api'],'POST /orders')
        self.add('app.py',"from fastapi import FastAPI\napp=FastAPI()")
        self.assertEqual(self.build(),[])

    def test_direct_python_calls(self):
        self.add('main.py','from helper import value\ndef main(): return value()', 'from helper import value\ndef main(): return 1')
        self.add('helper.py','def value(): return 2')
        path,=self.build()
        self.assertEqual([r['name'] for r in path['after']],['main','value'])

    def test_python_helper_only(self):
        self.add('main.py','from helper import value\ndef main(): return value()')
        self.add('helper.py','def value(): return 2','def value(): return 1')
        path,=self.build()
        self.assertEqual([r['kind'] for r in path['after']],['same','edit'])

    def test_axios_and_local_map_are_distinct(self):
        self.add('app.py',"from fastapi import FastAPI\napp=FastAPI()\n@app.get('/tasks')\ndef tasks(): return []")
        self.add('api.ts',"import axios from 'axios'; export const client=axios.create()")
        code="import {client} from './api'; const url='/tasks'; export async function load(){return await client.get<string[]>(url)}"
        self.add('page.ts',code,code.replace("'/tasks'","'/previous'"))
        path,=self.build()
        self.assertEqual(path['api'],'GET /tasks')
        self.assertFalse(any(r.get('api') for r in path['before']))
        self.add('api.ts',"export const client=new Map()")
        self.assertFalse(any(p['api'] for p in self.build()))

    def test_runtime_requires_scoped_ai_run_and_version(self):
        history=run_history.History(self.root,self.root/'recordings')
        sid='session-12345678'
        task='turn'
        run=run_history.digest(history.project,sid,task)
        event=dict(time=100,agent='Claude Code · 12345678',task=task,sessionKey=sid,id='ai')
        call=dict(time=101,agent='Python',runtime=True,aiRun=run,task='runtime',id='1',
                  qualified='Orders.load',file='service.py',fileVersion='revision')
        history.save([event,call,dict(call,id='2',outside=True,qualified='other')],[])
        self.assertEqual(history.recorded_functions(sid,task,'claude'),{('service.py','Orders.load','revision')})
        self.assertFalse(history.recorded_functions(sid,task,'codex'))
        self.assertFalse(history.recorded_functions('other-12345678',task,'claude'))

    def test_two_edits_with_unchanged_parent_and_leaf(self):
        self.add('page.tsx', "import {render as draw} from './view'; export function Page(){return <div>{draw()}</div>}")
        self.add('view.ts', "import {pretty} from './fmt'; export function render(){return pretty()}",
                 "import {plain} from './fmt'; export function render(){return plain()}")
        shared = "import {value} from './calc';\n"
        self.add('fmt.ts', shared+"export function pretty(){return value()+' pts'}",
                 shared+"export function plain(){return value()}")
        self.add('calc.ts', 'export const value=()=>3')
        self.add('other.ts', 'export function value(){return 100}')
        path, = self.build()
        self.assertEqual([r['name'] for r in path['before']], ['Page','render','plain','value'])
        self.assertEqual([r['kind'] for r in path['after']], ['same','edit','add','same'])
        self.assertEqual(path['after'][-1]['file'], 'calc.ts')
        for p,s in self.sources.items():
            self.assertEqual((self.root/p).read_bytes(),s.encode())

    def test_shadow_or_ambiguous_target_not_linked(self):
        self.add('util.ts','export function f(){return 1}')
        self.add('util.js','export function f(){return 2}')
        code="import {f} from './util'; import {f as g} from './util.js'; export function main(g){return f()+g()}"
        self.add('page.js',code,code.replace('f()+g()','1'))
        self.assertEqual(self.build(), [])

    def test_reused_function_and_recursion(self):
        self.add('a.js','export function f(){return f()}')
        code="import {f} from './a'; export function main(){return f()}"
        self.add('b.js',code,code.replace('return f()','return 0'))
        path, = self.build()
        self.assertEqual(path['after'][1]['edge'],'add')
        self.assertTrue(path['after'][-1]['cycle'])

    def test_no_partial_reversal_or_observed_edits(self):
        self.add('a.ts','export const fn=()=>2','export const fn=()=>1')
        edit=self.data['files'][0]['edits'][0]
        for flag in ({'source':'CodeBranch'},{'truncated':True},{'unsupported':True}):
            with patch.dict(edit,flag), self.assertRaises(Unsafe):
                self.build()
        (self.root/'a.ts').write_text('export const fn=()=>3')
        with self.assertRaises(Unsafe):
            self.build()

    def test_reject_late_revision(self):
        api=desktop.DesktopAPI(self.root)
        key=server.project_id(self.root)
        with patch.object(server,'snapshot',dict(project=dict(key=key,root=str(self.root)))), \
             patch.object(api,'chat_prompt_changes',side_effect=[dict(revision='a'),dict(revision='b')]), \
             patch.object(review_flow,'build',return_value={'paths':[1]}):
            result=api.review_flow([key,'session','turn','claude','a'])
            self.assertIn('error',result)
            self.assertNotIn('paths',result)
