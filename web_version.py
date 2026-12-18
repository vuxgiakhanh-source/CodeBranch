"""Compare an exact turn's edits with text actually served during a browser trial."""
import base64
import hashlib
import http.client
import json
from pathlib import Path
import re
from urllib.parse import unquote, urlsplit
from urllib.request import url2pathname

import psutil
from review_actions import target, Unsafe, reverse_bytes
from web_login import binding

WEB = ('.html','.htm','.js','.jsx','.mjs','.cjs','.ts','.tsx','.vue','.svelte','.css','.scss','.less','.sass','.astro')
LIMIT = 2_000_000
MARKER = re.compile(rb'[#@]\s*sourceMappingURL=([^\s*]+)(?:\s*\*/)?\s*$')


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def compare(raw, edits):
    """An inverse patch proves the recorded hunks, never the entire file."""
    if not edits or len(edits)>100 or not raw or len(raw)>LIMIT:
        return 'unknown'
    version = edits[-1].get('savedVersion')
    if version and re.fullmatch('[a-f0-9]{64}', version):
        return 'exact' if digest(raw)==version else 'different'
    try:
        reverse_bytes(raw, edits)
        return 'patch'
    except (Unsafe,UnicodeError):
        pass
    # Only call a previous version when the complete old context still exists.
    if len(edits)==1:
        edit = edits[0]
        lines = (edit.get('diff') or '').splitlines()
        if any(line.startswith(('--- ', '+++ ')) for line in lines):
            return 'unknown'
        inverse = []
        for line in lines:
            header = re.fullmatch(r'@@ -([\d,]+) \+([\d,]+) @@.*', line)
            if header:
                line = f'@@ -{header[2]} +{header[1]} @@'
            elif line.startswith(('+','-')):
                line = ('-' if line[0]=='+' else '+') + line[1:]
            inverse.append(line)
        try:
            reverse_bytes(raw,[dict(edit,diff='\n'.join(inverse))])
            return 'different'
        except (Unsafe,UnicodeError):
            pass
    return 'unknown'


def local(root, name):
    try:
        return target(root,name).read_bytes()
    except (OSError,Unsafe,RuntimeError):
        return None


