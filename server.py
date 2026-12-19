"""Local CodeBranch project and activity index."""
import ast
import hashlib
import json
import logging
import write_risks
from codex_chat import confirmed_files
import agy_live
from turn_results import test_summary, evidence as command_evidence
import os
import re
import subprocess
import threading
import time
from difflib import unified_diff
from importlib.util import resolve_name
from collections import deque
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from functools import lru_cache
from explain import explain, nodes
from multilang import EXTENSIONS, index_other
from evidence import evidence, python_contract
from ai_sources import ClaudeFeed, claude_logs
from run_history import History, git_workspace, project_id, saved_roots
import sqlite3

HOME = Path(__file__).resolve().parent
ROOT = HOME
MODULES = ROOT
LOGS = Path.home() / '.codex/sessions'
PORT = 8765
DEFAULT_ROOT = ROOT
requested = None
hidden_projects = frozenset()
projects = {}


@lru_cache(maxsize=256)
def session_info(log):
    with log.open('rb') as f:
        meta = json.loads(f.readline(262144))['payload']
    source = meta.get('source')
    sub = source.get('subagent') if isinstance(source,dict) else None
    spawn = sub.get('thread_spawn') if isinstance(sub,dict) else None
    spawn = spawn if isinstance(spawn,dict) else {}
    return (Path(meta['cwd']), str(meta.get('id') or log.stem),
            str(spawn.get('parent_thread_id') or meta.get('parent_thread_id') or ''),
            str(meta.get('agent_nickname') or spawn.get('agent_nickname') or '')[:40])


def session_tree(files, latest):
    records = {}
    for log in files[:60]:
        try:
            cwd, key, parent, name = session_info(log)
            if cwd == session_info(latest)[0]:
                records[key] = (log,parent,name)
        except (OSError,ValueError,KeyError,TypeError,AttributeError):
            continue
    root = session_info(latest)[1]
    seen = set()
    while root in records and records[root][1] in records and root not in seen:
        seen.add(root)
        root = records[root][1]
    result = {}
    def visit(key,label):
        log,parent,name = records[key]
        if log in result:
            return
        result[log] = label
        for child,(_,owner,nick) in records.items():
            if owner == key:
                visit(child,label+' › '+(nick or 'Agent')+' · '+child[-8:])
    if root in records:
        visit(root,'Codex' if not records[root][1] else 'Codex › '+root[-8:])
    return result


def discover(files):
    found = {}
    for log in files[:60]:
        try:
            path = session_info(log)[0]
            if not path.is_absolute() or str(path).startswith('\\\\'):
                continue
            root = git_workspace(path)
            if root is None and any((path/name).is_file() for name in
                    ('package.json','pyproject.toml','go.mod','Cargo.toml','requirements.txt')):
                root = path
            if root:
                found.setdefault(root.resolve(),log)
        except (OSError,KeyError,ValueError,TypeError,AttributeError,RuntimeError):
            continue
    for previous in saved_roots():
        found.setdefault(previous,None)
    if not found or DEFAULT_ROOT.is_dir():
        found.setdefault(DEFAULT_ROOT.resolve(),None)
    return {project_id(p):(p,log) for p,log in found.items()}


def worktree_parent(root):
    marker = root / '.git'
    if not marker.is_file():
        return None
    try:
        prefix, _, destination = marker.read_text(encoding='utf8').partition(':')
        if prefix != 'gitdir' or not destination.strip():
            return None
        gitdir = (root / destination.strip()).resolve()
        common = (gitdir / (gitdir / 'commondir').read_text(encoding='utf8').strip()).resolve()
        if common.name == '.git' and common.parent != root:
            return common.parent
    except (OSError, ValueError, RuntimeError):
        return None


def linked_worktrees(detected):
    roots = {root: key for key, (root, _) in detected.items()}
    linked = {}
    for root, key in roots.items():
        parent = worktree_parent(root)
        if parent in roots:
            linked[key] = roots[parent]
    return linked


def overview(root, use_git=True):
    def git(*args):
        return subprocess.check_output(['git','--no-optional-locks','-c','core.fsmonitor=false',
            '-C',str(root),*args],stderr=subprocess.DEVNULL,timeout=6,
            creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0)).decode('utf8','replace')
    if not use_git or not (root/'.git').exists() and not any((p/'.git').exists() for p in root.parents):
        files = []
        skip = {'node_modules','__pycache__','venv','build','target','vendor','coverage','upstream'}
        for base,dirs,names in os.walk(root):
            dirs[:] = [d for d in dirs if not d.startswith(('.','dist')) and d not in skip
                       and not (Path(base)/d).is_symlink() and not getattr(Path(base)/d,'is_junction',lambda:False)()]
            for name in names:
                path = Path(base)/name
                if not name.startswith('.') and not path.is_symlink():
                    files.append([path.relative_to(root).as_posix(),''])
                if len(files)>=10000:
                    break
            if len(files)>=10000:
                break
        return dict(files=sorted(files),branch='Không dùng Git',commit='',changed=None)
    try:
        tracked = set(filter(None,git('ls-files','-z').split('\0')))
        prefix = git('rev-parse','--show-prefix').rstrip('\r\n')
        changes = {line[3+len(prefix):]:line[:2] for line in git('status','--porcelain=v1','-z',
                    '--no-renames','--untracked-files=all','--','.').split('\0')
                   if line and line[3:].startswith(prefix)}
        branch = git('branch','--show-current').strip() or 'HEAD'
        try:
            commit = git('log','-1','--format=%h · %cs').strip()
        except subprocess.CalledProcessError:
            commit = 'Chưa có commit'
        return dict(files=[[p,changes.get(p,'')] for p in sorted(tracked|changes.keys())],
                    branch=branch,commit=commit,changed=len(changes))
    except (OSError,subprocess.SubprocessError):
        return dict(files=[],branch='Không đọc được Git',commit='',changed=None)


