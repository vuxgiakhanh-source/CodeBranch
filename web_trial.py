"""Short, user-initiated smoke tests of a local development server."""
import base64
import re
import trial_steps
import related_trial
from urllib.parse import urlsplit


def plan(options):
    url, click, expected, other, related = (
        options.get(key, '').strip() for key in ('url', 'click', 'expected', 'other', 'related'))
    match = re.fullmatch(r'(http://(?:localhost|127\.0\.0\.1):([1-9]\d{0,4}))(/[\w./~-]*)?', url)
    if not match or not 1024 <= int(match[2]) <= 65535:
        raise ValueError('Dùng địa chỉ như http://localhost:3000/bai-tap, không kèm tham số.')
    if other and not re.fullmatch(r'/[\w./~-]*', other) or related and not other:
        raise ValueError('Điền đường dẫn trang liên quan, ví dụ /lich-hoc.')
    path = match[3] or '/'
    if any('//' in p or set(p.split('/')) & {'.', '..'} or len(p) > 300 for p in (path, other)):
        raise ValueError('Đường dẫn chưa hợp lệ.')
    if max(map(len, (click, expected, related))) > 120:
        raise ValueError('Mỗi nội dung tối đa 120 ký tự.')
    return match[1], [(path, click, expected)] + ([(other, '', related)] if other else [])


def allowed(req, origin, api='', login=False):
    if req.method not in (('GET','HEAD','OPTIONS','POST') if login else ('GET','HEAD','OPTIONS')):
        return False
    return req.url.startswith(origin+'/') or bool(api and req.resource_type in ('xhr','fetch','preflight')
                                                  and req.url.startswith(api+'/'))


def dev_channel(ws, origin):
    """Receive development bootstrap messages without forwarding app messages."""
    url = urlsplit(ws.url)
    if (url.scheme != 'ws' or url.netloc != urlsplit(origin).netloc
            or url.path not in ('/_next/hmr', '/_next/webpack-hmr')
            or (url.query and not re.fullmatch(r'id=[a-zA-Z0-9_-]{1,128}', url.query))):
        return ws.close()
    ws.on_message(lambda _: None)
    ws.connect_to_server()


def configure_dev(context, origin):
    # Edge treats route.fulfill documents as non-local. Limit the permission
    # to this temporary context and exact origin. HTTP still goes through
    # the method/origin gate on every hop, including redirects.
    context.route_web_socket('**/*', lambda ws: dev_channel(ws, origin))
    context.grant_permissions(['local-network-access'], origin=origin)


def observe_web_run(page, origin, api, replay):
    """Record browser events for one visit, without payloads or credentials."""
    events, requests = [], {}
    last_navigation = None
    trace = dict(events=events, replay=bool(replay), limited=False)

    def record(kind, **fields):
        if len(events) >= 100:
            trace['limited'] = True
            return None
        order = len(events) + 1
        events.append(dict(kind=kind, order=order, **fields))
        return order

    def sent(request):
        nonlocal last_navigation
        resource = request.resource_type
        if resource == 'document':
            if request.frame != page.main_frame or not request.url.startswith(origin + '/'):
                return
        elif resource not in ('fetch', 'xhr'):
            return
        if not any(request.url.startswith(root + '/') for root in (origin, api) if root):
            return
        path = urlsplit(request.url).path[:240]
        fields = {'resource': 'document'} if resource == 'document' else {}
        if resource == 'document':
            last_navigation = None
        order = record('request', method=request.method, path=path, **fields)
        if order is not None:
            requests[request] = order

    def finished(request, kind, **fields):
        order = requests.get(request)
        if order is not None:
            record(kind, request=order, **fields)
        if kind == 'failed':
            requests.pop(request, None)

    def branch(source, label):
        frame = source['frame']
        if frame == page.main_frame and frame.url.startswith(origin + '/') and isinstance(label, str):
            if re.fullmatch(r'[A-Za-z][A-Za-z0-9_.-]{0,63}', label):
                record('catch', label=label)

    def navigated(frame):
        nonlocal last_navigation
        if frame != page.main_frame or not frame.url.startswith(origin + '/'):
            last_navigation = None if frame == page.main_frame else last_navigation
            return
        path = urlsplit(frame.url).path[:240]
        if path != last_navigation:
            record('navigation', path=path)
            last_navigation = path

    page.on('framenavigated', navigated)
    page.on('request', sent)
    page.on('response', lambda res: finished(res.request, 'response', status=res.status))
    page.on('requestfailed', lambda req: finished(req, 'failed'))
    page.on('requestfinished', lambda req: requests.pop(req, None))
    page.on('pageerror', lambda _: record('uncaught'))
    page.expose_binding('__codebranchObserveCatch', branch)
    page.add_init_script("""window.addEventListener('codebranch:catch', event => {
        if (typeof event.detail === 'string') void window.__codebranchObserveCatch(event.detail).catch(() => {});
    });""")
    return trace


