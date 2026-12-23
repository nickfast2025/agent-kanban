"""Read local usage fields on demand. No message text leaves the scanner."""
from datetime import datetime,timedelta
from pathlib import Path
import os,json,sqlite3,time
from contextlib import closing

TOOLS = Path(os.environ.get("AGENT_KANBAN_TOOLS") or Path(__file__).resolve().parents[5].parent / "agent-kanban-tools")
PROFILE = TOOLS / "claude-deepseek/chat-profile/settings/projects"
MB=1024**2

def lines(path, budget, *, counters=False):
    with path.open('rb') as f:
        pos=f.seek(0,2)
        tail=b''
        while pos:
            n=min(MB,pos,budget[0])
            if not n:
                raise ValueError("scan limit")
            pos-=n
            budget[0]-=n
            f.seek(pos)
            parts=(f.read(n)+tail).split(b'\n')
            tail=parts.pop(0) if pos else b''
            if counters:
                tail=tail[:65536]
            elif len(tail)>8*MB:
                raise ValueError("large record")
            yield from reversed(parts)

def stamp(e):
    return datetime.fromisoformat(e['timestamp'].replace('Z','+00:00')).timestamp()

def counts(u,*keys):
    row=[u.get(k) for k in keys]
    if not all(type(v)==int and 0<=v<2**50 for v in row):
        raise ValueError("missing counter")
    return row

def codex(path,start,end,created,budget,stats):
    newer=None
    for line in lines(path,budget,counters=True):
        if b'"event_msg"' not in line[:160] or b'"token_count"' not in line[:310]:
            continue
        try:
            e=json.loads(line)
            p=e['payload']
            if p['type']!='token_count' or not p.get('info'):
                continue
            t=stamp(e)
            if t>end:
                continue
            current=counts(p['info']['total_token_usage'],'input_tokens','cached_input_tokens','output_tokens')
        except (ValueError,KeyError,AttributeError,TypeError):
            stats['partial']=True
            continue
        if newer is not None:
            a,b,c=[x-y for x,y in zip(newer,current)]
            if min(a-b,b,c)<0:
                stats['partial']=True
            elif a or c:
                yield a-b,b,c
        if t<start:
            return
        newer=current
    if newer:
        a,b,c=newer
        if created>=start and a>=b and (a or c):
            yield a-b,b,c
        else:
            stats['partial']=True

def claude(path,start,end,seen,budget,stats):
    for line in lines(path,budget):
        if b'"assistant"' not in line or b'"usage"' not in line:
            continue
        try:
            e=json.loads(line)
            if e.get('type')!='assistant':
                continue
            t=stamp(e)
            if t>end:
                continue
            if t<start:
                return
            m=e['message']
            key=e.get('requestId') or m.get('id')
            if not isinstance(key,str) or not key:
                raise ValueError()
            if key in seen:
                continue
            a,b,c,d=counts(m['usage'],'input_tokens','cache_read_input_tokens','output_tokens','cache_creation_input_tokens')
            seen.add(key)
            if a or b or c or d:
                yield a+d,b,c
        except (ValueError,KeyError,AttributeError,TypeError):
            stats['partial']=True

def bucket():
    return dict(fresh=0,cached=0,output=0,sessions=0,partial=False)

def add(dest,events):
    first=True
    for a,b,c in events:
        if first:
            dest['sessions']+=1
            first=False
        dest['fresh']+=a
        dest['cached']+=b
        dest['output']+=c

