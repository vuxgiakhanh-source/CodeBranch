"""Opt-in local call recording. Run in the target project's Python environment."""
import argparse
import hashlib
import dis
import os
import re
import runpy
import sys
import threading
import time
import uuid
from datetime import date, datetime, timezone
from functools import lru_cache
from pathlib import Path

from run_history import History, digest

PRIVATE = re.compile(r'pass|pwd|secret|token|auth|key|cookie|credential|session|phone|email|pin|otp|card|account|ssn|cvv',re.I)

def safe(name, value):
    t = type(value)
    if PRIVATE.search(name):
        return '•••'
    if value is None:
        return 'None'
    if t is bool or t is float or (t is int and -1_000_000_000 < value < 1_000_000_000):
        return str(value)
    if t in (date,datetime) and (t is date or value.tzinfo is None or type(value.tzinfo) is timezone):
        return value.isoformat()
    if t in (str,bytes,tuple,list,set,dict):
        return f'{t.__name__} · {len(value)} phần tử' if t not in (str,bytes) else f'{t.__name__} · ẩn'
    return '‹ẩn giá trị›'


class Recorder:
    def __init__(self, root, *, start=None, limit=500, base=None, title=None, ai_run=None):
        self.root = Path(root).resolve()
        self.history = History(self.root,base)
        self.history.validate_ai_run(ai_run)
        self.ai_run = ai_run
        self.task = uuid.uuid4().hex
        self.run = digest(self.history.project,'Python',self.task)
        self.start, self.limit, self.title = start, limit, title
        self.frames, self.events, self.dirty = {}, [], {}
        self.lock = threading.RLock()
        self.stop = threading.Event()
        self.writer = threading.Thread(target=self.write_loop,daemon=True)

    @lru_cache(maxsize=4096)
    def relative(self, filename):
        if filename.startswith('<'):
            return None
        try:
            path = Path(filename).resolve()
            rel = path.relative_to(self.root)
            if path == Path(__file__).resolve() or any(s.startswith('.') or s in ('site-packages','venv','node_modules','__pycache__') for s in rel.parts):
                return None
            return rel.as_posix()
        except (ValueError,OSError,RuntimeError):
            return None

    @lru_cache(maxsize=512)
    def file_version(self, path):
        try:
            return hashlib.sha256((self.root/path).read_bytes()).hexdigest()
        except OSError:
            return None

    def trace(self,frame,event,arg):
        if event not in ('call','return') or self.stop.is_set():
            return
        code=frame.f_code
        if code.co_name.startswith('<') or not code.co_flags & 2:
            return
        path=self.relative(code.co_filename)
        if not path:
            return
        with self.lock:
            if event=='call':
                if frame in self.frames or len(self.events)>=self.limit:
                    return
                parent=self.frames.get(frame.f_back)
                if not parent and self.start and code.co_name!=self.start:
                    return
                local=frame.f_locals
                count=code.co_argcount+code.co_kwonlyargcount+bool(code.co_flags&4)+bool(code.co_flags&8)
                params=[dict(name=k,value=safe(k,local[k])) for k in code.co_varnames[:count] if k not in ('self','cls') and k in local]
                seq=len(self.events)+1
                name=code.co_name
                e=dict(id=str(seq),runtime=True,task=self.task,aiRun=self.ai_run,
                       fileVersion=self.file_version(path) if self.ai_run else None,
                       qualified=getattr(code,'co_qualname',code.co_name),agent='Python',file=path,line=code.co_firstlineno,
                       time=datetime.now(timezone.utc).isoformat(),order=seq,label=name,fn=name,
                       title=self.title or self.start or (self.events[0]['title'] if self.events else name),
                       parentCall=parent[0]['id'] if parent else None,callerLine=frame.f_back.f_lineno if parent else None,
                       arguments=params,state='Đã gọi',running=True)
                self.frames[frame]=(e,time.perf_counter())
                self.events.append(e)
            else:
                if frame not in self.frames:
                    return
                opcode=dis.opname[code.co_code[frame.f_lasti]] if frame.f_lasti>=0 else ''
                if opcode.startswith('YIELD'):
                    return
                e,started=self.frames.pop(frame)
                failed=not opcode.startswith('RETURN')
                e.update(running=False,failed=failed,state='Lỗi' if failed else 'Đã trả về',
                         elapsed=round((time.perf_counter()-started)*1000,3),
                         result=None if failed else safe(code.co_name,arg))
            self.dirty[e['id']]=e

    def flush(self):
        with self.lock:
            batch=[dict(e) for e in self.dirty.values()]
            self.dirty.clear()
        if batch:
            try:
                self.history.save(batch,[])
            except Exception:
                with self.lock:
                    for e in batch:
                        self.dirty.setdefault(e['id'],e)
                raise

    def write_loop(self):
        while not self.stop.wait(.65):
            self.flush()

    def __enter__(self):
        self.previous=sys.getprofile(),threading.getprofile()
        if any(self.previous):
            raise RuntimeError('Đã có profiler khác đang chạy.')
        self.writer.start()
        threading.setprofile(self.trace)
        sys.setprofile(self.trace)
        return self

    def __exit__(self,*exc):
        sys.setprofile(self.previous[0])
        threading.setprofile(self.previous[1])
        self.stop.set()
        self.writer.join()
        for e,_ in self.frames.values():
            e.update(running=False,state='Chưa trả về')
            self.dirty[e['id']]=e
        self.frames.clear()
        if self.events:
            last=self.events[-1]
            last.update(finished=True,limited=len(self.events)>=self.limit)
            self.dirty[last['id']]=last
        self.flush()
        self.relative.cache_clear()

