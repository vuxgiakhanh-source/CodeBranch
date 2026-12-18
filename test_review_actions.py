from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
import desktop,server,review_actions as actions,write_risks as risks
from ai_sources import ClaudeFeed

class Reversal(TestCase):
    def setUp(self):
        temp=TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        base=Path(temp.name)
        self.root=(base/'source').resolve()
        self.root.mkdir()
        self.project=server.project_id(self.root)
        self.api=desktop.DesktopAPI(base/'local')
        self.name='screen.html'
        self.path=self.root/self.name
        self.path.write_bytes(b'\xef\xbb\xbfother\r\nline\r\nnew\r\n')
        self.data={'linked':True,'status':'completed','files':[dict(path=self.name,edits=[dict(diff='@@ -2 +2 @@\n line\n-old\n+new')])]}
        snapshot=patch.object(server,'snapshot',{'project':dict(key=self.project,root=str(self.root))})
        lookup=patch.object(self.api,'_prompt_data',return_value=self.data)
        for obj in [snapshot,lookup]:
            obj.start()
            self.addCleanup(obj.stop)
        args=[self.project,'session','turn','claude']
        self.scope=args+[self.api.chat_prompt_changes(*args)['revision']]

    def test_manual_trials_are_separate_from_requirements_and_other_revisions(self):
        checks = [{'label':'screen','action':'try'}]
        self.api.review_marks(self.scope,{'0':'yes'})
        self.api.review_marks(self.scope,{'0':'no'},checks)
        self.assertEqual(self.api.review_marks(self.scope)['marks'],{'0':'yes'})
        self.assertEqual(self.api.review_marks(self.scope,None,checks)['marks'],{'0':'no'})
        self.assertEqual(self.api.review_marks(self.scope,None,checks+[{}])['marks'],{})
        self.assertEqual(self.api.review_marks(self.scope[:-1]+['other'],None,checks)['marks'],{})

    def test_preview_backup_and_one_use(self):
        html=self.api.review_plan(self.scope,True)['files'][0]
        self.assertTrue(html['before'].endswith('old\r\n'))
        orig=self.path.read_bytes()
        draft=self.api.review_plan(self.scope)
        self.assertIn('+old',draft['files'][0]['diff'])
        self.assertEqual(self.path.read_bytes(),orig)
        apply=lambda:self.api.review_apply(self.scope,draft['token'],[self.name])
        result=apply()
        self.assertEqual((Path(result['backup'])/self.name).read_bytes(),orig)
        self.assertEqual(self.path.read_bytes(),orig.replace(b'new',b'old'))
        self.assertIn('error',apply())

    def test_wrong_scope_late_save_and_new_evidence(self):
        draft=self.api.review_plan(self.scope)
        self.assertIn('error',self.api.review_apply([self.project,'other',*self.scope[2:]],draft['token'],[self.name]))
        self.path.write_bytes(b'another edit')
        self.assertIn('error',self.api.review_apply(self.scope,draft['token'],[self.name]))
        self.assertEqual(self.path.read_bytes(),b'another edit')
        self.data['status']='inProgress'
        self.assertIn('error',self.api.review_plan(self.scope))
        self.assertIn('error',self.api.review_plan(['wrong',*self.scope[1:]]))

    def test_partial_reversal_preserves_other_writer(self):
        self.path.write_bytes(b'new\nkeep\nother agent\n')
        self.data['files'][0]['edits']=[dict(diff='@@ -1 +1 @@\n-old\n+new\n@@ -3 +3 @@\n-prev\n+lost')]
        rows,plan=actions.prepare(self.root,self.data)
        self.assertIn('2',rows[0]['warning'])
        self.assertEqual(plan[self.path][1],b'old\nkeep\nother agent\n')
        self.assertFalse(actions.prepare(self.root,self.data,True)[1])
        self.data['files'][0]['edits'].append(dict(diff=''))
        self.assertFalse(actions.prepare(self.root,self.data)[1])

    def test_review_scope(self):
        self.api.review_marks(self.scope,{'0':'partial'})
        self.assertEqual(self.api.review_marks(self.scope)['marks']['0'],'partial')
        for idx in [1,2,3,4]:
            other=self.scope.copy()
            other[idx]='codex'
            self.assertEqual(self.api.review_marks(other)['marks'],{})

    def test_unsafe_edits(self):
        for path in ('../escape','/.git/config','.git/config','a:b',str(self.path)):
            with self.assertRaises(actions.Unsafe):actions.target(self.root,path)
        for patch_data in (dict(diff='-old\n+new',truncated=True),dict(diff='+new'),dict(diff='-gone'),
                           dict(diff='-old\n+new'),dict(diff='-old\n+new',unsupported=True)):
            with self.assertRaises(actions.Unsafe):actions.reverse_bytes(b'new\nnew\n',[patch_data])

    def test_repeated_edits_unrelated_change(self):
        edits=[dict(diff='-one\n+two'),dict(diff='-two\n+three')]
        self.assertEqual(actions.reverse_bytes(b'next\nthree',edits),b'next\none')

    def test_recover_on_second_replace_failure(self):
        second=self.root/'other.py'
        second.write_bytes(b'b')
        orig=self.path.read_bytes()
        plan={self.path:(orig,b'a'),second:(b'b',b'c')}
        real=actions.replace
        def reject(p,*args):
            if p==second:raise PermissionError
            real(p,*args)
        with patch.object(actions,'replace',side_effect=reject),self.assertRaises(actions.Unsafe):
            actions.apply(self.root,plan,self.root.parent/'backs',lambda:True)
        self.assertEqual(self.path.read_bytes(),orig)

