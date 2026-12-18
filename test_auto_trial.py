import tempfile
import unittest
from pathlib import Path

from auto_trial import infer, startup_hint


class AutoChecks(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.files = []
        self.data = dict(request='Ở bài tập bấm "Xem thêm" để thấy "Đã mở"',
                         files=[dict(path='shared.tsx', edits=[dict(diff='-<h1>Cũ</h1>\n+<h1>Mới</h1>')])])

    def test_startup_hint_is_read_only_and_never_copies_script_text(self):
        self.add('frontend/package.json','{"scripts":{"dev":"next dev --port 5173"}}')
        self.assertIsNone(startup_hint(self.root))
        self.add('frontend/package-lock.json','{}')
        self.assertEqual(startup_hint(self.root),dict(folder='frontend',command='npm.cmd run dev',installed=False))
        self.add('web/package.json','{"scripts":{"dev":"vite"}}')
        self.add('web/yarn.lock','')
        self.assertIsNone(startup_hint(self.root))

    def test_startup_hint_rejects_broken_or_unrecognized_projects(self):
        self.add('package-lock.json','{}')
        for data in ['{', '[]', '{"scripts":{"dev":"unknown-tool"}}']:
            self.add('package.json',data)
            self.assertIsNone(startup_hint(self.root))

    def add(self, name, text):
        path = self.root/name
        path.parent.mkdir(exist_ok=True, parents=True)
        path.write_text(text, encoding='utf8')
        self.files.append((name,''))

    def test_shared_component_and_link(self):
        self.add('shared.tsx', '')
        self.add('app/bai-tap/page.tsx', 'import Widget from "../../shared"; <a href="/lich">')
        self.add('app/teacher/page.tsx', 'import Widget from "../../shared"; <h1>Giáo viên</h1>')
        self.add('app/lich/page.tsx', '<h1>Lịch</h1>')
        self.add('app/other/page.tsx', '')
        self.add('app/(preview)/overview-preview/page.tsx', 'import Widget from "../../../shared"')
        cases = infer(self.root,self.data,self.files,[])
        self.assertEqual([c['path'] for c in cases], ['/bai-tap','/teacher','/lich'])
        self.assertEqual([c['expected'] for c in cases], ['Đã mở','Giáo viên','Lịch'])
        self.assertEqual(cases[0]['click'], 'Xem thêm')

    def test_related_page_wrapping_a_component(self):
        self.add('shared.tsx','')
        self.add('app/bai-tap/page.tsx','import Widget from "../../shared"; <a href="/reports">')
        self.add('app/reports/page.tsx','import Panel from "../../Panel"; <Panel/>')
        self.add('Panel.tsx','<CardHeading title="Sales"/>')
        _,case=infer(self.root,self.data,self.files,[])
        self.assertEqual(case['expected'],'Sales')
        self.assertTrue(case['steps'][0]['heading'])

    def test_diff_and_skipped_action(self):
        self.data['request']='Bấm nút “Xóa”'
        self.add('shared.tsx','')
        self.add('routes.tsx','import Page from "./shared"; <Route path="/home" element={<Page/>}/>')
        case, = infer(self.root,self.data,self.files,[])
        self.assertEqual((case['expected'],case['click']),('Mới',''))
        self.assertTrue(case['limited'])

    def test_reject_unlinked_and_dynamic(self):
        self.add('app/other/page.tsx','')
        for path in ['//evil','/../private','/api/test','/logout','/items/[id]']:
            with self.assertRaises(ValueError):
                infer(self.root,self.data,self.files,[dict(file='shared.tsx',path=path,affected=True)])

    def test_unquoted_and_negative(self):
        self.add('shared.tsx', '<button>Xem thêm</button>')
        screens = [dict(path='/tasks',file='shared.tsx',affected=True)]
        self.data['request']='Bấm nút Xem thêm'
        self.assertEqual(infer(self.root,self.data,self.files,screens)[0]['click'],'Xem thêm')
        self.data['request']='Không bấm nút "Xem thêm"'
        self.assertFalse(infer(self.root,self.data,self.files,screens)[0]['click'])

    def test_next_feature_pages_are_not_routes(self):
        self.add('frontend/package.json','{}')
        self.add('frontend/src/features/student/pages/Overview.tsx','')
        self.add('frontend/src/app/(student)/student-exams/page.tsx',
                 'import Overview from "../../../features/student/pages/Overview"')
        self.data['files'][0]['path']='frontend/src/features/student/pages/Overview.tsx'
        self.assertEqual([c['path'] for c in infer(self.root,self.data,self.files,[])], ['/student-exams'])
