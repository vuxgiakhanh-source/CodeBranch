"""Review only the requested turn. Never reconstruct historical edits from today's checkout."""
from difflib import unified_diff
import hashlib
from pathlib import Path
import re

from turn_results import evidence, rows, sessions, turn, test_summary


def local_path(root, raw, cwd=None):
    if not isinstance(raw, str) or not raw.strip() or raw.startswith(('\\\\', '//')):
        return None
    try:
        path = ((cwd or root) / raw).resolve().relative_to(root)
        return path.as_posix() if path.parts else None
    except (OSError, ValueError, RuntimeError):
        return None


def review():
    return dict(linked=True, files=[], attempts=[], runs=[])


def patch(old, new, name='Đoạn thay thế · số dòng tương đối'):
    if not isinstance(old, str) or not isinstance(new, str):
        return dict(diff='')
    if len(old)+len(new)>160000:
        return dict(diff='', truncated=True)
    before, after = old.splitlines(), new.splitlines()
    if len(before)+len(after)>5000:
        return dict(diff='', truncated=True)
    lines = list(unified_diff(before, after, lineterm='', n=2))[2:]
    return dict(diff='\n'.join(lines[:500]), name=name, truncated=len(lines)>500)


def saved(data, path, edits):
    entry = next((f for f in data['files'] if f['path']==path), None)
    if not entry:
        entry = dict(path=path, edits=[])
        data['files'].append(entry)
    entry['edits'].extend(edits or [dict(diff='')])
    if any(r['test'] for r in data['runs']):
        data['editedAfterTest'] = True


def claude_saved(root, cwd, path, result, detail):
    actual = detail.get('filePath')
    if not path or actual and local_path(root, actual, cwd) != path:
        return False
    error = result.get('is_error')
    return error is False or bool(error is None and actual and
        ('structuredPatch' in detail or detail.get('type') in ('create','update')))


def claude_test(run, part, detail):
    if not detail.get('backgroundTaskId') and not detail.get('interrupted'):
        output = '\n'.join(str(detail.get(k) or '') for k in ('stdout','stderr')).strip()
        test_summary(run,output or part.get('content'))


def claude_edit(data, root, cwd, call, result, detail):
    args = call.get('input') or {}
    path = local_path(root, args.get('file_path'), cwd)
    if not path:
        return
    actual = detail.get('filePath')
    if actual and local_path(root, actual, cwd) != path:
        return
    error = result.get('is_error')
    if not claude_saved(root, cwd, path, result, detail):
        data['attempts'].append(dict(path=path, status='failed' if error else 'unknown'))
        return
    hunks = detail.get('structuredPatch') or []
    edits = []
    if hunks:
        lines = []
        for h in hunks:
            if not isinstance(h, dict) or not isinstance(h.get('lines'),list):
                continue
            old=h.get('oldLines',sum(line.startswith((' ','-')) for line in h['lines']))
            new=h.get('newLines',sum(line.startswith((' ','+')) for line in h['lines']))
            lines.append(f"@@ -{h.get('oldStart',1)},{old} +{h.get('newStart',1)},{new} @@")
            lines.extend(h['lines'])
        edits.append(dict(diff='\n'.join(lines[:500])[:80000],truncated=len(lines)>500 or sum(map(len,lines))>80000))
    elif not detail.get('userModified'):
        if call['name']=='Write':
            old = '' if detail.get('type')=='create' else detail.get('originalFile')
            edits.append(patch(old, detail.get('content'), 'Nội dung ghi trong nhật ký'))
            if detail.get('type')=='create' and isinstance(detail.get('content'),str):
                edits[-1]['created']=True
                edits[-1]['savedVersion']=hashlib.sha256(detail['content'].encode()).hexdigest()
        else:
            for edit in args.get('edits') or [args]:
                edits.append(patch(edit.get('old_string'), edit.get('new_string')))
    saved(data, path, edits)


