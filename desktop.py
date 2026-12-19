"""CodeBranch for Windows. The UI talks directly to the local indexer."""
import ctypes
import base64
import json
import os
import re
import sqlite3
import sys
import threading
import tempfile
import traceback
import time
import secrets
import review_actions
from run_history import digest
from pathlib import Path

import server
from business_backend import attach_backend_calls
from business_routes import attach_dashboard_architecture, attach_fastapi_routes
from business_bridge import attach_webview_flows
from business_javafx import javafx_flows
from business_ui5 import attach_ui5_chains, ui5_flows
from framework_scan import analysis_file, detect_frameworks, framework_report
from business_contracts import spring_neighbors
from codex_chat import send_selection, available_models, watch_chat, project_threads, prompt_changes, thread_workspace, start_conversation, chat_image
from codex_chat import command_details
import antigravity_chat
import claude_chat
from codex_turn import file_approval


def read_chat_checkpoint(path):
    try:
        value = json.loads(path.read_text(encoding='utf-8'))
        return value if isinstance(value, dict) else {}
    except (OSError, ValueError):
        return {}


def write_chat_checkpoint(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(dir=path.parent, mode='w', encoding='utf-8', delete=False) as handle:
            temporary = Path(handle.name)
            json.dump(value, handle, ensure_ascii=False)
        temporary.replace(path)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def restored_chat():
    directory = storage / 'chat-state'
    current = read_chat_checkpoint(directory / 'last.json')
    workspaces = {}
    for path in directory.glob('workspace-*.json'):
        checkpoint = read_chat_checkpoint(path)
        if isinstance(checkpoint.get('workspace'), dict):
            workspaces[path.stem.removeprefix('workspace-')] = checkpoint['workspace']
    display = current.get('display')
    return {**(display if isinstance(display, dict) else {}), 'workspaces': workspaces} if workspaces else {}


def guard_webview_replies(window):
    """Drop a bridge reply if navigation already discarded its callback."""
    evaluate = window.evaluate_js
    callback_call = re.compile(
        r'^(window\.pywebview\._returnValuesCallbacks\["\w+"\]\["[0-9]+"\])\('
    )

    def guarded_evaluate(script, callback=None):
        # pywebview can evaluate an old reply in the newly loaded document.
        # Keep lookup and delivery in the same JavaScript evaluation.
        match = callback_call.match(script)
        if match:
            guarded_callback = match[1].replace('._returnValuesCallbacks', '?._returnValuesCallbacks')
            guarded_callback = guarded_callback.replace('["', '?.["')
            script = guarded_callback + '?.(' + script[match.end():]
        return evaluate(script, callback)

    window.evaluate_js = guarded_evaluate


_FONT_FACE = re.compile(r'@font-face\s*\{[^}]*\}')


def page(chat_state=None):
    html = (server.HOME / 'index.html').read_text(encoding='utf-8')
    if testing:
        html = html.replace('<body>',"""<body><script>
        window.testErrors=[];
        window.onerror=message=>testErrors.push(String(message));
        console.error=(...messages)=>testErrors.push(messages.join(' ').slice(0,180));
        </script>""")
    css = (server.HOME / 'flow.css').read_text(encoding='utf-8')
    # WebView2 limits NavigateToString. Load embedded font data over the local bridge.
    css = _FONT_FACE.sub('', css)
    bundle = (server.HOME / 'flow.js').read_text(encoding='utf-8')
    html = html.replace('<link rel="stylesheet" href="/flow.css">','<style>'+css+'</style>')
    html = html.replace('<script src="/flow.js"></script>','<script>'+bundle+'</script>')
    js = (server.HOME / 'app.js').read_text(encoding='utf-8')
    if '--run' in sys.argv:
        run=sys.argv[sys.argv.index('--run')+1]
        if len(run)==24 and all(c in 'abcdef0123456789' for c in run):
            js='window.initialRun='+json.dumps(run)+';'+js
    if isinstance(chat_state, dict):
        payload=json.dumps(chat_state,ensure_ascii=True).replace('<','\\u003c')
        js='window.restoredChatState='+payload+';'+js
    # Keep explicit display preferences when reopening a workspace.
    known = isinstance(chat_state,dict) and chat_state.get('layout') == 2
    if '--chat' in sys.argv or (known and chat_state.get('open',False)) or (not known and not testing):
        js='window.initialChat=true;'+js
    if testing:
        js='window.technicalDefault=true;'+js
    if known and chat_state.get('sidebar',False):
        js='window.initialSidebar=true;'+js
    if (chat_state.get('toolbar',True) if isinstance(chat_state,dict) else not testing):
        js='window.initialToolbar=true;'+js
    return html.replace('<script src="/app.js"></script>',
                        '<script>window.codeBranchDesktop=true;\n' + js + '\n</script>')


class DesktopAPI:
    def font_styles(self):
        return ''.join(_FONT_FACE.findall((server.HOME / 'flow.css').read_text(encoding='utf-8')))

    def __init__(self, chat_storage=None):
        self._chat_storage = chat_storage or Path(os.environ.get('LOCALAPPDATA') or Path.home() / '.local/share') / 'CodeBranch'
        self._chat_lock = threading.Lock()
        self._layout_lock = threading.Lock()
        self._chat_versions = {}
        self._review_lock = threading.Lock()
        self._web_lock = threading.Lock()
        self._web_sessions = {}
        self._web_login = None
        self._undo = None

    def save_chat_checkpoint(self, checkpoint):
        state = server.snapshot or {}
        project = state.get('project', {})
        if not isinstance(checkpoint, dict) or checkpoint.get('project') != project.get('key'):
            return False
        key, root = project.get('key'), project.get('root')
        version, workspace = checkpoint.get('version'), checkpoint.get('workspace')
        if (not root or not isinstance(key, str) or server.project_id(Path(root)) != key
                or type(version) not in (int, float) or not isinstance(workspace, dict)):
            return False
        display = checkpoint.get('display', {})
        directory = self._chat_storage / 'chat-state'
        with self._chat_lock:
            if version <= self._chat_versions.get(key, 0):
                return True
            try:
                write_chat_checkpoint(directory / f'workspace-{key}.json', {'workspace': workspace})
                write_chat_checkpoint(directory / 'last.json', {'root': root, 'display': display})
                self._chat_versions[key] = version
                return True
            except OSError:
                return False

    def chat_paste_image(self, data_url):
        limit = 10 * 1024 * 1024
        if not isinstance(data_url, str) or len(data_url) > 4 * ((limit + 2) // 3) + 30:
            return None
        header, _, encoded = data_url.partition(',')
        formats = {'data:image/png;base64': ('.png', b'\x89PNG\r\n\x1a\n'),
                   'data:image/jpeg;base64': ('.jpg', b'\xff\xd8\xff'),
                   'data:image/webp;base64': ('.webp', b'RIFF')}
        if header not in formats:
            return None
        suffix, magic = formats[header]
        try:
            raw = base64.b64decode(encoded, validate=True)
            if len(raw) > limit or not raw.startswith(magic) or suffix == '.webp' and raw[8:12] != b'WEBP':
                return None
            directory = self._chat_storage / 'chat-attachments'
            directory.mkdir(parents=True, exist_ok=True)
            with tempfile.NamedTemporaryFile(dir=directory, prefix='Anh-dan-',
                                             suffix=suffix, delete=False) as image:
                image.write(raw)
                return image.name
        except (ValueError, OSError):
            return None

    def business_flows(self, project, previous=None):
        import json, subprocess
        state = server.snapshot
        if not state or state['project']['key'] != project:
            return {'error': 'Dự án đã thay đổi. Hãy mở lại sơ đồ.'}
        try:
            import hashlib
            base = Path(state['project']['root']).resolve()
            def git(*args):
                return subprocess.run(['git', *args], cwd=base, capture_output=True,
                    creationflags=subprocess.CREATE_NO_WINDOW, timeout=6, check=True).stdout
            has_git = (base/'.git').exists() or any((p/'.git').exists() for p in base.parents)
            git_note = None
            if has_git:
                try:
                    catalogue = [os.fsdecode(entry) for entry in git(
                        'ls-files','-z','--cached','--others','--exclude-standard').split(b'\0') if entry]
                    added = [os.fsdecode(entry) for entry in git(
                        'ls-files','-z','--others','--exclude-standard').split(b'\0') if entry]
                except (OSError, subprocess.SubprocessError):
                    has_git = False
                    git_note = {'message': 'Không đọc được Git; đang quét tệp trên đĩa. Chưa so được với lịch sử Git.'}
            if not has_git:
                catalogue = [name for name, _ in server.overview(base, use_git=False)['files']]
                added = []
            names = sorted(set(name for name in catalogue if analysis_file(name)))
            added = [name for name in added if analysis_file(name)]
            stamp = hashlib.sha256(b'flows-v18\0'+b'\0'.join(os.fsencode(name) for name in names))
            if has_git:
                try:
                    stamp.update(git('rev-parse','HEAD'))
                except subprocess.CalledProcessError:
                    pass
            for name in names:
                path = base/name
                try:
                    if not path.resolve().is_relative_to(base):
                        continue
                    stat = path.stat()
                    stamp.update(f'{stat.st_mtime_ns}:{stat.st_ctime_ns}:{stat.st_size};'.encode())
                except OSError:
                    stamp.update(b'missing;')
            neighbors = []
            if any(Path(name).name.startswith('orval.config.') for name in catalogue):
                neighbors = spring_neighbors(base)
                for peer in neighbors:
                    stamp.update(json.dumps([peer['root'], peer['contracts']], sort_keys=True).encode('ascii'))
                    root = Path(peer['root'])
                    for name in sorted(set(peer['java'] + peer['sql'] + peer['configs'])):
                        stamp.update(os.fsencode(name) + b'\0')
                        try:
                            path = (root/name).resolve()
                            if not path.is_relative_to(root):
                                continue
                            stat = path.stat()
                            stamp.update(f'{stat.st_mtime_ns}:{stat.st_ctime_ns}:{stat.st_size};'.encode())
                        except OSError:
                            stamp.update(b'missing;')
            def remember_linked_sources(report):
                allowed = {}
                cited = set()
                for flow in report['flows']:
                    for group in flow.get('sourceGroups', []):
                        for row in group['rows']:
                            http = row.get('http', {})
                            if http.get('contract') and http.get('backend'):
                                cited.update(http['backend']['files'])
                                cited.add(http['contract']['file'])
                for peer in neighbors:
                    prefix = '@repo/'+peer['name']+'/'
                    for file in peer['java'] + peer['sql'] + [entry['file'] for entry in peer['contracts']]:
                        if prefix+file in cited:
                            allowed[prefix+file] = (peer['root'], file)
                self._linked_business_sources = (project, allowed)
            import shutil
            # Installing the optional runtime should invalidate a previous scan.
            node = shutil.which('node')
            stamp.update(os.fsencode(node or 'no-node'))
            stamp.update(os.fsencode(os.environ.get('JAVA_HOME', '')))
            fxml = any(name.lower().endswith('.fxml') for name in names)
            jdk = None
            if fxml:
                from java_links import java_command
                jdk = java_command()
                stamp.update(os.fsencode(str(jdk or 'no-jdk')))
            version = stamp.hexdigest()
            if previous == version:
                return {'unchanged': True}
            cache = None
            if not git_note and server.fast_start and project == server.project_id(base):
                cache = self._chat_storage / 'maps' / (project+'.json')
                saved = read_chat_checkpoint(cache)
                if saved.get('version') == version and isinstance(saved.get('flows'), list) and isinstance(saved.get('diagnostics'), dict):
                    remember_linked_sources(saved)
                    return {**saved, 'newFiles': added}
            evidence, notes = detect_frameworks(base, names)
            if git_note:
                notes.append(git_note)
            failures = {}
            flows = ui5_flows(base, names) if 'ui5' in evidence else []
            for flow in flows:
                flow['framework'] = 'ui5'
            scripts = [name for name in names if Path(name).suffix.lower() in {'.tsx','.jsx','.ts','.js'}
                       and not name.endswith(('.min.js','.d.ts'))]
            java_sources = [name for name in names if name.endswith('.java') and '/src/test/' not in '/'+name] if 'spring' in evidence else []
            if scripts or java_sources:
                packages = sorted({Path(name).parent.as_posix() for name in names if Path(name).name == 'package.json'},
                                  key=len, reverse=True)
                start_packages = sorted({Path(name).parent.as_posix() for name in evidence.get('tanstack-start', ())
                                         if Path(name).name in {'package.json', 'vite.config.ts', 'vite.config.js'}})
                inputs = dict(files=None if has_git else scripts, ui5=[flow['ui5'] for flow in flows],
                              packages=packages, startPackages=start_packages, neighbors=neighbors,
                              java=java_sources, sql=[name for name in names if name.endswith('.sql') and '/migration/' in '/'+name])
                error = None
                if node:
                    try:
                        result = subprocess.run([node, str(server.HOME / 'business.cjs'), '--project-input'],
                            input=json.dumps(inputs).encode('ascii'), cwd=base, capture_output=True, timeout=45,
                            creationflags=subprocess.CREATE_NO_WINDOW, check=True)
                        report = json.loads(result.stdout)
                        attach_ui5_chains(base, flows, report['ui5']['groups'])
                        for flow in report['flows']:
                            flow.setdefault('framework', 'pywebview' if flow.get('bridge') else 'react')
                        flows.extend(report['flows'])
                        flows.extend(report['spring'])
                    except subprocess.TimeoutExpired:
                        error = 'Bộ đọc Node.js vượt quá 45 giây. Thử mở module nhỏ hơn.'
                    except subprocess.CalledProcessError as exc:
                        error = ('Thiếu tài nguyên Tree-sitter hoặc gói Node của CodeBranch. Kiểm tra bản cài CodeBranch.'
                                 if b'MODULE_NOT_FOUND' in (exc.stderr or b'') or b'.wasm' in (exc.stderr or b'')
                                 else 'Bộ đọc Node.js dừng khi phân tích mã. Có thể dùng chỉ mục hàm trong lúc này.')
                    except (OSError, ValueError, KeyError, TypeError):
                        error = 'Không chạy được hoặc không đọc được kết quả từ bộ phân tích Node.js.'
                else:
                    error = 'Không tìm thấy Node.js trong PATH. Bộ đọc JS/TS và Spring Java cần Node.js.'
                if error:
                    failures.update((key,error) for key in ('next','tanstack','tanstack-start','react','ui5','spring','pywebview') if key in evidence)
                    if not failures:
                        notes.append({'message': error})
                    cache = None
            python_files = [name for name in names if name.endswith('.py')]
            if python_files:
                dashboard = next((flow for flow in flows
                    if flow.get('file') == 'frontend/src/features/student/dashboard/pages/StudentDashboardPage.tsx'
                    and flow.get('endpoint') == '/student/attendance/totals'), None)
                if 'fastapi' in evidence:
                    check_route = dict(verb='PUT', endpoint='/student/attendance/{session_id}/check-in', api=True)
                    source_routes = [row['http'] for flow in flows for group in flow.get('sourceGroups', [])
                                     for row in group['rows'] if 'http' in row]
                    # Java and Python may declare the same HTTP path; never replace a resolved Java handler.
                    candidates = [flow for flow in flows if not flow.get('backend')]
                    source_routes = [row for row in source_routes if not row.get('backend')]
                    standalone = attach_fastapi_routes(base, python_files,
                        [*candidates, *source_routes, *([check_route] if dashboard else [])], include_standalone=True)
                    attach_backend_calls(base, python_files, [*candidates, *standalone], source_routes)
                    if dashboard:
                        attach_dashboard_architecture(base, names, dashboard, check_route)
                    flows.extend(standalone)
                flows = attach_webview_flows(base, python_files, flows)
            else:
                flows = [flow for flow in flows if not flow.get('bridge')]
            if fxml:
                try:
                    java = javafx_flows(base,names)
                    for flow in java:
                        flow['framework'] = 'javafx'
                    if not jdk:
                        failures['javafx'] = 'Không tìm thấy JDK 17+; chỉ đọc được phần FXML và lời gọi cơ bản.'
                    elif any(not flow.get('javaCompiler') for flow in java):
                        failures['javafx'] = 'Bộ phân tích Java chưa xác nhận được đích lời gọi. Đang hiển thị phần FXML đã đọc.'
                        cache = None
                    flows.extend(java)
                except (OSError, ValueError, subprocess.SubprocessError):
                    failures['javafx'] = 'Không đọc được FXML hoặc không chạy được bộ phân tích Java.'
                    cache = None
            diagnostics = framework_report(evidence, notes, flows, failures)
            report = {'flows': flows, 'version': version if not any(failures.values()) and not git_note else None,
                      'diagnostics': diagnostics, 'newFiles': added}
            remember_linked_sources(report)
            if cache is not None and report['version']:
                try:
                    write_chat_checkpoint(cache, report)
                except OSError:
                    pass
            return report
        except (OSError, ValueError, subprocess.SubprocessError):
            return {'error': 'Không đọc được danh mục mã nguồn. Kiểm tra thư mục còn tồn tại và tài khoản Windows có quyền đọc.'}

    def chat_width(self, width=None):
        path = storage / 'chat-width.txt'
        try:
            if width is None:
                width = int(path.read_text(encoding='ascii'))
            elif type(width) is int and (width == 0 or 280 <= width <= 800):
                path.write_text(str(width), encoding='ascii')
            return width if type(width) is int and 280 <= width <= 800 else 0
        except (ValueError, OSError):
            return 0

    def sidebar_width(self, width=None):
        path = storage / 'sidebar-width.txt'
        try:
            if width is None:
                width = int(path.read_text(encoding='ascii'))
            elif type(width) is int and 260 <= width <= 800:
                path.write_text(str(width), encoding='ascii')
            return width if type(width) is int and 260 <= width <= 800 else 320
        except (ValueError, OSError):
            return 320

    def diagram_layout(self, project, name=None, positions=None):
        """Read the dragged boxes of a project, or replace those of one diagram."""
        if not isinstance(project, str) or not project.isalnum() or len(project) > 64:
            return {}
        path = self._chat_storage / 'diagram-layout' / f'{project}.json'
        with self._layout_lock:
            layouts = read_chat_checkpoint(path)
            if name is None:
                return layouts
            if not isinstance(name, str) or len(name) > 2000 or not isinstance(positions, dict) or len(positions) > 2000:
                return False
            number = lambda value: type(value) in (int, float) and abs(value) < 1e6
            if not all(isinstance(point, dict) and number(point.get('x')) and number(point.get('y'))
                       for point in positions.values()):
                return False
            layouts.pop(name, None)
            if positions:
                layouts[name] = {key: {'x': point['x'], 'y': point['y']} for key, point in positions.items()}
            try:
                write_chat_checkpoint(path, layouts)
                return True
            except OSError:
                return False

    def revisions(self, project, version, position):
        state = server.snapshot
        if (not state or state['project']['key'] != project or version != state['index']['version']
                or type(position) is not int or not 0 <= position < len(state['index']['rows']) or not state.get('history')):
            return []
        file, name, _, _, owner = state['index']['rows'][position]
        return state['history'].revisions(file, owner, name)

    def source_lines(self, version, position):
        import ast
        state = server.snapshot
        if not state or version != state['index']['version'] or type(position) is not int:
            return None
        if not 0 <= position < len(state['functions']):
            return None
        fn = state['functions'][position]
        import hashlib
        project = state['project']
        base = (Path(project['root']) / project['prefix']).resolve()
        path = (base / state['index']['rows'][position][0]).resolve()
        if not path.is_relative_to(base):
            return None
        try:
            raw = path.read_bytes()
            if hashlib.sha256(raw).hexdigest() != state['index']['versions'].get(state['index']['rows'][position][0]):
                return None
            source = raw.decode('utf-8-sig')
            if isinstance(fn, dict):
                return source.splitlines()[fn['start']-1:fn['end']]
            match = next((n for n in ast.walk(ast.parse(source)) if type(n) is type(fn)
                          and n.name == fn.name and n.lineno == fn.lineno), None)
            if match:
                return source.splitlines()[match.lineno-1:match.end_lineno]
        except (OSError, SyntaxError, UnicodeError):
            return None

    def source_document(self, project, file):
        workspace = server.snapshot.get('project', {})
        if workspace.get('key') != project or not isinstance(file, str):
            return None
        if Path(file).suffix.lower() not in {'.md', '.mdx', '.rst', '.css', '.ts', '.tsx', '.js', '.jsx', '.py', '.java', '.html', '.json', '.sql', '.fxml', '.vue', '.svelte'}:
            return None
        if not any(name == file for name, _ in workspace.get('files', ())):
            return None
        base = Path(workspace['root']).resolve()
        try:
            path = (base / file).resolve()
            if not path.is_relative_to(base) or not path.is_file():
                return None
            with path.open('rb') as stream:
                raw = stream.read(65537)
            return {'text': raw[:65536].decode('utf-8-sig', errors='replace'), 'truncated': len(raw) > 65536}
        except (OSError, ValueError):
            return None

    def source_commit_diff(self, project, file, revision):
        import subprocess
        workspace = server.snapshot.get('project', {})
        if workspace.get('key') != project or not isinstance(file, str):
            return None
        if not isinstance(revision, str) or not re.fullmatch(r'[0-9a-f]{7,64}', revision):
            return None
        if not any(name == file for name, _ in workspace.get('files', ())):
            return None
        base = Path(workspace['root']).resolve()
        try:
            if not (base / file).resolve().is_relative_to(base):
                return None
            raw = subprocess.check_output(
                ['git', '--literal-pathspecs', 'diff', '--no-ext-diff', '--no-textconv', '--no-color',
                 revision + '^', revision, '--', file],
                cwd=base, stderr=subprocess.DEVNULL, timeout=6,
                creationflags=subprocess.CREATE_NO_WINDOW)
            return {'diff': raw[:65536].decode('utf-8', errors='replace'), 'truncated': len(raw) > 65536}
        except (OSError, ValueError, subprocess.SubprocessError):
            return None

    def source_code_file(self, project, file):
        workspace = server.snapshot.get('project', {})
        if workspace.get('key') != project or not isinstance(file, str):
            return None
        extensions = {'.ts', '.tsx', '.js', '.jsx', '.py', '.java', '.kt', '.fxml', '.css',
                      '.html', '.go', '.rs', '.c', '.h', '.cpp', '.cs', '.php', '.rb'}
        if file.startswith('@repo/'):
            source_project, sources = getattr(self, '_linked_business_sources', (None, {}))
            if source_project != project or file not in sources:
                return None
            root, file = sources[file]
            base = Path(root)
            if base.resolve() != base:
                return None
        else:
            if Path(file).suffix.lower() not in extensions or not any(name == file for name, _ in workspace.get('files', ())):
                return None
            base = Path(workspace['root']).resolve()
        limit = 512 * 1024
        try:
            path = (base / file).resolve()
            if not path.is_relative_to(base) or not path.is_file():
                return None
            with path.open('rb') as stream:
                raw = stream.read(limit + 1)
            return {'text': raw[:limit].decode('utf-8-sig', errors='replace'), 'truncated': len(raw) > limit}
        except (OSError, ValueError):
            return None

    def indexed_code(self, version, position):
        import ast
        state = server.snapshot
        if not state or version != state['index']['version'] or not isinstance(position, int):
            return None
        if not 0 <= position < len(state['functions']):
            return None
        fn = state['functions'][position]
        if not isinstance(fn, (ast.FunctionDef, ast.AsyncFunctionDef)):
            return None
        return ast.unparse(fn)

    def read(self, path):
        status, data = server.read_api(path)
        if path == '/api/project' and status == 200:
            server.hidden_projects = self._hidden_projects()
            data = dict(data, hiddenProjects=sorted(server.hidden_projects))
        return status, data

    def _hidden_projects(self):
        prefs = read_chat_checkpoint(self._chat_storage / 'project-list.json')
        return frozenset(key for key in prefs if prefs[key] is True)

    def set_project_hidden(self, current, key, hidden):
        with self._layout_lock:
            project = server.snapshot.get('project', {})
            if (project.get('key') != current or not isinstance(key, str)
                    or key not in project.get('options', {}) or type(hidden) is not bool
                    or (hidden and key == current)):
                return {'error': 'Hãy kiểm tra lại dự án đang mở.'}
            return self._save_project_visibility(key, hidden)

    def _save_project_visibility(self, key, hidden):
        keys = set(self._hidden_projects())
        if hidden:
            keys.add(key)
        else:
            keys.discard(key)
        try:
            write_chat_checkpoint(self._chat_storage / 'project-list.json', dict.fromkeys(keys, True))
        except OSError:
            return {'error': 'Không lưu được danh sách dự án.'}
        server.hidden_projects = frozenset(keys)
        return {'hiddenProjects': sorted(keys)}

    def choose_project_folder(self):
        import webview
        from run_history import remember_root
        paths = window.create_file_dialog(webview.FileDialog.FOLDER, allow_multiple=False)
        if not paths:
            return {}
        try:
            key = remember_root(paths[0])
            with self._layout_lock:
                if key in self._hidden_projects():
                    result = self._save_project_visibility(key, False)
                    if 'error' in result:
                        return result
            return {'key': key}
        except (OSError, ValueError, RuntimeError):
            return {'error': 'Không mở được thư mục đã chọn.'}

    def select_project(self, key):
        if key != 'auto' and key not in server.projects:
            if not any(server.project_id(root)==key for root in server.saved_roots()):
                return False
        server.requested = None if key == 'auto' else key
        return True

    def reload_window(self, chat_state=None):
        saved = restored_chat()
        if isinstance(chat_state, dict):
            saved = {**saved, **chat_state, 'workspaces': {
                **saved.get('workspaces', {}), **chat_state.get('workspaces', {})}}
        window.load_html(page(saved))

    def chat_run_history(self, project, source, session=None):
        from turn_results import history
        workspace = server.snapshot.get('project', {})
        if not workspace.get('root') or workspace.get('key') != project:
            return {'error':'Dự án đã thay đổi.'}
        return history(workspace['root'],source,session)

    def chat_options(self, project=None):
        workspace = server.snapshot.get('project', {})
        if not workspace.get('root') or project is not None and workspace.get('key') != project:
            return {}
        return project_threads(workspace['root'])

    def chat_resolve_thread(self, reference, add_project=True):
        value = reference.strip() if isinstance(reference, str) else ''
        match = re.fullmatch(r'(?:codex://threads/)?([0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12})/?', value)
        if not match:
            return {'error': 'Dán mã phiên hoặc liên kết codex://threads/…'}
        thread = match.group(1).lower()
        root = thread_workspace(thread)
        if not root:
            return {'error': 'Không tìm thấy phiên Codex này trên máy.'}
        key = server.project_id(root)
        workspace = server.snapshot.get('project', {})
        if key != workspace.get('key') and key not in server.projects:
            if not add_project:
                return {'error': 'Dự án của phiên này chưa có trong danh sách dự án CodeBranch.'}
            from run_history import remember_root
            try:
                key = remember_root(root)
            except (OSError, ValueError, RuntimeError):
                return {'error': 'Không thêm được thư mục của phiên Codex.'}
        return {'project': key, 'thread': thread}

    def chat_launch_thread(self):
        thread = os.environ.get('CODEX_THREAD_ID', '')
        target = self.chat_resolve_thread(thread, add_project=False)
        return target if 'thread' in target else None

    def chat_response_preview(self, project, thread):
        from codex_turn import response_preview
        workspace = server.snapshot.get('project', {})
        if workspace.get('key') != project or not workspace.get('root') or not isinstance(thread, str):
            return None
        return response_preview(workspace['root'], thread)

    def chat_interrupt(self, project, thread):
        from codex_turn import interrupt_turn
        workspace = server.snapshot.get('project', {})
        if workspace.get('key') != project or not workspace.get('root') or not isinstance(thread, str):
            return False
        return interrupt_turn(workspace['root'], thread)

    def chat_history(self, expected=None, cursor=None, project=None):
        snapshot = server.snapshot
        workspace = snapshot.get('project', {})
        if not workspace.get('root') or project is not None and workspace.get('key') != project:
            return {'error': 'Dự án đã thay đổi. Hãy chọn lại cuộc trò chuyện.'}
        thread = snapshot.get('chatThread')
        if expected and expected in project_threads(workspace['root'], expected):
            thread = expected
        if not thread:
            return {'noSession': True, 'error': 'Chưa nhận diện được phiên Codex của dự án này.'}
        if expected and expected != thread:
            return {'error': 'Dự án đã chuyển sang phiên Codex khác. Mở lại bảng Chat để xem phiên mới.'}
        position = cursor[1] if isinstance(cursor, list) and len(cursor) == 2 and cursor[0] == thread else None
        result = watch_chat(snapshot['project']['root'], thread, position)
        if 'cursor' in result:
            result['cursor'] = [thread, result['cursor']]
        return result

    def history_evidence(self, project, run, task, source):
        """Resolve a stored run only through a full project/session/turn match."""
        workspace=server.snapshot.get('project',{})
        if not task or workspace.get('key')!=project or not workspace.get('root'):
            return None
        root=Path(workspace['root']).resolve()
        if server.project_id(root)!=project:
            return None
        if source=='codex':
            threads=project_threads(root)
        elif source in ('claude','antigravity'):
            from turn_results import sessions
            threads=sessions(root,source)
        else:
            return None
        matches=[thread for thread in threads if digest(project,thread,task)==run]
        if len(matches)!=1:
            return None
        data=self.chat_prompt_changes(project,matches[0],task,source)
        if data.get('linked') and server.snapshot.get('project',{}).get('key')==project:
            return dict(run=run,files=data.get('files',[]),runs=data.get('runs',[]),turn=task,request=data.get('request',''),
                        editedAfterTest=data.get('editedAfterTest',False),status=data.get('status'),
                        attempts=data.get('attempts',[]),
                        scope=[project,matches[0],task,source,data.get('revision')])

    def chat_prompt_changes(self, project, thread, turn, source='codex'):
        data=self._prompt_data(project,thread,turn,source)
        if data and data.get('linked'):
            from review_decisions import diagrams
            # Prompt display text is not a new revision of the recorded edits.
            data=dict(data,revision=digest({k:v for k,v in data.items() if k!='request'}))
            data['files']=[dict(f,edits=[dict(e,diagrams=diagrams(e)) for e in f['edits']])
                           if f['path'].endswith('.py') else f for f in data.get('files',[])]
        return data

    def _review_root(self,scope):
        workspace=server.snapshot.get('project',{})
        if (not isinstance(scope,list) or len(scope)!=5 or
                not all(isinstance(v,str) and 0<len(v)<=128 for v in scope) or
                workspace.get('key')!=scope[0] or not workspace.get('root') or
                scope[3] not in ('claude','antigravity','codex')):
            raise review_actions.Unsafe('Đã đổi dự án hoặc thiếu định danh lượt.')
        root=Path(workspace['root']).resolve()
        if server.project_id(root)!=scope[0]:
            raise review_actions.Unsafe('Dự án không khớp.')
        return root

    def _trial_session(self, root):
        session = self._web_sessions.get(root)
        if session and not session.valid(root):
            self._web_sessions.pop(root, None)
            return None
        return session

    def web_session(self, scope, action='status', options=None):
        import auto_trial, web_login, business_trial
        options = options or {}
        if action == 'finish':
            pending = self._web_login
            return bool(pending and pending.finish(scope, options.get('attempt'), options.get('accept')))
        if not self._web_lock.acquire(False):
            return {'error':'Đang sử dụng trình duyệt thử.'}
        try:
            root = self._review_root(scope)
            if action == 'forget':
                self._web_sessions.pop(root, None)
            elif action == 'login':
                def current():
                    return self._review_root(scope)==root
                if (self.chat_prompt_changes(*scope[:4]) or {}).get('revision') != scope[4] or not current():
                    return {'error':'Lượt sửa đã thay đổi. Mở lại Kết quả.'}
                self._web_login = web_login.Login(scope, options['attempt'])
                session = self._web_login.open(root, options['url'], options.get('api',''), current)
                if (self.chat_prompt_changes(*scope[:4]) or {}).get('revision') != scope[4] or not current():
                    return {'error':'Lượt sửa đã thay đổi. Không lưu phiên.'}
                if options.get('business'):
                    profile = business_trial.preview(self._chat_storage,scope[0])
                    if not profile or profile['stamp'] != options['business']:
                        return {'error':'Kịch bản đã đổi. Mở lại phiên thử.'}
                    session.business = (tuple(scope),profile['stamp'])
                self._web_sessions[root] = session
            session = self._trial_session(root)
            return dict(session=session.public() if session else None, servers=sorted(auto_trial.local_servers(root)),
                        business=business_trial.preview(self._chat_storage,scope[0]))
        except (ValueError,review_actions.Unsafe) as exc:
            return {'error':str(exc)}
        except Exception:
            return {'error':'Chưa lưu được phiên. Kiểm tra Edge, địa chỉ web và API thử.'}
        finally:
            self._web_login = None
            self._web_lock.release()

    def web_trial(self, scope, options):
        import web_trial
        if not self._web_lock.acquire(False):
            return {'error': 'Đang thử website. Hãy đợi lượt trước chạy xong.'}
        try:
            root = self._review_root(scope)
            def current():
                return (self._review_root(scope) == root and
                        (self.chat_prompt_changes(*scope[:4]) or {}).get('revision') == scope[4])
            data = self.chat_prompt_changes(*scope[:4]) or {}
            if data.get('revision') != scope[4] or self._review_root(scope) != root:
                return {'error': 'Lượt sửa đã thay đổi. Mở lại Kết quả.'}
            session = self._trial_session(root)
            if options.get('automatic'):
                import auto_trial, web_version, web_pair
                try:
                    origin = session.origin if session else auto_trial.local_origin(root)
                except ValueError as error:
                    if not current():
                        return {'error':'Lượt sửa đã thay đổi. Mở lại Kết quả.'}
                    return {'error':str(error),'startup':auto_trial.startup_hint(root) if 'Chưa tìm thấy web' in str(error) else None}
                version = web_version.Version(root, origin, data)
                cases = auto_trial.infer(root, data, server.overview(root)['files'], options.get('screens', []))
                if not current():
                    return {'error': 'Lượt sửa đã thay đổi. Mở lại Kết quả.'}
                if options.get('business'):
                    import business_trial
                    plan = business_trial.consume(self._chat_storage,scope,session,options['business'],cases)
                    result = business_trial.run(root,session,plan,lambda:self._review_root(scope)==root)
                else:
                    samples = web_pair.Samples()
                    result = web_trial.run_cases(origin, cases, session=session, version=version, samples=samples)
                    result.update(origin=origin, cases=cases, version=version.finish())
                    web_pair.compare(result,version,data,samples,session,current)
            else:
                origin, _ = web_trial.plan(options)
                if session and origin!=session.origin:
                    session = None
                result = web_trial.run(options, session)
            if session and not session.valid(root):
                return {'error':'Phiên thử đã hết hạn hoặc máy chủ đã đổi. Đăng nhập lại.'}
            result['session'] = session.public() if session else None
            return result if current() else {'error': 'Lượt sửa đã thay đổi. Hãy thử lại.'}
        except (review_actions.Unsafe, ValueError) as exc:
            return {'error': str(exc)}
        except Exception:
            return {'error': 'Chưa chạy được trình duyệt. Kiểm tra Edge và Playwright.'}
        finally:
            self._web_lock.release()

    def review_marks(self,scope,marks=None,checks=None):
        try:
            self._review_root(scope)
            # Manual observations only apply to this exact list and code revision.
            key=digest(scope) if checks is None else digest('manual-checks-v1',scope,checks)
            path=self._chat_storage/'review-marks'/(key+'.json')
            with self._review_lock:
                if marks is None:
                    return read_chat_checkpoint(path) or {'marks':{}}
                if not isinstance(marks,dict) or len(marks)>4000 or not all(
                        k.isdigit() and len(k)<=5 and v in ('','yes','no','partial') for k,v in marks.items()):
                    return {'error':'Đánh giá không hợp lệ.'}
                write_chat_checkpoint(path,{'marks':marks})
                return {'marks':marks}
        except (ValueError,OSError):
            return {'error':'Không đọc hoặc lưu được đánh giá của lượt này.'}

    def review_window(self,project,choice=None):
        import review_windows
        if project!=server.snapshot.get('project',{}).get('key'):
            return {'error':'Dự án đã thay đổi.'}
        try:
            if choice is None:
                return {'choices':review_windows.choices()}
            return {'image':review_windows.capture(choice)}
        except Exception:
            return {'error':'Không chụp được cửa sổ. Mở lại cửa sổ hoặc chọn ảnh từ máy.'}

    def saved_comparisons(self,project,entry=None):
        """Read frozen, project-scoped comparisons without invoking an AI CLI."""
        workspace=server.snapshot.get('project',{})
        if not workspace.get('root') or workspace.get('key')!=project or server.project_id(Path(workspace['root']))!=project:
            return []
        folder=self._chat_storage/'comparisons'/project
        items=[]
        for path in folder.glob('*.json'):
            if entry is not None and path.stem!=entry:
                continue
            try:
                if path.is_symlink() or path.stat().st_size>12_000_000:
                    continue
                record=json.loads(path.read_text(encoding='utf8'))
                scope=record['scope']
                if (not isinstance(scope,list) or len(scope)!=5 or scope[0]!=project or
                        not all(isinstance(x,str) and x for x in scope) or
                        path.stem!=digest(scope) or scope[4]!=digest(record['result'])):
                    continue
                if server.snapshot.get('project',{}).get('key')!=project:
                    return []
                if entry is not None:
                    return record
                items.append(dict(id=path.stem,title=record['result']['actions'][0]['label'],
                                  source=scope[3],turn=scope[2][-8:],run=digest(project,scope[1],scope[2]),
                                  changedFiles=[path for path in record['result'].get('changed', [])
                                                if isinstance(path, str)]))
            except (OSError,ValueError,TypeError,KeyError,IndexError):
                continue
        return items

    def review_flow(self,scope):
        import review_flow, subprocess
        try:
            root=self._review_root(scope)
            data=self.chat_prompt_changes(*scope[:4])
            if data.get('revision')!=scope[4]:
                raise review_actions.Unsafe('Lượt đã thay đổi. Mở lại để đối chiếu.')
            result=review_flow.build(root,data,server.overview(root)['files'],server.HOME/'analyze.cjs')
            history=server.snapshot.get('history')
            if history and history.project==scope[0] and scope[3] in ('claude','codex'):
                task=data.get('runtimeTask') or scope[2]
                try:
                    recorded=history.recorded_functions(scope[1],task,scope[3])
                except sqlite3.Error:
                    recorded=set()
                for path in result['paths']:
                    for row in path['after']:
                        if (row['file'],row['name'],row.get('version')) in recorded:
                            row['recorded']=True
            if self._review_root(scope)!=root or self.chat_prompt_changes(*scope[:4]).get('revision')!=scope[4]:
                raise review_actions.Unsafe('Dự án hoặc lượt đã đổi.')
            return result
        except review_actions.Unsafe as e:
            return {'error':str(e)}
        except (OSError,ValueError,subprocess.SubprocessError):
            return {'error':'Không dựng được luồng từ mã đã lưu.'}

    def review_plan(self,scope,html=False):
        try:
            root=self._review_root(scope)
            data=self.chat_prompt_changes(*scope[:4])
            if data.get('revision')!=scope[4] or root!=self._review_root(scope):
                return {'error':'Dữ liệu lượt đã đổi. Hãy mở lại prompt.'}
            files,plan=review_actions.prepare(root,data,html)
            if html or not plan:
                return {'files':files}
            token=secrets.token_hex(16)
            with self._review_lock:
                self._undo=(token,scope,root,time.monotonic()+180,plan)
            return {'files':files,'token':token}
        except review_actions.Unsafe as e:
            return {'error':str(e)}
        except (OSError,ValueError,TypeError):
            return {'error':'Không thể dựng bản xem trước.'}

    def review_apply(self,scope,token,names):
        try:
            root=self._review_root(scope)
            with self._review_lock:
                pending=self._undo
                if not pending or pending[:3]!=(token,scope,root) or pending[3]<time.monotonic():
                    return {'error':'Bản xem trước hết hiệu lực. Xem lại trước khi ghi.'}
                self._undo=None
                if not isinstance(names,list) or not names or not all(isinstance(n,str) for n in names):
                    return {'error':'Chưa chọn tệp.'}
                plan={p:v for p,v in pending[4].items() if p.relative_to(root).as_posix() in names}
                if len(plan)!=len(names) or self.chat_prompt_changes(*scope[:4]).get('revision')!=scope[4]:
                    return {'error':'Lượt hoặc danh sách tệp đã đổi. Chưa ghi.'}
                return review_actions.apply(root,plan,self._chat_storage/'undo'/scope[0],
                                            lambda:self._review_root(scope)==root)
        except review_actions.Unsafe as e:
            return {'error':str(e)}
        except (OSError,ValueError,TypeError):
            return {'error':'Không thể sao lưu hoặc ghi tệp.'}

    def _prompt_data(self, project, thread, turn, source):
        state = server.snapshot
        workspace = state.get('project', {})
        if workspace.get('key') != project or not workspace.get('root'):
            return {'error': 'Dự án đã thay đổi. Hãy chọn lại prompt.'}
        if not all(isinstance(value, str) and 0 < len(value) <= 128 for value in (thread, turn)):
            return {'error': 'Chưa nhận diện được lượt của prompt này.'}
        if source in ('claude', 'antigravity'):
            from turn_review import lookup
            try:
                return lookup(workspace['root'], source, thread, turn) or {'linked': False}
            except (OSError, ValueError, AttributeError, KeyError, TypeError, sqlite3.Error):
                return {'error': 'Không đọc được bằng chứng của lượt này.'}
        if source != 'codex':
            return {'error': 'Nguồn AI không hợp lệ.'}
        if thread != state.get('chatThread') and thread not in project_threads(workspace['root'], thread):
            return {'error': 'Phiên Codex không thuộc dự án đang xem.'}
        return prompt_changes(workspace['root'], thread, turn, state.get('history'), workspace.get('prefix', ''))

    def chat_command_details(self, project, thread, turn, command):
        state = server.snapshot
        workspace = state.get('project', {})
        if workspace.get('key') != project or not workspace.get('root'):
            return {'error': 'Dự án đã thay đổi. Hãy chọn lại lệnh.'}
        if not all(isinstance(value, str) and 0 < len(value) <= 128
                   for value in (thread, turn, command)):
            return {'error': 'Chưa nhận diện được lệnh của lượt Codex này.'}
        if thread != state.get('chatThread') and thread not in project_threads(workspace['root'], thread):
            return {'error': 'Phiên Codex không thuộc dự án đang xem.'}
        return command_details(workspace['root'], thread, turn, command)

    def chat_models(self):
        return available_models(server.snapshot['project']['root'])

    def antigravity_state(self, project):
        workspace = server.snapshot.get('project', {})
        if workspace.get('key') != project or not workspace.get('root'):
            return {'error': 'Dự án đã thay đổi.'}
        root = workspace['root']
        return {**antigravity_chat.models(root), 'sessions': antigravity_chat.history(root)}

    def antigravity_ide(self, project, thread=None):
        workspace = server.snapshot.get('project', {})
        if workspace.get('key') != project or not workspace.get('root'):
            return {'error': 'Dự án đã thay đổi.'}
        return antigravity_chat.ide_history(workspace['root'], thread)

    def claude_stop(self, project):
        workspace = server.snapshot.get('project', {})
        if workspace.get('key') != project or not workspace.get('root'):
            return False
        return claude_chat.stop(workspace['root'])

    def claude_state(self, project, thread=None):
        workspace = server.snapshot.get('project', {})
        if workspace.get('key') != project or not workspace.get('root'):
            return {'error': 'Dự án đã thay đổi.'}
        if thread is not None and not isinstance(thread, str):
            return {'error': 'Phiên Claude Code không hợp lệ.'}
        root = workspace['root']
        return {**claude_chat.history(root, thread), 'approval': claude_chat.approval(root, thread)}

    def claude_approval(self, project, thread, decision, token):
        workspace = server.snapshot.get('project', {})
        if (workspace.get('key') != project or not workspace.get('root')
                or thread is not None and not isinstance(thread, str)):
            return False
        return claude_chat.approval(workspace['root'], thread, decision, token)

    def chat_message_image(self, project, thread, key):
        workspace = server.snapshot.get('project', {})
        if (workspace.get('key') != project or not workspace.get('root')
                or not isinstance(thread, str) or not isinstance(key, str)):
            return None
        return chat_image(workspace['root'], thread, key)

    def chat_files(self):
        paths = window.create_file_dialog(webview.FileDialog.OPEN, allow_multiple=True)
        return list(paths or [])

    def chat_send(self, target, message, model='', files=None):
        snapshot = server.snapshot
        workspace = snapshot.get('project', {})
        if not isinstance(target, dict) or target.get('provider') not in ('codex', 'antigravity', 'claude'):
            return {'error': 'Chưa có kết nối với nguồn AI này.'}
        if workspace.get('key') != target.get('project') or not workspace.get('root'):
            return {'error': 'Dự án đã thay đổi. Tin chưa gửi.'}
        if 'thread' not in target:
            return {'error': 'Chưa chọn cuộc trò chuyện. Tin chưa gửi.'}
        thread = target['thread']
        if target['provider'] == 'claude':
            return claude_chat.send(workspace['root'], thread, message, files or (),
                                    model=model, permission_mode=target.get('permissionMode', 'default'))
        if target['provider'] == 'antigravity':
            if files:
                return {'error': 'Antigravity chỉ nhận tin nhắn văn bản tại đây.'}
            return antigravity_chat.send(workspace['root'], thread, message, model)
        if not isinstance(model,str) or thread is not None and (not isinstance(thread, str)
                or not re.fullmatch(r'[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}',thread)):
            return {'error': 'Phiên hoặc model không hợp lệ.'}
        if files and any(not isinstance(f,str) or not Path(f).is_absolute() or not Path(f).is_file() for f in files):
            return {'error': 'Một tệp đã chọn không còn khả dụng.'}
        if thread is None:
            return start_conversation(workspace['root'], message, model, files, effort=target.get('effort', ''))
        if thread != snapshot.get('chatThread') and thread not in project_threads(workspace['root'], thread):
            return {'error': 'Phiên Codex không thuộc dự án đang xem. Tin chưa gửi.'}
        return send_selection(workspace['root'], thread, message, model, files, effort=target.get('effort', ''),
            still_selected=lambda: server.snapshot.get('project', {}).get('key') == workspace['key'])

    def chat_file_approval(self, project, thread, decision=None, token=None):
        workspace = server.snapshot.get('project', {})
        if (workspace.get('key') != project or not workspace.get('root')
                or thread is not None and not isinstance(thread, str)):
            return None
        return file_approval(workspace['root'], thread, decision, token)

    def chat_open(self, thread):
        snapshot = server.snapshot
        if (not isinstance(thread, str) or (thread != snapshot.get('chatThread') and thread not in project_threads(snapshot['project']['root'], thread))
                or not re.fullmatch(r'[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}', thread)):
            return False
        try:
            os.startfile('codex://threads/' + thread)
        except OSError:
            return False
        return True


def smoke_ready(snapshot, target, view):
    # The first snapshot has files and visible nodes, but no function index yet.
    version = snapshot.get('index', {}).get('version')
    if (not version or version.startswith('loading-')
            or snapshot.get('project', {}).get('key') != target):
        return False
    return view.evaluate_js(f"""Boolean(
        typeof projectKey !== 'undefined' && projectKey === {json.dumps(target)}
        && typeof version !== 'undefined' && version === {json.dumps(version)}
        && document.querySelector('#startup')?.hidden
        && document.querySelector('.react-flow__node button')
        && document.querySelector('#repo').options.length && window.pywebview.api
    )""")


def smoke_test():
    global smoke_passed
    try:
        deadline = time.monotonic() + 45
        while time.monotonic() < deadline:
            if smoke_ready(server.snapshot, server.requested, window):
                window.evaluate_js(
                    'window.pywebview._returnValuesCallbacks["chat_history"]["404"]({value: "null"})'
                )
                if not window.evaluate_js("""(()=>{
                    const field=document.querySelector('.field')
                    const sidebar=document.querySelector('#collapse')
                    const inspector=document.querySelector('#inspector')
                    const journal=document.querySelector('#return')
                    const start=[field.clientWidth,field.clientHeight]
                    if([sidebar,journal].some(button=>button.getAttribute('aria-expanded')!=='false')
                        ||getComputedStyle(inspector).display!=='none')return false
                    sidebar.click()
                    if(field.clientWidth>=start[0])return false
                    sidebar.click()
                    journal.click()
                    if(field.clientHeight>=start[1])return false
                    journal.click()
                    return field.clientWidth===start[0]&&field.clientHeight===start[1]
                })()"""):
                    raise RuntimeError('Graph-first layout or panel controls failed')
                if not window.evaluate_js("""(()=>{
                    const guide=document.querySelector('#guide')
                    if(!document.querySelector('[data-nav=stream]').classList.contains('on'))return false
                    document.querySelector('#help').click()
                    if(!guide.open)return false
                    if(testsAfter({agent:'A',time:1},[],[{agent:'B',test:'pytest',time:new Date(2000).toISOString()}]).length)return false
                    guide.querySelector('[data-go="tests"]').click()
                    return !guide.open && !!document.querySelector('.cb-audit.brief-workspace[open]')
                })()"""):
                    raise RuntimeError('Guide navigation failed')
                for _ in range(30):
                    if window.evaluate_js("Boolean(document.querySelector('.brief-workspace[open] .result-map .mm-root'))"):
                        break
                    time.sleep(.1)
                else:
                    raise RuntimeError('Missing results summary from guide')
                window.evaluate_js('window.closeAudit()')
                if server.snapshot.get('runs'):
                    window.evaluate_js("window.beforeRun=window.runSnapshot();document.querySelector('#history-list button').click()")
                    for _ in range(50):
                        time.sleep(.1)
                        if window.evaluate_js("Boolean(document.querySelector('.brief-workspace:modal .action-board')||window.runSnapshot()?.events[0]?.runtime)"):
                            break
                    else:
                        raise RuntimeError('History did not open comparison or runtime')
                    if window.evaluate_js("Boolean(document.querySelector('.brief-workspace:modal'))"):
                        if not window.evaluate_js("window.beforeRun===window.runSnapshot()"):
                            raise RuntimeError('Preview changed the selected run')
                        window.evaluate_js("document.querySelector('.brief-workspace:modal .review-tabs button:nth-child(2)').click()")
                        for _ in range(30):
                            if window.evaluate_js("Boolean(document.querySelector('.brief-workspace:modal .result-map .mm-root'))"):
                                break
                            time.sleep(.1)
                        else:
                            raise RuntimeError('History did not open results: '+str(window.evaluate_js("Array.from(document.querySelectorAll('.cb-audit'),d=>[d.open,d.querySelector('nav [aria-pressed=true]')?.innerText,d.querySelector('main')?.className])")))
                        window.evaluate_js("document.querySelector('.brief-workspace:modal .review-tabs button:nth-child(3)').click()")
                        for _ in range(30):
                            if window.evaluate_js('''(()=>{
                                const buttons=[...document.querySelectorAll('.brief-workspace:modal .review-options button')]
                                const graph=buttons.find(button=>button.textContent.trim()==='Xem sơ đồ')
                                graph?.click()
                                return !!graph
                            })()'''):
                                break
                            time.sleep(.1)
                        else:
                            raise RuntimeError('History did not expose the overview link')
                    for _ in range(30):
                        if window.evaluate_js("""(()=>{
                            const state=window.runSnapshot()
                            return !!state&&state.project===projectKey&&journalState===state&&
                               document.querySelector('#run-layers button').getAttribute('aria-pressed')==='true'&&
                               new Set([...state.events,...state.changes].map(e=>e.run)).size===1
                        })()"""):
                            break
                        time.sleep(.1)
                    else:
                        raise RuntimeError('Stored run not isolated in journal')
                    window.evaluate_js("document.querySelector('[data-nav=stream]').click()")
                if not window.evaluate_js("""(()=>{
                    document.querySelector('[data-nav=stream]').click()
                    const send=(n,agent)=>{
                        const event={agent,id:'same',run:agent,task:'task',label:'Đọc tệp',time:n,
                                     file:agent+'.py',state:'Đã phản hồi'}
                        window.syncTrace({agents:['A','B'],session:'sync',changes:[],events:[event],
                                          runs:[{id:agent,event,stamp:n,changedFiles:['src/changed.ts']}]})
                    }
                    const summary=()=>document.querySelector('#trace-summary').textContent
                    send(1,'A')
                    const tabs=[...document.querySelectorAll('#run-layers button')]
                    const positions=()=>JSON.stringify(tabs.map(b=>{
                        const r=b.getBoundingClientRect()
                        return [r.left,r.top,r.width,r.height]
                    }))
                    const origin=positions()
                    for(const b of tabs){
                        b.click()
                        if(!summary().includes('A.py')||!b.offsetWidth||origin!==positions())return false
                    }
                    const pointer=id=>document.querySelector(id).dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))
                    pointer('#run-search')
                    pointer('#more-runs')
                    pointer('#detail-zoom-slider')
                    document.querySelector('.field').dispatchEvent(new WheelEvent('wheel',{bubbles:true}))
                    send(2,'B')
                    if(!summary().includes('B.py'))return false
                    document.querySelector('#pause-flow').click()
                    send(3,'A')
                    if(!summary().includes('B.py'))return false
                    document.querySelector('#resume-live').click()
                    const search=document.querySelector('#run-search')
                    const find=value=>{
                        search.value=value
                        search.dispatchEvent(new Event('input',{bubbles:true}))
                        return document.querySelector('#history-list').textContent
                    }
                    const ok=summary().includes('A.py')&&find('changed.TS').includes('src/changed.ts')&&
                             find('src/changed.ts').includes('src/changed.ts')
                    find('')
                    document.querySelector('[data-nav=stream]').click()
                    return ok
                })()"""):
                    raise RuntimeError('Live selection did not follow or preserve focus across layers')
                window.evaluate_js("""(()=>{
                    const child='Codex › Nova'
                    window.syncTrace({agents:['Codex',child,'Claude Code · demo'],session:'test',changes:[],events:[
                      {id:'two',label:'Chạy kiểm thử',test:'npm test',state:'Đã phản hồi',exit:1,agent:'Claude Code · demo',time:new Date(Date.now()-2000).toISOString()},
                      {id:'one',label:'Đọc tệp',state:'Đã gọi',agent:child,time:new Date().toISOString(),file:'example.ts'}
                    ]})
                    document.querySelector('#levels button:last-of-type').click()
                })()""")
                time.sleep(.35)
                if not window.evaluate_js("""(()=>{
                    const cards=[...document.querySelectorAll('.trace')]
                    const file=cards.find(b=>b.textContent.includes('example.ts'))
                    if(!file||!cards.some(b=>b.textContent.includes('Nova'))||!document.querySelector('.react-flow__edge circle'))return false
                    const claude=cards.find(b=>b.textContent.includes('Claude Code'))
                    if(!claude||!document.querySelector('aside .meaning'))return false
                    claude.click()
                    if(!document.querySelector('aside .meaning').textContent.includes('npm test'))return false
                    file.click()
                    return document.querySelector('aside').textContent.includes('Nova') &&
                      document.querySelector('aside .meaning').textContent.includes('example.ts')
                })()"""):
                    raise RuntimeError('Agent tree, file detail or active edge failed')
                for tab, label in [('timeline','Dòng thời gian'),('logs','Nhật ký'),('tests','Kết quả'),('files','Tệp liên quan')]:
                    window.evaluate_js(f"""document.querySelector('#flow-tabs [data-view="{tab}"]').click()""")
                    for _ in range(25):
                        if window.evaluate_js(f"""(()=>{{
                            const screen=document.querySelector('.brief-workspace[open]')
                            return screen?.querySelector('{"nav" if tab=="tests" else ".review-options"} [aria-pressed=true]')?.textContent==='{label}' &&
                               !!screen.querySelector('main')?.textContent && document.querySelector('#alternate').hidden
                        }})()"""):
                            break
                        time.sleep(.1)
                    else:
                        raise RuntimeError('Results tab navigation failed: '+tab)
                    window.evaluate_js('window.closeAudit()')
                if not window.evaluate_js("""(()=>{
                    window.explainLog({action:'Sửa',agent:'Codex',name:'sample',file:'example.ts',time:Date.now()/1000,
                       reasons:['Đổi kết quả'],diff:['--- Trước','+++ Sau','@@ -4,1 +4,1 @@','-old','+new'].join(String.fromCharCode(10))})
                    if(document.querySelector('aside pre'))return false
                    document.querySelector('aside .diff-summary').click()
                    const dialog=document.querySelector('#comparison')
                    const ok=dialog.open&&dialog.querySelector('.diff-add').textContent.includes('new')&&dialog.querySelector('.diff-remove').textContent.includes('old')
                    dialog.close()
                    return ok
                })()"""):
                    raise RuntimeError('Tab explanations or comparison dialog failed')
                window.evaluate_js("document.querySelector('[data-nav=home]').click()")
                time.sleep(.4)
                layout_ok = window.evaluate_js("""(()=>{
                    const cards=[...document.querySelectorAll('.branch-card')].map(b=>b.getBoundingClientRect())
                    const area=document.querySelector('.field').getBoundingClientRect()
                    const expectsTwoSides=cards.length>2
                    const hasTwoSides=cards.some(r=>r.right<cards[0].left)&&cards.some(r=>r.left>cards[0].right)
                    return cards.length>0 && (!expectsTwoSides||hasTwoSides) && cards.every(r=>r.left>=area.left-1 && r.right<=area.right+1 &&
                            r.top>=area.top-1 && r.bottom<=area.bottom+1)
                })()""")
                if not layout_ok:
                    raise RuntimeError('Mind map layout outside viewport')
                if not window.evaluate_js("""(()=>{
                    const before=journalState;
                    const edit={agent:'Claude Code',task:'demo',time:2,file:'a.py',name:'a',action:'Sửa'};
                    journalState={changes:[edit,{...edit,file:'b.py',name:'b',time:3}],events:[]};
                    renderRuns();
                    const runs=document.querySelectorAll('#run-list > button');
                    if(runs.length!==1)return false;
                    runs[0].click();
                    const count=document.querySelectorAll('#run-list .run-revisions button').length;
                    journalState=before;renderRuns();
                    return count===2;
                })()"""):
                    raise RuntimeError('Related edits did not share one expandable run')
                if not window.evaluate_js("""(()=>{
                    const fit=document.querySelector('#fit'), before=fit.textContent
                    document.querySelector('.zoom button').click()
                    const smaller=parseInt(fit.textContent)<parseInt(before)
                    fit.click()
                    return smaller && fit.textContent===before
                })()"""):
                    raise RuntimeError('Zoom failed')
                window.evaluate_js("document.querySelector('.react-flow__node button').click()")
                time.sleep(.4)
                if not window.evaluate_js("document.querySelectorAll('.react-flow__node').length===1"):
                    raise RuntimeError('Folder did not collapse')
                window.evaluate_js("document.querySelector('.react-flow__node button').click()")
                time.sleep(.4)
                if not window.evaluate_js("document.querySelectorAll('.react-flow__node').length>1"):
                    raise RuntimeError('Folder did not expand')
                window.evaluate_js('''(()=>{
                    document.querySelector('[data-nav=home]').click()
                    document.querySelector('.zoom button').click()
                })()''')
                time.sleep(.35)
                if window.evaluate_js("document.querySelectorAll('.branch-card').length>1"):
                    window.evaluate_js('''(()=>{
                        const b=document.querySelectorAll('.branch-card')[1]
                        const r=b.getBoundingClientRect()
                        window.anchorCheck=[b.title,r.x,r.y,document.querySelector('#fit').textContent]
                        b.click()
                    })()''')
                    time.sleep(.4)
                    if not window.evaluate_js('''(()=>{
                        const [title,x,y,z]=window.anchorCheck
                        const r=[...document.querySelectorAll('.branch-card')].find(b=>b.title===title).getBoundingClientRect()
                        return Math.abs(x-r.x)<2 && Math.abs(y-r.y)<2 && z===document.querySelector('#fit').textContent
                    })()'''):
                        raise RuntimeError('Opening a branch changed its screen position or zoom')
                if any(file=='server.py' for file,_ in server.snapshot['project']['files']):
                    window.evaluate_js("window.findFile('server.py')")
                    time.sleep(.4)
                    if not window.evaluate_js("""(()=>{
                        const card=[...document.querySelectorAll('.branch-card')].find(b=>b.title==='scan()')
                        if(!card||document.querySelector('#project')||!document.querySelector('aside .trace-log'))return false
                        window.mapZoom=document.querySelector('#fit').textContent
                        card.click()
                        return true
                    })()"""):
                        raise RuntimeError('File did not expand into functions')
                    time.sleep(.5)
                    if not window.evaluate_js("Boolean(document.querySelector('aside .explanation .purpose')) && window.mapZoom===document.querySelector('#fit').textContent"):
                        raise RuntimeError('Missing inline explanation or changed zoom')
                if server.snapshot['project']['prefix'] and any(row[0]=='students/teacher/imports/service.py' and row[1]=='process' for row in server.snapshot['index']['rows']):
                    window.evaluate_js("""(()=>{
                        const input=document.querySelector('input')
                        input.value='process'
                        input.dispatchEvent(new Event('input'))
                        const hit=[...document.querySelectorAll('.drawer button')].find(b=>b.textContent.includes('imports/service.py')&&b.textContent.includes('process()'))
                        hit.click()
                        document.querySelector('aside .ask').click()
                    })()""")
                    time.sleep(.6)
                    if not window.evaluate_js("Boolean(document.querySelector('.explanation .purpose'))"):
                        raise RuntimeError('Function search or explanation failed')
                    window.evaluate_js("""window.syncMap(null,[{
                        file:'students/teacher/imports/service.py',owner:'ImportService',
                        name:'process',action:'Sửa',codex:true,time:Date.now()/1000,
                        diff:'-    return 1\\n+    return 2',reasons:['Thay đổi kết quả.']
                    }]);if(document.querySelector('.tracking').classList.contains('paused'))document.querySelector('#track').click()""")
                    time.sleep(.4)
                    if not window.evaluate_js("Boolean(document.querySelector('.diff-add') && document.querySelector('.diff-remove'))"):
                        raise RuntimeError('Function diff did not render')
                    if not window.evaluate_js("""document.querySelector('#view-title').textContent==='Luồng gọi hàm'
                        && document.querySelector('.world').textContent.includes('read_rows')"""):
                        raise RuntimeError('Static call graph did not open for the edited function')
                    if not window.evaluate_js("""(()=>{
                        const now=Date.now()/1000;
                        const edit={file:'students/teacher/imports/service.py',owner:'ImportService',
                            name:'process',action:'Sửa',time:now-3,diff:'+    earlier_revision()',reasons:[]};
                        const newer={...edit,time:now-1,diff:'+    later_revision()'};
                        window.syncMap(null,[newer,edit],[{test:'pytest',exit:0,time:new Date((now-2)*1000).toISOString()}]);
                        window.openTimelineEdit(edit);
                        document.querySelector('.function-edit .diff-summary').click();
                        return document.querySelector('#comparison').textContent.includes('earlier_revision()')
                            && !document.querySelector('#comparison').textContent.includes('later_revision()')
                            && document.querySelector('.edit-tests').textContent.includes('pytest · Thoát với mã 0');
                    })()"""):
                        raise RuntimeError('Timeline did not restore the selected diff and its later test')
                if not window.evaluate_js("""(()=>{
                    const toggle=document.querySelector('#chat-toggle')
                    if(!toggle.getAttribute('aria-expanded'))return false
                    if(toggle.getAttribute('aria-expanded')==='false')toggle.click()
                    const details=document.querySelector('#chat-target-details')
                    const summary=details.querySelector('summary')
                    const project=document.querySelector('#chat-project-trigger')
                    if(details.open||project.getClientRects().length)return false
                    summary.click()
                    if(!details.open||!project.getClientRects().length)return false
                    summary.click()
                    return !details.open&&!project.getClientRects().length
                        && document.querySelector('#chat-composer').getClientRects().length>0
                })()"""):
                    raise RuntimeError('Chat project and session controls did not collapse')
                window.evaluate_js('''(()=>{
                    const api=window.pywebview.api
                    const original=api.chat_history
                    const prefers=window.matchMedia
                    window.matchMedia=query=>query==='(prefers-reduced-motion: reduce)'?{matches:false}:prefers.call(window,query)
                    const threadId='00000000-0000-0000-0000-000000000920'
                    const older={id:'old',role:'codex',text:'Saved history'}
                    const fresh={id:'fresh',role:'codex',text:'**New** '+('response '.repeat(100))}
                    let reads=0
                    api.chat_history=async()=>({threadId,pending:[],cursor:[threadId,['test',++reads]],active:false,
                        messages:reads===1?[older]:[older,fresh]})
                    const log=document.querySelector('#chat-messages')
                    const result={oldAnimated:false,started:false,finished:false,starts:0}
                    let watching=false
                    const observer=new MutationObserver(()=>{
                        const old=log.querySelector('[data-message-id=old]')
                        const next=log.querySelector('[data-message-id=fresh]')
                        if(old?.querySelector('.chat-revealing'))result.oldAnimated=true
                        if(next?.querySelector('.chat-revealing')&&!watching){
                            watching=true;result.started=true;result.starts++
                        }
                        if(watching&&next?.querySelector('.chat-prose strong')?.textContent==='New'){
                            watching=false;result.finished=true
                        }
                    })
                    observer.observe(log,{childList:true,subtree:true,attributes:true})
                    window.chatRevealSmoke={result,restore(){observer.disconnect();api.chat_history=original;window.matchMedia=prefers}}
                    document.querySelector('#chat-reconnect').click()
                })()''')
                for _ in range(45):
                    if window.evaluate_js('window.chatRevealSmoke.result.finished'):
                        break
                    time.sleep(.1)
                reveal = window.evaluate_js('window.chatRevealSmoke.result')
                window.evaluate_js('window.chatRevealSmoke.restore();delete window.chatRevealSmoke')
                if reveal != {'oldAnimated': False, 'started': True, 'finished': True, 'starts': 1}:
                    raise RuntimeError(f'Chat reveal failed: {reveal}')
                window.evaluate_js("""(()=>{
                    const api=window.pywebview.api
                    const realSend=api.chat_send
                    api.antigravity_state=async()=>({sessions:[],models:[{id:'test-model',label:'Test model'}]})
                    api.chat_send=async(target,prompt,model)=>{
                        if(target.provider!=='antigravity')return realSend(target,prompt,model)
                        if(target.thread!==null||target.project!==document.querySelector('#chat-project').value
                           ||model!=='test-model')return {error:'Unexpected Antigravity target'}
                        return {thread:'test-session',turn:{prompt,response:'Test response',model}}
                    }
                    const provider=document.querySelector('#chat-provider')
                    provider.value='antigravity'
                    provider.dispatchEvent(new Event('change'))
                })()""")
                if not window.evaluate_js("""Boolean(document.querySelector('#agy-model option[value="test-model"]'))"""):
                    raise RuntimeError('Antigravity model selector did not load')
                window.evaluate_js("""(()=>{
                    // The panel opens on the newest Antigravity IDE session, which is read-only.
                    document.querySelector('#agy-new').click()
                    document.querySelector('#agy-model').value='test-model'
                    const input=document.querySelector('#agy-text')
                    input.value='Test prompt'
                    input.dispatchEvent(new Event('input'))
                    document.querySelector('#agy-composer').requestSubmit()
                })()""")
                if not window.evaluate_js("""document.querySelector('#agy-messages').textContent.includes('Test response')
                    && document.querySelector('#agy-session').value==='test-session'"""):
                    raise RuntimeError('Antigravity reply did not open its conversation')
                window.evaluate_js("""(()=>{
                    const api=window.pywebview.api
                    api.claude_state=async()=>({available:true,sessions:[],messages:[]})
                    api.chat_send=async(target,prompt,model)=>{
                        window.mockClaude={target,model}
                        return {error:'Mock rejection'}
                    }
                    const provider=document.querySelector('#chat-provider')
                    provider.value='claude'
                    provider.dispatchEvent(new Event('change'))
                    document.querySelector('#claude-new').click()
                })()""")
                if not window.evaluate_js("""(()=>{
                    const q=s=>document.querySelector(s)
                    const model=q('#claude-model'),mode=q('#claude-permission')
                    if(!model.offsetWidth||!mode.offsetWidth||mode.value!=='default'||model.value)return false
                    model.value='sonnet'
                    mode.value='acceptEdits'
                    mode.dispatchEvent(new Event('change'))
                    q('#claude-text').value='Mock prompt'
                    q('#claude-composer').requestSubmit()
                    return !q('#claude-mode-note').hidden&&model.disabled&&mode.disabled
                })()"""):
                    raise RuntimeError('Claude options not visible or not locked during submission')
                if not window.evaluate_js("""(()=>{
                    const q=s=>document.querySelector(s)
                    const {target,model}=window.mockClaude||{}
                    if(model!=='sonnet'||target.permissionMode!=='acceptEdits'||target.thread!==null
                       ||target.project!==q('#chat-project').value||target.provider!=='claude'
                       ||q('#claude-text').value!=='Mock prompt')return false
                    q('#claude-new').click()
                    const saved=window.captureChatState().workspaces[target.project].claude
                    return saved.model==='sonnet'&&q('#claude-permission').value==='default'
                        &&q('#claude-mode-note').hidden&&!q('#claude-model').disabled
                })()"""):
                    raise RuntimeError('Claude options, project scope or draft recovery failed')
                window.evaluate_js("""(()=>{
                    const api=window.pywebview.api
                    api.claude_state=async()=>({available:true,sessions:['mock-thread'],messages:
                        ['one','two'].map(id=>({id,role:'user',text:'same'}))})
                    api.chat_prompt_changes=async(project,thread,turn,source)=>{
                        if(project!==document.querySelector('#chat-project').value||source!=='claude'
                           ||thread!=='mock-thread')return {error:'Wrong scope'}
                        if(turn==='one')return new Promise(resolve=>{window.finishOld=resolve})
                        return {linked:true,files:[{path:'two.py',edits:[{diff:'+added'}]}],
                            runs:[{id:'cmd',label:'pytest',test:true,state:'failed'}]}
                    }
                    document.querySelector('#chat-reconnect').click()
                })()""")
                window.evaluate_js("""(()=>{
                    const session=document.querySelector('#claude-session')
                    session.value='mock-thread'
                    session.dispatchEvent(new Event('change'))
                })()""")
                if not window.evaluate_js("""(()=>{
                    const buttons=document.querySelectorAll('#claude-messages .prompt-changes-link')
                    if(buttons.length!==2)return false
                    buttons[0].click()
                    buttons[1].click()
                    return true
                })()"""):
                    raise RuntimeError('Missing Claude prompt review actions')
                window.evaluate_js("window.finishOld({error:'late reply'})")
                if not window.evaluate_js("""(()=>{
                    const q=s=>document.querySelector(s)
                    if(q('.prompt-file')?.dataset.path!=='two.py'||!q('.prompt-results [data-state=failed]'))return false
                    q('.prompt-file summary').click()
                    if(!q('.prompt-file[open] .diff-add'))return false
                    if(!q('#review-map').hidden)q('#review-map').click()
                    const review=window.runSnapshot()?.review
                    if(review?.agent!=='Claude Code'||review.turn!=='two')return false
                    const grip=q('#review-grip')
                    if(!grip.hidden){
                        const before=grip.getAttribute('aria-valuenow')
                        grip.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown'}))
                        if(+grip.getAttribute('aria-valuenow')>=+before)return false
                    }
                    q('#claude-new').click()
                    return q('#prompt-changes').hidden
                })()"""):
                    raise RuntimeError('Late prompt response replaced the selected turn')
                if window.evaluate_js('window.testErrors.length'):
                    raise RuntimeError(str(window.evaluate_js('window.testErrors.slice(-3)')))
                (storage / 'smoke.txt').write_text('OK',encoding='utf8')
                smoke_passed = True
                return
            time.sleep(.5)
        report=window.evaluate_js("""[window.testErrors.slice(-4), document.querySelector('.tag').textContent,
            document.querySelectorAll('.react-flow__node').length,document.querySelectorAll('.react-flow__edge').length,
            document.querySelector('.world').clientWidth,document.querySelector('.world').clientHeight]""")
        raise RuntimeError(str(report))
    except Exception:
        (storage / 'smoke.txt').write_text(traceback.format_exc(),encoding='utf8')
    finally:
        window.destroy()


def start_desktop():
    # WebView initialization and repository indexing have separate lifecycles.
    # Only smoke tests defer indexing until the bridge is ready.
    if not window.events.loaded.wait(45) or not window.events._pywebviewready.is_set():
        report = storage / ('smoke.txt' if testing else 'error.log')
        report.write_text('WebView2 chưa sẵn sàng sau khi khởi tạo cửa sổ.\n', encoding='utf-8')
        if testing and window.events.shown.is_set():
            window.destroy()
        return
    if testing:
        threading.Thread(target=server.watch, daemon=True).start()
        smoke_test()


if __name__ == '__main__':
    storage = Path(os.environ['LOCALAPPDATA']) / 'CodeBranch'
    storage.mkdir(exist_ok=True)
    testing = '--smoke-test' in sys.argv
    smoke_passed = False
    if '--codex-mxc' in sys.argv:
        os.environ['CODEBRANCH_CODEX_MXC'] = '1'
    try:
        import webview
        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID('CodeBranch.Desktop')
        if '--project' in sys.argv:
            server.DEFAULT_ROOT=Path(sys.argv[sys.argv.index('--project')+1]).resolve()
            server.requested=server.project_id(server.DEFAULT_ROOT)
        elif testing:
            # Keep the self-test on this installation, even when a different AI log is newest.
            server.requested = server.project_id(server.DEFAULT_ROOT)
        else:
            last = read_chat_checkpoint(storage / 'chat-state' / 'last.json').get('root')
            if isinstance(last, str) and Path(last).is_dir():
                server.DEFAULT_ROOT = Path(last).resolve()
                server.requested = server.project_id(server.DEFAULT_ROOT)
        api = DesktopAPI(storage)
        server.hidden_projects = api._hidden_projects()
        saved = restored_chat() if not testing else None
        if not testing and '--claude-chat' in sys.argv:
            project_key = server.project_id(server.DEFAULT_ROOT)
            workspaces = (saved or {}).get('workspaces', {})
            saved = {**(saved or {}), 'layout': 2, 'open': True, 'provider': 'claude', 'workspaces': {
                **workspaces, project_key: {**workspaces.get(project_key, {}), 'provider': 'claude'}}}
        if not testing:
            server.fast_start=True
            threading.Thread(target=server.watch, daemon=True).start()
        window = webview.create_window('CodeBranch', html=page(saved or None), js_api=api,
                                       width=1320,height=860,min_size=(820,600),
                                       maximized=not testing,hidden=testing,background_color='#EEF3F1')
        guard_webview_replies(window)
        closing = threading.Event()
        ready_to_close = threading.Event()

        def checkpoint_before_close():
            if ready_to_close.is_set() or not window.events.loaded.is_set():
                return
            if closing.is_set():
                return False
            closing.set()

            def finish_close():
                import time
                try:
                    deadline = time.monotonic() + 10
                    while window.evaluate_js('window.chatAttachmentsPending?.() || false'):
                        if time.monotonic() >= deadline:
                            window.evaluate_js("document.querySelector('#chat-status').textContent = "
                                               "'Ảnh đang được lưu. Thử đóng lại sau.'")
                            return
                        time.sleep(.1)
                    checkpoint = window.evaluate_js('window.chatCheckpoint?.() || null')
                    if checkpoint is not None and not api.save_chat_checkpoint(checkpoint):
                        window.evaluate_js("document.querySelector('#chat-status').textContent = "
                                           "'Chưa lưu được bản nháp. Thử đóng lại sau.'")
                        return
                    ready_to_close.set()
                    window.destroy()
                finally:
                    closing.clear()

            threading.Thread(target=finish_close, daemon=True).start()
            return False

        if not testing:
            window.events.closing += checkpoint_before_close
        with tempfile.TemporaryDirectory(prefix='WebView2-', dir=storage, ignore_cleanup_errors=True) as profile:
            webview.start(start_desktop,gui='edgechromium',
                          icon=str(server.HOME / 'CodeBranch.ico'),
                          storage_path=profile,private_mode=True)
    except Exception:
        (storage / ('smoke.txt' if testing else 'error.log')).write_text(traceback.format_exc(),encoding='utf8')
        if not testing:
            ctypes.windll.user32.MessageBoxW(0, str(storage / 'error.log'), 'CodeBranch', 16)
        sys.exit(1)
    if testing and not smoke_passed:
        sys.exit(1)
