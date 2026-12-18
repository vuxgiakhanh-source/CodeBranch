"""Send Claude Code prompts in the selected workspace and read its transcript."""

import base64
import ctypes
from functools import lru_cache
import json
import os
from pathlib import Path
from queue import Empty, Queue
import shutil
import subprocess
from tempfile import TemporaryFile
from threading import Lock, Thread
from time import monotonic
from uuid import UUID, uuid4

from turn_results import rows, sessions


_lock = Lock()
_active = set()
_approvals = {}
_titles = {}
_transcripts = {}
_stops = {}
_TURN_SECONDS = 3600


def executable():
    name = 'claude.exe' if os.name == 'nt' else 'claude'
    candidates = [Path.home() / '.local' / 'bin' / name]
    found = shutil.which(name)
    if found:
        return found
    for editor in ('.antigravity-ide', '.vscode'):
        extensions = (Path.home() / editor / 'extensions').glob(
            f'anthropic.claude-code-*/resources/native-binary/{name}')
        candidates.extend(sorted(extensions, reverse=True))
    return next((str(path) for path in candidates if path.is_file()), None)


def session_open_elsewhere(thread):
    if os.name != 'nt':
        return False
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel.OpenProcess.restype = ctypes.c_void_p
    kernel.WaitForSingleObject.argtypes = (ctypes.c_void_p, ctypes.c_ulong)
    kernel.CloseHandle.argtypes = (ctypes.c_void_p,)
    for path in (Path.home() / '.claude' / 'sessions').glob('*.json'):
        try:
            record = json.loads(path.read_text(encoding='utf-8'))
            if record.get('sessionId') != thread:
                continue
            pid = int(path.stem)
        except (AttributeError, OSError, ValueError):
            continue
        if not 0 < pid <= 0xffffffff:
            continue
        handle = kernel.OpenProcess(0x100000, False, ctypes.c_ulong(pid))
        if handle:
            try:
                if kernel.WaitForSingleObject(handle, 0) == 258:
                    return True
            finally:
                kernel.CloseHandle(handle)
    return False


@lru_cache(maxsize=512)
def inside(cwd, root):
    # Claude records its current folder, which moves when a command changes directory.
    return Path(cwd).resolve().is_relative_to(root)


def tool_step(name, given):
    given = given if isinstance(given, dict) else {}
    target = next((given[key] for key in ('file_path', 'notebook_path', 'command', 'pattern', 'url', 'query',
                                          'description', 'path', 'skill')
                   if isinstance(given.get(key), str) and given[key].strip()), '')
    return {'name': str(name), 'target': ' '.join(target.split())[:200], 'state': 'running'}


def transcript(path, root, thread):
    stat = path.stat()
    key = (stat.st_mtime_ns, stat.st_size)
    cached = _transcripts.get(path)
    if cached and cached[0] == key:
        return cached[1]
    messages = read_transcript(path, root, thread)
    _transcripts.clear()
    _transcripts[path] = (key, messages)
    return messages


