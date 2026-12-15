"""Record only the path and fingerprint of a completed editor write."""
import hashlib
import json
import os
from pathlib import Path
import sys
import time
import uuid


def task_key(agent, event):
    if agent == 'Antigravity':
        conversation = event.get('rootConversationId') or event.get('conversationId')
        prompt = event.get('lastUserInput')
        if conversation and isinstance(prompt,str) and prompt.strip():
            return hashlib.sha256((str(conversation)+'\0'+prompt).encode()).hexdigest()
    if agent == 'Cursor' and event.get('generation_id'):
        return str(event['generation_id'])
    if agent != 'Claude Code' or not event.get('transcript_path'):
        return None
    try:
        with Path(event['transcript_path']).open('rb') as transcript:
            transcript.seek(max(0,transcript.seek(0,os.SEEK_END)-512_000))
            for line in reversed(transcript.read().splitlines()):
                try:
                    item = json.loads(line)
                except ValueError:
                    continue
                if not isinstance(item,dict) or item.get('type')!='user' or item.get('isMeta'):
                    continue
                content = (item.get('message') or {}).get('content')
                is_prompt = isinstance(content,str) or isinstance(content,list) and any(
                    isinstance(part,dict) and part.get('type')=='text' for part in content)
                if is_prompt and item.get('uuid'):
                    return str(item['uuid'])
    except OSError:
        return None


def record(agent, event):
    tool_call = event.get('toolCall') or {}
    args = tool_call.get('args') or event.get('tool_input') or {}
    path = next((value for value in (
        event.get('file_path'), args.get('file_path'), args.get('path'),
        args.get('Path'), args.get('TargetFile'), args.get('target_file'),
        args.get('FilePath'), args.get('AbsolutePath')
    ) if isinstance(value, str) and value), None)
    if not path:
        return
    source = (Path(event.get('cwd') or os.getcwd()) / path).resolve()
    if source.suffix.lower() not in {'.py','.js','.mjs','.cjs','.jsx','.ts','.tsx','.java','.go'} or not source.is_file() or source.stat().st_size > 4_000_000:
        return
    digest = hashlib.sha256(source.read_bytes()).hexdigest()
    spool = Path(os.environ['LOCALAPPDATA']) / 'CodeBranch' / 'edits'
    spool.mkdir(parents=True, exist_ok=True)
    target = spool / (uuid.uuid4().hex + '.json')
    temp = target.with_suffix('.tmp')
    temp.write_text(json.dumps(dict(agent=agent,path=str(source),digest=digest,time=time.time(),
                                    task=task_key(agent,event))),encoding='utf8')
    temp.replace(target)


if __name__ == '__main__':
    try:
        record(sys.argv[1], json.load(sys.stdin))
    except (OSError, ValueError, TypeError, AttributeError, IndexError):
        pass
