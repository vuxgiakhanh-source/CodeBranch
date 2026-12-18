"""Project-local run evidence. Summaries omit shell arguments and output."""
import json
from pathlib import Path
import re
import sqlite3
from urllib.parse import unquote, urlsplit


def evidence(command, code=None, status=None):
    command = str(command or '').strip()
    # For a pipeline report the shell result only, never a passing suite.
    shell = re.search(r'(?i)-(?:command|c)\s+([\s\S]+)$', command) if re.match(
        r'(?i)^["\x27]?(?:[^|;]*[\\/])?(?:pwsh|powershell|bash|sh)(?:\.exe)?["\x27]?\s', command) else None
    if shell:
        command = shell[1].strip('"\' ')
    command = re.sub(r'^(?:[.\w:-]+[\\/])+', '', command)
    compound = bool(re.search(r'[;&|\r\n]',command))
    test = re.search(
        r'(?i)(?:^|&&\s*|;\s*)(?:\w+=[\w.:-]+\s+)*(?:[\w.:-]+[\\/])*(python(?:3|\.exe)? -m (?:unittest|pytest)|pytest|node --test|'
        r'(?:npm(?:\.cmd)?|pnpm|yarn)\s+(?:run\s+)?test|go test|cargo test|dotnet test|npx (?:jest|vitest|playwright test))(?=\s|$)', command)
    action = re.match(r'(?i)^(git (?:status|diff|log)|npm run build|node --check|rg|Get-Content|Get-ChildItem|Select-String)\b',command)
    tool = re.match(r'(?i)^(git|node|python|python3|npm|pnpm|yarn|go|cargo|dotnet|pwsh|powershell)(?:\.exe)?\b', command)
    code = code if type(code) is int else None
    state = ('failed' if status == 'failed' or code not in (None, 0) else
             'running' if status == 'inProgress' else
             'ok' if code == 0 else 'reported' if status == 'reported' else 'unknown')
    label = action[1] if action else tool[1] if tool else 'Lệnh shell'
    check = re.match(
        r'(?i)^(?:(?:cd|set-location)\s+[\w./\\:-]+\s*;\s*)?(?:npx\s+)?'
        r'(?:[\w.:-]+[\\/]+)*(eslint|tsc)(?:\.cmd)?(?=\s|$)', command)
    if check:
        label = ('ESLint' if check[1].lower() == 'eslint' else 'TypeScript') + (' · lệnh ghép' if compound else '')
    if test:
        label = test[1] + (' · lệnh ghép' if compound else '')
    return dict(label=label,
                test=bool(test), code=code, state=state)


def test_summary(run, output):
    """Retain reported counts, never infer individual tests from the shell exit code."""
    if not run.get('test') or 'lệnh ghép' in run['label'] or not isinstance(output,str):
        return
    text = output.replace('\r','').strip()
    match = re.search(r'(?m)^Ran (\d+) tests? in [\d.]+s\n\s*(OK|FAILED)(?: \([^\n]+\))?\Z', text)
    if match:
        run['summary'] = f'{match[1]} test · {match[2]}'
        return
    counts = re.findall(r'(?m)^[ℹ#] (tests|pass|fail) (\d+)$',text)
    if [key for key,_ in counts]==['tests','pass','fail']:
        run['summary'] = f'{counts[0][1]} test · {counts[1][1]} đạt · {counts[2][1]} lỗi'
        return
    match = re.search(r'(?m)^=*\s*((?:\d+ (?:passed|failed|skipped|errors?|warnings?|xfailed|xpassed)(?:, )?)+) in [\d.]+s\s*=*\Z',text)
    if match:
        run['summary'] = match[1]


def codex_runs(turn):
    if not turn.get('id'):
        return []
    runs = []
    for item in turn['items']:
        if item.get('type') != 'commandExecution' or not item.get('id'):
            continue
        run = evidence(item.get('command'), item.get('exitCode'), item.get('status'))
        run['id'] = item['id']
        output = item.get('aggregatedOutput') or ''
        test_summary(run,output)
        if run['state']=='failed' and isinstance(output,str) and output.lstrip().startswith(
                'Failed to create unified exec process: app runtime provisioning service is unavailable'):
            run['issue']='runtimeUnavailable'
        runs.append(run)
    return runs


def sessions(root, source):
    root = Path(root).resolve()
    if source == 'claude':
        folder = Path.home()/'.claude/projects'/re.sub('[^a-zA-Z0-9]', '-', str(root))
        return {f.stem:f for f in sorted(folder.glob('*.jsonl'), key=lambda f:-f.stat().st_mtime)}
    if source != 'antigravity':
        return {}
    home = Path.home()/'.gemini/antigravity'
    db = home/'conversation_summaries.db'
    if not db.is_file():
        return {}
    result = {}
    conn = sqlite3.connect(db.as_uri()+'?mode=ro', uri=True, timeout=.3)
    try:
        for sid, raw in conn.execute('SELECT conversation_id,workspace_uris FROM conversation_summaries ORDER BY last_modified_time DESC'):
            if not re.fullmatch(r'[\da-fA-F-]{36}', sid):
                continue
            uris = json.loads(raw or '[]')
            if not isinstance(uris, list) or len(uris) != 1:
                continue
            uri = urlsplit(uris[0])
            local = unquote(uri.path)
            if re.match(r'^/[a-zA-Z]:',local):
                local = local[1:]
            if uri.scheme != 'file' or uri.netloc or Path(local).resolve() != root:
                continue
            path = home/'brain'/sid/'.system_generated/logs/transcript_full.jsonl'
            if path.is_file():
                result[sid] = path
    finally:
        conn.close()
    return result


def rows(path):
    with path.open('rb') as stream:
        for line in stream:
            try:
                row = json.loads(line)
                if isinstance(row, dict):
                    yield row
            except ValueError:
                yield {}


def turn(key, text):
    return dict(id=str(key), text=text.strip()[:360], runs=[])


def claude_turns(items, root, sid):
    from turn_review import claude_review
    return claude_review(items, root, sid, None)


def antigravity_turns(items):
    from turn_review import ide_review
    return ide_review(items, None, None)


def history(root, source, sid=None):
    try:
        available = sessions(root,source)
        if sid is None:
            sid = next(iter(available),None)
        if sid not in available:
            return dict(sessions=list(available), turns=[])
        items = rows(available[sid])
        turns = claude_turns(items,Path(root).resolve(),sid) if source=='claude' else antigravity_turns(items)
        return dict(sessions=list(available), session=sid, turns=turns[-60:])
    except (OSError,ValueError,TypeError,AttributeError,sqlite3.Error):
        return dict(error='Không đọc được nhật ký của nguồn này.')
