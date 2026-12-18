"""Infer bounded, read-only browser checks from one recorded turn and current source."""
from pathlib import Path
import os
import json
import re
import unicodedata

from review_actions import target, Unsafe
from review_flow import resolve
import trial_steps

ROUTE = re.compile(r'/[a-zA-Z0-9_./~-]*')
PAGE = re.compile(r'(?:^|/)(app|pages)/(.*)\.(?:jsx?|tsx?|vue)$')
LINK = re.compile(r"""(?:href|to|routerLink)\s*=\s*["'](/[-\w./~]*)["']""")
HEADING = re.compile(r'<(?:h[12]|legend)\b[^>]*>\s*([^<>{}\n]{2,90}?)\s*</', re.I)
TEXT = re.compile(r'>([^<>{}\n]{2,90})<')
SKIP = re.compile(r'/(?:api|auth|logout|signout|delete|remove|reset|destroy|unsubscribe|callback)(?:[./_-]|$)', re.I)


def local_servers(root):
    """Only consider listening web processes started in this project."""
    import psutil
    origins = {}
    for conn in psutil.net_connections('tcp'):
        if (conn.status != psutil.CONN_LISTEN or not conn.pid or conn.pid == os.getpid() or conn.laddr.port < 1024
                or conn.laddr.ip not in ('127.0.0.1', '0.0.0.0', '::', '::1')):
            continue
        try:
            process = psutil.Process(conn.pid)
            if process.name().lower().removesuffix('.exe') not in (
                    'node', 'bun', 'deno', 'python', 'python3', 'php', 'java', 'dotnet', 'ruby'):
                continue
            if not Path(process.cwd()).resolve().is_relative_to(root):
                continue
            if any(a.startswith(('--inspect', '--remote-debugging')) for a in process.cmdline()):
                continue
            identity = (conn.pid, process.create_time())
        except (OSError, psutil.Error):
            continue
        host = 'localhost' if ':' in conn.laddr.ip else '127.0.0.1'
        origins[f'http://{host}:{conn.laddr.port}'] = identity
    return origins


def local_origin(root):
    origins = local_servers(root)
    if len(origins) != 1:
        raise ValueError('Có nhiều cổng của dự án. Chọn địa chỉ trong Thử website.' if origins else
                         'Chưa tìm thấy web đang chạy trong thư mục dự án. Bật web local rồi thử lại.')
    return next(iter(origins))


def norm(value):
    value = re.sub(r'([a-z])([A-Z])', r'\1 \2', value)
    value = unicodedata.normalize('NFD', value.lower().replace('đ', 'd'))
    return ' '.join(re.findall('[a-z0-9]+', re.sub('[\u0300-\u036f]', '', value)))


def screen(name, packages=()):
    if name.endswith('.html'):
        return '/' + re.sub('^public/', '', name).removesuffix('index.html')
    match = PAGE.search(name)
    if match:
        kind, path = match.groups()
        # Only framework routing roots define URLs. Feature folders also use "pages".
        parent = name[:match.start()].removesuffix('/')
        if parent.endswith('/src') or parent == 'src':
            parent = parent[:-3].rstrip('/')
        if parent and parent not in packages:
            return
        if kind == 'app' and path.split('/')[-1] != 'page':
            return
        parts = [s for s in path.split('/') if not s.startswith('(')]
        if parts and parts[-1] == ('index' if kind == 'pages' else 'page'):
            parts.pop()
        return '/' + '/'.join(parts)


