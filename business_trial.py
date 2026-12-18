"""Run opt-in browser assertions against an explicitly provisioned local test API."""
import base64
from decimal import Decimal, InvalidOperation
import hashlib
import json
from pathlib import Path
import re
import time
from urllib.parse import urlsplit

import web_trial


def valid_path(path):
    return (isinstance(path,str) and re.fullmatch(r'/[a-zA-Z0-9_./~-]{0,220}',path)
            and '//' not in path and not {'.','..'}.intersection(path.split('/')))


def valid_text(text):
    return isinstance(text,str) and 0<len(text.strip())<=140


def validate(plan):
    if (not isinstance(plan,dict) or plan.get('testOnly') is not True or not valid_text(plan.get('name'))
            or not valid_path(plan.get('path')) or type(plan.get('apiPid'))!=int or plan['apiPid']<=0):
        raise ValueError('Cần kịch bản và máy chủ dữ liệu thử riêng.')
    for field in ('origin','api'):
        url=plan.get(field)
        if not isinstance(url,str) or web_trial.plan(dict(url=url))[0]!=url:
            raise ValueError('Địa chỉ thử chưa hợp lệ.')
    rules=plan.get('writes')
    steps=plan.get('steps')
    if not isinstance(steps,list) or not 2<=len(steps)<=48 or not isinstance(rules,dict) or len(rules)>12:
        raise ValueError('Số bước hoặc thao tác ghi không hợp lệ.')
    for key,count in rules.items():
        method,_,path=key.partition(' ')
        if method not in ('POST','PUT','PATCH') or not valid_path(path) or type(count)!=int or not 1<=count<=10:
            raise ValueError('Chỉ cho phép ghi theo tuyến và số lần cụ thể.')
    for step in steps:
        if not isinstance(step,dict) or not valid_text(step.get('label')):
            raise ValueError('Thiếu tên bước thử.')
        op=step.get('op')
        if op in ('click','check','expect'):
            if not valid_text(step.get('text')):
                raise ValueError('Thiếu nhãn điều khiển hoặc chữ mong đợi.')
        elif op=='response':
            key=step.get('request','')
            if not isinstance(key,str):
                raise ValueError('Thiếu phương thức và đường dẫn API.')
            method,_,path=key.partition(' ')
            if not valid_path(path) or (method!='GET' and key not in rules):
                raise ValueError('Bước kiểm tra API không khớp máy chủ thử.')
            if not any(step.get(k) for k in ('equals','numbers','sent')):
                raise ValueError('Cần giá trị mong đợi độc lập với kết quả thực tế.')
            for field in ('equals','numbers','sent'):
                if not isinstance(step.get(field,{}),dict):
                    raise ValueError('Thiếu trường đối chiếu.')
            for value in step.get('numbers',{}).values():
                if not decimal(value).is_finite():
                    raise ValueError('Giá trị số không hợp lệ.')
        else:
            raise ValueError('Thao tác chưa được hỗ trợ.')
    if (steps[0]['op']!='response' or not steps[0]['request'].startswith('GET ') or not steps[0].get('equals')
            or not any(type(v) in (int,str) and str(v).strip() for v in steps[0]['equals'].values())
            or steps[-1]['op'] not in ('response','expect')):
        raise ValueError('Cần xác nhận tài khoản thử trước và kiểm tra kết quả sau cùng.')
    return plan


def decimal(value):
    if type(value) not in (int,float,str):
        raise ValueError('Giá trị không phải số.')
    try:
        return Decimal(str(value))
    except InvalidOperation:
        raise ValueError('Giá trị không phải số.') from None


def load(storage,project):
    if not re.fullmatch(r'[a-zA-Z0-9_-]+',project):
        raise ValueError('Dự án không hợp lệ.')
    folder=Path(storage)/'business-checks'
    file=folder/(project+'.json')
    if not file.is_file():
        return None
    if file.resolve()!=file.absolute() or file.stat().st_size>32768:
        raise ValueError('Tệp kịch bản không hợp lệ.')
    raw=file.read_bytes()
    plan=validate(json.loads(raw.decode('utf-8-sig')))
    return plan,hashlib.sha256(raw).hexdigest()