def scan(lines=None, functions=None, fingerprints=None, sources=None):
    from structure import python_structure
    rows, errors = [], []
    tables, hints = {}, {}
    if fingerprints is None:
        fingerprints = {}
    signatures = {}
    symbols, references = {}, []
    paths=sorted((p for p in MODULES.rglob('*') if p.is_file()) if sources is None else sources)
    for p in paths:
        if p.suffix.lower()!='.py':
            continue
        if not p.resolve().is_relative_to(MODULES) or p.name == '__init__.py':
            continue
        path = p.relative_to(MODULES).as_posix()
        try:
            raw = p.read_bytes()
            source = raw.decode('utf-8-sig')
            tree = ast.parse(source)
            if fingerprints is not None:
                fingerprints[path] = hashlib.sha256(raw).hexdigest()
            body = source.splitlines()
        except (SyntaxError, OSError, UnicodeError):
            errors.append(path)
            continue
        owners = {fn: cls.name for cls in ast.walk(tree) if isinstance(cls, ast.ClassDef)
                  for fn in cls.body}
        module = ('' if MODULES == ROOT else 'app.modules.') + path[:-3].replace('/','.')
        imports = {}
        for stmt in tree.body:
            if isinstance(stmt,ast.ImportFrom):
                source_module = stmt.module or ''
                if stmt.level:
                    try:
                        source_module = resolve_name('.'*stmt.level+source_module,module.rpartition('.')[0])
                    except ImportError:
                        continue
                if module.startswith('backend.app.') and source_module.startswith('app.') and not (MODULES/'app').exists():
                    source_module = 'backend.' + source_module
                for alias in stmt.names:
                    imports[alias.asname or alias.name] = (source_module,'',alias.name)
        member, details = python_structure(tree, module, imports, tables)
        for fn in ast.walk(tree):
            if not isinstance(fn, (ast.FunctionDef, ast.AsyncFunctionDef)) or fn.name == '__init__':
                continue
            args = fn.args
            names = [a.arg for a in args.posonlyargs + args.args + args.kwonlyargs]
            if args.vararg:
                names.append('*' + args.vararg.arg)
            if args.kwarg:
                names.append('**' + args.kwarg.arg)
            key = (path, owners.get(fn, ''), fn.name)
            if fn in tree.body or fn in owners:
                position = len(rows)
                hints[position] = details(fn)
                symbols.setdefault((module,key[1],fn.name),[]).append(position)
                local = {n.arg for n in ast.walk(fn.args) if isinstance(n,ast.arg)}
                local.update(n.id for n in nodes(fn) if isinstance(n,ast.Name) and isinstance(n.ctx,ast.Store))
                for call in nodes(fn):
                    if not isinstance(call,ast.Call):
                        continue
                    callee = call.func
                    target = None
                    if isinstance(callee,ast.Name) and callee.id not in local:
                        target = imports.get(callee.id,(module,'',callee.id))
                    elif isinstance(callee,ast.Attribute) and isinstance(callee.value,ast.Name):
                        if callee.value.id in ('self','cls') and key[1]:
                            target = (module,key[1],callee.attr)
                    if not target and isinstance(callee, ast.Attribute):
                        target = member(key[1], callee)
                    if target:
                        references.append((position,target,call.lineno))
            rows.append([path, fn.name, fn.lineno, ', '.join(names), key[1]])
            if functions is not None:
                functions.append(fn)
            if lines is not None:
                first = min([fn.lineno] + [d.lineno for d in fn.decorator_list])
                lines[key] = body[first-1:fn.end_lineno]
            signatures[key] = hashlib.sha256(ast.dump(fn).encode()).hexdigest()
    calls = [[source,symbols[target][0],line] for source,target,line in references
             if len(symbols.get(target,()))==1 and source!=symbols[target][0]]
    index_other(MODULES,[p for p in paths if p.suffix.lower() in EXTENSIONS],rows,calls,errors,signatures,lines,functions,fingerprints)
    structure = {}
    for i,(routes, models) in hints.items():
        names = sorted({tables[m] for m in models if m in tables})
        if routes or names:
            structure[i] = dict(routes=routes, tables=names)
    payload = dict(rows=rows, calls=calls, errors=errors, structure=structure, versions=fingerprints)
    payload['version'] = hashlib.sha256((json.dumps(payload)+repr(signatures)).encode()).hexdigest()[:16]
    return payload, signatures


def indexed_contracts(index, functions):
    return {(row[0],row[4],row[1]):fn['contract']
            for row,fn in zip(index['rows'],functions)
            if isinstance(fn,dict) and fn.get('contract')}