def claude_review(items, root, sid, target):
    # A missing target builds the lightweight command archive with the same prompt boundaries.
    archive = target is None
    data, turns = review(), {}
    parents, calls, seen = {}, {}, set()
    found = False
    for row in items:
        key = row.get('uuid')
        if (not key or row.get('sessionId')!=sid or row.get('isSidechain') or not row.get('cwd')):
            continue
        cwd = Path(row['cwd']).resolve()
        if not cwd.is_relative_to(root):
            continue
        if key in seen:
            if not archive and (key==target or parents.get(key)==target):
                return None
            continue
        seen.add(key)
        parts = (row.get('message') or {}).get('content') or []
        if isinstance(parts,str):
            parts = [dict(type='text', text=parts)]
        parts = [p for p in parts if isinstance(p,dict)]
        owner = parents.get(row.get('parentUuid'))
        attachment = row.get('attachment') or {}
        if row.get('isCompactSummary'):
            owner = None
        elif attachment.get('type')=='queued_command' and (attachment.get('origin') or {}).get('kind')=='human':
            owner = key
            found |= key==target
            if key==target:
                data['continuation']=True
        elif (row.get('type')=='user' and not row.get('isMeta') and
              not any(p.get('type')=='tool_result' for p in parts) and
              any(p.get('type')=='image' or p.get('type')=='text' and p.get('text','').strip() for p in parts)):
            owner = key
            found |= key==target
        parents[key] = owner
        if key==target and owner==key and not archive:
            data['runtimeTask']=row.get('promptId') or row.get('turnPromptId') or key
        if archive and owner==key:
            prompt = attachment.get('prompt') or parts
            text = prompt if isinstance(prompt,str) else '\n'.join(
                p.get('text','') for p in prompt if isinstance(p,dict) and p.get('type')=='text')
            turns[key] = turn(key,text or 'Tin nhắn có ảnh')
        if owner is None or not archive and owner != target:
            continue
        if (not archive and row.get('type')=='assistant' and
                row['message'].get('stop_reason')=='end_turn' and any(p.get('type')=='text' for p in parts)):
            data['status']='completed'
        for part in parts:
            if part.get('type')=='tool_use' and row.get('type')=='assistant' and part.get('id'):
                tool = part['id']
                if (owner,tool) in calls:
                    continue
                run = None
                if part.get('name') in ('Bash','PowerShell'):
                    run = evidence((part.get('input') or {}).get('command'))
                    run.update(id=tool)
                    current = turns[owner] if archive else data
                    current['runs'].append(run)
                    if run['test']:
                        current.pop('editedAfterTest', None)
                if run or not archive and part.get('name') in ('Edit','Write','MultiEdit'):
                    calls[owner,tool] = (part, cwd, run)
            elif part.get('type')=='tool_result' and row.get('type')=='user':
                call = calls.pop((owner,part.get('tool_use_id')), None)
                if not call:
                    continue
                request, base, run = call
                detail = row.get('toolUseResult')
                if not isinstance(detail,dict) or len(parts)!=1:
                    detail = {}
                if run:
                    if run['test'] and not (request.get('input') or {}).get('run_in_background'):
                        claude_test(run,part,detail)
                    if part.get('is_error') is True:
                        run['state']='failed'
                    elif (part.get('is_error') is False and not detail.get('backgroundTaskId')
                          and not (request.get('input') or {}).get('run_in_background')):
                        run['state']='reported'
                elif request.get('name') in ('Edit','Write','MultiEdit'):
                    claude_edit(data,root,base,request,part,detail)
    if archive:
        return list(turns.values())
    for request, base, run in calls.values():
        if request.get('name') in ('Edit','Write','MultiEdit'):
            claude_edit(data,root,base,request,{}, {})
    return data if found else None


EDIT_TOOLS = ('edit_file','write_to_file','replace_file_content','multi_replace_file_content','write_file')


def agy_path(root,args):
    return local_path(root,args.get('Path') or args.get('TargetFile'))


def agy_step(data,root,name,args,key,status,output=''):
    if name=='run_command':
        run = evidence(args.get('CommandLine'))
        run.update(id=key,state=status)
        if run['test']:
            data.pop('editedAfterTest',None)
            test_summary(run,output)
        match = re.match(r'(?:Duration: [^\r\n]{1,60}\r?\n)?(?:The command|Command) exited with code (-?\d+)\.(?:\r?\n|$)',output)
        if match and status=='reported':
            run.update(code=int(match[1]),state='ok' if int(match[1])==0 else 'failed')
        data['runs'].append(run)
    elif name in EDIT_TOOLS:
        path = agy_path(root,args)
        if not path:
            return
        if status!='reported':
            data['attempts'].append(dict(path=path,status=status))
            return
        edits = []
        chunks=args.get('ReplacementChunks') or [args]
        for chunk in chunks if isinstance(chunks,list) else [{}]:
            if not isinstance(chunk,dict):chunk={}
            edits.append(patch(chunk.get('Target',chunk.get('TargetContent')),chunk.get('Replacement',chunk.get('ReplacementContent'))))
        saved(data,path,edits)


