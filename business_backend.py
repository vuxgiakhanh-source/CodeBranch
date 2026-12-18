"""Follow a FastAPI handler into services, rules and tables. Static only: never import project code.

A call is linked only when the receiver's type is written in the code (annotation, Depends
provider or constructor). Anything else on a project object is counted as unresolved.
"""
import ast
import hashlib
from collections import defaultdict
from pathlib import Path



MAX_DEPTH = 10
MAX_CALLS = 90
_FUNCTIONS = (ast.FunctionDef, ast.AsyncFunctionDef)
_WRITES = {'insert': 'Thêm', 'update': 'Sửa', 'delete': 'Xóa'}
_READS = {'select', 'exists', 'query', 'get', 'get_one'}
_ORDER = ['Đọc', 'Thêm', 'Sửa', 'Xóa']
DB = ('db',)
DB_FACTORY = ('db-factory',)


class Module:
    def __init__(self, file, source, tree, checksum):
        self.file, self.source, self.tree, self.checksum = file, source, tree, checksum
        self.imports, self.symbols = {}, {}
        for node in ast.walk(tree):
            if isinstance(node, ast.ImportFrom):
                for alias in node.names:
                    self.imports.setdefault(alias.asname or alias.name, (node.level, node.module or '', alias.name))
            elif isinstance(node, ast.Import):
                for alias in node.names:
                    if alias.asname or '.' not in alias.name:
                        self.imports.setdefault(alias.asname or alias.name, (0, alias.name, None))
        counts = defaultdict(int)
        for node in tree.body:
            names = ([node.name] if isinstance(node, (*_FUNCTIONS, ast.ClassDef)) else
                     [target.id for target in node.targets if isinstance(target, ast.Name)] if isinstance(node, ast.Assign) else
                     [node.target.id] if isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name) else [])
            for name in names:
                counts[name] += 1
                self.symbols[name] = node
        # A name bound twice has no single meaning.
        for name, count in counts.items():
            if count > 1:
                del self.symbols[name]


def is_property(node):
    return any(getattr(mark, 'id', getattr(mark, 'attr', '')) in ('property', 'cached_property')
               for mark in node.decorator_list)


def summary(node):
    text = ast.get_docstring(node) or ''
    line = text.strip().split('\n\n')[0].replace('\n', ' ').strip()
    end = line.find('. ')
    return (line[:end] if end > 0 else line.rstrip('.'))[:140]


