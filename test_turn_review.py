import json
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch
from uuid import uuid4

import antigravity_chat
import codex_chat
import desktop
from turn_review import claude_review, ide_review


class PromptReview(TestCase):
    def test_history_requires_full_matching_run(self):
        with TemporaryDirectory() as tmp:
            key = desktop.server.project_id(Path(tmp))
            run = desktop.digest(key, 'thread', 'task')
            api = desktop.DesktopAPI.__new__(desktop.DesktopAPI)
            with patch.object(desktop.server, 'snapshot', {'project': {'key': key, 'root': tmp}}), \
                 patch.object(desktop, 'project_threads', return_value={'thread': 'title'}), \
                 patch.object(api, 'chat_prompt_changes', return_value={'linked': True, 'files': ['page']}) as read:
                for args in [(key, run, 'other', 'codex'), ('other', run, 'task', 'codex'),
                             (key, run[-6:], 'task', 'codex'), (key, run, 'task', 'unknown')]:
                    self.assertIsNone(api.history_evidence(*args))
                read.assert_not_called()
                self.assertEqual(api.history_evidence(key, run, 'task', 'codex')['files'], ['page'])
                read.assert_called_once_with(key, 'thread', 'task', 'codex')

    def test_agy_history_follows_resumed_session(self):
        with TemporaryDirectory() as tmp, patch.dict('os.environ', LOCALAPPDATA=tmp):
            db = antigravity_chat.open_store(tmp)
            try:
                with db:
                    db.executemany("INSERT INTO turns(thread,prompt,response,model) VALUES (?, 'a', 'b', 'c')",
                                   [('older',), ('second',), ('older',)])
            finally:
                db.close()
            sessions = antigravity_chat.history(tmp)
            self.assertEqual([s['id'] for s in sessions], ['older', 'second'])
            self.assertEqual([t['id'] for t in sessions[0]['turns']], ['1','3'])


    def test_agy_observed_patch_bound_to_one_tool_and_one_session(self):
        from agy_live import Observer, events
        from turn_review import cli_review
        def step(index,state,path='a.ts'):
            return dict(event='step_update',step_update=dict(conversation_id=self.sid,step_index=index,
                        tool_name='edit_file',state=state,tool_info=dict(name='edit_file',parameters=dict(Path=path))))
        with TemporaryDirectory() as temp:
            root=Path(temp).resolve()
            file=root/'a.ts'
            file.write_text('before')
            obs=Observer(root,None)
            obs.update(step(1,'ACTIVE'))
            self.assertEqual(events(root)[0]['state'],'Đã gọi')
            file.write_text('after')
            obs.update(step(1,'DONE'))
            obs.finish(True)
            self.assertFalse(events(root/'other'))
            self.assertEqual(events(root)[0]['lifecycle'],'task_complete')
            self.assertTrue(events(root)[1]['saved'])
            file.write_text('later')
            data=cli_review([step(1,'DONE')],root,self.sid,obs.captured)
            edit=data['files'][0]['edits'][0]
            partial=step(1,'DONE')
            args=partial['step_update']['tool_info']['parameters']
            args.update(TargetContent='before')
            self.assertEqual(cli_review([partial],root,self.sid,obs.captured)['files'][0]['edits'],[edit])
            args.update(ReplacementContent='direct')
            self.assertIn('+direct',cli_review([partial],root,self.sid,obs.captured)['files'][0]['edits'][0]['diff'])
            self.assertEqual(edit['source'],'CodeBranch')
            self.assertIn('-before\n+after',edit['diff'])
            self.assertFalse(cli_review([step(1,'DONE')],root,'other',obs.captured)['files'])
            self.assertFalse(cli_review([step(2,'DONE')],root,self.sid,obs.captured)['files'][0]['edits'][0]['diff'])
            obs=Observer(root,self.sid)
            for idx in (1,2):obs.update(step(idx,'ACTIVE'))
            file.write_text('concurrent')
            for idx in (1,2):obs.update(step(idx,'DONE'))
            self.assertFalse(obs.captured)

    def test_agy_late_active_uses_one_read_in_same_turn_only(self):
        from agy_live import Observer
        from turn_review import cli_review
        from review_actions import Unsafe, reverse_bytes
        def event(i,name,state='DONE',sid=None):
            return dict(event='step_update',step_update=dict(conversation_id=sid or self.sid,
                step_index=i,state=state,tool_info=dict(name=name,parameters=dict(Path='grade.js'))))
        with TemporaryDirectory() as temp:
            root=Path(temp).resolve()
            file=root/'grade.js'
            file.write_text('return score > 5;')
            obs=Observer(root,self.sid)
            obs.update(event(2,'read_file'))
            file.write_text('return score >= 5;')
            obs.update(event(5,'edit_file','ACTIVE'))
            done=event(5,'edit_file')
            obs.update(done)
            obs.update(event(6,'edit_file','ACTIVE'))
            obs.update(event(6,'edit_file'))
            self.assertEqual(len(obs.captured),1)
            obs.finish(True)
            file.write_text('later')
            edit=cli_review([done],root,self.sid,obs.captured)['files'][0]['edits'][0]
            self.assertEqual(edit['source'],'CodeBranch')
            self.assertIn('-return score > 5;\n+return score >= 5;',edit['diff'])
            with self.assertRaises(Unsafe):
                reverse_bytes(b'return score >= 5;', [edit])
            for case in ('session','failed','command','overlap','order','turn'):
                with self.subTest(case=case):
                    file.write_text('before')
                    obs=Observer(root,self.sid)
                    obs.update(event(9 if case=='order' else 1,'read_file',
                                     sid=str(uuid4()) if case=='session' else None))
                    if case=='failed':
                        obs.update(event(2,'edit_file','ACTIVE'))
                        obs.update(event(2,'edit_file','FAILED'))
                    if case=='turn':
                        obs.finish(True)
                        self.assertFalse(obs.reads)
                        obs=Observer(root,self.sid)
                    if case=='command':
                        obs.update(event(3,'run_command'))
                    if case=='overlap':
                        obs.update(event(4,'edit_file','ACTIVE'))
                    file.write_text('after')
                    obs.update(event(5,'edit_file','ACTIVE'))
                    obs.update(done)
                    self.assertFalse(obs.captured)

    def test_agy_duration_and_inner_output(self):
        from turn_review import agy_step,review
        data=review()
        for output in ['Duration: 20s\nCommand exited with code 1.\n\nCommand output:\nCommand exited with code 0.',
                       'Command output:\nCommand exited with code 0.']:
            agy_step(data,self.root,'run_command',dict(CommandLine='node --test'),'k','reported',output)
        self.assertEqual([r['code'] for r in data['runs']],[1,None])
        self.assertEqual(data['runs'][0]['state'],'failed')

    def test_live_claude_matches_review_across_interleaved_turns(self):
        from ai_sources import ClaudeFeed
        edit=dict(type='tool_use',id='edit',name='Edit',input={'file_path':'score.ts'})
        check=dict(type='tool_use',id='check',name='PowerShell',input={'command':'node --test audit.test.mjs'})
        result=dict(type='tool_result',tool_use_id='edit')
        rows=[self.row('a',None,'first',promptId='p1'),
              self.row('b','a',[edit],'assistant'),
              self.row('c','b','second',promptId='p2'),
              self.row('d','c',[result],toolUseResult=dict(filePath='score.ts',structuredPatch=[])),
              self.row('e','b',[result],toolUseResult=dict(filePath='score.ts',structuredPatch=[])),
              self.row('f','e',[check],'assistant'),
              self.row('g','f',[dict(type='tool_result',tool_use_id='check',is_error=False)],
                       toolUseResult=dict(stdout='private\nℹ tests 2\nℹ pass 2\nℹ fail 0')),
              self.row('h','g',[dict(type='text',text='done')],'assistant')]
        rows[-1]['message']['stop_reason']='end_turn'
        feed=ClaudeFeed()
        for i,row in enumerate(rows):
            row['timestamp']=f'2026-12-17T00:00:0{i}Z'
            feed.ingest(row,self.root)
            if i==3:
                self.assertNotIn('saved',feed.events[0])
        end,run,save=feed.events
        self.assertEqual({e['task'] for e in feed.events},{'p1'})
        self.assertTrue(save['saved'])
        self.assertEqual(save['savedAt'],rows[4]['timestamp'])
        self.assertEqual(end['lifecycle'],'task_complete')
        data=claude_review(rows,self.root,self.sid,'a')
        self.assertEqual(data['status'],'completed')
        self.assertEqual(run['testSummary'],data['runs'][0]['summary'])
        self.assertNotIn('private',str(feed.events))
        self.assertNotIn('exit',run)

    def setUp(self):
        self.root = Path.cwd()
        self.sid = str(uuid4())

    def row(self, key, parent, parts, role='user', **extra):
        return dict(uuid=key, parentUuid=parent, sessionId=self.sid, cwd=str(self.root),
                    type=role, message=dict(content=parts), **extra)

    def test_claude_repeated_prompt_fork_and_concurrent_tool(self):
        def edit(name, path):
            return dict(type='tool_use', id=name, name='Edit',
                        input=dict(file_path=path, old_string='a',new_string='b'))
        def done(name, error=False):
            return [dict(type='tool_result',tool_use_id=name,is_error=error)]
        rows = [self.row('a',None,'same'),self.row('b','a',[edit('1','a.js'),edit('2','../b.js')],'assistant'),
                self.row('c','b','same'),self.row('d','c',done('1')),
                self.row('e','b',done('1',True)), self.row('f','e',done('2')),
                self.row('g','d',[edit('3','a.js')],'assistant'), self.row('h','g',done('3')),
                self.row('i','h',[dict(type='tool_use',id='4',name='PowerShell',input=dict(command='npm.cmd test'))],'assistant'),
                self.row('j','i',done('4',True))]
        a = claude_review(rows,self.root,self.sid,'a')
        self.assertEqual(a['files'],[])
        self.assertEqual(a['attempts'],[dict(path='a.js',status='failed')])
        self.assertEqual(a['runs'],[])
        c = claude_review(rows,self.root,self.sid,'c')
        self.assertIn('-a\n+b',c['files'][0]['edits'][0]['diff'])
        self.assertEqual(c['runs'][0]['state'],'failed')
        self.assertTrue(c['runs'][0]['test'])
        self.assertIsNone(claude_review(rows,self.root,'wrong','c'))

    def test_claude_unconfirmed_write_and_subfolder(self):
        call=dict(type='tool_use',id='w',name='Write',input={'file_path':'b.py','content':'private'})
        rows=[self.row('a',None,'first'),self.row('b','a',[call],'assistant')]
        rows[1]['cwd']=str(self.root/'src')
        data=claude_review(rows,self.root,self.sid,'a')
        self.assertEqual(data['attempts'],[dict(path='src/b.py',status='unknown')])
        self.assertNotIn('private',str(data))
        rows.append(self.row('c','b',[dict(type='tool_result',tool_use_id='w')],
                             toolUseResult=dict(type='create',filePath=str(self.root/'src/b.py'),content='saved')))
        data=claude_review(rows,self.root,self.sid,'a')
        self.assertIn('+saved',data['files'][0]['edits'][0]['diff'])

    def test_ide_step_index_and_parallel_edits(self):
        def step(n,kind,**fields):
            return dict(step_index=n,type=kind,**fields)
        def edit(path):
            return dict(name='edit_file',args=dict(Path=path,Target='old',Replacement='new'))
        def result(n,body):
            return step(n,'GENERIC',status='DONE',content='Created At: t\nCompleted At: t\n'+body)
        run=dict(name='run_command',args=dict(CommandLine='pytest'))
        rows=[step(10,'USER_INPUT'),step(11,'PLANNER_RESPONSE',tool_calls=[edit('a.py'),edit('b.py')]),
              result(12,'Made 1 replacement in b.py starting at line 2'),
              step(13,'PLANNER_RESPONSE',tool_calls=[run]),result(14,'Command exited with code 1.'),
              step(15,'USER_INPUT'),step(16,'PLANNER_RESPONSE',tool_calls=[run]),
              result(18,'Command exited with code 0.')]
        data=ide_review(rows,self.root,'10')
        self.assertEqual(data['files'][0]['path'],'b.py')
        self.assertEqual(data['attempts'][0]['path'],'a.py')
        self.assertEqual(data['runs'][0]['code'],1)
        self.assertIsNone(ide_review(rows,self.root,'15')['runs'][0]['code'])
        self.assertIsNone(ide_review(rows,self.root,'0'))

    def test_cli_storage_scoped_to_project_session_and_turn(self):
        def event(sid,idx,name,args,**more):
            return dict(event='step_update',step_update=dict(step_index=idx,conversation_id=sid,state='DONE',
                        tool_name=name,tool_info=dict(name=name,parameters=args,**more)))
        events=[event('other',1,'run_command',dict(CommandLine='pytest')),
                event(self.sid,2,'edit_file',dict(Path='a.txt',Target='old',Replacement='new')),
                event(self.sid,3,'run_command',dict(CommandLine='node --test'),error=dict(message='private')),
                dict(event='result',result=dict(conversation_id=self.sid,status='SUCCESS',response='reply'))]
        fake=SimpleNamespace(stdout='\n'.join(map(json.dumps,events)),returncode=0)
        with TemporaryDirectory() as tmp, patch.dict('os.environ',LOCALAPPDATA=tmp), \
             patch.object(antigravity_chat,'executable',return_value='fake'), \
             patch.object(antigravity_chat,'run_cli',return_value=fake):
            turn=antigravity_chat.send(self.root,None,'same','')['turn']
            self.assertEqual(antigravity_chat.history(self.root)[0]['turns'][0],turn)
            lookup=antigravity_chat.stored_review
            data=lookup(self.root,self.sid,turn['id'])
            self.assertEqual(len(data['runs']),1)
            self.assertEqual(data['runs'][0]['state'],'failed')
            self.assertNotIn('private',str(data))
            self.assertEqual(data['files'][0]['path'],'a.txt')
            self.assertIsNone(lookup(self.root,'other',turn['id']))
            self.assertIsNone(lookup(self.root/'other',self.sid,turn['id']))
            self.assertIsNone(lookup(self.root,self.sid,'999'))

    def test_codex_command_and_diff_same_turn(self):
        def turn(key):
            return dict(id=key,items=[dict(type='fileChange',status='completed',changes=[dict(path=key,diff='+hi')]),
                dict(type='commandExecution',id=key,command='npm.cmd test',exitCode=1)])
        with patch.object(codex_chat.shutil,'which',return_value='fake'), \
             patch.object(codex_chat,'_history',return_value=[turn('a'),turn('b')]):
            data=codex_chat.prompt_changes(self.root,self.sid,'b')
            self.assertEqual([f['path'] for f in data['files']],['b'])
            self.assertEqual([r['id'] for r in data['runs']],['b'])

    def test_reported_counts_not_inferred_from_compound_command(self):
        from turn_results import codex_runs
        def run(command, output):
            return codex_runs(dict(id='turn',items=[dict(type='commandExecution',id='cmd',
                              command=command,aggregatedOutput=output,exitCode=0)]))[0]
        log='Ran 4 tests in 0.4s\n\nOK\n'
        self.assertEqual(run('python -m unittest',log)['summary'],'4 test · OK')
        self.assertNotIn('summary',run('python -m unittest; echo done',log))
        self.assertIn('3 đạt',run('node --test','ℹ tests 4\nℹ pass 3\nℹ fail 1\n')['summary'])
        self.assertNotIn('summary',run('npm test',''))

    def test_human_followup_and_notification(self):
        from turn_results import claude_turns
        def attachment(key,parent,kind):
            return self.row(key,parent,[],'attachment',attachment=dict(type='queued_command',
                            origin=dict(kind=kind),prompt='again'))
        call=dict(type='tool_use',id='cmd',name='Bash',input={'command':'npm test'})
        rows=[self.row('1',None,'start'),attachment('2','1','human'),
              attachment('3','2','task-notification'),self.row('4','3',[call],'assistant')]
        first,second=claude_turns(rows,self.root,self.sid)
        self.assertEqual(first['runs'],[])
        data=claude_review(rows,self.root,self.sid,'2')
        self.assertTrue(data['continuation'])
        self.assertEqual(second['runs'],data['runs'])
        self.assertEqual(len(second['runs']),1)

    def test_bridge_rejects_wrong_project_and_source(self):
        api=desktop.DesktopAPI()
        with patch.object(desktop.server,'snapshot',{'project':dict(key='p',root=str(self.root))}):
            self.assertIn('error',api.chat_prompt_changes('wrong',self.sid,'a','claude'))
            self.assertIn('error',api.chat_prompt_changes('p',self.sid,'a','other'))
