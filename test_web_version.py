import base64
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import Mock,patch

import web_trial
import web_version as version


class VersionTests(unittest.TestCase):
    def setUp(self):
        folder=tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root=Path(folder.name).resolve()
        self.name='index.html'
        self.raw=b'<h1>New</h1>\n'
        (self.root/self.name).write_bytes(self.raw)
        self.edits=[dict(diff='@@ -1 +1 @@\n-<h1>Old</h1>\n+<h1>New</h1>')]
        self.data=dict(files=[dict(path=self.name,edits=self.edits)])
        for p in [patch.object(version,'binding',return_value=((os.getpid(),1),)),
                  patch.object(version.psutil.Process,'cwd',return_value=str(self.root))]:
            p.start()
            self.addCleanup(p.stop)

    def test_only_exact_digest_proves_entire_file(self):
        self.assertEqual(version.compare(self.raw,self.edits),'patch')
        self.assertEqual(version.compare(self.raw*2,self.edits),'unknown')
        self.assertEqual(version.compare(self.raw,[dict(self.edits[0],truncated=True)]),'unknown')
        self.assertEqual(version.compare(self.raw,[dict(savedVersion=version.digest(self.raw))]),'exact')
        self.assertEqual(version.compare(b'unrelated',self.edits),'unknown')

    def test_no_checkout_fallback_or_foreign_map(self):
        probe=version.Version(self.root,'http://localhost:4000',self.data)
        probe.source_map(dict(version=3,sources=[(self.root.parent/self.name).as_uri()],sourcesContent=[self.raw.decode()]))
        probe.observe('http://localhost:4000/a.js','script',Mock(status=200,headers={},body=lambda:b'//# sourceMappingURL=http://other/a.js.map'))
        self.assertFalse(probe.maps)
        result=probe.finish()
        self.assertEqual(result['files'],[dict(path=self.name,disk='patch',web='unknown',build='unknown')])

    def test_inline_map_and_changed_workspace(self):
        probe=version.Version(self.root,'http://localhost:4000',self.data)
        obj=dict(version=3,sections=[dict(map=dict(version=3,sources=[(self.root/self.name).as_uri()],sourcesContent=[self.raw.decode()]))])
        source=b'//# sourceMappingURL=data:application/json;base64,'+base64.b64encode(json.dumps(obj).encode())
        probe.observe('http://localhost:4000/a.js','script',Mock(status=200,headers={},body=lambda:source))
        self.assertEqual(probe.finish()['state'],'patch')
        (self.root/self.name).write_bytes(b'changed')
        self.assertEqual(probe.finish()['state'],'unstable')
        with patch.object(version,'binding',return_value=((1,2),)),self.assertRaises(ValueError):
            probe.finish()

    def test_server_build_only_for_route_seen_in_response(self):
        path = self.root/'src/app/shop/page.tsx'
        path.parent.mkdir(parents=True)
        path.write_bytes(self.raw)
        data = dict(files=[dict(path='src/app/shop/page.tsx',edits=self.edits)])
        base = self.root/'.next/dev/server'
        (base/'app/shop').mkdir(parents=True)
        (base/'chunks/ssr').mkdir(parents=True)
        (base/'app-paths-manifest.json').write_text('{"/shop/page":"app/shop/page.js"}')
        (base/'app/shop/page.js').write_text('R.c("server/chunks/ssr/shop.js")')
        (base/'chunks/ssr/shop.js').write_text('//# sourceMappingURL=shop.js.map')
        (base/'chunks/ssr/shop.js.map').write_text(json.dumps(dict(version=3,sources=[path.as_uri()],sourcesContent=[self.raw.decode()])))
        probe = version.Version(self.root,'http://localhost:4000',data)
        self.assertEqual(probe.finish()['files'][0]['build'],'unknown')
        probe.observe(probe.origin+'/shop','document',Mock(status=200,headers={},body=lambda:b'/_next/static/ "pagePath":"shop/page.tsx"'))
        result = probe.finish()
        self.assertEqual(result['files'][0]['build'],'patch')
        self.assertEqual(result['files'][0]['web'],'unknown')
        self.assertEqual(result['state'],'partial')

    def test_mixed_bundles_are_not_verified(self):
        probe=version.Version(self.root,'http://localhost:4000',self.data)
        for text in (b'first',b'second'):
            probe.observe(probe.origin+'/a.js','script',Mock(status=200,headers={},body=lambda:text+b'\n//# sourceMappingURL=a.js.map'))
        with patch.object(probe,'read_maps'):
            self.assertEqual(probe.finish()['state'],'unstable')

    @unittest.skipUnless(Path(r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe').exists(),'Edge')
    def test_live_stale_response_even_when_page_check_passes(self):
        class Handler(BaseHTTPRequestHandler):
            def log_message(self,*args):pass
            def do_GET(self):
                self.send_response(200)
                self.send_header('Content-Type','text/html')
                self.end_headers()
                self.wfile.write(b'<h1>Old</h1>\n<p>Ready</p>')
        with ThreadingHTTPServer(('127.0.0.1',0),Handler) as server:
            threading.Thread(target=server.serve_forever,daemon=True).start()
            try:
                origin=f'http://127.0.0.1:{server.server_port}'
                probe=version.Version(self.root,origin,self.data)
                rows=web_trial.run_cases(origin,[dict(path='/',expected='Ready',click='')],version=probe)['rows']
            finally:
                server.shutdown()
        self.assertTrue(all(row['matched'] for row in rows))
        result=probe.finish()
        self.assertEqual(result['state'],'different')
        self.assertEqual(result['disk'],1)
