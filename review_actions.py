"""Local review decisions and conservative, preview-first reversal of recorded text edits."""
from pathlib import Path
from difflib import unified_diff
import os
import re
import tempfile
import time
import uuid

class Unsafe(ValueError):
    pass

def target(root,name):
    rel=Path(name)
    if (not rel.parts or rel.anchor or ':' in name or '\\' in name or
            any(p in ('.','..') or p.startswith('.') or p.endswith((' ','.')) for p in rel.parts)):
        raise Unsafe('Đường dẫn không được hỗ trợ.')
    path=root/rel
    if path.resolve()!=path or not path.is_file() or path.stat().st_nlink!=1:
        raise Unsafe('Thiếu tệp gốc, đường dẫn liên kết hoặc tệp đã di chuyển.')
    if path.stat().st_size>2_000_000:
        raise Unsafe('Tệp vượt giới hạn 2 MB.')
    return path

def hunks(edit):
    if edit.get('truncated') or edit.get('source')=='CodeBranch' or edit.get('unsupported'):
        raise Unsafe('Diff rút gọn, đổi tên hoặc thiếu bản ghi trực tiếp.')
    if not edit.get('diff'):
        raise Unsafe('Thiếu diff gốc. Mở tệp để đối chiếu với lịch sử trước khi sửa thủ công.')
    lines=edit['diff'].replace('\r\n','\n').split('\n')
    if lines and lines[-1]=='':lines.pop()
    if lines and lines[0].startswith('diff --git '):
        lines.pop(0)
        if lines and lines[0].startswith('index '):lines.pop(0)
    if len(lines)>=2 and lines[0].startswith('--- ') and lines[1].startswith('+++ '):
        if '/dev/null' in lines[0]+lines[1]:
            raise Unsafe('Không tự tạo lại hay xoá tệp.')
        lines=lines[2:]
    blocks=[]
    counts=[]
    for line in lines:
        match=re.fullmatch(r'@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@.*',line)
        if match:
            blocks.append([])
            counts.append(match.groups())
        elif line and line[0] in ' +-':
            if not blocks:
                blocks.append([])
                counts.append((None,None))
            blocks[-1].append(line)
        else:
            raise Unsafe('Định dạng diff chưa đủ an toàn.')
    if not blocks or len(blocks)>100:
        raise Unsafe('Không có diff đầy đủ hoặc quá nhiều đoạn.')
    for block,(old,new) in zip(blocks,counts):
        if ((old is not None and int(old)!=sum(l[0]!='+' for l in block)) or
                (new is not None and int(new)!=sum(l[0]!='-' for l in block))):
            raise Unsafe('Số dòng trong diff không khớp.')
    return blocks

def reverse_bytes(raw,edits,skipped=None):
    if not edits or len(edits)>100 or b'\0' in raw:
        raise Unsafe('Chỉ hỗ trợ tệp văn bản và diff đầy đủ.')
    bom=b'\xef\xbb\xbf' if raw.startswith(b'\xef\xbb\xbf') else b''
    text=raw[len(bom):].decode('utf8')
    nl='\r\n' if '\r\n' in text else '\n'
    if '\r' in text.replace(nl,'') or '\n' in text.replace(nl,''):
        raise Unsafe('Xuống dòng không đồng nhất.')
    rows=text.split(nl)
    if text.endswith(nl):rows.pop()
    for edit in reversed(edits):
        ranges=[]
        blocks=hunks(edit)
        for number,block in enumerate(blocks,1):
            before=[l[1:] for l in block if l[0]!='+']
            after=[l[1:] for l in block if l[0]!='-']
            if not after or not before or before==after or not any(s.strip() for s in after):
                raise Unsafe('Thiếu ngữ cảnh để đảo đoạn thêm hoặc xoá.')
            at=None
            for i,line in enumerate(rows):
                if line==after[0] and rows[i:i+len(after)]==after:
                    if at is not None:raise Unsafe('Có nhiều đoạn giống nhau. Không tự chọn vị trí.')
                    at=i
            if at is None and skipped is not None and len(edits)==1 and len(blocks)>1:
                skipped.append(number)
                continue
            if at is None or ranges and at<ranges[-1][1]:
                raise Unsafe('Mã đã đổi hoặc chồng lên lần sửa sau. Giữ nguyên tệp.')
            ranges.append((at,at+len(after),before))
        for start,end,original in reversed(ranges):
            rows[start:end]=original
    out=bom+(nl.join(rows)+(nl if text.endswith(nl) else '')).encode()
    if out==raw and skipped:raise Unsafe('Mọi đoạn đều đã đổi. Giữ nguyên tệp.')
    if out==raw:raise Unsafe('Không còn thay đổi cần hoàn tác.')
    return out

