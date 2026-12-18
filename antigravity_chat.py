"""Run Antigravity CLI turns in an explicitly selected workspace."""

import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import subprocess
import threading
import tempfile
import agy_live
from contextlib import closing
from uuid import UUID

from turn_results import rows as log_rows, sessions as log_sessions


_ide_logs = {}


def executable():
    if os.name == 'nt':
        local = Path(os.environ['LOCALAPPDATA']) / 'agy' / 'bin' / 'agy.exe'
        if local.is_file():
            return str(local)
        return shutil.which('agy.exe')
    return shutil.which('agy')


def run_cli(binary, root, args, timeout, prompt='', observer=None):
    if observer is not None:
        # Observe events as they arrive. ACTIVE may arrive after the write.
        command=[binary,*args]
        with tempfile.TemporaryFile() as errors, subprocess.Popen(
                command,cwd=root,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=errors,
                encoding='utf-8',errors='replace',creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0)) as proc:
            expired=threading.Event()
            def cancel():
                expired.set()
                proc.kill()
            timer=threading.Timer(timeout,cancel)
            timer.start()
            lines=[]
            try:
                proc.stdin.write(prompt)
                proc.stdin.close()
                for line in proc.stdout:
                    lines.append(line)
                    try:
                        observer.update(json.loads(line))
                    except (AttributeError,ValueError,TypeError,KeyError,OSError):
                        continue
                proc.wait()
                if expired.is_set():
                    raise subprocess.TimeoutExpired(command,timeout)
            finally:
                timer.cancel()
                if proc.poll() is None:
                    proc.kill()
            errors.seek(0)
            return subprocess.CompletedProcess(command,proc.returncode,''.join(lines),errors.read(4800).decode('utf8','replace'))
    return subprocess.run(
        [binary, *args], cwd=root, input=prompt, capture_output=True,
        encoding='utf-8', errors='replace', timeout=timeout, check=False,
        creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0),
    )


def open_store(root):
    storage = Path(os.environ['LOCALAPPDATA']) / 'CodeBranch' / 'antigravity-chat'
    storage.mkdir(parents=True, exist_ok=True)
    workspace = os.path.normcase(str(Path(root).resolve()))
    key = hashlib.sha256(workspace.encode('utf-8')).hexdigest()
    db = sqlite3.connect(storage / (key + '.sqlite3'))
    db.execute('''CREATE TABLE IF NOT EXISTS turns (
        id INTEGER PRIMARY KEY, thread TEXT NOT NULL, prompt TEXT NOT NULL,
        response TEXT NOT NULL, model TEXT NOT NULL
    )''')
    db.execute('CREATE TABLE IF NOT EXISTS reviews (turn_id INTEGER PRIMARY KEY, data TEXT NOT NULL)')
    return db


def stored_review(root, thread, target):
    with closing(open_store(root)) as db:
        row = db.execute('''SELECT reviews.data FROM turns LEFT JOIN reviews ON turns.id=reviews.turn_id
                            WHERE thread=? AND CAST(turns.id AS TEXT)=?''', (thread, target)).fetchone()
    if row:
        return json.loads(row[0]) if row[0] else dict(linked=True, legacy=True)


def history(root):
    with closing(open_store(root)) as db:
        rows = db.execute('SELECT id, thread, prompt, response, model FROM turns ORDER BY id')
        sessions = {}
        for key, thread, prompt, response, model in rows:
            # Order sessions by their latest turn, even when an older thread is resumed.
            session = sessions.pop(thread, {'id': thread, 'title': ' '.join(prompt.split())[:72], 'turns': []})
            sessions[thread] = session
            session['turns'].append({'id': str(key), 'prompt': prompt, 'response': response, 'model': model})
    return list(reversed(list(sessions.values())))


def read_ide_log(path):
    """Turn one read-only Antigravity IDE log into chat messages."""
    stat = path.stat()
    key = (stat.st_mtime_ns, stat.st_size)
    cached = _ide_logs.get(path)
    if cached and cached[0] == key:
        return cached[1]
    messages = []
    for index, row in enumerate(log_rows(path)):
        kind, content = row.get('type'), row.get('content')
        content = content if isinstance(content, str) else ''
        if kind == 'USER_INPUT':
            match = re.match(r'\s*<USER_REQUEST>(.*?)</USER_REQUEST>', content, re.S)
            text = (match[1] if match else content).strip()
            if text:
                messages.append({'id': str(index), 'turn': str(row['step_index']) if type(row.get('step_index')) is int else None,
                                 'role': 'user', 'text': text, 'tools': []})
        elif kind == 'PLANNER_RESPONSE':
            tools = []
            for call in row.get('tool_calls') or ():
                if not isinstance(call, dict):
                    continue
                args = call.get('args') if isinstance(call.get('args'), dict) else {}
                target = next((args[name] for name in ('CommandLine', 'Path', 'TargetFile', 'AbsolutePath', 'Query',
                                                       'SearchPath', 'DirectoryPath', 'Url', 'focus', 'toolSummary')
                               if isinstance(args.get(name), str) and args[name].strip()), '')
                tools.append({'name': str(call.get('name') or 'Công cụ'),
                              'target': ' '.join(target.split()).strip('"')[:200], 'state': 'reported'})
            if tools and not content.strip() and messages and messages[-1]['role'] == 'assistant':
                messages[-1]['tools'].extend(tools)
            elif content.strip() or tools:
                messages.append({'id': str(index), 'role': 'assistant', 'text': content.strip(), 'tools': tools})
    _ide_logs[path] = (key, messages)
    return messages


