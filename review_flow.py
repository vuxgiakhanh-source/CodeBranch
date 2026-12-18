"""Read-only comparison of direct call trees reconstructed from a saved prompt."""
from collections import Counter, defaultdict
import json
import hashlib
import posixpath
import re
import subprocess

from review_actions import Unsafe, target, reverse_bytes, hunks
import review_api
import review_business

EXT = ('.ts','.tsx','.js','.jsx','.mjs','.cjs')
TEST = re.compile(r'(^|/)(__tests__|tests?)/|\.(test|spec)\.',re.I)

def resolve(files, path, spec):
    if not spec.startswith(('./','../')):
        return
    base = posixpath.normpath(posixpath.join(posixpath.dirname(path), spec))
    options = {base, *(base+ext for ext in EXT), *(base+'/index'+ext for ext in EXT)}
    found = options.intersection(files)
    if len(found)==1:
        return found.pop()

def graph(models,names):
    local, exports, imports = defaultdict(list), defaultdict(list), defaultdict(list)
    nodes = {}
    for path,model in models.items():
        if not model:
            continue
        for name,spec,symbol in model['bindings']:
            imports[path,name].append((resolve(names,path,spec),symbol))
        for fn in model['defs']:
            key=(path,fn['name'])
            local[key].append(key)
            if fn['exported']:
                exports[path,fn['exported']].append(key)
            nodes[key]=fn
    result={}
    for key,fn in nodes.items():
        if len(local[key])!=1:
            continue
        def destination(name):
            link=(key[0],name)
            candidates=list(local[link])
            for binding in imports[link]:
                candidates.extend(exports[binding])
            return candidates[0] if len(candidates)==1 and len(local[candidates[0]])==1 else None
        edges=[(name,line,destination(name) if direct else None) for name,line,direct in fn['calls']]
        actions=[]
        for action in fn.get('actions',[]):
            sink=destination(action['sink'])
            if action.get('module'):
                file=resolve(names,key[0],action['module'])
                targets=exports[file,action['sink']]
                sink=targets[0] if len(targets)==1 else None
            sources={mode:destination(action[mode]['name']) for mode in ('initial','alternate') if action.get(mode)}
            actions.append(dict(action,sources=sources,output=sink))
        result[key]=dict(fn,edges=edges,actions=actions)
    return result

def compare(old,new,changed=None):
    def signature(fn):
        return (fn['hash'],[(name,to) for name,_,to in fn['edges']]) if fn else None
    modified={k for k in old.keys()|new.keys() if signature(old.get(k))!=signature(new.get(k))
              and (not changed or k[0] in changed or k in old and k in new)}
    def roots(nodes):
        parents=defaultdict(set)
        for k,fn in nodes.items():
            for _,_,to in fn['edges']:
                if to:
                    parents[to].add(k)
        pending=list(modified.intersection(nodes))
        seen=set(pending)
        boundaries=set()
        while pending:
            child=pending.pop()
            if any(' /' in name for name,_,_ in nodes[child]['edges']):
                boundaries.add(child)
                continue
            for k in parents[child]-seen:
                seen.add(k)
                pending.append(k)
        # Start a cross-stack view at the request, not every page importing a shared client.
        return boundaries | {k for k in seen if not parents[k] and
                             (not changed or k[0] in changed or k[0].endswith('.py'))} or (seen if not changed else set())

    def tree(nodes,other,root,side):
        rows=[]
        def visit(k,depth,chain,edge=None,api=None):
            if len(rows)>=400 or depth>40:
                raise Unsafe('Luồng vượt giới hạn 400 bước hoặc 40 tầng. Xem từng đoạn sửa.')
            fn=nodes[k]
            kind=side if k not in other else 'edit' if k in modified else 'same'
            rows.append(dict(file=k[0],name=k[1],line=fn['line'],depth=depth,kind=kind,
                             code=fn['summary'],sourceLine=fn['sourceLine'],cycle=k in chain,nested=fn['nested'],edge=edge,
                             api=api,tables=fn.get('tables',[])))
            if k in chain:
                return
            remaining=Counter(t for _,_,t in other.get(k,{}).get('edges',[]) if t)
            for name,line,to in fn['edges']:
                if to:
                    link=None
                    if remaining[to]:
                        remaining[to]-=1
                    elif k in other and to in other:
                        link=side
                    visit(to,depth+1,chain|{k},link,name if ' /' in name else None)
                else:
                    rows.append(dict(name=name,line=line,file=k[0],depth=depth+1,kind='unknown'))
                if len(rows)>400:
                    raise Unsafe('Quá nhiều lời gọi. Xem từng đoạn sửa.')
        if root in nodes:
            visit(root,0,set())
        return rows

    paths=[]
    candidates=roots(old)|roots(new)
    for root in sorted(candidates):
        before=tree(old,new,root,'remove')
        after=tree(new,old,root,'add')
        if all(len({r['file'] for r in rows})<2 for rows in (before,after)):
            continue
        api=next((r.get('api') for r in after+before if r.get('api')),None)
        paths.append(dict(file=root[0],name=root[1],before=before,after=after,api=api))
        if len(paths)>40:
            raise Unsafe('Có hơn 40 luồng liên quan. Xem từng đoạn sửa.')
    return sorted(paths,key=lambda path:not path['api'])

