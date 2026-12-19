"""Identify supported and known unsupported stacks from declarations in the workspace."""

import ast
import json
import re
import tomllib
from collections import defaultdict
from pathlib import PurePosixPath


FRAMEWORKS = {
    'next': ('Next.js', 'Cần tuyến App Router page/route hoặc màn hình có đầu mối tĩnh mà bộ đọc nhận diện.'),
    'tanstack': ('TanStack Router', 'Cần khai báo createFileRoute với đường dẫn và component tĩnh.'),
    'tanstack-start': ('TanStack Start', 'Cần tuyến tệp TanStack Router thuộc gói khai báo TanStack Start.'),
    'react': ('React / JSX', 'Cần component hoặc lời gọi có liên kết tĩnh mà bộ đọc JSX hỗ trợ.'),
    'ui5': ('OpenUI5 / SAPUI5', 'Cần manifest có rootView hoặc tuyến XML và các tệp view/controller đích.'),
    'fastapi': ('FastAPI', 'Cần app FastAPI và decorator có đường dẫn tĩnh. APIRouter cần được đăng ký với app.'),
    'spring': ('Spring Java', 'Cần controller Spring có mapping đọc được hoặc tác vụ @Scheduled.'),
    'javafx': ('JavaFX', 'Cần FXML gắn controller và sự kiện; JDK 17+ hỗ trợ phân tích lời gọi sâu.'),
    'pywebview': ('pywebview', 'Cần lời gọi JavaScript và đăng ký js_api Python khớp duy nhất.'),
    'django': ('Django', None), 'flask': ('Flask', None),
    'express': ('Express', None), 'nest': ('NestJS', None),
    'vue': ('Vue', None), 'vue-router': ('Vue Router', None), 'nuxt': ('Nuxt', None),
    'react-router': ('React Router', None), 'angular': ('Angular', None),
    'sveltekit': ('SvelteKit', None), 'astro': ('Astro', None),
    'rails': ('Ruby on Rails', None), 'laravel': ('Laravel', None),
    'aspnet': ('ASP.NET Core', None), 'ktor': ('Ktor', None),
}

JS_PACKAGES = {
    'next': 'next', '@tanstack/react-router': 'tanstack', '@tanstack/react-start': 'tanstack-start', 'react': 'react',
    'express': 'express', '@nestjs/core': 'nest', 'vue': 'vue', 'vue-router': 'vue-router',
    'nuxt': 'nuxt', 'react-router': 'react-router', 'react-router-dom': 'react-router',
    '@angular/core': 'angular', '@sveltejs/kit': 'sveltekit', 'astro': 'astro',
}
PYTHON_MODULES = {'fastapi': 'fastapi', 'django': 'django', 'flask': 'flask', 'webview': 'pywebview'}


def analysis_file(name):
    path = PurePosixPath(name)
    base = path.name.lower()
    if path.suffix.lower() in {'.tsx', '.jsx', '.ts', '.js', '.py', '.fxml', '.java', '.sql', '.csproj'}:
        return True
    return (base in {'manifest.json', 'package.json', 'pyproject.toml', 'pom.xml', 'build.gradle',
                     'build.gradle.kts', 'gemfile', 'composer.json', 'lombok.config'}
            or base.endswith(('.view.xml', '.fragment.xml', 'tsconfig.json'))
            or (base.startswith('requirements') and base.endswith('.txt')))


