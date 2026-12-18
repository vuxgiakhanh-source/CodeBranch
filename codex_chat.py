"""Desktop-only chat bridge backed by the local Codex CLI."""

import base64
from collections import OrderedDict
import json
import os
import sqlite3
from pathlib import Path
import queue
import re
import shutil
import subprocess
import threading
import time
from uuid import uuid4

from codex_turn import run_turn
from run_history import git_workspace
from turn_results import codex_runs

_image_sources = OrderedDict()
_completed_files = OrderedDict()


def _windows_app_codex():
    import winreg
    roots = []
    subkey = r'Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\Repository\Packages'
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, subkey) as key:
            idx = 0
            while True:
                try:
                    name = winreg.EnumKey(key, idx)
                    idx += 1
                except OSError:
                    break
                if not name.startswith('OpenAI.Codex_'):
                    continue
                try:
                    with winreg.OpenKey(key, name) as pkg:
                        folder, _ = winreg.QueryValueEx(pkg, 'PackageRootFolder')
                    roots.append((name, Path(folder) / 'app' / 'resources' / 'codex.exe'))
                except OSError:
                    continue
    except OSError:
        return []
    return [path for _, path in sorted(roots, reverse=True)]


def executable():
    """Return the Codex CLI executable from PATH or bundled app/extension installs."""
    found = shutil.which('codex')
    if found:
        return found
    if os.name != 'nt':
        return None
    candidates = list(_windows_app_codex())
    for editor in ('.antigravity-ide', '.vscode'):
        ext_dir = Path.home() / editor / 'extensions'
        if ext_dir.is_dir():
            candidates.extend(sorted(ext_dir.glob('openai.chatgpt-*/bin/windows-x86_64/codex.exe'), reverse=True))
    return next((str(path) for path in candidates if path.is_file()), None)


def confirmed_files(root, thread, turn):
    with _image_lock:
        return _completed_files.get((root, thread, turn), ())

_image_lock = threading.Lock()


def _request(codex, root, method, params, *, experimental=False):
    with subprocess.Popen(
        [codex, 'app-server'], cwd=root, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL, text=True, encoding='utf-8', errors='replace',
        creationflags=subprocess.CREATE_NO_WINDOW,
    ) as process:
        responses = queue.Queue()

        def read_responses():
            try:
                for line in process.stdout:
                    try:
                        response = json.loads(line)
                    except ValueError:
                        continue
                    if isinstance(response, dict) and 'id' in response:
                        responses.put(response)
            finally:
                responses.put(None)

        threading.Thread(target=read_responses, daemon=True).start()

        def send(method, params, request_id=None):
            payload = {'method': method, 'params': params}
            if request_id is not None:
                payload['id'] = request_id
            process.stdin.write(json.dumps(payload) + '\n')
            process.stdin.flush()

        def receive(request_id):
            deadline = time.monotonic() + 6
            while True:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    break
                response = responses.get(timeout=remaining)
                if response is None:
                    break
                if response.get('id') == request_id:
                    if 'error' in response:
                        break
                    return response['result']
            raise RuntimeError('Không đọc được lịch sử chat từ Codex.')

        try:
            init = {'clientInfo': {'name': 'codebranch', 'title': 'CodeBranch', 'version': '0.1.0'}}
            if experimental:
                init['capabilities'] = {'experimentalApi': True}
            send('initialize', init, 0)
            receive(0)
            send('initialized', {})
            send(method, params, 1)
            return receive(1)
        finally:
            if process.poll() is None:
                process.terminate()


def _history(codex, root, thread_id, models=False):
    if models:
        result = _request(codex, root, 'model/list', {'limit': 100})
        return {m['model']: {
            'name': m.get('displayName') or m['model'],
            'efforts': [item['reasoningEffort'] for item in m.get('supportedReasoningEfforts', [])
                        if item.get('reasoningEffort')],
            'default': m.get('defaultReasoningEffort'),
        } for m in result['data'] if not m.get('hidden')}
    return _request(codex, root, 'thread/turns/list',
        {'threadId': thread_id, 'limit': 12, 'sortDirection': 'desc', 'itemsView': 'full'})['data']


