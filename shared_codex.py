"""Start both desktop clients against one local, authenticated Codex app-server."""
from contextlib import contextmanager
import hashlib
import os
from pathlib import Path
import secrets
import socket
import subprocess
import sys
import threading
import time

import psutil
from websockets.sync.client import connect
from websockets.sync.server import serve
from websockets.exceptions import WebSocketException

from codex_chat import _windows_app_codex


def client_processes(desktop):
    """Include Desktop's Node service and the Windows venv interpreter only."""
    for parent in psutil.Process().children():
        try:
            executable = Path(parent.exe())
            if executable == desktop:
                yield parent
                for child in parent.children():
                    if Path(child.exe()) != desktop:
                        continue
                    args = child.cmdline()
                    if ('--type=utility' in args and
                            '--utility-sub-type=node.mojom.NodeService' in args):
                        yield child
            elif executable in (Path(sys.executable), Path(sys._base_executable)):
                yield parent
                if executable != Path(sys._base_executable):
                    for child in parent.children():
                        if Path(child.exe()) == Path(sys._base_executable):
                            yield child
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            continue


@contextmanager
def shared_server(cli, ready=None):
    token = secrets.token_urlsafe(32)
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    url = f'ws://127.0.0.1:{port}'
    command = [cli, 'app-server', '--listen', url, '--ws-auth', 'capability-token',
               '--ws-token-sha256', hashlib.sha256(token.encode()).hexdigest()]
    with subprocess.Popen(command, creationflags=subprocess.CREATE_NO_WINDOW,
                          stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                          stderr=subprocess.DEVNULL) as process:
        try:
            owner = psutil.Process(process.pid)
            def listening():
                return process.poll() is None and any(
                    c.status == psutil.CONN_LISTEN and c.laddr == ('127.0.0.1', port)
                    for c in owner.net_connections(kind='tcp4'))

            for _ in range(100):
                if listening():
                    break
                if process.poll() is not None:
                    raise RuntimeError('Codex đã dừng khi khởi động.')
                time.sleep(.1)
            else:
                raise RuntimeError('Codex chưa sẵn sàng.')

            # Desktop accepts a WebSocket URL but cannot set the CLI bearer header.
            # Each client gets an independent upstream connection and RPC id space.
            path = '/' + secrets.token_urlsafe(32)
            def trusted(client):
                # Only the two clients launched here may use the relay, even if
                # a child process inherits Desktop's WebSocket URL.
                desktop = Path(cli).parent.parent / 'ChatGPT.exe'
                for child in client_processes(desktop):
                    try:
                        if any(c.laddr == client.remote_address and c.raddr == client.local_address
                               for c in child.net_connections(kind='tcp4')):
                            return True
                    except (psutil.NoSuchProcess, psutil.AccessDenied):
                        continue
                return False

            def check(client, request):
                if not secrets.compare_digest(request.path, path) or not listening() or not trusted(client):
                    return client.respond(403, 'Forbidden')

            def relay(client):
                def copy(src, dest):
                    try:
                        for frame in src:
                            dest.send(frame)
                    except (OSError, WebSocketException):
                        pass
                    finally:
                        dest.close()
                with connect(url, proxy=None, compression=None, max_size=None,
                             additional_headers={'Authorization': 'Bearer ' + token}) as upstream:
                    if ready is not None:
                        ready.set()
                    threading.Thread(target=copy, args=(upstream, client), daemon=True).start()
                    copy(client, upstream)

            with serve(relay, '127.0.0.1', 0, process_request=check, origins=[None],
                       compression=None, max_size=None) as server:
                threading.Thread(target=server.serve_forever, daemon=True).start()
                yield f'ws://127.0.0.1:{server.socket.getsockname()[1]}{path}'
        finally:
            if process.poll() is None:
                process.terminate()


