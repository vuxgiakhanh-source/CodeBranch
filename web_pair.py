"""Reconstruct the pre-edit frontend without changing the monitored project."""
import copy
import os
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from types import SimpleNamespace
from urllib.parse import urlsplit

import psutil

import auto_trial
from review_actions import Unsafe, reverse_bytes, target
from web_login import binding
from web_version import Version, digest
import web_trial


class Samples:
    """One in-memory API recording per case and viewport. Never persist session data."""
    def __init__(self):
        self.responses = {}
        self.used = set()
        self.incomplete = set()
        self.remaining = 16_000_000
        self.replay = False
        self.replacements = {}
        self.replaced = set()
        self.direct = set()

    def key(self, row, req, origin):
        if req.resource_type not in ('xhr','fetch','preflight'):
            return None
        same = req.url.startswith(origin+'/')
        if same and req.headers.get('rsc')=='1' and '_rsc=' in req.url:
            return None  # framework navigation payload, part of the version under test
        return row, req.method, req.url[len(origin):] if same else req.url

    def remember(self, key, response):
        try:
            raw = response.body()
            if len(raw)>2_000_000 or not 200<=response.status<300:
                self.incomplete.add(key[0])
                return
            if key in self.responses:
                if self.responses[key]['body']!=raw:
                    self.incomplete.add(key[0])
                return
            self.remaining -= len(raw)
            if self.remaining<0 or len(self.responses)>=256:
                self.incomplete.add(key[0])
                return
            headers={k:v for k,v in response.headers.items() if k.lower() in
                     ('content-type','access-control-allow-headers','access-control-allow-methods','access-control-allow-credentials','access-control-allow-origin')}
            self.responses[key]=dict(status=response.status,headers=headers,body=raw)
        except Exception:
            self.incomplete.add(key[0])

    def serve(self, route, key, origin):
        if key not in self.responses:
            self.incomplete.add(key[0])
            route.abort()
            return
        data=self.responses[key]
        headers=dict(data['headers'])
        if headers.get('access-control-allow-origin')==self.original:
            headers['access-control-allow-origin']=origin
        route.fulfill(status=data['status'],headers=headers,body=data['body'])
        self.used.add(key)

    def complete(self, row):
        return row not in self.incomplete and all(k in self.used for k in self.responses if k[0]==row)


def reconstruct(version, data):
    if not version.files or len(version.files)>40 or data.get('status')=='inProgress' or data.get('attempts'):
        raise Unsafe('Thiếu bản sửa web hoàn chỉnh.')
    if any(f['path'] not in version.files and not f['path'].lower().endswith(('.md','.txt','.rst'))
           for f in data['files']):
        raise Unsafe('Lượt có thay đổi ngoài phần web, chưa dựng được cùng môi trường.')
    previous={}
    for name, edits in version.files.items():
        path=target(version.root,name)
        if not path.is_relative_to(version.cwd):
            raise Unsafe('Tệp sửa nằm ngoài thư mục web.')
        raw=path.read_bytes()
        if digest(raw)!=version.before.get(name):
            raise Unsafe('Mã đã thay đổi trong lúc thử.')
        proof=version.served.get(name) or version.built.get(name) or {}
        if len(proof)!=1 or digest(raw) not in proof:
            raise Unsafe('Chưa khớp đủ mã đang chạy với tệp trên đĩa.')
        old=reverse_bytes(raw,edits)
        if old==raw:
            raise Unsafe('Không tách được bản trước.')
        previous[path.relative_to(version.cwd).as_posix()]=old
    return previous


def dev_command(version):
    proc=psutil.Process(version.server[0][0])
    if proc.name().lower() not in ('node','node.exe'):
        raise Unsafe('Chưa hỗ trợ dựng lại máy chủ này.')
    args=proc.cmdline()
    entry=args[1].replace('\\','/') if len(args)>1 else ''
    if entry.endswith('next/dist/server/lib/start-server.js') and proc.environ().get('NODE_ENV')=='development':
        return proc,'node_modules/next/dist/bin/next',['dev','--hostname']
    if entry.endswith('vite/bin/vite.js') and not {'build','preview'}&set(args):
        return proc,'node_modules/vite/bin/vite.js',['--strictPort','--host']
    raise Unsafe('Chưa hỗ trợ lệnh chạy web này.')


def mirror(src, dest):
    # Separate files (including dependencies), no junctions into the original.
    if dest.is_relative_to(src):
        raise Unsafe('Thư mục tạm phải nằm ngoài dự án.')
    size=0
    jobs=[]
    for folder,dirs,files in os.walk(src):
        path=Path(folder)
        rel=path.relative_to(src)
        skip={'coverage','venv','__pycache__','logs'}
        if path==src:
            skip.add('dist')
        dirs[:]=[d for d in dirs if not d.startswith('.') and d not in skip
                 and (path/d).resolve()==path/d]
        (dest/rel).mkdir(exist_ok=True)
        for file in files:
            if file.startswith('.') or file.endswith(('.pem','.key','.log','.sqlite','.sqlite3','.db','.tsbuildinfo')):
                continue
            f=path/file
            if f.is_symlink() or not f.is_file():
                continue
            size+=f.stat().st_size
            if size>1_500_000_000 or len(jobs)>=80000:
                raise Unsafe('Bản sao web vượt giới hạn thử cục bộ.')
            jobs.append((f,dest/rel/file))
    with ThreadPoolExecutor(max_workers=6) as pool:
        for _ in pool.map(lambda pair: shutil.copyfile(*pair),jobs):
            pass