class Collision(TestCase):
    def test_delayed_competing_editor_receipt(self):
        import hashlib,json,os
        with TemporaryDirectory() as tmp,patch.dict(os.environ,LOCALAPPDATA=tmp):
            root=Path(tmp).resolve()
            spool=root/'CodeBranch'/'edits'
            spool.mkdir(parents=True)
            path=root/'price.py'
            path.write_bytes(b'def price(): return 42\n')
            digest=hashlib.sha256(path.read_bytes()).hexdigest()
            now=server.time.time()
            item=dict(name='price',file=path.name,time=now,digest=digest)
            with patch.object(server,'MODULES',root):
                for i,(agent,session,version) in enumerate([
                        ('Claude Code','A',digest),('Antigravity','B','old'),('Claude Code','C',digest)]):
                    event=dict(agent=agent,sessionKey=session,task='same',path=str(path),time=now,digest=version)
                    (spool/f'{i}.json').write_text(json.dumps(event))
                    server.editor_edits(root,[item],{path.name:digest})
                    if i<2:self.assertEqual(item['sessionKey'],'A')
                self.assertTrue(item['ambiguous'])
                self.assertFalse({'sessionKey','task','agent'} & item.keys())

    def test_two_turns_same_function(self):
        now=server.time.time()
        for task,channel,second in [('t','b',{'value'}),('u','a',{'value'}),('u','b',{'extra'})]:
            item=dict(time=now,file='a.py',name='price',agent='Codex',task='t',sessionKey='a',codex=True)
            server.correlate([(item,{'value','extra'})],[
                (now,{'a.py':{'value','extra'}},'t','Codex','a'),
                (now,{'a.py':second},task,'Codex',channel)])
            self.assertTrue(item['ambiguous'])
            self.assertFalse({'agent','sessionKey','task'} & item.keys())

    def test_agents_exact_function_ambiguous_and_stale(self):
        event=dict(id='tool',task='a',time=100)
        file='src/main.ts'
        lines={(file,'A','login'):['unique login()','shared code'],(file,'B','logout'):['shared code','unique logout()']}
        def req(s,text='unique login()'):
            return risks.intent(event,{file:risks.marks([text])},s,s)
        a,b=req('codex'),req('claude')
        self.assertEqual(risks.conflicts([a,b],lines,105)[0]['functions'],['A.login'])
        for other in [a,dict(b,failed=True),dict(b,task=None),dict(b,at=1),dict(b,paths={'other':set()})]:
            self.assertFalse(risks.conflicts([a,other],lines,105))
        for text in ['shared code','unique logout()']:
            self.assertFalse(risks.conflicts([a,req('agy',text)],lines,105)[0]['functions'])

    def test_claude_private_markers_not_in_events(self):
        feed=ClaudeFeed()
        feed.ingest(dict(type='assistant',timestamp=100,cwd=str(Path.cwd()),promptId='a',message=dict(content=[
           dict(type='tool_use',id='e',name='Edit',input=dict(file_path='a.py',new_string='private source'))])),Path.cwd())
        self.assertTrue(feed.writes)
        self.assertNotIn('private',str(feed.events)+str(feed.writes))

    def test_codex_claude_and_ide_observations(self):
        import json
        from datetime import datetime,timezone
        with TemporaryDirectory() as tmp:
            root=Path(tmp).resolve()
            now=datetime.now(timezone.utc)
            when=now.isoformat()
            body='    return login(user)'
            (root/'auth.py').write_text('def sign_in(user):\n'+body+'\n')
            def write(name,events):
                p=root/name
                p.write_text(''.join(json.dumps(e)+'\n' for e in events))
                return p
            log=write('codex.jsonl',[
                dict(type='event_msg',timestamp=when,payload=dict(type='task_started',turn_id='codex-task')),
                dict(type='response_item',timestamp=when,payload=dict(type='custom_tool_call',name='apply_patch',
                    call_id='patch-1',input='*** Begin Patch\n*** Update File: auth.py\n@@\n+'+body+'\n*** End Patch'))])
            feed=server.Feed()
            lines={}
            with patch.object(server,'ROOT',root),patch.object(server,'MODULES',root):
                feed.read(log)
                server.scan(lines=lines,sources=[root/'auth.py'])
            claude=ClaudeFeed()
            claude.ingest(dict(type='assistant',cwd=str(root),timestamp=when,promptId='claude-task',
                message=dict(content=[dict(type='tool_use',id='edit',name='Edit',
                                          input=dict(file_path='auth.py',old_string=body))])),root)
            ide=write('ide.jsonl',[dict(type='USER_INPUT',step_index=0),
                dict(type='PLANNER_RESPONSE',step_index=1,created_at=when,tool_calls=[
                  dict(name='replace_file_content',args=dict(TargetFile='auth.py',TargetContent=body))])])
            with patch.object(risks,'sessions',return_value={'test-session':ide}):
                events=risks.external(root)
            for provider,reader in [('Codex',feed),('Claude',claude)]:
                events.extend(risks.intent(e,paths,provider,provider) for e,paths in reader.writes)
            issues=risks.conflicts(events,lines,now.timestamp()+1)
            self.assertEqual(len(issues),3)
            self.assertTrue(all(r['functions']==['sign_in'] for r in issues))
