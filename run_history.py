"""Local run history. A separate database for every canonical workspace."""
from datetime import datetime
from pathlib import Path
import hashlib
import json
import os
import sqlite3
from contextlib import closing


def digest(*args):
    return hashlib.sha256(json.dumps(args,ensure_ascii=False).encode()).hexdigest()[:24]


def project_id(root):
    return digest(os.path.normcase(str(root.resolve())))[:12]


def git_workspace(path):
    """Find the nearest repo or worktree without crossing its Git boundary."""
    return next((root for root in (path, *path.parents) if (root / '.git').exists()), None)


def default_base():
    return Path(os.environ.get('LOCALAPPDATA',Path.home()))/'CodeBranch'/'history'


def remember_root(root, base=None):
    root = Path(root).resolve(strict=True)
    if not root.is_dir() or root.drive.startswith(chr(92)*2):
        raise ValueError('Expected a local folder')
    base = base or default_base()
    base.mkdir(parents=True,exist_ok=True)
    key = project_id(root)
    (base / (key+'.workspace')).write_text(str(root),encoding='utf8')
    return key


def saved_roots():
    for file in default_base().glob('*.workspace'):
        try:
            root=Path(file.read_text('utf8'))
            if root.is_absolute() and not str(root).startswith('\\\\') and project_id(root)==file.stem and root.is_dir():
                yield root
        except (OSError,ValueError,RuntimeError):
            continue


class History:
    def __init__(self,root,base=None):
        self.project=project_id(root)
        base=base or default_base()
        base.mkdir(parents=True,exist_ok=True)
        self.path=base/(self.project+'.sqlite3')
        self.path.with_suffix('.workspace').write_text(str(root.resolve()),encoding='utf8')
        self.last=None
        self.summaries=[]
        with closing(self.connect()) as db, db:
            db.execute('CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY, run TEXT, stamp REAL, payload TEXT)')
            db.execute('CREATE INDEX IF NOT EXISTS by_run ON records(run,stamp DESC)')

    def connect(self):
        return sqlite3.connect(self.path,timeout=3)

    def save(self,events,changes):
        batch=[]
        for item in [*events,*changes]:
            timestamp=item.get('time')
            try:
                stamp=float(timestamp) if isinstance(timestamp,(int,float)) else datetime.fromisoformat(timestamp).timestamp()
            except (ValueError,TypeError,OverflowError):
                continue
            agent=item.get('agent') or 'unknown'
            identity=item.get('sessionKey') or agent
            task=item.get('task') or item.get('id') or stamp
            run=digest(self.project,identity,task)
            if item.get('runtime'):
                key=digest('call',run,item['id'])
            elif item.get('action'):
                key=digest('edit',stamp,item['file'],item['owner'],item['name'])
            else:
                key=digest('event',identity,item.get('channel'),item.get('id'),timestamp)
            item['run']=run
            safe={k:v for k,v in item.items() if k not in ('digest','sessionKey','channel')}
            batch.append((key,run,stamp,json.dumps(safe,ensure_ascii=False)))
        if self.last==batch and self.modified==self.path.stat().st_mtime_ns:
            return self.summaries
        with closing(self.connect()) as db, db:
            db.executemany('''INSERT INTO records VALUES(?,?,?,?)
              ON CONFLICT(id) DO UPDATE SET run=excluded.run,stamp=excluded.stamp,payload=excluded.payload
              WHERE records.payload<>excluded.payload''',batch)
            changed_files = {}
            for run, path in db.execute('''SELECT DISTINCT records.run, paths.value
                FROM records, json_each(
                    CASE WHEN json_extract(payload,'$.action') IS NOT NULL
                           OR json_extract(payload,'$.saved')=1
                         THEN json_array(json_extract(payload,'$.file'))
                         ELSE coalesce(json_extract(payload,'$.confirmedFiles'),'[]') END
                ) AS paths
                WHERE paths.type='text' AND paths.value<>''
                  AND NOT coalesce(json_extract(payload,'$.outside'),0)
                ORDER BY records.run, paths.value'''):
                changed_files.setdefault(run, []).append(path)
            summaries=[]
            for key,stamp,raw in db.execute('''SELECT run, latest, payload FROM (
                 SELECT run,payload,max(stamp) OVER(PARTITION BY run) latest,
                 row_number() OVER(PARTITION BY run ORDER BY coalesce(json_extract(payload,'$.outside'),0), json_extract(payload,'$.document') IS NOT NULL DESC,json_extract(payload,'$.action') IS NOT NULL DESC,json_extract(payload,'$.file')<>'' DESC, json_extract(payload,'$.lifecycle') IS NULL DESC,stamp DESC) pos
                 FROM records) WHERE pos=1 ORDER BY latest DESC'''):
                data=json.loads(raw)
                summaries.append(dict(id=key,stamp=stamp,changedFiles=changed_files.get(key, []),
                    event={k:v for k,v in data.items()
                    if k in ('agent','label','time','test','exit','action','file','name','state','failed','task','run','topic','document','outside','excerpt','stage','runtime','title','order','running','finished','limited','result','aiRun','lifecycle')}))
        self.modified=self.path.stat().st_mtime_ns
        self.last=batch
        self.summaries=summaries
        return summaries

    def recorded_functions(self, session, task, source):
        """Expose only individual calls tied to this AI task and an exact file version."""
        run = digest(self.project, session, task)
        record = self.load(run)
        if not record or source not in ('claude','codex'):
            return set()
        def matches(event):
            agent = event.get('agent','')
            correct = agent=='Claude Code · '+session[-8:] if source=='claude' else agent.startswith('Codex')
            return correct and event.get('task')==task and not event.get('ambiguous') and not event.get('runtime')
        if not any(matches(e) for e in record['events']+record['changes']):
            return set()
        with closing(self.connect()) as db:
            rows = db.execute("""SELECT payload FROM records WHERE json_extract(payload,'$.aiRun')=?
                                 AND json_extract(payload,'$.runtime')=1""",(run,))
            return {(e['file'],e['qualified'],e['fileVersion']) for (raw,) in rows for e in [json.loads(raw)]
                    if e.get('agent') in ('Python','Node.js') and e.get('fileVersion') and e.get('file')
                    and e.get('qualified') and not e.get('outside') and not e.get('ambiguous')}

    def revisions(self, file, owner, name):
        with closing(self.connect()) as db:
            rows = db.execute('''SELECT payload FROM records
                WHERE json_extract(payload,'$.action') IS NOT NULL
                AND json_extract(payload,'$.file')=?
                AND coalesce(json_extract(payload,'$.owner'),'')=?
                AND json_extract(payload,'$.name')=?
                ORDER BY stamp DESC LIMIT 25''', (file,owner,name))
            return [json.loads(row[0]) for row in rows]

    def validate_ai_run(self, run):
        if run is None:
            return
        record = self.load(run)
        if not record or not any(e.get('task') and not e.get('runtime') and not e.get('ambiguous')
                                 for e in record['events'] + record['changes']):
            raise ValueError('Không tìm thấy tác vụ AI trong dự án này.')

    def load(self,run):
        with closing(self.connect()) as db, db:
            rows=[json.loads(row[0]) for row in db.execute('SELECT payload FROM records WHERE run=? ORDER BY stamp DESC',(run,))]
        if not rows:
            return None
        if rows[0].get('runtime'):
            rows.sort(key=lambda row:row['order'],reverse=True)
        return dict(project=self.project,session=run[-6:],agents=list(dict.fromkeys(r['agent'] for r in rows if r.get('agent'))),
                    events=[r for r in rows if not r.get('action')],changes=[r for r in rows if r.get('action')])
