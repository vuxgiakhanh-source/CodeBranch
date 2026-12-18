"""Short-lived evidence of overlapping edit requests, separate from change attribution."""
from datetime import datetime
from pathlib import Path
import time
import sqlite3
from collections import defaultdict,deque
from functools import lru_cache
from turn_review import agy_path, EDIT_TOOLS
from turn_results import sessions,rows

def marks(lines):
    return {hash(s.strip()) for s in lines if isinstance(s,str) and len(s.strip())>=6
            and not s.lstrip().startswith(('#','//','/*','*'))}

def stamp(v):
    try:return float(v) if isinstance(v,(int,float)) else datetime.fromisoformat(v).timestamp()
    except (TypeError,ValueError,OverflowError):return 0

def intent(event,paths,source,session):
    return dict(agent=source,session=session,task=event.get('task'),id=event.get('id'),
                paths=paths,at=stamp(event.get('savedAt') or event.get('time')),
                failed=event.get('failed') or event.get('exit') not in (0,None))

def conflicts(requests,lines,now=None):
    now=time.time() if now is None else now
    grouped=defaultdict(list)
    for req in requests:
        if req.get('failed') or not req['task'] or not req['session'] or not req['id'] or not 0<=now-req['at']<=90:continue
        for path,keys in req['paths'].items():
            if path:grouped[Path(path)].append((req,keys))
    result=[]
    for norm,entries in grouped.items():
        if len({r['session'] for r,_ in entries})<2:continue
        path=norm.as_posix()
        names=defaultdict(set)
        for (file,owner,name),body in lines.items():
            if Path(file)==norm:
                for key in marks(body):names[key].add((owner,name))
        def identify(keys):
            return {next(iter(names[k])) for k in keys if len(names[k])==1}
        agents=defaultdict(set)
        for req,keys in entries:
            agents[req['session'],req['agent']].update(identify(keys))
        for i,(a,left) in enumerate(agents.items()):
            for b,right in list(agents.items())[i+1:]:
                if a[0]==b[0]:continue
                same=left&right
                result.append(dict(path=path,agents=[a[1],b[1]],functions=sorted(
                    '.'.join(filter(None,k)) for k in same)))
    return sorted(result,key=lambda r:not r['functions'])

_cli=deque(maxlen=32)
def note_cli(root,sid,turn,data):
    paths={f['path']:marks(line[1:] for edit in f['edits'] for line in edit['diff'].splitlines()
                           if line.startswith(('+','-'))) for f in data.get('files',[])}
    _cli.append((Path(root).resolve(),intent(dict(id=turn,task=turn,time=time.time()),paths,
                'agy · '+sid[-8:],'agy:'+sid)))

def external(root):
    items=[r for p,r in _cli.copy() if p==root]
    try:
        for sid,file in list(sessions(root,'antigravity').items())[:4]:
            if time.time()-file.stat().st_mtime>100:continue
            stat=file.stat()
            items.extend(_read_ide(root,sid,file,stat.st_mtime_ns,stat.st_size))
    except (ValueError,AttributeError,TypeError,KeyError,sqlite3.Error,OSError):
        pass
    return items



@lru_cache(maxsize=8)
def _read_ide(root,sid,file,modified,size):
    items=[]
    task=None
    for row in rows(file):
        if row.get('type')=='USER_INPUT':
            task=str(row['step_index']) if type(row.get('step_index')) is int else None
        if not task or row.get('type')!='PLANNER_RESPONSE' or row.get('status') in ('FAILED','ERROR'):continue
        if time.time()-stamp(row.get('created_at'))>90:continue
        for i,call in enumerate(row.get('tool_calls') or []):
            if call.get('name') not in EDIT_TOOLS:continue
            args=call.get('args') or {}
            path=agy_path(root,args)
            keys=marks(line for part in args.get('ReplacementChunks') or [args]
                       for field in ('Target','TargetContent','Replacement','ReplacementContent')
                       for line in str(part.get(field) or '').splitlines())
            items.append(intent(dict(task=task,id=f"{row['step_index']}/{i}",time=row.get('created_at')),
                      {path:keys},'Antigravity IDE · '+sid[-8:],'ide:'+sid))
    return items