def prepare(root,data,html=False):
    if not data.get('linked') or data.get('legacy') or data.get('error'):
        raise Unsafe('Không có bằng chứng sửa của lượt này.')
    if data.get('status')=='inProgress' or any(a.get('status')=='inProgress' for a in data.get('attempts',[])):
        raise Unsafe('Đợi lượt sửa kết thúc trước khi tiếp tục.')
    files,plan=[],{}
    total=0
    for entry in data.get('files',[]):
        name=entry['path']
        if html and not name.lower().endswith(('.html','.htm')):continue
        row={'path':name}
        files.append(row)
        try:
            path=target(root,name)
            if path in plan:raise Unsafe('Trùng đường dẫn.')
            raw=path.read_bytes()
            if len(raw)>2_000_000:raise Unsafe('Tệp quá lớn.')
            skipped=[]
            out=reverse_bytes(raw,entry['edits'],None if html else skipped)
            if skipped:
                row['warning']='Chỉ hoàn tác một phần. Giữ nguyên đoạn đã đổi số '+', '.join(map(str,skipped))+' trong diff gốc.'
            total+=len(raw)+len(out)
            if total>12_000_000:raise Unsafe('Vượt giới hạn xem trước.')
            if html:
                row.update(before=out.decode('utf-8-sig'),after=raw.decode('utf-8-sig'))
            else:
                diff='\n'.join(unified_diff(raw.decode('utf8').splitlines(),out.decode('utf8').splitlines(),lineterm=''))
                if not diff or len(diff)>160000:raise Unsafe('Không hiển thị được toàn bộ diff.')
                row['diff']=diff
                plan[path]=(raw,out)
        except Unsafe as e:
            row['error']=str(e)
        except (ValueError,KeyError,TypeError,OSError,RuntimeError):
            row['error']='Không đọc được văn bản UTF-8 hoặc thiếu diff.'
    if not files:raise Unsafe('Không có tệp phù hợp.')
    return files,plan

def replace(path,expected,body):
    temp=None
    try:
        with tempfile.NamedTemporaryFile(dir=path.parent,delete=False) as f:
            temp=Path(f.name)
            f.write(body)
            f.flush()
            os.fsync(f.fileno())
        os.chmod(temp,path.stat().st_mode)
        if path.resolve()!=path or path.stat().st_nlink!=1 or path.read_bytes()!=expected:
            raise Unsafe('Tệp đã đổi sau khi xem trước. Hãy xem lại.')
        temp.replace(path)
    finally:
        if temp:temp.unlink(missing_ok=True)

def apply(root,plan,base,valid):
    if not plan or not valid():raise Unsafe('Lựa chọn đã thay đổi.')
    for path,(raw,_) in plan.items():
        if target(root,path.relative_to(root).as_posix()).read_bytes()!=raw:
            raise Unsafe('Tệp đã đổi sau khi xem trước. Chưa ghi tệp nào.')
    backup=base/(time.strftime('%Y%m%d-%H%M%S')+'-'+uuid.uuid4().hex[:8])
    for path,(raw,_) in plan.items():
        old=backup/path.relative_to(root)
        old.parent.mkdir(parents=True,exist_ok=True)
        old.write_bytes(raw)
    done=[]
    try:
        for path,(raw,out) in plan.items():
            if not valid():raise Unsafe('Dự án đã đổi.')
            replace(path,raw,out)
            done.append(path)
    except (OSError,Unsafe) as e:
        failed=[]
        for path in reversed(done):
            raw,out=plan[path]
            try:replace(path,out,raw)
            except (OSError,Unsafe):failed.append(path.name)
        if failed:raise Unsafe('Cần kiểm tra '+', '.join(failed)+' · Bản sao tại '+str(backup)) from e
        raise Unsafe('Đã dừng do tệp thay đổi hoặc bị khóa. Không giữ thay đổi hoàn tác.') from e
    return dict(count=len(done),backup=str(backup))