def run_node(opts):
    import json
    import subprocess
    import tempfile

    history=History(opts.root)
    history.validate_ai_run(opts.ai_run)
    task=uuid.uuid4().hex
    print('CodeBranch',digest(history.project,'Node.js',task),flush=True)
    events={}
    def value(name,v):
        return safe(name,v) if type(v) in (int,bool,float) else '•••'
    with tempfile.TemporaryDirectory() as tmp:
        log=Path(tmp)/'trace.jsonl'
        log.touch()
        with subprocess.Popen(['node','--',opts.entry,*opts.args],
                              env=dict(os.environ,CODEBRANCH_TRACE=str(log))) as proc, log.open('rb') as stream:
            while True:
                complete=proc.poll() is not None
                dirty={}
                while True:
                    pos=stream.tell()
                    raw=stream.readline()
                    if not raw.endswith(b'\n'):
                        stream.seek(pos)
                        break
                    data=json.loads(raw)
                    key=str(data['id'])
                    if 'file' in data:
                        file=Path(data['file']).resolve()
                        if not file.is_relative_to(opts.root) or len(events)>=500:
                            continue
                        name=data['name']
                        e=dict(id=key,agent='Node.js',aiRun=opts.ai_run,runtime=True,task=task,order=data['id'],
                               time=datetime.fromtimestamp(data['time']/1000,timezone.utc).isoformat(),
                               file=file.relative_to(opts.root).as_posix(),line=data['line'],label=name,fn=name,
                               title=opts.title or Path(opts.entry).name,parentCall=str(data.get('parent')) if str(data.get('parent')) in events else None,
                               state='Đã gọi',running=True,arguments=[dict(name=a['name'],value=value(a['name'],a['value'])) for a in data['args']])
                        events[key]=e
                    elif key in events:
                        e=events[key]
                        e.update(running=False,failed=data['failed'],elapsed=round(data['elapsed'],3),
                                 state='Lỗi' if data['failed'] else 'Đã trả về',
                                 result=None if data['failed'] else value(e['fn'],data['result']))
                    else:
                        continue
                    dirty[key]=e
                if complete and events:
                    for e in events.values():
                        if e['running']:
                            e.update(running=False,state='Chưa trả về')
                            dirty[e['id']]=e
                    e=next(reversed(events.values()))
                    e.update(finished=True,limited=len(events)>=500)
                    dirty[e['id']]=e
                if dirty:
                    history.save(list(dirty.values()),[])
                if complete:
                    if not events:
                        print('Không ghi được lời gọi. Hãy bọc hàm bằng trace_node.cjs.')
                    return proc.returncode
                time.sleep(.5)


if __name__=='__main__':
    if hasattr(sys.stdout,'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8')
    parser=argparse.ArgumentParser()
    parser.add_argument('--root',type=Path,default=Path.cwd())
    parser.add_argument('--start',help='Tên hàm bắt đầu ghi')
    parser.add_argument('--title')
    parser.add_argument('--ai-run',help='Mã lượt AI đã lưu trong cùng dự án')
    parser.add_argument('--node',action='store_true')
    parser.add_argument('--module',action='store_true')
    parser.add_argument('entry')
    parser.add_argument('args',nargs=argparse.REMAINDER)
    opts=parser.parse_args()
    opts.root=opts.root.resolve()
    if opts.node:
        sys.exit(run_node(opts))
    sys.argv=[opts.entry,*opts.args]
    sys.path[0]=str(Path.cwd() if opts.module else Path(opts.entry).resolve().parent)
    recorder=Recorder(opts.root,start=opts.start,title=opts.title,ai_run=opts.ai_run)
    print('CodeBranch',recorder.run,flush=True)
    with recorder:
        if opts.module:
            runpy.run_module(opts.entry,run_name='__main__',alter_sys=True)
        else:
            runpy.run_path(opts.entry,run_name='__main__')
    print(len(recorder.events),'lời gọi')
