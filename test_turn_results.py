import unittest
from unittest.mock import patch
from pathlib import Path
from codex_chat import command_details, format_messages
from turn_results import codex_runs, evidence, antigravity_turns, claude_turns


class TurnEvidence(unittest.TestCase):
    def test_static_checks_are_not_tests(self):
        run = evidence(r'pwsh.exe -Command "Set-Location frontend; .\node_modules\.bin\tsc.cmd --noEmit"', 0)
        self.assertEqual(run['label'], 'TypeScript · lệnh ghép')
        self.assertFalse(run['test'])
        self.assertEqual(evidence(r'"C:\\Tools\\pwsh.exe" -Command "Set-Location frontend; .\\node_modules\\.bin\\eslint.cmd src"', 0)['label'], 'ESLint · lệnh ghép')
        self.assertEqual(evidence('npx eslint src', 1)['state'], 'failed')
        self.assertNotIn('ESLint', evidence('echo eslint')['label'])

    def test_codex_repeated_prompt(self):
        def sample(key,code):
            return dict(id=key,status='completed',items=[
                dict(type='userMessage',id='q'+key,content=[dict(type='text',text='same')]),
                dict(type='commandExecution',id=key,command='npm test',exitCode=code),
                dict(type='agentMessage',id='a'+key,text='done')])
        items=format_messages([sample('b',1),sample('a',0)],Path.cwd(),'thread')
        self.assertEqual([(x['turn'],x['runs'][0]['code']) for x in items if 'runs' in x],[('a',0),('b',1)])

    def test_only_metadata(self):
        result=evidence(r'"C:\Program Files\pwsh.exe" -Command ".\.venv\Scripts\python.exe -m unittest private_name"',0)
        self.assertTrue(result['test'])
        self.assertNotIn('private_name',str(result))
        self.assertEqual(evidence('npm test')['state'],'unknown')
        self.assertFalse(evidence('echo pytest')['test'])

    @patch('codex_chat.shutil.which', return_value='codex')
    @patch('codex_chat._history')
    def test_command_details_match_turn_and_command(self, history, _which):
        def turn(key, output, code):
            return dict(id=key, items=[dict(type='commandExecution', id='same',
                                           command='npm test', aggregatedOutput=output, exitCode=code)])
        history.return_value = [turn('other', 'passed', 0), turn('wanted', 'x' * 12000 + 'failed', 1)]
        result = command_details(Path.cwd(), 'thread', 'wanted', 'same')
        self.assertEqual(result['exitCode'], 1)
        self.assertTrue(result['output'].endswith('failed'))
        self.assertTrue(result['outputTruncated'])
        self.assertEqual(len(result['output']), 12000)
        history.assert_called_with('codex', Path.cwd(), 'thread')
        self.assertIn('error', command_details(Path.cwd(), 'thread', 'missing', 'same'))
        self.assertIn('error', command_details(Path.cwd(), 'thread', 'wanted', 'missing'))

    def test_windows_test_command(self):
        root = Path.cwd()
        base = dict(cwd=str(root), sessionId='a')
        tool = dict(type='tool_use', id='k', name='PowerShell', input=dict(command='npm.cmd test'))
        rows = [dict(base, uuid='1', type='user', message=dict(content='check')),
                dict(base, uuid='2', parentUuid='1', type='assistant', message=dict(content=[tool]))]
        run = claude_turns(rows, root, 'a')[0]['runs'][0]
        self.assertTrue(run['test'])
        self.assertEqual(run['state'], 'unknown')
        self.assertTrue(evidence('npm.cmd run test -- file')['test'])
        self.assertFalse(evidence('npm.cmd run test-other')['test'])
        self.assertFalse(evidence('echo npm.cmd test')['test'])

    def test_claude_branch(self):
        root=Path.cwd()
        def row(key,parent,content,kind='user',sid='a'):
            return dict(uuid=key,parentUuid=parent,cwd=str(root),sessionId=sid,
                        type=kind,message=dict(content=content))
        call=dict(type='tool_use',id='k',name='Bash',input=dict(command='pytest'))
        done=dict(type='tool_result',tool_use_id='k',is_error=True)
        rows=[row('1',None,'same'),row('2','1',[call],'assistant'),row('3','1','same'),
              row('4','3',[done]),row('5','2',[done],sid='b')]
        turns=claude_turns(rows,root,'a')
        self.assertEqual(turns[0]['runs'][0]['state'],'unknown')
        self.assertFalse(turns[1]['runs'])
        self.assertEqual(claude_turns(rows+[row('6','2',[done])],root,'a')[0]['runs'][0]['state'],'failed')

    def test_codex_runtime_provisioning_failure(self):
        result = codex_runs(dict(id='turn',items=[
            dict(type='commandExecution',id='cmd',exitCode=-1,command='Write-Output smoke',
                 aggregatedOutput='Failed to create unified exec process: app runtime provisioning service is unavailable; refusing helper fallback')
        ]))[0]
        self.assertEqual(result['issue'],'runtimeUnavailable')
        self.assertEqual(result['state'],'failed')
        self.assertNotIn('aggregatedOutput',result)

    def test_antigravity_steps(self):
        prompt=dict(step_index=4,type='USER_INPUT',content='<USER_REQUEST>same</USER_REQUEST>')
        call=dict(name='run_command',args=dict(CommandLine='node --test'))
        plan=dict(step_index=5,type='PLANNER_RESPONSE',tool_calls=[call])
        result=dict(step_index=6,type='GENERIC',status='DONE',
                    content='Created At: t\nCompleted At: t\n'*2+'Command exited with code 1.\n')
        def run(*events):
            return antigravity_turns([prompt,*events])[0]['runs'][0]
        self.assertEqual(run(plan,result)['code'],1)
        self.assertIsNone(run(plan,dict(result,step_index=7))['code'])
        self.assertIsNone(run(dict(plan,tool_calls=[call,call]),result)['code'])
        self.assertIsNone(run(plan,dict(prompt,step_index=6),dict(result,step_index=7))['code'])
