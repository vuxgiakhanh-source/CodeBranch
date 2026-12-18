import unittest

from review_decisions import diagrams


def added(source):
    return dict(diff=f'@@ -0,0 +1,{len(source.splitlines())} @@\n'+'\n'.join('+'+line for line in source.splitlines()))


class Decisions(unittest.TestCase):
    def test_stops_then_student_branch(self):
        edit=added('''def promote(data):
    if duplicate:
        raise Conflict("Học sinh bị chọn trùng.")
    for s in students:
        if s.grade == 12:
            s.withdrawn_at = now
            graduated += 1
        else:
            s.grade += 1
    return Result(promoted=n, graduated=graduated)''')
        flow,=diagrams(edit)
        self.assertEqual(flow['side'],'after')
        self.assertEqual(flow['stages'][0]['exits'][0]['at'],2)
        self.assertEqual(flow['fork']['yes']['at'],5)
        self.assertEqual(flow['fork']['no']['at'],8)
        self.assertEqual(flow['end']['at'],9)

    def test_upload_order_and_reuse(self):
        edit=added('''def upload(file):
    if invalid:
        raise Invalid("Tên tệp không hợp lệ.")
    if existing:
        return existing
    while chunk:
        if size > MAX_UPLOAD_BYTES:
            raise FileTooLarge()
    return material''')
        flow,=diagrams(edit)
        checks=flow['stages']
        self.assertEqual(len(checks),3)
        self.assertTrue(checks[1]['reuse'])
        self.assertEqual(checks[1]['no'],'Có')
        self.assertEqual(checks[2]['exits'][0]['at'],7)
        for flags in [dict(source='CodeBranch'),dict(truncated=True),dict(unsupported=True)]:
            self.assertFalse(diagrams(dict(edit,**flags)))

    def test_versions_and_indices_across_hunks(self):
        diff='''@@ -1 +1 @@
-a
+b
@@ -10,4 +10,4 @@
 def save(x):
     if not x:
-        raise Error("before")
+        raise Error("after")
     return x'''
        before,after=diagrams(dict(diff=diff))
        self.assertEqual(before['stages'][0]['exits'][0],dict(at=5,label='before'))
        self.assertEqual(after['stages'][0]['exits'][0],dict(at=6,label='after'))

    def test_no_guessed_path_for_incomplete_or_ambiguous_branch(self):
        self.assertFalse(diagrams(added('def save(x):\n    if not x:\n        raise Error()')))
        self.assertFalse(diagrams(added('def save(x):\n    if not x:\n        raise Error()\n    if y:\n        persist()\n    return x')))