def ide_history(root, thread=None):
    try:
        paths = log_sessions(root, 'antigravity')
    except (OSError, ValueError, TypeError, AttributeError, sqlite3.Error):
        return {'error': 'Không đọc được nhật ký Antigravity IDE.'}
    result = {'sessions': [], 'messages': []}
    for name, path in paths.items():
        try:
            messages = read_ide_log(path)
        except OSError:
            continue
        prompt = next((item['text'] for item in messages if item['role'] == 'user'), None)
        # Logs without a user prompt belong to helper agents, not to a chat.
        if prompt is None:
            continue
        result['sessions'].append({'id': name, 'title': ' '.join(prompt.split())[:72]})
        if name == thread:
            result['messages'] = messages[-150:]
    return result


def models(root):
    binary = executable()
    if not binary:
        return {'error': 'Chưa tìm thấy Antigravity CLI (agy).'}
    try:
        result = run_cli(binary, root, ['models'], 20)
    except (OSError, subprocess.TimeoutExpired):
        return {'error': 'Không khởi động được Antigravity CLI để lấy danh sách model.'}
    if result.returncode:
        return {'error': 'Không tải được model. Hãy kiểm tra trạng thái đăng nhập của agy.'}
    lines = re.sub(r'\x1b\[[0-?]*[ -/]*[@-~]', '', result.stdout).splitlines()
    options = {}
    for line in lines:
        model, separator, label = line.strip().partition('\t')
        if separator and re.fullmatch(r'[\w.-]+', model) and label.strip():
            options[model] = {'id': model, 'label': label.strip()}
    if not options:
        return {'error': 'Antigravity CLI chưa trả về danh sách model. Hãy kiểm tra agy login.'}
    return {'models': list(options.values())}


def send(root, thread, prompt, model):
    if not isinstance(prompt, str) or not prompt.strip() or len(prompt) > 4000:
        return {'error': 'Tin nhắn cần có từ 1 đến 4000 ký tự.'}
    if not isinstance(model, str) or len(model) > 160 or any(ord(c) < 32 for c in model):
        return {'error': 'Model Antigravity không hợp lệ.'}
    if thread is not None and (not isinstance(thread, str) or
                              not any(item['id'] == thread for item in history(root))):
        return {'error': 'Phiên Antigravity không thuộc thư mục đang chọn.'}
    binary = executable()
    if not binary:
        return {'error': 'Chưa tìm thấy Antigravity CLI (agy).'}
    args = ['--input-format', 'stream-json', '--output-format', 'stream-json',
            '--disable-slash-commands', '--print-timeout', '10m']
    if thread:
        args.extend(['--conversation', thread])
    if model:
        args.append('--model=' + model)
    message = json.dumps({'event': 'user', 'message': {'content': prompt}}) + '\n'
    observer=agy_live.Observer(root,thread)
    try:
        result = run_cli(binary, root, args, 620, message,observer)
    except subprocess.TimeoutExpired:
        observer.finish(False)
        return {'error': 'Đã hết thời gian chờ Antigravity. Chưa xác nhận kết quả của lượt này.'}
    except OSError:
        observer.finish(False)
        return {'error': 'Không khởi động được Antigravity CLI.'}

    terminal = {}
    events = []
    for line in result.stdout.splitlines():
        try:
            event = json.loads(line)
        except ValueError:
            continue
        if isinstance(event, dict) and event.get('event') == 'step_update':
            events.append(event)
        if isinstance(event, dict) and event.get('event') == 'result' and isinstance(event.get('result'), dict):
            terminal = event['result']
    observer.finish(not result.returncode and terminal.get('status')=='SUCCESS' and
                    terminal.get('conversation_id')==observer.sid)
    if result.returncode or terminal.get('status') != 'SUCCESS':
        detail = str(terminal.get('error') or result.stderr).strip()[:1200]
        return {'error': detail or 'Antigravity CLI chưa trả về kết quả. Hãy kiểm tra agy login.'}
    try:
        conversation = str(UUID(terminal.get('conversation_id', '')))
    except (AttributeError, ValueError, TypeError):
        return {'error': 'Antigravity CLI trả về mã phiên không hợp lệ.'}
    response = terminal.get('response')
    if (thread and thread != conversation) or not isinstance(response, str) or not response.strip():
        return {'error': 'Không xác nhận được phản hồi Antigravity cho phiên này.'}
    from turn_review import cli_review
    try:
        data = cli_review(events, Path(root).resolve(), conversation,observer.captured)
    except (ValueError, TypeError, AttributeError, KeyError):
        data = dict(linked=False)
    with closing(open_store(root)) as db, db:
        key = db.execute('INSERT INTO turns (thread, prompt, response, model) VALUES (?, ?, ?, ?)',
                         (conversation, prompt, response, model)).lastrowid
        db.execute('INSERT INTO reviews VALUES (?, ?)', (key, json.dumps(data)))
    from write_risks import note_cli
    note_cli(root,conversation,key,data)
    return {'thread': conversation, 'turn': {'id': str(key), 'prompt': prompt, 'response': response, 'model': model}}