def _visit(browser, origin, case, width, height, timeout, inferred=None, session=None, version=None, samples=None):
    path, click, expected = case
    result = dict(path=path, width=width, issues=[], limits=[], matched=False)
    scenario = inferred.get('steps') if inferred else None
    if scenario is not None:
        result['steps'] = [dict(label='Mở '+path, state='blocked')] + [
            dict(label=trial_steps.describe(step),state='pending') for step in scenario]
    issues, limits = result['issues'], result['limits']
    context = browser.new_context(viewport=dict(width=width, height=height), service_workers='block',
                                  accept_downloads=False, locale='vi-VN', storage_state=session.state if session else None)
    try:
        page = context.new_page()
        result['webTrace'] = observe_web_run(page, origin, session.api if session else '', samples and samples.replay)
        page.set_default_timeout(2200)
        cold_start=bool(samples and samples.replay and not samples.replacements)
        page.set_default_navigation_timeout(45000 if cold_start else 16500)
        page.on('pageerror', lambda _: issues.append('Lỗi khi chạy mã trang'))
        context.on('page', lambda popup: popup.close())
        configure_dev(context, origin)

        def intercept(route):
            req = route.request
            if not allowed(req, origin, session.api if session else ''):
                limits.append('Có yêu cầu bị chặn')
                return route.abort()
            try:
                key=samples.key((path,width),req,origin) if samples else None
                if samples and samples.replay:
                    if key:
                        return samples.serve(route,key,origin)
                    asset=urlsplit(req.url).path
                    if asset.endswith('/'):
                        asset+='index.html'
                    if asset in samples.replacements:
                        import mimetypes
                        samples.replaced.add(asset)
                        mime=mimetypes.guess_type(asset)[0] or 'application/octet-stream'
                        return route.fulfill(status=200,content_type=mime+'; charset=utf-8',body=samples.replacements[asset])
                # Inspect each redirect in the browser, never follow it in the API client.
                response = route.fetch(max_redirects=0, timeout=(42000 if cold_start else 15000)
                                       if req.resource_type=='document' else 5000)
                if key:
                    samples.remember(key,response)
                if response.status in (401,403):
                    limits.insert(0, 'Phiên hết hạn hoặc cần đăng nhập' if response.status==401 else 'Không đủ quyền truy cập')
                elif response.status >= 400 and not req.url.endswith('/favicon.ico'):
                    issues.append(('Trang' if req.resource_type == 'document' else 'Tài nguyên') +
                                  f' báo lỗi {response.status}')
                route.fulfill(response=response)
                if version:
                    try:
                        version.observe(req.url, req.resource_type, response)
                        if samples and not samples.replay and req.url.startswith(origin+'/'):
                            asset=urlsplit(req.url).path[1:]
                            if not asset or asset.endswith('/'):
                                asset+='index.html'
                            name=version.identify(version.cwd/asset)
                            if name and version.before[name] in version.served.get(name,{}):
                                samples.direct.add(asset)
                    except Exception:
                        # Optional source metadata must never abort a fulfilled request.
                        pass
            except Exception:
                limits.append('Không tải được tài nguyên')
                route.abort()

        context.route('**/*', intercept)
        stage = 'loading'
        try:
            page.goto(origin + path, wait_until='domcontentloaded')
            page.wait_for_timeout(500)
            restoring = page.get_by_role('status').filter(has_text=re.compile(
                r'khôi phục phiên|kiểm tra đăng nhập|xác minh tài khoản|restoring session|checking authentication|verifying account', re.I))
            pending_login = False
            if restoring.first.is_visible():
                try:
                    restoring.first.wait_for(state='hidden', timeout=2500)
                except timeout:
                    pending_login = True
            location = urlsplit(page.url).path.rstrip('/')
            if pending_login:
                limits.insert(0, 'Chưa khôi phục được phiên đăng nhập')
            elif page.locator('input[type=password]:visible').count() or location in ('/login','/sign-in','/signin') and location!=path.rstrip('/'):
                limits.insert(0, 'Cần đăng nhập')
            elif location != path.rstrip('/'):
                limits.append('Đã chuyển sang trang khác')
            elif scenario is not None:
                if not issues and not limits:
                    result['steps'][0]['state']='ok'
                    trial_steps.execute(page, origin, scenario, result, timeout)
                    try:
                        page.wait_for_load_state('networkidle', timeout=1800)
                    except timeout:
                        # Polling and hot reload can outlive the verified DOM state.
                        pass
                    if inferred.get('related') and not issues and not limits:
                        related_trial.inspect(page,origin,inferred,result,timeout)
                elif issues:
                    result['steps'][0]['state']='error'
            else:
                # A substring can reverse the verdict ("Chưa hoàn tất" vs "Hoàn tất").
                target = page.get_by_text(expected, exact=True).filter(visible=True) if expected else None
                if click:
                    stage = 'click'
                    if expected and target.count():
                        limits.append('Chữ đã có trước khi bấm')
                    button = page.get_by_role('button', name=click, exact=True)
                    link = page.get_by_role('link', name=click, exact=True)
                    button.or_(link).click()
                    page.wait_for_timeout(400)
                if click and page.locator('input[type=password]:visible').count():
                    limits.append('Cần đăng nhập sau khi bấm')
                elif expected:
                    stage = 'expected'
                    target.first.wait_for()
                    result['matched'] = True
            stage = 'body'
            if not page.locator('body').inner_text().strip():
                limits.append('Trang trống hoặc chưa tải xong')
        except timeout:
            if limits:
                limits.append('Không thử đủ các bước')
            elif stage == 'expected':
                if inferred and not inferred.get('explicit'):
                    limits.append('Không thấy chữ suy ra từ mã')
                else:
                    issues.append('Không thấy nguyên văn mong đợi')
            elif stage == 'click':
                issues.append('Không bấm được nút đã chọn')
            else:
                limits.append('Trang tải quá lâu')
        except Exception:
            if stage == 'click' and not limits:
                issues.append('Không xác định được một nút duy nhất')
            else:
                limits.append('Không thể mở trang hoặc thao tác')
        if page.url.startswith(origin + '/'):
            overflow = page.evaluate('document.documentElement.scrollWidth - innerWidth')
            if overflow > 2:
                issues.append('Tràn ngang')
                result['overflow'] = max(overflow,result.get('overflow',0))
            image = page.screenshot(type='jpeg', quality=78, timeout=3000)
            result['image'] = base64.b64encode(image).decode('ascii')
        else:
            limits.append('Chưa mở được trang local')
    except Exception:
        limits.append('Không lấy được ảnh trang')
    finally:
        context.close()
    if inferred:
        if inferred.get('limited'):
            limits.append(inferred['limited'])
        if not expected and not inferred.get('limited'):
            limits.append('Chưa xác định được nội dung cần thấy')
    result['limits'] = list(dict.fromkeys(limits))
    result['issues'] = list(dict.fromkeys(issues))
    return result


def run(options, session=None):
    origin, cases = plan(options)
    return run_cases(origin, [dict(path=p, click=c, expected=e) for p,c,e in cases], False, session)


def run_cases(origin, cases, automatic=True, session=None, version=None, samples=None):
    if session and session.origin!=origin:
        raise ValueError('Địa chỉ thử không khớp phiên đăng nhập.')
    steps = [plan(dict(url=origin+c['path'], click=c['click'], expected=c['expected']))[1][0] for c in cases]
    from playwright.sync_api import sync_playwright, TimeoutError
    with sync_playwright() as driver:
        browser = driver.chromium.launch(channel='msedge', headless=True, chromium_sandbox=True,
                                         args=['--no-proxy-server', '--disable-background-networking'])
        try:
            return dict(rows=[_visit(browser, origin, step, w, h, TimeoutError, case if automatic else None, session, version, samples)
                              for step, case in zip(steps, cases) for w, h in [(1280, 800), (390, 844)]])
        finally:
            browser.close()
