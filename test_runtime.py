import tempfile
import unittest
from pathlib import Path
from trace_run import Recorder
from run_history import History


class RuntimeTests(unittest.TestCase):
    def test_trace(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            scope={}
            exec(compile('def child(x,token):\n return x+1\n',str(root/'child.py'),'exec'),scope)
            exec(compile('def main():\n return child(2,94731)+child(3,94731)\n',str(root/'main.py'),'exec'),scope)
            observer=History(root,root)
            self.assertEqual(observer.save([],[]),[])
            with Recorder(root,base=root,start='main') as trace:
                self.assertEqual(scope['main'](),7)
            run=observer.load(trace.run)
            self.assertEqual(observer.save([],[])[0]['id'],trace.run)
            self.assertNotIn('94731',str(run))
            last,first,parent=run['events']
            self.assertEqual(parent['result'],'7')
            self.assertEqual(last['parentCall'],parent['id'])
            self.assertEqual(first['callerLine'],2)
            self.assertEqual(last['file'],'child.py')
            self.assertTrue(last['finished'])

    def test_error(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            scope={}
            exec(compile("def fail():\n raise ValueError('private')",str(root/'fail.py'),'exec'),scope)
            with self.assertRaises(ValueError),Recorder(root,base=root,start='fail') as trace:
                scope['fail']()
            events=trace.history.load(trace.run)['events']
            self.assertTrue(events[0]['failed'])
            self.assertNotIn('private',str(events))

    def test_node(self):
        import os, subprocess, sys, json
        home=Path(__file__).resolve().parent
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp)
            sdk="const {trace}=require("+json.dumps(str(home/'trace_node.cjs'))+");"
            (root/'lib.cjs').write_text(sdk+"module.exports=trace(__filename,function twice(x){return x*2},['x']);")
            (root/'main.cjs').write_text(sdk+"const twice=require('./lib.cjs');trace(__filename,async function run(token){await Promise.resolve();return twice(9)},['token'])(987654);")
            result=subprocess.check_output([sys.executable,str(home/'trace_run.py'),'--node','--','main.cjs'],env=dict(os.environ,LOCALAPPDATA=temp),cwd=root)
            h=History(root,root/'CodeBranch'/'history')
            data=h.load(result.split()[1].decode())
            self.assertNotIn('987654',str(data))
            child,parent=data['events']
            self.assertEqual(child['parentCall'],parent['id'])
            self.assertEqual(child['file'],'lib.cjs')
            self.assertEqual(parent['result'],'18')

    def test_explicit_ai_link_and_version(self):
        import hashlib
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            history = History(root, root)
            task = dict(id='step', time=10, agent='A', task='t', label='edit')
            history.save([task], [])
            path = root/'example.py'
            path.write_text('def save(): return 1')
            scope = {}
            exec(compile(path.read_bytes(), str(path), 'exec'), scope)
            with Recorder(root, base=root, start='save', ai_run=task['run']) as trace:
                scope['save']()
            summary = next(r for r in history.save([], []) if r['id']==trace.run)
            self.assertEqual(summary['event']['aiRun'],task['run'])
            call = history.load(trace.run)['events'][0]
            self.assertEqual(call['fileVersion'], hashlib.sha256(path.read_bytes()).hexdigest())
            self.assertEqual(call['qualified'],'save')
            with self.assertRaises(ValueError):
                Recorder(root, base=root, ai_run=trace.run)
            with self.assertRaises(ValueError):
                Recorder(root/'other', base=root, ai_run=task['run'])
