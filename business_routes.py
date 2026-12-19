"""Static links to directly registered FastAPI routes. Never import project code."""
import ast
import hashlib
import re
from collections import defaultdict, deque
from pathlib import Path


_METHODS = {'get', 'post', 'put', 'patch', 'delete', 'head', 'options'}


def literal_prefix(call):
    if any(keyword.arg is None for keyword in call.keywords):
        return None
    prefix = next((keyword.value for keyword in call.keywords if keyword.arg == 'prefix'), None)
    if prefix is None:
        return ''
    if isinstance(prefix, ast.Constant) and isinstance(prefix.value, str):
        return prefix.value
    return None


def source_ref(file, source, node):
    return dict(file=file, line=node.lineno, code=(ast.get_source_segment(source, node) or '')[:600])


def handler_parameters(file, source, arguments):
    positional = arguments.posonlyargs + arguments.args
    defaults = [None] * (len(positional) - len(arguments.defaults)) + arguments.defaults
    entries = [('', arg, default) for arg, default in zip(positional, defaults)]
    if arguments.vararg:
        entries.append(('*', arguments.vararg, None))
    entries.extend(('', arg, default) for arg, default in zip(arguments.kwonlyargs, arguments.kw_defaults))
    if arguments.kwarg:
        entries.append(('**', arguments.kwarg, None))
    result = []
    for prefix, arg, default in entries:
        ref = source_ref(file, source, arg)
        ref['code'] = prefix + ref['code']
        if default is not None:
            ref['code'] += ' = ' + source_ref(file, source, default)['code']
        result.append(ref)
    return result


def read_fastapi_modules(root, files, sources=None):
    modules = {}
    names = defaultdict(list)
    for file in files:
        path = root / file
        try:
            if sources is None:
                if not path.resolve().is_relative_to(root) or path.stat().st_size > 350_000:
                    continue
                raw = path.read_bytes()
            else:
                raw = sources[file].encode()
                if len(raw)>350_000:
                    continue
            if b'fastapi' not in raw:
                continue
            source = raw.decode('utf-8-sig')
            tree = ast.parse(source, filename=file)
        except (OSError, UnicodeError, SyntaxError, ValueError):
            continue
        imports = [node for node in tree.body if isinstance(node, ast.ImportFrom)]
        constructors = {alias.asname or alias.name: alias.name
                        for node in imports if node.level == 0 and node.module == 'fastapi'
                        for alias in node.names if alias.name in ('FastAPI','APIRouter')}
        bindings = {}
        for node in tree.body:
            if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name):
                bindings.setdefault(node.targets[0].id, []).append(node)
        objects = {}
        for name, assignments in bindings.items():
            if len(assignments) != 1:
                continue
            node = assignments[0]
            call = node.value
            if isinstance(call, ast.Call) and isinstance(call.func, ast.Name) and call.func.id in constructors:
                kind = constructors[call.func.id]
                prefix = literal_prefix(call) if kind == 'APIRouter' else ''
                if prefix is not None:
                    objects[name] = kind, prefix, source_ref(file, source, node)
        if not objects:
            continue
        modules[file] = source, tree, imports, objects, hashlib.sha256(raw).hexdigest()
        parts = Path(file).with_suffix('').parts
        if parts[-1] == '__init__':
            parts = parts[:-1]
        for offset in range(len(parts)):
            names['.'.join(parts[offset:])].append(file)
    return modules, names


def configured_prefix(root, files, imports, expression, sources=None):
    if not isinstance(expression, ast.Attribute) or not isinstance(expression.value, ast.Name):
        return None
    refs = [(node.module, alias.name) for node in imports for alias in node.names
            if (alias.asname or alias.name) == expression.value.id and node.module and node.level == 0]
    if len(refs) != 1:
        return None
    module, symbol = refs[0]
    module_path = module.replace('.', '/') + '.py'
    candidates = [file for file in files if file == module_path or file.endswith('/' + module_path)]
    if len(candidates) != 1:
        return None
    file = candidates[0]
    source = root / file
    try:
        if sources is None:
            if not source.resolve().is_relative_to(root) or source.stat().st_size > 350_000:
                return None
            text = source.read_text(encoding='utf-8-sig')
        else:
            text = sources[file]
        tree = ast.parse(text, filename=file)
    except (OSError, SyntaxError, ValueError):
        return None
    assignments = [node.value for node in tree.body if isinstance(node, ast.Assign)
                   and any(isinstance(target, ast.Name) and target.id == symbol for target in node.targets)]
    if (len(assignments) != 1 or not isinstance(assignments[0], ast.Call)
            or not isinstance(assignments[0].func, ast.Name)
            or assignments[0].args or assignments[0].keywords):
        return None
    classes = [node for node in tree.body if isinstance(node, ast.ClassDef) and node.name == assignments[0].func.id]
    if len(classes) != 1:
        return None
    fields = [node for node in classes[0].body if isinstance(node, ast.AnnAssign)
              and isinstance(node.target, ast.Name) and node.target.id == expression.attr]
    if len(fields) != 1 or not isinstance(fields[0].value, ast.Constant) or not isinstance(fields[0].value.value, str):
        return None
    return fields[0].value.value, source_ref(file, text, fields[0])


