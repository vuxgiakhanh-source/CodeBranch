"""Cross-language links over two read-only source snapshots."""
import ast
import hashlib
from collections import Counter

from business_backend import Backend, Module, summary
from business_routes import attach_fastapi_routes
from review_actions import Unsafe


class Snapshot(Backend):
    def __init__(self, root, sources):
        super().__init__(root, sources)
        self.sources = sources

    def module(self, file):
        if file not in self.modules:
            self.modules[file] = None
            source = self.sources.get(file)
            if source is not None:
                try:
                    self.modules[file] = Module(file, source, ast.parse(source, filename=file),
                                                hashlib.sha256(source.encode()).hexdigest())
                except (SyntaxError, ValueError, RecursionError):
                    pass
        return self.modules[file]


def axios_client(models, resolve, file, name, seen=()):
    if (file,name) in seen or len(seen)>10:
        return False
    model = models.get(file) or {}
    bases = [base for symbol,base in model.get('clients',[]) if symbol==name]
    bindings = [(spec,symbol) for local,spec,symbol in model.get('bindings',[]) if local==name]
    if len(bases)+len(bindings)!=1:
        return False
    seen = (*seen,(file,name))
    if bases:
        return axios_client(models,resolve,file,bases[0],seen)
    spec,symbol = bindings[0]
    if spec=='axios':
        return symbol=='default'
    target = resolve(models,file,spec)
    return bool(target and axios_client(models,resolve,target,symbol,seen))


def extend(root, models, sources, nodes, changed, resolve):
    if not sources:
        return
    backend = Snapshot(root,sources)
    def visit(file, fn, owner='', depth=0):
        key = file, (owner+'.' if owner else '')+fn.name
        if key in nodes:
            return key
        if depth>40 or len(nodes)>30000:
            raise Unsafe('Luồng Python vượt giới hạn phân tích.')
        module = backend.module(file)
        start = min([fn.lineno]+[d.lineno for d in fn.decorator_list])
        code = '\n'.join(module.source.splitlines()[start-1:fn.end_lineno])
        receiver = ('class',file,module.symbols[owner]) if owner else None
        tables, calls, missing = backend.analyse(file,fn,receiver)
        edges = []
        nodes[key] = dict(source=code, line=fn.lineno, sourceLine=start, summary=summary(fn),
                          hash=hashlib.sha256(code.encode()).hexdigest(), nested=False, edges=edges,
                          tables=list(dict.fromkeys(op+' · '+name for name,_,op,_ in tables)))
        for call,(other,child,cls) in calls:
            dest = visit(other,child,cls,depth+1)
            edges.append((dest[1],call.lineno,dest))
        for call in missing:
            edges.append((backend.segment(file,call.func),call.lineno,None))
        edges.sort(key=lambda edge:edge[1])
        return key

    requests = []
    for (file,_),fn in nodes.items():
        for req in fn.get('requests',[]):
            client = req['client']
            if client=='fetch':
                if any(local==client for local,_,_ in models[file]['bindings']) or (file,client) in nodes:
                    continue
            elif not axios_client(models,resolve,file,client):
                continue
            requests.append((fn,dict(req,api=True)))
    attach_fastapi_routes(root,list(sources),[req for _,req in requests],sources)
    for fn,req in requests:
        handler = req.get('backend')
        if not handler:
            continue
        file = handler['handler']['file']
        mod = backend.module(file)
        target = mod and mod.symbols.get(handler['name'])
        if not isinstance(target,(ast.FunctionDef,ast.AsyncFunctionDef)):
            continue
        dest = visit(file,target)
        method = req['client']+'.'+req['verb'].lower() if req['client']!='fetch' else 'fetch'
        i = req['index']
        name,line,to = fn['edges'][i]
        if name==method and line==req['line'] and not to:
            fn['edges'][i] = (req['verb']+' '+req['endpoint'],line,dest)

    # Start at unchanged Python importers too when a helper alone was edited.
    entries = changed.intersection(sources)
    if entries and all(p.endswith('.py') for p in changed):
        parents = {}
        for file in sources:
            mod = backend.module(file)
            if mod:
                for level,name,_ in mod.imports.values():
                    imported = backend.find(file,level,name)
                    if imported:
                        parents.setdefault(imported,set()).add(file)
        todo = list(entries)
        while todo:
            for parent in parents.get(todo.pop(),set())-entries:
                entries.add(parent)
                todo.append(parent)
    for file in sorted(entries):
        mod = backend.module(file)
        if not mod and file in changed:
            raise Unsafe('Không phân tích được '+file)
        if not mod:
            continue
        for node in mod.symbols.values():
            if isinstance(node,(ast.FunctionDef,ast.AsyncFunctionDef)):
                visit(file,node)
            elif isinstance(node,ast.ClassDef):
                counts = Counter(n.name for n in node.body if isinstance(n,(ast.FunctionDef,ast.AsyncFunctionDef)))
                for method in node.body:
                    if isinstance(method,(ast.FunctionDef,ast.AsyncFunctionDef)) and counts[method.name]==1:
                        visit(file,method,node.name)
