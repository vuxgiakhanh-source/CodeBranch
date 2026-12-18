"""Run interactive Codex turns over the app-server protocol."""

import json
import os
from pathlib import Path
import queue
import subprocess
import threading
import time
from uuid import uuid4


_lock = threading.Lock()
_active = {}


def file_approval(root, thread, decision=None, token=None):
    with _lock:
        state = _active.get((Path(root).resolve(), thread))
        if not state or not state.get('approval'):
            return None
        approval = state['approval']
        if decision is None:
            return approval
        if (decision not in ('accept', 'decline') or token != approval['token']
                or state.get('decision') or decision == 'accept' and not approval['canAccept']):
            return False
        state['decision'] = decision
        return True


def turn_error(error, fallback):
    message = error.get('message', '') if isinstance(error, dict) else ''
    if 'runtime provisioning service is unavailable' in str(message).casefold():
        return 'Môi trường chạy lệnh của Codex chưa khả dụng.'
    return fallback


def run_turn(codex, root, thread, message, model, images=()):
    base = Path(root).resolve()
    key = (base, thread)
    state = {}
    with _lock:
        if key in _active:
            return {'error': 'Cuộc trò chuyện đang xử lý một tin nhắn.'}
        _active[key] = state
    thread_id = thread
    turn_id = None
    sent = False
    command = [codex]
    if os.name == 'nt' and os.environ.get('CODEBRANCH_CODEX_MXC') == '1':
        command += ['-c', 'windows.sandbox=mxc']
    try:
        with subprocess.Popen([*command, 'app-server'], cwd=base, stdin=subprocess.PIPE,
                              stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                              text=True, encoding='utf-8', errors='replace', creationflags=subprocess.CREATE_NO_WINDOW,
                              env={**os.environ, 'CODEX_INTERNAL_ORIGINATOR_OVERRIDE': 'CodeBranch'}) as process:
            incoming = queue.Queue()

            def read():
                try:
                    for line in process.stdout:
                        try:
                            event = json.loads(line)
                        except ValueError:
                            continue
                        if isinstance(event, dict):
                            incoming.put(event)
                finally:
                    incoming.put(None)

            threading.Thread(target=read, daemon=True).start()

            def send(payload):
                process.stdin.write(json.dumps(payload) + '\n')
                process.stdin.flush()

            def rpc(request_id, method, params):
                send(dict(id=request_id, method=method, params=params))

            def receive(timeout):
                event = incoming.get(timeout=timeout)
                if event is None:
                    raise RuntimeError('Codex disconnected')
                return event

            class SetupRejected(Exception):
                pass

            def result(request_id, phase):
                expires = time.monotonic() + 30
                while time.monotonic() < expires:
                    event = receive(max(.01, expires-time.monotonic()))
                    if event.get('id') == request_id and 'method' not in event:
                        if 'error' in event:
                            error = event['error']
                            message = ' '.join(str(error.get('message') or '').split())[:280] if isinstance(error, dict) else ''
                            fallback = f'{phase}: {message}' if message else phase + '.'
                            raise SetupRejected(turn_error(error, fallback))
                        return event['result']
                raise queue.Empty()

            try:
                rpc(0, 'initialize', {'clientInfo': {'name': 'codebranch', 'title': 'CodeBranch', 'version': '0.1.0'}})
                result(0, 'Codex từ chối khởi tạo kết nối')
                send({'method': 'initialized', 'params': {}})
                params = {'cwd': str(base), **({'model': model} if model else {})}
                if thread:
                    params['threadId'] = thread
                rpc(1, 'thread/resume' if thread else 'thread/start', params)
                thread_id = result(1, 'Codex không mở được cuộc trò chuyện')['thread']['id']
                if thread and thread != thread_id:
                    raise RuntimeError('Wrong thread')
                inputs = [{'type': 'text', 'text': message}]
                inputs.extend({'type': 'localImage', 'path': str(path)} for path in images)
                rpc(2, 'turn/start', {'threadId': thread_id, 'input': inputs})
                sent = True
                patches = {}
                expires = time.monotonic() + 1800
                while time.monotonic() < expires:
                    event = receive(max(.01, expires-time.monotonic()))
                    if event.get('id') == 2 and 'method' not in event:
                        if 'error' in event:
                            return {'threadId': thread_id, 'completed': False, 'sent': False,
                                    'error': turn_error(event['error'], 'Codex từ chối bắt đầu lượt.')}
                        turn_id = event['result']['turn']['id']
                        continue
                    method = event.get('method')
                    params = event.get('params', {})
                    if method == 'turn/started' and params.get('threadId') == thread_id and not turn_id:
                        turn_id = params['turn']['id']
                    same_turn = params.get('threadId') == thread_id and params.get('turnId') == turn_id
                    if method == 'item/started' and same_turn:
                        item = params.get('item', {})
                        if item.get('type') == 'fileChange':
                            patches[item['id']] = item.get('changes', [])
                    if method == 'turn/completed' and params.get('threadId') == thread_id:
                        finished = params['turn']
                        if finished['id'] == turn_id:
                            completed = finished['status'] == 'completed'
                            response = {'threadId': thread_id, 'turnId': turn_id, 'completed': completed, 'sent': True}
                            if not completed:
                                response['error'] = turn_error(finished.get('error'),
                                    'Codex đã nhận tin nhưng lượt kết thúc sớm. Xem trạng thái trong cuộc trò chuyện.')
                            return response
                    if method and 'id' in event:
                        request_id = event['id']
                        if method != 'item/fileChange/requestApproval' or not same_turn:
                            send({'id': request_id, 'error': {'code': -32601,
                                  'message': 'CodeBranch only supports approval for file changes in this turn'}})
                            continue
                        changes = []
                        for change in patches.get(params.get('itemId'), []):
                            path = Path(change['path'])
                            diff = change.get('diff')
                            if not diff or len(diff) > 50_000 or not (base / path).resolve().is_relative_to(base):
                                changes.clear()
                                break
                            changes.append({'path': (base / path).resolve().relative_to(base).as_posix(),
                                            'diff': diff})
                        with _lock:
                            state['approval'] = {'token': uuid4().hex, 'changes': changes,
                                                 'canAccept': bool(changes), 'reason': params.get('reason')}
                            state['decision'] = None
                        until = time.monotonic() + 300
                        decision = None
                        while not decision and time.monotonic() < until and process.poll() is None:
                            with _lock:
                                decision = state['decision']
                            if not decision:
                                time.sleep(.15)
                        with _lock:
                            state.pop('approval', None)
                        send({'id': request_id, 'result': {'decision': decision or 'decline'}})
            except SetupRejected as error:
                return {'threadId': thread_id, 'completed': False, 'sent': False, 'error': str(error)}
            finally:
                if process.poll() is None:
                    process.terminate()
    except (OSError, ValueError, RuntimeError, queue.Empty, KeyError):
        pass
    finally:
        with _lock:
            _active.pop(key, None)
    return {'threadId': thread_id, 'completed': False, 'sent': sent,
            'error': 'Mất kết nối với lượt Codex. Hãy kiểm tra phiên trước khi gửi lại.'}
