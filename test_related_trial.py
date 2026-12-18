import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path

import auto_trial
import related_trial
import web_trial


class RelatedTests(unittest.TestCase):
    def test_infer_backlink_from_route_without_business_names(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder).resolve()
            pages={'app/catalog/page.tsx':'<h1>Catalog</h1><a href="/catalog/item">See</a>',
                   'app/catalog/item/page.tsx':'<h1>Item</h1><a href="/catalog">Back</a>'}
            for name,src in pages.items():
                path=root/name
                path.parent.mkdir(parents=True)
                path.write_text(src)
            data=dict(request='Improve catalog',files=[dict(path=next(iter(pages)),edits=[dict(diff='+<h1>Catalog</h1>')])])
            main,other=auto_trial.infer(root,data,[(p,'') for p in pages],[])
            self.assertNotIn('related',main)
            self.assertEqual(other['returnTo'],dict(path='/catalog',expected='Catalog'))

    def test_exclude_side_effects(self):
        for text in ['Save','Nộp bài','Bắt đầu','Xóa mục','LogOut','Buy','user@example.org']:
            self.assertFalse(related_trial.safe_label(text))

    @unittest.skipUnless(Path(r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe').exists(),'Edge')
    def test_interactions_and_hidden_regressions(self):
        writes=[]
        class Handler(BaseHTTPRequestHandler):
            def log_message(self,*args):pass
            def do_POST(self):
                writes.append(self.path)
                self.send_error(405)
            def do_GET(self):
                self.send_response(200)
                self.send_header('Content-Type','text/html')
                self.end_headers()
                html="""<h1>Catalog</h1>
                <div role=tablist>
                <button id=one role=tab aria-controls=p aria-selected=true onclick="switchTo(0)">Summary</button>
                <button id=two role=tab aria-controls=q aria-selected=false onclick="switchTo(1)">Data</button>
                <button role=tab aria-selected=false onclick="fetch('/save',{method:'POST'})">Save</button>
                </div>
                <div id=p role=tabpanel>Overview</div><div hidden id=q role=tabpanel>Items</div>
                <script>function switchTo(i){
                if(location.pathname==='/broken')return;
                one.setAttribute('aria-selected',!i);two.setAttribute('aria-selected',!!i)
                p.hidden=!!i;q.hidden=!i;
                if(location.pathname==='/wide')q.style.width='800px';
                if(location.pathname==='/same')q.innerText='Overview';
                }</script>"""
                if self.path=='/item':html='<nav><a href="/catalog">Catalog</a></nav><main><h1>Item</h1><a href="/catalog">Back</a></main>'
                self.wfile.write(html.encode())
        with ThreadingHTTPServer(('127.0.0.1',0),Handler) as server:
            threading.Thread(target=server.serve_forever,daemon=True).start()
            try:
                cases=[]
                for path in ['/wide','/broken','/same','/item']:
                    title='Item' if path=='/item' else 'Catalog'
                    cases.append(dict(path=path,click='',expected=title,related=True,steps=[dict(kind='expect',value=title)]))
                cases[-1]['returnTo']=dict(path='/catalog',expected='Catalog')
                rows=web_trial.run_cases(f'http://127.0.0.1:{server.server_port}',cases)['rows']
            finally:
                server.shutdown()
        self.assertEqual(writes,[])
        self.assertEqual(rows[0].get('interactions'),2,rows[0]['limits'])
        self.assertIn('Tràn ngang',rows[1]['issues'])
        for row in rows[1:6]:
            self.assertFalse(row['matched'])
            self.assertEqual(row['steps'][-1]['state'],'pending')
        self.assertIn('Bấm tab nhưng lựa chọn không đổi',rows[2]['issues'])
        self.assertTrue(rows[4]['limits'])
        for row in rows[6:]:
            self.assertEqual(row.get('interactions'),2,row['limits'])