def infer(root, data, files, hints):
    changed = {f['path']: '\n'.join(line[1:] for e in f.get('edits', [])
               for line in (e.get('diff') or '').splitlines() if line.startswith('+') and not line.startswith('+++'))
               for f in data.get('files', [])}
    if not changed:
        raise ValueError('Chưa có thay đổi đã lưu cho lượt này.')
    prompt = (data.get('request') or '')[-6000:]
    sources, routes, imports = {}, {}, {}
    for hint in hints[:500]:
        if hint.get('path') and hint.get('file'):
            routes[hint['path']] = hint['file']
    packages = {name[:-len('/package.json')] for name,_ in files if name.endswith('/package.json')}
    budget = 16_000_000
    for name, _ in sorted(files, key=lambda f: f[0] not in changed):
        if not re.search(r'\.(?:[jt]sx?|html|vue)$', name) or re.search(r'(^|/)(node_modules|dist|build|tests?)/|\.(test|spec)\.', name):
            continue
        try:
            path = target(root, name)
            if path.stat().st_size > 400000:
                continue
            source = path.read_text('utf8', errors='replace')
        except (OSError, Unsafe):
            continue
        sources[name] = source
        if route := screen(name, packages):
            routes[route] = name
        budget -= len(source)
        if budget <= 0 or len(sources) >= 2500:
            break
    names = set(sources) | set(changed)
    for name, source in sources.items():
        specs = re.findall(r"""(?:from\s*|import\s*\(?\s*)['"](\.[^'"\n]+)['"]""", source)
        imports[name] = {p for spec in specs if (p := resolve(names, name, spec))}
        components = dict(re.findall(r"""import\s+(\w+)\s+from\s+['"](\.[^'"\n]+)['"]""", source))
        for route, component in re.findall(r"""<Route\s+path=['"]([^'"]+)['"]\s+element=\{\s*<(\w+)""", source):
            if file := resolve(names, name, components.get(component, '')):
                routes.setdefault(route, file)
    def dependencies(name):
        direct = imports.get(name, set())
        return {name, *direct}.union(*(imports.get(p, set()) for p in direct))
    def valid(path):
        return (ROUTE.fullmatch(path) and len(path) <= 260 and not SKIP.search(path)
                and '//' not in path and not {'.','..'}.intersection(path.split('/')))
    routes = {p:n for p,n in routes.items() if valid(p)
              and ('/(preview)/' not in '/'+n and 'preview' not in p.split('/') or n in changed)}
    affected = {h['path'] for h in hints if h.get('affected')}
    ranked = []
    words = ' '+norm(prompt)+' '
    for route, name in routes.items():
        hits = dependencies(name).intersection(changed)
        if not hits and route not in affected:
            continue
        title = HEADING.search(sources.get(name, ''))
        terms = [norm(route), norm(title[1]) if title else '', norm(Path(name).stem)]
        match = any(len(t)>2 and t not in ('page','index','app') and f' {t} ' in words for t in terms)
        diff = '\n'.join(changed[p] for p in sorted(hits))
        score = 10*match + 4*(name in changed) + 2*bool(hits) + int(bool(title and title[1] in diff))
        ranked.append((score, route, diff))
    if not ranked:
        raise ValueError('Chưa nối được tệp đã sửa với đường dẫn màn hình cụ thể. Dùng Thử website để chọn trang.')
    ranked.sort(reverse=True)
    _, main, diff = ranked[0]
    linked = set(LINK.findall(sources.get(routes[main], ''))) | set(LINK.findall(diff))
    related = [(p, 'Cũng có thay đổi trong lượt' if dependencies(routes[p]).intersection(changed)
                else 'Liên quan theo sơ đồ mã') for _,p,_ in ranked[1:]]
    for p,n in sorted(routes.items(), key=lambda pair: pair[0] not in linked):
        if p != main and (p in linked or main in LINK.findall(sources.get(n, ''))) and p not in affected:
            related.append((p, 'Có liên kết với trang chính'))
    ambiguous = len(ranked)>1 and ranked[0][0]==ranked[1][0]
    source = sources.get(routes[main], '')
    steps, limit = trial_steps.ordered(prompt, source, diff)
    if ambiguous:
        steps,limit = [], 'Nhiều trang cùng khớp, chưa rõ trang chính'
    if not steps:
        texts = [t.strip() for t in TEXT.findall(diff) if t.strip()]
        expected = trial_steps.heading(diff) or next((t for t in texts if norm(t) and ' '+norm(t)+' ' in words), '')
        if not expected and (heading := HEADING.search(diff)):
            expected = heading[1]
        if expected:
            steps.append(dict(kind='expect', value=expected, explicit=False))
        # A single link to a known child page gives a verifiable read-only follow-up.
        children = [p for p in linked if p in routes and main!='/' and p.startswith(main.rstrip('/')+'/')]
        if len(children)==1 and not limit and (target_title := HEADING.search(sources.get(routes[children[0]],''))):
            steps.extend([dict(kind='link',value=children[0],explicit=False),
                          dict(kind='expect',value=target_title[1],explicit=False,
                               destination=children[0],heading=target_title[0].lower().startswith(('<h1','<h2')))])
    click = next((s['value'] for s in steps if s['kind']=='click'),'')
    expected = steps[-1]['value'] if steps and steps[-1]['kind']=='expect' else ''
    cases = [dict(path=main, click=click, expected=expected, steps=steps,
                  explicit=bool(expected and steps[-1]['explicit']),
                  reason='Khớp '+routes[main].split('/')[-1], limited=limit)]
    for route, reason in related:
        if len(cases) == 4:
            break
        if any(c['path']==route for c in cases):
            continue
        heading = HEADING.search(sources.get(routes[route], ''))
        additions = '\n'.join(changed[p] for p in sorted(dependencies(routes[route]).intersection(changed)))
        expected = trial_steps.heading(additions) or (heading[1] if heading else '')
        # A route may only render an imported page. Use a single unambiguous
        # static title, and require it to be a visible heading at runtime.
        from_component = False
        if not expected:
            titles = {trial_steps.heading(sources.get(p, '')) for p in imports.get(routes[route], set())}
            titles.discard('')
            if len(titles)==1:
                expected = titles.pop()
                from_component = True
        checks = [dict(kind='expect',value=expected,explicit=False,heading=from_component)] if expected else []
        case = dict(path=route, click='', expected=expected, steps=checks, reason=reason, related=True)
        # Only follow a statically known backlink with observable titles at both ends.
        main_title = trial_steps.heading(diff) or trial_steps.heading(source)
        if not main_title and (title := HEADING.search(source)):
            main_title = title[1]
        if (main_title and expected and not ambiguous and not limit
                and main in LINK.findall(sources.get(routes[route],''))):
            case['returnTo'] = dict(path=main,expected=main_title)
        cases.append(case)
    return cases

