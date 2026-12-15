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


def _history(codex, root, thread_id):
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


def queue_message(root, thread_id, message):
    codex = shutil.which('codex')
    if not codex:
        return {'error': 'Không tìm thấy Codex CLI trên máy.'}
    if not isinstance(message, str) or not message.strip() or len(message) > 4000 or '\0' in message:
        return {'error': 'Nhập tin nhắn từ 1 đến 4.000 ký tự.'}
    pending = pending_messages(thread_id)
    if pending:
        return {'error': 'Đã có tin chờ xử lý. Mở phiên trong Codex để kiểm tra trước khi gửi thêm.'}
    try:
        completed = subprocess.run(
            [codex, 'queue', '--resume', '--thread', thread_id, '--message='+message], cwd=root,
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
            timeout=12, creationflags=subprocess.CREATE_NO_WINDOW,
        )
    except subprocess.TimeoutExpired:
        return {'error': 'Chưa xác nhận tin đã vào hàng đợi. Hãy kiểm tra trong Codex trước khi gửi lại.'}
    except OSError:
        return {'error': 'Không chạy được Codex CLI.'}
    if completed.returncode != 0:
        return {'error': 'Codex chưa nhận tin nhắn. Thử mở cuộc chat trong Codex rồi gửi lại.'}
    return {'queued': True, 'warning': bool(completed.stderr)}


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
