import tempfile,subprocess,unittest
from pathlib import Path
from unittest.mock import patch
import desktop,server

class BusinessTest(unittest.TestCase):
    def test_worktree_import(self):
        with tempfile.TemporaryDirectory() as directory:
            base=Path(directory)
            def git(*args):
                subprocess.run(['git',*args],cwd=base,check=True,capture_output=True)
            git('init','-q')
            page=base/'Page.tsx'
            source="""import { service } from './service'
export function Page(){async function load(){try {const data=await service.getMe()}catch(e){console.error(e)}} return <main/>}"""
            page.write_text(source)
            (base/'service.ts').write_text("export const service={async getMe(){return api.get('/me')}}")
            git('add','.')
            git('-c','user.name=Test','-c','user.email=test@example.invalid','commit','-qm','baseline')
            with patch.object(server,'snapshot',{'project':{'key':'test','root':directory}}):
                read=desktop.DesktopAPI().business_flows
                original=read('test')
                self.assertEqual(len(original['flows']),1)
                self.assertTrue(read('test',original['version'])['unchanged'])
                (base/'new.ts').write_text('export const value=1')
                (base/'unused.ts').write_text('export const other=2')
                page.write_text("import {value} from './new'\n"+source)
                update=read('test',original['version'])
                edges=update['flows'][0]['edges']
                self.assertEqual([e['target'] for e in edges if e['fresh']],['new.ts'])
                page.write_text(source)
                final=read('test',update['version'])
                self.assertFalse(any(e['fresh'] for e in final['flows'][0]['edges']))
