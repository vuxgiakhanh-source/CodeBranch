"""Read project-scoped Claude tool metadata without retaining prompts or tool output."""
from collections import deque
from pathlib import Path
import json
import re
from turn_results import evidence
from turn_review import claude_saved, claude_test
from write_risks import marks

def claude_logs(root):
    folder=Path.home()/'.claude/projects'/re.sub('[^a-zA-Z0-9]','-',str(root))
    if not folder.exists() and folder.parent.exists():
        folder=next((d for d in folder.parent.iterdir() if d.name.casefold()==folder.name.casefold()),folder)
    try:
        return sorted(folder.glob('*.jsonl'),key=lambda p:p.stat().st_mtime,reverse=True)[:4]
    except OSError:
        return []

class ClaudeFeed:
    def __init__(self):
        self.offset=0
        self.events=deque(maxlen=30)
        self.pending={}
        self.archive=[]
        self.prompt=None
        self.parents={}
        self.writes=deque(maxlen=32)

    def read(self,path,root):
        try:
            with path.open('rb') as f:
                size=path.stat().st_size
                if size<self.offset:
                    self.__init__()
                f.seek(self.offset)
                for line in iter(f.readline,b''):
                    if not line.endswith(b'\n'):
                        break
                    self.offset=f.tell()
                    if len(line)>4_000_000:
                        continue
                    try:
                        item=json.loads(line)
                        if item.get('sessionId') in (None,path.stem):
                            self.ingest(item,root)
                    except (ValueError,TypeError,AttributeError,KeyError,OSError):
                        continue
        except OSError:
            return

    def ingest(self,item,root):
        if not item.get('cwd') or not Path(item['cwd']).resolve().is_relative_to(root.resolve()):
            return
        if item.get('isSidechain') or item.get('type')=='api-request-blob':
            return
        message=item.get('message') or {}
        parts=message.get('content')
        role=item.get('type')
        key=item.get('uuid')
        task=self.parents.get(item.get('parentUuid')) if key else self.prompt
        result=isinstance(parts,list) and any(isinstance(p,dict) and p.get('type')=='tool_result' for p in parts)
        if role=='user' and not result and not item.get('isMeta'):
            task=self.prompt=item.get('promptId') or item.get('turnPromptId') or key
        elif item.get('isCompactSummary'):
            task=None
        elif not result:
            task=item.get('promptId') or item.get('turnPromptId') or task
        if key:
            self.parents[key]=task
        if not isinstance(parts,list):
            return
        if (role=='assistant' and key and task and message.get('stop_reason')=='end_turn'
                and any(p.get('type')=='text' for p in parts)):
            end=dict(id=key,task=task,lifecycle='task_complete',time=item['timestamp'],
                     state='Đã kết thúc lượt',label='Đã kết thúc lượt',file='')
            self.events.appendleft(end)
            self.archive.append(end)
        for part in parts:
            if part.get('type')=='tool_result' and role in ('user',None):
                token=(task,part.get('tool_use_id'))
                pending=self.pending.pop(token,None)
                if pending is not None:
                    event,name,cwd,background=pending
                    detail=item.get('toolUseResult')
                    if not isinstance(detail,dict) or len(parts)!=1:
                        detail={}
                    event['state']='Công cụ báo lỗi' if part.get('is_error') else 'Đã phản hồi'
                    event['failed']=bool(part.get('is_error'))
                    if name in ('Edit','Write','MultiEdit') and claude_saved(root,cwd,event['file'],part,detail):
                        event.update(saved=True,savedAt=item['timestamp'],state='Đã lưu')
                    if event.get('test') and not background:
                        run=dict(label=event['test'],test=True)
                        claude_test(run,part,detail)
                        if run.get('summary'):
                            event['testSummary']=run['summary']
                    self.archive.append(event)
            if role not in ('assistant',None) or part.get('type')!='tool_use' or not part.get('id'):
                continue
            labels={'Read':'Đọc tệp','Edit':'Yêu cầu sửa tệp','Write':'Yêu cầu ghi tệp',
                    'MultiEdit':'Yêu cầu sửa tệp','Grep':'Tìm trong mã','Glob':'Liệt kê tệp',
                    'Bash':'Chạy lệnh','PowerShell':'Chạy lệnh','Agent':'Giao việc cho agent','Task':'Giao việc cho agent'}
            name=part.get('name')
            args=part.get('input') or {}
            file=''
            if args.get('file_path'):
                full=(Path(item['cwd'])/args['file_path']).resolve()
                if full.is_relative_to(root.resolve()):
                    file=full.relative_to(root.resolve()).as_posix()
            event=dict(id=part['id'],label=labels.get(name,'Gọi công cụ'),time=item['timestamp'],
                       state='Đã gọi',file=file,task=task)
            if file and name in ('Edit','Write','MultiEdit'):
                keys=marks(line for edit in args.get('edits') or [args]
                           for field in ('old_string','new_string','content')
                           for line in str(edit.get(field) or '').splitlines())
                self.writes.append((event,{file:keys}))
            if name in ('Bash','PowerShell'):
                run=evidence(args.get('command'))
                if run['test']:
                    event.update(test=run['label'],label='Chạy kiểm thử')
            self.pending[task,event['id']]=(event,name,Path(item['cwd']),args.get('run_in_background'))
            self.events.appendleft(event)
            self.archive.append(event)
            if len(self.pending)>100:
                self.pending.pop(next(iter(self.pending)))