def _file_edits(root, turn):
    for item in (turn or {}).get('items', []):
        if item.get('type') != 'fileChange':
            continue
        status = item.get('status')
        visible = False
        for edit in item.get('changes', []):
            if not isinstance(edit.get('path'), str) or not edit['path']:
                continue
            try:
                file = (root / edit['path']).resolve().relative_to(root).as_posix()
            except (OSError, ValueError, RuntimeError):
                continue
            visible = True
            yield status, file, edit
        if not visible and status != 'completed':
            yield status, None, {}


def format_messages(turns, root=None, thread=None):
    messages = []
    sources = {}
    base = Path(root).resolve() if root is not None else None
    for turn in reversed(turns):
        turn_messages = []
        for item in turn['items']:
            images = []
            if item['type'] == 'userMessage':
                text = '\n'.join(part['text'] for part in item['content'] if part['type'] == 'text')
                role = 'user'
                for part in item['content']:
                    if part['type'] not in ('localImage', 'image'):
                        continue
                    source = part.get('path') if part['type'] == 'localImage' else part.get('url')
                    if not source and isinstance(part.get('image'), dict):
                        source = part['image'].get('url')
                    key = f"{item['id']}:{len(images)}"
                    if isinstance(source, str):
                        sources[key] = (part['type'], source)
                    images.append(key)
            elif item['type'] == 'agentMessage':
                text = item['text']
                if text.strip() == '<EXTERNAL SESSION IMPORTED>' or text.lstrip().startswith(('[external_agent_tool_call', '[external_agent_tool_result]')):
                    continue
                role = 'codex'
            else:
                continue
            if text.strip() or images:
                message = {'id': item['id'], 'role': role, 'text': text, 'turn': turn.get('id')}
                if images:
                    message['images'] = images
                turn_messages.append(message)
        if base is not None and turn.get('status') != 'inProgress':
            assistant = next((m for m in reversed(turn_messages) if m['role'] == 'codex'), None)
            prompt = next((m for m in turn_messages if m['role'] == 'user'), None)
            if assistant and prompt:
                counts = {}
                for status, file, edit in _file_edits(base, turn):
                    if status != 'completed':
                        continue
                    added, removed = counts.setdefault(file, [0, 0])
                    lines = (edit.get('diff') or '').splitlines()
                    if lines and lines[0].startswith('--- ') and lines[1:2] and lines[1].startswith('+++ '):
                        lines = lines[2:]
                    counts[file] = [added + sum(line.startswith('+') for line in lines),
                                    removed + sum(line.startswith('-') for line in lines)]
                if thread and turn.get('id') and counts:
                    with _image_lock:
                        key = (base, thread, turn['id'])
                        _completed_files[key] = tuple(counts)
                        _completed_files.move_to_end(key)
                        while len(_completed_files) > 128:
                            _completed_files.popitem(last=False)
                if counts:
                    assistant['changes'] = dict(prompt=prompt['text'], files=[
                        dict(path=file, added=pair[0], removed=pair[1]) for file, pair in sorted(counts.items())])
        runs = codex_runs(turn)
        if runs and thread and base and turn_messages:
            turn_messages[-1]['runs'] = runs
        messages.extend(turn_messages)
    if base is not None and thread:
        with _image_lock:
            key = (base, thread)
            _image_sources[key] = sources
            _image_sources.move_to_end(key)
            while len(_image_sources) > 12:
                _image_sources.popitem(last=False)
    return messages


