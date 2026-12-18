import os
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from unittest import TestCase,skipUnless
from unittest.mock import Mock,patch
import web_pair
import web_trial
import web_version


class Pairs(TestCase):
    def test_mirror_has_independent_files_and_excludes_credentials(self):
        with TemporaryDirectory() as folder:
            root=Path(folder)
            src,dest=root/'project',root/'copy'
            src.mkdir()
            dest.mkdir()
            (src/'.env').write_text('private')
            (src/'page.html').write_text('new')
            web_pair.mirror(src,dest)
            (dest/'page.html').write_text('old')
            self.assertFalse((dest/'.env').exists())
            self.assertEqual((src/'page.html').read_text(),'new')

    def test_ambiguous_patch_or_source_mismatch_skips_comparison(self):
        with TemporaryDirectory() as folder:
            root=Path(folder).resolve()
            name='page.html'
            raw=b'new\nnew\n'
            (root/name).write_bytes(raw)
            stamp=web_version.digest(raw)
            version=Mock(root=root,cwd=root,files={name:[dict(diff='-old\n+new')]},
                         before={name:stamp},served={name:{stamp:'patch'}},built={})
            with self.assertRaises(web_pair.Unsafe):
                web_pair.reconstruct(version,dict(files=[dict(path=name)]))
            (root/name).write_text('different')
            with self.assertRaises(web_pair.Unsafe):
                web_pair.reconstruct(version,dict(files=[dict(path=name)]))

    def test_never_equate_unmatched_actions_or_data(self):
        old=dict(steps=[dict(label='Open',state='ok')],limits=[],issues=[])
        new=dict(steps=[dict(label='Open',state='error')],limits=[],issues=['Overflow'])
        self.assertEqual(web_pair.verdict(old,old,True),'stable')
        self.assertEqual(web_pair.verdict(old,new,True),'regression')
        self.assertEqual(web_pair.verdict(new,new,True),'existing')
        self.assertEqual(web_pair.verdict(old,new,False),'unknown')
        self.assertEqual(web_pair.verdict(old,dict(new,limits=['auth']),True),'unknown')
        self.assertEqual(web_pair.verdict(old,dict(new,steps=[dict(label='Edit',state='error')]),True),'unknown')

    def test_recovery_needs_matching_steps_and_complete_evidence(self):
        passed=dict(path='/quiz',width=390,steps=[dict(label='Open',state='ok'),
                    dict(label='Title',state='ok')],limits=[],issues=[])
        broken=dict(passed,issues=['Overflow'])
        self.assertEqual(web_pair.verdict(broken,passed,True),'recovered')
        for changed in [dict(width=1280),dict(path='/other'),dict(limits=['login']),
                        dict(steps=passed['steps'][:1])]:
            other=dict(broken,**changed)
            self.assertEqual(web_pair.verdict(other,passed,True),'unknown')
            self.assertEqual(web_pair.verdict(passed,other,True),'unknown')
        self.assertEqual(web_pair.verdict(broken,passed,False),'unknown')
        self.assertEqual(web_pair.verdict(broken,dict(broken,issues=['Other']),True),'unknown')

    def test_missing_or_variable_sample_is_not_live(self):
        row=('/home',390)
        samples=web_pair.Samples()
        key=(row,'GET','/data')
        samples.remember(key,Mock(status=200,headers={},body=lambda:b'1'))
        self.assertFalse(samples.complete(row))
        samples.remember(key,Mock(status=200,headers={},body=lambda:b'2'))
        samples.used.add(key)
        self.assertFalse(samples.complete(row))
        route=Mock()
        samples.serve(route,(row,'GET','/other'),'http://localhost:3000')
        route.abort.assert_called_once()
        route.fetch.assert_not_called()

    @skipUnless(Path(r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe').exists(),'Edge')
    def test_browser_replays_dynamic_response_and_exposes_mobile_regression(self):
        with TemporaryDirectory() as folder:
            root=Path(folder).resolve()
            src=root/'index.html'
            html=b'<style>main{width:650px}</style>\n<main></main><script>fetch("/data").then(r=>r.text()).then(t=>document.querySelector("main").textContent=t)</script>\n'
            src.write_bytes(html)
            data=dict(files=[dict(path=src.name,edits=[dict(diff='@@ -1 +1 @@\n-<style>main{width:auto}</style>\n+<style>main{width:650px}</style>')])])
            calls=[]
            class Handler(BaseHTTPRequestHandler):
                def log_message(self,*args):pass
                def do_GET(self):
                    self.send_response(200)
                    self.send_header('Content-Type','text/plain' if self.path=='/data' else 'text/html')
                    self.end_headers()
                    if self.path=='/data':
                        calls.append(self.path)
                        self.wfile.write(b'Ready' if len(calls)<=2 else b'Different')
                    else:
                        self.wfile.write(html)
            with ThreadingHTTPServer(('127.0.0.1',0),Handler) as server:
                Thread(target=server.serve_forever,daemon=True).start()
                try:
                    origin=f'http://127.0.0.1:{server.server_port}'
                    identity=((os.getpid(),1),)
                    with patch.object(web_version,'binding',return_value=identity),patch.object(web_pair,'binding',return_value=identity),patch.object(web_version.psutil.Process,'cwd',return_value=str(root)):
                        v=web_version.Version(root,origin,data)
                        samples=web_pair.Samples()
                        cases=[dict(path='/',expected='Ready',click='',steps=[dict(kind='expect',value='Ready',explicit=True)])]
                        result=web_trial.run_cases(origin,cases,version=v,samples=samples)
                        result.update(cases=cases,version=v.finish())
                        web_pair.compare(result,v,data,samples,None,lambda:True)
                finally:
                    server.shutdown()
            self.assertEqual(calls,['/data','/data'])
            self.assertTrue(result.get('paired'),result.get('pairNote'))
            self.assertEqual([r['comparison'] for r in result['rows']],['stable','regression'])
            self.assertTrue(all(r['before']['matched'] for r in result['rows']))
            self.assertEqual(src.read_bytes(),html)
