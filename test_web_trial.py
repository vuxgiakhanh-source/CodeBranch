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

    @unittest.skipUnless(Path(r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe').exists(), 'Edge')
    def test_browser_trace_distinguishes_responses_and_exceptions(self):
        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_GET(self):
                if self.path.startswith('/api/'):
                    self.send_response(503 if '/error?' in self.path else 200)
                    self.end_headers()
                    return
                self.send_response(200)
                self.send_header('Content-Type', 'text/html')
                self.end_headers()
                self.wfile.write(b"""<p>Ready</p><script>
                    const mode = location.pathname.slice(1);
                    if (mode === 'uncaught') setTimeout(() => {throw new Error('private error')}, 10);
                    if (['ok','error','caught'].includes(mode)) {
                        (async () => {
                            try {
                                const response = await fetch('/api/' + (mode === 'ok' ? 'ok' : 'error') + '?token=private');
                                if (mode === 'caught' && !response.ok) throw new Error('private error');
                            } catch {
                                window.dispatchEvent(new CustomEvent('codebranch:catch', {detail:'exam.refresh'}));
                            }
                        })();
                    }
                    </script>""")

        with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            try:
                origin = f'http://127.0.0.1:{server.server_port}'
                cases = [dict(path='/'+mode, click='', expected='Ready')
                         for mode in ('ok', 'error', 'caught', 'uncaught')]
                rows = web_trial.run_cases(origin, cases, automatic=False)['rows']
            finally:
                server.shutdown()
        for row in rows:
            events = row['webTrace']['events']
            mode = row['path'][1:]
            with self.subTest(mode=mode, width=row['width']):
                self.assertFalse(row['webTrace']['replay'])
                self.assertNotIn('private', str(events))
                documents = [event for event in events if event.get('resource') == 'document']
                self.assertEqual(documents, [dict(kind='request', order=1, method='GET', path=row['path'], resource='document')])
                self.assertTrue(any(event['kind']=='navigation' and event['path']==row['path'] for event in events))
                self.assertIn(dict(kind='response', order=2, request=1, status=200),events)
                events = [event for event in events if event['kind']!='navigation'
                          and event.get('resource')!='document' and event.get('request')!=1]
                offset = events[0]['order'] - 1
                events = [dict(event, order=event['order']-offset,
                               **({'request':event['request']-offset} if 'request' in event else {})) for event in events]
                if mode == 'uncaught':
                    self.assertEqual(events, [dict(kind='uncaught', order=1)])
                    continue
                self.assertEqual(events[:2], [
                    dict(kind='request', order=1, method='GET', path='/api/'+('ok' if mode=='ok' else 'error')),
                    dict(kind='response', order=2, request=1, status=200 if mode=='ok' else 503),
                ])
                self.assertEqual(events[2:], [dict(kind='catch', order=3, label='exam.refresh')] if mode=='caught' else [])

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
        for row in rows[2:]:
            events = row['webTrace']['events']
            request = next(e for e in events if e['kind']=='request' and e['path']=='/save')
            self.assertEqual(request['method'], 'POST')
            self.assertIn(dict(kind='failed', order=request['order']+1, request=request['order']), events)