def declaration(lines):
    # Keep the header only, including multiline argument lists.
    parts=[]
    for line in lines[:20]:
        if not parts and line.lstrip().startswith('@'):
            continue
        parts.append(line)
        if ')' in line:
            if ''.join(parts).count('(')!=1:
                return []
            parts[-1]=line.split(')',1)[0]+')'
            return parts
    return []


def describe_edit(before, after):
    diff = list(unified_diff(before, after, fromfile='Trước', tofile='Sau', n=2, lineterm=''))
    touched = [line[1:].strip() for line in diff[2:] if line.startswith(('+','-'))]
    reasons = []
    old={line[1:].strip() for line in diff[2:] if line.startswith('-')}
    for line in diff[2:]:
        if not line.startswith('+'):
            continue
        expr=line[1:].strip()
        safe=re.search(r'\b([A-Za-z_$][\w$]*)\?\.([\w$]+)',expr)
        if safe and expr.replace('?.','.') in old:
            obj,field=safe.groups()
            fallback=re.search(r'(?:\|\||\?\?)\s*([\w$.]+)',expr)
            if fallback:
                reasons.append(f'Khi thiếu {obj}, hàm dùng {fallback[1]} thay cho {obj}.{field} để tránh lỗi truy cập.')
            else:
                reasons.append(f'Kiểm tra {obj} trước khi đọc {field}, tránh lỗi khi {obj} chưa có giá trị.')
            break
    for prefix, meaning in (
        (('if ', 'if(', 'elif ', 'match ', 'case ', 'switch '), 'Thay đổi điều kiện quyết định nhánh xử lý.'),
        (('raise ', 'except ', 'throw ', 'catch '), 'Thay đổi cách báo hoặc xử lý lỗi.'),
        (('return ', 'yield '), 'Thay đổi cách tạo hoặc trả kết quả.'),
        (('def ', 'async def ', 'function ', 'async function ', 'func '), 'Thay đổi khai báo hàm hoặc cách gọi hàm.'),
    ):
        if any(line.startswith(prefix) for line in touched):
            reasons.append(meaning)
    if not reasons:
        added=sum(line.startswith('+') for line in diff[2:])
        removed=sum(line.startswith('-') for line in diff[2:])
        reasons.append(f'Bản sửa thêm {added} dòng và bỏ {removed} dòng. Chưa xác định được tác động khi chạy.')
    limit = 12000
    patch = '\n'.join(diff)
    return dict(headers=dict(before=declaration(before),after=declaration(after)),diff=patch[:limit], truncated=len(patch)>limit, reasons=reasons)


def changes(before, after, errors):
    for key in sorted(before.keys() | after.keys()):
        path, owner, name = key
        if path in errors or before.get(key) == after.get(key):
            continue
        action = 'Thêm' if key not in before else 'Xóa' if key not in after else 'Sửa'
        yield dict(action=action, file=path, name=name, owner=owner, time=time.time())


def workspace_log(p):
    try:
        with p.open('rb') as f:
            meta = json.loads(f.readline(262144))
        return meta['type'] == 'session_meta' and Path(meta['payload']['cwd']) == ROOT
    except (OSError, ValueError, KeyError, TypeError):
        return False


def command_text(a):
    raw = str(a.get('arguments') or a.get('input') or '')
    try:
        data = json.loads(raw)
        if isinstance(data,dict):
            return str(data.get('cmd') or data.get('command') or '').strip()
    except ValueError:
        pass
    match = re.search(r'''tools\.exec_command\(\s*\{\s*(?:cmd|command)["']?\s*:\s*(["'\x60])(.{0,512}?)\1''',raw,re.S)
    return match[2].strip() if match else ''


