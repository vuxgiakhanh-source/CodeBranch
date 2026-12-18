import json
import tempfile
import unittest
from unittest.mock import patch
from uuid import uuid4
from pathlib import Path

import antigravity_chat
import claude_chat


class ClaudeOptionsTests(unittest.TestCase):
    def test_model_and_permissions_reach_cli(self):
        import desktop
        root = Path.cwd()
        thread = str(uuid4())
        def fake_turn(args, cwd, previous, session, content, env):
            self.assertEqual(cwd, root)
            self.assertEqual(args[args.index('--resume' if previous else '--session-id') + 1], session)
            self.assertEqual(args[args.index('--permission-prompt-tool') + 1], 'stdio')
            return 0, dict(session_id=session, subtype='success'), ''

        with patch.object(desktop.server, 'snapshot', {'project': {'key': 'p', 'root': str(root)}}), \
             patch.object(claude_chat, 'sessions', return_value=[thread]), \
             patch.object(claude_chat, 'session_open_elsewhere', return_value=False), \
             patch.object(claude_chat, 'executable', return_value='mock'), \
             patch.object(claude_chat, 'run_approval_turn', side_effect=fake_turn) as run:
            api = desktop.DesktopAPI()
            target = dict(provider='claude', project='p', thread=None)
            self.assertIn('thread', api.chat_send(target, 'test'))
            args = run.call_args.args[0]
            self.assertNotIn('--model', args)
            self.assertEqual(args[args.index('--permission-mode') + 1], 'default')
            for model, mode in [('opus','plan'), ('sonnet','acceptEdits'), ('haiku','dontAsk'), ('fable','default')]:
                result = api.chat_send(dict(target, thread=thread, permissionMode=mode), 'test', model)
                self.assertEqual(result['thread'], thread)
                args = run.call_args.args[0]
                self.assertEqual(args[args.index('--permission-mode') + 1], mode)
                self.assertEqual(args[args.index('--model') + 1], model)
            run.reset_mock()
            for change, model in [({'project':'other'}, ''), ({'thread':str(uuid4())}, ''),
                                  ({'permissionMode':'bypassPermissions'}, ''), ({}, '--bad'), ({}, [])]:
                self.assertIn('error', api.chat_send({**target, **change}, 'test', model))
            run.assert_not_called()


class SessionTitleTests(unittest.TestCase):
    def title(self, *rows):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'session.jsonl'
            path.write_text('\n'.join(json.dumps(row, ensure_ascii=False) for row in rows), encoding='utf-8')
            return claude_chat.session_title(path)

    def test_latest_name_wins_over_first_prompt(self):
        self.assertEqual(self.title(
            {'type': 'user', 'message': {'content': 'sửa chat'}},
            {'type': 'ai-title', 'aiTitle': 'Cũ'},
            {'type': 'ai-title', 'aiTitle': 'Sửa khung Chat'}), 'Sửa khung Chat')

    def test_first_prompt_skips_injected_context(self):
        self.assertEqual(self.title(
            {'type': 'user', 'isMeta': True, 'message': {'content': 'meta'}},
            {'type': 'user', 'message': {'content': [
                {'type': 'text', 'text': '<ide_opened_file>x</ide_opened_file>'},
                {'type': 'text', 'text': 'sửa\nphần chat'}]}}), 'sửa phần chat')

    def test_empty_session_has_no_title(self):
        self.assertEqual(self.title({'type': 'user', 'message': None}), '')


class ConversationTests(unittest.TestCase):
    def write(self, folder, rows):
        path = Path(folder) / 'log.jsonl'
        path.write_text('\n'.join(json.dumps(row) for row in rows), encoding='utf-8')
        return path

    def test_claude_keeps_subfolder_rows_and_groups_tools(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            def row(key, role, content, cwd=root):
                return {'uuid': key, 'type': role, 'sessionId': 's', 'cwd': str(cwd), 'message': {'content': content}}
            path = self.write(folder, [
                row('1', 'user', 'go'),
                row('2', 'assistant', [{'type': 'text', 'text': 'ok'}]),
                row('3', 'assistant', [{'type': 'tool_use', 'id': 't', 'name': 'Bash', 'input': {'command': 'ls'}}], root / 'sub'),
                row('4', 'user', [{'type': 'tool_result', 'tool_use_id': 't', 'is_error': True}]),
                {**row('q', 'attachment', ''), 'attachment': {
                    'type': 'queued_command', 'origin': {'kind': 'human'}, 'prompt': [{'type': 'text', 'text': 'nhanh'}]}},
                row('5', 'assistant', [{'type': 'text', 'text': 'elsewhere'}], root.parent)])
            messages = claude_chat.transcript(path, root, 's')
        self.assertEqual([item['text'] for item in messages], ['go', 'ok', 'nhanh'])
        self.assertEqual(messages[1]['tools'], [{'name': 'Bash', 'target': 'ls', 'state': 'failed'}])

    def test_antigravity_log_reads_as_a_chat(self):
        with tempfile.TemporaryDirectory() as folder:
            messages = antigravity_chat.read_ide_log(self.write(folder, [
                {'type': 'USER_INPUT', 'content': '<USER_REQUEST>hi</USER_REQUEST><X>meta</X>'},
                {'type': 'PLANNER_RESPONSE', 'tool_calls': [{'name': 'read_file', 'args': {'Path': 'a.py'}}]},
                {'type': 'GENERIC', 'content': 'output'},
                {'type': 'PLANNER_RESPONSE', 'content': 'done'}]))
        self.assertEqual([(item['role'], item['text']) for item in messages],
                         [('user', 'hi'), ('assistant', ''), ('assistant', 'done')])
        self.assertEqual(messages[1]['tools'][0]['target'], 'a.py')


if __name__ == '__main__':
    unittest.main()