def read_transcript(path, root, thread):
    messages, seen, steps = [], set(), {}
    for row in rows(path):
        role, message = row.get('type'), row.get('message')
        queued = row.get('attachment') if role == 'attachment' else None
        # A message typed while Claude works is stored as an attachment of the running turn.
        if (isinstance(queued, dict) and queued.get('type') == 'queued_command'
                and (queued.get('origin') or {}).get('kind') == 'human'):
            role, message = 'user', {'content': queued.get('prompt')}
        if (role not in ('user', 'assistant') or row.get('sessionId') != thread
                or row.get('isSidechain') or row.get('isMeta') or row.get('isCompactSummary')
                or not row.get('uuid') or not row.get('cwd')
                or row['uuid'] in seen or not inside(row['cwd'], root)):
            continue
        seen.add(row['uuid'])
        content = (message or {}).get('content')
        images, tools = 0, []
        if isinstance(content, list):
            for part in content:
                if not isinstance(part, dict):
                    continue
                if part.get('type') == 'tool_use':
                    step = tool_step(part.get('name'), part.get('input'))
                    steps[part.get('id')] = step
                    tools.append(step)
                elif part.get('type') == 'tool_result' and part.get('tool_use_id') in steps:
                    steps[part['tool_use_id']]['state'] = 'failed' if part.get('is_error') else 'done'
            images = sum(isinstance(part, dict) and part.get('type') == 'image' for part in content)
            content = '\n'.join(part['text'] for part in content
                                if isinstance(part, dict) and part.get('type') == 'text'
                                and isinstance(part.get('text'), str))
        text = content if isinstance(content, str) else ''
        if tools and not text.strip() and messages and messages[-1]['role'] == 'assistant':
            messages[-1]['tools'].extend(tools)
        elif text.strip() or images or tools:
            messages.append({'id': row['uuid'], 'role': role, 'text': text, 'images': images, 'tools': tools})
    return messages[-150:]


def session_title(path):
    """The name Claude gave the session, or its first prompt."""
    try:
        stat = path.stat()
        key = (stat.st_mtime_ns, stat.st_size)
        cached = _titles.get(path)
        if cached and cached[0] == key:
            return cached[1]
        with path.open('rb') as stream:
            head = stream.read(65536)
            stream.seek(max(0, stat.st_size - 262144))
            tail = stream.read()
    except OSError:
        return ''
    title = ''
    for line in reversed(tail.splitlines()):
        if b'"ai-title"' not in line:
            continue
        try:
            row = json.loads(line)
        except ValueError:
            continue
        if row.get('type') == 'ai-title' and isinstance(row.get('aiTitle'), str):
            title = row['aiTitle']
            break
    for line in () if title else head.splitlines():
        try:
            row = json.loads(line)
        except ValueError:
            continue
        if not isinstance(row, dict) or row.get('type') != 'user' or row.get('isMeta') or row.get('isSidechain'):
            continue
        content = (row.get('message') or {}).get('content')
        texts = [content] if isinstance(content, str) else [
            part['text'] for part in content or () if isinstance(part, dict) and isinstance(part.get('text'), str)]
        # Rows that open with a tag are context added by the CLI or the editor.
        title = next((text for text in texts if text.strip() and not text.lstrip().startswith('<')), '')
        if title:
            break
    title = ' '.join(title.split())[:72]
    _titles[path] = (key, title)
    return title


def history(root, thread=None):
    root = Path(root).resolve()
    paths = sessions(root, 'claude')
    result = {'sessions': list(paths), 'titles': {name: session_title(path) for name, path in paths.items()},
              'messages': [], 'available': bool(executable())}
    if thread in paths:
        try:
            result['messages'] = transcript(paths[thread], root, thread)
        except OSError:
            result['error'] = 'Chưa đọc được nhật ký phiên Claude Code.'
    elif thread:
        result['error'] = 'Phiên Claude Code chưa có nhật ký trong dự án này.'
    return result


def image_blocks(files):
    formats = {'.png': ('image/png', b'\x89PNG\r\n\x1a\n'),
               '.jpg': ('image/jpeg', b'\xff\xd8\xff'), '.jpeg': ('image/jpeg', b'\xff\xd8\xff'),
               '.webp': ('image/webp', b'RIFF')}
    limit = 5 * 1024 * 1024
    if not isinstance(files, (list, tuple)) or len(files) > 4:
        raise ValueError
    for filename in files:
        path = Path(filename)
        kind = formats.get(path.suffix.lower())
        if not kind or not path.is_absolute() or not path.is_file():
            raise ValueError
        with path.open('rb') as stream:
            data = stream.read(limit + 1)
        media_type, magic = kind
        if len(data) > limit or not data.startswith(magic) or media_type == 'image/webp' and data[8:12] != b'WEBP':
            raise ValueError
        yield {'type': 'image', 'source': {'type': 'base64', 'media_type': media_type,
                                          'data': base64.b64encode(data).decode('ascii')}}