def report(window,home=None,profile=PROFILE,now=None):
    end=time.time() if now is None else now
    midnight=datetime.fromtimestamp(end).replace(hour=0,minute=0,second=0,microsecond=0)
    start={'30':end-1800,'60':end-3600,'day':midnight.timestamp(),'week':(midnight-timedelta(days=6)).timestamp()}[window]
    home=home or Path(os.getenv('CODEX_HOME') or Path.home()/'.codex')
    main,sub,ds=bucket(),bucket(),bucket()
    try:
        with closing(sqlite3.connect((home/'state_5.sqlite').absolute().as_uri()+'?mode=ro',uri=True,timeout=1)) as db:
            rows=db.execute("SELECT rollout_path,source,created_at FROM threads WHERE updated_at>=? AND created_at<=? ORDER BY updated_at DESC LIMIT 501",(int(start),end)).fetchall()
        budget=[256*MB]
        if len(rows)>500:
            main['partial']=sub['partial']=True
        visited=set()
        for file,source,created in rows[:500]:
            part=sub if 'subagent' in str(source) else main
            try:
                if os.name=='nt' and file.startswith("\\\\?\\") and file[5:7]==":\\":
                    file=file[4:]
                path=Path(file).resolve()
                if path in visited:
                    continue
                visited.add(path)
                if path.suffix!='.jsonl' or not any(path.is_relative_to((home/f).resolve()) for f in ('sessions','archived_sessions')):
                    raise ValueError()
                add(part,codex(path,start,end,created,budget,part))
            except (ValueError,OSError,TypeError,RecursionError):
                part['partial']=True
    except (OSError,sqlite3.Error):
        main['partial']=sub['partial']=True
    seen=set()
    budget=[128*MB]
    try:
        for path in profile.rglob('*.jsonl'):
            if path.stat().st_mtime<start or not path.resolve().is_relative_to(profile.resolve()):
                continue
            add(ds,claude(path,start,end,seen,budget,ds))
    except (ValueError,OSError,TypeError,RecursionError):
        ds['partial']=True
    return dict(start=int(start),end=int(end),main=main,sub=sub,ds=ds)


def _last_usage(path):
    """Read a bounded tail of counters only. One snapshot per conversation."""
    import thread_stats
    for raw in lines(path, [4*MB], counters=True):
        if b'"event_msg"' not in raw[:160] or b'"token_count"' not in raw[:310]:
            continue
        try:
            event=thread_stats._metadata(raw)
            payload=event['payload']
            if event.get('type')!='event_msg' or payload.get('type')!='token_count':
                continue
            usage=payload['info']['total_token_usage']
            inputs,cache,output=counts(usage,'input_tokens','cached_input_tokens','output_tokens')
            if inputs>=cache:
                return inputs-cache,cache,output
        except (ValueError,TypeError,AttributeError,KeyError,RecursionError):
            continue
    return None


def recent_totals(ids):
    """Use only IDs in the active account's recent list, independent of board cards."""
    import thread_stats
    keys=list(dict.fromkeys(ids))
    result=bucket()
    result.update(scope=len(keys),missing=[],indexed=0,inclusive=0,indexOnly={},byChat={})
    if not keys:
        return result
    if len(keys)>500:
        raise ValueError("请刷新最近对话列表。")
    home=Path(os.getenv('CODEX_HOME') or Path.home()/'.codex').expanduser()
    with closing(sqlite3.connect((home/'state_5.sqlite').absolute().as_uri()+'?mode=ro',uri=True,timeout=1)) as db:
        slots=','.join('?' for _ in keys)
        files={tid:(file,total) for tid,file,total in db.execute(
            f"SELECT id,rollout_path,tokens_used FROM threads WHERE id IN ({slots})",keys)}
    for index,tid in enumerate(keys):
        try:
            file,total=files.get(tid,(None,None))
            path=thread_stats._path(tid,file)
            sample=_last_usage(path)
        except (OSError,ValueError,TypeError,RuntimeError,RecursionError):
            sample=None
        if sample is None:
            result['missing'].append(index)
            if type(total) is not int or not 0<total<2**50:
                continue
            result['indexOnly'][tid]=total
        else:
            add(result,[sample])
            total=sum(sample)
        result['byChat'][tid]=total
        result['indexed']+=1
        result['inclusive']+=total
    result['partial']=bool(result['missing'])
    return result
