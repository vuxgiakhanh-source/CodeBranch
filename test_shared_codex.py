import json
from pathlib import Path
import unittest
from unittest.mock import patch

import codex_turn


class SharedCodexTests(unittest.TestCase):
    def simulate(self, opened, events=(), model='', effort=''):
        messages = []
        replies = [{'id': 0, 'result': {}}, {'id': 1, 'result': {'thread': opened}}, *events]
        transport = (map(json.dumps, replies), lambda line: messages.append(json.loads(line)), lambda: True)
        with patch.object(codex_turn, '_shared_url', 'shared'), patch.object(codex_turn, '_connection') as conn:
            conn.return_value.__enter__.return_value = transport
            result = codex_turn.run_turn('codex', Path.cwd(), 'original', 'test', model, effort=effort)
        return result, messages

    def test_same_thread_ignores_other_turn_and_approval(self):
        result, messages = self.simulate({'id': 'original', 'cwd': str(Path.cwd())}, [
            {'method': 'turn/started', 'params': {'threadId': 'original', 'turn': {'id': 'other'}}},
            {'id': 9, 'method': 'item/fileChange/requestApproval',
             'params': {'threadId': 'original', 'turnId': 'other'}},
            {'method': 'turn/completed', 'params': {'threadId': 'original',
                                                    'turn': {'id': 'other', 'status': 'failed'}}},
            {'id': 2, 'result': {'turn': {'id': 'ours'}}},
            {'method': 'turn/completed', 'params': {'threadId': 'original',
                                                    'turn': {'id': 'ours', 'status': 'completed'}}},
        ])
        self.assertTrue(result['completed'])
        self.assertEqual(result['turnId'], 'ours')
        self.assertEqual([m.get('method') for m in messages],
                         ['initialize', 'initialized', 'thread/resume', 'turn/start'])
        self.assertEqual(messages[-1]['params']['threadId'], 'original')

    def test_preview_only_exposes_text_from_the_owned_turn(self):
        import queue
        import threading

        replies = queue.Queue()
        sent = queue.Queue()
        base = Path.cwd()
        lines = (json.dumps(reply) for reply in iter(replies.get, None))
        transport = (lines, lambda line: sent.put(json.loads(line)), lambda: True)
        with patch.object(codex_turn, '_connection') as conn:
            conn.return_value.__enter__.return_value = transport
            worker = threading.Thread(target=codex_turn.run_turn,
                                      args=('codex', base, 'original', 'test', ''), daemon=True)
            worker.start()
            try:
                self.assertEqual(sent.get(timeout=2)['method'], 'initialize')
                replies.put({'id': 0, 'result': {}})
                self.assertEqual(sent.get(timeout=2)['method'], 'initialized')
                self.assertEqual(sent.get(timeout=2)['method'], 'thread/resume')
                replies.put({'id': 1, 'result': {'thread': {'id': 'original', 'cwd': str(base)}}})
                self.assertEqual(sent.get(timeout=2)['method'], 'turn/start')
                replies.put({'id': 2, 'result': {'turn': {'id': 'ours'}}})
                for thread, turn, text in [('other', 'ours', 'Wrong thread'),
                                           ('original', 'other', 'Wrong turn'),
                                           ('original', 'ours', 'Hello '),
                                           ('original', 'ours', 'world')]:
                    replies.put({'method': 'item/agentMessage/delta',
                                 'params': {'threadId': thread, 'turnId': turn,
                                            'itemId': 'msg', 'delta': text}})
                replies.put({'id': 9, 'method': 'example', 'params': {}})
                self.assertEqual(sent.get(timeout=2)['id'], 9)
                self.assertEqual(codex_turn.response_preview(base, 'original'),
                                 {'turn': 'ours', 'item': 'msg', 'text': 'Hello world', 'canStop': True})
                self.assertFalse(codex_turn.response_preview(base, 'other')['canStop'])
                self.assertFalse(codex_turn.interrupt_turn(base, 'other'))
                self.assertTrue(codex_turn.interrupt_turn(base, 'original'))
                stop = sent.get(timeout=2)
                self.assertEqual(stop['method'], 'turn/interrupt')
                self.assertEqual(stop['params'], {'threadId': 'original', 'turnId': 'ours'})
                replies.put({'method': 'turn/completed', 'params': {
                    'threadId': 'original', 'turn': {'id': 'ours', 'status': 'completed'}}})
            finally:
                replies.put(None)
                worker.join(timeout=2)
            self.assertFalse(codex_turn.response_preview(base, 'original')['canStop'])

    def test_no_send_on_mismatch_or_new_activity(self):
        for change in [{'id': 'other'}, {'cwd': str(Path.cwd().parent)}, {'status': {'type': 'active'}}]:
            result, messages = self.simulate({'id': 'original', 'cwd': str(Path.cwd()), **change})
            self.assertFalse(result['sent'])
            self.assertEqual(messages[-1]['method'], 'thread/resume')

    def test_active_writer_conflict_is_reported_before_turn_start(self):
        messages = []
        replies = [{'id': 0, 'result': {}},
                   {'id': 1, 'error': {'message': 'thread already has an active writer'}}]
        transport = (map(json.dumps, replies), lambda line: messages.append(json.loads(line)), lambda: True)
        with patch.object(codex_turn, '_connection') as conn:
            conn.return_value.__enter__.return_value = transport
            result = codex_turn.run_turn('codex', Path.cwd(), 'original', 'test', '')
        self.assertTrue(result['writerBusy'])
        self.assertFalse(result['sent'])
        self.assertEqual([m.get('method') for m in messages],
                         ['initialize', 'initialized', 'thread/resume'])

    def test_effort_is_sent_on_turn_start(self):
        _, messages = self.simulate({'id': 'original', 'cwd': str(Path.cwd())},
                                    model='example', effort='high')
        self.assertEqual(messages[-1]['method'], 'turn/start')
        self.assertEqual(messages[-1]['params']['effort'], 'high')
        self.assertEqual(messages[-1]['params']['model'], 'example')

    def test_unsupported_level_never_starts_a_turn(self):
        import codex_chat
        with patch.object(codex_chat, 'executable', return_value='codex'), \
                patch.object(codex_chat, 'available_models', return_value={'example': {'efforts': ['low']}}), \
                patch.object(codex_chat, 'run_turn') as run:
            self.assertIn('error', codex_chat.start_conversation('.', 'test', 'example', [], effort='high'))
            self.assertIn('error', codex_chat.send_selection('.', 'original', 'test', 'example', [], effort='high'))
            run.assert_not_called()

    def test_desktop_node_service_allowed_but_renderer_and_other_apps_excluded(self):
        from unittest.mock import Mock
        import shared_codex
        desktop = Path('app/ChatGPT.exe')
        def process(path, *args):
            proc = Mock()
            proc.exe.return_value = str(path)
            proc.cmdline.return_value = args
            return proc
        app = process(desktop)
        node_args = ('--type=utility', '--utility-sub-type=node.mojom.NodeService')
        node = process(desktop, *node_args)
        app.children.return_value = [process(desktop, '--type=renderer'),
                                     process('other.exe', *node_args), node]
        with patch.object(shared_codex.psutil, 'Process') as current:
            current.return_value.children.return_value = [app, process('other.exe')]
            self.assertEqual(list(shared_codex.client_processes(desktop)), [app, node])
