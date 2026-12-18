"""Source-backed Python call edges for the desktop business diagrams."""

import ast
import hashlib
import importlib.util
from pathlib import PurePosixPath


def python_call_graph(root, files, entry_file, entry):
    """Follow unique top-level definitions and explicit from-imports."""
    files = set(files)
    parsed = {}
    hashes = {}
    remaining = 32

    def module(file):
        if file not in parsed:
            parsed[file] = None
            path = (root / file).resolve()
            try:
                if path.is_relative_to(root) and path.stat().st_size <= 350_000:
                    raw = path.read_bytes()
                    source = raw.decode('utf-8-sig').splitlines()
                    parsed[file] = ast.parse(raw), source, hashlib.sha256(raw).hexdigest()
            except (OSError, SyntaxError, UnicodeError, ValueError):
                pass
        return parsed[file]

    def inspect(file, node, limit, *, definition=False):
        _, source, digest = module(file)
        hashes[file] = digest
        end = min(node.end_lineno, node.lineno + limit - 1)
        if definition:
            end = min(end, node.body[0].lineno + 4)
        return dict(file=file, line=node.lineno, code='\n'.join(source[node.lineno - 1:end])[:900])

    # Do not enter deferred scopes such as nested functions and lambdas.
    def body_nodes(body, constants=None):
        for node in body:
            if isinstance(node, ast.GeneratorExp):
                # Python evaluates the leftmost iterable when creating the generator.
                yield from body_nodes([node.generators[0].iter], constants)
            elif (isinstance(node, ast.If) and isinstance(node.test, ast.Name)
                  and constants and node.test.id in constants):
                yield from body_nodes(node.body if constants[node.test.id] else node.orelse, constants)
            elif not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.Lambda)):
                yield from body_nodes(ast.iter_child_nodes(node), constants)
            yield node

    def find_binding(body, name):
        bindings = []
        for node in body_nodes(body):
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)) and node.name == name:
                bindings.append((node, None))
            elif isinstance(node, (ast.ImportFrom, ast.Import)):
                for alias in node.names:
                    if alias.name == '*' or (alias.asname or alias.name.split('.')[0]) == name:
                        bindings.append((node, alias))
            elif (isinstance(node, ast.Name) and node.id == name and isinstance(node.ctx, (ast.Store, ast.Del))
                  or isinstance(node, (ast.ExceptHandler, ast.MatchAs, ast.MatchStar)) and node.name == name
                  or isinstance(node, ast.MatchMapping) and node.rest == name):
                bindings.append((node, None))
        return bindings

    def resolve(file, owner, call):
        name = call.func.id
        tree, _, _ = module(file)
        args = owner.args
        parameters = [*args.posonlyargs, *args.args, *args.kwonlyargs, args.vararg, args.kwarg]
        if any(arg and arg.arg == name for arg in parameters):
            return None
        local = find_binding(owner.body, name)
        bindings = local or find_binding(tree.body, name)
        if len(bindings) != 1:
            return None
        node, alias = bindings[0]
        if not local and node in tree.body and isinstance(node, ast.FunctionDef) and not node.decorator_list:
            return file, node
        if not isinstance(node, ast.ImportFrom) or alias.name == '*':
            return None
        if local and node.lineno >= call.lineno:
            return None
        if node not in (owner.body if local else tree.body):
            return None
        base = node.module or ''
        if node.level:
            package = '.'.join(PurePosixPath(file).parts[:-1])
            if not package:
                return None
            try:
                base = importlib.util.resolve_name('.' * node.level + base, package)
            except ImportError:
                return None
        base = base.replace('.', '/')
        sources = files.intersection((base + '.py', base + '/__init__.py'))
        if len(sources) != 1:
            return None
        target_file = next(iter(sources))
        target = module(target_file)
        if not target:
            return None
        matches = find_binding(target[0].body, alias.name)
        if len(matches) == 1:
            definition, _ = matches[0]
            if (definition in target[0].body and isinstance(definition, ast.FunctionDef)
                    and not definition.decorator_list):
                return target_file, definition
        return None

    def bool_arguments(definition, call):
        if any(isinstance(arg, ast.Starred) for arg in call.args) or any(k.arg is None for k in call.keywords):
            return {}
        positional = [arg.arg for arg in [*definition.args.posonlyargs, *definition.args.args]]
        defaults = definition.args.defaults
        values = dict(zip(positional[len(positional)-len(defaults):], defaults))
        values.update(zip((arg.arg for arg in definition.args.kwonlyargs), definition.args.kw_defaults))
        values.update(zip(positional, call.args))
        values.update((k.arg, k.value) for k in call.keywords)
        return {name: value.value for name, value in values.items()
                if isinstance(value, ast.Constant) and type(value.value) is bool
                and not find_binding(definition.body, name)}

    # Each edge identifies a call site, so separate branches can call the same function.
    def visit(file, owner, depth, ancestors, prefix, constants=None):
        nonlocal remaining
        if depth == 0 or not remaining or not module(file):
            return []
        edges = []
        for call in body_nodes(owner.body, constants):
            if not remaining:
                break
            if not isinstance(call, ast.Call) or not isinstance(call.func, ast.Name):
                continue
            target = resolve(file, owner, call)
            if not target:
                continue
            target_file, definition = target
            identity = (target_file, definition.lineno)
            key = f'{prefix}/{call.lineno}:{call.col_offset}'
            remaining -= 1
            edges.append(dict(key=key, name=definition.name, caller=owner.name,
                              call=inspect(file, call, 5),
                              target=inspect(target_file, definition, 10, definition=True),
                              children=[] if identity in ancestors else
                              visit(target_file, definition, depth-1, ancestors | {identity}, key,
                                    bool_arguments(definition, call))))
        return edges

    return visit(entry_file, entry, 3, {(entry_file, entry.lineno)}, 'python'), hashes
