"""Optional compiler evidence for project methods, including overloaded calls and lambdas."""
from collections import Counter, defaultdict, deque
import os
from pathlib import Path
import re
import shutil
import subprocess


def java_command():
    exe = 'java.exe' if os.name == 'nt' else 'java'
    homes = [Path(os.environ['JAVA_HOME'])] if os.environ.get('JAVA_HOME') else []
    if command := shutil.which('java'):
        homes.append(Path(command).resolve().parent.parent)
    homes.extend(sorted((Path.home()/'.vscode/extensions').glob('redhat.java-*/jre/*'), reverse=True))
    for home in homes:
        try:
            version = re.search(r'JAVA_VERSION="(\d+)', (home/'release').read_text('utf8'))
            if version and int(version[1]) >= 17 and (home/'bin'/exe).is_file():
                return home/'bin'/exe
        except OSError:
            pass


def read_links(root, sources, hashes, views, classes):
    files = [f for f in sources if '/src/main/java/' in '/'+f]
    if not files or len(files)>2000 or any('\n' in f or '\r' in f for f in files):
        return None
    java = java_command()
    if not java:
        return {}
    paths = [(root/f).resolve() for f in files]
    if not all(p.is_relative_to(root) for p in paths):
        return {}
    output = subprocess.run([str(java),'-Xmx384m','-XX:+UseSerialGC','-XX:TieredStopAtLevel=1','-Dfile.encoding=UTF-8','-Dstdout.encoding=UTF-8',
                             str(Path(__file__).with_name('JavaLinks.java'))],
                            input=('\n'.join(map(str,paths))+'\n').encode(), capture_output=True,
                            timeout=90, check=True, creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    lines = {f:sources[f].splitlines() for f in files}
    nodes, starts = {}, defaultdict(list)
    overloaded = Counter()
    registered = set()
    contexts = {}
    for group in classes.values():
        for cls in group:
            for method in cls['methods']:
                for call in method['calls']:
                    contexts[cls['file'],call['line'],call['name']] = call['context']
    for row in output.stdout.decode().splitlines():
        key, kind, at, *args = row.split('\t')
        file = files[int(key.split(':')[0])]
        line = int(at)
        text = lines[file][line-1].strip()[:240]
        if kind in ('M','B'):
            name, params = args
            nodes[key] = dict(file=file,line=line,code=text,name=name,params=params,
                              calls=[],issues=[],unknown=[],dynamic=kind=='B')
            if kind=='M':
                starts[file,line,name].append(key)
                overloaded[file,name] += 1
        elif key in nodes:
            n = nodes[key]
            if kind=='I':
                n['entry'] = args[0]
            elif kind=='R':
                registered.add(file)
            elif kind=='E':
                n['issues'].append(dict(line=line,code=text,kind=args[0],type=args[1],callback=bool(args[2])))
            elif kind=='U':
                n['unknown'].append((line,args[0]))
            elif kind=='C':
                _, target, name, cb, in_catch = args
                context = contexts.get((file,line,name),'')
                if context == 'Trong khối catch':
                    context = ''
                if in_catch == 'true':
                    context = 'Trong khối catch'
                elif cb in ('thenAccept','thenRun','thenApply','thenCompose'):
                    context = 'Nếu tác vụ bất đồng bộ thành công'
                elif cb=='exceptionally':
                    context = 'Nếu tác vụ bất đồng bộ báo lỗi'
                elif cb and not context:
                    context = 'Trong hàm gọi lại'
                n['calls'].append((target,line,text,context))
            elif kind=='L':
                n['calls'].append((args[0],line,text,'Khi xảy ra sự kiện '+args[1].removeprefix('set')))
    for n in nodes.values():
        if n.get('entry')=='listener' and n['file'] not in registered:
            n.pop('entry')
    return Links(nodes,starts,overloaded,hashes,views)


class Links:
    def __init__(self,nodes,starts,overloaded,hashes,views):
        self.nodes = nodes
        self.starts = starts
        self.overloaded = overloaded
        self.hashes = hashes
        self.views = defaultdict(list)
        for file, name, _ in views:
            self.views[name].append(file)

    def graph(self, flow, start=None):
        sig = flow['signature']
        if start is None:
            keys = self.starts[sig['file'],sig['line'],flow['fn']]
            if len(keys)!=1:
                return
            start = keys[0]
        sig['issues'] = self.nodes[start]['issues']
        pending = deque([(start,'java',flow['javaCalls'])])
        seen = {start}
        flow['javaCalls'].clear()
        flow['javaLimited'] = False
        unknown = []
        count = 0
        while pending:
            key,prefix,edges = pending.popleft()
            node = self.nodes[key]
            file = node['file']
            unknown.extend(dict(file=file,line=line,name=name) for line,name in node['unknown'])
            for i,(dst,line,text,context) in enumerate(node['calls']):
                if count>=1500 or prefix.count('/')>=60:
                    flow['javaLimited'] = True
                    break
                child = self.nodes.get(dst)
                if not child:
                    flow['javaLimited'] = True
                    continue
                path,name = child['file'],child['name']
                target = {k:child[k] for k in ('file','line','code')}
                edge = dict(key=f'{prefix}/{i}',name=name,caller=node['name'],context=context,
                            call=dict(file=file,line=line,code=text),target=target,
                            targetOwner=Path(path).stem,issues=child['issues'],children=[])
                if self.overloaded[path,name]>1 and child['params']:
                    edge['parameterTypes'] = child['params'].split(',')
                edges.append(edge)
                count += 1
                flow['hashes'][path] = self.hashes[path]
                if dst not in seen:
                    seen.add(dst)
                    pending.append((dst,edge['key'],edge['children']))
                elif child['calls']:
                    edge['repeated'] = True
        flow['javaUnknown'] = unknown
        flow['javaCompiler'] = True

    def dynamic_flows(self):
        repeated = Counter()
        for key,n in self.nodes.items():
            if not n['dynamic'] and not n.get('entry'):
                continue
            path,line,event = n['file'],n['line'],n['name']
            controller = Path(path).stem
            views = [v for name,files in self.views.items() if path.endswith('/'+name.replace('.','/')+'.java')
                     for v in files if path.split('/src/')[0]==v.split('/src/')[0]]
            if n.get('entry')=='initialize' and len(views)!=1:
                continue
            file = views[0] if len(views)==1 else path
            signature = dict(file=path,line=line,code=n['code'])
            # The outer call is the action. Its arguments may themselves be calls.
            first = next((self.nodes[e[0]]['name'] for e in reversed(n['calls'])
                          if e[0] in self.nodes and self.nodes[e[0]]['file']==path),None)
            handler = event
            label = (first+'()' if first else event.removeprefix('set'))+' · '+str(line)
            if n.get('entry'):
                label = 'Khởi tạo màn hình' if event=='initialize' else event+'()'
            repeated[path,event,handler] += 1
            flow = dict(file=file,fn=handler,title=label,entry=n.get('entry','callback'),
                        javafx=True,dynamic=True,controller=controller,signature=signature,api=signature,
                        endpoint=f'{path}|{event} · {repeated[path,event,handler]}',registration=signature,
                        request=signature,parts=[],mocks=[],javaCalls=[],edges=[],
                        hashes={p:self.hashes[p] for p in (file,path)},rev='')
            self.graph(flow,key)
            yield flow
