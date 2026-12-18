import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import auto_trial
import trial_steps
import web_trial


class Scenarios(unittest.TestCase):
    def test_unquoted_labels_from_diff_and_source(self):
        steps,limit=trial_steps.ordered('Bấm Xem chi tiết rồi bấm Tiếp theo để thấy Kết quả',
                                       '<button>Tiếp theo</button>', '<button>Xem chi tiết</button><h2>Kết quả</h2>')
        self.assertFalse(limit)
        self.assertEqual([s['value'] for s in steps],['Xem chi tiết','Tiếp theo','Kết quả'])

    def test_stop_at_unsafe_or_negative_step(self):
        for text in ('bấm "Xóa"', 'bấm Xóa', 'đừng nhấn "Mở"', 'click "Open and submit"'):
            steps,limit=trial_steps.ordered('Bấm “Xem thêm”, '+text+', bấm “Tiếp theo”','','')
            self.assertTrue(limit)
            self.assertEqual([s['value'] for s in steps],['Xem thêm'])

    def test_bounded(self):
        steps,limit=trial_steps.ordered('reload, '*20,'','')
        self.assertTrue(limit)
        self.assertEqual(len(steps),8)

    def test_derive_link_and_check_from_current_code(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder).resolve()
            files=['app/catalog/page.tsx','app/catalog/item/page.tsx']
            for name,source in zip(files,['<Link href="/catalog/item">Item</Link>', '<h1>Product details</h1>']):
                (root/name).parent.mkdir(parents=True,exist_ok=True)
                (root/name).write_text(source,encoding='utf8')
            data=dict(request='Improve catalog header',files=[dict(path=files[0],edits=[dict(diff='+<Header title="Products"/>')])])
            main,other=auto_trial.infer(root,data,[(name,'') for name in files],[])
            self.assertEqual([s['value'] for s in main['steps']],['Products','/catalog/item','Product details'])
            self.assertEqual(other['path'],'/catalog/item')
            self.assertTrue(main['steps'][-1]['heading'])
            self.assertEqual(main['steps'][-1]['destination'],'/catalog/item')

    @unittest.skipUnless(Path(r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe').exists(), 'Edge')
    def test_link_label_is_not_proof_of_destination_heading(self):
        class Handler(BaseHTTPRequestHandler):
            def log_message(self,*args):
                pass
            def do_GET(self):
                self.send_response(200)
                self.send_header('Content-Type','text/html')
                self.end_headers()
                self.wfile.write({'/item':b'<h1>Details</h1>', '/plain':b'<p>Details</p>'}.get(
                    self.path,b'<a href="/item">Details</a><a href="/plain">Details</a>'))
        with ThreadingHTTPServer(('127.0.0.1',0), Handler) as server:
            threading.Thread(target=server.serve_forever,daemon=True).start()
            try:
                cases=[dict(path='/',click='',expected='Details',steps=[
                    dict(kind='link',value=dest),dict(kind='expect',value='Details',destination=dest,heading=True)
                ]) for dest in ('/item','/plain')]
                rows=web_trial.run_cases(f'http://127.0.0.1:{server.server_port}',cases)['rows']
            finally:
                server.shutdown()
        for row in rows[:2]:
            self.assertTrue(row['matched'])
            self.assertFalse(row['limits'])
        for row in rows[2:]:
            self.assertFalse(row['matched'])
            self.assertEqual(row['steps'][-1]['state'],'blocked')

    @unittest.skipUnless(Path(r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe').exists(), 'Edge')
    def test_chain_in_one_page_and_stop_on_failure(self):
        class Handler(BaseHTTPRequestHandler):
            def log_message(self,*args):
                pass
            def do_GET(self):
                self.send_response(200)
                self.send_header('Content-Type','text/html;charset=utf-8')
                self.end_headers()
                self.wfile.write(b"""<button onclick="document.querySelector('#more').hidden=false">Open</button>
                  <button hidden id="more" onclick="sessionStorage.demo='ok';show()">Next</button>
                  <p id="answer"></p><script>function show(){if(sessionStorage.demo)answer.innerText='Done'}show()</script>""")
        with ThreadingHTTPServer(('127.0.0.1',0), Handler) as server:
            threading.Thread(target=server.serve_forever,daemon=True).start()
            try:
                cases=[]
                for label in ('Next','View missing'):
                    prompt=f'Click "Open", click "{label}", expect "Done", reload, expect "Done"'
                    steps,limit=trial_steps.ordered(prompt,'','')
                    self.assertFalse(limit)
                    cases.append(dict(path='/',click='Open',expected='Done',steps=steps))
                rows=web_trial.run_cases(f'http://127.0.0.1:{server.server_port}',cases)['rows']
            finally:
                server.shutdown()
        for row in rows[:2]:
            self.assertEqual([s['state'] for s in row['steps']],['ok']*6)
            self.assertTrue(row['matched'])
        for row in rows[2:]:
            self.assertEqual([s['state'] for s in row['steps']],['ok','ok','error','pending','pending','pending'])
            self.assertFalse(row['matched'])
