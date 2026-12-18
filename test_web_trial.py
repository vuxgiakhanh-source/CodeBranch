import threading
import base64
import hashlib
import unittest
from unittest.mock import Mock
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import web_trial


class WebTrial(unittest.TestCase):
    @unittest.skipUnless(Path(r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe').exists(), 'Edge')
    def test_dev_bootstrap_is_receive_only(self):
        paths, sent = [], []
        class Handler(BaseHTTPRequestHandler):
            protocol_version = 'HTTP/1.1'
            def log_message(self, *args):
                pass

            def do_GET(self):
                if self.headers.get('Upgrade','').lower() == 'websocket':
                    paths.append(self.path)
                    key = self.headers['Sec-WebSocket-Key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
                    self.send_response(101)
                    self.send_header('Upgrade','websocket')
                    self.send_header('Connection','Upgrade')
                    self.send_header('Sec-WebSocket-Accept', base64.b64encode(hashlib.sha1(key.encode()).digest()).decode())
                    self.end_headers()
                    self.wfile.write(b'\x81\x05Ready')
                    self.close_connection = True
                    self.connection.settimeout(1)
                    try:
                        if self.rfile.read(1) == b'\x81':
                            sent.append(self.path)
                    except TimeoutError:
                        pass
                    return
                html = b"""<p>Waiting</p><script>
                    const root='ws://'+location.host;
                    new WebSocket(root+'/chat');
                    const dev=new WebSocket(root+'/_next/hmr?id=example');
                    dev.onmessage=e=>{dev.send('outbound');document.querySelector('p').textContent=e.data}
                    </script>"""
                self.send_response(200)
                self.send_header('Content-Type','text/html')
                self.send_header('Content-Length',str(len(html)))
                self.end_headers()
                self.wfile.write(html)

        with ThreadingHTTPServer(('127.0.0.1',0),Handler) as server:
            threading.Thread(target=server.serve_forever,daemon=True).start()
            try:
                rows=web_trial.run(dict(url=f'http://127.0.0.1:{server.server_port}',expected='Ready'))['rows']
            finally:
                server.shutdown()
        self.assertTrue(all(row['matched'] for row in rows), [r['limits'] for r in rows])
        self.assertEqual(paths, ['/_next/hmr?id=example']*2)
        self.assertEqual(sent, [])

    def test_dev_channel_only_same_server_and_no_outbound_messages(self):
        origin = 'http://localhost:5173'
        for url in ('ws://localhost:5174/_next/hmr', 'ws://localhost:5173/chat',
                    'ws://localhost:5173/_next/hmr?other=1', 'ws://localhost:5173@other/_next/hmr'):
            ws = Mock(url=url)
            web_trial.dev_channel(ws, origin)
            ws.close.assert_called_once()
            ws.connect_to_server.assert_not_called()
        ws = Mock(url='ws://localhost:5173/_next/hmr?id=sample-1')
        web_trial.dev_channel(ws, origin)
        ws.connect_to_server.assert_called_once()
        ws.on_message.call_args.args[0]('write')
        ws.connect_to_server.return_value.send.assert_not_called()

    @unittest.skipUnless(Path(r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe').exists(), 'Edge')
    def test_opposite_status_and_existing_text(self):
        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_GET(self):
                self.send_response(200)
                self.send_header('Content-Type', 'text/html;charset=utf-8')
                self.end_headers()
                text = 'Chưa hoàn tất' if self.path == '/' else 'Hoàn tất'
                self.wfile.write(f'<p>{text}</p><button>Xem</button>'.encode())

        with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            try:
                cases = [dict(path=p, click='Xem', expected='Hoàn tất', explicit=True)
                         for p in ('/', '/existing')]
                rows = web_trial.run_cases(f'http://127.0.0.1:{server.server_port}', cases)['rows']
            finally:
                server.shutdown()
        for row in rows[:2]:
            self.assertFalse(row['matched'])
            self.assertIn('Không thấy nguyên văn mong đợi', row['issues'])
        for row in rows[2:]:
            self.assertIn('Chữ đã có trước khi bấm', row['limits'])

    def test_local_only(self):
        for url in ('https://example.org', 'http://localhost:80', 'http://localhost:3123@other',
                    'http://localhost:3123/x?token=a', 'http://127.0.0.1:8080/../secret',
                    'http://localhost:3000//other'):
            with self.subTest(url=url), self.assertRaises(ValueError):
                web_trial.plan(dict(url=url))
        with self.assertRaises(ValueError):
            web_trial.plan(dict(url='http://localhost:3000', other='//other.com'))

    @unittest.skipUnless(Path(r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe').exists(), 'Edge')
    def test_click_and_mobile_regression(self):
        writes = []

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_POST(self):
                writes.append(self.path)
                self.send_error(405)

            def do_GET(self):
                self.send_response(200)
                self.send_header('Content-Type', 'text/html')
                self.end_headers()
                self.wfile.write(b'<button onclick="this.innerText=\'Success\'">Start</button>'
                                 if self.path == '/' else
                                 b'<div style="width:600px">Schedule</div>'
                                 b'<script>fetch("/save",{method:"POST"}).catch(()=>{})</script>')

        with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            try:
                rows = web_trial.run(dict(url=f'http://127.0.0.1:{server.server_port}', click='Start',
                                          expected='Success', other='/calendar', related='Schedule'))['rows']
            finally:
                server.shutdown()
        self.assertEqual(writes, [])
        self.assertEqual(len(rows), 4)
        self.assertTrue(all(r.get('image') and r['matched'] for r in rows))
        self.assertEqual([r['issues'] for r in rows], [[], [], [], ['Tràn ngang']])
        self.assertTrue(rows[-1]['limits'])