def classify(a):
    name = a.get('name')
    raw = str(a.get('input') or a.get('arguments') or '')
    if name == 'apply_patch' or 'tools.apply_patch(' in raw:
        label = 'Yêu cầu sửa tệp'
    elif name in ('exec_command', 'shell_command') or 'tools.exec_command(' in raw:
        first = command_text(a).lower()
        label = 'Chạy lệnh'
        for pattern, title in (
            (r'^node\s+--check\b','Kiểm tra cú pháp'),
            (r'^node\s+--test\b','Chạy kiểm thử'),
            (r'^node\s+--input-type','Kiểm tra mã JavaScript'),
            (r'^(set-content|add-content|out-file)\b','Yêu cầu ghi tệp'),
            (r'^(get-content|cat)\b','Đọc tệp'),
            (r'^(rg|select-string)\b','Tìm trong mã'),
            (r'^(get-childitem|ls)\b','Liệt kê tệp'),
            (r'^(python -m pytest|pytest|npm(?:\.cmd)?\s+(?:run\s+)?test(?=\s|$))\b','Chạy kiểm thử'),
            (r'^git (status|diff|log)\b','Kiểm tra Git'),
            (r'^invoke-restmethod\b','Gọi API'),
        ):
            if re.search(pattern, first):
                label = title
                break
    elif name=='exec':
        if 'node --test ' in raw[:120] or ' -m unittest ' in raw[:120]:
            label = 'Yêu cầu kiểm thử'
        elif 'Get-Content ' in raw[:120] or 'Select-String ' in raw[:120]:
            label = 'Xem mã nguồn'
        elif 'write_text(' in raw or 'edit(' in raw[:90]:
            label = 'Chuẩn bị sửa mã'
        else:
            label = 'Chạy tác vụ JavaScript'
    elif name in ('js','cua_repl','mcp__cua_repl__js'):
        label = 'Kiểm tra giao diện'
    elif name in ('send_message','followup_task'):
        label = 'Trao đổi với agent'
    elif name == 'spawn_agent':
        label = 'Giao việc cho agent'
    elif name == 'wait_agent':
        label = 'Chờ agent'
    elif name == 'wait' or 'tools.write_stdin(' in raw:
        label = 'Chờ lệnh'
    else:
        label = 'Gọi công cụ'
    if name in ('exec','exec_command','shell_command') and label!='Yêu cầu sửa tệp':
        cmd=command_text(a)
        if cmd:
            raw=cmd.split(';',1)[0]
        elif label not in ('Xem mã nguồn','Chuẩn bị sửa mã','Yêu cầu kiểm thử'):
            raw=''
        if 'node build-flow.cjs' in raw[:100]:
            label='Đóng gói giao diện'
        elif 'desktop.py --smoke-test' in raw[:150]:
            label='Kiểm tra ứng dụng'
        elif 'Get-Content ' in raw[:100] and label=='Chạy lệnh':
            label='Đọc tệp'
        elif 'Set-Content ' in raw or 'Add-Content ' in raw:
            label='Yêu cầu ghi tệp'
    paths = re.findall(r'(?<![\w./:-])([\w.-]+(?:/[\w.-]+)*\.(?:py|jsx?|tsx?|mjs|css|html|go|rs|java|cs|php|c|h|cpp|cc|cxx|hpp|vue|sql|md|json))\b',raw.replace('\\','/'))[:12]
    files = [p for p in paths if '..' not in p and (ROOT/p).is_file() and (ROOT/p).resolve().is_relative_to(ROOT.resolve())]
    file=next(iter(files),'')
    if file.endswith(('.css','.jsx','.html','.tsx')) and label in ('Yêu cầu ghi tệp','Chuẩn bị sửa mã','Yêu cầu sửa tệp'):
        label='Sửa giao diện'
    return label, file


def patch_lines(payload):
    """Only literal patch sections, never evaluate a tool's JS or command."""
    raw = payload.get('input', '')
    if not isinstance(raw, str):
        return {}
    if payload.get('name') != 'apply_patch' and not re.search(r'tools\.apply_patch\(\s*(?:String\.raw)?[\x60"\x27]\*\*\* Begin Patch',raw):
        return {}
    files = {}
    current = None
    for line in raw.splitlines():
        if line.startswith('*** '):
            current = None
            m = re.fullmatch(r'\*\*\* (?:Add|Update) File: (.+)',line.strip())
            if m and Path(m[1]).suffix.lower() in EXTENSIONS | {'.py'}:
                try:
                    relative = (ROOT / m[1]).resolve().relative_to(MODULES.resolve())
                except (ValueError, OSError):
                    continue
                current = files.setdefault(relative.as_posix(),set())
        elif current is not None and line.startswith('+') and line[1:].strip():
            current.add(line[1:].strip())
    return files


def mark_ambiguous(item):
    for key in ('agent','task','sessionKey','codex','run'):
        item.pop(key,None)
    item['ambiguous']=True


def correlate(waiting, patches):
    """Match a saved function to new source lines in one recent Codex patch."""
    for item, added in list(waiting):
        if time.time() - item['time'] > 30:
            waiting.remove((item, added))
            continue
        hits = [(files[item['file']], extra) for when,files,*extra in patches
                if -1 <= item['time']-when <= 30 and added & files.get(item['file'],set())]
        if not hits:
            continue
        actors = {(extra[1] if len(extra)>1 else 'Codex',extra[0] if extra else None,
                   extra[2] if len(extra)>2 else None) for _,extra in hits}
        if len(actors)==1 and not any(added<=values for values,_ in hits):
            continue
        if len(actors)>1 or item.get('ambiguous') or item.get('agent') and not item.get('codex'):
            mark_ambiguous(item)
        else:
            actor,task,channel=actors.pop()
            item.update(codex=True,agent=actor)
            if task:item['task']=task
        for evidence,_ in hits:
            evidence.difference_update(added)
        waiting.remove((item,added))