def detect_frameworks(root, names):
    evidence = defaultdict(set)
    notes = []

    def record(key, name):
        evidence[key].add(name)

    for name in names:
        relative = PurePosixPath(name)
        base = relative.name.lower()
        if base.endswith('.fxml'):
            record('javafx', name)
            continue
        if not (base.endswith(('.py', '.java', '.csproj', '.jsx', '.tsx', '.js', '.ts'))
                or base in {'manifest.json', 'package.json', 'pyproject.toml', 'pom.xml',
                            'build.gradle', 'build.gradle.kts', 'gemfile', 'composer.json'}
                or base.startswith('requirements') and base.endswith('.txt')):
            continue
        try:
            path = (root / name).resolve()
            if not path.is_relative_to(root) or not path.is_file() or path.stat().st_size > 350_000:
                continue
            source = path.read_text(encoding='utf-8-sig')
        except (OSError, UnicodeError):
            continue

        if base in {'package.json', 'composer.json', 'manifest.json', 'pyproject.toml'}:
            try:
                data = tomllib.loads(source) if base.endswith('toml') else json.loads(source)
                if not isinstance(data, dict):
                    raise ValueError
            except ValueError:
                if base != 'manifest.json' or 'sap.ui5' in source:
                    notes.append({'file': name, 'message': 'Không đọc được tệp khai báo framework.'})
                continue
            if base == 'manifest.json' and isinstance(data.get('sap.ui5'), dict) and isinstance(data.get('sap.app'), dict):
                record('ui5', name)
            elif base == 'package.json':
                for section in ('dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'):
                    deps = data.get(section)
                    if isinstance(deps, dict):
                        for package in deps.keys() & JS_PACKAGES.keys():
                            record(JS_PACKAGES[package], name)
            elif base == 'composer.json' and isinstance(data.get('require'), dict) and 'laravel/framework' in data['require']:
                record('laravel', name)
            elif base == 'pyproject.toml':
                project = data.get('project', {})
                deps = project.get('dependencies', []) if isinstance(project, dict) else []
                tool = data.get('tool', {})
                poetry = tool.get('poetry', {}) if isinstance(tool, dict) else {}
                declared = poetry.get('dependencies', {}) if isinstance(poetry, dict) else {}
                for dep in [*(deps if isinstance(deps, list) else []), *(declared if isinstance(declared, dict) else {})]:
                    match = re.match(r'[\w-]+', dep.strip().lower()) if isinstance(dep, str) else None
                    if match and match[0] in PYTHON_MODULES:
                        record(PYTHON_MODULES[match[0]], name)
        elif base.startswith('requirements') and base.endswith('.txt'):
            for match in re.finditer(r'(?im)^[ \t]*(fastapi|flask|django|pywebview)\b', source):
                record(PYTHON_MODULES.get(match[1].lower(), 'pywebview'), name)
        elif base.endswith('.py') and re.search(r'\b(?:fastapi|flask|django|webview)\b', source):
            try:
                imports = ast.walk(ast.parse(source))
            except SyntaxError:
                continue
            for node in imports:
                if isinstance(node, ast.ImportFrom):
                    packages = [node.module or ''] if node.level == 0 else []
                elif isinstance(node, ast.Import):
                    packages = [alias.name for alias in node.names]
                else:
                    continue
                for package in packages:
                    root_package = package.split('.')[0]
                    if root_package in PYTHON_MODULES:
                        record(PYTHON_MODULES[root_package], name)
        elif base in {'pom.xml', 'build.gradle', 'build.gradle.kts'}:
            if re.search(r'\borg\.springframework\.boot\b|<artifactId>spring-boot', source):
                record('spring', name)
            if re.search(r'\borg\.openjfx\b|<artifactId>javafx-', source):
                record('javafx', name)
            if re.search(r'\bio\.ktor\b', source):
                record('ktor', name)
        elif base.endswith('.java') and re.search(r'\bimport\s+org\.springframework\.|@(?:RestController|Scheduled)\b', source):
            record('spring', name)
        elif base.endswith(('.js', '.ts', '.jsx', '.tsx')):
            for match in re.finditer(r'''(?m)^\s*import\s+[^;\r\n]*?\bfrom\s*["']([^"']+)["']''', source):
                package = match[1]
                for candidate in (package, '/'.join(package.split('/')[:2 if package.startswith('@') else 1])):
                    if candidate in JS_PACKAGES:
                        record(JS_PACKAGES[candidate], name)
                        break
        elif base == 'gemfile' and re.search(r'''(?m)^[ \t]*gem\s+["']rails["']''', source):
            record('rails', name)
        elif base.endswith('.csproj') and re.search(r'Microsoft\.NET\.Sdk\.Web', source):
            record('aspnet', name)
    return evidence, notes


def framework_report(evidence, notes, flows, failures):
    items = defaultdict(set)
    shared_react = set()
    route_notes = []
    for flow in flows:
        key = flow.get('framework')
        if key in FRAMEWORKS and key not in {'fastapi', 'spring'}:
            items[key].add((flow['file'], flow.get('fn'), flow.get('route'), flow.get('endpoint')))
            evidence[key].add(flow['file'])
            if flow.get('tanstackStart'):
                items['tanstack-start'].add((flow['file'], flow.get('route')))
            if flow.get('reactComponent') and 'react' in evidence:
                shared_react.add(flow['file'])
                items['react'].add((flow['file'], flow.get('route')))
            if flow.get('routeNote'):
                route_notes.append({'file': flow['file'], 'message': flow['routeNote']})
        backends = [flow.get('backend'), *(row.get('http', {}).get('backend')
                    for group in flow.get('sourceGroups', []) for row in group['rows'])]
        for backend in backends:
            if not backend:
                continue
            key = 'spring' if backend.get('framework') == 'Spring' else 'fastapi'
            handler = backend['handler']
            items[key].add((handler['file'], handler['line']))
            evidence[key].add(handler['file'])
    rows = []
    for key, files in sorted(evidence.items()):
        label, hint = FRAMEWORKS[key]
        failure = failures.get(key)
        count = len(items[key])
        status = ('partial' if count else 'blocked') if failure else 'ready' if count else 'empty' if hint else 'unsupported'
        message = failure or (hint if not count and hint else
                              'Chưa có bộ đọc sơ đồ cho framework này. Có thể xem bản đồ tệp và chỉ mục hàm.' if not hint else '')
        ranked = sorted(files)
        if key == 'react' and shared_react and not failure:
            ranked = sorted(shared_react) + sorted(files - shared_react)
            message = 'Các thành phần đã nối nằm trong sơ đồ tuyến TanStack Router.'
        rows.append({'id': key, 'label': label, 'status': status, 'count': count,
                     'files': ranked[:12],
                     'evidenceCount': len(files), 'message': message})
    return {'frameworks': rows, 'notes': [*notes, *route_notes][:20]}
