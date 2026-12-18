"""Extract supported decisions from a single saved Python hunk. Never run source."""
import ast
import re
import textwrap

ACTIONS = {
    'promote': 'Chuyển khối học sinh', 'upload': 'Tải tài liệu lên',
    'update': 'Cập nhật thông tin', 'delete': 'Xóa dữ liệu', 'open': 'Mở tệp',
    'create': 'Tạo mới', 'register': 'Đăng ký', 'login': 'Đăng nhập',
    'submit': 'Gửi yêu cầu', 'save': 'Lưu dữ liệu', 'checkout': 'Thanh toán',
}

def _failure(node):
    expr = node.exc
    args = expr.args if isinstance(expr, ast.Call) else []
    message = ''
    if args and isinstance(args[0], ast.Constant) and isinstance(args[0].value, str):
        message = args[0].value
    elif args and isinstance(args[0], ast.JoinedStr):
        message = ''.join(v.value if isinstance(v, ast.Constant) else '…' for v in args[0].values)
    if 'chọn trùng' in message:
        return 'Học sinh bị chọn trùng'
    if 'đang thuộc lớp' in message:
        return 'Học sinh vẫn đang thuộc lớp'
    if 'Kho nhận tệp' in message:
        return 'Loại tệp không được hỗ trợ'
    if 'không đúng định dạng' in message:
        return 'Nội dung sai định dạng'
    if 'TooLarge' in ast.unparse(expr or node):
        return 'Tệp vượt giới hạn dung lượng'
    return message.split('. ')[0].strip('.')[:100] or 'Phát sinh ngoại lệ'

def _flow(fn, positions):
    def point(node, label):
        return dict(at=positions[node.lineno-1], label=label)
    # Main path only. Do not merge recovery handlers into the success branch.
    def statements(body):
        for node in body:
            if isinstance(node, (ast.With, ast.AsyncWith, ast.Try, ast.For, ast.While)):
                yield from statements(node.body)
            else:
                yield node

    action = fn.name.split('_')[0]
    title = ACTIONS.get(action)
    if not title:
        return
    stages, fork, end = [], None, None
    for node in statements(fn.body):
        if isinstance(node, ast.Return):
            val = ast.unparse(node.value) if node.value else ''
            label = 'Trả kết quả'
            if 'promoted=' in val and 'graduated=' in val:
                label = 'Trả số học sinh lên khối và tốt nghiệp'
            elif action=='upload' and 'material' in val:
                label = 'Trả thông tin tài liệu đã lưu'
            elif action=='open':
                label = 'Trả tên và đường dẫn tệp'
            end = point(node, label)
            break
        if isinstance(node, (ast.Raise, ast.Match, ast.Break, ast.Continue)):
            return
        if not isinstance(node, ast.If):
            continue
        first = node.body[0]
        test = ast.unparse(node.test)
        if isinstance(first, ast.Raise) and not node.orelse:
            if fork:
                return
            question = {'promote':'Danh sách đủ điều kiện?', 'upload':'Tệp hợp lệ?'}.get(action,'Đủ điều kiện xử lý?')
            if 'MAX_UPLOAD_BYTES' in test:
                question = 'Dung lượng trong giới hạn?'
            if not stages or stages[-1]['label']!=question:
                stages.append(dict(**point(node,question),exits=[],yes='Có',no='Không'))
            stages[-1]['exits'].append(point(first,_failure(first)))
        elif isinstance(first, ast.Return) and test=='existing' and not node.orelse:
            if fork or ast.unparse(first.value or node)!='existing':
                return
            stages.append(dict(**point(node,'Đã lưu trước đó?'),yes='Không',no='Có',
                               exits=[point(first,'Trả lại bản đã lưu')],reuse=True))
        elif node.orelse and re.fullmatch(r'\w+\.grade == \d+',test):
            if fork or not stages:
                return
            increment=node.orelse[0]
            if not (isinstance(increment,ast.AugAssign) and isinstance(increment.op,ast.Add)
                    and ast.unparse(increment.target)==test.split()[0] and isinstance(increment.value,ast.Constant)
                    and isinstance(first,ast.Assign) and ast.unparse(first.targets[0]).endswith('.withdrawn_at')):
                return
            graduated=any(isinstance(n,ast.AugAssign) and ast.unparse(n.target)=='graduated' for n in node.body)
            fork=dict(**point(node,'Học sinh thuộc khối '+test.split()[-1]+'?'),
                      yes=point(first,'Ghi nhận tốt nghiệp' if graduated else 'Ghi nhận nghỉ học'),
                      no=point(increment,'Tăng '+str(increment.value.value)+' khối'))
        else:
            return
    if not stages or not end or len(stages)>6 or any(len(s['exits'])>8 for s in stages):
        return
    return dict(start=point(fn,title),stages=stages,fork=fork,end=end)

def diagrams(edit):
    if edit.get('truncated') or edit.get('unsupported') or edit.get('source')=='CodeBranch':
        return []
    diff=edit.get('diff') or ''
    if len(diff)>100000:
        return []
    lines=diff.splitlines()
    if len(lines)>1 and lines[0].startswith('--- ') and lines[1].startswith('+++ '):
        lines=lines[2:]
    blocks=[[]]
    for line in lines:
        if line.startswith('@@ '):
            if blocks[-1]:
                blocks.append([])
        elif line.startswith((' ','+','-')):
            blocks[-1].append(line)
    result=[]
    offset=0
    for block in blocks:
        for side,sign in [('before','-'),('after','+')]:
            rows=[(i+offset,r[1:]) for i,r in enumerate(block) if r[0] in (' ',sign)]
            if not any(block[i-offset][0]==sign for i,_ in rows):
                continue
            source='\n'.join(r for _,r in rows)
            if not re.search(r'\bdef\s+\w+',source) or len(rows)>1000:
                continue
            try:
                tree=ast.parse(textwrap.dedent(source))
                for fn in ast.walk(tree):
                    if not isinstance(fn,(ast.FunctionDef,ast.AsyncFunctionDef)):
                        continue
                    positions=[i for i,_ in rows]
                    if not any(block[i-offset][0]==sign for i in positions[fn.lineno-1:fn.end_lineno]):
                        continue
                    flow=_flow(fn,positions)
                    if flow:
                        result.append(dict(flow,side=side,name=fn.name))
            except (SyntaxError,ValueError,RecursionError,OverflowError):
                continue
        offset+=len(block)+1
    return result