@contextmanager
def shadow(version, previous, session, current):
    proc,entry,flags=dev_command(version)
    with tempfile.TemporaryDirectory(prefix='cb-before-',ignore_cleanup_errors=True) as folder:
        base=Path(folder).resolve()
        mirror(version.cwd,base)
        for name,raw in previous.items():
            target(base,name).write_bytes(raw)
        if not current() or binding(version.root,version.origin,'')!=version.server:
            raise Unsafe('Lượt sửa đã thay đổi.')
        host=urlsplit(version.origin).hostname
        with socket.socket(socket.AF_INET6 if host=='localhost' else socket.AF_INET) as sock:
            sock.bind(('::1' if host=='localhost' else host,0))
            port=sock.getsockname()[1]
        url=f'http://{host}:{port}'
        env={k:v for k,v in os.environ.items() if k.upper() in
             ('SYSTEMROOT','WINDIR','PATH','TEMP','TMP','COMSPEC','PATHEXT','LOCALAPPDATA','APPDATA','USERPROFILE','HOME')}
        env['NEXT_TELEMETRY_DISABLED']='1'
        for key,val in proc.environ().items():
            if key.startswith(('NEXT_PUBLIC_','VITE_')) and session and session.api and val.rstrip('/')==session.api:
                env[key]=val
        child=subprocess.Popen([proc.exe(),entry,*flags,host,'--port',str(port)],cwd=base,env=env,
            stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,
            creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        try:
            deadline=time.monotonic()+35
            while time.monotonic()<deadline and child.poll() is None:
                servers=auto_trial.local_servers(base)
                identity=servers.get(url) or servers.get(url.replace('localhost','127.0.0.1'))
                if identity and identity[0] in {child.pid,*(p.pid for p in psutil.Process(child.pid).children(recursive=True))}:
                    break
                time.sleep(.35)
            else:
                raise Unsafe('Không mở được bản trước trên cổng riêng.')
            before=Version(base,url,dict(files=[dict(path=n,edits=[dict(savedVersion=digest(v))]) for n,v in previous.items()]))
            if session:
                if not session.valid(version.root):
                    raise Unsafe('Phiên đăng nhập thử đã thay đổi.')
                state=copy.deepcopy(session.state)
                for item in state.get('origins',[]):
                    if item['origin']==version.origin:
                        item['origin']=url
                session=SimpleNamespace(origin=url,api=session.api,state=state)
            yield url,session,before
        finally:
            if child.poll() is None:
                try:
                    children=psutil.Process(child.pid).children(recursive=True)
                except psutil.Error:
                    children=[]
                child.terminate()
                for p in children:
                    try:
                        p.terminate()
                    except psutil.Error:
                        pass
                child.wait(timeout=6)
                psutil.wait_procs(children,timeout=3)


def verdict(old,new,same):
    if (not same or old['limits'] or new['limits']
            or any(old.get(k)!=new.get(k) for k in ('path','width'))):
        return 'unknown'
    a,b=old.get('steps',[]),new.get('steps',[])
    if not a or not b:
        return 'unknown'
    if old['issues'] and new['issues']:
        return 'existing' if old['issues']==new['issues'] and a==b else 'unknown'
    if not old['issues'] and not new['issues']:
        return 'stable' if a==b and all(s['state']=='ok' for s in a) else 'unknown'
    # Match through the first failed action. A page-level issue (e.g. overflow)
    # has no failed action, so it requires the complete sequence on both sides.
    passed,failed=(b,a) if old['issues'] else (a,b)
    if any(s['state']!='ok' for s in passed):
        return 'unknown'
    stop=next((i for i,s in enumerate(failed) if s['state']!='ok'),None)
    if stop is None:
        if passed!=failed:
            return 'unknown'
    elif (failed[stop]['state']!='error' or stop>=len(passed)
          or any(failed[i]['label']!=passed[i]['label'] for i in range(stop+1))):
        return 'unknown'
    return 'recovered' if old['issues'] else 'regression'


def compare(result,version,data,samples,session,current):
    try:
        if result['version']['state'] in ('unstable','different') or not current():
            raise Unsafe('Mã đang chạy không ổn định hoặc khác lượt sửa.')
        previous=reconstruct(version,data)
        samples.original=version.origin
        samples.replay=True
        cases=result['cases']
        if all(name in samples.direct for name in previous):
            samples.replacements={'/'+name:raw for name,raw in previous.items()}
            rows=web_trial.run_cases(version.origin,cases,session=session,samples=samples)['rows']
            if samples.replaced!=set(samples.replacements):
                raise Unsafe('Bản trước chưa tải đủ tệp sửa.')
        else:
            with shadow(version,previous,session,current) as (origin,login,probe):
                rows=web_trial.run_cases(origin,cases,session=login,version=probe,samples=samples)['rows']
                proof=probe.finish()
                if proof['state']=='unstable' or any('exact' not in (r['web'],r['build']) for r in proof['files']):
                    raise Unsafe('Chưa xác minh đủ tệp của bản trước.')
        if binding(version.root,version.origin,'')!=version.server or any(
                digest(target(version.root,n).read_bytes())!=version.before[n] for n in version.files):
            raise Unsafe('Máy chủ hoặc mã đã thay đổi trong lúc chạy.')
        if len(rows)!=len(result['rows']):
            raise Unsafe('Thiếu lượt chạy để ghép cặp.')
        for old,new in zip(rows,result['rows']):
            key=(new['path'],new['width'])
            same=samples.complete(key) and (old['path'],old['width'])==key
            new['comparison']=verdict(old,new,same)
            new['sameData']=same
            new['before']=old
        result['paired']=True
    except Unsafe as exc:
        result['pairNote']=str(exc)
    except Exception:
        result['pairNote']='Chưa dựng được bản trước trong thư mục tạm.'