def startup_hint(root):
    """Read only known frontend manifests. Never pass package contents to a shell."""
    root = Path(root).resolve()
    choices = []
    for folder in ('frontend', 'web', 'client', 'apps/web', '.'):
        directory = root / folder
        manifest = directory / 'package.json'
        try:
            if not manifest.resolve().is_relative_to(root) or not manifest.is_file() or manifest.stat().st_size > 512000:
                continue
            pkg = json.loads(manifest.read_text(encoding='utf-8-sig'))
            scripts = pkg.get('scripts') if isinstance(pkg, dict) else None
            if not isinstance(scripts, dict):
                continue
            script = next((name for name in ('dev', 'start') if isinstance(scripts.get(name), str) and
                           re.match(r'^(next dev|vite|react-scripts start|nuxt dev|ng serve|astro dev|vue-cli-service serve)(?:\s|$)', scripts[name])), None)
            if not script:
                continue
            managers = [manager for lock, manager in [('package-lock.json','npm.cmd'),('pnpm-lock.yaml','pnpm.cmd'),
                        ('yarn.lock','yarn.cmd'),('bun.lock','bun')] if (directory / lock).is_file()]
            if len(managers) != 1:
                continue
            choices.append(dict(folder=folder, command=f'{managers[0]} run {script}', installed=(directory/'node_modules').is_dir()))
        except (OSError, ValueError, RuntimeError, RecursionError):
            continue
    return choices[0] if len(choices)==1 else None
