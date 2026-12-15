import unittest
from unittest.mock import patch
import codex_chat as chat

class ChatSelectionTests(unittest.TestCase):
    @patch.object(chat,'active_turn',return_value=False)
    @patch.object(chat.subprocess,'run')
    @patch.object(chat,'pending_messages',return_value=[])
    @patch.object(chat,'_history',return_value=[dict(status='completed',items=[])])
    @patch.object(chat,'available_models',return_value={'chosen':'Chosen'})
    @patch.object(chat.shutil,'which',return_value='codex')
    def test_model(self,which,models,history,pending,run,active):
        run.return_value.returncode=0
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
        self.assertEqual(run.call_args.args[0][-4:],['--model','chosen','thread','-'])

        chat.send_selection('.', 'thread', 'x', '', ['D:/tệp.txt'])
        self.assertEqual(run.call_args.args[0],['codex','exec','resume','thread','-'])
        self.assertIn('D:/tệp.txt',run.call_args.kwargs['input'].decode())
        active.return_value=True
        self.assertIn('error',send())
        self.assertEqual(run.call_count,2)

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
