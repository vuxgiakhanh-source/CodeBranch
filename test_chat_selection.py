import unittest
from unittest.mock import patch
import codex_chat as chat

class ChatSelectionTests(unittest.TestCase):
    def test_app_server_setup_error_is_reported_before_sending(self):
        import io
        import json
        from pathlib import Path
        from unittest.mock import MagicMock
        import codex_turn

        for phase, replies in (
            ('khởi tạo', [{'id':0, 'error':{'message':'Unsupported client'}}]),
            ('cuộc trò chuyện', [{'id':0,'result':{}}, {'id':1,'error':{'message':'Thread unavailable'}}]),
        ):
            with self.subTest(phase=phase):
                process = MagicMock()
                process.__enter__.return_value = process
                process.stdout = io.StringIO(''.join(json.dumps(row)+'\n' for row in replies))
                process.stdin = io.StringIO()
                process.poll.return_value = 0
                with patch.object(codex_turn.subprocess,'Popen',return_value=process):
                    result = codex_turn.run_turn('codex',Path.cwd(),'thread','Read README','')
                self.assertFalse(result['sent'])
                self.assertIn(phase,result['error'])
                self.assertIn(replies[-1]['error']['message'],result['error'])
                self.assertNotIn('turn/start',process.stdin.getvalue())

    def test_mxc_opt_in_is_passed_only_to_the_chat_app_server(self):
        import os
        from pathlib import Path
        import codex_turn

        if os.name != 'nt':
            self.skipTest('Windows sandbox selection')
        for setting, expected in (
            ('0', ['codex', 'app-server']),
            ('1', ['codex', '-c', 'windows.sandbox=mxc', 'app-server']),
        ):
            with self.subTest(setting=setting), \
                 patch.dict(os.environ, {'CODEBRANCH_CODEX_MXC': setting}), \
                 patch.object(codex_turn.subprocess, 'Popen', side_effect=OSError) as launch:
                codex_turn.run_turn('codex', Path.cwd(), None, 'Read README', '')
            self.assertEqual(launch.call_args.args[0], expected)

    def test_chat_renders_only_applied_turn_files_and_scopes_images(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory

        with TemporaryDirectory() as directory:
            root = Path(directory)
            image = root/'capture.png'
            image.write_bytes(b'\x89PNG\r\n\x1a\n')
            [prompt, first, reply] = chat.format_messages([
                dict(id='one', status='completed', items=[
                    dict(id='prompt', type='userMessage', content=[
                        dict(type='text', text='Look'), dict(type='localImage', path=str(image))]),
                    dict(id='first', type='agentMessage', text='Working'),
                    dict(type='fileChange', status='completed', changes=[
                        dict(path='app.js', diff='--- a/app.js\n+++ b/app.js\n@@ -1 +1 @@\n-old\n+new')]),
                    dict(type='fileChange', status='declined', changes=[dict(path='other.js', diff='+ignored')]),
                    dict(id='reply', type='agentMessage', text='Done'),
                ]),
            ], root, 'thread')
            self.assertNotIn('changes', first)
            self.assertEqual(reply['changes']['files'], [dict(path='app.js', added=1, removed=1)])
            self.assertTrue(chat.chat_image(root, 'thread', prompt['images'][0]).startswith('data:image/png;'))
            self.assertIsNone(chat.chat_image(root, 'other-thread', prompt['images'][0]))

    def test_pasted_image_is_sent_as_an_attachment(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        import desktop

        storage = TemporaryDirectory()
        self.addCleanup(storage.cleanup)
        api = desktop.DesktopAPI(Path(storage.name))
        self.assertIsNone(api.chat_paste_image('data:image/png;base64,SGVsbG8='))
        image = api.chat_paste_image(
            'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAA'
            'C0lEQVR42mP8/x8AAwMCAO+aF+0AAAAASUVORK5CYII=')
        self.assertTrue(Path(image).read_bytes().startswith(b'\x89PNG'))
        with patch.object(chat, 'run_turn') as run:
            chat._send_turn('codex', '.', 'thread', 'Look', '', [image, 'notes.txt'])
        run.assert_called_once_with('codex', '.', 'thread',
                                    'Look\n\nTệp tham chiếu trên máy này:\nnotes.txt', '', [image])

    @patch.object(chat,'active_turn',return_value=False)
    @patch.object(chat,'run_turn',return_value={'completed':True})
    @patch.object(chat,'pending_messages',return_value=[])
    @patch.object(chat,'_history',return_value=[dict(status='completed',items=[])])
    @patch.object(chat,'available_models',return_value={'chosen':'Chosen'})
    @patch.object(chat.shutil,'which',return_value='codex')
    def test_model(self,which,models,history,pending,run,active):
        def send():
            return chat.send_selection('.', 'thread', 'x', 'chosen', [])
        for pending.return_value in (None,[{}]):
            self.assertIn('error',send())
        pending.return_value=[]
        history.return_value[0]['status']='inProgress'
        self.assertIn('error',send())
        run.assert_not_called()
        history.return_value[0]['status']='completed'
        self.assertTrue(send()['completed'])
        run.assert_called_once_with('codex','.','thread','x','chosen')

        chat.send_selection('.', 'thread', 'x', '', ['D:/tệp.txt'])
        self.assertIn('D:/tệp.txt',run.call_args.args[3])
        active.return_value=True
        self.assertIn('error',send())
        self.assertEqual(run.call_count,2)

class WaitingSendTests(unittest.TestCase):
    def test_waits_for_active_turn_and_sends_file_reference_once(self):
        import tempfile
        from pathlib import Path
        with tempfile.TemporaryDirectory() as tmp:
            image = Path(tmp) / 'attachment.txt'
            image.touch()
            with patch.object(chat.shutil, 'which', return_value='codex'), \
                 patch.object(chat, 'active_turn', side_effect=[True, True, False]), \
                 patch.object(chat, '_history', side_effect=[
                     [dict(status='inProgress', items=[])], [dict(status='completed', items=[])]]), \
                 patch.object(chat, 'pending_messages', return_value=[]), \
                 patch.object(chat, 'run_turn', return_value={'completed': True}) as run, \
                 patch.object(chat.time, 'sleep'):
                self.assertTrue(chat.send_selection('.', 'thread', 'Next', '', [str(image)],
                                                    still_selected=lambda: True)['completed'])
            run.assert_called_once()
            self.assertIn(str(image), run.call_args.args[3])

    def test_project_change_stops_wait_before_sending(self):
        with patch.object(chat.shutil, 'which', return_value='codex'), \
             patch.object(chat, 'active_turn', return_value=True), \
             patch.object(chat, '_history', return_value=[dict(status='inProgress', items=[])]), \
             patch.object(chat, 'run_turn') as run:
            result = chat.send_selection('.', 'thread', 'Next', '', [], still_selected=lambda: False)
        self.assertIn('Tin chưa gửi', result['error'])
        run.assert_not_called()


    @patch.object(chat, 'executable', return_value='codex')
    @patch.object(chat, 'active_turn', return_value=False)
    @patch.object(chat, '_history', return_value=[dict(status='completed', items=[])])
    @patch.object(chat, 'pending_messages', return_value=[])
    @patch.object(chat, 'run_turn', return_value={'writerBusy': True, 'sent': False})
    @patch.object(chat.subprocess, 'run')
    def test_busy_writer_queues_once_without_reporting_a_completed_turn(self, cli, turn, pending, *_):
        cli.return_value.returncode = 0
        result = chat.send_selection('.', 'thread', '-hello', '', [])
        self.assertEqual(result, dict(threadId='thread', sent=True, completed=False, queued=True))
        self.assertEqual(cli.call_args.args[0],
                         ['codex', 'queue', '--thread', 'thread', '--message=-hello', '--resume'])
        cli.assert_called_once()
        turn.return_value = {'sent': True, 'completed': False}
        self.assertFalse(chat.send_selection('.', 'thread', 'other', '', []).get('queued', False))
        cli.assert_called_once()
        turn.return_value = {'writerBusy': True, 'sent': False}
        pending.side_effect = [[], [{'id': 'already-queued'}]]
        self.assertIn('error', chat.send_selection('.', 'thread', 'other', '', []))
        cli.assert_called_once()


    @patch.object(chat, 'executable', return_value='codex')
    @patch.object(chat, 'active_turn', return_value=False)
    @patch.object(chat, '_history', return_value=[dict(status='completed', items=[])])
    @patch.object(chat, 'pending_messages', return_value=[])
    @patch.object(chat, 'run_turn', return_value={'writerBusy': True, 'sent': False})
    @patch.object(chat, '_request')
    def test_busy_writer_queues_image_as_typed_input(self, request, turn, pending, history, active, executable):
        from pathlib import Path
        import tempfile

        def acknowledge(codex, root, method, params, *, experimental):
            self.assertEqual(method, 'thread/queue/add')
            self.assertTrue(experimental)
            self.assertEqual(params['threadId'], 'thread')
            self.assertEqual(params['input'], [
                {'type': 'text', 'text': 'Look'},
                {'type': 'localImage', 'path': str(image)},
            ])
            return {'queuedSubmission': {'id': 'queued', 'clientUserMessageId': params['clientUserMessageId']}}

        with tempfile.TemporaryDirectory() as tmp:
            image = Path(tmp) / 'follow-up.png'
            image.touch()
            request.side_effect = acknowledge
            self.assertTrue(chat.send_selection('.', 'thread', 'Look', '', [str(image)])['queued'])
            request.assert_called_once()
            active.return_value = True
            turn.reset_mock()
            self.assertTrue(chat.send_selection('.', 'thread', 'Look', '', [str(image)])['queued'])
            turn.assert_not_called()
            request.side_effect = None
            request.return_value = {'queuedSubmission': {'id': 'other', 'clientUserMessageId': 'different'}}
            self.assertFalse(chat.send_selection('.', 'thread', 'Look', '', [str(image)]).get('sent', False))
            def acknowledge_image_only(codex, root, method, params, *, experimental):
                self.assertEqual(params['input'], [{'type': 'localImage', 'path': str(image)}])
                return {'queuedSubmission': {'id': 'second', 'clientUserMessageId': params['clientUserMessageId']}}
            pending.return_value = [{'id': 'first'}]
            request.side_effect = acknowledge_image_only
            self.assertTrue(chat.send_selection('.', 'thread', '', '', [str(image)],
                                                still_selected=lambda: True)['queued'])


class WatchTests(unittest.TestCase):
    @patch.object(chat,'read_chat',return_value={'messages':[]})
    @patch.object(chat,'pending_messages',return_value=[])
    @patch.object(chat,'chat_cursor')
    @patch.object(chat.time,'sleep')
    def test_updates_only_on_change(self,sleep,path,pending,read):
        import tempfile
        from pathlib import Path
        with tempfile.TemporaryDirectory() as tmp:
            log=Path(tmp)/'sample.jsonl'
            log.write_text('1')
            path.return_value=log
            cursor=chat.watch_chat(tmp,'one')['cursor']
            self.assertTrue(chat.watch_chat(tmp,'one',cursor)['unchanged'])
            self.assertEqual(read.call_count,1)
            log.write_text('12')
            changed=chat.watch_chat(tmp,'one',cursor)['cursor']
            self.assertNotEqual(cursor,changed)
            pending.return_value=[{'id':'queued'}]
            self.assertNotEqual(changed,chat.watch_chat(tmp,'one',changed)['cursor'])
            read.assert_called_with(tmp,'one')
            pending.assert_called_with('one')

    @patch.object(chat,'chat_cursor')
    def test_live_desktop_turn(self,path):
        import tempfile
        from pathlib import Path
        with tempfile.TemporaryDirectory() as tmp:
            log=Path(tmp)/'sample.jsonl'
            path.return_value=log
            log.write_text('{"type":"event_msg","payload":{"type":"task_started"}}\n'+' '*66000+'\n')
            self.assertTrue(chat.active_turn('one'))
            with log.open('a') as output:
                output.write('{"type":"event_msg","payload":{"type":"task_complete"}}\n')
            self.assertFalse(chat.active_turn('one'))


class ChatRoutingTests(unittest.TestCase):
    def test_explicit_target_and_cursor_stay_with_requested_session(self):
        import desktop

        first, second, latest = [f"01a27a87-86be-7571-8048-77da6684fe5{last}" for last in "abc"]
        workspace = {"project": {"key": "lms", "root": "trial"}, "chatThread": latest}
        sessions = {first: "First", second: "Second", latest: "Latest"}

        def project_threads(root, thread=None):
            self.assertEqual(root, "trial")
            return sessions if thread is None else {thread: sessions[thread]} if thread in sessions else {}

        api = desktop.DesktopAPI()
        with patch.object(desktop.server, "snapshot", workspace), \
             patch.object(desktop, "project_threads", side_effect=project_threads), \
             patch.object(desktop, "send_selection", return_value={"completed": True}) as send, \
             patch.object(desktop, "watch_chat", return_value={"cursor": ["stamp"]}) as watch:
            self.assertEqual(api.chat_options("lms"), sessions)
            self.assertEqual(api.chat_options("stale"), {})
            for thread in sessions:
                target = dict(provider="codex", project="lms", thread=thread)
                self.assertTrue(api.chat_send(target, "Prompt")["completed"])
                self.assertEqual(send.call_args.args,("trial", thread, "Prompt", "", None))
                self.assertTrue(send.call_args.kwargs['still_selected']())
            for invalid in [
                dict(provider="claude", project="lms", thread=first),
                dict(provider="codex", project="stale", thread=first),
                dict(provider="codex", project="lms", thread=latest[:-1] + "d"),
            ]:
                self.assertIn("error", api.chat_send(invalid, "Prompt"))
            self.assertEqual(send.call_count, 3)
            self.assertEqual(api.chat_history(first, [latest, ["stale"]], "lms")["cursor"],
                             [first, ["stamp"]])
            watch.assert_called_once_with("trial", first, None)


    def test_codex_link_resolves_and_adds_a_workspace_only_on_explicit_open(self):
        from pathlib import Path
        import desktop

        thread = '01a27a87-86be-7571-8048-77da6684fe5a'
        workspace = Path.cwd()
        key = desktop.server.project_id(workspace)
        api = desktop.DesktopAPI()
        with patch.object(desktop, 'thread_workspace', return_value=workspace) as lookup, \
             patch.object(desktop.server, 'snapshot', {'project': {'key': 'other'}}), \
             patch.object(desktop.server, 'projects', {key: (workspace, None)}):
            self.assertEqual(api.chat_resolve_thread('codex://threads/' + thread),
                             {'project': key, 'thread': thread})
            self.assertIn('error',api.chat_resolve_thread('https://example.com/' + thread))
            lookup.assert_called_once_with(thread)
            with patch.object(desktop.server, 'projects', {}), \
                 patch('run_history.remember_root', return_value=key) as remember:
                self.assertIn('error', api.chat_resolve_thread(thread, add_project=False))
                remember.assert_not_called()
                self.assertEqual(api.chat_resolve_thread(thread), {'project': key, 'thread': thread})
                remember.assert_called_once_with(workspace)

    def test_link_to_subfolder_thread_stays_in_its_worktree(self):
        import os
        import sqlite3
        from contextlib import closing
        from pathlib import Path
        from tempfile import TemporaryDirectory

        with TemporaryDirectory() as directory:
            base = Path(directory).resolve()
            main, worktree = base/'main', base/'worktree'
            (main/'.git').mkdir(parents=True)
            nested = worktree/'backend'
            nested.mkdir(parents=True)
            (worktree/'.git').write_text('gitdir: ../main/.git/worktrees/demo', encoding='utf-8')
            with closing(sqlite3.connect(base/'state_5.sqlite')) as db, db:
                db.execute('''CREATE TABLE threads(id, title, cwd, archived, originator, agent_role, updated_at)''')
                db.execute('INSERT INTO threads VALUES(?,?,?,?,?,?,?)',
                           ('nested', 'From backend', str(nested), 0, 'Codex Desktop', None, 1))
            with patch.dict(os.environ, {'CODEX_HOME': str(base)}):
                self.assertEqual(chat.thread_workspace('nested'), worktree)
                self.assertEqual(chat.project_threads(worktree, 'nested'), {'nested': 'From backend'})
                self.assertEqual(chat.project_threads(main, 'nested'), {})


    def test_workspace_normalizes_windows_long_path(self):
        import os
        import sqlite3
        import tempfile
        from contextlib import closing
        from pathlib import Path

        if os.name != 'nt':
            self.skipTest('Windows path spelling')
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory).resolve()
            with closing(sqlite3.connect(root/'state_5.sqlite')) as db, db:
                db.execute('''
                    CREATE TABLE threads(id, cwd, archived, originator, agent_role)
                ''')
                long_path = chr(92)*2+'?'+chr(92)+str(root)
                db.execute('INSERT INTO threads VALUES(?,?,?,?,?)',
                           ('test-id', long_path, 0, 'Codex Desktop', None))
            with patch.dict(os.environ, {'CODEX_HOME': str(root)}):
                self.assertEqual(chat.thread_workspace('test-id'), root)


    def test_first_prompt_creates_a_conversation_without_resuming_old_thread(self):
        import desktop

        new_id = '01a27a87-86be-7571-8048-77da6684fe5a'
        old_id = '01a27a87-86be-7571-8048-77da6684fe5b'
        target = dict(provider='codex', project='lms')
        snapshot = {'project': {'key': 'lms', 'root': 'trial'}, 'chatThread': old_id}
        with patch.object(desktop.server, 'snapshot', snapshot),              patch.object(chat.shutil, 'which', return_value='codex'),              patch.object(chat, 'run_turn', return_value={'threadId': new_id, 'completed': True}) as run,              patch.object(desktop, 'send_selection') as resume:
            api = desktop.DesktopAPI()
            self.assertIn('error', api.chat_send(target, 'First prompt'))
            run.assert_not_called()
            self.assertEqual(api.chat_send(dict(target, thread=None), 'First prompt'),
                             {'threadId': new_id, 'completed': True})
            run.assert_called_once_with('codex', 'trial', None, 'First prompt', '')
            resume.assert_not_called()


    def test_declined_write_is_not_an_applied_diff(self):
        from pathlib import Path

        applied = dict(type='fileChange',status='completed',
                       changes=[dict(path='src/applied.ts',diff='+const saved = true')])
        declined = dict(type='fileChange',status='declined',
                        changes=[dict(path='src/not-saved.ts',diff='+const rejected = true')])
        with patch.object(chat.shutil,'which',return_value='codex'),              patch.object(chat,'_history',return_value=[
                 dict(id='other',items=[applied]),
                 dict(id='target',status='completed',items=[declined]),
                 dict(id='mixed',status='completed',items=[applied,declined]),
             ]):
            result=chat.prompt_changes(Path.cwd(),'thread','target')
            self.assertEqual(result['files'],[])
            self.assertEqual(result['attempts'],[dict(status='declined',path='src/not-saved.ts')])
            mixed=chat.prompt_changes(Path.cwd(),'thread','mixed')
            self.assertEqual([file['path'] for file in mixed['files']],['src/applied.ts'])
            self.assertEqual(mixed['attempts'],result['attempts'])
