import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import server


class TestCodeBranch(unittest.TestCase):
    def test_smoke_waits_for_selected_project_and_rendered_index(self):
        from desktop import smoke_ready
        from unittest.mock import Mock
        view = Mock()
        state = dict(project=dict(key='demo'), index=dict(version='loading-demo'))
        self.assertFalse(smoke_ready({}, 'demo', view))
        self.assertFalse(smoke_ready(state, 'demo', view))
        state['index']['version'] = 'ready123'
        self.assertFalse(smoke_ready(state, 'other', view))
        view.evaluate_js.assert_not_called()
        view.evaluate_js.side_effect = [False, True]
        self.assertFalse(smoke_ready(state, 'demo', view))
        self.assertTrue(smoke_ready(state, 'demo', view))
        condition = view.evaluate_js.call_args.args[0]
        self.assertIn('projectKey === "demo"', condition)
        self.assertIn('version === "ready123"', condition)

    def test_completed_paths_by_project_thread_and_turn(self):
        from codex_chat import format_messages, confirmed_files
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            format_messages([dict(id='turn', status='completed', items=[
                dict(type='userMessage', id='u', content=[dict(type='text', text='edit')]),
                dict(type='fileChange', status='completed', changes=[dict(path='a'),dict(path='../outside')]),
                dict(type='fileChange', status='failed', changes=[dict(path='b')]),
                dict(type='agentMessage', id='a', text='done')])],root,'thread')
            self.assertEqual(confirmed_files(root,'thread','turn'), ('a',))
            self.assertFalse(confirmed_files(root/'other','thread','turn'))
            self.assertFalse(confirmed_files(root,'other','turn'))
            self.assertFalse(confirmed_files(root,'thread','other'))


    def test_jsx_text_and_type_property_do_not_hide_valid_functions(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(server,'MODULES',Path(tmp)):
            root=Path(tmp)
            (root/'screen.tsx').write_text('export function Page(){return <p title="A & B">A & B</p>}')
            (root/'service.ts').write_text('type State={\n digest: string\n in_progress: boolean\n}\nexport function busy(s:State){return s.in_progress}')
            (root/'bad.ts').write_text('function invalid( {')
            index,_=server.scan()
            self.assertEqual(index['errors'],['bad.ts'])
            self.assertEqual({r[1] for r in index['rows']},{'Page','busy'})

    def test_feed_codex_stream_reports_measured_counts(self):
        with tempfile.TemporaryDirectory() as tmp:
            log=Path(tmp)/'trace.jsonl'
            result=json.dumps(dict(chunk_id='x',exit_code=0,output='private\nℹ tests 4\nℹ pass 4\nℹ fail 0'))
            rows=[dict(type='custom_tool_call',name='exec',input='text(await tools.exec_command({cmd:"node --test audit.test.mjs"}))'),
                  dict(type='custom_tool_call_output',output=[dict(text=result)])]
            log.write_text(''.join(json.dumps(dict(type='response_item',payload=dict(row,call_id='x')))+'\n' for row in rows))
            feed=server.Feed()
            feed.read(log)
            self.assertEqual(feed.events[0]['testSummary'],'4 test · 4 đạt · 0 lỗi')
            self.assertNotIn('private',str(feed.events))

    def test_project_selection_reports_the_committed_snapshot(self):
        project = {'key': 'previous', 'auto': False, 'files': {'example.py': 'M'}}
        with patch.object(server, 'snapshot', {'project': project}), patch.object(server, 'requested', 'next'):
            self.assertEqual(server.read_api('/api/project-selection'), (200, {'key': 'previous', 'auto': False}))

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
        with patch.object(server,'MODULES',server.ROOT/'backend/app/modules'):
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
            'g.rs':'fn greet() -> i32 {1} fn main() {greet();}',
            'h.cs':'class A { int greet() => 1; int main() { return greet(); } }',
            'i.php':'<?php function greet(): int {return 1;} function main(): int {return greet();}',
            'j.c':'int greet(void){return 1;} int main(void){return greet();}',
            'k.cpp':'int greet(){return 1;} int main(){return greet();}',
        }
        with tempfile.TemporaryDirectory() as tmp,patch.object(server,'MODULES',Path(tmp)):
            for file,code in examples.items():
                (Path(tmp)/file).write_text(code)
            functions=[]
            index,before=server.scan(functions=functions)
            self.assertEqual(index['errors'],[])
            self.assertEqual(len(index['rows']),2*len(examples))
            self.assertEqual(len(index['calls']),len(examples))
            self.assertTrue(all(f['summary'] for f in functions))
            (Path(tmp)/'a.js').write_text(examples['a.js'].replace('return name','return name.trim()'))
            _,after=server.scan()
            self.assertEqual([c['name'] for c in server.changes(before,after,[])],['greet'])

    def test_claude_tools_share_the_prompt_turn(self):
        from ai_sources import ClaudeFeed
        feed=ClaudeFeed()
        root=Path.cwd()
        def row(kind,content,**extra):
            feed.ingest(dict(type=kind,cwd=str(root),timestamp='2026-12-16T00:00:00Z',
                             message=dict(content=content),**extra),root)
        def tool(key):
            return [dict(type='tool_use',id=key,name='PowerShell',input=dict(command='dir'))]
        row('user','first',promptId='p1')
        row('assistant',tool('a'))
        row('user',[dict(type='tool_result',tool_use_id='a')],promptId='p1')
        row('assistant',tool('b'))
        row('user','second',promptId='p2')
        row('assistant',tool('c'))
        self.assertEqual([(e['id'],e['task'],e['label']) for e in reversed(feed.events)],
                         [('a','p1','Chạy lệnh'),('b','p1','Chạy lệnh'),('c','p2','Chạy lệnh')])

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
            ingest(dict(type='tool_use',name='PowerShell',id='2',input=dict(command='npm.cmd test')))
            self.assertEqual(feed.events[0]['test'],'npm.cmd test')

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
            self.assertEqual({run['id']: run['changedFiles'] for run in runs},
                             {key: ['x.ts'], second['run']: []})
            self.assertEqual(len(a.load(key)['events']),1)
            self.assertEqual(a.load(key)['events'][0]['exit'],0)
            self.assertEqual(a.load(key)['changes'][0]['diff'],'+added')
            self.assertEqual(b.load(other['run'])['events'][0]['label'],'B')