def registered_routers(root, files, modules, names, sources=None):
    registrations = defaultdict(list)
    edges = defaultdict(list)
    queue = deque()
    for file, (source, tree, imports, objects, _) in modules.items():
        for name, (kind, _, _) in objects.items():
            if kind == 'FastAPI':
                queue.append(((file, name), '', None, None, (), frozenset({(file, name)})))
        imported = defaultdict(list)
        imported_modules = defaultdict(list)
        for node in imports:
            if node.level:
                parts = Path(file).parent.parts
                up = node.level - 1
                if len(parts) < up:
                    continue
                base = (*parts[:len(parts)-up], *(node.module or '').split('.'))
                package = '/'.join(part for part in base if part)

                def exact_modules(path):
                    return [candidate for candidate in (path+'.py', path+'/__init__.py') if candidate in modules]

                matches = exact_modules(package)
            else:
                matches = names.get(node.module, [])
            for alias in node.names:
                symbol = alias.asname or alias.name
                evidence = source_ref(file, source, node)
                if len(matches) == 1:
                    imported[symbol].append((matches[0], alias.name, evidence))
                module_matches = (exact_modules('/'.join(part for part in (package, alias.name) if part))
                                  if node.level else names.get(f'{node.module}.{alias.name}', []))
                if len(module_matches) == 1:
                    imported_modules[symbol].append((module_matches[0], evidence))
        for node in tree.body:
            call = node.value if isinstance(node, ast.Expr) else None
            if not isinstance(call, ast.Call) or not isinstance(call.func, ast.Attribute):
                continue
            receiver = call.func.value
            if call.func.attr != 'include_router' or not isinstance(receiver, ast.Name) or receiver.id not in objects:
                continue
            if len(call.args) != 1:
                continue
            prefix = literal_prefix(call)
            defaults = ()
            if prefix is None:
                expression = next((item.value for item in call.keywords if item.arg == 'prefix'), None)
                configured = configured_prefix(root, files, imports, expression, sources)
                if configured is None or any(item.arg is None for item in call.keywords):
                    continue
                prefix, default = configured
                defaults = (default,)
            router = call.args[0]
            if isinstance(router, ast.Name):
                referenced = imported.get(router.id, []) if router.id not in objects else [(file, router.id, None)]
            elif isinstance(router, ast.Attribute) and isinstance(router.value, ast.Name):
                referenced = [(target, router.attr, evidence)
                              for target, evidence in imported_modules.get(router.value.id, [])]
            else:
                continue
            if len(referenced) != 1:
                continue
            source_file, symbol, import_ref = referenced[0]
            candidate = modules[source_file][3].get(symbol)
            if candidate and candidate[0] == 'APIRouter':
                edges[file, receiver.id].append(((source_file, symbol), prefix,
                                                 source_ref(file, source, node), import_ref, defaults))
    while queue:
        identity, mount, registration, imported, defaults, visited = queue.popleft()
        registrations[identity].append((mount, registration, imported, defaults))
        file, symbol = identity
        _, prefix, _ = modules[file][3][symbol]
        for target, suffix, reg, imp, config in edges[identity]:
            if target not in visited:
                queue.append((target, mount + prefix + suffix, reg, imp, defaults + config, visited | {target}))
    return registrations


def route_shape(verb, endpoint):
    # Parameter names differ between the caller and the handler, positions do not.
    return verb, re.sub(r'\{[^}]*\}', '{}', endpoint or '')