def approval(root, thread, decision=None, token=None):
    key = (Path(root).resolve(), thread)
    with _lock:
        requests = _approvals.get(key, {})
        pending = next(iter(requests.values()), None)
        if decision is None:
            return pending[0] if pending else None
        if not pending or token != pending[0]['token'] or decision not in ('allow', 'deny'):
            return False
        request, events = pending
        del requests[request['id']]
        events.put(('decision', (request, decision)))
        return True


def stop(root):
    """Ask the running turn to stop. Return whether there was one."""
    with _lock:
        events = _stops.get(Path(root).resolve())
    if not events:
        return False
    events.put(('stop', None))
    return True


def kill_tree(process):
    # Killing only the CLI would leave the commands it started running.
    if os.name == 'nt':
        subprocess.run(['taskkill', '/PID', str(process.pid), '/T', '/F'], capture_output=True, check=False,
                       creationflags=subprocess.CREATE_NO_WINDOW)
    if process.poll() is None:
        process.kill()


def run_approval_turn(args, root, thread, session, content, env):
    events = Queue()
    key = (root, thread)
    deadline = monotonic() + _TURN_SECONDS
    stopping = False
    with _lock:
        _stops[root] = events
    with TemporaryFile() as errors, subprocess.Popen(
        args, cwd=root, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=errors,
        encoding='utf-8', errors='replace', creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0),
    ) as process:
        def read_events():
            try:
                for raw in process.stdout:
                    try:
                        event = json.loads(raw)
                    except ValueError:
                        continue
                    if isinstance(event, dict):
                        events.put(('cli', event))
            finally:
                events.put(('eof', None))

        def write(message):
            process.stdin.write(json.dumps(message) + '\n')
            process.stdin.flush()

        def reply(request_id, response):
            write({'type': 'control_response', 'response': {
                'subtype': 'success', 'request_id': request_id, 'response': response}})

        reader = Thread(target=read_events, daemon=True)
        reader.start()
        result = {}
        try:
            write({'type': 'control_request', 'request_id': str(uuid4()),
                   'request': {'subtype': 'initialize', 'hooks': {}}})
            write({'type': 'user', 'message': {'role': 'user', 'content': content},
                   'parent_tool_use_id': None, 'session_id': session})
            while not result:
                remaining = deadline - monotonic()
                if remaining <= 0:
                    if stopping:
                        break
                    raise subprocess.TimeoutExpired(args, _TURN_SECONDS)
                try:
                    kind, event = events.get(timeout=remaining)
                except Empty:
                    continue
                if kind == 'eof':
                    break
                if kind == 'stop':
                    if not stopping:
                        stopping = True
                        deadline = min(deadline, monotonic() + 5)
                        write({'type': 'control_request', 'request_id': str(uuid4()),
                               'request': {'subtype': 'interrupt'}})
                    continue
                if kind == 'decision':
                    request, decision = event
                    response = {'behavior': decision}
                    if decision == 'allow':
                        response['updatedInput'] = request['input']
                    else:
                        response['message'] = 'Người dùng đã từ chối thao tác này.'
                    reply(request['id'], response)
                    continue
                event_type = event.get('type')
                if event_type == 'result':
                    result = event
                elif event_type == 'control_cancel_request':
                    with _lock:
                        _approvals.get(key, {}).pop(event.get('request_id'), None)
                elif event_type == 'control_request':
                    request = event.get('request') or {}
                    request_id = event.get('request_id')
                    if not isinstance(request_id, str):
                        continue
                    tool = request.get('tool_name')
                    tool_input = request.get('input')
                    if (request.get('subtype') != 'can_use_tool' or
                            not isinstance(tool, str) or not isinstance(tool_input, dict)):
                        reply(request_id, {'behavior': 'deny', 'message': 'CodeBranch không hỗ trợ yêu cầu này.'})
                        continue
                    with _lock:
                        _approvals.setdefault(key, {})[request_id] = (
                            {'id': request_id, 'token': str(uuid4()), 'tool': tool, 'input': tool_input}, events)
            if stopping:
                return 0, {'stopped': True}, ''
            process.stdin.close()
            exit_code = process.wait(timeout=max(1, min(10, deadline - monotonic())))
            errors.seek(0)
            return exit_code, result, errors.read(2048).decode('utf-8', errors='replace').strip()
        finally:
            with _lock:
                _approvals.pop(key, None)
                _stops.pop(root, None)
            if process.poll() is None:
                kill_tree(process)
            reader.join(timeout=2)


