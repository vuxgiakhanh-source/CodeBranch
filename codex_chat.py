"""Desktop-only chat bridge backed by the local Codex CLI."""

import json
import os
import sqlite3
from pathlib import Path
import queue
import shutil
import subprocess
import threading
import time


def _history(codex, root, thread_id, models=False):
    with subprocess.Popen(
        [codex, 'app-server'], cwd=root, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL, text=True, encoding='utf-8',
        creationflags=subprocess.CREATE_NO_WINDOW,
    ) as process:
        responses = queue.Queue()

        def read_responses():
            for line in process.stdout:
                try:
                    response = json.loads(line)
                except ValueError:
                    continue
                if isinstance(response, dict) and 'id' in response:
                    responses.put(response)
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
            send('initialize', {'clientInfo': {'name': 'codebranch', 'title': 'CodeBranch', 'version': '0.1.0'}}, 0)
            receive(0)
            send('initialized', {})
            if models:
                send('model/list', {'limit': 100}, 1)
                return {m['model']: m.get('displayName') or m['model'] for m in receive(1)['data'] if not m.get('hidden')}
            send('thread/turns/list', {'threadId': thread_id, 'limit': 12, 'sortDirection': 'desc', 'itemsView': 'full'}, 1)
            return receive(1)['data']
        finally:
            if process.poll() is None:
                process.terminate()


def format_messages(turns):
    messages = []
    for turn in reversed(turns):
        for item in turn['items']:
            if item['type'] == 'userMessage':
                text = '\n'.join(part['text'] for part in item['content'] if part['type'] == 'text')
                role = 'user'
            elif item['type'] == 'agentMessage':
                text = item['text']
                if text.strip() == '<EXTERNAL SESSION IMPORTED>' or text.lstrip().startswith(('[external_agent_tool_call', '[external_agent_tool_result]')):
                    continue
                role = 'codex' 
            else:
                continue
            if text.strip():
                messages.append({'id': item['id'], 'role': role, 'text': text, 'turn': turn.get('id')})
    return messages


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
                if text:
                    result.append(dict(id=str(key), role='user', text=text, pending=True))
            return result
        finally:
            db.close()
    except (sqlite3.Error, OSError, KeyError, ValueError, TypeError, AttributeError):
        return None


def read_chat(root, thread_id):
    try:
        codex = shutil.which('codex')
        if not codex:
            return {'error': 'Không tìm thấy Codex CLI trên máy.'}
        turns = _history(codex, root, thread_id)
        imported = any(i.get('text','').strip() == '<EXTERNAL SESSION IMPORTED>'
                       for t in turns for i in t['items'] if i['type']=='agentMessage')
        return dict(threadId=thread_id, messages=format_messages(turns),
                    pending=pending_messages(thread_id), imported=imported)
    except (OSError, RuntimeError, queue.Empty, KeyError):
        return {'error': 'Không đọc được chat từ Codex. Bạn có thể mở cuộc trò chuyện trong ứng dụng Codex.'}


def project_threads(root):
    path = Path(os.environ.get('CODEX_HOME') or Path.home()/'.codex') / 'state_5.sqlite'
    try:
        db = sqlite3.connect(path.resolve().as_uri()+'?mode=ro', uri=True, timeout=.2)
        try:
            rows = db.execute('''SELECT id,title FROM threads WHERE archived=0
                AND cwd COLLATE NOCASE IN (?,?) AND originator='Codex Desktop'
                AND agent_role IS NULL ORDER BY updated_at DESC LIMIT 20''', (str(root), '\\\\?\\' + str(root)))
            return {key: (title or 'Codex').splitlines()[0][:52] for key,title in rows}
        finally:
            db.close()
    except (sqlite3.Error, OSError):
        return {}


def available_models(root):
    try:
        return _history(shutil.which('codex'), root, None, models=True)
    except (OSError, RuntimeError, TypeError, KeyError, queue.Empty):
        return {}


def send_selection(root, thread, message, model, files):
    if not isinstance(message, str) or not message.strip() or len(message)>4000 or '\0' in message:
        return {'error': 'Nhập tin nhắn từ 1 đến 4.000 ký tự.'}
    if files:
        message += '\n\nTệp tham chiếu trên máy này:\n' + '\n'.join(str(f) for f in files)
    codex = shutil.which('codex')
    if not codex:
        return {'error':'Không tìm thấy Codex CLI trên máy.'}
    if model and model not in available_models(root):
        return {'error': 'Model không còn khả dụng. Mở lại Chat để cập nhật.'}
    try:
        turns = _history(codex, root, thread)
        if active_turn(thread):
            return {'error':'Codex đang xử lý lượt trước. Tin chưa gửi, đã giữ bản nháp.'}
        if not turns or turns[0].get('status') not in ('completed','interrupted','failed') or pending_messages(thread) != []:
            return {'error': 'Phiên đang bận hoặc chưa xác minh được hàng đợi. Hãy kiểm tra trong Codex.'}
        if any(i.get('text','').strip()=='<EXTERNAL SESSION IMPORTED>' for t in turns for i in t['items']):
            return {'error': 'Phiên nhập từ ngoài chỉ cho phép đọc.'}
        result = subprocess.run([codex,'exec','resume',*(['--model',model] if model else []),thread,'-'],
            input=message.encode('utf-8'), cwd=root, stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL, creationflags=subprocess.CREATE_NO_WINDOW)
        if result.returncode == 0:
            return {'completed': True}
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