class Backend:
    def __init__(self, root, files):
        self.root = Path(root).resolve()
        self.names = defaultdict(list)
        self.modules = {}
        self.cache, self.resolved, self.analysed, self.segments = {}, {}, {}, {}
        for file in files:
            parts = Path(file).with_suffix('').parts
            if parts[-1] == '__init__':
                parts = parts[:-1]
            for offset in range(len(parts)):
                self.names['.'.join(parts[offset:])].append(file)

    def module(self, file):
        if file not in self.modules:
            self.modules[file] = None
            path = self.root / file
            try:
                if path.resolve().is_relative_to(self.root) and path.stat().st_size <= 350_000:
                    raw = path.read_bytes()
                    source = raw.decode('utf-8-sig')
                    self.modules[file] = Module(file, source, ast.parse(source, filename=file),
                                                hashlib.sha256(raw).hexdigest())
            except (OSError, UnicodeError, SyntaxError, ValueError):
                pass
        return self.modules[file]

    def find(self, file, level, name):
        if level:
            parts = list(Path(file).parts[:-level])
            if len(Path(file).parts) < level:
                return None
            base = '/'.join([*parts, *filter(None, name.split('.'))])
            found = [item for item in (base + '.py', base + '/__init__.py') if item in self.names.get(
                '.'.join([*parts, *filter(None, name.split('.'))]), [])]
            return found[0] if len(found) == 1 else None
        found = self.names.get(name, [])
        return found[0] if len(found) == 1 else None

    def resolve(self, file, name, seen=frozenset()):
        """('class'|'func'|'value', file, node), ('module', file) or ('external', module, name)."""
        if seen:
            return self._resolve(file, name, seen)
        key = file, name
        if key not in self.resolved:
            self.resolved[key] = self._resolve(file, name, seen)
        return self.resolved[key]

    def _resolve(self, file, name, seen):
        module = self.module(file)
        if not module or (file, name) in seen:
            return None
        node = module.symbols.get(name)
        if node is not None:
            kind = 'class' if isinstance(node, ast.ClassDef) else 'func' if isinstance(node, _FUNCTIONS) else 'value'
            return kind, file, node
        if name not in module.imports:
            return None
        level, source, symbol = module.imports[name]
        if symbol is None:
            target = self.find(file, 0, source)
            return ('module', target) if target else ('external', source, None)
        target = self.find(file, level, source)
        if target:
            found = self.resolve(target, symbol, seen | {(file, name)})
            if found:
                return found
        target = self.find(file, level, '.'.join(filter(None, (source, symbol))))
        if target:
            return 'module', target
        return None if level else ('external', source, symbol)

    # ----- types: ('class', file, node), DB, ('module', file) or None.
    # 'select' is a query for one model, 'rows' is a list of one class. -----
    def annotation(self, file, node, depth=0):
        if node is None or depth > 8:
            return None
        if isinstance(node, ast.Constant) and isinstance(node.value, str):
            try:
                return self.annotation(file, ast.parse(node.value, mode='eval').body, depth + 1)
            except SyntaxError:
                return None
        if isinstance(node, ast.BinOp) and isinstance(node.op, ast.BitOr):
            sides = [side for side in (node.left, node.right) if not (isinstance(side, ast.Constant) and side.value is None)]
            return self.annotation(file, sides[0], depth + 1) if len(sides) == 1 else None
        if isinstance(node, ast.Subscript):
            base = node.value.attr if isinstance(node.value, ast.Attribute) else getattr(node.value, 'id', '')
            if base == 'Annotated' and isinstance(node.slice, ast.Tuple):
                return self.annotation(file, node.slice.elts[0], depth + 1)
            if base == 'sessionmaker':
                return DB_FACTORY
            if base in ('list', 'List', 'Sequence', 'Iterable', 'set', 'frozenset'):
                item = self.annotation(file, node.slice, depth + 1)
                return ('rows', *item[1:]) if item and item[0] == 'class' else None
            return self.annotation(file, node.slice, depth + 1) if base == 'Optional' else None
        if isinstance(node, ast.Name):
            found = self.resolve(file, node.id)
        elif isinstance(node, ast.Attribute) and isinstance(node.value, ast.Name):
            owner = self.resolve(file, node.value.id)
            found = self.resolve(owner[1], node.attr) if owner and owner[0] == 'module' else None
        else:
            return None
        if not found:
            return None
        if found[0] == 'class':
            return found
        if found[0] == 'external' and found[1].startswith('sqlalchemy') and found[2] in ('Session', 'AsyncSession'):
            return DB
        if found[0] == 'value' and getattr(found[2], 'value', None) is not None:
            return self.annotation(found[1], found[2].value, depth + 1)
        return None

    def dependency(self, file, annotation, default=None, depth=0):
        """The function given to Depends for this parameter."""
        if isinstance(annotation, ast.Name) and depth < 5:
            found = self.resolve(file, annotation.id)
            if found and found[0] == 'value':
                return self.dependency(found[1], found[2].value, default, depth + 1)
        marks = [default]
        if isinstance(annotation, ast.Subscript) and isinstance(annotation.slice, ast.Tuple):
            marks += annotation.slice.elts[1:]
        for mark in marks:
            if isinstance(mark, ast.Call) and getattr(mark.func, 'id', '') == 'Depends' and mark.args \
                    and isinstance(mark.args[0], ast.Name):
                found = self.resolve(file, mark.args[0].id)
                if found and found[0] == 'func':
                    return found
        return None

    def returned(self, provider):
        """The project function a provider hands over, when it returns exactly one."""
        results = [item.value for item in ast.walk(provider[2]) if isinstance(item, ast.Return)]
        found = self.resolve(provider[1], results[0].id) if len(results) == 1 and isinstance(results[0], ast.Name) else None
        return found if found and found[0] == 'func' else None

    def parameters(self, file, node):
        arguments = node.args
        positional = arguments.posonlyargs + arguments.args
        defaults = [None] * (len(positional) - len(arguments.defaults)) + arguments.defaults
        return [*zip(positional, defaults), *zip(arguments.kwonlyargs, arguments.kw_defaults)]

    def bases(self, cls, seen=None):
        seen = seen if seen is not None else set()
        _, file, node = cls
        if (file, node.name) in seen:
            return
        seen.add((file, node.name))
        yield cls
        for base in node.bases:
            found = self.annotation(file, base)
            if found and found[0] == 'class':
                yield from self.bases(found, seen)

    def method(self, cls, name):
        for owner in self.bases(cls):
            found = [node for node in owner[2].body if isinstance(node, _FUNCTIONS) and node.name == name]
            if found:
                return (owner[1], found[-1], owner[2].name) if len(found) == 1 else None
        return None

    def attribute(self, cls, name):
        key = cls[1], cls[2].name, name
        if key in self.cache:
            return self.cache[key]
        self.cache[key] = None
        found = []
        for _, file, node in self.bases(cls):
            for item in node.body:
                if isinstance(item, ast.AnnAssign) and getattr(item.target, 'id', '') == name:
                    found.append(self.annotation(file, item.annotation))
                if isinstance(item, _FUNCTIONS) and item.name == name and is_property(item):
                    found.append(self.annotation(file, item.returns))
            setup = next((item for item in node.body if isinstance(item, _FUNCTIONS) and item.name == '__init__'), None)
            if setup and not found:
                scope = self.scope(file, setup, ('class', file, node))
                for item in ast.walk(setup):
                    targets = item.targets if isinstance(item, ast.Assign) else [item.target] if isinstance(item, ast.AnnAssign) else []
                    if any(isinstance(target, ast.Attribute) and getattr(target.value, 'id', '') == 'self'
                           and target.attr == name for target in targets):
                        found.append(self.annotation(file, item.annotation) if isinstance(item, ast.AnnAssign)
                                     else self.expression(file, item.value, scope))
            if found:
                break
        # Two different assignments leave the type open.
        result = found[0] if found and all(item == found[0] for item in found) else None
        self.cache[key] = result
        return result

    def scope(self, file, node, owner=None):
        scope = {}
        for index, (arg, default) in enumerate(self.parameters(file, node)):
            if index == 0 and owner and arg.arg in ('self', 'cls'):
                scope[arg.arg] = owner
                continue
            kind = self.annotation(file, arg.annotation)
            if not kind:
                provider = self.dependency(file, arg.annotation, default)
                kind = (self.annotation(provider[1], provider[2].returns) or self.returned(provider)) if provider else None
            scope[arg.arg] = kind
        kinds = (ast.Assign, ast.AnnAssign, ast.withitem, ast.For, ast.AsyncFor, ast.comprehension)
        for item in sorted((item for item in ast.walk(node) if isinstance(item, kinds)),
                           key=lambda item: getattr(item, 'lineno', 0) or getattr(item, 'context_expr', None)
                           and item.context_expr.lineno or item.iter.lineno):
            if isinstance(item, (ast.For, ast.AsyncFor, ast.comprehension)):
                rows = self.expression(file, item.iter, scope)
                name, kind = getattr(item.target, 'id', None), ('class', *rows[1:]) if rows and rows[0] == 'rows' else None
            elif isinstance(item, ast.withitem):
                name, kind = getattr(item.optional_vars, 'id', None), self.expression(file, item.context_expr, scope)
            elif isinstance(item, ast.AnnAssign):
                name, kind = getattr(item.target, 'id', None), self.annotation(file, item.annotation)
            else:
                name = getattr(item.targets[0], 'id', None) if len(item.targets) == 1 else None
                kind = self.expression(file, item.value, scope)
            if name:
                scope[name] = kind if name not in scope or scope[name] == kind else None
        return scope

    def expression(self, file, node, scope):
        if isinstance(node, ast.Await):
            return self.expression(file, node.value, scope)
        if isinstance(node, ast.Name):
            if node.id in scope:
                return scope[node.id]
            found = self.resolve(file, node.id)
            if found and found[0] == 'value':
                return self.expression(found[1], getattr(found[2], 'value', None), {})
            return found if found and found[0] == 'module' else None
        if isinstance(node, ast.Attribute):
            owner = self.expression(file, node.value, scope)
            if owner and owner[0] == 'class':
                return self.attribute(owner, node.attr)
            if owner and owner[0] == 'module':
                found = self.resolve(owner[1], node.attr)
                return found if found and found[0] == 'module' else None
            return None
        if isinstance(node, ast.Call):
            maker = node.func.value if isinstance(node.func, ast.Attribute) and node.func.attr == 'begin' else node.func
            if self.expression(file, maker, scope) == DB_FACTORY:
                return DB
            if isinstance(node.func, ast.Name) and node.func.id not in scope:
                found = self.resolve(file, node.func.id)
                if found and found[0] == 'class':
                    return found
                if found and found[0] == 'external' and found[2] == 'select' and found[1].startswith('sqlalchemy') \
                        and len(node.args) == 1 and isinstance(node.args[0], ast.Name):
                    model = self.model(file, node.args[0])
                    return ('select', *model[1][1:]) if model else None
            if isinstance(node.func, ast.Attribute):
                owner, name = self.expression(file, node.func.value, scope), node.func.attr
                if owner == DB and node.args:
                    if name in ('get', 'get_one'):
                        return self.annotation(file, node.args[0])
                    query = self.expression(file, node.args[0], scope) if name in ('scalar', 'scalars') else None
                    return ('class' if name == 'scalar' else 'rows', *query[1:]) if query and query[0] == 'select' else None
                if owner and owner[0] == 'select':
                    return owner
                if owner and owner[0] == 'rows':
                    return (('class', *owner[1:]) if name in ('first', 'one', 'one_or_none') else
                            owner if name in ('all', 'unique') else None)
            target = self.target(file, node, scope)
            return self.result(target) if target else None
        return None

    def result(self, target):
        file, node, owner = target
        if node.returns is not None:
            return self.annotation(file, node.returns)
        key = file, node.lineno, 'result'
        if key not in self.cache:
            self.cache[key] = None
            receiver = next((('class', file, cls) for cls in self.module(file).tree.body
                             if isinstance(cls, ast.ClassDef) and cls.name == owner), None) if owner else None
            values = [item.value for item in ast.walk(node) if isinstance(item, ast.Return) and item.value is not None]
            scope = self.scope(file, node, receiver) if len(values) == 1 else {}
            self.cache[key] = self.expression(file, values[0], scope) if len(values) == 1 else None
        return self.cache[key]

    def target(self, file, call, scope):
        """(file, function, owner) reached by this call."""
        func = call.func
        if isinstance(func, ast.Name):
            found = scope[func.id] if func.id in scope else self.resolve(file, func.id)
            return (found[1], found[2], '') if found and found[0] == 'func' else None
        if not isinstance(func, ast.Attribute):
            return None
        owner = self.expression(file, func.value, scope)
        if owner is None and isinstance(func.value, ast.Name) and func.value.id not in scope:
            owner = self.annotation(file, func.value)
        if owner and owner[0] == 'class':
            return self.method(owner, func.attr)
        if owner and owner[0] == 'module':
            found = self.resolve(owner[1], func.attr)
            return (found[1], found[2], '') if found and found[0] == 'func' else None
        return None

    def model(self, file, node):
        """Table name and class when the expression names an ORM model."""
        while isinstance(node, ast.Attribute):
            node = node.value
        if not isinstance(node, ast.Name):
            return None
        found = self.resolve(file, node.id)
        if not found or found[0] != 'class':
            return None
        for _, _, cls in self.bases(found):
            for item in cls.body:
                if isinstance(item, ast.Assign) and any(getattr(target, 'id', '') == '__tablename__' for target in item.targets) \
                        and isinstance(item.value, ast.Constant) and isinstance(item.value.value, str):
                    return item.value.value, found
        return None

    def tables(self, file, node, scope):
        """Tables this function itself reads or writes: [(table, class, operation, node)]."""
        rows, reads = [], False
        written = set()

        def record(found, operation, where):
            if found:
                rows.append((*found, operation, where))

        for item in ast.walk(node):
            if isinstance(item, ast.Call):
                if isinstance(item.func, ast.Name):
                    found = self.resolve(file, item.func.id)
                    name = found[2] if found and found[0] == 'external' and found[1].startswith('sqlalchemy') else None
                    if name in _WRITES and item.args:
                        record(self.model(file, item.args[0]), _WRITES[name], item)
                        written.add(id(item.args[0]))
                    reads = reads or name in _READS
                elif isinstance(item.func, ast.Attribute) and self.expression(file, item.func.value, scope) == DB:
                    reads = reads or item.func.attr in _READS
                    operation = {'add': 'Thêm', 'add_all': 'Thêm', 'merge': 'Sửa', 'delete': 'Xóa'}.get(item.func.attr)
                    if operation and item.args:
                        kinds = [self.expression(file, item.args[0], scope)]
                        if item.func.attr == 'add_all':
                            kinds = [self.resolve(file, call.func.id) for call in ast.walk(item.args[0])
                                     if isinstance(call, ast.Call) and isinstance(call.func, ast.Name)]
                        for kind in kinds:
                            if kind and kind[0] == 'class':
                                record(self.model(kind[1], ast.Name(kind[2].name)), operation, item)
            elif isinstance(item, (ast.Assign, ast.AugAssign)):
                for target in item.targets if isinstance(item, ast.Assign) else [item.target]:
                    if isinstance(target, ast.Attribute) and isinstance(target.value, ast.Name):
                        kind = scope.get(target.value.id)
                        if kind and kind[0] == 'class' and target.value.id != 'self':
                            record(self.model(kind[1], ast.Name(kind[2].name)), 'Sửa', item)
        if reads:
            for item in ast.walk(node):
                if isinstance(item, ast.Name) and isinstance(item.ctx, ast.Load) and id(item) not in written:
                    found = self.model(file, item)
                    if found and not any(row[0] == found[0] and row[2] == 'Đọc' for row in rows):
                        record(found, 'Đọc', item)
        return rows

    def analyse(self, file, node, owner):
        """Tables and outgoing calls of one function, worked out once for every API."""
        key = file, node.lineno, owner[2].name if owner else ''
        if key not in self.analysed:
            scope = self.scope(file, node, owner)
            found = [item for part in node.body for item in ast.walk(part) if isinstance(item, ast.Call)]
            steps, unresolved = [], []
            # Arguments are evaluated before the call that receives them.
            for call in sorted(found, key=lambda item: (item.end_lineno, item.end_col_offset)):
                # A function handed to another call, such as run_sync(service.login), still runs.
                for arg in [*call.args, *(item.value for item in call.keywords)]:
                    if isinstance(arg, (ast.Name, ast.Attribute)):
                        target = self.target(file, ast.Call(arg, [], []), scope)
                        if target and not is_property(target[1]):
                            steps.append((call, target))
                target = self.target(file, call, scope)
                func = call.func
                if target:
                    steps.append((call, target))
                elif isinstance(func, ast.Attribute) and isinstance(func.value, ast.Attribute) \
                        and getattr(func.value.value, 'id', '') == 'self' and owner \
                        and self.expression(file, func.value, scope) is None and self.injected(owner, func.value.attr):
                    unresolved.append(call)
            self.analysed[key] = self.tables(file, node, scope), steps, unresolved
        return self.analysed[key]

    def segment(self, file, node):
        key = file, node.lineno, node.col_offset, node.end_lineno, node.end_col_offset
        if key not in self.segments:
            self.segments[key] = ast.get_source_segment(self.module(file).source, node) or ''
        return self.segments[key]

    def trace(self, file, name):
        module = self.module(file)
        handler = module and module.symbols.get(name)
        if not isinstance(handler, _FUNCTIONS):
            return None
        calls, tables, hashes, unresolved = [], {}, {}, []
        seen = {(file, name, '')}
        truncated = False

        def ref(where, node, limit=240):
            return dict(file=where, line=node.lineno, code=self.segment(where, node)[:limit])

        def touch(where):
            hashes[where] = self.module(where).checksum

        def enter(where, node, owner, depth, parent):
            nonlocal truncated
            touch(where)
            rows, steps, missing = self.analyse(where, node, owner)
            unresolved.extend(ref(where, call, 120) for call in missing)
            for table, cls, operation, at in rows:
                touch(cls[1])
                entry = tables.setdefault(table, dict(name=table, model=cls[2].name, detail=summary(cls[2]),
                                                     target=ref(cls[1], cls[2]), ops=[], uses=[], calls=[]))
                if operation not in entry['ops']:
                    entry['ops'].append(operation)
                use = {**ref(where, at if isinstance(at, (ast.Call, ast.Assign)) else node), 'op': operation, 'by': node.name}
                if not any((item['file'], item['line'], item['op']) == (use['file'], use['line'], use['op']) for item in entry['uses']):
                    entry['uses'].append(use)
                if parent is not None and parent not in entry['calls']:
                    entry['calls'].append(parent)
            for call, target in steps:
                target_file, function, class_name = target
                identity = target_file, function.name, class_name
                if identity in seen:
                    continue
                if depth >= MAX_DEPTH or len(calls) >= MAX_CALLS:
                    truncated = True
                    continue
                seen.add(identity)
                key = 'backend-' + str(len(calls))
                entry = dict(key=key, parent=parent, depth=depth, name=function.name, owner=class_name, kind='',
                             detail=summary(function), call=ref(where, call), target=ref(target_file, function, 600))
                calls.append(entry)
                receiver = next((('class', target_file, cls) for cls in self.module(target_file).tree.body
                                 if isinstance(cls, ast.ClassDef) and cls.name == class_name), None) if class_name else None
                before = {table: len(value['uses']) for table, value in tables.items()}
                own = self.analyse(target_file, function, receiver)[0]
                entry['kind'] = ('service' if class_name.endswith('Service') else
                                 'data' if own or class_name.endswith(('Repository', 'Repo', 'Dao', 'DAO')) else
                                 'service' if class_name else 'rule')
                enter(target_file, function, receiver, depth + 1, key)
                entry['tables'] = [table for table, value in tables.items() if len(value['uses']) > before.get(table, 0)]

        guards = []
        for arg, default in self.parameters(file, handler):
            provider = self.dependency(file, arg.annotation, default)
            if not provider:
                continue
            kind = self.annotation(provider[1], provider[2].returns) or self.annotation(file, arg.annotation)
            # Providers only build the service; what is left checks or reads the caller.
            builds = any(isinstance(item, ast.Return) and isinstance(item.value, ast.Call)
                         and self.expression(provider[1], item.value, {}) == kind for item in ast.walk(provider[2])) if kind else False
            if kind in (DB, DB_FACTORY) or builds or self.returned(provider):
                continue
            if not any(guard['name'] == provider[2].name for guard in guards):
                touch(provider[1])
                guards.append(dict(key='backend-guard-' + str(len(guards)), name=provider[2].name,
                                   detail=summary(provider[2]), target=ref(provider[1], provider[2], 600)))
        enter(file, handler, None, 0, None)
        for table in tables.values():
            table['ops'].sort(key=_ORDER.index)
        return dict(calls=calls, tables=list(tables.values()), guards=guards, detail=summary(handler),
                    unresolved=unresolved[:20], truncated=truncated), hashes

    def injected(self, owner, name):
        """True when the attribute comes from a constructor parameter that is a project object."""
        for _, file, node in self.bases(owner):
            setup = next((item for item in node.body if isinstance(item, _FUNCTIONS) and item.name == '__init__'), None)
            if setup:
                return any(isinstance(item, ast.Assign) and isinstance(item.value, ast.Name)
                           and any(isinstance(target, ast.Attribute) and target.attr == name for target in item.targets)
                           for item in ast.walk(setup))
        return False


def attach_backend_calls(root, python_files, flows, rows=()):
    """Extend every linked handler, and give each flow the hashes of the files behind it."""
    linked = [entry for entry in [*flows, *rows] if entry.get('backend')]
    if not linked:
        return
    backend = Backend(root, [file for file in python_files
                             if not {'tests', 'test', 'alembic', 'migrations'} & set(Path(file).parts)])
    traces = {}
    for entry in linked:
        target = entry['backend']
        key = target['handler']['file'], target['name']
        if key not in traces:
            traces[key] = backend.trace(*key)
        if not traces[key]:
            continue
        result, hashes = traces[key]
        target.update(result, files=sorted(hashes))
        entry['hashes'] = {**entry.get('hashes', {}), **hashes}
    for flow in flows:
        for group in flow.get('sourceGroups', []):
            for row in group['rows']:
                if row.get('http', {}).get('backend'):
                    flow.setdefault('hashes', {}).update(row['http'].get('hashes', {}))
    for row in rows:
        row.pop('hashes', None)
