"""Pair user actions, following only the data feeding the same operation."""
import ast
import re
import textwrap


def queries(nodes, start):
    """Look past ownership checks to the SELECT producing the row set."""
    seen=set()
    todo=[start]
    while todo and len(seen)<100:
        key=todo.pop()
        if key in seen:
            continue
        seen.add(key)
        fn=nodes[key]
        todo.extend(dest for _,_,dest in fn['edges'] if dest)
        if '.select_from(' not in fn['source']:
            continue
        try:
            tree=ast.parse(textwrap.dedent(fn['source']))
        except (SyntaxError,RecursionError):
            continue
        # A scalar subquery used for a computed column is not the row source.
        statements=[n.args[0] for n in ast.walk(tree) if isinstance(n,ast.Call) and n.args
                    and isinstance(n.func,ast.Attribute) and n.func.attr in ('execute','scalars')]
        if len(statements)!=1:
            continue
        calls=[n for n in ast.walk(statements[0]) if isinstance(n,ast.Call)]
        def matches(method):
            return [c for c in calls if isinstance(c.func,ast.Attribute) and c.func.attr==method]
        bases=matches('select_from')
        if len(bases)!=1 or not bases[0].args:
            continue
        base=bases[0].args[0]
        model=ast.unparse(base)
        line=fn['sourceLine']+base.lineno-1
        def submitted(node):
            return any(isinstance(c,ast.Call) and ast.unparse(c.func).endswith('.status.in_')
                       and c.args and isinstance(c.args[0],(ast.List,ast.Tuple))
                       and {getattr(x,'value',None) for x in c.args[0].elts}=={'submitted','auto_submitted'}
                       for c in ast.walk(node))
        if model.endswith('Attempt') and any(submitted(c) for c in matches('where')):
            yield key,line,'Chỉ lấy bài đã nộp','Gồm bài học sinh nộp và bài hệ thống tự nộp.',None
        elif model.endswith('Participant') and any(c.args and ast.unparse(c.args[0]).endswith('Attempt')
                                                   for c in matches('outerjoin')):
            latest=any(isinstance(c,ast.Call) and isinstance(c.func,ast.Attribute) and c.func.attr=='max'
                       and c.args and ast.unparse(c.args[0]).endswith('.attempt_no') for c in ast.walk(tree)) and any(
                       '.attempt_no ==' in ast.unparse(c) for c in matches('outerjoin'))
            score=next((c for c in calls if ast.unparse(c.func)=='case' and len(c.args)==1
                        and not c.keywords and submitted(c) and isinstance(c.args[0],ast.Tuple)
                        and ast.unparse(c.args[0].elts[-1]).endswith('.score')),None)
            yield (key,line,'Lấy danh sách người dự thi',
                   'Ghép lượt thi mới nhất nếu có.' if latest else 'Ghép thông tin lượt thi nếu có.',
                   fn['sourceLine']+score.lineno-1 if score else None)
        else:
            yield key,line,'Truy vấn dữ liệu',model,None


def actions(nodes):
    found={}
    for component,fn in nodes.items():
        for action in fn.get('actions',[]):
            identity=component,action['handler']
            # Reusing a handler on two controls is ambiguous.
            found[identity]=None if identity in found else action
    return found


