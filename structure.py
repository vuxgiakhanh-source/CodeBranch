"""Static clues from Python source. Never import code from the watched project."""
import ast


def literal(node):
    return node.value if isinstance(node, ast.Constant) and isinstance(node.value, str) else None


def python_structure(tree, module, imports, tables):
    classes = {}
    routers = {}
    for stmt in tree.body:
        if isinstance(stmt, ast.Assign) and isinstance(stmt.value, ast.Call):
            call = stmt.value
            if isinstance(call.func, ast.Name) and call.func.id in ('FastAPI', 'APIRouter'):
                prefix = next((literal(k.value) for k in call.keywords if k.arg == 'prefix'), '')
                if prefix is not None:
                    for t in stmt.targets:
                        if isinstance(t, ast.Name):
                            routers[t.id] = prefix
        if not isinstance(stmt, ast.ClassDef):
            continue
        attrs = classes[stmt.name] = {}
        for part in stmt.body:
            if isinstance(part, ast.Assign) and any(isinstance(t, ast.Name) and t.id == '__tablename__' for t in part.targets):
                if literal(part.value):
                    tables[module, stmt.name] = literal(part.value)
            if not isinstance(part, ast.FunctionDef) or part.name != '__init__':
                continue
            typed = {a.arg: a.annotation.id for a in part.args.args + part.args.kwonlyargs if isinstance(a.annotation, ast.Name)}
            for assignment in part.body:
                if not isinstance(assignment, ast.Assign) or not isinstance(assignment.value, ast.Name):
                    continue
                for t in assignment.targets:
                    if isinstance(t, ast.Attribute) and isinstance(t.value, ast.Name) and t.value.id == 'self' and assignment.value.id in typed:
                        attrs[t.attr] = typed[assignment.value.id]

    def resolve(name):
        if not name:
            return None
        if name in imports:
            source, _, cls = imports[name]
            return source, cls
        if name in classes:
            return module, name

    def member(owner, callee):
        receiver = callee.value
        if isinstance(receiver, ast.Call) and isinstance(receiver.func, ast.Name):
            result = resolve(receiver.func.id)
        elif isinstance(receiver, ast.Attribute) and isinstance(receiver.value, ast.Name) and receiver.value.id == 'self':
            result = resolve(classes.get(owner, {}).get(receiver.attr))
        else:
            return None
        return (*result, callee.attr) if result else None

    def details(fn):
        routes = []
        for d in fn.decorator_list:
            if not isinstance(d, ast.Call) or not isinstance(d.func, ast.Attribute) or not isinstance(d.func.value, ast.Name):
                continue
            key = d.func.value.id
            if key in routers and d.func.attr in ('get','post','put','patch','delete','options','head'):
                suffix = literal(d.args[0]) if d.args else next((literal(k.value) for k in d.keywords if k.arg=='path'), None)
                if suffix is not None:
                    routes.append(d.func.attr.upper()+' '+routers[key]+suffix)
        models = {resolve(n.id) for n in ast.walk(fn) if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Load)}
        return routes, models

    return member, details