def send(root, thread, prompt, files=(), *, model='', permission_mode='default'):
    if model not in ('', 'sonnet', 'opus', 'haiku', 'fable'):
        return {'error': 'Model Claude Code không hợp lệ. Tin chưa gửi.'}
    if permission_mode not in ('default', 'plan', 'acceptEdits', 'dontAsk'):
        return {'error': 'Chế độ quyền Claude Code không hợp lệ. Tin chưa gửi.'}
    if not isinstance(prompt, str) or not 0 < len(prompt.strip()) <= 4000:
        return {'error': 'Tin nhắn cần có từ 1 đến 4000 ký tự.'}
    root = Path(root).resolve()
    if thread is not None:
        try:
            valid = str(UUID(thread)) == thread and thread in sessions(root, 'claude')
        except (ValueError, TypeError, AttributeError):
            valid = False
        if not valid:
            return {'error': 'Phiên Claude Code không thuộc dự án đang chọn. Tin chưa gửi.'}
        if session_open_elsewhere(thread):
            return {'error': 'Phiên đang mở trong Claude Code bên ngoài. Hãy đóng phiên đó hoặc tạo phiên mới.'}
    binary = executable()
    if not binary:
        return {'error': 'Chưa tìm thấy Claude Code CLI. Tin chưa gửi.'}
    session = thread or str(uuid4())
    with _lock:
        if root in _active:
            return {'error': 'Claude Code đang xử lý một lượt trong dự án này. Tin chưa gửi.'}
        _active.add(root)
    try:
        args = [binary, '--print', '--permission-mode', permission_mode, '--permission-prompt-tool', 'stdio',
                '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
                '--resume' if thread else '--session-id', session]
        if model:
            args.extend(['--model', model])
        try:
            content = [{'type': 'text', 'text': prompt}, *image_blocks(files)]
        except (OSError, TypeError, ValueError):
            return {'error': 'Dùng tối đa 4 ảnh PNG, JPEG hoặc WebP, mỗi ảnh tối đa 5 MiB. Tin chưa gửi.'}
        env = os.environ.copy()
        env.pop('CLAUDECODE', None)
        exit_code, result, stderr = run_approval_turn(args, root, thread, session, content, env)
        if result.get('stopped'):
            return {'thread': session, 'stopped': True}
        if (exit_code or result.get('is_error') or result.get('session_id') != session
                or result.get('subtype') != 'success'):
            detail = result.get('result') or stderr
            return {'error': str(detail)[:700] or 'Claude Code chưa xác nhận kết quả. Hãy kiểm tra nhật ký phiên.',
                    'thread': session}
        return {'thread': session, 'response': result.get('result', ''),
                'denied': bool(result.get('permission_denials'))}
    except subprocess.TimeoutExpired:
        return {'error': 'Đã hết thời gian chờ Claude Code. Hãy xem nhật ký trước khi gửi lại.', 'thread': session}
    except OSError:
        return {'error': 'Không khởi động được Claude Code CLI. Tin chưa gửi.'}
    finally:
        with _lock:
            _active.remove(root)
