"""Resolve direct JavaScript pywebview calls to statically registered Python methods."""

import ast
import hashlib
from business_calls import python_call_graph


def attach_webview_flows(root, files, flows):
    candidates = [flow for flow in flows if flow.get('bridge') == 'pywebview']
    if not candidates:
        return flows
    ordinary = [flow for flow in flows if flow.get('bridge') != 'pywebview']
    registrations = []
    root = root.resolve()
    for file in files:
        path = (root / file).resolve()
        if not path.is_relative_to(root):
            continue
        try:
            if path.stat().st_size > 350_000:
                continue
            raw = path.read_bytes()
            if b'js_api' not in raw or b'webview' not in raw:
                continue
            source = raw.decode('utf-8-sig')
            module = ast.parse(source)
        except (OSError, SyntaxError, UnicodeError):
            continue
        if not any(isinstance(node, ast.Import) and any(
                alias.name == 'webview' and alias.asname in (None, 'webview') for alias in node.names)
                   for node in ast.walk(module)):
            continue
        classes = [node for node in module.body if isinstance(node, ast.ClassDef)]
        for call in ast.walk(module):
            if not (isinstance(call, ast.Call) and ast.unparse(call.func) == 'webview.create_window'):
                continue
            instance = next((arg.value for arg in call.keywords if arg.arg == 'js_api'), None)
            if isinstance(instance, ast.Name):
                # js_api=api, where api is created exactly once in this file.
                created = [node.value for node in ast.walk(module) if isinstance(node, ast.Assign)
                           and any(isinstance(target, ast.Name) and target.id == instance.id for target in node.targets)]
                instance = created[0] if len(created) == 1 else None
            if not isinstance(instance, ast.Call) or not isinstance(instance.func, ast.Name):
                continue
            matches = [cls for cls in classes if cls.name == instance.func.id and not cls.decorator_list]
            if len(matches) == 1:
                registrations.append((file, raw, source, instance, matches[0]))
    if len(registrations) != 1:
        return ordinary

    file, raw, source, instance, cls = registrations[0]
    version = hashlib.sha256(raw).hexdigest()

    def ref(node, code):
        return dict(file=file, line=node.lineno, code=code)

    registration = ref(instance, source.splitlines()[instance.lineno-1].strip())
    call_graphs = {}
    for flow in candidates:
        methods = [node for node in cls.body if isinstance(node, ast.FunctionDef)
                   and node.name == flow['fn'] and not node.decorator_list]
        if len(methods) != 1:
            continue
        method = methods[0]
        handler = ref(method, ast.get_source_segment(source, method)[:600])
        if method.name not in call_graphs:
            call_graphs[method.name] = python_call_graph(root, files, file, method)
        calls, hashes = call_graphs[method.name]
        flow.update(api=flow['request'], signature=handler, registration=registration,
                    pythonCalls=calls,
                    hashes={flow['file']: flow['hashes'][flow['file']], file: version, **hashes},
                    parts=[
                        dict(label='Lời gọi JavaScript', target=flow['file'], usage=flow['request'], fields=[]),
                        dict(label='Cầu nối pywebview', target=file, usage=registration, fields=[]),
                        dict(label='Phương thức Python', target=file, usage=handler, fields=[]),
                    ])
        ordinary.append(flow)
    return ordinary