def build(root,data,files,analyzer):
    if not data.get('linked') or data.get('legacy') or data.get('error') or data.get('status')=='inProgress':
        raise Unsafe('Chưa có lượt đã lưu đủ dữ liệu.')
    supported=EXT+('.py',)
    changed={f['path']:f['edits'] for f in data['files'] if f['path'].endswith(supported) and not TEST.search(f['path'])}
    if not changed:
        raise Unsafe('Chưa có tệp JS/TS hoặc Python nghiệp vụ trong lượt này.')
    sources,previous={},{}
    created=set()
    versions={}
    total=0
    names=set(changed)|{p for p,_ in files if p.endswith(supported) and not TEST.search(p)
                       and not re.search(r'(^|/)(node_modules|vendor|dist|build|coverage)/|\.d\.ts$',p)}
    for path in sorted(names):
        edits=changed.get(path,[])
        if len(edits)==1 and edits[0].get('created'):
            blocks=hunks(edits[0])
            if len(blocks)!=1 or not all(line.startswith('+') for line in blocks[0]):
                raise Unsafe('Không có bản tạo tệp đầy đủ cho '+path)
            created.add(path)
            versions[path]=edits[0].get('savedVersion')
            sources[path]='\n'.join(line[1:] for line in blocks[0])
            previous[path]=''
            total+=len(sources[path].encode())
            continue
        try:
            raw=target(root,path).read_bytes()
            versions[path]=hashlib.sha256(raw).hexdigest()
            sources[path]=raw.decode('utf-8-sig')
            if path in changed:
                previous[path]=reverse_bytes(raw,changed[path]).decode('utf-8-sig')
        except (Unsafe,OSError,UnicodeError) as exc:
            if path in changed:
                raise Unsafe('Không thể dựng đủ hai bản của '+path+'. Diff thiếu, không duy nhất hoặc mã đã đổi.') from exc
            continue
        total+=len(raw)
    if total>24_000_000:
        raise Unsafe('Dự án vượt giới hạn 24 MB mã JS/TS và Python.')
    # Narrow the parser input only. Links themselves require an AST binding.
    adjacent=defaultdict(set)
    for path,src in list(sources.items())+list(previous.items()):
        if path.endswith('.py'):
            continue
        for spec in re.findall(r"""\bfrom\s*['"](\.{1,2}/[^'"\n]+)['"]""",src):
            dest=resolve(names,path,spec)
            if dest:
                adjacent[dest].add(path)
                adjacent[path].add(dest)
    active={p for p in changed if p.endswith(EXT)}
    if any(p.endswith('.py') for p in changed):
        active.update(p for p,s in sources.items() if p.endswith(EXT) and
                      re.search(r'\bfetch\s*\(|\.(?:get|post|put|patch|delete)\s*[<(]',s))
    todo=list(active)
    while todo:
        for other in adjacent[todo.pop()]-active:
            active.add(other)
            todo.append(other)
    prior=[(p,s) for p,s in previous.items() if p in active]
    inputs=[(p,sources[p]) for p in sorted(active) if p in sources]+prior
    proc=subprocess.run(['node',str(analyzer),'--review-model'],input=json.dumps(inputs).encode(),
                        capture_output=True,timeout=30,check=True,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    results=[json.loads(line) for line in proc.stdout.splitlines()]
    if len(results)!=len(inputs) or any(p!=src[0] or (p in changed and not model)
            for (p,model),src in zip(results,inputs)):
        raise Unsafe('Không đọc đủ cấu trúc hàm của hai phiên bản.')
    split=len(results)-len(prior)
    current=dict(results[:split])
    old={**current,**dict(results[split:])}
    before,after=graph(old,names),graph(current,names)
    python={p:s for p,s in sources.items() if p.endswith('.py')}
    review_api.extend(root,old,{p:previous.get(p,s) for p,s in python.items() if p not in created},before,set(changed),resolve)
    review_api.extend(root,current,python,after,set(changed),resolve)
    for p in (current.keys()|python.keys())-created:
        if hashlib.sha256(target(root,p).read_bytes()).hexdigest()!=versions[p]:
            raise Unsafe('Mã vừa thay đổi. Mở lại lượt để đối chiếu.')
    paths=compare(before,after,set(changed) if python and any(p.endswith('.py') for p in changed) else None)
    paths.sort(key=lambda p:(not p['api'],p['file'] not in changed,not (p['api'] or '').startswith('GET '),len(p['api'] or '')))
    # Reuse the declaration across repeated calls, without mixing snapshots.
    declarations=[]
    indices={}
    for path in paths:
        for side,nodes in [('before',before),('after',after)]:
            for row in path[side]:
                if row['kind']=='unknown':
                    continue
                key=(row['file'],row['name'])
                ref=(side,key)
                if ref not in indices:
                    indices[ref]=len(declarations)
                    declarations.append(nodes[key]['source'])
                row['sourceId']=indices[ref]
                if side=='after':
                    row['version']=versions[row['file']]
    actions=review_business.compare_actions(before,after,changed,declarations,indices)
    return dict(paths=paths,actions=actions,declarations=declarations,created=sorted(created),skipped=len(active)-sum(bool(m) for m in current.values()),changed=sorted(changed))