def preview(storage,project):
    try:
        loaded=load(storage,project)
        if loaded:
            plan,stamp=loaded
            return dict(stamp=stamp,name=plan['name'],origin=plan['origin'],api=plan['api'],
                        path=plan['path'],writes=[f'{key} × {count}' for key,count in plan['writes'].items()])
    except (ValueError,TypeError,OSError,AttributeError):
        return None


def consume(storage,scope,session,session_id,cases):
    if not session or session.id!=session_id:
        raise ValueError('Cần đăng nhập lại bằng tài khoản thử.')
    approval=getattr(session,'business',None)
    session.business=None
    loaded=load(storage,scope[0])
    if not loaded or approval!=(tuple(scope),loaded[1]):
        raise ValueError('Cần xác nhận lại kịch bản trong phiên thử.')
    plan=loaded[0]
    if not any(case['path']==plan['path'] for case in cases):
        raise ValueError('Trang trong kịch bản chưa khớp các trang của lượt sửa.')
    return plan


def same(a,b):
    if type(a) is not type(b):
        return False
    if isinstance(a,dict):
        return a.keys()==b.keys() and matches(a,b)
    if isinstance(a,list):
        return len(a)==len(b) and all(same(x,y) for x,y in zip(a,b))
    return a==b


def matches(expected,actual):
    return isinstance(actual,dict) and all(k in actual and same(v,actual[k]) for k,v in expected.items())


def mismatch(step,body,sent):
    if not matches(step.get('equals',{}),body):
        return 'Dữ liệu trả về không khớp'
    if not matches(step.get('sent',{}),sent):
        return 'Dữ liệu gửi đi không khớp'
    for name,value in step.get('numbers',{}).items():
        try:
            actual=decimal(body.get(name))
            if actual.is_finite() and actual==decimal(value):
                continue
            if actual.is_finite() and len(str(actual))<=24:
                return f'Mong đợi {value}, nhận được {actual}'
        except ValueError:
            pass
        return 'Thiếu giá trị số hợp lệ'
    return None


def authorize(root,session,plan):
    if (not session or not session.valid(root) or session.origin!=plan['origin']
            or (session.api or session.origin)!=plan['api'] or session.servers[-1][0]!=plan['apiPid']):
        raise ValueError('Phiên, địa chỉ hoặc tiến trình API không khớp dữ liệu thử.')


