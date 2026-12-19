"""Read public OpenAPI contracts for static links to adjacent Spring projects."""
import json
import os
import re
import subprocess
from pathlib import Path, PurePosixPath
from urllib.parse import urlsplit


METHODS = {'get', 'post', 'put', 'patch', 'delete', 'head', 'options'}


def contract_file(name):
    return bool(re.fullmatch(r'(?:openapi|swagger)(?:[-.][\w-]+)*\.(?:yaml|yml|json)',
                             PurePosixPath(name).name, re.I))


def read_contract(root, file):
    path = (root / file).resolve()
    if not path.is_relative_to(root) or path.stat().st_size > 2_000_000:
        return []
    source = path.read_text(encoding='utf-8-sig')
    rows = []
    if path.suffix.lower() == '.json':
        document = json.loads(source)
        if not isinstance(document, dict) or not str(document.get('openapi', '')).startswith('3.'):
            return []
        servers = [entry['url'] for entry in document.get('servers', []) if isinstance(entry, dict)]
        title = document.get('info', {}).get('title')
        for endpoint, methods in document.get('paths', {}).items():
            if not isinstance(methods, dict):
                continue
            for verb in METHODS & methods.keys():
                operation = methods[verb]
                if isinstance(operation, dict) and 'servers' not in operation and 'servers' not in methods:
                    rows.append((endpoint, verb, operation.get('operationId'), 0))
    else:
        # Support the usual block-style OpenAPI layout. Dynamic servers, aliases and
        # section overrides are left unresolved instead of applying a guessed prefix.
        if not re.search(r'(?m)^openapi:\s*["\']?3\.', source):
            return []
        blocks = dict(re.findall(r'(?ms)^(\w+):[ \t]*\n(.*?)(?=^\S|\Z)', source))
        title_row = re.search(r'(?m)^  title:[ \t]+(.+)$', blocks.get('info', ''))
        title = title_row[1].strip().strip('"\'') if title_row else None
        servers = re.findall(r'(?m)^ {0,2}- url:[ \t]+([^\r\n]+)$', blocks.get('servers', ''))
        paths = blocks.get('paths', '')
        offset = source[:source.index(paths)].count('\n') + 1 if paths else 0
        for route in re.finditer(r'(?ms)^  ["\']?(/[^\s"\']*)["\']?:[ \t]*\n(.*?)(?=^ {2}\S|\Z)', paths):
            body = route[2]
            if re.search(r'(?m)^ {4,6}servers:', body):
                continue
            route_line = offset + paths.count('\n', 0, route.start(2))
            for method in re.finditer(r'(?ms)^    ([a-z]+):[ \t]*\n(.*?)(?=^ {4}\S|\Z)', body):
                operation = re.search(r'(?m)^      operationId:[ \t]+["\']?([\w.-]+)["\']?\s*$', method[2])
                if method[1] in METHODS and operation:
                    line = route_line + body.count('\n', 0, method.start(2) + operation.start())
                    rows.append((route[1], method[1], operation[1], line))
    prefixes = set()
    for value in servers:
        value = value.strip().strip('"\'')
        url = urlsplit(value)
        if '{' in value or url.query or url.fragment or not (value.startswith('/') or url.scheme in {'http', 'https'}):
            return []
        prefixes.add(url.path.rstrip('/'))
    if len(prefixes) > 1 or not isinstance(title, str) or not title:
        return []
    prefix = next(iter(prefixes), '')
    return [dict(file=file, line=line, title=title, verb=verb.upper(), operation=operation,
                 endpoint=endpoint, mounted=prefix+endpoint)
            for endpoint, verb, operation, line in rows
            if endpoint.startswith('/') and isinstance(operation, str) and operation]


def spring_neighbors(base):
    projects = []
    for folder in sorted(base.parent.iterdir()):
        if folder == base or not (folder/'.git').exists() or folder.resolve() != folder:
            continue
        if not any((folder / manifest).is_file() for manifest in ('pom.xml', 'build.gradle', 'build.gradle.kts')):
            continue
        try:
            result = subprocess.run(['git', 'ls-files', '-z', '--cached', '--others', '--exclude-standard'],
                                    cwd=folder, capture_output=True, creationflags=subprocess.CREATE_NO_WINDOW,
                                    check=True, timeout=4)
            files = sorted({os.fsdecode(entry) for entry in result.stdout.split(b'\0') if entry})
            contracts = []
            for file in filter(contract_file, files):
                try:
                    contracts.extend(read_contract(folder, file))
                except (OSError, UnicodeError, ValueError, KeyError, TypeError, AttributeError):
                    continue
            if not contracts:
                continue
            java = [file for file in files if file.endswith('.java') and '/src/test/' not in '/'+file]
            sql = [file for file in files if file.endswith('.sql') and '/migration/' in '/'+file]
            projects.append(dict(root=str(folder), name=folder.name, java=java, sql=sql, contracts=contracts,
                                 configs=[file for file in files if PurePosixPath(file).name == 'lombok.config']))
        except (OSError, subprocess.SubprocessError):
            continue
        if len(projects) == 8:
            break
    return projects
