"""Local syntax indexing. Only source text crosses the Node subprocess boundary."""
from pathlib import Path
import hashlib
import subprocess
import json
import os

EXTENSIONS={'.js','.mjs','.cjs','.jsx','.ts','.tsx','.go','.java'}
_cache={}

def index_other(root, paths, rows, calls, errors, signatures, lines, functions, fingerprints):
    sources={}
    keys={}
    missing=[]
    for p in paths:
        path=p.relative_to(root).as_posix()
        try:
            if not p.resolve().is_relative_to(root.resolve()) or p.stat().st_size>2_000_000:
                errors.append(path)
                continue
            raw=p.read_bytes()
            digest=hashlib.sha256(raw).hexdigest()
            source=raw.decode('utf-8-sig')
        except (OSError,UnicodeError):
            errors.append(path)
            continue
        if fingerprints is not None:
            fingerprints[path]=digest
        sources[path]=source
        keys[path]=(p.suffix,digest)
        if keys[path] not in _cache:
            missing.append((path,source))
    for i in range(0,len(missing),40):
        batch=missing[i:i+40]
        try:
            proc=subprocess.run(['node',str(Path(__file__).with_name('analyze.cjs'))],
                input=json.dumps(batch).encode(),stdout=subprocess.PIPE,stderr=subprocess.PIPE,
                creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0),timeout=35,check=True)
            for line in proc.stdout.splitlines():
                path,data=json.loads(line)
                _cache[keys[path]]=data
        except (OSError,subprocess.SubprocessError,ValueError):
            continue
    for path,source in sources.items():
        data=_cache.get(keys[path])
        if data is None:
            errors.append(path)
            continue
        body=source.splitlines()
        symbols={}
        pending=[]
        for fn in data:
            owner,name=fn['owner'],fn['name']
            start=fn['start']
            position=len(rows)
            symbols.setdefault((owner,name),[]).append(position)
            if len(symbols[owner,name])>1:
                owner=(owner+' ' if owner else '')+'#'+str(len(symbols[owner,name]))
            key=(path,owner,name)
            rows.append([path,name,start,', '.join(a[0] for a in fn['params']),owner])
            if functions is not None:
                functions.append(fn)
            segment=body[start-1:fn['end']]
            if lines is not None:
                lines[key]=segment
            signatures[key]=hashlib.sha256('\n'.join(segment).encode()).hexdigest()
            for target,line,member in fn['refs']:
                scope=owner if member or path.endswith('.java') else ''
                pending.append((position,(scope,target),line))
        for caller,key,line in pending:
            hits=symbols.get(key,[])
            if len(hits)==1 and hits[0]!=caller:
                calls.append([caller,hits[0],line])
    keep=set(keys.values())
    for key in list(_cache):
        if key not in keep:
            del _cache[key]