class Feed:
    def __init__(self):
        self.path = None
        self.offset = 0
        self.events = deque(maxlen=40)
        self.archive=[]
        self.pending = {}
        self.patches = deque(maxlen=32)
        self.writes = deque(maxlen=32)
        self.task = None
        self.ordinal = 0
        self.skip = 0
        self.role = ''
        self.model = None
        self.tokens = None
        self.started = None

    def record_file_changes(self,payload,stamp,root):
        task,item=payload.get('turn_id'),payload.get('item')
        if not isinstance(task,str) or not task or not isinstance(item,dict) or not stamp:
            return
        if item.get('type')!='FileChange' or item.get('status')!='completed' or not isinstance(item.get('id'),str):
            return
        changes=item.get('changes')
        if not isinstance(changes,dict):
            return
        for raw,change in changes.items():
            if not isinstance(change,dict):
                continue
            try:
                file=(root / raw).resolve().relative_to(root).as_posix()
            except (ValueError,OSError,RuntimeError):
                continue
            if file=='.':
                continue
            event=dict(id=item['id']+':'+file,time=stamp,task=task,file=file,
                       label='Đã lưu tệp',state='Đã lưu',saved=True)
            diff=change.get('unified_diff')
            if isinstance(diff,str) and diff:
                event.update(diff=diff[:12000],truncated=len(diff)>12000)
            self.events.appendleft(event)
            self.archive.append(event)

    def read(self,p,root=None,thread=None):
        if self.path != p:
            self.__init__()
            self.path = p
        if not p:
            return
        with p.open('rb') as f:
            size = os.fstat(f.fileno()).st_size
            if size < self.offset:
                self.__init__()
                self.path = p
            if not self.offset:
                try:
                    meta = json.loads(f.readline(262144))['payload']
                    if meta.get('parent_thread_id') or meta.get('forked_from_id'):
                        ordinal = meta.get('subagent_history_start_ordinal')
                        if type(ordinal) is int and ordinal > 0:
                            self.skip = ordinal
                        role = str(meta.get('agent_path','')).split('/')[-1]
                        if re.fullmatch('[a-zA-Z0-9_-]{1,48}',role):
                            self.role = role
                except (ValueError,KeyError,TypeError,AttributeError):
                    pass
            f.seek(self.offset)
            for line in iter(f.readline,b''):
                if not line.endswith(b'\n'):
                    break
                self.offset = f.tell()
                self.ordinal += 1
                if self.ordinal <= self.skip or len(line)>4_000_000:
                    continue
                try:
                    obj = json.loads(line)
                except ValueError:
                    continue
                a = obj.get('payload') or {}
                if not isinstance(a,dict):
                    continue
                if obj.get('type')=='turn_context':
                    self.model=a.get('model')
                if obj.get('type')=='event_msg' and a.get('type')=='token_count':
                    count=((a.get('info') or {}).get('total_token_usage') or {}).get('total_tokens')
                    if type(count) is int:
                        self.tokens=count
                if obj.get('type')=='event_msg' and a.get('type')=='task_started':
                    self.started=obj.get('timestamp')
                    self.task = a.get('root_turn_id') or a.get('turn_id')
                if obj.get('type')=='event_msg' and isinstance(a,dict) and a.get('type') in ('task_started','task_complete','turn_aborted'):
                    kind = a['type']
                    label = {'task_started':'Nhận nhiệm vụ','task_complete':'Kết thúc lượt','turn_aborted':'Đã dừng lượt'}[kind]
                    self.events.appendleft(dict(id=kind+str(obj.get('timestamp')),time=obj.get('timestamp'),
                        label=label,state='Đã ghi nhận',lifecycle=kind,task=self.task))
                    self.archive.append(self.events[0])
                    if kind!='task_started':
                        for event in self.pending.values():
                            if event.get('task')==self.task:
                                event['state']='Chưa rõ kết quả'
                if (root is not None and thread and obj.get('type')=='event_msg' and
                        a.get('type')=='item_completed' and a.get('thread_id')==thread):
                    self.record_file_changes(a,obj.get('timestamp'),root)
                if obj.get('type') != 'response_item' or not isinstance(a,dict):
                    continue
                typ, key = a.get('type'), a.get('call_id')
                if typ in ('function_call','custom_tool_call') and key:
                    label, path = classify(a)
                    files = patch_lines(a)
                    if files:
                        try:
                            self.patches.append((datetime.fromisoformat(obj['timestamp']).timestamp(), files,self.task))
                        except (KeyError, ValueError, TypeError):
                            pass
                    event = dict(id=str(key),started=self.started,model=self.model,time=obj.get('timestamp'), label=label, file=path, state='Đã gọi',task=self.task)
                    event.update(evidence(a,ROOT))
                    if files:
                        self.writes.append((event,{path:write_risks.marks(values) for path,values in files.items()}))
                    raw = str(a.get('arguments') or a.get('input') or '')
                    if a.get('name') in ('exec','exec_command','shell_command'):
                        test = re.search(r'^(?:[.\w/\\-]*?)(?:python(?:\.exe)?\s+(?:-B\s+)?-m\s+(?:pytest|unittest)|pytest|node\s+--test|npm(?:\.cmd)?\s+(?:run\s+)?test(?=\s|$)|npx\s+(?:vitest|playwright\s+test)|go\s+test|cargo\s+test)\b',command_text(a),re.I)
                        if test:
                            command=command_evidence(command_text(a))
                            event['test'] = command['label'] if command['test'] else re.split(r'[\\/]',test[0])[-1]
                    if event.get('test'):
                        event['label'] = 'Chạy kiểm thử'
                    self.pending[key] = event
                    self.events.appendleft(event)
                    self.archive.append(event)
                elif typ in ('function_call_output','custom_tool_call_output') and key in self.pending:
                    event = self.pending.pop(key)
                    self.archive.append(event)
                    event['state'] = 'Đã phản hồi'
                    if a.get('output'):
                        output = a.get('output','')
                        text = output if isinstance(output,str) else '\n'.join(
                            part.get('text','') for part in output if isinstance(part,dict)
                        ) if isinstance(output,list) else ''
                        exit_codes = re.findall(r'(?m)^(?:Process exited with code |Exit code: )(-?\d+)\s*$',text)
                        test_output=text
                        if not exit_codes:
                            for line in text.splitlines():
                                try:
                                    result = json.loads(line)
                                except ValueError:
                                    continue
                                if (isinstance(result,dict) and 'chunk_id' in result
                                        and type(result.get('exit_code')) is int):
                                    exit_codes.append(str(result['exit_code']))
                                    test_output=result.get('output')
                        if len(exit_codes)==1:
                            event['exit'] = int(exit_codes[0])
                            if event.get('test'):
                                run=dict(test=True,label=event['test'])
                                test_summary(run,test_output)
                                if run.get('summary'):
                                    event['testSummary']=run['summary']