def ide_review(items,root,target):
    data = review()
    archive = target is None
    turns = []
    last, found, active, pending = None, False, False, []
    def flush():
        for name,args,key in pending:
            if not archive or name=='run_command':
                agy_step(data,root,name,args,key,'unknown')
        pending.clear()
    for row in items:
        idx = row.get('step_index')
        kind = row.get('type')
        if active and (type(idx)!=int or idx!=last+1 or kind=='USER_INPUT'):
            flush()
            active = False
        if archive and kind=='USER_INPUT' and type(idx)==int:
            content = row.get('content') or ''
            prompt = re.match(r'\s*<USER_REQUEST>(.*?)</USER_REQUEST>',content,re.S)
            data = turn(idx,prompt[1] if prompt else content)
            turns.append(data)
            active = True
        elif kind=='USER_INPUT' and type(idx)==int and str(idx)==target:
            if found:
                return None
            active = found = True
        if not active:
            continue
        last = idx
        if kind=='PLANNER_RESPONSE':
            flush()
            calls=row.get('tool_calls') or []
            for pos,c in enumerate(calls):
                pending.append((c.get('name'),c.get('args') or {},f'{idx}/{pos}'))
            parallel = len(pending)>1
        elif kind=='GENERIC' and pending:
            output = re.sub(r'^(?:Created At: [^\n]+\nCompleted At: [^\n]+\n+){1,2}', '', row.get('content') or '')
            match = re.match(r'Made \d+ replacements? in (.+?) starting at line \d+',output)
            candidates = [] if archive else [c for c in pending if c[0] in EDIT_TOOLS and match and
                          agy_path(root,c[1])==local_path(root,match[1])]
            if len(candidates)==1:
                call=candidates[0]
            elif not parallel:
                call=pending[0]
            else:
                continue
            pending.remove(call)
            status='unknown'
            if row.get('status') in ('ERROR','FAILED'):
                status='failed'
            elif row.get('status')=='DONE' and (candidates or call[0]=='run_command' and
                    re.match(r'(?:The command|Command) exited with code -?\d+\.',output)):
                status='reported'
            if not archive or call[0]=='run_command':
                agy_step(data,root,*call,status,output)
        else:
            flush()
    flush()
    if archive:
        return turns
    return data if found else None


def cli_review(events,root,sid,captured=None):
    steps = {}
    for event in events:
        step = event.get('step_update') or {}
        idx = step.get('step_index')
        if event.get('event')=='step_update' and step.get('conversation_id')==sid and type(idx)==int:
            steps[idx]=step
    data=review()
    for idx,step in sorted(steps.items()):
        info=step.get('tool_info') or {}
        name=info.get('name')
        if not name or name!=step.get('tool_name',name):
            continue
        status='failed' if info.get('error') or step.get('state') in ('ERROR','FAILED') else (
            'reported' if step.get('state')=='DONE' else 'unknown')
        args=info.get('parameters') or {}
        observed=None
        if captured and name in EDIT_TOOLS and status=='reported':
            path=agy_path(root,args)
            observed=captured.get((sid,idx,name,path))
        if observed:
            direct=review()
            agy_step(direct,root,name,args,str(idx),status)
            edits=direct['files'][0]['edits']
            # Do not combine a partial tool diff with the same observed changes.
            if any(not e.get('diff') or e.get('truncated') for e in edits) and not observed.get('truncated'):
                edits=[observed]
            saved(data,path,edits)
        else:
            agy_step(data,root,name,args,str(idx),status,info.get('output') or '')
    data['status']='completed'
    return data


def lookup(root,source,thread,target):
    root = Path(root).resolve()
    if source=='antigravity' and not thread.startswith('ide:'):
        from antigravity_chat import stored_review
        return stored_review(root,thread,target)
    sid = thread.removeprefix('ide:') if source=='antigravity' else thread
    path = sessions(root,source).get(sid)
    if not path:
        return None
    if source=='claude':
        return claude_review(rows(path),root,sid,target)
    if source=='antigravity':
        return ide_review(rows(path),root,target)