class CodexSavedFileTest(unittest.TestCase):
    def test_completed_file_changes_keep_exact_thread_turn_and_project(self):
        with tempfile.TemporaryDirectory() as tmp:
            base=Path(tmp)
            root=base/'project'
            root.mkdir()
            log=base/'session.jsonl'
            item=dict(type='FileChange',id='edit',status='completed',changes={
                str(root/'a.tsx'):{'unified_diff':'@@ -1 +1 @@\n-old\n+new'},
                str(root/'b.css'):{'unified_diff':'@@ -1 +1 @@\n-old\n+new'},
                str(base/'outside.tsx'):{'unified_diff':'outside'},
            })
            payload=dict(type='item_completed',thread_id='right',turn_id='turn',item=item)
            stamp='2026-12-19T00:00:00Z'
            messages=[dict(type='event_msg',timestamp=stamp,payload=data) for data in
                      (dict(payload,thread_id='other'),dict(payload,item=dict(item,status='failed')),payload)]
            log.write_text(''.join(json.dumps(event)+'\n' for event in messages),encoding='utf8')
            feed=server.Feed()
            feed.read(log,root,'right')
            feed.read(log,root,'right')
            self.assertEqual([(e['file'],e['task'],e['saved']) for e in feed.archive],
                             [('a.tsx','turn',True),('b.css','turn',True)])


class WatchTest(unittest.TestCase):
    def test_watch_keeps_running_after_an_unexpected_error(self):
        class Stop(BaseException):
            pass
        with patch.object(server, 'discover', side_effect=[ValueError('dòng hỏng'), {}, Stop()]) as discover, \
                patch.object(server.time, 'sleep'), self.assertLogs('codebranch', 'ERROR'):
            with self.assertRaises(Stop):
                server.watch()
        self.assertEqual(discover.call_count, 3)