def branch(nodes,component,action,mode,reference):
    source=action['sources'].get(mode)
    if source not in nodes:
        return
    routes=[(name,dest) for name,_,dest in nodes[source]['edges'] if dest and ' /' in name]
    if len(routes)!=1:
        return
    api,handler=routes[0]
    trace=action[mode]
    cached=trace.get('cached',False)
    sink=action['output']
    excel=bool(re.search('excel|workbook|xlsx',action['sink'],re.I))
    steps=[]
    def add(role,key,line,title,detail):
        steps.append(dict(role=role,title=title,detail=detail,**reference(key,line)))

    condition=action.get('condition') or action.get('gate') or ''
    if action.get('condition'):
        yes,no=condition.split('?',1)[1].split(':',1)
        condition=(yes if (mode=='alternate')!=action['defaultOn'] else no).strip()
    gate=None
    if condition=='hasParticipants' and excel:
        gate=('Có người dự thi thì cho phép xuất','Không cần chờ bài nộp đầu tiên.')
    elif re.search(r'!\w+\.length|\w+\.length\s*>\s*0',condition):
        gate=('Cần có dòng sau khi lọc','Không có dòng nào thì nút bị khóa.')
    elif condition:
        gate=('Kiểm tra điều kiện',condition)
    if gate and not cached:
        add('gate',component,action['gateLine'],*gate)
    add('api',source,nodes[source]['sourceLine'],
        'Dùng dữ liệu đã tải trên màn hình' if cached else 'Gọi API khi bấm nút',api)
    choices=list(queries(nodes,handler))
    if len(choices)==1:
        key,line,title,detail,score=choices[0]
        add('data',key,line,title,detail)
        if score:
            add('score',key,score,'Chưa nộp thì để trống điểm','Chỉ lấy điểm khi lượt thi đã nộp hoặc tự động nộp.')
    else:
        add('data',handler,nodes[handler]['line'],'Máy chủ tiếp nhận yêu cầu',handler[1])
    filters=' '.join(trace['filters'])
    if filters:
        by_name='.full_name' in filters and '.class_name' in filters
        add('filter',component,trace['filterLine'],
            'Lọc theo lớp và tên' if by_name else 'Lọc danh sách',
            'Chỉ giữ lượt hiện tại.' if 'is_current' in filters else 'Áp dụng bộ lọc đang chọn.')
    if gate and cached:
        add('gate',component,action['gateLine'],*gate)
    add('output',component,action['sinkLine'],'Ghi tệp Excel' if excel else action['label'],
        'Dùng các dòng đang hiển thị.' if cached else 'Dùng dữ liệu từ API sau khi lọc.' if filters else action['sink'])
    if sink in nodes:
        steps[-1]['implementation']=reference(sink,nodes[sink]['line'])
    heading='Danh sách trên màn hình' if cached else 'Dữ liệu lấy khi bấm nút'
    if any(step['role']=='score' for step in steps):
        heading='Cả người chưa nộp bài'
    elif any(step['title']=='Chỉ lấy bài đã nộp' for step in steps):
        heading='Các bài đã nộp' if 'is_current' not in filters else 'Chỉ lượt hiện tại đã nộp'
    return dict(api=api,heading=heading,steps=steps,warning=None if cached and gate else action.get('message'),
                file=source[0],name=source[1])


def compare_actions(before,after,changed,declarations,indices):
    left,right=actions(before),actions(after)
    result=[]
    for identity in sorted(left.keys() & right.keys()):
        component,_=identity
        a,b=left[identity],right[identity]
        if not a or not b or a['sink']!=b['sink']:
            continue
        if not any(k and k[0] in changed for k in (component,*a['sources'].values(),*b['sources'].values())):
            continue
        def build(side,nodes,action,mode):
            def reference(key,line):
                ref=side,key
                if ref not in indices:
                    indices[ref]=len(declarations)
                    declarations.append(nodes[key]['source'])
                return dict(file=key[0],name=key[1],line=line,sourceLine=nodes[key]['sourceLine'],sourceId=indices[ref])
            return branch(nodes,component,action,mode,reference)
        modes=[]
        for mode in ('initial','alternate'):
            if mode=='alternate' and (not a.get('mode') or a.get('mode')!=b.get('mode')
                                      or a.get('defaultOn')!=b.get('defaultOn')):
                continue
            old=build('before',before,a,mode)
            new=build('after',after,b,mode)
            if old and new:
                modes.append(dict(before=old,after=new))
        if not modes or len({m[s]['api'] for m in modes for s in ('before','after')})<2:
            continue
        result.append(dict(label=b['label'],file=component[0],handler=b['handler'],modes=modes,
                           mode=b.get('mode'),defaultOn=b.get('defaultOn')))
    return result
