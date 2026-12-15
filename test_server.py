import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import server


class TestCodeBranch(unittest.TestCase):
    def test_static_calls_resolve_import_and_same_class_without_guessing(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(server,'MODULES',Path(tmp)):
            (Path(tmp)/'io.py').write_text('def read(): pass\n')
            (Path(tmp)/'service.py').write_text(
                'from .io import read as load\n'
                'class Service:\n'
                '    def run(self):\n'
                '        load()\n'
                '        self.check()\n'
                '        self.other.check()\n'
                '    def check(self): pass\n')
            index,_ = server.scan()
            names=[r[1] for r in index['rows']]
            self.assertEqual([(names[a],names[b],line) for a,b,line in index['calls']],
                             [('run','read',4),('run','check',5)])

    def test_edit_diff_and_inferred_purpose(self):
        edit = server.describe_edit(['def f():','    return 1'],['def f():','    return 2'])
        self.assertIn('-    return 1',edit['diff'])
        self.assertIn('+    return 2',edit['diff'])
        self.assertTrue(any('trả kết quả' in r for r in edit['reasons']))
        self.assertFalse(edit['truncated'])

    def test_scan_defers_explanation(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(server,'MODULES',Path(tmp)):
            (Path(tmp)/'a.py').write_text('def example(): return True')
            functions=[]
            with patch.object(server,'explain',wraps=server.explain) as explain:
                index,_=server.scan(functions=functions)
                explain.assert_not_called()
                self.assertEqual(functions[0].name,index['rows'][0][1])
                self.assertTrue(explain(functions[0])['outputs'])
                explain.assert_called_once()

    def test_explanation_is_scoped_and_redacts_literals(self):
        fn = server.ast.parse("""
def example(student_id: int, flag=False, token='secret'):
    def nested():
        raise NestedError()
    if not flag:
        raise MissingFlag('secret')
    return service.get_student(student_id)
""").body[0]
        info = server.explain(fn)
        self.assertEqual(info['params'][0][:3],['student_id','int','Mã học sinh'])
        self.assertEqual(info['params'][1][-1],'Mặc định False')
        self.assertNotIn('secret',str(info))
        self.assertNotIn('NestedError',str(info))
        self.assertIn('MissingFlag',str(info['steps']))
        self.assertIn('service.get_student',str(info['outputs']))

    def test_follow_matches_file_and_saved_lines_once(self):
        patch_text = ('*** Begin Patch\n*** Update File: backend/app/modules/a.py\n'
                      '@@\n+    return 20\n*** End Patch')
        self.assertFalse(server.patch_lines(dict(name='exec',input='Get-Content a.py')))
        files = server.patch_lines(dict(name='exec',input='await tools.apply_patch(\x60'+patch_text+'\x60)'))
        now = server.time.time()
        def match(path, text, age=0):
            event = dict(time=now,file=path)
            server.correlate([(event,{text})],[(now-age,files)])
            return event.get('codex',False)
        self.assertFalse(match('b.py','return 20'))
        self.assertFalse(match('a.py','return 21'))
        self.assertFalse(match('a.py','return 20',40))
        self.assertTrue(match('a.py','return 20'))
        self.assertFalse(match('a.py','return 20'))

    def test_changes(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(server, 'MODULES', Path(tmp)):
            source = Path(tmp) / 'example.py'
            source.write_text('def f(x): return 10')
            first, before = server.scan()
            source.write_text('def f(x): return 20\ndef g(): pass')
            second, after = server.scan()
            self.assertNotEqual(first['version'], second['version'])
            self.assertEqual([c['action'] for c in server.changes(before,after,[])],['Sửa','Thêm'])
            source.write_text('def f(')
            broken, empty = server.scan()
            self.assertFalse(list(server.changes(after,empty,broken['errors'])))
            self.assertEqual(len(list(server.changes(after,{},[]))),2)

    def test_feed(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / 'trace.jsonl'
            def record(t, **fields):
                return json.dumps(dict(type='response_item',payload=dict(type=t,call_id='1',**fields)))
            p.write_text(record('reasoning',content='private')+'\n'+record('custom_tool_call',name='exec',input='tools.exec_command({cmd:"Get-Content private"})')+'\n'+record('custom_tool_call_output',output='private'))
            feed = server.Feed()
            feed.read(p)
            self.assertEqual(feed.events[0]['label'],'Đọc tệp')
            self.assertEqual(feed.events[0]['state'],'Đã gọi')
            with p.open('a') as f:
                f.write('\n')
            feed.read(p)
            self.assertEqual(len(feed.events),1)
            self.assertEqual(feed.events[0]['state'],'Đã phản hồi')
            self.assertNotIn('private',str(feed.events))
    def test_nested_agents_exclude_unrelated_session(self):
        with tempfile.TemporaryDirectory() as tmp:
            logs = []
            for key,parent in [('other',''),('root',''),('child','root'),('nested','child')]:
                log = Path(tmp)/key
                source = {'subagent':{'thread_spawn':{'parent_thread_id':parent}}} if parent else 'vscode'
                log.write_text(json.dumps(dict(payload=dict(id=key,cwd=tmp,source=source))))
                logs.append(log)
            family = server.session_tree(logs,logs[-1])
            self.assertEqual(list(family),logs[1:])
            self.assertEqual(family[logs[-1]].count('›'),2)

    def test_conflicting_agents(self):
        now = server.time.time()
        for agents in [('child',),('root','child')]:
            item = dict(time=now,file='x.py')
            patches = [(now,{'x.py':{'line'}},'task',agent) for agent in agents]
            server.correlate([(item,{'line'})],patches)
            if len(agents)>1:
                self.assertTrue(item['ambiguous'])
                self.assertNotIn('agent',item)
            else:
                self.assertEqual(item['agent'],'child')

    def test_child_skips_inherited_records_once(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp)/'agent.jsonl'
            meta = dict(payload=dict(parent_thread_id='parent',agent_path='/root/backend',subagent_history_start_ordinal=2))
            def call(key):
                return dict(type='response_item',payload=dict(type='function_call',call_id=key,name='exec_command',arguments=json.dumps(dict(cmd='Get-Content pytest.md'))))
            p.write_text(''.join(json.dumps(o)+'\n' for o in [meta,call('copied'),call('own')]))
            feed=server.Feed()
            feed.read(p)
            feed.read(p)
            self.assertEqual([e['id'] for e in feed.events],['own'])
            self.assertNotIn('test',feed.events[0])
            self.assertEqual(feed.role,'backend')

    def test_multiple_languages(self):
        examples={
            'a.js':'function greet(name){ return name }\nconst main=()=>greet("a")',
            'b.ts':'function greet(name:string){ return name }\nconst main=()=>greet("a")',
            'c.tsx':'function View(){return <span>hello</span>}\nfunction main(){return View()}',
            'd.java':'class A { int greet(){ return 1; }\n int main(){return greet();} }',
            'e.go':'package main\nfunc greet() int {return 1}\nfunc main(){greet()}\n',
            'f.jsx':'function View(){return <span>hello</span>}\nfunction main(){return View()}',
        }
        with tempfile.TemporaryDirectory() as tmp,patch.object(server,'MODULES',Path(tmp)):
            for file,code in examples.items():
                (Path(tmp)/file).write_text(code)
            functions=[]
            index,before=server.scan(functions=functions)
            self.assertEqual(index['errors'],[])
            self.assertEqual(len(index['rows']),12)
            self.assertEqual(len(index['calls']),6)
            self.assertTrue(all(f['summary'] for f in functions))
            (Path(tmp)/'a.js').write_text(examples['a.js'].replace('return name','return name.trim()'))
            _,after=server.scan()
            self.assertEqual([c['name'] for c in server.changes(before,after,[])],['greet'])

    def test_claude_tool_metadata(self):
        from ai_sources import ClaudeFeed
        with tempfile.TemporaryDirectory() as tmp:
            feed=ClaudeFeed()
            def ingest(part):
                feed.ingest(dict(cwd=tmp,timestamp='2026-12-01T00:00:00Z',message=dict(content=[part])),Path(tmp))
            ingest(dict(type='tool_use',name='Read',id='1',input=dict(file_path='src/main.ts',text='private')))
            ingest(dict(type='tool_result',tool_use_id='1',is_error=True,content='private'))
            self.assertTrue(feed.events[0]['failed'])
            self.assertEqual(feed.events[0]['file'],'src/main.ts')
            self.assertNotIn('private',str(feed.events))

    def test_persisted_runs_are_scoped_and_update_in_place(self):
        from run_history import History
        with tempfile.TemporaryDirectory() as tmp:
            base=Path(tmp)
            a,b=History(base/'alpha',base),History(base/'beta',base)
            event=dict(agent='Codex',id='id',task='same',time='2026-12-15T01:02:03Z',label='A',sessionKey='one')
            edit=dict(time=3.0,file='x.ts',owner='',name='go',action='Sửa',task='same',sessionKey='one',diff='+added')
            a.save([event],[edit])
            key=event['run']
            other=dict(event,label='B')
            b.save([other],[])
            self.assertNotEqual(key,other['run'])
            self.assertIsNone(b.load(key))
            a=History(base/'alpha',base)
            second=dict(event,sessionKey='two')
            runs=a.save([dict(event,exit=0),second],[])
            self.assertEqual(len(runs),2)
            self.assertEqual(len(a.load(key)['events']),1)
            self.assertEqual(a.load(key)['events'][0]['exit'],0)
            self.assertEqual(a.load(key)['changes'][0]['diff'],'+added')
            self.assertEqual(b.load(other['run'])['events'][0]['label'],'B')
