"""Build static JavaFX flows from explicit FXML bindings and Java declarations."""
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import re
import subprocess
from xml.parsers import expat


def bindings(text):
    events = []
    controller = None
    parser = expat.ParserCreate(namespace_separator=' ')

    def start(tag, attrs):
        nonlocal controller
        if controller is None:
            controller = next((value for key, value in attrs.items()
                               if key.startswith('http://javafx.com/fxml') and key.endswith(' controller')), '')
        for event, handler in attrs.items():
            if re.fullmatch(r'on[A-Z]\w*', event) and re.fullmatch(r'#[A-Za-z_$][\w$]*', handler):
                label = attrs.get('text') or attrs.get('promptText') or handler[1:]
                if label.startswith(('%','$')):
                    label = handler[1:]
                events.append((event, handler[1:], label, parser.CurrentLineNumber, tag.split()[-1]))

    parser.StartElementHandler = start
    def forbid_doctype(*_):
        raise ValueError('DTD unsupported')

    parser.StartDoctypeDeclHandler = forbid_doctype
    parser.Parse(text, True)
    return controller, events


def javafx_flows(root, files):
    views = []
    sources, hashes = {}, {}
    for file in files:
        source = root / file
        if source.suffix not in {'.java', '.fxml'}:
            continue
        try:
            if not source.resolve().is_relative_to(root) or source.stat().st_size > 2_000_000:
                continue
            raw = source.read_bytes()
            text = raw.decode('utf-8-sig')
            if source.suffix == '.fxml':
                controller, events = bindings(text)
                if controller and events:
                    views.append((file, controller, events))
            else:
                sources[file] = text
            hashes[file] = hashlib.sha256(raw).hexdigest()
        except (OSError, ValueError, expat.ExpatError):
            continue
    if not views or not sources:
        return []
    process = subprocess.run(['node', str(Path(__file__).with_name('analyze.cjs')), '--java-model'],
                             input=json.dumps(list(sources.items())).encode(), capture_output=True,
                             timeout=30, check=True, creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    classes = defaultdict(list)
    for line in process.stdout.splitlines():
        file, definitions = json.loads(line)
        for cls in definitions or []:
            cls['file'] = file
            qualified = '.'.join(filter(None, (cls['packageName'], cls['name'])))
            classes[qualified].append(cls)

    def source_module(file):
        parts = Path(file).parts
        return parts[:parts.index('src')] if 'src' in parts else None

    def select_class(candidates, from_file):
        if len(candidates) == 1:
            return candidates[0]
        module = source_module(from_file)
        if module is None:
            return None
        local = [candidate for candidate in candidates if source_module(candidate['file']) == module]
        return local[0] if len(local) == 1 else None

    def resolve(cls, name):
        name = re.sub(r'<.*>$', '', name)
        if '.' in name:
            candidates = [name]
        else:
            candidates = [i for i in cls['imports'] if i.rsplit('.',1)[-1] == name]
            if not candidates:
                candidates = ['.'.join(filter(None, (cls['packageName'], name)))]
        matches = [it for candidate in candidates for it in classes[candidate]]
        return select_class(matches, cls['file'])

    def ref(cls, method):
        return dict(file=cls['file'], line=method['line'], code=method['code'])

    def argument_type(owner, hint):
        if isinstance(hint, str):
            return hint
        if 'constant' in hint:
            name, value = hint['constant'].split('.')
            enum = resolve(owner, name)
            return name if enum and value in enum.get('constants', []) else ''
        obj = resolve(owner, hint['type'])
        getter = obj and only(obj, hint['getter'], 0)
        return getter['returns'] if getter else ''

    def only(cls, name, arity, owner=None, hints=None):
        found = [it for it in cls['methods'] if it['name'] == name and len(it['params']) == arity]
        if len(found) > 1 and hints:
            types = [argument_type(owner, hint) for hint in hints]
            if all(types):
                found = [it for it in found if it['params'] == types and all(
                    t == 'String' or (resolve(cls, t) is not None and resolve(cls, t) is resolve(owner, t))
                    for t in types)]
        return found[0] if len(found) == 1 else None

    def answering(cls, call):
        """The class that receives this call, following the declared return type of each earlier link."""
        receiver = call['receiver']
        target = cls if receiver in ('', 'this') else resolve(cls, call['type'] or receiver)
        for link in call.get('chain', []):
            step = target and only(target, link['name'], link['arity'])
            target = step and step.get('returns') and resolve(target, step['returns'])
        return target

    def graph(cls, method):
        """Direct calls first, then one level deeper at a time, so a long first call never hides the later ones."""
        top = []
        queue = [(cls, method, 'java', {(cls['file'],id(method))}, top, 1)]
        budget = 32
        limited = False
        while queue:
            owner, body, prefix, ancestors, edges, depth = queue.pop(0)
            found = []
            for position, call in enumerate(body['calls']):
                target = answering(owner, call)
                child = target and only(target, call['name'], call['arity'], owner, call.get('argTypes'))
                # A same-name call may dispatch to an inherited overload.
                if child is body and target is owner:
                    continue
                if child:
                    found.append((position, call, target, child))
            # Fold simple accessors, but keep their explicit failure paths visible.
            passed = {call['chain'][-1]['end'] for _,call,_,_ in found if call.get('chain')}
            for position, call, target, child in found:
                if call['end'] in passed and not child['params'] and not child.get('issues'):
                    continue
                if budget <= 0 and depth > 1:
                    limited = True
                    break
                budget -= 1
                key = f'{prefix}/{position}'
                edge = dict(key=key,name=child['name'],caller=body['name'],context=call['context'],
                            call=dict(file=owner['file'],line=call['line'],code=call['code']),
                            target=ref(target,child),targetOwner=target['name'],issues=child.get('issues', []),children=[])
                if len([it for it in target['methods'] if it['name'] == child['name']]) > 1:
                    edge['parameterTypes'] = child['params']
                edges.append(edge)
                identity = (target['file'],id(child))
                if depth < 7 and identity not in ancestors:
                    queue.append((target,child,key,ancestors|{identity},edge['children'],depth+1))
                elif depth >= 7 and child['calls']:
                    limited = True
        return top, limited

    flows = []
    for file, name, events in views:
        cls = select_class(classes[name], file)
        if not cls:
            continue
        repeated = Counter()
        for event, handler, label, line, widget in events:
            # The key must survive edits above this line, or the open diagram would close.
            repeated[event, handler] += 1
            matches = [it for it in cls['methods'] if it['name']==handler
                       and (not it['params'] or len(it['params'])==1 and it['params'][0].endswith('Event'))]
            if len(matches) != 1:
                continue
            method = matches[0]
            view = dict(file=file,line=line,code=f'{widget} {event}="#{handler}"')
            signature = ref(cls,method)
            signature['issues'] = method.get('issues', [])
            calls, limited = graph(cls,method)
            related = {cls['file']}
            stack = calls[:]
            while stack:
                edge = stack.pop()
                related.add(edge['target']['file'])
                stack.extend(edge['children'])
            flows.append(dict(file=file,fn=handler,title=label,javafx=True,controller=cls['name'],
                              endpoint=f'{event} · {repeated[event, handler]}',request=view,signature=signature,
                              registration=view,api=signature,parts=[],mocks=[],javaCalls=calls,javaLimited=limited,
                              edges=[dict(parent=file,target=cls['file'],line=line,code=view['code'])],
                              hashes={p:hashes[p] for p in related|{file}},rev=''))
    from java_links import read_links
    try:
        links = read_links(root, sources, hashes, views, classes)
    except (OSError, subprocess.SubprocessError, ValueError, IndexError):
        links = None
    if links:
        for flow in flows:
            links.graph(flow)
        flows.extend(links.dynamic_flows())
    return flows
