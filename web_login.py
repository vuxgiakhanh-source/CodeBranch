"""Interactive test login. Browser state stays inside the desktop process."""
import secrets
import threading
import time
from urllib.parse import urlsplit

import auto_trial
import web_trial


def endpoint(servers, origin):
    # A single IPv4 listener can be reached via localhost as well as 127.0.0.1.
    identity = servers.get(origin)
    if identity is None and origin.startswith('http://localhost:'):
        identity = servers.get(origin.replace('localhost', '127.0.0.1'))
    if not identity:
        raise ValueError('Máy chủ chưa bật hoặc không thuộc thư mục dự án này.')
    return identity


def binding(root, origin, api):
    servers = auto_trial.local_servers(root)
    return tuple(endpoint(servers, url) for url in (origin, api) if url)


class TestSession:
    def __init__(self, root, origin, api):
        self.origin = origin
        self.api = api
        self.servers = binding(root, origin, api)
        self.id = secrets.token_hex(12)
        self.state = None
        self.deadline = 0

    def valid(self, root):
        try:
            return time.monotonic() < self.deadline and binding(root, self.origin, self.api) == self.servers
        except ValueError:
            return False

    def public(self):
        return dict(origin=self.origin, api=self.api, id=self.id)


class Login:
    def __init__(self, scope, attempt):
        self.scope = tuple(scope)
        self.attempt = attempt
        self.done = threading.Event()
        self.accepted = False

    def finish(self, scope, attempt, accept):
        if self.scope != tuple(scope) or attempt != self.attempt or self.done.is_set():
            return False
        self.accepted = accept is True
        self.done.set()
        return True

    def open(self, root, url, api, current):
        from playwright.sync_api import sync_playwright
        origin, _ = web_trial.plan(dict(url=url))
        api = api.strip().rstrip('/')
        if api and web_trial.plan(dict(url=api))[0] != api:
            raise ValueError('API chỉ gồm địa chỉ và cổng, ví dụ http://localhost:8000.')
        session = TestSession(root, origin, api)
        with sync_playwright() as driver:
            browser = driver.chromium.launch(channel='msedge', headless=False, chromium_sandbox=True,
                                              args=['--no-proxy-server', '--disable-background-networking'])
            try:
                context = browser.new_context(service_workers='block', accept_downloads=False, locale='vi-VN')
                self.interact(context, session, url, current)
                if binding(root, origin, api) != session.servers or not current():
                    raise ValueError('Máy chủ hoặc dự án đã đổi. Phiên chưa được lưu.')
                session.deadline = time.monotonic() + 3600
                return session
            finally:
                browser.close()

    def interact(self, context, session, url, current):
        page = context.new_page()
        context.on('page', lambda popup: popup.close())
        web_trial.configure_dev(context, session.origin)

        def gate(route):
            req = route.request
            if not web_trial.allowed(req, session.origin, session.api, login=True):
                return route.abort()
            try:
                route.fulfill(response=route.fetch(max_redirects=0, timeout=15000))
            except Exception:
                route.abort()

        context.route('**/*', gate)
        page.goto(url, wait_until='domcontentloaded', timeout=20000)
        deadline = time.monotonic()+300
        while not self.done.is_set():
            if not current() or time.monotonic() >= deadline:
                raise ValueError('Đã hết thời gian hoặc đổi dự án. Phiên chưa được lưu.')
            page.wait_for_timeout(250)
        if not self.accepted or not current():
            raise ValueError('Đã hủy đăng nhập thử.')
        if (not page.url.startswith(session.origin+'/') or page.locator('input[type=password]:visible').count()
                or urlsplit(page.url).path.rstrip('/') in ('/login','/signin','/sign-in')):
            raise ValueError('Vẫn đang ở trang đăng nhập. Hãy đăng nhập xong rồi xác nhận.')
        state = context.storage_state()
        if not state['cookies'] and not state['origins']:
            raise ValueError('Không có phiên để dùng lại. Cần website dùng cookie hoặc localStorage.')
        session.state = state