def attach_fastapi_routes(root, python_files, flows, sources=None, include_standalone=False):
    targets = {route_shape(flow.get('verb'), flow.get('endpoint')) for flow in flows if flow.get('api')}
    if not targets and not include_standalone:
        return []
    modules, names = read_fastapi_modules(root.resolve(), python_files, sources)
    registrations = registered_routers(root, python_files, modules, names, sources)
    candidates = defaultdict(list)
    for file, (source, tree, _, objects, checksum) in modules.items():
        for handler in tree.body:
            if not isinstance(handler, (ast.FunctionDef, ast.AsyncFunctionDef)):
                continue
            for decorator in handler.decorator_list:
                if not isinstance(decorator, ast.Call) or not isinstance(decorator.func, ast.Attribute):
                    continue
                router = decorator.func.value
                if not isinstance(router, ast.Name) or decorator.func.attr not in _METHODS or len(decorator.args) != 1:
                    continue
                segment = decorator.args[0]
                if not isinstance(segment, ast.Constant) or not isinstance(segment.value, str):
                    continue
                entry = objects.get(router.id)
                if not entry:
                    continue
                _, prefix, declaration = entry
                for mount, registration, imported, defaults in registrations.get((file,router.id), ()):
                    verb, endpoint = decorator.func.attr.upper(), mount + prefix + segment.value
                    key = route_shape(verb, endpoint)
                    if key in targets or include_standalone:
                        candidates[key].append(dict(
                            handler=source_ref(file, source, handler),
                            parameters=handler_parameters(file, source, handler.args),
                            decorator=source_ref(file, source, decorator),
                            declaration=declaration,
                            registration=registration,
                            imported=imported,
                            prefixDefaults=list(defaults),
                            name=handler.name,
                            checksum=checksum, endpoint=endpoint))
    linked = set()
    for flow in flows:
        if not flow.get('api'):
            continue
        key = route_shape(flow.get('verb'), flow.get('endpoint'))
        matches = candidates[key]
        if len(matches) == 1:
            target = matches[0]
            flow['backend'] = {k:v for k,v in target.items() if k not in {'checksum', 'endpoint'}}
            flow.setdefault('hashes',{})[target['handler']['file']] = target['checksum']
            linked.add(key)
        elif len(matches) > 1:
            flow['backendAmbiguous'] = True
    unlinked = []
    if include_standalone:
        for (verb, shape), matches in candidates.items():
            if (verb, shape) in linked:
                continue
            seen = set()
            for target in matches:
                handler, endpoint = target['handler'], target['endpoint']
                key = handler['file'], handler['line'], endpoint
                if key in seen:
                    continue
                seen.add(key)
                backend = {k:v for k,v in target.items() if k not in {'checksum', 'endpoint'}}
                backend.update(calls=[], guards=[], tables=[], files=[handler['file']])
                unlinked.append(dict(file=handler['file'], fn=target['name'], title=f'{verb} {endpoint}',
                    start=handler, api=target['decorator'], verb=verb, endpoint=endpoint,
                    backend=backend, backendOnly=True, framework='fastapi', backendAmbiguous=len(matches)>1,
                    parts=[], edges=[], mocks=[], rev='', changed=False,
                    hashes={handler['file']:target['checksum']}))
    return unlinked


def attach_dashboard_architecture(root, names, flow, check_route):
    """Attach the supported LMS dashboard flows to the page's analyzed flow."""
    directory = 'frontend/src/features/student/dashboard/'
    page = directory + 'pages/StudentDashboardPage.tsx'
    button = directory + 'components/StudentSelfAttendance.tsx'
    hook = directory + 'components/useStudentAttendance.ts'
    service = directory + 'services/studentAttendanceService.ts'
    available = set(names)
    sources = {}

    def ref(file, fragment):
        if file not in available:
            return None
        if file not in sources:
            try:
                path = (root / file).resolve()
                sources[file] = (path.read_text(encoding='utf-8').splitlines()
                                 if path.is_relative_to(root.resolve()) else [])
            except (OSError, ValueError):
                sources[file] = []
        matches = [(line, code.strip()) for line, code in enumerate(sources[file], 1) if fragment in code]
        if len(matches) == 1:
            line, code = matches[0]
            return dict(file=file, line=line, code=code)
        return None

    backend = flow.get('backend', {}).get('decorator')
    check_backend = check_route.get('backend', {}).get('decorator')
    definitions = [
        ('totals', 'Tải tổng chuyên cần', 'Khi tải trang hoặc đổi buổi học', [
            ('page', 'Trang chủ học sinh', 'ui', flow.get('request'), ''),
            ('service', 'Dịch vụ chuyên cần', 'service', flow.get('api'), 'gọi hàm'),
            ('api', 'Router FastAPI', 'api', backend, 'GET /student/attendance/totals'),
        ]),
        ('check', 'Tự điểm danh', 'Khi bấm nút Điểm danh', [
            ('page', 'Trang chủ học sinh', 'ui', ref(page, 'onCheckIn={() => void checkIn()}'), ''),
            ('button', 'Nút tự điểm danh', 'ui', ref(button, 'onClick={onCheckIn}'), 'truyền onCheckIn'),
            ('hook', 'Hook điểm danh', 'code', ref(hook, 'await checkInStudent(lesson.id)'), 'gọi qua callback'),
            ('service', 'Dịch vụ chuyên cần', 'service', ref(service, '${sessionId}/check-in'), 'gọi checkInStudent'),
            ('api', 'Router FastAPI', 'api', check_backend, 'PUT /student/attendance/{session_id}/check-in'),
        ]),
        ('resources', 'Mở tài nguyên từ liên kết', 'Khi mở liên kết #sessions/…', [
            ('page', 'Trang chủ học sinh', 'ui', ref(page, "id.startsWith('sessions/')"), ''),
            ('resources', 'Mục tài nguyên của buổi', 'code', ref(page, 'data-week-resource-panel className='), 'tìm và mở mục'),
        ]),
    ]
    result = []
    for key, label, trigger, nodes in definitions:
        if not nodes[0][3] or (key != 'totals' and not all(node[3] for node in nodes[:-1])):
            continue
        route = [dict(id=node, label=name, type=kind, ref=location, relation=relation)
                 for node, name, kind, location, relation in nodes if location]
        if len(route) >= 2:
            result.append(dict(id=key, label=label, trigger=trigger, route=route))
    if result:
        flow['dashboardArchitecture'] = result
