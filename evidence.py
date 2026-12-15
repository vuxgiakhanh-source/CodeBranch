"""Summarize observed operations without executing logged commands or rendering raw patches."""
from pathlib import Path
import re


def evidence(payload,root):
    raw=payload.get('input') or payload.get('arguments') or ''
    if not isinstance(raw,str):
        return {}
    if 'tools.web__run(' in raw:
        return dict(label='Tra cứu tài liệu',description='Agent tra cứu nguồn bên ngoài để đối chiếu thông tin.')
    patch=payload.get('name')=='apply_patch' or re.search(r'tools\.apply_patch\(\s*[`"\x27]\*\*\* Begin Patch',raw)
    if not patch:
        location=re.search(r"""(?:Set-Location\s+|workdir['"]?\s*:\s*['"])([A-Za-z]:[/\\][^;\s'"]+)""",raw,re.I)
        if location and not Path(location[1]).resolve().is_relative_to(root.resolve()):
            return dict(label='Lệnh ngoài dự án',outside=True,file='',description='Lệnh chạy trong thư mục khác. Không tính là thay đổi của dự án này.')
        return {}
    paths=re.findall(r'^\*\*\* (?:Update|Add|Delete) File: (.+)$',raw,re.M)
    local=[]
    for text in paths:
        path=(root/text.strip()).resolve()
        if path.is_relative_to(root.resolve()):
            local.append(path)
    if not paths:
        return {}
    if not local:
        return dict(label='Sửa ngoài dự án',outside=True,file='',description='Đường dẫn của bản sửa nằm ngoài thư mục dự án đang xem.')
    path=local[0]
    result=dict(file=path.relative_to(root.resolve()).as_posix())
    if len(local)>1:
        result['patchFiles']=list(dict.fromkeys(p.relative_to(root.resolve()).as_posix() for p in local))
    if path.suffix.lower()!='.md' or len(paths)!=1:
        return result
    additions=[s[1:].strip() for s in raw.splitlines() if s.startswith('+') and s[1:].strip()]
    if not additions or not path.is_file() or path.stat().st_size>2_000_000:
        return result
    try:
        current={line.strip() for line in path.read_text('utf-8-sig').splitlines()}
    except (OSError,UnicodeError):
        return result
    if not all(line in current for line in additions):
        return result
    title=re.search(r'(?:\*\*|^#+\s+)([\wÀ-ỹ ,_-]{3,60})(?=\s*\(|\*\*|$)',additions[0])
    topic=title[1].strip() if title else ''
    if topic and len(topic.split())<10:
        text='Tài liệu có thêm mục “'+topic+'”.'
    else:
        text='Đã tìm thấy '+str(len(additions))+' dòng được đề xuất trong tài liệu hiện tại.'
    if 'tiếng Việt' in additions[0] and 'giải thích' in additions[0].lower():
        text+=' Mục này mô tả cách giải thích mã bằng tiếng Việt.'
    facts=[]
    for line in additions:
        body=re.sub(r'^\s*[-*]?\s*\*\*.*?\*\*\s*','',line).strip()
        for sentence in re.split(r'(?<=[.!?])\s+',body):
            if not 18<=len(sentence)<=240 or sentence==topic:
                continue
            if re.search(r'https?://|\x60|(?:password|secret|token|api[_-]?key)\s*[:=]',sentence,re.I):
                continue
            if sentence not in facts:
                facts.append(sentence)
            if len(facts)==4:
                break
        if len(facts)==4:
            break
    return dict(**result,facts=facts,document=True,topic=topic,label='Bổ sung tài liệu',description=text,
                proof='Đã đối chiếu nội dung với tệp hiện tại.')

def python_contract(source, name):
    """Extract declarations and direct argument forwarding without running the file."""
    import ast
    import textwrap
    if not source:
        return None
    try:
        tree=ast.parse(textwrap.dedent(source))
        fn=next(n for n in ast.walk(tree) if isinstance(n,(ast.FunctionDef,ast.AsyncFunctionDef)) and n.name==name)
        a=fn.args
        pos=a.posonlyargs+a.args
        pairs=list(zip(pos,[None]*(len(pos)-len(a.defaults))+a.defaults))
        if a.vararg:
            pairs.append((a.vararg,None))
        pairs.extend(zip(a.kwonlyargs,a.kw_defaults))
        if a.kwarg:
            pairs.append((a.kwarg,None))
        params=[]
        for arg,default in pairs:
            if arg.arg in ('self','cls'):
                continue
            ann=arg.annotation
            dependency=''
            if isinstance(ann,ast.Subscript) and ast.unparse(ann.value).split('.')[-1]=='Annotated' and isinstance(ann.slice,ast.Tuple):
                for extra in ann.slice.elts[1:]:
                    if isinstance(extra,ast.Call) and ast.unparse(extra.func).endswith('Depends') and extra.args:
                        dependency=ast.unparse(extra.args[0])[:100]
                ann=ann.slice.elts[0]
            kind='chỉ truyền theo tên' if arg in a.kwonlyargs else 'chỉ theo vị trí' if arg in a.posonlyargs else '*args' if arg is a.vararg else '**kwargs' if arg is a.kwarg else ''
            value=''
            if default is not None:
                value=ast.unparse(default) if isinstance(default,ast.Constant) and type(default.value) in (bool,int,float,type(None)) else 'ẩn giá trị'
            params.append(dict(name=arg.arg,type=ast.unparse(ann)[:120] if ann else '',default=value,kind=kind,dependency=dependency))
        calls=[]
        returns=[]
        def reference(v):
            return ast.unparse(v) if isinstance(v,(ast.Name,ast.Attribute)) and re.fullmatch(r'[\w.]+',ast.unparse(v)) else '…'
        def visit(node):
            if isinstance(node,(ast.FunctionDef,ast.AsyncFunctionDef,ast.Lambda,ast.ClassDef)):
                return
            if isinstance(node,ast.Call) and reference(node.func)!='…':
                args=[reference(v) for v in node.args]
                args.extend((k.arg+'=' if k.arg else '**')+reference(k.value) for k in node.keywords)
                calls.append(dict(name=reference(node.func),args=args))
            if isinstance(node,ast.Return):
                v=node.value
                if isinstance(v,ast.Await):
                    v=v.value
                if isinstance(v,ast.Call) and reference(v.func)!='…':
                    returns.append('Kết quả của '+reference(v.func)+'()')
                elif reference(v)!='…':
                    returns.append('Giá trị '+reference(v))
                elif isinstance(v,ast.Constant):
                    returns.append(type(v.value).__name__)
            for child in ast.iter_child_nodes(node):
                visit(child)
        for stmt in fn.body:
            visit(stmt)
        return dict(name=name,params=params,output=ast.unparse(fn.returns)[:150] if fn.returns else '',
                    calls=calls,returns=list(dict.fromkeys(returns)))
    except (SyntaxError,ValueError,StopIteration,RecursionError):
        return None
