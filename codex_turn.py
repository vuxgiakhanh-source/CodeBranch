"""Run interactive Codex turns over the app-server protocol."""

from contextlib import contextmanager
import json
import os
from pathlib import Path
import queue
import subprocess
import threading
import time
from uuid import uuid4


_shared_url = os.environ.pop('CODEBRANCH_SHARED_URL', None)


@contextmanager
def _connection(command, base):
    if _shared_url:
        import re
        from websockets.sync.client import connect
        from websockets.exceptions import WebSocketException
        if not re.fullmatch(r'ws://127[.]0[.]0[.]1:[0-9]+/[A-Za-z0-9_-]{43}', _shared_url):
            raise ValueError('Invalid local Codex endpoint')
        try:
            with connect(_shared_url, proxy=None, compression=None, max_size=None) as ws:
                def frames():
                    try:
                        yield from ws
                    except WebSocketException:
                        return
                yield frames(), ws.send, lambda: ws.close_code is None
        except WebSocketException as error:
            raise RuntimeError('Shared Codex disconnected') from error
        return
    with subprocess.Popen([*command, 'app-server'], cwd=base, stdin=subprocess.PIPE,
                              stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                              text=True, encoding='utf-8', errors='replace', creationflags=subprocess.CREATE_NO_WINDOW,
                              env={**os.environ, 'CODEX_INTERNAL_ORIGINATOR_OVERRIDE': 'CodeBranch'}) as process:
        def write(line):
            process.stdin.write(line + '\n')
            process.stdin.flush()
        try:
            yield process.stdout, write, lambda: process.poll() is None
        finally:
            if process.poll() is None:
                process.terminate()


_lock = threading.Lock()
_active = {}


def response_preview(root, thread):
    with _lock:
        state = _active.get((Path(root).resolve(), thread), {})
        return {**(state.get('preview') or {}), 'canStop': bool(state.get('turn') and not state.get('stop'))}


def interrupt_turn(root, thread):
    with _lock:
        state = _active.get((Path(root).resolve(), thread))
        if not state or not state.get('turn') or state.get('stop'):
            return False
        state['stop'] = 'requested'
        return True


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


def run_turn(codex, root, thread, message, model, images=(), *, effort=''):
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
        with _connection(command, base) as (lines, write, alive):
            incoming = queue.Queue()

            def read():
                try:
                    for line in lines:
                        try:
                            event = json.loads(line)
                        except ValueError:
                            continue
                        if isinstance(event, dict):
                            incoming.put(event)
                except (OSError, RuntimeError):
                    pass
                finally:
                    incoming.put(None)

            threading.Thread(target=read, daemon=True).start()

            def send(payload):
                write(json.dumps(payload))

            def rpc(request_id, method, params):
                send(dict(id=request_id, method=method, params=params))

            def receive(timeout):
                event = incoming.get(timeout=timeout)
                if event is None:
                    raise RuntimeError('Codex disconnected')
                return event

            class SetupRejected(Exception):
                pass

            class WriterBusy(SetupRejected):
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
                            if request_id == 1 and thread and 'already has an active writer' in message.casefold():
                                raise WriterBusy('Codex đang giữ phiên ở kết nối khác. Tin chưa gửi.')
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
                opened = result(1, 'Codex không mở được cuộc trò chuyện')['thread']
                if _shared_url:
                    if not opened.get('cwd') or Path(opened['cwd']).resolve() != base:
                        raise SetupRejected('Phiên Codex khác thư mục dự án. Tin chưa gửi.')
                    if (opened.get('status') or {}).get('type') == 'active':
                        raise SetupRejected('Phiên vừa bắt đầu lượt khác. Tin chưa gửi, đã giữ bản nháp.')
                thread_id = opened['id']
                if thread and thread != thread_id:
                    raise RuntimeError('Wrong thread')
                inputs = [{'type': 'text', 'text': message}] if message else []
                inputs.extend({'type': 'localImage', 'path': str(path)} for path in images)
                turn = {'threadId': thread_id, 'input': inputs}
                if model:
                    turn['model'] = model
                if effort:
                    turn['effort'] = effort
                rpc(2, 'turn/start', turn)
                sent = True
                patches = {}
                expires = time.monotonic() + 1800
                while time.monotonic() < expires:
                    with _lock:
                        stop = state.get('stop') == 'requested'
                        if stop:
                            state['stop'] = 'sent'
                    if stop:
                        rpc(3, 'turn/interrupt', {'threadId': thread_id, 'turnId': turn_id})
                    try:
                        event = receive(min(.2, max(.01, expires-time.monotonic())))
                    except queue.Empty:
                        continue
                    if event.get('id') == 3 and 'method' not in event:
                        if 'error' in event:
                            with _lock:
                                state.pop('stop', None)
                        continue
                    if event.get('id') == 2 and 'method' not in event:
                        if 'error' in event:
                            return {'threadId': thread_id, 'completed': False, 'sent': False,
                                    'error': turn_error(event['error'], 'Codex từ chối bắt đầu lượt.')}
                        turn_id = event['result']['turn']['id']
                        with _lock:
                            state['turn'] = turn_id
                        continue
                    method = event.get('method')
                    params = event.get('params', {})
                    if not _shared_url and method == 'turn/started' and params.get('threadId') == thread_id and not turn_id:
                        turn_id = params['turn']['id']
                    same_turn = bool(turn_id) and params.get('threadId') == thread_id and params.get('turnId') == turn_id
                    if method == 'item/agentMessage/delta' and same_turn:
                        item_id, delta = params.get('itemId'), params.get('delta')
                        if isinstance(item_id, str) and isinstance(delta, str):
                            with _lock:
                                previous = state.get('preview', {})
                                text = previous.get('text', '') if previous.get('item') == item_id else ''
                                state['preview'] = {'turn': turn_id, 'item': item_id, 'text': (text + delta)[-100000:]}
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
                    if _shared_url and (not same_turn or method != 'item/fileChange/requestApproval'):
                        continue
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
                        while not decision and time.monotonic() < until and alive():
                            with _lock:
                                decision = state['decision']
                            if not decision:
                                time.sleep(.15)
                        with _lock:
                            state.pop('approval', None)
                        send({'id': request_id, 'result': {'decision': decision or 'decline'}})
            except WriterBusy as error:
                return {'threadId': thread_id, 'completed': False, 'sent': False,
                        'writerBusy': True, 'error': str(error)}
            except SetupRejected as error:
                return {'threadId': thread_id, 'completed': False, 'sent': False, 'error': str(error)}
    except (OSError, ValueError, RuntimeError, queue.Empty, KeyError):
        pass
    finally:
        with _lock:
            _active.pop(key, None)
    return {'threadId': thread_id, 'completed': False, 'sent': sent,
            'error': 'Mất kết nối với lượt Codex. Hãy kiểm tra phiên trước khi gửi lại.'}