def run(root,session,plan,current):
    from playwright.sync_api import sync_playwright, TimeoutError
    validate(plan)
    authorize(root,session,plan)
    origin,api=plan['origin'],plan['api']
    progress=[dict(label=s['label'],state='pending') for s in plan['steps']]
    row=dict(path=plan['path'],width=1280,issues=[],limits=[],steps=progress,matched=False,business=True)
    remaining=dict(plan['writes'])
    replies={}
    armed=False
    with sync_playwright() as driver:
        browser=driver.chromium.launch(channel='msedge',headless=True,chromium_sandbox=True,
            args=['--no-proxy-server','--disable-background-networking'])
        try:
            context=browser.new_context(storage_state=session.state,locale='vi-VN',service_workers='block',
                                        accept_downloads=False,viewport=dict(width=1280,height=800))
            web_trial.configure_dev(context,origin)
            page=context.new_page()
            page.set_default_timeout(8500)
            context.on('page',lambda popup:popup.close())
            page.on('pageerror',lambda _:row['issues'].append('Lỗi khi chạy mã trang'))
            def gate(route):
                req=route.request
                key=req.method+' '+urlsplit(req.url).path
                write=req.method not in ('GET','HEAD','OPTIONS')
                try:
                    if write:
                        if (not armed or not remaining.get(key) or req.url!=api+key.split(' ',1)[1]
                                or req.resource_type not in ('xhr','fetch','ping') or row['limits'] or row['issues']
                                or not current() or not session.valid(root)):
                            row['limits'].append('Đã chặn yêu cầu ngoài phạm vi ghi thử')
                            return route.abort()
                        remaining[key]-=1
                    elif not web_trial.allowed(req,origin,session.api):
                        row['limits'].append('Đã chặn yêu cầu ngoài máy chủ thử')
                        return route.abort()
                    response=route.fetch(max_redirects=0,timeout=15000)
                    if 300<=response.status<400 and response.status!=304:
                        row['limits'].append('Đã chặn chuyển hướng trong kịch bản thử')
                        return route.abort()
                    if response.status>=400 and not req.url.endswith('/favicon.ico'):
                        row['limits' if response.status in (401,403) else 'issues'].append('HTTP '+str(response.status))
                    if req.url.startswith(api+'/') and 200<=response.status<300 and any(
                            s.get('request')==key for s in plan['steps']):
                        sent=req.post_data_json if write and req.post_data else {}
                        body=response.json()
                        if armed and key==plan['steps'][0]['request'] and mismatch(plan['steps'][0],body,sent):
                            row['limits'].append('Tài khoản thử đã đổi')
                        replies[key]=(body,sent)
                    route.fulfill(response=response)
                except Exception:
                    row['limits'].append('Chưa đọc được phản hồi thử')
                    route.abort()
            context.route('**/*',gate)
            item=progress[0]
            try:
                page.goto(origin+plan['path'],wait_until='domcontentloaded',timeout=25000)
                for index,(step,item) in enumerate(zip(plan['steps'],progress)):
                    op=step['op']
                    if row['issues'] or row['limits'] or not current() or not page.url.startswith(origin+'/'):
                        row['limits'].append('Dừng trước bước tiếp theo')
                    elif op=='response':
                        key=step['request']
                        end=time.monotonic()+22
                        while key not in replies and not row['issues'] and not row['limits'] and time.monotonic()<end:
                            page.wait_for_timeout(100)
                        if key not in replies:
                            row['limits'].append('Chưa nhận phản hồi cần kiểm tra')
                        else:
                            body,sent=replies.pop(key)
                            problem=mismatch(step,body,sent)
                            if problem:
                                if index==0:
                                    row['limits'].append('Chưa xác nhận tài khoản thử')
                                else:
                                    row['issues'].append(step['label']+' · '+problem)
                            elif index==0:
                                armed=True
                    elif op=='expect':
                        page.get_by_text(step['text'],exact=True).filter(visible=True).first.wait_for()
                    elif op=='check':
                        page.get_by_role('radio',name=step['text'],exact=True).check()
                    else:
                        page.get_by_role('button',name=step['text'],exact=True).click()
                    item['state']='error' if row['issues'] else 'blocked' if row['limits'] else 'ok'
                    if item['state']!='ok':
                        break
                armed=False
                page.wait_for_timeout(250)
            except TimeoutError:
                if not row['issues'] and not row['limits'] and armed:
                    row['issues'].append('Không thấy kết quả · '+item['label'])
                else:
                    row['limits'].append('Chưa xác nhận được bước thử')
                item['state']='error' if row['issues'] else 'blocked'
            except Exception:
                row['limits'].append('Không xác định được thao tác duy nhất')
                item['state']='blocked'
            finally:
                armed=False
            if progress[0]['state']=='ok' and page.url.startswith(origin+'/') and not page.locator('input[type=password]:visible').count():
                row['image']=base64.b64encode(page.screenshot(type='jpeg',quality=78)).decode()
            row['matched']=not row['issues'] and not row['limits'] and all(s['state']=='ok' for s in progress)
        finally:
            browser.close()
    return dict(origin=origin,rows=[row],business=True,cases=[dict(path=row['path'],reason=plan['name'],steps=[],expected='',click='')])
