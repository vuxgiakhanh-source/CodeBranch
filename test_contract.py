import unittest
from evidence import python_contract


class ContractTests(unittest.TestCase):
    def test_forwarding(self):
        fn = python_contract("""def options(student: Annotated[int, Depends(access)], *, makeup: bool=False) -> Response:
    return service.options(student, makeup=makeup)
""", "options")
        self.assertEqual(fn["params"][0]["dependency"], "access")
        self.assertEqual(fn["params"][1]["default"], "False")
        self.assertEqual(fn["output"], "Response")
        self.assertEqual(fn["calls"][0]["args"], ["student", "makeup=makeup"])

    def test_missing_or_private_default(self):
        self.assertIsNone(python_contract("def f(", "f"))
        self.assertNotIn("private", str(python_contract("def f(x='private'): pass", "f")))

    def test_multilingual_snapshots(self):
        import tempfile
        from pathlib import Path
        from unittest.mock import patch
        import server
        examples={
            'a.js':'function load(id, active=true){ return api.fetch(id, active) }',
            'b.mjs':'export const load=id=>fetchData(id)',
            'c.cjs':'function load(id){ return fetchData(id) }',
            'd.jsx':'function Card({user}){ return <div>{label(user)}</div> }',
            'e.ts':'const load=(id:number, flag?:boolean):Promise<User>=>api.fetch(id,flag)',
            'f.tsx':'function Card({user}:Props){return <span>{label(user)}</span>}',
            'api.ts':'const getOptions=async (makeup:boolean)=>await api.get<Options>(url,{params:{makeup}})',
            'C.java':'class C { public List<Item> load(int id, String... tags){return api.fetch(id,tags);} }',
            'h.go':'package p\nfunc Load(a,b int, tags ...string)(int,error){return fetch(a,b)}',
        }
        with tempfile.TemporaryDirectory() as tmp,patch.object(server,'MODULES',Path(tmp)):
            for path,src in examples.items():
                (Path(tmp)/path).write_text(src)
            def scan():
                funcs=[]
                index,_=server.scan(functions=funcs)
                self.assertFalse(index['errors'])
                return {key[0]:v for key,v in server.indexed_contracts(index,funcs).items()}
            before=scan()
            self.assertEqual(set(before),set(examples))
            self.assertTrue(all(c['calls'] for c in before.values()))
            self.assertEqual(before['api.ts']['calls'],[dict(name='api.get',args=['url','{params: {makeup}}'])])
            self.assertEqual(before['a.js']['params'][1]['default'],'true')
            self.assertEqual(before['b.mjs']['returns'],['Kết quả của fetchData()'])
            self.assertEqual(before['f.tsx']['params'][0]['type'],'Props')
            self.assertEqual(before['C.java']['output'],'List<Item>')
            self.assertEqual([a['name'] for a in before['h.go']['params']],['a','b','tags'])
            self.assertEqual(before['h.go']['output'],'(int,error)')
            (Path(tmp)/'e.ts').write_text('const load=(id:string,limit=10):User=>cache.get(id,limit)')
            after=scan()
            self.assertEqual(before['e.ts']['output'],'Promise<User>')
            self.assertEqual(after['e.ts']['output'],'User')
            self.assertEqual(after['e.ts']['params'][1]['default'],'10')
            self.assertEqual(after['e.ts']['calls'],[dict(name='cache.get',args=['id','limit'])])