def chat_image(root, thread, key):
    with _image_lock:
        reference = _image_sources.get((Path(root).resolve(), thread), {}).get(key)
    if not reference:
        return None
    kind, source = reference
    maximum = 10 * 1024 * 1024
    try:
        if kind == 'localImage':
            with Path(source).open('rb') as stream:
                data = stream.read(maximum + 1)
        else:
            header, _, encoded = source.partition(',')
            if header not in ('data:image/png;base64', 'data:image/jpeg;base64', 'data:image/webp;base64'):
                return None
            if len(encoded) > 4 * ((maximum + 2) // 3):
                return None
            data = base64.b64decode(encoded, validate=True)
    except (OSError, ValueError):
        return None
    if len(data) > maximum:
        return None
    mime = ('png' if data.startswith(b'\x89PNG\r\n\x1a\n') else
            'jpeg' if data.startswith(b'\xff\xd8\xff') else
            'webp' if data.startswith(b'RIFF') and data[8:12] == b'WEBP' else None)
    return f'data:image/{mime};base64,' + base64.b64encode(data).decode('ascii') if mime else None


def pending_messages(thread_id):
    # Optional local cache. Never edit Codex's queue or load other threads.
    path = Path(os.environ.get('CODEX_HOME') or Path.home()/'.codex') / 'queue_1.sqlite'
    try:
        db = sqlite3.connect(path.resolve().as_uri()+'?mode=ro', uri=True, timeout=.2)
        try:
            rows = db.execute('SELECT id,payload_json FROM queued_items WHERE thread_id=? ORDER BY queue_order', (thread_id,))
            result = []
            for key, raw in rows:
                parts = json.loads(raw)['UserInput']['content']
                text = '\n'.join(part['text'] for part in parts if part.get('type') == 'text')
                if text or any(part.get('type') in ('image','localImage') for part in parts):
                    result.append(dict(id=str(key), role='user', text=text or 'Ảnh đính kèm', pending=True))
            return result
        finally:
            db.close()
    except (sqlite3.Error, OSError, KeyError, ValueError, TypeError, AttributeError):
        return None


def read_chat(root, thread_id):
    try:
        codex = executable()
        if not codex:
            return {'error': 'Không tìm thấy Codex CLI trên máy.'}
        turns = _history(codex, root, thread_id)
        imported = any(i.get('text','').strip() == '<EXTERNAL SESSION IMPORTED>'
                       for t in turns for i in t['items'] if i['type']=='agentMessage')
        return dict(threadId=thread_id, messages=format_messages(turns, root, thread_id),
                    pending=pending_messages(thread_id), imported=imported, active=active_turn(thread_id))
    except (OSError, RuntimeError, queue.Empty, KeyError):
        return {'error': 'Không đọc được chat từ Codex. Bạn có thể mở cuộc trò chuyện trong ứng dụng Codex.'}


def command_details(root, thread, turn_id, command_id):
    """Read one command from the requested turn, without replaying it."""
    try:
        codex = executable()
        turns = _history(codex, root, thread) if codex else []
    except (OSError, RuntimeError, queue.Empty, KeyError):
        return {'error': 'Không đọc được chi tiết lệnh từ Codex.'}

    matches = [item for turn in turns if turn.get('id') == turn_id
               for item in turn['items']
               if item.get('type') == 'commandExecution' and item.get('id') == command_id]
    if len(matches) != 1:
        return {'error': 'Không tìm thấy lệnh trong đúng lượt Codex này.'}

    item = matches[0]
    command = item.get('command') or ''
    output = item.get('aggregatedOutput') or ''
    return dict(command=command[:8000], output=output[-12000:],
                commandTruncated=len(command) > 8000, outputTruncated=len(output) > 12000,
                exitCode=item.get('exitCode'), durationMs=item.get('durationMs'))


def prompt_changes(root, thread, turn_id, history=None, prefix=''):
    """Return write evidence from one exact Codex thread and turn."""
    from run_history import digest

    root = Path(root).resolve()
    files = {}
    turn = None
    try:
        codex = executable()
        if codex:
            turn = next((t for t in _history(codex, root, thread) if t.get('id') == turn_id), None)
    except (OSError, RuntimeError, queue.Empty, KeyError):
        pass

    attempts = {}
    for status, file, edit in _file_edits(root, turn):
        if status == 'completed':
            patch=dict(diff=edit.get('diff') or '', source='Codex')
            kind=edit.get('kind') or {}
            if not isinstance(kind,dict) or kind.get('type','update')!='update' or kind.get('move_path') or kind.get('movePath'):
                patch['unsupported']=True
            files.setdefault(file, []).append(patch)
        elif status in ('declined', 'failed', 'inProgress'):
            attempts[status,file] = dict(status=status,path=file)

    record = history.load(digest(history.project, thread, turn_id)) if history else None
    direct_files = set(files)
    for edit in reversed((record or {}).get('changes', [])):
        if edit.get('ambiguous') or edit.get('task') != turn_id or not edit.get('file'):
            continue
        file = prefix + edit['file']
        if file not in direct_files:
            files.setdefault(file, []).append(dict(diff=edit.get('diff') or '', source='CodeBranch',
                name=edit.get('name'), truncated=bool(edit.get('truncated'))))
    runs = codex_runs(turn) if turn else []
    tests = {run['id'] for run in runs if run['test']}
    last_test = last_edit = -1
    for index, item in enumerate((turn or {}).get('items', [])):
        if item.get('type') == 'commandExecution' and item.get('id') in tests:
            last_test = index
        if item.get('type') == 'fileChange' and item.get('status') == 'completed' and any(
                _file_edits(root, {'items': [item]})):
            last_edit = index
    requests = [item for item in (turn or {}).get('items', []) if item.get('type') == 'userMessage']
    request = '\n'.join(part.get('text','') for part in requests[0].get('content', [])
                         if part.get('type') == 'text') if len(requests) == 1 else ''
    return dict(linked=bool(turn or record), status=(turn or {}).get('status'), runs=runs, request=request,
                editedAfterTest=0 <= last_test < last_edit,
                attempts=list(attempts.values()), files=[dict(path=file, edits=files[file]) for file in sorted(files)])


def local_workspace(cwd):
    if cwd.startswith('\\\\?\\') and len(cwd)>6 and cwd[5]==':':
        cwd = cwd[4:]
    path = Path(cwd)
    if not path.is_absolute() or cwd.startswith('\\\\'):
        return None
    path = path.resolve()
    return (git_workspace(path) or path) if path.is_dir() else None


def project_threads(root, thread=None):
    path = Path(os.environ.get('CODEX_HOME') or Path.home()/'.codex') / 'state_5.sqlite'
    try:
        db = sqlite3.connect(path.resolve().as_uri()+'?mode=ro', uri=True, timeout=.2)
        try:
            rows = db.execute('''SELECT id,title,cwd FROM threads WHERE archived=0
                AND originator IN ('Codex Desktop','CodeBranch') AND agent_role IS NULL
                AND (id=? OR (? IS NULL AND cwd COLLATE NOCASE IN (?,?)))
                ORDER BY updated_at DESC LIMIT 20''', (thread,thread,str(root),'\\\\?\\' + str(root)))
            return {key: (title or 'Codex').splitlines()[0][:52] for key,title,cwd in rows
                    if thread is None or local_workspace(cwd)==Path(root).resolve()}
        finally:
            db.close()
    except (sqlite3.Error, OSError, ValueError, RuntimeError):
        return {}


def thread_workspace(thread):
    path = Path(os.environ.get('CODEX_HOME') or Path.home()/'.codex') / 'state_5.sqlite'
    try:
        db = sqlite3.connect(path.resolve().as_uri()+'?mode=ro', uri=True, timeout=.2)
        try:
            row = db.execute("""SELECT cwd FROM threads WHERE id=? AND archived=0
                AND originator IN ('Codex Desktop','CodeBranch') AND agent_role IS NULL""", (thread,)).fetchone()
        finally:
            db.close()
        if row and isinstance(row[0],str):
            return local_workspace(row[0])
    except (sqlite3.Error, OSError, ValueError, RuntimeError):
        pass
    return None


def available_models(root):
    try:
        codex = executable()
        return _history(codex, root, None, models=True) if codex else {}
    except (OSError, RuntimeError, TypeError, KeyError, queue.Empty):
        return {}


def _compose(message, files, *, allow_empty=False):
    if not isinstance(message, str) or (not allow_empty and not message.strip()) or len(message)>4000 or '\0' in message:
        return None
    if files:
        message += '\n\nTệp tham chiếu trên máy này:\n' + '\n'.join(str(f) for f in files)
    return message


def _validate_model(root, model, effort):
    if not isinstance(effort, str) or (effort and not model):
        return 'Hãy chọn model trước khi chọn mức suy luận.'
    if model:
        option = available_models(root).get(model)
        if not option:
            return 'Model không còn khả dụng. Mở lại Chat để cập nhật.'
        if effort and effort not in option['efforts']:
            return 'Model này không hỗ trợ mức suy luận đã chọn. Tin chưa gửi.'


def _queue_text(codex, root, thread, text):
    try:
        result = subprocess.run(
            [codex, 'queue', '--thread', thread, '--message=' + text, '--resume'],
            cwd=root, capture_output=True, timeout=30, creationflags=subprocess.CREATE_NO_WINDOW,
        )
    except (OSError, subprocess.TimeoutExpired):
        return {'error': 'Chưa xác nhận Codex đã xếp hàng. Kiểm tra lịch sử và hàng đợi trước khi gửi lại.'}
    if result.returncode:
        return {'error': 'Codex không xác nhận đã xếp hàng. Kiểm tra hàng đợi trước khi gửi lại.'}
    return {'threadId': thread, 'sent': True, 'completed': False, 'queued': True}


def _queue_images(codex, root, thread, text, images):
    message_id = str(uuid4())
    inputs = [{'type': 'text', 'text': text}] if text else []
    inputs.extend({'type': 'localImage', 'path': str(path)} for path in images)
    try:
        response = _request(codex, root, 'thread/queue/add', {
            'threadId': thread, 'clientUserMessageId': message_id, 'input': inputs,
        }, experimental=True)
        submission = response.get('queuedSubmission') if isinstance(response, dict) else None
        if isinstance(submission, dict) and submission.get('id') and submission.get('clientUserMessageId') == message_id:
            return {'threadId': thread, 'sent': True, 'completed': False, 'queued': True}
    except (OSError, RuntimeError, queue.Empty, KeyError):
        pass
    return {'error': 'Chưa xác nhận Codex đã xếp hàng tin kèm ảnh. Kiểm tra lịch sử và hàng đợi trước khi gửi lại.'}


def _split_attachments(files):
    images, references = [], []
    for file in files or ():
        if Path(file).suffix.lower() in ('.png', '.jpg', '.jpeg', '.webp'):
            images.append(file)
        else:
            references.append(file)
    return images, references


def _send_turn(codex, root, thread, message, model, files, effort=''):
    images, references = _split_attachments(files)
    text = _compose(message, references, allow_empty=bool(images))
    if effort:
        return run_turn(codex, root, thread, text, model, images, effort=effort)
    if images:
        return run_turn(codex, root, thread, text, model, images)
    return run_turn(codex, root, thread, text, model)


def start_conversation(root, message, model, files, *, effort=''):
    message = _compose(message, (), allow_empty=bool(_split_attachments(files)[0]))
    if message is None:
        return {'error': 'Nhập văn bản tối đa 4.000 ký tự hoặc đính kèm ảnh.'}
    codex = executable()
    if not codex:
        return {'error': 'Không tìm thấy Codex CLI trên máy.'}
    if error := _validate_model(root, model, effort):
        return {'error': error}
    return _send_turn(codex, root, None, message, model, files, effort)


def send_selection(root, thread, message, model, files, *, still_selected=None, effort=''):
    images, references = _split_attachments(files)
    message = _compose(message, (), allow_empty=bool(images))
    if message is None:
        return {'error': 'Nhập văn bản tối đa 4.000 ký tự hoặc đính kèm ảnh.'}
    codex = executable()
    if not codex:
        return {'error':'Không tìm thấy Codex CLI trên máy.'}
    if error := _validate_model(root, model, effort):
        return {'error': error}
    try:
        turns = _history(codex, root, thread)
        if any(i.get('text','').strip()=='<EXTERNAL SESSION IMPORTED>' for t in turns for i in t['items']):
            return {'error': 'Phiên nhập từ ngoài chỉ cho phép đọc.'}
        pending = pending_messages(thread) if images or still_selected is not None else []
        active = active_turn(thread)
        if (images and active) or pending:
            if still_selected is not None and not still_selected():
                return {'error': 'Dự án đã thay đổi. Tin chưa gửi.'}
            if not turns or pending is None:
                return {'error': 'Chưa xác minh được phiên hoặc hàng đợi. Tin chưa gửi.'}
            if any(not Path(path).is_file() for path in files or ()):
                return {'error': 'Một tệp đính kèm không còn khả dụng. Tin chưa gửi.'}
            text = _compose(message, references, allow_empty=bool(images))
            if images:
                return _queue_images(codex, root, thread, text, images)
            return _queue_text(codex, root, thread, text)
        if active:
            if still_selected is None:
                return {'error':'Codex đang xử lý lượt trước. Tin chưa gửi, đã giữ bản nháp.'}
            deadline = time.monotonic() + 1800
            while active_turn(thread):
                if not still_selected() or time.monotonic() >= deadline:
                    return {'error': 'Dừng chờ lượt trước. Tin chưa gửi, đã giữ bản nháp.'}
                time.sleep(.5)
            turns = _history(codex, root, thread)
        if still_selected is not None and not still_selected():
            return {'error': 'Dự án đã thay đổi. Tin chưa gửi.'}
        if not turns or turns[0].get('status') not in ('completed','interrupted','failed') or pending_messages(thread) != []:
            return {'error': 'Phiên đang bận hoặc chưa xác minh được hàng đợi. Hãy kiểm tra trong Codex.'}
        if any(not Path(file).is_file() for file in files or ()) and still_selected is not None:
            return {'error': 'Một tệp đã chọn không còn khả dụng. Tin chưa gửi.'}
        result = _send_turn(codex, root, thread, message, model, files, effort)
        if not result.get('writerBusy'):
            return result
        if still_selected is not None and not still_selected():
            return {'error': 'Dự án đã thay đổi. Tin chưa gửi.'}
        if pending_messages(thread) != []:
            return {'error': 'Hàng đợi vừa thay đổi hoặc chưa đọc được. Tin chưa gửi.'}
        images, references = _split_attachments(files)
        text = _compose(message, references, allow_empty=bool(images))
        if images:
            if any(not Path(path).is_file() for path in images):
                return {'error': 'Một ảnh đính kèm không còn khả dụng. Tin chưa gửi.'}
            return _queue_images(codex, root, thread, text, images)
        return _queue_text(codex, root, thread, text)
    except (OSError,RuntimeError,queue.Empty,KeyError):
        pass
    return {'error': 'Chưa xác nhận được kết quả. Kiểm tra phiên trong Codex trước khi gửi lại.'}


def chat_cursor(thread):
    # Capture the position BEFORE reading history so concurrent writes are seen.
    home = Path(os.environ.get('CODEX_HOME') or Path.home()/'.codex')
    try:
        db = sqlite3.connect((home/'state_5.sqlite').resolve().as_uri()+'?mode=ro', uri=True, timeout=.15)
        try:
            row = db.execute('SELECT rollout_path FROM threads WHERE id=?', (thread,)).fetchone()
        finally:
            db.close()
        if not row or not row[0]:
            return None
        path = Path(row[0])
        if path.suffix != '.jsonl' or not path.stem.endswith('-'+thread):
            return None
        return path
    except (sqlite3.Error, OSError):
        return None


def active_turn(thread):
    # A separate CLI reader can report "interrupted" for a live desktop turn.
    path = chat_cursor(thread)
    if not path:
        return False
    with path.open('rb') as stream:
        stream.seek(0,2)
        end=stream.tell()
        tail=b''
        while end:
            start=max(0,end-65536)
            stream.seek(start)
            rows=(stream.read(end-start)+tail).split(b'\n')
            tail=rows.pop(0) if start else b''
            for line in reversed(rows):
                if b'event_msg' not in line:
                    continue
                try:
                    event=json.loads(line)
                except (ValueError,UnicodeError):
                    continue
                if event.get('type')=='event_msg':
                    kind=event.get('payload',{}).get('type')
                    if kind in ('task_started','task_complete','turn_aborted'):
                        return kind=='task_started'
            end=start
    return False


def watch_chat(root, thread, previous=None):
    path = chat_cursor(thread)
    if not path:
        return read_chat(root, thread)
    try:
        for attempt in range(16):
            stat = path.stat()
            pending = pending_messages(thread)
            cursor = [str(stat.st_mtime_ns),stat.st_size,
                      None if pending is None else [i['id'] for i in pending]]
            if cursor != previous:
                data = read_chat(root,thread)
                if not data.get('error'):
                    data['cursor'] = cursor
                return data
            if attempt < 15:
                time.sleep(.15)
        return dict(unchanged=True,threadId=thread,cursor=cursor)
    except OSError:
        return read_chat(root,thread)
