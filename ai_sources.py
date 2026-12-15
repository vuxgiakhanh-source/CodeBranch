"""Read project-scoped Claude tool metadata without retaining prompts or tool output."""
from collections import deque
from pathlib import Path
import json
import re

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
                        self.ingest(json.loads(line),root)
                    except (ValueError,TypeError,AttributeError,KeyError,OSError):
                        continue
        except OSError:
            return

    def ingest(self,item,root):
        if not item.get('cwd') or not Path(item['cwd']).resolve().is_relative_to(root.resolve()):
            return
        parts=item.get('message',{}).get('content')
        if not isinstance(parts,list):
            return
        for part in parts:
            if part.get('type')=='tool_result':
                event=self.pending.pop(part.get('tool_use_id'),None)
                if event is not None:
                    event['state']='Công cụ báo lỗi' if part.get('is_error') else 'Đã phản hồi'
                    event['failed']=bool(part.get('is_error'))
                    self.archive.append(event)
            if part.get('type')!='tool_use' or not part.get('id'):
                continue
            labels={'Read':'Đọc tệp','Edit':'Yêu cầu sửa tệp','Write':'Yêu cầu ghi tệp',
                    'MultiEdit':'Yêu cầu sửa tệp','Grep':'Tìm trong mã','Glob':'Liệt kê tệp',
                    'Bash':'Chạy lệnh','Agent':'Giao việc cho agent','Task':'Giao việc cho agent'}
            name=part.get('name')
            args=part.get('input') or {}
            file=''
            if args.get('file_path'):
                full=(Path(item['cwd'])/args['file_path']).resolve()
                if full.is_relative_to(root.resolve()):
                    file=full.relative_to(root.resolve()).as_posix()
            event=dict(id=part['id'],label=labels.get(name,'Gọi công cụ'),time=item['timestamp'],
                       state='Đã gọi',file=file,task=item.get('promptId') or item.get('turnPromptId'))
            if name=='Bash':
                test=re.match(r'^(pytest|python -m unittest|npm test|node --test|go test|cargo test)\b',args.get('command',''))
                if test:
                    event.update(test=test[1],label='Chạy kiểm thử')
            self.pending[event['id']]=event
            self.events.appendleft(event)
            self.archive.append(event)
            if len(self.pending)>100:
                self.pending.pop(next(iter(self.pending)))
