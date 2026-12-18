import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
import threading
from types import SimpleNamespace
import unittest

import business_trial as bt


class BusinessTrialTests(unittest.TestCase):
    def setUp(self):
        self.plan = dict(testOnly=True, name='Invoice', origin='http://localhost:5100',
                         api='http://localhost:5100', apiPid=42, path='/cart',
                         writes={'POST /order':1}, steps=[
            dict(op='response', label='Account', request='GET /me', equals={'id':7}),
            dict(op='click', label='Buy', text='Buy'),
            dict(op='response', label='Two at 1.25', request='POST /order',
                 sent={'qty':2}, numbers={'total':'2.50'}),
            dict(op='expect', label='Receipt', text='Paid')])
        self.session=SimpleNamespace(id='one', origin=self.plan['origin'], api='',
                                     state=None, valid=lambda root:True, servers=[(42,1)])

    def test_validate_limits(self):
        bt.validate(self.plan)
        for bad in [dict(testOnly=False),dict(api='https://example.org'),
                    dict(path='/../other'),dict(steps=self.plan['steps'][1:]),
                    dict(writes={'DELETE /order':1}),dict(writes={'POST /order':11})]:
            with self.assertRaises(ValueError):
                bt.validate({**self.plan,**bad})
        self.plan['steps'][2]['numbers']['total']='NaN'
        with self.assertRaises(ValueError):
            bt.validate(self.plan)

    def test_checks_expected_and_sent_independently(self):
        step=self.plan['steps'][2]
        self.assertIsNone(bt.mismatch(step,{'total':2.5},{'qty':2}))
        for value in ['2.501',None,False,'NaN','infinity']:
            self.assertIsNotNone(bt.mismatch(step,{'total':value},{'qty':2}))
        self.assertIsNotNone(bt.mismatch(step,{'total':2.5},{'qty':3}))
        self.assertFalse(bt.matches({'items':[1]}, {'items':[True]}))

    def test_scope_stamp_and_single_use(self):
        scope=['project','thread','turn','codex','revision']
        with TemporaryDirectory() as tmp:
            path=Path(tmp)/'business-checks'/'project.json'
            path.parent.mkdir()
            path.write_text(json.dumps(self.plan))
            approval=(tuple(scope),bt.preview(tmp,'project')['stamp'])
            def consume(view=scope, pages=('/cart',)):
                return bt.consume(tmp,view,self.session,'one',[dict(path=p) for p in pages])
            self.session.business=approval
            self.assertEqual(consume(),self.plan)
            with self.assertRaises(ValueError):
                consume()
            self.session.business=approval
            with self.assertRaises(ValueError):
                consume(scope[:-1]+['other'])
            self.session.business=approval
            with self.assertRaises(ValueError):
                consume(pages=['/home'])
            self.session.business=approval
            path.write_text(json.dumps(self.plan)+' ')
            with self.assertRaises(ValueError):
                consume()

    def test_server_binding(self):
        bt.authorize(None,self.session,self.plan)
        with self.assertRaises(ValueError):
            bt.authorize(None,self.session,{**self.plan,'apiPid':43})

    @unittest.skipUnless(Path(r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe').exists(),'Edge')
    def test_store_in_edge(self):
        writes=[]
        class Handler(BaseHTTPRequestHandler):
            def log_message(self,*args):
                pass
            def respond(self, body, mime='application/json'):
                self.send_response(200)
                self.send_header('Content-Type',mime)
                self.end_headers()
                self.wfile.write(body)
            def do_GET(self):
                if self.path=='/me':
                    return self.respond(b'{"id":7}')
                self.respond(b"""<script>fetch('/me')</script>
                  <button onclick='fetch("/order",{method:"POST",body:JSON.stringify({qty:2})})
                    .then(()=>this.textContent="Paid")'>Buy</button>""",'text/html')
            def do_POST(self):
                writes.append(self.path)
                self.respond(b'{"total":"2.50"}')
        with ThreadingHTTPServer(('127.0.0.1',0),Handler) as server:
            threading.Thread(target=server.serve_forever,daemon=True).start()
            self.session.origin=self.plan['api']=self.plan['origin']='http://127.0.0.1:'+str(server.server_port)
            def run():
                return bt.run(None,self.session,self.plan,lambda:True)['rows'][0]
            try:
                self.assertTrue(run()['matched'])
                self.plan['steps'][2]['numbers']['total']=5
                self.assertIn('Two at 1.25',run()['issues'][0])
                self.plan['steps'][0]['equals']['id']=9
                self.assertTrue(run()['limits'])
                self.plan['steps'][0]['equals']['id']=7
                self.plan['writes']={'POST /other':1}
                self.plan['steps'][2]['request']='POST /other'
                self.assertTrue(run()['limits'])
                self.assertEqual(writes,['/order','/order'])
            finally:
                server.shutdown()