def running_clients(desktop, root):
    names = set()
    for proc in psutil.process_iter(['exe']):
        exe = Path(proc.info['exe'] or '')
        if exe == desktop:
            names.add('ChatGPT / Codex Desktop')
        elif exe.name.lower() in ('pythonw.exe', 'python.exe'):
            try:
                args = proc.cmdline()
                if (len(args) > 1 and Path(args[1]).name == 'desktop.py'
                        and (Path(proc.cwd()) / args[1]).resolve() == root / 'desktop.py'):
                    names.add('CodeBranch')
            except (psutil.NoSuchProcess, psutil.AccessDenied, OSError):
                continue
    return sorted(names)


def wait_for_exit(desktop, root):
    """Keep the launcher alive while the user saves work and quits both apps."""
    if not running_clients(desktop, root):
        return True
    import tkinter as tk
    view = tk.Tk()
    view.title('CodeBranch + Codex')
    view.resizable(False, False)
    view.configure(bg='white')
    view.iconbitmap(str(root / 'CodeBranch.ico'))
    def label(text, font, color):
        item = tk.Label(view, text=text, font=font, fg=color, bg='white', justify='left')
        item.pack(anchor='w', padx=22, pady=(12, 0))
        return item
    status = label('', ('Segoe UI', 12, 'bold'), '#1e3554')
    label('Lưu công việc rồi thoát ứng dụng còn mở.\n'
          'Với ChatGPT, chọn Quit (Thoát) ở khay hệ thống.\n'
          'Hai ứng dụng sẽ tự mở lại và dùng chung kết nối.',
          ('Segoe UI', 10), '#445672')
    tk.Button(view, text='Hủy mở chung', command=view.destroy, font=('Segoe UI', 10),
              padx=10, pady=3).pack(anchor='e', padx=22, pady=16)
    complete = False
    def refresh():
        nonlocal complete
        active = running_clients(desktop, root)
        if not active:
            complete = True
            view.destroy()
            return
        status.configure(text='Đang chờ thoát ' + ' và '.join(active))
        view.after(1200, refresh)
    view.after(0, refresh)
    view.mainloop()
    return complete


def main():
    cli = next(iter(_windows_app_codex()), None)
    if not cli:
        raise RuntimeError('Không tìm thấy Codex Desktop.')
    desktop = cli.parent.parent / 'ChatGPT.exe'
    root = Path(__file__).resolve().parent
    if not wait_for_exit(desktop, root):
        return
    ready = threading.Event()
    with shared_server(cli, ready) as url:
        env = dict(os.environ, CODEX_APP_SERVER_WS_URL=url)
        env.pop('CODEX_APP_SERVER_FORCE_CLI', None)
        app = subprocess.Popen([desktop], env=env, cwd=desktop.parent)
        for _ in range(300):
            if app.poll() is not None:
                raise RuntimeError('Codex Desktop đã dừng. Hãy thoát hẳn ứng dụng rồi mở lại lối tắt chung.')
            if ready.wait(.1):
                break
        else:
            raise RuntimeError('Codex Desktop chưa kết nối tới máy chủ chung. CodeBranch chưa được mở.')
        branch = subprocess.Popen([sys.executable, root / 'desktop.py'], cwd=root,
                                  env=dict(os.environ, CODEBRANCH_SHARED_URL=url))
        branch.wait()
        app.wait()


if __name__ == '__main__':
    import ctypes
    from ctypes import wintypes
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel.CreateMutexW.argtypes = (wintypes.LPVOID, wintypes.BOOL, wintypes.LPCWSTR)
    kernel.CreateMutexW.restype = wintypes.HANDLE
    guard = kernel.CreateMutexW(None, False, r'Local\CodeBranchJointLauncher')
    if not guard or ctypes.get_last_error() == 183:
        sys.exit()
    try:
        main()
    except Exception as error:
        import ctypes
        ctypes.windll.user32.MessageBoxW(None, str(error), 'CodeBranch + Codex', 16)
