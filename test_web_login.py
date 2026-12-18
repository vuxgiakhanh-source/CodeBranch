import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import desktop
import web_login
import web_trial


class LoginChecks(unittest.TestCase):
    def test_finish_only_matching_attempt(self):
        login = web_login.Login(['project','thread','turn'], 'one')
        self.assertFalse(login.finish(['other'], 'one', True))
        self.assertFalse(login.finish(login.scope, 'two', True))
        self.assertFalse(login.done.is_set())
        self.assertTrue(login.finish(login.scope, 'one', False))
        self.assertFalse(login.finish(login.scope, 'one', True))
        self.assertFalse(login.accepted)

    def test_session_bound_to_project_server_and_time(self):
        origin = 'http://localhost:5173'
        api = desktop.DesktopAPI()
        root = Path('project')
        with patch('auto_trial.local_servers', return_value={origin:(10,1)}) as servers:
            session = web_login.TestSession(root,origin,'')
            session.deadline = time.monotonic()+60
            session.state = {'origins':['private']}
            api._web_sessions[root] = session
            self.assertNotIn('private', str(session.public()))
            self.assertIsNone(api._trial_session(Path('other')))
            self.assertIs(api._trial_session(root),session)
            with self.assertRaises(ValueError):
                web_trial.run_cases('http://localhost:5174', [], session=session)
            servers.return_value = {origin:(10,2)}
            self.assertIsNone(api._trial_session(root))
            self.assertNotIn(root,api._web_sessions)
            session = web_login.TestSession(root,origin,'')
            api._web_sessions[root] = session
            self.assertIsNone(api._trial_session(root))
            with self.assertRaises(ValueError):
                web_login.TestSession(root,origin,'http://localhost:9000')

    def test_http_boundaries(self):
        origin,api='http://localhost:5173','http://localhost:8000'
        req=SimpleNamespace(method='POST',url=api+'/auth',resource_type='xhr')
        self.assertTrue(web_trial.allowed(req,origin,api,login=True))
        self.assertFalse(web_trial.allowed(req,origin,api))
        req.method='GET'
        self.assertTrue(web_trial.allowed(req,origin,api))
        self.assertFalse(web_trial.allowed(req,origin))
        req.resource_type='document'
        self.assertFalse(web_trial.allowed(req,origin,api))
        req.url=origin+'@example.org/'
        self.assertFalse(web_trial.allowed(req,origin,api,login=True))

    @unittest.skipUnless(Path(r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe').exists(), 'Edge')
    def test_private_edge_session(self):
        from playwright.sync_api import sync_playwright
        writes=[]
        class Handler(BaseHTTPRequestHandler):
            def log_message(self,*args):
                pass
            def do_POST(self):
                writes.append(self.path)
                self.send_response(204)
                self.end_headers()
            def do_GET(self):
                self.send_response(200)
                self.send_header('Content-Type','text/html')
                if self.path=='/welcome':
                    self.send_header('Set-Cookie','demo=yes; HttpOnly; Path=/')
                    html='<script>localStorage.setItem("demo","ok")</script>Welcome'
                elif self.path=='/private' and 'demo=yes' in self.headers.get('Cookie',''):
                    html="""<p id="msg"></p><script>
                    if(localStorage.getItem('demo')==='ok')msg.innerText='Student';
                    fetch('/write',{method:'POST'}).catch(()=>{})</script>"""
                else:
                    html='<input type="password">'
                self.end_headers()
                self.wfile.write(html.encode())

        with ThreadingHTTPServer(('127.0.0.1',0),Handler) as server:
            threading.Thread(target=server.serve_forever,daemon=True).start()
            origin=f'http://127.0.0.1:{server.server_port}'
            session=SimpleNamespace(origin=origin,api='',state=None)
            try:
                with sync_playwright() as pw:
                    browser=pw.chromium.launch(channel='msedge',headless=True)
                    login=web_login.Login(['demo'],'test')
                    login.finish(['demo'],'test',True)
                    with self.assertRaises(ValueError):
                        login.interact(browser.new_context(),session,origin+'/login',lambda:True)
                    login.interact(browser.new_context(),session,origin+'/welcome',lambda:True)
                    browser.close()
                options=dict(url=origin+'/private',expected='Student')
                rows=web_trial.run(options,session)['rows']
                self.assertTrue(all(r['matched'] and r['image'] and 'Có yêu cầu bị chặn' in r['limits'] for r in rows))
                self.assertFalse(writes)
                guest=web_trial.run(options)['rows']
                self.assertTrue(all(not r['matched'] and 'Cần đăng nhập' in r['limits'] for r in guest))
            finally:
                server.shutdown()

    @unittest.skipUnless(Path(r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe').exists(), 'Edge')
    def test_separate_api_and_expired_login(self):
        calls = []
        class Handler(BaseHTTPRequestHandler):
            def log_message(self,*args):
                pass
            def do_GET(self):
                if self.server is frontend:
                    self.send_response(200)
                    self.send_header('Content-Type','text/html')
                    self.end_headers()
                    self.wfile.write(f"""<p id="result">Waiting</p>
                      <script>fetch('{api_url}'+location.pathname)
                      .then(r=>r.text()).then(t=>result.innerText=t)</script>""".encode())
                else:
                    calls.append(self.path)
                    self.send_response(401 if self.path=='/expired' else 200)
                    self.send_header('Access-Control-Allow-Origin',origin)
                    self.end_headers()
                    self.wfile.write(b'Not logged in' if self.path=='/expired' else b'Library')
        with ThreadingHTTPServer(('127.0.0.1',0),Handler) as frontend, ThreadingHTTPServer(('127.0.0.1',0),Handler) as api:
            for instance in (frontend,api):
                threading.Thread(target=instance.serve_forever,daemon=True).start()
            origin=f'http://127.0.0.1:{frontend.server_port}'
            api_url=f'http://127.0.0.1:{api.server_port}'
            session=SimpleNamespace(origin=origin,api=api_url,state={'origins':[],'cookies':[]})
            try:
                rows=web_trial.run(dict(url=origin+'/materials',expected='Library',other='/expired'),session)['rows']
                self.assertTrue(all(r['matched'] and not r['issues'] for r in rows[:2]))
                self.assertTrue(all('Phiên hết hạn hoặc cần đăng nhập' in r['limits'] and not r['issues'] for r in rows[2:]))
                self.assertEqual(calls,['/materials','/materials','/expired','/expired'])
            finally:
                frontend.shutdown()
                api.shutdown()