class Version:
    def __init__(self, root, origin, data):
        self.root, self.origin = root, origin
        self.server = binding(root, origin, '')
        self.cwd = Path(psutil.Process(self.server[0][0]).cwd()).resolve()
        if not self.cwd.is_relative_to(root):
            raise ValueError('Máy chủ không thuộc dự án.')
        self.files = {f['path']:f['edits'] for f in data['files'] if f['path'].lower().endswith(WEB)}
        self.before, self.disk, self.served = {}, {}, {}
        self.routes, self.built = set(), {}
        self.asset_changed = False
        self.seen, self.maps, self.budget = set(), {}, 24_000_000
        for name, edits in list(self.files.items())[:80]:
            raw = local(root,name)
            self.before[name] = digest(raw) if raw is not None else None
            self.disk[name] = compare(raw, edits)

    def identify(self, path):
        try:
            name = path.relative_to(self.root).as_posix()
            if '..' not in path.parts and name in self.before:
                return name
        except ValueError:
            pass

    def record(self, path, raw, build=False):
        name = self.identify(path)
        if name and len(raw)<=LIMIT:
            evidence = self.built if build else self.served
            evidence.setdefault(name,{})[digest(raw)] = compare(raw,self.files[name])

    def source_map(self, obj, depth=0, build=False):
        if depth>4 or not isinstance(obj,dict) or obj.get('version')!=3:
            return
        for section in obj.get('sections',[])[:1500]:
            self.source_map(section.get('map'),depth+1,build)
        for source,text in zip(obj.get('sources',[])[:1500],obj.get('sourcesContent',[])):
            if not isinstance(source,str) or not isinstance(text,str):
                continue
            if source.startswith('file:///'):
                path = Path(url2pathname(urlsplit(source).path))
            elif obj.get('sourceRoot'):
                continue
            elif source.startswith(('webpack:///./','webpack:///src/','turbopack:///[project]/')):
                rel = source.split('///',1)[1].removeprefix('[project]/')
                path = self.cwd/unquote(rel)
            else:
                continue
            if self.identify(path):
                self.record(path,text.encode(),build)

    def observe(self, url, resource, response):
        if not self.before or self.budget<=0 or not url.startswith(self.origin+'/') or response.status!=200:
            return
        if resource not in ('document','script','stylesheet'):
            return
        path = urlsplit(url).path
        if 'node_modules' in path or int(response.headers.get('content-length') or 0)>LIMIT:
            return
        raw = response.body()
        if len(raw)>LIMIT:
            return
        fingerprint = digest(raw)
        if (url,fingerprint) in self.seen:
            return
        self.seen.add((url,fingerprint))
        self.budget -= len(raw)
        rel = unquote(path[1:])
        if resource=='document' and b'/_next/static/' in raw:
            # Only consider a server page named by the actual route response.
            for route in re.findall(rb'"pagePath":"([\w()/.-]{1,260}/page\.tsx?)"',raw.replace(b'\\"',b'"')):
                self.routes.add(route.decode())
        if not rel or rel.endswith('/'):
            rel += 'index.html'
        marker = MARKER.search(raw[-LIMIT:]) if resource!='document' else None
        if not marker:
            self.record(self.cwd/rel,raw)
            return
        ref = marker[1]
        if ref.startswith(b'data:application/json') and b';base64,' in ref:
            self.source_map(json.loads(base64.b64decode(ref.split(b';base64,',1)[1],validate=True)))
        elif (ref==path.rsplit('/',1)[-1].encode()+b'.map'
              and re.fullmatch(r'/[a-zA-Z0-9_./~-]+\.(?:m?js|css)',path) and '..' not in path):
            if self.maps.get(path+'.map',fingerprint)!=fingerprint:
                self.asset_changed = True
            if len(self.maps)<18:
                self.maps[path+'.map'] = fingerprint

    def read_maps(self):
        # Only the sibling of a fetched asset. No redirects, credentials or map-specified URLs.
        import time
        deadline = time.monotonic()+4
        for path in self.maps:
            if self.budget<=0 or time.monotonic()>deadline:
                break
            conn = http.client.HTTPConnection(urlsplit(self.origin).netloc, timeout=1)
            try:
                conn.request('GET',path)
                response = conn.getresponse()
                if response.status==200:
                    raw = response.read(min(self.budget,LIMIT)+1)
                    self.budget -= len(raw)
                    if len(raw)<=LIMIT and self.budget>=0:
                        self.source_map(json.loads(raw))
            except (OSError,http.client.HTTPException,ValueError,TypeError,AttributeError,RecursionError):
                continue
            finally:
                conn.close()

    def read_server_build(self):
        """Indirect Next dev evidence, separate from code delivered to Edge."""
        if not self.routes:
            return
        base = self.cwd/'.next'/'dev'/'server'
        def read(rel):
            path = base/rel
            if (not path.is_relative_to(base) or '..' in path.parts or path.resolve()!=path
                    or not path.is_file() or path.stat().st_size>LIMIT):
                return b''
            return path.read_bytes()
        manifest = json.loads(read('app-paths-manifest.json') or b'{}')
        for route in sorted(self.routes)[:12]:
            page = route.rsplit('.',1)[0]
            if '..' in route or manifest.get('/'+page)!='app/'+page+'.js':
                continue
            target_names = {self.identify(self.cwd/folder/route) for folder in ('app','src/app')}
            target_names.discard(None)
            if not target_names:
                continue
            entry = read('app/'+page+'.js')
            for ref in re.findall(rb'R\.c\("server/(chunks/ssr/[\w.\[\]-]+\.js)"\)',entry)[:40]:
                if b'node_modules' in ref or self.budget<=0:
                    continue
                chunk = ref.decode()
                marker = MARKER.search(read(chunk))
                if not marker or unquote(marker[1].decode())!=Path(chunk).name+'.map':
                    continue
                raw = read(chunk+'.map')
                self.budget -= len(raw)
                if raw and self.budget>=0 and route.encode() in raw:
                    self.source_map(json.loads(raw),build=True)

    def finish(self):
        if binding(self.root,self.origin,'') != self.server:
            raise ValueError('Máy chủ đã đổi trong lúc thử. Hãy chạy lại.')
        self.read_maps()
        try:
            self.read_server_build()
        except (OSError,ValueError,TypeError,AttributeError,RecursionError):
            self.built.clear()
        if binding(self.root,self.origin,'') != self.server:
            raise ValueError('Máy chủ đã đổi trong lúc thử. Hãy chạy lại.')
        rows = []
        for name, before in self.before.items():
            raw = local(self.root,name)
            changed = before != (digest(raw) if raw is not None else None)
            versions = self.served.get(name,{})
            web = next(iter(versions.values())) if len(versions)==1 else 'unknown'
            if changed or len(versions)>1 or len(self.built.get(name,{}))>1:
                web = 'unstable'
            built = self.built.get(name,{})
            build = next(iter(built.values())) if len(built)==1 else 'unknown'
            rows.append(dict(path=name,disk=self.disk[name],web=web,build=build))
        total = len(self.files)
        hits = sum(r['web'] in ('patch','exact') for r in rows)
        disk = sum(r['disk'] in ('patch','exact') for r in rows)
        indirect = sum(r['web']=='unknown' and r['build'] in ('patch','exact') for r in rows)
        if self.asset_changed or any(r['web']=='unstable' for r in rows):
            state,label = 'unstable','Mã đổi trong lúc thử. Hãy chạy lại.'
        elif any(r['web']=='different' for r in rows):
            state,label = 'different','Web có mã khác lượt AI'
        elif any(r['build']=='different' for r in rows):
            state,label = 'different','Bản biên dịch máy chủ khác lượt AI'
        elif total and total==hits:
            state = 'exact' if all(r['web']=='exact' for r in rows) else 'patch'
            label = ('Khớp toàn bộ nội dung' if state=='exact' else 'Khớp các đoạn sửa')+f' · {hits}/{total} tệp web'
        elif total:
            state = 'partial'
            label = f'Web khớp {hits}/{total} tệp theo diff' if hits else 'Chưa đối chiếu được mã web'
            if indirect:
                label += f' · {indirect} tệp khớp bản biên dịch'
            elif hits:
                label += ' · Chưa đủ bằng chứng'
        else:
            state,label = 'unknown','Chưa có tệp web để đối chiếu'
        return dict(state=state,label=label,files=rows,total=total,disk=disk)
