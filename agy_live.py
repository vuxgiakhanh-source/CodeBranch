"""In-process observation of Antigravity CLI tool steps. Never read historical files."""
from collections import OrderedDict
from datetime import datetime, timezone
from pathlib import Path
from threading import Lock
from uuid import UUID, uuid4
import time

from review_actions import target, Unsafe
from turn_review import EDIT_TOOLS, agy_path, agy_step, patch, review

_lock = Lock()
_recent = OrderedDict()


def events(root):
    with _lock:
        cutoff = time.monotonic() - 300
        return [dict(row) for base, when, rows in list(_recent.values())[::-1]
                if base == root and when >= cutoff for row in reversed(rows.values())]


def snapshot(root, path):
    if Path(path).suffix.lower() not in {'.py','.js','.ts','.tsx','.jsx','.mjs','.cjs','.java',
            '.cs','.go','.rb','.php','.rs','.c','.h','.cc','.cpp','.hpp','.html','.css','.vue','.fxml'}:
        return None
    try:
        file = target(root, path)
        if file.stat().st_size > 80000:
            return None
        raw = file.read_bytes()
        if len(raw) <= 80000 and b'\0' not in raw:
            return raw.decode('utf-8')
    except (OSError, ValueError, Unsafe):
        pass


class Observer:
    def __init__(self, root, thread):
        self.root = Path(root).resolve()
        self.sid = thread
        self.task = uuid4().hex
        self.before = {}
        self.reads = OrderedDict()
        self.commands = set()
        self.captured = {}
        self.rows = {}
        self.finished = set()

    def emit(self, idx, **fields):
        now = datetime.now(timezone.utc).isoformat()
        started=self.rows.get(idx,{}).get('time',now)
        if fields.get('saved'):
            fields['savedAt']=now
        row = dict(id=self.task+':'+str(idx), time=started, task=self.task,
                   agent='Antigravity CLI · '+self.sid[-8:], sessionKey=self.sid, **fields)
        with _lock:
            self.rows[idx] = row
            _recent[self.task] = self.root, time.monotonic(), self.rows
            while len(_recent)>16:
                _recent.popitem(last=False)

    def update(self, event):
        step = event.get('step_update') or {}
        sid = step.get('conversation_id')
        idx = step.get('step_index')
        if (event.get('event')!='step_update' or type(idx)!=int or idx<0 or idx in self.finished
                or not isinstance(sid,str) or self.sid and sid!=self.sid):
            return
        if not self.sid:
            if str(UUID(sid))!=sid:
                return
            self.sid=sid
        info=step.get('tool_info') or {}
        name=info.get('name')
        if not name or name!=step.get('tool_name',name):
            return
        state=step.get('state')
        active=state=='ACTIVE'
        if not active:
            self.finished.add(idx)
        failed=bool(info.get('error')) or state in ('ERROR','FAILED')
        done=state=='DONE' and not failed
        args=info.get('parameters') or {}
        fields=dict(failed=failed,state='Đã gọi' if active else 'Báo lỗi' if failed else 'Đã phản hồi')
        if name=='run_command':
            self.reads.clear()
            if active:
                self.commands.add(idx)
            else:
                self.commands.discard(idx)
            for key in self.before:
                self.before[key]=None
        if name in EDIT_TOOLS or name=='read_file':
            path=agy_path(self.root,args)
            if not path:
                return
            fields.update(file=path,label='Đọc tệp' if name=='read_file' else 'Yêu cầu sửa tệp')
            file=Path(path)
            if name=='read_file':
                if not active:
                    self.reads.pop(file,None)
                    if done and not self.commands and not any(Path(k[-1])==file for k in self.before):
                        text=snapshot(self.root,path)
                        if text is not None:
                            self.reads[file]=(idx,text)
                            if len(self.reads)>32:
                                self.reads.popitem(last=False)
            else:
                key=(sid,idx,name,path)
                if active and key not in self.before:
                    # Parallel tools on one path do not have unique before/after boundaries.
                    overlaps=[k for k in self.before if Path(k[-1])==Path(path)]
                    for k in overlaps:
                        self.before[k]=None
                    if len(self.before)<32:
                        self.before[key]=None if overlaps or self.commands else snapshot(self.root,path)
                    else:
                        self.reads.pop(file,None)
                if not active:
                    old=self.before.pop(key,None)
                    prior=self.reads.pop(file,None)
                    if done:
                        fields.update(saved=True,state='Đã lưu')
                        if old is not None:
                            new=snapshot(self.root,path)
                            label='Thay đổi quan sát trong bước agy'
                            # agy can deliver ACTIVE after writing. Only reuse a successful
                            # read in this turn, once, when the edit interval was unambiguous.
                            if new==old and prior and prior[0]<idx:
                                old=prior[1]
                                label='Thay đổi quan sát từ lần đọc đến khi agy báo đã lưu'
                            if new is not None and new!=old:
                                edit=patch(old,new,label)
                                if edit.get('diff'):
                                    edit['source']='CodeBranch'
                                    self.captured[key]=edit
        elif name=='run_command':
            data=review()
            agy_step(data,self.root,name,args,str(idx),'failed' if failed else 'reported' if done else 'unknown',info.get('output') or '')
            run=data['runs'][0]
            fields.update(label=run['label'],exit=run.get('code'),failed=run['state']=='failed')
            if run['test']:
                fields.update(label='Chạy kiểm thử',test=run['label'],testSummary=run.get('summary'))
        else:
            return
        self.emit(idx,**fields)

    def finish(self,success):
        self.before.clear()
        self.reads.clear()
        self.commands.clear()
        if self.sid and self.rows:
            self.emit('end',label='Kết thúc lượt' if success else 'Đã dừng lượt',state='Đã ghi nhận',
                      lifecycle='task_complete' if success else 'turn_aborted')