snapshot = {}
fast_start = False
def editor_edits(root, waiting, fingerprints):
    spool = Path(os.environ.get('LOCALAPPDATA',Path.home())) / 'CodeBranch' / 'edits'
    events = []
    for path in spool.glob('*.json'):
        try:
            event = json.loads(path.read_text(encoding='utf8'))
            if time.time()-event['time']>90:
                path.unlink(missing_ok=True)
            elif event['agent'] in ('Claude Code','Cursor','Antigravity'):
                events.append(event)
        except (OSError, ValueError, TypeError, KeyError):
            continue
    for item in waiting:
        if time.time()-item['time']>12:
            continue
        path = str(MODULES/item['file'])
        matching = [event for event in events if event['path'].casefold()==path.casefold()
                  and event['digest']==item['digest']==fingerprints.get(item['file'])
                  and abs(item['time']-event['time'])<=12]
        identities={(e['agent'],e.get('task'),e.get('sessionKey')) for e in matching}
        if not identities or item.get('ambiguous'):
            continue
        if len(identities)>1 or item.get('codex'):
            mark_ambiguous(item)
            continue
        agent,task,session=identities.pop()
        item['agent']=agent
        if task:item['task']=task
        if session:item['sessionKey']=session

    return events


def watch():
    global snapshot, projects, ROOT, MODULES, requested
    feeds = {}
    claude = {}
    recent = deque(maxlen=25)
    signatures = None
    old_lines = {}
    old_contracts = {}
    waiting = deque(maxlen=100)
    editor_waiting = deque(maxlen=60)
    last = None
    selected = None
    last_git = 0
    history=None
    failure=None
    while True:
        try:
            started=time.monotonic()
            files = sorted(LOGS.glob('*/*/*/rollout-*.jsonl'),key=lambda p:p.stat().st_mtime,reverse=True)
            detected = discover(files)
            projects = detected
            selection=requested
            target = selection if selection in detected else next(
                (key for key in detected if key not in hidden_projects), next(iter(detected)))
            root,p = detected[target]
            if target != selected:
                ROOT = root
                MODULES = ROOT
                claude.clear()
                selected = target
                history=None
                feeds.clear()
                signatures = last = None
                old_contracts = {}
                recent.clear()
                waiting.clear()
                editor_waiting.clear()
                last_git = 0
            if time.monotonic()-last_git>6 or not last_git:
                git = overview(ROOT)
                last_git = time.monotonic()
            if selection!=requested:continue
            initial_scan=last is None
            if initial_scan:
                # Publish only the new workspace. Saved runs remain history, never live events.
                runs=[]
                try:
                    history=History(ROOT)
                    runs=history.save([],[])
                except (OSError,sqlite3.Error,ValueError):
                    history=None
                project=dict(key=target,root=str(ROOT),options={k:str(v[0]) for k,v in detected.items()},
                             worktrees=linked_worktrees(detected),recorder=str(HOME/'trace_run.py'),
                             prefix='',auto=requested is None,**git)
                initial,_=scan(sources=[])
                initial['version']='loading-'+target
                snapshot=dict(project=project,index=initial,functions=[],events=[],changes=[],agents=[],
                              session=None,chatThread=session_info(p)[1] if p else None,
                              history=history,runs=runs,updated=time.time())
            new_edits=[]
            scan_start=time.monotonic()
            sources = [ROOT/path for path,code in git['files'] if Path(path).suffix.lower() in EXTENSIONS|{'.py'}
                       and 'D' not in code and not path.endswith(('.min.js','.d.ts'))
                       and not (ROOT==HOME and path=='flow.js') and (ROOT/path).is_file()]
            stamp = [(str(f),f.stat().st_mtime_ns) for f in sources]
            if last != stamp:
                lines = {}
                functions = []
                fingerprints = {}
                index, current = scan(lines, functions, fingerprints, sources)
                contracts = indexed_contracts(index, functions)
                if signatures is not None:
                    batch = list(changes(signatures,current,index['errors']))
                    for item in batch:
                        key = item['file'],item['owner'],item['name']
                        before = old_lines.get(key,[])
                        after = lines.get(key,[])
                        item.update(describe_edit(before,after))
                        if item['file'].endswith('.py'):
                            item['contract']=dict(before=python_contract('\n'.join(before),item['name']),
                                                  after=python_contract('\n'.join(after),item['name']))
                        else:
                            item['contract']=dict(before=old_contracts.get(key),after=contracts.get(key))
                        if item['file'] in fingerprints:
                            item['digest'] = item['fileVersion'] = fingerprints[item['file']]
                            editor_waiting.append(item)
                        added = {s.strip() for s in after if s.strip()} - {s.strip() for s in before}
                        if added:
                            waiting.append((item, added))
                    new_edits=batch
                    recent.extendleft(batch)
                    current.update({k:v for k,v in signatures.items() if k[0] in index['errors']})
                    lines.update({k:v for k,v in old_lines.items() if k[0] in index['errors']})
                    contracts.update({k:v for k,v in old_contracts.items() if k[0] in index['errors']})
                old_contracts = contracts
                old_lines = lines
                signatures = current
                last = stamp
                if initial_scan:
                    indexed_at=time.monotonic()
                    if requested==selection:
                        snapshot=dict(snapshot,index=index,functions=functions,updated=time.time())
            family = session_tree(files,p) if p else {}
            current_agents = list(family.values())
            sessions={log:session_info(p)[1] for log in family}
            if family:
                primary=session_info(next(iter(family)))[1]
                sessions=dict.fromkeys(family,primary)
            for other in files[:60]:
                if other in family:
                    continue
                try:
                    cwd,key,parent,_=session_info(other)
                    if parent or not cwd.is_relative_to(ROOT) or time.time()-other.stat().st_mtime>1800:
                        continue
                    for log,label in session_tree(files,other).items():
                        sessions[log]=key
                        family[log]=label.replace('Codex','Codex · '+key[-8:],1)
                except (OSError,ValueError,TypeError,KeyError,AttributeError):
                    continue
                if len(family)>=20:
                    break
            feeds = {log:feeds.get(log) or Feed() for log in family}
            events, patches, backlog = [], [], []
            intents=write_risks.external(ROOT)
            for log,feed in feeds.items():
                channel=session_info(log)[1]
                feed.read(log,ROOT,channel)
                intents.extend(write_risks.intent(e,paths,family[log]+' · '+session_info(log)[1][-8:],
                               'codex:'+session_info(log)[1]) for e,paths in feed.writes)
                meta=dict(agent=family[log],role=feed.role,sessionKey=sessions[log],channel=channel)
                backlog.extend(dict(e,**meta) for e in feed.archive)
                feed.archive.clear()
                for event in feed.events:
                    item = dict(event, **meta, sessionTokens=feed.tokens)
                    paths = event.get('patchFiles') or (
                        [event['file']] if event.get('file') and
                        event.get('label') in ('Yêu cầu sửa tệp', 'Yêu cầu ghi tệp') else [])
                    if event.get('task') and paths:
                        confirmed = confirmed_files(ROOT, meta['channel'], event['task'])
                        item['confirmedFiles'] = [path for path in paths if path in confirmed]
                    events.append(item)
                patches.extend((*entry,family[log],meta["channel"]) for entry in feed.patches)
            events.sort(key=lambda e:e.get('time') or '',reverse=True)
            correlate(waiting,patches)
            writes=editor_edits(ROOT,editor_waiting,fingerprints)
            agents=list(family.values())
            claude={log:claude.get(log) or ClaudeFeed() for log in claude_logs(ROOT)}
            for log,reader in claude.items():
                reader.read(log,ROOT)
                if reader.events:
                    label='Claude Code · '+log.stem[-8:]
                    intents.extend(write_risks.intent(e,paths,label,'claude:'+log.stem) for e,paths in reader.writes)
                    agents.append(label)
                    events.extend(dict(e,agent=label,sessionKey=log.stem) for e in reader.events)
                    backlog.extend(dict(e,agent=label,sessionKey=log.stem) for e in reader.archive)
                    reader.archive.clear()
            for event in agy_live.events(ROOT):
                if event['agent'] not in agents:
                    agents.append(event['agent'])
                events.append(event)
            for event in writes:
                try:
                    relative=Path(event['path']).resolve().relative_to(ROOT.resolve()).as_posix()
                    source=event['agent']
                    if source not in agents:
                        agents.append(source)
                    events.append(dict(agent=source,id=event['digest']+str(event['time']),file=relative,
                        state='Đã phản hồi',label='Đã lưu tệp',task=event.get('task'),
                        time=datetime.fromtimestamp(event['time']).astimezone().isoformat()))
                except (KeyError,ValueError,TypeError,OSError):
                    continue
            for edit in recent:
                if edit.get('agent') and edit['agent'] not in agents:
                    agents.append(edit['agent'])
            task_sources={}
            for event in events:
                if event.get('sessionKey') and event.get('task'):
                    task_sources.setdefault((event.get('agent'),event['task']),set()).add(event['sessionKey'])
            for edit in [*new_edits,*recent]:
                keys=task_sources.get((edit.get('agent'),edit.get('task')),set())
                if len(keys)>1 or keys and edit.get('sessionKey') and edit['sessionKey'] not in keys:
                    mark_ambiguous(edit)
                elif len(keys)==1 and not edit.get('ambiguous'):
                    edit.setdefault('sessionKey',next(iter(keys)))
            try:
                if history is None:
                    history=History(ROOT)
                runs=history.save([*backlog,*events],[*new_edits,*recent])
            except (sqlite3.Error,OSError):
                runs=None
                history=None
            events.sort(key=lambda e:datetime.fromisoformat(e['time']).timestamp() if e.get('time') else 0,reverse=True)
            # Keep at least the latest activity of every session on a busy project.
            seen=set()
            visible=[]
            for e in events:
                if len(visible)<80 or e['agent'] not in seen:
                    visible.append(e)
                    seen.add(e['agent'])
            parent = worktree_parent(ROOT)
            worktree_name = (ROOT.parent.name if ROOT.name == parent.name else ROOT.name) if parent else None
            project = dict(key=selected,root=str(ROOT),options={k:str(v[0]) for k,v in detected.items()},
                           worktrees=linked_worktrees(detected),worktreeName=worktree_name,
                           recorder=str(HOME/'trace_run.py'),prefix='' if MODULES==ROOT else 'backend/app/modules/',auto=requested is None,**git)
            current_thread = session_info(next(iter(family)))[1] if family else None
            if selection!=requested:continue
            snapshot = dict(index=index, functions=functions, project=project, chatThread=current_thread,
                            risks=write_risks.conflicts(intents,old_lines),
                            changes=[{k:v for k,v in c.items() if k!='sessionKey'} for c in recent],
                            events=[{k:v for k,v in e.items() if k not in ('sessionKey','channel')} for e in visible],
                            agents=agents,currentAgents=current_agents,history=history,runs=runs,
                            session=current_thread[-8:] if current_thread else None, updated=time.time())
            if initial_scan and os.getenv('LOCALAPPDATA'):
                try:
                    report=Path(os.environ['LOCALAPPDATA'])/'CodeBranch'/'startup.json'
                    report.write_text(json.dumps(dict(timestamp=time.time(),files=len(sources),
                        setupMs=round((scan_start-started)*1000),indexMs=round((indexed_at-scan_start)*1000),
                        historyMs=round((time.monotonic()-indexed_at)*1000))),encoding='utf8')
                except OSError:
                    pass
            failure = None
        except Exception as error:
            # One bad log line or an unreadable file must not stop live tracking for good.
            if not isinstance(error,OSError) and repr(error)!=failure:
                failure = repr(error)
                logging.getLogger('codebranch').exception('Lượt theo dõi gặp lỗi, sẽ thử lại')
        time.sleep(2)


def read_api(path):
    state = snapshot
    if not state:
        return 503, None
    if path == '/api/map':
        return 200, state['index']
    if path == '/api/project':
        return 200, state['project']
    if path == '/api/project-selection':
        project = state['project']
        return 200, {'key': project['key'], 'auto': project['auto']}
    if path == '/api/activity':
        return 200, dict(events=state['events'], changes=state['changes'], session=state['session'],agents=state['agents'],
                         currentAgents=state.get('currentAgents',[]),risks=state.get('risks',[]),
                         project=state['project']['key'], updated=state['updated'], version=state['index']['version'],runs=state.get('runs'))
    history_match = re.fullmatch(r'/api/history/([a-f0-9]{12})/([a-f0-9]{24})',path)
    if history_match:
        if history_match[1]!=state['project']['key'] or not state.get('history'):
            return 404,None
        run=state['history'].load(history_match[2])
        return (200,run) if run else (404,None)
    match = re.fullmatch(r'/api/explain/([a-f0-9]{16})/([0-9]{1,7})',path)
    if match:
        if match[1] != state['index']['version']:
            return 409, None
        position = int(match[2])
        if position < len(state['functions']):
            fn=state['functions'][position]
            return 200, fn if isinstance(fn,dict) else explain(fn)
    return 404, None


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        global requested
        host = self.headers.get('Host')
        if host not in (f'localhost:{PORT}', f'127.0.0.1:{PORT}') or self.headers.get('Origin') != 'http://'+host:
            return self.send_error(403)
        token = self.path.removeprefix('/api/select/')
        if not self.path.startswith('/api/select/') or token not in (*projects,'auto'):
            return self.send_error(404)
        requested = None if token=='auto' else token
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        if self.headers.get('Host') not in (f'127.0.0.1:{PORT}', f'localhost:{PORT}') or self.headers.get('Sec-Fetch-Site')=='cross-site':
            return self.send_error(403)
        state = snapshot
        mime = 'application/json'
        if self.path == '/':
            body = (HOME/'index.html').read_bytes()
            mime = 'text/html'
        elif self.path == '/app.js':
            body = (HOME/'app.js').read_bytes()
            mime = 'text/javascript'
        elif self.path in ('/flow.js','/flow.css'):
            body = (HOME/self.path[1:]).read_bytes()
            mime = 'text/javascript' if self.path.endswith('.js') else 'text/css'
        else:
            status, data = read_api(self.path)
            if status != 200:
                return self.send_error(status)
            body = json.dumps(data).encode()
        self.send_response(200)
        self.send_header('Content-Type',mime+'; charset=utf-8')
        self.send_header('Content-Length',str(len(body)))
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self,*args):
        pass


if __name__ == '__main__':
    httpd = ThreadingHTTPServer(('127.0.0.1',PORT),Handler)
    threading.Thread(target=watch,daemon=True).start()
    httpd.serve_forever()
